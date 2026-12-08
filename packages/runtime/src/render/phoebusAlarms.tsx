// The alarm presentation a screen states on its root node.
//
// A screen converted from a Phoebus display carries `phoebusAlarms` on its
// root node: the colours of the MINOR, MAJOR, INVALID and DISCONNECTED
// severities (hex strings or ColorRoles), as the display's site colour file
// names them. Its widgets then draw Phoebus's alarm border and disconnected
// readout (the widget set's PhoebusAlarmContext) under the `edm` render
// mode. Each rendered screen, root or embedded, states its own: a screen
// without the prop gives its subtree none, so an embedded screen of another
// origin keeps its own presentation.

import { useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import { isColorRole } from '@slaclab/canopy-screen-ir';
import type { FlatScheme, PropertyValue, ScreenJSON } from '@slaclab/canopy-screen-ir';
import { AlarmSeverity, PhoebusAlarmContext } from '@slaclab/canopy-screen-widgets';
import type { AlarmPalette } from '@slaclab/canopy-screen-widgets';
import { resolveRole } from '../theme/resolveRoles.js';
import { SchemeContext } from '../theme/schemeContext.js';

/** The root-node prop that asks for the Phoebus alarm presentation. */
export const PHOEBUS_ALARMS_PROP = 'phoebusAlarms';

/** Phoebus's own alarm colours (NamedWidgetColors), for a severity the prop leaves out. */
const PHOEBUS_DEFAULTS = {
  MINOR: '#ff8000',
  MAJOR: '#ff0000',
  INVALID: '#ff00ff',
  DISCONNECTED: '#c800c8c8',
} as const;

function colour(value: PropertyValue | undefined, fallback: string, flat: FlatScheme): string {
  if (typeof value === 'string' && value !== '') return value;
  if (isColorRole(value)) return resolveRole(value, flat);
  return fallback;
}

/** The palette `phoebusAlarms` states, or null when the value is not an object. */
export function phoebusAlarmPalette(
  value: PropertyValue | undefined,
  flat: FlatScheme
): AlarmPalette | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || isColorRole(value)) {
    return null;
  }
  const colours = value as Readonly<Record<string, PropertyValue>>;
  return {
    [AlarmSeverity.NO_ALARM]: null,
    [AlarmSeverity.MINOR]: colour(colours.MINOR, PHOEBUS_DEFAULTS.MINOR, flat),
    [AlarmSeverity.MAJOR]: colour(colours.MAJOR, PHOEBUS_DEFAULTS.MAJOR, flat),
    [AlarmSeverity.INVALID]: colour(colours.INVALID, PHOEBUS_DEFAULTS.INVALID, flat),
    [AlarmSeverity.DISCONNECTED]: colour(colours.DISCONNECTED, PHOEBUS_DEFAULTS.DISCONNECTED, flat),
  };
}

/** Provides the alarm presentation `screen` states to its subtree (null when none). */
export function PhoebusAlarmScope({
  screen,
  children,
}: {
  screen: ScreenJSON;
  children: ReactNode;
}) {
  const flat = useContext(SchemeContext);
  const value = screen.root.props[PHOEBUS_ALARMS_PROP];
  const palette = useMemo(() => phoebusAlarmPalette(value, flat), [value, flat]);
  return <PhoebusAlarmContext.Provider value={palette}>{children}</PhoebusAlarmContext.Provider>;
}
