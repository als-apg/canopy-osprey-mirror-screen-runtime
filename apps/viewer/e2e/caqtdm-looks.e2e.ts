// The caQtDM looks, checked in the browser on the converted caQtDM
// fixtures (fixtures/drafts/caqtdm-pages, see fixtures/SOURCES.md): the
// construct screens made for these fields, caQtDM_Tests/tests.ui,
// TST-CAQTDM-MAIN.ui, camera.ui, CameraExpert.ui, multisoftpv.ui and the
// earlier construct screens, fed by the Hare websocket mock.
//
// Styles, axes and formats (plots-styles, plots-axes, gauges-formats, tests.ui):
// - a caCartesianPlot curve per style (NoCurve, Lines, Sticks, Steps, Dots,
//   FillUnder, HorizontalSticks) and per symbol, the legend, a scaled symbol;
// - caStripPlot FillUnder;
// - the logarithmic Y axis and the X title ([kv]) of tests.ui's plot, the
//   strip chart's time title;
// - X limits from the curve's channel (0..50 until it connects, then its
//   display limits), Y limits from two limit channels, and a live X limit
//   change through the mock;
// - the time X axis (hh:mm:ss over dd-MM-yy, `ticks` + 1 labels);
// - each strip `timeAxis`: elapsed minutes in `xTicks` steps, and the clock
//   forms (`clock`, `clockFixed`) labelled hh:mm:ss;
// - a gauge `eng` format (positive and negative) and a literal format.
// Acquisition and gauges (plots-trigger-erase and its included screen, gauges-value-peak):
// - a triggered plot redraws only on its trigger, capped by its count
//   channel; a count channel below 0.5 leaves the cap;
// - an erase under `ifZero` and under `ifNotZero`;
// - a numeric count on an array curve; `stopAtCount` and `lastCount` (and no
//   plotMode) on a scalar curve;
// - two plots of one align group in one window, one of them in an included
//   screen, share their left axis width;
// - a strip chart without its time axis;
// - a tank's value text, and its peak line falling after a drop;
// - an outside-scale meter;
// - caMimeDisplay's original icon.
// Also: the vector-calc tables read values; the caQtDM source looks reach
// caQtDM nodes and leave PyDM and Phoebus nodes of the same IR types as
// before; and the looks of the converted screens (radio fit and border, entry
// fit and frame, gauge ticks, outline and full face, caLed gradient, sunken
// caBitnames, the double tab bar, rich-text runs, the checkbox base box, the qt
// group frame, the white disconnected wheel). Each test also saves a screenshot
// for the manual look check.
//
// A failure here is a product defect to report, never an assertion to loosen.

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, sendUpdate } from './hostFixture';
import type { MachineSocket, MockChannel } from './hostFixture';
import { installManualEngine } from './formulaEngineMock';
import type { ManualEngine } from './formulaEngineMock';

test.describe.configure({ timeout: 90_000 });
// Clock labels are stated in UTC.
test.use({ timezoneId: 'UTC' });

const PREFIX = '/x/y/';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const DRAFTS = join(HERE, 'fixtures', 'drafts');
const FOLDER = 'caqtdm-pages';

// --- screens -----------------------------------------------------------------------

type Json = Record<string, unknown>;

/** The caqtdm-pages screens as drafts manifest entries (the folder is not in the manifest). */
function folderEntries(): Json[] {
  const out: Json[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, e.name);
      if (e.isDirectory()) walk(path);
      else if (e.name.endsWith('.screen.json')) {
        const rel = relative(DRAFTS, path).split('\\').join('/');
        const id = rel.slice(0, -'.screen.json'.length);
        out.push({
          id,
          kind: 'ir',
          title: id,
          category: 'drafts',
          path: rel,
          schemaVersion: '1.0',
        });
      }
    }
  };
  walk(join(DRAFTS, FOLDER));
  return out;
}

const ENTRIES = folderEntries();

/** A fixture read from disk, so a test can serve it with its channels swapped. */
const fixture = (id: string): Json =>
  JSON.parse(readFileSync(join(DRAFTS, FOLDER, `${id}.screen.json`), 'utf8')) as Json;

/** `screen` with each exactly-named channel in `swap` renamed (a local becomes a mock channel). */
function swapChannels(screen: Json, swap: Record<string, string>): Json {
  let text = JSON.stringify(screen);
  for (const [from, to] of Object.entries(swap)) text = text.split(`"${from}"`).join(`"${to}"`);
  return JSON.parse(text) as Json;
}

/** Every node of `screen`, by id. */
function nodesOf(screen: Json): Map<string, Json> {
  const out = new Map<string, Json>();
  const walk = (n: unknown) => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n !== null && typeof n === 'object') {
      const o = n as Json;
      if (typeof o.id === 'string' && typeof o.type === 'string') out.set(o.id, o);
      for (const [k, v] of Object.entries(o)) if (k !== 'props') walk(v);
    }
  };
  walk(screen);
  return out;
}

interface Opened {
  socket: MachineSocket;
  engine: ManualEngine;
}

/**
 * Opens drafts/caqtdm-pages/<id> in hare mode with `channels`; `served` replaces
 * screens by id (a fixture with swapped channels, or a construct screen).
 */
