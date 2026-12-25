// The viewer's write gate: one per open screen, over the hare base only.
//
// It adapts the SDK's `submit()` to the widgets' `WriteGateService`.
//
// A run that sends nothing ends in one of these refusals, named by the toast
// it shows (the SDK's clientOutcome texts):
//
//   "target changed"   clientOutcome('target-changed'): "the control target or its write
//                      state changed; nothing written". The socket closed, the
//                      binding changed, or no heartbeat came in time.
//   "writes changed"   clientOutcome('write-state-changed', label): "the write state of
//                      <label> changed; nothing written". The live socket's
//                      statement says `off`, `locked`, `held` or a word this
//                      client does not know, or it changed under an open
//                      dialog.
//   "coalesced"        WRITE_OUTCOME_COALESCED_TOAST: a newer value replaced the write.
//
// The gate's rules:
//
//   writes()      inert while the live socket's statement is neither `on` nor
//                 `asked` (its reason, else a sentence naming the label; at
//                 `held`, a watchdog's hold on the session, the reason is the
//                 hold's), and while no heartbeat is seen on an open socket
//                 once the page has seen a statement ("Reconnecting to
//                 <label>"). A null statement on a live socket is a legacy
//                 frame: live. Before any statement the page is live, and
//                 run() answers "target changed" as below.
//   run(writes)   refused while writes() is inert: nothing sent, no dialog, one
//                 toast ("writes changed" for a statement, "target changed" for
//                 a closed socket). A run queued behind an open dialog is
//                 re-checked when its turn comes. Otherwise at most one
//                 confirmation dialog (iff confirmWrites, always under
//                 `asked`, and whenever the run asks for it with its `confirm`
//                 option: a screen can add the dialog, never remove it),
//                 opened only with a seen heartbeat and the link up
//                 (else "target changed"); the binding and statement are
//                 captured when it opens. While it is open, nothing is sent
//                 if: the binding changes on a live socket ("target changed"
//                 at once); a live frame for its binding says a word other
//                 than the one it opened under (`off`, `locked`, `held`, a word
//                 this client does not know, `asked` -> `on` and `on` ->
//                 `asked` alike: "writes changed" at once); the socket closes,
//                 or a live frame says `applying` (either cause). The last two close it
//                 at once and the run answers "target changed" with no toast of
//                 its own: the toast waits for the next socket's first
//                 heartbeat, "writes changed" when it carries the same binding
//                 and a different write state than the dialog opened under,
//                 else "target changed". It is "target changed" too when that
//                 heartbeat is later than FIRST_HEARTBEAT_BOUND_MS after the
//                 next socket opens or CLOSE_TOAST_BOUND_MS after the close.
//                 Runs queued behind a dialog closed this way share its toast:
//                 one for them all. confirm() re-checks all of this, the write
//                 statement included. Then the writes in order, each with the
//                 screen's origin, the captured binding and, after a confirmed
//                 dialog, `confirmed: true` (the `tail` and a momentary release
//                 included), continuing only
//                 after `confirmed`, `mismatch` or `unconfirmed` (a release
//                 write: also after `unknown`), and never after a coalesced
//                 result (it counts as not written). A write with `waitBefore`
//                 is sent that many seconds after the write before it
//                 resolved; the wait is part of the run (the run stays busy
//                 and serialised through it), is skipped when the run has
//                 stopped, and comes before the write's `check`. A `tail` is sent after the
//                 listed writes under the same rule. One summary toast, which
//                 leaves on its own (WRITTEN_TOAST_MS for "written", TOAST_MS
//                 otherwise), stays while held (hovered or focused), and is one
//                 of at most TOAST_CAP: a newer one drops the oldest.
//   queuePlan     a press that asks the plan queue to take a plan (present only
//                 over a backend with a plan queue). It goes the way of a
//                 run that writes: refused while writes() is inert or the
//                 guard is armed, the same dialog rule and the same slot (the
//                 dialog state carries the plan in place of writes), the
//                 same reasons to close an open dialog unsent, and the
//                 captured binding handed on with the request. The queue
//                 answers whether it took the plan; one toast says so
//                 ("queued: <plan>", or the queue's reason). A queue that
//                 does not answer leaves it unknown, and the toast says that.
//   askPassword   a node's write password (writePassword.ts in the widgets),
//                 asked for before its write or its click's actions: one
//                 prompt at a time (an ask while one is open answers false).
//                 The typed text is hashed here, compared and dropped; it is
//                 never sent, kept or shown. A wrong one keeps the prompt open
//                 and says so; Cancel answers false; text that cannot be
//                 hashed closes it with one toast and answers false. A right
//                 one answers true and nothing more: the write that follows
//                 goes through run() as any other. The prompt counts as busy.
//   dialogs       one slot per gate: further runs queue FIFO, never stacked.
//                 The dialog state carries what the view words it with: the
//                 target's name, its kind and notice where the backend states
//                 them, and what the run says (its `dialog` option: the
//                 screen's title, sentence, button word and kind, the
//                 widget's label). None of it decides whether a dialog opens
//                 or what is sent.
//   selection     a run with the `select` option always opens the dialog, and
//                 the gate holds which of its writes are selected (all at
//                 first; selectWrite() changes one). confirm() does nothing
//                 while none is. The confirmed run is the selected writes, in
//                 order and under the same stop rule: `check` is asked for
//                 them only, each with its index in the whole list, and "(k of
//                 n written)" counts them. The rows it lists as not
//                 restorable are text, never writes.
//   bit writes    a write on one bit (`bit`: the bit and the state asked for
//                 at the click) is sent as the word the channel holds when it
//                 is sent (`currentValue`) with that bit set or cleared; the
//                 dialog shows that word live (`sends`). While the channel
//                 holds no 32-bit word, or on an enum channel (its kind and
//                 states read at the same moment) the word is the number of
//                 no state, the write is refused there
//                 (`bitRefusal`) and the run stops; a listed press is not sent
//                 where the release after it would be refused so.
//   element writes a write on elements of an array (`element`, `elements`: the
//                 index and number asked for at the edit) is sent as the whole
//                 array the channel holds when it is sent (`currentValue`) with
//                 those elements set, through `submit`; the dialog shows
//                 that array live (`sends`). It is refused there
//                 (ELEMENT_ARRAY_UNKNOWN) and the run stops when the backend
//                 does not state the channel's `valueKind` as `waveform`, states
//                 a server error on it (`error`, an array cut short), or the
//                 value is not an array of numbers holding every index asked
//                 for.
//   made for      a write of a value is made for the channel as it was at the
//                 click (`madeFor`, else as the run starts): just before it is
//                 sent the channel's kind and states are read again, and it is
//                 refused, and the run stops, when the kind is another or the
//                 value no longer names the state it named (`writeOutdated`).
//                 A backend that states no kinds is not compared.
//   not writable  a write to a channel the backend serves `writable: false`
//                 (Hare's meta) is refused: the run sends nothing when a
//                 listed write's channel is not writable as it starts, and a
//                 write whose channel turned not writable since (under an
//                 open dialog, in a waiting tail) is refused when its turn to
//                 be sent comes, and the run stops there. One toast names the
//                 channel. This is the backstop for every writer, the widgets'
//                 hook (which refuses first) and action dispatch alike.
//   not connected a write to a channel the page does not show as connected
//                 (lost, or never connected) is refused in the same places and
//                 with the same toast. One write is let through: a release
//                 directly after the press this gate sent to the same channel
//                 in the same run, so that a channel lost while a button is
//                 held is not left at the press value.
//   quiet         a run with the `quiet` option (an intermediate run of a
//                 ROI drag) shows no toast when every write was confirmed
//                 or a newer value replaced one (coalesced); any other ending
//                 toasts as for every run. It changes nothing that is sent.
//   serialising   multi-write runs (more than one write, or a tail) run one
//                 at a time per screen; a single write goes straight to the
//                 SDK, whose per-PV slot coalesces it.
//   input guard   a run that starts while the window's guard is armed
//                 (guard.ts) sends nothing and opens no dialog; it shows the
//                 notice GUARD_NOTICE and resolves 'declined'. Only the start
//                 is checked: a run already started completes.
//   busy          an open or queued dialog, or a multi-write run (a held
//                 momentary press included) from its start to its end; the
//                 transitions are reported to the window's guard.
//   dropOpen()    a screen that reloads: the open dialog and those queued
//                 behind it are dropped as on dispose() (resolved 'declined',
//                 nothing sent, nothing shown), and an open password prompt is
//                 answered false. Runs already sending go on. When only the
//                 document is replaced, `afterReload` runs stay.
//   dispose()     drops queued runs and an open dialog (resolved 'declined',
//                 nothing sent, nothing shown) and an open password prompt
//                 (answered false); runs already sending finish without a
//                 toast.
//   writeLog()    every write sent to the backend since the gate was made,
//                 in order, with the gate's outcome. Writes not sent (a
//                 declined run, a refusal, a check, a bit with no word, an
//                 element its readback cannot carry, a value a newer one
//                 replaced before its turn) are not listed. An array is
//                 logged by its length and the elements the write changed,
//                 built once the backend answered. The log survives
//                 dispose() and activate(). Each entry has its place in
//                 the order of sending (`order`), and sentCount() is the
//                 place of the next write: a reader that wants the writes
//                 from one moment on notes it then, and needs no clock.
//
// Local channels (loc://, formula://) never reach a gate: the widgets' hook and
// dispatchActions keep them on the instance router.

