// caQtDM plots in the browser, on the reconverted caQtDM fixtures
// (fixtures/drafts/caqtdm-pages, see fixtures/SOURCES.md), fed by the Hare
// websocket mock:
// - a caStripPlot trace at the lower bound of its scale is drawn on the
//   canvas's bottom row, not on the row under it (QwtPlot::canvasMap,
//   qwt_plot.cpp:812-843);
// - CameraExpert's "Plot 1D" (w-177): a caCartesianPlot whose curve channel is
//   also read on the tab page it replaces keeps its count cap across the tab
//   switch (caqtdm_lib.cpp:6373-6416; in caQtDM every tab page lives at once);
// - CameraExpert's channels lost: the outlines of its status texts, whose
//   visibility rules have no answer (ND-106), are one per spot and two-tone.
//
// A failure here is a product defect to report, never an assertion to loosen.

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock } from './hostFixture';
import type { MachineSocket, MockChannel } from './hostFixture';
import { installManualEngine } from './formulaEngineMock';
import { DATA_CHANNELS } from '../rendered-check/channels';

test.describe.configure({ timeout: 90_000 });

const PREFIX = '/x/y/';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const DRAFTS = join(HERE, 'fixtures', 'drafts');
const FOLDER = 'caqtdm-pages';

/** The caqtdm-pages screens as drafts manifest entries (the folder is not in the manifest). */
function folderEntries(): object[] {
  const out: object[] = [];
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

async function open(
  page: Page,
  id: string,
  channels: Record<string, MockChannel>,
  query: string,
  /**
   * Without the fixture's synthetic colour scheme, in hare mode, as the picture
   * script serves the viewer (rendered-check/check.rc.ts routeConfig).
   */
  siteColours = false
): Promise<MachineSocket> {
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    await route.fulfill({
      response,
      json: { ...manifest, screens: [...manifest.screens, ...ENTRIES] },
    });
  });
  await installManualEngine(page);
  const socket = await installHareMock(page, { channels });
  if (siteColours)
    await page.route('**/config.json', async (route) => {
      const response = await route.fetch();
      const config = (await response.json()) as Record<string, unknown>;
      delete config.colorScheme;
      await route.fulfill({ response, json: { ...config, pvMode: 'hare', confirmWrites: true } });
    });
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${id}${query}`);
  await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
  return socket;
}

/** The top-level node `id` (an included screen's copy carries a non-empty data-instance). */
const node = (page: Page, id: string): Locator =>
  page
    .locator(
      `[data-node-id="${id}"][data-instance=""], [data-node-id="${id}"]:not([data-instance])`
    )
    .first();

/** The RGB of each pixel of `clip`, by row. */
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

/** Whether a pixel is the full colour `c` (no blend with what lies under it). */
const full = (p: readonly number[], c: readonly number[]) =>
  p.every((v, k) => Math.abs(v - c[k]!) <= 4);

for (const [end, value] of [
  ['bottom', 0],
  ['top', 30],
] as const) {
  test(`caStripPlot: a trace at the ${end} end of its scale is one full row, the canvas's ${end} row (qwt_plot.cpp:812-843)`, async ({
    page,
  }) => {
    // plots-trigger-erase w-011: FX:SY, white, 1 px, scaled by the channel's limits 0..30, on a
    // black canvas in a light blue surround, without its time axis. Qwt maps a scale end onto
    // the canvas's edge row and draws a cosmetic pen unblended (castripplot.cpp:1486, 1492),
    // so the trace is one solid white row there (blended over two rows it is half grey, 128 on black).
    const socket = await open(
      page,
      'plots-trigger-erase',
      { 'FX:SY': { value, displayLow: 0, displayHigh: 30 } },
      '?P=FX&_canopyZoom=100'
    );
    const strip = node(page, 'w-011');
    await strip.scrollIntoViewIfNeeded();
    // A sample lands at each update: the trace runs from the first one to now,
    // and the older part of the canvas holds none.
    let n = 0;
    const feed = setInterval(
      () => void socket.update('FX:SY', { value: value + (n++ % 2) * (value > 0 ? -1e-9 : 1e-9) }),
      100
    );
    const traceBox = () =>
      strip.locator('svg path[stroke="#ffffff"]').evaluateAll((els) =>
        els
          .map((e) => e.getBoundingClientRect())
          .filter((b) => b.width > 20 && b.height < 3)
          .map((b) => ({ left: b.left, right: b.right, top: b.top }))
      );
    await expect
      .poll(async () => (await traceBox()).length, { timeout: 20_000 })
      .toBeGreaterThan(0);
    // The strip moves its trace left one step at each refresh, about once a second.
    // The trace's box is read before and after the picture, which shows a frame
    // between the two reads; the columns the trace covers in every such frame are
    // checked. Where they are too few to judge, the picture is taken again.
    const MIN_SPAN = 20;
    let capture;
    for (let attempt = 0; attempt < 5; attempt++) {
      const first = (await traceBox())[0]!;
      const box = (await strip.boundingBox())!;
      const rows = await pixels(page, {
        x: Math.floor(box.x),
        y: Math.floor(box.y),
        width: Math.floor(box.width),
        height: Math.floor(box.height),
      });
      const second = (await traceBox())[0]!;
      capture = {
        box,
        rows,
        trace: {
          left: Math.max(first.left, second.left),
          right: Math.min(first.right, second.right),
        },
        leftmost: Math.min(first.left, second.left),
      };
      if (capture.trace.right - capture.trace.left >= MIN_SPAN) break;
    }
    clearInterval(feed);
    const { box, rows, trace, leftmost } = capture!;
    expect(trace.right - trace.left, 'columns on the trace in every frame').toBeGreaterThanOrEqual(
      MIN_SPAN
    );
    // A column left of where the trace starts, in every such frame.
    const before = Math.round(leftmost - box.x) - 20;
    expect(before).toBeGreaterThan(0);
    const column = (c: number) => rows.map((row) => row[c]!);
    const empty = column(before);
    // The canvas's edge row: the outermost row of the empty column that is black
    // or a grid line's grey (the grid line at the scale end is on it).
    const canvas = (p: number[]) =>
      p.every((v) => v <= 5) || (Math.abs(p[0]! - p[2]!) < 8 && p[0]! < 200);
    const edge = end === 'bottom' ? empty.findLastIndex(canvas) : empty.findIndex(canvas);
    // The scale end's grid line lies above the trace (grid z 10, curve z i,
    // castripplot.cpp:140-142): along the trace, the edge row is the grid's grey
    // in its dashes and the trace's white in the gaps, each pixel in full.
    const grey = [160, 160, 164];
    const white = [255, 255, 255];
    const span = rows[edge]!.slice(
      Math.round(trace.left - box.x) + 2,
      Math.round(trace.right - box.x) - 2
    );
    expect(
      span.every((p) => full(p, grey) || full(p, white)) &&
        span.some((p) => full(p, grey)) &&
        span.some((p) => full(p, white)),
      `edge row along the trace: ${[...new Set(span.map((p) => p.join(',')))].join(' | ')}`
    ).toBe(true);
    // A column on the trace (its newer half), in a gap of the grid's dashes.
    let onTrace = Math.round(trace.right - box.x) - 6;
    while (full(rows[edge]![onTrace]!, grey)) onTrace--;
    const traced = column(onTrace);
    // The trace's rows: white or nearly (above the grid's grey 160), where the empty column is not.
    const lit = (p: number[]) => p.every((v) => v >= 180) && Math.abs(p[0]! - p[2]!) < 8;
    // Within the canvas's rows (the empty column's first to last black or grid row).
    const [first, last] = [empty.findIndex(canvas), empty.findLastIndex(canvas)];
    const rowsOfTrace = traced.flatMap((p, r) =>
      r >= first && r <= last && lit(p) && !lit(empty[r]!) ? [r] : []
    );
    const around = (col: number[][]) =>
      col
        .slice(edge - 2, edge + 3)
        .map((p) => p.join(','))
        .join(' | ');
    expect(edge, `empty: ${around(empty)}`).toBeGreaterThan(0);
    // One row, the canvas's edge row, in the trace's full white.
    expect(rowsOfTrace, `trace: ${around(traced)}; empty: ${around(empty)}`).toEqual([edge]);
    expect(full(traced[edge]!, [255, 255, 255]), `trace: ${around(traced)}`).toBe(true);
    await strip.screenshot({ path: test.info().outputPath(`strip-${end}.png`) });
  });
}

