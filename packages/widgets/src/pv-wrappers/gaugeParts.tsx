// The drawing parts the gauges share (tank, thermometer, linear gauge, meter, slider scale):
// scale ticks and labels, Qt/Qwt metrics and palette shades, and the cue box round their ink.

import { useLayoutEffect, useRef } from 'react';
import type { WidgetProps } from '../types.js';
import { gaugeNumberText } from './pvText.js';

/** A slider scale label: C's %g, as caSlider's scale prints it. */
export function sliderScaleLabel(v: number): string {
  return gaugeNumberText(v, { gaugeFormat: '%g' }, undefined);
}

/**
 * The range a level indicator spans: the channel's limits (`limitsFromPV`
 * not false and the channel states a range), else `minValue`/`maxValue` (0 to
 * 100); a range that is not one is 0 to 100. With `reversible`, a
 * `minValue` above `maxValue` is that range run the other way (`flipped`),
 * as QwtThermo draws an inverted scale (qwt_thermo_marker.cpp:366, 657-737).
 */
export function levelRange(
  props: WidgetProps,
  pv: { lowerLimit?: number; upperLimit?: number },
  reversible = false
): { min: number; max: number; flipped: boolean } {
  const lower = pv.lowerLimit;
  const upper = pv.upperLimit;
  if (
    props.limitsFromPV !== false &&
    typeof lower === 'number' &&
    typeof upper === 'number' &&
    lower < upper
  ) {
    return { min: lower, max: upper, flipped: false };
  }
  const min = typeof props.minValue === 'number' ? props.minValue : 0;
  const max = typeof props.maxValue === 'number' ? props.maxValue : 100;
  if (min < max) return { min, max, flipped: false };
  if (reversible && min > max) return { min: max, max: min, flipped: true };
  return { min: 0, max: 100, flipped: false };
}

/** Where `value` sits in the range, 0 to 1 (`logScale`: on a log scale). */
export function levelFraction(value: number, min: number, max: number, log: boolean): number {
  const f =
    log && min > 0 && value > 0
      ? (Math.log10(value) - Math.log10(min)) / (Math.log10(max) - Math.log10(min))
      : (value - min) / (max - min);
  return Math.min(1, Math.max(0, f));
}

/** About five round tick values from `min` to `max`, both ends included when round. */
export function scaleTicks(min: number, max: number): number[] {
  const raw = (max - min) / 5;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let t = Math.ceil(min / step) * step; t <= max + step * 1e-9; t += step) {
    ticks.push(Number(t.toPrecision(12)));
  }
  return ticks;
}

/** `steps` equal steps from `min` to `max`, both ends included. */
export function divisionTicks(min: number, max: number, steps: number): number[] {
  return Array.from({ length: steps + 1 }, (_, i) =>
    Number((min + ((max - min) * i) / steps).toPrecision(12))
  );
}

/**
 * The minor ticks that split each step between consecutive `majors` into
 * `steps` equal steps, the majors themselves left out (none for one step).
 */
export function minorTicks(majors: readonly number[], steps: number): number[] {
  const ticks: number[] = [];
  for (let i = 0; i + 1 < majors.length; i++) {
    const a = majors[i]!;
    const b = majors[i + 1]!;
    for (let k = 1; k < steps; k++) ticks.push(Number((a + ((b - a) * k) / steps).toPrecision(12)));
  }
  return ticks;
}

/** A step count prop (`scaleDivisions`, `scaleMinorDivisions`): an integer of at least 1. */
export function stepCount(value: unknown): number | undefined {
  return typeof value === 'number' && value >= 1 ? Math.round(value) : undefined;
}

/** A scale label's box in px, centred on its anchor. */
export interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A sans face's advance, in em, of the characters a scale label is written in (Helvetica, Arial). */
const LABEL_ADVANCE: Readonly<Record<string, number>> = {
  ' ': 0.278,
  '.': 0.278,
  ',': 0.278,
  '-': 0.333,
  '+': 0.584,
  e: 0.556,
  E: 0.667,
  x: 0.5,
};

/**
 * The box of label `text` at `font` px anchored at (`x`, `y`): its width at a
 * sans face's advances (a digit 0.556 em, anything unlisted 0.6 em) with a
 * tenth of an em between labels, one line (1.2 em) high.
 */
export function labelBox(text: string, font: number, x: number, y: number): LabelBox {
  let em = 0.1;
  for (const c of text) em += /[0-9]/.test(c) ? 0.556 : (LABEL_ADVANCE[c] ?? 0.6);
  return { x, y, w: em * font, h: 1.2 * font };
}

/** What a widget draws, gathered piece by piece as one box in its own pixels. */
interface Ink {
  add(x0: number, y0: number, x1: number, y1: number): void;
  readonly box: CueBoxRect | null;
}

