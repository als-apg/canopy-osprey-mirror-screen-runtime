import { useEffect, useId, useState } from 'react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import { usePV } from '@slaclab/canopy-react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { alarmFillColor } from '../alarm.js';
import { useRenderProfile } from '../renderMode.js';
import { QT_POINT_PX } from '../pv-wrappers/gaugeParts.js';
import { parseRgbColor, qtShade, rgbCss } from '../shared/qtColor.js';

/** caClock's redraw period with InternalTime, and with `fastUpdate`. */
const TICK_MS = 1000;
const FAST_TICK_MS = 200;

/** Qt::gray: caClock's base colour where the screen states none (caclock.cpp:50). */
const QT_GRAY = '#a0a0a4';
/** The second hand (caclock.cpp:70-71). */
const SECOND_HAND = '#ff0000';

/** The dial frame: lineWidth 3, Sunken (caclock.cpp:62-63). */
const FRAME_WIDTH = 3;
/** Scale pen width 3 (caclock.cpp:57-61), major tick 6 and spacing 3 (:65-66). */
const SCALE_PEN = 3;
const MAJOR_TICK = 6;
const SPACING = 3;
/** QwtAnalogClockScaleDraw's minor tick, which caClock keeps (qwt_analog_clock.cpp:47). */
const MINOR_TICK = 2;
/** The longest tick: QwtAbstractScaleDraw::maxTickLength over minor 2, medium 4, major 6. */
const MAX_TICK = 6;

/** Needle widths: hour and minute 5, second 3 (caclock.cpp:67-75). */
const HAND_WIDTH = { hour: 5, minute: 5, second: 3 } as const;

/**
 * The face's text metrics, in em: Liberation Sans (Arial's metrics), the face
 * converted screens draw in. QFontMetricsF height (ascent + descent) and a
 * digit's advance size a numeral (qwt_text_engine.cpp textSize).
 */
const ASCENT = 0.905;
const LINE = 0.905 + 0.212;
const DIGIT = 0.556;

function textProp(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v : undefined;
}

/**
 * `css` as QColor::lighter (`lighter`) or darker by `factor`: through Qt's
 * arithmetic when the colour parses, else (a palette token such as
 * `var(--pydm-alarm-none)`) by mixing it with black (darker, keeping
 * 100/factor of it, as darker scales the HSV value) or with white (lighter).
 */
function shadeCss(css: string, lighter: boolean, factor: number): string {
  const rgb = parseRgbColor(css);
  if (rgb) return rgbCss(qtShade(rgb, lighter, factor));
  const keep = Math.round((100 * 100 * 10) / factor) / 10;
  return `color-mix(in srgb, ${css} ${keep}%, ${lighter ? 'white' : 'black'})`;
}

/** The hour and minute hands, Qt::gray.lighter(150) whatever baseColor (caclock.cpp:68). */
const HAND_COLOR = shadeCss(QT_GRAY, true, 150);
/** Every hand's knob, Qt::gray.lighter(130) (caclock.cpp:55). */
const KNOB_COLOR = shadeCss(QT_GRAY, true, 130);

/** A coordinate as SVG text: at most three decimals, no trailing zeros. */
function num(v: number): string {
  return String(Math.round(v * 1000) / 1000);
}

/**
 * caClock's palette from the colour setAlarmColors passes colorTheme
 * (caclock.cpp:88-105): Base fills the dial, WindowText the disc inside the
 * scale, Light and Dark shade the frame, Text draws ticks and numerals —
 * `scaleColor` when the screen states one (scaleDefaultColor false), else
 * base.darker(200).lighter(800).
 */
function colorTheme(base: string, scaleColor: string | undefined) {
  return {
    base,
    windowText: shadeCss(base, false, 200),
    light: shadeCss(base, true, 170),
    dark: shadeCss(base, false, 170),
    text: scaleColor ?? shadeCss(shadeCss(base, false, 200), true, 800),
  };
}

/**
 * QwtDial's geometry for a `width` x `height` widget (qwt_dial.cpp
 * boundingRect, innerRect, scaleInnerRect): a min(w, h) square centred as
 * QRect::moveCenter places it, the frame inside it, the scale inside the
 * frame by the scale's extent (qwt_round_scale_draw.cpp extent: the widest
 * numeral box + the longest tick + spacing), rounded up, plus 1.
 */
