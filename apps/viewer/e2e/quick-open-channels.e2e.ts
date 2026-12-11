// Quick open's channel search over a production-size channel index (170,576
// channels, about 8 MB): the index loads and is searched in a worker, so the
// page has no long task while it loads, and a channel is found by a fragment.

import { expect, test, type Page } from '@playwright/test';
import { seedTabs } from './dockHelpers';

const PREFIX = '/x/y/';
const CHANNELS = 170_576;

test.describe.configure({ timeout: 30_000 });
test.use({ viewport: { width: 1200, height: 800 } });

/** An index of `CHANNELS` channels over 2,000 screens of the folder `gen`. */
function bigIndex(): string {
  const screens = Array.from({ length: 2_000 }, (_, i) => `ring/s${i}`);
  const channels: Record<string, number[]> = {};
  for (let i = 0; i < CHANNELS; i++) {
    channels[`SR${String(i % 12).padStart(2, '0')}C:BPM${i}:SA:X:Monitor:Value`] = [i % 2_000];
  }
  channels['SR01:QF1:Current'] = [0];
  return JSON.stringify({ version: 1, screens, channels });
}

async function serveLibrary(page: Page) {
  await page.route(`**${PREFIX}drafts/manifest.json`, async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: unknown[] };
    const library = { kind: 'ir', category: 'library', schemaVersion: '1.0' };
    await route.fulfill({
      response,
      json: {
        ...manifest,
        screens: [
          ...manifest.screens,
          {
            ...library,
            id: 'gen/ring/s0',
            title: 'Sector 1 quadrupoles',
            path: 'e2e-panel.screen.json',
          },
        ],
      },
    });
  });
  const body = bigIndex();
  await page
    .context()
    .route('**/library/screens/gen/channel-index.json', (route) =>
      route.fulfill({ body, contentType: 'application/json' })
    );
}

test('finds a channel in a production-size index without a long task on the page @embed', async ({
  page,
}) => {
  await serveLibrary(page);
  await seedTabs(page, { keys: [], active: null });
  await page.goto(`${PREFIX}embed/`);
  await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
  await page.evaluate(() => {
    const longest = { ms: 0 };
    (window as unknown as { longest: typeof longest }).longest = longest;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) longest.ms = Math.max(longest.ms, entry.duration);
    }).observe({ type: 'longtask' });
  });
  const worker = page.waitForEvent('worker');
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.getByRole('combobox', { name: 'Quick open' });
  await expect(input).toBeFocused();
  expect((await worker).url()).toContain('channelIndex.worker');
  await input.pressSequentially('qf1:cur');
  const channels = page.getByRole('group', { name: 'Channels' });
  await expect(channels.getByRole('option')).toHaveCount(1);
  await expect(channels.getByRole('option')).toContainText('SR01:QF1:Current');
  const longest = await page.evaluate(
    () => (window as unknown as { longest: { ms: number } }).longest.ms
  );
  // A long task is one over 50 ms; parsing this index on the page took one.
  expect(longest).toBe(0);
});