/** A box in a widget's own pixels, by its edges. */
interface CueBoxRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function inkBox(): Ink {
  let b: CueBoxRect | null = null;
  return {
    add(x0, y0, x1, y1) {
      if (![x0, y0, x1, y1].every(Number.isFinite)) return;
      b =
        b === null
          ? { x0, y0, x1, y1 }
          : {
              x0: Math.min(b.x0, x0),
              y0: Math.min(b.y0, y0),
              x1: Math.max(b.x1, x1),
              y1: Math.max(b.y1, y1),
            };
    },
    get box() {
      return b;
    },
  };
}

/**
 * The cue box round `ink`: the cue on its outermost pixel, one clear pixel
 * between the cue and anything drawn.
 */
function inkCue(ink: Ink): CueBoxRect | null {
  const b = ink.box;
  return b === null
    ? null
    : {
        x0: Math.floor(b.x0) - 2,
        y0: Math.floor(b.y0) - 2,
        x1: Math.ceil(b.x1) + 2,
        y1: Math.ceil(b.y1) + 2,
      };
}

/**
 * What a widget draws, gathered for its {@link CueBox}: `shape` adds a drawn
 * box, `text` the room of a text, which the cue box measures as drawn. `cue`
 * is the `box` round both and the `shape` round the drawn boxes alone.
 */
export function cueInk() {
  const all = inkBox();
  const shapes = inkBox();
  return {
    shape(x0: number, y0: number, x1: number, y1: number): void {
      all.add(x0, y0, x1, y1);
      shapes.add(x0, y0, x1, y1);
    },
    text(x0: number, y0: number, x1: number, y1: number): void {
      all.add(x0, y0, x1, y1);
    },
    cue: () => ({ box: inkCue(all), shape: inkCue(shapes) }),
  };
}

let inkCanvas: CanvasRenderingContext2D | null | undefined;

/**
 * The ink of a drawn text element, in page pixels: its laid-out box across
 * its advance, and from the glyphs' own top to their own bottom (the font's
 * ascent and descent above and below them left out). Null where it is not
 * laid out (no layout engine) or has no text.
 */
export function textInk(g: Element): DOMRect | null {
  const text = g.textContent ?? '';
  if (text.trim() === '') return null;
  let r: DOMRect;
  if (g instanceof SVGElement) {
    r = g.getBoundingClientRect();
  } else {
    const range = document.createRange();
    range.selectNodeContents(g);
    r = range.getBoundingClientRect();
  }
  if (!(r.width > 0 && r.height > 0)) return null;
  if (inkCanvas === undefined) {
    try {
      inkCanvas = document.createElement('canvas').getContext('2d');
    } catch {
      inkCanvas = null;
    }
  }
  const s = getComputedStyle(g);
  const size = parseFloat(s.fontSize);
  if (!inkCanvas || !(size > 0)) return r;
  inkCanvas.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
  const m = inkCanvas.measureText(text);
  if (!(m.fontBoundingBoxAscent > 0)) return r;
  // The box is the font's em box, scaled to the page as the element is.
  const k = r.height / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent);
  const top = r.top + Math.max(0, m.fontBoundingBoxAscent - m.actualBoundingBoxAscent) * k;
  const bottom = r.bottom - Math.max(0, m.fontBoundingBoxDescent - m.actualBoundingBoxDescent) * k;
  return new DOMRect(r.left, top, r.width, Math.max(0, bottom - top));
}

/**
 * A widget's cue box, for the runtime's lost cue (linkCue.tsx): a hidden
 * element whose inline box is where the dashed cue of a lost channel lies,
 * on its outermost pixel. A scale widget gives one so that the cue keeps a
 * clear pixel from every glyph it draws (a dash beside "-50" reads "50"),
 * and hugs a dial that leaves its box's edge empty (where a neighbour's
 * caption may lie). It may reach past the widget's box where the widget
 * draws to its edge. caQtDM draws no cue (ND-111).
 *
 * `box` is reckoned from the layout, the texts' room included. Once drawn,
 * it is the union of `shape` (the cue box of what is drawn but the texts),
 * the cue box of each element `drawn` selects, round its box, and that of
 * each text `glyphs` selects, round its ink as the face draws it. A widget
 * that fills its box gives the box: the cue on its outermost pixel, as on
 * any other node.
 */
