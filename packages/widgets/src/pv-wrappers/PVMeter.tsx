// The dial gauge: caMeter (QwtDial), caCircularGauge and the plain meter.

import { useId, useLayoutEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import { usePV } from '@slaclab/canopy-react';
import { alarmBorderStyle, alarmFillColor } from '../alarm.js';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { useRenderProfile } from '../renderMode.js';
import type { WidgetProps } from '../types.js';
import { gaugeDisplayText, gaugeNumberText } from './pvText.js';
import { useLiveDisplay } from '../record/liveRegistry.js';
import { resolveZones, zoneMode } from './zones.js';
import { parseRgbColor, rgbCss, shadeColor } from '../shared/qtColor.js';
import { styleProp } from '../shared/styleProp.js';
import { noState, noStateAttr, labelStyle } from './widgetCommon.js';
import {
  scaleTicks,
  divisionTicks,
  minorTicks,
  stepCount,
  labelBox,
  cueInk,
  CueBox,
  svgSigned,
  labelStride,
  LABEL_FLOOR_PX,
  meterRound,
  QT_POINT_PX,
  QT_MID,
  QT_MIDLIGHT,
  QT_DARK,
  GAUGE_REFERENCE_FILL,
} from './gaugeParts.js';
import type { LabelBox } from './gaugeParts.js';

/** A meter's dial sweep in degrees (`sweepAngle`, 1 to 360), else 180. */
function meterSweep(props: WidgetProps): number {
  const s = props.sweepAngle;
  return typeof s === 'number' && s >= 1 && s <= 360 ? s : 180;
}

/** The colour `t` (0 to 1) of the way from `a` to `b`. */
function meterMix(a: string, b: string, t: number): string {
  const ra = parseRgbColor(a);
  const rb = parseRgbColor(b);
  if (ra === null || rb === null) {
    return t === 0
      ? a
      : `color-mix(in srgb, ${a} ${Number(((1 - t) * 100).toPrecision(6))}%, ${b})`;
  }
  const mix = (i: 0 | 1 | 2) => Math.round(ra[i] + (rb[i] - ra[i]) * t);
  return rgbCss([mix(0), mix(1), mix(2)]);
}

/** How many pieces each step of a blended zone arc is drawn in. */
const METER_BLEND_STEPS = 8;

const GAUGE_VALUE_FILL = 'rgba(255, 255, 255, 0.392)';

/** The colour ring of a gauge whose channel is lost: SINGLECOLOR white (egauge.cpp:262-263, 343-355). */
const GAUGE_LOST_RING = '#ffffff';

/** QwtDial's scale on caMeter: major ticks 6 px, spacing 3, pen 1, frame 1 (cameter.cpp:122-130). */
const DIAL_TICK = 6;

const DIAL_SPACING = 3;

const DIAL_PEN = 1;

const DIAL_FRAME = 1;

/**
 * caCircularGauge's radii in its 100-unit window (configure, cagauge.cpp:444-480):
 * the colour ring from `inner` to `outer` (the scale arc on `outer`) and the
 * labels centred on `label`. The external scale has its own; inside, the
 * reference marker takes three units off the ring.
 */
function gaugeRadii(
  scaled: boolean,
  outside: boolean,
  reference: boolean
): { inner: number; outer: number; label: number } {
  if (!scaled) return { inner: 40, outer: 49, label: 50 };
  if (outside) return { inner: 25, outer: 30, label: 46 };
  return reference ? { inner: 37, outer: 46, label: 32 } : { inner: 40, outer: 49, label: 35 };
}

/**
 * A meter's range (pv-meter `limitsFromPV`, as the tank's levelRange):
 * true, the channel's display limits when they span a range, else `min` and
 * `max`; false, `min` and `max`; absent, each stated end, an unstated one the
 * channel's limit when the limits span a range. An end neither stated nor
 * taken from the channel is the Screen IR's default, 0 or 100; a range that
 * is not one is 0 to 100.
 */
function meterRange(
  props: WidgetProps,
  pv: { lowerLimit?: number | null; upperLimit?: number | null }
): { min: number; max: number } {
  const lower = pv.lowerLimit;
  const upper = pv.upperLimit;
  const channel = typeof lower === 'number' && typeof upper === 'number' && lower < upper;
  const statedMin = typeof props.min === 'number' ? props.min : undefined;
  const statedMax = typeof props.max === 'number' ? props.max : undefined;
  let min: number;
  let max: number;
  if (props.limitsFromPV === true && channel) {
    [min, max] = [lower, upper];
  } else if (props.limitsFromPV === true || props.limitsFromPV === false) {
    [min, max] = [statedMin ?? 0, statedMax ?? 100];
  } else {
    min = statedMin ?? (channel ? lower : 0);
    max = statedMax ?? (channel ? upper : 100);
  }
  return min < max ? { min, max } : { min: 0, max: 100 };
}

/**
 * The largest font (px) at most `start`, stepping down by `step`, at which
 * `text` is no wider than `room`; never below `floor`.
 */
function fittedFont(
  text: string,
  start: number,
  step: number,
  room: number,
  floor: number
): number {
  let font = start;
  while (font - step >= floor && labelBox(text, font, 0, 0).w > room) font -= step;
  return Math.max(floor, font);
}

/**
 * PVMeter — a needle gauge (EDM activeMeterClass, caQtDM caMeter and
 * caCircularGauge). The dial's arc spans `sweepAngle` degrees centred on the
 * top (180 when absent), from `min` on the left to `max` on the right (else
 * the channel's display limits, else 0 to 100). Absent `scaleVisible` puts
 * five unlabelled ticks on it; true, round ticks labelled in the widget's
 * number format (or `scaleDivisions` equal steps, caQtDM's dials); false,
 * none. Labels that would overlap at the label size (`fontSize`) are drawn at
 * every k-th tick (labelStride), and the whole scale shrinks until no drawn
 * label leaves the widget's box, as caQtDM's dial shrinks its scale radius.
 * `zones` colours the scale by alarm zone (zones.ts): `bands` and `blend` as
 * a band inside the arc, `value` the arc in the colour of the value's zone.
 * `scaleMinorDivisions` splits each step between two ticks into that many
 * shorter minor ones, and `showReferenceMarker` marks `reference`.
 * `faceColor` fills the dial face (the swept sector, or the whole circle when
 * `faceFill` is `circle`), `backgroundColor` the surround, and the
 * value text is written as a text display writes it (displayText), or in
 * `gaugeFormat` when stated (gaugeDisplayText; the scale labels too), in
 * `valueColor`, else the foreground. `alarmSensitive` (also under the widget
 * name `alarmSensitiveContent`) fills the face with the severity colour, white
 * while disconnected, on a surround of that colour darkened 150%, as caMeter's
 * alarm colour theme does; the needle keeps its colour.
 *
 * Three dials:
 *
 * - `scalePlacement` stated is caCircularGauge (cagauge.cpp:444-732): a dial
 *   in a 100-unit square centred in the box, with the radii of gaugeRadii —
 *   `outside` the external scale, ticks pointing outward from a small ring,
 *   `inside` the ticks pointing inward from the outer one. The zones fill the
 *   ring between its inner and outer radius (white while the channel is lost,
 *   as the gauge's SINGLECOLOR not-connected mode); the face is the disc (or,
 *   with `faceFill` sweep, the sector) inside the ring; the needle is the
 *   gauge's grey two-sided diamond reaching the ring's outer radius; then the
 *   value in a translucent white box, then the scale arc, ticks, the
 *   translucent red reference triangle outside the ring, the labels and the
 *   `label` caption, in that order. Pen widths are one unit.
 * - `faceFill` circle without `scalePlacement` is caMeter's QwtDial: the face
 *   fills the dial circle (the box's smaller side), and the scale sits inside
 *   it as QwtRoundScaleDraw draws it (qwt_round_scale_draw.cpp drawLabel,
 *   extent): a ring whose ticks and labels point outward, its radius what
 *   leaves room for the widest label, so no label crosses the ring.
 * - Otherwise the dial is the plain one: the ring on the outer radius, ticks
 *   pointing inward and labels inside them.
 */
export function CarbonPVMeter({ layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  // The needle's gradients, one pair per gauge on the page.
  const needleId = `carbon-pv-meter-needle-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  // caCircularGauge's value text is shrunk by half points until it fits its
  // box (drawValue, cagauge.cpp:664-702). The layout reckons a sans face's
  // advances; here the text the page draws is measured in the face it is
  // drawn in, and shrunk further where that is wider (never below 8 px,
  // ND-64); still wider at 8 px, the box widens round it, centred.
  const valueRef = useRef<SVGTextElement>(null);
  useLayoutEffect(() => {
    const el = valueRef.current;
    if (el === null || typeof el.getComputedTextLength !== 'function') return;
    const box = el.previousElementSibling;
    const base = Number(el.dataset.font);
    const room = Number(el.dataset.room);
    const bx = Number(box?.getAttribute('data-x'));
    const bw = Number(box?.getAttribute('data-width'));
    el.setAttribute('font-size', String(base));
    box?.setAttribute('x', String(bx));
    box?.setAttribute('width', String(bw));
    const len = el.getComputedTextLength();
    if (!(len > room)) return;
    const font = Math.max(8, Math.floor(((base * room) / len) * 2) / 2);
    el.setAttribute('font-size', String(font));
    const fitted = el.getComputedTextLength();
    if (fitted > room) {
      const width = Math.ceil(fitted + (bw - room));
      box?.setAttribute('x', String(bx + (bw - width) / 2));
      box?.setAttribute('width', String(width));
    }
  });
  // Disconnected: no value, so no needle and no number.
  const nostate = noState(props.pvName, pv, isEditing);
  const { min, max } = meterRange(props, pv);
  const span = max - min;
  const fraction = (v: number) => Math.min(1, Math.max(0, (v - min) / span));
  const raw = typeof pv.value === 'number' ? pv.value : min;
  const sweep = meterSweep(props);
  const sweepRad = (sweep * Math.PI) / 180;
  // Fraction 0 sits at the left end of the arc, 1 at the right; the arc is
  // centred on the top, so 180° runs from 180° (left) to 0° (right).
  const startRad = Math.PI / 2 + sweepRad / 2;
  const angleOf = (f: number) => startRad - f * sweepRad;
  const w = layout.width;
  const h = layout.height;
  const gauge = props.scalePlacement === 'inside' || props.scalePlacement === 'outside';
  const outside = props.scalePlacement === 'outside';
  const dial = !gauge && props.faceFill === 'circle';
  const cx = w / 2;
  let cy: number;
  let r: number;
  if (gauge) {
    // The gauge's window is 100 units on the smaller side, centred; r is 49 of them.
    cy = h / 2;
    r = (Math.min(w, h) * 49) / 100;
  } else if (dial) {
    // QwtDial: the dial circle on the smaller side, inside its 1 px frame.
    cy = h / 2;
    r = Math.max(1, Math.min(w, h) / 2 - DIAL_FRAME);
  } else if (sweep <= 180) {
    cy = h * 0.72;
    r = Math.min(w / 2, cy) - 6;
  } else {
    // Past 180° the arc dips below the pivot by r·sin((sweep − 180)/2).
    const dip = Math.sin(((sweep - 180) / 2) * (Math.PI / 180));
    r = Math.max(1, Math.min(w / 2 - 6, (h - 12) / (1 + dip)));
    cy = 6 + r;
  }
  const at = (a: number, radius: number) =>
    [meterRound(cx + radius * Math.cos(a)), meterRound(cy - radius * Math.sin(a))] as const;

  // The scale: absent, five unlabelled ticks; true, labelled round ticks.
  const labelled = props.scaleVisible === true;
  // `scaleDivisions` ticks the range at that many equal steps (caQtDM's dials).
  const divisions = stepCount(props.scaleDivisions);
  // `scaleMinorDivisions` minor steps in each step between two ticks.
  const minorSteps = stepCount(props.scaleMinorDivisions);
  const tickFractions =
    props.scaleVisible === false
      ? []
      : labelled
        ? (divisions !== undefined ? divisionTicks(min, max, divisions) : scaleTicks(min, max)).map(
            (t) => ({ f: fraction(t), t })
          )
        : [0, 0.25, 0.5, 0.75, 1].map((f) => ({ f, t: undefined }));
  const labelTexts = labelled
    ? tickFractions.map(({ t }) => gaugeNumberText(t!, props, pv.precision))
    : [];
  const minorFractions =
    minorSteps === undefined
      ? []
      : minorTicks(
          tickFractions.map(({ f }) => f),
          minorSteps
        );
  const referenced = props.showReferenceMarker === true && typeof props.reference === 'number';
  const radii = gaugeRadii(props.scaleVisible !== false, outside, referenced);
  // caCircularGauge's value box (drawValue, cagauge.cpp:664-702): 32 x 10
  // units (40 x 14 without a scale) under the pivot, its text 7 pt (10 pt)
  // shrunk by half points until it fits. Where the 8 px floor (ND-64) still
  // leaves a text wider, the box widens round it, centred; the range's ends
  // set that width, so the box keeps its size while the value moves.
  const gaugeScaled = props.scaleVisible !== false;
  const gaugeValueBox = (unit: number, texts: readonly string[]) => {
    const [by, bw, bh, points] = gaugeScaled ? [7, 32, 10, 7] : [10, 40, 14, 10];
    let width = bw * unit;
    for (const text of texts) {
      const font = fittedFont(
        text,
        points * QT_POINT_PX * unit,
        0.5 * QT_POINT_PX * unit,
        (bw - 2) * unit,
        8
      );
      width = Math.max(width, labelBox(text, font, 0, 0).w + Math.max(2, 2 * unit));
    }
    return { x: cx - width / 2, y: cy + by * unit, width, height: bh * unit, points, bw };
  };
  const showsValue = ((props.showValue as boolean) ?? true) && gauge;
  const rangeTexts = showsValue
    ? [min, max]
        .map((v) => gaugeDisplayText({ ...pv, value: v }, props))
        .filter((t): t is string => typeof t === 'string')
    : [];
  /**
   * The scale for outer radius `radius`: the ring's radius, the label size,
   * the labels round the dial, every k-th where all of them would overlap
   * (labelStride), and whether every drawn label's glyphs lie inside the
   * widget's box.
   */
  const scaleAt = (radius: number) => {
    const unit = radius / 49;
    // caCircularGauge's inside scale keeps every label whole inside the ring.
    const ringInside = gauge && !outside;
    // caCircularGauge sets its label font itself, whatever the widget's font
    // (drawLabels, cagauge.cpp:643-646); other meters take `fontSize`.
    const startFont = gauge
      ? Math.max(8, (outside ? 5.5 : 5.4) * QT_POINT_PX * unit)
      : typeof props.fontSize === 'number' && props.fontSize > 0
        ? props.fontSize
        : Math.max(8, Math.min(11, radius * 0.15));
    // The value box, which the inside scale's labels keep clear of.
    const obstacles: LabelBox[] = [];
    if (ringInside && rangeTexts.length > 0) {
      const box = gaugeValueBox(unit, rangeTexts);
      obstacles.push({ x: cx, y: box.y + box.height / 2, w: box.width, h: box.height });
    }
    const layoutAt = (font: number, footEnds = false) => {
      const sized = labelled ? labelTexts.map((text) => labelBox(text, font, 0, 0)) : [];
      // A QwtDial's ring leaves room outside it for the ticks, the spacing and
      // the widest label (QwtRoundScaleDraw::extent), plus one (qwt_dial.cpp);
      // where labels raised to the 8 px floor would leave less, the ring keeps a
      // third of the dial so the needle still reads.
      const extent =
        Math.max(0, ...sized.map((b) => Math.max(b.w, b.h))) + DIAL_TICK + DIAL_PEN + DIAL_SPACING;
      const ring = gauge
        ? radii.outer * unit
        : dial
          ? Math.max(radius / 3, radius - Math.ceil(extent - 1e-9) - 1)
          : radius;
      // Inside the ring a label is centred on the label radius
      // (cagauge.cpp:647-661) where its glyphs fit inside the ring's inner
      // circle, else as far toward the pivot as they need.
      const clear = radii.inner * unit - 1;
      const meets = (b: LabelBox) =>
        obstacles.some(
          (o) => Math.abs(b.x - o.x) < (b.w + o.w) / 2 && Math.abs(b.y - o.y) < (b.h + o.h) / 2
        );
      const labels = sized.map((b, i) => {
        const a = angleOf(tickFractions[i]!.f);
        let x: number;
        let y: number;
        if (dial) {
          // drawLabel: the box's near edge clear of the ticks and the spacing.
          const near = ring + DIAL_SPACING + DIAL_TICK;
          x = meterRound(cx + (near + b.w / 2) * Math.cos(a));
          y = meterRound(cy - (near + b.h / 2) * Math.sin(a));
        } else if (ringInside) {
          const hw = (b.w - 0.1 * font) / 2;
          const hh = font / 2;
          const far = (d: number) =>
            Math.hypot(d * Math.abs(Math.cos(a)) + hw, d * Math.abs(Math.sin(a)) + hh);
          let d = radii.label * unit;
          while (d > 0 && far(d) > clear) d = Math.max(0, d - 0.5);
          [x, y] = at(a, d);
          // An end label with no whole place inside the ring stands under the
          // ring's end, in the gap at the foot of the dial where no ring is
          // drawn: its top a pixel below the band's lowest corner, centred
          // under the end. caQtDM clips it to its 26 x 20 unit rect
          // (cagauge.cpp:647-661); here the range's ends stay readable (ND-64).
          const end = i === 0 || i === sized.length - 1;
          if (
            end &&
            Math.sin(a) < -0.01 &&
            (footEnds || far(d) > clear || meets(labelBox(labelTexts[i]!, font, x, y)))
          ) {
            const outer = radii.outer * unit;
            // Clear of the reference marker too, 3 units past the ring.
            const reach = outer + (referenced ? 3 * unit : 0);
            x = Math.min(w - b.w / 2, Math.max(b.w / 2, cx + outer * Math.cos(a)));
            y = cy - reach * Math.sin(a) + 1 + 0.6 * font;
            return { f: tickFractions[i]!.f, x, y, text: labelTexts[i]!, foot: true };
          }
          // A label wider than the whole inner disc is left out, never cut.
          if (far(d) > clear) return { f: tickFractions[i]!.f, x, y, text: '' };
        } else {
          [x, y] = at(a, gauge ? radii.label * unit : radius - 7 - font * 0.8);
        }
        return { f: tickFractions[i]!.f, x, y, text: labelTexts[i]! };
      });
      // A label that would meet the value box is left out, as is one wider
      // than the disc; a left-out label is no box, so it blocks no other.
      const shown = labels.map((l) =>
        l.text === '' || meets(labelBox(l.text, font, l.x, l.y)) ? { ...l, text: '' } : l
      );
      const boxes = shown.map((l) =>
        l.text === '' ? { x: -1e6, y: -1e6, w: 0, h: 0 } : labelBox(l.text, font, l.x, l.y)
      );
      const left = shown.filter((l, i) => l.text !== labels[i]!.text || l.text === '').length;
      // Drawn neighbours keep a quarter em apart, so two never read as one (ND-64).
      const footed = labels.some((l) => 'foot' in l);
      return { labels: shown, boxes, every: labelStride(boxes, 0.15), ring, left, footed };
    };
    // Both ends of the range alike: where one stands under the ring's end,
    // so does the other, as caQtDM's two end labels lie symmetric at 240°
    // and -60° (cagauge.cpp:647-661), clear of the value box.
    const layoutBoth = (font: number) => {
      const laid = layoutAt(font);
      return laid.footed ? layoutAt(font, true) : laid;
    };
    // The inside scale's font steps down by half points until every label
    // fits (never below 8 px, ND-64), as caQtDM shrinks a label into its room.
    // Labels that are only strided keep caQtDM's 5.4 pt (cagauge.cpp:643-646).
    let font = startFont;
    let laid = layoutBoth(font);
    while (ringInside && laid.left > 0 && font - 0.5 * QT_POINT_PX >= 8) {
      font -= 0.5 * QT_POINT_PX;
      laid = layoutBoth(font);
    }
    // Where the stride inside the ring keeps only one end of the range, the
    // ends stand under the ring's ends instead, when both then stay drawn.
    const steps = labelTexts.length - 1;
    if (ringInside && labelled && steps > 0 && steps % laid.every !== 0) {
      const foot = layoutAt(font, true);
      const kept = (l: typeof foot) =>
        steps % l.every === 0 && l.labels[0]!.text !== '' && l.labels[steps]!.text !== '';
      if (kept(foot)) laid = foot;
    }
    const { labels, boxes, every, ring } = laid;
    // The glyphs: the box without the gap between labels, one em high.
    const inside = boxes.every((b, i) => {
      if (i % every !== 0 || b.w === 0) return true;
      const halfW = (b.w - 0.1 * font) / 2;
      return b.x - halfW >= 0 && b.x + halfW <= w && b.y - font / 2 >= 0 && b.y + font / 2 <= h;
    });
    const floor = dial ? ring <= 8 : gauge ? unit * radii.label <= font : radius <= 8 + font * 0.8;
    return { font, labels, every, inside, floor, ring };
  };
  // As caQtDM's dial shrinks its scale radius: the whole scale (arc, face,
  // zones, ticks, needle and labels) draws a pixel smaller at a time until no
  // drawn label leaves the box, down to where the labels reach the pivot.
  let fitted = scaleAt(r);
  while (!fitted.inside && !fitted.floor && r > 1) {
    r -= 1;
    fitted = scaleAt(r);
  }
  const { font: scaleFont, labels: scaleLabels, every: labelEvery, ring } = fitted;
  const unit = r / 49;
  // A gauge draws with a one-unit pen (QPen(Qt::black) in its window).
  const pen = gauge ? Math.max(1, meterRound(unit)) : 1;
  // Each tick from its inner radius to its outer one: inward from the ring,
  // or outward from a gauge's external ring or a QwtDial's.
  const tickSpan = (length: number): [number, number] =>
    (gauge && outside) || dial ? [ring, ring + length] : [ring - length, ring];
  const majorTick = tickSpan(gauge ? 8 * unit : dial ? DIAL_TICK : 5);
  const minorTick = tickSpan(gauge ? 4 * unit : dial ? DIAL_TICK / 2 : 3);
  /**
   * The arc commands at `radius` from fraction `f0` to `f1`, clockwise on
   * screen, drawn on from a point at `f0`.
   */
  const arcTo = (f0: number, f1: number, radius: number) => {
    if ((f1 - f0) * sweep >= 360) {
      const a0 = angleOf(f0);
      const [x0, y0] = at(a0, radius);
      const [xm, ym] = at(a0 - Math.PI, radius);
      return `A ${radius} ${radius} 0 0 1 ${xm} ${ym} A ${radius} ${radius} 0 0 1 ${x0} ${y0}`;
    }
    const [x1, y1] = at(angleOf(f1), radius);
    const large = (f1 - f0) * sweep > 180 ? 1 : 0;
    return `A ${radius} ${radius} 0 ${large} 1 ${x1} ${y1}`;
  };
  /** The arc at `radius` from fraction `f0` to `f1`, clockwise on screen. */
  const arcPath = (f0: number, f1: number, radius: number) =>
    `M ${at(angleOf(f0), radius).join(' ')} ${arcTo(f0, f1, radius)}`;
  /** The whole circle at `radius` round the pivot. */
  const circlePath = (radius: number) =>
    `M ${meterRound(cx - radius)} ${meterRound(cy)} A ${radius} ${radius} 0 1 1 ${meterRound(cx + radius)} ${meterRound(cy)} A ${radius} ${radius} 0 1 1 ${meterRound(cx - radius)} ${meterRound(cy)} Z`;
  const angle = angleOf(fraction(raw));
  const needleLength = dial ? ring : r * 0.9;
  const nx = cx + needleLength * Math.cos(angle);
  const ny = cy - needleLength * Math.sin(angle);
  const showValue = (props.showValue as boolean) ?? true;
  useLiveDisplay(props.pvName, showValue && pv.connected ? gaugeDisplayText(pv, props) : undefined);
  const label = props.label as string | undefined;
  // A converted meter carries Phoebus's colours: scale and text in the
  // foreground, its own needle and knob, on its background.
  const fg = styleProp(props.foregroundColor);
  const scale = fg ?? 'var(--cds-border-subtle, #8d8d8d)';
  const needle = styleProp(props.needleColor);
  const knob = styleProp(props.knobColor) ?? 'var(--cds-text-primary, #161616)';
  const profile = useRenderProfile();
  const alarmBorder = alarmBorderStyle(
    pv.severity,
    (props.alarmSensitiveBorder as boolean) ?? profile.alarmBorderDefault,
    profile.alarmPalette
  );

  // The face and the surround: their own colours, or caMeter's alarm theme.
  const alarmSensitive = props.alarmSensitive === true || props.alarmSensitiveContent === true;
  let faceColorFill = styleProp(props.faceColor);
  let background = styleProp(props.backgroundColor);
  if (alarmSensitive && !isEditing && Boolean(props.pvName)) {
    faceColorFill = pv.connected ? alarmFillColor(pv.severity, profile.alarmPalette) : '#ffffff';
    background = shadeColor(faceColorFill, false, 150);
  } else if (
    props.disconnectedLook === 'white' &&
    !gauge &&
    !isEditing &&
    Boolean(props.pvName) &&
    !pv.connected
  ) {
    // A lost caMeter is white in every colour mode, Static too: NOTCONNECTED
    // is AL_WHITE with no Static exception (cameter.cpp:385-387), set on every
    // lost meter (caqtdm_lib.cpp:5885-5887), the surround that white darkened
    // 150% (colorTheme, cameter.cpp:316).
    faceColorFill = '#ffffff';
    background = shadeColor(faceColorFill, false, 150);
  }
  // The face: inside a gauge's colour ring (cagauge.cpp:537-542), the whole
  // dial circle of a QwtDial, or the circle inside the plain dial's arc with
  // `faceFill: 'circle'`; else the sector the arc sweeps.
  const faceRadius = gauge ? radii.inner * unit : r;
  const facePath =
    faceColorFill === undefined
      ? undefined
      : props.faceFill === 'circle'
        ? circlePath(faceRadius)
        : sweep >= 360
          ? arcPath(0, 1, faceRadius)
          : `M ${meterRound(cx)} ${meterRound(cy)} L ${at(angleOf(0), faceRadius).join(' ')} ${arcTo(0, 1, faceRadius)} Z`;

  // The zones: bands inside the arc, or the arc in the value's zone colour; a
  // gauge's fill its ring from the inner to the outer radius.
  const zones =
    zoneMode(props) === 'none'
      ? undefined
      : resolveZones(props, { min, max }, pv.alarmLimits, profile.alarmPalette);
  const zoneRadius = gauge ? ((radii.inner + radii.outer) / 2) * unit : ring - 3;
  const zoneWidth = gauge ? (radii.outer - radii.inner) * unit : 5;
  const value = pv.connected && typeof pv.value === 'number' ? pv.value : undefined;
  // Each zone piece runs on 0.6 px into the next, which paints over it, so the
  // face never shows through between two antialiased ends: caQtDM paints the
  // ring as one conical gradient (cagauge.cpp:425-480).
  const seam = 0.6 / Math.max(1, zoneRadius * sweepRad);
  const onTo = (f: number) => (f >= 1 ? 1 : Math.min(1, f + seam));
  const zoneBands: { d: string; color: string }[] = [];
  if (gauge && zones !== undefined && (nostate || zones.mode === 'value')) {
    const color = nostate ? GAUGE_LOST_RING : zones.colorFor(value);
    if (color !== undefined) zoneBands.push({ d: arcPath(0, 1, zoneRadius), color });
  } else if (zones?.mode === 'bands') {
    for (const s of zones.segments) {
      const f0 = fraction(s.from);
      const f1 = fraction(s.to);
      if (f1 > f0) zoneBands.push({ d: arcPath(f0, onTo(f1), zoneRadius), color: s.color });
    }
  } else if (zones?.mode === 'blend') {
    const stops = zones.gradientStops;
    for (let i = 0; i + 1 < stops.length; i++) {
      const a = stops[i]!;
      const b = stops[i + 1]!;
      const f0 = fraction(a.at);
      const f1 = fraction(b.at);
      if (!(f1 > f0)) continue;
      for (let k = 0; k < METER_BLEND_STEPS; k++) {
        zoneBands.push({
          d: arcPath(
            f0 + ((f1 - f0) * k) / METER_BLEND_STEPS,
            onTo(f0 + ((f1 - f0) * (k + 1)) / METER_BLEND_STEPS),
            zoneRadius
          ),
          color: meterMix(a.color, b.color, k / METER_BLEND_STEPS),
        });
      }
    }
  }
  const arcStroke =
    (!gauge && zones?.mode === 'value' ? zones.colorFor(value) : undefined) ?? scale;

  const textColor = styleProp(props.valueColor) ?? fg;
  const referenceAngle = referenced ? angleOf(fraction(props.reference as number)) : undefined;

  // The gauge's needle (drawNeedle, cagauge.cpp:545-582): two triangles from
  // the tip on the ring's outer radius to a point two units behind the pivot,
  // two units to either side, each shaded from the pivot, in a black outline.
  const gaugeNeedle = (() => {
    if (!gauge || nostate) return null;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const pt = (dx: number, dy: number) => `${meterRound(cx + dx)} ${meterRound(cy + dy)}`;
    const long = pt(ring * c, -ring * s);
    const short = pt(-2 * unit * c, 2 * unit * s);
    const side1 = [-2 * unit * s, -2 * unit * c] as const;
    const one = pt(side1[0], side1[1]);
    const two = pt(-side1[0], -side1[1]);
    const focus = (dx: number, dy: number) => ({
      cx: meterRound(cx),
      cy: meterRound(cy),
      r: meterRound(ring),
      fx: meterRound(cx + dx / 2),
      fy: meterRound(cy + dy / 2),
    });
    return (
      <g className="carbon-pv-meter__needle">
        <defs>
          <radialGradient
            id={`${needleId}-1`}
            gradientUnits="userSpaceOnUse"
            {...focus(side1[0], side1[1])}
          >
            <stop offset="0" stopColor={QT_MID} />
            <stop offset="1" stopColor={QT_DARK} />
          </radialGradient>
          <radialGradient
            id={`${needleId}-2`}
            gradientUnits="userSpaceOnUse"
            {...focus(-side1[0], -side1[1])}
          >
            <stop offset="0" stopColor={QT_MIDLIGHT} />
            <stop offset="1" stopColor={QT_DARK} />
          </radialGradient>
        </defs>
        <path d={`M ${long} L ${one} L ${short} Z`} fill={`url(#${needleId}-1)`} />
        <path d={`M ${long} L ${two} L ${short} Z`} fill={`url(#${needleId}-2)`} />
        <path
          className="carbon-pv-meter__needle-outline"
          d={`M ${long} L ${one} L ${short} L ${two} Z`}
          fill="none"
          stroke="#000000"
          strokeWidth={pen}
          strokeLinejoin="round"
        />
        <circle cx={cx} cy={cy} r={meterRound(unit / 2)} fill={QT_DARK} stroke="#000000" />
      </g>
    );
  })();

  // The gauge's value (drawValue, cagauge.cpp:664-732): in a translucent white
  // box under the pivot, 7 pt (10 without a scale) shrunk by half points until
  // it fits; the caption at 8 pt below it.
  const captionFont =
    !gauge || label === undefined || label === ''
      ? 0
      : fittedFont(label, 8 * QT_POINT_PX * unit, 0.5 * QT_POINT_PX * unit, 38 * unit, 8);
  const gaugeText = (() => {
    if (!gauge) return null;
    const text = showValue && !nostate && pv.connected ? gaugeDisplayText(pv, props) : undefined;
    const box = gaugeValueBox(unit, text === undefined ? rangeTexts : [...rangeTexts, text]);
    const valueFont =
      text === undefined
        ? 0
        : fittedFont(
            text,
            box.points * QT_POINT_PX * unit,
            0.5 * QT_POINT_PX * unit,
            (box.bw - 2) * unit,
            8
          );
    return (
      <>
        {text !== undefined && (
          <>
            <rect
              className="carbon-pv-meter__value-box"
              x={meterRound(box.x)}
              y={meterRound(box.y)}
              width={meterRound(box.width)}
              height={meterRound(box.height)}
              data-x={meterRound(box.x)}
              data-width={meterRound(box.width)}
              fill={GAUGE_VALUE_FILL}
              stroke="#000000"
              strokeWidth={pen}
            />
            <text
              ref={valueRef}
              className="carbon-pv-meter__value"
              x={meterRound(cx)}
              y={meterRound(box.y + box.height / 2)}
              fill={textColor ?? '#000000'}
              fontSize={meterRound(valueFont)}
              data-font={meterRound(valueFont)}
              data-room={meterRound(box.width - Math.max(2, 2 * unit))}
              textAnchor="middle"
              dominantBaseline="central"
              style={labelStyle(props)}
            >
              {svgSigned(text, textColor ?? '#000000', valueFont)}
            </text>
          </>
        )}
        {captionFont > 0 && (
          <text
            className="carbon-pv-meter__caption"
            x={meterRound(cx)}
            y={meterRound(cy + 40 * unit)}
            fill={textColor ?? '#000000'}
            fontSize={meterRound(captionFont)}
            textAnchor="middle"
            dominantBaseline="central"
            style={labelStyle(props)}
          >
            {label}
          </text>
        )}
      </>
    );
  })();

  // The reference: a gauge's translucent red triangle from the ring's outer
  // radius three units out, 5° wide (cagauge.cpp:620-636); else a heavy tick.
  const reference =
    referenceAngle === undefined ? null : gauge ? (
      <path
        className="carbon-pv-meter__reference"
        d={`M ${at(referenceAngle, ring).join(' ')} L ${at(referenceAngle + (2.5 * Math.PI) / 180, ring + 3 * unit).join(' ')} L ${at(referenceAngle - (2.5 * Math.PI) / 180, ring + 3 * unit).join(' ')} Z`}
        fill={GAUGE_REFERENCE_FILL}
        stroke="#000000"
        strokeWidth={pen}
      />
    ) : (
      <line
        className="carbon-pv-meter__reference"
        x1={at(referenceAngle, ring - 8)[0]}
        y1={at(referenceAngle, ring - 8)[1]}
        x2={at(referenceAngle, ring)[0]}
        y2={at(referenceAngle, ring)[1]}
        stroke={scale}
        strokeWidth={3}
      />
    );

  // `valuePlacement: 'dial'` is caMeter's value: bottom-aligned and centred in
  // the rect (0.2 w, 0.85 h, 0.6 w, 0.1 h), its font shrunk from 80 pt by 5 %
  // steps until the text fits the rect (drawScaleContents,
  // cameter.cpp:168-203). Never below 8 px (ND-64): there the rect widens to
  // the box where the text is wider, and the line rises from the rect's foot
  // where it is taller, so the text stays whole and inside the box.
  let dialValue: CSSProperties | undefined;
  if (props.valuePlacement === 'dial') {
    const text = showValue && !nostate ? (pv.connected ? gaugeDisplayText(pv, props) : '---') : '';
    const per = labelBox(text, 1, 0, 0).w;
    let font = 80 * QT_POINT_PX;
    while (font > 3 && (per * font > 0.6 * w || 1.15 * font > 0.1 * h)) font *= 0.95;
    font = Math.max(LABEL_FLOOR_PX, font);
    const width = Math.min(w, Math.max(0.6 * w, per * font));
    const size = meterRound(font);
    dialValue = {
      left: (w - width) / 2,
      width,
      // The line box (1.15 em) ends on the rect's foot at 0.95 h.
      top: 0.95 * h - 1.15 * size,
      fontSize: size,
      lineHeight: 1.15,
      whiteSpace: 'nowrap',
    };
  }

  // A gauge's labels inside its ring are drawn after the needle
  // (cagauge.cpp:492-509), and the needle passes through the label of the
  // value it points at: a halo in the face's colour keeps the label's glyphs
  // whole over it (where caQtDM's black text runs into the needle's black
  // outline, and the start label is lost at the range's low end; ND-112).
  const haloColor = gauge && !outside ? (faceColorFill ?? background) : undefined;
  const labelHalo =
    haloColor === undefined
      ? {}
      : {
          stroke: haloColor,
          strokeWidth: 2,
          strokeLinejoin: 'round' as const,
          paintOrder: 'stroke',
        };

  // The cue box (CueBox): one clear pixel round everything the meter draws.
  // A surround or an alarm border fills the box.
  const ink = cueInk();
  const meterFilled = background !== undefined || alarmBorder.borderWidth !== undefined;
  if (meterFilled) {
    ink.shape(2, 2, w - 2, h - 2);
  } else {
    // The dial: arcs, ticks, zones and a gauge's reference round the pivot;
    // the needle and the pivot inside them.
    const reach =
      Math.max(
        ring,
        majorTick[1],
        minorTick[1],
        zoneBands.length > 0 ? zoneRadius + zoneWidth / 2 : 0,
        referenceAngle !== undefined && gauge ? ring + 3 * unit : 0
      ) + pen;
    ink.shape(cx - 4, cy - 4, cx + 4, cy + 4);
    for (let k = 0; k <= 120; k++) {
      const [x, y] = at(angleOf(k / 120), reach);
      ink.shape(x, y, x, y);
    }
    if (facePath !== undefined && (props.faceFill === 'circle' || sweep >= 360))
      ink.shape(cx - faceRadius, cy - faceRadius, cx + faceRadius, cy + faceRadius);
    scaleLabels.forEach(({ x, y, text }, i) => {
      if (i % labelEvery !== 0 || text === '') return;
      const b = labelBox(text, scaleFont, x, y);
      ink.text(x - b.w / 2, y - b.h / 2, x + b.w / 2, y + b.h / 2);
    });
    if (gauge && showsValue) {
      const box = gaugeValueBox(unit, rangeTexts);
      ink.shape(box.x - pen, box.y - pen, box.x + box.width + pen, box.y + box.height + pen);
    }
    if (gauge && label !== undefined && label !== '') {
      const b = labelBox(label, captionFont, cx, cy + 40 * unit);
      ink.text(cx - b.w / 2, b.y - b.h / 2, cx + b.w / 2, b.y + b.h / 2);
    }
    if (!gauge) {
      // The value and the caption: caMeter's value rect, or under the dial.
      const valueLine =
        showValue && !nostate ? (pv.connected ? (gaugeDisplayText(pv, props) ?? '') : '---') : '';
      const lines = [valueLine, label ?? ''].filter((t) => t !== '');
      if (dialValue !== undefined) {
        const left = Number(dialValue.left);
        const top = Number(dialValue.top);
        const size = Number(dialValue.fontSize);
        ink.shape(left, top, left + Number(dialValue.width), top + 1.15 * size * lines.length);
      } else if (lines.length > 0) {
        const fs = Math.max(9, Math.min(12, h * 0.14));
        const wide = Math.min(w, Math.max(...lines.map((t) => labelBox(t, fs, 0, 0).w)));
        ink.shape(cx - wide / 2, h - lines.length * 1.1 * fs, cx + wide / 2, h);
      }
    }
  }

  return (
    <div
      {...noStateAttr(nostate)}
      style={{
        width: w,
        height: h,
        position: 'relative',
        ...(background !== undefined ? { backgroundColor: background } : {}),
        ...alarmBorder,
      }}
    >
      <CueBox {...ink.cue()} glyphs="text" />
      <svg width={w} height={h} aria-label={label ?? 'meter'}>
        {facePath !== undefined && (
          <path className="carbon-pv-meter__face" d={facePath} fill={faceColorFill} stroke="none" />
        )}
        {zoneBands.map((z, i) => (
          <path
            key={i}
            className="carbon-pv-meter__zone"
            d={z.d}
            fill="none"
            stroke={z.color}
            strokeWidth={meterRound(zoneWidth)}
          />
        ))}
        {/* A gauge draws its needle and value under the scale (paintEvent, cagauge.cpp:492-510). */}
        {gaugeNeedle}
        {gaugeText}
        <path
          className="carbon-pv-meter__arc"
          d={arcPath(0, 1, ring)}
          fill="none"
          stroke={arcStroke}
          strokeWidth={gauge ? pen : dial ? DIAL_PEN : 2}
        />
        {tickFractions.map(({ f }) => {
          const a = angleOf(f);
          const [x1, y1] = at(a, majorTick[0]);
          const [x2, y2] = at(a, majorTick[1]);
          return (
            <line
              key={`${f}`}
              className="carbon-pv-meter__tick"
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={scale}
              strokeWidth={pen}
            />
          );
        })}
        {minorFractions.map((f) => {
          const a = angleOf(f);
          const [x1, y1] = at(a, minorTick[0]);
          const [x2, y2] = at(a, minorTick[1]);
          return (
            <line
              key={`minor-${f}`}
              className="carbon-pv-meter__minor-tick"
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={scale}
              strokeWidth={pen}
            />
          );
        })}
        {reference}
        {scaleLabels.map(({ f, x, y, text }, i) =>
          i % labelEvery !== 0 || text === '' ? null : (
            <text
              key={`label-${f}`}
              className="carbon-pv-meter__label"
              x={x}
              y={y}
              fill={scale}
              fontSize={scaleFont}
              textAnchor="middle"
              dominantBaseline="middle"
              {...labelHalo}
            >
              {svgSigned(text, scale, scaleFont)}
            </text>
          )
        )}
        {!gauge && !nostate && (
          <line
            className="carbon-pv-meter__needle"
            x1={cx}
            y1={cy}
            x2={nx}
            y2={ny}
            stroke={pv.connected ? (needle ?? 'var(--cds-support-success, #24a148)') : '#8d8d8d'}
            strokeWidth={2}
          />
        )}
        {!gauge && <circle cx={cx} cy={cy} r={3} fill={knob} />}
      </svg>
      {!gauge && (
        <div
          style={{
            position: 'absolute',
            ...(dialValue === undefined ? { bottom: 0, width: '100%' } : {}),
            textAlign: 'center',
            fontSize: Math.max(9, Math.min(12, h * 0.14)),
            lineHeight: 1.1,
            ...labelStyle(props),
            ...(textColor !== undefined ? { color: textColor } : {}),
            ...(dialValue ?? {}),
          }}
        >
          {showValue && !nostate && (
            <span className="carbon-pv-meter__value">
              {pv.connected ? gaugeDisplayText(pv, props) : '---'}
            </span>
          )}
          {label && <div>{label}</div>}
        </div>
      )}
    </div>
  );
}
