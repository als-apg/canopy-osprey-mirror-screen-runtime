// Several channels written as one act: a ROI's four corner or centre/size
// channels. It sits beside `useGatedWrite` and shares its rules: the gate,
// the node's dialog, password and `writesBlockedReason`, the reset key and
// `willAsk()`.
//
// One `write(values)` is one act, atomic as a whole:
//   - one `WriteGateService.run` with one `WriteRequest` per machine channel,
//     so one confirmation dialog and one block reason over all of them;
//   - one password prompt for the whole act, a local channel's included; a
//     grant covers exactly this act, and the next one asks again. A
//     grant `askPassword` was given covers exactly the next act;
//   - inert — nothing written on any channel, no prompt, no run — while any
//     channel is blank, disconnected or served `writable: false`, and when the
//     act's values do not match the channels one for one or are not finite
//     scalars (the run-time backstop of a converter guard). The checks are
//     made again after the password and before the local puts.
//
// Machine and local entries: the machine channels run through the gate
// first; the local ones (loc://, formula://) are put through their handles
// only after that run sent every one of its writes (not declined, refused,
// blocked or replaced by a newer value). A list with no machine channel (or
// with no gate provided) puts directly, after the password.
//
// An act may be `quiet` (the intermediate runs of a drag): its gate run
// carries the run option, so the gate shows no toast for it while it goes
// well, and a quiet run a newer value replaced (coalesced) does not step
// `resetKey` — the newer run speaks for it.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWriteGate, useWritesState } from './WriteGate.js';
import { WRITES_LIVE, allConfirmed, wasSent } from './types.js';
import { passwordGranted, passwordUnavailable } from './writePassword.js';
import {
  NOT_WRITABLE_REASON,
  NOTHING_SENT,
  gateFor,
  refuseWith,
  runAsks,
  runGate,
  runOptions,
  servedNotWritable,
  useHeldGrant,
} from './useGatedWrite.js';
import type { GatedWriteOptions, GatedWriteResult, WritableHandle } from './useGatedWrite.js';
import type { WriteRequest, WriteRunOptions, WriteRunResult } from './types.js';

/** Why a write over several channels with a channel left blank writes nothing. */
export const CHANNEL_NOT_NAMED_REASON = 'A channel of this write is not named';

/** Why a write over several channels with one of them disconnected writes nothing. */
export const CHANNEL_NOT_CONNECTED_REASON = 'A channel of this write is not connected';

/** One value per channel, in the order of the handles. Never an array. */
export type GatedWritesValues = ReadonlyArray<number | string | boolean>;

/** What one `GatedWrites.write` says beyond its values. */
export interface GatedWritesWriteOptions {
  /** An intermediate run of a repeating act: no toast while it goes well. */
  quiet?: boolean;
}

/** What a widget writing several channels as one act asks of it. */
export type GatedWritesOptions = Omit<GatedWriteOptions, 'skipsWhileOff'>;

export interface GatedWrites {
  /**
   * Steps whenever an act ends with anything but every write confirmed, except
   * a quiet run a newer value replaced.
   */
  resetKey: number;
  /**
   * One act over every channel, `values[i]` to `handles[i]`. `'passthrough'`
   * when every channel was put through its handle, `'skipped'` when the act
   * was inert, else the machine run's result (the local puts followed only
   * when it sent every write).
   */
  write(values: GatedWritesValues, options?: GatedWritesWriteOptions): Promise<GatedWriteResult>;
  /** Ask for the node's password ahead of the next act; null with none. Writes nothing. */
  askPassword: (() => Promise<boolean>) | null;
  /** True while an act writes nothing now: the widget renders inert. */
  disabled: boolean;
  /** Why it is disabled; null while not disabled. */
  reason: string | null;
  /**
   * Whether an act now would open a dialog: the gate's confirmation or the
   * node's `confirm` (with a machine channel in the list), or the node's
   * password not yet granted. An inert act opens none. Read at each call.
   */
  willAsk(): boolean;
}

/** Why `handles` take no write now (blank, served not writable, disconnected), or null. */
function inertReason(handles: readonly WritableHandle[]): string | null {
  if (handles.length === 0 || handles.some((h) => !h.address)) return CHANNEL_NOT_NAMED_REASON;
  if (handles.some(servedNotWritable)) return NOT_WRITABLE_REASON;
  if (handles.some((h) => h.connected !== true)) return CHANNEL_NOT_CONNECTED_REASON;
  return null;
}

/** Whether `values` are one finite scalar per handle. */
function valuesFit(values: GatedWritesValues, handles: readonly WritableHandle[]): boolean {
  if (!Array.isArray(values) || values.length !== handles.length) return false;
  return values.every(
    (v) =>
      typeof v === 'string' ||
      typeof v === 'boolean' ||
      (typeof v === 'number' && Number.isFinite(v))
  );
}

/** Whether a run sent each of its `n` writes (none declined, refused, stopped or coalesced). */
function sentEvery(result: WriteRunResult, n: number): boolean {
  return (
    result !== 'declined' && result.length === n && result.every((o) => !o.coalesced && wasSent(o))
  );
}

