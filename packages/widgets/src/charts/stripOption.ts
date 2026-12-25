// The ECharts option of a strip chart: its value axes, traces and legend, from
// the props and the recorded samples. No React.

import { finiteOrUndefined, isFiniteNumber } from './chartValues.js';
import {
  PLOT_COLORS,
  emphasisFor,
  gridLineStyle,
  numberLabel,
  themedAxisParts,
} from './plotTheme.js';
import { styleProp } from '../shared/styleProp.js';
import { type Sample } from './sampleRing.js';
import { QWT_AXIS_OFFSET, qwtCanvasSeries } from './qwtCanvas.js';
import {
  timeStep,
  timeAxisRange,
  clockTicks,
  labelledTicks,
  timeAxisLabels,
  timeAxisForm,
  clockLabel,
} from './stripTimeAxis.js';

/** One trace: its channel, name, axis and look. */
export interface StripTrace {
  pv?: string;
  name?: string;
  color?: string;
  lineWidth?: number;
  /** Index into `yAxes`. */
  axis?: number;
  /**
   * `line`, `step` (hold each value until the next), `fill` (a line filled down to 0
   * in its colour, caStripPlot's FillUnder), `none` (points only).
   */
  traceType?: string;
  visible?: boolean;
}

/** One value axis. */
interface StripAxis {
  title?: string;
  autoscale?: boolean;
  minimum?: number;
  maximum?: number;
  logScale?: boolean;
  grid?: boolean;
  visible?: boolean;
  color?: string;
  /**
   * Where each end comes from: `channel` is the display limit of the axis's channel
   * (the first trace on the axis), `stated` the `minimum`/`maximum`. An axis that
   * carries either field draws 0..10 when its resulting ends are equal; an absent end
   * is `stated`. Only on an axis that is not autoscaled.
   */
  minSource?: 'channel' | 'stated';
  maxSource?: 'channel' | 'stated';
}

/** A channel's display limits, as far as it has reported them. */
export interface ChannelLimits {
  lower?: number;
  upper?: number;
}

/** The time span shown when `timeRange` is not a positive number of seconds. */
const DEFAULT_RANGE_S = 60;

/** The time span the chart shows, in seconds. */
export function rangeSeconds(props: Record<string, unknown>): number {
  return typeof props.timeRange === 'number' && props.timeRange > 0
    ? props.timeRange
    : DEFAULT_RANGE_S;
}

/** The plot area's margins in px, left and right of the time axis. */
export const PLOT_LEFT = 48;

export const PLOT_RIGHT = 16;

export function asList<T>(value: unknown): T[] {
  return Array.isArray(value)
    ? value.filter((v): v is T => typeof v === 'object' && v !== null)
    : [];
}

/**
 * The recording each trace draws, by position: its channel and how many traces
 * before it show the same channel. A trace keeps its history when the list is
 * reordered; a trace without a channel records nothing.
 */
export function traceKeys(traces: readonly StripTrace[]): (string | undefined)[] {
  const seen = new Map<string, number>();
  return traces.map((trace) => {
    if (!trace.pv) return undefined;
    const n = seen.get(trace.pv) ?? 0;
    seen.set(trace.pv, n + 1);
    return `${trace.pv}\u0000${n}`;
  });
}

/** The room the time axis's title takes under its labels (px). */
const X_TITLE_PX = 14;

/** The room the time axis's line, ticks and labels take; a hidden axis frees it (px). */
const X_LABELS_PX = 24;

/** Only the ends that are numbers, so an absent end stays ECharts' own. */
function definedRange(r: { min?: number; max?: number }): { min?: number; max?: number } {
  return {
    ...(r.min !== undefined ? { min: r.min } : {}),
    ...(r.max !== undefined ? { max: r.max } : {}),
  };
}

