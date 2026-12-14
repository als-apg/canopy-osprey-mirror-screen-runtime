// A hover label is read in full: it wraps to a bounded width, and no box cuts
// it, not even the screen's own, when the screen or an embedded screen is too
// small to hold it. A label that fits its screen stays inside it
// (hover-outside.e2e.ts); one that does not is moved into the visible area
// around the screen.
//
// The screens replace the e2e-panel draft and the hover-outside embed in
// transit: no fixture file.

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { showHoverDetails } from './hoverDetailsFixture';

test.describe.configure({ timeout: 30_000 });
test.use({ viewport: { width: 1000, height: 700 } });

test.beforeEach(async ({ page }) => {
  await showHoverDetails(page);
});

const PREFIX = '/x/y/';
const LABEL = '[data-canopy-hover-label]';
/** The longest reason a converter writes: 175 characters. */
const LONG =
  'Read-only: caQtDM writes this slider within user limits (-1e8 .. 1e8) and steps it by ' +
  'an increment of 0.1, which the Screen IR cannot state, so it is held read-only here';
/** The widest a label is drawn, authored px, before the screen's scale. */
const MAX_WIDTH = 320;

function readOnly(id: string, x: number, y: number) {
  return {
    id,
    type: 'pv-text-input',
    props: {
      pv: `loc://${id}?type=double&init=1`,
      enabled: false,
      hoverLabel: LONG,
      hoverLabelAlways: true,
    },
    geometry: { x, y, width: 80, height: 24 },
  };
}

function screen(id: string, width: number, height: number, children: unknown[]) {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id,
    metadata: {
      title: 'Label fit',
      source: { type: 'caqtdm-converter' },
      size: { width, height },
    },
    macros: [],
    root: {
      id: `${id}-root`,
      type: 'absolute-canvas',
      props: { width, height },
      geometry: { x: 0, y: 0, width, height },
      children,
    },
  };
}

/** A screen as small as caQtDM's bpminclude_child (94 px wide), with a smaller embed in it. */
const PANEL = screen('e2e-panel', 160, 110, [
  readOnly('tiny', 10, 10),
  {
    id: 'embed',
    type: 'embedded-display',
    props: { file: 'embedded/_hover-outside-sub.screen.json' },
    geometry: { x: 10, y: 50, width: 120, height: 50 },
  },
]);
const SUB = screen('sub', 120, 50, [readOnly('sub-ro', 5, 5)]);

async function open(page: Page): Promise<void> {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: PANEL })
  );
  await page.route('**/embedded/_hover-outside-sub.screen.json', (route) =>
    route.fulfill({ json: SUB })
  );
  await page.goto(`${PREFIX}s/drafts/e2e-panel`);
  await expect(page.locator('[data-node-id="sub-ro"] input')).toBeVisible();
  await page.mouse.move(2, 2);
}

/** Hovers node `id` and returns its label. */
async function hover(page: Page, id: string): Promise<Locator> {
  const box = (await page.locator(`[data-node-id="${id}"]`).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const label = page.locator(LABEL);
  await expect(label).toHaveCount(1);
  await expect(label).toHaveText(LONG);
  return label;
}

/**
 * How much of the label's text shows, across and down (1 = all of it): its
 * box cut by the viewport and by every ancestor that clips what it holds.
 */
function shown(label: Locator) {
  return label.evaluate((chip) => {
    const text = chip.getBoundingClientRect();
    let left = 0;
    let top = 0;
    let right = innerWidth;
    let bottom = innerHeight;
    for (let at = chip.parentElement; at !== null; at = at.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(at);
      if (!/(hidden|clip|auto|scroll)/.test(`${overflowX} ${overflowY}`)) continue;
      const box = at.getBoundingClientRect();
      left = Math.max(left, box.left);
      top = Math.max(top, box.top);
      right = Math.min(right, box.right);
      bottom = Math.min(bottom, box.bottom);
    }
    const across = Math.max(0, Math.min(text.right, right) - Math.max(text.left, left));
    const down = Math.max(0, Math.min(text.bottom, bottom) - Math.max(text.top, top));
    return { across: across / text.width, down: down / text.height };
  });
}

/** The label's lines of text, and its width in authored px. */
function shape(label: Locator) {
  return label.evaluate((chip) => {
    const range = document.createRange();
    range.selectNodeContents(chip);
    const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
    return { lines: tops.size, width: chip.offsetWidth };
  });
}

test.describe('a long hover label', () => {
  for (const id of ['tiny', 'sub-ro']) {
    test(`on ${id === 'tiny' ? 'a screen' : 'an embedded screen'} smaller than the label: wrapped, and no box cuts it`, async ({
      page,
    }) => {
      await open(page);
      const label = await hover(page, id);
      expect(await shown(label)).toEqual({ across: 1, down: 1 });
      const { lines, width } = await shape(label);
      expect(lines).toBeGreaterThan(1);
      expect(width).toBeLessThanOrEqual(MAX_WIDTH);
    });
  }
});

/** A screen taller than the window, with a node whose label goes above it. */
const TALL = screen('e2e-panel', 600, 1600, [
  {
    ...readOnly('scrolled', 200, 300),
    props: { ...readOnly('scrolled', 0, 0).props, hoverLabelPlacement: 'above' },
  },
]);

test('a hover label of a scrolled screen stays below the host bar, in what shows of the screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: TALL })
  );
  await page.goto(`${PREFIX}s/drafts/e2e-panel`);
  const node = page.locator('[data-node-id="scrolled"]');
  await expect(node.locator('input')).toBeVisible();
  // Scroll the screen until the node is `below` px under the top of what
  // shows of it.
  const scrollTo = (below: number) =>
    node.evaluate((el, below) => {
      let at: HTMLElement | null = el.closest('.canopy-screen');
      while (at && !/(auto|scroll)/.test(getComputedStyle(at).overflowY)) at = at.parentElement;
      if (!at) throw new Error('the screen scrolls in no box');
      at.scrollTop += el.getBoundingClientRect().top - at.getBoundingClientRect().top - below;
      const box = at.getBoundingClientRect();
      return { top: box.top, bottom: box.bottom };
    }, below);
  // The label's height, then the node as far down as that: a label above it
  // would lie a few px into the host's bar, inside the window.
  await scrollTo(200);
  const height = (await (await hover(page, 'scrolled')).boundingBox())!.height;
  await page.mouse.move(2, 710);
  const shows = await scrollTo(Math.round(height));
  expect(shows.top, 'the host shows a bar above the screen').toBeGreaterThan(0);
  await page.mouse.move(2, 710);
  const label = await hover(page, 'scrolled');
  const box = (await label.boundingBox())!;
  expect(box.y, 'label top').toBeGreaterThanOrEqual(shows.top);
  expect(box.y + box.height, 'label bottom').toBeLessThanOrEqual(shows.bottom);
});
