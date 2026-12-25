// The gate's write log: every write the gate sent since the screen opened,
// with the channel's value before, the value sent, the gate's outcome and the
// run's `via` label. Declined runs and writes the gate refused before sending
// add nothing.
import { describe, expect, it } from 'vitest';
import type { HareHeartbeatState, WriteOutcome, WriteOutcomeKind } from '@slaclab/canopy-client';
import type { WriteRequest } from '@slaclab/canopy-screen-widgets';
import { createWriteGate } from './gate.js';
import type { WriteBackend } from './gate.js';

function outcome(kind: WriteOutcomeKind): WriteOutcome {
  const row: WriteOutcome['row'] =
    kind === 'confirmed' || kind === 'mismatch' || kind === 'unconfirmed'
      ? kind
      : kind === 'refused'
        ? 'connector-refused'
        : 'client-unknown';
  return { outcome: kind, row, code: null, status: null, detail: kind, coalesced: false };
}

/** A Hare stand-in answering each submit with the next queued outcome, and recording what it holds. */
function fakeBackend(init: { confirm?: boolean } = {}) {
  const st = {
    confirm: init.confirm ?? false,
    answers: [] as WriteOutcome[],
    values: {} as Record<string, unknown>,
    throws: false,
  };
  const sent: { pv: string; value: unknown }[] = [];
  const hb: HareHeartbeatState = { seen: true, binding: 'va@1' };
  const backend: WriteBackend = {
    heartbeat: () => ({ ...hb }),
    linkUp: () => true,
    submit: (pv, value) => {
      sent.push({ pv, value });
      if (st.throws) return Promise.reject(new Error('backend fault'));
      const next = st.answers.shift() ?? outcome('confirmed');
      // The channel now holds what was written.
      st.values[pv] = value;
      return Promise.resolve(next);
    },
    onHeartbeat: () => () => {},
    confirmWrites: () => st.confirm,
    machineLabel: () => 'VA',
    currentValue: (pv) => st.values[pv],
    valueKind: () => 'scalar',
  };
  return { backend, st, sent };
}

const ORIGIN = { screen: 'sr/overview', rev: 'r7' };
const tick = () => new Promise((r) => setTimeout(r, 0));
const w = (pv: string, value: number | string): WriteRequest => ({ pv, value });

