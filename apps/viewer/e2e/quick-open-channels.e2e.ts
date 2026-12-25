// Quick open's channel search over a production-size channel index (170,576
// channels, about 8 MB): the index loads and is searched in a worker, so the
// page has no long task while it loads, and a channel is found by a fragment.
//
// The long tasks that count are those overlapping the load: from the index
// response to the shown hit. The page's own mount render may still run when
// the observer attaches, and on a slow host it alone passes 50 ms; it is not
// what this test is about, so a task that ends before the response is left
// out, while one that starts earlier and runs into the load counts.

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

/** A long task on the page, its start as an epoch time in ms. */
interface LongTask {
  start: number;
  duration: number;
  scripts: string[];
}

/** Serves the library; returns the epoch times at which the index was answered. */
async function serveLibrary(page: Page): Promise<number[]> {
  const answered: number[] = [];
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
  await page.context().route('**/library/screens/gen/channel-index.json', (route) => {
    answered.push(Date.now());
    return route.fulfill({ body, contentType: 'application/json' });
  });
  return answered;
}

test('finds a channel in a production-size index without a long task on the page @embed', async ({
  page,
}) => {
  const answered = await serveLibrary(page);
  await seedTabs(page, { keys: [], active: null });
  await page.goto(`${PREFIX}embed/`);
  await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
  // Attached before the press, so a task already running when the load starts
  // is seen too. Each task is kept with its start; a long animation frame adds
  // the scripts that ran in it.
  await page.evaluate(() => {
    const seen = {
      tasks: [] as LongTask[],
      frames: [] as LongTask[],
      observers: [] as PerformanceObserver[],
    };
    (window as unknown as { seen: typeof seen }).seen = seen;
    const keep = (into: LongTask[]) => (list: PerformanceObserverEntryList) => {
      for (const entry of list.getEntries()) {
        const scripts =
          (entry as PerformanceEntry & { scripts?: PerformanceEntry[] }).scripts ?? [];
        into.push({
          start: performance.timeOrigin + entry.startTime,
          duration: entry.duration,
          scripts: scripts.map((script) => {
            const s = script as PerformanceEntry & {
              invoker?: string;
              sourceURL?: string;
              sourceCharPosition?: number;
            };
            return `${s.invoker} at ${String(s.sourceURL).split('/').pop()}:${s.sourceCharPosition} (${Math.round(s.duration)} ms)`;
          }),
        });
      }
    };
    const tasks = new PerformanceObserver(keep(seen.tasks));
    tasks.observe({ type: 'longtask' });
    seen.observers.push(tasks);
    if (PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
      const frames = new PerformanceObserver(keep(seen.frames));
      frames.observe({ type: 'long-animation-frame' });
      seen.observers.push(frames);
    }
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
  const shown = Date.now();
  expect(answered.length, 'the index was asked for').toBeGreaterThan(0);
  const from = Math.min(...answered);
  // takeRecords: a task that ended just now may not have reached its callback.
  const seen = await page.evaluate(() => {
    const s = (
      window as unknown as {
        seen: { tasks: LongTask[]; frames: LongTask[]; observers: PerformanceObserver[] };
      }
    ).seen;
    s.observers.forEach((observer, i) => {
      const rest = observer.takeRecords();
      (i === 0 ? s.tasks : s.frames).push(
        ...rest.map((entry) => ({
          start: performance.timeOrigin + entry.startTime,
          duration: entry.duration,
          scripts: [],
        }))
      );
    });
    return { tasks: s.tasks, frames: s.frames };
  });
  // Date.now() here and performance.timeOrigin + startTime on the page are both
  // the wall clock of one host: the test process and the browser run side by side.
  const overlaps = (task: LongTask) => task.start < shown && task.start + task.duration > from;
  const during = seen.tasks.filter(overlaps);
  const named = during.map((task) => {
    const frame = seen.frames.find(
      (f) => f.start <= task.start + 1 && f.start + f.duration >= task.start + task.duration - 1
    );
    return `${Math.round(task.start - from)} ms after the index response, ${Math.round(task.duration)} ms: ${frame?.scripts.join('; ') || 'no script named'}`;
  });
  // A long task is one over 50 ms; parsing this index on the page takes one.
  expect(named, 'long tasks on the page while the index loads').toEqual([]);
});
