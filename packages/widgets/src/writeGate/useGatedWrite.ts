// Every widget write goes through this hook — the one place in this package
// that calls a PV handle's put (a static test holds that).
//
// With a provided WriteGate, a machine write becomes one gate run per user
// action. A local channel (loc://, formula://) and every write with no provider
// pass straight through the handle, exactly as before the gate existed.
//
// `disabled` and `reason` carry the gate's writes state for a machine write
// (a local channel or no provider is never disabled). A disabled write still
// goes to the gate, whose refusal sends nothing.
//
// A widget may ask for the confirmation dialog (`options.confirm`, the node's
// `confirmWrites` prop): its gate runs then carry `confirm: true`, and a
// momentary press is one [press, release] run, as it is when the gate itself
// asks. It changes nothing for a pass-through write.
//
// What the dialog says travels with every gate run (`options.dialog`: the
// node's `confirmTitle`, `confirmText`, `confirmVerb` and `confirmKind`, the
// widget's label and whether the run sets a value or is a press). It is read
// only by a gate that opens the dialog; it never opens one.
//
// A control on one bit writes a `BitTarget` (the bit and the state the
// operator asked for at the click), never a word: the word is computed from
// the channel's value when the write is sent (`valueToSend`), by the gate for
// a machine channel and here for a write through the handle. While the
// channel holds no 32-bit word then, nothing is sent.
//
// A table cell writes an `{ element }` (several cells an `{ elements }`): the
// array is built from the channel's readback when the write is sent, by the
// gate only. Only the gate knows the readback's kind and error, without
// which it cannot tell whether the array can carry the write, so with no provider an element write is
// refused (`ELEMENT_NEEDS_GATE`); on a local channel it is refused with its own
// sentence (`ELEMENT_NOT_LOCAL`), as is a whole array value. Nothing is
// sent either way.
//
// A node with a write password (`writePasswordHash`, writePassword.ts) asks
// for it before every write, a local channel's included; a write whose
// password is not given sends nothing. A momentary press asked for it is one
// [press, release] run, as with the dialog: the pointer is up by then. Where
// the password cannot be asked for or checked, the widget is inert and says
// why (`passwordUnavailable`). Every write asks again: a password given to
// `askPassword` (an entry that stages its value) is for that act alone.
//
// A node with `writesBlockedReason` refuses every write with that sentence, on
// any channel (a local one's included): it comes first in `disabled`/`reason`,
// and `write`/`press` refuse with it before any password prompt or gate
// lookup. `askPassword` answers false for it, so nothing is staged either.
//
// A page sender stays operable while its own write is inert, and asks for
// `skipsWhileOff`: while writes are off for its channel, its password
// cannot be asked for here, or the node has a `writesBlockedReason`, its
// write is not attempted. The gate is not
// asked, nothing is shown and nothing is sent, as a writer that is inert then
// has no write to make; the act settles as unwritten (`resetKey` steps). Writes
// that come back on are attempted again, and a state that changes between the
// act and the send is still the gate's to refuse.
// Its own switch may take it off the screen while its password is asked for,
// and its subscription with it: its channel is kept until the write ends, as a
// gate run keeps its channels while the confirmation dialog is open.
//
// A channel served `writable: false` (the handle's `writable`, from the
// source's meta) accepts no write: the hook reports `disabled` with
// `NOT_WRITABLE_REASON` (after `writesBlockedReason` and writes off), and
// `write`/`press` refuse up front: `skipped`, no prompt, no gate run, nothing
// put. A page sender's write is skipped the same way (`skipsWhileOff`). The
// viewer's gate refuses such a channel again, at the run and at the send.
//
// A machine channel that is not connected is the gate's to refuse; here only a
// page sender's write is skipped (`skipsWhileOff`).

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWriteGate, useWritesState } from './WriteGate.js';
import { useSelfDisabled } from './inert.js';
import { bitRefusal, bitWord } from '../pv-wrappers/bits.js';
import { stateRefusal } from '../pv-wrappers/numericEntry.js';
import { madeForOf, writeOutdated } from './madeFor.js';
import type { MadeFor } from './madeFor.js';
import { WRITES_LIVE, allConfirmed, valueToSend } from './types.js';
import { passwordGranted, passwordUnavailable, writePasswordOf } from './writePassword.js';
import type { WritePassword } from './writePassword.js';
import type {
  BitTarget,
  ElementTarget,
  Readback,
  SentValue,
  WriteContent,
  WriteDialogText,
  WriteGateService,
  WriteRequest,
  WriteRunOptions,
  WriteRunResult,
  WriteValue,
} from './types.js';