async function open(
  page: Page,
  id: string,
  channels: Record<string, MockChannel>,
  query = '',
  served: Record<string, Json> = {}
): Promise<Opened> {
  const extra = Object.keys(served)
    .filter((sid) => !ENTRIES.some((e) => e.id === `${FOLDER}/${sid}`))
    .map((sid) => ({
      id: `${FOLDER}/${sid}`,
      kind: 'ir',
      title: sid,
      category: 'drafts',
      path: `${FOLDER}/${sid}.screen.json`,
      schemaVersion: '1.0',
    }));
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    await route.fulfill({
      response,
      json: { ...manifest, screens: [...manifest.screens, ...ENTRIES, ...extra] },
    });
  });
  for (const [sid, json] of Object.entries(served)) {
    await page.route(`**/${FOLDER}/${sid}.screen.json`, (route) => route.fulfill({ json }));
  }
  const engine = await installManualEngine(page);
  const socket = await installHareMock(page, { channels });
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${id}${query}`);
  await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
  return { socket, engine };
}

/** The top-level node `id` (an included screen's copy carries a non-empty data-instance). */
const node = (page: Page, id: string): Locator =>
  page
    .locator(
      `[data-node-id="${id}"][data-instance=""], [data-node-id="${id}"]:not([data-instance])`
    )
    .first();

/** Node `id` inside an included screen. */
const included = (page: Page, id: string): Locator =>
  page.locator(`[data-node-id="${id}"][data-instance]:not([data-instance=""])`).first();

async function clickTab(page: Page, id: string, index: number): Promise<void> {
  const tab = node(page, id)
    .locator('[data-tab-pages]')
    .first()
    .locator(':scope > [data-tab-bar] [role="tab"]')
    .nth(index);
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });
}

const disconnect = (socket: MachineSocket, pv: string) =>
  sendUpdate(socket, pv, 0, { severity: 'INVALID', connected: false });

const array = (value: number[], extra: MockChannel = {}): MockChannel =>
  ({ value, valueKind: 'array', ...extra }) as MockChannel;

// --- chart reading -------------------------------------------------------------------

/** The texts of a node's SVG <text> elements, in document order. */
const svgTexts = (target: Locator): Promise<string[]> =>
  target.locator('svg text').evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()));

interface SeriesPath {
  d: string;
  stroke: string | null;
  fill: string | null;
  width: string | null;
}

/**
 * The data paths of a plot: no transform (legend items and symbols have one),
 * no dash (grid), not the axis colour, not the plot background rectangle.
 */
const seriesPaths = (target: Locator): Promise<SeriesPath[]> =>
  target.locator('svg path').evaluateAll((els) =>
    els
      .filter((e) => !e.hasAttribute('transform') && !e.hasAttribute('stroke-dasharray'))
      .map((e) => ({
        d: e.getAttribute('d') ?? '',
        stroke: e.getAttribute('stroke'),
        fill: e.getAttribute('fill'),
        width: e.getAttribute('stroke-width'),
      }))
      .filter((p) => !/l[\d.]+ 0l0 [\d.]+l-[\d.]+ 0Z$/.test(p.d))
      .filter((p) => !(p.stroke === '#000000' && p.fill === 'none' && p.width === null))
  );

/** The points of an SVG path `d`, as [x, y] pairs. */
function pathPoints(d: string): { move: boolean; x: number; y: number }[] {
  const out: { move: boolean; x: number; y: number }[] = [];
  for (const m of d.matchAll(/([ML])(-?[\d.]+)[ ,](-?[\d.]+)/g)) {
    out.push({ move: m[1] === 'M', x: Number(m[2]), y: Number(m[3]) });
  }
  return out;
}

/** The segments of an SVG path `d` (each a move and its lines), drawn ones only. */
function segments(d: string): { x: number; y: number }[][] {
  const out: { x: number; y: number }[][] = [];
  for (const p of pathPoints(d)) {
    if (p.move) out.push([]);
    out[out.length - 1]!.push({ x: p.x, y: p.y });
  }
  return out.filter((s) => s.length > 1);
}

/** The series symbols of a plot (ECharts places each by a matrix transform). */
const symbols = (target: Locator) =>
  target.locator('svg path[transform^="matrix"]').evaluateAll((els) =>
    els.map((e) => ({
      d: e.getAttribute('d') ?? '',
      fill: e.getAttribute('fill'),
      stroke: e.getAttribute('stroke'),
      scale: Number((/^matrix\(([-\d.]+)/.exec(e.getAttribute('transform') ?? '') ?? [])[1]),
    }))
  );

/** The stroked line of a plot's only curve: its points. */
async function curvePoints(target: Locator): Promise<number> {
  const lines = (await seriesPaths(target)).filter(
    (p) => p.fill === 'none' && p.stroke !== null && p.stroke !== '#000000'
  );
  if (lines.length === 0) return 0;
  return pathPoints(lines[0]!.d).length;
}

/** The left edge of a plot's grid (its background rectangle). */
const plotLeft = (target: Locator): Promise<number> =>
  target.locator('svg path').evaluateAll((els) => {
    for (const e of els) {
      const m = /^M(-?[\d.]+) [\d.]+l[\d.]+ 0l0 [\d.]+l-[\d.]+ 0Z$/.exec(e.getAttribute('d') ?? '');
      if (m && !e.hasAttribute('transform')) return Number(m[1]);
    }
    return Number.NaN;
  });

const CLOCK = /^\d\d:\d\d:\d\d$/;

// --- curve styles, symbols, legend ------------------------------------

test('each caCartesianPlot curve style and symbol, the legend and a FillUnder strip', async ({
  page,
}) => {
  // The six locals become mock arrays, so each style has more than one point.
  const ys: Record<string, number[]> = {};
  const swap: Record<string, string> = {};
  const channels: Record<string, MockChannel> = {};
  for (let k = 1; k <= 6; k += 1) {
    ys[k] = [k, k + 4, k + 2, k + 6];
    swap[`loc://fxy${k}`] = `FX:Y${k}`;
    channels[`FX:Y${k}`] = array(ys[k]!);
  }
  const screen = swapChannels(fixture('plots-styles'), swap);
  // The strip chart's traces are scalars.
  const strip = nodesOf(screen).get('w-013')!.props as { traces: { pv: string }[] };
  strip.traces[0]!.pv = 'FX:S1';
  strip.traces[1]!.pv = 'FX:S2';
  channels['FX:S1'] = { value: 4 };
  channels['FX:S2'] = { value: 6 };
  await open(page, 'plots-styles', channels, '', { 'plots-styles': screen });

  // Every plot draws its legend: one entry per curve, by curve name. caQtDM
  // names a curve "X / Y", so a curve with no X channel reads " / Y"
  // (cacartesianplot.cpp:209-212); the texts are read trimmed.
  for (const [id, n] of [
    ['w-008', 5],
    ['w-009', 4],
    ['w-010', 6],
    ['w-011', 6],
    ['w-012', 4],
  ] as const) {
    await expect
      .poll(() => svgTexts(node(page, id)))
      .toEqual(expect.arrayContaining(Array.from({ length: n }, (_, i) => `/ fxy${i + 1}`)));
  }

  // Each plot draws its curves as their arrays arrive, so its checks run until
  // all of them hold.

  // Styles NoCurve..Dots.
  const styles = node(page, 'w-008');
  await expect(async () => {
    const paths = await seriesPaths(styles);
    const byStroke = (c: string) => paths.filter((p) => p.stroke === c);
    // NoCurve: no line and no symbol.
    expect(byStroke('#ff0000')).toHaveLength(0);
    expect((await symbols(styles)).filter((s) => s.fill === '#ff0000')).toHaveLength(0);
    // Lines: one polyline through the four points.
    expect(byStroke('#00a000').map((p) => pathPoints(p.d).length)).toContain(4);
    // Sticks: a vertical stick per point, from the X axis.
    const sticks = segments(byStroke('#0000ff')[0]!.d);
    expect(sticks).toHaveLength(4);
    const baseline = sticks[0]![0]!.y;
    for (const [a, b] of sticks) {
      expect(a!.x).toBeCloseTo(b!.x, 3);
      expect(a!.y).toBeCloseTo(baseline, 3);
      expect(b!.y).toBeLessThan(a!.y);
    }
    // Steps: each value held until the next, so 2n - 1 corners.
    expect(pathPoints(byStroke('#c800c8')[0]!.d)).toHaveLength(7);
    // Dots: a square per point and no line.
    expect(byStroke('#00a0a0')).toHaveLength(0);
    const dots = (await symbols(styles)).filter((s) => s.fill === '#00a0a0');
    expect(dots).toHaveLength(4);
    expect(dots[0]!.d).toMatch(/l2 0l0 2/);
  }).toPass({ timeout: 10_000 });

  // Styles FillUnder..FatDots.
  const fills = node(page, 'w-009');
  await expect(async () => {
    const fillPaths = await seriesPaths(fills);
    // FillUnder: the area under the curve in the curve colour, outlined in the
    // plot's foreground colour.
    expect(fillPaths.filter((p) => p.fill === '#ff0000').length).toBeGreaterThan(0);
    expect(fillPaths.some((p) => p.stroke === '#000000' && p.width === '2')).toBe(true);
    // Lines at width 1.
    expect(fillPaths.some((p) => p.stroke === '#00a000')).toBe(true);
    // HorizontalSticks: a horizontal stick per point, from the Y axis.
    // The first point sits at x = 0, so its stick has no length.
    const hsticks = segments(fillPaths.find((p) => p.stroke === '#0000ff')!.d);
    expect(hsticks).toHaveLength(3);
    const yAxisX = hsticks[0]![0]!.x;
    for (const [a, b] of hsticks) {
      expect(a!.y).toBeCloseTo(b!.y, 3);
      expect(a!.x).toBeCloseTo(yAxisX, 3);
      expect(b!.x).toBeGreaterThan(a!.x);
    }
    // FatDots: squares at symbolSize 3.
    const fat = (await symbols(fills)).filter((s) => s.fill === '#c800c8');
    expect(fat).toHaveLength(4);
    expect(fat[0]!.scale).toBeCloseTo(1.5, 3);
  }).toPass({ timeout: 10_000 });

  // Symbols: every named symbol draws a mark in its curve's colour, and two
  // different names draw two different marks.
  const colours = ['#ff0000', '#00a000', '#0000ff', '#c800c8', '#00a0a0', '#a07800'];
  const props = nodesOf(screen);
  for (const id of ['w-010', 'w-011', 'w-012']) {
    const curves = (props.get(id)!.props as { curves: { symbol: string; symbolSize?: number }[] })
      .curves;
    await expect(async () => {
      const marks = await symbols(node(page, id));
      const shapeOf = new Map<string, string>();
      curves.forEach((c, i) => {
        const own = marks.filter((m) => m.fill === colours[i] || m.stroke === colours[i]);
        if (c.symbol === 'none') {
          expect(own, `${id} curve ${i + 1} draws no symbol`).toHaveLength(0);
          return;
        }
        expect(own, `${id} curve ${i + 1} (${c.symbol}) marks each point`).toHaveLength(4);
        expect(own[0]!.scale, `${id} ${c.symbol} at its size`).toBeCloseTo(
          (c.symbolSize ?? 0) / 2,
          3
        );
        shapeOf.set(c.symbol, own[0]!.d);
      });
      const names = [...shapeOf.keys()];
      expect(new Set(names.map((n) => shapeOf.get(n))).size, `${id}: ${names.join(', ')}`).toBe(
        names.length
      );
    }).toPass({ timeout: 10_000 });
  }
  // The scaled plot draws its lines at width 5.
  await expect
    .poll(async () => (await seriesPaths(node(page, 'w-012'))).some((p) => p.width === '5'))
    .toBe(true);

  // Strip FillUnder: the first trace fills under its line.
  const stripNode = node(page, 'w-013');
  await expect
    .poll(async () =>
      (await seriesPaths(stripNode)).some(
        (p) => p.fill !== null && p.fill !== 'none' && /Z$/.test(p.d)
      )
    )
    .toBe(true);
  // caStripPlot antialiases a fill curve, its edge and its area, and draws a
  // plain curve without (castripplot.cpp:1486-1492; qwt_plot_curve.cpp:1107).
  const rendering = () =>
    stripNode.locator('svg path:not([transform])').evaluateAll((els) =>
      els.map((e) => ({
        stroke: e.getAttribute('stroke'),
        fill: e.getAttribute('fill'),
        rendering: getComputedStyle(e).shapeRendering,
      }))
    );
  await expect
    .poll(async () => (await rendering()).filter((p) => p.stroke === '#ff0000').length)
    .toBeGreaterThan(0);
  const drawn = await rendering();
  for (const p of drawn.filter((q) => q.stroke === '#ff0000' && q.fill === 'none')) {
    expect(p.rendering, 'the plain curve').toBe('crispedges');
  }
  const white = drawn.filter((q) => q.stroke === '#ffffff' || q.fill === '#ffffff');
  expect(white.length).toBeGreaterThan(0);
  for (const p of white) expect(p.rendering, `the fill curve ${p.fill}`).toBe('auto');
  // On a fixed scale caStripPlot's legend adds the limits in use, here the
  // channel's (legendText, castripplot.cpp:716-740).
  await expect
    .poll(() => svgTexts(stripNode))
    .toEqual(expect.arrayContaining(['fxy1 [0,10]', 'fxy2 [0,10]']));
  await shot(page, 'styles');
});

// --- axes and limits --------------------------------------------------

