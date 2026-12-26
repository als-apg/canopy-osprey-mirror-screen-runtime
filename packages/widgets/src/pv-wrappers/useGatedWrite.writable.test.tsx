// The hook on a channel that accepts no write: a channel served `writable: false` makes `useGatedWrite`
// report `disabled` with NOT_WRITABLE_REASON (after a blocked node and writes
// off), and `write()`/`press()` refuse up front: `skipped`, no password
// prompt, no gate run, no put. Only that reason draws the not-allowed cursor.
import type React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { WriteGate } from '../writeGate/WriteGate.js';
import { NOT_WRITABLE_REASON, useGatedWrite } from '../writeGate/useGatedWrite.js';
import type { WritableHandle } from '../writeGate/useGatedWrite.js';
import { NOT_WRITABLE_ATTR, NOT_WRITABLE_CURSOR_RULE, useInert } from '../writeGate/inert.js';
import type {
  WriteGateService,
  WriteRequest,
  WriteRunResult,
  WritesState,
} from '../writeGate/types.js';

afterEach(cleanup);

const WRITES_OFF: WritesState = { disabled: true, reason: 'Writes are off for this screen' };

function fakeGate(writes?: WritesState) {
  const runs: WriteRequest[][] = [];
  let prompts = 0;
  const gate: WriteGateService = {
    confirmWrites: () => false,
    ...(writes !== undefined ? { writes: () => writes } : {}),
    askPassword: async () => {
      prompts++;
      return true;
    },
    run: async (w): Promise<WriteRunResult> => {
      runs.push([...w]);
      return w.map(() => ({
        outcome: 'confirmed' as const,
        row: 'confirmed' as const,
        code: null,
        status: null,
        detail: '',
        coalesced: false,
      }));
    },
  };
  return { gate, runs, prompts: () => prompts };
}

function handle(address: string, writable?: boolean | null) {
  const puts: unknown[] = [];
  const h: WritableHandle = {
    address,
    connected: true,
    value: 0,
    ...(writable !== undefined ? { writable } : {}),
    put: (v) => void puts.push(v),
  };
  return { h, puts };
}

function withGate(gate: WriteGateService | null) {
  return ({ children }: { children: React.ReactNode }) => (
    <WriteGate.Provider value={gate}>{children}</WriteGate.Provider>
  );
}

const PASSWORD = {
  writePasswordHash: { algorithm: 'sha-256', salt: 's', digest: '0'.repeat(64) },
};