/**
 * The SVG geometry of a plot: its canvas rect, its grid lines, its 5 px tick marks and
 * its time labels, read in one script run (no render runs inside it).
 */
async function plotGeometry(plot: Locator) {
  return plot
    .locator('svg')
    .first()
    .evaluate((svg) => {
      const nums = (d: string) => (d.match(/-?[\d.]+/g) ?? []).map(Number);
      const origin = svg.getBoundingClientRect();
      const paths = Array.from(svg.querySelectorAll('path')).filter((p) => !p.closest('clipPath'));
      const canvasPath = paths.find((p) =>
        /^M[\d.]+ [\d.]+l[\d.]+ 0l0 [\d.]+l-[\d.]+ 0Z$/.test(p.getAttribute('d') ?? '')
      );
      // M x y l w 0 l 0 h l -w 0 Z
      const n = nums(canvasPath?.getAttribute('d') ?? '');
      const [cx, cy, cw, ch] = [n[0], n[1], n[2], n[5]];
      const dashed = paths
        .filter((p) => p.hasAttribute('stroke-dasharray'))
        .map((p) => nums(p.getAttribute('d')!));
      return {
        canvas: canvasPath ? { x: cx!, y: cy!, width: cw!, height: ch! } : null,
        // Vertical grid lines by x, horizontal by y.
        gridX: [...new Set(dashed.filter((n) => n[0] === n[2]).map((n) => n[0]!))].sort(
          (a, b) => a - b
        ),
        gridY: [...new Set(dashed.filter((n) => n[1] === n[3]).map((n) => n[1]!))].sort(
          (a, b) => a - b
        ),
        marks: paths
          .filter((p) => !p.hasAttribute('stroke-dasharray') && p.getAttribute('fill') === 'none')
          .map((p) => nums(p.getAttribute('d') ?? ''))
          .filter((n) => n.length === 4 && n[0] === n[2] && Math.abs(n[3]! - n[1]!) === 5)
          .map((n) => ({ x: n[0]!, y: Math.min(n[1]!, n[3]!) })),
        labels: [...svg.querySelectorAll('text')]
          .filter((t) => /^\d\d:\d\d:\d\d$/.test(t.textContent ?? ''))
          .map((t) => {
            const r = t.getBoundingClientRect();
            return { left: r.left - origin.left, right: r.right - origin.left };
          })
          .sort((a, b) => a.left - b.left),
        width: origin.width,
      };
    });
}

test('caStripPlot: time ticks at both ends of the time scale get their grid lines, as the Y ends do (qwt_plot_grid.cpp:316-323)', async ({
  page,
}) => {
  // plots-trigger-erase w-011: 60 s in 6 ticks of 10 s. With the clock on a whole minute both
  // scale ends are ticks (castripplot.cpp:1112; qwt_scale_engine.cpp:664-680), and Qwt's grid
  // draws a line at every tick: on the canvas's first and last columns too.
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00'));
  await open(
    page,
    'plots-trigger-erase',
    { 'FX:SY': { value: 5, displayLow: 0, displayHigh: 30 } },
    '?P=FX&_canopyZoom=100'
  );
  const strip = node(page, 'w-011');
  await strip.scrollIntoViewIfNeeded();
  await expect
    .poll(async () => (await plotGeometry(strip)).gridX.length, { timeout: 15_000 })
    .toBeGreaterThan(0);
  const { canvas, gridX, gridY } = await plotGeometry(strip);
  expect(canvas).not.toBeNull();
  // Both ends, on the edge columns' centres, and the ticks between them: 7 lines.
  expect(gridX).toHaveLength(7);
  expect(gridX[0]).toBe(canvas!.x + 0.5);
  expect(gridX[gridX.length - 1]).toBe(canvas!.x + canvas!.width - 0.5);
  // As the Y scale's ends 0 and 30.
  expect(gridY[0]).toBe(canvas!.y + 0.5);
  expect(gridY[gridY.length - 1]).toBe(canvas!.y + canvas!.height - 0.5);
  await strip.screenshot({ path: test.info().outputPath('strip-time-ends.png') });
});

/**
 * The picture check's clock (rendered-check/check.rc.ts setup): installed and
 * paused at 11:59:50 when the screen opens, so no timer and no animation frame
 * runs but while the clock is run 10 s forward in its steps, to 12:00:00.
 * (Installed without the pause, timers run in real time, and a trace drawn on
 * the scale line's column would not show.)
 */
async function pauseClock(page: Page): Promise<void> {
  await page.clock.install({ time: new Date('2026-12-18T11:59:49Z') });
  await page.clock.pauseAt(new Date('2026-12-18T11:59:50Z'));
}
async function runPictureClock(page: Page): Promise<void> {
  for (const ms of [4_000, 4_000, 2_000]) {
    await page.clock.runFor(ms);
    await page.waitForTimeout(300);
  }
}

for (const clock of ['live', 'paused'] as const)
  test(`caStripPlot: a FillUnder area fills the canvas edge row and column in full (qwt_plot.cpp:829-856), ${clock} clock`, async ({
    page,
  }) => {
    // plots-styles w-013: fxy1 (10, its scale 0..10) filled white from 0 up to now on a black
    // canvas. Qwt's brush ends on the canvas's edges, so the canvas's bottom row and last column
    // under the fill are white in full, not a blended grey.
    if (clock === 'paused') await pauseClock(page);
    await open(page, 'plots-styles', {}, '?_canopyZoom=100');
    if (clock === 'paused') await runPictureClock(page);
    const strip = node(page, 'w-013');
    await strip.scrollIntoViewIfNeeded();
    // The fill's width on the canvas: it is drawn past the canvas's right edge, clipped there.
    const fillWidth = () =>
      strip
        .locator('svg')
        .first()
        .evaluate((svg) => {
          const canvas = svg.querySelector('path[fill="#000000"]')?.getBoundingClientRect();
          const fills = [...svg.querySelectorAll('path[fill="#ffffff"]')].map((e) =>
            e.getBoundingClientRect()
          );
          return canvas
            ? Math.max(0, ...fills.map((r) => Math.min(r.right, canvas.right) - r.left))
            : 0;
        });
    await expect.poll(fillWidth, { timeout: 20_000 }).toBeGreaterThan(12);
    const box = (await strip.boundingBox())!;
    const origin = { x: Math.floor(box.x), y: Math.floor(box.y) };
    const { canvas } = await plotGeometry(strip);
    expect(canvas).not.toBeNull();
    const rows = await pixels(page, {
      ...origin,
      width: Math.floor(box.width),
      height: Math.floor(box.height),
    });
    const bottom = Math.round(canvas!.y + canvas!.height - 1 + box.y - origin.y);
    const right = Math.round(canvas!.x + canvas!.width - 1 + box.x - origin.x);
    const white = [255, 255, 255];
    // The grid lines at the scale ends lie above the fill (grid z 10, fill z i,
    // castripplot.cpp:140-142): a pixel there is the full grid grey or the full fill.
    const gridGrey = [160, 160, 164];
    const edge = (p: readonly number[]) => full(p, white) || full(p, gridGrey);
    const bottomRow = rows[bottom]!.slice(right - 8, right + 1);
    expect(
      bottomRow.every(edge) && bottomRow.some((p) => full(p, white)),
      `bottom row: ${JSON.stringify(bottomRow)}`
    ).toBe(true);
    const lastColumn = rows.slice(bottom - 20, bottom + 1).map((row) => row[right]!);
    expect(
      lastColumn.every(edge) && lastColumn.some((p) => full(p, white)),
      `last column: ${JSON.stringify(lastColumn)}`
    ).toBe(true);
    // Outside the canvas, nothing of the fill: Qwt clips every item to the canvas
    // (qwt_plot_abstract_canvas.cpp:823). The column right of it is the surround, untinted.
    const surround = [0x85, 0xbe, 0xe8];
    const outside = rows.slice(bottom - 20, bottom + 1).map((row) => row[right + 1]!);
    expect(
      outside.every((p) => full(p, surround)),
      `right of the canvas: ${JSON.stringify(outside)}`
    ).toBe(true);
    await strip.screenshot({ path: test.info().outputPath(`strip-fill-under-${clock}.png`) });
  });