import { WRITE_OUTCOME_COALESCED_TOAST, clientOutcome } from '@slaclab/canopy-client';
import {
  BIT_VALUE_UNKNOWN,
  bitRefusal,
  madeForOf,
  NOT_CONNECTED_REASON,
  NOT_WRITABLE_REASON,
  stateRefusal,
  valueToSend,
  writeOutdated,
} from '@slaclab/canopy-screen-widgets';
import type {
  HareHeartbeatState,
  HareWrites,
  PVWriteOrigin,
  SubmitOptions,
  SubscribeOptions,
  WriteOutcome as SdkWriteOutcome,
} from '@slaclab/canopy-client';
import { checkPassword } from '@slaclab/canopy-screen-widgets';
import type {
  MadeFor,
  PasswordRequest,
  WriteDialogText,
  WriteGateService,
  WriteOutcome,
  PlanRequest,
  PlanResult,
  SentValue,
  WriteOutcomeKind,
  WriteRequest,
  WriteRunOptions,
  WriteRunResult,
  WriteValue,
} from '@slaclab/canopy-screen-widgets';
import { arrayWrite, singleValue } from '@slaclab/canopy-screen-runtime';
import type { ArrayWrite, LoggedValue } from '@slaclab/canopy-screen-runtime';
import { elementTargets, writtenText } from './dialogWords.js';
import { GUARD_NOTICE, windowGuard } from './guard.js';
import type { WriteGuard } from './guard.js';

/** One write the gate sent, as its log lists it. It never holds an array. */
type WriteLogEntry = {
  /** When it was sent, ISO-8601. */
  readonly time: string;
  /** Its place in the order the gate's writes were sent in, from 0. */
  readonly order: number;
  readonly channel: string;
  readonly outcome: WriteOutcomeKind;
  /** The run's `via` option, or null. */
  readonly via: string | null;
} & (
  | {
      /** The channel's value just before the send, or null when it held none or an array. */
      readonly old: LoggedValue | null;
      /** The value sent: for a write on one bit the whole word. */
      readonly value: LoggedValue;
      readonly array?: undefined;
    }
  | {
      /** A write of an array or of its elements: what it changed. */
      readonly array: ArrayWrite;
      readonly old?: undefined;
      readonly value?: undefined;
    }
);

/** What the log keeps of the write `w` that sent `value` to a channel holding `old`. */
function written(w: WriteRequest, old: unknown, value: SentValue) {
  if (!Array.isArray(value)) return { old: singleValue(old), value };
  const targets = elementTargets(w);
  return {
    array: arrayWrite(
      old,
      value,
      targets?.map(([index]) => index)
    ),
  };
}

/** The gate's writes state (the widgets' `WritesState`). */
type WritesState = ReturnType<NonNullable<WriteGateService['writes']>>;

/** The write statement as the page knows it. */
export interface WritesStatement {
  /** The current socket's statement; null before one, on a legacy frame, or after a close. */
  readonly writes: HareWrites | null;
  /** Whether this page has seen a statement on any socket. */
  readonly seen: boolean;
}

/**
 * The form a write on elements of an array reads its channel in: a
 * Channel Access CHAR array as its bytes, so `[i] current → new` and the
 * array that is sent are numbers. The confirm dialog reads the same form.
 */
export const ELEMENT_READBACK: SubscribeOptions = { charArrays: 'numbers' };

/** What a gate needs from the page's Hare connection and config. */
export interface WriteBackend {
  /** The current socket's heartbeat state (`HarePVService.heartbeat()`). */
  heartbeat(): HareHeartbeatState;
  /** True while the Hare socket is connected. */
  linkUp(): boolean;
  /** `HarePVService.submit()`: never rejects. */
  submit(pv: string, value: SentValue, options: SubmitOptions): Promise<SdkWriteOutcome>;
  /** Heartbeat changes: first heartbeat, binding change, socket close. Returns an unsubscribe. */
  onHeartbeat(listener: (state: HareHeartbeatState) => void): () => void;
  /** The live confirmWrites value (pending or failed re-reads read true). */
  confirmWrites(): boolean;
  /** The machine the writes go to, for the dialog (DATA's label), or null. */
  machineLabel(): string | null;
  /**
   * What kind of target that is, for the dialog's marker; null, or a backend
   * without it, where only the name is known.
   */
  targetKind?(): WriteTargetKind | null;
  /** Why the target is not served as configured (the heartbeat's notice), or null. */
  targetNotice?(): WriteTargetNotice;
  /** The control limits the channel states, or null where it states none. */
  controlLimits?(pv: string): ControlLimits | null;
  /**
   * Whether the source serves the channel as writable (Hare's meta): `false`
   * refuses every write to it; null, or a backend without it, where the
   * source does not say.
   */
  writable?(pv: string): boolean | null;
  /**
   * Whether the page shows the channel as connected now: `false` (lost, never
   * connected, not answered yet) refuses every new write to it. A backend
   * without it states none, and refuses nothing for it.
   */
  connected?(pv: string): boolean;
  /**
   * Keeps the channel subscribed until the returned function is called. A run
   * keeps its channels: a page that asks and then switches away takes its
   * widgets' subscriptions with it, and the channel is not lost for that.
   */
  keep?(pv: string): () => void;
  /**
   * The channel's value now, or undefined while it has none (not connected,
   * no value yet): the word a write on one bit changes when it is sent. A
   * backend without it has no word, and a write on one bit is not sent.
   * `options` name the form it is read in: a write on elements reads it with
   * `ELEMENT_READBACK`, so a CHAR array is its bytes, not its text.
   */
  currentValue?(pv: string, options?: SubscribeOptions): unknown;
  /**
   * The kind of the channel's value as the source states it (`waveform` for
   * an array), or null where it states none. A backend without it states no
   * kind: a write on elements or on one bit is not sent, and no other write is
   * judged by the kind. `options` as `currentValue`.
   */
  valueKind?(pv: string, options?: SubscribeOptions): string | null;
  /**
   * The states an enum channel lists now, or null where it lists none. A
   * backend that states kinds states these too: without them no write on one
   * bit of an enum channel is sent.
   */
  states?(pv: string): readonly string[] | null;
  /**
   * The server error on the channel's value (an array cut at the server's
   * element limit), or null where there is none. A write on elements of a
   * value with an error is not sent: it would write the cut array back.
   * `options` as `currentValue`.
   */
  error?(pv: string, options?: SubscribeOptions): string | null;
  /** The write statement; a backend without it makes none (every socket reads legacy). */
  writes?(): WritesStatement;
  /** Statement changes (a new statement, a close clearing it). Returns an unsubscribe. */
  onWrites?(listener: () => void): () => void;
  /**
   * Ask the plan queue to take `request`; absent where there is no plan
   * queue. Resolves to whether the queue took it, with its reason when it
   * did not; a rejection reads as "not known".
   */
  queuePlan?(request: PlanRequest, options: PlanSubmitOptions): Promise<PlanAnswer>;
}

