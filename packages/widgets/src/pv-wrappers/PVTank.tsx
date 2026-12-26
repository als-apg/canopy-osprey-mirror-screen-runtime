// The bar gauges: the tank (caThermo and the plain tank) and the thermometer.

import { useState, useEffect } from 'react';
import type { CSSProperties } from 'react';
import { usePV } from '@slaclab/canopy-react';
import { alarmFillColor } from '../alarm.js';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { useRenderProfile } from '../renderMode.js';
import { textFace } from '../shared/textFace.js';
import { gaugeNumberText } from './pvText.js';
import { useLiveDisplay } from '../record/liveRegistry.js';
import { resolveZones, zoneMode } from './zones.js';
import { shadeColor } from '../shared/qtColor.js';
import type { ResolvedZones } from './zones.js';
import { styleProp } from '../shared/styleProp.js';
import { noState, noStateAttr, askedAlarmFrame } from './widgetCommon.js';
import {
  sliderScaleLabel,
  levelRange,
  levelFraction,
  scaleTicks,
  minorTicks,
  stepCount,
  labelBox,
  CueBox,
  labelStride,
  LABEL_FLOOR_PX,
  thermoTicks,
} from './gaugeParts.js';
import { tankFillMode, tankFillStart } from './tankFill.js';
import { LinearGauge } from './LinearGauge.js';

/** A percentage of the bar, with no float noise. */
function pct(fraction: number): string {
  return `${Number((fraction * 100).toPrecision(12))}%`;
}

/**
 * The CSS that places a run of the bar from fraction `from` to `to` (from the
 * range minimum): the bar fills from the bottom or the left, or from the top
 * or the right when `reversed`. A run from the very start keeps the plain
 * `bottom: 0` / `left: 0` of the unreversed tank.
 */
function tankRun(from: number, to: number, horizontal: boolean, reversed: boolean): CSSProperties {
  const start = horizontal ? (reversed ? 'right' : 'left') : reversed ? 'top' : 'bottom';
  const cross: CSSProperties = horizontal ? { top: 0, bottom: 0 } : { left: 0, right: 0 };
  return {
    ...cross,
    [start]: !reversed && from === 0 ? 0 : pct(from),
    [horizontal ? 'width' : 'height']: pct(Math.max(0, to - from)),
  };
}

/** The CSS of a band `size` pixels wide centred on fraction `at` of the bar. */
function tankBand(at: number, size: number, horizontal: boolean, reversed: boolean): CSSProperties {
  const start = horizontal ? (reversed ? 'right' : 'left') : reversed ? 'top' : 'bottom';
  const cross: CSSProperties = horizontal ? { top: 0, bottom: 0 } : { left: 0, right: 0 };
  return {
    ...cross,
    [start]: `calc(${pct(at)} - ${size / 2}px)`,
    [horizontal ? 'width' : 'height']: `${size}px`,
  };
}

/**
 * The zone colours of the whole bar as a CSS gradient along its fill
 * direction: `bands` as the five zones with hard edges, `blend` through the
 * zone gradient's stops.
 */
function tankZoneGradient(
  zones: ResolvedZones,
  min: number,
  max: number,
  log: boolean,
  horizontal: boolean,
  reversed: boolean
): string {
  const direction = horizontal
    ? reversed
      ? 'to left'
      : 'to right'
    : reversed
      ? 'to bottom'
      : 'to top';
  const at = (v: number) => pct(levelFraction(v, min, max, log));
  const stops =
    zones.mode === 'bands'
      ? zones.segments.flatMap((s) => [`${s.color} ${at(s.from)}`, `${s.color} ${at(s.to)}`])
      : zones.gradientStops.map((s) => `${s.color} ${at(s.at)}`);
  return `linear-gradient(${direction}, ${stops.join(', ')})`;
}

/**
 * The CSS clip that shows only the run from fraction `from` to `to` of a
 * layer covering the whole bar.
 */
function tankClip(from: number, to: number, horizontal: boolean, reversed: boolean): string {
  // The insets from the run's start side and from its far side.
  const near = pct(Math.min(from, to));
  const far = pct(1 - Math.max(from, to));
  const [top, right, bottom, left] = horizontal
    ? reversed
      ? ['0', near, '0', far]
      : ['0', far, '0', near]
    : reversed
      ? [near, '0', far, '0']
      : [far, '0', near, '0'];
  return `inset(${top} ${right} ${bottom} ${left})`;
}

