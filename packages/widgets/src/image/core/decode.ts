// caCamera's frame decoding (`cacamera.cpp:1886-2264`): a frame of native
// samples (one array element = one sample of the channel) becomes mono samples
// or RGB triples, then RGBA pixels under the levels and the colour map.

import { colorMapTable, type ColorMapName, type CustomColorMap, type Rgb } from './colorMaps.js';
import {
  cameraLevels,
  colorChannel,
  colorCorrection,
  colorGrey,
  monoGrey,
  monoIndex,
  type Levels,
  type LevelsSetting,
} from './levels.js';

/** caQtDM's colour modes (`cacamera.h:136`), as the `live-image` contract names them. */
export type Encoding =
  | 'mono'
  | 'mono8'
  | 'mono10p'
  | 'mono12p'
  | 'mono10packed'
  | 'rgb1'
  | 'rgb2'
  | 'rgb3'
  | 'bayer-rg8'
  | 'bayer-gb8'
  | 'bayer-gr8'
  | 'bayer-bg8'
  | 'bayer-rg12'
  | 'bayer-gb12'
  | 'bayer-gr12'
  | 'bayer-bg12'
  | 'rgb8'
  | 'bgr8'
  | 'rgba8'
  | 'bgra8'
  | 'yuv444'
  | 'yuv422'
  | 'yuv411'
  | 'yuv421';

/** caQtDM's pack modes (`cacamera.h:139`: packNo, MSB12Bit, LSB12Bit, Reversed). */
export type Packing = 'none' | 'msb12' | 'lsb12' | 'reversed';

/** Every {@link Encoding}, in the contract's order. */
export const ENCODINGS: readonly Encoding[] = [
  'mono',
  'mono8',
  'mono10p',
  'mono12p',
  'mono10packed',
  'rgb1',
  'rgb2',
  'rgb3',
  'bayer-rg8',
  'bayer-gb8',
  'bayer-gr8',
  'bayer-bg8',
  'bayer-rg12',
  'bayer-gb12',
  'bayer-gr12',
  'bayer-bg12',
  'rgb8',
  'bgr8',
  'rgba8',
  'bgra8',
  'yuv444',
  'yuv422',
  'yuv411',
  'yuv421',
];

/** Every {@link Packing}, in the contract's order. */
export const PACKINGS: readonly Packing[] = ['none', 'msb12', 'lsb12', 'reversed'];

/** caQtDM's `colorModeString` names (`cacamera.cpp:148-151`), for the unsupported cue. */
const CAQTDM_MODE_NAME: Record<Encoding, string> = {
  mono: 'Mono',
  mono12p: 'Mono12p',
  mono10p: 'Mono10p',
  mono10packed: 'Mono10Packed',
  mono8: 'Mono8',
  rgb1: 'RGB1_CA',
  rgb2: 'RGB2_CA',
  rgb3: 'RGB3_CA',
  'bayer-rg8': 'BayerRG_8',
  'bayer-gb8': 'BayerGB_8',
  'bayer-gr8': 'BayerGR_8',
  'bayer-bg8': 'BayerBG_8',
  'bayer-rg12': 'BayerRG_12',
  'bayer-gb12': 'BayerGB_12',
  'bayer-gr12': 'BayerGR_12',
  'bayer-bg12': 'BayerBG_12',
  rgb8: 'RGB_8',
  bgr8: 'BGR_8',
  rgba8: 'RGBA_8',
  bgra8: 'BGRA_8',
  yuv444: 'YUV444',
  yuv422: 'YUV422',
  yuv411: 'YUV411',
  yuv421: 'YUV421',
};

const isBayer12 = (e: Encoding) => e.startsWith('bayer-') && e.endsWith('12');
const isPacked12 = (p: Packing) => p === 'msb12' || p === 'lsb12';

