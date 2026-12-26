// Write-gate types: what a widget hands the gate and what the gate returns.
//
// One write's outcome is the SDK client's `WriteOutcome`, the value its
// `HarePVService.submit()` resolves to. The composition root (the viewer)
// adapts `submit()` to `WriteGateService`; nothing in this package calls it.

import type { WriteOutcome } from '@slaclab/canopy-client';
import { bitValue } from '../pv-wrappers/bits.js';
import type { MadeFor } from './madeFor.js';
import type { WritePasswordHash } from './writePassword.js';

export type { WriteOutcome, WriteOutcomeKind } from '@slaclab/canopy-client';

/**
 * A value a widget writes to a PV: a scalar, or a whole array. An array is
 * never written to a local channel (`ELEMENT_NOT_LOCAL`).
 */
export type WriteValue = number | string | boolean | ReadonlyArray<number | string>;

/**
 * What a gate sends for one write (`valueToSend`): a scalar, or a whole array
 * as a fresh, mutable copy, so it is what the SDK's `submit()` takes. The SDK
 * types and its scalar `put` are untouched.
 */
export type SentValue = number | string | boolean | Array<number | string>;

/**
 * One element of a channel's array, set to `value`: the write of a table
 * cell. The rest of the array is the channel's when the write is sent
 * (`valueToSend`), so the other elements are never written back stale.
 */
export interface ElementTarget {
  /** The element, counted from 0. */
  readonly index: number;
  readonly value: number;
}

/** What the gate knows of a channel's readback beside its value, for a write computed from it. */
export interface Readback {
  /** The value's kind as the source reports it; an element is written only into a `waveform`. */
  readonly valueKind?: string | null;
  /** The states an enum channel lists: a write on one bit sends the number of one of them only. */
  readonly states?: readonly string[] | null;
  /** A server error on the value (an array cut at `max_array_elements`): nothing is written. */
  readonly error?: string | null;
}

/**
 * One bit of a channel's word, set (`on`) or cleared: the write of a control
 * on one bit. The rest of the word is the channel's when the write is sent
 * (`valueToSend`), so the other bits are never written back stale; the bit's
 * state is the one the operator asked for at the click.
 */
export interface BitTarget {
  /** The bit, 0 to 31. */
  readonly index: number;
  readonly on: boolean;
  /**
   * Send the word as a signed 32-bit value, whatever the sign of the word it
   * was computed from (a pv-button's `signedWord`): bit 31 set is negative.
   */
  readonly signed?: boolean;
}

/**
 * What one write sends: a value, one bit of the channel's word, one element of
 * its array, or several elements of it. The variants are told apart by key,
 * never by the value's type.
 */
export type WriteContent =
  | { value: WriteValue; bit?: undefined; element?: undefined; elements?: undefined }
  | { bit: BitTarget; value?: undefined; element?: undefined; elements?: undefined }
  | { element: ElementTarget; value?: undefined; bit?: undefined; elements?: undefined }
  | {
      elements: ReadonlyArray<ElementTarget>;
      value?: undefined;
      bit?: undefined;
      element?: undefined;
    };

/** One write of a run. */
export type WriteRequest = WriteContent & {
  pv: string;
  /**
   * The text the operator typed when `value` was parsed from it (a text
   * entry's draft), for the confirmation dialog to show beside the value. It
   * is never sent: the write is `value`.
   */
  entered?: string;
  /**
   * The text of the item the operator chose when `value` is its index (an
   * enum string the channel has more than once), for the confirmation dialog
   * and the toast to show in place of the bare index. It is never sent.
   */
  chosen?: string;
  /**
   * What the channel was when the operator asked for the write, where that was
   * before the run (a password was asked for, a value was staged): a gate that
   * knows the channel sends nothing once it is another one (`writeOutdated`).
   * Without it the gate compares with the channel as the run starts. It is
   * never sent.
   */
  madeFor?: MadeFor;
  /**
   * A momentary button's release. It is sent iff the write before it resolved
   * `confirmed`, `mismatch`, `unconfirmed` or `unknown` — unlike every other
   * write, an `unknown` press does not stop it, so a held output is not left
   * pressed when the press's fate is unknown.
   */
  release?: boolean;
  /**
   * Seconds the gate waits before it sends this write, counted from when the
   * write before it resolved. A write that is not sent (the run stopped) is
   * not waited for, and the run's `check` is asked after the wait. For a
   * press that states a pause between two of its writes.
   */
  waitBefore?: number;
  /**
   * What this write's row says in the confirmation dialog, under its values;
   * with `kind: 'consequence'` it is marked as a warning, and the confirm
   * button takes the danger style while the write is among those to be sent.
   * It is never sent.
   */
  say?: Pick<WriteDialogText, 'text' | 'kind'>;
};

