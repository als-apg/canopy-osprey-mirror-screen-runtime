// How a widget writes a channel: the one definition the widgets (for the
// confirmation dialog's set-or-press wording) and the screen record share.
//
// Types are the widget registry's (`PVTextInput`, `PVButton`, ...), not the
// IR's kebab-case ones; a caller holding an IR node maps it first.

import type { WidgetType } from '../types.js';

/**
 * `setpoint`: the channel is written with a value the operator chose.
 * `command`: it is written with a value the screen fixes.
 * `null`: the widget never writes it.
 */
export type WriteKind = 'setpoint' | 'command' | null;

/** Widget types that write the operator's value to their `pvName`. */
const SETPOINT_ON_PVNAME: ReadonlySet<string> = new Set<WidgetType>([
  'PVTextInput',
  'PVSlider',
  'PVSpinbox',
  'PVScrollbar',
  'PVToggle',
  'PVDropdown',
  'PVRadioGroup',
  'PVCheckbox',
]);

/**
 * The write kind of channel prop `prop` of a widget of type `type` with
 * props `props`. A button writes only its `controlPV`: a toggle button sets
 * it (setpoint), a push button presses it (command); its `readbackPV` and
 * every other channel prop are never written.
 */
export function writeKind(
  type: WidgetType | string,
  props: Readonly<Record<string, unknown>>,
  prop: string
): WriteKind {
  if (type === 'PVButton') {
    if (prop !== 'controlPV') return null;
    return props.buttonType === 'toggle' ? 'setpoint' : 'command';
  }
  return prop === 'pvName' && SETPOINT_ON_PVNAME.has(type) ? 'setpoint' : null;
}

/** A channel a node's `write_pv` action writes: always with the screen's value. */
export interface ActionWriteTarget {
  readonly channel: string;
  readonly write: 'command';
}

/**
 * The `write_pv` action targets in a node's `actions` prop, in action order,
 * each channel once. Every one is a `command`: the action carries its value.
 */
export function actionWriteTargets(
  props: Readonly<Record<string, unknown>>
): readonly ActionWriteTarget[] {
  const actions = props.actions;
  if (!Array.isArray(actions)) return [];
  const seen = new Set<string>();
  const targets: ActionWriteTarget[] = [];
  for (const a of actions as unknown[]) {
    if (typeof a !== 'object' || a === null) continue;
    const { type, pvName } = a as { type?: unknown; pvName?: unknown };
    if (type !== 'write_pv' || typeof pvName !== 'string' || pvName === '') continue;
    if (seen.has(pvName)) continue;
    seen.add(pvName);
    targets.push({ channel: pvName, write: 'command' });
  }
  return targets;
}

/** The confirmation dialog's wording for a write of this kind. */
export function writeDialogAction(kind: WriteKind): 'set' | 'press' {
  return kind === 'setpoint' ? 'set' : 'press';
}
