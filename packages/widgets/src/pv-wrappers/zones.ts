// The alarm zones a meter or tank draws: `zones`, `zoneLimitsFrom`,
// `zoneLimits` and the three zone colours, resolved against the widget's range
// and the channel's alarm limits. Pure, so the limit rules and the colours are
// tested without rendering.
//
// The limits follow caQtDM's gauge (caqtdm_lib.cpp UpdateGauge, egauge.cpp
// configure): a pair whose low equals its high (EPICS reports 0/0 for unset
// limits) collapses both of its zones to the range ends; then a missing or
// non-finite single limit collapses its own zone to its range end.

import { AlarmSeverity, type PVAlarmLimits } from '@slaclab/canopy-client';
import { alarmFillColor, CARBON_ALARM_PALETTE, type AlarmPalette } from '../alarm.js';

/** How a widget draws its zones. */
export type ZoneMode = 'none' | 'bands' | 'blend' | 'value';

/** Where the zone limits come from. */
export type ZoneLimitsFrom = 'channel' | 'stated' | 'none';

/** The four limits after the collapse rules: every one a finite number. */
export interface ZoneLimits {
  readonly lowAlarm: number;
  readonly lowWarning: number;
  readonly highWarning: number;
  readonly highAlarm: number;
}

/** The range the zones divide. */
export interface ZoneRange {
  readonly min: number;
  readonly max: number;
}

export type ZoneKind = 'alarm' | 'warning' | 'normal';

export interface ZoneColors {
  readonly normal: string;
  readonly warning: string;
  readonly alarm: string;
}

/** One of the five zones, from `from` to `to` inside the range; a collapsed zone has `from === to`. */
export interface ZoneSegment {
  readonly zone: ZoneKind;
  readonly from: number;
  readonly to: number;
  readonly color: string;
}

/** A gradient stop: `at` is the value, `offset` its linear fraction of the range. */
export interface ZoneGradientStop {
  readonly at: number;
  readonly offset: number;
  readonly color: string;
}

export interface ResolvedZones {
  readonly mode: ZoneMode;
  readonly limits: ZoneLimits;
  readonly colors: ZoneColors;
  /** Alarm, warning, normal, warning, alarm, from the range minimum up. */
  readonly segments: readonly ZoneSegment[];
  /** The range ends and the five segment midpoints, as caQtDM's gradient. */
  readonly gradientStops: readonly ZoneGradientStop[];
  /** The colour of the zone `value` is in; undefined when it is not a finite number. */
  colorFor(value: number | null | undefined): string | undefined;
}

type Props = Readonly<Record<string, unknown>>;

const MODES: readonly ZoneMode[] = ['none', 'bands', 'blend', 'value'];

/** The widget's `zones`: one of the four modes, else `none`. */
export function zoneMode(props: Props): ZoneMode {
  const raw = props.zones;
  return MODES.includes(raw as ZoneMode) ? (raw as ZoneMode) : 'none';
}

function zoneLimitsFrom(props: Props): ZoneLimitsFrom {
  const raw = props.zoneLimitsFrom;
  return raw === 'stated' || raw === 'none' ? raw : 'channel';
}

function limitMember(source: unknown, key: keyof PVAlarmLimits): number | null {
  if (source === null || typeof source !== 'object') return null;
  const value = (source as Record<string, unknown>)[key];
  return typeof value === 'number' ? value : null;
}

function finite(value: number | null): value is number {
  return value !== null && Number.isFinite(value);
}

/**
 * One limit pair against the range: equal low and high collapse both zones to
 * the range ends; otherwise a missing or non-finite limit collapses its own.
 */
function resolvePair(low: number | null, high: number | null, range: ZoneRange): [number, number] {
  if (low === high) return [range.min, range.max];
  return [finite(low) ? low : range.min, finite(high) ? high : range.max];
}

