// caQtDM's 256-entry colour maps (caCamera, caScan2D, caWaterfallPlot), built
// the way caQtDM builds them: each map is a Qwt linear colour map
// (`colormaps.h`) sampled at 0..255 over the interval 0..255
// (`colormaps.cpp:45-130`). The Qwt colour-stop logic is reproduced below so
// the tables match caQtDM's entry for entry, including its quirks (index 0 is
// the map's first constructor colour, not its first stop).

/** An RGB triple, each channel 0..255. */
export type Rgb = readonly [number, number, number];

/** The colour maps of the `live-image` and `waterfall-plot` contracts. */
export type ColorMapName = 'as-is' | 'grey' | 'wavelength' | 'hot' | 'heat' | 'jet' | 'custom';
/** Every {@link ColorMapName}, in the contract's order. */
export const COLOR_MAP_NAMES: readonly ColorMapName[] = [
  'as-is',
  'grey',
  'wavelength',
  'hot',
  'heat',
  'jet',
  'custom',
];

/** Entries in every table (`cacamera.h:405`, `ColormapSize = 256`). */
export const COLOR_MAP_SIZE = 256;

/**
 * Qt's `Qt::GlobalColor` palette (`qcolor.cpp` `global_colors`), the colours a
 * custom map's entries name by index (caQtDM: "discrete QtColors from 2 to 18").
 * `transparent` (19) has no colour and draws black.
 */
export const QT_GLOBAL_COLORS: readonly Rgb[] = [
  [0, 0, 0], // color0
  [255, 255, 255], // color1
  [0, 0, 0], // black
  [255, 255, 255], // white
  [128, 128, 128], // darkGray
  [160, 160, 164], // gray
  [192, 192, 192], // lightGray
  [255, 0, 0], // red
  [0, 255, 0], // green
  [0, 0, 255], // blue
  [0, 255, 255], // cyan
  [255, 0, 255], // magenta
  [255, 255, 0], // yellow
  [128, 0, 0], // darkRed
  [0, 128, 0], // darkGreen
  [0, 0, 128], // darkBlue
  [0, 128, 128], // darkCyan
  [128, 0, 128], // darkMagenta
  [128, 128, 0], // darkYellow
  [0, 0, 0], // transparent
];

const BLACK: Rgb = [0, 0, 0];

/**
 * One custom-map entry as caQtDM reads it (`colormaps.cpp:96-101`): a
 * `Qt::GlobalColor` index, given as a number or a numeric string; anything
 * else is black (index 2). A `#rrggbb` string is taken as that colour.
 */
export function customEntryColor(entry: number | string): Rgb {
  if (typeof entry === 'string') {
    const hex = /^#([0-9a-f]{6})$/i.exec(entry.trim());
    if (hex) {
      const n = parseInt(hex[1]!, 16);
      return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
    }
    if (!/^\s*[+-]?\d+\s*$/.test(entry)) return BLACK;
    entry = Number(entry);
  }
  if (!Number.isInteger(entry)) return BLACK;
  return QT_GLOBAL_COLORS[entry] ?? BLACK;
}

// --- Qwt's QwtLinearColorMap::ColorStops (qwt_color_map.cpp, Qwt 6.1) ---

interface ColorStop {
  pos: number;
  rgb: Rgb;
  r0: number;
  g0: number;
  b0: number;
  rStep: number;
  gStep: number;
  bStep: number;
  posStep: number;
}

function makeStop(pos: number, rgb: Rgb): ColorStop {
  // Qwt adds the 0.5 rounding offset in advance.
  return {
    pos,
    rgb,
    r0: rgb[0] + 0.5,
    g0: rgb[1] + 0.5,
    b0: rgb[2] + 0.5,
    rStep: 0,
    gStep: 0,
    bStep: 0,
    posStep: 0,
  };
}

function updateSteps(stop: ColorStop, next: ColorStop): void {
  stop.rStep = next.rgb[0] - stop.rgb[0];
  stop.gStep = next.rgb[1] - stop.rgb[1];
  stop.bStep = next.rgb[2] - stop.rgb[2];
  stop.posStep = next.pos - stop.pos;
}

class ColorStops {
  readonly stops: ColorStop[] = [];

  /** Index of the first stop whose position is greater than `pos`. */
  findUpper(pos: number): number {
    let index = 0;
    let n = this.stops.length;
    while (n > 0) {
      const half = n >> 1;
      const middle = index + half;
      if (this.stops[middle]!.pos <= pos) {
        index = middle + 1;
        n -= half + 1;
      } else {
        n = half;
      }
    }
    return index;
  }

  insert(pos: number, rgb: Rgb): void {
    if (pos < 0 || pos > 1) return;
    let index: number;
    if (this.stops.length === 0) {
      index = 0;
      this.stops.push(makeStop(pos, rgb));
    } else {
      index = this.findUpper(pos);
      if (index === this.stops.length || Math.abs(this.stops[index]!.pos - pos) >= 0.001) {
        this.stops.splice(index, 0, makeStop(pos, rgb));
      } else {
        this.stops[index] = makeStop(pos, rgb);
      }
    }
    if (index > 0) updateSteps(this.stops[index - 1]!, this.stops[index]!);
    if (index < this.stops.length - 1) updateSteps(this.stops[index]!, this.stops[index + 1]!);
  }

