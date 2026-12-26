// The restore offer: what a mounted control answers when asked to write a
// value a screen record holds for its channel. Every widget that writes a
// setpoint (writeKind.ts) reports one through `useRestoreOffer`; a reader
// takes it from the live registry (`restoreOffer(key)`) and asks it once when
// it lists the rows and again just before each write.
//
// An offer sends nothing. It answers with the write the control itself would
// send for the value, or with the reason it cannot. The reasons are the
// control's own, read from its latest render: it draws nothing, it is inert
// for any cause, its channel is local or not connected, a value is staged for
// the channel, or the value is not one it can send. What cannot be decided is
// refused.
//
//   - A value is never changed to fit: one outside the control's range is
//     refused, not clamped, and so is one between the steps it moves in.
//   - An index into named states is offered only while the control names it
//     as the record does (`display`); without a recorded name it is refused.
//   - A channel recorded by bits is offered only by the controls on those
//     bits, one bit each; one recorded whole only by whole-value controls.
//     On an enum channel one bit alone may lead to no state, or to another
//     than the recorded one: a reader writes its bits together or not at all.
//   - An entry that stages its value (`stage`) never writes, so it offers
//     nothing.
//   - A control inside a hover display takes no input, so it reports no offer
//     (RestoreOffersContext).
//
// A control derives its `send` from the function its own write uses, so the
// two cannot come to differ.
//
// The answer says whether a password is needed and how to ask for it; it
// carries neither the password nor its hash. A password given to a restore is
// for the restore alone: the control's own next write asks again.

import { createContext, useContext, useLayoutEffect, useRef } from 'react';
import { BIT_NOT_A_STATE, bitIsSet, bitRefusal, withBit } from '../pv-wrappers/bits.js';
import {
  listsNoStates,
  NO_STATES_TO_CHOOSE,
  stateRefusal,
  takesNoValue,
} from '../pv-wrappers/numericEntry.js';
import type { Inert } from '../writeGate/inert.js';
import type { WriteContent, WriteGateService, WriteRequest } from '../writeGate/types.js';
import { isLocalChannel, refuseWith, writeContent } from '../writeGate/useGatedWrite.js';
import type { GatedWriteOptions, WriteWhat } from '../writeGate/useGatedWrite.js';
import { passwordGranted } from '../writeGate/writePassword.js';
import { useWriteGate } from '../writeGate/WriteGate.js';
import { LiveNodeContext } from './liveRegistry.js';
import type { LiveRegistry } from './liveRegistry.js';

/** A channel's recorded setpoint, as the host hands it to the page. */
export interface RecordedSetpoint {
  readonly kind: 'scalar' | 'enum' | 'string';
  readonly raw: number | string;
  /** The text the recorded controls showed for the value, when they agreed on one. */
  readonly display?: string | null;
  /** The bits the channel was recorded by, or null for its whole value. */
  readonly bits: readonly number[] | null;
}

/** What a control would send for a recorded value. */
export interface RestoreRow {
  /**
   * The write, with the control's own confirmation text and warning (`say`).
   * On one bit it names the bit and its state, never the word.
   */
  readonly write: WriteRequest;
  /** Asks for the control's password: false when it was not given. Null when it has none. */
  readonly askPassword: (() => Promise<boolean>) | null;
}

export type RestoreAnswer = { readonly row: RestoreRow } | { readonly reason: string };

export type RestoreOffer = (recorded: RecordedSetpoint) => RestoreAnswer;

/** What a control reports into the live registry for a restore. */
export interface RestoreReport {
  readonly offer: RestoreOffer;
  /** The channel this control holds a staged value for now, else null. */
  readonly stagedChannel: () => string | null;
}

/** What a control sends for a value: the content of its write, or why it sends none. */
export type RestoreSend = (
  raw: number | string,
  kind: RecordedSetpoint['kind']
) => (WriteContent & Pick<WriteRequest, 'chosen'>) | { readonly reason: string };