/**
 * Native samples a `width` × `height` frame needs (the element-count table,
 * confirmed against `cacamera.cpp:2041-2194`), or null for `yuv421`, which
 * caQtDM does not decode. Packed byte streams need the bytes that hold every
 * pixel (12 bits: ⌈1.5 n⌉, 10 bits: ⌈1.25 n⌉).
 *
 * - `mono`: 1 per pixel, packing ignored (`2041-2044`: the data is used as it is).
 * - `mono12p`: 1 per pixel when not packed (`2053`: copied as 16-bit samples);
 *   packed `msb12`/`lsb12` 1.5 (`2051-2052`: 3 bytes per 2 pixels). `reversed`
 *   unpacks nothing in caQtDM and is drawn as not packed.
 * - `mono10p`: 1.25 (`2059-2068`, 5 bytes per 4 pixels); `mono10packed`: 1.5
 *   (`2069-2078`, 3 bytes per 2 pixels); packing ignored.
 * - `mono8`: 1 (`2080-2088`).
 * - `rgb1`..`rgb3`: 3 per pixel whatever the sample width (`2090-2094`).
 * - Bayer 8-bit and unpacked 12-bit: 1 per pixel; packed 12-bit 1.5
 *   (`2096-2138`; any packing but none unpacks, `reversed` as `msb12`, `2129`).
 * - `rgb8`/`bgr8` 3, `rgba8`/`bgra8` 4 (`2140-2156`).
 * - `yuv444` 3, `yuv422` 2, `yuv411` 1.5 (`2158-2193`).
 */
export function frameLength(
  encoding: Encoding,
  packing: Packing,
  width: number,
  height: number
): number | null {
  const n = width * height;
  switch (encoding) {
    case 'mono':
    case 'mono8':
      return n;
    case 'mono12p':
      return isPacked12(packing) ? Math.ceil((n * 3) / 2) : n;
    case 'mono10p':
      return Math.ceil((n * 5) / 4);
    case 'mono10packed':
      return Math.ceil((n * 3) / 2);
    case 'rgb1':
    case 'rgb2':
    case 'rgb3':
    case 'rgb8':
    case 'bgr8':
    case 'yuv444':
      return 3 * n;
    case 'rgba8':
    case 'bgra8':
      return 4 * n;
    case 'yuv422':
      return 2 * n;
    case 'yuv411':
      return Math.ceil((n * 3) / 2);
    case 'yuv421':
      return null;
    default:
      // Bayer: 8-bit and unpacked 12-bit one per pixel.
      return isBayer12(encoding) && packing !== 'none' ? Math.ceil((n * 3) / 2) : n;
  }
}

/** A decoded frame: one sample per pixel, or r, g, b per pixel. */
export type DecodedFrame =
  | {
      readonly kind: 'mono';
      readonly width: number;
      readonly height: number;
      readonly samples: Float64Array;
    }
  | {
      readonly kind: 'color';
      readonly width: number;
      readonly height: number;
      readonly samples: Float64Array;
    };

/** No image: width or height is not above 0 (`cacamera.cpp:1900-1904`). */
export interface EmptyFrame {
  readonly kind: 'empty';
}

/** The frame does not fit width × height: the widget shows its invalid cue. */
export interface InvalidFrame {
  readonly kind: 'invalid';
  readonly required: number;
  readonly actual: number;
}

/**
 * caQtDM's "specified format not supported" panel for `yuv421`
 * (`cacamera.cpp:2195-2210`): a grey panel with these lines in black.
 */
export interface UnsupportedFrame {
  readonly kind: 'unsupported';
  readonly background: Rgb;
  readonly lines: readonly string[];
}

/** What a frame decodes to. */
export type DecodeResult = DecodedFrame | EmptyFrame | InvalidFrame | UnsupportedFrame;

function unsupported(encoding: Encoding): UnsupportedFrame {
  return {
    kind: 'unsupported',
    background: [200, 200, 200],
    lines: [
      `specified format not supported:${CAQTDM_MODE_NAME[encoding]}`,
      'only supported now:',
      'mono',
      'rgb1_ca, rgb1_ca, rgb3_ca',
      'bayer8, bayer12 unpacked and packed',
      'yuv formats and reversed except yuv421',
      'HW Ref.:  Basler acA4600-10uc/acA1300-30gc  ',
      'HW Ref.:  Prosilica GC1660C  ',
    ],
  };
}

// --- unpacking (cacamera.cpp:1813-1884); `n` pixels from a byte stream ---

const byteAt = (data: ArrayLike<number>, i: number) => (i < data.length ? data[i]! & 0xff : 0);

function unpack3(
  data: ArrayLike<number>,
  n: number,
  pair: (b0: number, b1: number, b2: number) => [number, number]
): Float64Array {
  const out = new Float64Array(n);
  for (let x1 = 0, x2 = 0; x2 < n; x1 += 3, x2 += 2) {
    const [p0, p1] = pair(byteAt(data, x1), byteAt(data, x1 + 1), byteAt(data, x1 + 2));
    out[x2] = p0;
    if (x2 + 1 < n) out[x2 + 1] = p1;
  }
  return out;
}