const AXES: Record<string, MockChannel> = {
  'FX:X': array([0, 10, 20, 30], { displayLow: 0, displayHigh: 200 }),
  'FX:Y': array([1, 2, 3, 4]),
  'FX:YLO': { value: -5 },
  'FX:YHI': { value: 15 },
  'FX:WAVE': array([1, 5, 3, 8]),
  'FX:X2': { value: 100 },
  'FX:Y2': { value: 0.5 },
  'FX:XLO': { value: 50 },
  'FX:XHI': { value: 150 },
  'FX:T': { value: Date.UTC(2026, 11, 18, 12, 0, 0) },
  'FX:V': { value: 3 },
  'FX:CURRENT': { value: 40 },
};

/** The numeric labels of a plot's X axis (the labels under the plot area, left to right). */
const xLabels = (target: Locator): Promise<string[]> =>
  target.locator('svg text[text-anchor="middle"][y]').evaluateAll((els) =>
    // The plot title is centred too; it alone preserves its spaces.
    els.filter((e) => !e.hasAttribute('xml:space')).map((e) => (e.textContent ?? '').trim())
  );
const yLabels = (target: Locator): Promise<string[]> =>
  target
    .locator('svg text[text-anchor="end"]')
    .evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()));

test('channel limits, limit channels and a live limit change, the time X axis, each strip timeAxis', async ({
  page,
}) => {
  const { socket } = await open(page, 'plots-axes', AXES, '?P=FX');

  // X from the curve's channel: its display limits once it connects, in the
  // stated four steps; Y from its two limit channels.
  const limits = node(page, 'w-002');
  await expect.poll(() => xLabels(limits)).toEqual(['0', '50', '100', '150', '200']);
  await expect.poll(() => yLabels(limits)).toEqual(['-5', '0', '5', '10', '15']);

  // Limit channels on X move the axis while it runs, Y keeps its stated -1..1.
  const live = node(page, 'w-005');
  await expect.poll(() => yLabels(live)).toEqual(['-1', '-0.5', '0', '0.5', '1']);
  const ends = async () => (await xLabels(live)).map(Number);
  await expect.poll(async () => Math.max(...(await ends()))).toBeLessThanOrEqual(150);
  await expect.poll(async () => Math.min(...(await ends()))).toBeGreaterThanOrEqual(50);
  await socket.update('FX:XHI', { value: 400 });
  await expect.poll(async () => Math.max(...(await ends()))).toBeGreaterThan(150);
  expect(Math.max(...(await ends()))).toBeLessThanOrEqual(400);
  expect(Math.min(...(await ends()))).toBeGreaterThanOrEqual(50);

  // The time X axis: ticks + 1 labels, each hh:mm:ss over dd-MM-yy.
  const time = node(page, 'w-006');
  await expect.poll(async () => (await xLabels(time)).length).toBe(8);
  const timeLabels = await xLabels(time);
  for (let i = 0; i < timeLabels.length; i += 2) {
    expect(timeLabels[i]).toMatch(CLOCK);
    expect(timeLabels[i + 1]).toMatch(/^\d\d-\d\d-\d\d$/);
  }

  // Elapsed minutes over 300 s in four steps.
  await expect
    .poll(() => xLabels(node(page, 'w-007')))
    .toEqual(['-5', '-3.75', '-2.5', '-1.25', '0']);
  // clockFixed over 0.5 s with one step: a wall-clock label.
  await expect
    .poll(async () => (await svgTexts(node(page, 'w-008'))).filter((t) => CLOCK.test(t)).length)
    .toBeGreaterThan(0);
  await shot(page, 'axes');
});

test('tests.ui plot log axis, X title and legend; strip time title and clock labels', async ({
  page,
}) => {
  await open(page, 'tests', {
    'ACM:TEST:DOUBLE_WAVE': array([0.05, 0.5, 5]),
    'ACM:TEST:DOUBLE_WAVEX': array([1, 2, 3]),
    'ACM:COUNT:1': { value: 3 },
    'ACM:TEST:AO': { value: 0.5 },
  });
  await clickTab(page, 'w-002', 1);
  await clickTab(page, 'w-216', 8);
  const plot = node(page, 'w-375');
  // Log Y from 0.01 to 10: decades.
  await expect
    .poll(() => yLabels(plot))
    .toEqual(expect.arrayContaining(['0.01', '0.1', '1', '10']));
  const texts = await svgTexts(plot);
  expect(texts).toEqual(expect.arrayContaining(['[kv]', 'uA']));
  expect(texts.some((t) => t.startsWith('ACM:TEST:DOUBLE_WAVEX'))).toBe(true);
  await shot(page, 'tests-plot');

  await clickTab(page, 'w-216', 9);
  const strip = node(page, 'w-399');
  await expect.poll(() => svgTexts(strip)).toEqual(expect.arrayContaining(['[time]', '[counts]']));
  await expect
    .poll(async () => (await svgTexts(strip)).filter((t) => CLOCK.test(t)).length)
    .toBeGreaterThan(0);
  await shot(page, 'tests-strip');
});

// --- .ui frames drawn as Qt draws them ------------------------------------------------

/** The colour of the page pixel at (x, y), read from a one-pixel screenshot. */
async function pixel(page: Page, x: number, y: number): Promise<number[]> {
  const png = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, png.toString('base64'));
}

test("a caNumeric's and a QTextBrowser's StyledPanel frame: Fusion's 1 px line, over the widget", async ({
  page,
}) => {
  // tests.ui caNumeric_5 (StyledPanel, Plain, lineWidth 3) and the QTextBrowser:
  // Fusion draws a StyledPanel as one 1 px rectangle in #b8b8b8 whatever its
  // shadow and lineWidth (qfusionstyle.cpp:601-614), around the contents. The
  // digit wheel's buttons fill the node, so the outline is a layer over them.
  // At actual size (scale 1), so each 1 px edge is one device pixel.
  await page.addInitScript(
    (key) => localStorage.setItem(key, 'actual'),
    'canopy-viewer:zoom-mode:/x/y'
  );
  await open(page, 'tests', {});
  await clickTab(page, 'w-002', 0);
  await clickTab(page, 'w-004', 8);
  const FUSION = 0xb8;
  const wheel = node(page, 'w-146');
  const layer = wheel.locator(':scope > [data-outline-resting]');
  await expect(layer).toHaveCSS('outline', 'rgb(184, 184, 184) solid 1px');
  expect(
    await wheel.evaluate((el) => el.lastElementChild?.hasAttribute('data-outline-resting'))
  ).toBe(true);
  const box = (await wheel.boundingBox())!;
  const top = await pixel(page, Math.round(box.x + box.width / 2), Math.floor(box.y));
  const left = await pixel(page, Math.floor(box.x), Math.round(box.y + box.height / 2));
  for (const [edge, rgb] of [
    ['top', top],
    ['left', left],
  ] as const) {
    for (const c of rgb)
      expect(Math.abs(c - FUSION), `${edge} edge ${rgb}`).toBeLessThanOrEqual(24);
  }
  await shot(page, 'frame-canumeric');

  await clickTab(page, 'w-002', 9);
  const browser = node(page, 'w-890');
  await expect(browser.locator(':scope > [data-outline-resting]')).toHaveCSS(
    'outline',
    'rgb(184, 184, 184) solid 1px'
  );
  const b = (await browser.boundingBox())!;
  const edge = await pixel(page, Math.round(b.x + b.width / 2), Math.floor(b.y));
  for (const c of edge)
    expect(Math.abs(c - FUSION), `QTextBrowser top edge ${edge}`).toBeLessThanOrEqual(24);
  await shot(page, 'frame-text-browser');
});

// --- gauge format -----------------------------------------------------

test('gauge eng and literal formats on the meter and tank', async ({ page }) => {
  await open(page, 'gauges-formats', {});
  const value = (id: string) => node(page, id).locator('.carbon-pv-meter__value');
  const meterLabels = (id: string) =>
    node(page, id).locator('.carbon-pv-meter__label').allTextContents();
  // The tanks here are caLinearGauges (scaleDivisions): each label is a text
  // drawn at its tick (drawLabels, cagauge.cpp:354-420).
  const tankLabels = async (id: string) =>
    (await node(page, id).locator('.carbon-pv-tank__label').allTextContents()).join('\n');

  // %.2eng: a positive value and its scale.
  await expect(value('w-004')).toHaveText('1.23e+04ng');
  // Both ends of the range stay labelled: caQtDM draws a label at every major
  // tick, the ends included (drawLabels, cagauge.cpp:639-662).
  await expect
    .poll(() => meterLabels('w-004'))
    .toEqual(expect.arrayContaining(['0.00e+00ng', '2.00e+04ng']));
  // %6.1eng: a negative value (caQtDM's doubled minus).
  await expect(value('w-005')).toHaveText('--1.2e-03ng');
  // A template with no conversion prints itself.
  await expect(value('w-006')).toHaveText('abc');
  await expect.poll(async () => new Set(await meterLabels('w-006'))).toEqual(new Set(['abc']));
  // The tanks' scale labels.
  await expect.poll(() => tankLabels('w-007')).toBe('--2.00e-03ng\n0.00e+00ng\n2.00e-03ng');
  await expect
    .poll(async () => new Set((await tankLabels('w-008')).split('\n')))
    .toEqual(new Set(['abc']));
  await expect
    .poll(async () => (await tankLabels('w-009')).split('\n'))
    .toEqual(expect.arrayContaining(['-2e+04', '2e+04']));
  await shot(page, 'gauge-format');
});

