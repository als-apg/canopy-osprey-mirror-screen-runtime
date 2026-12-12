// A Qt widget clips its children to its own box: a child that overhangs a
// frame is cut at the frame's edge, and one wholly outside it is not drawn
// and takes no click. A drop-down list is a popup in Qt and is never cut. A
// Phoebus group draws its children whole, as before. The screen is served in
// place of the E2E panel, so the manifest and the other specs see no new file.

import { expect, test, type Page } from '@playwright/test';

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;
const W = 600;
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

function panel(sourceType: string, container: 'frame' | 'group') {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: { title: 'E2E Panel', source: { type: sourceType }, size: { width: W, height: H } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: W, height: H },
      geometry: at(0, 0, W, H),
      children: [
        {
          id: 'box',
          type: container,
          props: {},
          geometry: at(20, 20, 200, 100),
          children: [
            // Wholly outside the frame (MAIN's carelateddisplay_15).
            button('outside', 'outside', at(300, 40, 120, 30)),
            // Overhangs the frame's right edge by 40 px.
            button('overhang', 'overhang', at(140, 30, 120, 30)),
            {
              // A caMenu near the frame's foot: its list runs below the frame.
              id: 'menu',
              type: 'pv-enum-combobox',
              props: { pv: 'loc://menu("A")', customItems: ['A', 'B', 'C', 'D', 'E'] },
              geometry: at(30, 90, 120, 24),
            },
          ],
        },
      ],
    },
  };
}

const node = (page: Page, id: string) => page.locator(`[data-node-id="${id}"]`);

async function open(page: Page, sourceType: string, container: 'frame' | 'group') {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel(sourceType, container) })
  );
  await page.goto(PANEL);
  await expect(node(page, 'menu')).toBeVisible();
}

/** The id of the node drawn at a point, or null. */
async function nodeAt(page: Page, x: number, y: number): Promise<string | null> {
  return page.evaluate(
    ([px, py]) =>
      document.elementFromPoint(px, py)?.closest('[data-node-id]')?.getAttribute('data-node-id') ??
      null,
    [x, y]
  );
}

test('a Qt frame clips its children; its drop-down list is not cut @embed', async ({ page }) => {
  await open(page, 'caqtdm-converter', 'frame');
  const frame = (await node(page, 'box').boundingBox())!;

  // Wholly outside: not drawn where it stands.
  const outside = (await node(page, 'outside').boundingBox())!;
  expect(await nodeAt(page, outside.x + 20, outside.y + 15)).not.toBe('outside');

  // Overhanging: drawn inside the frame, cut beyond its right edge.
  const overhang = (await node(page, 'overhang').boundingBox())!;
  expect(await nodeAt(page, frame.x + frame.width - 10, overhang.y + 15)).toBe('overhang');
  expect(await nodeAt(page, frame.x + frame.width + 10, overhang.y + 15)).not.toBe('overhang');

  // The menu's list opens whole, below the frame's foot.
  await node(page, 'menu').getByRole('combobox').click();
  const last = page.getByRole('option', { name: 'E' });
  await expect(last).toBeVisible();
  const option = (await last.boundingBox())!;
  expect(option.y).toBeGreaterThan(frame.y + frame.height);
  const hit = await page.evaluate(
    ([px, py]) => document.elementFromPoint(px, py)?.closest('[role="option"]')?.textContent,
    [option.x + option.width / 2, option.y + option.height / 2]
  );
  expect(hit).toBe('E');
});

test('a Phoebus group draws its children whole @embed', async ({ page }) => {
  await open(page, 'bob-converter', 'group');
  const frame = (await node(page, 'box').boundingBox())!;
  const outside = (await node(page, 'outside').boundingBox())!;
  expect(await nodeAt(page, outside.x + 20, outside.y + 15)).toBe('outside');
  const overhang = (await node(page, 'overhang').boundingBox())!;
  expect(await nodeAt(page, frame.x + frame.width + 10, overhang.y + 15)).toBe('overhang');
});
