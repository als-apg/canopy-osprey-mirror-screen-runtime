// The ECharts option of an XY plot: curves, titles, legend and grid, from the
// props and the sampled data. No React.

import type { EChartsOption } from 'echarts';
import { isFiniteNumber } from './chartValues.js';
import { QWT_AXIS_OFFSET, qwtCanvasSeries } from './qwtCanvas.js';
import { dashFromLineStyle, type CurveData } from './curveData.js';
import { PLOT_COLORS, emphasisFor, legendRow } from './plotTheme.js';
import { styleProp } from '../shared/styleProp.js';
import {
  isObject,
  asCurves,
  asAxes,
  axisEnds,
  axisOption,
  isQwtPlot,
  AXIS_LABEL_PX,
  xLabelRoom,
  fittingLabels,
} from './xyAxes.js';
import type { XYCurve, XYAxis, AxisLive, AxesLive, AxesHeld } from './xyAxes.js';

/** Closed "x" polygon: scatter symbols are fill-only, so the cross is an outline shape. */
export const X_SYMBOL_PATH =
  'path://M-1,-0.7L-0.7,-1L0,-0.3L0.7,-1L1,-0.7L0.3,0L1,0.7L0.7,1L0,0.3L-0.7,1L-1,0.7L-0.3,0Z';

/** A regular star or polygon around the origin, first point straight up, radii alternating. */
function starPath(radii: readonly number[], points: number): string {
  const n = points * radii.length;
  const at = Array.from({ length: n }, (_, i) => {
    const r = radii[i % radii.length]!;
    const a = (2 * Math.PI * i) / n - Math.PI / 2;
    const round = (v: number) => Math.round(v * 1000) / 1000 + 0;
    return `${round(r * Math.cos(a))},${round(r * Math.sin(a))}`;
  });
  return `path://M${at.join('L')}Z`;
}

const PLUS_PATH =
  'M-0.15,-1L0.15,-1L0.15,-0.15L1,-0.15L1,0.15L0.15,0.15L0.15,1L-0.15,1L-0.15,0.15L-1,0.15L-1,-0.15L-0.15,-0.15Z';

/**
 * caCartesianPlot's QwtSymbol shapes that ECharts has no symbol for
 * (`cacartesianplot.cpp:698-736`). Lines and crosses are thin filled outlines, as
 * ECharts fills a path symbol; each is drawn without stretching to the symbol box.
 */
export const XY_SYMBOL_PATHS: Readonly<Record<string, string>> = {
  triangleDown: 'path://M-1,-1L1,-1L0,1Z',
  triangleLeft: 'path://M1,-1L1,1L-1,0Z',
  triangleRight: 'path://M-1,-1L-1,1L1,0Z',
  cross: `path://${PLUS_PATH}`,
  hline: 'path://M-1,-0.15L1,-0.15L1,0.15L-1,0.15Z',
  vline: 'path://M-0.15,-1L0.15,-1L0.15,1L-0.15,1Z',
  // Qwt's Star1 is the cross and the x drawn over each other.
  star1: `path://${PLUS_PATH}${X_SYMBOL_PATH.slice('path://'.length)}`,
  // Qwt's Star2 is a six-pointed star (two crossed triangles), its Hexagon stands on a point.
  star2: starPath([1, 1 / Math.sqrt(3)], 6),
  hexagon: starPath([1], 6),
};

const SYMBOLS: Record<string, string> = {
  circle: 'circle',
  o: 'circle',
  square: 'square',
  s: 'square',
  diamond: 'diamond',
  d: 'diamond',
  triangle: 'triangle',
  t: 'triangle',
  x: X_SYMBOL_PATH,
  ...XY_SYMBOL_PATHS,
};

/** Curve symbol name (Phoebus or PyDM) to an ECharts symbol; unknown names draw circles. */
function symbolFor(symbol: string | null | undefined): string {
  if (symbol === undefined || symbol === null || symbol === 'none') return 'none';
  return SYMBOLS[symbol] ?? 'circle';
}

// Plot titles are sometimes HTML; ECharts wants plain text.
function stripHtml(value: string): string {
  return value.replace(/<[^>]*>/g, '').trim();
}

/** An [x, y] point when both are finite, else a gap in place. */
function pair(a: number | null | undefined, b: number | null | undefined): [number, number] | null {
  return isFiniteNumber(a) && isFiniteNumber(b) ? [a, b] : null;
}

/** The margin left of the left Y axis, before any room an align group adds. */
const GRID_LEFT = 4;

/** The room under the tick labels, with no x title and no legend. */
const GRID_FOOT = 4;

