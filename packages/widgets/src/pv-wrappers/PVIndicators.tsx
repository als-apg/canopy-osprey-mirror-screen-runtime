// The state lamps: LED, multi-state LED and byte indicator.

import { useState, useCallback, useEffect, useId } from 'react';
import type { CSSProperties } from 'react';
import { usePV } from '@slaclab/canopy-react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { useRenderProfile } from '../renderMode.js';
import { useLiveDisplay } from '../record/liveRegistry.js';
import { bitIsSet, widgetBit } from './bits.js';
import { styleProp } from '../shared/styleProp.js';
import { noState, noStateAttr, askedAlarmFrame, labelStyle } from './widgetCommon.js';

/**
 * A 50%-alpha glow of `color`. A literal hex keeps the absolute path: an existing hex
 * alpha is dropped before `80` is appended. A `var()` or `light-dark()` colour (a resolved
 * colour role) cannot take a hex suffix, so it is mixed with transparent instead.
 */
export function glowColor(color: string): string {
  if (/^\s*(var|light-dark)\(/i.test(color)) {
    return `color-mix(in srgb, ${color} 50%, transparent)`;
  }
  if (/^#[0-9a-f]{8}$/i.test(color)) return `${color.slice(0, 7)}80`;
  if (/^#[0-9a-f]{4}$/i.test(color)) return `${color.slice(0, 4)}80`;
  return `${color}80`;
}

/** PVLed — Custom LED indicator (no Carbon equivalent) */
export function CarbonPVLed({ layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const nostate = noState(props.pvName, pv, isEditing);
  // An LED on one bit (`bit`) shows that bit; without one, the whole value.
  const bit = widgetBit(props);
  const isOn =
    pv.connected &&
    (bit !== undefined
      ? bitIsSet(pv.value, bit)
      : typeof pv.value === 'number'
        ? pv.value !== 0
        : Boolean(pv.value));
  const onColor = (props.onColor as string) ?? '#24a148';
  const offColor = (props.offColor as string) ?? '#525252';
  const color = isOn ? onColor : offColor;
  const size = Math.min(layout.width, layout.height);

  if (nostate) {
    // No state: an unfilled ring, never the off colour.
    return (
      <div
        className="carbon-pv-led"
        data-pv-nostate="true"
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          backgroundColor: 'transparent',
          border: '1px solid var(--cds-border-subtle, #8d8d8d)',
          boxSizing: 'border-box',
        }}
      />
    );
  }

  return (
    <div
      className="carbon-pv-led"
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        backgroundColor: color,
        boxShadow: isOn
          ? `0 0 ${size / 2}px ${glowColor(color)}, inset 0 -2px 4px rgba(0,0,0,0.3)`
          : 'inset 0 2px 4px rgba(0,0,0,0.4)',
        transition: 'background-color 0.2s, box-shadow 0.2s',
        border: `1px solid rgba(255,255,255,0.1)`,
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
    >
      {/* Highlight reflection */}
      <div
        style={{
          width: size * 0.35,
          height: size * 0.35,
          borderRadius: '50%',
          background: `radial-gradient(circle, rgba(255,255,255,${isOn ? 0.4 : 0.15}) 0%, transparent 70%)`,
          position: 'relative',
          top: size * 0.12,
          left: size * 0.15,
        }}
      />
    </div>
  );
}

/** One state of a multi-state LED: the value it shows for, its label and colour. */
interface LedState {
  value: number;
  label: string;
  color: string | undefined;
}

/** The `states` prop's well-formed entries, in order. */
function ledStates(v: unknown): LedState[] {
  if (!Array.isArray(v)) return [];
  const out: LedState[] = [];
  for (const item of v) {
    if (item === null || typeof item !== 'object') continue;
    const { value, label, color } = item as Record<string, unknown>;
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    out.push({ value, label: typeof label === 'string' ? label : '', color: styleProp(color) });
  }
  return out;
}

/**
 * A channel value as the whole number a multi-state LED compares with its
 * states: a number's integer part, a boolean as 0/1, an enum string as its
 * index (else the number it spells); anything else has none.
 */
function stateNumber(value: unknown, choices: readonly string[] | undefined): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.trunc(value) : undefined;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string') {
    const index = choices?.indexOf(value) ?? -1;
    if (index >= 0) return index;
    const n = value.trim() === '' ? NaN : Number(value);
    return Number.isFinite(n) ? Math.trunc(n) : undefined;
  }
  return undefined;
}