/** The part of a PV handle a write needs. */
export interface WritableHandle {
  readonly address: string;
  /** Whether the channel is connected, and its value: the word a bit write through the handle changes. */
  readonly connected?: boolean;
  readonly value?: unknown;
  /** The kind of value the channel holds and the states it lists, as its source states them. */
  readonly valueKind?: unknown;
  readonly enumChoices?: readonly string[];
  /**
   * Whether the source serves the channel as writable (Hare's meta); `false`
   * refuses every write. `null` or absent: the source does not say.
   */
  readonly writable?: boolean | null;
  /** A scalar only: an array is never written through the handle. */
  put(value: number | string | boolean): void;
}

/**
 * What a widget writes: a value, one bit of the channel's word, one element
 * of its array (`{ element }`) or several (`{ elements }`).
 */
export type WriteWhat =
  | WriteValue
  | BitTarget
  | { readonly element: ElementTarget }
  | { readonly elements: ReadonlyArray<ElementTarget> };

/** Why a channel served `writable: false` takes no write: the widget's reason and hover. */
export const NOT_WRITABLE_REASON = 'The channel does not accept writes';

/** Why a machine channel that is not connected takes no new write. */
export const NOT_CONNECTED_REASON = 'The channel is not connected';

/**
 * Whether `handle`'s machine channel is not connected: lost, or never
 * connected. A local channel nothing has written yet takes its first write.
 */
export function notConnected(handle: WritableHandle): boolean {
  return handle.address !== '' && handle.connected === false && !isLocalChannel(handle.address);
}

/** Whether `handle`'s channel is served `writable: false`. */
export function servedNotWritable(handle: WritableHandle): boolean {
  return handle.address !== '' && handle.writable === false;
}

/** Why an element write, or a whole array, on a local channel sends nothing. */
export const ELEMENT_NOT_LOCAL = 'A local channel does not take array writes: nothing was sent';

/**
 * Why an element write, or a whole array, with no write gate sends nothing:
 * the readback's kind and error that decide it are known to the gate only.
 */
export const ELEMENT_NEEDS_GATE =
  'Array writes are sent only through the write gate, which is not available here: nothing was sent';

/**
 * `'passthrough'`: written straight through the handle. `'skipped'`: nothing
 * written (no address, a channel served `writable: false`, a press while a
 * hold is already in progress, or a bit write through the handle while the
 * channel holds no 32-bit word).
 * Otherwise the gate run's result.
 */
export type GatedWriteResult = 'passthrough' | 'skipped' | WriteRunResult;

/** What one `GatedWrite.write` says beyond its value. */
export interface WriteOptions {
  entered?: string;
  chosen?: string;
}

export interface GatedWrite {
  /**
   * Steps whenever a gated run ends with anything but every write confirmed
   * (declined, refused, stopped, ...). Widgets that keep their own selection
   * state key on it, so a value that was not written is not left on screen.
   */
  resetKey: number;
  /**
   * One write as one run; `entered` is the text `value` was parsed from,
   * `chosen` the text of the item whose index `value` is, for the dialog.
   */
  write(value: WriteWhat, options?: WriteOptions): Promise<GatedWriteResult>;
  /**
   * A momentary press at pointerdown. With confirmation on (the gate's, or
   * the widget asking), `[press, release]`
   * is one run (both shown in the dialog, sent as a pulse). With it off, the
   * press runs now and the release is appended when the pointer comes up — a
   * window-level pointerup/pointercancel for `pointerId`, a document-level
   * lostpointercapture — or when the widget unmounts.
   */
  press(press: WriteWhat, release: WriteWhat, pointerId?: number): Promise<GatedWriteResult>;
  /**
   * Ask for the node's password, as a write does, for an act that writes
   * nothing (an entry staging its value): true when it was given. Null when the
   * node has no password. The node's next write asks again.
   */
  askPassword: (() => Promise<boolean>) | null;
  /**
   * True while the machine does not accept this write, or the node's password
   * cannot be asked for here: the widget renders inert.
   */
  disabled: boolean;
  /** Why it is disabled (its description and hover); null while not disabled. */
  reason: string | null;
  /**
   * Whether a write through the handle now would open a dialog: the gate's
   * confirmation (`confirmWrites()`), the handle's own `confirm` option, or
   * the node's password (on any channel, a local one's
   * included). A write that is refused or skipped outright opens none. Read
   * at each call: a widget repeating writes makes one step while it is true,
   * so dialogs never queue.
   */
  willAsk(): boolean;
  /**
   * The control limits the gate states for the handle's channel, or null:
   * none stated, a gate without them, no gate, or a local channel.
   */
  controlLimits(): { readonly low: number; readonly high: number } | null;
}

