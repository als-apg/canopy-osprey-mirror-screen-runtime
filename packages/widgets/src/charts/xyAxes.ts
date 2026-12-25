// The axes of an XY plot: reading them from the props, the live state of a
// channel-scaled one, and its ECharts option with Qwt's scales and ticks.

import { isFiniteNumber, pad2 } from './chartValues.js';
import { gridLineStyle, numberLabel, themedAxisParts } from './plotTheme.js';

export interface XYCurve {
  x_channel?: string | null;
  y_channel?: string;
  name?: string;
  color?: string;
  symbol?: string | null;
  symbolSize?: number;
  traceType?: string;
  lineWidth?: number;
  lineStyle?: number;
  yAxisName?: string;
}

export interface XYAxis {
  name?: string;
  label?: string;
  autoRange?: boolean;
  logMode?: boolean;
  minRange?: number;
  maxRange?: number;
  grid?: boolean;
  visible?: boolean;
  /** A Y axis's own colour (Phoebus `y_axis/color`). */
  color?: string;
  /** X only: values are ms since the epoch, labelled in local time (caCartesianPlot `time`). */
  timeScale?: boolean;
  /** X only: exactly this many equal steps on a time or linear axis (caQtDM `numberOfXticks`). */
  ticks?: number;
  /** The range comes from curve 0's channel display limits at its connect. */
  rangeFromChannel?: boolean;
  /** A channel whose value sets the axis's low end. */
  minChannel?: string;
  /** A channel whose value sets the axis's high end. */
  maxChannel?: string;
}

/**
 * The live state of one channel-scaled axis (caqtdm_lib.cpp:6338-6370).
 * `connect` is the range curve 0's channel gave at its last connect, or
 * `'auto'` once its display limits were unusable: the axis then autoscales
 * for good. `min`/`max` are the latest values of the limit channels; each
 * moves its own end only.
 */
export interface AxisLive {
  connect?: readonly [number, number] | 'auto';
  min?: number;
  max?: number;
}

/** The live state of every axis: `x`, and `y0`, `y1`, ... by Y axis index. */
export type AxesLive = Readonly<Record<string, AxisLive>>;

export type AxisEvent =
  | { kind: 'connect'; lower: number | undefined; upper: number | undefined }
  | { kind: 'limit'; end: 'min' | 'max'; value: number };

/**
 * One event on a channel-scaled axis. A connect with unequal display limits
 * takes them for both ends (a reconnect too, while the axis is still channel
 * scaled); equal, absent or 0/0 limits switch it to autoscale for good. A limit
 * channel's value replaces its own end and leaves the other where it is.
 */
export function axisEvent(state: AxisLive | undefined, event: AxisEvent): AxisLive {
  const s = state ?? {};
  if (event.kind === 'limit') {
    return s[event.end] === event.value ? s : { ...s, [event.end]: event.value };
  }
  if (s.connect === 'auto') return s;
  const { lower, upper } = event;
  if (isFiniteNumber(lower) && isFiniteNumber(upper) && lower !== upper) {
    return { connect: [lower, upper] };
  }
  return { connect: 'auto' };
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function asCurves(value: unknown): XYCurve[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isObject) as XYCurve[];
}

export function asAxes(value: unknown): XYAxis[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isObject) as XYAxis[];
}

/** The stated range, when the axis is not autoscaled and states both ends. */
function statedRange(axis: XYAxis): [number, number] | undefined {
  return !axis.autoRange && isFiniteNumber(axis.minRange) && isFiniteNumber(axis.maxRange)
    ? [axis.minRange, axis.maxRange]
    : undefined;
}

/**
 * The ends the axis shows, low end first as stated (an inverted range keeps
 * low > high); an absent end autoscales. Without live state this is the stated
 * range. With it: the range of the last connect (none once it went to
 * autoscale), the stated range before any connect, and over either the latest
 * limit channel values, each at its own end.
 */
export function axisEnds(
  axis: XYAxis,
  live: AxisLive | undefined
): [number | undefined, number | undefined] {
  const base = live?.connect === 'auto' ? undefined : (live?.connect ?? statedRange(axis));
  return [live?.min ?? base?.[0], live?.max ?? base?.[1]];
}

