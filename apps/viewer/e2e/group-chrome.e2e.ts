// A converted Phoebus group on its screen's own light background, in the
// viewer's dark theme. The fixture (group-chrome) is a converter's output: a
// grey #bbbbbb canvas with a group box "Beam", a title-bar group "Cavity 1"
// and an untitled line group. Each is drawn in its own colours and font, as
// Phoebus draws it, never in the theme's text colour.

import { expect, test, type Locator, type Page } from '@playwright/test';

const SCREEN = '/x/y/embed/drafts/group-chrome';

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

test('a group box title is drawn in its own colour and font', async ({ page }) => {
  await open(page);
  const legend = node(page, 'w-002').locator('legend');
  await expect(legend).toHaveText('Beam');
  expect(await style(legend, 'color')).toBe('rgb(0, 0, 0)');
  expect(await style(legend, 'font-size')).toBe('14px');
  const frame = node(page, 'w-002').locator('fieldset');
  expect(await style(frame, 'border-top-color')).toBe('rgb(0, 0, 0)');
});

test('a title-bar group fills its bar with the line colour', async ({ page }) => {
  await open(page);
  const bar = node(page, 'w-003').locator('[data-group-title]');
  await expect(bar).toHaveText('Cavity 1');
  expect(await style(bar, 'color')).toBe('rgb(255, 255, 255)');
  expect(await style(bar, 'background-color')).toBe('rgb(0, 0, 0)');
});

test('an untitled line group draws its frame in the line colour', async ({ page }) => {
  await open(page);
  const frame = node(page, 'w-004').locator('[aria-hidden]').first();
  expect(await style(frame, 'border-top-color')).toBe('rgb(0, 0, 255)');
});