function dialGeometry(width: number, height: number) {
  const w = Math.max(0, Math.round(width));
  const h = Math.max(0, Math.round(height));
  const dim = Math.min(w, h);
  const left = Math.trunc((w - 1) / 2) - Math.trunc((dim - 1) / 2);
  const top = Math.trunc((h - 1) / 2) - Math.trunc((dim - 1) / 2);
  // caClock::resizeEvent: point size width/20 (caclock.cpp:113-125).
  const fontPx = (w / 20) * QT_POINT_PX;
  const extent = Math.max(2 * DIGIT * fontPx, LINE * fontPx) + MAX_TICK + SPACING;
  const scaleDist = Math.ceil(extent - 1e-9) + 1;
  return {
    dim,
    cx: left + dim / 2,
    cy: top + dim / 2,
    fontPx,
    radius: Math.max(0, (dim - 2 * FRAME_WIDTH - 2 * scaleDist) / 2),
  };
}

/**
 * QwtDialSimpleNeedle's Arrow (qwt_dial_needle.cpp qwtDrawArrowNeedle),
 * pointing at 12 from (`cx`, `cy`): half the width at the centre, 0.3 of it
 * at length - peak, the tip at `length`. An open path: Qt fills it closed
 * and strokes it as drawn.
 */
function arrowPath(cx: number, cy: number, length: number, width: number): string {
  const peak = Math.max(2, 0.4 * width);
  // Qwt draws along +x with +y below; turned to point up, (x, y) → (cx + y, cy - x).
  const pts: Array<[number, number]> = [
    [0, 0.5 * width],
    [length - peak, 0.3 * width],
    [length, 0],
    [length - peak, -0.3 * width],
    [0, -0.5 * width],
  ];
  return pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${num(cx + y)} ${num(cy - x)}`).join('');
}

/** `ms` floored to a multiple of `step`: the time a clock ticking every `step` shows. */
function quantize(ms: number, step: number): number {
  return Math.floor(ms / step) * step;
}

function pad(n: number, w = 2): string {
  return String(n).padStart(w, '0');
}

/**
 * The browser time an update arrived at. Read while rendering the update: the
 * render that first sees a new value is the moment it arrived, and the time
 * is then held in state, so re-renders do not re-read it.
 */
function receivedAt(): number {
  return Date.now();
}

/** A shown time as local `HH:MM:SS.mmm`. */
function timeText(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/** The browser clock, re-read every `step` ms; state changes only when the shown time does. */
function useLocalTime(enabled: boolean, step: number): number {
  const [shown, setShown] = useState(() => quantize(Date.now(), step));
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setShown(quantize(Date.now(), step)), step);
    return () => clearInterval(id);
  }, [enabled, step]);
  return shown;
}

/**
 * caQtDM's caClock (caclock.cpp, caqtdm_lib.cpp:2522, 5830-5845): a
 * 12-hour face with hour, minute and a red second hand.
 *
 * `timeSource: local` (InternalTime) shows the browser clock, redrawn every
 * 1000 ms, every 200 ms with `fastUpdate`. `receive` (ReceiveTime) shows the
 * browser time at the moment each update of `pv` arrived — caQtDM's
 * `actTimeMs` is the receive time, not the record's timestamp — and holds it
 * between updates.
 *
 * Drawn as caClock's QwtAnalogClock (Qwt 6.2.0) draws it, in the widget's
 * pixels: the dial filled with the palette's Base, the disc inside the scale
 * with WindowText, 12 major and 48 minor ticks pointing outward from the
 * scale radius with the numerals 1-12 outside them in Text, a sunken frame,
 * then the second, minute and hour Arrow needles, each with its knob.
 *
 * Colours: the palette is built on `baseColor`.darker(150) (Static), or on
 * the alarm colour with `alarmSensitive`: NO_ALARM green at creation in
 * either mode (caqtdm_lib.cpp:2522), then each update's severity in
 * `receive` mode only (:5838-5839). The alarm colours are the render
 * profile's, not caQtDM's fixed AL_* (alarmdefs.h:32-35). `scaleColor` draws
 * the scale when the screen states it. The hands are Qt::gray's whatever the
 * base. A lost `pv` builds the palette on white in every mode, as caQtDM's
 * SetColorsNotConnected does (setAlarmColors(NOTCONNECTED), caqtdm_lib.cpp:
 * 5843-5845, caclock.cpp:150-152), under the renderer's whole-widget cue; the
 * hands keep the last time.
 */
export function AnalogClock({ layout, props, isEditing }: WidgetRendererProps) {
  const pvName =
    textProp(props.pv) ?? textProp(props.pvName); /* copyPvFlavoredVerbatim states both */
  const receive = props.timeSource === 'receive';
  const step = props.fastUpdate === true ? FAST_TICK_MS : TICK_MS;
  const alarmMode = props.alarmSensitive === true || props.alarmSensitiveContent === true;
  const { alarmPalette } = useRenderProfile();

  const pv = usePV(pvName);
  const localTime = useLocalTime(!receive, step);

  // ReceiveTime: the browser time and severity of the last update, recorded
  // while rendering the update (an update is a new value, timestamp or
  // severity on a live channel). Starts at the creation time and NO_ALARM, as
  // caQtDM's clock does before any update.
  const updateKey = `${pv.timestamp}|${String(pv.value)}|${pv.severity}`;
  const [received, setReceived] = useState(() => ({
    key: null as string | null,
    time: Date.now(),
    severity: AlarmSeverity.NO_ALARM as AlarmSeverity,
  }));
  if (receive && pv.connected && received.key !== updateKey) {
    setReceived({ key: updateKey, time: receivedAt(), severity: pv.severity });
  }

  const shown = receive ? received.time : localTime;
  const shownText = timeText(shown);
  const severity = receive ? received.severity : AlarmSeverity.NO_ALARM;
  // setAlarmColors: the alarm colour, or baseColor.darker(150) in Static
  // mode (caclock.cpp:126-155).
  const lost = pvName !== undefined && !pv.connected && !isEditing;
  const base = lost
    ? '#ffffff'
    : alarmMode
      ? alarmFillColor(severity, alarmPalette)
      : shadeCss(textProp(props.baseColor) ?? QT_GRAY, false, 150);
  const pal = colorTheme(base, textProp(props.scaleColor));
  const { cx, cy, dim, fontPx, radius } = dialGeometry(layout.width, layout.height);
  const id = useId();

  // QwtAnalogClock::drawNeedle: hour, minute and second angles from 12, clockwise.
  const d = new Date(shown);
  const sec = d.getSeconds() + d.getMilliseconds() / 1000;
  const min = d.getMinutes() + sec / 60;
  const hour = (d.getHours() % 12) + min / 60;
  const angles = { second: sec * 6, minute: min * 6, hour: hour * 30 };

  // Ticks: 12 major, 4 minor between each (qwt_analog_clock.cpp:96-106),
  // from the scale radius outward (qwt_round_scale_draw.cpp drawTick).
  const tickPath = (i: number, len: number) => {
    const a = (i * 6 * Math.PI) / 180;
    const [s, c] = [Math.sin(a), Math.cos(a)];
    const [r1, r2] = [radius, radius + len];
    return `M${num(cx + r1 * s)} ${num(cy - r1 * c)}L${num(cx + r2 * s)} ${num(cy - r2 * c)}`;
  };
  const minorTicks = [];
  const majorTicks = [];
  for (let i = 0; i < 60; i++) {
    if (i % 5 === 0)
      majorTicks.push(<path key={i} data-tick="major" d={tickPath(i, MAJOR_TICK)} />);
    else minorTicks.push(<path key={i} data-tick="minor" d={tickPath(i, MINOR_TICK)} />);
  }

  // Numerals: each centred on a box (its digits' advance x the line height)
  // whose near edge is spacing + major tick beyond the scale radius
  // (qwt_round_scale_draw.cpp drawLabel); "12" for 0 (qwt_analog_clock.cpp:54-60).
  const labelRadius = radius + SPACING + MAJOR_TICK;
  const labelH = LINE * fontPx;
  const numerals = Array.from({ length: 12 }, (_, i) => {
    const text = String(i === 0 ? 12 : i);
    const labelW = text.length * DIGIT * fontPx;
    const a = (i * 30 * Math.PI) / 180;
    const x = cx + (labelRadius + labelW / 2) * Math.sin(a);
    const y = cy - (labelRadius + labelH / 2) * Math.cos(a);
    return (
      <text key={i} x={num(x)} y={num(y - labelH / 2 + ASCENT * fontPx)}>
        {text}
      </text>
    );
  });

  const r = dim / 2;
  const frameShade = `${id}-frame`;
  const knobShade = `${id}-knob`;

  // QwtDialSimpleNeedle Arrow with knob, drawn second, minute, hour
  // (qwt_analog_clock.h enum Hand): hour length qRound(0.8 radius), the
  // others the scale radius (qwt_analog_clock.cpp drawHand); knob
  // min(2 width, 0.2 length) across (qwt_dial_needle.cpp drawNeedle).
  const hand = (name: 'second' | 'minute' | 'hour') => {
    const width = HAND_WIDTH[name];
    const length = name === 'hour' ? Math.round(0.8 * radius) : radius;
    const fill = name === 'second' ? SECOND_HAND : HAND_COLOR;
    const knob = Math.min(2 * width, 0.2 * length);
    const shadeId = `${id}-${name}`;
    return (
      <g data-hand={name} transform={`rotate(${angles[name]} ${num(cx)} ${num(cy)})`}>
        {/* The outline: Light on one side of the needle, Dark on the other,
            of the needle colour's own palette (qwtDrawArrowNeedle; QPalette
            from a colour gives lighter(150) and darker(200), qpalette.cpp
            qt_palette_from_color). */}
        <linearGradient
          id={shadeId}
          gradientUnits="userSpaceOnUse"
          x1={num(cx - width / 2)}
          y1={0}
          x2={num(cx + width / 2)}
          y2={0}
        >
          <stop offset="0" stopColor={shadeCss(fill, true, 150)} />
          <stop offset="0.5" stopColor={shadeCss(fill, true, 150)} />
          <stop offset="0.5001" stopColor={shadeCss(fill, false, 200)} />
          <stop offset="1" stopColor={shadeCss(fill, false, 200)} />
        </linearGradient>
        <path
          data-part="needle"
          d={arrowPath(cx, cy, length, width)}
          fill={fill}
          stroke={`url(#${shadeId})`}
          strokeWidth={1}
          strokeLinejoin="miter"
        />
        {knob > 0 && (
          <circle
            data-part="knob"
            cx={num(cx)}
            cy={num(cy)}
            r={num(knob / 2)}
            fill={KNOB_COLOR}
            stroke={`url(#${knobShade})`}
            strokeWidth={1}
          />
        )}
      </g>
    );
  };

  return (
    <div
      data-widget="analog-clock"
      data-time={shownText}
      style={{ width: layout.width, height: layout.height }}
    >
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        aria-label={`clock ${shownText.slice(0, 8)}`}
        role="img"
      >
        <defs>
          {/* Sunken round frame: Dark at the top left to Light at the bottom
              right (qwt_painter.cpp drawRoundFrame). */}
          <linearGradient
            id={frameShade}
            data-part="frame-shade"
            gradientUnits="userSpaceOnUse"
            x1={num(cx - r + FRAME_WIDTH / 2)}
            y1={num(cy - r + FRAME_WIDTH / 2)}
            x2={num(cx + r - FRAME_WIDTH / 2)}
            y2={num(cy + r - FRAME_WIDTH / 2)}
          >
            <stop offset="0" stopColor={pal.dark} />
            <stop offset="1" stopColor={pal.light} />
          </linearGradient>
          {/* The knob's outline: its colour's Light to Dark, top left to
              bottom right, not sunken (qwt_dial_needle.cpp drawKnob). */}
          <linearGradient id={knobShade} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={shadeCss(KNOB_COLOR, true, 150)} />
            <stop offset="0.3" stopColor={shadeCss(KNOB_COLOR, true, 150)} />
            <stop offset="0.7" stopColor={shadeCss(KNOB_COLOR, false, 200)} />
            <stop offset="1" stopColor={shadeCss(KNOB_COLOR, false, 200)} />
          </linearGradient>
        </defs>
        {/* qwt_dial.cpp drawContents: Base over the whole dial, WindowText
            inside the scale. */}
        <circle data-part="rim" cx={num(cx)} cy={num(cy)} r={num(r)} fill={pal.base} />
        <circle data-part="face" cx={num(cx)} cy={num(cy)} r={num(radius)} fill={pal.windowText} />
        <g
          data-part="ticks"
          stroke={pal.text}
          strokeWidth={SCALE_PEN}
          strokeLinecap="butt"
          fill="none"
        >
          {minorTicks}
          {majorTicks}
        </g>
        <g data-part="numerals" fill={pal.text} fontSize={`${num(fontPx)}px`} textAnchor="middle">
          {numerals}
        </g>
        <circle
          data-part="frame"
          cx={num(cx)}
          cy={num(cy)}
          r={num(Math.max(0, r - FRAME_WIDTH / 2))}
          fill="none"
          stroke={`url(#${frameShade})`}
          strokeWidth={FRAME_WIDTH}
        />
        {hand('second')}
        {hand('minute')}
        {hand('hour')}
      </svg>
    </div>
  );
}
