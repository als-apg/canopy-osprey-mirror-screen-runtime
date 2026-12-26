// useGatedWrite: pass-through with no provider or for a local channel, one gate
// run per action otherwise, the reset key, the momentary press/release, and the
// writes state (disabled/reason) a machine write reads from the gate.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { WriteGate, useWritesState } from './WriteGate.js';
import { asksToConfirm, dialogText, gatedWriteOptions, useGatedWrite } from './useGatedWrite.js';
import { PASSWORD_NO_PROMPT, PASSWORD_UNREADABLE } from '../unavailable.js';
import type { WritableHandle } from './useGatedWrite.js';
import type {
  WriteGateService,
  WriteOutcome,
  WriteOutcomeKind,
  WriteRequest,
  WriteRunResult,
  WriteValue,
  WritesState,
} from './types.js';

afterEach(cleanup);

/** jsdom has no PointerEvent: a plain event carrying a pointerId. */
function firePointer(target: EventTarget, type: string, pointerId: number) {
  const e = new Event(type, { bubbles: true });
  Object.defineProperty(e, 'pointerId', { value: pointerId });
  target.dispatchEvent(e);
}

function outcome(kind: WriteOutcomeKind): WriteOutcome {
  const row =
    kind === 'confirmed' || kind === 'mismatch' || kind === 'unconfirmed' ? kind : 'client-unknown';
  return { outcome: kind, row, code: null, status: null, detail: kind, coalesced: false };
}

interface Run {
  writes: WriteRequest[];
  /** The run's `confirm` option, absent when the run did not carry the key. */
  confirm?: boolean;
  tail?: Promise<readonly WriteRequest[]>;
  tailWrites?: readonly WriteRequest[];
}

/** A gate that records each run and answers every write with `answer`. */
function fakeGate(answer: WriteOutcomeKind | 'declined' | 'reject', confirm = false) {
  const runs: Run[] = [];
  const gate: WriteGateService = {
    confirmWrites: () => confirm,
    run: async (writes, options) => {
      const run: Run = { writes: [...writes], tail: options?.tail };
      if (options !== undefined && 'confirm' in options) run.confirm = options.confirm;
      runs.push(run);
      if (answer === 'reject') throw new Error('boom');
      if (answer === 'declined') return 'declined';
      const all = [...writes];
      if (options?.tail) {
        run.tailWrites = await options.tail;
        all.push(...run.tailWrites);
      }
      return all.map(() => outcome(answer));
    },
  };
  return { gate, runs };
}

function handle(address: string) {
  const puts: WriteValue[] = [];
  const h: WritableHandle = { address, put: (v) => void puts.push(v) };
  return { h, puts };
}

function withGate(gate: WriteGateService | null) {
  return ({ children }: { children: React.ReactNode }) => (
    <WriteGate.Provider value={gate}>{children}</WriteGate.Provider>
  );
}

