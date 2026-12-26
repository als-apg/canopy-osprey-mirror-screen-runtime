// Per-curve live data shared by the chart widgets: the PV subscriber that
// reports each curve's samples, the sample coercions, and the PenStyle mapping.

import { useEffect } from 'react';
import type { LineSeriesOption } from 'echarts';
import { usePV } from '@slaclab/canopy-react';
import { isFiniteNumber } from './chartValues.js';

export type LineType = NonNullable<LineSeriesOption['lineStyle']>['type'];

/**
 * Maps Qt::PenStyle (1 solid, 2 dash, 3 dot, 4 dash-dot, 5 dash-dot-dot) to an
 * ECharts line type; a number[] is rendered as stroke-dasharray.
 */
export function dashFromLineStyle(style: number | undefined): LineType {
  switch (style) {
    case 2:
      return 'dashed';
    case 3:
      return 'dotted';
    case 4:
      return [8, 4, 2, 4];
    case 5:
      return [8, 4, 2, 4, 2, 4];
    default:
      return 'solid';
  }
}

/** Coerce a PV value to a numeric array (waveform) — scalars become a 1-point series. */
export function toNumberArray(value: unknown): number[] {
  if (Array.isArray(value)) {
    return value
      .map((v) => (typeof v === 'number' ? v : Number(v)))
      .filter((n) => Number.isFinite(n));
  }
  if (typeof value === 'number' && Number.isFinite(value)) return [value];
  if (typeof value === 'string') {
    const n = Number(value);
    return Number.isFinite(n) ? [n] : [];
  }
  return [];
}

/**
 * Index-preserving variant of `toNumberArray`: non-finite array entries become
 * `null` (drawn as a gap) instead of being dropped, so x/y pairing by index holds.
 */
export function toSamples(value: unknown): (number | null)[] {
  if (Array.isArray(value)) {
    return value.map((v) => {
      const n = typeof v === 'number' ? v : Number(v);
      return Number.isFinite(n) ? n : null;
    });
  }
  return toNumberArray(value);
}

/** Whether a PV value is sampleable at all: an array, a finite number, or a numeric string. */
function isSampleable(value: unknown): boolean {
  if (Array.isArray(value)) return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string') return Number.isFinite(Number(value));
  return false;
}

/** One live series: its y (and optional x) samples, keyed by curve index. */
export interface CurveData {
  y: (number | null)[];
  x?: (number | null)[];
  /** The Y channel holds a seed (a formula's initial value before its first answer), no sample. */
  seeded?: boolean;
}

export interface CurveSubscriberProps {
  index: number;
  yChannel: string | undefined;
  xChannel?: string | undefined;
  onData: (index: number, data: CurveData) => void;
  sample?: (value: unknown) => (number | null)[];
  /** Report every update of either channel, an unchanged value too (caQtDM's acquisition). */
  everyUpdate?: boolean;
}

/**
 * A plot reads its channels in the numbers form, so a Channel Access CHAR
 * array arrives as its bytes and is plotted as numbers, as caQtDM plots any
 * array (caqtdm_lib.cpp Cartesian()); in text form it would arrive as a string
 * cut at its first NUL. Module-level, so the subscription keeps one key.
 */
const NUMBERS = { charArrays: 'numbers' } as const;

// A stable per-curve component (not a loop over usePV) so hook count stays
// constant across renders. Subscribes to one curve's channels and reports its
// latest arrays up by index; renders nothing.
export function CurveSubscriber({
  index,
  yChannel,
  xChannel,
  onData,
  sample = toNumberArray,
  everyUpdate = false,
}: CurveSubscriberProps): null {
  const yPV = usePV(yChannel, NUMBERS);
  const xPV = usePV(xChannel ?? undefined, NUMBERS);

  const y = yPV.connected ? sample(yPV.value) : [];
  // x is undefined (index branch) when absent, disconnected, or not numeric.
  const x = xChannel && xPV.connected && isSampleable(xPV.value) ? sample(xPV.value) : undefined;

  // Report after render (not during); key on the samples so only real changes fire.
  // With everyUpdate, a new timestamp is a new report even when the samples repeat.
  const seeded = (yPV as { seeded?: unknown }).seeded === true;
  const key = JSON.stringify(
    everyUpdate ? [y, x ?? null, seeded, stampOf(yPV), stampOf(xPV)] : [y, x ?? null, seeded]
  );
  useEffect(() => {
    onData(index, seeded ? { y, x, seeded } : { y, x });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, key, onData]);
  return null;
}