for (const clock of ['live', 'paused'] as const)
  test(`caStripPlot: a trace's first sample stays on the canvas, off the Y backbone (TST-CAQTDM-MAIN w-506), ${clock} clock`, async ({
    page,
  }) => {
    // Qwt clips every plot item to the canvas (qwt_plot_abstract_canvas.cpp:823); the Y
    // backbone belongs to the QwtScaleWidget left of it. calcVarY (red, lineWidth 1) starts
    // at the scale's left end, on the canvas's first column: nothing red left of it.
    if (clock === 'paused') await pauseClock(page);
    await open(page, 'Display/TST-CAQTDM-MAIN', {}, '?DEVICE=GM84&_canopyZoom=100');
    const plot = node(page, 'w-506');
    if (clock === 'paused') await runPictureClock(page);
    await expect(plot.locator('svg path[stroke="#ff0000"]').first()).toBeAttached({
      timeout: 10_000,
    });
    if (clock === 'live') await page.waitForTimeout(12_000);
    const box = (await plot.boundingBox())!;
    const { canvas } = await plotGeometry(plot);
    const c = canvas!;
    const ox = Math.floor(box.x);
    const oy = Math.floor(box.y);
    const rows = await pixels(page, {
      x: ox,
      y: oy,
      width: Math.ceil(box.width),
      height: Math.ceil(box.height),
    });
    const dx = box.x - ox;
    const dy = box.y - oy;
    const left = Math.round(c.x + dx);
    const right = Math.round(c.x + c.width - 1 + dx);
    const top = Math.round(c.y + dy);
    const bottom = Math.round(c.y + c.height - 1 + dy);
    // The Y scale line stands on the column left of the canvas, never on its first
    // column (a title that sets the grid at 61.84 px must not give the canvas the line's
    // column 61).
    const yLine = await plot
      .locator('svg')
      .first()
      .evaluate(
        (svg, cx) =>
          Array.from(svg.querySelectorAll('path'))
            .map((p) =>
              /^M(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)$/.exec(p.getAttribute('d') ?? '')
            )
            .filter((m): m is RegExpExecArray => m !== null)
            .map((m) => m.slice(1).map(Number))
            .filter(([x1, y1, x2, y2]) => x1 === x2 && Math.abs(y1! - y2!) > 30 && x1! < cx + 1)
            .map(([x]) => x!)
            .sort((a, b) => a - b)[0],
        c.x
      );
    expect(yLine, 'Y scale line').toBeDefined();
    expect(Math.floor(yLine!), 'Y scale line column').toBe(c.x - 1);
    // No series pixel off the canvas: a band 3 px wide all round it, the Y scale
    // line's column included.
    const red = (p: number[]) => p[0]! > 200 && p[1]! < 60 && p[2]! < 60;
    const ring: string[] = [];
    for (let y = top - 3; y <= bottom + 3; y++)
      for (let x = left - 3; x <= right + 3; x++) {
        if (x >= left && x <= right && y >= top && y <= bottom) continue;
        if (red(rows[y]![x]!)) ring.push(`(${x},${y})`);
      }
    await plot.screenshot({ path: test.info().outputPath(`main-w-506-${clock}.png`) });
    expect(ring, 'red outside the canvas').toEqual([]);
  });

test('caStripPlot: the grid lies above the fill and the traces, in whole pixels (tests w-899, castripplot.cpp:140-142)', async ({
  page,
}) => {
  // Qwt paints by ascending z (qwt_plot_dict.cpp:54, qwt_plot.cpp:764-768): grid z 10
  // (qwt_plot_grid.cpp:54), caStripPlot's curve and fill i at z i (castripplot.cpp:140-142,
  // 783-788). ACM:COUNT:1 = 3 fills 0..3 of 0..5; ACM:TEST:AO = 400 of 0..1000 runs along
  // the grid line at 2. Inside the fill every grid line shows its dashes, and on the trace's
  // row the dashes lie over the trace: each pixel full grid grey, or the fill (the trace) in
  // a gap, never a blend.
  await pauseClock(page);
  await open(
    page,
    'tests',
    { 'ACM:COUNT:1': { value: 3 }, 'ACM:TEST:AO': { value: 400 } } as never,
    '?_canopyZoom=100'
  );
  await page.getByRole('tab', { name: 'launcher', exact: true }).first().click();
  const plot = node(page, 'w-899');
  await plot.scrollIntoViewIfNeeded();
  for (let k = 0; k < 8; k++) {
    await page.clock.runFor(15_000);
    await page.waitForTimeout(200);
  }
  await page.waitForTimeout(500);
  const g = await plotGeometry(plot);
  const c = g.canvas!;
  expect(c).not.toBeNull();
  const box = (await plot.boundingBox())!;
  const svgBox = (await plot.locator('svg').first().boundingBox())!;
  const rows = await pixels(page, {
    x: Math.floor(box.x),
    y: Math.floor(box.y),
    width: Math.floor(box.width),
    height: Math.floor(box.height),
  });
  const left = Math.round(svgBox.x - Math.floor(box.x));
  const top = Math.round(svgBox.y - Math.floor(box.y));
  const at = (col: number, row: number) => rows[top + row]![left + col]!;
  const grey = [160, 160, 164];
  const fill = [170, 255, 127];
  const red = [253, 0, 0];
  // mySoft1's trace, a local channel at its start value, crosses the vertical lines.
  const soft = [26, 115, 9];
  const right = c.x + c.width - 1;
  const bottom = c.y + c.height - 1;
  // The fill's top: the first fill pixel down the canvas's last column but two.
  let fillTop = c.y;
  while (fillTop < bottom && !full(at(right - 2, fillTop), fill)) fillTop++;
  // Its left end: the first fill pixel along a row inside it.
  let fillLeft = c.x;
  while (fillLeft < right && !full(at(fillLeft, bottom - 3), fill)) fillLeft++;
  expect(right - fillLeft, 'fill width').toBeGreaterThan(60);
  expect(bottom - fillTop, 'fill height').toBeGreaterThan(20);
  // The trace's row: the red row down a column of the fill.
  const probe = fillLeft + 7;
  const traceRows = [];
  for (let row = c.y; row <= bottom; row++) if (full(at(probe, row), red)) traceRows.push(row);
  const lines: { name: string; px: number[][] }[] = [];
  for (const y of g.gridY) {
    const row = Math.floor(y);
    if (row < fillTop + 3 || row > bottom) continue;
    const px = [];
    for (let col = fillLeft + 3; col <= right; col++) px.push(at(col, row));
    lines.push({ name: `row ${row}`, px });
  }
  for (const x of g.gridX) {
    const col = Math.floor(x);
    if (col < fillLeft + 3 || col > right) continue;
    const px = [];
    for (let row = fillTop + 3; row <= bottom; row++) px.push(at(col, row));
    lines.push({ name: `column ${col}`, px });
  }
  expect(lines.length).toBeGreaterThan(3);
  const faults: string[] = [];
  for (const { name, px } of lines) {
    const n = px.filter((p) => full(p, grey)).length;
    const other = px.filter((p) => ![grey, fill, red, soft].some((k) => full(p, k)));
    if (n < px.length * 0.3) faults.push(`${name}: ${n} of ${px.length} pixels grid grey`);
    if (other.length > 0) faults.push(`${name}: blended ${JSON.stringify(other.slice(0, 3))}`);
  }
  expect(faults, 'grid lines inside the fill').toEqual([]);
  // The trace runs along the grid line at 2: its row is that line's, the dashes lie over it.
  expect(traceRows.length, `trace rows ${traceRows.join(',')}`).toBe(1);
  const line = lines.find((l) => l.name === `row ${traceRows[0]}`);
  expect(line, `grid rows ${g.gridY.map(Math.floor).join(',')}`).toBeDefined();
  const reds = line!.px.filter((p) => full(p, red)).length;
  const greys = line!.px.filter((p) => full(p, grey)).length;
  expect(reds + greys, 'trace row: dashes and trace only').toBe(line!.px.length);
  expect(reds, 'trace row: the trace in the gaps').toBeGreaterThan(line!.px.length * 0.3);
  await plot.screenshot({ path: test.info().outputPath('strip-grid-over-fill.png') });
});

