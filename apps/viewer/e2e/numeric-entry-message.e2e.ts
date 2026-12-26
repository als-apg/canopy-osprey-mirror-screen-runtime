// A numeric pv-text-input refuses a draft that is not a number at Enter and
// says why. The screen draws the reason as it draws a hover label: in its
// label layer above the screen, wrapped, whole inside what shows of the
// screen, in free space near the field where there is some, and in the
// label's neutral colours (the scheme's Background and Text, the values of
// the mode shown, not the fallbacks), in light and dark. The reason goes when the text changes or the field is left.
//
// server.mjs does not serve `__fixture/`: the snapshot is fulfilled with
// page.route, as fixture-mode.e2e.ts does.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { canopyDefaultFlat, parseFlatScheme } from '@slaclab/canopy-screen-ir';
import type { FlatScheme } from '@slaclab/canopy-screen-ir';

const PREFIX = '/x/y/';
const KEY = 'dense';
const SNAPSHOT = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      'fixtures/numeric-entry-message/dense.snapshot.json'
    ),
    'utf8'
  )
) as unknown;
const BACKGROUND = 'Background';
const TEXT = 'Text';
/** The widest a label is drawn, authored px (labelPlacement.ts LABEL_MAX_WIDTH). */
const LABEL_MAX_WIDTH = 320;
/** Allow sub-pixel rounding only. */
const TOLERANCE = 0.5;

/** The scheme the viewer renders with: config.colorScheme, else the default. */
async function servedScheme(page: Page): Promise<FlatScheme> {
  const response = await page.request.get(`${PREFIX}config.json`);
  expect(response.ok()).toBe(true);
  const config = (await response.json()) as { colorScheme?: unknown };
  if (config.colorScheme === undefined || config.colorScheme === null) return canopyDefaultFlat;
  const parsed = parseFlatScheme(config.colorScheme);
  if ('error' in parsed) throw new Error(`served colorScheme is invalid: ${parsed.error}`);
  return parsed;
}

/** `#rrggbb` as the computed `rgb(r, g, b)`. */
function rgb(hex: string): string {
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return `rgb(${n(1)}, ${n(3)}, ${n(5)})`;
}

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  expect(b, 'element has a layout box').not.toBeNull();
  return b!;
}

/** Open the dense screen in `mode`, enter a non-number into `field`, return its message. */
async function refusedEntry(page: Page, mode: 'light' | 'dark', field: string): Promise<Locator> {
  await page.route(`**${PREFIX}__fixture/${KEY}.json`, (route) =>
    route.fulfill({ json: SNAPSHOT })
  );
  await page.goto(
    `${PREFIX}s/drafts/numeric-entry-message?_canopyPv=fixture&_canopyFixture=${KEY}&theme=${mode}`
  );
  const root = page.locator('.viewer-canvas [data-testid="screen-root"]');
  await expect(root).toHaveAttribute('data-theme', mode);
  const input = page.locator(`[data-node-id="${field}"] input`);
  await input.fill('abc');
  // Nothing is refused while the text is typed.
  await expect(page.locator('[data-canopy-field-message]')).toHaveCount(0);
  await input.press('Enter');
  const message = page.locator('[data-canopy-field-message]');
  await expect(message).toHaveText('Not a number');
  await expect(message).toBeVisible();
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toHaveAccessibleDescription('Not a number');
  return message;
}

for (const mode of ['light', 'dark'] as const) {
  test.describe(`numeric entry message (${mode})`, () => {
    test('the message is drawn in the label layer, beside the field, never over it', async ({
      page,
    }) => {
      const message = await refusedEntry(page, mode, 'ne-field');
      // The label layer: fixed over the page, above every node of the screen.
      await expect(message.locator('xpath=..')).toHaveAttribute('data-canopy-hover-labels', '');
      const m = await box(message);
      const field = await box(page.locator('[data-node-id="ne-field"]'));
      const apart =
        m.x >= field.x + field.width - TOLERANCE ||
        m.x + m.width <= field.x + TOLERANCE ||
        m.y >= field.y + field.height - TOLERANCE ||
        m.y + m.height <= field.y + TOLERANCE;
      expect(apart, JSON.stringify({ message: m, field })).toBe(true);
    });

    test('the message wraps and stays inside the screen at its edge', async ({ page }) => {
      const message = await refusedEntry(page, mode, 'ne-edge');
      const m = await box(message);
      const screen = await box(page.locator('.viewer-canvas [data-testid="screen-root"]'));
      const boxes = JSON.stringify({ message: m, screen });
      // Its own width, before the screen's zoom: never wider than a label.
      const width = await message.evaluate((el) => (el as HTMLElement).offsetWidth);
      expect(width, boxes).toBeLessThanOrEqual(LABEL_MAX_WIDTH);
      expect(m.x, boxes).toBeGreaterThanOrEqual(screen.x - TOLERANCE);
      expect(m.x + m.width, boxes).toBeLessThanOrEqual(screen.x + screen.width + TOLERANCE);
      expect(m.y, boxes).toBeGreaterThanOrEqual(screen.y - TOLERANCE);
      expect(m.y + m.height, boxes).toBeLessThanOrEqual(screen.y + screen.height + TOLERANCE);
    });

    test("the message has the label's neutral colours, not the field's fill", async ({ page }) => {
      const scheme = await servedScheme(page);
      const message = await refusedEntry(page, mode, 'ne-field');
      // The colour roles of a hover label chip (hover.tsx): Background and Text.
      const role = (name: string) => `--cr-${scheme.roles.indexOf(name)}`;
      const style = await message.evaluate((el) => ({
        background: (el as HTMLElement).style.background,
        color: (el as HTMLElement).style.color,
      }));
      expect(style.background).toContain(role(BACKGROUND));
      expect(style.color).toContain(role(TEXT));
      // Drawn outside the screen, it still takes the scheme's values of the mode.
      const values = mode === 'light' ? scheme.light : scheme.dark;
      const computed = await message.evaluate((el) => ({
        background: getComputedStyle(el).backgroundColor,
        color: getComputedStyle(el).color,
      }));
      expect(computed.background).toBe(rgb(values[scheme.roles.indexOf(BACKGROUND)] as string));
      expect(computed.color).toBe(rgb(values[scheme.roles.indexOf(TEXT)] as string));
      // Not the field's fill (which an alarm or the screen may set).
      const fill = await page
        .locator('[data-node-id="ne-field"] input')
        .evaluate((el) => (el as HTMLElement).style.backgroundColor);
      expect(style.background).not.toBe(fill);
    });

    test('the message goes when the text changes, and when the field is left', async ({ page }) => {
      const message = await refusedEntry(page, mode, 'ne-field');
      const input = page.locator('[data-node-id="ne-field"] input');
      await input.press('Backspace');
      await expect(message).toHaveCount(0);
      await expect(input).not.toHaveAttribute('aria-invalid', 'true');
      await input.press('Enter');
      await expect(message).toHaveText('Not a number');
      await input.press('Tab');
      await expect(message).toHaveCount(0);
    });
  });
}