/** A PV's update stamp: its timestamp, as far as the PV carries one. */
function stampOf(pv: { timestamp?: unknown }): unknown {
  const t = pv.timestamp;
  return t instanceof Date ? t.getTime() : (t ?? null);
}

// ---------------------------------------------------------------------------
// caCartesianPlot acquisition: the trigger, erase and count channels, the count cap and the scalar accumulation
// (cacartesianplot.cpp:274-327, 397-540; caqtdm_lib.cpp:6370-6416).

type PlotMode = 'stopAtCount' | 'lastCount';
type EraseMode = 'ifNotZero' | 'ifZero';
/** Which channels a curve has: both, or one with the point's index for the other. */
export type CurveKind = 'xy' | 'xOnly' | 'yOnly';

export interface AcquisitionConfig {
  /** A trigger channel: data is kept, the curves are drawn only on a trigger update. */
  triggered: boolean;
  /** A numeric `count`, the cap a connect restores; undefined with none or a count channel. */
  count?: number;
  plotMode?: PlotMode;
  eraseMode?: EraseMode;
  /** Each curve's kind, by curve index. */
  kinds: readonly CurveKind[];
}

export interface AcquisitionState {
  /** The latest data of each curve, drawn or not. */
  latest: Readonly<Record<number, CurveData>>;
  /** What each curve draws: x is always explicit. */
  shown: Readonly<Record<number, CurveData>>;
  /** The points a scalar curve has collected. */
  accum: Readonly<Record<number, { x: readonly number[]; y: readonly number[] }>>;
  /** caQtDM's `thisCountNumber`: 0 is no cap. */
  cap: number;
  /** caQtDM's `Connect` property: false until a channel connects, and after a disconnect. */
  connected: boolean;
}

export type AcquisitionEvent =
  | { kind: 'data'; index: number; data: CurveData }
  | { kind: 'trigger' }
  | { kind: 'erase'; value: number }
  | { kind: 'count'; value: number }
  | { kind: 'connect' }
  | { kind: 'disconnect' };

/**
 * A stated `count` as caQtDM reads it (`QString::toInt`): an integer of at
 * least 1, or integer text (an expanded macro); anything else is no cap.
 */
export function countNumber(value: unknown): number | undefined {
  let n: number | undefined;
  if (typeof value === 'number' && Number.isInteger(value)) n = value;
  else if (typeof value === 'string' && /^\s*[+-]?\d+\s*$/.test(value))
    n = Number.parseInt(value, 10);
  return n !== undefined && n >= 1 ? n : undefined;
}

export function initialAcquisition(config: AcquisitionConfig): AcquisitionState {
  return { latest: {}, shown: {}, accum: {}, cap: config.count ?? 0, connected: false };
}

const indices = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

/** A curve's X and Y as caQtDM holds them: the missing channel is the index. */
function heldArrays(
  kind: CurveKind,
  data: CurveData | undefined
): { x: (number | null)[]; y: (number | null)[] } {
  if (kind === 'yOnly') {
    const y = data?.y ?? [];
    return { x: indices(y.length), y };
  }
  if (kind === 'xOnly') {
    const x = data?.x ?? [];
    return { x, y: indices(x.length) };
  }
  return { x: data?.x ?? [], y: data?.y ?? [] };
}

/** The first `n` points of x and y; a scalar against a vector repeats along it. */
function capped(
  x: readonly (number | null)[],
  y: readonly (number | null)[],
  cap: number
): CurveData {
  let n =
    x.length > 1 && y.length === 1
      ? x.length
      : y.length > 1 && x.length === 1
        ? y.length
        : Math.min(x.length, y.length);
  if (cap > 0) n = Math.min(cap, n);
  const at = (a: readonly (number | null)[], i: number) => (a.length === 1 ? a[0]! : a[i]!);
  return { x: indices(n).map((i) => at(x, i)), y: indices(n).map((i) => at(y, i)) };
}