describe('the hook refuses a channel served writable: false, for every writer', () => {
  it('reports disabled with the not-writable reason', () => {
    const { gate } = fakeGate();
    const { h } = handle('SIM:X', false);
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    expect(result.current.disabled).toBe(true);
    expect(result.current.reason).toBe(NOT_WRITABLE_REASON);
    expect(NOT_WRITABLE_REASON).toBe('The channel does not accept writes');
    expect(result.current.willAsk()).toBe(false);
  });

  it('writable true, null or absent stays live', () => {
    const { gate } = fakeGate();
    for (const writable of [true, null, undefined]) {
      const { h } = handle('SIM:X', writable);
      const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
      expect(result.current.disabled).toBe(false);
      expect(result.current.reason).toBeNull();
    }
  });

  it('write and press send nothing through the gate', async () => {
    const { gate, runs } = fakeGate();
    const { h, puts } = handle('SIM:X', false);
    const { result } = renderHook(() => useGatedWrite(h, { confirm: true }), {
      wrapper: withGate(gate),
    });
    let a: unknown;
    let b: unknown;
    await act(async () => {
      a = await result.current.write(3);
      b = await result.current.press(1, 0, 1);
    });
    expect([a, b]).toEqual(['skipped', 'skipped']);
    expect(runs).toEqual([]);
    expect(puts).toEqual([]);
  });

  it('with no gate, and on a local channel, nothing is put', async () => {
    for (const [address, gate] of [
      ['SIM:X', null],
      ['loc://x', fakeGate().gate],
    ] as const) {
      const { h, puts } = handle(address, false);
      const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
      expect(result.current.reason).toBe(NOT_WRITABLE_REASON);
      await act(async () => {
        expect(await result.current.write(3)).toBe('skipped');
        expect(await result.current.press(1, 0, 1)).toBe('skipped');
        expect(await result.current.write({ index: 0, on: true })).toBe('skipped');
      });
      expect(puts).toEqual([]);
    }
  });

  it('the node password is not asked for a channel that takes no write', async () => {
    const { gate, runs, prompts } = fakeGate();
    const { h } = handle('SIM:X', false);
    const { result } = renderHook(
      () =>
        useGatedWrite(h, {
          password: PASSWORD.writePasswordHash,
        }),
      { wrapper: withGate(gate) }
    );
    await act(async () => {
      expect(await result.current.write(3)).toBe('skipped');
    });
    expect(prompts()).toBe(0);
    expect(runs).toEqual([]);
  });

  it('a channel that turns not writable refuses the next write', async () => {
    const { gate, runs } = fakeGate();
    let h = handle('SIM:X', true).h;
    const hook = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    await act(async () => {
      await hook.result.current.write(1);
    });
    h = handle('SIM:X', false).h;
    hook.rerender();
    expect(hook.result.current.reason).toBe(NOT_WRITABLE_REASON);
    await act(async () => {
      expect(await hook.result.current.write(2)).toBe('skipped');
    });
    expect(runs).toEqual([[{ pv: 'SIM:X', value: 1 }]]);
  });

  it('a release through the handle is not put once the channel turned not writable', async () => {
    let h = handle('loc://m', true);
    const puts = h.puts;
    const hook = renderHook(() => useGatedWrite(h.h), { wrapper: withGate(null) });
    await act(async () => {
      await hook.result.current.press(1, 0, 7);
    });
    expect(puts).toEqual([1]);
    const turned = handle('loc://m', false);
    h = { h: { ...turned.h, put: h.h.put }, puts };
    hook.rerender();
    act(() => {
      window.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 7 }));
    });
    expect(puts).toEqual([1]);
  });

  it('reason precedence — a blocked node, then writes off, then not writable', () => {
    const off = fakeGate(WRITES_OFF).gate;
    const { h } = handle('SIM:X', false);
    const offHook = renderHook(() => useGatedWrite(h), { wrapper: withGate(off) });
    expect(offHook.result.current.reason).toBe(WRITES_OFF.reason);
    const blocked = renderHook(() => useGatedWrite(h, { blocked: 'Blocked here' }), {
      wrapper: withGate(fakeGate().gate),
    });
    expect(blocked.result.current.reason).toBe('Blocked here');
  });

  it('a page sender (skipsWhileOff) skips its write silently', async () => {
    const refused: string[] = [];
    const { gate, runs } = fakeGate();
    gate.refused = (text) => void refused.push(text);
    const { h } = handle('SIM:X', false);
    const { result } = renderHook(() => useGatedWrite(h, { skipsWhileOff: true }), {
      wrapper: withGate(gate),
    });
    await act(async () => {
      await result.current.write(2);
    });
    expect(runs).toEqual([]);
    expect(refused).toEqual([]);
  });
});

describe('the not-allowed cursor is the cue of the not-writable reason only', () => {
  function Probe({ reason }: { reason: string | null }) {
    const inert = useInert(reason);
    return (
      <div data-testid="outer" {...inert.hover}>
        <button type="button" {...inert.attrs}>
          b
        </button>
        {inert.note}
      </div>
    );
  }

  it('draws the cursor attribute and its one rule for NOT_WRITABLE_REASON', () => {
    const { getByTestId, getByRole } = render(
      <>
        <Probe reason={NOT_WRITABLE_REASON} />
      </>
    );
    expect(getByTestId('outer').getAttribute(NOT_WRITABLE_ATTR)).toBe('true');
    expect(getByRole('button').getAttribute(NOT_WRITABLE_ATTR)).toBe('true');
    const rules = Array.from(document.head.querySelectorAll('style')).filter(
      (s) => s.textContent === NOT_WRITABLE_CURSOR_RULE
    );
    expect(rules).toHaveLength(1);
    expect(NOT_WRITABLE_CURSOR_RULE).toContain('cursor: not-allowed');
    // A second not-writable widget adds no second rule.
    render(<Probe reason={NOT_WRITABLE_REASON} />);
    expect(
      Array.from(document.head.querySelectorAll('style')).filter(
        (s) => s.textContent === NOT_WRITABLE_CURSOR_RULE
      )
    ).toHaveLength(1);
  });

  it('no cursor attribute for another reason, or while live', () => {
    const { getAllByRole } = render(
      <>
        <Probe reason={WRITES_OFF.reason} />
        <Probe reason={null} />
      </>
    );
    for (const b of getAllByRole('button')) {
      expect(b.hasAttribute(NOT_WRITABLE_ATTR)).toBe(false);
      expect(b.closest(`[${NOT_WRITABLE_ATTR}]`)).toBeNull();
    }
  });
});