/** Qwt's `divideInterval`: the smallest of {1, 2, 5, 10}·10^p at least width/steps. */
function qwtStep(width: number, steps: number): number {
  const v = width / steps;
  const p = Math.floor(Math.log10(v));
  const base = 10 ** p;
  for (const f of [1, 2, 5, 10]) if (f * base >= v * (1 - 1e-12)) return f * base;
  return 10 * base;
}

/** Ticks of a date-aligned step, in ms: Qwt's date intervals, coarsest last. */
const SECOND = 1000;

const MINUTE = 60 * SECOND;

const HOUR = 60 * MINUTE;

const DAY = 24 * HOUR;

const DATE_STEPS = [
  ...[1, 2, 5, 10, 15, 20, 30].map((n) => n * SECOND),
  ...[1, 2, 5, 10, 15, 20, 30].map((n) => n * MINUTE),
  ...[1, 2, 3, 4, 6, 8, 12].map((n) => n * HOUR),
  ...[1, 2, 7, 14, 28, 91, 182, 365].map((n) => n * DAY),
];

/** Rounds away float noise from a multiple of a step. */
function clean(v: number): number {
  return Number.parseFloat(v.toPrecision(12)) + 0;
}

/**
 * Qwt's autoscale of an X interval to 8 major steps, aligned outward to the
 * step (QwtLinearScaleEngine::autoScale, and for a time axis the date
 * intervals QwtDateScaleEngine aligns to, in local time). A zero-width
 * interval widens to v ± |v|/2, or ±0.5 at 0. The third number is the step it
 * aligned to, which QwtPlot divides the scale by.
 */
export function qwtAutoScaleStep(lo: number, hi: number, time: boolean): [number, number, number] {
  let x1 = Math.min(lo, hi);
  let x2 = Math.max(lo, hi);
  if (x1 === x2) {
    const d = x1 === 0 ? 0.5 : Math.abs(x1) / 2;
    x1 -= d;
    x2 += d;
  }
  const width = x2 - x1;
  if (time && width / 8 >= SECOND) {
    const step = DATE_STEPS.find((s) => s >= width / 8) ?? qwtStep(width, 8);
    // Align in local time: hours and days start at local midnight.
    const offset = step >= HOUR ? -new Date(x1).getTimezoneOffset() * MINUTE : 0;
    return [
      Math.floor((x1 + offset) / step) * step - offset,
      Math.ceil((x2 + offset) / step) * step - offset,
      step,
    ];
  }
  const step = qwtStep(width, 8);
  const a = Math.floor((x1 + 1e-6 * step) / step) * step;
  const b = Math.ceil((x2 - 1e-6 * step) / step) * step;
  return [clean(a), clean(b), step];
}

/**
 * The major ticks QwtLinearScaleEngine::divideScale puts on [x1, x2] with at
 * most 8 steps (qwt_scale_engine.cpp:582-660): every multiple of the step
 * inside the interval, its ends included when they lie on one, a tick next to
 * 0 set to 0. `step` is the one an autoscale aligned to (QwtPlot hands it on);
 * without it the step is divided from the width.
 */
export function qwtTicks(x1: number, x2: number, step?: number): number[] {
  const lo = Math.min(x1, x2);
  const hi = Math.max(x1, x2);
  if (!(hi > lo)) return [lo];
  const s = step !== undefined && step > 0 ? step : qwtStep(hi - lo, 8);
  const eps = s * 1e-6;
  const out: number[] = [];
  for (let k = Math.ceil((lo - eps) / s); k * s <= hi + eps; k++) {
    const t = clean(k * s);
    out.push(Math.abs(t) < eps ? 0 : t);
  }
  return out;
}

/**
 * caQtDM's `numberOfXticks` ticks over [x1, x2]. A time axis is cut
 * into n equal parts, both edges ticked (PlotDateScaleEngine). A linear axis
 * takes the step (x2-x1)/n and ticks its multiples inside the interval
 * (PlotScaleEngine, then Qwt's buildTicks): −30..30 at n=5 ticks −24..24.
 */