describe('gate.writeLog', () => {
  it('starts empty', () => {
    const f = fakeBackend();
    const gate = createWriteGate(f.backend, ORIGIN);
    expect(gate.writeLog()).toEqual([]);
  });

  it('numbers the writes in the order they were sent, also when a later one is answered first', async () => {
    const f = fakeBackend();
    const gate = createWriteGate(f.backend, ORIGIN);
    expect(gate.sentCount()).toBe(0);
    let release = () => {};
    const { submit } = f.backend;
    const held = new Promise<void>((resolve) => (release = resolve));
    f.backend.submit = async (pv, value, options) => {
      if (pv === 'SLOW') await held;
      return submit(pv, value, options);
    };
    const slow = gate.run([w('SLOW', 1)]);
    await tick();
    expect(gate.sentCount(), 'sent, not answered').toBe(1);
    await gate.run([w('FAST', 2)]);
    release();
    await slow;
    expect(gate.writeLog().map((e) => [e.channel, e.order])).toEqual([
      ['FAST', 1],
      ['SLOW', 0],
    ]);
    expect(gate.sentCount()).toBe(2);
  });

  it('a confirmed write appears with its old and new value, outcome and time', async () => {
    const f = fakeBackend();
    f.st.values['SR:QF1:SP'] = 1.5;
    const gate = createWriteGate(f.backend, ORIGIN);
    const before = Date.now();
    const result = await gate.run([w('SR:QF1:SP', 2.25)]);
    const after = Date.now();
    expect(result).not.toBe('declined');
    const log = gate.writeLog();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      channel: 'SR:QF1:SP',
      old: 1.5,
      value: 2.25,
      outcome: 'confirmed',
      via: null,
    });
    const t = Date.parse(log[0].time);
    expect(t).toBeGreaterThanOrEqual(before - 1000);
    expect(t).toBeLessThanOrEqual(after + 1000);
    expect(log[0].time).toBe(new Date(t).toISOString());
  });

  it('the old value is null when the channel held none', async () => {
    const f = fakeBackend();
    const gate = createWriteGate(f.backend, ORIGIN);
    await gate.run([w('A', 3)]);
    expect(gate.writeLog().map((e) => [e.channel, e.old, e.value])).toEqual([['A', null, 3]]);
  });

  it("carries the run's `via` label on each of its writes", async () => {
    const f = fakeBackend();
    const gate = createWriteGate(f.backend, ORIGIN);
    await gate.run([w('A', 1), w('B', 2)], { via: 'Apply saved set' });
    await gate.run([w('C', 3)]);
    expect(gate.writeLog().map((e) => [e.channel, e.via])).toEqual([
      ['A', 'Apply saved set'],
      ['B', 'Apply saved set'],
      ['C', null],
    ]);
  });

  it('a declined run adds nothing', async () => {
    const f = fakeBackend({ confirm: true });
    const gate = createWriteGate(f.backend, ORIGIN);
    const p = gate.run([w('A', 1)]);
    await tick();
    gate.decline(gate.getSnapshot().dialog!.id);
    expect(await p).toBe('declined');
    expect(f.sent).toEqual([]);
    expect(gate.writeLog()).toEqual([]);
  });

  it('a write confirmed through the dialog is listed', async () => {
    const f = fakeBackend({ confirm: true });
    f.st.values['A'] = 0;
    const gate = createWriteGate(f.backend, ORIGIN);
    const p = gate.run([w('A', 1)], { via: 'Reset' });
    await tick();
    gate.confirm(gate.getSnapshot().dialog!.id);
    await p;
    expect(gate.writeLog().map((e) => [e.channel, e.old, e.value, e.outcome, e.via])).toEqual([
      ['A', 0, 1, 'confirmed', 'Reset'],
    ]);
  });

  it('a write the gate refused before sending is not listed', async () => {
    const f = fakeBackend();
    const gate = createWriteGate(f.backend, ORIGIN);
    // A bit write while the channel holds no word: refused by the gate, not sent.
    const result = await gate.run([{ pv: 'BITS', bit: { index: 2, on: true } }]);
    expect(result).not.toBe('declined');
    expect((result as readonly WriteOutcome[]).map((o) => o.outcome)).toEqual(['refused']);
    // A run's check stops it before the write is sent.
    await gate.run([w('A', 1)], { check: () => 'no longer applies' });
    expect(f.sent).toEqual([]);
    expect(gate.writeLog()).toEqual([]);
  });

  it('a sent write is listed with the outcome the gate got, not only confirmed ones', async () => {
    const f = fakeBackend();
    f.st.answers.push(outcome('mismatch'), outcome('refused'));
    const gate = createWriteGate(f.backend, ORIGIN);
    await gate.run([w('A', 1)]);
    await gate.run([w('B', 2)]);
    expect(gate.writeLog().map((e) => [e.channel, e.outcome])).toEqual([
      ['A', 'mismatch'],
      ['B', 'refused'],
    ]);
  });

  it('a backend that throws lists the write as unknown', async () => {
    const f = fakeBackend();
    f.st.throws = true;
    const gate = createWriteGate(f.backend, ORIGIN);
    await gate.run([w('A', 1)]);
    expect(gate.writeLog().map((e) => [e.channel, e.outcome])).toEqual([['A', 'unknown']]);
  });

  it('a bit write lists the whole word sent and the word held before', async () => {
    const f = fakeBackend();
    f.st.values['BITS'] = 0b0001;
    const gate = createWriteGate(f.backend, ORIGIN);
    await gate.run([{ pv: 'BITS', bit: { index: 2, on: true } }]);
    expect(f.sent).toEqual([{ pv: 'BITS', value: 0b0101 }]);
    expect(gate.writeLog().map((e) => [e.channel, e.old, e.value])).toEqual([['BITS', 1, 5]]);
  });

  it('an element write lists the elements it named, not the array', async () => {
    const f = fakeBackend();
    f.backend.valueKind = () => 'waveform';
    f.backend.error = () => null;
    f.st.values['WAVE'] = [1, 2, 3];
    const gate = createWriteGate(f.backend, ORIGIN);
    await gate.run([{ pv: 'WAVE', element: { index: 1, value: 9 } }]);
    await gate.run([
      {
        pv: 'WAVE',
        elements: [
          { index: 2, value: 3 },
          { index: 0, value: 4 },
        ],
      },
    ]);
    expect(f.sent.map((s) => s.value)).toEqual([
      [1, 9, 3],
      [4, 9, 3],
    ]);
    const [one, two] = gate.writeLog();
    expect(one).toEqual({
      time: expect.any(String) as string,
      order: 0,
      channel: 'WAVE',
      array: { length: 3, changed: [{ index: 1, old: 2, new: 9 }], more: 0 },
      outcome: 'confirmed',
      via: null,
    });
    // An element set to the value it held is listed.
    expect(two!.array!.changed).toEqual([
      { index: 0, old: 1, new: 4 },
      { index: 2, old: 3, new: 3 },
    ]);
  });

  it('a whole array lists the elements that differ from the array held before', async () => {
    const f = fakeBackend();
    f.st.values['WAVE'] = [1, 2, 3];
    const gate = createWriteGate(f.backend, ORIGIN);
    await gate.run([{ pv: 'WAVE', value: [1, 5, 3, 6] }]);
    await gate.run([{ pv: 'NEW', value: [7] }]);
    expect(f.sent.map((s) => s.value)).toEqual([[1, 5, 3, 6], [7]]);
    expect(gate.writeLog().map((e) => e.array)).toEqual([
      {
        length: 4,
        changed: [
          { index: 1, old: 2, new: 5 },
          { index: 3, old: null, new: 6 },
        ],
        more: 0,
      },
      { length: 1, changed: [{ index: 0, old: null, new: 7 }], more: 0 },
    ]);
  });

  it('holds no array, whatever is written over one', async () => {
    const f = fakeBackend();
    f.st.values['WAVE'] = [1, 2, 3];
    const gate = createWriteGate(f.backend, ORIGIN);
    await gate.run([w('WAVE', 5)]);
    expect(gate.writeLog().map((e) => [e.old, e.value])).toEqual([[null, 5]]);
  });

  it('an element write is logged with the outcome of its answer, and one not sent is not', async () => {
    const f = fakeBackend();
    f.backend.valueKind = () => 'waveform';
    f.backend.error = () => null;
    f.st.values['WAVE'] = [1, 2, 3];
    f.st.answers.push(outcome('refused'));
    const gate = createWriteGate(f.backend, ORIGIN);
    await gate.run([{ pv: 'WAVE', element: { index: 1, value: 9 } }]);
    await gate.run([{ pv: 'WAVE', element: { index: 7, value: 9 } }]);
    expect(f.sent).toHaveLength(1);
    expect(gate.writeLog().map((e) => e.outcome)).toEqual(['refused']);
  });

  it('a value a newer one replaced before its turn was not sent and is not listed', async () => {
    const f = fakeBackend();
    f.st.answers.push({ ...outcome('confirmed'), coalesced: true }, outcome('confirmed'));
    const gate = createWriteGate(f.backend, ORIGIN);
    await gate.run([w('A', 1)]);
    await gate.run([w('A', 2)]);
    expect(gate.writeLog().map((e) => e.value)).toEqual([2]);
  });

  it('lists writes in the order sent and survives dispose and activate', async () => {
    const f = fakeBackend();
    const gate = createWriteGate(f.backend, ORIGIN);
    await gate.run([w('A', 1)]);
    gate.dispose();
    gate.activate();
    await gate.run([w('B', 2)]);
    expect(gate.writeLog().map((e) => e.channel)).toEqual(['A', 'B']);
  });

  it('returns a copy: changing it does not change the log', async () => {
    const f = fakeBackend();
    const gate = createWriteGate(f.backend, ORIGIN);
    await gate.run([w('A', 1)]);
    const log = gate.writeLog() as unknown[];
    log.length = 0;
    expect(gate.writeLog()).toHaveLength(1);
  });
});