for (const [screen, id, tab] of [
  ['Display/TST-CAQTDM-MAIN', 'w-506', undefined],
  ['tests', 'w-044', 'caGraphics'],
] as const)
  test(`caStripPlot ${id}: the Y title keeps its distance to the Y scale line through the grid snap (qwt_scale_widget.cpp:589-590)`, async ({
    page,
  }) => {
    // The snap moves the grid by 0.66 px; if the title 'calcVarY' moved with it while the scale
    // line kept its column, the title's ink would come 1 px closer. Qwt draws the title a fixed
    // whole-pixel distance from the backbone. Without the snap: the line in column 349 (906 on tests), the title's last ink column 306 (863), 43 px.
    await pauseClock(page);
    await open(page, screen, {}, '?_canopyZoom=100');
    if (tab) await page.getByRole('tab', { name: tab, exact: true }).first().click();
    const plot = node(page, id);
    await plot.scrollIntoViewIfNeeded();
    await runPictureClock(page);
    const svg = plot.locator('svg').first();
    const geo = await svg.evaluate((s) => {
      const r = s.getBoundingClientRect();
      const line = [...s.querySelectorAll('path')]
        .map((p) => (p.getAttribute('d') ?? '').match(/^M([\d.]+) ([\d.]+)L([\d.]+) ([\d.]+)$/))
        .filter((m): m is RegExpMatchArray => m !== null && m[1] === m[3])
        .map((m) => ({ x: Number(m[1]), length: Math.abs(Number(m[2]) - Number(m[4])) }))
        .filter((l) => l.length > 30)
        .sort((a, b) => a.x - b.x)[0];
      const title = [...s.querySelectorAll('text')].find((t) => t.textContent === 'calcVarY');
      const t = title?.getBoundingClientRect();
      return {
        left: r.left,
        top: r.top,
        line: line?.x,
        title: t ? { x: t.left - r.left, y: t.top - r.top, w: t.width, h: t.height } : null,
      };
    });
    expect(geo.line).toBeDefined();
    expect(geo.title).not.toBeNull();
    const ox = Math.floor(geo.left);
    const oy = Math.floor(geo.top);
    const rows = await pixels(page, {
      x: ox,
      y: oy,
      width: Math.ceil(geo.line! + 4),
      height: Math.ceil(geo.title!.y + geo.title!.h + 2),
    });
    const lineColumn = Math.floor(geo.line! + geo.left - ox);
    const bg = rows[Math.floor(geo.title!.y + geo.title!.h / 2)]![0]!;
    const ink: number[] = [];
    for (let col = 0; col < Math.ceil(geo.title!.x + geo.title!.w + 1); col++)
      for (let r = Math.floor(geo.title!.y); r < Math.ceil(geo.title!.y + geo.title!.h); r++)
        if (rows[r]![col]!.some((v, k) => Math.abs(v - bg[k]!) > 40)) {
          ink.push(col);
          break;
        }
    expect(ink.length).toBeGreaterThan(5);
    expect(lineColumn - Math.max(...ink), 'scale line column - last title ink column').toBe(43);
  });

test('caCartesianPlot: the X scale ends are on pixel centres of the canvas edge columns, as their grid lines', async ({
  page,
}) => {
  // plots-trigger-erase w-003 holds an xy plot whose grid rect ECharts lays out at fractional
  // pixels (60.04 .. 386.66): its curve ran from 60.04 to 386.66 while the grid lines at the
  // same values stood at 60.5 and 385.5, and the canvas took a partly covered column.
  await open(page, 'plots-trigger-erase', { ...DATA_CHANNELS } as never, '?P=FX&_canopyZoom=100');
  const plot = node(page, 'w-003');
  await expect(plot.locator('svg path[stroke="#ffffff"]').first()).toBeAttached({
    timeout: 10_000,
  });
  await page.waitForTimeout(500);
  const g = await plotGeometry(plot);
  const curve = await plot
    .locator('svg path[stroke="#ffffff"][stroke-width="3"]')
    .first()
    .getAttribute('d');
  const xs = (curve!.match(/[ML](-?[\d.]+) /g) ?? []).map((m) => Number(m.slice(1)));
  const [first, last] = [Math.min(...xs), Math.max(...xs)];
  expect(g.canvas).not.toBeNull();
  const c = g.canvas!;
  for (const v of [c.x, c.y, c.width, c.height])
    expect(Number.isInteger(v), JSON.stringify(c)).toBe(true);
  // The curve's ends (the scale's ends) and the grid lines there: one pixel centre each,
  // on the canvas's first and last columns.
  expect([first, last]).toEqual([c.x + 0.5, c.x + c.width - 0.5]);
  expect([g.gridX[0], g.gridX.at(-1)]).toEqual([first, last]);
  // Its scale's ends in Y too: the canvas's first and last rows carry the end grid lines.
  expect([g.gridY[0], g.gridY.at(-1)]).toEqual([c.y + 0.5, c.y + c.height - 0.5]);
});