export function xTicks(x1: number, x2: number, n: number, time: boolean): number[] {
  const lo = Math.min(x1, x2);
  const hi = Math.max(x1, x2);
  if (!(hi > lo)) return [lo];
  if (time) return Array.from({ length: n + 1 }, (_, i) => lo + ((hi - lo) * i) / n);
  const step = (hi - lo) / n;
  const out: number[] = [];
  const eps = step * 1e-9;
  for (let k = Math.ceil((lo - eps) / step); k * step <= hi + eps; k++) out.push(clean(k * step));
  return out;
}

/** caCartesianPlot's time label, `hh:mm:ss` over `dd-MM-yy` in local time. */
export function timeLabel(ms: number): string {
  const d = new Date(ms);
  return (
    `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}\n` +
    `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${pad2(d.getFullYear() % 100)}`
  );
}

/** The extent each axis last drew while the plot held data: `x`, `y0`, `y1`, ... */
export type AxesHeld = Readonly<Record<string, readonly [number, number]>>;

/**
 * The range of an autoscaled end while the plot holds no data. Qwt autoscales
 * only over data; without any it keeps the scale it last drew, or its 0..1000
 * before any (qwt_plot_axis.cpp:24-26, 711-725). caCartesianPlot's erase only
 * clears the samples (cacartesianplot.cpp:317-326), so an erased plot keeps
 * its last scale; a time axis starts at 0..1 h (cacartesianplot.cpp:1085-1086).
 * A log axis cannot reach 0: 1..1000. ECharts draws no labels on an empty axis
 * of its own.
 */
function emptyRange(
  held: readonly [number, number] | undefined,
  time: boolean,
  log: boolean
): readonly [number, number] {
  return held ?? (log ? [1, 1000] : [0, time ? HOUR : 1000]);
}

/**
 * One ECharts axis; `undefined` gives the autoscaling default axis. `color` draws it
 * in that colour (a converted plot's), else in the theme's. `live` is a
 * channel-scaled axis's state; `dataExtent` the X values of every curve with
 * data, for the tick count of an autoscaled X axis. `empty` says the plot holds
 * no data, `held` the extent the axis last drew while it did. `qwt` says the
 * plot is a Qwt plot (see `isQwtPlot`): its linear axes are scaled and ticked
 * as QwtPlot does, and its labels printed as Qwt prints them.
 */