/** What a control with two states writes to go to the one (`on`) or the other, or why nothing. */
export type RestoreSwitch = (on: boolean) => WriteWhat | { readonly reason: string } | undefined;

/** A control as its latest render knows itself. */
export interface RestoreControl {
  readonly pv: {
    readonly address: string;
    readonly connected: boolean;
    readonly value?: unknown;
    readonly valueKind?: unknown;
    readonly enumChoices?: readonly string[];
  };
  readonly isEditing: boolean | undefined;
  readonly inert: Pick<Inert, 'inert' | 'reason'>;
  /** Its write options: what its writes say in the dialog, and its password. */
  readonly options: Pick<GatedWriteOptions, 'dialog' | 'password'>;
  /** The one bit it writes, when it writes one. */
  readonly bit?: number;
  /** The name it shows for state `index`; by default the channel's own. */
  readonly nameOf?: (index: number) => string | undefined;
  /** Whether it stages its value instead of writing it, and holds one now. */
  readonly staging?: { readonly holds: () => boolean };
  /** Its write: of a whole value, or of its two states (of its one `bit`, when it has one). */
  readonly send: RestoreSend | { readonly switchTo: RestoreSwitch };
}

const NOT_DRAWN = 'The control is not shown on this screen';
const NOT_LIVE = 'The control does not write here';
const DISABLED = 'The control is disabled';
const NO_CHANNEL = 'The control has no channel';
const LOCAL = 'The channel is local to this screen';
const NOT_CONNECTED = 'The channel is not connected';
const NO_SINGLE_VALUE = 'The channel does not hold a single value of a known kind';
const STAGED = 'A value is staged for this channel';
const STAGES_ONLY = 'The control stages its value and never writes it';
const NO_VALUE = 'The record holds no value that can be written';
const KIND_CHANGED = 'The channel no longer holds a value of the recorded kind';
const WHOLE_ONLY = 'The control writes the whole value, and the record holds single bits';
const BIT_ONLY = 'The control writes one bit, and the record does not hold it';
const NO_WORD = 'The recorded value is no 32-bit word';
const NO_NAME = 'The record does not hold one name for this state';
/** Why a control with a fixed list sends no other value. */
export const NOT_AN_ENTRY = 'The control has no entry for the recorded value';
/** Why a control with two states sends no other value. */
const NOT_TWO_STATE = 'The control writes only 0 or 1';
const NOT_SENT = 'The control writes nothing for the recorded state';

/** Why a control that moves in steps does not send a value inside its range. */
const OFF_STEP = 'The control moves in steps, and none of them is the recorded value';

/** The recorded value when it is one of its kind, else undefined. */
function rawOf({ kind, raw }: RecordedSetpoint): number | string | undefined {
  switch (kind) {
    case 'scalar':
      return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
    case 'enum':
      return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 ? raw : undefined;
    case 'string':
      return typeof raw === 'string' ? raw : undefined;
    default:
      return undefined;
  }
}

/** Why the control writes nothing now, whatever the value; null when it does. */
function refusal(registry: LiveRegistry, key: string, control: RestoreControl): string | null {
  const { pv, inert } = control;
  if (registry.get(key)?.draws !== true) return NOT_DRAWN;
  if (control.isEditing) return NOT_LIVE;
  if (pv.address.trim() === '') return NO_CHANNEL;
  if (isLocalChannel(pv.address.trim())) return LOCAL;
  if (!pv.connected) return NOT_CONNECTED;
  if (registry.hasStaged(pv.address)) return STAGED;
  if (control.staging !== undefined) return STAGES_ONLY;
  // The reason may be empty: `inert` decides. A control on one bit that is inert
  // only because its next gesture leads to no state still offers: its write may
  // lead to one after the channel's other bits (the reader judges them together).
  const byState = control.bit !== undefined && inert.reason === BIT_NOT_A_STATE;
  if (inert.inert && !byState) return inert.reason || DISABLED;
  // A page sender is not inert there: it still switches its page.
  if (takesNoValue(pv, true)) return NO_SINGLE_VALUE;
  if (control.bit === undefined && listsNoStates(pv)) return NO_STATES_TO_CHOOSE;
  return null;
}