/**
 * Reports one channel's alarm severity up by index: 0 to 3 while it has a
 * value, 4 (no value, Phoebus's UNDEFINED) without one. Renders nothing; a
 * component per channel keeps the hook count constant.
 */
function SeverityReporter({
  index,
  channel,
  onSeverity,
}: {
  index: number;
  channel: string;
  onSeverity: (index: number, severity: number) => void;
}): null {
  const pv = usePV(channel);
  const severity = pv.connected ? Math.min(3, Math.max(0, pv.severity)) : 4;
  useEffect(() => onSeverity(index, severity), [index, severity, onSeverity]);
  return null;
}

/** The `severity_channels` prop: the non-empty channel names, in order. */
function severityChannels(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((c): c is string => typeof c === 'string' && c !== '') : [];
}

/** Phoebus's fallback colour (the INVALID alarm colour) and label. */
const LED_FALLBACK_COLOR = '#ff00ff';

const LED_FALLBACK_LABEL = 'Err';

/**
 * PVMultiStateLed — an LED with one colour and label per value: the state
 * whose `value` equals the channel's whole value, else `fallbackColor` and
 * `fallbackLabel`. It fills its box as an ellipse (`square`: a rectangle),
 * outlined in `lineColor`, with the label centred in `foregroundColor`.
 * With `gradient` (caLed's gradientEnabled) the fill is caLed's radial
 * gradient in the state's colour (see {@link LedGradient}); without it, flat.
 * Without a state (no channel) it is a white lamp in its outline, as caLed
 * paints a lost lamp, with no label.
 */