// --- acquisition ------------------------------------------------------

const WAVE = Array.from({ length: 50 }, (_, i) => i);

const ACQ: Record<string, MockChannel> = {
  'FX:WAVE': array(WAVE),
  'FX:WIDE': array([-90000, 90000]),
  'FX:SX': { value: 1 },
  'FX:SY': { value: 0 },
  'FX:ERASE': { value: 1 },
  'FX:TRIG': { value: 0 },
  'FX:COUNT': { value: 10 },
};

test('a triggered plot redraws only on its trigger, capped by its count channel', async ({
  page,
}) => {
  const { socket } = await open(page, 'plots-trigger-erase', ACQ, '?P=FX');
  const plot = node(page, 'w-010');
  await expect.poll(() => curvePoints(plot)).toBe(10);
  const before = (await seriesPaths(plot)).map((p) => p.d);

  // New data alone does not redraw.
  await socket.update('FX:WAVE', array(WAVE.map((v) => 100 - v)));
  await page.waitForTimeout(800);
  expect((await seriesPaths(plot)).map((p) => p.d)).toEqual(before);
  // The trigger redraws with the latest data.
  await socket.update('FX:TRIG', { value: 1 });
  await expect.poll(async () => (await seriesPaths(plot)).map((p) => p.d)).not.toEqual(before);
  expect(await curvePoints(plot)).toBe(10);

  // A new count applies at the next trigger.
  await socket.update('FX:COUNT', { value: 5 });
  await socket.update('FX:TRIG', { value: 2 });
  await expect.poll(() => curvePoints(plot)).toBe(5);
  // A count below 0.5 leaves the cap as it was.
  await socket.update('FX:COUNT', { value: 0.3 });
  await socket.update('FX:TRIG', { value: 3 });
  await page.waitForTimeout(500);
  expect(await curvePoints(plot)).toBe(5);
  await shot(page, 'trigger');
});

test('erase under ifZero and ifNotZero', async ({ page }) => {
  // A copy of the converted erase plot with ifNotZero, beside it (construct).
  const screen = fixture('plots-trigger-erase');
  const notZero = JSON.parse(JSON.stringify(nodesOf(screen).get('w-009'))) as Json & {
    props: Json;
    geometry: Json;
  };
  notZero.id = 'w-909';
  notZero.props.eraseMode = 'ifNotZero';
  notZero.props.title = 'Erase channel, ifNotZero (construct)';
  notZero.geometry.y = 1100;
  (screen.root as { children: Json[] }).children.push(notZero);
  const { socket } = await open(
    page,
    'plots-trigger-erase',
    { ...ACQ, 'FX:ERASE': { value: 3 } },
    '?P=FX',
    {
      'plots-trigger-erase': screen,
    }
  );
  const ifZero = node(page, 'w-009');
  const ifNotZero = node(page, 'w-909');
  const marks = async (t: Locator) => (await symbols(t)).length;

  // One update at a time: each adds a point to both.
  await expect.poll(() => marks(ifZero)).toBeGreaterThan(0);
  for (let i = 1; i <= 4; i += 1) {
    const had = await marks(ifZero);
    await socket.update('FX:SY', { value: i * 10 });
    await expect.poll(() => marks(ifZero)).toBe(had + 1);
  }
  await expect.poll(() => marks(ifNotZero)).toBeGreaterThanOrEqual(4);
  const full = await marks(ifZero);

  // A non-zero erase value (2.7 truncates to 2) clears ifNotZero only.
  await socket.update('FX:ERASE', { value: 2.7 });
  await expect.poll(() => marks(ifNotZero)).toBe(0);
  expect(await marks(ifZero)).toBe(full);
  // Zero (0.4 truncates to 0) clears ifZero only.
  await socket.update('FX:SY', { value: 55 });
  await expect.poll(() => marks(ifNotZero)).toBe(1);
  await socket.update('FX:ERASE', { value: 0.4 });
  await expect.poll(() => marks(ifZero)).toBe(0);
  expect(await marks(ifNotZero)).toBe(1);
  await shot(page, 'erase');
});

test('a numeric count on an array curve; stopAtCount and lastCount on a scalar curve', async ({
  page,
}) => {
  const { socket } = await open(page, 'plots-trigger-erase', ACQ, '?P=FX');
  // count 20 of a 50-point array.
  await expect.poll(() => curvePoints(node(page, 'w-008'))).toBe(20);

  // 30 more Y values on the scalar curves (X stays 1): each holds 20 points.
  // One update at a time, each seen on the erase plot (count 100, never erased here).
  const counter = node(page, 'w-009');
  await expect.poll(async () => (await symbols(counter)).length).toBeGreaterThan(0);
  for (let i = 1; i <= 30; i += 1) {
    const had = (await symbols(counter)).length;
    await socket.update('FX:SY', { value: i });
    await expect.poll(async () => (await symbols(counter)).length).toBe(had + 1);
  }
  const top = async (id: string) =>
    Math.max(...(await yLabels(node(page, id))).map((t) => Number(t.replace(/,/g, ''))));
  for (const id of ['w-005', 'w-006', 'w-007']) {
    await expect.poll(async () => (await symbols(node(page, id))).length, id).toBe(20);
  }
  // stopAtCount kept the first 20 values, lastCount the last 20; a .ui that
  // states no plotMode converts to caQtDM's default, PlotNPointsAndStop.
  await expect.poll(() => top('w-006')).toBeGreaterThanOrEqual(30);
  expect(await top('w-005')).toBeLessThan(30);
  expect(await top('w-007')).toBe(await top('w-005'));
  // stopAtCount ignores later updates.
  const stopped = (await symbols(node(page, 'w-005'))).map((s) => s.d).join();
  await socket.update('FX:SY', { value: 1000 });
  await expect.poll(() => top('w-006')).toBeGreaterThanOrEqual(1000);
  expect(await top('w-005')).toBeLessThan(30);
  expect((await symbols(node(page, 'w-005'))).map((s) => s.d).join()).toBe(stopped);
  await shot(page, 'count-plotmode');
});

test('two plots of one align group share their left axis, one in an included screen; a strip chart without its time axis', async ({
  page,
}) => {
  await open(page, 'plots-trigger-erase', ACQ, '?P=FX');
  const narrow = node(page, 'w-002');
  const wide = included(page, 'w-002');
  await expect(wide).toBeVisible();
  // Qwt labels with QLocale().toString (qwt_abstract_scale_draw.cpp:377), and
  // caQtDM's default locale omits group separators (caQtDM.cpp:202-205).
  await expect.poll(() => yLabels(wide)).toContain('-100000');
  // The included plot's labels are wider; both plots take the wider width.
  await expect
    .poll(async () => Math.abs((await plotLeft(narrow)) - (await plotLeft(wide))))
    .toBeLessThanOrEqual(1);
  // A plot outside the group keeps its own (narrower) width.
  expect(await plotLeft(node(page, 'w-005'))).toBeLessThan((await plotLeft(narrow)) - 10);

  // XaxisEnabled false: no time labels, and the plot area reaches lower than
  // on a strip chart that keeps its axis.
  const hidden = node(page, 'w-011');
  // The legend, with the fixed scale's limits (castripplot.cpp:716-740).
  await expect.poll(() => svgTexts(hidden)).toContain('FX:SY [0,10]');
  expect((await svgTexts(hidden)).filter((t) => CLOCK.test(t))).toHaveLength(0);
  expect(await xLabels(hidden)).toHaveLength(0);
  await shot(page, 'align-strip');
});

// --- gauges -----------------------------------------------------------