/** `buf_unpack_12bitpacked_msb` (`cacamera.cpp:1813-1825`). */
export function unpackMsb12(data: ArrayLike<number>, n: number): Float64Array {
  return unpack3(data, n, (b0, b1, b2) => [(b1 & 0xf) + (b0 << 4), ((b1 & 0xf0) >> 4) + (b2 << 4)]);
}

/** `buf_unpack_12bitpacked_lsb` (`cacamera.cpp:1827-1839`). */
export function unpackLsb12(data: ArrayLike<number>, n: number): Float64Array {
  return unpack3(data, n, (b0, b1, b2) => [((b1 & 0xf) << 8) + b0, ((b1 & 0xf0) >> 4) + (b2 << 4)]);
}

/** `buf_unpack_10bitpacked` (`cacamera.cpp:1841-1853`). */
export function unpack10Packed(data: ArrayLike<number>, n: number): Float64Array {
  return unpack3(data, n, (b0, b1, b2) => [
    ((b1 & 0x30) >> 4) + (b0 << 2),
    (b1 & 0x03) + (b2 << 2),
  ]);
}

/** `buf_unpack_10bitp` (`cacamera.cpp:1855-1884`), bit layout exactly as caQtDM has it. */
export function unpack10p(data: ArrayLike<number>, n: number): Float64Array {
  const out = new Float64Array(n);
  for (let x1 = 0, x2 = 0; x2 < n; x1 += 5, x2 += 4) {
    const b0 = byteAt(data, x1);
    const b1 = byteAt(data, x1 + 1);
    const b2 = byteAt(data, x1 + 2);
    const b3 = byteAt(data, x1 + 3);
    const b4 = byteAt(data, x1 + 4);
    const px = [
      (b1 & 0x03) + b0,
      ((b1 & 0xfc) >> 2) + ((b2 & 0x0f) << 6),
      ((b2 & 0xf0) >> 4) + ((b3 & 0x1f) << 4),
      ((b3 & 0xc0) >> 6) + (b4 << 2),
    ];
    for (let k = 0; k < 4 && x2 + k < n; k++) out[x2 + k] = px[k]!;
  }
  return out;
}

// --- colour decoders, each to r, g, b per pixel ---

type Tile = 'rg' | 'gb' | 'gr' | 'bg';

/**
 * `FilterBayer` (`cacamera.cpp:1402-1484`, dc1394 nearest neighbour): each
 * pixel takes its colours from the 2 × 2 tile to its lower right; the last row
 * and the last column are black.
 */
export function filterBayer(
  bayer: ArrayLike<number>,
  sx: number,
  sy: number,
  tile: Tile
): Float64Array {
  const rgb = new Float64Array(3 * sx * sy);
  if (sx < 2 || sy < 2) return rgb;
  let blue = tile === 'bg' || tile === 'gb' ? -1 : 1;
  let startWithGreen = tile === 'gb' || tile === 'gr';
  const width = sx - 1;
  let r = 1;
  let b = 0;
  const at = (i: number) => bayer[i]!;
  for (let row = 0; row < sy - 1; row++, b += sx, r += 3 * sx) {
    const bayerEnd = b + width;
    if (startWithGreen) {
      rgb[r - blue] = at(b + 1);
      rgb[r] = at(b + sx + 1);
      rgb[r + blue] = at(b + sx);
      b++;
      r += 3;
    }
    if (blue > 0) {
      for (; b <= bayerEnd - 2; b += 2, r += 6) {
        rgb[r - 1] = at(b);
        rgb[r] = at(b + 1);
        rgb[r + 1] = at(b + sx + 1);
        rgb[r + 2] = at(b + 2);
        rgb[r + 3] = at(b + sx + 2);
        rgb[r + 4] = at(b + sx + 1);
      }
    } else {
      for (; b <= bayerEnd - 2; b += 2, r += 6) {
        rgb[r + 1] = at(b);
        rgb[r] = at(b + 1);
        rgb[r - 1] = at(b + sx + 1);
        rgb[r + 4] = at(b + 2);
        rgb[r + 3] = at(b + sx + 2);
        rgb[r + 2] = at(b + sx + 1);
      }
    }
    if (b < bayerEnd) {
      rgb[r - blue] = at(b);
      rgb[r] = at(b + 1);
      rgb[r + blue] = at(b + sx + 1);
      b++;
      r += 3;
    }
    b -= width;
    r -= width * 3;
    blue = -blue;
    startWithGreen = !startWithGreen;
  }
  return rgb;
}