/** What travels with a plan request: where it came from and what it was confirmed against. */
export interface PlanSubmitOptions {
  origin: PVWriteOrigin;
  /** The control target the operator saw when the press was accepted. */
  binding: string | null;
  /** Present and true after a confirmed dialog. */
  confirmed?: true;
}

/** The plan queue's answer to a request. */
export interface PlanAnswer {
  queued: boolean;
  /** The queue's own words: why not, or what it queued. */
  detail: string;
}

/**
 * What a write target is: the real machine, a simulation of it, or a test
 * target (a bench, a stand-in).
 */
export type WriteTargetKind = 'machine' | 'simulation' | 'test';

/** The heartbeat's notice on a target that is not served as configured. */
export type WriteTargetNotice = 'fallback' | 'unservable' | null;

/** The range of values a channel accepts, as the channel states it. */
export interface ControlLimits {
  readonly low: number;
  readonly high: number;
}

/**
 * The control limits a channel's metadata states, or null where it states
 * none: both bounds are numbers and the low one is below the high one (a
 * channel with no limits set reads 0 and 0).
 */

export function statedLimits(
  meta: { controlLow?: number | null; controlHigh?: number | null } | null | undefined
): ControlLimits | null {
  const low = meta?.controlLow;
  const high = meta?.controlHigh;
  if (typeof low !== 'number' || typeof high !== 'number') return null;
  if (!Number.isFinite(low) || !Number.isFinite(high) || low >= high) return null;
  return { low, high };
}

/** The open confirmation dialog. */
export interface WriteDialogState {
  readonly id: number;
  readonly writes: readonly WriteRequest[];
  /** The plan the dialog asks about, with no writes; null for a run of writes. */
  readonly plan: PlanRequest | null;
  /** The target's name, or null where it has none. */
  readonly machine: string | null;
  /** The target's kind, or null where only its name is known. */
  readonly targetKind: WriteTargetKind | null;
  readonly targetNotice: WriteTargetNotice;
  /** What the run says in the dialog, or null. */
  readonly say: WriteDialogText | null;
  /** The rows the operator selects, or null for a run without selection. */
  readonly selection: DialogSelection | null;
}

/** What a run's `select` option lists beside its writes. */
type WriteRowSelection = NonNullable<WriteRunOptions['select']>;

/** What a dialog with row selection lists, and which of its writes are selected. */
export interface DialogSelection extends WriteRowSelection {
  /** For each of the dialog's `writes`, whether it is sent on confirm. */
  readonly selected: readonly boolean[];
}

/** The open password prompt. */
export interface PasswordPromptState {
  readonly id: number;
  /** What the node says in its dialog, or null. */
  readonly say: WriteDialogText | null;
  /** The last entry was not the password: the prompt stays open and says so. */
  readonly wrong: boolean;
}

/**
 * The refusal of a write on elements whose array is not known as numbers now:
 * nothing is sent.
 */
export const ELEMENT_ARRAY_UNKNOWN =
  'The array is not known as numbers, so its elements cannot be set; nothing written';

/** Shown when the typed text cannot be hashed here. */
export const PASSWORD_UNCHECKED = 'the password could not be checked here; nothing written';

/**
 * One summary toast. `outcome` is 'confirmed' for "written", 'coalesced' for a
 * coalesce stop, 'guarded' for a run the input guard refused.
 */
export interface WriteToastState {
  readonly id: number;
  readonly outcome: WriteOutcomeKind | 'coalesced' | 'guarded';
  readonly text: string;
}

/** How long a "written" toast stays, and how long any other does, unless held. */
export const WRITTEN_TOAST_MS = 6000;
export const TOAST_MS = 8000;
/** Toasts shown at once; a new one past this drops the oldest. */
export const TOAST_CAP = 3;
/** The broker's heartbeat interval (canopy's hare `heartbeat_interval_s`). */
export const HEARTBEAT_INTERVAL_MS = 5000;
/** How long after the next socket opens its first heartbeat may still choose a closed dialog's toast. */
export const FIRST_HEARTBEAT_BOUND_MS = HEARTBEAT_INTERVAL_MS + 1000;
/** How long after the close a closed dialog's toast may wait at all. */
export const CLOSE_TOAST_BOUND_MS = 30000;

export interface WriteGateState {
  readonly dialog: WriteDialogState | null;
  readonly password: PasswordPromptState | null;
  readonly toasts: readonly WriteToastState[];
}

/** A screen's gate: the widgets' service plus the state its dialog and toasts render. */
export interface ScreenWriteGate extends WriteGateService {
  writes(): WritesState;
  subscribeWrites(listener: () => void): () => void;
  subscribe(listener: () => void): () => void;
  getSnapshot(): WriteGateState;
  /** An open or queued dialog, or a multi-write run in flight. */
  isBusy(): boolean;
  /** The control limits `pv` states, or null: for the dialog's limits row. */
  controlLimits(pv: string): ControlLimits | null;
  /**
   * What `write` sends if it is sent now (`valueToSend` over the channel's
   * value now, and for a write on elements its `valueKind` and `error`), or
   * null when it would not be sent: a write on one bit while the channel holds
   * no 32-bit word, a write on elements its readback cannot carry. The
   * send computes it the same way.
   */
  sends(write: WriteRequest): WriteValue | null;
  /** The writes sent since the gate was made, oldest first (a copy). */
  writeLog(): readonly WriteLogEntry[];
  /**
   * How many writes were sent since the gate was made, the unanswered and the
   * replaced ones included: the `order` of the next one.
   */
  sentCount(): number;
  /** Select or deselect write `index` of the open dialog `id` (a stale id is ignored). */
  selectWrite(id: number, index: number, selected: boolean): void;
  /**
   * Answer the open dialog `id` (a stale id is ignored, and so is a confirm
   * with no write selected).
   */
  confirm(id: number): void;
  decline(id: number): void;
  askPassword(request: PasswordRequest): Promise<boolean>;
  /** Check `typed` against the open prompt `id` (a stale id is ignored). */
  enterPassword(id: number, typed: string): void;
  cancelPassword(id: number): void;
  dismissToast(id: number): void;
  /** Keep toast `id` until released: the pointer is over it, or it has focus. */
  holdToast(id: number): void;
  /** Let a held toast leave after its full time again. */
  releaseToast(id: number): void;
  /** The origin later writes carry (the screen and its revision). */
  setOrigin(origin: PVWriteOrigin): void;
  /**
   * The screen reloads: close what the gate asks now and drop what it waits to
   * ask; nothing is sent. `keepAfterReload`: the reloaded document has arrived,
   * so what an action list asks after its own reload (`afterReload`) stays.
   */
  dropOpen(keepAfterReload?: boolean): void;
  /** (Re)activate after a dispose (React effects may run twice). */
  activate(): void;
  /** Drop queued runs and the open dialog; no further toasts. */
  dispose(): void;
}