/** caThermo's peak line redraw interval (RedrawInterval, qwt_thermo_marker_61.h:49). */
const PEAK_REDRAW_MS = 100;

/**
 * `peakDecayTime` in seconds when it is a positive number (a substituted
 * macro arrives as a numeric string), else undefined.
 */
function peakDecaySeconds(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * caThermo's decaying peak (qwt_thermo_marker_61.cpp:255-268, 653-670): when
 * the value falls, the level it fell from is held, then falls by
 * |max − min| × elapsed ms / 9000 / `decaySeconds` measured from the fall,
 * redrawn every 100 ms, until it reaches the value and is gone. Undefined
 * while there is no line, or without `decaySeconds` or a value.
 */
function usePeakLevel(
  value: number | undefined,
  decaySeconds: number | undefined,
  span: number
): number | undefined {
  // The last fall: the level it fell from and the time since, counted in
  // redraws (the line is only redrawn every 100 ms).
  const [fall, setFall] = useState<{ from: number; elapsedMs: number } | null>(null);
  const [seen, setSeen] = useState(value);
  const levelOf = (f: typeof fall) =>
    f === null || decaySeconds === undefined
      ? undefined
      : f.from - (span * f.elapsedMs) / 9000 / decaySeconds;
  if (seen !== value) {
    // A new value: a fall from above the line (or with none) holds the level
    // it fell from (setValue, qwt_thermo_marker_61.cpp:255-268).
    setSeen(value);
    const held = levelOf(fall);
    const line = held !== undefined && seen !== undefined && held > seen ? held : undefined;
    if (
      decaySeconds !== undefined &&
      seen !== undefined &&
      value !== undefined &&
      value < seen &&
      (line === undefined || seen > line)
    ) {
      setFall({ from: seen, elapsedMs: 0 });
    }
  }
  const level = levelOf(fall);
  const peak = value !== undefined && level !== undefined && level > value ? level : undefined;

  const active = peak !== undefined;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(
      () => setFall((f) => (f === null ? f : { ...f, elapsedMs: f.elapsedMs + PEAK_REDRAW_MS })),
      PEAK_REDRAW_MS
    );
    return () => clearInterval(timer);
  }, [active, fall?.from]);

  return peak;
}

/** QwtThermo's sunken pipe frame: Qt's default dark on top and left, light on bottom and right. */
const TANK_SUNKEN_FRAME = '#a0a0a0 #ffffff #ffffff #a0a0a0';

/**
 * A scale label's text with each minus sign drawn as a solid rule in
 * `color`, a hyphen's width and about its stroke high (one pixel at 8 px):
 * at a small size the hyphen's glyph blurs to a pale dot, and "-100" would
 * read "100". The text itself is kept ("-100"; ND-104).
 */
function scaleLabelText(text: string, font: number, color: string): React.ReactNode {
  if (!text.includes('-')) return text;
  return text.split('-').flatMap((part, i) =>
    i === 0
      ? [part]
      : [
          <i
            key={i}
            className="carbon-pv-tank__minus"
            style={{
              display: 'inline-block',
              width: Math.max(3, Math.round(font * 0.4)),
              height: 0,
              borderTopWidth: Math.max(1, Math.round(font * 0.07)),
              borderTopStyle: 'solid',
              borderTopColor: color,
              verticalAlign: 'middle',
              overflow: 'hidden',
              fontSize: 0,
              color: 'transparent',
              fontStyle: 'normal',
            }}
          >
            -
          </i>,
          part,
        ]
  );
}