/**
 * What `write` sends when the channel holds `current`: its `value` (an array
 * copied), for a write on one bit the 32-bit word `current` with that bit set
 * or cleared (signed as `current` is, or always signed with the bit's
 * `signed`), and for a write on elements the whole array `current` with those
 * elements set, built now from the readback.
 *
 * Null — nothing is sent — for a bit write while `current` is no 32-bit word
 * (no value yet, disconnected, text, out of range) or the result is no state of
 * an enum channel (`readback`), and for an element write
 * when `readback` is not given or its `valueKind` is not `waveform`, it
 * carries a server error, `current` is not an array or holds an element that
 * is not a number (a string waveform), an index is not an element of it, or a
 * value is not a finite number.
 */
export function valueToSend(
  write: WriteContent,
  current: unknown,
  readback?: Readback
): SentValue | null {
  if (write.bit !== undefined) {
    return bitValue(current, write.bit, readback);
  }
  if (write.element !== undefined) return withElements(current, [write.element], readback);
  if (write.elements !== undefined) return withElements(current, write.elements, readback);
  const value = write.value;
  return Array.isArray(value)
    ? [...(value as ReadonlyArray<number | string>)]
    : (value as SentValue);
}

/** The array `current` with `targets` set, or null where an element write sends nothing. */
function withElements(
  current: unknown,
  targets: ReadonlyArray<ElementTarget>,
  readback: Readback | undefined
): number[] | null {
  if (readback === undefined || readback.valueKind !== 'waveform') return null;
  if (readback.error !== undefined && readback.error !== null) return null;
  if (!Array.isArray(current) || targets.length === 0) return null;
  const array: number[] = [];
  for (const element of current as unknown[]) {
    if (typeof element !== 'number') return null;
    array.push(element);
  }
  for (const { index, value } of targets) {
    if (!Number.isInteger(index) || index < 0 || index >= array.length) return null;
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    array[index] = value;
  }
  return array;
}

/**
 * What a run's confirmation dialog says, beyond its writes. It never decides
 * whether the dialog opens: a gate reads it only for a dialog it opens anyway.
 */
export interface WriteDialogText {
  /** The question in the title (the node's `confirmTitle`). */
  title?: string;
  /** One sentence under the title (the node's `confirmText`). */
  text?: string;
  /** The word on the confirm button (the node's `confirmVerb`). */
  verb?: string;
  /**
   * `'consequence'` (the node's `confirmKind`): the sentence is drawn as a
   * warning and the confirm button in the danger style.
   */
  kind?: 'consequence';
  /**
   * The label of the widget or node that asked. Without a `title` or a `verb`
   * the dialog builds them from it.
   */
  label?: string;
  /**
   * What the run is, for a built title: `'set'` a value the operator chose
   * for a channel, `'press'` the press of a control, `'apply'` a scope of
   * staged values.
   */
  action?: 'set' | 'press' | 'apply';
}

/** A row of the dialog that is only listed: it has no checkbox and is never written. */
export interface NotRestorableRow {
  /** What the row names, as text: a channel, or a channel and its bit. */
  channel: string;
  /** Why it cannot be written. */
  reason: string;
}

/** A dialog whose rows the operator selects, and what it lists beside them. */
export interface WriteRowSelection {
  /** Rows shown after the writes, each with its reason. */
  notRestorable?: readonly NotRestorableRow[];
  /** One line above the rows. */
  notice?: string;
}

export interface WriteRunOptions {
  /**
   * Writes known only after the run has started: a momentary button's release
   * with confirmation off, appended when the pointer comes up. The gate sends
   * them after every listed write has resolved, under the same rules; the
   * promise never rejects and may resolve to an empty list.
   */
  tail?: Promise<readonly WriteRequest[]>;
  /**
   * The release the `tail` of a held press will bring, known already at the
   * press: the gate judges the two together when it sends the press, which may
   * have waited for another run. It is sent by the `tail` only.
   */
  release?: WriteRequest;
  /**
   * The screen asks for the confirmation dialog before this run. It only adds
   * a dialog: a gate that asks on its own account (the deployment's setting,
   * a backend whose write state is `asked`) asks whatever this says.
   */
  confirm?: boolean;
  /** What the dialog says, when one opens. It does not open one. */
  dialog?: WriteDialogText;
  /**
   * The operator selects in the dialog which of the listed writes are sent.
   * It opens the dialog, as `confirm` does. All are selected at first; with
   * none selected the dialog cannot be confirmed. The run is then the
   * selected writes only, in their order: the others are neither checked nor
   * sent and have no outcome in the result. A run with no writes still opens
   * the dialog when it has `notRestorable` rows to list, and ends 'declined'.
   */
  select?: WriteRowSelection;
  /**
   * Name the channel in the run's summary when a write was not confirmed, and
   * say whether its value was sent: "<channel>: not sent; <detail> (k of n
   * written)", "<channel>: sent, readback differs; <detail> ...". For a run
   * whose writes the operator did not just type one by one (a whole scope of
   * staged values).
   */
  nameStopped?: boolean;
  /**
   * Stop the run at the first write that is not confirmed, a readback
   * mismatch and an unconfirmed write included. Without it a run goes on
   * after those two, as a click's writes always have.
   */
  stopUnlessConfirmed?: boolean;
  /**
   * Asked for each listed write just before it is sent, and for all of them
   * when the dialog is confirmed: why the write must not be sent any more
   * (text for the summary), or null. A reason stops the run there; that
   * write and those after it are not sent. `index` is the write's place in
   * the list given to `run()`, also when only some of them were selected.
   */
  check?: (write: WriteRequest, index: number) => string | null;
  /**
   * An intermediate run of a repeating act (the runs a camera region's drag
   * makes before the release): no toast when every write was confirmed or a
   * newer value replaced one (coalesced). A failure still shows its toast. It
   * changes nothing that is sent.
   */
  quiet?: boolean;
  /**
   * What made this run ("Apply saved set"), for the gate's log of the writes
   * it sent: each write the run sends is listed with it. Sends nothing.
   */
  via?: string;
  /**
   * An action list asks for this run after it reloaded the screen itself. The
   * control that started it is gone on purpose, so the arrival of the reloaded
   * document does not close its dialog; a later reload does.
   */
  afterReload?: boolean;
}

