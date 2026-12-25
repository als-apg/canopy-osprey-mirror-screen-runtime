// The viewer gate refuses a write to a channel the backend serves
// `writable: false`, for every writer — the widgets' hook, action dispatch's
// `write_pv`, `apply_staged`, restore — at the run's start (nothing sent, no
// dialog, one toast naming the channel) and again at the send (a channel that
// turned not writable under an open dialog or before a tail is refused there,
// and the run stops).
import { describe, expect, it } from 'vitest';
import type { HareHeartbeatState, SubmitOptions, WriteOutcome } from '@slaclab/canopy-client';
import { NOT_WRITABLE_REASON } from '@slaclab/canopy-screen-widgets';
import type { WriteRequest } from '@slaclab/canopy-screen-widgets';
import { createWriteGate } from './gate.js';
import type { WriteBackend } from './gate.js';
import { createWriteGuard } from './guard.js';

const CONFIRMED: WriteOutcome = {
  outcome: 'confirmed',
  row: 'confirmed',
  code: null,
  status: null,
  detail: 'confirmed',
  coalesced: false,
};

interface Sent {
  pv: string;
  value: unknown;
  options: SubmitOptions;
}

/** A Hare stand-in whose channels are served writable as `writable` says. */
function fakeBackend(init: { confirm?: boolean; writable?: Record<string, boolean | null> } = {}) {
  const st = {
    confirm: init.confirm ?? false,
    writable: { ...init.writable } as Record<string, boolean | null>,
  };
  const sent: Sent[] = [];
  const hb: HareHeartbeatState = { seen: true, binding: 'va@1' };
  const backend: WriteBackend = {
    heartbeat: () => ({ ...hb }),
    linkUp: () => true,
    submit: (pv, value, options) => {
      sent.push({ pv, value, options });
      return Promise.resolve(CONFIRMED);
    },
    onHeartbeat: () => () => {},
    confirmWrites: () => st.confirm,
    machineLabel: () => 'VA',
    currentValue: () => 0,
    writable: (pv) => st.writable[pv] ?? null,
  };
  return { backend, st, sent };
}

const ORIGIN = { screen: 'sr/overview', rev: 'r7' };
const tick = () => new Promise((r) => setTimeout(r, 0));
const w = (pv: string, value: number): WriteRequest => ({ pv, value });
const refusal = (pv: string) => `${pv}: ${NOT_WRITABLE_REASON}; nothing written`;

/** A gate over `backend` with a guard that is never armed. */
function gateOver(backend: WriteBackend) {
  return createWriteGate(backend, ORIGIN, createWriteGuard());
}

describe('the gate refuses a channel served writable: false', () => {
  it('a write_pv-like run on a not-writable channel sends nothing and says why', async () => {
    const f = fakeBackend({ writable: { 'SIM:X': false } });
    const gate = gateOver(f.backend);
    const result = await gate.run([w('SIM:X', 3)]);
    expect(f.sent).toEqual([]);
    expect(result).toEqual([
      expect.objectContaining({ outcome: 'refused', detail: refusal('SIM:X') }),
    ]);
    expect(gate.getSnapshot().toasts.map((t) => [t.outcome, t.text])).toEqual([
      ['refused', refusal('SIM:X')],
    ]);
  });

  it('a writable, null or unstated channel is sent (positive control)', async () => {
    const f = fakeBackend({ writable: { 'SIM:A': true, 'SIM:B': null } });
    const gate = gateOver(f.backend);
    await gate.run([w('SIM:A', 1)]);
    await gate.run([w('SIM:B', 2)]);
    await gate.run([w('SIM:C', 3)]);
    expect(f.sent.map((s) => [s.pv, s.value])).toEqual([
      ['SIM:A', 1],
      ['SIM:B', 2],
      ['SIM:C', 3],
    ]);
  });

  it('no dialog opens for a run that lists a not-writable channel', async () => {
    const f = fakeBackend({ confirm: true, writable: { 'SIM:Y': false } });
    const gate = gateOver(f.backend);
    const result = await gate.run([w('SIM:X', 1), w('SIM:Y', 2)]);
    expect(gate.getSnapshot().dialog).toBeNull();
    expect(f.sent).toEqual([]);
    expect(result).toEqual([
      expect.objectContaining({ outcome: 'refused', detail: refusal('SIM:Y') }),
    ]);
  });

  it('a channel that turns not writable under an open dialog is refused at the send', async () => {
    const f = fakeBackend({ confirm: true, writable: { 'SIM:X': true } });
    const gate = gateOver(f.backend);
    const running = gate.run([w('SIM:X', 5)]);
    await tick();
    const dialog = gate.getSnapshot().dialog!;
    expect(dialog).not.toBeNull();
    f.st.writable['SIM:X'] = false;
    gate.confirm(dialog.id);
    const result = await running;
    expect(f.sent).toEqual([]);
    expect(result).toEqual([
      expect.objectContaining({ outcome: 'refused', detail: refusal('SIM:X') }),
    ]);
  });

  it('a run stops at the first write whose channel turned not writable', async () => {
    const f = fakeBackend({ writable: { 'SIM:A': true, 'SIM:B': true } });
    const gate = gateOver(f.backend);
    let release: (w: readonly WriteRequest[]) => void = () => {};
    const tail = new Promise<readonly WriteRequest[]>((r) => {
      release = r;
    });
    const running = gate.run([w('SIM:A', 1)], { tail });
    await tick();
    f.st.writable['SIM:B'] = false;
    release([{ pv: 'SIM:B', value: 0, release: true }]);
    const result = await running;
    expect(f.sent.map((s) => [s.pv, s.value])).toEqual([['SIM:A', 1]]);
    expect(result).toEqual([
      expect.objectContaining({ outcome: 'confirmed' }),
      expect.objectContaining({
        outcome: 'refused',
        detail: `SIM:B: ${NOT_WRITABLE_REASON}; not sent`,
      }),
    ]);
  });

  it('a backend without `writable`, or one that throws, refuses nothing', async () => {
    const f = fakeBackend();
    delete f.backend.writable;
    await gateOver(f.backend).run([w('SIM:X', 1)]);
    const g = fakeBackend();
    g.backend.writable = () => {
      throw new Error('no meta');
    };
    await gateOver(g.backend).run([w('SIM:X', 2)]);
    expect([...f.sent, ...g.sent].map((s) => s.value)).toEqual([1, 2]);
  });
});