describe('useGatedWrite.write', () => {
  it('passes straight through the handle with no provider', async () => {
    const { h, puts } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h));
    let r: unknown;
    await act(async () => {
      r = await result.current.write(3);
    });
    expect(r).toBe('passthrough');
    expect(puts).toEqual([3]);
    expect(result.current.resetKey).toBe(0);
  });

  it('puts nothing to an enum channel that lists no states, with no provider', async () => {
    for (const enumChoices of [undefined, []]) {
      const { h, puts } = handle('SIM:X');
      Object.assign(h, { connected: true, value: 0, valueKind: 'enum', enumChoices });
      const { result } = renderHook(() => useGatedWrite(h));
      await act(async () => {
        await result.current.write(1);
        await result.current.press(1, 0, 1);
      });
      firePointer(window, 'pointerup', 1);
      expect(puts).toEqual([]);
    }
  });

  it('sends an enum channel only its states, through the gate and with no provider', async () => {
    const SAID = 'SIM:X: The value to write is not a state of the channel; nothing written';
    for (const provided of [true, false]) {
      const { gate, runs } = fakeGate('confirmed');
      const said: string[] = [];
      gate.refused = (text) => void said.push(text);
      const { h, puts } = handle('SIM:X');
      Object.assign(h, { connected: true, value: 0, valueKind: 'enum', enumChoices: ['A', 'B'] });
      const { result } = renderHook(() => useGatedWrite(h), {
        wrapper: withGate(provided ? gate : null),
      });
      await act(async () => {
        for (const value of [2, -1, 0.5, 'Z', '2']) await result.current.write(value);
        await result.current.press(0, 2, 1);
        await result.current.press(2, 0, 1);
      });
      firePointer(window, 'pointerup', 1);
      expect(puts).toEqual([]);
      expect(runs).toEqual([]);
      expect(said).toEqual(provided ? Array<string>(7).fill(SAID) : []);
      await act(async () => void (await result.current.write('B')));
      expect(provided ? runs[0]!.writes : puts).toEqual(
        provided ? [{ pv: 'SIM:X', value: 'B' }] : ['B']
      );
      cleanup();
    }
  });

  it.each<[string, readonly string[] | undefined, unknown[]]>([
    ['is a state still', ['Shut', 'Open'], [1, 0]],
    ['is a state no more', ['Off'], [1]],
    ['is not known to be one, as none are listed', undefined, [1, 0]],
    ['is not known to be one, in an empty list', [], [1, 0]],
  ])('puts the release of a press with no provider where it %s', async (_, enumChoices, sent) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { h, puts } = handle('SIM:X');
    const on = { ...h, connected: true, value: 0, valueKind: 'enum' };
    const { result, rerender } = renderHook(({ at }) => useGatedWrite(at), {
      initialProps: { at: { ...on, enumChoices: ['Off', 'On'] } as WritableHandle },
    });
    const release = sent[1] === undefined ? 1 : 0;
    await act(async () => void (await result.current.press(1, release, 1)));
    rerender({ at: { ...on, enumChoices } });
    firePointer(window, 'pointerup', 1);
    expect(puts).toEqual(sent);
    expect(warn.mock.calls.flat()).toEqual(
      sent.length === 2
        ? []
        : ['[canopy] SIM:X: The value to write is not a state of the channel; not sent']
    );
    warn.mockRestore();
  });

  it('hands the gate the release of a held press with the press', async () => {
    const { gate } = fakeGate('confirmed');
    const run = vi.spyOn(gate, 'run');
    const { h } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    act(() => void result.current.press(1, 0, 1));
    const release = { pv: 'SIM:X', value: 0, release: true };
    expect(run.mock.calls[0]![0]).toEqual([{ pv: 'SIM:X', value: 1 }]);
    expect(run.mock.calls[0]![1]!.release).toEqual(release);
    await act(async () => firePointer(window, 'pointerup', 1));
    expect(await run.mock.calls[0]![1]!.tail).toEqual([release]);
  });

  it.each([
    ['SIM:X', [1]],
    ['loc://x', [1, 0]],
  ])('puts the release of %s after its kind changed: %j', async (address, sent) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { h, puts } = handle(address);
    const at = (valueKind: string) => ({ ...h, connected: true, value: 0, valueKind });
    const { result, rerender } = renderHook((props) => useGatedWrite(props.at), {
      initialProps: { at: at('scalar') },
    });
    await act(async () => void (await result.current.press(1, 0, 1)));
    rerender({ at: at('string') });
    firePointer(window, 'pointerup', 1);
    expect(puts).toEqual(sent);
    warn.mockRestore();
  });

  it.each(['loc://tv', 'formula://lab/x'])(
    'passes a local channel %s through even with a provider',
    async (address) => {
      const { gate, runs } = fakeGate('confirmed');
      const { h, puts } = handle(address);
      const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
      await act(async () => {
        await result.current.write(1);
      });
      expect(puts).toEqual([1]);
      expect(runs).toHaveLength(0);
    }
  );

  it('gates an upper-case LOC:// name: the scheme match is case-sensitive', async () => {
    const { gate, runs } = fakeGate('confirmed');
    const { h, puts } = handle('LOC://upper');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.write(1);
    });
    expect(puts).toEqual([]);
    expect(runs).toHaveLength(1);
  });

  it('sends a machine write as one gate run, never through the handle', async () => {
    const { gate, runs } = fakeGate('confirmed');
    const { h, puts } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    let r: unknown;
    await act(async () => {
      r = await result.current.write('ON');
    });
    expect(puts).toEqual([]);
    expect(runs.map((x) => x.writes)).toEqual([[{ pv: 'SIM:X', value: 'ON' }]]);
    expect(r).toEqual([outcome('confirmed')]);
    expect(result.current.resetKey).toBe(0);
  });

  it('writes nothing for an empty address', async () => {
    const { gate, runs } = fakeGate('confirmed');
    const { h, puts } = handle('');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    let r: unknown;
    await act(async () => {
      r = await result.current.write(1);
    });
    expect(r).toBe('skipped');
    expect(puts).toEqual([]);
    expect(runs).toHaveLength(0);
  });

  it.each([
    'declined',
    'mismatch',
    'unconfirmed',
    'unknown',
    'refused',
    'target_changed',
    'switch_in_progress',
    'reject',
  ] as const)('steps the reset key on %s', async (answer) => {
    const { gate } = fakeGate(answer);
    const { h } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.write(1);
    });
    expect(result.current.resetKey).toBe(1);
    await act(async () => {
      await result.current.write(2);
    });
    expect(result.current.resetKey).toBe(2);
  });

  it('steps the reset key when a run sends nothing', async () => {
    const gate: WriteGateService = { confirmWrites: () => false, run: async () => [] };
    const { h } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.write(1);
    });
    expect(result.current.resetKey).toBe(1);
  });

  it('steps when any write of a run is not confirmed', async () => {
    const mixed: WriteRunResult = [outcome('confirmed'), outcome('mismatch')];
    const gate: WriteGateService = { confirmWrites: () => false, run: async () => mixed };
    const { h } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.write(1);
    });
    expect(result.current.resetKey).toBe(1);
  });
});