// GET_*_FROM_YUV (`cacamera.cpp:1488-1490`), truncated to an integer as caQtDM
// stores them in a `long`; negative results are 0 (`qMax(min, r)`).
const yuvR = (y: number, cr: number) =>
  Math.max(0, Math.trunc((298.082 * y) / 256 + (408.583 * cr) / 256 - 222.291));
const yuvG = (y: number, cb: number, cr: number) =>
  Math.max(
    0,
    Math.trunc((298.082 * y) / 256 - (100.291 * cb) / 256 - (208.12 * cr) / 256 + 135.576)
  );
const yuvB = (y: number, cb: number) =>
  Math.max(0, Math.trunc((298.082 * y) / 256 + (561.412 * cb) / 256 - 276.836));

function putYuv(rgb: Float64Array, p: number, y: number, u: number, v: number): void {
  rgb[3 * p] = yuvR(y, v);
  rgb[3 * p + 1] = yuvG(y, u, v);
  rgb[3 * p + 2] = yuvB(y, u);
}

/**
 * YUV to RGB (`cacamera.cpp:1499-1747`). Byte orders: `yuv444` Y U V, reversed
 * U Y V; `yuv422` Y U Y V per 2 pixels, reversed U Y V Y per 2 pixels in
 * groups of 4; `yuv411` Y Y U Y Y V per 4 pixels, reversed U Y Y V Y Y.
 * Pixels past caQtDM's last whole group stay black.
 */
export function decodeYuv(
  data: ArrayLike<number>,
  n: number,
  encoding: 'yuv444' | 'yuv422' | 'yuv411',
  reversed: boolean
): Float64Array {
  const rgb = new Float64Array(3 * n);
  const d = (i: number) => byteAt(data, i);
  if (encoding === 'yuv444') {
    for (let p = 0; p < n; p++) {
      const o = 3 * p;
      if (reversed) putYuv(rgb, p, d(o + 1), d(o), d(o + 2));
      else putYuv(rgb, p, d(o), d(o + 1), d(o + 2));
    }
  } else if (encoding === 'yuv422') {
    if (reversed) {
      // PROC_UYVY422: 8 bytes for 4 pixels.
      for (let i = 0; i < Math.trunc(n / 4); i++) {
        const o = 8 * i;
        const p = 4 * i;
        putYuv(rgb, p, d(o + 1), d(o), d(o + 2));
        putYuv(rgb, p + 1, d(o + 3), d(o), d(o + 2));
        putYuv(rgb, p + 2, d(o + 5), d(o + 4), d(o + 6));
        putYuv(rgb, p + 3, d(o + 7), d(o + 4), d(o + 6));
      }
    } else {
      // PROC_YUYV422: 4 bytes for 2 pixels.
      for (let i = 0; i < Math.trunc(n / 2); i++) {
        const o = 4 * i;
        putYuv(rgb, 2 * i, d(o), d(o + 1), d(o + 3));
        putYuv(rgb, 2 * i + 1, d(o + 2), d(o + 1), d(o + 3));
      }
    }
  } else {
    // PROC_YYUYYV411 / PROC_UYYVYY411: 6 bytes for 4 pixels.
    for (let i = 0; i < Math.trunc(n / 4); i++) {
      const o = 6 * i;
      const p = 4 * i;
      const [y1, y2, u, y3, y4, v] = reversed
        ? [d(o + 1), d(o + 2), d(o), d(o + 4), d(o + 5), d(o + 3)]
        : [d(o), d(o + 1), d(o + 2), d(o + 3), d(o + 4), d(o + 5)];
      putYuv(rgb, p, y1, u, v);
      putYuv(rgb, p + 1, y2, u, v);
      putYuv(rgb, p + 2, y3, u, v);
      putYuv(rgb, p + 3, y4, u, v);
    }
  }
  return rgb;
}

