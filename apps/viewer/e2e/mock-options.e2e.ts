// The Hare mock's own options, checked against the built viewer, so the specs
// that lean on them can trust what the mock serves:
//
// - the default: a channel that does not state `writable` is served
//   `writable: null`, as Hare serves a channel whose access it cannot tell
//   (canopy `contracts/pv.py` `writable: bool | None = None`; a PVA channel,
//   a failed cainfo); the entry is operable and drawn without the denied
//   frame, and writes;
// - `writableByDefault`: a converted text entry on a channel that does not
//   state `writable` is served writable and writes;
// - `confirmWrites: false`: a write is sent with no dialog, also after the
//   viewer reads config.json again on a reconnect;
// - the default (`confirmWrites` true): the same write asks first;
// - a `string` channel serves its text;
// - array channels (number, string, enum) serve their arrays as `waveform`
//   (`enum` with choices), with a served `writable` and a served `error`;
// - a `charArray` channel serves its two forms on one socket: text cut at
//   the first NUL in `data`, the bytes in `numbers` once the subscribe asks
//   for them, and no `numbers` after a later subscribe without the option;
// - pushSequenceArrays numbers and paces its arrays;
// - a PUT trace records an array body.
//
// The array and CHAR checks read the frames off a probe socket the page opens
// beside the viewer's own, since only that probe states `charArrays`.
//
// The screen replaces the write-probe draft in transit: no fixture file.

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute, pushSequenceArrays } from './hostFixture';
import { pvMeta, WRITABLE_PV } from './hareFrames';
import type { HareMockOptions, MachineSocket, PvWrites } from './hostFixture';

const PREFIX = '/x/y';
const SCREEN = 'drafts/write-probe';

/** A channel that is not WRITABLE_PV and states nothing about write access. */
const ANY = 'PROBE:ANY';
/** A text channel. */
const TEXT = 'PROBE:TEXT';

const SCREEN_JSON = {
  schemaVersion: '1.0',
  kind: 'screen',
  id: 'write-probe',
  metadata: {
    title: 'Mock options',
    source: { type: 'caqtdm-converter' },
    size: { width: 400, height: 200 },
  },
  macros: [],
  root: {
    id: 'mo-root',
    type: 'absolute-canvas',
    props: { width: 400, height: 200 },
    geometry: { x: 0, y: 0, width: 400, height: 200 },
    children: [
      {
        id: 'mo-entry',
        type: 'pv-text-input',
        props: { pv: ANY },
        geometry: { x: 10, y: 10, width: 140, height: 30 },
      },
      {
        id: 'mo-text',
        type: 'pv-text-input',
        props: { pv: TEXT },
        geometry: { x: 10, y: 60, width: 140, height: 30 },
      },
    ],
  },
};

interface Opened {
  writes: PvWrites;
  socket: MachineSocket;
}

async function open(page: Page, opts: HareMockOptions): Promise<Opened> {
  const socket = await installHareMock(page, {
    ...opts,
    channels: { [TEXT]: { valueKind: 'string', value: 'hello' }, ...opts.channels },
  });
  await page.route(`**/${SCREEN}.screen.json`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: SCREEN_JSON });
  });
  const writes = await installPvWriteRoute(page);
  await page.goto(`${PREFIX}/embed/${SCREEN}`);
  await expect(field(page)).toHaveValue('1.00');
  return { writes, socket };
}

const field = (page: Page): Locator => page.locator('[data-node-id="mo-entry"] input');
const dialog = (page: Page): Locator => page.getByTestId('canopy-write-dialog');

/** Types 7 into the entry and presses Enter. */
async function enter7(page: Page): Promise<void> {
  await field(page).click();
  await field(page).fill('7');
  await field(page).press('Enter');
}

/** Waits long enough for a write the entry might send to reach the route. */
async function settle(page: Page): Promise<void> {
  await page.waitForTimeout(300);
}

test('the default: a channel that states nothing is served writable null, its entry operable and unframed', async ({
  page,
}) => {
  expect(pvMeta(ANY).writable).toBeNull();
  expect(pvMeta(WRITABLE_PV).writable).toBe(true);
  expect(pvMeta(ANY, { writable: false }).writable).toBe(false);
  const { writes } = await open(page, { confirmWrites: false });
  await expect(field(page)).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('[data-node-id="mo-entry"] [data-canopy-read-only]')).toHaveCount(0);
  await enter7(page);
  await expect.poll(() => writes.writes.map((w) => w.pv)).toEqual([ANY]);
});

test('writableByDefault: a converted text entry on any channel is writable', async ({ page }) => {
  const { writes } = await open(page, { writableByDefault: true, confirmWrites: false });
  await expect(field(page)).not.toHaveAttribute('aria-disabled', 'true');
  await enter7(page);
  await expect.poll(() => writes.writes.map((w) => w.pv)).toEqual([ANY]);
});