describe('useGatedWrite.press — confirmation on', () => {
  it('runs [press, release] once at pointerdown as a pulse', async () => {
    const { gate, runs } = fakeGate('confirmed', true);
    const { h, puts } = handle('SIM:BTN');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.press(1, 0, 7);
    });
    expect(runs).toHaveLength(1);
    expect(runs[0].writes).toEqual([
      { pv: 'SIM:BTN', value: 1 },
      { pv: 'SIM:BTN', value: 0, release: true },
    ]);
    expect(runs[0].tail).toBeUndefined();
    firePointer(window, 'pointerup', 7);
    expect(runs).toHaveLength(1);
    expect(puts).toEqual([]);
  });
});

describe('useGatedWrite.press — confirmation off', () => {
  async function pressHeld(pointerId?: number) {
    const { gate, runs } = fakeGate('confirmed', false);
    const { h, puts } = handle('SIM:BTN');
    const hook = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    let settled = false;
    let p!: Promise<unknown>;
    act(() => {
      p = hook.result.current.press(1, 0, pointerId).then((r) => {
        settled = true;
        return r;
      });
    });
    await act(async () => {
      await Promise.resolve();
    });
    return { runs, puts, hook, p, isSettled: () => settled };
  }

  it('runs the press at pointerdown and appends the release at window pointerup', async () => {
    const { runs, puts, p, isSettled } = await pressHeld(3);
    expect(runs).toHaveLength(1);
    expect(runs[0].writes).toEqual([{ pv: 'SIM:BTN', value: 1 }]);
    expect(runs[0].tail).toBeDefined();
    expect(isSettled()).toBe(false);
    await act(async () => {
      firePointer(window, 'pointerup', 3);
      await p;
    });
    expect(runs[0].tailWrites).toEqual([{ pv: 'SIM:BTN', value: 0, release: true }]);
    expect(runs).toHaveLength(1); // one run per click
    expect(puts).toEqual([]);
  });

  it('ignores the pointerup of another pointer', async () => {
    const { runs, p, isSettled } = await pressHeld(3);
    await act(async () => {
      firePointer(window, 'pointerup', 4);
      await Promise.resolve();
    });
    expect(isSettled()).toBe(false);
    await act(async () => {
      firePointer(window, 'pointerup', 3);
      await p;
    });
    expect(runs[0].tailWrites).toHaveLength(1);
  });

  it('appends the release on window pointercancel', async () => {
    const { runs, p } = await pressHeld(3);
    await act(async () => {
      firePointer(window, 'pointercancel', 3);
      await p;
    });
    expect(runs[0].tailWrites).toEqual([{ pv: 'SIM:BTN', value: 0, release: true }]);
  });

  it('appends the release on document lostpointercapture', async () => {
    const { runs, p } = await pressHeld(3);
    await act(async () => {
      firePointer(document, 'lostpointercapture', 3);
      await p;
    });
    expect(runs[0].tailWrites).toEqual([{ pv: 'SIM:BTN', value: 0, release: true }]);
  });

  it('appends the release when the widget unmounts mid-hold', async () => {
    const { runs, hook, p } = await pressHeld(3);
    await act(async () => {
      hook.unmount();
      await p;
    });
    expect(runs[0].tailWrites).toEqual([{ pv: 'SIM:BTN', value: 0, release: true }]);
  });

  it('appends the release exactly once', async () => {
    const { runs, hook, p } = await pressHeld(3);
    await act(async () => {
      firePointer(window, 'pointerup', 3);
      firePointer(window, 'pointercancel', 3);
      hook.unmount();
      await p;
    });
    expect(runs).toHaveLength(1);
    expect(runs[0].tailWrites).toHaveLength(1);
  });

  it('starts no second run while a hold is in progress', async () => {
    const { runs, hook, p } = await pressHeld(3);
    let second: unknown;
    await act(async () => {
      second = await hook.result.current.press(1, 0, 5);
    });
    expect(second).toBe('skipped');
    expect(runs).toHaveLength(1);
    await act(async () => {
      firePointer(window, 'pointerup', 3);
      await p;
    });
  });
});

