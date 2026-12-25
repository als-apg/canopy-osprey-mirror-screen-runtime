// The slider: Carbon's, and caSlider's Qwt face, scale and value.

import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import { Slider } from '@carbon/react';
import { usePV } from '@slaclab/canopy-react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WidgetProps } from '../types.js';
import { useGatedWrite } from '../writeGate/useGatedWrite.js';
import { channelKind } from './numericEntry.js';
import {
  disabledReason,
  hostInertReason,
  ownInertReason,
  useInert,
  useSelfDisabled,
} from '../writeGate/inert.js';
import { useLiveDisplay } from '../record/liveRegistry.js';
import {
  carbonSliderReaches,
  onStepGrid,
  sendsWithin,
  stepsLeadTo,
  useRestoreOffer,
} from '../record/restoreOffer.js';
import { gaugeNumberText } from './pvText.js';
import { styleProp } from '../shared/styleProp.js';
import { noState, noStateAttr, useNumberRefusal, writerOptions } from './widgetCommon.js';
import {
  sliderScaleLabel,
  labelBox,
  CueBox,
  LABEL_FLOOR_PX,
  thermoTicks,
  QT_POINT_PX,
  QT_MID,
  QT_DARK,
} from './gaugeParts.js';

/**
 * A slider's authored colours: `backgroundColor` fills its box, and
 * `foregroundColor` its text and track (Phoebus scaled slider). Neither
 * set: {} (Carbon's own look, unchanged).
 */
function sliderColorStyle(props: WidgetProps): CSSProperties {
  const style: Record<string, string> = {};
  const fg = styleProp(props.foregroundColor);
  const bg = styleProp(props.backgroundColor);
  if (bg !== undefined) style.backgroundColor = bg;
  if (fg !== undefined) {
    style.color = fg;
    style['--cds-text-primary'] = fg;
    style['--cds-border-strong'] = fg;
  }
  return style as CSSProperties;
}

/**
 * One end of a slider taken from the source it names: a `channel` end is the
 * channel's display limit when the channel states a range (its limits differ),
 * else the stated value; a `stated` end is the stated value. Undefined when
 * the source is absent or unknown, or the end it picks is not a number.
 */
function sliderEnd(
  source: unknown,
  stated: unknown,
  limit: number | undefined,
  pv: { lowerLimit?: number; upperLimit?: number }
): number | undefined {
  const finite = (v: unknown): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) ? v : undefined;
  if (source === 'stated') return finite(stated);
  if (source !== 'channel') return undefined;
  const { lowerLimit, upperLimit } = pv;
  const ranged =
    finite(lowerLimit) !== undefined &&
    finite(upperLimit) !== undefined &&
    lowerLimit !== upperLimit;
  return ranged ? finite(limit) : finite(stated);
}

/**
 * The range a slider spans. When both `minSource` and `maxSource` are given,
 * each end comes from its source (see `sliderEnd`) and they make the range if
 * both resolve and min < max. Otherwise: the authored `minValue`/`maxValue`
 * when they make one, else the channel's limits when they do, else 0 to 100.
 * A channel that states no range reports 0 to 0, which spans nothing.
 */
function sliderRange(
  props: WidgetProps,
  pv: { lowerLimit?: number; upperLimit?: number }
): { min: number; max: number } {
  const low = sliderEnd(props.minSource, props.minValue, pv.lowerLimit, pv);
  const high = sliderEnd(props.maxSource, props.maxValue, pv.upperLimit, pv);
  if (low !== undefined && high !== undefined && low < high) {
    return { min: low, max: high };
  }
  const lower = typeof props.minValue === 'number' ? props.minValue : pv.lowerLimit;
  const upper = typeof props.maxValue === 'number' ? props.maxValue : pv.upperLimit;
  if (typeof lower === 'number' && typeof upper === 'number' && lower < upper) {
    return { min: lower, max: upper };
  }
  const { lowerLimit, upperLimit } = pv;
  if (typeof lowerLimit === 'number' && typeof upperLimit === 'number' && lowerLimit < upperLimit) {
    return { min: lowerLimit, max: upperLimit };
  }
  return { min: 0, max: 100 };
}

/** Half the handle's length along the slider, in px: a press within it is on the handle. */
const SLIDER_HANDLE_HALF = 7;

/** The trough press repeat: every 200 ms, the first 200 ms after the press. */
const TROUGH_REPEAT_MS = 200;

interface SteppingSliderProps {
  id: string;
  pv: ReturnType<typeof usePV>;
  min: number;
  max: number;
  increment: number;
  vertical: boolean;
  gated: ReturnType<typeof useGatedWrite>;
  inert: boolean;
  isEditing: boolean;
  color: string | undefined;
  /** caQtDM's QwtSlider look (runtime look `sliderLook: 'qwt'`). */
  qwt: boolean;
  /** The handle's face in the qwt look: the slider's background (Qt's Button). */
  button: string | undefined;
  /** The qwt trough's reach past the slider's ends, px (a scaled slider; QwtSliderFace). */
  overhang?: { low: number; high: number };
}

/**
 * The slider with `increment` set: caSlider's stepping. No jump to the
 * pointer and no step grid. Arrow keys step the shown value and write at
 * key-up; a trough press steps the base — the last readback, moved by each
 * trough or wheel step since — toward the pointer, repeating while held; the
 * wheel steps the base; trough and wheel clamp to the gate's control limits and
 * write nothing where they are not known; dragging the handle writes the value
 * under the pointer at release. Every gesture reads inert and the channel kind
 * (scalar only) at the gesture itself.
 */