/** Outcomes after which the next write of a run is sent. */
const CONTINUES: ReadonlySet<WriteOutcomeKind> = new Set(['confirmed', 'mismatch', 'unconfirmed']);

/** The toasts a quiet run does not show: everything written, or replaced by a newer value. */
const QUIET_OUTCOMES: ReadonlySet<WriteToastState['outcome']> = new Set(['confirmed', 'coalesced']);

/**
 * Whether `next` is sent after `prev` resolved. A `strict` run (its
 * `stopUnlessConfirmed` option) goes on after a confirmed write only.
 */
function continuesAfter(prev: WriteOutcome, next: WriteRequest, strict = false): boolean {
  if (prev.coalesced) return false;
  if (strict) return prev.outcome === 'confirmed';
  if (CONTINUES.has(prev.outcome)) return true;
  return next.release === true && prev.outcome === 'unknown';
}

/** A write that counts as written: k of "(k of n written)". */
function counted(o: WriteOutcome): boolean {
  return !o.coalesced && CONTINUES.has(o.outcome);
}

function localOutcome(o: SdkWriteOutcome): WriteOutcome {
  return {
    outcome: o.outcome,
    row: o.row,
    code: o.code,
    status: o.status,
    detail: o.detail,
    coalesced: o.coalesced,
  };
}

/** In plain words, whether the value of a write that was not confirmed was sent. */
function whetherSent(o: WriteOutcome): string {
  if (o.coalesced) return 'not sent';
  switch (o.outcome) {
    case 'mismatch':
      return 'sent, readback differs';
    case 'unconfirmed':
      return 'sent, not confirmed';
    case 'unknown':
      return 'may have been sent';
    default:
      return 'not sent';
  }
}

/** The gate's own refusals of a channel for its state: their detail names it. */
const namesItsChannel = new WeakSet<WriteOutcome>();

/**
 * The one summary toast of a run of `n` writes that resolved `outcomes`, or
 * null when none is shown: a single coalesced write (the value that replaced
 * it has its own toast). "written" only when all n were confirmed; otherwise
 * the first non-confirmed write's detail (the "coalesced" text for a
 * coalesced one), with "(k of n written)" when n > 1. With `writes` (the
 * run's writes, for a run that asked to have the channel named), that detail
 * is headed by the channel of the write it belongs to and whether its value
 * was sent: "<channel>: not sent; <detail>". A write on elements is named by
 * its channel and the elements it sets, in the dialog's words (never the
 * whole array): "<channel> [3] → 7: not sent; <detail>". The gate's own refusal
 * of a channel names it already, and stands as it is.
 */
export function summarize(
  outcomes: readonly WriteOutcome[],
  n: number,
  writes?: readonly WriteRequest[],
  at?: number
): Omit<WriteToastState, 'id'> | null {
  if (n === 1 && outcomes.length === 1 && outcomes[0].coalesced) return null;
  const first = outcomes.find((o) => o.coalesced || o.outcome !== 'confirmed');
  if (first === undefined && outcomes.length === n && n > 0) {
    return { outcome: 'confirmed', text: 'written' };
  }
  // Fewer outcomes than writes with none failing cannot happen (a run only
  // stops on a failing outcome); read it as nothing written.
  const stop = first ?? localOutcome(clientOutcome('target-changed'));
  const said: Omit<WriteToastState, 'id'> = stop.coalesced
    ? { outcome: 'coalesced', text: WRITE_OUTCOME_COALESCED_TOAST }
    : { outcome: stop.outcome, text: stop.detail };
  // `at`: the index in `writes` of the stopping write, when it is not its
  // index in `outcomes` (a run refused before anything was sent).
  const stopped = first === undefined ? undefined : writes?.[at ?? outcomes.indexOf(first)];
  const channel =
    stopped === undefined || elementTargets(stopped) === null
      ? stopped?.pv
      : `${stopped.pv} ${writtenText(stopped, '')}`;
  const base =
    channel === undefined || namesItsChannel.has(stop)
      ? said
      : { ...said, text: `${channel}: ${whetherSent(stop)}; ${said.text}` };
  if (n <= 1) return base;
  const k = outcomes.filter(counted).length;
  return { ...base, text: `${base.text} (${k} of ${n} written)` };
}

type DialogAnswer =
  /** `selected`: which of the dialog's writes to send; null for all of them. */
  | { kind: 'confirmed'; binding: string | null; selected: readonly boolean[] | null }
  | { kind: 'declined' }
  | { kind: 'dropped' }
  | { kind: 'target_changed' }
  | { kind: 'inert'; outcome: WriteOutcome }
  /** Closed by a socket close or an `applying` frame: "target changed", the toast deferred. */
  | { kind: 'closed' };

interface QueuedDialog {
  writes: readonly WriteRequest[];
  plan: PlanRequest | null;
  say: WriteDialogText | null;
  selection: DialogSelection | null;
  /** Asked by an action list after its own reload (`WriteRunOptions.afterReload`). */
  afterReload: boolean;
  resolve(answer: DialogAnswer): void;
}

/** A write of a run and its index in the list given to `run()`. */
interface ListedWrite {
  readonly write: WriteRequest;
  readonly index: number;
}

interface OpenDialog extends QueuedDialog {
  id: number;
  binding: string | null;
  /** The write state it opened under (a legacy null reads `on`). */
  said: string;
}

/** The one toast of the dialogs a close (or `applying` frame) closed, until it is chosen. */
interface Deferral {
  readonly binding: string | null;
  readonly said: string;
  readonly n: number;
  /** The socket the dialog opened on has closed. */
  closed: boolean;
  /** The next socket is up (its first heartbeat not yet seen). */
  opened: boolean;
  readonly timers: ReturnType<typeof setTimeout>[];
  readonly off: (() => void)[];
}

/** A statement's write state word; a legacy (null) statement is `on`. */
function stateWord(writes: HareWrites | null | undefined): string {
  return writes?.state ?? 'on';
}

/** The words under which writes are accepted: `asked` asks first. */
const LIVE_WORDS: ReadonlySet<string> = new Set(['on', 'asked']);

const EMPTY: WriteGateState = Object.freeze({
  dialog: null,
  password: null,
  toasts: Object.freeze([]),
});

const LIVE: WritesState = Object.freeze({ disabled: false, reason: null });

/** The hover of an inert statement: its reason, else a sentence naming the target. */
function statementReason(writes: HareWrites, label: string | null): string {
  if (writes.reason != null) return writes.reason;
  const target = label ?? 'this target';
  if (writes.state === 'off') return `Writes are off for ${target}`;
  if (writes.state === 'held') return `Writes are held for ${target}`;
  if (writes.state === 'applying') return `Applying the new write state for ${target}`;
  // `locked`, and any word this client does not know.
  return `Writes are locked for ${target}`;
}