export function CarbonPVMultiStateLed({ layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  // An id usable in `url(#…)`: React's own ids carry characters it would need escaped.
  const gradientId = `led-gradient-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  // With `severity_channels` the LED's value is the highest alarm severity
  // of those channels (Phoebus's highestSeverity formula), not a PV's value.
  const channels = severityChannels(props.severity_channels);
  const [severities, setSeverities] = useState<Record<number, number>>({});
  const onSeverity = useCallback(
    (index: number, severity: number) =>
      setSeverities((prev) => (prev[index] === severity ? prev : { ...prev, [index]: severity })),
    []
  );
  const reported = channels.map((_c, i) => severities[i]);
  const highest = reported.every((v) => v !== undefined)
    ? Math.max(...(reported as number[]))
    : undefined;
  const nostate =
    channels.length > 0
      ? !isEditing && (highest === undefined || reported.every((v) => v === 4))
      : noState(props.pvName, pv, isEditing);
  const states = ledStates(props.states);
  const number = channels.length > 0 ? highest : stateNumber(pv.value, pv.enumChoices);
  const state = isEditing
    ? states[0]
    : number === undefined
      ? undefined
      : states.find((s) => s.value === number);
  const color = state
    ? (state.color ?? LED_FALLBACK_COLOR)
    : (styleProp(props.fallbackColor) ?? LED_FALLBACK_COLOR);
  const label = state
    ? state.label
    : typeof props.fallbackLabel === 'string'
      ? props.fallbackLabel
      : LED_FALLBACK_LABEL;
  // The state's label is the lamp's text of its value; a lamp with no label
  // for any state shows the value by colour alone.
  const labelled = label !== '' || states.some((s) => s.label !== '');
  useLiveDisplay(props.pvName, channels.length === 0 && !nostate && labelled ? label : undefined);
  const shape: CSSProperties = {
    width: layout.width,
    height: layout.height,
    borderRadius: props.square === true ? 0 : '50%',
    boxSizing: 'border-box',
  };

  const reporters = channels.map((channel, i) => (
    <SeverityReporter key={i} index={i} channel={channel} onSeverity={onSeverity} />
  ));
  // The frame follows the channels' highest severity, else the PV's.
  const frameSeverity =
    channels.length > 0 ? (Math.min(3, highest ?? 0) as AlarmSeverity) : pv.severity;

  const lineColor = styleProp(props.lineColor) ?? 'rgba(50, 50, 50, 0.7)';
  if (nostate) {
    // No state: the lamp in the lost state, as caLed paints it (white with
    // its rim, caled.cpp:106-109): a lamp, never a state's colour and never an
    // empty slot. Flat and unpositioned, so the renderer's dashed
    // disconnected cue round the box stays on top of it; no label. A square
    // lamp lies one pixel inside its box: its rim on the box's outer pixel
    // would fill the gaps of the cue's dashes there and read as a solid line.
    const inset = props.square === true ? 1 : 0;
    return (
      <div
        className="carbon-pv-multi-state-led"
        data-pv-nostate="true"
        data-led-lost=""
        style={{
          ...shape,
          ...(inset > 0
            ? {
                margin: inset,
                width: Math.max(0, layout.width - 2 * inset),
                height: Math.max(0, layout.height - 2 * inset),
              }
            : {}),
          backgroundColor: '#ffffff',
          border: `1px solid ${lineColor}`,
        }}
      >
        {reporters}
      </div>
    );
  }

  const gradient = props.gradient === true;
  return (
    <div
      className="carbon-pv-multi-state-led"
      style={{
        ...shape,
        backgroundColor: gradient ? 'transparent' : color,
        border: `1px solid ${lineColor}`,
        ...(gradient ? { position: 'relative' as const } : {}),
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        color: styleProp(props.foregroundColor) ?? '#000000',
        fontSize: typeof props.fontSize === 'number' ? props.fontSize : undefined,
        whiteSpace: 'nowrap',
        ...askedAlarmFrame(props, frameSeverity, profile),
      }}
    >
      {gradient ? (
        <>
          <LedGradient
            id={gradientId}
            width={Math.max(0, layout.width - 2)}
            height={Math.max(0, layout.height - 2)}
            color={color}
            rim={lineColor}
            linear={props.gradientStyle === 'linear'}
          />
          <span style={{ position: 'relative' }}>{label}</span>
        </>
      ) : (
        label
      )}
      {reporters}
    </div>
  );
}

/**
 * caLed's radial gradient (ELed::paintEvent, gradientEnabled, not linear):
 * centred in the box with radius 0.45 of its short side, its focus half a
 * radius up and left of the centre; white at 0.10, the LED colour at 0.95 and
 * the border colour from 1 outwards. SVG's focal radial gradient is Qt's
 * QRadialGradient(center, radius, focalPoint). Drawn behind the label, over
 * the whole inner box (the LED's own outline clips it to its shape).
 * `linear` (gradientStyle) is caLed's linear gradient instead, along the
 * box's diagonal from the top-left to the bottom-right corner with the same
 * stops (QLinearGradient(rect.topLeft(), rect.bottomRight()),
 * eled.cpp:119-131), whatever the LED's shape.
 */
function LedGradient({
  id,
  width,
  height,
  color,
  rim,
  linear = false,
}: {
  id: string;
  width: number;
  height: number;
  color: string;
  rim: string;
  linear?: boolean;
}) {
  const r = 0.45 * Math.min(width, height);
  return (
    <svg
      aria-hidden="true"
      width={width}
      height={height}
      style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}
    >
      <defs>
        {linear ? (
          <linearGradient
            id={id}
            gradientUnits="userSpaceOnUse"
            x1={0}
            y1={0}
            x2={width}
            y2={height}
          >
            <stop offset="0.1" stopColor="#ffffff" />
            <stop offset="0.95" stopColor={color} />
            <stop offset="1" stopColor={rim} />
          </linearGradient>
        ) : (
          <radialGradient
            id={id}
            gradientUnits="userSpaceOnUse"
            cx={width / 2}
            cy={height / 2}
            r={r}
            fx={0.5 * (width - r)}
            fy={0.5 * (height - r)}
          >
            <stop offset="0.1" stopColor="#ffffff" />
            <stop offset="0.95" stopColor={color} />
            <stop offset="1" stopColor={rim} />
          </radialGradient>
        )}
      </defs>
      <rect width={width} height={height} fill={`url(#${id})`} />
    </svg>
  );
}

/**
 * Phoebus's weighed brightness of a colour (`org.phoebus.ui.javafx.Brightness`), channels
 * 0..1; `undefined` for a colour that is not a literal hex or `rgb()`.
 */
export function brightnessOf(color: string): number | undefined {
  let rgb: number[] | undefined;
  const hex = /^#([0-9a-f]{3,8})$/i.exec(color.trim());
  if (hex) {
    const h = hex[1];
    if (h.length === 3 || h.length === 4) rgb = [0, 1, 2].map((i) => parseInt(h[i] + h[i], 16));
    else if (h.length === 6 || h.length === 8)
      rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else {
    const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(color.trim());
    if (fn) rgb = [fn[1], fn[2], fn[3]].map(Number);
  }
  if (!rgb) return undefined;
  return (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 255;
}

/** Brightness differences below this are similar; an LED above BRIGHT is bright. */
const BRIGHTNESS_SIMILAR = 350;

const BRIGHTNESS_BRIGHT = 410;

/**
 * The colour of a label drawn over a square LED: its own, unless LED and text have a
 * similar brightness, then black on a bright LED and white on a dark one.
 */
function labelOnLed(text: string | undefined, led: string): string | undefined {
  const ledBrightness = brightnessOf(led);
  const textBrightness = brightnessOf(text ?? '#000000');
  if (ledBrightness === undefined || textBrightness === undefined) return text;
  if (Math.abs(textBrightness - ledBrightness) >= BRIGHTNESS_SIMILAR) return text;
  return ledBrightness > BRIGHTNESS_BRIGHT ? '#000000' : '#ffffff';
}

const px = (n: number) => `${n}px`;

/** Space between a round LED and its label. */
const LABEL_GAP = 4;

/** Whether two lists of bit names hold the same names in the same order. */
function sameNames(a: readonly string[], b: readonly string[] | undefined): boolean {
  return b !== undefined && a.length === b.length && a.every((name, i) => name === b[i]);
}

/** How a `pv-byte-led` draws each bit's cell (`cellStyle`). */
type ByteCellStyle = 'glow' | 'outlined' | 'sunken';

/**
 * The border of an `outlined` or `sunken` cell, never a glow: caByte's 1 px black pen, or
 * the 1 px sunken panel of caBitnames' cells (shadow on top/left, light on bottom/right).
 */
const CELL_BORDER: Record<Exclude<ByteCellStyle, 'glow'>, CSSProperties> = {
  outlined: { border: '1px solid #000000', boxShadow: 'none' },
  sunken: {
    borderStyle: 'solid',
    borderWidth: '1px',
    borderColor: '#808080 #ffffff #ffffff #808080',
    boxShadow: 'none',
  },
};

/**
 * PVByteIndicator — one LED per bit of the PV value, laid out as Phoebus's ByteMonitor:
 * `numBits` equal cells along a row (or a column when `orientation` is vertical), the
 * start bit first unless `bigEndian`. A square LED fills its cell; a round one is a
 * circle at the cell's top-left corner, as wide as the cell in a row and as tall in a
 * column. `labels[k]` names the bit at `startBit + k`: centred over a square LED, or
 * 4 px beside a round one (below it, reading upward, in a row; right of it in a column).
 *
 * Without static `labels`, a `labelsChannel` names the bits as caQtDM's caBitnames does:
 * the enum state labels of that channel, indexed by absolute bit (`startBit + k`,
 * `cabitnames.cpp:75-84`); a bit beyond the label count shows its bit number and an empty
 * label shows empty. A names channel that never connected shows bit numbers; one lost
 * after it answered keeps its last labels (`cabitnames.cpp:41-46`). Neither draws the
 * no-state look: that follows `pvName` alone.
 *
 * `cellStyle` picks how each cell is drawn: `glow` (default) as above; `outlined` puts
 * each LED in a 1 px black outline with no glow, as caQtDM's caByte (`rectangle.cpp:86-91`);
 * `sunken` draws each bit as a 1 px sunken panel (dark top/left, light bottom/right) that
 * fills its cell with the label inside it, as caBitnames (`eflag.cpp:141-147`).
 * `labelAlignment` (`left` | `center` | `right`) aligns each label along its cell; absent,
 * a label sits as described above.
 *
 * Without its channel a `glow` or `outlined` indicator draws unfilled outlines 1 px in
 * from the box edge (the renderer's disconnected cue lies on that edge); a `sunken`
 * one (caBitnames, which draws nothing new when disconnected) keeps its last bits.
 */
export function CarbonPVByteIndicator({ layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const namesChannel =
    typeof props.labelsChannel === 'string' && props.labelsChannel.trim() !== ''
      ? props.labelsChannel
      : undefined;
  const namesPV = usePV(namesChannel);
  // The names last answered: kept through a loss, cleared when the channel changes.
  const answered =
    namesChannel !== undefined && namesPV.connected && Array.isArray(namesPV.enumChoices)
      ? namesPV.enumChoices
      : undefined;
  const [lastNames, setLastNames] = useState<{
    channel: string | undefined;
    names: readonly string[] | undefined;
  }>({ channel: namesChannel, names: answered });
  if (
    lastNames.channel !== namesChannel ||
    (answered !== undefined && !sameNames(answered, lastNames.names))
  ) {
    setLastNames({ channel: namesChannel, names: answered });
  }
  const cellStyle: ByteCellStyle =
    props.cellStyle === 'outlined' || props.cellStyle === 'sunken' ? props.cellStyle : 'glow';
  // The value last read, kept for caBitnames (below).
  const live = pv.connected && typeof pv.value === 'number' ? pv.value : undefined;
  const [lastValue, setLastValue] = useState(live);
  if (live !== undefined && live !== lastValue) setLastValue(live);
  // caBitnames (`sunken`) does nothing when its channel goes
  // (caqtdm_lib.cpp:6692-6693 "// todo"): its last bits and colours stay.
  // caByte (glow, outlined) keeps the no-state outlines below.
  const frozen = noState(props.pvName, pv, isEditing) && cellStyle === 'sunken';
  const nostate = noState(props.pvName, pv, isEditing) && !frozen;
  const value = live ?? (frozen ? (lastValue ?? 0) : 0);
  const numBits = Math.max(1, (props.numBits as number) ?? 8);
  const startBit = (props.startBit as number) ?? 0;
  const bigEndian = (props.bigEndian as boolean) ?? false;
  const onColor = (props.onColor as string) ?? '#24a148';
  const offColor = (props.offColor as string) ?? '#525252';
  // A sunken panel fills its cell, like a square LED, with its label inside it.
  const square = props.square === true || cellStyle === 'sunken';
  const horizontal = props.orientation !== 'vertical';
  const labelAlignment =
    props.labelAlignment === 'left' ||
    props.labelAlignment === 'center' ||
    props.labelAlignment === 'right'
      ? props.labelAlignment
      : undefined;
  const labels = Array.isArray(props.labels) ? (props.labels as unknown[]) : [];
  const staticLabels = labels.length > 0 || namesChannel === undefined;
  const channelNames =
    answered ?? (lastNames.channel === namesChannel ? lastNames.names : undefined);
  const textColor = styleProp(props.foregroundColor);
  const font = labelStyle(props);

  // Without a state the cells stand 1 px in from the box edge, so the
  // renderer's dashed disconnected cue there is not covered by their outlines.
  const inset = nostate ? 1 : 0;
  const boxW = Math.max(0, layout.width - 2 * inset);
  const boxH = Math.max(0, layout.height - 2 * inset);
  const ledW = horizontal ? boxW / numBits : boxW;
  const ledH = horizontal ? boxH : boxH / numBits;
  // Never larger than its cell (Phoebus lets a too-wide circle spill out of a row).
  const diameter = Math.min(ledW, ledH);

  const leds = Array.from({ length: numBits }, (_, i) => {
    // Bit 0 is the LSB. bigEndian renders the high bit first (left or top).
    const index = bigEndian ? numBits - 1 - i : i;
    const on = bitIsSet(value, startBit + index);
    const x = horizontal ? i * ledW : 0;
    const y = horizontal ? 0 : i * ledH;
    const bit = startBit + index;
    let label: unknown;
    if (staticLabels) label = labels[index];
    else if (channelNames !== undefined && bit < channelNames.length) label = channelNames[bit];
    else label = String(bit);
    return { i, index, on, x, y, label: typeof label === 'string' ? label : undefined };
  });

  return (
    <div
      className="carbon-pv-byte"
      {...noStateAttr(nostate || frozen)}
      style={{
        position: 'relative',
        width: layout.width,
        height: layout.height,
        boxSizing: 'border-box',
        ...(inset > 0 ? { border: `${inset}px solid transparent` } : {}),
      }}
    >
      {leds.map(({ i, on, x, y }) => {
        const w = square ? ledW : diameter;
        const h = square ? ledH : diameter;
        const shape = {
          position: 'absolute' as const,
          left: px(x),
          top: px(y),
          width: px(w),
          height: px(h),
          borderRadius: square ? '0px' : '50%',
          boxSizing: 'border-box' as const,
        };
        if (nostate) {
          // No state: unfilled outlines, never the off colour, in a colour that
          // stays visible on a light page (the subtle border all but vanished).
          return (
            <div
              key={i}
              className="carbon-pv-byte__led"
              style={{
                ...shape,
                backgroundColor: 'transparent',
                border: '1px solid var(--cds-border-strong, #8d8d8d)',
              }}
            />
          );
        }
        const color = on ? onColor : offColor;
        if (cellStyle !== 'glow') {
          return (
            <div
              key={i}
              className="carbon-pv-byte__led"
              style={{ ...shape, backgroundColor: color, ...CELL_BORDER[cellStyle] }}
            />
          );
        }
        return (
          <div
            key={i}
            className="carbon-pv-byte__led"
            style={{
              ...shape,
              backgroundColor: color,
              boxShadow: on
                ? `0 0 ${Math.min(w, h) / 3}px ${glowColor(color)}, inset 0 -1px 2px rgba(0,0,0,0.3)`
                : 'inset 0 1px 2px rgba(0,0,0,0.4)',
              border: '1px solid rgba(255,255,255,0.1)',
            }}
          />
        );
      })}
      {leds.map(({ i, on, x, y, label }) => {
        if (label === undefined) return null;
        // Box before rotation: a turned label's width runs up the LED from (left, top).
        let left = x;
        let top = y;
        let width: number;
        let height: number;
        let align: 'left' | 'center' | 'right';
        if (square) {
          [width, height, align] = horizontal ? [ledH, ledW, 'center'] : [ledW, ledH, 'center'];
          if (horizontal) top = y + ledH;
        } else if (horizontal) {
          [width, height, align] = [ledH - diameter - LABEL_GAP, ledW, 'right'];
          top = y + ledH;
        } else {
          [width, height, align] = [ledW - diameter - LABEL_GAP, ledH, 'left'];
          left = x + diameter + LABEL_GAP;
        }
        if (labelAlignment !== undefined) align = labelAlignment;
        if (width <= 0 || height <= 0) return null;
        const color =
          square && !nostate ? labelOnLed(textColor, on ? onColor : offColor) : textColor;
        return (
          <span
            key={`label-${i}`}
            className="carbon-pv-byte__label"
            style={{
              ...font,
              position: 'absolute',
              left: px(left),
              top: px(top),
              width: px(width),
              height: px(height),
              lineHeight: px(height),
              textAlign: align,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              pointerEvents: 'none',
              ...(color !== undefined ? { color } : {}),
              ...(horizontal ? { transform: 'rotate(-90deg)', transformOrigin: '0px 0px' } : {}),
            }}
          >
            {label}
          </span>
        );
      })}
    </div>
  );
}
