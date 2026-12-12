// A converted QScrollArea is a framed viewport onto its content widget: the
// content is cut at the viewport and scrolls under it, with the scrollbars
// its policies ask for, and never spills over the widgets around it. The
// screen is served in place of the E2E panel, so the manifest and the other
// specs see no new file.

import { expect, test, type Page } from '@playwright/test';

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;
const W = 400;
const H = 300;

test.describe.configure({ timeout: 20_000 });
test.use({ viewport: { width: 1000, height: 700 } });

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

function button(id: string, label: string, geometry: ReturnType<typeof at>) {
  return {
    id,
    type: 'regular-button',
    props: { label, actions: [{ type: 'write_pv', pvName: `loc://${id}`, value: 1 }] },
    geometry,
  };
}

function panel(policies: Record<string, string>) {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'E2E Panel',
      source: { type: 'caqtdm-converter' },
      size: { width: W, height: H },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: W, height: H },
      geometry: at(0, 0, W, H),
      children: [
        {
          // includetest's scrollArea_2: more content than viewport.
          id: 'scroll',
          type: 'scroll-area',
          props: policies,
          geometry: at(20, 20, 200, 100),
          children: [
            {
              id: 'content',
              type: 'qwidget-container',
              props: {},
              geometry: at(20, 20, 180, 300),
              children: [
                button('top', 'top', at(30, 30, 100, 30)),
                // includetest's red rectangle: a drawing, which takes no pointer.
                {
                  id: 'red',
                  type: 'rectangle',
                  props: { backgroundColor: '#ff0000' },
                  geometry: at(30, 80, 120, 60),
                },
                button('deep', 'deep', at(30, 250, 100, 30)),
              ],
            },
          ],
        },
        // Under the scroll area, where its content would spill.
        button('below', 'below', at(20, 140, 100, 30)),
      ],
    },
  };
}

const node = (page: Page, id: string) => page.locator(`[data-node-id="${id}"]`);

async function open(page: Page, policies: Record<string, string>) {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel(policies) })
  );
  await page.goto(PANEL);
  await expect(node(page, 'top')).toBeVisible();
}

async function nodeAt(page: Page, x: number, y: number): Promise<string | null> {
  return page.evaluate(
    ([px, py]) =>
      document.elementFromPoint(px, py)?.closest('[data-node-id]')?.getAttribute('data-node-id') ??
      null,
    [x, y]
  );
}

/**
 * The scroll area's viewport: its scroll extent and the overflow it draws.
 * Headless Chromium hides scrollbars, so the bars are read from the style.
 */
function viewport(page: Page) {
  return node(page, 'scroll').evaluate((el) => {
    const vp = el.querySelector('[data-scroll-viewport]') as HTMLElement | null;
    if (vp === null) return null;
    const style = getComputedStyle(vp);
    return {
      scrollHeight: vp.scrollHeight,
      clientHeight: vp.clientHeight,
      across: style.overflowX,
      down: style.overflowY,
    };
  });
}

test('a scroll area cuts its content, scrolls it and spills over nothing @embed', async ({
  page,
}) => {
  await open(page, { verticalPolicy: 'always-on' });
  const area = (await node(page, 'scroll').boundingBox())!;

  // Its frame: a sunken styled panel, as QScrollArea draws by default.
  await expect(node(page, 'scroll').locator('[data-frame-shape="styled-panel"]')).toHaveCount(1);

  // The content under the viewport does not reach the button below it.
  const below = (await node(page, 'below').boundingBox())!;
  expect(await nodeAt(page, below.x + 20, below.y + 15)).toBe('below');
  const deep = (await node(page, 'deep').boundingBox())!;
  expect(deep.y).toBeGreaterThan(area.y + area.height);
  expect(await nodeAt(page, deep.x + 20, deep.y + 15)).not.toBe('deep');

  // A vertical scrollbar, always on; none across.
  const vp = (await viewport(page))!;
  expect(vp.scrollHeight).toBeGreaterThan(vp.clientHeight);
  expect({ across: vp.across, down: vp.down }).toEqual({ across: 'auto', down: 'scroll' });

  // The wheel scrolls the content into the viewport.
  await page.mouse.move(area.x + 100, area.y + 50);
  await page.mouse.wheel(0, 400);
  await expect
    .poll(async () => (await node(page, 'deep').boundingBox())!.y)
    .toBeLessThan(area.y + area.height - 30);
  const shown = (await node(page, 'deep').boundingBox())!;
  expect(await nodeAt(page, shown.x + 20, shown.y + 15)).toBe('deep');
});

test('a scroll area shows the bars its policies ask for @embed', async ({ page }) => {
  await open(page, { horizontalPolicy: 'always-on', verticalPolicy: 'always-off' });
  const vp = (await viewport(page))!;
  // A bar across, none down, and the content still cut at the viewport.
  expect({ across: vp.across, down: vp.down }).toEqual({ across: 'scroll', down: 'hidden' });
  const area = (await node(page, 'scroll').boundingBox())!;
  const deep = (await node(page, 'deep').boundingBox())!;
  expect(await nodeAt(page, deep.x + 20, Math.max(deep.y + 15, area.y + area.height + 5))).not.toBe(
    'deep'
  );
});