/** Why a state's name does not vouch for `raw`; null when it does, or when it names none. */
function nameRefusal(
  { pv, nameOf }: RestoreControl,
  { kind, display }: RecordedSetpoint,
  raw: number | string
): string | null {
  if (typeof raw !== 'number') return null;
  if (nameOf === undefined && kind !== 'enum' && pv.enumChoices === undefined) return null;
  if (typeof display !== 'string') return NO_NAME;
  const name = nameOf !== undefined ? nameOf(raw) : pv.enumChoices?.[raw];
  if (name === undefined) return `State ${raw} has no name now, recorded as "${display}"`;
  return name === display ? null : `State ${raw} is now "${name}", recorded as "${display}"`;
}

/** The write that puts a control with two states where the recorded value has it. */
function switched(
  switchTo: RestoreSwitch,
  raw: number | string,
  bit: number | undefined,
  current: unknown
): WriteContent | { readonly reason: string } {
  if (bit === undefined ? raw !== 0 && raw !== 1 : withBit(raw, bit, true) === null) {
    return { reason: bit === undefined ? NOT_TWO_STATE : NO_WORD };
  }
  const what = switchTo(bit === undefined ? raw === 1 : bitIsSet(raw, bit));
  if (what === undefined) return { reason: NOT_SENT };
  if (typeof what === 'object' && 'reason' in what) return what;
  const content = writeContent(what);
  // Nothing is sent from a value that is no word. Whether the new number is a
  // state of an enum channel is the reader's to judge, over all the bits.
  const refused = content.bit === undefined ? null : bitRefusal(current, [content.bit]);
  return refused === null ? content : { reason: refused };
}

function answer(
  registry: LiveRegistry,
  key: string,
  control: RestoreControl,
  gate: WriteGateService | null,
  recorded: RecordedSetpoint
): RestoreAnswer {
  const refused = refusal(registry, key, control);
  if (refused !== null) return { reason: refused };
  const { pv, bit } = control;
  const { bits, kind } = recorded;
  if (bit === undefined ? bits !== null : !Array.isArray(bits) || !bits.includes(bit)) {
    return { reason: bit === undefined ? WHOLE_ONLY : BIT_ONLY };
  }
  const raw = rawOf(recorded);
  if (raw === undefined) return { reason: NO_VALUE };
  if (typeof pv.value !== typeof raw) return { reason: KIND_CHANGED };
  const unnamed = nameRefusal(control, recorded, raw);
  if (unnamed !== null) return { reason: unnamed };

  const { send } = control;
  const content: ReturnType<RestoreSend> =
    typeof send === 'function' ? send(raw, kind) : switched(send.switchTo, raw, bit, pv.value);
  if ('reason' in content) return content;
  const noState = content.value === undefined ? null : stateRefusal([content.value], pv);
  if (noState !== null) return { reason: noState };

  const write: WriteRequest = { pv: pv.address, ...content };
  const { dialog, password } = control.options;
  const { text, kind: warns } = dialog ?? {};
  if (text !== undefined || warns !== undefined) {
    write.say = {
      ...(text !== undefined ? { text } : {}),
      ...(warns !== undefined ? { kind: warns } : {}),
    };
  }
  const askPassword =
    password === undefined
      ? null
      : () => passwordGranted(gate, password, dialog, (reason) => refuseWith(gate, reason));
  return { row: { write, askPassword } };
}

/**
 * The write of a control that sends numbers from `min` to `max`: those
 * `reaches` answers true for, by default every one.
 */
