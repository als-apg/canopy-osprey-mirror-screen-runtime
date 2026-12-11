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
// A node with a write password (`writePasswordHash`, writePassword.ts) asks
// for it before every write, a local channel's included; a write whose
// password is not given sends nothing. A momentary press asked for it is one
// [press, release] run, as with the dialog: the pointer is up by then. Where
// the password cannot be asked for or checked, the widget is inert and says
// why (`passwordUnavailable`).

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWriteGate, useWritesState } from './WriteGate.js';
import { bitWord } from '../pv-wrappers/bits.js';
import { WRITES_LIVE, allConfirmed, valueToSend } from './types.js';
import { passwordGranted, passwordUnavailable, writePasswordOf } from './writePassword.js';
import type { WritePassword } from './writePassword.js';
import type {
  BitTarget,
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
  put(value: WriteValue): void;
}

/** What a widget writes: a value, or one bit of the channel's word. */
export type WriteWhat = WriteValue | BitTarget;

/**
 * `'passthrough'`: written straight through the handle. `'skipped'`: nothing
 * written (no address, a press while a hold is already in progress, or a bit
 * write through the handle while the channel holds no 32-bit word).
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
   * Ask for the node's password, as a write does, before an act that writes
   * later (an entry staging its value): true when it was given. Null when the
   * node has no password. Writes nothing.
   */
  askPassword: (() => Promise<boolean>) | null;
  /**
   * True while the machine does not accept this write, or the node's password
   * cannot be asked for here: the widget renders inert.
   */
  disabled: boolean;
  /** Why it is disabled (its description and hover); null while not disabled. */
  reason: string | null;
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
function gateFor(gate: WriteGateService | null, address: string): WriteGateService | null {
  return gate === null || LOCAL_SCHEME.test(address) ? null : gate;
}

async function runGate(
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
  const options: GatedWriteOptions =
    dialog === undefined
      ? asks
        ? ASKS
        : ASKS_NOTHING
      : asks
        ? { confirm: true, dialog }
        : { dialog };
  return password === undefined ? options : { ...options, password };
}

const ASKS: GatedWriteOptions = Object.freeze({ confirm: true });
const ASKS_NOTHING: GatedWriteOptions = Object.freeze({});

/** The options of a gate run: the dialog asked for, and what it says. */
function runOptions(
  asks: boolean,
  dialog: WriteDialogText | undefined
): WriteRunOptions | undefined {
  const options: WriteRunOptions = {};
  if (asks) options.confirm = true;
  if (dialog !== undefined) options.dialog = dialog;
  return Object.keys(options).length > 0 ? options : undefined;
}

/**
 * What a write through the handle sends now: `valueToSend` over the channel's
 * value as the handle holds it (a local channel never written reads 0), or
 * null for a bit write while the channel holds no 32-bit word.
 */
function handleValue(h: WritableHandle, what: WriteContent): WriteValue | null {
  return valueToSend(what, bitWord(h.address, h.connected === true, h.value));
}

/** What a widget writes, as the content of a write request. */
function content(what: WriteWhat): WriteContent {
  return typeof what === 'object' ? { bit: { index: what.index, on: what.on } } : { value: what };
}

export function useGatedWrite(handle: WritableHandle, options?: GatedWriteOptions): GatedWrite {
  const gate = useWriteGate();
  const asks = options?.confirm === true;
  const dialog = options?.dialog;
  const password = options?.password;
  const statement = useWritesState();
  const writes = gateFor(gate, handle.address) === null ? WRITES_LIVE : statement;
  const [resetKey, setResetKey] = useState(0);

  // The gate and handle of the latest commit, read by the stable callbacks.
  const latest = useRef({ gate, handle, asks, dialog, password });
  useLayoutEffect(() => {
    latest.current = { gate, handle, asks, dialog, password };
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

  /** Whether the node's password, if it has one, was given; settles a refusal. */
  const granted = useCallback(async (): Promise<boolean> => {
    const { gate, password, dialog } = latest.current;
    const refuse = (text: string) =>
      gate?.refused !== undefined ? gate.refused(text) : console.warn(`[canopy] ${text}`);
    if (await passwordGranted(gate, password, dialog, refuse)) return true;
    settle('declined');
    return false;
  }, [settle]);

  const write = useCallback(
    async (value: WriteWhat, options?: WriteOptions): Promise<GatedWriteResult> => {
      const { gate, handle: h, asks, dialog, password } = latest.current;
      if (!h.address) return 'skipped';
      // Only a node with a password waits here: the others write in the event.
      if (password !== undefined && !(await granted())) return 'declined';
      const g = gateFor(gate, h.address);
      if (g === null) {
        const now = handleValue(h, content(value));
        if (now === null) return 'skipped';
        h.put(now);
        return 'passthrough';
      }
      const request: WriteRequest = { pv: h.address, ...content(value) };
      if (options?.entered !== undefined) request.entered = options.entered;
      if (options?.chosen !== undefined) request.chosen = options.chosen;
      const result = await runGate(g, [request], runOptions(asks, dialog));
      settle(result);
      return result;
    },
    [settle, granted]
  );

  const press = useCallback(
    async (
      pressValue: WriteWhat,
      releaseValue: WriteWhat,
      pointerId?: number
    ): Promise<GatedWriteResult> => {
      if (endHold.current) return 'skipped'; // one run per click
      const { gate, handle: h, asks, dialog, password } = latest.current;
      const pv = h.address;
      if (!pv) return 'skipped';
      if (password !== undefined && !(await granted())) return 'declined';
      const g = gateFor(gate, pv);
      const pressWrite: WriteRequest = { pv, ...content(pressValue) };
      const releaseWrite: WriteRequest = { pv, ...content(releaseValue), release: true };

      // Asked for a password, the pointer is up by now: through the handle
      // the press and its release go at once, each computed when it is sent.
      if (g === null && password !== undefined) {
        const now = handleValue(h, pressWrite);
        if (now === null) return 'skipped';
        h.put(now);
        const after = handleValue(
          latest.current.handle.address === pv ? latest.current.handle : h,
          releaseWrite
        );
        if (after !== null) h.put(after);
        return 'passthrough';
      }
      if (g !== null && (asks || password !== undefined || g.confirmWrites())) {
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
          const latestHandle = latest.current.handle;
          const at = latestHandle.address === pv ? latestHandle : h;
          const now = handleValue(at, releaseWrite);
          if (now !== null) h.put(now);
        } else appended.release?.();
      };
      endHold.current = end;
      window.addEventListener('pointerup', onPointerEnd);
      window.addEventListener('pointercancel', onPointerEnd);
      document.addEventListener('lostpointercapture', onPointerEnd);

      if (g === null || tail === null) return 'passthrough';
      const result = await runGate(g, [pressWrite], { ...runOptions(false, dialog), tail });
      settle(result);
      return result;
    },
    [settle, granted]
  );

  const askPassword = password === undefined ? null : granted;

  // A password that cannot be asked for here makes the widget inert, as a gate
  // that refuses does (unavailable.ts words both).
  const unavailable = writes.disabled ? null : passwordUnavailable(gate, password);
  const disabled = writes.disabled || unavailable !== null;
  const reason = unavailable ?? writes.reason;
  return useMemo(
    () => ({ resetKey, write, press, askPassword, disabled, reason }),
    [resetKey, write, press, askPassword, disabled, reason]
  );
}
