// The `waterfall-plot` model: caQtDM's caWaterfallPlot (`ctl/cawaterfallplot.cpp`,
// `cawaterfallplot.h`) and the data path that feeds it (`caqtdm_lib.cpp:6419-6475`),
// as pure TypeScript. The widget (`WaterfallPlot.tsx`) applies every update here
// synchronously and only draws through `latestFrame`.

import { COLOR_MAP_NAMES } from './core/index.js';
import type { ColorMapName, CustomColorMap } from './core/index.js';

/** caWaterfallPlot's `MAXCOLUMNS` (`cawaterfallplot.h:58`): wider arrays are averaged. */
const MAX_COLUMNS = 500;

/** The shortest period between rows in period mode (`defineTimerUpdate`, `cawaterfallplot.cpp:398`). */
const MIN_PERIOD_MS = 100;

/** Which ends of the intensity range come from the channel's display limits. */
type IntensityFromPV = 'none' | 'min' | 'max' | 'both';

/** The widget's props, with caQtDM's constructor defaults for every absent one. */
export interface WaterfallSettings {
  readonly pv: string;
  /** Count channel; when set, it is used instead of `count`. */
  readonly countChannel: string;
  /** Elements drawn per row; 0: the first array's length. */
  readonly count: number;
  readonly rows: number;
  readonly updateMode: 'monitor' | 'period';
  /** Period mode: time between rows, at least {@link MIN_PERIOD_MS}. */
  readonly periodMs: number;
  readonly colorMap: ColorMapName;
  readonly custom: CustomColorMap;
  readonly intensityMin: number;
  readonly intensityMax: number;
  readonly intensityFromPV: IntensityFromPV;
  readonly title: string;
  readonly xTitle: string;
  readonly yTitle: string;
  readonly showGrid: boolean;
  readonly showXAxis: boolean;
  readonly showYAxis: boolean;
}

/** Every {@link IntensityFromPV}, in the contract's order. */
export const INTENSITY_FROM_PV: readonly IntensityFromPV[] = ['none', 'min', 'max', 'both'];

