// Element writes: the `{element}`/`{elements}` contents, told apart by
// key; `valueToSend` building the whole array from the readback at send time,
// and writing nothing where the readback cannot carry it; `useGatedWrite` refusing an element
// write, or a whole array, on a local channel (`ELEMENT_NOT_LOCAL`) and with no
// write gate (`ELEMENT_NEEDS_GATE`), sending nothing either way.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { WriteGate } from './WriteGate.js';
import { ELEMENT_NEEDS_GATE, ELEMENT_NOT_LOCAL, useGatedWrite } from './useGatedWrite.js';
import type { WritableHandle } from './useGatedWrite.js';
import { valueToSend } from './types.js';
import type {
  SentValue,
  WriteContent,
  WriteGateService,
  WriteOutcome,
  WriteRequest,
} from './types.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const WAVE = { valueKind: 'waveform' } as const;

const CONFIRMED: WriteOutcome = {
  outcome: 'confirmed',
  row: 'confirmed',
  code: null,
  status: null,
  detail: 'confirmed',
  coalesced: false,
};

describe('valueToSend: element writes', () => {
  it('sets one element of the readback and keeps the others', () => {
    expect(valueToSend({ element: { index: 1, value: 9 } }, [1, 2, 3], WAVE)).toEqual([1, 9, 3]);
  });

  it('sets several elements, a later one at the same index winning', () => {
    const write: WriteContent = {
      elements: [
        { index: 0, value: 7 },
        { index: 2, value: 8 },
        { index: 0, value: 5 },
      ],
    };
    expect(valueToSend(write, [1, 2, 3, 4], WAVE)).toEqual([5, 2, 8, 4]);
  });

  it('builds a fresh array, leaving the readback untouched', () => {
    const readback = [1, 2, 3];
    const sent = valueToSend({ element: { index: 0, value: 0 } }, readback, WAVE);
    expect(sent).not.toBe(readback);
    expect(readback).toEqual([1, 2, 3]);
  });

  it('writes the last element, and nothing at or past the length', () => {
    expect(valueToSend({ element: { index: 2, value: 0 } }, [1, 2, 3], WAVE)).toEqual([1, 2, 0]);
    expect(valueToSend({ element: { index: 3, value: 0 } }, [1, 2, 3], WAVE)).toBeNull();
    expect(
      valueToSend(
        {
          elements: [
            { index: 0, value: 0 },
            { index: 3, value: 0 },
          ],
        },
        [1, 2, 3],
        WAVE
      )
    ).toBeNull();
  });

  it.each([
    ['a negative index', -1],
    ['a fractional index', 0.5],
    ['a NaN index', Number.NaN],
  ])('writes nothing for %s', (_, index) => {
    expect(valueToSend({ element: { index, value: 1 } }, [1, 2, 3], WAVE)).toBeNull();
  });

  it.each([
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
  ])('writes nothing for a value of %s', (_, value) => {
    expect(valueToSend({ element: { index: 0, value } }, [1, 2, 3], WAVE)).toBeNull();
  });

  it('writes nothing when the readback is not an array (ND-18)', () => {
    const write: WriteContent = { element: { index: 0, value: 1 } };
    expect(valueToSend(write, 5, WAVE)).toBeNull();
    expect(valueToSend(write, undefined, WAVE)).toBeNull();
    expect(valueToSend(write, 'abc', WAVE)).toBeNull();
    // A one-element array arrives as `scalar`.
    expect(valueToSend(write, [5], { valueKind: 'scalar' })).toBeNull();
  });

  it('writes nothing into a string or enum array', () => {
    const write: WriteContent = { element: { index: 0, value: 1 } };
    expect(valueToSend(write, ['a', 'b'], WAVE)).toBeNull();
    expect(valueToSend(write, [1, 'b'], WAVE)).toBeNull();
    expect(valueToSend(write, [0, 1], { valueKind: 'enum' })).toBeNull();
  });

  it('writes nothing when the readback carries a server error (a cut array)', () => {
    const write: WriteContent = { element: { index: 0, value: 1 } };
    const cut = { valueKind: 'waveform', error: 'array truncated to 3 of 10 elements' };
    expect(valueToSend(write, [1, 2, 3], cut)).toBeNull();
    expect(valueToSend(write, [1, 2, 3], { valueKind: 'waveform', error: null })).toEqual([
      1, 2, 3,
    ]);
  });

  it('writes nothing without the readback kind (fail closed)', () => {
    const write: WriteContent = { element: { index: 0, value: 1 } };
    expect(valueToSend(write, [1, 2, 3])).toBeNull();
    expect(valueToSend(write, [1, 2, 3], {})).toBeNull();
  });

  it('writes nothing for an empty list of elements', () => {
    expect(valueToSend({ elements: [] }, [1, 2, 3], WAVE)).toBeNull();
  });

  it('sends a whole array value as a mutable copy, a scalar as it is and a bit in its word', () => {
    const array = Object.freeze([1, 'x']) as ReadonlyArray<number | string>;
    const sent = valueToSend({ value: array }, undefined);
    expect(sent).toEqual([1, 'x']);
    expect(sent).not.toBe(array);
    expect(Object.isFrozen(sent)).toBe(false);
    expect(valueToSend({ value: 4 }, undefined)).toBe(4);
    expect(valueToSend({ bit: { index: 1, on: true } }, 1)).toBe(3);
  });

  it('a trace with the readback moved between edit and send changes only the edited elements', () => {
    // The edit is made against one readback; the array is built from the
    // readback current at send, which a monitor moved meanwhile.
    const atEdit = [10, 20, 30, 40];
    const write: WriteContent = {
      elements: [
        { index: 1, value: 21 },
        { index: 3, value: 41 },
      ],
    };
    const atSend = [11, 22, 33, 44];
    const sent = valueToSend(write, atSend, WAVE) as number[];
    expect(sent).toEqual([11, 21, 33, 41]);
    const changed = sent.flatMap((v, i) => (v === atSend[i] ? [] : [i]));
    expect(changed).toEqual([1, 3]);
    expect(atEdit).toEqual([10, 20, 30, 40]);
  });
});

