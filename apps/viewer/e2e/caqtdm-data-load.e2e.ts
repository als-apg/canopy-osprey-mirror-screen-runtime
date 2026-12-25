// The load gates of the converted caQtDM data widgets, against the
// built viewer over the Hare mock: 200 updates a second for 5 s (1000 in all)
// into each of the three live widgets, read through the hooks each widget
// root carries (`data-drawn-seq` and its siblings).
//
// - the camera (tests.ui's `cacamera`, w-425; mono, 32-bit integer frames),
//   the per-update waterfall (waterfall.ui's w-002; 256-long arrays) and the
//   scan (tests.ui's `cascan2d`, w-452): sampled every 500 ms without retry,
//   `data-drawn-seq` increases from sample to sample and lags the last array
//   sent by at most 40 updates, and the lag does not grow; at the end, after
//   two rAF callbacks, the drawn array is the last one sent;
// - the camera draws fewer frames than it is sent (latest wins);
// - the per-update waterfall holds exactly its last `rows` (300) arrays, in
//   order, and a 250-array burst into its 300 rows holds all 250;
// - the scan holds every row index with the first array sent for it;
// - the per-period waterfall (w-003, 500 ms, the same channel as w-002) adds
//   one row per period under load, each the latest array at its tick, and
//   repeats the last array once nothing new comes.
//
// The end state is read once the page has received the last array: the
// waterfall and the scan count every array they receive
// (`data-updates-applied`); the camera coalesces, so it is given a quiet
// half-second for the last frame to arrive. Channel data is stated per test.
//
// A failure here is a product defect to report, never an assertion to loosen.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, pushSequenceArrays } from './hostFixture';
import type { MachineSocket, MockChannel } from './hostFixture';
import { installManualEngine } from './formulaEngineMock';
import { clickTab, node } from './screenNodes';

test.describe.configure({ timeout: 90_000 });

const PREFIX = '/x/y/';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const FOLDER = 'caqtdm-pages';

// --- the load -------------------------------------------------------------------

const RATE_HZ = 200;
const SECONDS = 5;
const COUNT = RATE_HZ * SECONDS;
/** How far the drawn array may trail the last one sent, in updates. */
const MAX_LAG = 40;
const SAMPLE_MS = 500;
/** Updates a sample may read either way: two of the sender's 5 ms periods. */
const SAMPLE_JITTER = 2;

// --- screens -------------------------------------------------------------------

type Screen = { root: object };
type ScreenSource = { id: string; json: () => Screen };

const fixture = (id: string): ScreenSource => ({
  id,
  json: () =>
    JSON.parse(
      readFileSync(join(HERE, 'fixtures', 'drafts', FOLDER, `${id}.screen.json`), 'utf8')
    ) as Screen,
});

const TESTS = fixture('tests');
const WATERFALL = fixture('waterfall');
const SOURCES = [TESTS, WATERFALL];

/** Adds the folder's screens to the drafts manifest (the folder is not in it). */
async function routeManifest(page: Page): Promise<void> {
  const entries = SOURCES.map(({ id }) => ({
    id: `${FOLDER}/${id}`,
    kind: 'ir',
    title: `${FOLDER}/${id}`,
    category: 'drafts',
    path: `${FOLDER}/${id}.screen.json`,
    schemaVersion: '1.0',
  }));
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    await route.fulfill({
      response,
      json: { ...manifest, screens: [...manifest.screens, ...entries] },
    });
  });
}

/** The workspace's display mode record (ZoomContext, storageKey under the /x/y mount). */
const ZOOM_MODE_KEY = 'canopy-viewer:zoom-mode:/x/y';