/** A plan a press asks the plan queue to take: its name and its arguments by name. */
export interface PlanRequest {
  plan: string;
  args: Readonly<Record<string, unknown>>;
}

/**
 * What became of a plan request: `'queued'` the queue took it, `'declined'`
 * the operator declined the dialog, `'refused'` nothing was queued (the gate
 * or the queue said why, where the gate shows results).
 */
export type PlanResult = 'queued' | 'declined' | 'refused';

/** `'declined'`, or the outcome of each write that was sent, in order. */
export type WriteRunResult = 'declined' | readonly WriteOutcome[];

/**
 * The gate a composition root provides for machine writes.
 *
 * `run()` takes one click's writes: at most one confirmation dialog (the
 * gate's own rule, or the run's `confirm` option), then the
 * writes in order, continuing only after `confirmed`, `mismatch` or
 * `unconfirmed` (a `release` write: see `WriteRequest.release`). It never
 * rejects.
 */
export interface WriteGateService {
  /** Whether a run opens a confirmation dialog first (read at each run). */
  confirmWrites(): boolean;
  run(writes: readonly WriteRequest[], options?: WriteRunOptions): Promise<WriteRunResult>;
  /**
   * Whether machine writes are accepted now. The same object is returned
   * while nothing changed. A gate without it makes no statement and is never
   * inert.
   */
  writes?(): WritesState;
  /** Calls `listener` when `writes()` may have changed. Returns an unsubscribe. */
  subscribeWrites?(listener: () => void): () => void;
  /**
   * Show `text` where the gate shows the results of writes, for a run that
   * was refused before it reached the gate. Sends nothing.
   */
  refused?(text: string): void;
  /**
   * Ask the plan queue to take a plan, as a run of writes is sent: refused
   * while writes are not accepted, behind the same confirmation dialog rule
   * (`options.confirm` adds the dialog, `options.dialog` words it), with the
   * result shown where write results are. Never rejects. A gate without it
   * has no plan queue.
   */
  queuePlan?(
    request: PlanRequest,
    options?: Pick<WriteRunOptions, 'confirm' | 'dialog' | 'afterReload'>
  ): Promise<PlanResult>;
  /**
   * Show `text` where the gate shows the results of writes, as done: for
   * something a press did that was not a write (a set of values saved).
   * Sends nothing.
   */
  said?(text: string): void;
  /**
   * Ask the operator for a node's password before its write or its click's
   * actions (writePassword.ts): true once the typed text hashes to
   * `request.hash`, false when the prompt was cancelled or the password could
   * not be checked. The typed text is never sent or kept. A gate without it
   * cannot ask, and a node with a password then writes nothing.
   */
  askPassword?(request: PasswordRequest): Promise<boolean>;
  /**
   * Keep `pv` subscribed until the returned function is called, as a run keeps
   * its channels: for a writer that may leave the screen between its act and
   * its run. A gate without it knows a channel by the widgets that show it.
   */
  keep?(pv: string): () => void;
  /**
   * The control limits the machine states for `pv` (its low and high drive
   * limits), or null while it states none. A gate without it states none for
   * any channel.
   */
  controlLimits?(pv: string): { readonly low: number; readonly high: number } | null;
}

/** What a password prompt asks for: the node's hash, and what its dialog says. */
export interface PasswordRequest {
  hash: WritePasswordHash;
  dialog?: WriteDialogText;
}

/**
 * Whether the machine accepts writes. `disabled` widgets render inert, with
 * `reason` (never null while disabled) as their description and hover.
 */
export interface WritesState {
  readonly disabled: boolean;
  readonly reason: string | null;
}

/** The state of a gate that makes no statement, and of every local channel. */
export const WRITES_LIVE: WritesState = Object.freeze({ disabled: false, reason: null });

/** Whether a write was sent and answered: confirmed, or read back as another value or not at all. */
export function wasSent(o: WriteOutcome): boolean {
  return o.outcome === 'confirmed' || o.outcome === 'mismatch' || o.outcome === 'unconfirmed';
}

/** True when a run sent at least one write and every sent write was confirmed. */
export function allConfirmed(result: WriteRunResult): boolean {
  return (
    result !== 'declined' && result.length > 0 && result.every((o) => o.outcome === 'confirmed')
  );
}