test("the tank's value text and falling peak line; an outside-scale meter", async ({ page }) => {
  const screen = swapChannels(fixture('gauges-value-peak'), { 'loc://fxlevel': 'FX:LEVEL' });
  const { socket } = await open(
    page,
    'gauges-value-peak',
    { 'FX:LEVEL': { value: 90, precision: 1 } },
    '',
    {
      'gauges-value-peak': screen,
    }
  );
  // showValue true writes the value on the bar, turned on a vertical bar.
  const text = node(page, 'w-003').locator('.carbon-pv-tank__value');
  await expect(text).toHaveText('90.0');
  expect(await text.evaluate((e) => getComputedStyle(e).transform)).not.toBe('none');
  await expect(node(page, 'w-004').locator('.carbon-pv-tank__value')).toHaveCount(0);
  await expect(node(page, 'w-005').locator('.carbon-pv-tank__value')).toHaveCount(0);

  // A drop from 90 to 20: the peak line holds at 90, then falls, and is gone at 20.
  const at = (id: string) =>
    node(page, id)
      .locator('.carbon-pv-tank__peak')
      .evaluateAll((els) => {
        if (els.length === 0) return null;
        const s = (els[0] as HTMLElement).style;
        const m = /(-?[\d.]+)%/.exec(s.bottom || s.top);
        return m ? Number(m[1]) : null;
      });
  await socket.update('FX:LEVEL', { value: 20 });
  await expect.poll(() => at('w-006')).not.toBeNull();
  const first = (await at('w-006'))!;
  expect(first).toBeGreaterThan(50);
  await shot(page, 'peak-held');
  await expect.poll(() => at('w-006'), { timeout: 4000 }).toBeLessThan(first - 5);
  await shot(page, 'peak-falling');
  // decay 0.5 falls twice as fast: gone first; decay 1 gone within ~6.3 s.
  await expect.poll(() => at('w-007'), { timeout: 6000 }).toBeNull();
  await expect.poll(() => at('w-006'), { timeout: 10000 }).toBeNull();

  // Outside scale: the ring at 30 units, ticks pointing out, labels in the
  // larger font.
  const meter = (id: string) =>
    node(page, id).evaluate((el) => {
      const arc = el.querySelector('.carbon-pv-meter__arc')!.getAttribute('d')!;
      const r = Number(/A (-?[\d.]+)/.exec(arc)![1]);
      const tick = el.querySelector('.carbon-pv-meter__tick')!;
      const n = (a: string) => Number(tick.getAttribute(a));
      const label = el.querySelector('.carbon-pv-meter__label')!;
      return {
        r,
        x1: n('x1'),
        y1: n('y1'),
        x2: n('x2'),
        y2: n('y2'),
        font: Number(label.getAttribute('font-size')),
      };
    });
  const outside = await meter('w-014');
  const inside = await meter('w-015');
  const absent = await meter('w-016');
  expect(inside).toEqual(absent);
  // The centre is the arc's centre (70, 70 in a 140 box): outward is away from it.
  const dist = (x: number, y: number) => Math.hypot(x - 70, y - 70);
  expect(dist(outside.x2, outside.y2)).toBeGreaterThan(dist(outside.x1, outside.y1));
  expect(dist(absent.x2, absent.y2)).toBeGreaterThan(dist(absent.x1, absent.y1) - 0.001);
  expect(Math.abs(dist(outside.x1, outside.y1) - outside.r)).toBeLessThan(0.5);
  // Each dial in its own window unit, a major tick being 8 units long
  // (cagauge.cpp:594-599). The external ring is at 30 units
  // (cagauge.cpp:448-452); with a reference the inside ring is at 46
  // (cagauge.cpp:457-461). The external labels at 46 units would leave the
  // 140 px box at full size, so that dial draws smaller until they fit (the
  // runtime keeps every label in its box), and its unit is its own. The label
  // fonts are caQtDM's 5.5 pt outside and 5.4 pt inside, in window units,
  // whatever the widget's font (cagauge.cpp:643-646).
  const unit = (m: typeof outside) => Math.abs(dist(m.x2, m.y2) - dist(m.x1, m.y1)) / 8;
  expect(outside.r / unit(outside)).toBeCloseTo(30, 1);
  expect(absent.r / unit(absent)).toBeCloseTo(46, 1);
  expect(unit(outside)).toBeLessThan(unit(absent));
  expect(outside.font / unit(outside)).toBeCloseTo((5.5 * 4) / 3, 1);
  expect(absent.font / unit(absent)).toBeCloseTo((5.4 * 4) / 3, 1);
  await shot(page, 'gauges');
});

test("caMimeDisplay's original icon", async ({ page }) => {
  await open(page, 'tests', {});
  await clickTab(page, 'w-002', 6);
  const img = node(page, 'w-870').locator('img');
  await expect(img).toBeVisible();
  expect(await img.getAttribute('src')).toMatch(/mime-icon\.png$/);
  await expect
    .poll(() =>
      img.evaluate((e) => [
        (e as HTMLImageElement).naturalWidth,
        (e as HTMLImageElement).naturalHeight,
      ])
    )
    .toEqual([512, 380]);
  // round(0.9 h) high in the 22 px button.
  expect(await img.evaluate((e) => (e as HTMLImageElement).style.height)).toBe('20px');
  await shot(page, 'mime-icon');
});

// --- vector caCalc tables ------------------------------------------------------------

test('the vector-calc tables read their members', async ({ page }) => {
  const { engine } = await open(page, 'multisoftpv', {
    'ACM:COUNT:1': { value: 5, precision: 0 },
    'ACM:TEST:AO': { value: 0.5, precision: 3 },
  });
  const table = node(page, 'w-014').locator('[data-widget="waveform-table"]');
  await expect(table).toBeVisible();
  await engine.answer(7);
  await expect(table).toHaveAttribute('data-state', 'data');
  const cells = () => table.locator('td[data-cell]').allTextContents();
  await expect.poll(cells).toEqual(expect.arrayContaining(['7.000', '5.000', '0.500']));
  expect((await cells()).some((c) => c === 'NC')).toBe(false);
  await shot(page, 'vector-calc');
});
/**
 * multisoftpv with each plot curve on a vector caCalc carrying its members, as the converter
 * writes it: the members the soft table on the same calc carries.
 */
function composedCurveScreen(): Json {
  const screen = fixture('multisoftpv');
  const nodes = [...nodesOf(screen).values()];
  const members = new Map<unknown, unknown>();
  for (const n of nodes) {
    const props = n.props as Json;
    if (n.type === 'waveform-table' && props.elementChannels !== undefined)
      members.set(props.pv, props.elementChannels);
  }
  // Until the fixture is reconverted, carry them here and drop the "No value" hover and
  // warning the old conversion gave the plot.
  for (const plot of nodes.filter((n) => n.type === 'xy-plot')) {
    const props = plot.props as Json;
    for (const curve of props.curves as Json[]) {
      if (curve.yElementChannels !== undefined || !members.has(curve.y_channel)) continue;
      curve.yElementChannels = members.get(curve.y_channel);
      delete props.hoverLabel;
      delete plot.warnings;
    }
  }
  return screen;
}

/** How many symbols `plot` draws filled in `colour` (#rrggbb). */
function symbolsIn(plot: Locator, colour: string): Promise<number> {
  const hex = colour.toLowerCase();
  const rgb = `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')})`;
  return plot
    .locator('svg path')
    .evaluateAll(
      (paths, wanted) =>
        paths.filter((p) =>
          wanted.includes((p.getAttribute('fill') ?? '').replace(/\s/g, '').toLowerCase())
        ).length,
      [hex, rgb]
    );
}

test('the cartesian plot curves on vector calcs draw the composed arrays', async ({ page }) => {
  // multisoftpv: w-016's Y channel is vec_Calc1 (the table w-014 shows it), w-017's is
  // mywave and w-021's mywave1, vector caCalcs over roi:x, roi:y, roi:w and roi:h (the tables
  // w-022 and w-020). caQtDM monitors an X or a Y channel alike (caqtdm_lib.cpp:3205-3240)
  // and draws the array; each curve composes it from its members.
  const screen = composedCurveScreen();
  const byId = nodesOf(screen);
  const { engine } = await open(
    page,
    'multisoftpv',
    {
      'ACM:COUNT:1': { value: 5, precision: 0 },
      'ACM:TEST:AO': { value: 0.5, precision: 3 },
      'roi:x': { value: 1, precision: 1 },
      'roi:y': { value: 2, precision: 1 },
      'roi:w': { value: 3, precision: 1 },
      'roi:h': { value: 4, precision: 1 },
    },
    '',
    { multisoftpv: screen }
  );
  await engine.answer(7);
  for (const id of ['w-016', 'w-017', 'w-021']) {
    const plot = node(page, id);
    await expect(plot).toBeVisible();
    const [curve] = (byId.get(id)!.props as Json).curves as Json[];
    const members = curve.yElementChannels as string[];
    // One symbol per element, in the curve's colour.
    await expect
      .poll(() => symbolsIn(plot, curve.color as string), { message: id })
      .toBe(members.length);
    await expect(plot.locator('[data-canopy-link-cue]')).toHaveCount(0);
  }
  await shot(page, 'vector-calc-curve');
});

/** Every channel the page has subscribed so far, but loc://, served lost (the disconnected look). */
async function loseSubscribed(socket: MachineSocket): Promise<string[]> {
  const names = new Set(
    socket.pvFrames.filter((f) => f.type === 'subscribe').flatMap((f) => f.pvNames)
  );
  const lost = [...names].filter((pv) => !pv.startsWith('loc://'));
  for (const pv of lost) await disconnect(socket, pv);
  return lost;
}

test('lost vector-calc curves that never had a sample: every multisoftpv plot shows the empty 0..1000', async ({
  page,
}) => {
  // Every member lost from the start (the disconnected look): w-016's formula members
  // show their seed 0 until their input ACM:COUNT:1 is missing, w-017's and w-021's roi
  // members are lost. A seed is no sample: no plot keeps a scale from it. (A plot that
  // had a sample keeps its scale when lost, as caQtDM does: XYPlot.test.ts.)
  const lost = { connected: false, severity: 'INVALID' } as MockChannel;
  const members = ['ACM:COUNT:1', 'ACM:TEST:AO', 'roi:x', 'roi:y', 'roi:w', 'roi:h'];
  const screen = composedCurveScreen();
  const { engine } = await open(
    page,
    'multisoftpv',
    Object.fromEntries(members.map((pv) => [pv, lost])),
    '',
    { multisoftpv: screen }
  );
  for (const id of ['w-016', 'w-017', 'w-021'])
    await expect(node(page, id).locator('svg text').first()).toBeVisible();
  await expect.poll(() => engine.missing('ACM:COUNT:1')).toBeGreaterThan(0);
  for (const id of ['w-016', 'w-017', 'w-021']) {
    const plot = node(page, id);
    await expect.poll(() => yLabels(plot), { message: id }).toContain('1000');
    await expect.poll(() => xLabels(plot), { message: id }).toContain('1000');
    expect(await yLabels(plot)).toContain('0');
  }
  await shot(page, 'vector-calc-curve-lost');
});