/** `rgb1` (r g b per pixel), `rgb2` (a row of r, of g, of b), `rgb3` (a plane each) — `cacamera.cpp:1195-1214`. */
function decodeRgbCa(
  data: ArrayLike<number>,
  w: number,
  h: number,
  encoding: 'rgb1' | 'rgb2' | 'rgb3'
): Float64Array {
  const n = w * h;
  const rgb = new Float64Array(3 * n);
  for (let p = 0; p < n; p++) {
    let ri: number;
    let step: number;
    if (encoding === 'rgb1') {
      ri = 3 * p;
      step = 1;
    } else if (encoding === 'rgb2') {
      const y = Math.trunc(p / w);
      ri = 3 * w * y + (p - y * w);
      step = w;
    } else {
      ri = p;
      step = n;
    }
    rgb[3 * p] = data[ri]!;
    rgb[3 * p + 1] = data[ri + step]!;
    rgb[3 * p + 2] = data[ri + 2 * step]!;
  }
  return rgb;
}

/** `PROC_RGB8` / `PROC_RGBA8` (`cacamera.cpp:1749-1811`); alpha is dropped. */
function decodeRgb8(data: ArrayLike<number>, n: number, stride: 3 | 4, bgr: boolean): Float64Array {
  const rgb = new Float64Array(3 * n);
  for (let p = 0; p < n; p++) {
    const o = stride * p;
    const c0 = byteAt(data, o);
    const c1 = byteAt(data, o + 1);
    const c2 = byteAt(data, o + 2);
    rgb[3 * p] = bgr ? c2 : c0;
    rgb[3 * p + 1] = c1;
    rgb[3 * p + 2] = bgr ? c0 : c2;
  }
  return rgb;
}

const bytes = (data: ArrayLike<number>, n: number) => {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = data[i]! & 0xff;
  return out;
};

const samples = (data: ArrayLike<number>, n: number) => {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = data[i]!;
  return out;
};

/**
 * Decodes a frame of native samples. Checks, in caQtDM's order: no image while
 * width or height is not above 0, the unsupported panel for `yuv421`, then the
 * frame length — a frame shorter than {@link frameLength} is invalid; a longer
 * one is drawn from its first samples, as caQtDM ignores the rest. 8-bit and
 * packed modes read each element as a byte (`& 0xff`), as caQtDM reads them
 * as `uchar`; `mono` and `rgb1`..`rgb3` keep the samples as they are.
 */
export function decodeFrame(
  data: ArrayLike<number>,
  width: number,
  height: number,
  encoding: Encoding,
  packing: Packing
): DecodeResult {
  if (!(width > 0) || !(height > 0)) return { kind: 'empty' };
  const w = Math.trunc(width);
  const h = Math.trunc(height);
  const required = frameLength(encoding, packing, w, h);
  if (required === null) return unsupported(encoding);
  if (data.length < required) return { kind: 'invalid', required, actual: data.length };
  const n = w * h;
  const mono = (s: Float64Array): DecodedFrame => ({
    kind: 'mono',
    width: w,
    height: h,
    samples: s,
  });
  const color = (s: Float64Array): DecodedFrame => ({
    kind: 'color',
    width: w,
    height: h,
    samples: s,
  });
  switch (encoding) {
    case 'mono':
      return mono(samples(data, n));
    case 'mono8':
      return mono(bytes(data, n));
    case 'mono12p':
      if (packing === 'msb12') return mono(unpackMsb12(data, n));
      if (packing === 'lsb12') return mono(unpackLsb12(data, n));
      return mono(samples(data, n));
    case 'mono10p':
      return mono(unpack10p(data, n));
    case 'mono10packed':
      return mono(unpack10Packed(data, n));
    case 'rgb1':
    case 'rgb2':
    case 'rgb3':
      return color(decodeRgbCa(data, w, h, encoding));
    case 'rgb8':
    case 'bgr8':
      return color(decodeRgb8(data, n, 3, encoding === 'bgr8'));
    case 'rgba8':
    case 'bgra8':
      return color(decodeRgb8(data, n, 4, encoding === 'bgra8'));
    case 'yuv444':
    case 'yuv422':
    case 'yuv411':
      return color(decodeYuv(data, n, encoding, packing === 'reversed'));
    case 'yuv421':
      return unsupported(encoding);
    default: {
      const tile = encoding.slice(6, 8) as Tile;
      if (!isBayer12(encoding)) return color(filterBayer(bytes(data, n), w, h, tile));
      if (packing === 'none') return color(filterBayer(samples(data, n), w, h, tile));
      const unpacked = packing === 'lsb12' ? unpackLsb12(data, n) : unpackMsb12(data, n);
      return color(filterBayer(unpacked, w, h, tile));
    }
  }
}

