// A Qwt plot's canvas holds every value of its scale: a curve at the lower
// bound is drawn on the canvas's bottom row, one at the upper bound on its top
// row (QwtPlot::canvasMap, qwt_plot.cpp:812-843), and the scale backbones stand
// outside the canvas. Drawn by ECharts itself (SVG, server side): a 1 px line
// on y lands on pixel row floor(y), as the browser rasters it (a crisp line
// on an integer y takes the row below the edge, a line on y.5 the row it
// centres on).
import * as echarts from 'echarts';
import { describe, expect, it } from 'vitest';
import { buildStripOption, traceKeys } from './StripChart.js';
import { buildXYOption } from './XYPlot.js';
import { gridLineStyle } from './plotTheme.js';
import {
  pixelCentreGrid,
  qwtCanvasSeries,
  settleQwtCanvas,
  snapGridToPixelCentres,
} from './qwtCanvas.js';

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The SVG of `option` drawn by ECharts at `width` x `height`. */
async function svgOf(
  option: unknown,
  width: number,
  height: number,
  clip = false
): Promise<string> {
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width, height });
  chart.setOption(option as never);
  // As a caStripPlot does after every render.
  if (clip) settleQwtCanvas(chart);
  const svg = chart.renderToSVGString();
  chart.dispose();
  return svg;
}

const numbers = (d: string) => [...d.matchAll(/-?[\d.]+/g)].map((n) => Number(n[0]));

/** The pixel rows and columns the rect filled in `fill` covers, last ones inclusive. */
function canvasOf(svg: string, fill: string): Box {
  const rects = [...svg.matchAll(/<path d="(M[^"]*Z)"[^>]*fill="([^"]*)"/g)]
    .filter((m) => m[2] === fill)
    .map((m) => numbers(m[1]!));
  expect(rects).toHaveLength(1);
  const [x, y, w, , , h] = rects[0]!;
  return { left: x!, top: y!, right: x! + w! - 1, bottom: y! + h! - 1 };
}

/** Every clip rect in `svg`, as the pixel rows and columns it lets through. */
function clipsOf(svg: string): Box[] {
  return [...svg.matchAll(/<clipPath[^>]*>\s*<path d="([^"]*)"/g)].map((m) => {
    const [x, y, w, , , h] = numbers(m[1]!);
    return { left: x!, top: y!, right: x! + w! - 1, bottom: y! + h! - 1 };
  });
}

/** The 1 px straight lines stroked in `stroke`: [x1, y1, x2, y2]. */
function linesOf(svg: string, stroke: string): number[][] {
  return [...svg.matchAll(/<path d="(M[^"]*)"[^>]*stroke="([^"]*)"/g)]
    .filter((m) => m[2] === stroke && !m[1]!.endsWith('Z'))
    .map((m) => numbers(m[1]!));
}

const row = (y: number) => Math.floor(y);
/** Whether `v` is a pixel's centre: a 1 px line there fills that row (column) alone, in full. */
const centred = (v: number) => Math.abs(v - Math.floor(v) - 0.5) < 1e-6;