/** caCartesianPlot::displayData for one curve (cacartesianplot.cpp:407-540). */
function display(
  state: AcquisitionState,
  config: AcquisitionConfig,
  index: number
): AcquisitionState {
  const kind = config.kinds[index] ?? 'yOnly';
  const { x, y } = heldArrays(kind, state.latest[index]);
  if (x.length === 0 || y.length === 0) {
    // Nothing to draw: a collected scalar curve keeps its points, any other
    // curve draws empty, as the plot does without acquisition.
    if (state.accum[index]?.x.length) return state;
    return { ...state, shown: { ...state.shown, [index]: { x: [], y: [] } } };
  }
  if (x.length > 1 || y.length > 1 || state.cap <= 1) {
    return { ...state, shown: { ...state.shown, [index]: capped(x, y, state.cap) } };
  }
  // Both scalars, a cap above 1: collect.
  const px = x[0];
  const py = y[0];
  if ((kind !== 'yOnly' && !isFiniteNumber(px)) || (kind !== 'xOnly' && !isFiniteNumber(py)))
    return state;
  const prev = state.accum[index] ?? { x: [], y: [] };
  let xs = [...prev.x];
  let ys = [...prev.y];
  if (config.plotMode === 'stopAtCount') {
    if (xs.length >= state.cap) return state;
  } else {
    // A cap lowered below the collected size restarts the collection.
    if (xs.length > state.cap) {
      xs = [];
      ys = [];
    }
    if (xs.length >= state.cap) {
      xs.shift();
      ys.shift();
    }
  }
  xs.push(kind === 'yOnly' ? 0 : (px as number));
  ys.push(kind === 'xOnly' ? 0 : (py as number));
  // An index-filled coordinate counts the collected points from 0.
  if (kind === 'yOnly') xs = indices(ys.length);
  if (kind === 'xOnly') ys = indices(xs.length);
  return {
    ...state,
    accum: { ...state.accum, [index]: { x: xs, y: ys } },
    shown: { ...state.shown, [index]: { x: xs, y: ys } },
  };
}

/** Whether an erase channel value clears the plot (caqtdm_lib.cpp:6403-6410). */
function erases(value: number, mode: EraseMode | undefined): boolean {
  if (!Number.isFinite(value)) return false;
  const zero = Math.trunc(value) === 0;
  return mode === 'ifZero' ? zero : !zero;
}

/** One acquisition event on a caCartesianPlot's curves. */
export function acquisitionEvent(
  state: AcquisitionState,
  config: AcquisitionConfig,
  event: AcquisitionEvent
): AcquisitionState {
  switch (event.kind) {
    case 'data': {
      const next = { ...state, latest: { ...state.latest, [event.index]: event.data } };
      // With a trigger, the data waits for it (cacartesianplot.cpp:397-401).
      return config.triggered ? next : display(next, config, event.index);
    }
    case 'trigger':
      // Each trigger update draws every curve once (caqtdm_lib.cpp:6389-6396).
      return config.kinds.reduce((s, _, i) => display(s, config, i), state);
    case 'erase':
      return erases(event.value, config.eraseMode)
        ? {
            ...state,
            latest: {},
            accum: {},
            shown: Object.fromEntries(config.kinds.map((_, i) => [i, { x: [], y: [] }])),
          }
        : state;
    case 'count': {
      // Rounded, and only from 0.5 up (caqtdm_lib.cpp:6397-6401).
      if (!(Number.isFinite(event.value) && event.value >= 0.5)) return state;
      const next = { ...state, cap: Math.round(event.value) };
      // caQtDM applies a new count at the curve's next update (setCountNumber,
      // cacartesianplot.cpp:301-302, read at :440 and :455). An array drawn
      // before the count arrived takes it at once: a static array (or one that
      // came in the same moment as its count) is otherwise drawn whole for good.
      // A triggered plot waits for its trigger; collected scalars go on as they are.
      if (config.triggered || next.cap === state.cap) return next;
      return config.kinds.reduce((s, kind, i) => {
        const { x, y } = heldArrays(kind, s.latest[i]);
        return x.length > 1 || y.length > 1
          ? { ...s, shown: { ...s.shown, [i]: capped(x, y, s.cap) } }
          : s;
      }, next);
    }
    case 'connect':
      // setAllProperties restores a numeric count; a count channel's cap waits
      // for its next update (caqtdm_lib.cpp:6375-6378, cacartesianplot.cpp:1170-1171).
      return state.connected ? state : { ...state, connected: true, cap: config.count ?? 0 };
    case 'disconnect':
      // A lost channel lifts the cap (caqtdm_lib.cpp:6413-6416).
      return { ...state, connected: false, cap: 0 };
  }
}