test('two lost read-only sliders: one seam, the cue alone, at a meeting and at a 1 px overlap', async ({
  page,
}) => {
  // modbus.ui: w-008 (480, 20 wide) meets w-012 (500, 21 wide), which overlaps w-013
  // (520) by a pixel. No channel reports: all three are lost and read-only, so
  // each carries the lost cue alone, no read-only frame (ND-105, ND-115).
  const { socket } = await open(page, 'modbus', {});
  const ids = ['w-008', 'w-012', 'w-013'];
  await expect.poll(async () => (await loseSubscribed(socket)).length).toBeGreaterThan(2);
  for (const id of ids) {
    await expect(node(page, id).locator('[data-canopy-link-cue]')).toHaveCount(1);
    await expect(node(page, id).locator(':scope > [data-canopy-read-only]')).toHaveCount(0);
  }
  const boxes = await Promise.all(ids.map((id) => node(page, id).boundingBox()));
  // The page columns about each left node's right edge (the screen is scaled to the
  // page) that carry a line over 16 rows, two dash periods: the line holds a channel
  // under 150 where the canvas and the slider's groove are lighter.
  const seam = async (left: { x: number; y: number; width: number; height: number }) => {
    const edge = left.x + left.width;
    const from = Math.floor(edge) - 8;
    const rows = await pixels(page, { x: from, y: Math.round(left.y + 40), width: 15, height: 16 });
    const lines = Array.from({ length: 15 }, (_, c) => from + c).filter((_, c) =>
      rows.some((r) => r[c]!.reduce((a, v) => a + v, 0) < 450)
    );
    return { before: lines.filter((x) => x < edge).length, after: lines.filter((x) => x >= edge) };
  };
  const first = await seam(boxes[0]!);
  const second = await seam(boxes[1]!);
  await shot(page, 'slider-seams-lost');
  // One line at each seam: the left one's cue column, before the edge; nothing of
  // the right one's after it.
  expect(first.after).toEqual([]);
  expect(second.after).toEqual([]);
  expect(first.before).toBe(1);
  expect(second.before).toBe(1);
  const clip = (id: string) =>
    node(page, id)
      .locator(':scope > [data-canopy-link-cue]')
      .evaluate((el) => (el as HTMLElement).style.clipPath);
  expect(await clip('w-008')).toBe('');
  // w-012 cuts its left side between its corners; w-013, drawn over w-012's last
  // column, keeps its own line there, and w-012 cuts its right side under it: one
  // cue paint on that column.
  expect(await clip('w-012')).toBe(
    'polygon(0px 0px, 21px 0px, 21px 1px, 20px 1px, 20px 110px, 21px 110px, 21px 111px, ' +
      '0px 111px, 0px 110px, 1px 110px, 1px 1px, 0px 1px)'
  );
  expect(await clip('w-013')).toBe('');
});

// --- source looks, and the same IR types from PyDM and Phoebus -----------

/** One screen of the IR types that have a caQtDM look, served as `source`. */
function sourceScreen(id: string, source: string): Json {
  const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id,
    macros: [],
    metadata: { title: id, source: { type: source }, size: { width: 700, height: 300 } },
    root: {
      id: 'w-001',
      type: 'absolute-canvas',
      props: { width: 700, height: 300 },
      geometry: at(0, 0, 700, 300),
      children: [
        {
          id: 'w-002',
          type: 'group-box',
          props: { title: 'Group' },
          geometry: at(10, 10, 200, 80),
          children: [],
        },
        {
          id: 'w-003',
          type: 'pv-text-input',
          props: { pv: 'MB:TXT', writeOnEnter: true },
          geometry: at(220, 10, 160, 24),
        },
        {
          id: 'w-004',
          type: 'pv-spinbox',
          props: {
            pv: 'MB:SPIN',
            minValue: -100000,
            maxValue: 100000,
            limitsFromPV: true,
            digitStepping: 'selected-digit',
          },
          geometry: at(220, 50, 160, 30),
        },
        {
          id: 'w-005',
          type: 'pv-meter',
          props: { pv: 'MB:METER', min: 0, max: 100 },
          geometry: at(400, 10, 140, 140),
        },
        {
          id: 'w-006',
          type: 'xy-plot',
          props: { title: 'Plot', curves: [{ name: 'c', y_channel: 'MB:WAVE', color: '#ff0000' }] },
          geometry: at(10, 100, 380, 190),
        },
      ],
    },
  };
}

const MB: Record<string, MockChannel> = {
  'MB:TXT': { value: 1.5, precision: 1 },
  'MB:SPIN': { value: 12.5, precision: 1 },
  'MB:METER': { value: 40, precision: 0 },
  'MB:WAVE': array([1, 3, 2]),
};

