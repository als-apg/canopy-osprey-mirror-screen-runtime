// Converted byte monitors with bit labels (fixture byte-labels). The word is 5
// (0b101), three bits, highest first. A column of square LEDs carries its labels on
// the LEDs, black on the bright on-green and white on the dark off-green; a row of
// round LEDs carries them below the circles, turned to read upward.

import { expect, test, type Locator, type Page } from '@playwright/test';

const SCREEN = '/x/y/embed/drafts/byte-labels';

const node = (page: Page, id: string) => page.locator(`[data-node-id="${id}"]`);
const color = (el: Locator) => el.evaluate((e) => getComputedStyle(e as Element).color);

async function open(page: Page) {
  await page.goto(SCREEN);
  await expect(page.locator('[data-testid="screen-root"]')).toBeVisible();
}

test('square LEDs in a column carry their labels, highest bit on top, in contrast', async ({
  page,
}) => {
  await open(page);
  const widget = node(page, 'w-002');
  const labels = widget.locator('.carbon-pv-byte__label');
  await expect(labels).toHaveText(['B2', 'B1', 'B0']);
  const leds = widget.locator('.carbon-pv-byte__led');
  for (let i = 0; i < 3; i++) {
    const led = (await leds.nth(i).boundingBox())!;
    const label = (await labels.nth(i).boundingBox())!;
    expect(label.y).toBeCloseTo(led.y, 0);
    expect(label.height).toBeCloseTo(led.height, 0);
  }
  await expect.poll(() => color(labels.nth(0))).toBe('rgb(0, 0, 0)');
  await expect.poll(() => color(labels.nth(1))).toBe('rgb(255, 255, 255)');
  await expect.poll(() => color(labels.nth(2))).toBe('rgb(0, 0, 0)');
});

test('round LEDs in a row carry their labels below, reading upward', async ({ page }) => {
  await open(page);
  const widget = node(page, 'w-003');
  const labels = widget.locator('.carbon-pv-byte__label');
  await expect(labels).toHaveText(['R2', 'R1', 'R0']);
  const led = (await widget.locator('.carbon-pv-byte__led').first().boundingBox())!;
  const label = (await labels.first().boundingBox())!;
  // Turned: taller than wide, starting 4 px under the circle, within its cell. The
  // embed fits the screen to the page, so 4 px is measured on the 20 px circle.
  const scale = led.width / 20;
  expect(label.height).toBeGreaterThan(label.width);
  expect(label.y).toBeCloseTo(led.y + led.height + 4 * scale, 0);
  expect(label.x).toBeCloseTo(led.x, 0);
  expect(await color(labels.first())).toBe('rgb(0, 0, 0)');
});