function text(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function finite(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function wholeAtLeast(v: unknown, min: number, fallback: number): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min ? v : fallback;
}

function flag(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/**
 * The settings of a `waterfall-plot`'s props. Absent props take caQtDM's
 * constructor defaults (`cawaterfallplot.cpp:44-112`, `.h:339`): period mode
 * every 200 ms, 200 rows, count 0 (the array's length), wavelength, intensity
 * 0..1000 taken from the channel at both ends, no titles, both axes and the
 * grid shown (the grid is attached and visible at construction, :85-86).
 */
export function waterfallSettings(props: Readonly<Record<string, unknown>>): WaterfallSettings {
  const colors = Array.isArray(props.customColors)
    ? props.customColors.filter((c): c is string => typeof c === 'string')
    : [];
  return {
    pv: text(props.pv).trim(),
    countChannel: text(props.countChannel).trim(),
    count: wholeAtLeast(props.count, 0, 0),
    rows: wholeAtLeast(props.rows, 0, 200),
    updateMode: props.updateMode === 'monitor' ? 'monitor' : 'period',
    periodMs: Math.max(MIN_PERIOD_MS, finite(props.periodMs, 200)),
    colorMap: COLOR_MAP_NAMES.find((m) => m === props.colorMap) ?? 'wavelength',
    custom: { colors, discrete: props.discreteCustomColors === true },
    intensityMin: finite(props.intensityMin, 0),
    intensityMax: finite(props.intensityMax, 1000),
    intensityFromPV: INTENSITY_FROM_PV.find((m) => m === props.intensityFromPV) ?? 'both',
    title: text(props.title),
    xTitle: text(props.xTitle),
    yTitle: text(props.yTitle),
    showGrid: flag(props.showGrid, true),
    showXAxis: flag(props.showXAxis, true),
    showYAxis: flag(props.showYAxis, true),
  };
}

/**
 * caQtDM's averaging ratio (`SpectrogramData::getRatio`): 1 up to
 * {@link MAX_COLUMNS} elements, else floor(count / 500), so 500 to 999
 * columns may remain.
 */
export function averagingRatio(count: number): number {
  return count > MAX_COLUMNS ? Math.max(1, Math.floor(count / MAX_COLUMNS)) : 1;
}

/** The columns drawn for `count` elements: count / ratio, rounded down. */
export function columnsFor(count: number): number {
  return Math.floor(count / averagingRatio(count));
}

/**
 * One row from an array of `count` elements (`AverageArray`,
 * `cawaterfallplot.cpp:204-218`): each column is the mean of `ratio`
 * consecutive elements, divided by the ratio even where the array ends early;
 * elements past the array's end are 0 (caQtDM's zero-filled row).
 */
export function reduceRow(values: ArrayLike<number>, count: number): Float64Array {
  const ratio = averagingRatio(count);
  const row = new Float64Array(columnsFor(count));
  const available = Math.min(count, values.length);
  for (let c = 0; c < row.length; c++) {
    let sum = 0;
    const start = c * ratio;
    for (let j = 0; j < ratio && start + j < available; j++) sum += Number(values[start + j]) || 0;
    row[c] = sum / ratio;
  }
  return row;
}

/** The intensity range shown on the colour bar. */
export interface Intensity {
  readonly min: number;
  readonly max: number;
}

/** The channel limits the intensity range may take on (re)connect. */
export interface ChannelLimits {
  readonly lower: number;
  readonly upper: number;
}

/**
 * The intensity range after a (re)connect (`caqtdm_lib.cpp:6437-6458`): `both`
 * takes the display limits when lower < upper, else 0..10; `min` takes the
 * lower limit when it is below the current max; `max` the upper limit when it
 * is above the current min; `none` keeps the range.
 */
export function channelIntensity(
  mode: IntensityFromPV,
  current: Intensity,
  limits: ChannelLimits
): Intensity {
  const { lower, upper } = limits;
  switch (mode) {
    case 'both':
      return lower < upper ? { min: lower, max: upper } : { min: 0, max: 10 };
    case 'min':
      return lower < current.max ? { min: lower, max: current.max } : current;
    case 'max':
      return upper > current.min ? { min: current.min, max: upper } : current;
    case 'none':
      return current;
  }
}

/**
 * The range cells are coloured over (`SpectrogramData::setLimits`): the
 * intensity range with its top raised by 0.5 % of its width.
 */
export function colorRange(intensity: Intensity): Intensity {
  return {
    min: intensity.min,
    max: intensity.max + ((intensity.max - intensity.min) * 5.0) / 1000.0,
  };
}

/**
 * A cell's colour-map index (0..255) over `range`, as Qwt's linear colour map
 * picks it: below the range the first colour, above it the last; -1 (drawn
 * transparent) when the range is empty or inverted (`QwtLinearColorMap::rgb`
 * returns 0) or the value is not a number.
 */
export function colorIndex(value: number, range: Intensity): number {
  const width = range.max - range.min;
  if (!(width > 0) || Number.isNaN(value)) return -1;
  const ratio = (value - range.min) / width;
  if (ratio <= 0) return 0;
  if (ratio >= 1) return 255;
  return Math.round(ratio * 255);
}

/** A row as held: its cells and the raw element 0 of the array it came from. */
interface WaterfallRow {
  readonly cells: Float64Array;
  readonly seq: number;
}

/**
 * The rows of a waterfall: filled from the top, the last `rows` kept in order
 * (`SpectrogramData::setData`, `cawaterfallplot.h:99-163`). Columns follow the
 * count of the newest row; a row of another width starts the plot afresh.
 */
export class WaterfallRows {
  private held: WaterfallRow[] = [];
  private cols = 0;

  /** Rows kept. */
  readonly capacity: number;

  constructor(capacity: number) {
    this.capacity = capacity;
  }

  /** Columns of the held rows; 0 before the first row. */
  get columns(): number {
    return this.cols;
  }

  /** The rows held, oldest (top) first. */
  get rows(): readonly WaterfallRow[] {
    return this.held;
  }

  /** Adds a row at the bottom, dropping the oldest when full. */
  push(row: WaterfallRow): void {
    if (row.cells.length !== this.cols) {
      this.held = [];
      this.cols = row.cells.length;
    }
    if (this.capacity <= 0) return;
    this.held.push(row);
    if (this.held.length > this.capacity) this.held.shift();
  }

  /** Forgets every row (`InitData` on a (re)connect). */
  clear(): void {
    this.held = [];
    this.cols = 0;
  }
}

/** One update of the waveform channel, as the model needs it. */
interface WaveUpdate {
  readonly connected: boolean;
  readonly value: unknown;
  readonly lowerLimit: number;
  readonly upperLimit: number;
}

/** The numbers of a channel value: an array as is, a scalar as one element, else null. */
export function valueArray(value: unknown): ArrayLike<number> | null {
  if (typeof value === 'number') return [value];
  if (typeof value === 'boolean') return [value ? 1 : 0];
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    return value as unknown as ArrayLike<number>;
  }
  if (Array.isArray(value) && value.every((v) => typeof v === 'number')) return value as number[];
  return null;
}

/**
 * The whole waterfall state: count, intensity, rows and (in period mode) the
 * latest reduced array, with caQtDM's rules for when an update is taken.
 */
export class WaterfallModel {
  readonly rows: WaterfallRows;
  intensity: Intensity;
  /** The latest array, reduced, waiting for the next period (period mode). */
  latest: WaterfallRow | null = null;
  /** Updates applied (`data-updates-applied`). */
  applied = 0;
  private countNumber: number;
  private countReceived: boolean;
  private connected = false;
  private readonly settings: WaterfallSettings;

  constructor(settings: WaterfallSettings) {
    this.settings = settings;
    this.rows = new WaterfallRows(settings.rows);
    this.intensity = { min: settings.intensityMin, max: settings.intensityMax };
    // countNumOrChannel holds a number or a channel; a channel is waited for (`caqtdm_lib.cpp:3420-3437`).
    this.countNumber = settings.countChannel === '' ? settings.count : 0;
    this.countReceived = settings.countChannel === '';
  }

  /** True once the count is known: a count channel has sent a value, or there is none. */
  get countKnown(): boolean {
    return this.countReceived;
  }

  /** A count-channel update (`caqtdm_lib.cpp:6427-6431`). */
  applyCount(connected: boolean, value: unknown): void {
    if (!connected) return;
    const v = typeof value === 'number' ? value : Number.NaN;
    if (v >= 0.5) this.countNumber = Math.round(v);
    this.countReceived = true;
  }

  /**
   * A waveform-channel update. Taken only once the count is known; the first
   * taken after a (re)connect sets the intensity range from the channel and
   * clears the rows. Monitor mode adds a row; period mode keeps it as the
   * latest. Returns true when the update was applied.
   */
  applyWave(update: WaveUpdate): boolean {
    if (!update.connected) {
      this.connected = false;
      return false;
    }
    if (!this.countReceived) return false;
    const values = valueArray(update.value);
    if (values === null) return false;
    if (!this.connected) {
      this.connected = true;
      this.intensity = channelIntensity(this.settings.intensityFromPV, this.intensity, {
        lower: update.lowerLimit,
        upper: update.upperLimit,
      });
      this.rows.clear();
      this.latest = null;
    }
    // setData: a count of 0 becomes the first array's length, and stays (`cawaterfallplot.cpp:225-231`).
    if (this.countNumber <= 0) this.countNumber = values.length;
    const seq = values.length > 0 ? Number(values[0]) : Number.NaN;
    const row: WaterfallRow = { cells: reduceRow(values, this.countNumber), seq };
    if (this.settings.updateMode === 'monitor') this.rows.push(row);
    else this.latest = row;
    this.applied++;
    return true;
  }

  /** A period tick (`TimeOut`): adds the latest array again, or nothing before the first. */
  tick(): boolean {
    if (this.latest === null) return false;
    this.rows.push(this.latest);
    return true;
  }
}
