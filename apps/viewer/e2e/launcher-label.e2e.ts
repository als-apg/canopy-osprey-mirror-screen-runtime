// A launcher that draws its icon before its label keeps the whole label in
// its box: the label shrinks its font to the room beside the icon, as
// caQtDM's push buttons scale their font, and a box with no room for any
// label beside the icon draws the icon alone. The screen is served in place
// of the E2E panel, so the manifest and the other specs see no new file.

import { expect, test, type Page } from '@playwright/test';

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;
const W = 400;
const H = 200;

test.use({ viewport: { width: 1000, height: 700 } });

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

/** One caQtDM shell command at `geometry`, its icon stated. */
function panel(label: string, fontSize: number, geometry: ReturnType<typeof at>) {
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
          id: 'launcher',
          type: 'shell-command-button',
          props: { command: 'true', label, showIcon: true, fontSize },
          geometry,
        },
      ],
    },
  };
}

async function open(page: Page, json: unknown) {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) => route.fulfill({ json }));
  await page.goto(PANEL);
}

/**
 * The button's icon: a caQtDM shell command draws an image where caQtDM draws
 * its exclamation.png (cashellcommand.cpp:30, imagepushbutton.cpp:79-88; the
 * image is CANOPY's own, ND-108), where a launcher of another source draws its
 * glyph.
 */
const ICON = 'svg, img';

/** The button's icon and label boxes, and whether the label text is cut. */
function parts(page: Page) {
  return page.locator('[data-node-id="launcher"] button').evaluate((button, icon) => {
    const box = (el: Element | null) => {
      if (el === null) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right };
    };
    const text = button.querySelector<HTMLElement>('[data-launcher-label] > span');
    return {
      button: box(button)!,
      icon: box(button.querySelector(icon)),
      label: box(text?.parentElement ?? null),
      text: text?.textContent ?? '',
      cut: text === null ? false : text.scrollWidth > text.parentElement!.clientWidth + 0.5,
      fontSize: text === null ? 0 : parseFloat(getComputedStyle(text).fontSize),
    };
  }, ICON);
}

test('a long label shrinks beside the icon and shows whole @embed', async ({ page }) => {
  // tests' cashellcommand_2: "execute image" at 24 px in 171x31.
  await open(page, panel('execute image', 24, at(20, 20, 171, 31)));
  await expect.poll(async () => (await parts(page)).text).toBe('execute image');
  await expect.poll(async () => (await parts(page)).cut).toBe(false);
  const p = await parts(page);
  expect(p.fontSize).toBeLessThan(24);
  expect(p.icon).not.toBeNull();
  expect(p.icon!.right).toBeLessThanOrEqual(p.label!.left);
  expect(p.label!.right).toBeLessThanOrEqual(p.button.right + 0.5);
});

test('a label that fits keeps its font @embed', async ({ page }) => {
  // tests' "set values" at 20 px in 140x26.
  await open(page, panel('set values', 20, at(20, 20, 140, 26)));
  await expect.poll(async () => (await parts(page)).text).toBe('set values');
  const p = await parts(page);
  expect(p.cut).toBe(false);
  expect(p.fontSize).toBe(20);
});

test('a box with no room beside the icon draws the icon alone @embed', async ({ page }) => {
  // object_quad's 20x20 shell command, labelled "hook".
  await open(page, panel('hook', 8, at(20, 20, 20, 20)));
  await expect(page.locator('[data-node-id="launcher"] button').locator(ICON)).toBeVisible();
  const p = await parts(page);
  expect(p.label).toBeNull();
  expect(await page.locator('[data-node-id="launcher"] button').textContent()).toBe('');
  await expect(page.locator('[data-node-id="launcher"] button')).toHaveAccessibleName('hook');
});