/**
 * Channels that never reach the gate: they keep their per-instance router path.
 * Case-sensitive, as the runtime and its PV routers match them: `LOC://x` is a
 * machine channel and goes through the gate.
 */
const LOCAL_SCHEME = /^(loc|formula):\/\//;

/** Whether `address` is a channel that never reaches the gate (loc://, formula://). */
export function isLocalChannel(address: string): boolean {
  return LOCAL_SCHEME.test(address);
}

/** The gate a write to `address` goes through, or null to write straight through. */
export function gateFor(gate: WriteGateService | null, address: string): WriteGateService | null {
  return gate === null || LOCAL_SCHEME.test(address) ? null : gate;
}

/** What a write refused before it reached the gate or the handle returns: nothing was sent. */
export const NOTHING_SENT: WriteRunResult = Object.freeze([]) as WriteRunResult;

/** Say why a write was refused: through the gate when it can, else on the console. */
export function refuseWith(gate: WriteGateService | null, text: string): void {
  if (gate?.refused !== undefined) gate.refused(text);
  else console.warn(`[canopy] ${text}`);
}

export async function runGate(
  gate: WriteGateService,
  writes: readonly WriteRequest[],
  options?: WriteRunOptions
): Promise<WriteRunResult> {
  try {
    return await gate.run(writes, options);
  } catch {
    // The contract says run() never rejects; if it does, nothing is known to
    // be written, which is not all-confirmed.
    return [];
  }
}

/** What a widget asks of its gate runs. */
export interface GatedWriteOptions {
  /** Ask for the confirmation dialog before every run of this widget. */
  confirm?: boolean;
  /** What the dialog says when one opens (it opens none). */
  dialog?: WriteDialogText;
  /** The node's write password, asked for before every write. */
  password?: WritePassword;
  /** Why every write of the node is refused (`writesBlockedReason`), on any channel. */
  blocked?: string;
  /**
   * Attempt no write while the widget's write is inert (writes off, a password
   * that cannot be asked for, `blocked`): a page sender, which stays operable.
   */
  skipsWhileOff?: boolean;
}

/**
 * The reserved prop a screen sets on the node that triggers a write (the
 * writing widget itself, or the node whose click carries the actions) to ask
 * for the dialog.
 */
export const CONFIRM_WRITES_PROP = 'confirmWrites';

/**
 * The reserved props a screen sets on the same node to word the dialog: its
 * title (a question), one sentence under it, the word on the confirm button,
 * and `confirmKind: "consequence"` for a write with consequences. They word a
 * dialog that opens; none of them opens one.
 */
export const CONFIRM_TITLE_PROP = 'confirmTitle';
export const CONFIRM_TEXT_PROP = 'confirmText';
export const CONFIRM_VERB_PROP = 'confirmVerb';
export const CONFIRM_KIND_PROP = 'confirmKind';
/** The older name of `confirmText`, read when `confirmText` is not set. */
export const CONFIRM_MESSAGE_PROP = 'confirmMessage';

/** The common node prop whose sentence refuses every write of the node. */
const WRITES_BLOCKED_REASON_PROP = 'writesBlockedReason';

/**
 * The sentence a node's `writesBlockedReason` refuses its writes with, or
 * null when it carries none (absent, not a string, or empty).
 */
export function writesBlockedReason(props: Readonly<Record<string, unknown>>): string | null {
  const reason = props[WRITES_BLOCKED_REASON_PROP];
  return typeof reason === 'string' && reason.trim() !== '' ? reason : null;
}