/** How a decoded frame is drawn. */
export interface DrawOptions {
  readonly colorMap: ColorMapName;
  readonly custom?: CustomColorMap;
  readonly levels: LevelsSetting;
}

/** RGBA pixels, row by row, ready for `ImageData`, and the levels they were drawn with. */
export interface DrawnFrame {
  readonly kind: 'image';
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
  readonly levels: Levels;
}

/**
 * Draws a decoded frame (`CameraDataConvert`, `cacamera.cpp:1258-1360`). Mono:
 * `as-is` and `grey` draw grey levels, the other maps their table. Colour:
 * `grey` draws the luminance as grey, every other map draws the colours
 * (`cacamera.cpp:1225`). Auto levels come from this frame.
 */
export function drawFrame(frame: DecodedFrame, options: DrawOptions): DrawnFrame {
  const { width, height, samples: s } = frame;
  const n = width * height;
  const rgba = new Uint8ClampedArray(4 * n);
  let lo = Infinity;
  let hi = -Infinity;
  if (frame.kind === 'mono') {
    for (let p = 0; p < n; p++) {
      const v = s[p]!;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  } else {
    for (let p = 0; p < n; p++) {
      const v = Math.max(s[3 * p]!, s[3 * p + 1]!, s[3 * p + 2]!);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  const levels = cameraLevels(options.levels, lo, hi);
  const map = options.colorMap;
  if (frame.kind === 'mono') {
    const table = map === 'as-is' || map === 'grey' ? null : colorMapTable(map, options.custom);
    for (let p = 0; p < n; p++) {
      const o = 4 * p;
      if (table) {
        const i = 3 * monoIndex(s[p]!, levels);
        rgba[o] = table[i]!;
        rgba[o + 1] = table[i + 1]!;
        rgba[o + 2] = table[i + 2]!;
      } else {
        const g = monoGrey(s[p]!, levels);
        rgba[o] = g;
        rgba[o + 1] = g;
        rgba[o + 2] = g;
      }
      rgba[o + 3] = 255;
    }
  } else {
    const correction = colorCorrection(levels);
    for (let p = 0; p < n; p++) {
      const o = 4 * p;
      const r = s[3 * p]!;
      const g = s[3 * p + 1]!;
      const b = s[3 * p + 2]!;
      if (map === 'grey') {
        const v = colorGrey(r, g, b, correction);
        rgba[o] = v;
        rgba[o + 1] = v;
        rgba[o + 2] = v;
      } else {
        rgba[o] = colorChannel(r, correction);
        rgba[o + 1] = colorChannel(g, correction);
        rgba[o + 2] = colorChannel(b, correction);
      }
      rgba[o + 3] = 255;
    }
  }
  return { kind: 'image', width, height, rgba, levels };
}

/** A frame's encoding, packing and drawing, in one. */
export interface FrameInput extends DrawOptions {
  readonly data: ArrayLike<number>;
  readonly width: number;
  readonly height: number;
  readonly encoding: Encoding;
  readonly packing: Packing;
}

/** Decodes and draws a frame: pixels, or why there are none. */
export function renderFrame(
  input: FrameInput
): DrawnFrame | EmptyFrame | InvalidFrame | UnsupportedFrame {
  const decoded = decodeFrame(input.data, input.width, input.height, input.encoding, input.packing);
  if (decoded.kind !== 'mono' && decoded.kind !== 'color') return decoded;
  return drawFrame(decoded, input);
}

/**
 * Maps colour-map indices (one byte per pixel, e.g. from `scanIndices`) to
 * RGBA pixels through a table.
 */
export function indicesToRgba(indices: ArrayLike<number>, table: Uint8Array): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(4 * indices.length);
  for (let p = 0; p < indices.length; p++) {
    const i = 3 * indices[p]!;
    rgba[4 * p] = table[i]!;
    rgba[4 * p + 1] = table[i + 1]!;
    rgba[4 * p + 2] = table[i + 2]!;
    rgba[4 * p + 3] = 255;
  }
  return rgba;
}