describe('caStripPlot: a value at either end of the scale is drawn on the canvas', () => {
  const now = 100_000;
  /** plots-trigger-erase w-011: FX:SY on 0..10, black canvas in a blue surround. */
  const props = (over: Record<string, unknown> = {}) => ({
    timeRange: 60,
    traces: [
      { pv: 'FX:SY', name: 'FX:SY', axis: 0, traceType: 'line', lineWidth: 1, color: '#ffffff' },
    ],
    yAxes: [{ autoscale: false, minimum: 0, maximum: 10, grid: true, visible: true }],
    showLegend: true,
    showGrid: true,
    foregroundColor: '#000000',
    backgroundColor: '#000000',
    surroundColor: '#85bee8',
    gridColor: '#a0a0a4',
    timeAxis: 'clock',
    xTicks: 6,
    showXAxis: false,
    ...over,
  });
  const at = (v: number) => ({
    [traceKeys(props().traces)[0]!]: [[now - 30_000, v] as [number, number]],
  });

  it('a trace at the lower bound is on the canvas bottom row (castripplot.cpp:1486; qwt_plot.cpp:812-843)', async () => {
    const svg = await svgOf(buildStripOption(props(), at(0), now, undefined, 336), 400, 190);
    const canvas = canvasOf(svg, '#000000');
    const trace = linesOf(svg, '#ffffff').filter((l) => l[1] === l[3] && l[0]! > 50);
    expect(trace.length).toBeGreaterThan(0);
    for (const [x1, y, x2] of trace) {
      // On the row's centre: one full row, not two half ones (128 grey on black).
      expect(centred(y!), `y ${y}`).toBe(true);
      expect(row(y!)).toBe(canvas.bottom);
      // The newest end, at now, is on the canvas's last column.
      expect(Math.floor(Math.max(x1!, x2!))).toBe(canvas.right);
    }
    // The grid line at the lower bound too (qwt_plot_grid.cpp:316-323).
    const grid = linesOf(svg, '#a0a0a4').filter((l) => l[1] === l[3]);
    expect(Math.max(...grid.map((l) => row(l[1]!)))).toBe(canvas.bottom);
  });

  it('a trace at the upper bound is on the canvas top row', async () => {
    const svg = await svgOf(buildStripOption(props(), at(10), now, undefined, 336), 400, 190);
    const canvas = canvasOf(svg, '#000000');
    const trace = linesOf(svg, '#ffffff').filter((l) => l[1] === l[3] && l[0]! > 50);
    expect(trace.length).toBeGreaterThan(0);
    for (const [, y] of trace) {
      expect(centred(y!), `y ${y}`).toBe(true);
      expect(row(y!)).toBe(canvas.top);
    }
  });

  it('a stated scale whose ends are no major ticks has no grid line at its ends (qwt_plot_grid.cpp:316-323)', async () => {
    // tests w-044: -1.1 .. 1.1. Qwt's majors are -1 .. 1 by 0.5 (qwt_scale_engine.cpp:631-679),
    // and its grid draws a line at each major tick only.
    const over = {
      yAxes: [{ autoscale: false, minimum: -1.1, maximum: 1.1, grid: true, visible: true }],
    };
    const svg = await svgOf(buildStripOption(props(over), at(0), now, undefined, 336), 400, 190);
    const canvas = canvasOf(svg, '#000000');
    const rows = linesOf(svg, '#a0a0a4')
      .filter((l) => l[1] === l[3])
      .map((l) => row(l[1]!));
    expect(new Set(rows).size).toBe(5);
    expect(Math.min(...rows)).toBeGreaterThan(canvas.top);
    expect(Math.max(...rows)).toBeLessThan(canvas.bottom);
  });

  it('a stated scale whose ends are major ticks keeps their grid lines', async () => {
    const svg = await svgOf(buildStripOption(props(), at(5), now, undefined, 336), 400, 190);
    const canvas = canvasOf(svg, '#000000');
    const rows = linesOf(svg, '#a0a0a4')
      .filter((l) => l[1] === l[3])
      .map((l) => row(l[1]!));
    expect(Math.min(...rows)).toBe(canvas.top);
    expect(Math.max(...rows)).toBe(canvas.bottom);
  });

  it('time ticks at both ends of the time scale get grid lines, as the Y ends do (qwt_plot_grid.cpp:316-323)', async () => {
    // 40 s .. 100 s by 10 s: both ends are major ticks (castripplot.cpp:1112;
    // qwt_scale_engine.cpp:664-680), and Qwt's grid draws a line at every one.
    const svg = await svgOf(buildStripOption(props(), at(5), now, undefined, 336), 400, 190);
    const canvas = canvasOf(svg, '#000000');
    const cols = linesOf(svg, '#a0a0a4')
      .filter((l) => l[0] === l[2])
      .map((l) => Math.floor(l[0]!));
    expect(new Set(cols).size).toBe(7);
    expect(Math.min(...cols)).toBe(canvas.left);
    expect(Math.max(...cols)).toBe(canvas.right);
  });

  it('time scale ends off the ticks get no grid line, and every tick inside keeps its own', async () => {
    // 45 s .. 105 s: the ticks are 50 s .. 100 s, all inside.
    const later = 105_000;
    const samples = { [traceKeys(props().traces)[0]!]: [[later - 30_000, 5] as [number, number]] };
    const svg = await svgOf(buildStripOption(props(), samples, later, undefined, 336), 400, 190);
    const canvas = canvasOf(svg, '#000000');
    const cols = linesOf(svg, '#a0a0a4')
      .filter((l) => l[0] === l[2])
      .map((l) => Math.floor(l[0]!));
    expect(new Set(cols).size).toBe(6);
    expect(Math.min(...cols)).toBeGreaterThan(canvas.left);
    expect(Math.max(...cols)).toBeLessThan(canvas.right);
  });

  it('a FillUnder area reaches the canvas edges in whole pixels: its baseline row and its newest column (qwt_plot.cpp:829-856)', async () => {
    // plots-styles w-013: filled to 0, the scale's lower end, up to now, its upper end.
    const fill = {
      traces: [{ pv: 'FX:SY', name: 'FX:SY', axis: 0, traceType: 'fill', color: '#ffffff' }],
    };
    const samples = {
      [traceKeys(props(fill).traces as never)[0]!]: [[now - 10_000, 10] as [number, number]],
    };
    // A chart width whose grid edges do not fall on pixel centres before the snap.
    const svg = await svgOf(
      buildStripOption(props(fill), samples, now, undefined, 336, {}),
      400.3,
      190,
      true
    );
    const canvas = canvasOf(svg, '#000000');
    // The area, not the legend's swatch: the white path across 10 s of the plot.
    const areas = [...svg.matchAll(/<path d="(M[^"]*Z)"[^>]*fill="#ffffff"/g)]
      .map((m) => numbers(m[1]!))
      .filter((n) => {
        const x = n.filter((_, i) => i % 2 === 0);
        return Math.max(...x) - Math.min(...x) > 40;
      });
    expect(areas).toHaveLength(1);
    const xs = areas[0]!.filter((_, i) => i % 2 === 0);
    const ys = areas[0]!.filter((_, i) => i % 2 === 1);
    // Its baseline past the canvas's bottom edge: that row in full.
    expect(Math.max(...ys)).toBeGreaterThanOrEqual(canvas.bottom + 1);
    // Its newest edge past the canvas's right edge, top to baseline: the last column in full.
    const top = Math.min(...ys);
    expect(Math.max(...xs.filter((_, i) => ys[i] === top))).toBeGreaterThanOrEqual(
      canvas.right + 1
    );
    // And nothing past the canvas: every series is clipped to its rect, as Qwt clips
    // each item to the canvas (qwt_plot_abstract_canvas.cpp:823).
    const clips = clipsOf(svg);
    expect(clips.length).toBeGreaterThan(0);
    for (const c of clips) expect(c).toEqual(canvas);
  });

  it('a FillUnder area keeps its newest edge on the canvas edge with a sample just before now', async () => {
    // A point under 0.71 px from the one before is dropped (chart/line/poly.js): a sample
    // 20 ms before now (0.12 px) must not leave the edge point behind it, a slope.
    const fill = {
      traces: [{ pv: 'FX:SY', name: 'FX:SY', axis: 0, traceType: 'fill', color: '#ffffff' }],
    };
    const key = traceKeys(props(fill).traces as never)[0]!;
    const samples = {
      [key]: [[now - 10_000, 10] as [number, number], [now - 20, 10] as [number, number]],
    };
    const svg = await svgOf(
      buildStripOption(props(fill), samples, now, undefined, 336, {}),
      400,
      190,
      true
    );
    const canvas = canvasOf(svg, '#000000');
    const area = [...svg.matchAll(/<path d="(M[^"]*Z)"[^>]*fill="#ffffff"/g)]
      .map((m) => numbers(m[1]!))
      .find((n) => {
        const x = n.filter((_, i) => i % 2 === 0);
        return Math.max(...x) - Math.min(...x) > 40;
      })!;
    const xs = area.filter((_, i) => i % 2 === 0);
    const ys = area.filter((_, i) => i % 2 === 1);
    const top = Math.min(...ys);
    expect(Math.max(...xs.filter((_, i) => ys[i] === top))).toBeGreaterThanOrEqual(
      canvas.right + 1
    );
    for (const c of clipsOf(svg)) expect(c).toEqual(canvas);
  });

  it('every trace is clipped to the canvas exactly, whatever its width (qwt_plot_abstract_canvas.cpp:823)', async () => {
    // ECharts widens a line's clip by half its width (createClipPathFromCoordSys.js): a
    // 3 px trace at a scale end would paint the Y backbone column or the row under the canvas.
    const wide = {
      traces: [
        { pv: 'FX:SY', name: 'FX:SY', axis: 0, traceType: 'line', lineWidth: 3, color: '#ff0000' },
      ],
    };
    const samples = {
      [traceKeys(props(wide).traces as never)[0]!]: [
        [now - 10_000, 0] as [number, number],
        [now - 5_000, 20] as [number, number],
      ],
    };
    const svg = await svgOf(
      buildStripOption(props(wide), samples, now, undefined, 336, {}),
      400.3,
      190,
      true
    );
    const canvas = canvasOf(svg, '#000000');
    const clips = clipsOf(svg);
    expect(clips.length).toBeGreaterThan(0);
    for (const c of clips) expect(c).toEqual(canvas);
  });

  /** The time scale's tick marks (5 px down from under the canvas) and its labels' x. */
  const timeScale = (svg: string) => {
    const canvas = canvasOf(svg, '#000000');
    const marks = linesOf(svg, '#000000')
      .filter((l) => l[0] === l[2] && Math.abs(l[3]! - l[1]!) === 5 && l[1]! > canvas.bottom)
      .map((l) => l[0]!);
    const labels = [
      ...svg.matchAll(/<text[^>]*transform="translate\(([\d.]+) [\d.]+\)"[^>]*>(\d\d:\d\d:\d\d)</g),
    ].map((m) => Number(m[1]));
    return { marks, labels };
  };

  it('a tick mark and a label at every major time tick where the labels fit (qwt_abstract_scale_draw.cpp:184-191, 207-219)', async () => {
    // TST-CAQTDM-MAIN w-506: 10 s, xTicks 6, about 50 px a step: 7 ticks, both ends included,
    // each with its mark and its label (8 characters, 47 px at 12 px).
    const strip = props({ timeRange: 10, showXAxis: true });
    const svg = await svgOf(buildStripOption(strip, at(5), now, undefined, 300), 364, 190);
    const { marks, labels } = timeScale(svg);
    expect(marks).toHaveLength(7);
    expect(labels).toHaveLength(7);
    for (const [i, x] of labels.entries()) expect(Math.abs(x - marks[i]!)).toBeLessThan(1);
  });

  it('where the labels do not fit, every tick keeps its mark and the labels are thinned evenly', async () => {
    // status-fidelity w-023: 60 s, xTicks 6, about 39 px a step: the labels would overlap.
    // All 7 marks; a label on every other tick, the same ticks as time moves on: 4 at
    // 100 s (ticks 40, 60, 80, 100 s), 3 when 10 s later (60, 80, 100 s).
    const strip = props({ timeRange: 60, showXAxis: true });
    for (const [t, n] of [
      [now, 4],
      [now + 10_000, 3],
    ] as const) {
      const svg = await svgOf(buildStripOption(strip, at(5), t, undefined, 234), 298, 190);
      const { marks, labels } = timeScale(svg);
      expect(marks, `at ${t}`).toHaveLength(7);
      expect(labels, `at ${t}`).toHaveLength(n);
      for (const x of labels) expect(marks.some((m) => Math.abs(m - x) < 1)).toBe(true);
      const steps = labels.slice(1).map((x, i) => x - labels[i]!);
      const mark = marks[1]! - marks[0]!;
      for (const s of steps) expect(Math.abs(s - 2 * mark)).toBeLessThan(1);
    }
  });

  it('titles and labels keep their distance to their scale line through the snap (TST-CAQTDM-MAIN w-506)', async () => {
    // The snap moves the grid by 0.66 px; if the title 'calcVarY' moved with it while the Y scale
    // line stayed in its column, its ink would come 1 px closer to the line. Qwt keeps a
    // fixed distance from the backbone to the labels and the title
    // (qwt_scale_widget.cpp:589-590, 644-678): the line, the labels and the title move together.
    const strip = props({
      timeRange: 10,
      showXAxis: true,
      xTitle: 'time',
      yAxes: [{ title: 'calcVarY', autoscale: false, minimum: -1.1, maximum: 1.1, grid: true }],
    });
    const option = buildStripOption(strip, at(0.5), now, undefined, 300) as {
      grid: Record<string, unknown>;
    };
    const off = { ...option, grid: { ...option.grid, left: 61.8377, bottom: 33.37 } };
    const measure = (svg: string) => {
      const vertical = linesOf(svg, '#ffffff').filter(
        (l) => l[0] === l[2] && Math.abs(l[1]! - l[3]!) > 30
      );
      const horizontal = linesOf(svg, '#000000').filter(
        (l) => l[1] === l[3] && Math.abs(l[0]! - l[2]!) > 100
      );
      const text = (t: string) =>
        new RegExp(`<text[^>]*transform="([^"]*)"[^>]*>${t}</text>`).exec(svg)?.[1];
      const tf = (s: string | undefined) => numbers(s ?? '');
      return {
        yLine: vertical[0]![0]!,
        xLine: horizontal.reduce((a, l) => Math.max(a, l[1]!), 0),
        yTitle: tf(text('calcVarY')).at(-2)!,
        yLabel: tf(text('0')).at(0)!,
        xTitle: tf(text('time')).at(-1)!,
        xLabel: Math.max(
          ...[...svg.matchAll(/translate\([\d.]+ ([\d.]+)\)"[^>]*>\d\d:/g)].map((m) => Number(m[1]))
        ),
      };
    };
    const before = measure(await svgOf(off, 386, 140));
    const after = measure(await svgOf(off, 386, 140, true));
    expect(after.yLine % 1).toBe(0.5);
    expect(after.yTitle - after.yLine).toBeCloseTo(before.yTitle - before.yLine, 6);
    expect(after.yLabel - after.yLine).toBeCloseTo(before.yLabel - before.yLine, 6);
    expect(after.xLine % 1).toBe(0.5);
    expect(after.xTitle - after.xLine).toBeCloseTo(before.xTitle - before.xLine, 6);
    expect(after.xLabel - after.xLine).toBeCloseTo(before.xLabel - before.xLine, 6);
  });

  it('a Y scale with a title keeps its line off the canvas, and every trace off the line (TST-CAQTDM-MAIN w-506)', async () => {
    // The title 'calcVarY' sets the grid's left edge at 61.84 px, off a
    // pixel centre. A canvas that took column 61, the column the Y scale line rounds
    // to, would let the red trace's first sample paint it. Qwt's scale backbone stands
    // outside the canvas, and every plot item is clipped to the canvas
    // (qwt_plot_abstract_canvas.cpp:823).
    const strip = props({
      timeRange: 10,
      showXAxis: true,
      traces: [
        { pv: 'X', name: 'calcVarX', axis: 0, traceType: 'line', lineWidth: 1, color: '#ffffff' },
        { pv: 'Y', name: 'calcVarY', axis: 1, traceType: 'line', lineWidth: 1, color: '#ff0000' },
      ],
      yAxes: [
        {
          title: 'calcVarY',
          autoscale: false,
          minimum: -1.1,
          maximum: 1.1,
          grid: true,
          visible: true,
        },
        { title: '', autoscale: false, minimum: -1.1, maximum: 1.1, grid: true, visible: false },
      ],
    });
    const keys = traceKeys(strip.traces as never);
    const samples = {
      [keys[0]!]: [[now - 9_800, 0.5] as [number, number]],
      [keys[1]!]: [[now - 9_800, 0] as [number, number], [now - 5_000, 0.8] as [number, number]],
    };
    // The browser's font measured the title and labels to a grid left of 61.84 px; the
    // server-side draw measures whole pixels, so the grid is set where the browser had it.
    const option = buildStripOption(strip, samples, now, undefined, 300) as {
      grid: Record<string, unknown>;
    };
    const svg = await svgOf(
      { ...option, grid: { ...option.grid, left: 61.8377, outerBoundsMode: 'none' } },
      386,
      126,
      true
    );
    const canvas = canvasOf(svg, '#000000');
    const yLine = linesOf(svg, '#ffffff').filter(
      (l) => l[0] === l[2] && Math.abs(l[1]! - l[3]!) > 30
    );
    expect(yLine).toHaveLength(1);
    expect(Math.floor(yLine[0]![0]!)).toBe(canvas.left - 1);
    for (const c of clipsOf(svg)) expect(c).toEqual(canvas);
  });

  it('the time and Y scale lines stand outside the canvas', async () => {
    const svg = await svgOf(
      buildStripOption(props({ showXAxis: true }), at(5), now, undefined, 336),
      400,
      190
    );
    const canvas = canvasOf(svg, '#000000');
    // The Y scale line is the trace's colour (a fixed scale's owner), the time scale's the foreground.
    const yLine = linesOf(svg, '#ffffff').filter(
      (l) => l[0] === l[2] && Math.abs(l[1]! - l[3]!) > 50
    );
    expect(yLine).toHaveLength(1);
    expect(Math.floor(yLine[0]![0]!)).toBe(Math.floor(canvas.left) - 1);
    const xLine = linesOf(svg, '#000000').filter(
      (l) => l[1] === l[3] && Math.abs(l[0]! - l[2]!) > 200
    );
    expect(xLine).toHaveLength(1);
    expect(row(xLine[0]![1]!)).toBe(canvas.bottom + 1);
  });
});

describe('caCartesianPlot: a value at either end of the scale is drawn on the canvas', () => {
  const props = {
    curves: [
      {
        y_channel: 'Y',
        x_channel: 'X',
        color: '#ffffff',
        traceType: 'line',
        lineWidth: 1,
        yAxisName: 'y0',
      },
    ],
    xAxis: {
      name: 'x',
      minRange: 0,
      maxRange: 10,
      autoRange: false,
      grid: true,
      visible: true,
      ticks: 5,
    },
    yAxes: [{ name: 'y0', minRange: 0, maxRange: 10, autoRange: false, grid: true, visible: true }],
    foregroundColor: '#000000',
    backgroundColor: '#000000',
    surroundColor: '#85bee8',
    gridColor: '#a0a0a4',
    showLegend: false,
  };
  const box = { width: 300, height: 200 };

  it('a curve along the lower bound is on the canvas bottom row, its end at the upper X bound on the last column', async () => {
    const live = { 0: { x: [2, 10], y: [0, 0] } };
    const svg = await svgOf(
      buildXYOption(props, live as never, {}, 0, {}, box),
      box.width,
      box.height
    );
    const canvas = canvasOf(svg, '#000000');
    const curve = linesOf(svg, '#ffffff').filter((l) => l[1] === l[3] && l.length === 4);
    expect(curve.length).toBeGreaterThan(0);
    for (const [, y, x2] of curve) {
      expect(row(y!)).toBe(canvas.bottom);
      expect(Math.floor(x2!)).toBeLessThanOrEqual(canvas.right);
    }
  });

  it('the X and Y scale lines stand outside the canvas', async () => {
    const live = { 0: { x: [2, 8], y: [5, 5] } };
    const svg = await svgOf(
      buildXYOption(props, live as never, {}, 0, {}, box),
      box.width,
      box.height
    );
    const canvas = canvasOf(svg, '#000000');
    const lines = linesOf(svg, '#000000');
    const xLine = lines.filter((l) => l[1] === l[3] && Math.abs(l[0]! - l[2]!) > 100);
    const yLine = lines.filter((l) => l[0] === l[2] && Math.abs(l[1]! - l[3]!) > 100);
    expect(xLine).toHaveLength(1);
    expect(yLine).toHaveLength(1);
    expect(row(xLine[0]![1]!)).toBe(canvas.bottom + 1);
    // The canvas may start inside a pixel column; the line is in the column before it.
    expect(Math.floor(yLine[0]![0]!)).toBe(Math.floor(canvas.left) - 1);
  });
});

describe('a Qwt canvas on whole pixels', () => {
  const draw = (coordSys: { x: number; y: number; width: number; height: number }) =>
    (
      qwtCanvasSeries('#000').renderItem as (p: { coordSys: typeof coordSys }) => {
        shape: { x: number; y: number; width: number; height: number };
      }
    )({ coordSys }).shape;

  it('covers whole columns and rows only: no partly covered column beside it', () => {
    // plots-trigger-erase w-003: ECharts laid the grid out at 60.04 .. 386.66.
    const s = draw({ x: 60.0391, y: 34.126, width: 326.624, height: 141.622 });
    for (const v of [s.x, s.y, s.width, s.height]) expect(Number.isInteger(v)).toBe(true);
    // Every value of the scale is on it: the grid's first and last pixels.
    expect(s.x).toBe(60);
    expect(s.x + s.width).toBe(387);
    expect(s.y).toBe(34);
    expect(s.y + s.height).toBe(176);
  });

  it('on a grid with edges on pixel centres, the canvas runs from one edge pixel to the other', () => {
    expect(draw({ x: 48.5, y: 32.5, width: 336, height: 138 })).toEqual({
      x: 48,
      y: 32,
      width: 337,
      height: 139,
    });
  });

  it('moves fractional grid edges inward onto pixel centres', () => {
    expect(
      pixelCentreGrid({ x: 60.0391, y: 34.126, width: 326.624, height: 141.622 }, 400, 200)
    ).toEqual({
      left: 60.5,
      top: 34.5,
      right: 400 - 386.5,
      bottom: 200 - 175.5,
    });
    expect(
      pixelCentreGrid({ x: 60.5, y: 34.5, width: 325, height: 141 }, 400, 200)
    ).toBeUndefined();
  });
});

describe('caCartesianPlot: its scale ends on pixel centres', () => {
  it('puts a fractional grid on pixel centres, and a curve end on the canvas edge pixel', async () => {
    const props = {
      curves: [
        {
          y_channel: 'Y',
          x_channel: 'X',
          color: '#ffffff',
          traceType: 'line',
          lineWidth: 1,
          yAxisName: 'y0',
        },
      ],
      xAxis: {
        name: 'x',
        minRange: 0,
        maxRange: 10,
        autoRange: false,
        grid: true,
        visible: true,
        ticks: 5,
      },
      yAxes: [
        {
          name: 'y0',
          minRange: -100000,
          maxRange: 100000,
          autoRange: false,
          grid: true,
          visible: true,
        },
      ],
      foregroundColor: '#000000',
      backgroundColor: '#000000',
      surroundColor: '#ffffff',
      gridColor: '#a0a0a4',
      showLegend: false,
    };
    const live = { 0: { x: [0, 10], y: [-100000, 100000] } };
    const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 400, height: 200 });
    chart.setOption(
      buildXYOption(props, live as never, {}, 0, {}, { width: 400, height: 200 }) as never
    );
    // Where a browser measures the labels, ECharts lays the grid out at fractions
    // (plots-trigger-erase w-003: 60.04 .. 386.66); here no text is measured, so state them.
    chart.setOption({
      grid: { left: 60.0391, right: 13.337, top: 34.126, bottom: 24.252, outerBoundsMode: 'none' },
    });
    expect(snapGridToPixelCentres(chart)).toBe(true);
    const svg = chart.renderToSVGString();
    // Idempotent: a second call finds it on centres.
    expect(snapGridToPixelCentres(chart)).toBe(false);
    chart.dispose();
    const canvas = canvasOf(svg, '#000000');
    for (const v of [canvas.left, canvas.top, canvas.right, canvas.bottom]) {
      expect(Number.isInteger(v), JSON.stringify(canvas)).toBe(true);
    }
    const curve = [...svg.matchAll(/<path d="(M[^"]*)"[^>]*stroke="#ffffff"/g)].map((m) =>
      numbers(m[1]!)
    );
    const xs = curve.flatMap((n) => n.filter((_, i) => i % 2 === 0));
    const ys = curve.flatMap((n) => n.filter((_, i) => i % 2 === 1));
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([canvas.left + 0.5, canvas.right + 0.5]);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([canvas.top + 0.5, canvas.bottom + 0.5]);
  });
});