  rgb(fixed: boolean, pos: number): Rgb {
    if (pos <= 0) return this.stops[0]!.rgb;
    if (pos >= 1) return this.stops[this.stops.length - 1]!.rgb;
    const index = this.findUpper(pos);
    const s1 = this.stops[index - 1]!;
    if (fixed) return s1.rgb;
    const ratio = (pos - s1.pos) / s1.posStep;
    return [
      Math.trunc(s1.r0 + ratio * s1.rStep),
      Math.trunc(s1.g0 + ratio * s1.gStep),
      Math.trunc(s1.b0 + ratio * s1.bStep),
    ];
  }
}

/** A Qwt linear colour map: its constructor colours at 0 and 1, then the added stops. */
function linearMap(first: Rgb, last: Rgb, add: (stops: ColorStops) => void): ColorStops {
  const stops = new ColorStops();
  stops.insert(0, first);
  stops.insert(1, last);
  add(stops);
  return stops;
}

/** Samples a map at 0..255 over the interval 0..255, as `getColormap` does. */
function sample(stops: ColorStops, fixed = false): Uint8Array {
  const table = new Uint8Array(COLOR_MAP_SIZE * 3);
  for (let i = 0; i < COLOR_MAP_SIZE; i++) {
    const [r, g, b] = stops.rgb(fixed, i / (COLOR_MAP_SIZE - 1));
    table[i * 3] = r;
    table[i * 3 + 1] = g;
    table[i * 3 + 2] = b;
  }
  return table;
}

// --- caQtDM's maps (colormaps.h) ---

function greyStops(): ColorStops {
  // ColorMap_Grey: (0,0,0)..(1,1,1) then a stop per grey level.
  return linearMap([0, 0, 0], [1, 1, 1], (s) => {
    for (let i = 0; i < 256; i++) s.insert(i / 255, [i, i, i]);
  });
}

const HOT_R = [
  0, 0.03968253968253968, 0.07936507936507936, 0.119047619047619, 0.1587301587301587,
  0.1984126984126984, 0.2380952380952381, 0.2777777777777778, 0.3174603174603174,
  0.3571428571428571, 0.3968253968253968, 0.4365079365079365, 0.4761904761904762,
  0.5158730158730158, 0.5555555555555556, 0.5952380952380952, 0.6349206349206349,
  0.6746031746031745, 0.7142857142857142, 0.753968253968254, 0.7936507936507936, 0.8333333333333333,
  0.873015873015873, 0.9126984126984127, 0.9523809523809523, 0.992063492063492, 1, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
];
const HOT_G = [
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.03174603174603163,
  0.0714285714285714, 0.1111111111111112, 0.1507936507936507, 0.1904761904761905, 0.23015873015873,
  0.2698412698412698, 0.3095238095238093, 0.3492063492063491, 0.3888888888888888,
  0.4285714285714284, 0.4682539682539679, 0.5079365079365079, 0.5476190476190477,
  0.5873015873015872, 0.6269841269841268, 0.6666666666666665, 0.7063492063492065, 0.746031746031746,
  0.7857142857142856, 0.8253968253968254, 0.8650793650793651, 0.9047619047619047,
  0.9444444444444442, 0.984126984126984, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
];
const HOT_B = [
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.04761904761904745, 0.1269841269841265,
  0.2063492063492056, 0.2857142857142856, 0.3650793650793656, 0.4444444444444446,
  0.5238095238095237, 0.6031746031746028, 0.6825396825396828, 0.7619047619047619,
  0.8412698412698409, 0.92063492063492, 1,
];

function hotStops(): ColorStops {
  return linearMap([0, 0, 0], [1, 1, 1], (s) => {
    for (let i = 0; i < 256; i++) {
      const j = Math.trunc((i + 0.5) / 4);
      s.insert(i / 255, [
        Math.trunc(255 * HOT_R[j]!),
        Math.trunc(255 * HOT_G[j]!),
        Math.trunc(255 * HOT_B[j]!),
      ]);
    }
  });
}

function heatStops(): ColorStops {
  const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);
  return linearMap([0, 0, 0], [1, 1, 1], (s) => {
    for (let i = 0; i < 256; i++) {
      const x = i / 255;
      const b = 255 * clamp01(4 * (0.75 - x));
      const r = 255 * clamp01(4 * (x - 0.25));
      const g = 255 * clamp01(4 * Math.abs(x - 0.5) - 1);
      s.insert(i / 255, [Math.trunc(r), Math.trunc(g), Math.trunc(b)]);
    }
  });
}