function handle(address: string) {
  const puts: unknown[] = [];
  const h: WritableHandle = {
    address,
    connected: true,
    value: [1, 2, 3],
    put: (v) => void puts.push(v),
  };
  return { h, puts };
}

/** A gate that records runs and refusals, and confirms every write. */
function recordingGate() {
  const runs: WriteRequest[][] = [];
  const refused: string[] = [];
  const gate: WriteGateService = {
    confirmWrites: () => false,
    run: async (writes) => {
      runs.push([...writes]);
      return writes.map(() => CONFIRMED);
    },
    refused: (text) => void refused.push(text),
  };
  return { gate, runs, refused };
}

function withGate(gate: WriteGateService | null) {
  return ({ children }: { children: React.ReactNode }) => (
    <WriteGate.Provider value={gate}>{children}</WriteGate.Provider>
  );
}

describe('useGatedWrite: element writes', () => {
  it('sends an element write to the gate as an `element` content, keyed, with no value', async () => {
    const { gate, runs } = recordingGate();
    const { h, puts } = handle('SIM:WAVE');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.write({ element: { index: 2, value: 7 } });
    });
    expect(runs).toEqual([[{ pv: 'SIM:WAVE', element: { index: 2, value: 7 } }]]);
    expect('value' in runs[0]![0]!).toBe(false);
    expect('bit' in runs[0]![0]!).toBe(false);
    expect(puts).toEqual([]);
  });

  it('sends several elements as one `elements` content', async () => {
    const { gate, runs } = recordingGate();
    const { h } = handle('SIM:WAVE');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    const elements = [
      { index: 0, value: 1 },
      { index: 1, value: 2 },
    ];
    await act(async () => {
      await result.current.write({ elements });
    });
    expect(runs).toEqual([[{ pv: 'SIM:WAVE', elements }]]);
    expect(runs[0]![0]!.elements).not.toBe(elements);
  });

  it('sends a whole array value as a value, never as a bit', async () => {
    const { gate, runs } = recordingGate();
    const { h } = handle('SIM:WAVE');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.write([4, 5, 6]);
    });
    expect(runs).toEqual([[{ pv: 'SIM:WAVE', value: [4, 5, 6] }]]);
  });

  it.each(['loc://table', 'formula://f'])(
    'refuses an element write on %s with ELEMENT_NOT_LOCAL, sending nothing',
    async (address) => {
      const { gate, runs, refused } = recordingGate();
      const { h, puts } = handle(address);
      const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
      let outcome: unknown;
      await act(async () => {
        outcome = await result.current.write({ element: { index: 0, value: 1 } });
      });
      expect(outcome).toEqual([]);
      expect(refused).toEqual([ELEMENT_NOT_LOCAL]);
      expect(runs).toEqual([]);
      expect(puts).toEqual([]);
    }
  );

  it('refuses a whole array value on a local channel with ELEMENT_NOT_LOCAL, never the bit message', async () => {
    const { gate, refused } = recordingGate();
    const { h, puts } = handle('loc://table');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.write([1, 2]);
      await result.current.write({ elements: [{ index: 0, value: 1 }] });
    });
    expect(refused).toEqual([ELEMENT_NOT_LOCAL, ELEMENT_NOT_LOCAL]);
    expect(puts).toEqual([]);
  });

  it('refuses an element write on a local channel with no provider, on the console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { h, puts } = handle('loc://table');
    const { result } = renderHook(() => useGatedWrite(h));
    await act(async () => {
      await result.current.write({ element: { index: 0, value: 1 } });
    });
    expect(warn).toHaveBeenCalledWith(`[canopy] ${ELEMENT_NOT_LOCAL}`);
    expect(puts).toEqual([]);
  });

  it('refuses an element write with no write gate with ELEMENT_NEEDS_GATE (fail closed)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { h, puts } = handle('SIM:WAVE');
    const { result } = renderHook(() => useGatedWrite(h));
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.write({ element: { index: 0, value: 1 } });
    });
    expect(outcome).toEqual([]);
    expect(warn).toHaveBeenCalledWith(`[canopy] ${ELEMENT_NEEDS_GATE}`);
    expect(puts).toEqual([]);
  });

  it('refuses a whole array value with no write gate, and still passes a scalar through', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { h, puts } = handle('SIM:WAVE');
    const { result } = renderHook(() => useGatedWrite(h));
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.write([1, 2, 3]);
    });
    expect(outcome).toEqual([]);
    expect(warn).toHaveBeenCalledWith(`[canopy] ${ELEMENT_NEEDS_GATE}`);
    await act(async () => {
      outcome = await result.current.write(5);
    });
    expect(outcome).toBe('passthrough');
    expect(puts).toEqual([5]);
  });

  it('steps the reset key when an element write is refused', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { h } = handle('SIM:WAVE');
    const { result } = renderHook(() => useGatedWrite(h));
    const before = result.current.resetKey;
    await act(async () => {
      await result.current.write({ element: { index: 0, value: 1 } });
    });
    expect(result.current.resetKey).toBe(before + 1);
  });

  it('refuses a press carrying an element on a local channel', async () => {
    const { gate, runs, refused } = recordingGate();
    const { h, puts } = handle('loc://table');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.press({ element: { index: 0, value: 1 } }, 0);
    });
    expect(refused).toEqual([ELEMENT_NOT_LOCAL]);
    expect(runs).toEqual([]);
    expect(puts).toEqual([]);
  });

  it('a gate building the array at send keeps elements a monitor moved after the edit', async () => {
    // The readback the gate holds; a monitor moves it while the run waits.
    let readback: number[] = [10, 20, 30, 40];
    let release: () => void = () => {};
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sent: (SentValue | null)[] = [];
    const gate: WriteGateService = {
      confirmWrites: () => false,
      run: async (writes) => {
        await waiting;
        for (const w of writes) sent.push(valueToSend(w, readback, WAVE));
        return writes.map(() => CONFIRMED);
      },
    };
    const { h } = handle('SIM:WAVE');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    let done: Promise<unknown> = Promise.resolve();
    act(() => {
      done = result.current.write({ element: { index: 2, value: 99 } });
    });
    readback = [11, 21, 31, 41];
    release();
    await act(async () => {
      await done;
    });
    expect(sent).toEqual([[11, 21, 99, 41]]);
  });
});
