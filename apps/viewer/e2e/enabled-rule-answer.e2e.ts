// A control with a rule on `enabled` is inert while that rule has no current
// result, on any screen: here a Phoebus-style screen (a Start button and a
// speed entry, both enabled by one rule over PHB:PUMP:READY), over a mocked
// Hare and a Formula Engine that answers only when the test says. Before the
// first answer, with the engine silent and after it is lost, both controls
// are inert with the no-answer cue; an answer that says enabled makes them
// operable, one that says disabled leaves them inert without the cue.
//
// The second test draws the Start button's hover label in dark mode: it takes
// the scheme's dark values, not the fallback colours.

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute } from './hostFixture';
import { installManualEngine } from './formulaEngineMock';
import { cueOutline } from './cue';

const PREFIX = '/x/y/';
const SAYS_ENABLED = 0;
const SAYS_DISABLED = -1;

async function open(page: Page, theme: 'light' | 'dark') {
  const manual = await installManualEngine(page);
  await installHareMock(page, {
    channels: {
      'PHB:PUMP:READY': { value: 1, writable: false },
      'PHB:PUMP:START': { value: 0, writable: true },
      'PHB:PUMP:SPEED': { value: 12, writable: true },
    },
  });
  const puts = await installPvWriteRoute(page);
  await page.setViewportSize({ width: 900, height: 500 });
  await page.goto(`${PREFIX}s/drafts/phoebus-enabled-rule?theme=${theme}`);
  const root = page.locator('.viewer-canvas [data-testid="screen-root"]');
  await expect(root).toHaveAttribute('data-theme', theme);
  return { manual, puts };
}

const node = (page: Page, id: string): Locator =>
  page.locator(`.viewer-canvas [data-node-id="${id}"]`).first();

async function shot(page: Page, name: string) {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

test('a Phoebus screen: the controls an `enabled` rule governs wait for its answer', async ({
  page,
}) => {
  const { manual, puts } = await open(page, 'light');
  const start = page.getByRole('button', { name: 'Start' });
  const speed = node(page, 'speed').locator('input');

  const expectInert = async (reason: string | RegExp) => {
    await expect(start).toHaveAttribute('aria-disabled', 'true');
    await expect(speed).toHaveAttribute('aria-disabled', 'true');
    for (const id of ['start', 'speed']) {
      await expect(node(page, id)).toHaveAttribute('title', reason);
      expect(await cueOutline(node(page, id))).toContain('dashed');
    }
    const box = (await start.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(300);
    await expect(page.getByTestId('canopy-write-confirm')).toHaveCount(0);
    expect(puts.count).toBe(0);
  };

  await expectInert('waiting for an answer from the formula service');
  await expect(node(page, 'start')).toHaveAttribute('title', 'no answer from the formula service', {
    timeout: 6000,
  });
  await expectInert('no answer from the formula service');

  await manual.answer(SAYS_DISABLED);
  await expect.poll(() => cueOutline(node(page, 'start'))).not.toContain('dashed');
  await expect(start).toHaveAttribute('aria-disabled', 'true');

  await manual.answer(SAYS_ENABLED);
  await expect(start).not.toHaveAttribute('aria-disabled', 'true');
  await expect(speed).not.toHaveAttribute('aria-disabled', 'true');
  expect(await cueOutline(node(page, 'start'))).not.toContain('dashed');
  await shot(page, 'phoebus-answered-enabled');
  await start.click();
  await expect(page.getByTestId('canopy-write-confirm')).toBeVisible();
  await page.getByTestId('canopy-write-decline').click();
  expect(puts.count).toBe(0);

  await manual.lose();
  await expectInert(/connection lost/i);
  await shot(page, 'phoebus-lost');
});

test('dark mode: the hover label takes the scheme colours of the mode', async ({ page }) => {
  const { manual } = await open(page, 'dark');
  await manual.answer(SAYS_ENABLED);
  const start = page.getByRole('button', { name: 'Start' });
  await expect(start).not.toHaveAttribute('aria-disabled', 'true');
  await start.hover();
  const label = page.locator('[data-canopy-hover-label]');
  await expect(label).toHaveText('Starts the pump');
  // The scheme the viewer renders with: its dark Background role.
  const config = (await (await page.request.get(`${PREFIX}config.json`)).json()) as {
    colorScheme: { roles: string[]; dark: string[] };
  };
  const hex = config.colorScheme.dark[config.colorScheme.roles.indexOf('Background')]!;
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  await expect(label).toHaveCSS('background-color', `rgb(${n(1)}, ${n(3)}, ${n(5)})`);
  await shot(page, 'phoebus-dark-hover-label');
});