/**
 * PVTank — a tank filled to the channel's value within its range (Phoebus
 * tank, caQtDM caThermo/caLinearGauge): `fillColor` over `emptyColor`, on
 * `backgroundColor`, with a scale of round values in `foregroundColor` beside
 * it (`scaleVisible` not false; `oppositeScaleVisible` on the other side too)
 * whose labels take the widget's number format (`gaugeFormat` when stated:
 * gaugeNumberText), at every k-th tick where all
 * of them would overlap along the bar (labelStride). Without tick counts the
 * scale is caThermo's Qwt scale: a backbone along the bar with major, medium
 * and minor marks at Qwt's ticks (thermoTicks). `scaleDivisions` ticks the
 * range at that many equal steps and `scaleMinorDivisions` splits each step
 * into that many minor ones, with caLinearGauge's shorter marks and no
 * backbone. The labels take the node's font, shrunk (not below 8 px) to fit
 * beside the bar's pipe; the tank clips everything it draws to its box. The
 * pipe is square, in `barOutlineColor` when stated, else in QwtThermo's 1 px
 * sunken frame, and `showReferenceMarker` draws a line across it at `reference`.
 *
 * The bar fills from the bottom, or from the left when horizontal
 * (`orientation`); `fillReversed` from the top or the right. `fillMode` says
 * what is filled: from the minimum (the default), from 0, from `reference`,
 * from the middle of the range, the whole bar with a marker at the value, or
 * only a narrow band at the value. `zones` colours the fill by alarm zone,
 * from the channel's alarm limits or the stated ones (zones.ts), and
 * `alarmSensitiveContent` (the IR's `alarmSensitive`) fills with the
 * severity colour, white while disconnected. Without a state it shows no
 * level.
 *
 * `showValue` writes the value on the bar with the scale labels' formatter
 * (gaugeNumberText), as caThermo's paintValue prints setScaleLabel(value())
 * (cathermo.cpp:494-519): centred on a horizontal bar; on a vertical one
 * turned 270°, along the bar's middle, across it centred when the scale is
 * on the right only and against its left edge otherwise; in
 * `foregroundColor` and the node's font. `peakDecayTime` (seconds) draws
 * caThermo's decaying peak on a vertical bar (usePeakLevel): a 2 px line at
 * the level the value fell from, falling to the value, in `foregroundColor`
 * lightened as QColor::lighter() does (qwt_thermo_marker_61.cpp:690-706); a
 * horizontal bar ignores it.
 *
 * A tank with `scaleDivisions` is drawn by LinearGauge, any other by TankBar.
 */
export function CarbonPVTank(rendered: WidgetRendererProps) {
  return stepCount(rendered.props.scaleDivisions) !== undefined ? (
    <LinearGauge {...rendered} />
  ) : (
    <TankBar {...rendered} />
  );
}