for (const [screen, id, surround] of [
  ['plots-trigger-erase', 'w-003', [255, 255, 255]],
  ['plots-trigger-erase-sub', 'w-002', [255, 255, 255]],
  ['plots-styles', 'w-013', [133, 190, 232]],
  ['plots-axes', 'w-008', [133, 190, 232]],
] as const) {
  test(`${screen} ${id}: nothing right of the canvas's last column, no partly covered column`, async ({
    page,
  }) => {
    await open(page, screen, { ...DATA_CHANNELS } as never, '?P=FX&_canopyZoom=100');
    const plot = node(page, id);
    await plot.scrollIntoViewIfNeeded();
    await expect(plot.locator('svg path[stroke-dasharray]').first()).toBeAttached({
      timeout: 10_000,
    });
    await page.waitForTimeout(500);
    const box = (await plot.boundingBox())!;
    const g = await plotGeometry(plot);
    const c = g.canvas!;
    const svgBox = (await plot.locator('svg').first().boundingBox())!;
    const rows = await pixels(page, {
      x: Math.floor(box.x),
      y: Math.floor(box.y),
      width: Math.floor(box.width),
      height: Math.floor(box.height),
    });
    const left = Math.round(svgBox.x - Math.floor(box.x));
    const top = Math.round(svgBox.y - Math.floor(box.y));
    // The canvas's middle half of rows; the column right of its right edge, and the edge column.
    const mid = rows.slice(top + c.y + c.height / 4, top + c.y + (3 * c.height) / 4);
    const right = left + Math.round(c.x + c.width);
    expect(mid.length).toBeGreaterThan(20);
    const outside = mid.map((row) => row[right]!);
    const inside = mid.map((row) => row[right - 1]!);
    const say = (col: number[][]) =>
      [...new Set(col.map((p) => p.join(',')))].slice(0, 6).join(' | ');
    expect(
      outside.every((p) => full(p, surround)),
      `right of the canvas: ${say(outside)}`
    ).toBe(true);
    // The last column is the canvas's (its black, the X-max grid line): none of the surround.
    expect(
      inside.some((p) => full(p, surround)),
      `last column: ${say(inside)}`
    ).toBe(false);
    await page.screenshot({
      path: test.info().outputPath(`right-edge-${screen}-${id}.png`),
      clip: { x: box.x + box.width - 60, y: box.y, width: 60, height: box.height },
    });
  });
}

for (const [screen, id, kind] of [
  ['plots-trigger-erase', 'w-011', 'caStripPlot'],
  ['plots-trigger-erase', 'w-003', 'caCartesianPlot'],
] as const) {
  test(`${kind} ${id}: every grid dash pixel is the full grid grey or none, to the canvas edges (qwt_plot_grid.cpp:316-323)`, async ({
    page,
  }) => {
    // Qt's cosmetic pen paints whole pixels; a dash end inside a pixel was blended at part
    // intensity (80 or 120 on black), at the canvas's last column and along every line.
    // A strip's time grid moves left at each refresh. The page clock is paused, as
    // the pictures' is, and run to a whole minute: no refresh runs between the grid
    // read and the picture, however long the picture takes.
    await pauseClock(page);
    await open(page, screen, { ...DATA_CHANNELS } as never, '?P=FX&_canopyZoom=100');
    await runPictureClock(page);
    const plot = node(page, id);
    await plot.scrollIntoViewIfNeeded();
    await expect(plot.locator('svg path[stroke-dasharray]').first()).toBeAttached({
      timeout: 10_000,
    });
    const g = await plotGeometry(plot);
    const box = (await plot.boundingBox())!;
    const svgBox = (await plot.locator('svg').first().boundingBox())!;
    const rows = await pixels(page, {
      x: Math.floor(box.x),
      y: Math.floor(box.y),
      width: Math.floor(box.width),
      height: Math.floor(box.height),
    });
    expect(await plotGeometry(plot), 'the grid stood still over the picture').toEqual(g);
    const c = g.canvas!;
    const left = Math.round(svgBox.x - Math.floor(box.x));
    const top = Math.round(svgBox.y - Math.floor(box.y));
    const grey = [160, 160, 164];
    const black = [0, 0, 0];
    const at = (col: number, row: number) => rows[top + row]![left + col]!;
    // A pixel next to a curve (not black across the line) may blend with it; the rest may not.
    const bad: string[] = [];
    const check = (col: number, row: number, across: [number, number][]) => {
      const p = at(col, row);
      if (full(p, grey) || full(p, black)) return;
      if (across.some(([dc, dr]) => !full(at(col + dc, row + dr), black))) return;
      bad.push(`${col},${row}: ${p.join(',')}`);
    };
    for (const y of g.gridY)
      for (let col = c.x; col < c.x + c.width; col++)
        check(col, Math.floor(y), [
          [0, -1],
          [0, 1],
        ]);
    for (const x of g.gridX)
      for (let row = c.y; row < c.y + c.height; row++)
        check(Math.floor(x), row, [
          [-1, 0],
          [1, 0],
        ]);
    expect(g.gridY.length + g.gridX.length).toBeGreaterThan(4);
    // Each line read is the one in the picture: its dashes are there.
    const dashes = (n: number) => (n > 0 ? 'drawn' : 'none');
    for (const y of g.gridY) {
      let n = 0;
      for (let col = c.x; col < c.x + c.width; col++) if (full(at(col, Math.floor(y)), grey)) n++;
      expect(dashes(n), `row ${Math.floor(y)}`).toBe('drawn');
    }
    for (const x of g.gridX) {
      let n = 0;
      for (let row = c.y; row < c.y + c.height; row++) if (full(at(Math.floor(x), row), grey)) n++;
      expect(dashes(n), `column ${Math.floor(x)}`).toBe('drawn');
    }
    expect(bad.slice(0, 12), `${bad.length} part-intensity grid pixels`).toEqual([]);
    await plot.screenshot({ path: test.info().outputPath(`grid-${id}.png`) });
  });
}

test('caStripPlot: grid lines at the major ticks only, none at the stated ends ±1.1 (tests w-044)', async ({
  page,
}) => {
  // caStripPlot's grid is a QwtPlotGrid (castripplot.cpp:115-117, 1413-1433): lines at the
  // scale's major ticks only. For [-1.1, 1.1] the majors are -1 .. 1 by 0.5
  // (qwt_scale_engine.cpp:631-644, 664-679), so no line at -1.1 or 1.1.
  await open(page, 'tests', { ...DATA_CHANNELS } as never, '?_canopyZoom=100');
  await page.getByRole('tab', { name: 'caGraphics', exact: true }).first().click();
  const plot = node(page, 'w-044');
  await expect(plot.locator('svg path[stroke-dasharray]').first()).toBeAttached({
    timeout: 10_000,
  });
  const g = await plotGeometry(plot);
  const c = g.canvas!;
  // Five lines, at -1, -0.5, 0, 0.5, 1: evenly spaced, none on the canvas's edge rows.
  expect(g.gridY, JSON.stringify(c)).toHaveLength(5);
  const steps = g.gridY.slice(1).map((y, i) => y - g.gridY[i]!);
  // Whole-pixel lines: every step the same, or one pixel apart.
  expect(Math.max(...steps) - Math.min(...steps), `steps ${steps}`).toBeLessThanOrEqual(1);
  expect(g.gridY[0]).toBeGreaterThan(c.y + 1);
  expect(g.gridY.at(-1)).toBeLessThan(c.y + c.height - 1);
  await plot.screenshot({ path: test.info().outputPath('tests-w-044.png') });
});

/**
 * A strip's time scale as drawn: grid lines, tick marks and labels, in the plot's px.
 * A live strip moves its grid, marks and labels at each refresh; all three are read
 * in the one script run of plotGeometry, in which no refresh can run.
 */
async function timeScaleOf(plot: Locator) {
  const { canvas, gridX, marks: all, labels, width } = await plotGeometry(plot);
  const c = canvas!;
  // The time scale's marks hang under the canvas.
  const marks = all
    .filter((m) => m.y >= c.y + c.height - 1)
    .map((m) => m.x)
    .sort((a, b) => a - b);
  return { gridX, marks, labels, width };
}