/** From the x axis line to the top of its title: below tick labels of the default 12 px. */
const X_NAME_GAP = 24;

/** The room the x title takes under the tick labels. */
const X_NAME_ROW = 18;

/** The plot title: its font and its distance from the top edge. */
const TITLE_FONT = 11;

const TITLE_TOP = 4;

/** The grid top under a title: the title row, then half a 12 px Y label and a gap. */
const TITLE_GRID_TOP = 28;

/**
 * The X (`at` 0) or Y (`at` 1) extent of the given curves' finite points, or
 * undefined with no data.
 */
function extentOf(points: readonly Point[][], at: 0 | 1 = 0): [number, number] | undefined {
  let lo = Infinity;
  let hi = -Infinity;
  for (const curve of points) {
    for (const p of curve) {
      if (p === null) continue;
      lo = Math.min(lo, p[at]);
      hi = Math.max(hi, p[at]);
    }
  }
  return lo <= hi ? [lo, hi] : undefined;
}

/** The room a Y axis title takes beside its tick labels, drawn along the axis (px). */
const Y_NAME_ROW = 16;

/** Arial's advance widths in em, by kind of character: the legend's width estimate. */
function textWidthEm(text: string): number {
  let em = 0;
  for (const ch of text) {
    em += /[A-Z]/.test(ch) ? 0.72 : /[ :/.,;|!il'[\]()-]/.test(ch) ? 0.3 : 0.56;
  }
  return em;
}

/** The legend's text size and the room each legend item takes besides its text (px). */
const LEGEND_FONT = 9;

const QWT_LEGEND_GAP = 16;

/** The rise of the legend per extra row: an item's height and the gap ECharts wraps with (px). */
const QWT_LEGEND_ROW_PITCH = 12 + QWT_LEGEND_GAP;

/**
 * The rows caCartesianPlot's legend takes across a box `width` wide. A
 * QwtLegend lays out every item, as many per row as fit (cacartesianplot.cpp:
 * 198-211), and the plot layout gives it the rows it needs. Widths are
 * estimated generously (Arial's, plus a tenth) so the room kept is never less
 * than the rows ECharts wraps the items into.
 */
export function qwtLegendRows(names: readonly string[], width: number | undefined): number {
  if (width === undefined || !(width > 0) || names.length === 0) return 1;
  const room = width - 10;
  let rows = 1;
  let x = 0;
  for (const name of names) {
    const item = QWT_LEGEND_ICON + 5 + textWidthEm(name) * LEGEND_FONT * 1.1;
    if (x > 0 && x + item > room) {
      rows += 1;
      x = 0;
    }
    x += item + QWT_LEGEND_GAP;
  }
  return rows;
}

/**
 * The room the left Y axis's title takes left of its tick labels: Qwt draws a
 * left axis title rotated along the axis, beside the scale.
 */
export function leftTitleRoom(props: Record<string, unknown>): number {
  const first = asAxes(props.yAxes)[0];
  return first && first.visible !== false && first.label ? Y_NAME_ROW : 0;
}

export function seriesData(
  curve: XYCurve,
  live: CurveData | undefined
): ([number, number] | null)[] {
  const y = live?.y ?? [];
  const x = live?.x;
  if (curve.x_channel && x) {
    return y.slice(0, Math.min(x.length, y.length)).map((v, i) => pair(x[i], v));
  }
  return y.map((v, i) => pair(i, v));
}

type Point = [number, number] | null;

type StickPoint = Point | { value: [number, number]; symbol: 'none' };

/**
 * Each point as a stick from the baseline (Qwt's default 0; caQtDM never sets
 * another): vertical from y=base, or horizontal from x=base. The baseline end
 * carries no symbol, and a gap separates one stick from the next.
 */
function sticks(points: readonly Point[], horizontal: boolean, base: number): StickPoint[] {
  return points.flatMap((p): StickPoint[] => {
    if (p === null) return [null];
    const start: [number, number] = horizontal ? [base, p[1]] : [p[0], base];
    return [{ value: start, symbol: 'none' }, p, null];
  });
}

/**
 * Where the sticks of a curve start on the axis they stand on. A linear axis
 * keeps Qwt's baseline 0. On a log axis 0 has no place: Qwt's drawSticks maps
 * it unbounded (qwt_plot_curve.cpp:596-597, undefined), so the sticks start at
 * the axis floor, as the fill does (closePolyline bounds it, :938-950): the
 * stated low end, else the decade under the lowest value, which an autoscaled
 * log axis keeps in its extent.
 */
function stickBase(
  axis: XYAxis | undefined,
  live: AxisLive | undefined,
  points: readonly Point[],
  horizontal: boolean
): number {
  if (axis?.logMode !== true) return 0;
  const [lo, hi] = axisEnds(axis, live);
  const floor = lo !== undefined && hi !== undefined ? Math.min(lo, hi) : lo;
  if (floor !== undefined && floor > 0) return floor;
  const values = points
    .filter((p): p is [number, number] => p !== null)
    .map((p) => (horizontal ? p[0] : p[1]))
    .filter((v) => v > 0);
  return values.length > 0 ? 10 ** Math.floor(Math.log10(Math.min(...values))) : 1;
}

/** The trace types drawn as a line series; `none` is a scatter. */
const LINE_TRACES = new Set(['line', 'sticks', 'horizontalSticks', 'step', 'fill']);

/**
 * The ECharts series of curve `i`: its `points` in the style its trace type,
 * symbol and line ask for, on Y axis `yIndex`. A fill is outlined in `fg`.
 */
function curveSeries(
  c: XYCurve,
  i: number,
  points: readonly Point[],
  yIndex: number,
  axes: { x: XYAxis | undefined; y: readonly XYAxis[]; live: AxesLive },
  fg: string | undefined
): Record<string, unknown> {
  const trace = c.traceType;
  const isLine =
    (trace !== undefined && LINE_TRACES.has(trace)) || (trace === undefined && c.lineStyle !== 0);
  const horizontal = trace === 'horizontalSticks';
  const s: Record<string, unknown> = {
    name: c.name || c.y_channel || `Curve ${i + 1}`,
    type: isLine ? 'line' : 'scatter',
    symbol: symbolFor(c.symbol),
    yAxisIndex: yIndex,
    data:
      trace === 'sticks' || horizontal
        ? sticks(
            points,
            horizontal,
            horizontal
              ? stickBase(axes.x, axes.live.x, points, true)
              : stickBase(axes.y[yIndex], axes.live[`y${yIndex}`], points, false)
          )
        : points,
  };
  if (typeof c.symbol === 'string' && Object.hasOwn(XY_SYMBOL_PATHS, c.symbol)) {
    s.symbolKeepAspect = true;
  }
  if (c.color) s.color = c.color;
  // A fill is outlined 2 px in the foreground (caQtDM's scaleColor), not the
  // curve colour (`cacartesianplot.cpp:811-829`).
  const outline = trace === 'fill' ? (fg ?? PLOT_COLORS.axisLine) : undefined;
  const emphasis = emphasisFor(c.color);
  if (emphasis) {
    s.emphasis = outline === undefined ? emphasis : { ...emphasis, lineStyle: { color: outline } };
  }
  if (isFiniteNumber(c.symbolSize)) s.symbolSize = c.symbolSize;
  if (isLine) {
    s.lineStyle =
      outline === undefined
        ? { type: dashFromLineStyle(c.lineStyle), width: c.lineWidth ?? 1 }
        : { type: dashFromLineStyle(c.lineStyle), width: 2, color: outline };
    s.connectNulls = false;
    // y[i] holds over (x[i-1], x[i]]: the line turns at the previous point's x.
    if (trace === 'step') s.step = 'start';
    // Filled to Qwt's baseline 0 in the curve colour; a log axis bounds it to
    // LogMin (qwt_plot_curve.cpp:938-950, qwt_transform.cpp:14, 104): its floor.
    const log = axes.y[yIndex]?.logMode === true;
    if (trace === 'fill') {
      s.areaStyle = { color: c.color, opacity: 1, origin: log ? 'start' : 0 };
    }
  } else {
    s.itemStyle = { opacity: 1 };
  }
  return s;
}

/** The legend of a plot's `series`, in `fg`: a Qwt plot's own, else the shared row `legend`. */
function legendOption(
  legend: Record<string, unknown>,
  series: readonly Record<string, unknown>[],
  curves: readonly XYCurve[],
  qwt: boolean,
  fg: string | undefined
): Record<string, unknown> {
  if (qwt) {
    // A QwtLegend lays out every item and has no pager (cacartesianplot.cpp:198-211):
    // a plain legend, wrapping onto the rows the grid keeps for it.
    return {
      type: 'plain',
      bottom: 0,
      padding: [0, 5],
      data: series.map((s, i) => ({
        name: s.name as string,
        icon: qwtLegendIcon(curves[i]!.lineWidth),
      })),
      itemWidth: QWT_LEGEND_ICON,
      itemHeight: QWT_LEGEND_ICON,
      itemGap: QWT_LEGEND_GAP,
      textStyle: { fontSize: LEGEND_FONT, color: fg ?? PLOT_COLORS.text },
    };
  }
  return {
    ...legend,
    data: series.map((s) => s.name as string),
    textStyle: {
      ...(legend.textStyle as Record<string, unknown>),
      color: fg ?? PLOT_COLORS.text,
    },
  };
}

/**
 * Pure ECharts option for an `xy-plot` from its props and the sampled live data
 * per curve. `alignPad` is the room an align group adds left of the left Y axis,
 * so its plot area starts where the group's widest left axis ends. `held` is
 * the extent each axis last drew with data, kept by an empty plot. `box` is
 * the widget's size: with it a Qwt plot fits its Y labels and its legend rows
 * to the room they have.
 */
export function buildXYOption(
  props: Record<string, unknown>,
  live: Record<number, CurveData>,
  axesLive: AxesLive = {},
  alignPad = 0,
  held: AxesHeld = {},
  box?: { width: number; height: number }
): EChartsOption {
  const curves = asCurves(props.curves);
  const yAxes = asAxes(props.yAxes);
  const xAxis = isObject(props.xAxis) ? (props.xAxis as XYAxis) : undefined;
  const title = typeof props.title === 'string' ? stripHtml(props.title) : '';
  // A converted plot carries Phoebus's colours: title, legend and X axis in the
  // foreground, each Y axis in its own colour, the whole widget on the background.
  const fg = styleProp(props.foregroundColor);
  const bg = styleProp(props.backgroundColor);
  // A caCartesianPlot's own colours, as on the strip chart: with a surround the
  // band around the plot is the surround and the plot area the background;
  // without one the whole widget is the background.
  const surround = styleProp(props.surroundColor);
  const gridColor = styleProp(props.gridColor);
  const qwt = isQwtPlot(props);

  const curvePoints = curves.map((c, i) => seriesData(c, live[i]));
  // The Y axis each curve is drawn against, by index.
  const curveAxis = curves.map((c) =>
    Math.max(
      0,
      yAxes.findIndex((a) => a.name === c.yAxisName)
    )
  );
  const series = curves.map((c, i) =>
    curveSeries(c, i, curvePoints[i]!, curveAxis[i]!, { x: xAxis, y: yAxes, live: axesLive }, fg)
  );

  // The x title stands centred under the tick labels, in a row of its own:
  // at the axis's end (ECharts' default) it lies outside the room the grid
  // keeps for the labels, and is cut at the box.
  const extent = extentOf(curvePoints);
  const empty = extent === undefined;
  const x = axisOption(xAxis, fg, gridColor, axesLive.x, extent, empty, held.x, qwt);
  const xTitled = typeof x.name === 'string' && x.name !== '' && x.show !== false;
  if (xTitled) {
    x.nameLocation = 'middle';
    x.nameGap = X_NAME_GAP;
  }
  // The legend is one row at the foot, under the x title: ECharts 6 draws it
  // at the foot by default, but over the plot, across the x axis.
  const foot = GRID_FOOT + (xTitled ? X_NAME_ROW : 0);
  const row = props.showLegend === true ? legendRow(foot) : { legend: undefined, gridBottom: foot };
  const { legend } = row;
  // A Qwt plot's legend wraps onto the rows its items need; the plot keeps them.
  const legendRows =
    legend !== undefined && qwt
      ? qwtLegendRows(
          series.map((s) => s.name as string),
          box?.width
        )
      : 1;
  const gridBottom = row.gridBottom + (legendRows - 1) * QWT_LEGEND_ROW_PITCH;

  const yOptions =
    yAxes.length > 0
      ? yAxes.map((a, i) =>
          axisOption(
            a,
            styleProp(a.color) ?? fg,
            gridColor,
            axesLive[`y${i}`],
            extentOf(
              curvePoints.filter((_, k) => curveAxis[k] === i),
              1
            ),
            empty,
            held[`y${i}`],
            qwt
          )
        )
      : [axisOption(undefined, fg, gridColor, undefined, undefined, empty, held.y0, qwt)];
  // A Y axis title stands rotated along its axis, beside the tick labels (Qwt
  // rotates a left title by -90 degrees, a right one by 90), in a band the
  // grid keeps for it: the left axis's on the left, the second's on the right.
  let rightRoom = 0;
  yOptions.forEach((y, i) => {
    if (typeof y.name !== 'string' || y.name === '' || y.show === false) return;
    Object.assign(y, {
      nameLocation: 'middle',
      nameRotate: i === 0 ? 90 : -90,
      nameGap: 2,
      nameMoveOverlap: true,
    });
    if (i === 1) rightRoom = Y_NAME_ROW;
  });

  const grid: Record<string, unknown> = {
    left: GRID_LEFT + Math.max(0, alignPad) + leftTitleRoom(props),
    right: 8 + rightRoom,
    top: title ? TITLE_GRID_TOP : 8,
    bottom: gridBottom,
    // The labels stay inside the box, the first and last X tick labels too: Qwt narrows the canvas
    // by the end labels' half width (QwtScaleWidget::getBorderDistHint, QwtPlotLayout), where
    // `containLabel` lets them run past the box edge and be cut.
    outerBoundsMode: 'same',
    outerBoundsContain: 'axisLabel',
  };
  // A Qwt plot's canvas is a series of its own (qwtCanvas.ts), one row and
  // column larger than the grid, so a value at either end of a scale is on it;
  // its axis lines stand one pixel off, outside it, as Qwt's scale widgets do.
  const canvas = surround !== undefined && bg !== undefined && qwt ? bg : undefined;
  if (surround !== undefined && bg !== undefined && !qwt) {
    grid.show = true;
    grid.backgroundColor = bg;
    grid.borderWidth = 0;
  }
  if (canvas !== undefined) for (const a of [x, ...yOptions]) a.offset = QWT_AXIS_OFFSET;
  // The Y axis's length in the box: the grid less the X labels under it and
  // half the top label, which the grid keeps inside the box.
  if (qwt && box !== undefined) {
    const axisPx =
      box.height -
      (grid.top as number) -
      gridBottom -
      (x.show === false ? 0 : xLabelRoom(xAxis?.timeScale === true && !xAxis.logMode)) -
      AXIS_LABEL_PX / 2;
    for (const y of yOptions) {
      const ticks = (y.axisTick as { customValues?: number[] } | undefined)?.customValues;
      if (ticks === undefined || !isFiniteNumber(y.min) || !isFiniteNumber(y.max)) continue;
      y.axisLabel = {
        ...(y.axisLabel as object),
        customValues: fittingLabels(ticks, axisPx, y.max - y.min),
      };
    }
  }
  const option: Record<string, unknown> = {
    // The widget box is painted by the wrapper (`plotBoxColor`), under the
    // viewer's disconnected cue: a chart background would cover the cue.
    backgroundColor: 'transparent',
    animation: false,
    grid,
    xAxis: x,
    yAxis: yOptions,
    series: canvas !== undefined ? [...series, qwtCanvasSeries(canvas)] : series,
  };
  if (title) {
    // Qwt lays the title out above the canvas: a row of its own from the top
    // edge, clear of the plot and of the top Y label standing over it. A Qwt
    // plot's title is plain, not bold (QwtText with QFont("Arial", 9),
    // cacartesianplot.cpp:652-658; QwtText::setFont, qwt_text.cpp:329-333).
    option.title = {
      text: title,
      left: 'center',
      top: TITLE_TOP,
      padding: 0,
      textStyle: {
        fontSize: TITLE_FONT,
        ...(qwt ? { fontWeight: 'normal' } : {}),
        color: fg ?? PLOT_COLORS.title,
      },
    };
  }
  if (legend !== undefined) option.legend = legendOption(legend, series, curves, qwt, fg);
  return option as EChartsOption;
}

/** The side of Qwt's legend icon (QwtPlotItem's legendIconSize 8x8, qwt_plot_item.cpp:29). */
const QWT_LEGEND_ICON = 8;

/**
 * caCartesianPlot's legend icon: a horizontal line in the curve's pen across
 * the 8x8 icon, no symbol, for every curve style (LegendShowLine only,
 * cacartesianplot.cpp:127; qwt_plot_curve.cpp:1136-1148). The legend keeps
 * the path's aspect, so the line is the icon's width and the pen's thickness.
 */
function qwtLegendIcon(lineWidth: number | undefined): string {
  const w = Math.min(QWT_LEGEND_ICON, Math.max(1, isFiniteNumber(lineWidth) ? lineWidth : 1));
  return `path://M0,0L${QWT_LEGEND_ICON},0L${QWT_LEGEND_ICON},${w}L0,${w}Z`;
}

/**
 * The colour of the whole widget box: the surround when the plot states one
 * (the plot area then takes the background), else the background.
 */
export function plotBoxColor(props: Record<string, unknown>): string | undefined {
  return styleProp(props.surroundColor) ?? styleProp(props.backgroundColor);
}
