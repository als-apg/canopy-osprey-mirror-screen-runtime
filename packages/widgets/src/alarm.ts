import { AlarmSeverity } from '@slaclab/canopy-client';
import type { CSSProperties } from 'react';

/**
 * Severity → colour. `null` means "the widget's own (authored) colour": that
 * severity does not repaint it.
 */
export type AlarmPalette = Readonly<Record<AlarmSeverity, string | null>>;

/** Carbon/PyDM-flavoured tokens (CSS custom properties apps may override). */
export const CARBON_ALARM_PALETTE: AlarmPalette = {
  [AlarmSeverity.NO_ALARM]: null,
  [AlarmSeverity.MINOR]: 'var(--pydm-alarm-minor)',
  [AlarmSeverity.MAJOR]: 'var(--pydm-alarm-major)',
  [AlarmSeverity.INVALID]: 'var(--pydm-alarm-invalid)',
  [AlarmSeverity.DISCONNECTED]: 'var(--pydm-alarm-disconnected)',
};

/**
 * EDM's alarm colours, from the `alarm { ... }` block of the site colors.list
 * (edm-displays/bcs/config/colors.list) and the named colours it references:
 *
 *   disconnected : "Disconn/Invalid"  { 65535 65535 65535 }  white
 *   invalid      : "Disconn/Invalid"  { 65535 65535 65535 }  white
 *   minor        : "Monitor: MINOR"   { 65535 65535     0 }  yellow
 *   major        : "Monitor: MAJOR"   { 65535     0     0 }  red
 *   noalarm      : *                  keep the widget's own colour
 *                                     (EDM color_pkg: specialIndex = -1)
 */
export const EDM_ALARM_PALETTE: AlarmPalette = {
  [AlarmSeverity.NO_ALARM]: null,
  [AlarmSeverity.MINOR]: '#ffff00',
  [AlarmSeverity.MAJOR]: '#ff0000',
  [AlarmSeverity.INVALID]: '#ffffff',
  [AlarmSeverity.DISCONNECTED]: '#ffffff',
};

const ALARM_COLORS: Record<AlarmSeverity, string> = {
  [AlarmSeverity.NO_ALARM]: 'var(--pydm-alarm-none)',
  [AlarmSeverity.MINOR]: 'var(--pydm-alarm-minor)',
  [AlarmSeverity.MAJOR]: 'var(--pydm-alarm-major)',
  [AlarmSeverity.INVALID]: 'var(--pydm-alarm-invalid)',
  [AlarmSeverity.DISCONNECTED]: 'var(--pydm-alarm-disconnected)',
};

export function alarmColor(severity: AlarmSeverity): string {
  return ALARM_COLORS[severity] ?? ALARM_COLORS[AlarmSeverity.NO_ALARM];
}

export function alarmBorderColor(
  severity: AlarmSeverity,
  palette: AlarmPalette = CARBON_ALARM_PALETTE
): string {
  return palette[severity] ?? 'transparent';
}

/**
 * How an alarm frame is drawn. `solid`: a 2 px border in the severity's
 * colour. `phoebus`: Phoebus's alarm border (RegionBaseRepresentation), an
 * outline outside the widget's box, so it takes no room from the content:
 * MINOR 2 px solid, MAJOR a double line 3 px wide, INVALID 2 px dashed
 * (Phoebus interrupts it dash-dot), DISCONNECTED 4 px dotted.
 */
export type AlarmFrame = 'solid' | 'phoebus';

const PHOEBUS_FRAMES: Readonly<
  Record<AlarmSeverity, readonly [width: number, style: CSSProperties['outlineStyle']] | null>
> = {
  [AlarmSeverity.NO_ALARM]: null,
  [AlarmSeverity.MINOR]: [2, 'solid'],
  [AlarmSeverity.MAJOR]: [3, 'double'],
  [AlarmSeverity.INVALID]: [2, 'dashed'],
  [AlarmSeverity.DISCONNECTED]: [4, 'dotted'],
};

export function alarmBorderStyle(
  severity: AlarmSeverity,
  sensitive: boolean,
  palette: AlarmPalette = CARBON_ALARM_PALETTE,
  frame: AlarmFrame = 'solid'
): CSSProperties {
  if (!sensitive || severity === AlarmSeverity.NO_ALARM) return {};
  if (frame === 'phoebus') {
    const drawn = PHOEBUS_FRAMES[severity];
    if (!drawn) return {};
    return {
      outlineColor: alarmBorderColor(severity, palette),
      outlineWidth: drawn[0],
      outlineStyle: drawn[1],
      outlineOffset: 0,
    };
  }
  return {
    borderColor: alarmBorderColor(severity, palette),
    borderWidth: 2,
    borderStyle: 'solid',
  };
}

/**
 * Colour of alarm-sensitive content (EDM fgAlarm, PyDM alarmSensitiveContent):
 * the palette's colour for the severity, or `own` (the authored colour) when
 * the content isn't alarm-sensitive or the palette keeps it for that severity.
 */
export function alarmContentColor(
  severity: AlarmSeverity,
  sensitive: boolean,
  own: string | undefined,
  palette: AlarmPalette
): string | undefined {
  if (!sensitive) return own;
  return palette[severity] ?? own;
}

/**
 * The own border of a converted Phoebus label or readout, `borderWidth` px in
 * `borderColor` (which only the .bob converter states, for a width above 0),
 * drawn as RegionBaseRepresentation draws it: solid and outside the box
 * (StrokeType.OUTSIDE), so it takes no room from the text, with square
 * corners. Spread before the alarm frame, which replaces it while it shows.
 */
export function phoebusOwnBorder(props: {
  borderWidth?: unknown;
  borderColor?: unknown;
}): CSSProperties {
  if (typeof props.borderWidth !== 'number' || props.borderWidth <= 0) return {};
  return {
    outlineWidth: props.borderWidth,
    outlineStyle: 'solid',
    // BorderSupport's default colour, the named colour Text.
    outlineColor: typeof props.borderColor === 'string' ? props.borderColor : '#000000',
    outlineOffset: 0,
    borderRadius: 0,
  };
}