// A Qwt scale draws a tick mark and a label at every major tick
// (qwt_abstract_scale_draw.cpp:184-191, 207-219): caQtDM's labels fit their step.
// Where they would overlap in the product font, every k-th keeps its label, the
// least such k; every tick keeps its mark and its grid line.
for (const [name, screen, tab, id, labelled] of [
  ['tests', 'tests', 'caGraphics', 'w-044', 'all'],
  ['TST-CAQTDM-MAIN', 'Display/TST-CAQTDM-MAIN', undefined, 'w-506', 'all'],
  ['TST-CAQTDM-MAIN', 'Display/TST-CAQTDM-MAIN', 'Wave', 'w-375', 'all'],
  ['status-fidelity', 'status-fidelity', undefined, 'w-023', 'thinned'],
  ['bsreadtest', 'bsreadtest', undefined, 'w-006', 'all'],
] as const)
  for (const clock of ['live', 'fixed'] as const)
    test(`caStripPlot ${name} ${id}: a tick mark at every major time tick, labels ${labelled === 'all' ? 'at every one' : 'thinned evenly'}, ${clock} clock`, async ({
      page,
    }) => {
      // The fixed clock stands on a whole minute, as the pictures' does: both scale ends are ticks.
      if (clock === 'fixed') await page.clock.setFixedTime(new Date('2026-12-18T12:00:00Z'));
      await open(page, screen, { ...DATA_CHANNELS } as never, '?DEVICE=GM84&_canopyZoom=100');
      if (tab !== undefined)
        await page.getByRole('tab', { name: tab, exact: true }).first().click();
      const plot = node(page, id);
      await expect(plot.locator('svg path[stroke-dasharray]').first()).toBeAttached({
        timeout: 10_000,
      });
      await expect(plot.locator('svg text').first()).toBeAttached();
      const { gridX, marks, labels, width } = await timeScaleOf(plot);
      expect(gridX.length, 'grid lines').toBeGreaterThan(2);
      if (clock === 'fixed') expect(gridX.length, 'both ends ticks').toBe(7);
      // Every label inside the plot's box, none cut at its edge.
      for (const l of labels) expect(l.left >= 0 && l.right <= width, JSON.stringify(l)).toBe(true);
      // Every grid line stands on a tick mark, and there is no other mark.
      expect(marks.length, `marks ${marks} grid ${gridX}`).toBe(gridX.length);
      for (const [i, x] of gridX.entries()) expect(Math.abs(marks[i]! - x)).toBeLessThan(1);
      // Every label stands on a mark, and no two labels overlap.
      const centres = labels.map((l) => (l.left + l.right) / 2);
      for (const x of centres)
        expect(Math.min(...marks.map((m) => Math.abs(m - x)))).toBeLessThan(1.5);
      for (const [i, l] of labels.slice(1).entries())
        expect(l.left, `label ${i + 1}`).toBeGreaterThan(labels[i]!.right);
      if (labelled === 'all') {
        expect(labels).toHaveLength(marks.length);
      } else {
        expect(labels.length).toBeLessThan(marks.length);
        // Evenly, every k-th tick; and with every (k-1)-th they would overlap. Each mark
        // stands on its own whole pixel, so neighbouring steps differ by a pixel: the
        // labels are matched to their marks by index, not by a multiple of one step.
        const markOf = (x: number) =>
          marks.reduce(
            (best, m, j) => (Math.abs(m - x) < Math.abs(marks[best]! - x) ? j : best),
            0
          );
        const ticks = centres.map(markOf);
        const k = ticks[1]! - ticks[0]!;
        expect(k, `labelled ticks ${ticks}`).toBeGreaterThan(1);
        for (const [i, t] of ticks.slice(1).entries())
          expect(t - ticks[i]!, `labelled ticks ${ticks}`).toBe(k);
        const step = (marks.at(-1)! - marks[0]!) / (marks.length - 1);
        const widest = Math.max(...labels.map((l) => l.right - l.left));
        expect(widest).toBeGreaterThan((k - 1) * step);
      }
      await plot.screenshot({
        path: test.info().outputPath(`${name}-${id}-time-scale-${clock}.png`),
      });
    });

/** CameraExpert's channels: each ${NAME} channel, with the rendered-check data for CAM. */
function cameraChannels(): Record<string, MockChannel> {
  const out: Record<string, MockChannel> = {};
  const screen = readFileSync(join(DRAFTS, FOLDER, 'CameraExpert.screen.json'), 'utf8');
  for (const m of screen.matchAll(/\$\{NAME\}:([A-Za-z0-9_.:]+)/g))
    out[`CAM:${m[1]}`] = { value: 1 };
  for (const [k, v] of Object.entries(DATA_CHANNELS)) if (k.startsWith('CAM:')) out[k] = v;
  return out;
}

test("caCartesianPlot: CameraExpert's Plot 1D keeps its count cap across the tab switch", async ({
  page,
}) => {
  // w-177 plots CAM:FPICTURE (30000 values) capped by its count channel
  // CAM:WIDTH (200); the image on the "Picture" page reads CAM:FPICTURE too.
  // Switching the pages hands the channel from one to the other in one commit:
  // the plot must not read it as lost, which would lift the cap for good
  // while the count channel holds still.
  const all = cameraChannels();
  expect((all['CAM:FPICTURE']?.value as unknown[] | undefined)?.length).toBeGreaterThan(1000);
  expect(all['CAM:WIDTH']?.value).toBe(200);
  await open(page, 'CameraExpert', all, '?NAME=CAM');
  await page.getByRole('tab', { name: 'Plot 1D', exact: true }).first().click();
  const plot = node(page, 'w-177');
  const labels = async () =>
    (await plot.locator('svg text').allTextContents())
      .map((t) => Number(t.replace(/,/g, '')))
      .filter((v) => Number.isFinite(v));
  await expect.poll(async () => (await labels()).length).toBeGreaterThan(4);
  // Settled: no axis runs past the 200 points of the cap.
  await page.waitForTimeout(1000);
  expect(Math.max(...(await labels()))).toBeLessThanOrEqual(255);
  await plot.screenshot({ path: test.info().outputPath('camera-plot-1d.png') });
});

test("a caQtDM widget 0 wide draws nothing: CameraExpert's w-044 at the canvas origin", async ({
  page,
}) => {
  // w-044, a caTextEntry of width 0 at 0,0: Qt never paints an empty rect, so
  // caQtDM shows nothing there (QWidget::rect, QWidgetPrivate::drawWidget).
  await open(page, 'CameraExpert', cameraChannels(), '?NAME=CAM');
  const zero = node(page, 'w-044');
  await expect(zero).toBeAttached();
  const box = (await zero.boundingBox())!;
  expect(box.width).toBe(0);
  // Nothing of it is at the points its control would cover.
  const hits = await page.evaluate(
    ({ x, y }) =>
      [3, 6, 9].map(
        (d) => document.elementFromPoint(x + d, y + d)?.closest('[data-node-id="w-044"]') !== null
      ),
    { x: box.x, y: box.y }
  );
  expect(hits).toEqual([false, false, false]);
});

test("CameraExpert's tab switch hands CAM:FPICTURE over: never dropped, never read lost", async ({
  page,
}) => {
  // The "Picture" page's image and the "Plot 1D" page's plot both read
  // CAM:FPICTURE. In caQtDM both pages live at once, so the channel stays
  // connected across the switch; here the leaving page's release and the
  // arriving page's subscribe fall in one commit, and the channel must stay
  // held: no frame about it reaches the server, and no reader of it ever shows
  // a state other than connected, however often the pages are switched.
  const socket = await open(page, 'CameraExpert', cameraChannels(), '?NAME=CAM');
  const reads = '[data-pv~="CAM:FPICTURE"]';
  await expect(page.locator(reads).first()).toHaveAttribute('data-pv-state', 'connected', {
    timeout: 10_000,
  });
  await page.evaluate((selector) => {
    const states: string[] = [];
    (window as unknown as { __states: string[] }).__states = states;
    const note = (el: Element) => {
      const state = el.getAttribute('data-pv-state');
      if (state !== null && state !== 'connected')
        states.push(`${el.getAttribute('data-node-id')}: ${state}`);
    };
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'attributes' && r.target instanceof Element && r.target.matches(selector))
          note(r.target);
        for (const added of r.addedNodes)
          if (added instanceof Element)
            for (const el of [added, ...added.querySelectorAll(selector)])
              if (el.matches(selector)) note(el);
      }
    }).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-pv-state'],
    });
  }, reads);
  const before = socket.pvFrames.length;
  // There and back, twice: each switch hands the channel to the other page.
  for (const tab of ['Plot 1D', 'Picture', 'Plot 1D', 'Picture']) {
    await page.getByRole('tab', { name: tab, exact: true }).first().click();
    await page.waitForTimeout(500);
  }
  const frames = socket.pvFrames
    .slice(before)
    .filter((f) => f.pvNames.includes('CAM:FPICTURE'))
    .map((f) => f.type);
  expect(frames, 'frames naming CAM:FPICTURE after the switch').toEqual([]);
  const states = await page.evaluate(() => (window as unknown as { __states: string[] }).__states);
  expect(states, 'readers of CAM:FPICTURE in a state other than connected').toEqual([]);
  await expect(page.locator(reads).first()).toHaveAttribute('data-pv-state', 'connected');
});