describe('useGatedWrite — a widget that asks to confirm', () => {
  it('a write carries confirm: true to the gate', async () => {
    const { gate, runs } = fakeGate('confirmed');
    const { h } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h, { confirm: true }), {
      wrapper: withGate(gate),
    });
    await act(async () => {
      await result.current.write(2, { entered: '2' });
    });
    expect(runs).toEqual([
      { writes: [{ pv: 'SIM:X', value: 2, entered: '2' }], tail: undefined, confirm: true },
    ]);
  });

  it('a write that does not ask carries no confirm key', async () => {
    const { gate, runs } = fakeGate('confirmed');
    const { h } = handle('SIM:X');
    for (const options of [undefined, {}, { confirm: false }]) {
      const { result } = renderHook(() => useGatedWrite(h, options), { wrapper: withGate(gate) });
      await act(async () => {
        await result.current.write(2);
      });
    }
    expect(runs.every((r) => !('confirm' in r))).toBe(true);
  });

  it('a momentary press is one [press, release] run with the gate confirmation off', async () => {
    const { gate, runs } = fakeGate('confirmed', false);
    const { h, puts } = handle('SIM:P');
    const { result } = renderHook(() => useGatedWrite(h, { confirm: true }), {
      wrapper: withGate(gate),
    });
    await act(async () => {
      await result.current.press(1, 0, 7);
    });
    expect(runs).toEqual([
      {
        writes: [
          { pv: 'SIM:P', value: 1 },
          { pv: 'SIM:P', value: 0, release: true },
        ],
        tail: undefined,
        confirm: true,
      },
    ]);
    expect(puts).toEqual([]);
  });

  it('asking changes nothing for a local channel or with no provider', async () => {
    const { gate, runs } = fakeGate('confirmed');
    const local = handle('loc://x');
    const a = renderHook(() => useGatedWrite(local.h, { confirm: true }), {
      wrapper: withGate(gate),
    });
    await act(async () => {
      await a.result.current.write(1);
    });
    const bare = handle('SIM:X');
    const b = renderHook(() => useGatedWrite(bare.h, { confirm: true }));
    await act(async () => {
      await b.result.current.write(1);
    });
    expect(local.puts).toEqual([1]);
    expect(bare.puts).toEqual([1]);
    expect(runs).toEqual([]);
  });
});

describe('asksToConfirm / gatedWriteOptions', () => {
  it('asks for every value except an absent one, false and the string "false"', () => {
    for (const value of [true, 'true', 1, 0, '', 'yes', '$(ASK)', {}, 'no']) {
      expect(asksToConfirm(value)).toBe(true);
      expect(gatedWriteOptions({ confirmWrites: value })).toEqual({ confirm: true });
    }
    for (const value of [undefined, null, false, 'false', ' False ']) {
      expect(asksToConfirm(value)).toBe(false);
      expect(gatedWriteOptions({ confirmWrites: value })).toEqual({});
    }
    expect(gatedWriteOptions({})).toEqual({});
  });
});

describe('dialogText / gatedWriteOptions — what the dialog says', () => {
  it('reads the four props, trimmed, and what the widget adds', () => {
    expect(
      dialogText(
        {
          confirmTitle: ' Reboot controller RACK1:CTRL1? ',
          confirmText: 'It commands 2 power supplies.',
          confirmVerb: 'Reboot',
          confirmKind: 'Consequence',
        },
        { label: 'Reboot', action: 'press' }
      )
    ).toEqual({
      title: 'Reboot controller RACK1:CTRL1?',
      text: 'It commands 2 power supplies.',
      verb: 'Reboot',
      kind: 'consequence',
      label: 'Reboot',
      action: 'press',
    });
  });

  it('says nothing for props that say nothing', () => {
    expect(dialogText({})).toBeUndefined();
    expect(
      dialogText(
        { confirmTitle: '  ', confirmText: 3, confirmVerb: null, confirmKind: 'loud' },
        { label: '' }
      )
    ).toBeUndefined();
  });

  it('reads confirmMessage as the sentence, and confirmText before it', () => {
    expect(dialogText({ confirmMessage: 'old' })).toEqual({ text: 'old' });
    expect(dialogText({ confirmMessage: 'old', confirmText: 'new' })).toEqual({ text: 'new' });
  });

  it('never asks for the dialog: only confirmWrites does', () => {
    const said = { confirmTitle: 'Reset?', confirmKind: 'consequence' };
    const words = { title: 'Reset?', kind: 'consequence' };
    expect(gatedWriteOptions(said)).toEqual({ dialog: words });
    expect(gatedWriteOptions({ ...said, confirmWrites: false })).toEqual({ dialog: words });
    expect(gatedWriteOptions({ ...said, confirmWrites: true })).toEqual({
      confirm: true,
      dialog: words,
    });
    // The older flag is not read: it asks for nothing.
    expect(gatedWriteOptions({ confirmOnWrite: true })).toEqual({});
  });
});

describe('useGatedWrite — what the dialog says', () => {
  const dialog = { title: 'Reset?', label: 'Reset', action: 'press' } as const;

  function recording(confirm = false) {
    const options: unknown[] = [];
    const gate: WriteGateService = {
      confirmWrites: () => confirm,
      run: async (writes, ...rest) => {
        options.push(rest[0]);
        return writes.map(() => outcome('confirmed'));
      },
    };
    return { gate, options };
  }

  it('a write carries it, with or without the widget asking', async () => {
    for (const asks of [false, true]) {
      const { gate, options } = recording();
      const { h } = handle('SIM:X');
      const { result } = renderHook(
        () => useGatedWrite(h, asks ? { confirm: true, dialog } : { dialog }),
        { wrapper: withGate(gate) }
      );
      await act(async () => {
        await result.current.write(1);
      });
      expect(options).toEqual([asks ? { confirm: true, dialog } : { dialog }]);
    }
  });

  it('a pulse under confirmation carries it on its one run', async () => {
    const { gate, options } = recording(true);
    const { h } = handle('SIM:BTN');
    const { result } = renderHook(() => useGatedWrite(h, { dialog }), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.press(1, 0);
    });
    expect(options).toEqual([{ dialog }]);
  });

  it('a hold carries it beside its tail', async () => {
    const { gate, options } = recording();
    const { h } = handle('SIM:BTN');
    const { result, unmount } = renderHook(() => useGatedWrite(h, { dialog }), {
      wrapper: withGate(gate),
    });
    act(() => {
      void result.current.press(1, 0, 7);
    });
    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({ dialog });
    expect((options[0] as { tail?: unknown }).tail).toBeInstanceOf(Promise);
    unmount();
  });

  it('a pass-through write is unchanged by it', async () => {
    const { h, puts } = handle('loc://x');
    const { gate, options } = recording();
    const { result } = renderHook(() => useGatedWrite(h, { confirm: true, dialog }), {
      wrapper: withGate(gate),
    });
    await act(async () => {
      await result.current.write(1);
    });
    expect(puts).toEqual([1]);
    expect(options).toEqual([]);
  });
});

