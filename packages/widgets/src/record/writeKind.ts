// How a widget writes a channel: the one definition the widgets (for the
// confirmation dialog's set-or-press wording) and the screen record share.
//
// Types are the widget registry's (`PVTextInput`, `PVButton`, ...), not the
// IR's kebab-case ones; a caller holding an IR node maps it first.

import type { WidgetType } from '../types.js';
import { drawnRoiRule } from '../image/roiWrite.js';

/**
 * `setpoint`: the channel is written with a value the operator chose.
 * `command`: it is written with a value the screen fixes.
 * `null`: the widget never writes it.
 */
export type WriteKind = 'setpoint' | 'command' | null;

type Props = Readonly<Record<string, unknown>>;

/** How one widget type writes: the prop that names what it writes, and the kind for its props. */
interface Writer {
  /** A prop with one channel name, or with a list of them, each written alike. */
  readonly prop: string;
  readonly kind: (props: Props) => WriteKind;
}

const setsPvName: Writer = { prop: 'pvName', kind: () => 'setpoint' };

/**
 * Every widget type that writes a channel. A widget that takes the write hooks
 * (`useGatedWrite`, `useGatedWrites`) belongs here, and its options come from
 * `writerOptions`, which only accepts these types.
 *
 * The kind says how the widget writes, not whether it may write now: a
 * disabled control, or one whose channel is not writable, keeps its kind.
 */
const WRITERS = {
  PVTextInput: setsPvName,
  PVSlider: setsPvName,
  /** A digit wheel (`digitStepping`) included. */
  PVSpinbox: setsPvName,
  PVScrollbar: setsPvName,
  PVToggle: setsPvName,
  /** A page sender (`selectsPage`) with a channel included, as for a radio group and a button. */
  PVDropdown: setsPvName,
  PVRadioGroup: setsPvName,
  PVCheckbox: setsPvName,
  /** A toggle button sets its control channel, a push button presses it. */
  PVButton: {
    prop: 'controlPV',
    kind: (props) => (props.buttonType === 'toggle' ? 'setpoint' : 'command'),
  },
  /** A table whose cells can be edited: a cell or a paste sets elements of the array. */
  WaveformTable: {
    prop: 'pv',
    kind: (props) => (props.editable === true ? 'setpoint' : null),
  },
  /** A camera image on which a drag sets a region: one value on each of four channels. */
  LiveImage: {
    prop: 'roiWriteChannels',
    kind: (props) => (drawnRoiRule(props).kind === 'writes' ? 'setpoint' : null),
  },
} as const satisfies Partial<Record<WidgetType, Writer>>;

/** A widget type that writes a channel, for some props at least. */
export type WriterType = keyof typeof WRITERS;

/** Every {@link WriterType}. */
export const WRITER_TYPES = Object.keys(WRITERS) as readonly WriterType[];

/** How a widget of writer type `type` with props `props` writes the channels it writes. */
export function writerKind(type: WriterType, props: Props): WriteKind {
  return WRITERS[type].kind(props);
}

/**
 * The write kind of channel prop `prop` of a widget of type `type` with props
 * `props`. A widget writes one prop's channels only (a button its
 * `controlPV`, a table its `pv`): every other channel prop is null.
 */
export function writeKind(type: WidgetType | string, props: Props, prop: string): WriteKind {
  if (!Object.hasOwn(WRITERS, type)) return null;
  const writer: Writer = WRITERS[type as WriterType];
  return writer.prop === prop ? writer.kind(props) : null;
}

/** A channel a node's action writes: always with a value the operator does not choose. */
export interface ActionWriteTarget {
  readonly channel: string;
  readonly write: 'command';
}

/** The channels one action names and writes. */
function namedTargets(action: object): readonly unknown[] {
  const { type, pvName, pvs } = action as { type?: unknown; pvName?: unknown; pvs?: unknown };
  if (type === 'write_pv') return [pvName];
  if (type === 'restore_values') return Array.isArray(pvs) ? pvs : [];
  return [];
}

/**
 * The channels the actions in a node's `actions` prop write, in action order,
 * each channel once: a `write_pv` action's channel and the channels a
 * `restore_values` action writes back. Every one is a `command`: the action
 * or the saved file holds the value. An `apply_staged` action names no
 * channel: the entries that stage the values are the writers of theirs. A
 * `queue_plan` action names none either; the plan's own writes are not the
 * screen's.
 */
export function actionWriteTargets(props: Props): readonly ActionWriteTarget[] {
  const actions = props.actions;
  if (!Array.isArray(actions)) return [];
  const channels = new Set<string>();
  for (const action of actions as unknown[]) {
    if (typeof action !== 'object' || action === null) continue;
    for (const channel of namedTargets(action)) {
      if (typeof channel === 'string' && channel.trim() !== '') channels.add(channel);
    }
  }
  return [...channels].map((channel) => ({ channel, write: 'command' }));
}

/** The confirmation dialog's wording for a write of this kind. */
export function writeDialogAction(kind: WriteKind): 'set' | 'press' {
  return kind === 'setpoint' ? 'set' : 'press';
}