export function CueBox({
  box,
  shape,
  drawn,
  glyphs,
}: {
  box: CueBoxRect | null;
  shape?: CueBoxRect | null;
  drawn?: string;
  glyphs?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const root = el?.parentElement;
    if (!el || !root || box === null || (glyphs === undefined && drawn === undefined)) return;
    const at = root.getBoundingClientRect();
    if (!(at.width > 0 && at.height > 0 && root.offsetWidth > 0 && root.offsetHeight > 0)) return;
    // An embedded screen may be scaled: page pixels to the widget's own.
    const sx = at.width / root.offsetWidth;
    const sy = at.height / root.offsetHeight;
    // The union of the shape's cue box and each text's.
    const cue = inkBox();
    if (shape) cue.add(shape.x0, shape.y0, shape.x1, shape.y1);
    let measured = false;
    const round = (r: DOMRect) => {
      measured = true;
      const one = inkBox();
      one.add(
        (r.left - at.left) / sx - root.clientLeft,
        (r.top - at.top) / sy - root.clientTop,
        (r.right - at.left) / sx - root.clientLeft,
        (r.bottom - at.top) / sy - root.clientTop
      );
      const c = inkCue(one);
      if (c !== null) cue.add(c.x0, c.y0, c.x1, c.y1);
    };
    if (drawn !== undefined)
      for (const d of root.querySelectorAll(drawn)) {
        const r = d.getBoundingClientRect();
        if (r.width > 0 || r.height > 0) round(r);
      }
    if (glyphs !== undefined)
      for (const g of root.querySelectorAll(glyphs)) {
        const r = textInk(g);
        if (r !== null) round(r);
      }
    const b = measured ? cue.box : box;
    if (b === null) return;
    el.style.left = `${b.x0}px`;
    el.style.top = `${b.y0}px`;
    el.style.width = `${b.x1 - b.x0}px`;
    el.style.height = `${b.y1 - b.y0}px`;
  });
  if (box === null) return null;
  return (
    <span
      ref={ref}
      aria-hidden
      data-canopy-cue-box=""
      style={{
        position: 'absolute',
        left: box.x0,
        top: box.y0,
        width: box.x1 - box.x0,
        height: box.y1 - box.y0,
        visibility: 'hidden',
        pointerEvents: 'none',
      }}
    />
  );
}

/**
 * An SVG scale label's or value's text with each minus sign stroked 1 px in
 * `color`, so it reaches the text's darkness: at 8 px the hyphen's glyph
 * antialiases to a pale smudge (grey 159 on #efefef against the digits'
 * 36), and "-1.000e+01" reads "1.000e+01". Its advance and the text are
 * kept. Above 12 px the glyph reads as drawn (ND-64). caQtDM's doubled
 * minus ("--1.2e-03": eng_notation.cpp:96-97 puts '-' before a string
 * already signed) would join into one bar: the second stands 2 px apart.
 */
export function svgSigned(text: string, color: string, font: number): React.ReactNode {
  if (!text.includes('-') || font > 12) return text;
  const parts = text.split('-');
  return parts.flatMap((part, i) =>
    i === 0
      ? [part]
      : [
          <tspan
            key={i}
            className="carbon-pv-minus"
            {...(i >= 2 && parts[i - 1] === '' ? { dx: 2 } : {})}
            style={{ stroke: color, strokeWidth: 1, paintOrder: 'normal' }}
          >
            -
          </tspan>,
          part,
        ]
  );
}

/**
 * The stride at which a scale's labels are drawn so that no two drawn labels
 * overlap: every label (1) when they all fit, else every k-th from the first,
 * k the least divisor of the steps whose labels do not collide, so both ends
 * keep theirs; where the ends themselves collide (a small dial), the least k
 * that fits, and at worst the first label alone. `gapEm` asks for that much
 * more room (in em of the smaller label) between neighbours along x.
 */
export function labelStride(boxes: readonly LabelBox[], gapEm = 0): number {
  const n = boxes.length;
  const collide = (a: LabelBox, b: LabelBox) =>
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 + (gapEm * Math.min(a.h, b.h)) / 1.2 &&
    Math.abs(a.y - b.y) < (a.h + b.h) / 2;
  const fits = (k: number) => {
    const kept = boxes.filter((_, i) => i % k === 0);
    return kept.every((a, i) => kept.every((b, j) => j <= i || !collide(a, b)));
  };
  for (let k = 1; k < n; k++) if ((n - 1) % k === 0 && fits(k)) return k;
  for (let k = 2; k < n; k++) if (fits(k)) return k;
  return Math.max(1, n);
}

/** The smallest scale label CANOPY draws, in px (ND-64). */
export const LABEL_FLOOR_PX = 8;

/** Qwt's relative fuzzy compare (qwtFuzzyCompare): -1, 0 or 1. */
function qwtFuzzyCompare(a: number, b: number, size: number): number {
  const eps = Math.abs(1e-6 * size);
  if (b - a > eps) return -1;
  if (a - b > eps) return 1;
  return 0;
}