export function sendsWithin(
  min = -Infinity,
  max = Infinity,
  reaches: (value: number) => boolean = () => true
): RestoreSend {
  return (raw) => {
    if (typeof raw !== 'number') return { reason: 'The control writes only numbers' };
    if (raw >= min && raw <= max) return reaches(raw) ? { value: raw } : { reason: OFF_STEP };
    return {
      reason:
        raw < min
          ? `${raw} is below the control's lowest value, ${min}`
          : `${raw} is above the control's highest value, ${max}`,
    };
  };
}

/**
 * Whether Carbon's Slider, given no `step`, sends `value` between `min` and
 * `max`. It moves in steps of 1 from `min`, its last step is `max`, and it
 * rounds what it sends to a whole number.
 */
export function carbonSliderReaches(value: number, min: number, max: number): boolean {
  const last = Math.floor(max - min);
  if (!Number.isFinite(last)) return false;
  const near = Math.round(value - min);
  return [near - 1, near, near + 1, last].some(
    (i) => i >= 0 && i <= last && Number((i === last ? max : min + i).toFixed(0)) === value
  );
}

/** The decimals `value` is written with. */
function decimalsOf(value: number): number {
  const [digits = '', exponent = '0'] = String(value).split('e');
  return Math.max(0, (digits.split('.')[1] ?? '').length - Number(exponent));
}

/** Whether `value` is `min` plus a whole number of `step`s, as a range input counts them. */
export function onStepGrid(value: number, min: number, step: number): boolean {
  const decimals = Math.max(decimalsOf(min), decimalsOf(step));
  const at = min + Math.round((value - min) / step) * step;
  return Number.isFinite(at) && decimals <= 100 && Number(at.toFixed(decimals)) === value;
}

/** Steps followed from one value before the answer is no. */
const MOST_STEPS = 10_000;

/**
 * Whether adding or taking away `step` again and again leads from `from` to
 * exactly `value` without leaving `min` to `max`, where a control clamps.
 * Added up as the control adds, so a sum that rounds to another number is no.
 */
export function stepsLeadTo(
  value: number,
  from: number,
  step: number,
  min: number,
  max: number
): boolean {
  if (!(from >= min && from <= max)) return false;
  if (value === from) {
    // A step away and back.
    return (
      (from + step <= max && from + step - step === from) ||
      (from - step >= min && from - step + step === from)
    );
  }
  const up = value > from;
  let at = from;
  for (let i = 0; i < MOST_STEPS && (up ? at < value : at > value); i++) {
    at += up ? step : -step;
  }
  return at === value;
}

/**
 * Whether the controls under it report offers: false in a hover display, whose
 * controls take no input.
 */
export const RestoreOffersContext = createContext(true);

/**
 * Reports the restore offer of a control that writes a setpoint, while it is
 * mounted; `null` for one that writes none (a push button). The offer reads
 * the control as it was last rendered, and refuses once it has unmounted. A
 * no-op outside a node a registry listens to.
 */
export function useRestoreOffer(control: RestoreControl | null): void {
  const node = useContext(LiveNodeContext);
  const reports = useContext(RestoreOffersContext);
  const gate = useWriteGate();
  const latest = useRef({ control, gate });
  useLayoutEffect(() => {
    latest.current = { control, gate };
  });
  const writes = reports && control !== null;
  useLayoutEffect(() => {
    if (!node || !writes) return;
    const { registry, key } = node;
    let mounted = true;
    registry.setRestore(key, {
      offer: (recorded) => {
        const { control, gate } = latest.current;
        return mounted && control !== null
          ? answer(registry, key, control, gate, recorded)
          : { reason: NOT_DRAWN };
      },
      stagedChannel: () => {
        const { control } = latest.current;
        return control?.staging?.holds() === true ? control.pv.address : null;
      },
    });
    return () => {
      mounted = false;
      registry.setRestore(key, null);
    };
  }, [node, writes]);
}