/** Where the viewport's content stands: its scroll offset down and across. */
function scrolled(page: Page) {
  return node(page, 'scroll').evaluate((el) => {
    const vp = el.querySelector('[data-scroll-viewport]') as HTMLElement;
    return { top: vp.scrollTop, left: vp.scrollLeft };
  });
}

test('the wheel scrolls a scroll area wherever the pointer is on it @embed', async ({ page }) => {
  for (const [what, dx, dy] of [
    // Over a drawing, which takes no pointer of its own.
    ['the red rectangle', 30, 80],
    // Over the content's blank space, right of every child.
    ['blank space', 170, 25],
  ] as const) {
    await open(page, { verticalPolicy: 'always-on' });
    const area = (await node(page, 'scroll').boundingBox())!;
    await page.mouse.move(area.x + dx, area.y + dy);
    await page.mouse.wheel(0, 120);
    await expect.poll(async () => (await scrolled(page)).top, { message: what }).toBeGreaterThan(0);
  }
});

/** The bar the scroll area draws along `axis`, if any: its box and its thumb's. */
async function bar(page: Page, axis: 'vertical' | 'horizontal') {
  const el = node(page, 'scroll').locator(`[data-scroll-bar="${axis}"]`);
  if ((await el.count()) === 0) return null;
  const box = (await el.boundingBox())!;
  const t = el.locator('[data-scroll-thumb]');
  const thumb = (await t.count()) === 0 ? null : (await t.boundingBox())!;
  return { box, thumb };
}

test('an always-on bar is drawn, takes its room and can be dragged @embed', async ({ page }) => {
  await open(page, { verticalPolicy: 'always-on', horizontalPolicy: 'always-on' });
  const area = (await node(page, 'scroll').boundingBox())!;
  // Both bars are drawn whatever the platform's scrollbars do: inside the
  // area, along its right and bottom edges, about as thick as Qt's.
  const down = (await bar(page, 'vertical'))!;
  const across = (await bar(page, 'horizontal'))!;
  for (const b of [down, across]) {
    expect(Math.min(b.box.width, b.box.height)).toBeGreaterThanOrEqual(12);
    expect(b.box.x).toBeGreaterThanOrEqual(area.x);
    expect(b.box.y).toBeGreaterThanOrEqual(area.y);
    expect(b.box.x + b.box.width).toBeLessThanOrEqual(area.x + area.width + 0.5);
    expect(b.box.y + b.box.height).toBeLessThanOrEqual(area.y + area.height + 0.5);
  }
  expect(down.box.x + down.box.width).toBeGreaterThan(area.x + area.width - 3);
  expect(across.box.y + across.box.height).toBeGreaterThan(area.y + area.height - 3);
  // The content is cut before the bars, not under them.
  const vp = await node(page, 'scroll').evaluate((el) => {
    const r = (el.querySelector('[data-scroll-viewport]') as HTMLElement).getBoundingClientRect();
    return { right: r.right, bottom: r.bottom };
  });
  expect(vp.right).toBeLessThanOrEqual(down.box.x + 0.5);
  expect(vp.bottom).toBeLessThanOrEqual(across.box.y + 0.5);
  // The vertical thumb is shorter than its track (the content is taller);
  // the content is no wider than the viewport, so the bar across has none.
  expect(down.thumb!.height).toBeLessThan(down.box.height - 4);
  expect(across.thumb).toBeNull();

  // Dragging the thumb to the track's end scrolls the content to its end.
  const grip = down.thumb!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + 4);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, down.box.y + down.box.height + 40, {
    steps: 5,
  });
  await page.mouse.up();
  const end = await node(page, 'scroll').evaluate((el) => {
    const v = el.querySelector('[data-scroll-viewport]') as HTMLElement;
    return v.scrollHeight - v.clientHeight - v.scrollTop;
  });
  expect(end).toBeLessThanOrEqual(1);
  const moved = (await bar(page, 'vertical'))!;
  expect(moved.thumb!.y + moved.thumb!.height).toBeGreaterThan(moved.box.y + moved.box.height - 2);
  const deep = (await node(page, 'deep').boundingBox())!;
  expect(await nodeAt(page, deep.x + 20, deep.y + 15)).toBe('deep');

  // A click on the track above the thumb pages back up.
  const bottom = (await scrolled(page)).top;
  await page.mouse.click(moved.box.x + moved.box.width / 2, moved.box.y + 3);
  await expect.poll(async () => (await scrolled(page)).top).toBeLessThan(bottom);
});

test('a bar as needed shows only while the content overflows; always-off shows none @embed', async ({
  page,
}) => {
  // The content (180x300) is taller than the viewport, not wider.
  await open(page, {});
  expect(await bar(page, 'vertical')).not.toBeNull();
  expect(await bar(page, 'horizontal')).toBeNull();
  await open(page, { verticalPolicy: 'always-off' });
  expect(await bar(page, 'vertical')).toBeNull();
});