async function open(page: Page, source: ScreenSource): Promise<MachineSocket> {
  await routeManifest(page);
  await page.addInitScript((key) => localStorage.setItem(key, 'actual'), ZOOM_MODE_KEY);
  await installManualEngine(page);
  const socket = await installHareMock(page, { channels: CHANNELS });
  await page.setViewportSize({ width: 1600, height: 1200 });
  const json = source.json();
  await page.route(`**/${FOLDER}/${source.id}.screen.json*`, (route) => route.fulfill({ json }));
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${source.id}`);
  await expect(page.getByTestId('screen-root').first()).toBeVisible();
  return socket;
}

// --- channels -------------------------------------------------------------------

// The camera's frame: 32 x 24 mono samples, element 0 the sequence number,
// the rest a ramp across the 32-bit range (2796203 * 767 < 2^31).
const CAM = 'MTEST-CAQTDM-CAMERA';
const CAM_W = 32;
const CAM_H = 24;
const CAM_STEP = 2_796_203;
const cameraFrame = (seq: number): number[] =>
  Array.from({ length: CAM_W * CAM_H }, (_, k) => (k === 0 ? seq : k * CAM_STEP));

// The scan: 8 points a row, 100 rows, so 1000 arrays fill every row ten times.
const SCAN_W = 8;
const SCAN_H = 100;
const SCAN_DATA = 'TEST:scan1.D01DA';
const SCAN_ROW = 'TEST:scan2.CPT';
const scanRow = (seq: number): number[] =>
  Array.from({ length: SCAN_W }, (_, k) => (k === 0 ? seq : k));

// The waterfall: 256-long arrays, the one served at subscribe numbered 0.
const WAVE = 'ACORF-FILL:UnsortComp';
const WAVE_LEN = 256;
const wave = (seq: number): number[] =>
  Array.from({ length: WAVE_LEN }, (_, k) => (k === 0 ? seq : k));

const CHANNELS: Record<string, MockChannel> = {
  [`${CAM}:FPICTURE`]: { value: cameraFrame(0) },
  [`${CAM}:WIDTH`]: { value: CAM_W },
  [`${CAM}:HEIGHT`]: { value: CAM_H },
  [`${CAM}:CAMERA`]: { value: 0 },
  // The scan's served array, numbered 0, lands on no row: the row index is
  // out of range until the load sets it.
  [SCAN_DATA]: { value: scanRow(0) },
  'TEST:scan1.D03DA': { value: scanRow(0) },
  'TEST:scan1.NPTS': { value: SCAN_W },
  'TEST:scan2.NPTS': { value: SCAN_H },
  [SCAN_ROW]: { value: -1 },
  'TEST:scan2.DATA': { value: 1 },
  [WAVE]: { value: wave(0) },
  'MMAC3:STR:2': { value: wave(0) },
};

// --- helpers -------------------------------------------------------------------

const image = (page: Page, id: string): Locator =>
  node(page, id).locator('[data-widget="live-image"]');
const waterfall = (page: Page, id: string): Locator =>
  node(page, id).locator('[data-widget="waterfall-plot"]');

/** The drawing hooks of a widget root, read in one go. */
interface Hooks {
  applied: number;
  drawn: number;
  drawnSeq: number;
  rowSeqs: string;
  rowsFilled: number;
}

const hooks = (root: Locator): Promise<Hooks> =>
  root.evaluate((el) => {
    const num = (name: string) => Number(el.getAttribute(name) ?? Number.NaN);
    return {
      applied: num('data-updates-applied'),
      drawn: num('data-frames-drawn'),
      drawnSeq: Number(el.getAttribute('data-drawn-seq') || Number.NaN),
      rowSeqs: el.getAttribute('data-row-seqs') ?? '',
      rowsFilled: num('data-rows-filled'),
    };
  });

/** Two rAF callbacks: whatever was received before is drawn after. */
const twoFrames = (page: Page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/** A paced sender: `send(seq)` for seq 1..count, one every 1000 / rateHz ms, the first at once. */
interface Paced {
  readonly sent: number;
  readonly done: Promise<void>;
}

function pace(count: number, send: (seq: number) => void): Paced {
  let sent = 0;
  let finish!: () => void;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const step = () => {
    sent += 1;
    send(sent);
    if (sent >= count) {
      clearInterval(timer);
      finish();
    }
  };
  const timer = setInterval(step, 1000 / RATE_HZ);
  step();
  return {
    get sent() {
      return sent;
    },
    done,
  };
}

interface Sample {
  at: number;
  sent: number;
  hooks: Hooks;
}

/**
 * Reads `root`'s hooks every 500 ms while `stream` runs, once a sample and
 * without retry; the last array sent is read after the hooks, so the lag is
 * never under-counted.
 */
async function sampleWhile(page: Page, stream: Paced, roots: Locator[]): Promise<Sample[][]> {
  const samples: Sample[][] = roots.map(() => []);
  let running = true;
  void stream.done.then(() => {
    running = false;
  });
  while (running) {
    await page.waitForTimeout(SAMPLE_MS);
    if (!running) break;
    for (const [i, root] of roots.entries()) {
      const h = await hooks(root);
      samples[i].push({ at: Date.now(), sent: stream.sent, hooks: h });
    }
  }
  return samples;
}

/** The drawn array increases and trails the last one sent by at most 40, not growing. */
function expectKeepsUp(name: string, samples: Sample[]): void {
  const lags = samples.map((s) => s.sent - s.hooks.drawnSeq);
  const seqs = samples.map((s) => s.hooks.drawnSeq);
  const what = `${name}: drawn ${seqs.join(',')}; lag ${lags.join(',')}`;
  expect(samples.length, `${what}: sampled through the load`).toBeGreaterThanOrEqual(
    SECONDS * (1000 / SAMPLE_MS) - 2
  );
  for (let i = 1; i < seqs.length; i++) {
    expect(seqs[i], `${what}: sample ${i} drew a newer array`).toBeGreaterThan(seqs[i - 1]);
  }
  for (const lag of lags) expect(lag, `${what}: within ${MAX_LAG}`).toBeLessThanOrEqual(MAX_LAG);
  // Not growing: on average the later half trails no further than the earlier
  // half did. The sender's 5 ms clock and the sampling instant are not in step,
  // so one sample reads up to SAMPLE_JITTER updates either way; a backlog that
  // builds up grows past that within the run.
  const half = Math.floor(lags.length / 2);
  const earlier = mean(lags.slice(0, half));
  const later = mean(lags.slice(half));
  expect(later, `${what}: the lag does not grow`).toBeLessThanOrEqual(earlier + SAMPLE_JITTER);
}

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

// --- the gates -------------------------------------------------------------------

test.describe('caQtDM data widgets under load', () => {
  test('the camera keeps up with 200 frames a second, drawing fewer than it is sent', async ({
    page,
  }) => {
    const socket = await open(page, TESTS);
    await clickTab(page, 'w-002', 1);
    await clickTab(page, 'w-216', 13);
    const root = image(page, 'w-425');
    await expect(root).toHaveAttribute('data-frame', 'image');
    await expect(root).toHaveAttribute('data-drawn-seq', '0');
    const before = await hooks(root);

    const stream = pace(COUNT, (seq) => {
      void socket.update(`${CAM}:FPICTURE`, { value: cameraFrame(seq) }).catch(() => undefined);
    });
    const [samples] = await sampleWhile(page, stream, [root]);
    await stream.done;
    expectKeepsUp('camera', samples);

    // The last frame's quiet half-second in transit, then two frames.
    await page.waitForTimeout(500);
    await twoFrames(page);
    const end = await hooks(root);
    expect(end.drawnSeq, 'the last frame sent is drawn').toBe(COUNT);
    const drawn = end.drawn - before.drawn;
    expect(drawn, 'frames are drawn').toBeGreaterThan(0);
    expect(drawn, `latest wins: ${drawn} drawn of ${COUNT} sent`).toBeLessThan(COUNT);
    await expect(root).toHaveAttribute('data-frame', 'image');
  });

  test('the per-update waterfall keeps its last 300 rows; the per-period one adds a row a period', async ({
    page,
  }) => {
    const socket = await open(page, WATERFALL);
    const monitor = waterfall(page, 'w-002');
    const period = waterfall(page, 'w-003');
    await expect(monitor).toHaveAttribute('data-row-seqs', '0');
    await expect(monitor).toHaveAttribute('data-drawn-seq', '0');
    const start = await hooks(monitor);

    const push = pushSequenceArrays(socket, WAVE, {
      length: WAVE_LEN,
      rateHz: RATE_HZ,
      count: COUNT,
    });
    const [samples, periodSamples] = await sampleWhile(page, push, [monitor, period]);
    await push.done;
    expectKeepsUp('per-update waterfall', samples);

    // Every array is received (the served one counted too), then drawn.
    await expect
      .poll(async () => (await hooks(monitor)).applied, 'every array received')
      .toBe(start.applied + COUNT);
    await twoFrames(page);
    const end = await hooks(monitor);
    expect(end.drawnSeq, 'the last array sent is drawn').toBe(COUNT);
    const last300 = Array.from({ length: 300 }, (_, i) => COUNT - 299 + i).join(',');
    expect(end.rowSeqs, 'exactly the last 300 arrays, oldest first').toBe(last300);

    // One row per elapsed period, each the latest array at its tick.
    const rows = (s: Sample) =>
      s.hooks.rowSeqs === '' ? [] : s.hooks.rowSeqs.split(',').map(Number);
    const first = periodSamples[0];
    const lastLoad = periodSamples[periodSamples.length - 1];
    const periods = Math.round((lastLoad.at - first.at) / 500);
    const added = rows(lastLoad).length - rows(first).length;
    expect(added, `${added} rows in ${periods} periods`).toBeGreaterThanOrEqual(periods - 1);
    expect(added, `${added} rows in ${periods} periods`).toBeLessThanOrEqual(periods + 1);
    const underLoad = rows(lastLoad).slice(rows(first).length);
    for (let i = 1; i < underLoad.length; i++) {
      expect(
        underLoad[i],
        `period rows ${underLoad.join(',')}: a newer array each tick`
      ).toBeGreaterThan(underLoad[i - 1]);
    }
    // Nothing new comes: each period adds the last array again.
    const quietFrom = await hooks(period);
    const t0 = Date.now();
    await page.waitForTimeout(2_000);
    const quiet = await hooks(period);
    const quietPeriods = Math.round((Date.now() - t0) / 500);
    const repeated = quiet.rowSeqs
      .split(',')
      .map(Number)
      .slice(quietFrom.rowSeqs.split(',').length);
    expect(
      repeated.length,
      `${repeated.join(',')} in ${quietPeriods} quiet periods`
    ).toBeGreaterThanOrEqual(quietPeriods - 1);
    expect(repeated.length).toBeLessThanOrEqual(quietPeriods + 1);
    expect(repeated, 'the last array, repeated').toEqual(repeated.map(() => COUNT));
  });

  test('a 250-array burst into 300 rows holds all 250', async ({ page }) => {
    const socket = await open(page, WATERFALL);
    const monitor = waterfall(page, 'w-002');
    await expect(monitor).toHaveAttribute('data-row-seqs', '0');
    for (let seq = 1; seq <= 250; seq++) await socket.update(WAVE, { value: wave(seq) });
    await expect.poll(async () => (await hooks(monitor)).applied, 'every array received').toBe(251);
    await twoFrames(page);
    const end = await hooks(monitor);
    const all = Array.from({ length: 251 }, (_, i) => i).join(',');
    expect(end.rowSeqs, 'the served array and all 250, oldest first').toBe(all);
    expect(end.drawnSeq).toBe(250);
  });

  test('the scan keeps up with 200 rows a second and holds every row with its first array', async ({
    page,
  }) => {
    const socket = await open(page, TESTS);
    await clickTab(page, 'w-002', 1);
    await clickTab(page, 'w-216', 14);
    const root = image(page, 'w-452');
    await expect(root).toBeVisible();
    await expect(root).toHaveAttribute('data-updates-applied', '1');
    await expect(root).toHaveAttribute('data-rows-filled', '0');

    // Array `seq` goes to row (seq - 1) mod 100: the row index first, then the array.
    const stream = pace(COUNT, (seq) => {
      void socket.update(SCAN_ROW, { value: (seq - 1) % SCAN_H }).catch(() => undefined);
      void socket.update(SCAN_DATA, { value: scanRow(seq) }).catch(() => undefined);
    });
    const [samples] = await sampleWhile(page, stream, [root]);
    await stream.done;
    expectKeepsUp('scan', samples);

    await expect
      .poll(async () => (await hooks(root)).applied, 'every array received')
      .toBe(1 + COUNT);
    await twoFrames(page);
    const end = await hooks(root);
    expect(end.drawnSeq, 'the last array sent is drawn').toBe(COUNT);
    expect(end.rowsFilled).toBe(SCAN_H);
    const firsts = Array.from({ length: SCAN_H }, (_, i) => `${i}:${i + 1}`).join(',');
    expect(end.rowSeqs, 'every row index with its first array').toBe(firsts);
  });
});