/**
 * The range of an autoscaled axis that holds no sample yet. caStripPlot starts
 * at 0..1000 (`castripplot.cpp:122`), caQtDM sets the stated limits at start
 * (`caqtdm_lib.cpp:3515-3518`) and autoscale moves the scale only once its
 * bounds are finite (`castripplot.cpp:1136`): the stated ends, else 0..1000.
 * A log axis cannot reach 0: there the low end is three decades under the
 * high one. ECharts draws no labels on an empty axis of its own.
 */
function emptyRange(axis: StripAxis): { min: number; max: number } {
  const min = finiteOrUndefined(axis.minimum) ?? 0;
  const max = finiteOrUndefined(axis.maximum) ?? 1000;
  return { min: axis.logScale && !(min > 0) ? max / 1000 : min, max };
}

/** The one value axis of a chart that states no `yAxes`: it follows its data. */
const UNSTATED_AXIS: StripAxis = {};

/**
 * The ends of an axis that is not autoscaled, an absent one at the format's
 * default: 0 to 100. A log axis cannot reach 0: there an absent low end is
 * three decades under the high one, as in {@link emptyRange}. An absent end
 * whose default would leave the axis empty or inverted stays absent, and
 * follows the data.
 */
function withDefaultEnds(
  axis: StripAxis,
  min: number | undefined,
  max: number | undefined
): { min?: number; max?: number } {
  const high = max ?? 100;
  const low = min ?? (axis.logScale ? high / 1000 : 0);
  return low < high ? { min: low, max: high } : { min, max };
}

/**
 * The y range of a value axis that is not autoscaled. On an axis carrying
 * `minSource` or `maxSource`, each `channel` end is the channel's display limit
 * (the stated value until the channel reports one), and the range falls back to
 * 0..10 when the resulting ends are equal (`caqtdm_lib.cpp:6486-6495`). An axis
 * with neither field keeps its stated ends. An end neither gives is
 * {@link withDefaultEnds}'.
 */
function axisRange(
  axis: StripAxis,
  channel: string | undefined,
  channelLimits: Readonly<Record<string, ChannelLimits>>
): { min?: number; max?: number } {
  if (axis === UNSTATED_AXIS) return {};
  const stated = { min: finiteOrUndefined(axis.minimum), max: finiteOrUndefined(axis.maximum) };
  const sourced = axis.minSource !== undefined || axis.maxSource !== undefined;
  if (!sourced || channel === undefined) return withDefaultEnds(axis, stated.min, stated.max);
  const limits = channelLimits[channel] ?? {};
  const min =
    axis.minSource === 'channel' ? (finiteOrUndefined(limits.lower) ?? stated.min) : stated.min;
  const max =
    axis.maxSource === 'channel' ? (finiteOrUndefined(limits.upper) ?? stated.max) : stated.max;
  if (min !== undefined && min === max) return { min: 0, max: 10 };
  return withDefaultEnds(axis, min, max);
}

/**
 * caStripPlot's text in px: axis labels and legend in Arial 9
 * (castripplot.cpp:186-187, 807), axis titles in Arial 10 (:1400-1410).
 */
const QWT_STRIP_FONT = 12;

const QWT_STRIP_TITLE_FONT = 13;

/**
 * A caStripPlot's axes, and with them its grid lines, lie above its curves and
 * fills (an ECharts line series is z 3). Qwt paints items by ascending z
 * (qwt_plot_dict.cpp:54, qwt_plot.cpp:764-768): the grid is z 10
 * (qwt_plot_grid.cpp:54), curve i and fill i are z i with i < MAXCURVES = 7
 * (castripplot.cpp:140-142, 783-788). The axis lines stand outside the canvas,
 * where no series is drawn.
 */
const QWT_STRIP_GRID_Z = 4;

/** The text of a strip that states no time-axis form (px). */
const STRIP_FONT = 9;

/**
 * A Y limit as caStripPlot's legend prints it: `%.1f`, then trailing zeros
 * and a bare decimal point dropped (castripplot.cpp:716-740, 1517-1535).
 */