/** QwtScaleArithmetic::divideInterval, base 10: a step of 1, 2 or 5 times a power of ten. */
function qwtDivideInterval(size: number, steps: number): number {
  if (steps <= 0 || size === 0) return 0;
  const v = (size - 1e-6 * size) / steps;
  if (v === 0) return 0;
  const lx = Math.log10(Math.abs(v));
  const p = Math.floor(lx);
  const fraction = 10 ** (lx - p);
  let n = 10;
  while (n > 1 && fraction <= Math.floor(n / 2)) n = Math.floor(n / 2);
  return Math.sign(v) * n * 10 ** p;
}

/** Qwt's minor step (qwtStepSize): half the step when the minor steps do not fill it. */
function qwtMinorStep(step: number, maxSteps: number): number {
  const minStep = qwtDivideInterval(step, maxSteps);
  if (minStep !== 0) {
    const n = Math.ceil(Math.abs(step / minStep)) - 1;
    if (qwtFuzzyCompare((n + 1) * Math.abs(minStep), Math.abs(step), step) > 0) return 0.5 * step;
  }
  return minStep;
}

/**
 * caThermo's scale ticks from `min` to `max`: Qwt 6.2's linear scale engine
 * with its default 5 major and 3 minor steps at most (qwt_scale_engine.cpp
 * divideScale, buildTicks, buildMinorTicks), the odd minor tick of a step
 * being a medium one, and caThermo's own engine adding the range ends as
 * major ticks when the steps miss them (cathermo.cpp:53-67). A log scale
 * keeps the round linear ticks and draws no minor ones.
 */
export function thermoTicks(
  min: number,
  max: number,
  log = false
): { major: number[]; medium: number[]; minor: number[] } {
  if (!(max > min)) return { major: [], medium: [], minor: [] };
  if (log) return { major: scaleTicks(min, max), medium: [], minor: [] };
  const width = max - min;
  const step = qwtDivideInterval(width, 5);
  if (step === 0) return { major: [], medium: [], minor: [] };
  const round = (v: number) => (qwtFuzzyCompare(v, 0, step) === 0 ? 0 : Number(v.toPrecision(12)));
  // align(): the range widened to whole steps, unless the rounding is noise.
  const floorEps = Math.floor((min + 1e-6 * step) / step) * step;
  const ceilEps = Math.ceil((max - 1e-6 * step) / step) * step;
  const near = (a: number, b: number) =>
    Math.abs(a - b) * 1e12 <= Math.min(Math.abs(a), Math.abs(b));
  const lo = Math.abs(floorEps) <= 1e-12 || !near(min, floorEps) ? floorEps : min;
  const hi = Math.abs(ceilEps) <= 1e-12 || !near(max, ceilEps) ? ceilEps : max;
  const count = Math.round((hi - lo) / step) + 1;
  const aligned: number[] = [];
  for (let i = 0; i < count; i++) aligned.push(i === count - 1 ? hi : lo + i * step);
  const minStep = qwtMinorStep(step, 3);
  const perStep = minStep === 0 ? 0 : Math.ceil(Math.abs(step / minStep)) - 1;
  const mediumIndex = perStep % 2 ? Math.floor(perStep / 2) : -1;
  const mediumAll: number[] = [];
  const minorAll: number[] = [];
  for (const t of aligned) {
    let v = t;
    for (let k = 0; k < perStep; k++) {
      v += minStep;
      (k === mediumIndex ? mediumAll : minorAll).push(v);
    }
  }
  const inside = (v: number) =>
    qwtFuzzyCompare(v, min, width) >= 0 && qwtFuzzyCompare(v, max, width) <= 0;
  const major = aligned.filter(inside).map(round);
  if (major.length > 0) {
    if (major[major.length - 1]! < max) major.push(max);
    if (major[0]! > min) major.unshift(min);
  }
  const isMajor = (v: number) => major.some((m) => qwtFuzzyCompare(v, m, step) === 0);
  const medium = mediumAll
    .filter(inside)
    .map(round)
    .filter((v) => !isMajor(v));
  const minor = minorAll
    .filter(inside)
    .map(round)
    .filter((v) => !isMajor(v));
  return { major, medium, minor };
}

/** A coordinate without float noise. */
export function meterRound(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

/** A Qt point in CSS px (a 96 dpi screen). */
export const QT_POINT_PX = 96 / 72;

/** Qt's default palette shades of caCircularGauge's needle: Mid, Midlight and Dark (as QtFrame). */
export const QT_MID = '#b8b8b8';

export const QT_MIDLIGHT = '#cacaca';

export const QT_DARK = '#a0a0a0';

/** QColor(Qt::red) and QColor(255, 255, 255) at alpha 100 (cagauge.cpp:631-633, 710). */
export const GAUGE_REFERENCE_FILL = 'rgba(255, 0, 0, 0.392)';