/** The tank without `scaleDivisions`: caThermo, and the plain tank. */
function TankBar({ layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const nostate = noState(props.pvName, pv, isEditing);
  // caThermo's range stated high to low is QwtThermo's inverted scale: the
  // stated minimum at the bottom (left), the fill from the other end
  // (qwt_thermo_marker.cpp:657-737).
  const { min, max, flipped } = levelRange(props, pv, props.tankLook === 'qwt');
  const horizontal = props.orientation === 'horizontal';
  const reversed = (props.fillReversed === true) !== flipped;
  const log = props.logScale === true;
  const mode = tankFillMode(props);
  const value = pv.connected && typeof pv.value === 'number' ? pv.value : undefined;
  const fraction = value === undefined ? undefined : levelFraction(value, min, max, log);
  useLiveDisplay(
    props.pvName,
    props.showValue === true && value !== undefined && !nostate
      ? gaugeNumberText(value, props, pv.precision)
      : undefined
  );
  const authoredFont = typeof props.fontSize === 'number' ? props.fontSize : 11;
  const fg = styleProp(props.foregroundColor) ?? 'var(--cds-text-primary, #161616)';
  // `scaleMinorDivisions` minor steps in each major one (5 px major, 3 px
  // minor marks); a tank that states `scaleDivisions` is a LinearGauge.
  // Without it, caThermo's Qwt scale (thermoTicks): a backbone along the bar
  // with 8 px major, 6 px medium and 4 px minor marks.
  const minorSteps = stepCount(props.scaleMinorDivisions);
  // caQtDM's look (runtime look `tankLook: 'qwt'`, caQtDM screens only); a
  // tank from any other source draws its labels alone.
  const qwt = props.tankLook === 'qwt';
  const thermo = minorSteps !== undefined || !qwt ? undefined : thermoTicks(min, max, log);
  const ticks = thermo?.major ?? scaleTicks(min, max);
  const marks: { t: number; size: number; cls: string }[] = thermo
    ? [
        ...thermo.major.map((t) => ({ t, size: 8, cls: 'carbon-pv-tank__tick' })),
        ...thermo.medium.map((t) => ({ t, size: 6, cls: 'carbon-pv-tank__medium-tick' })),
        ...thermo.minor.map((t) => ({ t, size: 4, cls: 'carbon-pv-tank__minor-tick' })),
      ]
    : minorSteps === undefined
      ? []
      : [
          ...ticks.map((t) => ({ t, size: 5, cls: 'carbon-pv-tank__tick' })),
          ...minorTicks(ticks, minorSteps).map((t) => ({
            t,
            size: 3,
            cls: 'carbon-pv-tank__minor-tick',
          })),
        ];
  // A label stands clear of the marks: Qwt's 8 px major mark and 4 px spacing
  // past the 1 px backbone; caLinearGauge's 5 px mark and a 1 px gap.
  const qwtOffset = thermo
    ? 13
    : minorSteps !== undefined
      ? horizontal
        ? 8
        : 9
      : horizontal
        ? 2
        : 3;
  // caThermo's labels are Qwt's, QLocale().toString(value) (the %g of the
  // tick, qwt_abstract_scale_draw.cpp:375-378): caThermo has no scale draw of
  // its own, its format writes only the value text (cathermo.cpp:495-522,
  // 558-585). A tank from another source labels in its own format.
  const label = (t: number) =>
    qwt ? sliderScaleLabel(t) : gaugeNumberText(t, props, pv.precision);
  const peak = usePeakLevel(
    horizontal ? undefined : value,
    horizontal ? undefined : peakDecaySeconds(props.peakDecayTime),
    Math.abs(max - min)
  );

  const zones =
    zoneMode(props) === 'none'
      ? undefined
      : resolveZones(props, { min, max }, pv.alarmLimits, profile.alarmPalette);
  const zoned = zones !== undefined && zones.mode !== 'value';
  const alarmSensitive = props.alarmSensitiveContent === true;
  // Disconnected, an alarm-sensitive tank is white across the whole bar. With
  // the source look `disconnectedLook: 'white'` (caThermo) every colour mode
  // is, its face too: setAlarmColors(NOTCONNECTED) -> setColors(white, white,
  // white) (cathermo.cpp:315-325, caqtdm_lib.cpp:5774).
  const lost = !pv.connected && !isEditing && Boolean(props.pvName);
  const lostWhite = lost && props.disconnectedLook === 'white';
  const whiteout = lost && (alarmSensitive || lostWhite);
  const solid = alarmSensitive
    ? alarmFillColor(pv.severity, profile.alarmPalette)
    : (zones?.colorFor(value) ?? styleProp(props.fillColor) ?? '#0000ff');

  // With a scale, the bar keeps caThermo's pipe width across where the
  // labels leave it the room (cathermo.cpp:431,456: two fifths of the box
  // less 4 px).
  const scales =
    (props.scaleVisible !== false ? 1 : 0) + (props.oppositeScaleVisible === true ? 1 : 0);
  const scaled = scales > 0;
  const across = horizontal ? layout.height : layout.width;
  const length = horizontal ? layout.width : layout.height;
  const thermoPipe = scaled ? Math.max(0, Math.floor((across * 2) / 5) - 4) : 0;
  // The labels' font: the node's, shrunk so the labels fit beside the pipe
  // (caThermo fits its font to the room the scale has, cathermo.cpp:426-474),
  // never below 8 px (ND-64).
  const room = (across - 4 - thermoPipe) / Math.max(1, scales) - qwtOffset;
  const need = horizontal
    ? 1.2 * authoredFont
    : Math.max(0, ...ticks.map((t) => labelBox(label(t), authoredFont, 0, 0).w));
  let fontSize =
    qwt && scaled && need > room && need > 0
      ? Math.max(LABEL_FLOOR_PX, Math.floor(((authoredFont * Math.max(0, room)) / need) * 2) / 2)
      : authoredFont;
  // Along a horizontal bar each label also fits its share of the length, as
  // caLinearGauge shares its labels out (cagauge.cpp:371-380), so the bar
  // between the end labels keeps its room.
  if (qwt && scaled && horizontal && ticks.length > 0) {
    const widest = Math.max(0, ...ticks.map((t) => labelBox(label(t), authoredFont, 0, 0).w));
    const share = length / ticks.length;
    if (widest > share) {
      fontSize = Math.min(
        fontSize,
        Math.max(LABEL_FLOOR_PX, Math.floor(((authoredFont * share) / widest) * 2) / 2)
      );
    }
  }
  // Where even the fitted font leaves the scale too little room for Qwt's
  // gap and a label, the labels move in toward the marks (never onto them,
  // 9 px off the bar at least), then the pipe gives up room (down to 4 px),
  // so every label ends whole inside the box (ND-104). A label that still
  // has no room is left out, its mark kept: no label is ever cut.
  const markEnd = thermo ? 9 : minorSteps !== undefined ? 6 : 0;
  const labelExtent = horizontal
    ? Math.ceil(fontSize)
    : Math.ceil(need * (fontSize / authoredFont)) + 1;
  const perScale = (across - 4 - thermoPipe) / Math.max(1, scales);
  const labelOffset =
    qwt && scaled
      ? Math.max(
          Math.min(qwtOffset, markEnd),
          Math.min(qwtOffset, Math.floor(perScale - labelExtent))
        )
      : qwtOffset;
  const scaleSize = labelExtent + labelOffset;
  const pipe =
    qwt && scaled
      ? Math.max(Math.min(4, thermoPipe), Math.min(thermoPipe, across - 4 - scales * scaleSize))
      : thermoPipe;
  const labelsFit = !(qwt && scaled) || across - 4 - pipe >= scales * scaleSize;
  // The bar is inset so the labels at its ends stay in the box, as Qt's
  // QwtThermo and Phoebus's tank keep them: across, by half the wider end
  // label (about 0.6 em a character); down, by half a line.
  const ends = ticks.length === 0 ? [] : [ticks[0]!, ticks[ticks.length - 1]!];
  const endInset = !scaled
    ? 0
    : horizontal
      ? Math.ceil(Math.max(0, ...ends.map((t) => label(t).length)) * fontSize * 0.3)
      : Math.ceil(fontSize / 2);
  // Every k-th tick is labelled where all their labels would overlap along
  // the bar (labelStride).
  const run = Math.max(0, length - 2 * Math.max(2, endInset));
  const stride = labelStride(
    ticks.map((t) => {
      const at = levelFraction(t, min, max, log) * run;
      return labelBox(label(t), fontSize, horizontal ? at : 0, horizontal ? 0 : at);
    })
  );
  // A tick mark sits at the scale's edge next to the bar.
  const mark = (t: number, size: number, cls: string, side: 'start' | 'end') => {
    const f = levelFraction(t, min, max, log);
    const at = `${(reversed ? 1 - f : f) * 100}%`;
    const edge = horizontal
      ? side === 'start'
        ? 'bottom'
        : 'top'
      : side === 'start'
        ? 'right'
        : 'left';
    return (
      <div
        key={`${cls}-${t}`}
        className={cls}
        style={{
          position: 'absolute',
          backgroundColor: fg,
          [edge]: 0,
          ...(horizontal
            ? { left: at, width: 1, height: size, transform: 'translateX(-50%)' }
            : { bottom: at, height: 1, width: size, transform: 'translateY(50%)' }),
        }}
      />
    );
  };
  const scale = (side: 'start' | 'end') => (
    <div
      className="carbon-pv-tank__scale"
      style={{
        position: 'relative',
        flex: !qwt
          ? horizontal
            ? `0 1 ${fontSize + 6}px`
            : `0 1 ${fontSize * 3}px`
          : `0 0 ${scaleSize}px`,
        minWidth: 0,
        minHeight: 0,
        color: fg,
        fontSize,
        lineHeight: 1,
      }}
    >
      {thermo && (
        <div
          className="carbon-pv-tank__backbone"
          style={{
            position: 'absolute',
            backgroundColor: fg,
            ...(horizontal
              ? { left: 0, right: 0, height: 1, [side === 'start' ? 'bottom' : 'top']: 0 }
              : { top: 0, bottom: 0, width: 1, [side === 'start' ? 'right' : 'left']: 0 }),
          }}
        />
      )}
      {marks.map(({ t, size, cls }) => mark(t, size, cls, side))}
      {ticks.map((t, i) => {
        if (i % stride !== 0 || !labelsFit) return null;
        const f = levelFraction(t, min, max, log);
        const at = `${(reversed ? 1 - f : f) * 100}%`;
        return (
          <span
            key={t}
            style={{
              position: 'absolute',
              whiteSpace: 'nowrap',
              ...(horizontal
                ? {
                    left: at,
                    transform: 'translateX(-50%)',
                    [side === 'start' ? 'bottom' : 'top']: labelOffset,
                  }
                : {
                    bottom: at,
                    transform: 'translateY(50%)',
                    [side === 'start' ? 'right' : 'left']: labelOffset,
                  }),
            }}
          >
            {qwt ? scaleLabelText(label(t), fontSize, fg) : label(t)}
          </span>
        );
      })}
    </div>
  );

  // caQtDM's gauge reference marker: a line across the bar at `reference`.
  const referenceAt =
    props.showReferenceMarker === true && typeof props.reference === 'number'
      ? levelFraction(props.reference, min, max, log)
      : undefined;
  const outline = styleProp(props.barOutlineColor);

  let fill: CSSProperties | undefined;
  let markerAt: number | undefined;
  if (whiteout) {
    fill = { ...tankRun(0, 1, horizontal, reversed), backgroundColor: '#ffffff' };
  } else if (fraction !== undefined && !nostate) {
    if (mode === 'marker') {
      fill = { ...tankBand(fraction, 4, horizontal, reversed), backgroundColor: solid };
    } else {
      const start = mode === 'whole' ? 0 : tankFillStart(mode, props, min, max, log);
      const end = mode === 'whole' ? 1 : fraction;
      const from = Math.min(start, end);
      const to = Math.max(start, end);
      fill = zoned
        ? {
            ...tankRun(0, 1, horizontal, reversed),
            backgroundImage: tankZoneGradient(zones, min, max, log, horizontal, reversed),
            clipPath: tankClip(from, to, horizontal, reversed),
          }
        : { ...tankRun(from, to, horizontal, reversed), backgroundColor: solid };
      if (mode === 'whole') markerAt = fraction;
    }
  }

  return (
    <div
      className="carbon-pv-tank"
      {...noStateAttr(nostate)}
      style={{
        width: layout.width,
        height: layout.height,
        display: 'flex',
        flexDirection: horizontal ? 'column' : 'row',
        boxSizing: 'border-box',
        padding: horizontal ? `2px ${Math.max(2, endInset)}px` : `${Math.max(2, endInset)}px 2px`,
        position: 'relative',
        // Everything the tank draws stays in its box (Qt clips to the widget).
        overflow: 'hidden',
        backgroundColor: lostWhite
          ? '#ffffff'
          : (styleProp(props.backgroundColor) ?? 'transparent'),
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
    >
      {scaled && (
        // QwtThermo runs its end labels to the widget's edge
        // (cathermo.cpp:257-293): the cue keeps a clear pixel round them and
        // the pipe, up to 2 px past the box (ND-111).
        <CueBox
          box={{ x0: -2, y0: -2, x1: layout.width + 2, y1: layout.height + 2 }}
          shape={{ x0: 0, y0: 0, x1: layout.width, y1: layout.height }}
          drawn=".carbon-pv-tank__body, .carbon-pv-tank__backbone, .carbon-pv-tank__tick, .carbon-pv-tank__medium-tick, .carbon-pv-tank__minor-tick"
          glyphs=".carbon-pv-tank__scale > span"
        />
      )}
      {props.scaleVisible !== false && scale('start')}
      <div
        className="carbon-pv-tank__body"
        style={{
          position: 'relative',
          flex: '1 1 auto',
          minWidth: horizontal ? 0 : pipe,
          minHeight: horizontal ? pipe : 0,
          overflow: 'hidden',
          backgroundColor: styleProp(props.emptyColor) ?? '#c0c0c0',
          boxSizing: 'border-box',
          // caQtDM's pipe is square, in `barOutlineColor` when stated, else in
          // QwtThermo's 1 px sunken panel (qDrawShadePanel: dark top and left,
          // light bottom and right, qwt_thermo_marker_61.cpp:342). Any other
          // tank keeps its rounded bar, outlined only in `barOutlineColor`.
          ...(qwt ? {} : { borderRadius: 4 }),
          ...(outline !== undefined
            ? { border: `1px solid ${outline}` }
            : qwt
              ? { borderStyle: 'solid', borderWidth: 1, borderColor: TANK_SUNKEN_FRAME }
              : {}),
        }}
      >
        {fill !== undefined && (
          <div className="carbon-pv-tank__fill" style={{ position: 'absolute', ...fill }} />
        )}
        {markerAt !== undefined && (
          <div
            className="carbon-pv-tank__marker"
            style={{
              position: 'absolute',
              ...tankBand(markerAt, 2, horizontal, reversed),
              backgroundColor: fg,
            }}
          />
        )}
        {referenceAt !== undefined && (
          <div
            className="carbon-pv-tank__reference"
            style={{
              position: 'absolute',
              ...tankBand(referenceAt, 2, horizontal, reversed),
              backgroundColor: fg,
            }}
          />
        )}
        {peak !== undefined && !nostate && (
          <div
            className="carbon-pv-tank__peak"
            style={{
              position: 'absolute',
              ...tankBand(levelFraction(peak, min, max, log), 2, false, reversed),
              backgroundColor: shadeColor(fg, true, 150),
            }}
          />
        )}
        {props.showValue === true && value !== undefined && !nostate && (
          <div
            className="carbon-pv-tank__value-box"
            style={{
              position: 'absolute',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              // Vertical: a strip one line wide at the bar's left edge, or the
              // whole bar when the scale is on the right only (cathermo.cpp:501-519).
              ...(horizontal ||
              (props.scaleVisible === false && props.oppositeScaleVisible === true)
                ? { inset: 0 }
                : { left: 0, top: 0, bottom: 0, width: Math.ceil(fontSize * 1.2) }),
            }}
          >
            <span
              className="carbon-pv-tank__value"
              style={{
                whiteSpace: 'nowrap',
                color: fg,
                fontSize,
                lineHeight: `${Math.ceil(fontSize * 1.2)}px`,
                ...textFace(props),
                ...(horizontal ? {} : { transform: 'rotate(270deg)' }),
              }}
            >
              {gaugeNumberText(value, props, pv.precision)}
            </span>
          </div>
        )}
      </div>
      {props.oppositeScaleVisible === true && scale('end')}
    </div>
  );
}

/**
 * PVThermometer — a tube over a bulb, filled in `fillColor` from the bulb up
 * to the channel's value within its range (the channel's limits when it
 * states them and `limitsFromPV` is not false, else `minValue`/`maxValue`).
 * Without a state the tube is empty.
 */
export function CarbonPVThermometer({ layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const nostate = noState(props.pvName, pv, isEditing);
  const { min, max } = levelRange(props, pv);
  const value = pv.connected && typeof pv.value === 'number' ? pv.value : undefined;
  const fraction =
    value === undefined || nostate ? undefined : levelFraction(value, min, max, false);
  const fill = styleProp(props.fillColor) ?? '#3cff3c';
  const bulb = Math.min(layout.width, layout.height / 3);
  const tube = bulb / 2;
  const edge = '1px solid var(--cds-border-strong, #8d8d8d)';

  return (
    <div
      className="carbon-pv-thermometer"
      {...noStateAttr(nostate)}
      style={{
        width: layout.width,
        height: layout.height,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        boxSizing: 'border-box',
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
    >
      <div
        className="carbon-pv-thermometer__tube"
        style={{
          position: 'relative',
          flex: '1 1 auto',
          width: tube,
          marginBottom: -tube / 2,
          border: edge,
          borderBottom: 'none',
          borderRadius: `${tube / 2}px ${tube / 2}px 0 0`,
          overflow: 'hidden',
          boxSizing: 'border-box',
          backgroundColor: 'var(--cds-layer, #f4f4f4)',
        }}
      >
        {fraction !== undefined && (
          <div
            className="carbon-pv-thermometer__fill"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: `${fraction * 100}%`,
              backgroundColor: fill,
            }}
          />
        )}
      </div>
      <div
        style={{
          flex: `0 0 ${bulb}px`,
          width: bulb,
          borderRadius: '50%',
          border: edge,
          boxSizing: 'border-box',
          backgroundColor: fraction !== undefined ? fill : 'transparent',
        }}
      />
    </div>
  );
}