/**
 * Whether a `confirmWrites` value asks for the dialog: every value does,
 * except an absent one, `false` and the string "false" (in any case, spaces
 * trimmed). A value this cannot read as a plain "no" asks: `"true"`, `1`, the
 * result of a macro.
 */
export function asksToConfirm(value: unknown): boolean {
  if (value === undefined || value === null || value === false) return false;
  return !(typeof value === 'string' && value.trim().toLowerCase() === 'false');
}

/** A prop as dialog text: a string with something in it, trimmed. */
function words(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text === '' ? undefined : text;
}

/**
 * What a node's props, and the widget drawing it (`about`: its label, and
 * whether its runs set a value or are a press), say in the confirmation
 * dialog; undefined when they say nothing.
 */
export function dialogText(
  props: Readonly<Record<string, unknown>>,
  about?: { label?: unknown; action?: WriteDialogText['action'] }
): WriteDialogText | undefined {
  const said: WriteDialogText = {};
  const title = words(props[CONFIRM_TITLE_PROP]);
  if (title !== undefined) said.title = title;
  const text = words(props[CONFIRM_TEXT_PROP]) ?? words(props[CONFIRM_MESSAGE_PROP]);
  if (text !== undefined) said.text = text;
  const verb = words(props[CONFIRM_VERB_PROP]);
  if (verb !== undefined) said.verb = verb;
  if (words(props[CONFIRM_KIND_PROP])?.toLowerCase() === 'consequence') said.kind = 'consequence';
  const label = words(about?.label);
  if (label !== undefined) said.label = label;
  if (about?.action !== undefined) said.action = about.action;
  return Object.keys(said).length === 0 ? undefined : said;
}

/**
 * The gated-write options a widget's props ask for; `about` is what the
 * widget itself adds to the dialog's wording (see `dialogText`).
 */
export function gatedWriteOptions(
  props: Readonly<Record<string, unknown>>,
  about?: { label?: unknown; action?: WriteDialogText['action'] }
): GatedWriteOptions {
  const asks = asksToConfirm(props[CONFIRM_WRITES_PROP]);
  const dialog = dialogText(props, about);
  const password = writePasswordOf(props);
  const blocked = writesBlockedReason(props);
  const options: GatedWriteOptions =
    dialog === undefined
      ? asks
        ? ASKS
        : ASKS_NOTHING
      : asks
        ? { confirm: true, dialog }
        : { dialog };
  const withPassword = password === undefined ? options : { ...options, password };
  return blocked === null ? withPassword : { ...withPassword, blocked };
}

const ASKS: GatedWriteOptions = Object.freeze({ confirm: true });
const ASKS_NOTHING: GatedWriteOptions = Object.freeze({});

/**
 * Whether a run through `gate` (null: through the handle) opens the
 * confirmation dialog: the gate's own rule, or the run's `confirm` option
 * (`asks`, as `runOptions` sets it). A write through the handle opens none.
 */
export function runAsks(gate: WriteGateService | null, asks: boolean): boolean {
  return gate !== null && (asks || gate.confirmWrites());
}

/** The options of a gate run: the dialog asked for, and what it says. */
export function runOptions(
  asks: boolean,
  dialog: WriteDialogText | undefined
): WriteRunOptions | undefined {
  const options: WriteRunOptions = {};
  if (asks) options.confirm = true;
  if (dialog !== undefined) options.dialog = dialog;
  return Object.keys(options).length > 0 ? options : undefined;
}

/** The kind and states a write on one bit through the handle is judged by. */
function readbackOf(h: WritableHandle): Readback {
  return {
    valueKind: typeof h.valueKind === 'string' ? h.valueKind : null,
    states: h.enumChoices ?? null,
  };
}

/**
 * What a write through the handle sends now: `valueToSend` over the channel's
 * value as the handle holds it (a local channel never written reads 0), or
 * null for a bit write while the channel holds no 32-bit word.
 */
function handleValue(h: WritableHandle, what: WriteContent): number | string | boolean | null {
  // An array, or an element write, never reaches the handle (`arrayRefusal`).
  if (arrayContent(what)) return null;
  const sent: SentValue | null = valueToSend(
    what,
    bitWord(h.address, h.connected === true, h.value),
    readbackOf(h)
  );
  return Array.isArray(sent) ? null : sent;
}