for (const [theme, zoom] of [
  ['light', 100],
  ['dark', 100],
  ['light', 200],
  ['dark', 200],
] as const) {
  const at = zoom === 100 ? '' : `, at ${zoom / 100}x zoom`;
  test(`CameraExpert with its channels lost: one two-tone outline per spot (ND-106), ${theme}${at}`, async ({
    page,
  }) => {
    // The header's status texts ("Camera Running", "Camera Idle", ... w-114..w-117)
    // sit on boxes a few pixels apart, each shown by its own rule; with every
    // channel lost no rule has an answer.
    const lost: Record<string, MockChannel> = {};
    for (const [name, channel] of Object.entries(cameraChannels()))
      lost[name] = { ...channel, connected: false };
    await open(page, 'CameraExpert', lost, `?NAME=CAM&theme=${theme}&_canopyZoom=${zoom}`, true);
    const outlines = page.locator('[data-canopy-visible-unanswered]');
    await expect(node(page, 'w-114')).toHaveAttribute('data-canopy-visible-unanswered', '', {
      timeout: 10_000,
    });
    const drawn = await outlines.evaluateAll((els) =>
      els.flatMap((el) => {
        const cue = el.querySelector<HTMLElement>(':scope > [data-canopy-link-cue]');
        if (!cue) return [];
        const r = cue.getBoundingClientRect();
        const edges = [...cue.querySelectorAll(':scope > [data-canopy-outline-dash]')];
        return [
          {
            id: el.getAttribute('data-node-id') ?? '',
            box: { x: r.x, y: r.y, width: r.width, height: r.height },
            dashes: edges.map((e) => getComputedStyle(e).backgroundImage),
          },
        ];
      })
    );
    // Every outline is drawn by itself or by a sibling for both.
    const count = await outlines.count();
    const merged = await page.locator('[data-canopy-outline-drawn-by]').count();
    expect(drawn.length + merged).toBe(count);
    // w-114..w-117 draw one outline, around all four.
    const header = ['w-114', 'w-115', 'w-116', 'w-117'];
    const headerDrawn = drawn.filter((d) => header.includes(d.id));
    expect(headerDrawn).toHaveLength(1);
    // Its hover, on every member's edge, names each member and its reason.
    for (const id of header) {
      const title = await node(page, id)
        .locator(':scope > [data-canopy-outline-edge]')
        .first()
        .getAttribute('title');
      expect(
        title
          ?.split('\n')
          .slice(1)
          .map((line) => line.split(':')[0])
      ).toEqual(expect.arrayContaining(header));
    }
    // No two drawn outlines are the nested rectangles of nearly one box.
    const overlap = (a: (typeof drawn)[0]['box'], b: (typeof drawn)[0]['box']) => {
      const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      const areas = [a.width * a.height, b.width * b.height];
      return w > 0 && h > 0 && Math.min(...areas) >= 0.5 * Math.max(...areas)
        ? (w * h) / Math.min(...areas)
        : 0;
    };
    for (const [i, a] of drawn.entries())
      for (const b of drawn.slice(i + 1))
        expect(overlap(a.box, b.box), `${a.id} and ${b.id}`).toBeLessThan(0.8);
    // Each outline stands 2 px inside its box (the union of its members'), so
    // the merged one of w-110/w-111 (bottom 220) and the one of the w-178 panel
    // (top 222) below it are told apart: 3 px apart before, now 7.
    const s = zoom / 100;
    const drawerOf = async (id: string) =>
      (await node(page, id).getAttribute('data-canopy-outline-drawn-by')) ?? id;
    const outlineOf = async (id: string) => {
      const by = await drawerOf(id);
      const d = drawn.find((e) => e.id === by);
      expect(d, `${id}'s outline, drawn by ${by}`).toBeDefined();
      return d!.box;
    };
    const upper = await outlineOf('w-110');
    const lower = await outlineOf('w-178');
    expect(lower.y - (upper.y + upper.height)).toBeGreaterThanOrEqual(6 * s - 0.5);
    const own = (await node(page, 'w-178').boundingBox())!;
    expect(lower.y - own.y).toBeCloseTo(2 * s, 0);
    // Two-tone: a black dash on a white band, whatever lies under it.
    for (const d of drawn) {
      expect(d.dashes, d.id).toHaveLength(4);
      for (const dash of d.dashes) {
        expect(dash, d.id).toMatch(/^linear-gradient\(/);
        expect(dash, d.id).toContain('rgb(0, 0, 0)');
        expect(dash, d.id).toContain('rgb(255, 255, 255)');
      }
    }
    // In whole pixels with four black corners, whatever the side's length (the
    // sides of w-034, w-059, w-060, w-107, w-117, w-171 and w-178 fit no whole number of dashes).
    if (zoom === 100) {
      const { faults, read } = await outlineFaults(page);
      expect(read).toBeGreaterThan(5);
      expect(faults).toEqual([]);
    }
    await page.screenshot({
      path: test.info().outputPath(`camera-lost-${theme}-${zoom}.png`),
      fullPage: true,
    });
    // Two spots where outlines meet other content: w-110/w-111 over the w-178 panel, w-082 on the Trigger frame.
    for (const [spot, ids] of [
      ['w-110-w-178', ['w-111', 'w-178']],
      ['w-082', ['w-082']],
    ] as const) {
      await node(page, ids[0]).scrollIntoViewIfNeeded();
      const boxes = await Promise.all(ids.map(async (id) => (await node(page, id).boundingBox())!));
      const x0 = Math.min(...boxes.map((b) => b.x)) - 10 * s;
      const y0 = Math.min(...boxes.map((b) => b.y)) - 10 * s;
      const x1 = Math.max(...boxes.map((b) => b.x + b.width)) + 10 * s;
      const y1 = Math.min(Math.max(...boxes.map((b) => b.y + b.height)), y0 + 120 * s) + 10 * s;
      await page.screenshot({
        path: test.info().outputPath(`camera-lost-${spot}-${theme}-${zoom}.png`),
        clip: {
          x: Math.max(0, x0),
          y: Math.max(0, y0),
          width: Math.min(x1, 1400) - Math.max(0, x0),
          height: y1 - Math.max(0, y0),
        },
      });
    }
    const { x, y, width, height } = headerDrawn[0]!.box;
    const pad = 40 * (zoom / 100);
    await page.screenshot({
      path: test.info().outputPath(`camera-lost-header-${theme}-${zoom}.png`),
      clip: {
        x: Math.max(0, x - 3 * pad),
        y: Math.max(0, y - pad),
        width: width + 6 * pad,
        height: height + 2 * pad,
      },
    });
  });
}

/**
 * Every drawn no-answer outline on the page, read at 1x: what is wrong with it.
 * Each edge's two pixel lines are the dash's black or the band's white, none a
 * blend; each starts and ends on a black dash at least 2 px long, so all four
 * corners are black 2x2; its dashes are 5 to 7 px within a pixel of each other
 * and its gaps 4 px (where 4 px gaps cannot fit, 3 px or more within a pixel).
 * Returns the faults and how many outlines it read.
 */
async function outlineFaults(page: Page): Promise<{ faults: string[]; read: number }> {
  const black = [0, 0, 0];
  const white = [255, 255, 255];
  const tone = (p: number[]) => (full(p, black) ? 0 : full(p, white) ? 1 : -1);
  const cues = page.locator('[data-canopy-link-cue]:has(> [data-canopy-outline-dash])');
  const faults: string[] = [];
  let read = 0;
  for (let i = 0; i < (await cues.count()); i++) {
    const cue = cues.nth(i);
    if (!(await cue.isVisible())) continue;
    await cue.scrollIntoViewIfNeeded();
    const { id, ...r } = await cue.evaluate((e) => {
      const b = e.getBoundingClientRect();
      const owner = e.closest('[data-node-id]')?.getAttribute('data-node-id') ?? '?';
      return { id: owner, x: b.x, y: b.y, width: b.width, height: b.height };
    });
    if (![r.x, r.y, r.width, r.height].every(Number.isInteger)) {
      faults.push(`${id}: off whole pixels ${JSON.stringify(r)}`);
      continue;
    }
    read++;
    const px = await pixels(page, r);
    const [w, h] = [r.width, r.height];
    const lines: [string, number[]][] = [
      ['top', px[0]!.map(tone)],
      ['top inner', px[1]!.map(tone)],
      ['bottom inner', px[h - 2]!.map(tone)],
      ['bottom', px[h - 1]!.map(tone)],
      ['left', px.map((row) => tone(row[0]!))],
      ['left inner', px.map((row) => tone(row[1]!))],
      ['right inner', px.map((row) => tone(row[w - 2]!))],
      ['right', px.map((row) => tone(row[w - 1]!))],
    ];
    for (const [edge, line] of lines) {
      const at = `${id} ${edge} (${w}x${h})`;
      if (line.includes(-1)) {
        faults.push(`${at}: blended pixel at ${line.indexOf(-1)}`);
        continue;
      }
      const runs: { v: number; n: number }[] = [];
      for (const v of line) {
        if (runs.length > 0 && runs[runs.length - 1]!.v === v) runs[runs.length - 1]!.n++;
        else runs.push({ v, n: 1 });
      }
      const ends = [runs[0]!, runs[runs.length - 1]!];
      if (ends.some((e) => e.v !== 0 || e.n < 2))
        faults.push(`${at}: corner not black 2 px: ${JSON.stringify(ends)}`);
      // Gaps are 4 px where 5 to 7 px dashes fit with them; on the few lengths where
      // none do (13, 19 to 22, 30, 31) they give, 3 px at least and within a pixel.
      const gaps = runs.filter((e) => e.v === 1).map((e) => e.n);
      const fourFits = Array.from({ length: 64 }, (_, k) => k + 1).some(
        (k) => 9 * k - 4 <= line.length && line.length <= 11 * k - 4
      );
      if (
        gaps.length > 0 &&
        (fourFits
          ? gaps.some((n) => n !== 4)
          : Math.min(...gaps) < 3 || Math.max(...gaps) - Math.min(...gaps) > 1)
      )
        faults.push(`${at}: gaps ${gaps.join(',')}`);
      // Dashes are 5 to 7 px and within a pixel of each other (a 19 px side
      // must not end in an 8 px dash). A side too short for two dashes is one.
      const dashes = runs.filter((e) => e.v === 0).map((e) => e.n);
      if (
        Math.max(...dashes) - Math.min(...dashes) > 1 ||
        (dashes.length > 1 && dashes.some((n) => n < 5 || n > 7))
      )
        faults.push(`${at}: dashes ${dashes.join(',')}`);
    }
  }
  return { faults, read };
}

for (const [screen, tab, shot] of [
  ['Display/TST-CAQTDM-MAIN', 'Alarms', 'w-046'],
  ['Display/TST-CAQTDM-MAIN', 'Visibility', 'w-238'],
  ['Display/TST-CAQTDM-MAIN', 'under construction 2', 'w-657'],
  ['tests', 'caLabel', 'w-014'],
  ['tests', 'caPolyline', 'w-060'],
] as const)
  test(`${screen} ${tab}: every no-answer outline is dashed in whole pixels with black corners (ND-106)`, async ({
    page,
  }) => {
    // At 1x, on every outline of the page (w-046 on Alarms, w-199..w-253 on
    // Visibility, w-657 on 'under construction 2', tests w-014/w-016 on caLabel,
    // w-060 on caPolyline), whatever its side's length.
    await open(page, screen, {}, '?theme=light&_canopyZoom=100', true);
    await page.getByRole('tab', { name: tab, exact: true }).first().click();
    // The outlines this reads, not any cue: a lost readout draws its cue at
    // once, the outline only after the formula start wait.
    await expect(
      page.locator('[data-canopy-link-cue]:has(> [data-canopy-outline-dash]):visible').first()
    ).toBeVisible({ timeout: 15_000 });
    const { faults, read } = await outlineFaults(page);
    expect(read, 'outlines read').toBeGreaterThan(0);
    expect(faults).toEqual([]);
    const at = (await node(page, shot).boundingBox())!;
    await page.screenshot({
      path: test.info().outputPath(`outline-${shot}-1x.png`),
      clip: { x: at.x - 4, y: at.y - 4, width: at.width + 8, height: at.height + 8 },
    });
    if (tab !== 'Visibility') return;
    const box = (await node(page, 'w-240').boundingBox())!;
    await page.screenshot({
      path: test.info().outputPath('main-w-240-1x.png'),
      clip: { x: box.x - 10, y: box.y - 10, width: box.width + 60, height: box.height + 20 },
    });
  });

for (const theme of ['light', 'dark'] as const) {
  test(`TST-CAQTDM-MAIN Visibility: the no-answer outline stands inside its box, clear of the 'calc' caption beside it (ND-106), ${theme}`, async ({
    page,
  }) => {
    // The caPolylines w-240 and w-210 (81x56) are shown by a rule on GM84:#VISIBILITY,
    // which no server serves: no answer, the outline. The 'calc' caption beside each
    // overlaps its box by about a pixel; the outline 2 px in leaves it a clear pixel.
    await open(page, 'Display/TST-CAQTDM-MAIN', {}, `?theme=${theme}&_canopyZoom=200`, true);
    await page.getByRole('tab', { name: 'Visibility', exact: true }).first().click();
    for (const id of ['w-240', 'w-210']) {
      const el = node(page, id);
      await expect(el).toHaveAttribute('data-canopy-visible-unanswered', '', { timeout: 15_000 });
      const [wrap, cue] = await el.evaluate((w) => {
        const c = w.querySelector(':scope > [data-canopy-link-cue]');
        const box = (r: DOMRect) => ({ x: r.x, y: r.y, width: r.width, height: r.height });
        return [box(w.getBoundingClientRect()), c ? box(c.getBoundingClientRect()) : null];
      });
      expect(cue, `${id} draws its own outline`).not.toBeNull();
      // At 2x: 4 px in on every side.
      expect([cue!.x - wrap.x, cue!.y - wrap.y]).toEqual([4, 4]);
      expect([wrap.width - cue!.width, wrap.height - cue!.height]).toEqual([8, 8]);
    }
    const box = (await node(page, 'w-240').boundingBox())!;
    await page.screenshot({
      path: test.info().outputPath(`main-w-240-${theme}.png`),
      clip: { x: box.x - 20, y: box.y - 20, width: box.width + 120, height: box.height + 40 },
    });
  });
}