test('caQtDM source looks reach caQtDM nodes; PyDM and Phoebus nodes of the same types are unchanged', async ({
  page,
}) => {
  const looks: Record<string, unknown> = {};
  for (const [name, source] of [
    ['caqtdm', 'caqtdm-converter'],
    ['pydm', 'ui-converter'],
    ['phoebus', 'bob-converter'],
  ] as const) {
    const id = `source-looks-${name}`;
    const { socket } = await open(page, id, MB, '', { [id]: sourceScreen(id, source) });
    await expect(node(page, 'w-005').locator('.carbon-pv-meter__value')).toHaveText(/40/);
    const title = node(page, 'w-002').locator('[data-group-title]');
    const input = node(page, 'w-003').locator('input');
    const valueBox = node(page, 'w-005').locator('.carbon-pv-meter__value').locator('..');
    const line = (await seriesPaths(node(page, 'w-006'))).find((p) => p.stroke === '#ff0000');
    const look = {
      // Qt's frame keeps its left, right and bottom at the box edge; the
      // other sources inset the whole frame by half the title height.
      frameLeft: await title.evaluate((e) => getComputedStyle(e.parentElement!).left),
      inputFrame: await input.evaluate((e) => getComputedStyle(e).borderTopStyle),
      valueAt: await valueBox.evaluate((e) => ((e as HTMLElement).style.top ? 'dial' : 'foot')),
      curve: line ? pathPoints(line.d).length : 0,
    };
    const spin = node(page, 'w-004');
    await expect(spin).toContainText('12');
    await disconnect(socket, 'MB:SPIN');
    await expect(spin).toHaveAttribute('data-pv-state', 'disconnected');
    const white = await spin
      .locator('[data-digit]')
      .evaluateAll(
        (els) =>
          els.length > 0 && els.every((e) => getComputedStyle(e).color === 'rgb(255, 255, 255)')
      );
    const digits = (await spin.locator('[data-digit]').allTextContents()).join('');
    looks[name] = { ...look, keepsDigits: /125/.test(digits), white };
    await shot(page, `miss-2b-${name}`);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
  expect(looks.caqtdm).toEqual({
    frameLeft: '0px',
    inputFrame: 'solid',
    valueAt: 'dial',
    curve: 3,
    keepsDigits: true,
    white: true,
  });
  // The disconnected wheel's white look is caQtDM's alone.
  const before = { frameLeft: '8px', valueAt: 'foot', curve: 3, white: false };
  expect(looks.pydm).toMatchObject(before);
  expect(looks.phoebus).toMatchObject(before);
  expect((looks.pydm as { inputFrame: string }).inputFrame).not.toBe('solid');
  expect((looks.phoebus as { inputFrame: string }).inputFrame).not.toBe('solid');
});

// --- the looks of the converted screens ----------------------------------

test('converted looks: radio buttons fit and border, entry fit and frame, rich-text runs', async ({
  page,
}) => {
  await open(page, 'camera', {
    'MTEST-CAQTDM-CAMERA:CAMERA': { value: 0, enumChoices: ['Monochrome', 'Colour'] },
  });
  const buttons = node(page, 'w-007').locator('button');
  await expect(buttons).toHaveCount(2);
  for (const b of await buttons.all()) {
    expect(await b.evaluate((e) => getComputedStyle(e).borderTopColor)).toBe('rgb(0, 0, 176)');
    // fitText: the label fits its button instead of being clipped.
    await expect.poll(() => b.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  }
  // 'Monochrome' does not fit at the node's 13 px: it is drawn smaller.
  const first = buttons.first().locator('[data-choice-label]');
  await expect
    .poll(async () => parseFloat(await first.evaluate((e) => getComputedStyle(e).fontSize)))
    .toBeLessThan(13);
  await shot(page, 'radio');

  await open(
    page,
    'CameraExpert',
    { 'CAM:FILENAME': { value: 'a-rather-long-file-name-for-this-box.tif' } },
    '?NAME=CAM'
  );
  const entry = node(page, 'w-004').locator('input');
  await expect(entry).toHaveValue(/a-rather-long/);
  await expect.poll(() => entry.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  expect(await entry.evaluate((e) => getComputedStyle(e).borderTopStyle)).toBe('solid');
  // Rich text: the run's font size, and the line break kept.
  const label = node(page, 'w-088');
  await expect(label).toContainText('Camera: CAM');
  const run = label.locator('span', { hasText: 'IOC-TYP:' }).last();
  expect(await run.evaluate((e) => getComputedStyle(e).fontSize)).toBe('13px');
  expect(await label.innerText()).toMatch(/Camera: CAM\s*\n\s*IOC-TYP:/);
  await shot(page, 'entry-runs');
});

test('converted looks: gauge ticks and outline, full face, caLed gradient, sunken caBitnames, double tab bar, checkbox base box, qt group frame, white wheel', async ({
  page,
}) => {
  // caLinearGauge: five steps (six ticks) and a black bar outline.
  await open(page, 'gauges-formats', {});
  const tank = node(page, 'w-008');
  await expect(tank.locator('.carbon-pv-tank__tick')).toHaveCount(6);
  // The outline is a rect drawn round the bar with the black pen (cagauge.cpp:183-184).
  await expect(tank.locator('.carbon-pv-tank__outline')).toHaveAttribute('stroke', '#000000');
  await shot(page, 'linear-gauge');

  // caCircularGauge full face: a closed circle, not a sweep to the centre.
  await open(
    page,
    'status-fidelity',
    { 'SF:FLOW0': { value: 1.5, displayLow: 0, displayHigh: 10 } },
    '?P=SF'
  );
  const face = await node(page, 'w-019').locator('.carbon-pv-meter__face').getAttribute('d');
  expect(face).not.toMatch(/L/);
  await shot(page, 'full-face');

  // caLed gradient: a radial gradient in the state's colour.
  await open(page, 'tests', {});
  await clickTab(page, 'w-002', 1);
  await clickTab(page, 'w-216', 0);
  await expect(node(page, 'w-219').locator('radialGradient')).toHaveCount(1);
  // The qt group frame: the title in the frame's legend, the frame at the box edge.
  await clickTab(page, 'w-002', 2);
  await clickTab(page, 'w-516', 7);
  await expect(node(page, 'w-770').locator('legend[data-group-title]')).toHaveText(
    'epics3://ACM:TEST:AO'
  );
  await shot(page, 'group-frame');

  // caBitnames sunken: square cells with a 1 px frame.
  await open(page, 'tables-clock-bitnames', {
    'FX:BITS': { value: 0b10100 },
    'FX:BITS:NAMES': { value: 0, enumChoices: ['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6'] },
  });
  const led = node(page, 'w-006').locator('.carbon-pv-byte__led').first();
  expect(await led.evaluate((e) => getComputedStyle(e).borderRadius)).toBe('0px');
  await shot(page, 'bitnames');

  // caDoubleTabWidget: a column bar and a row bar.
  await open(page, 'pages-double-row-column', {});
  const tabs = node(page, 'w-004');
  await expect(tabs.locator('[data-tab-bar="column"] [role="tab"]')).toHaveCount(2);
  await expect(tabs.locator('[data-tab-bar="row"] [role="tab"]')).toHaveCount(2);
  await shot(page, 'double-tabs');

  // The checkbox base box, and the white disconnected wheel.
  const { socket } = await open(page, 'writers-write-modes', {
    'FX:TOGGLE:BIN': { value: 1 },
    'FX:SPIN': { value: 12.5, precision: 1 },
  });
  // The checkbox's own box: the node's widget, beside any frame or cue.
  await expect(
    node(page, 'w-010')
      .locator(':scope > div:not([data-canopy-read-only]):not([data-canopy-link-cue])')
      .first()
  ).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  const wheel = node(page, 'w-007').locator('.carbon-pv-digit-wheel');
  await expect(wheel.locator('[data-digit]').last()).toHaveText('5');
  await disconnect(socket, 'FX:SPIN');
  await expect
    .poll(() =>
      wheel
        .locator('[data-digit]')
        .last()
        .evaluate((e) => getComputedStyle(e).color)
    )
    .toBe('rgb(255, 255, 255)');
  expect((await wheel.locator('[data-digit]').allTextContents()).join('')).toMatch(/125$/);
  await shot(page, 'checkbox-wheel');
});

// --- caStripPlot scale colours and plain curves -------------------------------------

/** The page's pixels in a rectangle, row by row, each [r, g, b]. */
async function pixels(
  page: Page,
  clip: { x: number; y: number; width: number; height: number }
): Promise<number[][][]> {
  const png = await page.screenshot({ clip });
  return page.evaluate(
    async ({ b64, w, h }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, w, h).data;
      return Array.from({ length: h }, (_, r) =>
        Array.from({ length: w }, (_, c) => [...d.slice((r * w + c) * 4, (r * w + c) * 4 + 3)])
      );
    },
    { b64: png.toString('base64'), w: clip.width, h: clip.height }
  );
}

test('caStripPlot: a 1 px trace on one solid pixel row; the fixed scale labels in the scale colour', async ({
  page,
}) => {
  const { socket } = await open(page, 'plots-axes', AXES, '?P=FX');
  // clockFixed over 0.5 s: the trace spans the plot within a second.
  const strip = node(page, 'w-008');
  await socket.update('FX:CURRENT', { value: 5 });

  // A plain caStripPlot curve is drawn without antialiasing (castripplot.cpp:1492,
  // 1503; qwt_plot_curve.cpp:1107): the white 1 px trace at 5 (between grid
  // lines) is solid white rows on the black canvas, never a half-bright blend.
  // The trace: the white curve, drawn with Qt's default pen (square caps,
  // castripplot.cpp:1486), once it runs across the plot.
  const traceBox = () =>
    strip.locator('svg path[stroke="#ffffff"][stroke-linecap="square"]').evaluateAll((els) =>
      els
        .map((e) => e.getBoundingClientRect())
        .filter((b) => b.width > 40 && b.height < 3)
        .map((b) => ({ left: b.left, right: b.right, top: b.top }))
    );
  // A sample lands at each update: feed the channel all along, so the trace
  // spans the plot while it is read.
  await strip.scrollIntoViewIfNeeded();
  let n = 0;
  const feed = setInterval(
    () => void socket.update('FX:CURRENT', { value: 5 + (n++ % 2) * 1e-6 }),
    40
  );
  await expect.poll(async () => (await traceBox()).length).toBeGreaterThan(0);
  // Each of a dozen columns along the trace, read from the screen: how many of
  // its rows are white, how many a blend between the trace and the canvas.
  // Only the newer half: the oldest end moves right while the screen is read.
  const columns = async () => {
    const r = (await traceBox())[0];
    if (r === undefined) return [];
    const left = r.left + (r.right - r.left) / 2;
    const width = Math.floor(r.right - left) - 4;
    if (width < 20) return [];
    const rows = await pixels(page, {
      x: Math.ceil(left),
      y: Math.round(r.top) - 5,
      width,
      height: 12,
    });
    const white = (p: number[]) => p.every((v) => v >= 250);
    const blend = (p: number[]) => Math.max(...p) > 30 && Math.max(...p) < 230;
    const step = Math.max(1, Math.floor(width / 12));
    const out: { white: number; blend: number }[] = [];
    for (let c = 0; c < width; c += step) {
      const column = rows.map((row) => row[c]!);
      out.push({ white: column.filter(white).length, blend: column.filter(blend).length });
    }
    return out;
  };
  let seen: { white: number; blend: number }[] = [];
  await expect
    .poll(async () => {
      seen = await columns();
      return seen.length > 0 && seen.every((c) => c.white > 0);
    })
    .toBe(true);
  clearInterval(feed);
  expect(seen.filter((c) => c.blend > 0)).toEqual([]);

  // The fixed scale's line takes the owning curve's colour (white); its labels
  // keep the scale colour, black (castripplot.cpp:682-686; qwt_abstract_scale_draw.cpp:182).
  const labelFills = await strip
    .locator('svg text[text-anchor="end"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('fill')));
  expect(labelFills.length).toBeGreaterThan(0);
  for (const f of labelFills) expect(f).toBe('#000000');
  await shot(page, 'fix2-strip-plain-curve');
});

// --- one cue line at a seam of lost readouts; a fitted label keeps its glyphs ---

/** Every channel and every formula input of screen `sid` lost: the disconnected look. */
async function loseAll(
  sid: string,
  socket: MachineSocket,
  engine: Opened['engine']
): Promise<void> {
  const lost = await loseSubscribed(socket);
  const inputs = new Set<string>(lost);
  const formulas = (fixture(sid) as { formulas?: { bindings?: Record<string, unknown> }[] })
    .formulas;
  for (const f of formulas ?? [])
    for (const b of Object.values(f.bindings ?? {})) if (typeof b === 'string') inputs.add(b);
  for (const pv of inputs) await engine.missing(pv);
}

test('stacked lost readouts: one cue line at every seam, drawn by the upper one (multisoftpv w-003..w-012)', async ({
  page,
}) => {
  // Two columns of five calc readouts, 70 x 20 on a 20 px pitch. caQtDM draws no cue
  // (a lost caLineEdit only turns white, caqtdm_lib.cpp NOTCONNECTED): the seam
  // between two is one cue line, as on the outer edges, never two.
  const { socket, engine } = await open(page, 'multisoftpv', {}, '?_canopyZoom=100&theme=light');
  const columns = [
    ['w-003', 'w-004', 'w-005', 'w-006', 'w-007'],
    ['w-008', 'w-009', 'w-010', 'w-011', 'w-012'],
  ];
  await loseAll('multisoftpv', socket, engine);
  for (const id of columns.flat())
    await expect(node(page, id).locator(':scope > [data-canopy-link-cue]')).toHaveCount(1);
  for (const column of columns) {
    const boxes = await Promise.all(column.map((id) => node(page, id).boundingBox()));
    const first = boxes[0]!;
    // Eight columns in the middle of the readouts: a dash crosses at least one.
    const x = Math.round(first.x + first.width / 2) - 4;
    const top = Math.round(first.y) - 3;
    const bottom = Math.round(boxes[boxes.length - 1]!.y + boxes[boxes.length - 1]!.height) + 3;
    const rows = await pixels(page, { x, y: top, width: 8, height: bottom - top });
    // A row of the cue: a pixel with a channel under 160, where the readouts' white
    // fill and the canvas hold none.
    const dark = rows.map((row) => row.some((p) => Math.min(...p) < 160));
    const linesAbout = (edge: number) =>
      [-2, -1, 0, 1].filter((d) => dark[Math.round(edge) + d - top]).length;
    expect(linesAbout(first.y), `${column[0]} top`).toBe(1);
    for (let i = 1; i < boxes.length; i += 1)
      expect(linesAbout(boxes[i]!.y), `${column[i - 1]}/${column[i]}`).toBe(1);
  }
  await shot(page, 'r5-multisoftpv-readout-seams-lost');
});

for (const sid of ['multisoftpv', 'tests', 'Display/TST-CAQTDM-MAIN']) {
  test(`a readout keeps every glyph whole: no box inside the widget cuts its text (${sid})`, async ({
    page,
  }) => {
    // caLabel and caLineEdit paint their text in the widget's rect (QLabel,
    // QLineEdit): only the widget box clips it. The line box of a 1:1 line height
    // is no clip: a descent below it (the underscore of 'vec_Calc1', a 'y') shows.
    await open(page, sid, {}, '?_canopyZoom=100&theme=light');
    await expect(page.locator('.carbon-pv-display__value').first()).toBeVisible();
    await page.waitForTimeout(500);
    const cut = await page.evaluate(() => {
      const ctx = document.createElement('canvas').getContext('2d')!;
      return Array.from(document.querySelectorAll<HTMLElement>('.carbon-pv-display__value'))
        .filter((v) => (v.textContent ?? '').trim() !== '' && v.getBoundingClientRect().width > 0)
        .flatMap((v) => {
          const n = v.closest<HTMLElement>('[data-node-id]')!;
          const probe = document.createElement('span');
          probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
          v.appendChild(probe);
          const base = probe.getBoundingClientRect().top;
          probe.remove();
          const s = getComputedStyle(v);
          ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
          const m = ctx.measureText(v.textContent ?? '');
          const [glyphTop, glyphBottom] = [
            base - m.actualBoundingBoxAscent,
            base + m.actualBoundingBoxDescent,
          ];
          let by = 0;
          for (let e: HTMLElement | null = v; e && e !== n; e = e.parentElement) {
            if (getComputedStyle(e).overflowY === 'visible') continue;
            const r = e.getBoundingClientRect();
            by = Math.max(by, glyphBottom - r.bottom, r.top - glyphTop);
          }
          return by > 0.05
            ? [`${n.getAttribute('data-node-id')} '${v.textContent}' ${by.toFixed(2)} px`]
            : [];
        });
    });
    expect(cut).toEqual([]);
    if (sid !== 'multisoftpv') return;
    // w-013 'vec_Calc1' (black on #c0c0c0, 68 x 20): the underscore, between 'c' and
    // 'C', is a dark row, not one faint antialiased row (1.26:1) that reads as a space.
    const label = node(page, 'w-013');
    await expect(label).toContainText('vec_Calc1');
    const box = (await label.boundingBox())!;
    const rows = await pixels(page, {
      x: Math.round(box.x) + 20,
      y: Math.round(box.y) + 12,
      width: 12,
      height: 7,
    });
    const darkest = Math.min(...rows.map((row) => Math.min(...row.map((p) => Math.max(...p)))));
    expect(darkest).toBeLessThan(100);
    await shot(page, 'r5-multisoftpv-vec-calc1-underscore');
  });
}

// --- one cue line at every seam, the outer cue unbroken -------------------

type Box = { x: number; y: number; width: number; height: number };

/**
 * The seams between lost nodes `ids` (at zoom 100, a screen pixel a page pixel), each
 * `upper/lower` or `left|right` with the cue lines found across it, and every corner
 * of the lower (right) node's cue on the seam that is not drawn: a notch in the outer
 * cue. A line is a row (column) with a cue pixel in a window of 8 pixels along the
 * shared edge: near its start across a row seam, about its middle across a column.
 */
async function seamsOf(page: Page, ids: string[]): Promise<{ lines: string[]; notches: string[] }> {
  const boxes = new Map<string, Box>();
  for (const id of ids) boxes.set(id, (await node(page, id).boundingBox())!);
  const near = (edge: number, side: number) => edge > side - 0.5 && edge < side + 1.5;
  // The cue is blue here (84, 78, 249): its darkest channel marks it.
  const dark = (p: number[]) => Math.min(...p) < 160;
  const lines: string[] = [];
  const notches: string[] = [];
  for (const [ia, a] of boxes)
    for (const [ib, b] of boxes) {
      if (ia === ib) continue;
      const below = near(a.y + a.height, b.y) && a.x < b.x + b.width && b.x < a.x + a.width;
      const right = near(a.x + a.width, b.x) && a.y < b.y + b.height && b.y < a.y + a.height;
      if (!below && !right) continue;
      if (below) {
        // Near the start of the shared edge, clear of a centred label.
        const x = Math.round(Math.max(a.x, b.x)) + 2;
        const edge = Math.round(b.y);
        const rows = await pixels(page, { x, y: edge - 3, width: 8, height: 7 });
        lines.push(`${ia}/${ib} ${rows.filter((r) => r.some(dark)).length}`);
        const corners = await pixels(page, {
          x: Math.round(b.x),
          y: edge,
          width: Math.round(b.width),
          height: 1,
        });
        for (const c of [0, corners[0]!.length - 1])
          if (!dark(corners[0]![c]!)) notches.push(`${ib} (${Math.round(b.x) + c}, ${edge})`);
      } else {
        const from = Math.max(a.y, b.y);
        const to = Math.min(a.y + a.height, b.y + b.height);
        const y = Math.round((from + to) / 2) - 4;
        const edge = Math.round(b.x);
        const cols = await pixels(page, { x: edge - 3, y, width: 7, height: 8 });
        const count = [0, 1, 2, 3, 4, 5, 6].filter((c) => cols.some((r) => dark(r[c]!))).length;
        lines.push(`${ia}|${ib} ${count}`);
        const corners = await pixels(page, {
          x: edge,
          y: Math.round(b.y),
          width: 1,
          height: Math.round(b.height),
        });
        for (const r of [0, corners.length - 1])
          if (!dark(corners[r]![0]!)) notches.push(`${ib} (${edge}, ${Math.round(b.y) + r})`);
      }
    }
  return { lines, notches };
}

const ids = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `w-${String(from + i).padStart(3, '0')}`);

for (const [sid, members, tab] of [
  // Byte controller bits, 40 x 10 on a 10 px pitch, and 40 x 15 on 15.
  ['writers-write-modes', [...ids(18, 49), ...ids(51, 54)], null],
  // Readout pairs that meet side by side.
  ['object_quad', ids(6, 11), null],
  // A lost camera and the lost radio group below it, overlapping by one row; the
  // group is drawn after the camera, on top of its bottom row.
  ['tests', ['w-425', 'w-448'], 13],
] as const) {
  test(`lost nodes that adjoin: one cue line at every seam, no notch in the outer cue (${sid})`, async ({
    page,
  }) => {
    const { socket, engine } = await open(page, sid, {}, '?_canopyZoom=100&theme=light');
    if (tab !== null) {
      await clickTab(page, 'w-002', 1);
      await clickTab(page, 'w-216', tab);
    }
    await loseAll(sid, socket, engine);
    for (const id of members)
      await expect(node(page, id).locator(':scope > [data-canopy-link-cue]')).toHaveCount(1);
    await page.waitForTimeout(300);
    await shot(page, `r6-${sid}-seams-lost`);
    const { lines, notches } = await seamsOf(page, [...members]);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.filter((l) => !l.endsWith(' 1'))).toEqual([]);
    expect(notches).toEqual([]);
  });
}

test('two lost sliders overlapping by a pixel: one cue paint on the shared column (modbus w-012 under w-013)', async ({
  page,
}) => {
  // w-013 is drawn after w-012, over its last column: w-013 keeps its line there and
  // w-012 cuts its own. The shared column then carries the very values of a column
  // with one cue, w-008's right edge at the w-008 | w-012 seam (antialiased dash ends
  // darken where a cue is painted twice).
  const { socket } = await open(page, 'modbus', {}, '?_canopyZoom=100&theme=light');
  await expect.poll(async () => (await loseSubscribed(socket)).length).toBeGreaterThan(2);
  const ids = ['w-008', 'w-012', 'w-013'];
  for (const id of ids)
    await expect(node(page, id).locator(':scope > [data-canopy-link-cue]')).toHaveCount(1);
  await page.waitForTimeout(300);
  const [b8, , b13] = await Promise.all(
    ids.map(async (id) => (await node(page, id).boundingBox())!)
  );
  const column = async (x: number) =>
    (
      await pixels(page, {
        x,
        y: Math.round(b13!.y) + 2,
        width: 1,
        height: Math.round(b13!.height) - 4,
      })
    ).map((r) => r[0]!.join(','));
  const single = await column(Math.round(b8!.x + b8!.width) - 1);
  const shared = await column(Math.round(b13!.x));
  expect(single.some((p) => p !== single[0])).toBe(true);
  expect(shared).toEqual(single);
});
