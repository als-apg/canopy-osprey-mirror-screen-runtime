// Level scaling as caQtDM does it: which min..max a frame is drawn with
// (camera auto or fixed levels, the scan's normalised index), and how a sample
// becomes a colour-map index or a grey level under those levels.

/** The `levels` prop: from the data, or fixed min/max (props or level channels). */
export type LevelsSetting =
  | { readonly mode: 'auto' }
  | { readonly mode: 'fixed'; readonly min: number; readonly max: number };

/** The min..max a frame is drawn with. */
export interface Levels {
  readonly min: number;
  readonly max: number;
}

/**
 * Camera auto levels from a frame's samples (mono) or per-pixel intensities
 * (colour: the largest of r, g, b). caQtDM keeps its running minimum from
 * 65535 down and its maximum from 0 up (`cacamera.cpp:2011-2012`, `2024-2025`), and widens
 * equal levels by one either side (`cacamera.cpp:2252-2259`).
 */
export function autoLevels(min: number, max: number): Levels {
  let lo = Math.min(min, 65535);
  let hi = Math.max(max, 0);
  if (hi === lo) {
    hi = Math.min(hi + 1, 0xfffffffe);
    lo = lo - 1;
  }
  return { min: lo, max: hi };
}

/**
 * Camera fixed levels (`cacamera.cpp:2283-2292`): caQtDM reads them as
 * integers (`getMin`/`getMax`, `toInt`), swaps them when inverted and, when
 * equal, draws with max = min + 1000.
 */
export function fixedLevels(min: number, max: number): Levels {
  let lo = Math.trunc(min);
  let hi = Math.trunc(max);
  if (hi < lo) [lo, hi] = [hi, lo];
  if (hi === lo) hi = lo + 1000;
  return { min: lo, max: hi };
}

/** Camera levels for a frame whose samples span `dataMin..dataMax`. */
export function cameraLevels(setting: LevelsSetting, dataMin: number, dataMax: number): Levels {
  return setting.mode === 'fixed'
    ? fixedLevels(setting.min, setting.max)
    : autoLevels(dataMin, dataMax);
}

/** Truncates toward zero and clamps to a byte; NaN is 0. */
export function toByte(v: number): number {
  if (!(v > 0)) return 0;
  return v >= 255 ? 255 : Math.trunc(v);
}

/** caQtDM computes its scale factors in single precision (`float correction`). */
const f32 = Math.fround;

/**
 * Grey level of a mono sample under the `as-is` and `grey` maps: value × 255 /
 * (max − min), without subtracting min, clamped at 255 (`cacamera.cpp:1162-1171`,
 * correction at `cacamera.cpp:1305-1306`).
 */
export function monoGrey(value: number, levels: Levels): number {
  const correction = f32(255 / (levels.max - levels.min));
  return toByte(f32(value * correction));
}

/**
 * Colour-map index of a mono sample under the other maps: (value − min) × 255 /
 * (max − min), clamped to 0..255 (`cacamera.cpp:1177-1187`, correction at
 * `cacamera.cpp:1307-1308`).
 */
export function monoIndex(value: number, levels: Levels): number {
  const correction = f32(255 / (levels.max - levels.min));
  return toByte(f32((value - levels.min) * correction));
}

/**
 * Scale factor of a colour frame: 255 / max, or 1 when max is 0 — colour
 * frames ignore min (`cacamera.cpp:1357`).
 */
export function colorCorrection(levels: Levels): number {
  return levels.max !== 0 ? f32(255 / levels.max) : 1;
}

/** One colour channel of a colour frame drawn as colour (`cacamera.cpp:1225-1229`). */
export function colorChannel(value: number, correction: number): number {
  return toByte(f32(value * correction));
}

/**
 * Grey level of a colour pixel under the `grey` map (`cacamera.cpp:1244`).
 * caQtDM writes the factor as `(int) 2.2`, which is 2.
 */
export function colorGrey(r: number, g: number, b: number, correction: number): number {
  return toByte(2 * (0.2989 * r * correction + 0.587 * g * correction + 0.114 * b * correction));
}

/**
 * caScan2D's colour-map indices for a held image (`cascan2d.cpp:811-880`).
 * Each sample is first normalised to 0..(max − min) of the levels in force
 * (`indx`), then mapped as (indx − min) × 255 / (max − min). Auto levels are
 * caQtDM's settled ones, 0..65535 (the normalised range spans the levels it
 * produced); fixed levels apply only when max > min, else auto. caQtDM holds
 * the samples as `float` and scales in single precision, so the top sample can
 * land on 254. A held image whose samples are all equal maps to 0.
 */
export function scanIndices(data: ArrayLike<number>, setting: LevelsSetting): Uint8Array {
  let lo = 0;
  let hi = 65535;
  if (setting.mode === 'fixed') {
    const min = Math.trunc(setting.min);
    const max = Math.trunc(setting.max);
    if (max > min) {
      lo = min;
      hi = max;
    }
  }
  let dataMin = Infinity;
  let dataMax = -Infinity;
  for (let i = 0; i < data.length; i++) {
    const v = f32(data[i]!);
    if (v < dataMin) dataMin = v;
    if (v > dataMax) dataMax = v;
  }
  const out = new Uint8Array(data.length);
  if (!(dataMax > dataMin)) return out;
  const dataFactor = f32((hi - lo) / f32(dataMax - dataMin));
  // caQtDM computes the map index in `uint` (`cascan2d.cpp:813, 817, 856-857`):
  // (indx − minvalue) × 255 / (maxvalue − minvalue), each step modulo 2^32.
  // An index below the fixed minimum wraps to a huge number and is clamped to
  // the map's top entry, so a below-minimum cell (a zero row under min > 0)
  // draws in the last colour, not the first.
  const span = (hi - lo) >>> 0;
  for (let i = 0; i < data.length; i++) {
    const indx = Math.trunc(f32(f32(f32(data[i]!) - dataMin) * dataFactor));
    const indx1 = Math.floor((Math.imul((indx - lo) >>> 0, 255) >>> 0) / span);
    out[i] = indx1 > 255 ? 255 : indx1;
  }
  return out;
}