/** Whether a run stopped because a newer value replaced one of its writes. */
function coalesced(result: WriteRunResult): boolean {
  return result !== 'declined' && result.some((o) => o.coalesced);
}

export function useGatedWrites(
  handles: readonly WritableHandle[],
  options?: GatedWritesOptions
): GatedWrites {
  const gate = useWriteGate();
  const asks = options?.confirm === true;
  const dialog = options?.dialog;
  const password = options?.password;
  const blocked = options?.blocked;
  const statement = useWritesState();
  const machine = handles.some((h) => gateFor(gate, h.address) !== null);
  const writes = machine ? statement : WRITES_LIVE;
  const [resetKey, setResetKey] = useState(0);
  const unavailable = writes.disabled ? null : passwordUnavailable(gate, password);
  const inert = inertReason(handles);

  const latest = useRef({ gate, handles, asks, dialog, password, blocked });
  useLayoutEffect(() => {
    latest.current = { gate, handles, asks, dialog, password, blocked };
  });

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const settle = useCallback((result: WriteRunResult, quiet = false) => {
    if (allConfirmed(result) || (quiet && coalesced(result))) return;
    if (mounted.current) setResetKey((k) => k + 1);
  }, []);

  /** Whether the node's password, if it has one, was given; settles a refusal. */
  const granted = useCallback(async (): Promise<boolean> => {
    const { gate, password, dialog, blocked } = latest.current;
    if (blocked !== undefined) {
      refuseWith(gate, blocked);
      settle(NOTHING_SENT);
      return false;
    }
    if (await passwordGranted(gate, password, dialog, (text) => refuseWith(gate, text))) {
      return true;
    }
    settle('declined');
    return false;
  }, [settle]);

  const held = useHeldGrant(latest, granted);
  const takeHeld = held.take;

  const write = useCallback(
    async (
      values: GatedWritesValues,
      opts?: GatedWritesWriteOptions
    ): Promise<GatedWriteResult> => {
      const quiet = opts?.quiet === true;
      const { gate, blocked, password } = latest.current;
      if (blocked !== undefined) {
        refuseWith(gate, blocked);
        settle(NOTHING_SENT);
        return NOTHING_SENT;
      }
      /** The handles of the latest commit, if the act may still go to them. */
      const ready = (): readonly WritableHandle[] | null => {
        const hs = latest.current.handles;
        return inertReason(hs) === null && valuesFit(values, hs) ? hs : null;
      };
      if (ready() === null) {
        settle(NOTHING_SENT);
        return 'skipped';
      }
      // One prompt for the whole act; a held grant covers exactly this act.
      if (password !== undefined && !takeHeld(password) && !(await granted())) return 'declined';
      const hs = ready();
      if (hs === null) {
        settle(NOTHING_SENT);
        return 'skipped';
      }

      const { gate: g0, asks, dialog } = latest.current;
      const requests: WriteRequest[] = [];
      const locals: number[] = [];
      for (const [i, h] of hs.entries()) {
        if (gateFor(g0, h.address) === null) locals.push(i);
        else requests.push({ pv: h.address, value: values[i] });
      }

      let result: GatedWriteResult = 'passthrough';
      if (requests.length > 0) {
        // Every machine channel has a gate here: `gateFor` is non-null only with one.
        const run: WriteRunOptions = { ...runOptions(asks, dialog) };
        if (quiet) run.quiet = true;
        const outcome = await runGate(g0!, requests, Object.keys(run).length > 0 ? run : undefined);
        result = outcome;
        if (!sentEvery(outcome, requests.length) || locals.length === 0) {
          settle(outcome, quiet);
          return outcome;
        }
      }

      // The local entries, only now: after the password, after the machine run
      // was sent, and only while every channel may still take its value.
      const now = ready();
      if (now === null || now.some((h, i) => h.address !== hs[i]!.address)) {
        settle(NOTHING_SENT);
        return result === 'passthrough' ? 'skipped' : result;
      }
      const puts = locals.map((i) => [now[i], values[i]] as const);
      for (const [h, v] of puts) h.put(v);
      if (result !== 'passthrough') settle(result, quiet);
      return result;
    },
    [settle, granted, takeHeld]
  );

  const askPassword = password === undefined && blocked === undefined ? null : held.ask;

  const willAsk = useCallback((): boolean => {
    const { gate, handles: hs, asks, password, blocked } = latest.current;
    if (blocked !== undefined || inertReason(hs) !== null) return false;
    const anyMachine = hs.some((h) => gateFor(gate, h.address) !== null);
    return held.prompts(gate, password) || runAsks(anyMachine ? gate : null, asks);
  }, [held]);

  // As useGatedWrite: the node's block first, then writes off, then the
  // channels themselves, then the password.
  const disabled =
    blocked !== undefined || writes.disabled || inert !== null || unavailable !== null;
  const reason =
    blocked ?? (writes.disabled ? writes.reason : null) ?? inert ?? unavailable ?? writes.reason;
  return useMemo(
    () => ({ resetKey, write, askPassword, disabled, reason, willAsk }),
    [resetKey, write, askPassword, disabled, reason, willAsk]
  );
}