/**
 * The spans each dashed line stroked in `stroke` paints, as the browser strokes
 * it: along the line from its start, the dash array's on-parts, each widened by
 * half the 1 px width at both ends under a square cap. `across` is the line's
 * fixed coordinate.
 */
function dashSpans(svg: string, stroke: string) {
  return [...svg.matchAll(/<path d="(M[^"]*)"([^>]*)>/g)]
    .filter((m) => m[2]!.includes(`stroke="${stroke}"`) && m[2]!.includes('stroke-dasharray'))
    .map((m) => {
      const [x1, y1, x2, y2] = numbers(m[1]!) as [number, number, number, number];
      const dash = numbers(/stroke-dasharray="([^"]*)"/.exec(m[2]!)![1]!);
      const cap = /stroke-linecap="square"/.test(m[2]!) ? 0.5 : 0;
      const horizontal = y1 === y2;
      const [from, to] = horizontal ? [x1, x2] : [y1, y2];
      const dir = Math.sign(to - from) || 1;
      const length = Math.abs(to - from);
      const spans: [number, number][] = [];
      for (let t = 0, i = 0; t < length; t += dash[i % dash.length]!, i++) {
        if (i % 2 !== 0) continue;
        const end = Math.min(t + dash[i % dash.length]!, length);
        const [a, b] = [from + dir * t, from + dir * end].sort((p, q) => p - q) as [number, number];
        spans.push([a - cap, b + cap]);
      }
      return { horizontal, across: horizontal ? y1 : x1, spans };
    });
}