test('confirmWrites false: a write is sent with no dialog, also after a re-read', async ({
  page,
}) => {
  const { writes, socket } = await open(page, { writableByDefault: true, confirmWrites: false });
  await enter7(page);
  await expect.poll(() => writes.count).toBe(1);
  await expect(dialog(page)).toHaveCount(0);

  // A reconnect makes the viewer read config.json again.
  const reread = page.waitForResponse('**/config.json');
  await socket.close();
  await socket.waitForOpen(2);
  await reread;
  await expect(field(page)).toHaveValue('1.00');
  await enter7(page);
  await expect.poll(() => writes.count).toBe(2);
  await expect(dialog(page)).toHaveCount(0);
});

test('the default asks before a write', async ({ page }) => {
  const { writes } = await open(page, { writableByDefault: true });
  await enter7(page);
  await expect(dialog(page)).toBeVisible();
  await settle(page);
  expect(writes.count, 'nothing sent while the dialog asks').toBe(0);
  await page.getByTestId('canopy-write-confirm').click();
  await expect.poll(() => writes.writes.map((w) => w.pv)).toEqual([ANY]);
});

test('a string channel serves its text', async ({ page }) => {
  await open(page, {});
  await expect(page.locator('[data-node-id="mo-text"] input')).toHaveValue('hello');
});

/** A number array the server cut, read-only as served. */
const WAVE = 'PROBE:WAVE';
/** A string array. */
const SWAVE = 'PROBE:SWAVE';
/** An enum array. */
const EWAVE = 'PROBE:EWAVE';
/** A CA CHAR array with an embedded NUL: "Hi", NUL, "!". */
const CHARS = 'PROBE:CHARS';
const CHAR_BYTES = [72, 105, 0, 33];
/** A sequence-numbered array. */
const SEQ = 'PROBE:SEQ';

const ARRAY_CHANNELS: HareMockOptions['channels'] = {
  [WAVE]: { value: [1.5, 2.5, 3.5], writable: false, error: 'array cut at 3 elements' },
  [SWAVE]: { value: ['a', 'b'], writable: true },
  [EWAVE]: { value: [0, 1], enumChoices: ['Off', 'On'] },
  [CHARS]: { charArray: true, value: CHAR_BYTES, writable: true },
  [SEQ]: { value: [0, 0, 0, 0] },
};

interface Frame {
  type: string;
  data?: Record<string, Record<string, unknown>>;
  meta?: Record<string, Record<string, unknown>>;
  numbers?: Record<string, Record<string, unknown>>;
  count?: number;
  at: number;
}

declare global {
  interface Window {
    __probe?: { ws: WebSocket; frames: Frame[] };
  }
}

/** Opens a second socket to the mock from the page and records every frame it gets. */
async function openProbe(page: Page): Promise<void> {
  await page.evaluate(
    (prefix) =>
      new Promise<void>((resolve, reject) => {
        const url = `${location.origin.replace(/^http/, 'ws')}${prefix}/hare/ws`;
        const ws = new WebSocket(url);
        const frames: Frame[] = [];
        window.__probe = { ws, frames };
        ws.onmessage = (e) =>
          frames.push({ ...(JSON.parse(String(e.data)) as Frame), at: performance.now() });
        ws.onopen = () => resolve();
        ws.onerror = () => reject(new Error('probe socket failed'));
      }),
    PREFIX
  );
}

async function probeSend(page: Page, message: object): Promise<void> {
  await page.evaluate((m) => window.__probe!.ws.send(JSON.stringify(m)), message);
}

async function probeFrames(page: Page, type?: string): Promise<Frame[]> {
  const frames = await page.evaluate(() => window.__probe!.frames);
  return type ? frames.filter((f) => f.type === type) : frames;
}

/** Waits for the probe's `n`-th frame of `type` and returns it. */
async function nthFrame(page: Page, type: string, n: number): Promise<Frame> {
  await expect.poll(async () => (await probeFrames(page, type)).length).toBeGreaterThanOrEqual(n);
  return (await probeFrames(page, type))[n - 1];
}

const withoutTs = (dto: Record<string, unknown> | undefined) => {
  const rest = { ...dto };
  delete rest.tsNs;
  return rest;
};

test('array channels serve their arrays, kinds, served writable and error', async ({ page }) => {
  await open(page, { channels: ARRAY_CHANNELS });
  await openProbe(page);
  await probeSend(page, { type: 'subscribe', pvNames: [WAVE, SWAVE, EWAVE] });
  const initial = await nthFrame(page, 'initial', 1);

  expect(withoutTs(initial.data?.[WAVE])).toEqual({
    pv: WAVE,
    value: [1.5, 2.5, 3.5],
    valueKind: 'waveform',
    severity: 'NO_ALARM',
    alarmStatus: 0,
    connected: true,
    error: 'array cut at 3 elements',
  });
  expect(initial.data?.[SWAVE]).toMatchObject({
    value: ['a', 'b'],
    valueKind: 'waveform',
    error: null,
  });
  expect(initial.data?.[EWAVE]).toMatchObject({ value: [0, 1], valueKind: 'enum' });
  expect(initial.meta?.[WAVE]).toMatchObject({ valueKind: 'waveform', writable: false });
  expect(initial.meta?.[SWAVE]).toMatchObject({ valueKind: 'waveform', writable: true });
  expect(initial.meta?.[EWAVE]).toMatchObject({
    valueKind: 'enum',
    enumChoices: ['Off', 'On'],
    // It states no access: served as Hare serves an unknown one.
    writable: null,
  });
  expect(initial.count).toBe(3);
  expect(initial).not.toHaveProperty('numbers');
});