function SteppingSlider({
  id,
  pv,
  min,
  max,
  increment,
  vertical,
  gated,
  inert,
  isEditing,
  color,
  qwt,
  button,
  overhang,
}: SteppingSliderProps) {
  const readback = pv.connected && typeof pv.value === 'number' ? pv.value : undefined;
  const shown = readback === undefined ? undefined : Math.min(max, Math.max(min, readback));
  const timestamp = (pv as { timestamp?: unknown }).timestamp;

  // A key or drag value not yet written; null while the slider shows the PV.
  const [draft, setDraftState] = useState<number | null>(null);
  const draftRef = useRef<number | null>(null);
  const setDraft = (v: number | null) => {
    draftRef.current = v;
    setDraftState(v);
  };

  // The slider's last key or drag put not yet answered; null when none is
  // out. Until its answer a step is measured against it, not the readback
  // it replaces: Right then Left before the answer puts both steps, never
  // leaving the channel at the first under a slider that shows the second
  // (one put per key press). caSlider steps its own value, the last
  // step until a monitor replaces it (caslider.cpp:423-470).
  const outRef = useRef<number | null>(null);

  // The trough's and the wheel's base: the last readback, moved by each trough or wheel step.
  const baseRef = useRef<number | undefined>(readback);
  useEffect(() => {
    baseRef.current = readback;
  }, [readback, timestamp]);

  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const release = useRef<(() => void) | null>(null);
  useEffect(() => () => release.current?.(), []);

  // What every gesture reads at the moment it happens.
  const live = useRef({
    inert,
    isEditing,
    kind: channelKind(pv),
    shown,
    min,
    max,
    increment,
    gated,
  });
  useLayoutEffect(() => {
    live.current = { inert, isEditing, kind: channelKind(pv), shown, min, max, increment, gated };
  });
  const writable = () => {
    const l = live.current;
    return !l.isEditing && !l.inert && l.kind === 'scalar';
  };

  /** One step from the base in `dir`, clamped; null when nothing is written. */
  const troughValue = (dir: 1 | -1): number | null => {
    const l = live.current;
    const from = baseRef.current;
    if (!writable() || from === undefined) return null;
    const cl = l.gated.controlLimits();
    if (!cl || !Number.isFinite(cl.low) || !Number.isFinite(cl.high) || !(cl.low < cl.high)) {
      return null;
    }
    const v = from + dir * l.increment;
    if (v > cl.high) return cl.high;
    if (v < cl.low) return cl.low;
    if (from >= l.min && from <= l.max) return Math.min(l.max, Math.max(l.min, v));
    return v;
  };

  const troughStep = (dir: 1 | -1) => {
    const v = troughValue(dir);
    if (v === null) return;
    baseRef.current = v;
    void live.current.gated.write(v);
  };

  const writeDraft = () => {
    const v = draftRef.current;
    if (v === null) return;
    if (!writable() || v === (outRef.current ?? live.current.shown)) {
      setDraft(null);
      return;
    }
    outRef.current = v;
    void live.current.gated.write(v).then(() => {
      if (outRef.current === v) outRef.current = null;
      if (draftRef.current === v) setDraft(null);
    });
  };

  /** Where a pointer is along the slider: inside the rectangle, and its value. */
  const pointAt = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    const inside =
      e.clientX >= r.left &&
      e.clientX <= r.left + r.width &&
      e.clientY >= r.top &&
      e.clientY <= r.top + r.height;
    const length = vertical ? r.height : r.width;
    const along = vertical ? r.top + r.height - e.clientY : e.clientX - r.left;
    const f = length > 0 ? Math.min(1, Math.max(0, along / length)) : 0;
    return { inside, along, length, value: min + f * (max - min) };
  };

  const fraction = (v: number) =>
    max > min ? Math.min(1, Math.max(0, (v - min) / (max - min))) : 0;

  const onMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    box.current?.focus();
    if (isEditing || shown === undefined) return;
    const p = pointAt(e);
    if (!p.inside) return;
    const handle = fraction(draftRef.current ?? shown) * p.length;
    if (Math.abs(p.along - handle) <= SLIDER_HANDLE_HALF) {
      // Drag the handle; the value under the pointer at release.
      if (!writable()) return;
      dragging.current = true;
      const move = (m: MouseEvent) => {
        if (writable()) setDraft(pointAt(m).value);
      };
      const up = () => {
        release.current?.();
        writeDraft();
      };
      release.current = () => {
        dragging.current = false;
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        release.current = null;
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
      return;
    }
    // A trough step toward the pointer, repeated while held —
    // one step per press while a write would ask.
    const dir: 1 | -1 = p.along > handle ? 1 : -1;
    const once = gated.willAsk();
    troughStep(dir);
    if (once) return;
    const timer = setInterval(() => {
      if (live.current.gated.willAsk()) {
        release.current?.();
        return;
      }
      troughStep(dir);
    }, TROUGH_REPEAT_MS);
    const up = () => release.current?.();
    release.current = () => {
      clearInterval(timer);
      window.removeEventListener('mouseup', up);
      release.current = null;
    };
    window.addEventListener('mouseup', up);
  };

  const keyDirection = (key: string): 1 | -1 | 0 =>
    key === (vertical ? 'ArrowUp' : 'ArrowRight')
      ? 1
      : key === (vertical ? 'ArrowDown' : 'ArrowLeft')
        ? -1
        : 0;

  // Arrow keys along the slider, with keyboard focus, step the shown
  // value (Ctrl/Cmd ten steps); the accumulated value is written at key-up.
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const dir = keyDirection(e.key);
    if (dir === 0) return;
    e.preventDefault();
    if (document.activeElement !== box.current || shown === undefined || !writable()) return;
    const times = e.ctrlKey || e.metaKey ? 10 : 1;
    const next = Math.min(
      max,
      Math.max(min, (draftRef.current ?? shown) + dir * times * increment)
    );
    setDraft(next === (outRef.current ?? shown) ? null : next);
  };
  const onKeyUp = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (keyDirection(e.key) === 0) return;
    if (document.activeElement !== box.current) {
      setDraft(null);
      return;
    }
    writeDraft();
  };

  // The wheel steps the base, no focus needed. A native listener, so
  // the page does not scroll under a stepping slider.
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  useLayoutEffect(() => {
    wheel.current = (e: WheelEvent) => {
      if (live.current.isEditing) return;
      e.preventDefault();
      if (e.deltaY === 0) return;
      troughStep(e.deltaY < 0 ? 1 : -1);
    };
  });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const on = (e: WheelEvent) => wheel.current(e);
    el.addEventListener('wheel', on, { passive: false });
    return () => el.removeEventListener('wheel', on);
  }, []);

  const at = draft ?? shown;
  const pos = `${fraction(at ?? min) * 100}%`;
  const track = 'var(--cds-border-subtle, #8d8d8d)';
  const fill = color ?? 'var(--cds-layer-selected-inverse, #161616)';
  /** A 2 px line centred across the slider, spanning `extent` along it. */
  const bar = (backgroundColor: string, extent: CSSProperties): CSSProperties => ({
    position: 'absolute',
    ...(vertical
      ? { left: '50%', width: 2, transform: 'translateX(-50%)' }
      : { top: '50%', height: 2, transform: 'translateY(-50%)' }),
    ...extent,
    backgroundColor,
  });
  return (
    <div
      ref={box}
      id={`pv-slider-${id}`}
      role="slider"
      className="carbon-pv-slider__stepping"
      tabIndex={-1}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={at}
      aria-readonly={inert || undefined}
      onMouseDown={onMouseDown}
      onMouseLeave={() => {
        if (document.activeElement === box.current) box.current?.blur();
      }}
      onBlur={() => {
        if (!dragging.current) setDraft(null);
      }}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      style={{ position: 'relative', width: '100%', height: '100%', touchAction: 'none' }}
    >
      {qwt ? (
        // A read-only slider still draws its handle at the value: caQtDM
        // draws it and only refuses the gesture (caslider.cpp:647-649;
        // handle caslider.cpp:726, 756). The gestures stay inert (writable()).
        <QwtSliderFace
          vertical={vertical}
          at={at === undefined ? undefined : fraction(at)}
          button={button}
          overhang={overhang}
        />
      ) : (
        <>
          <div style={bar(track, vertical ? { top: 0, bottom: 0 } : { left: 0, right: 0 })} />
          <div style={bar(fill, vertical ? { bottom: 0, height: pos } : { left: 0, width: pos })} />
          {at !== undefined && !inert ? (
            <div
              className="carbon-pv-slider__handle"
              style={{
                position: 'absolute',
                width: 2 * SLIDER_HANDLE_HALF,
                height: 2 * SLIDER_HANDLE_HALF,
                borderRadius: '50%',
                backgroundColor: fill,
                ...(vertical
                  ? { left: '50%', bottom: pos, transform: 'translate(-50%, 50%)' }
                  : { top: '50%', left: pos, transform: 'translate(-50%, -50%)' }),
              }}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

/** Qt's default palette Light; Mid and Dark are QT_MID and QT_DARK (as QtFrame). */
const QT_LIGHT = '#ffffff';

/** caSlider's default background (caslider.cpp:143): the handle's face. */
const CASLIDER_BACKGROUND = '#e0e0e0';

/**
 * caSlider's QwtSlider face (qwt_slider.cpp drawSlider, drawHandle): the
 * trough filling the box, Mid in a 1 px sunken frame; the handle 4 px short
 * of the slider's width across (caslider.cpp:722-733), a raised 1 px panel in
 * the Button colour with a sunken line at the value. The handle is the
 * stepping slider's drag zone along (2 × SLIDER_HANDLE_HALF), not
 * caSlider's tenth of the length, and sits where the slider maps the value:
 * the range across the whole box (a drag writes the value under the pointer).
 * `at` is the value's fraction of the range; no handle without one.
 * `overhang` (a scaled slider): how far the drawn trough reaches past the
 * low and the high end of the range, px. QwtSlider's slider rect runs past
 * the scale's end ticks by half its handle (qwt_slider.cpp:787-803), while
 * the pointer maps along the scale alone (scrolledTo, qwt_slider.cpp:526-541).
 */
export function QwtSliderFace({
  vertical,
  at,
  button,
  overhang,
}: {
  vertical: boolean;
  at: number | undefined;
  button: string | undefined;
  overhang?: { low: number; high: number };
}) {
  const centre = at === undefined ? undefined : `${at * 100}%`;
  const low = -(overhang?.low ?? 0);
  const high = -(overhang?.high ?? 0);
  return (
    <>
      <div
        className="carbon-pv-slider__trough"
        style={{
          position: 'absolute',
          ...(vertical
            ? { left: 0, right: 0, top: high, bottom: low }
            : { top: 0, bottom: 0, left: low, right: high }),
          boxSizing: 'border-box',
          backgroundColor: QT_MID,
          borderStyle: 'solid',
          borderWidth: 1,
          borderColor: `${QT_DARK} ${QT_LIGHT} ${QT_LIGHT} ${QT_DARK}`,
        }}
      />
      {centre !== undefined ? (
        <div
          className="carbon-pv-slider__handle"
          data-slider-look="qwt"
          style={{
            position: 'absolute',
            boxSizing: 'border-box',
            backgroundColor: button ?? CASLIDER_BACKGROUND,
            borderStyle: 'solid',
            borderWidth: 1,
            borderColor: `${QT_LIGHT} ${QT_DARK} ${QT_DARK} ${QT_LIGHT}`,
            ...(vertical
              ? {
                  left: 2,
                  right: 2,
                  height: 2 * SLIDER_HANDLE_HALF,
                  bottom: centre,
                  transform: 'translateY(50%)',
                }
              : {
                  top: 2,
                  bottom: 2,
                  width: 2 * SLIDER_HANDLE_HALF,
                  left: centre,
                  transform: 'translateX(-50%)',
                }),
          }}
        >
          <div
            className="carbon-pv-slider__handle-line"
            style={{
              position: 'absolute',
              boxSizing: 'border-box',
              ...(vertical
                ? {
                    left: 0,
                    right: 0,
                    top: '50%',
                    height: 2,
                    borderTop: `1px solid ${QT_DARK}`,
                    borderBottom: `1px solid ${QT_LIGHT}`,
                  }
                : {
                    top: 0,
                    bottom: 0,
                    left: '50%',
                    width: 2,
                    borderLeft: `1px solid ${QT_DARK}`,
                    borderRight: `1px solid ${QT_LIGHT}`,
                  }),
            }}
          />
        </div>
      ) : null}
    </>
  );
}

/** QwtScaleDraw's tick lengths and label spacing (qwt_abstract_scale_draw.cpp:26-36), px. */
const QWT_TICK = { minor: 4, medium: 6, major: 8 } as const;

const QWT_SCALE_SPACING = 4;

/** caSlider's trough border (setBorderWidth(1), caslider.cpp:127). */
const CASLIDER_BORDER = 1;

/** How a slider's box divides between its trough and its scale, and the scale's ticks. */
interface SliderScaleLayout {
  /** The trough's thickness across the slider, px. */
  trough: number;
  /** The label font, px. */
  fontSize: number;
  ticks: { major: number[]; medium: number[]; minor: number[] };
  /** The labelled ticks: every major one, or only the two ends beside a value text. */
  labelled: number[];
  /** From the box's end at the range's low / high end to that end's tick, px. */
  scaleLow: number;
  scaleHigh: number;
  /** From each end of the box to the drawn trough's end, px (QwtSlider's slider rect). */
  troughOff: number;
}

/**
 * caSlider with a scale, laid out as QwtSlider lays it out.
 * - Across (caslider.cpp:756, 781): the handle two fifths of the box less
 *   4 px; the trough is the handle and its 1 px border on either side
 *   (qwt_slider.cpp:809, 824); the scale takes the rest, its backbone on the
 *   trough's edge (spacing 0, caslider.cpp:126).
 * - Font (caslider.cpp:760-776, 785-800): the widest label fitted to three
 *   fifths of the width less 15 px (upright) or of the height less 10 px
 *   (along), at most 20 pt; at least 8 px (ND-64; caSlider's floor is 3 pt).
 * - Ticks: Qwt's linear engine with the range ends added as majors
 *   (mySliderScaleEngine, caslider.cpp:56-76). Every major tick is labelled,
 *   centred on it; beside a value text only the two ends (mySliderScaleDraw,
 *   caslider.cpp:98-101). Where Qwt's labels would overprint, an inner label
 *   whose box would overlap a kept neighbour's is left out, its tick kept;
 *   the end labels always stay (a named difference: caQtDM overprints).
 * - Along (qwt_slider.cpp:743-803): caSlider's handle is a tenth of the
 *   length (caslider.cpp:756, 781). The scale's border distance `d` is half
 *   the larger end label along (QwtScaleDraw::getBorderDistHint,
 *   qwt_scale_draw.cpp:361-423: its width on a horizontal scale, its line
 *   height beside an upright one). The slider rect stands in from each box
 *   end by `off = max(0, d − handle/2)`; the scale starts `max(d, handle/2)`
 *   from the box's start (left, or top where the range's high end is) and
 *   is the slider rect less the handle and both borders long, which leaves
 *   2 px more (3 with an odd handle) at its far end.
 * `length` is the box's length along, px.
 */
export function sliderScaleLayout(
  min: number,
  max: number,
  across: number,
  authoredFont: number,
  vertical: boolean,
  withValue: boolean,
  length: number
): SliderScaleLayout {
  const trough = Math.max(4, Math.floor((across * 2) / 5) - 4 + 2 * CASLIDER_BORDER);
  const ticks = thermoTicks(min, max);
  const ends =
    ticks.major.length > 1 ? [ticks.major[0]!, ticks.major[ticks.major.length - 1]!] : ticks.major;
  const widest = Math.max(
    0,
    ...ticks.major.map((t) => labelBox(sliderScaleLabel(t), authoredFont, 0, 0).w)
  );
  const room = vertical ? (across * 3) / 5 - 15 : (across * 3) / 5 - 10;
  const fitted = widest > 0 && room > 0 ? (authoredFont * room) / widest : authoredFont;
  const fontSize = Math.min(20 * QT_POINT_PX, Math.max(LABEL_FLOOR_PX, Math.floor(fitted * 2) / 2));
  const extent = (v: number) =>
    vertical ? 1.2 * fontSize : labelBox(sliderScaleLabel(v), fontSize, 0, 0).w;
  const d = Math.max(0, ...ends.map((v) => Math.ceil(extent(v) / 2)));
  const handle = Math.floor(length / 10);
  const half = Math.floor(handle / 2);
  const troughOff = Math.max(0, d - half);
  const start = Math.max(d, half);
  const end = start + (handle - 2 * half) + 2 * CASLIDER_BORDER;
  const scaleLength = Math.max(0, length - start - end);
  const span = (v: number): [number, number] => {
    const c = max > min ? ((v - min) / (max - min)) * scaleLength : 0;
    return [c - extent(v) / 2, c + extent(v) / 2];
  };
  let labelled = ends;
  if (!withValue && ends.length === 2) {
    const high = span(ends[1]!);
    let last = span(ends[0]!);
    const inner: number[] = [];
    for (const v of ticks.major.slice(1, -1)) {
      const s = span(v);
      if (s[0] >= last[1] && s[1] <= high[0]) {
        inner.push(v);
        last = s;
      }
    }
    labelled = [ends[0]!, ...inner, ends[1]!];
  }
  return {
    trough,
    fontSize,
    ticks,
    labelled,
    scaleLow: vertical ? end : start,
    scaleHigh: vertical ? start : end,
    troughOff,
  };
}

/**
 * The value text's font: the label font (caSlider draws both in its fitted
 * font), smaller where the text would be wider than its value rect, never
 * below 8 px (ND-64). caSlider clips such a text (drawText into the rect);
 * a clipped number misreads, so it is shrunk to fit instead, and where it
 * still does not fit at 8 px it runs past the rect, whole (a named
 * difference).
 */
export function sliderValueFont(text: string, fontSize: number, room: number): number {
  const w = labelBox(text, fontSize, 0, 0).w;
  if (w <= room || w <= 0) return fontSize;
  return Math.max(LABEL_FLOOR_PX, Math.floor(((fontSize * room) / w) * 2) / 2);
}

/**
 * Where caSlider writes its value, in the box (caSlider::createValueRect,
 * caslider.cpp:824-879): a line `pointSize + 5` px high (the fitted font in
 * points). Along a horizontal slider: the slider rect's length, 12 px above
 * the trough (trailing) or below it (leading), centred. Beside an upright
 * one: at mid-height, from the box's left edge to the trough (trailing) or
 * from 6 px past the trough to the right edge (leading), left-aligned and
 * top-aligned (paintValue, caslider.cpp:882-890). Qt clips the text to this
 * rect; CANOPY fits it (sliderValueFont) and never clips it.
 */
export function sliderValueRect(
  layout: SliderScaleLayout,
  width: number,
  height: number,
  vertical: boolean,
  side: 'leading' | 'trailing'
): { left: number; top: number; width: number; height: number } {
  const line = Math.floor(layout.fontSize / QT_POINT_PX + 5);
  if (vertical) {
    const top = Math.trunc(height * 0.5 - Math.floor(line / 2));
    return side === 'trailing'
      ? { left: 0, top, width: width - layout.trough, height: line }
      : { left: layout.trough + 6, top, width: width - layout.trough - 6, height: line };
  }
  const left = layout.troughOff;
  const along = width - 2 * layout.troughOff;
  return side === 'trailing'
    ? { left, top: height - layout.trough - 12 - line, width: along, height: line }
    : { left, top: layout.trough + 12, width: along, height: line };
}

/**
 * A slider's QwtSlider scale beside its trough: a 1 px backbone along the
 * trough's edge, major, medium and minor marks of 8, 6 and 4 px pointing away
 * from it, and labels 4 px past the major marks, each centred on its tick
 * (QwtScaleDraw::labelPosition, qwt_scale_draw.cpp:596-638). A tick sits
 * where the slider maps its value: the scale is the slider element's length.
 */
function SliderScale({
  layout,
  min,
  max,
  vertical,
  side,
  color,
}: {
  layout: SliderScaleLayout;
  min: number;
  max: number;
  vertical: boolean;
  side: 'leading' | 'trailing';
  color: string;
}) {
  const at = (v: number) => `${max > min ? ((v - min) / (max - min)) * 100 : 0}%`;
  // The edge of the scale against the trough.
  const near = vertical
    ? side === 'trailing'
      ? 'right'
      : 'left'
    : side === 'trailing'
      ? 'bottom'
      : 'top';
  const along = (v: number): CSSProperties => (vertical ? { bottom: at(v) } : { left: at(v) });
  const mark = (v: number, size: number, cls: string) => (
    <div
      key={`${cls}-${v}`}
      className={cls}
      data-value={v}
      style={{
        position: 'absolute',
        backgroundColor: color,
        [near]: 0,
        ...along(v),
        ...(vertical
          ? { width: size, height: 1, transform: 'translateY(50%)' }
          : { height: size, width: 1, transform: 'translateX(-50%)' }),
      }}
    />
  );
  const labelOffset = QWT_TICK.major + QWT_SCALE_SPACING + 1;
  return (
    <div
      className="carbon-pv-slider__scale"
      data-scale-position={side}
      style={{
        position: 'relative',
        flex: '1 1 auto',
        minWidth: 0,
        minHeight: 0,
        fontSize: layout.fontSize,
        color,
      }}
    >
      <div
        className="carbon-pv-slider__backbone"
        style={{
          position: 'absolute',
          backgroundColor: color,
          [near]: 0,
          ...(vertical ? { top: 0, bottom: 0, width: 1 } : { left: 0, right: 0, height: 1 }),
        }}
      />
      {layout.ticks.major.map((v) => mark(v, QWT_TICK.major, 'carbon-pv-slider__tick'))}
      {layout.ticks.medium.map((v) => mark(v, QWT_TICK.medium, 'carbon-pv-slider__medium-tick'))}
      {layout.ticks.minor.map((v) => mark(v, QWT_TICK.minor, 'carbon-pv-slider__minor-tick'))}
      {layout.labelled.map((v) => (
        <span
          key={`label-${v}`}
          className="carbon-pv-slider__scale-label"
          data-value={v}
          style={{
            position: 'absolute',
            whiteSpace: 'nowrap',
            lineHeight: 1.2,
            [near]: labelOffset,
            ...along(v),
            transform: vertical ? 'translateY(50%)' : 'translateX(-50%)',
          }}
        >
          {sliderScaleLabel(v)}
        </span>
      ))}
    </div>
  );
}

/**
 * PVSlider — a slider bound to its PV: Carbon's Slider, fitted to its box;
 * with `orientation: 'vertical'` an upright slider, low at the bottom, that
 * fills its box (Carbon has none).
 */
export function CarbonPVSlider({ id, layout, props, isSelected, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const nostate = noState(props.pvName, pv, isEditing);
  const { min, max } = sliderRange(props, pv);
  const vertical = props.orientation === 'vertical';
  const qwt = props.sliderLook === 'qwt';
  const value = pv.connected ? (typeof pv.value === 'number' ? pv.value : 0) : 0;
  const options = writerOptions('PVSlider', props);
  const gated = useGatedWrite(pv, options);
  const kindRefusal = useNumberRefusal(pv);
  const inert = useInert(
    disabledReason(props) ??
      ownInertReason(gated, pv.address) ??
      hostInertReason(props) ??
      kindRefusal
  );
  useSelfDisabled(!pv.connected && !!props.pvName);

  // The value under the user's hand while dragging or stepping; null when the
  // slider shows the PV. It is written only on drag stop or key-up, and only
  // when it differs from the PV's value.
  const [local, setLocal] = useState<number | null>(null);
  const localRef = useRef<number | null>(null);
  const setLocalValue = (v: number | null) => {
    localRef.current = v;
    setLocal(v);
  };

  const handleChange = ({ value: v }: { value: number }) => {
    if (isEditing || inert.inert) return;
    setLocalValue(v === value ? null : v);
  };

  const commit = () => {
    const v = localRef.current;
    if (isEditing || v === null) return;
    if (inert.inert) {
      setLocalValue(null);
      return;
    }
    if (v === value) {
      setLocalValue(null);
      return;
    }
    // Settled either way: a confirmed value now comes back as the PV's, and a
    // non-confirmed one steps the reset key, remounting the slider on the PV's.
    void gated.write(v).then(() => {
      if (localRef.current === v) setLocalValue(null);
    });
  };

  const handleKeyUp = (e: React.KeyboardEvent) => {
    if (e.key.startsWith('Arrow')) commit();
  };

  // The upright slider steps by `increment` (default 1) on the arrow keys,
  // up and right raising it, and writes on key-up like the Carbon one.
  const step = typeof props.increment === 'number' && props.increment > 0 ? props.increment : 1;
  // With `increment` set, caSlider's stepping: no jump to the pointer,
  // no step grid. Without it, the Carbon slider's own.
  const stepping =
    typeof props.increment === 'number' && Number.isFinite(props.increment) && props.increment > 0
      ? props.increment
      : undefined;
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    gated,
    dialog: options.dialog,
    send: sendsWithin(min, max, (raw) =>
      // With `increment` a drag writes the value under the pointer as it is.
      stepping !== undefined
        ? Number.isFinite(value)
        : vertical
          ? // An arrow key also stops on the highest value.
            raw === max || onStepGrid(raw, min, step) || stepsLeadTo(raw, value, step, min, max)
          : carbonSliderReaches(raw, min, max)
    ),
  });
  const handleUprightKey = (e: React.KeyboardEvent) => {
    const direction =
      e.key === 'ArrowUp' || e.key === 'ArrowRight'
        ? 1
        : e.key === 'ArrowDown' || e.key === 'ArrowLeft'
          ? -1
          : 0;
    if (direction === 0) return;
    e.preventDefault();
    const from = localRef.current ?? value;
    handleChange({ value: Math.min(max, Math.max(min, from + direction * step)) });
  };

  // The IR's `showValue` (here `showValueLabel`): the value text (caSlider
  // scaleValueEnabled), in the widget's format; none while there is no value.
  // Only a stated true draws it; the spec's default is false, the text-free
  // slider that screens leaving it out have always had.
  const valueShown = props.showValueLabel === true && !nostate;
  const valueText = valueShown ? gaugeNumberText(local ?? value, props, pv.precision) : undefined;
  // The channel's value in that text: never the value under the user's hand.
  useLiveDisplay(
    props.pvName,
    valueShown && pv.connected ? gaugeNumberText(value, props, pv.precision) : undefined
  );
  // `scalePosition`: caSlider's QwtSlider scale (caslider.cpp:337-418), on
  // the leading side (below / right) or the trailing side (above / left).
  const scaleSide =
    props.scalePosition === 'leading' || props.scalePosition === 'trailing'
      ? props.scalePosition
      : undefined;
  const scaleLayout =
    scaleSide === undefined
      ? undefined
      : sliderScaleLayout(
          min,
          max,
          vertical ? layout.width : layout.height,
          typeof props.fontSize === 'number' ? props.fontSize : 11,
          vertical,
          // Only the end labels wherever the value text is asked for, lost
          // channel too: mySliderScaleDraw keys on scaleValueEnabled alone
          // (caslider.cpp:98-101).
          props.showValueLabel === true,
          vertical ? layout.height : layout.width
        );
  // The drawn trough past the slider element's ends: the slider rect beyond
  // the scale's end ticks.
  const overhang =
    scaleLayout === undefined
      ? undefined
      : {
          low: scaleLayout.scaleLow - scaleLayout.troughOff,
          high: scaleLayout.scaleHigh - scaleLayout.troughOff,
        };

  const track = nostate ? (
    qwt ? (
      // caQtDM's trough with no handle: no value to place it at.
      <div style={{ position: 'relative', width: '100%', height: '100%' }}>
        <QwtSliderFace vertical={vertical} at={undefined} button={undefined} overhang={overhang} />
      </div>
    ) : (
      // No value, so no thumb position: an empty, inert track.
      <div
        className="carbon-pv-slider__nostate"
        style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center' }}
      >
        <div
          style={{
            width: '100%',
            height: 2,
            backgroundColor: 'var(--cds-border-subtle, #8d8d8d)',
          }}
        />
      </div>
    )
  ) : stepping !== undefined ? (
    <SteppingSlider
      id={id}
      pv={pv}
      min={min}
      max={max}
      increment={stepping}
      vertical={vertical}
      gated={gated}
      inert={inert.inert}
      isEditing={isEditing}
      color={styleProp(props.foregroundColor)}
      qwt={qwt}
      button={styleProp(props.backgroundColor)}
      overhang={overhang}
    />
  ) : vertical && inert.inert ? (
    // Read-only upright, as Carbon's read-only slider along: the track and
    // the part filled up to the value, and no thumb. (A range input has no
    // read-only state; its thumb would stay live.)
    <div
      role="slider"
      className="carbon-pv-slider__upright carbon-pv-slider__upright--readonly"
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-readonly="true"
      style={{ position: 'relative', width: '100%', height: '100%' }}
    >
      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: 0,
          bottom: 0,
          width: 2,
          transform: 'translateX(-50%)',
          backgroundColor: 'var(--cds-border-subtle, #8d8d8d)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: '50%',
          bottom: 0,
          width: 2,
          height: `${max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) * 100 : 0}%`,
          transform: 'translateX(-50%)',
          backgroundColor: 'var(--cds-layer-selected-inverse, #161616)',
        }}
      />
    </div>
  ) : vertical ? (
    <input
      key={gated.resetKey}
      id={`pv-slider-${id}`}
      type="range"
      className="carbon-pv-slider__upright"
      min={min}
      max={max}
      step={step}
      value={local ?? value}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={local ?? value}
      aria-readonly={inert.inert || undefined}
      disabled={!pv.connected && !!props.pvName}
      onChange={(e) => handleChange({ value: Number(e.currentTarget.value) })}
      onKeyDown={handleUprightKey}
      onPointerUp={commit}
      style={{
        // Upright, low at the bottom.
        writingMode: 'vertical-lr',
        direction: 'rtl',
        width: '100%',
        height: '100%',
        margin: 0,
        accentColor: styleProp(props.foregroundColor),
      }}
    />
  ) : (
    <Slider
      key={gated.resetKey}
      id={`pv-slider-${id}`}
      labelText=""
      hideTextInput
      min={min}
      max={max}
      value={local ?? value}
      onChange={handleChange}
      onRelease={commit}
      disabled={!pv.connected && !!props.pvName}
      readOnly={inert.inert}
    />
  );
  const valueStyle: CSSProperties = {
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    color:
      styleProp(props.valueColor) ??
      styleProp(props.foregroundColor) ??
      'var(--cds-text-primary, #161616)',
    lineHeight: 1.2,
  };
  const valueLine =
    valueText === undefined ? null : (
      <span
        className="carbon-pv-slider__value"
        style={{
          ...valueStyle,
          flex: '0 0 auto',
          textAlign: vertical ? 'left' : 'center',
          fontSize: typeof props.fontSize === 'number' ? props.fontSize : undefined,
          ...(vertical ? { paddingRight: 4 } : {}),
        }}
      >
        {valueText}
      </span>
    );

  if (scaleSide !== undefined && scaleLayout !== undefined) {
    // The trough first in reading order on the trailing side's far end: the
    // scale above / left of it (trailing) or below / right (leading).
    const trough = (
      <div
        className="carbon-pv-slider__trough-box"
        style={{
          flex: `0 0 ${scaleLayout.trough}px`,
          display: 'flex',
          minWidth: 0,
          minHeight: 0,
        }}
      >
        {track}
      </div>
    );
    const scale = (
      <SliderScale
        layout={scaleLayout}
        min={min}
        max={max}
        vertical={vertical}
        side={scaleSide}
        color={styleProp(props.foregroundColor) ?? '#000000'}
      />
    );
    const valueRect =
      valueText === undefined
        ? undefined
        : sliderValueRect(scaleLayout, layout.width, layout.height, vertical, scaleSide);
    // The cue box (CueBox): a clear pixel round the box, where the trough
    // runs to its edge (ND-111), and past an end where the end label, centred
    // on its tick, comes nearer the end than the cue and a clear pixel
    // (QwtScaleDraw::getBorderDistHint leaves it half the label's room,
    // qwt_scale_draw.cpp:361-423), so a minus never stands against the cue.
    const sliderCue = (() => {
      const ends = scaleLayout.labelled;
      const W = layout.width;
      const H = layout.height;
      if (ends.length === 0) return { x0: -2, y0: -2, x1: W + 2, y1: H + 2 };
      const half = (v: number) =>
        vertical
          ? 0.6 * scaleLayout.fontSize
          : labelBox(sliderScaleLabel(v), scaleLayout.fontSize, 0, 0).w / 2;
      const low = scaleLayout.scaleLow - half(ends[0]!);
      const high = scaleLayout.scaleHigh - half(ends[ends.length - 1]!);
      return vertical
        ? {
            x0: -2,
            y0: Math.min(-2, Math.floor(high) - 2),
            x1: W + 2,
            y1: Math.max(H + 2, H - Math.floor(low) + 2),
          }
        : {
            x0: Math.min(-2, Math.floor(low) - 2),
            y0: -2,
            x1: Math.max(W + 2, W - Math.floor(high) + 2),
            y1: H + 2,
          };
    })();
    return (
      <div
        className={`carbon-pv-slider ${isSelected ? 'carbon-pv-slider--selected' : ''}`}
        {...noStateAttr(nostate)}
        {...inert.attrs}
        {...(inert.inert ? { tabIndex: 0 } : {})}
        style={{
          position: 'relative',
          width: layout.width,
          height: layout.height,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: vertical ? 'row' : 'column',
          // Over styles.css's .carbon-pv-slider (centred items, 4 px side
          // padding): the trough box and the scale fill the box along, both
          // standing in to the scale's end ticks (QwtSlider::layoutSlider), so
          // the slider element is the scale's length and the pointer maps
          // along it as Qwt's does (scrolledTo, qwt_slider.cpp:526-541).
          alignItems: 'stretch',
          boxSizing: 'border-box',
          padding: vertical
            ? `${scaleLayout.scaleHigh}px 0 ${scaleLayout.scaleLow}px`
            : `0 ${scaleLayout.scaleHigh}px 0 ${scaleLayout.scaleLow}px`,
          ...sliderColorStyle(props),
        }}
        onKeyUp={handleKeyUp}
      >
        {inert.note}
        <CueBox
          box={sliderCue}
          shape={{ x0: 0, y0: 0, x1: layout.width, y1: layout.height }}
          drawn=".carbon-pv-slider__trough, .carbon-pv-slider__backbone, .carbon-pv-slider__tick, .carbon-pv-slider__medium-tick, .carbon-pv-slider__minor-tick"
          glyphs=".carbon-pv-slider__scale-label, .carbon-pv-slider__value"
        />
        {scaleSide === 'trailing' ? scale : trough}
        {scaleSide === 'trailing' ? trough : scale}
        {valueText !== undefined && valueRect !== undefined ? (
          <span
            className="carbon-pv-slider__value"
            style={{
              ...valueStyle,
              position: 'absolute',
              ...valueRect,
              boxSizing: 'border-box',
              fontSize: sliderValueFont(valueText, scaleLayout.fontSize, valueRect.width),
              // Never a cut number: a text that does not fit at the floor runs
              // past its rect, whole.
              overflow: 'visible',
              // Painted after the slider (caslider.cpp:813-821); a press on it
              // reaches what is under it.
              zIndex: 1,
              pointerEvents: 'none',
              ...(vertical
                ? { textAlign: 'left', lineHeight: 'normal' }
                : {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    lineHeight: 'normal',
                  }),
            }}
          >
            {valueText}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className={`carbon-pv-slider ${isSelected ? 'carbon-pv-slider--selected' : ''}`}
      {...noStateAttr(nostate)}
      // A read-only Carbon slider drops its thumb from the tab order, so the
      // inert slider's box is the focus stop that carries the reason.
      {...inert.attrs}
      {...(inert.inert ? { tabIndex: 0 } : {})}
      style={{ width: layout.width, height: layout.height, ...sliderColorStyle(props) }}
      onKeyUp={handleKeyUp}
    >
      {inert.note}
      {valueText === undefined ? (
        track
      ) : (
        // caSlider writes its value beside the scale (caslider.cpp:805-890):
        // centred under a horizontal slider, left-aligned at mid-height
        // beside an upright one.
        <div
          className="carbon-pv-slider__with-value"
          style={{
            display: 'flex',
            flexDirection: vertical ? 'row' : 'column',
            alignItems: vertical ? 'center' : 'stretch',
            width: '100%',
            height: '100%',
          }}
        >
          {vertical ? valueLine : null}
          <div style={{ flex: '1 1 auto', minWidth: 0, minHeight: 0, display: 'flex' }}>
            {track}
          </div>
          {vertical ? null : valueLine}
        </div>
      )}
    </div>
  );
}