/** Every grid dash covers whole pixels, on the canvas: full intensity or absent. */
function expectWholeDashes(svg: string, canvas: Box) {
  const lines = dashSpans(svg, '#a0a0a4');
  expect(lines.length).toBeGreaterThan(4);
  expect(lines.some((l) => l.horizontal)).toBe(true);
  expect(lines.some((l) => !l.horizontal)).toBe(true);
  for (const { horizontal, across, spans } of lines) {
    const say = `${horizontal ? 'row' : 'column'} at ${across}: ${JSON.stringify(spans)}`;
    expect(centred(across), say).toBe(true);
    const [lo, hi] = horizontal ? [canvas.left, canvas.right + 1] : [canvas.top, canvas.bottom + 1];
    for (const [a, b] of spans) {
      expect(Number.isInteger(a) && Number.isInteger(b), say).toBe(true);
      expect(a >= lo && b <= hi, say).toBe(true);
    }
  }
}

describe('a Qwt grid line is drawn in whole pixels (qwt_plot_grid.cpp:316-323)', () => {
  it('caStripPlot: every dash, its ends at the canvas edges included', async () => {
    const props = {
      timeRange: 60,
      traces: [
        { pv: 'FX:SY', name: 'FX:SY', axis: 0, traceType: 'line', lineWidth: 1, color: '#ffffff' },
      ],
      yAxes: [{ autoscale: false, minimum: 0, maximum: 30, grid: true, visible: true }],
      showLegend: true,
      showGrid: true,
      foregroundColor: '#000000',
      backgroundColor: '#000000',
      surroundColor: '#85bee8',
      gridColor: '#a0a0a4',
      timeAxis: 'clock',
      xTicks: 6,
      showXAxis: false,
    };
    const svg = await svgOf(buildStripOption(props, {}, 100_000, undefined, 336), 400, 190);
    expectWholeDashes(svg, canvasOf(svg, '#000000'));
  });

  it('caCartesianPlot: every dash, on its grid moved onto pixel centres', async () => {
    const props = {
      curves: [
        {
          y_channel: 'Y',
          x_channel: 'X',
          color: '#ffffff',
          traceType: 'line',
          lineWidth: 1,
          yAxisName: 'y0',
        },
      ],
      xAxis: {
        name: 'x',
        minRange: 0,
        maxRange: 10,
        autoRange: false,
        grid: true,
        visible: true,
        ticks: 5,
      },
      yAxes: [
        { name: 'y0', minRange: 0, maxRange: 10, autoRange: false, grid: true, visible: true },
      ],
      foregroundColor: '#000000',
      backgroundColor: '#000000',
      surroundColor: '#ffffff',
      gridColor: '#a0a0a4',
      showLegend: false,
    };
    const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 400, height: 200 });
    chart.setOption(
      buildXYOption(
        props,
        { 0: { x: [2, 8], y: [3, 7] } } as never,
        {},
        0,
        {},
        { width: 400, height: 200 }
      ) as never
    );
    chart.setOption({
      grid: { left: 60.0391, right: 13.337, top: 34.126, bottom: 24.252, outerBoundsMode: 'none' },
    });
    snapGridToPixelCentres(chart);
    const svg = chart.renderToSVGString();
    chart.dispose();
    expectWholeDashes(svg, canvasOf(svg, '#000000'));
  });

  it('a grid not drawn on pixel centres keeps its plain dash', () => {
    expect(gridLineStyle('#a0a0a4')).toEqual({ color: '#a0a0a4', type: [5, 5] });
    expect(gridLineStyle(undefined, '#123456')).toEqual(gridLineStyle(undefined, '#123456', true));
  });
});