export function legendLimit(v: number): string {
  const s = v.toFixed(1);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/** Whether an axis is caStripPlot's fixedScale: not autoscaled. */
function fixedScale(axis: StripAxis): boolean {
  return axis.autoscale === false || axis.autoscale === undefined;
}

/**
 * Which ends of a stated linear scale get a grid line. A Qwt grid draws one at
 * each major tick only (qwt_plot_grid.cpp:316-323), and a scale end is a major
 * tick only on a multiple of the step (qwt_scale_engine.cpp:664-679); ECharts
 * adds both ends as ticks. Its step for the scale is nice((max - min) / 5),
 * rounded to 1, 2, 3, 5 or 10 times a power of ten (echarts util/number.js `nice`).
 */
function endGridLines(r: { min?: number; max?: number }): {
  showMinLine?: boolean;
  showMaxLine?: boolean;
} {
  const { min, max } = r;
  if (min === undefined || max === undefined || !(max > min)) return {};
  const raw = (max - min) / 5;
  const exp10 = 10 ** Math.floor(Math.log10(raw));
  const f = raw / exp10;
  const step = (f < 1.5 ? 1 : f < 2.5 ? 2 : f < 4 ? 3 : f < 7 ? 5 : 10) * exp10;
  const onStep = (v: number) => Math.abs(v / step - Math.round(v / step)) < 1e-6;
  return { showMinLine: onStep(min), showMaxLine: onStep(max) };
}

/**
 * The ECharts option of a strip chart over `samples` (per recording, keyed as
 * `traceKeys` names them) at time `now`.
 */
export function buildStripOption(
  props: Record<string, unknown>,
  samples: Readonly<Record<string, readonly Sample[]>>,
  now: number,
  fontFamily?: string,
  plotWidth?: number,
  channelLimits: Readonly<Record<string, ChannelLimits>> = {}
): Record<string, unknown> {
  const traces = asList<StripTrace>(props.traces);
  const axes = asList<StripAxis>(props.yAxes);
  const yAxes = axes.length > 0 ? axes : [UNSTATED_AXIS];
  const rangeS = rangeSeconds(props);
  const grid = props.showGrid === true;
  const title = typeof props.title === 'string' ? props.title : '';
  const fg = typeof props.foregroundColor === 'string' ? props.foregroundColor : undefined;
  const text = fg ?? PLOT_COLORS.text;
  // With a surround the wrapper paints the band around the plot, so the plot
  // area takes the background (caQtDM's canvas); without one the wrapper
  // paints the whole box in the background, as it always has.
  const plotBackground =
    typeof props.surroundColor === 'string' && typeof props.backgroundColor === 'string'
      ? props.backgroundColor
      : undefined;

  const gridColor = styleProp(props.gridColor);
  // caStripPlot's XaxisEnabled: only a stated false hides the time axis, its labels and its title.
  const showX = props.showXAxis !== false;
  const xTitle =
    showX && typeof props.xTitle === 'string' && props.xTitle !== '' ? props.xTitle : undefined;
  const form = timeAxisForm(props);
  // A caStripPlot, the one strip that states its time-axis form, draws its
  // text, legend and fixed Y scale as caQtDM does.
  const qwt = form !== undefined;
  const centre = qwt ? 0.5 : 0;
  const font = qwt ? QWT_STRIP_FONT : STRIP_FONT;
  const step =
    form === undefined && plotWidth !== undefined && plotWidth > 0
      ? timeStep(rangeS * 1000, plotWidth)
      : undefined;
  // An elapsed axis counts back from now in its unit; the others are in ms.
  const x = (t: number) => (form?.kind === 'elapsed' ? (t - now) / form.unitMs : t);
  const ticks = clockTicks(form, now, rangeS);
  const customTicks = ticks.length > 0 ? { customValues: ticks } : {};
  // Every tick keeps its mark (and its grid line); the labels go where they fit.
  const customLabels =
    form?.kind === 'clock' && ticks.length > 0
      ? {
          customValues: labelledTicks(
            ticks,
            (rangeS * 1000) / form.ticks,
            rangeS * 1000,
            plotWidth,
            font,
            clockLabel
          ),
        }
      : {};

  const axisOf = (trace: StripTrace) =>
    Math.min(Math.max(0, Math.trunc(trace.axis ?? 0)), yAxes.length - 1);
  // An axis's channel is the pv of the first trace drawn against it.
  const axisChannel = yAxes.map((_, i) => traces.find((t) => t.pv && axisOf(t) === i)?.pv);
  // On a fixed scale caStripPlot draws the Y scale's line and ticks in the
  // colour of the curve that owns it, the first one on the axis: it sets only
  // QPalette::WindowText (castripplot.cpp:682-686), which Qwt draws the
  // backbone and ticks with (qwt_abstract_scale_draw.cpp:202, 231). Labels and
  // title keep QPalette::Text, the scale colour (qwt_abstract_scale_draw.cpp:182,
  // qwt_scale_widget.cpp:695; castripplot.cpp:1466-1478). A stated axis colour
  // still wins for all of them.
  const axisColor = yAxes.map((a, i) =>
    a.color !== undefined
      ? a.color
      : qwt && fixedScale(a)
        ? traces.find((t) => axisOf(t) === i)?.color
        : undefined
  );
  // caStripPlot's legend on a fixed scale: each curve's title with the limits
  // in use, "FX:SY [0,10]" (legendText, castripplot.cpp:716-740).
  const legendTexts = new Map<string, string>();

  const gridTop = (title ? 32 : 16) + centre;
  const gridBottom =
    (props.showLegend ? 44 : 28) -
    (showX ? 0 : X_LABELS_PX) +
    (xTitle !== undefined ? X_TITLE_PX : 0) -
    centre;
  // A caStripPlot's scale ends stand on the edge pixels' centres; its FillUnder
  // area reaches the canvas's edge, where Qwt's brush ends (qwt_plot.cpp:829-856),
  // so the edge row and column are filled in full. It is drawn a whole range past
  // the scale end it lies on or beyond, and the canvas clip cuts it at the edge
  // (clipSeriesToCanvas), as Qwt's canvas clips it.
  /** A fill's baseline 0, moved a range past the scale end it lies on or beyond. */
  const fillOrigin = (a: StripAxis, pv: string | undefined): number | 'start' => {
    const { min, max } = axisRange(a, pv, channelLimits);
    if (!qwt || !fixedScale(a)) return a.logScale ? 'start' : 0;
    if (min === undefined || max === undefined || !(max > min)) return a.logScale ? 'start' : 0;
    if (a.logScale) return min > 0 ? min / (max / min) : 'start';
    return min >= 0 ? min - (max - min) : max <= 0 ? max + (max - min) : 0;
  };

  const keys = traceKeys(traces);
  const series = traces.flatMap((trace, i) => {
    if (trace.visible === false) return [];
    const key = keys[i];
    const recorded = (key !== undefined && samples[key]) || [];
    const last = recorded[recorded.length - 1];
    // The last value holds until now: the line reaches the right edge.
    const fill = trace.traceType === 'fill';
    // A fill holds its last value a whole range past now, so its newest edge lies
    // beyond the canvas's last column and the clip cuts it there.
    const held =
      last !== undefined && last[1] !== null
        ? [...recorded, [fill && qwt ? now + rangeS * 1000 : now, last[1]]]
        : recorded;
    const data = form?.kind === 'elapsed' ? held.map(([t, v]) => [x(t as number), v]) : held;
    const axis = axisOf(trace);
    const points = trace.traceType === 'none';
    const name = trace.name || trace.pv || `Trace ${i + 1}`;
    const yAxis = yAxes[axis]!;
    if (qwt && fixedScale(yAxis)) {
      const { min, max } = axisRange(yAxis, trace.pv, channelLimits);
      if (min !== undefined && max !== undefined) {
        legendTexts.set(name, `${name} [${legendLimit(min)},${legendLimit(max)}]`);
      }
    }
    return [
      {
        name,
        type: 'line' as const,
        yAxisIndex: axis,
        showSymbol: points,
        symbolSize: 4,
        connectNulls: false,
        ...(trace.traceType === 'step' ? { step: 'end' as const } : {}),
        // Filled to Qwt's baseline 0, which a log axis bounds to LogMin
        // (qwt_plot_curve.cpp:938-950, qwt_transform.cpp:14, 104): its floor.
        ...(trace.traceType === 'fill'
          ? {
              areaStyle: {
                color: trace.color,
                opacity: 1,
                origin: fillOrigin(yAxis, trace.pv),
              },
            }
          : {}),
        data,
        lineStyle: {
          color: trace.color,
          width: points ? 0 : (trace.lineWidth ?? 2),
          // A plain curve's pen is QPen(c, 0) (castripplot.cpp:1486): Qt's default
          // square cap and bevel join. The square cap also marks its path for
          // PLAIN_CURVE_CSS; a fill curve keeps the chart's own pen, antialiased.
          ...(qwt && trace.traceType !== 'fill'
            ? { cap: 'square' as const, join: 'bevel' as const }
            : {}),
        },
        itemStyle: { color: trace.color },
        ...(emphasisFor(trace.color) ? { emphasis: emphasisFor(trace.color) } : {}),
      },
    ];
  });

  // The axes a drawn trace holds a value on; any other autoscaled axis is empty.
  const sampled = new Set(
    series.filter((s) => s.data.some((p) => isFiniteNumber(p[1]))).map((s) => s.yAxisIndex)
  );

  return {
    backgroundColor: 'transparent',
    animation: false,
    textStyle: { fontFamily },
    // caStripPlot's Qwt title is a row of its own above the canvas. ECharts 6
    // offsets a title 20 px from the top by default, onto the grid's top line,
    // so the title states its row: 4 px from the top edge, as XYPlot's.
    title: title
      ? {
          text: title,
          left: 'center',
          top: 4,
          padding: 0,
          // caStripPlot's is plain, not bold: QwtText with QFont("Arial", 10)
          // (castripplot.cpp:1374-1380).
          textStyle: {
            fontSize: 11,
            ...(qwt ? { fontWeight: 'normal' as const } : {}),
            color: fg ?? PLOT_COLORS.title,
          },
        }
      : undefined,
    grid: {
      // A caStripPlot's grid edges stand on pixel centres (qwtCanvas.ts): a value
      // at a scale end fills the canvas's edge row or column, in full.
      left: PLOT_LEFT + centre,
      right: PLOT_RIGHT - centre,
      top: gridTop,
      bottom: gridBottom,
      // A caStripPlot's canvas is a series of its own (qwtCanvas.ts), one row
      // and column larger, so a value at either end of the scale is on it.
      ...(plotBackground !== undefined && !qwt
        ? { show: true, backgroundColor: plotBackground, borderWidth: 0 }
        : {}),
    },
    tooltip: { trigger: 'axis' as const },
    xAxis: {
      ...timeAxisRange(form, now, rangeS, step),
      ...themedAxisParts(fg),
      // Qwt's time scale runs along the canvas's bottom edge wherever 0 is
      // (castripplot.cpp:1357), not on a Y value 0 inside the plot.
      // Outside the canvas, as Qwt's scale widget is (qwtCanvas.ts).
      ...(qwt
        ? {
            offset: QWT_AXIS_OFFSET,
            axisLine: { ...themedAxisParts(fg).axisLine, onZero: false },
            z: QWT_STRIP_GRID_Z,
          }
        : {}),
      ...(xTitle !== undefined
        ? {
            name: xTitle,
            nameLocation: 'middle' as const,
            nameGap: 22,
            nameTextStyle: { fontSize: 9, color: text },
          }
        : {}),
      axisLabel: {
        fontSize: font,
        color: text,
        // A clock form's labels are chosen to fit (labelledTicks): ECharts would
        // drop the mark of every label it hides as overlapping.
        hideOverlap: form?.kind !== 'clock' || ticks.length === 0,
        ...timeAxisLabels(form, rangeS),
        ...customLabels,
        ...(showX ? {} : { show: false }),
      },
      // The axis tick's values also place the grid lines.
      ...(ticks.length > 0 ? { axisTick: customTicks } : {}),
      // A hidden axis keeps its grid lines, as a Qwt grid outlives its axis widget.
      ...(showX
        ? {}
        : {
            axisLine: { ...themedAxisParts(fg).axisLine, show: false },
            axisTick: { show: false, ...customTicks },
          }),
      splitLine: {
        show: grid,
        lineStyle: gridLineStyle(gridColor, fg, qwt),
        // A stated form's ticks are the clock ticks or the elapsed steps, ends
        // included when they fall on one; each gets a grid line and nothing
        // else does, as on Qwt's time scale (qwt_plot_grid.cpp:316-323).
      },
    },
    yAxis: yAxes.map((a, i) => ({
      type: a.logScale ? ('log' as const) : ('value' as const),
      name: a.title ?? '',
      // A title stands rotated along its axis, beside the labels, as Qwt draws
      // an axis title (a left one by -90 degrees, a right one by 90).
      ...(a.title
        ? {
            nameLocation: 'middle' as const,
            nameRotate: i % 2 === 0 ? 90 : -90,
            nameGap: 4,
            nameMoveOverlap: true,
          }
        : {}),
      show: a.visible !== false,
      position: i % 2 === 0 ? 'left' : 'right',
      scale: true,
      ...(fixedScale(a)
        ? definedRange(axisRange(a, axisChannel[i], channelLimits))
        : sampled.has(i)
          ? {}
          : emptyRange(a)),
      ...themedAxisParts(axisColor[i] ?? fg),
      // Qwt's scale stands at the canvas's left edge wherever 0 is
      // (castripplot.cpp:1364), not on the time axis's 0.
      ...(qwt
        ? {
            offset: QWT_AXIS_OFFSET,
            axisLine: { ...themedAxisParts(axisColor[i] ?? fg).axisLine, onZero: false },
            z: QWT_STRIP_GRID_Z,
          }
        : {}),
      axisLabel: {
        fontSize: font,
        color: a.color ?? text,
        // Qwt's labels: no group separators.
        ...(qwt ? { formatter: numberLabel } : {}),
      },
      nameTextStyle: {
        color: a.color ?? text,
        ...(qwt ? { fontSize: QWT_STRIP_TITLE_FONT } : {}),
      },
      splitLine: {
        show: grid || a.grid === true,
        lineStyle: gridLineStyle(gridColor, a.color ?? fg, qwt),
        ...(qwt && !a.logScale && fixedScale(a)
          ? endGridLines(axisRange(a, axisChannel[i], channelLimits))
          : {}),
      },
    })),
    legend: props.showLegend
      ? {
          bottom: 0,
          textStyle: { fontSize: font, color: text },
          // Qwt's legend icon for a curve: a filled 8x8 square in its pen
          // colour (qwt_plot_curve.cpp:1110-1133, qwt_plot_item.cpp:29).
          ...(qwt
            ? {
                padding: [2, 5],
                icon: 'rect',
                itemWidth: 8,
                itemHeight: 8,
                formatter: (n: string) => legendTexts.get(n) ?? n,
              }
            : {}),
        }
      : undefined,
    series:
      qwt && plotBackground !== undefined ? [...series, qwtCanvasSeries(plotBackground)] : series,
  };
}