/**
 * Whether a press and its release on one bit through the handle are both
 * refused: either would be no state of an enum channel.
 */
function pairRefused(h: WritableHandle, press: WriteContent, release: WriteContent): boolean {
  if (press.bit === undefined || release.bit === undefined) return false;
  const current = bitWord(h.address, h.connected === true, h.value);
  return bitRefusal(current, [press.bit, release.bit], readbackOf(h)) !== null;
}

/**
 * What a widget writes, as the content of a write request: told apart by key
 * (`element`, `elements`; a bit has neither), never by the value's type, an
 * array value included.
 */
export function writeContent(what: WriteWhat): WriteContent {
  if (typeof what !== 'object' || Array.isArray(what)) {
    return { value: Array.isArray(what) ? [...(what as ReadonlyArray<number | string>)] : what };
  }
  if ('element' in what) return { element: { ...what.element } };
  if ('elements' in what) return { elements: what.elements.map((e) => ({ ...e })) };
  return { bit: { ...(what as BitTarget) } };
}

/** Whether a write's content is on an array: an element write, or a whole array value. */
function arrayContent(what: WriteContent): boolean {
  return what.element !== undefined || what.elements !== undefined || Array.isArray(what.value);
}

/**
 * Why writes of `contents` to `address` through `gate` (null: no gate, or a
 * local channel) are refused before they are sent, or null: an array on a
 * local channel, or with no gate to build and check it.
 */
function arrayRefusal(
  gate: WriteGateService | null,
  address: string,
  contents: readonly WriteContent[]
): string | null {
  if (!contents.some(arrayContent)) return null;
  if (isLocalChannel(address)) return ELEMENT_NOT_LOCAL;
  return gate === null ? ELEMENT_NEEDS_GATE : null;
}

/** Whether a write of a node with `password` opens its prompt: not where none can be shown. */
export function prompts(
  gate: WriteGateService | null,
  password: WritePassword | undefined
): boolean {
  return password !== undefined && passwordUnavailable(gate, password) === null;
}

/**
 * What a write asked for at `handle` was made for, where a password prompt lies
 * between the click and the run; without one the gate reads it itself.
 */
export function madeAtClick(
  handle: WritableHandle,
  password: WritePassword | undefined
): { madeFor?: MadeFor } {
  const madeFor = password === undefined ? undefined : madeForOf(handle);
  return madeFor === undefined ? {} : { madeFor };
}

/**
 * Why `value` is not written straight to `handle`'s channel, as the channel is
 * now, or null: what a write gate refuses, for an action where no gate is
 * provided. The channel is lost or denies writes, it is another one than the
 * value was made for, or the value is no state of it. A local channel takes
 * every value. `partWay`: writes of the same act went before it.
 */
export function directRefusal(
  handle: Omit<WritableHandle, 'put'>,
  value: WriteValue,
  madeFor?: MadeFor,
  partWay = false
): string | null {
  if (isLocalChannel(handle.address)) return null;
  const naming = (reason: string) =>
    `${handle.address}: ${reason}; ${partWay ? 'not sent' : 'nothing written'}`;
  if (handle.connected !== true) return naming(NOT_CONNECTED_REASON);
  if (handle.writable === false) return naming(NOT_WRITABLE_REASON);
  const outdated = madeFor === undefined ? null : writeOutdated(value, madeFor, madeForOf(handle));
  if (outdated !== null) return outdated;
  const reason = stateRefusal([value], handle);
  return reason === null ? null : naming(reason);
}

