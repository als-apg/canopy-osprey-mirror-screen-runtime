// A write on elements of a Channel Access CHAR array is built from the
// numbers-form readback — its bytes — never from the text a label shows. The
// backend is asked for value, kind and error in `ELEMENT_READBACK`; a write
// that is not on elements reads the channel as before, without options.
import { describe, expect, it } from 'vitest';
import type {
  HareHeartbeatState,
  SubmitOptions,
  SubscribeOptions,
  WriteOutcome,
} from '@slaclab/canopy-client';
import type { WriteRequest } from '@slaclab/canopy-screen-widgets';
import { ELEMENT_ARRAY_UNKNOWN, ELEMENT_READBACK, createWriteGate } from './gate.js';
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

/** A CHAR array's two forms, as canopy serves them. */
interface CharChannel {
  text: { value: string; valueKind: string; error: string | null };
  numbers: { value: number[]; valueKind: string; error: string | null };
}

const PV = 'CHAR:TEXT';

/** A Hare stand-in whose `PV` is a CHAR array; records every read's options. */
function charBackend(channel: CharChannel) {
  const reads: { what: string; options: SubscribeOptions | undefined }[] = [];
  const sent: { pv: string; value: unknown; options: SubmitOptions }[] = [];
  const hb: HareHeartbeatState = { seen: true, binding: 'va@1' };
  const form = (options?: SubscribeOptions) =>
    options?.charArrays === 'numbers' ? channel.numbers : channel.text;
  const backend: WriteBackend = {
    heartbeat: () => ({ ...hb }),
    linkUp: () => true,
    submit: (pv, value, options) => {
      sent.push({ pv, value, options });
      return Promise.resolve(CONFIRMED);
    },
    onHeartbeat: () => () => {},
    confirmWrites: () => false,
    machineLabel: () => 'VA',
    currentValue: (pv, options) => {
      reads.push({ what: 'currentValue', options });
      return pv === PV ? form(options).value : undefined;
    },
    valueKind: (pv, options) => {
      reads.push({ what: 'valueKind', options });
      return pv === PV ? form(options).valueKind : null;
    },
    error: (pv, options) => {
      reads.push({ what: 'error', options });
      return pv === PV ? form(options).error : null;
    },
  };
  return { backend, reads, sent };
}

const ORIGIN = { screen: 'sr/table', rev: 'r1' };
const gateOver = (backend: WriteBackend) => createWriteGate(backend, ORIGIN, createWriteGuard());

const HI: CharChannel = {
  text: { value: 'hi', valueKind: 'string', error: null },
  numbers: { value: [104, 105, 0, 120, 121, 0, 0, 0], valueKind: 'waveform', error: null },
};

describe('an element write on a CHAR channel reads the numbers form', () => {
  it('the readback asked for is ELEMENT_READBACK, the numbers form', () => {
    expect(ELEMENT_READBACK).toEqual({ charArrays: 'numbers' });
  });

  it('one element: the bytes are sent with that element replaced', async () => {
    const f = charBackend(HI);
    const gate = gateOver(f.backend);
    const write: WriteRequest = { pv: PV, element: { index: 2, value: 33 } };
    expect(gate.sends(write)).toEqual([104, 105, 33, 120, 121, 0, 0, 0]);
    const result = await gate.run([write]);
    expect(f.sent.map((s) => [s.pv, s.value])).toEqual([[PV, [104, 105, 33, 120, 121, 0, 0, 0]]]);
    expect(result).toEqual([expect.objectContaining({ outcome: 'confirmed' })]);
    // Value, kind and error are each read in the numbers form, never the text.
    expect(f.reads.length).toBeGreaterThan(0);
    for (const read of f.reads) expect(read.options).toEqual({ charArrays: 'numbers' });
    expect(new Set(f.reads.map((r) => r.what))).toEqual(
      new Set(['currentValue', 'valueKind', 'error'])
    );
  });

  it('several elements: the bytes are sent with each element replaced', async () => {
    const f = charBackend(HI);
    const gate = gateOver(f.backend);
    await gate.run([
      {
        pv: PV,
        elements: [
          { index: 0, value: 72 },
          { index: 7, value: 255 },
        ],
      },
    ]);
    expect(f.sent.map((s) => s.value)).toEqual([[72, 105, 0, 120, 121, 0, 0, 255]]);
  });

  it("the numbers form's server error (an array cut at max_array_elements) refuses it", async () => {
    const f = charBackend({
      text: { value: 'ABC', valueKind: 'string', error: null },
      numbers: {
        value: [65, 66, 67, 0, 200, 255, 70, 71],
        valueKind: 'waveform',
        error: 'array truncated to 8 of 9 elements',
      },
    });
    const gate = gateOver(f.backend);
    const write: WriteRequest = { pv: PV, element: { index: 1, value: 1 } };
    expect(gate.sends(write)).toBeNull();
    const result = await gate.run([write]);
    expect(f.sent).toEqual([]);
    expect(result).toEqual([
      expect.objectContaining({ outcome: 'refused', detail: ELEMENT_ARRAY_UNKNOWN }),
    ]);
  });

  it('a write of the whole value reads the channel without options', async () => {
    const f = charBackend(HI);
    const gate = gateOver(f.backend);
    await gate.run([{ pv: PV, value: 'ok' }]);
    expect(f.sent.map((s) => s.value)).toEqual(['ok']);
    for (const read of f.reads) expect(read.options).toBeUndefined();
  });
});
