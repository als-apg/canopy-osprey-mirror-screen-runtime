// A slider is drawn inside its box in either orientation: a horizontal one
// narrower than Carbon's own minimum fits its width, range labels included,
// and a vertical one stands upright in its box and moves with the keys. The
// screen is served in place of the E2E panel, so the manifest and the other
// specs see no new file.

import { expect, test, type Page } from '@playwright/test';

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;
const W = 500;
const H = 300;

test.describe.configure({ timeout: 20_000 });
test.use({ viewport: { width: 1000, height: 700 } });

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

function panel() {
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
          // MAIN's caslider_15: 131×41, limits 20..80.
          id: 'narrow',
          type: 'pv-slider',
          props: { pv: 'loc://narrow(50)', min: 20, max: 80, orientation: 'horizontal' },
          geometry: at(10, 10, 131, 41),
        },
        {
          // Plugin Tests' caslider_2: 211×53.
          id: 'wide',
          type: 'pv-slider',
          props: { pv: 'loc://wide(50)', min: 20, max: 80 },
          geometry: at(10, 70, 211, 53),
        },
        {
          // tests' caslider_4: vertical, 56×241.
          id: 'upright',
          type: 'pv-slider',
          props: { pv: 'loc://upright(50)', min: 0, max: 100, orientation: 'vertical' },
          geometry: at(300, 10, 56, 241),
        },
      ],
    },
  };
}

const node = (page: Page, id: string) => page.locator(`[data-node-id="${id}"]`);

/** How far anything drawn in the node reaches past its box, per side (px, 0 = inside). */
async function overhang(page: Page, id: string) {
  return node(page, id).evaluate((el) => {
    const box = el.getBoundingClientRect();
    let left = 0;
    let right = 0;
    let top = 0;
    let bottom = 0;
    for (const child of Array.from(el.querySelectorAll('*'))) {
      const r = child.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      left = Math.max(left, box.left - r.left);
      right = Math.max(right, r.right - box.right);
      top = Math.max(top, box.top - r.top);
      bottom = Math.max(bottom, r.bottom - box.bottom);
    }
    return { left, right, top, bottom };
  });
}

test('a slider is drawn inside its box in either orientation @embed', async ({ page }) => {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(PANEL);
  await expect(node(page, 'upright').getByRole('slider')).toBeVisible();
  await expect(node(page, 'narrow').getByRole('slider')).toBeVisible();

  const inside = { left: 0, right: 0, top: 0, bottom: 0 };
  for (const id of ['narrow', 'wide', 'upright']) {
    const reach = await overhang(page, id);
    for (const side of Object.keys(inside) as (keyof typeof inside)[]) {
      expect(reach[side], `${id} reaches past its ${side} edge`).toBeLessThanOrEqual(0.5);
    }
  }

  // The vertical one stands upright, most of its box high.
  const upright = node(page, 'upright').getByRole('slider');
  const box = (await upright.boundingBox())!;
  expect(box.height).toBeGreaterThan(200);
  expect(box.height).toBeGreaterThan(box.width * 3);

  // And moves up with the key.
  await upright.focus();
  await page.keyboard.press('ArrowUp');
  await expect(upright).toHaveAttribute('aria-valuenow', '51');
});