function jetStops(): ColorStops {
  // ColorMap_Jet has no stop at 11/13 (colormaps.h).
  const stops: [number, Rgb][] = [
    [1, [0, 0, 255]],
    [2, [0, 66, 255]],
    [3, [0, 132, 255]],
    [4, [0, 189, 255]],
    [5, [0, 255, 255]],
    [6, [66, 255, 189]],
    [7, [132, 255, 132]],
    [8, [189, 255, 66]],
    [9, [255, 255, 0]],
    [10, [255, 189, 0]],
    [12, [255, 66, 0]],
    [13, [189, 0, 0]],
  ];
  return linearMap([0, 0, 189], [132, 0, 0], (s) => {
    for (const [k, rgb] of stops) s.insert((1.0 / 13.0) * k, rgb);
  });
}

function wavelengthRgb(wave: number): Rgb {
  let r = 0;
  let g = 0;
  let b = 0;
  if (wave >= 380 && wave <= 440) {
    r = (-1.0 * (wave - 440.0)) / (440.0 - 380.0);
    b = 1;
  } else if (wave >= 440 && wave <= 490) {
    g = (wave - 440.0) / (490.0 - 440.0);
    b = 1;
  } else if (wave >= 490 && wave <= 510) {
    g = 1;
    b = (-1.0 * (wave - 510.0)) / (510.0 - 490.0);
  } else if (wave >= 510 && wave <= 580) {
    r = (wave - 510.0) / (580.0 - 510.0);
    g = 1;
  } else if (wave >= 580 && wave <= 645) {
    r = 1;
    g = (-1.0 * (wave - 645.0)) / (645.0 - 580.0);
  } else if (wave >= 645 && wave <= 780) {
    r = 1;
  }
  let s = 1;
  if (wave > 700) s = 0.3 + (0.7 * (780.0 - wave)) / (780.0 - 700.0);
  else if (wave < 420) s = 0.3 + (0.7 * (wave - 380.0)) / (420.0 - 380.0);
  return [
    Math.trunc(Math.pow(r * s, 0.8) * 255),
    Math.trunc(Math.pow(g * s, 0.8) * 255),
    Math.trunc(Math.pow(b * s, 0.8) * 255),
  ];
}

function wavelengthStops(): ColorStops {
  return linearMap([80, 80, 0], [100, 0, 0], (s) => {
    for (let i = 0; i < 256; i++) s.insert(i / 255, wavelengthRgb(380.0 + (i * 400.0) / 255));
  });
}

function customStops(colors: readonly Rgb[]): ColorStops {
  // ColorMap_Custom::initColormap: first and last as the interval, then a stop at i / n.
  const n = colors.length;
  return linearMap(colors[0]!, colors[n - 1]!, (s) => {
    for (let i = 1; i < n; i++) s.insert(i / n, colors[i]!);
  });
}

/** Options for the `custom` map. */
export interface CustomColorMap {
  /** Entries in caQtDM's `customColorMap` order (see {@link customEntryColor}). */
  readonly colors?: readonly (number | string)[];
  /** caQtDM's `discreteCustomColorMap`: fixed colour bands instead of a blend. */
  readonly discrete?: boolean;
}

const cache = new Map<string, Uint8Array>();

function cached(key: string, build: () => Uint8Array): Uint8Array {
  let table = cache.get(key);
  if (!table) {
    table = build();
    cache.set(key, table);
  }
  return table;
}

/**
 * The 256-entry table of a colour map as packed RGB (`table[3 * i]` red,
 * `+ 1` green, `+ 2` blue). `as-is` and `grey` both give the grey table
 * (caCamera's `color_to_mono` builds it, `cacamera.cpp:953-955`; `as_is` keeps
 * the previous table, which is grey by default). `custom` with fewer than three
 * entries falls back to wavelength, as caQtDM does (`cacamera.cpp:973-977`).
 * Tables are shared: do not write to them.
 */
export function colorMapTable(name: ColorMapName, custom?: CustomColorMap): Uint8Array {
  switch (name) {
    case 'as-is':
    case 'grey':
      return cached('grey', () => sample(greyStops()));
    case 'wavelength':
      return cached('wavelength', () => sample(wavelengthStops()));
    case 'hot':
      return cached('hot', () => sample(hotStops()));
    case 'heat':
      return cached('heat', () => sample(heatStops()));
    case 'jet':
      return cached('jet', () => sample(jetStops()));
    case 'custom': {
      const entries = custom?.colors ?? [];
      if (entries.length <= 2) return colorMapTable('wavelength');
      const colors = entries.map(customEntryColor);
      const discrete = custom?.discrete === true;
      const key = `custom:${discrete ? 'd' : 'c'}:${colors.map((c) => c.join(',')).join(';')}`;
      return cached(key, () => sample(customStops(colors), discrete));
    }
  }
}

/** Entry `index` of a table as an RGB triple. */
export function tableColor(table: Uint8Array, index: number): Rgb {
  return [table[index * 3]!, table[index * 3 + 1]!, table[index * 3 + 2]!];
}
