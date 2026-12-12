// A converted checkbox and meter on their screen's own light background, in
// the viewer's dark theme. The fixture (converted-colours) is a converter's
// output: a grey #bbbbbb canvas, a checkbox and a meter in Phoebus's colours.
// Their text and lines are drawn in those colours, never in the theme's.

import { expect, test, type Locator, type Page } from '@playwright/test';

const SCREEN = '/x/y/embed/drafts/converted-colours';

const screenRoot = (page: Page) => page.locator('[data-testid="screen-root"]');
const node = (page: Page, id: string) => page.locator(`[data-node-id="${id}"]`);

const style = (el: Locator, prop: string) =>
  el.evaluate((e, p) => getComputedStyle(e as Element).getPropertyValue(p), prop);

async function open(page: Page) {
  await page.goto(SCREEN);
  await expect(screenRoot(page)).toBeVisible();
  // /embed without ?theme= is dark: the theme's text colour is light.
  await expect(screenRoot(page)).toHaveAttribute('data-theme', 'dark');
}

test('a checkbox label is drawn in its own colour and font', async ({ page }) => {
  await open(page);
  const label = node(page, 'w-002').getByText('Enable', { exact: true });
  await expect(label).toBeVisible();
  expect(await style(label, 'color')).toBe('rgb(0, 0, 0)');
  expect(await style(label, 'font-size')).toBe('14px');
});

test('a meter draws its scale and text in its foreground', async ({ page }) => {
  await open(page);
  const label = node(page, 'w-003').getByText('Gap', { exact: true });
  await expect(label).toBeVisible();
  expect(await style(label, 'color')).toBe('rgb(0, 0, 0)');
  const arc = node(page, 'w-003').locator('svg path').first();
  expect(await style(arc, 'stroke')).toBe('rgb(0, 0, 0)');
});