function resolveLimits(source: unknown, range: ZoneRange): ZoneLimits {
  const [lowAlarm, highAlarm] = resolvePair(
    limitMember(source, 'lowAlarm'),
    limitMember(source, 'highAlarm'),
    range
  );
  const [lowWarning, highWarning] = resolvePair(
    limitMember(source, 'lowWarning'),
    limitMember(source, 'highWarning'),
    range
  );
  return { lowAlarm, lowWarning, highWarning, highAlarm };
}

function statedColor(raw: unknown, fallback: string): string {
  return typeof raw === 'string' && raw.trim() !== '' ? raw : fallback;
}

function resolveColors(props: Props, palette: AlarmPalette): ZoneColors {
  return {
    normal: statedColor(props.normalZoneColor, alarmFillColor(AlarmSeverity.NO_ALARM, palette)),
    warning: statedColor(props.warningZoneColor, alarmFillColor(AlarmSeverity.MINOR, palette)),
    alarm: statedColor(props.alarmZoneColor, alarmFillColor(AlarmSeverity.MAJOR, palette)),
  };
}

function clamp(value: number, range: ZoneRange): number {
  return range.min <= range.max ? Math.min(Math.max(value, range.min), range.max) : value;
}

/**
 * The zones of a meter or tank: `props` gives `zones`, `zoneLimitsFrom`
 * (`channel` when absent), `zoneLimits` and the zone colours; `alarmLimits`
 * is the channel's, null or undefined when it has none (the whole range is
 * then normal). Absent colours take `palette`'s minor and major colours.
 */
export function resolveZones(
  props: Props,
  range: ZoneRange,
  alarmLimits: PVAlarmLimits | null | undefined,
  palette: AlarmPalette = CARBON_ALARM_PALETTE
): ResolvedZones {
  const from = zoneLimitsFrom(props);
  const source = from === 'channel' ? alarmLimits : from === 'stated' ? props.zoneLimits : null;
  const limits = resolveLimits(source, range);
  const colors = resolveColors(props, palette);
  const { lowAlarm, lowWarning, highWarning, highAlarm } = limits;
  const { min, max } = range;

  const bounds = [min, lowAlarm, lowWarning, highWarning, highAlarm, max].map((v) =>
    clamp(v, range)
  );
  const kinds: ZoneKind[] = ['alarm', 'warning', 'normal', 'warning', 'alarm'];
  const segments = kinds.map((zone, i) => ({
    zone,
    from: bounds[i],
    to: Math.max(bounds[i], bounds[i + 1]),
    color: colors[zone],
  }));

  const stopAt = [
    min,
    (min + lowAlarm) / 2,
    (lowAlarm + lowWarning) / 2,
    (lowWarning + highWarning) / 2,
    (highWarning + highAlarm) / 2,
    (highAlarm + max) / 2,
    max,
  ];
  const stopColors = [
    colors.alarm,
    colors.alarm,
    colors.warning,
    colors.normal,
    colors.warning,
    colors.alarm,
    colors.alarm,
  ];
  // A side whose alarm and warning zones are both collapsed is normal to its end.
  if (min === lowAlarm && lowAlarm === lowWarning) {
    stopColors[0] = stopColors[1] = stopColors[2] = colors.normal;
  }
  if (max === highAlarm && highAlarm === highWarning) {
    stopColors[4] = stopColors[5] = stopColors[6] = colors.normal;
  }
  const span = max - min;
  const gradientStops = stopAt.map((at, i) => ({
    at,
    offset: span === 0 ? 0 : (at - min) / span,
    color: stopColors[i],
  }));

  const colorFor = (value: number | null | undefined): string | undefined => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
    const v = clamp(value, range);
    if (v < lowAlarm) return colors.alarm;
    if (v < lowWarning) return colors.warning;
    if (v < highWarning) return colors.normal;
    if (v < highAlarm) return colors.warning;
    // At the top of the range, a collapsed zone gives way to the next one inward.
    if (highAlarm < max) return colors.alarm;
    if (highWarning < max) return colors.warning;
    return colors.normal;
  };

  return { mode: zoneMode(props), limits, colors, segments, gradientStops, colorFor };
}