export function useGatedWrite(handle: WritableHandle, options?: GatedWriteOptions): GatedWrite {
  const gate = useWriteGate();
  const asks = options?.confirm === true;
  const dialog = options?.dialog;
  const password = options?.password;
  const blocked = options?.blocked;
  const statement = useWritesState();
  const writes = gateFor(gate, handle.address) === null ? WRITES_LIVE : statement;
  const [resetKey, setResetKey] = useState(0);

  // A password that cannot be asked for here makes the widget inert, as a gate
  // that refuses does (unavailable.ts words both).
  const unavailable = writes.disabled ? null : passwordUnavailable(gate, password);
  // Whether a write is skipped, not attempted (`skipsWhileOff`).
  // A channel served `writable: false` takes no write.
  const notWritable = servedNotWritable(handle);
  const sender = options?.skipsWhileOff === true;
  const skipped =
    sender &&
    (blocked !== undefined ||
      writes.disabled ||
      unavailable !== null ||
      notWritable ||
      notConnected(handle));
  // A writer on a channel served `writable: false` writes nothing on its
  // gesture: it tells its host, which draws it as a control the screen
  // disables, the read-only cue with this reason.
  // A page sender says it through its sender (usePageSender): a click on
  // some still switches the page, and those act.
  useSelfDisabled(notWritable && !sender, NOT_WRITABLE_REASON);

  // The gate and handle of the latest commit, read by the stable callbacks.
  const latest = useRef({ gate, handle, asks, dialog, password, blocked, skipped, sender });
  useLayoutEffect(() => {
    latest.current = { gate, handle, asks, dialog, password, blocked, skipped, sender };
  });

  const mounted = useRef(false);
  // Ends the hold in progress (appends or writes its release), or null.
  const endHold = useRef<(() => void) | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      endHold.current?.();
    };
  }, []);

  const settle = useCallback((result: WriteRunResult) => {
    if (!allConfirmed(result) && mounted.current) setResetKey((k) => k + 1);
  }, []);

  /**
   * Whether the node's writes are skipped (`skipsWhileOff` while inert: says
   * nothing) or refused (`writesBlockedReason`: says so through the gate, or
   * the console), and settles it.
   */
  const refusedOutright = useCallback((): boolean => {
    const { gate, blocked, skipped } = latest.current;
    if (!skipped) {
      if (blocked === undefined) return false;
      refuseWith(gate, blocked);
    }
    settle(NOTHING_SENT);
    return true;
  }, [settle]);

  /**
   * Whether the channel is served `writable: false` now: nothing is
   * prompted, run or put, and the act settles as unwritten.
   */
  const refusedNotWritable = useCallback((): boolean => {
    if (!servedNotWritable(latest.current.handle)) return false;
    settle(NOTHING_SENT);
    return true;
  }, [settle]);

  /**
   * Whether `contents` are refused before they are sent (`arrayRefusal`): says
   * why through the gate, or the console, and settles the act as unwritten.
   */
  const refusedArray = useCallback(
    (address: string, contents: readonly WriteContent[]): boolean => {
      const { gate } = latest.current;
      const refusal = arrayRefusal(gate, address, contents);
      if (refusal === null) return false;
      refuseWith(gate, refusal);
      settle(NOTHING_SENT);
      return true;
    },
    [settle]
  );

  /** Whether the node's password, if it has one, was given; settles a refusal. */
  const granted = useCallback(async (): Promise<boolean> => {
    if (refusedOutright()) return false;
    const { gate, password, dialog } = latest.current;
    const refuse = (text: string) => refuseWith(gate, text);
    if (await passwordGranted(gate, password, dialog, refuse)) return true;
    settle('declined');
    return false;
  }, [settle, refusedOutright]);

  /** `act`, a write of this hook, with a page sender's channel kept until it ends. */
  const keeping = useCallback(async <T>(act: () => Promise<T>): Promise<T> => {
    const { gate, handle: h, password, sender } = latest.current;
    const letGo =
      sender && password !== undefined && h.address
        ? gateFor(gate, h.address)?.keep?.(h.address)
        : undefined;
    try {
      return await act();
    } finally {
      letGo?.();
    }
  }, []);

  /** `h`'s channel as the latest commit has it, for a write that waited. */
  const handleNow = useCallback((h: WritableHandle): WritableHandle => {
    const { handle } = latest.current;
    return handle.address === h.address ? handle : h;
  }, []);

  /**
   * Whether `whats`, the write of one gesture (a press with its release), are
   * no state of the enum channel `h` is now (`stateRefusal`): says so and
   * settles it. Judged at the gesture, by the gate again just before it sends,
   * and through the handle again after a password prompt. `endsPress`: it is
   * the release of a press already sent.
   */
  const refusedNoState = useCallback(
    (h: WritableHandle, whats: readonly WriteContent[], endsPress = false): boolean => {
      const values = whats.flatMap(({ value }) => (value === undefined ? [] : [value]));
      const reason = values.length === 0 ? null : stateRefusal(values, h, endsPress);
      if (reason === null) return false;
      const unsent = endsPress ? 'not sent' : 'nothing written';
      refuseWith(latest.current.gate, `${h.address}: ${reason}; ${unsent}`);
      settle(NOTHING_SENT);
      return true;
    },
    [settle]
  );

  /**
   * Whether `what`, a write through the handle, was made for another channel
   * than `h` is now (`writeOutdated`): says so and settles it. `endsPress`: it
   * is the release of a press already sent.
   */
  const outdated = useCallback(
    (
      h: WritableHandle,
      what: WriteContent,
      madeFor: MadeFor | undefined,
      endsPress = false
    ): boolean => {
      if (what.value === undefined || madeFor === undefined) return false;
      const reason = writeOutdated(what.value, madeFor, madeForOf(h), endsPress);
      if (reason === null) return false;
      refuseWith(latest.current.gate, reason);
      settle(NOTHING_SENT);
      return true;
    },
    [settle]
  );

  const writeNow = useCallback(
    async (value: WriteWhat, options?: WriteOptions): Promise<GatedWriteResult> => {
      if (refusedOutright()) return NOTHING_SENT;
      const { gate, handle: h, asks, dialog, password } = latest.current;
      if (!h.address) return 'skipped';
      if (refusedNotWritable()) return 'skipped';
      const what = writeContent(value);
      if (refusedArray(h.address, [what])) return NOTHING_SENT;
      if (refusedNoState(h, [what])) return NOTHING_SENT;
      const made = madeAtClick(h, password);
      // Only a node with a password waits here: the others write in the event.
      if (password !== undefined && !(await granted())) return 'declined';
      const g = gateFor(gate, h.address);
      if (g === null) {
        const at = handleNow(h);
        if (outdated(at, what, made.madeFor) || refusedNoState(at, [what])) return NOTHING_SENT;
        const now = handleValue(at, what);
        if (now === null) return 'skipped';
        h.put(now);
        return 'passthrough';
      }
      const request: WriteRequest = { pv: h.address, ...what, ...made };
      if (options?.entered !== undefined) request.entered = options.entered;
      if (options?.chosen !== undefined) request.chosen = options.chosen;
      const result = await runGate(g, [request], runOptions(asks, dialog));
      settle(result);
      return result;
    },
    [
      settle,
      granted,
      refusedOutright,
      refusedNotWritable,
      refusedArray,
      handleNow,
      outdated,
      refusedNoState,
    ]
  );

  const pressNow = useCallback(
    async (
      pressValue: WriteWhat,
      releaseValue: WriteWhat,
      pointerId?: number
    ): Promise<GatedWriteResult> => {
      if (refusedOutright()) return NOTHING_SENT;
      if (endHold.current) return 'skipped'; // one run per click
      const { gate, handle: h, asks, dialog, password } = latest.current;
      const pv = h.address;
      if (!pv) return 'skipped';
      if (refusedNotWritable()) return 'skipped';
      const pressWhat = writeContent(pressValue);
      const releaseWhat = writeContent(releaseValue);
      if (refusedArray(pv, [pressWhat, releaseWhat])) return NOTHING_SENT;
      if (refusedNoState(h, [pressWhat, releaseWhat])) return NOTHING_SENT;
      const made = madeAtClick(h, password);
      if (password !== undefined && !(await granted())) return 'declined';
      const g = gateFor(gate, pv);
      const pressWrite: WriteRequest = { pv, ...pressWhat, ...made };
      const releaseWrite: WriteRequest = { pv, ...releaseWhat, ...made, release: true };

      if (g === null) {
        const at = handleNow(h);
        if (outdated(at, pressWhat, made.madeFor)) return NOTHING_SENT;
        if (refusedNoState(at, [pressWhat, releaseWhat])) return NOTHING_SENT;
        if (pairRefused(at, pressWrite, releaseWrite)) return 'skipped';
      }
      // Asked for a password, the pointer is up by now: through the handle
      // the press and its release go at once, each computed when it is sent.
      if (g === null && password !== undefined) {
        const now = handleValue(handleNow(h), pressWrite);
        if (now === null) return 'skipped';
        h.put(now);
        const after = handleValue(handleNow(h), releaseWrite);
        if (after !== null) h.put(after);
        return 'passthrough';
      }
      if (g !== null && (password !== undefined || runAsks(g, asks))) {
        const result = await runGate(g, [pressWrite, releaseWrite], runOptions(asks, dialog));
        settle(result);
        return result;
      }

      // A hold: the release follows the pointer coming up (or unmount). There
      // is nothing to release after a press through the handle that wrote nothing.
      if (g === null) {
        const now = handleValue(h, pressWrite);
        if (now === null) return 'skipped';
        h.put(now);
      }
      // What the release is held against. A local channel takes its kind from
      // its value, so the press itself may change it: it is not compared.
      const pressedFor = isLocalChannel(pv) ? undefined : madeForOf(h);
      const appended: { release?: () => void } = {};
      const tail =
        g === null
          ? null
          : new Promise<readonly WriteRequest[]>((resolve) => {
              appended.release = () => resolve([releaseWrite]);
            });

      const onPointerEnd = (e: Event) => {
        const id = (e as PointerEvent).pointerId;
        if (pointerId !== undefined && id !== undefined && id !== pointerId) return;
        end();
      };
      const end = () => {
        if (endHold.current !== end) return;
        endHold.current = null;
        window.removeEventListener('pointerup', onPointerEnd);
        window.removeEventListener('pointercancel', onPointerEnd);
        document.removeEventListener('lostpointercapture', onPointerEnd);
        // Through the handle, from the channel's value at release (its latest commit).
        if (tail === null) {
          const at = handleNow(h);
          const now = handleValue(at, releaseWrite);
          // A channel served `writable: false` since the press takes no release,
          // nor does an enum channel that lists states, none of which it is, nor
          // a channel of another kind (a lost one states none).
          if (now === null || servedNotWritable(at)) return;
          if (refusedNoState(at, [releaseWhat], true)) return;
          if (!notConnected(at) && outdated(at, releaseWhat, pressedFor, true)) return;
          h.put(now);
        } else appended.release?.();
      };
      endHold.current = end;
      window.addEventListener('pointerup', onPointerEnd);
      window.addEventListener('pointercancel', onPointerEnd);
      document.addEventListener('lostpointercapture', onPointerEnd);

      if (g === null || tail === null) return 'passthrough';
      const result = await runGate(g, [pressWrite], {
        ...runOptions(false, dialog),
        tail,
        release: releaseWrite,
      });
      settle(result);
      return result;
    },
    [
      settle,
      granted,
      refusedOutright,
      refusedNotWritable,
      refusedArray,
      handleNow,
      outdated,
      refusedNoState,
    ]
  );

  const write = useCallback<GatedWrite['write']>(
    (...args) => keeping(() => writeNow(...args)),
    [keeping, writeNow]
  );
  const press = useCallback<GatedWrite['press']>(
    (...args) => keeping(() => pressNow(...args)),
    [keeping, pressNow]
  );

  // A blocked node is asked: the answer is no, before any prompt.
  const askPassword = password === undefined && blocked === undefined ? null : granted;

  const willAsk = useCallback((): boolean => {
    const { gate, handle: h, asks, password, blocked, skipped } = latest.current;
    if (!h.address || skipped || blocked !== undefined || servedNotWritable(h)) return false;
    return prompts(gate, password) || runAsks(gateFor(gate, h.address), asks);
  }, []);

  const controlLimits = useCallback((): { readonly low: number; readonly high: number } | null => {
    const { gate, handle: h } = latest.current;
    const g = h.address ? gateFor(gate, h.address) : null;
    if (g?.controlLimits === undefined) return null;
    try {
      return g.controlLimits(h.address) ?? null;
    } catch {
      return null;
    }
  }, []);

  // A blocked node's reason comes first, then writes off, then a channel served
  // `writable: false`, then the password (`unavailable` is null while writes are off).
  const disabled = blocked !== undefined || writes.disabled || notWritable || unavailable !== null;
  const reason =
    blocked ??
    (writes.disabled ? writes.reason : null) ??
    (notWritable ? NOT_WRITABLE_REASON : null) ??
    unavailable ??
    writes.reason;
  return useMemo(
    () => ({ resetKey, write, press, askPassword, disabled, reason, willAsk, controlLimits }),
    [resetKey, write, press, askPassword, disabled, reason, willAsk, controlLimits]
  );
}
