// The viewer gate sends an `{element}`/`{elements}` write as the whole array
// built from the readback when it is sent (never when the run was planned or
// the dialog opened), through the backend's `submit`, and refuses it (nothing
// sent, the run stops) when the readback is not a numeric waveform: no value, a
// `valueKind` other than `waveform`, a server error, a string or other
// non-number element, an index past its length.
import { describe, expect, it } from 'vitest';
import type { HareHeartbeatState, SubmitOptions, WriteOutcome } from '@slaclab/canopy-client';
import { BIT_VALUE_UNKNOWN } from '@slaclab/canopy-screen-widgets';
import type { WriteRequest } from '@slaclab/canopy-screen-widgets';
import { ELEMENT_ARRAY_UNKNOWN, createWriteGate } from './gate.js';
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

interface Channel {
  value?: unknown;
  valueKind?: string | null;
  /** The server error on the value (`PVData.error`, stubbed until the SDK pin). */
  error?: string | null;
}

/** A Hare stand-in whose channels read as `channels` says when they are read. */
function fakeBackend(init: { confirm?: boolean; channels?: Record<string, Channel> } = {}) {
  const st = {
    confirm: init.confirm ?? false,
    channels: { ...init.channels } as Record<string, Channel>,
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
    currentValue: (pv) => st.channels[pv]?.value,
    valueKind: (pv) => st.channels[pv]?.valueKind ?? null,
    error: (pv) => st.channels[pv]?.error ?? null,
  };
  return { backend, st, sent };
}

const ORIGIN = { screen: 'sr/table', rev: 'r1' };
const tick = () => new Promise((r) => setTimeout(r, 0));
const cell = (pv: string, index: number, value: number): WriteRequest => ({
  pv,
  element: { index, value },
});

function gateOver(backend: WriteBackend) {
  return createWriteGate(backend, ORIGIN, createWriteGuard());
}

/** The run refused at the gate: nothing sent, one refusal with the element text. */
async function expectRefused(channel: Channel, write: WriteRequest = cell('SIM:WF', 1, 9)) {
  const f = fakeBackend({ channels: { 'SIM:WF': channel } });
  const gate = gateOver(f.backend);
  expect(gate.sends(write)).toBeNull();
  const result = await gate.run([write]);
  expect(f.sent).toEqual([]);
  expect(result).toEqual([
    expect.objectContaining({ outcome: 'refused', detail: ELEMENT_ARRAY_UNKNOWN }),
  ]);
  expect(gate.getSnapshot().toasts.map((t) => [t.outcome, t.text])).toEqual([
    ['refused', ELEMENT_ARRAY_UNKNOWN],
  ]);
}

describe('an element write is built from the readback when it is sent', () => {
  it('one element is sent as the whole array with that element replaced', async () => {
    const f = fakeBackend({
      channels: { 'SIM:WF': { value: [1, 2, 3, 4], valueKind: 'waveform' } },
    });
    const gate = gateOver(f.backend);
    const result = await gate.run([cell('SIM:WF', 2, 30)]);
    expect(f.sent.map((s) => [s.pv, s.value])).toEqual([['SIM:WF', [1, 2, 30, 4]]]);
    expect(f.sent[0].options.origin).toEqual(ORIGIN);
    expect(result).toEqual([expect.objectContaining({ outcome: 'confirmed' })]);
  });

  it('several elements are set in one array', async () => {
    const f = fakeBackend({
      channels: { 'SIM:WF': { value: [0, 0, 0, 0, 0], valueKind: 'waveform' } },
    });
    const gate = gateOver(f.backend);
    await gate.run([
      {
        pv: 'SIM:WF',
        elements: [
          { index: 0, value: 5 },
          { index: 3, value: -1.5 },
        ],
      },
    ]);
    expect(f.sent.map((s) => s.value)).toEqual([[5, 0, 0, -1.5, 0]]);
  });

  it('a readback that moves between plan and send keeps the other elements', async () => {
    const f = fakeBackend({
      confirm: true,
      channels: { 'SIM:WF': { value: [1, 2, 3], valueKind: 'waveform' } },
    });
    const gate = gateOver(f.backend);
    const write = cell('SIM:WF', 1, 20);
    const done = gate.run([write]);
    await tick();
    const dialog = gate.getSnapshot().dialog!;
    expect(dialog).not.toBeNull();
    // The dialog's sends row is the array as it would be sent now.
    expect(gate.sends(dialog.writes[0])).toEqual([1, 20, 3]);
    // The channel moves under the open dialog: elements 0 and 2 change.
    f.st.channels['SIM:WF'] = { value: [7, 2, 9], valueKind: 'waveform' };
    expect(gate.sends(dialog.writes[0])).toEqual([7, 20, 9]);
    gate.confirm(dialog.id);
    await done;
    expect(f.sent.map((s) => s.value)).toEqual([[7, 20, 9]]);
    expect(f.sent[0].options.confirmed).toBe(true);
  });

  it('the sent array is a fresh copy; the readback is never mutated', async () => {
    const readback = [1, 2, 3];
    const f = fakeBackend({ channels: { 'SIM:WF': { value: readback, valueKind: 'waveform' } } });
    const gate = gateOver(f.backend);
    await gate.run([cell('SIM:WF', 0, 8)]);
    expect(readback).toEqual([1, 2, 3]);
    expect(f.sent[0].value).not.toBe(readback);
  });

  it('a second write of a run is built from the readback at its own send', async () => {
    const f = fakeBackend({ channels: { 'SIM:WF': { value: [1, 2, 3], valueKind: 'waveform' } } });
    // The submit of the first write moves the readback, as the IOC's monitor would.
    const submit = f.backend.submit;
    f.backend.submit = (pv, value, options) => {
      f.st.channels['SIM:WF'] = { value: [...(value as number[])], valueKind: 'waveform' };
      return submit(pv, value, options);
    };
    const gate = gateOver(f.backend);
    await gate.run([cell('SIM:WF', 0, 10), cell('SIM:WF', 2, 30)]);
    expect(f.sent.map((s) => s.value)).toEqual([
      [10, 2, 3],
      [10, 2, 30],
    ]);
  });

  it('the scalar value path is unchanged', async () => {
    const f = fakeBackend({ channels: { 'SIM:X': { value: 4, valueKind: 'scalar' } } });
    const gate = gateOver(f.backend);
    await gate.run([{ pv: 'SIM:X', value: 5 }]);
    await gate.run([{ pv: 'SIM:Y', value: [1, 2] }]);
    expect(f.sent.map((s) => [s.pv, s.value])).toEqual([
      ['SIM:X', 5],
      ['SIM:Y', [1, 2]],
    ]);
  });

  it('a bit write still refuses with the bit message, never the element one', async () => {
    const f = fakeBackend({ channels: { 'SIM:B': { value: 'text', valueKind: 'scalar' } } });
    const gate = gateOver(f.backend);
    const result = await gate.run([{ pv: 'SIM:B', bit: { index: 0, on: true } }]);
    expect(f.sent).toEqual([]);
    expect(result).toEqual([expect.objectContaining({ detail: BIT_VALUE_UNKNOWN })]);
  });
});