describe('useGatedWrite.press — pass-through', () => {
  it('writes the press now and the release at pointerup, with no provider', () => {
    const { h, puts } = handle('SIM:BTN');
    const { result } = renderHook(() => useGatedWrite(h));
    act(() => {
      void result.current.press(1, 0, 2);
    });
    expect(puts).toEqual([1]);
    firePointer(window, 'pointerup', 2);
    expect(puts).toEqual([1, 0]);
    firePointer(window, 'pointerup', 2);
    expect(puts).toEqual([1, 0]);
  });

  it('writes the release on unmount', () => {
    const { h, puts } = handle('SIM:BTN');
    const { result, unmount } = renderHook(() => useGatedWrite(h));
    act(() => {
      void result.current.press(1, 0, 2);
    });
    unmount();
    expect(puts).toEqual([1, 0]);
  });

  it('passes a loc:// momentary through even with a provider', () => {
    const { gate, runs } = fakeGate('confirmed', true);
    const { h, puts } = handle('loc://m');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    act(() => {
      void result.current.press(5, 6, 1);
    });
    firePointer(window, 'pointerup', 1);
    expect(puts).toEqual([5, 6]);
    expect(runs).toHaveLength(0);
  });
});

/** A gate whose writes state the test sets; `set()` notifies subscribers. */
function statedGate(initial: WritesState) {
  const { gate, runs } = fakeGate('confirmed');
  let current = initial;
  const listeners = new Set<() => void>();
  const stated: WriteGateService = {
    ...gate,
    writes: () => current,
    subscribeWrites(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const set = (next: WritesState) => {
    current = next;
    for (const l of [...listeners]) l();
  };
  return { gate: stated, runs, set, listeners };
}

const LOCKED: WritesState = Object.freeze({ disabled: true, reason: 'Interlock tripped' });
const LIVE: WritesState = Object.freeze({ disabled: false, reason: null });

describe('useGatedWrite — writes state', () => {
  it('is not disabled with no provider', () => {
    const { h } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h));
    expect(result.current.disabled).toBe(false);
    expect(result.current.reason).toBeNull();
  });

  it('is not disabled under a gate that makes no statement', () => {
    const { gate } = fakeGate('confirmed');
    const { h } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    expect(result.current.disabled).toBe(false);
    expect(result.current.reason).toBeNull();
  });

  it('carries an inert gate state for a machine write', () => {
    const { gate } = statedGate(LOCKED);
    const { h } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    expect(result.current.disabled).toBe(true);
    expect(result.current.reason).toBe('Interlock tripped');
  });

  it.each(['loc://a', 'formula://f'])('is never disabled for the local channel %s', (address) => {
    const { gate } = statedGate(LOCKED);
    const { h } = handle(address);
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    expect(result.current.disabled).toBe(false);
    expect(result.current.reason).toBeNull();
  });

  it('re-renders when the gate notifies a new state, and unsubscribes on unmount', () => {
    const { gate, set, listeners } = statedGate(LIVE);
    const { h } = handle('SIM:X');
    const { result, unmount } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    expect(result.current.disabled).toBe(false);
    act(() => set(LOCKED));
    expect(result.current.disabled).toBe(true);
    expect(result.current.reason).toBe('Interlock tripped');
    act(() => set(LIVE));
    expect(result.current.disabled).toBe(false);
    unmount();
    expect(listeners.size).toBe(0);
  });

  it('still hands a disabled write to the gate, never to the handle', async () => {
    const { gate, runs } = statedGate(LOCKED);
    const { h, puts } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.write(3);
    });
    expect(runs).toHaveLength(1);
    expect(puts).toEqual([]);
  });

  describe('skipsWhileOff (a page sender)', () => {
    it('asks no gate while writes are off, and settles as unwritten', async () => {
      const { gate, runs } = statedGate(LOCKED);
      const refused: string[] = [];
      gate.refused = (text) => void refused.push(text);
      const { h, puts } = handle('SIM:X');
      const { result } = renderHook(() => useGatedWrite(h, { skipsWhileOff: true }), {
        wrapper: withGate(gate),
      });
      const before = result.current.resetKey;
      let written: unknown;
      let pressed: unknown;
      await act(async () => {
        written = await result.current.write(3);
        pressed = await result.current.press(1, 0, 1);
      });
      expect(runs).toEqual([]);
      expect(refused).toEqual([]);
      expect(puts).toEqual([]);
      expect(written).toEqual([]);
      expect(pressed).toEqual([]);
      expect(result.current.resetKey).toBeGreaterThan(before);
    });

    it('goes to the gate while writes are on, and from the moment they come back', async () => {
      const { gate, runs, set } = statedGate(LIVE);
      const { h } = handle('SIM:X');
      const { result } = renderHook(() => useGatedWrite(h, { skipsWhileOff: true }), {
        wrapper: withGate(gate),
      });
      await act(async () => {
        await result.current.write(3);
      });
      expect(runs).toHaveLength(1);
      act(() => set(LOCKED));
      await act(async () => {
        await result.current.write(4);
      });
      expect(runs).toHaveLength(1);
      act(() => set(LIVE));
      await act(async () => {
        await result.current.write(5);
      });
      expect(runs).toHaveLength(2);
    });

    it('skips a blocked node silently, as a blocked writer has no write to make', async () => {
      for (const state of [LIVE, LOCKED]) {
        const { gate, runs } = statedGate(state);
        const refused: string[] = [];
        gate.refused = (text) => void refused.push(text);
        const { h, puts } = handle('SIM:X');
        const { result, unmount } = renderHook(
          () => useGatedWrite(h, { skipsWhileOff: true, blocked: 'Hidden in caQtDM.' }),
          { wrapper: withGate(gate) }
        );
        const before = result.current.resetKey;
        await act(async () => {
          await result.current.write(3);
          await result.current.press(1, 0, 1);
          await result.current.write(4);
        });
        expect(runs).toEqual([]);
        expect(refused).toEqual([]);
        expect(puts).toEqual([]);
        expect(result.current.resetKey).toBeGreaterThan(before);
        // Still inert for its writes, with its reason.
        expect(result.current.disabled).toBe(true);
        expect(result.current.reason).toBe('Hidden in caQtDM.');
        unmount();
      }
    });

    it('still refuses a blocked node that is not a sender with its reason', async () => {
      const { gate } = statedGate(LIVE);
      const refused: string[] = [];
      gate.refused = (text) => void refused.push(text);
      const { h } = handle('SIM:X');
      const { result } = renderHook(() => useGatedWrite(h, { blocked: 'Hidden in caQtDM.' }), {
        wrapper: withGate(gate),
      });
      await act(async () => {
        await result.current.write(3);
      });
      expect(refused).toEqual(['Hidden in caQtDM.']);
    });
  });
});

