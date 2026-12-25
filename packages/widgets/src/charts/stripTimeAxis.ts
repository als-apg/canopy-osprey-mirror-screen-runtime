// A strip chart's time axis: the form it states (caStripPlot's clock or elapsed
// axis, or the plain time axis), its range, ticks and labels.

import { isFiniteNumber, pad2 } from './chartValues.js';
import { numberLabel } from './plotTheme.js';

/** The room one time label takes along the axis, its gap included (px). */
const TIME_LABEL_PX = 64;

/** Steps between time labels, in seconds: whole seconds, minutes and hours. */
const TIME_STEPS_S = [
  1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200, 10800, 21600, 43200,
  86400,
];

/**
 * The step between time labels (ms) for `rangeMs` across `plotWidth` px: the
 * shortest whole step that leaves each label its room.
 */
export function timeStep(rangeMs: number, plotWidth: number): number {
  const labels = Math.max(2, Math.floor(plotWidth / TIME_LABEL_PX));
  const least = rangeMs / labels / 1000;
  const step = TIME_STEPS_S.find((s) => s >= least) ?? Math.ceil(least / 86400) * 86400;
  return step * 1000;
}

/**
 * The time axis's type, range and tick step. The plain axis (no stated form) is a
 * time axis over the last `rangeS` with label steps that fit the plot. A `clock`
 * axis spans the same time, ticked every period/xTicks; an `elapsed` axis is a
 * number axis from minus the period (in its unit) to 0, ticked the same.
 */
export function timeAxisRange(
  form: TimeAxisForm | undefined,
  now: number,
  rangeS: number,
  step: number | undefined
): Record<string, unknown> {
  if (form === undefined) {
    return {
      type: 'time' as const,
      min: now - rangeS * 1000,
      max: now,
      // Labels a step apart that leaves each its room, so they never meet.
      ...(step !== undefined ? { minInterval: step, maxInterval: step } : {}),
    };
  }
  if (form.kind === 'elapsed') {
    const period = (rangeS * 1000) / form.unitMs;
    return { type: 'value' as const, min: -period, max: 0, interval: period / form.ticks };
  }
  return {
    type: 'value' as const,
    min: now - rangeS * 1000,
    max: now,
    interval: (rangeS * 1000) / form.ticks,
  };
}

/**
 * The ticks of a `clock` axis: every whole multiple of period/xTicks inside the
 * last period. ECharts steps its ticks from the axis min, which is rarely on the
 * step, so the clock axis states its ticks (and with them its grid lines).
 */
export function clockTicks(form: TimeAxisForm | undefined, now: number, rangeS: number): number[] {
  if (form?.kind !== 'clock') return [];
  const stepMs = (rangeS * 1000) / form.ticks;
  const out: number[] = [];
  for (let k = Math.ceil((now - rangeS * 1000) / stepMs); k * stepMs <= now; k++) {
    out.push(k * stepMs);
  }
  return out;
}

/**
 * Advance widths in em of Liberation Sans, the product font (Arial's metrics),
 * for the characters of a time or number label; other characters take a wide 0.667.
 */
const LABEL_EM: Readonly<Record<string, number>> = {
  ':': 0.278,
  '.': 0.278,
  ' ': 0.278,
  '-': 0.333,
};

/** How wide `text` is at `size` px in the product font. */
function labelWidth(text: string, size: number): number {
  let em = 0;
  for (const ch of text) em += /\d/.test(ch) ? 0.556 : (LABEL_EM[ch] ?? 0.667);
  return em * size;
}

/**
 * The ticks of a stated time-axis form that carry a label. Qwt draws a label at
 * every major tick, with no overlap test (qwt_abstract_scale_draw.cpp:184-191);
 * caQtDM's fit their step. Where they would overlap at `size` px across
 * `plotWidth` px, every k-th tick keeps its label, the least k that lets them
 * stand apart, counted from the epoch so the same ticks keep theirs as time
 * moves on; every tick keeps its mark. Without a width, every tick.
 */
export function labelledTicks(
  ticks: readonly number[],
  stepMs: number,
  rangeMs: number,
  plotWidth: number | undefined,
  size: number,
  label: (v: number) => string
): number[] {
  if (plotWidth === undefined || !(plotWidth > 0) || ticks.length < 2) return [...ticks];
  const spacing = (plotWidth * stepMs) / rangeMs;
  const widest = Math.max(...ticks.map((v) => labelWidth(label(v), size)));
  const k = Math.max(1, Math.ceil((widest + 1) / spacing));
  return ticks.filter((v) => Math.round(v / stepMs) % k === 0);
}

/** The label formatter of a stated time-axis form; a value off the tick step gets none. */
export function timeAxisLabels(
  form: TimeAxisForm | undefined,
  rangeS: number
): { formatter?: (v: number) => string } {
  if (form === undefined) return {};
  if (form.kind === 'elapsed') {
    const stepU = (rangeS * 1000) / form.unitMs / form.ticks;
    return {
      formatter: (v: number) => (onStep(v, stepU, stepU * 1e-6) ? numberLabel(v) : ''),
    };
  }
  const stepMs = (rangeS * 1000) / form.ticks;
  return { formatter: (v: number) => (onStep(v, stepMs, 0.5) ? clockLabel(v) : '') };
}

/** The time-axis form a strip chart states, `undefined` when it states none (the plain axis). */
type TimeAxisForm =
  | { kind: 'clock'; ticks: number }
  | { kind: 'elapsed'; ticks: number; unitMs: number };

/** caStripPlot's class default for `numberOfXticks` (`castripplot.cpp:80`). */
const DEFAULT_X_TICKS = 6;

const ELAPSED_UNIT_MS: Record<string, number> = { millisecond: 1, second: 1000, minute: 60_000 };

/**
 * The time axis `timeAxis`, `elapsedUnit` and `xTicks` ask for. With neither
 * `timeAxis` nor `xTicks` the axis is the plain one. `clock` and `clockFixed` draw
 * the same ticks (for any period under about 1.5 h TimeScale ticks at
 * multiples of period/xTicks, as TimeScaleFix does); xTicks is at least 1.
 */
export function timeAxisForm(props: Record<string, unknown>): TimeAxisForm | undefined {
  const type = props.timeAxis;
  const stated = props.xTicks;
  const hasTicks = isFiniteNumber(stated);
  const known = type === 'clock' || type === 'clockFixed' || type === 'elapsed';
  if (!known && !hasTicks) return undefined;
  const ticks = Math.max(1, hasTicks ? Math.trunc(stated) : DEFAULT_X_TICKS);
  if (type === 'elapsed') {
    const unit = typeof props.elapsedUnit === 'string' ? props.elapsedUnit : 'second';
    return { kind: 'elapsed', ticks, unitMs: ELAPSED_UNIT_MS[unit] ?? 1000 };
  }
  return { kind: 'clock', ticks };
}

/** Local wall-clock time `hh:mm:ss`, seconds truncated, as caQtDM's PlotDateScaleDraw. */
export function clockLabel(ms: number): string {
  const d = new Date(Math.floor(ms / 1000) * 1000);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** Whether `v` lies on a tick, a whole multiple of `step` (within half a unit of `v`). */
function onStep(v: number, step: number, tolerance: number): boolean {
  const r = Math.abs(v - Math.round(v / step) * step);
  return r <= tolerance;
}