describe('an element write the readback cannot carry is refused', () => {
  it('a string array is refused', async () => {
    await expectRefused({ value: ['a', 'b', 'c'], valueKind: 'waveform' });
  });

  it('a waveform with one non-number element is refused', async () => {
    await expectRefused({ value: [1, 'x', 3], valueKind: 'waveform' });
  });

  it('an enum array is refused', async () => {
    await expectRefused({ value: [0, 1, 2], valueKind: 'enum' });
  });

  it('a readback with a server error is refused', async () => {
    await expectRefused({
      value: [1, 2, 3],
      valueKind: 'waveform',
      error: 'array cut at max_array_elements',
    });
  });

  it('an index at or past the readback length is refused', async () => {
    await expectRefused({ value: [1, 2, 3], valueKind: 'waveform' }, cell('SIM:WF', 3, 1));
  });

  it('a readback that is not an array (a one-element array arrives as scalar) is refused', async () => {
    await expectRefused({ value: 4, valueKind: 'scalar' }, cell('SIM:WF', 0, 1));
  });

  it('a channel with no value yet is refused', async () => {
    await expectRefused({ value: undefined, valueKind: null });
  });

  it('a backend that states no valueKind sends nothing', async () => {
    const f = fakeBackend({ channels: { 'SIM:WF': { value: [1, 2, 3], valueKind: 'waveform' } } });
    delete f.backend.valueKind;
    const gate = gateOver(f.backend);
    const result = await gate.run([cell('SIM:WF', 0, 1)]);
    expect(f.sent).toEqual([]);
    expect(result).toEqual([expect.objectContaining({ detail: ELEMENT_ARRAY_UNKNOWN })]);
  });

  it('a backend whose readback accessors throw sends nothing', async () => {
    const f = fakeBackend({ channels: { 'SIM:WF': { value: [1, 2, 3], valueKind: 'waveform' } } });
    f.backend.error = () => {
      throw new Error('boom');
    };
    const gate = gateOver(f.backend);
    const result = await gate.run([cell('SIM:WF', 0, 1)]);
    expect(f.sent).toEqual([]);
    expect(result).toEqual([expect.objectContaining({ detail: ELEMENT_ARRAY_UNKNOWN })]);
  });

  it('an error that appears under an open dialog refuses at the send and stops the run', async () => {
    const f = fakeBackend({
      confirm: true,
      channels: { 'SIM:WF': { value: [1, 2, 3], valueKind: 'waveform' } },
    });
    const gate = gateOver(f.backend);
    const done = gate.run([cell('SIM:WF', 0, 1), { pv: 'SIM:X', value: 2 }]);
    await tick();
    const dialog = gate.getSnapshot().dialog!;
    f.st.channels['SIM:WF'] = { value: [1, 2], valueKind: 'waveform', error: 'cut' };
    gate.confirm(dialog.id);
    const result = await done;
    expect(f.sent).toEqual([]);
    expect(result).toEqual([
      expect.objectContaining({ outcome: 'refused', detail: ELEMENT_ARRAY_UNKNOWN }),
    ]);
  });
});
