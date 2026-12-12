// A drop-down drawn in a box smaller than Carbon's own field: the field ends at
// the box, draws in the authored font size, and leaves the row under it
// uncovered. The screen is served in place of the E2E panel, so the manifest and
// the other specs see no new file.

import { expect, test, type Page } from '@playwright/test';
import { expectPercent, zoomControl } from './dockHelpers';

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;
const W = 300;
const H = 100;

test.use({ viewport: { width: 1000, height: 700 } });

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

function panel() {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'E2E Panel',
      source: { type: 'hand-authored' },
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
          id: 'combo',
          type: 'pv-enum-combobox',
          props: { pv: 'loc://combo("On")', fontSize: 11 },
          geometry: at(10, 10, 120, 20),
        },
        {
          // A control: a label takes no pointer, so only a control under the
          // field shows whether the field covers it.
          id: 'below',
          type: 'regular-button',
          props: {
            label: 'row below',
            actions: [{ type: 'write_pv', pvName: 'loc://below', value: 1 }],
          },
          geometry: at(10, 30, 120, 20),
        },
        {
          // Read-only with a stated background (a caQtDM caMenu): Carbon
          // clears a read-only field, the authored colour must stay.
          id: 'colored',
          type: 'pv-enum-combobox',
          props: {
            pv: 'loc://colored("On")',
            enabled: false,
            foregroundColor: '#ffff00',
            backgroundColor: '#ff5500',
          },
          geometry: at(150, 10, 120, 24),
        },
      ],
    },
  };
}

const head = (page: Page) => page.getByTestId('page-head').locator('visible=true');
const node = (page: Page, id: string) => page.locator(`[data-node-id="${id}"]`);

test('a 20 px drop-down fills its box in its own font and covers nothing below @embed', async ({
  page,
}) => {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(PANEL);
  await expect(node(page, 'combo')).toBeVisible();
  await (await zoomControl(head(page), '100%')).click();
  await expectPercent(head(page), '100%');

  const box = (await node(page, 'combo').boundingBox())!;
  const field = (await node(page, 'combo').locator('.cds--list-box').boundingBox())!;
  expect(Math.abs(field.height - box.height)).toBeLessThanOrEqual(1);
  expect(field.y + field.height).toBeLessThanOrEqual(box.y + box.height + 0.5);

  const fontSize = await node(page, 'combo')
    .locator('.cds--list-box__label')
    .evaluate((el) => getComputedStyle(el).fontSize);
  expect(fontSize).toBe('11px');

  // A point near the top of the control below belongs to it, not the field.
  const below = (await node(page, 'below').boundingBox())!;
  const hit = await page.evaluate(
    ([x, y]) =>
      document.elementFromPoint(x, y)?.closest('[data-node-id]')?.getAttribute('data-node-id'),
    [below.x + 5, below.y + 2]
  );
  expect(hit).toBe('below');
});

test('a read-only drop-down keeps its authored background @embed', async ({ page }) => {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(PANEL);
  const field = node(page, 'colored').locator('.cds--dropdown');
  await expect(field).toHaveClass(/cds--dropdown--readonly/);
  await expect(field).toHaveCSS('background-color', 'rgb(255, 85, 0)');
  // The colour is its own: the drop-down beside it is not painted.
  await expect(node(page, 'combo').locator('.cds--dropdown')).not.toHaveCSS(
    'background-color',
    'rgb(255, 85, 0)'
  );
});