test('a charArray channel serves text and, to a numbers-form client, its bytes; a plain subscribe drops them', async ({
  page,
}) => {
  const { socket } = await open(page, { channels: ARRAY_CHANNELS });
  await openProbe(page);

  // Numbers form: text in data, bytes in numbers, one meta.
  await probeSend(page, { type: 'subscribe', pvNames: [CHARS, WAVE], charArrays: 'numbers' });
  const upgraded = await nthFrame(page, 'initial', 1);
  const text = {
    pv: CHARS,
    value: 'Hi',
    valueKind: 'string',
    severity: 'NO_ALARM',
    alarmStatus: 0,
    connected: true,
    error: null,
    charArray: true,
  };
  expect(withoutTs(upgraded.data?.[CHARS])).toEqual(text);
  expect(Object.keys(upgraded.numbers ?? {}), 'only the CHAR array rides in numbers').toEqual([
    CHARS,
  ]);
  expect(withoutTs(upgraded.numbers?.[CHARS])).toEqual({
    ...text,
    value: CHAR_BYTES,
    valueKind: 'waveform',
  });
  expect(upgraded.numbers?.[CHARS].tsNs).toBe(upgraded.data?.[CHARS].tsNs);
  expect(Object.keys(upgraded).sort()).toEqual(['at', 'count', 'data', 'meta', 'numbers', 'type']);
  expect(upgraded.meta?.[CHARS]).toMatchObject({ valueKind: 'string', writable: true });

  await socket.update(CHARS, { value: [79, 75, 0, 7] });
  const diff = await nthFrame(page, 'diff', 1);
  expect(diff.data?.[CHARS]).toMatchObject({ value: 'OK', valueKind: 'string' });
  expect(diff.numbers?.[CHARS]).toMatchObject({
    value: [79, 75, 0, 7],
    valueKind: 'waveform',
    charArray: true,
  });
  // canopy's diff carries its count and its own timestamp (hare-char-arrays.json).
  expect(Object.keys(diff).sort()).toEqual(['at', 'count', 'data', 'numbers', 'timestamp', 'type']);

  // The downgrade: the same socket subscribes again without the option.
  await probeSend(page, { type: 'subscribe', pvNames: [CHARS] });
  const downgraded = await nthFrame(page, 'initial', 2);
  expect(downgraded).not.toHaveProperty('numbers');
  expect(downgraded.data?.[CHARS]).toMatchObject({ value: 'OK', valueKind: 'string' });
  expect(downgraded.meta?.[CHARS]).toEqual(upgraded.meta?.[CHARS]);

  await socket.update(CHARS, { value: [65, 0] });
  const plainDiff = await nthFrame(page, 'diff', 2);
  expect(plainDiff).not.toHaveProperty('numbers');
  expect(plainDiff.data?.[CHARS]).toMatchObject({ value: 'A', valueKind: 'string' });
});

test('pushSequenceArrays numbers its arrays in element 0 at the stated rate', async ({ page }) => {
  const { socket } = await open(page, { channels: ARRAY_CHANNELS });
  await openProbe(page);
  await probeSend(page, { type: 'subscribe', pvNames: [SEQ] });
  await nthFrame(page, 'initial', 1);

  const push = pushSequenceArrays(socket, SEQ, { length: 4, rateHz: 20, count: 5 });
  await push.done;
  expect(push.sent).toBe(5);
  await nthFrame(page, 'diff', 5);
  const diffs = (await probeFrames(page, 'diff')).filter((f) => f.data?.[SEQ]);
  expect(diffs.map((f) => f.data?.[SEQ].value)).toEqual([
    [1, 1, 2, 3],
    [2, 1, 2, 3],
    [3, 1, 2, 3],
    [4, 1, 2, 3],
    [5, 1, 2, 3],
  ]);
  expect(diffs.every((f) => f.data?.[SEQ].valueKind === 'waveform')).toBe(true);
  // Four intervals of 50 ms; allow for timer and socket jitter.
  const span = diffs[4].at - diffs[0].at;
  expect(span).toBeGreaterThan(150);
  expect(span).toBeLessThan(1500);
});

test('a PUT trace records an array body', async ({ page }) => {
  const { writes } = await open(page, { channels: ARRAY_CHANNELS });
  await page.evaluate(async (prefix) => {
    await fetch(`${prefix}/hare/v1/pvs/${encodeURIComponent('PROBE:WAVE')}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: [4, 5, 6] }),
    });
  }, PREFIX);
  expect(writes.writes).toEqual([{ pv: WAVE, body: { value: [4, 5, 6] } }]);
});