export function axisOption(
  axis: XYAxis | undefined,
  color?: string,
  gridColor?: string,
  live?: AxisLive,
  dataExtent?: [number, number],
  empty = false,
  held?: readonly [number, number],
  qwt = false
): Record<string, unknown> {
  const parts = themedAxisParts(color);
  // A plot's own grid colour draws every grid line in it; the axis still says
  // whether its grid is drawn.
  if (gridColor !== undefined)
    parts.splitLine = { lineStyle: gridLineStyle(gridColor, color, qwt) };
  const out: Record<string, unknown> = {
    type: axis?.logMode ? 'log' : 'value',
    ...parts,
    axisLabel: { ...parts.axisLabel, showMinLabel: true, showMaxLabel: true },
  };
  // Qwt keeps each scale in its own widget outside the canvas: the X scale
  // along the bottom edge, the Y scale along the left, wherever 0 is. An axis
  // line on 0 inside the plot would also cover the grid line QwtPlotGrid draws
  // there (qwt_plot_grid.cpp:316-323).
  if (qwt) out.axisLine = { ...parts.axisLine, onZero: false };
  if (!axis) {
    if (empty) [out.min, out.max] = emptyRange(held, false, false);
    return out;
  }
  let [lo, hi] = axisEnds(axis, live);
  const time = axis.timeScale === true && !axis.logMode;
  const n = isFiniteNumber(axis.ticks) && axis.ticks >= 1 ? Math.round(axis.ticks) : undefined;
  const qwtScaled = (qwt || n !== undefined) && !axis.logMode;
  // The step an autoscale of both ends aligned to, which QwtPlot divides by.
  let step: number | undefined;
  if (empty && (lo === undefined || hi === undefined)) {
    const auto = emptyRange(held, time, axis.logMode === true);
    lo ??= auto[0];
    hi ??= auto[1];
  } else if (qwtScaled && (lo === undefined || hi === undefined)) {
    // An autoscaled end is where Qwt puts it: the data aligned outward, a
    // single value widened first (QwtLinearScaleEngine::autoScale, maxMajor 8).
    const auto = dataExtent
      ? qwtAutoScaleStep(dataExtent[0], dataExtent[1], time)
      : ([...emptyRange(held, time, false), undefined] as const);
    if (lo === undefined && hi === undefined) step = auto[2];
    lo ??= auto[0];
    hi ??= auto[1];
  }
  if (lo !== undefined && hi !== undefined) {
    out.min = Math.min(lo, hi);
    out.max = Math.max(lo, hi);
    out.inverse = lo > hi;
  } else if (lo !== undefined) {
    out.min = lo;
  } else if (hi !== undefined) {
    out.max = hi;
  }
  if (qwtScaled && isFiniteNumber(out.min) && isFiniteNumber(out.max)) {
    // A label at every major tick, as Qwt draws them: none is thinned out.
    const ticks =
      n !== undefined
        ? xTicks(out.min, out.max, n, time)
        : time
          ? undefined
          : qwtTicks(out.min, out.max, step);
    if (ticks !== undefined) {
      out.axisTick = { ...(out.axisTick as object | undefined), customValues: ticks };
      out.axisLabel = { ...(out.axisLabel as object), customValues: ticks };
    }
  }
  if (time) {
    out.axisLabel = { ...(out.axisLabel as object), formatter: timeLabel };
  } else if (qwt) {
    out.axisLabel = { ...(out.axisLabel as object), formatter: numberLabel };
  }
  if (axis.visible === false) out.show = false;
  if (axis.label) out.name = axis.label;
  if (typeof axis.grid === 'boolean') out.splitLine = { ...parts.splitLine, show: axis.grid };
  return out;
}

/**
 * A Qwt plot: one whose X axis states its tick count, which only a converted
 * caCartesianPlot does. Its linear axes are scaled and ticked as QwtPlot does
 * (an autoscale aligned outward to a 1-2-5 step, at most 8 major steps, a
 * label at every one), its labels carry no group separators, and its legend
 * draws Qwt's icons. Other plots keep ECharts' own ticks.
 */
export function isQwtPlot(props: Record<string, unknown>): boolean {
  return isObject(props.xAxis) && isFiniteNumber((props.xAxis as XYAxis).ticks);
}

/** The height of one axis label line (ECharts' 12 px axis text) and the least gap between two (px). */
export const AXIS_LABEL_PX = 12;

const AXIS_LABEL_GAP = 2;

/** The room under the plot area the X labels take: ECharts' 8 px label margin and their lines (px). */
export const xLabelRoom = (time: boolean) => 8 + (time ? 2 : 1) * AXIS_LABEL_PX;

/**
 * The major ticks a Y axis `axisPx` pixels long labels, over a range `span`
 * wide. Qwt labels every major tick (qwt_abstract_scale_draw.cpp:181-191) with
 * no check that the labels fit, so on a short axis caQtDM stacks them over each
 * other. Where neighbours would touch, every k-th tick is labelled instead, k
 * the least divisor of the step count that leaves each label its room: the
 * labels stay evenly spaced and both end ticks keep theirs. The ticks, and the
 * grid lines on them, stay at every major tick. Named difference ND-107.
 */
export function fittingLabels(ticks: readonly number[], axisPx: number, span: number): number[] {
  const steps = ticks.length - 1;
  if (steps < 1 || !(axisPx > 0) || !(span > 0)) return [...ticks];
  const gap = ((ticks[1]! - ticks[0]!) / span) * axisPx;
  const need = AXIS_LABEL_PX + AXIS_LABEL_GAP;
  if (gap >= need) return [...ticks];
  let k = steps;
  for (let d = Math.ceil(need / gap); d < steps; d++) {
    if (steps % d === 0) {
      k = d;
      break;
    }
  }
  // Not even the two ends fit: the low one alone.
  if (gap * k < need) return [ticks[0]!];
  return ticks.filter((_, i) => i % k === 0);
}
