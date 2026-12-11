// A node with a hover and nothing to click is drawn over a control: a label
// with a tooltip (`hoverLabelAlways`, as converted screens carry it), and a
// frame in a hover group. Neither takes the pointer, so the control under it
// keeps its clicks; the screen finds them by where the pointer is, so the
// tooltip and the group highlight still show.

import { expect, test, type Page } from '@playwright/test';

const PREFIX = '/x/y/';
const SCREEN = 'drafts/hover-tooltip-over-control';
const LABEL = '[data-canopy-hover-label]';

const node = (page: Page, id: string) => page.locator(`[data-node-id="${id}"]`);

async function open(page: Page) {
  await page.goto(`${PREFIX}s/${SCREEN}`);
  await expect(node(page, 'tip')).toBeVisible();
  await page.mouse.move(2, 2);
}

/** Moves the pointer to the centre of the node `id`. */
async function pointTo(page: Page, id: string) {
  const box = (await node(page, id).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  return box;
}

const openedTarget = (page: Page) =>
  expect(page.locator('[data-testid="screen-root"]')).toHaveAttribute(
    'data-screen-id',
    'e2e-panel'
  );

test.describe('a hover over a control', () => {
  test('a tooltip label shows its tip and leaves the click to the control', async ({ page }) => {
    await open(page);
    const box = await pointTo(page, 'tip');
    await expect(page.locator(LABEL)).toHaveText('Covering tip');
    // The browser meets the control where the label is drawn.
    expect(
      await page.evaluate(
        ([x, y]) =>
          document
            .elementFromPoint(x!, y!)
            ?.closest('[data-node-id]')
            ?.getAttribute('data-node-id'),
        [box.x + box.width / 2, box.y + box.height / 2]
      )
    ).toBe('control');
    await page.mouse.move(2, 2);
    await expect(page.locator(LABEL)).toHaveCount(0);

    await pointTo(page, 'tip');
    await page.mouse.down();
    await page.mouse.up();
    await openedTarget(page);
  });

  test('a frame in a hover group highlights and leaves the click to the control', async ({
    page,
  }) => {
    await open(page);
    await pointTo(page, 'frame-control');
    await expect(node(page, 'frame-over').locator('[data-canopy-hover]')).toBeVisible();
    await expect(node(page, 'frame').locator('[data-canopy-hover]')).toBeVisible();
    await page.mouse.down();
    await page.mouse.up();
    await openedTarget(page);
  });
});