describe('useWritesState', () => {
  it('reads live with no provider', () => {
    const { result } = renderHook(() => useWritesState());
    expect(result.current).toEqual({ disabled: false, reason: null });
  });

  it('reads the provided gate state', () => {
    const { gate } = statedGate(LOCKED);
    const { result } = renderHook(() => useWritesState(), { wrapper: withGate(gate) });
    expect(result.current).toBe(LOCKED);
  });
});

describe('useGatedWrite with a write password', () => {
  const HASH = {
    algorithm: 'sha-256',
    salt: '012bc6799943663ba590f80a501991b8',
    digest: '83dec332b79b0643a902f6720757b62eea0482a9ea87a5453bb4b5389c52e0f3',
  };
  const guarded = gatedWriteOptions({ writePasswordHash: HASH, confirmWrites: true });

  /** fakeGate plus a password prompt answering `answer`, and what it was asked and refused. */
  function passwordGate(answer: boolean | undefined) {
    const { gate, runs } = fakeGate('confirmed');
    const asked: unknown[] = [];
    const refused: string[] = [];
    gate.refused = (text) => void refused.push(text);
    if (answer !== undefined) {
      gate.askPassword = async (request) => {
        asked.push(request);
        return answer;
      };
    }
    return { gate, runs, asked, refused };
  }

  it('reads the hash from the node props', () => {
    expect(guarded.password).toEqual(HASH);
    expect(gatedWriteOptions({ writePasswordHash: 'x' }).password).toBe('unreadable');
    expect(gatedWriteOptions({}).password).toBeUndefined();
  });

  it('asks before the run, then runs as any write (the confirm option kept)', async () => {
    const { gate, runs, asked } = passwordGate(true);
    const { h } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h, guarded), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.write(1);
    });
    expect(asked).toEqual([{ hash: HASH }]);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.confirm).toBe(true);
  });

  it('a cancelled prompt sends nothing and steps the reset key', async () => {
    const { gate, runs } = passwordGate(false);
    const { h } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h, guarded), { wrapper: withGate(gate) });
    let r: unknown;
    await act(async () => {
      r = await result.current.write(1);
    });
    expect(r).toBe('declined');
    expect(runs).toEqual([]);
    expect(result.current.resetKey).toBe(1);
  });

  it('a local channel asks too, then writes through the handle', async () => {
    const { gate, asked } = passwordGate(true);
    const { h, puts } = handle('loc://x');
    const { result } = renderHook(() => useGatedWrite(h, guarded), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.write(2);
    });
    expect(asked).toHaveLength(1);
    expect(puts).toEqual([2]);
  });

  it('writes nothing where no prompt can ask: no provider, or a gate without one', async () => {
    const bare = handle('SIM:X');
    const alone = renderHook(() => useGatedWrite(bare.h, guarded));
    await act(async () => {
      await alone.result.current.write(1);
    });
    expect(bare.puts).toEqual([]);
    const { gate, runs, refused } = passwordGate(undefined);
    const { h } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h, guarded), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.write(1);
    });
    expect(runs).toEqual([]);
    expect(refused).toHaveLength(1);
  });

  it('a press asks once, then is one [press, release] run', async () => {
    const { gate, runs, asked } = passwordGate(true);
    const { h } = handle('SIM:X');
    const options = gatedWriteOptions({ writePasswordHash: HASH });
    const { result } = renderHook(() => useGatedWrite(h, options), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.press(1, 0, 1);
    });
    expect(asked).toHaveLength(1);
    expect(runs.map((r) => r.writes.map((w) => w.value))).toEqual([[1, 0]]);
  });

  it('a press on a local channel asks, then writes press and release', async () => {
    const { gate } = passwordGate(true);
    const { h, puts } = handle('loc://x');
    const options = gatedWriteOptions({ writePasswordHash: HASH });
    const { result } = renderHook(() => useGatedWrite(h, options), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.press(1, 0, 1);
    });
    expect(puts).toEqual([1, 0]);
  });

  it('a cancelled press sends nothing', async () => {
    const { gate, runs } = passwordGate(false);
    const { h } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h, guarded), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.press(1, 0, 1);
    });
    expect(runs).toEqual([]);
  });

  it.each(['write', 'press'] as const)(
    "a page sender's channel is kept from its %s to the end of its run, or of a prompt with no answer",
    async (how) => {
      const { h } = handle('SIM:X');
      const options = { ...gatedWriteOptions({ writePasswordHash: HASH }), skipsWhileOff: true };
      for (const given of [true, false]) {
        const { gate, runs } = passwordGate(true);
        const kept: string[] = [];
        gate.keep = (pv) => {
          kept.push(pv);
          return () => void kept.pop();
        };
        let answer: (given: boolean) => void = () => {};
        gate.askPassword = () => new Promise((resolve) => (answer = resolve));
        const run = gate.run.bind(gate);
        const keptAtRun: string[][] = [];
        gate.run = (writes, runOptions) => {
          keptAtRun.push([...kept]);
          return run(writes, runOptions);
        };
        const { result, unmount } = renderHook(() => useGatedWrite(h, options), {
          wrapper: withGate(gate),
        });
        const written = how === 'write' ? result.current.write(1) : result.current.press(1, 0, 1);
        // Its own switch takes the sender off the screen while the prompt is open.
        unmount();
        expect(kept).toEqual(['SIM:X']);
        answer(given);
        await written;
        expect(runs).toHaveLength(given ? 1 : 0);
        expect(keptAtRun).toEqual(given ? [['SIM:X']] : []);
        expect(kept).toEqual([]);
      }
    }
  );

  it('is inert, saying why, where the password cannot be asked for or checked', () => {
    const { h } = handle('SIM:X');
    const alone = renderHook(() => useGatedWrite(h, guarded));
    expect(alone.result.current.disabled).toBe(true);
    expect(alone.result.current.reason).toBe(PASSWORD_NO_PROMPT);
    const { gate } = passwordGate(undefined);
    const noPrompt = renderHook(() => useGatedWrite(h, guarded), { wrapper: withGate(gate) });
    expect(noPrompt.result.current.reason).toBe(PASSWORD_NO_PROMPT);
    const unreadable = gatedWriteOptions({ writePasswordHash: 'x' });
    const asking = passwordGate(true).gate;
    const odd = renderHook(() => useGatedWrite(h, unreadable), { wrapper: withGate(asking) });
    expect(odd.result.current.disabled).toBe(true);
    expect(odd.result.current.reason).toBe(PASSWORD_UNREADABLE);
    const fine = renderHook(() => useGatedWrite(h, guarded), { wrapper: withGate(asking) });
    expect(fine.result.current.disabled).toBe(false);
    expect(fine.result.current.reason).toBeNull();
  });

  it('askPassword: null without a password, else the prompt alone, writing nothing', async () => {
    const { h, puts } = handle('SIM:X');
    const { gate, runs, asked } = passwordGate(true);
    const plain = renderHook(() => useGatedWrite(h), { wrapper: withGate(gate) });
    expect(plain.result.current.askPassword).toBeNull();
    const { result } = renderHook(() => useGatedWrite(h, guarded), { wrapper: withGate(gate) });
    let given: boolean | undefined;
    await act(async () => {
      given = await result.current.askPassword!();
    });
    expect(given).toBe(true);
    expect(asked).toHaveLength(1);
    expect(runs).toEqual([]);
    expect(puts).toEqual([]);
  });

  it('a bit write asks first; its word is computed when the gate sends it', async () => {
    const { gate, runs, asked } = passwordGate(true);
    const { h } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h, guarded), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.write({ index: 2, on: true });
    });
    expect(asked).toHaveLength(1);
    // The request names the bit, not a word: the gate computes the word at send.
    expect(runs[0]!.writes).toEqual([{ pv: 'SIM:X', bit: { index: 2, on: true } }]);
  });

  const ENUM = (...enumChoices: string[]) => ({ valueKind: 'enum', enumChoices });

  it('says what the channel was at the click, before the prompt', async () => {
    const { gate, runs } = passwordGate(true);
    let give: (given: boolean) => void = () => {};
    gate.askPassword = () => new Promise((resolve) => (give = resolve));
    const { h } = handle('SIM:X');
    const at = (more: object) => ({ ...h, connected: true, value: 0, ...more });
    const { result, rerender } = renderHook(({ on }) => useGatedWrite(on, guarded), {
      wrapper: withGate(gate),
      initialProps: { on: at(ENUM('A', 'B', 'C')) as WritableHandle },
    });
    const written = result.current.write('C');
    rerender({ on: at(ENUM('A', 'B')) });
    await act(async () => {
      give(true);
      await written;
    });
    const madeFor = { kind: 'enum', states: ['A', 'B', 'C'] };
    expect(runs[0]!.writes).toEqual([{ pv: 'SIM:X', value: 'C', madeFor }]);

    rerender({ on: at(ENUM('A', 'B', 'C')) });
    const pressed = result.current.press('C', 'A');
    rerender({ on: at(ENUM('A', 'B')) });
    await act(async () => {
      give(true);
      await pressed;
    });
    expect(runs[1]!.writes).toEqual([
      { pv: 'SIM:X', value: 'C', madeFor },
      { pv: 'SIM:X', value: 'A', madeFor, release: true },
    ]);
  });

  it.each([
    ['another kind', { valueKind: 'scalar' }, []],
    ['no such state', ENUM('A', 'B'), []],
    ['the same states', ENUM('A', 'B', 'C'), ['C']],
  ])('a local channel is judged after the prompt: %s', async (_what, later, puts) => {
    const { gate, refused } = passwordGate(true);
    let give: (given: boolean) => void = () => {};
    gate.askPassword = () => new Promise((resolve) => (give = resolve));
    const local = handle('loc://x');
    const at = (more: object) => ({ ...local.h, connected: true, value: 0, ...more });
    const { result, rerender } = renderHook(({ on }) => useGatedWrite(on, guarded), {
      wrapper: withGate(gate),
      initialProps: { on: at(ENUM('A', 'B', 'C')) as WritableHandle },
    });
    const written = result.current.write('C');
    rerender({ on: at(later) });
    await act(async () => {
      give(true);
      await written;
    });
    expect(local.puts).toEqual(puts);
    expect(refused).toHaveLength(puts.length === 0 ? 1 : 0);

    rerender({ on: at(ENUM('A', 'B', 'C')) });
    const pressed = result.current.press('C', 'A');
    rerender({ on: at(later) });
    await act(async () => {
      give(true);
      await pressed;
    });
    expect(local.puts).toEqual(puts.length === 0 ? [] : ['C', 'C', 'A']);
  });

  it.each([
    ['a value, the kind stated only since', {}, 'C', null],
    ['a release that is no state any more', ENUM('A', 'B', 'C'), 'A', 'C'],
  ])(
    'a local channel takes only its states after the prompt: %s',
    async (_, before, value, end) => {
      const { gate, refused } = passwordGate(true);
      let give: (given: boolean) => void = () => {};
      gate.askPassword = () => new Promise((resolve) => (give = resolve));
      const { h, puts } = handle('loc://x');
      const at = (more: object) => ({ ...h, connected: true, value: 0, ...more }) as WritableHandle;
      const { result, rerender } = renderHook(({ on }) => useGatedWrite(on, guarded), {
        wrapper: withGate(gate),
        initialProps: { on: at(before) },
      });
      const done = end === null ? result.current.write(value) : result.current.press(value, end);
      rerender({ on: at(ENUM('A', 'B')) });
      await act(async () => {
        give(true);
        await done;
      });
      expect(puts).toEqual([]);
      expect(refused).toEqual([
        'loc://x: The value to write is not a state of the channel; nothing written',
      ]);
    }
  );

  it('with no gate a press on one bit whose release would be no state writes nothing', async () => {
    const { h, puts } = handle('SIM:X');
    const on = { ...h, connected: true, value: 1, ...ENUM('A', 'B', 'C') };
    const { result } = renderHook(() => useGatedWrite(on));
    await act(async () => {
      // Bit 1 cleared is state 1; set again it would be 3.
      expect(await result.current.press({ index: 1, on: false }, { index: 1, on: true })).toBe(
        'skipped'
      );
    });
    expect(puts).toEqual([]);
  });
});