export function createWriteGate(
  backend: WriteBackend,
  initialOrigin: PVWriteOrigin,
  guard: WriteGuard = windowGuard
): ScreenWriteGate {
  let origin = initialOrigin;
  let state: WriteGateState = EMPTY;
  let active = true;
  let nextId = 1;
  const listeners = new Set<() => void>();
  const queue: QueuedDialog[] = [];
  let open: OpenDialog | null = null;
  let prompt: {
    id: number;
    hash: PasswordRequest['hash'];
    resolve(granted: boolean): void;
  } | null = null;
  let unwatch: (() => void) | null = null;
  let deferred: Deferral | null = null;
  // Tail of the per-screen chain of multi-write runs.
  let serial: Promise<void> = Promise.resolve();
  // One leave-clock per shown toast, by id; cleared on dismiss, hold and dispose.
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  // Runs holding the gate busy: from the start of a run with a dialog (until
  // its answer) or of a multi-write run (until it ends). Counted at the run,
  // not read off the dialog slot, so a confirmed multi-write run stays busy
  // across the step from its dialog to its writes.
  let holds = 0;
  let busy = false;
  const self = {};

  function updateBusy(): void {
    const next = holds > 0 || open !== null || queue.length > 0 || prompt !== null;
    if (next === busy) return;
    busy = next;
    guard.reportBusy(self, busy);
  }

  function hold(delta: 1 | -1): void {
    holds += delta;
    updateBusy();
  }

  function setState(next: WriteGateState): void {
    state = next;
    for (const l of [...listeners]) l();
  }

  /** A heartbeat seen on an open socket: writes may be offered. */
  function ready(): HareHeartbeatState | null {
    const hb = backend.heartbeat();
    return hb.seen && backend.linkUp() ? hb : null;
  }

  let writesState: WritesState = LIVE;

  /** The current writes state, and the refusal a run gets while it is inert. */
  function statement(): { state: WritesState; refusal: WriteOutcome | null } {
    const said = backend.writes?.() ?? { writes: null, seen: false };
    const label = backend.machineLabel();
    let next: { disabled: boolean; reason: string | null } = LIVE;
    let refusal: WriteOutcome | null = null;
    if (ready() !== null) {
      if (said.writes !== null && !LIVE_WORDS.has(said.writes.state)) {
        next = { disabled: true, reason: statementReason(said.writes, label) };
        refusal = localOutcome(clientOutcome('write-state-changed', label));
      }
    } else if (said.seen) {
      next = { disabled: true, reason: `Reconnecting to ${label ?? 'this target'}` };
      refusal = localOutcome(clientOutcome('target-changed'));
    }
    if (next.disabled !== writesState.disabled || next.reason !== writesState.reason) {
      writesState = next.disabled ? Object.freeze(next) : LIVE;
    }
    return { state: writesState, refusal };
  }

  /** Whether a run opens the dialog: the page's confirmWrites, and always under `asked`. */
  function asks(): boolean {
    return backend.confirmWrites() || stateWord(backend.writes?.().writes) === 'asked';
  }

  /** The one toast and result of a run that sent nothing. */
  function unsent(o: WriteOutcome, n: number): WriteRunResult {
    const outcomes = [o];
    toast(summarize(outcomes, Math.max(n, 1)));
    return outcomes;
  }

  /** Why the open dialog `d` must close now, or null while it may stay open. */
  function verdict(d: OpenDialog): DialogAnswer | null {
    const hb = ready();
    if (hb === null) return { kind: 'closed' };
    if (hb.binding !== d.binding) return { kind: 'target_changed' };
    const word = stateWord(backend.writes?.().writes);
    if (word === d.said) return null;
    if (word === 'applying') return { kind: 'closed' };
    return {
      kind: 'inert',
      outcome: localOutcome(clientOutcome('write-state-changed', backend.machineLabel())),
    };
  }

  /** Show the deferred toast ("writes changed" when `changed`) and stop waiting. */
  function decide(g: Deferral, changed: boolean): void {
    if (deferred !== g) return;
    deferred = null;
    for (const t of g.timers) clearTimeout(t);
    for (const off of g.off) off();
    const o = changed
      ? clientOutcome('write-state-changed', backend.machineLabel())
      : clientOutcome('target-changed');
    toast(summarize([localOutcome(o)], Math.max(g.n, 1)));
  }

  /** Wait for the next socket's first heartbeat to choose `d`'s toast. */
  function defer(d: OpenDialog): void {
    if (deferred !== null) return; // the same close: one toast already waits
    const g: Deferral = {
      binding: d.binding,
      said: d.said,
      n: d.writes.length,
      closed: false,
      opened: false,
      timers: [],
      off: [],
    };
    deferred = g;
    const check = () => {
      if (deferred !== g) return;
      if (!backend.linkUp()) {
        g.closed = true;
        g.opened = false;
        return;
      }
      if (!g.closed) return;
      const hb = backend.heartbeat();
      if (hb.seen) {
        decide(g, hb.binding === g.binding && stateWord(backend.writes?.().writes) !== g.said);
      } else if (!g.opened) {
        g.opened = true;
        g.timers.push(setTimeout(() => decide(g, false), FIRST_HEARTBEAT_BOUND_MS));
      }
    };
    g.timers.push(setTimeout(() => decide(g, false), CLOSE_TOAST_BOUND_MS));
    const offWrites = backend.onWrites?.(check);
    if (offWrites) g.off.push(offWrites);
    g.off.push(backend.onHeartbeat(check));
    check();
  }

  function dropDeferral(): void {
    const g = deferred;
    if (g === null) return;
    deferred = null;
    for (const t of g.timers) clearTimeout(t);
    for (const off of g.off) off();
  }

  function closeDialog(answer: DialogAnswer): void {
    const d = open;
    if (d === null) return;
    open = null;
    unwatch?.();
    unwatch = null;
    if (active) setState({ ...state, dialog: null });
    if (answer.kind === 'closed' && active) {
      defer(d);
      // Runs queued behind it are closed by the same close.
      for (const q of queue.splice(0)) q.resolve({ kind: 'closed' });
    }
    d.resolve(answer);
    pump();
  }

  function closePrompt(granted: boolean): void {
    const p = prompt;
    if (p === null) return;
    prompt = null;
    if (active) setState({ ...state, password: null });
    updateBusy();
    p.resolve(granted);
  }

  /**
   * Drop the open dialog, those queued behind it and the open prompt: nothing
   * is sent. With `keepAfterReload` the dialogs of `afterReload` runs stay.
   */
  function dropOpen(keepAfterReload = false): void {
    const dropped = (d: QueuedDialog) => !(keepAfterReload && d.afterReload);
    for (const q of queue.splice(0)) {
      if (dropped(q)) q.resolve({ kind: 'dropped' });
      else queue.push(q);
    }
    if (open !== null && dropped(open)) closeDialog({ kind: 'dropped' });
    closePrompt(false);
  }

  function pump(): void {
    if (open !== null || !active) return;
    const next = queue.shift();
    if (next === undefined) return;
    const refusal = statement().refusal ?? refusedAny(next.writes);
    if (refusal !== null) {
      next.resolve({ kind: 'inert', outcome: refusal });
      pump();
      return;
    }
    const hb = ready();
    if (hb === null) {
      next.resolve({ kind: 'target_changed' });
      pump();
      return;
    }
    const d: OpenDialog = {
      ...next,
      id: nextId++,
      binding: hb.binding,
      said: stateWord(backend.writes?.().writes),
    };
    open = d;
    const offHeartbeat = backend.onHeartbeat((s) => {
      if (open !== d) return;
      if (!s.seen || !backend.linkUp()) closeDialog({ kind: 'closed' });
      else if (s.binding !== d.binding) closeDialog({ kind: 'target_changed' });
    });
    // A frame announces its statement before its heartbeat is noted: judge a
    // live statement once the same frame's binding is known.
    const offWrites = backend.onWrites?.(() => {
      if (open !== d) return;
      if (!backend.linkUp()) {
        closeDialog({ kind: 'closed' });
        return;
      }
      void Promise.resolve().then(() => {
        if (open !== d) return;
        const v = verdict(d);
        if (v !== null) closeDialog(v);
      });
    });
    unwatch = () => {
      offHeartbeat();
      offWrites?.();
    };
    setState({
      ...state,
      dialog: {
        id: d.id,
        writes: d.writes,
        plan: d.plan,
        machine: backend.machineLabel(),
        targetKind: backend.targetKind?.() ?? null,
        targetNotice: backend.targetNotice?.() ?? null,
        say: d.say,
        selection: d.selection,
      },
    });
  }

  function askFirst(
    writes: readonly WriteRequest[],
    say: WriteDialogText | null,
    {
      plan = null,
      select,
      afterReload = false,
    }: { plan?: PlanRequest | null; select?: WriteRowSelection; afterReload?: boolean } = {}
  ): Promise<DialogAnswer> {
    const selection = select === undefined ? null : { ...select, selected: writes.map(() => true) };
    return new Promise((resolve) => {
      queue.push({ writes, plan, say, selection, afterReload, resolve });
      pump();
    });
  }

  function clearToastTimer(id: number): void {
    const timer = timers.get(id);
    if (timer !== undefined) clearTimeout(timer);
    timers.delete(id);
  }

  function removeToast(id: number): void {
    clearToastTimer(id);
    if (!state.toasts.some((t) => t.id === id)) return;
    setState({ ...state, toasts: state.toasts.filter((t) => t.id !== id) });
  }

  function scheduleToast(t: WriteToastState): void {
    clearToastTimer(t.id);
    const ms = t.outcome === 'confirmed' ? WRITTEN_TOAST_MS : TOAST_MS;
    timers.set(
      t.id,
      setTimeout(() => removeToast(t.id), ms)
    );
  }

  function toast(summary: Omit<WriteToastState, 'id'> | null): void {
    if (summary === null || !active) return;
    const next: WriteToastState = { id: nextId++, ...summary };
    const kept = [...state.toasts, next];
    for (const dropped of kept.splice(0, Math.max(0, kept.length - TOAST_CAP))) {
      clearToastTimer(dropped.id);
    }
    setState({ ...state, toasts: kept });
    scheduleToast(next);
  }

  /** The local refusal of a write its run's `check` no longer lets through, or null. */
  function unsendable(
    check: WriteRunOptions['check'],
    w: WriteRequest,
    index: number
  ): WriteOutcome | null {
    if (check === undefined) return null;
    let reason: string | null;
    try {
      reason = check(w, index);
    } catch {
      reason = 'could not be checked';
    }
    return reason === null ? null : refusedHere(reason);
  }

  /** A write this gate refuses itself, with `reason` for the summary. */
  function refusedHere(reason: string): WriteOutcome {
    return {
      outcome: 'refused',
      // The row a local service gives a write it refuses itself.
      row: 'connector-refused',
      code: null,
      status: null,
      detail: reason,
      coalesced: false,
    };
  }

  /** A backend read of `pv`; a backend that throws reads as `fallback`. */
  function read<T>(
    get: ((pv: string, options?: SubscribeOptions) => T) | undefined,
    pv: string,
    fallback: T,
    options?: SubscribeOptions
  ): T {
    if (get === undefined) return fallback;
    try {
      return options === undefined ? get.call(backend, pv) : get.call(backend, pv, options);
    } catch {
      return fallback;
    }
  }

  /** Whether `pv` is served `writable: false` now; a backend that throws says nothing. */
  function notWritable(pv: string): boolean {
    return read(backend.writable, pv, null) === false;
  }

  /**
   * The refusal of `w` for the state of its channel now, or null: not
   * connected, or served `writable: false`. Let through to a lost channel: the
   * release of a press sent to `pressed`, unless the last the channel said is
   * that it takes no writes (what it stated is kept while it is lost).
   * `partWay`: writes of the run went before it, so not nothing was written.
   */
  function refusedChannel(
    w: WriteRequest,
    pressed: string | null = null,
    partWay = false
  ): WriteOutcome | null {
    const lost = !read(backend.connected, w.pv, true);
    if (lost && w.release === true && w.pv === pressed && !notWritable(w.pv)) return null;
    const reason = lost ? NOT_CONNECTED_REASON : notWritable(w.pv) ? NOT_WRITABLE_REASON : null;
    return reason === null ? null : refusedNaming(w.pv, reason, partWay);
  }

  /** A refusal that names the channel `pv` it is about. */
  function refusedNaming(pv: string, reason: string, partWay: boolean): WriteOutcome {
    const refusal = refusedHere(`${pv}: ${reason}; ${partWay ? 'not sent' : 'nothing written'}`);
    namesItsChannel.add(refusal);
    return refusal;
  }

  /**
   * The refusal of `w` because its whole value is no state of the enum channel
   * it goes to (`stateRefusal`), or null. A press is judged with `next`, the
   * release listed after it: they go together or not at all. The release of a
   * press sent to `pressed` goes out where no states are listed any more.
   */
  function refusedNoState(
    w: WriteRequest,
    next?: WriteRequest,
    pressed: string | null = null,
    partWay = false
  ): WriteOutcome | null {
    if (w.value === undefined) return null;
    const { valueKind, states } = channelNow(w.pv);
    const values = [w.value];
    if (next?.release === true && next.pv === w.pv && next.value !== undefined)
      values.push(next.value);
    const endsPress = w.release === true && w.pv === pressed;
    const reason = stateRefusal(values, { valueKind, enumChoices: states }, endsPress);
    return reason === null ? null : refusedNaming(w.pv, reason, partWay);
  }

  /** Keeps the channels of `writes` subscribed until the returned function is called. */
  function keepChannels(writes: readonly WriteRequest[]): () => void {
    const ends = [...new Set(writes.map((w) => w.pv))].map((pv) => backend.keep?.(pv));
    return () => {
      for (const end of ends) end?.();
    };
  }

  /** The first refusal among `writes` ({@link refusedChannel}, {@link refusedNoState}), or null. */
  function refusedAny(writes: readonly WriteRequest[]): WriteOutcome | null {
    for (const w of writes) {
      const refusal = refusedChannel(w) ?? refusedNoState(w);
      if (refusal !== null) return refusal;
    }
    return null;
  }

  /** The kind and the states of `pv` now, null where the backend states none. */
  function channelNow(pv: string): {
    valueKind: string | null;
    states: readonly string[] | null;
  } {
    return {
      valueKind: read(backend.valueKind, pv, null),
      states: read(backend.states, pv, null),
    };
  }

  /** `channelNow` as a write is made for it; undefined where no kind is stated. */
  function madeForNow(pv: string): MadeFor | undefined {
    const { valueKind, states } = channelNow(pv);
    return madeForOf({ valueKind, enumChoices: states ?? undefined });
  }

  /**
   * The refusal of `w` because its channel is another than the one it was made
   * for (`madeFor`, else `atStart`), or null. The release let through to a lost
   * channel (`refusedChannel`) is not compared: a lost channel states no kind.
   */
  function refusedOutdated(
    w: WriteRequest,
    atStart: ReadonlyMap<string, MadeFor | undefined>
  ): WriteOutcome | null {
    const then = w.madeFor ?? atStart.get(w.pv);
    if (w.value === undefined || then === undefined || backend.valueKind === undefined) return null;
    if (!read(backend.connected, w.pv, true)) return null;
    const reason = writeOutdated(w.value, then, madeForNow(w.pv), w.release === true);
    return reason === null ? null : refusedHere(reason);
  }

  /**
   * Why a write on the bits `targets` of `pv`, one after the other from the
   * word `old`, is not sent, or null: also where the channel states no kind that
   * has bits.
   */
  function refusedBits(
    pv: string,
    old: unknown,
    targets: readonly NonNullable<WriteRequest['bit']>[]
  ): string | null {
    const channel = channelNow(pv);
    if (channel.valueKind !== 'scalar' && channel.valueKind !== 'enum') return BIT_VALUE_UNKNOWN;
    return bitRefusal(old, targets, channel);
  }

  /**
   * What `w` sends if it is sent now, and the value the channel holds as it is
   * computed (undefined while it has none). `value` is null for a bit write
   * with no word to change and for an element write its readback cannot carry.
   */
  function prepared(w: WriteRequest): { old: unknown; value: SentValue | null } {
    if (w.element === undefined && w.elements === undefined) {
      const old = read(backend.currentValue, w.pv, undefined);
      return {
        old,
        value: valueToSend(w, old, w.bit === undefined ? undefined : channelNow(w.pv)),
      };
    }
    // An element write reads the readback beside the value, at the same moment,
    // in the numbers form: a CHAR array is changed as its bytes, never
    // as the text a label shows. A kind or error that cannot be read refuses
    // it: the error reads as one.
    const old = read(backend.currentValue, w.pv, undefined, ELEMENT_READBACK);
    const valueKind = read(backend.valueKind, w.pv, null, ELEMENT_READBACK);
    const error = read<string | null>(backend.error, w.pv, 'not known', ELEMENT_READBACK);
    return { old, value: valueToSend(w, old, { valueKind, error }) };
  }

  const sends = (w: WriteRequest): SentValue | null => prepared(w).value;

  // Every write sent to the backend, oldest first.
  const log: WriteLogEntry[] = [];
  let sentCount = 0;

  async function send(
    listed: readonly ListedWrite[],
    tail: Promise<readonly WriteRequest[]> | undefined,
    binding: string | null,
    confirmed: boolean,
    strict: boolean,
    check: WriteRunOptions['check'],
    via: string | null,
    atStart: ReadonlyMap<string, MadeFor | undefined>,
    // The release the tail of a held press will bring: judged with the press.
    release: WriteRequest | undefined
  ): Promise<{ outcomes: WriteOutcome[]; n: number }> {
    const outcomes: WriteOutcome[] = [];
    let n = listed.length;
    let prev: WriteOutcome | null = null;
    // The channel of the write just sent: its release may follow it (`refusedChannel`).
    let pressed: string | null = null;
    // A backend fault ends the run: nothing follows it, a release included.
    let faulted = false;
    // `next`: the write sent after `w`, when it is known now.
    const sendOne = async (
      w: WriteRequest,
      index?: number,
      next?: WriteRequest
    ): Promise<boolean> => {
      if (faulted) return false;
      if (prev !== null && !continuesAfter(prev, w, strict)) return false;
      // The pause the run states before this write, then the check: what was
      // true before the wait may not be after it.
      if (w.waitBefore !== undefined && w.waitBefore > 0) {
        await new Promise((resolve) => setTimeout(resolve, w.waitBefore! * 1000));
      }
      const gone =
        refusedChannel(w, pressed, outcomes.length > 0) ??
        (index === undefined ? null : unsendable(check, w, index)) ??
        refusedOutdated(w, atStart) ??
        refusedNoState(w, next, pressed, outcomes.length > 0);
      if (gone !== null) {
        outcomes.push(gone);
        prev = gone;
        faulted = true;
        return false;
      }
      // The value is computed now: a write on one bit sets or clears its bit
      // in the word the channel holds at this moment, a write on elements sets
      // them in the array it holds at this moment, or it is not sent.
      const { old, value } = prepared(w);
      // A press on one bit goes with the release listed after it, or not at all.
      const paired = next?.release === true && next.pv === w.pv ? next.bit : undefined;
      const noBit =
        w.bit === undefined ? null : refusedBits(w.pv, old, paired ? [w.bit, paired] : [w.bit]);
      if (value === null || noBit !== null) {
        const unknown = refusedHere(noBit ?? ELEMENT_ARRAY_UNKNOWN);
        outcomes.push(unknown);
        prev = unknown;
        faulted = true;
        return false;
      }
      const options: SubmitOptions = { origin: { ...origin }, binding };
      if (confirmed) options.confirmed = true;
      // A backend that throws is one write of unknown outcome: the outcomes
      // already known stay known, and the stop rule decides what follows.
      const time = new Date().toISOString();
      const order = sentCount;
      sentCount += 1;
      let o: WriteOutcome;
      try {
        o = localOutcome(await backend.submit(w.pv, value, options));
      } catch {
        o = localOutcome(clientOutcome('client-unknown'));
        faulted = true;
      }
      // A value a newer one replaced before its turn never left the page.
      if (!o.coalesced) {
        log.push({
          time,
          order,
          channel: w.pv,
          ...written(w, old, value),
          outcome: o.outcome,
          via,
        });
      }
      outcomes.push(o);
      prev = o;
      // A press only: a release sent, or a value never sent, has no release.
      pressed = o.coalesced || w.release === true ? null : w.pv;
      return true;
    };
    for (const [at, { write, index }] of listed.entries()) {
      const next = listed[at + 1]?.write ?? release;
      if (!(await sendOne(write, index, next))) return { outcomes, n };
    }
    if (tail !== undefined) {
      // Wait for the tail only when a release could still follow.
      const last: WriteOutcome | null = prev;
      if (
        faulted ||
        (last !== null && !continuesAfter(last, { pv: '', value: 0, release: true }, strict))
      ) {
        return { outcomes, n };
      }
      let more: readonly WriteRequest[];
      try {
        more = await tail;
      } catch {
        more = [];
      }
      n += more.length;
      for (const w of more) {
        if (!(await sendOne(w))) break;
      }
    }
    return { outcomes, n };
  }

  async function run(
    writes: readonly WriteRequest[],
    options?: WriteRunOptions
  ): Promise<WriteRunResult> {
    const listed = [...writes];
    const tail = options?.tail;
    if (!active) return 'declined';
    const select = options?.select;
    if (listed.length === 0 && tail === undefined && !select?.notRestorable?.length) return [];
    if (guard.isArmed()) {
      toast({ outcome: 'guarded', text: GUARD_NOTICE });
      return 'declined';
    }
    const { refusal } = statement();
    if (refusal !== null) return unsent(refusal, listed.length);
    const closed = refusedAny(listed);
    if (closed !== null) return unsent(closed, listed.length);

    // The run's own request only adds a dialog; it never removes the gate's.
    const dialog = asks() || options?.confirm === true || select !== undefined;
    let chosen: readonly ListedWrite[] = listed.map((write, index) => ({ write, index }));
    const multi = listed.length > 1 || tail !== undefined;
    let held = dialog || multi;
    if (held) hold(1);
    const letGo = keepChannels(listed);
    const atStart = new Map(
      listed.filter(({ value }) => value !== undefined).map(({ pv }) => [pv, madeForNow(pv)])
    );
    try {
      let binding: string | null;
      if (dialog) {
        const answer = await askFirst(listed, options?.dialog ?? null, {
          select,
          afterReload: options?.afterReload,
        });
        if (!multi) {
          held = false;
          hold(-1);
        }
        if (answer.kind === 'declined' || answer.kind === 'dropped') return 'declined';
        if (answer.kind === 'inert') return unsent(answer.outcome, listed.length);
        if (answer.kind === 'target_changed') {
          return unsent(localOutcome(clientOutcome('target-changed')), listed.length);
        }
        if (answer.kind === 'closed') return [localOutcome(clientOutcome('target-changed'))];
        binding = answer.binding;
        const { selected } = answer;
        if (selected !== null) chosen = chosen.filter(({ index }) => selected[index] === true);
        // What the operator confirmed must still be what would be sent.
        for (const [at, { write, index }] of chosen.entries()) {
          const gone = unsendable(options?.check, write, index);
          if (gone === null) continue;
          toast(
            summarize(
              [gone],
              Math.max(chosen.length, 1),
              options?.nameStopped === true ? chosen.map(({ write }) => write) : undefined,
              at
            )
          );
          return [gone];
        }
      } else {
        const hb = ready();
        if (hb === null)
          return unsent(localOutcome(clientOutcome('target-changed')), listed.length);
        binding = hb.binding;
      }

      let release = () => {};
      if (multi) {
        const previous = serial;
        serial = new Promise<void>((r) => {
          release = r;
        });
        await previous;
      }
      try {
        const { outcomes, n } = await send(
          chosen,
          tail,
          binding,
          dialog,
          options?.stopUnlessConfirmed === true,
          options?.check,
          options?.via ?? null,
          atStart,
          options?.release
        );
        const summary = summarize(
          outcomes,
          n,
          options?.nameStopped === true ? chosen.map(({ write }) => write) : undefined
        );
        // A quiet run (an intermediate run of a drag) says nothing unless it failed.
        if (options?.quiet === true && summary !== null && QUIET_OUTCOMES.has(summary.outcome)) {
          return outcomes;
        }
        // One write of an item chosen by its index: the toast names the item.
        const item = n === 1 && chosen.length === 1 ? chosen[0].write.chosen : undefined;
        toast(
          summary !== null && item !== undefined
            ? { ...summary, text: `${summary.text}: ${item}` }
            : summary
        );
        return outcomes;
      } finally {
        release();
      }
    } finally {
      letGo();
      if (held) hold(-1);
    }
  }

  /** A plan request that queued nothing: its one toast and its result. */
  function unqueued(o: WriteOutcome): PlanResult {
    toast(summarize([o], 1));
    return 'refused';
  }

  async function queuePlan(
    submit: NonNullable<WriteBackend['queuePlan']>,
    request: PlanRequest,
    options?: Pick<WriteRunOptions, 'confirm' | 'dialog' | 'afterReload'>
  ): Promise<PlanResult> {
    if (!active) return 'declined';
    if (guard.isArmed()) {
      toast({ outcome: 'guarded', text: GUARD_NOTICE });
      return 'declined';
    }
    const { refusal } = statement();
    if (refusal !== null) return unqueued(refusal);
    const dialog = asks() || options?.confirm === true;
    hold(1);
    try {
      let binding: string | null;
      if (dialog) {
        const answer = await askFirst([], options?.dialog ?? null, {
          plan: request,
          afterReload: options?.afterReload,
        });
        if (answer.kind === 'declined' || answer.kind === 'dropped') return 'declined';
        if (answer.kind === 'inert') return unqueued(answer.outcome);
        if (answer.kind === 'target_changed') {
          return unqueued(localOutcome(clientOutcome('target-changed')));
        }
        // Closed with its socket: the toast is the deferred one, as for a run.
        if (answer.kind === 'closed') return 'refused';
        binding = answer.binding;
      } else {
        const hb = ready();
        if (hb === null) return unqueued(localOutcome(clientOutcome('target-changed')));
        binding = hb.binding;
      }
      const sent: PlanSubmitOptions = { origin: { ...origin }, binding };
      if (dialog) sent.confirmed = true;
      let answer: PlanAnswer;
      try {
        answer = await submit(request, sent);
      } catch {
        toast({
          outcome: 'unknown',
          text: `${request.plan}: the plan queue did not answer; it is not known whether it was queued`,
        });
        return 'refused';
      }
      toast(
        answer.queued
          ? { outcome: 'confirmed', text: `queued: ${request.plan}` }
          : { outcome: 'refused', text: `${request.plan}: not queued; ${answer.detail}` }
      );
      return answer.queued ? 'queued' : 'refused';
    } finally {
      hold(-1);
    }
  }

  const submitPlan = backend.queuePlan?.bind(backend);

  return {
    confirmWrites: asks,
    ...(submitPlan === undefined
      ? {}
      : {
          queuePlan: (
            request: PlanRequest,
            options?: Pick<WriteRunOptions, 'confirm' | 'dialog' | 'afterReload'>
          ) => queuePlan(submitPlan, request, options).catch((): PlanResult => 'refused'),
        }),
    run: (writes, options) =>
      run(writes, options).catch((): WriteRunResult => {
        // run() never rejects: a fault in the backend is nothing known written.
        return [localOutcome(clientOutcome('client-unknown'))];
      }),
    // A run refused before it reached the gate: its one toast. Sends nothing.
    refused(text) {
      if (active) toast({ outcome: 'refused', text });
    },
    // Something a press did that was not a write: shown as done. Sends nothing.
    said(text) {
      if (active) toast({ outcome: 'confirmed', text });
    },
    writes: () => statement().state,
    subscribeWrites(listener) {
      // A heartbeat (first one seen, socket close) moves the state as much as
      // a statement does.
      const offWrites = backend.onWrites?.(listener);
      const offHeartbeat = backend.onHeartbeat(() => listener());
      return () => {
        offWrites?.();
        offHeartbeat();
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    isBusy: () => busy,
    sends,
    writeLog: () => [...log],
    sentCount: () => sentCount,
    controlLimits: (pv) => read(backend.controlLimits, pv, null) ?? null,
    keep: (pv) => backend.keep?.(pv) ?? (() => {}),
    selectWrite(id, index, selected) {
      const d = open;
      if (d === null || d.id !== id || d.selection === null || state.dialog === null) return;
      d.selection = {
        ...d.selection,
        selected: d.selection.selected.map((was, i) => (i === index ? selected : was)),
      };
      setState({ ...state, dialog: { ...state.dialog, selection: d.selection } });
    },
    confirm(id) {
      const d = open;
      if (d === null || d.id !== id) return;
      const selected = d.selection?.selected ?? null;
      if (selected !== null && !selected.includes(true)) return;
      closeDialog(verdict(d) ?? { kind: 'confirmed', binding: d.binding, selected });
    },
    decline(id) {
      if (open !== null && open.id === id) closeDialog({ kind: 'declined' });
    },
    askPassword({ hash, dialog }) {
      if (!active || prompt !== null) return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        const id = nextId++;
        prompt = { id, hash, resolve };
        setState({ ...state, password: { id, say: dialog ?? null, wrong: false } });
        updateBusy();
      });
    },
    enterPassword(id, typed) {
      const p = prompt;
      if (p === null || p.id !== id) return;
      const checked = checkPassword(p.hash, typed);
      if (checked === 'right') closePrompt(true);
      else if (checked === 'wrong') {
        setState({ ...state, password: { ...state.password!, wrong: true } });
      } else {
        closePrompt(false);
        toast({ outcome: 'refused', text: PASSWORD_UNCHECKED });
      }
    },
    cancelPassword(id) {
      if (prompt !== null && prompt.id === id) closePrompt(false);
    },
    dismissToast(id) {
      removeToast(id);
    },
    holdToast(id) {
      if (state.toasts.some((t) => t.id === id)) clearToastTimer(id);
    },
    releaseToast(id) {
      const held = state.toasts.find((t) => t.id === id);
      if (held !== undefined) scheduleToast(held);
    },
    setOrigin(next) {
      origin = next;
    },
    activate() {
      active = true;
    },
    dropOpen,
    dispose() {
      active = false;
      dropOpen();
      dropDeferral();
      for (const id of [...timers.keys()]) clearToastTimer(id);
      setState(EMPTY);
    },
  };
}
