// useGatedWrites: several channels as one act. The run is atomic (one
// run, one confirm; declined, refused, blocked, a disconnected channel, a
// channel served `writable: false`, a blank entry → none written),
// machine entries go first and local ones only once that run was sent, there is
// one password prompt per act, and the quiet option.
import type React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { WriteGate } from './WriteGate.js';
import {
  CHANNEL_NOT_CONNECTED_REASON,
  CHANNEL_NOT_NAMED_REASON,
  useGatedWrites,
} from './useGatedWrites.js';
import { NOT_WRITABLE_REASON } from './useGatedWrite.js';
import type { WritableHandle } from './useGatedWrite.js';
import type { GatedWritesOptions } from './useGatedWrites.js';
import type {
  WriteGateService,
  WriteOutcome,
  WriteOutcomeKind,
  WriteRequest,
  WriteRunOptions,
  WriteRunResult,
} from './types.js';
import type { WritePasswordHash } from './writePassword.js';

afterEach(cleanup);

function outcome(kind: WriteOutcomeKind, coalesced = false): WriteOutcome {
  const row =
    kind === 'confirmed' || kind === 'mismatch' || kind === 'unconfirmed' ? kind : 'client-unknown';
  return { outcome: kind, row, code: null, status: null, detail: kind, coalesced };
}

/** Everything that happened, in order: runs, puts, prompts. */
type Event =
  | { kind: 'run'; writes: WriteRequest[]; options?: WriteRunOptions }
  | { kind: 'put'; pv: string; value: unknown }
  | { kind: 'ask' }
  | { kind: 'refused'; text: string };

/**
 * A gate recording each run; `answer` decides each run's result: a function
 * of the writes, 'declined', or every write answered with one outcome kind.
 */
function fakeGate(
  log: Event[],
  answer: WriteOutcomeKind | 'declined' | ((writes: WriteRequest[]) => WriteRunResult),
  init: { confirm?: boolean; password?: boolean[] } = {}
) {
  const answers = [...(init.password ?? [])];
  const gate: WriteGateService = {
    confirmWrites: () => init.confirm === true,
    run: async (writes, options) => {
      log.push(
        options === undefined
          ? { kind: 'run', writes: [...writes] }
          : { kind: 'run', writes: [...writes], options }
      );
      if (answer === 'declined') return 'declined';
      if (typeof answer === 'function') return answer([...writes]);
      return writes.map(() => outcome(answer));
    },
    refused: (text) => void log.push({ kind: 'refused', text }),
  };
  if (init.password !== undefined) {
    gate.askPassword = async () => {
      log.push({ kind: 'ask' });
      return answers.shift() ?? false;
    };
  }
  return gate;
}

function handle(
  log: Event[],
  address: string,
  extra: Partial<Pick<WritableHandle, 'connected' | 'writable'>> = {}
): WritableHandle {
  return {
    address,
    connected: true,
    ...extra,
    put: (value) => void log.push({ kind: 'put', pv: address, value }),
  };
}

const MACHINE = ['CAM:X', 'CAM:Y', 'CAM:W', 'CAM:H'];
const LOCAL = ['loc://FIGX', 'loc://FIGY', 'loc://FIGW', 'loc://FIGH'];
const VALUES = [10.5, 20.25, 30, 40];

function machineHandles(log: Event[]): WritableHandle[] {
  return MACHINE.map((pv) => handle(log, pv));
}

function render(
  gate: WriteGateService | null,
  handles: WritableHandle[],
  options?: GatedWritesOptions
) {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <WriteGate.Provider value={gate}>{children}</WriteGate.Provider>
  );
  return renderHook(
    ({ hs, opts }: { hs: WritableHandle[]; opts?: GatedWritesOptions }) => useGatedWrites(hs, opts),
    { wrapper, initialProps: { hs: handles, opts: options } }
  );
}

const kinds = (log: Event[]) => log.map((e) => e.kind);
const runs = (log: Event[]) => log.filter((e) => e.kind === 'run');
const puts = (log: Event[]) => log.filter((e) => e.kind === 'put');

const HASH: WritePasswordHash = { algorithm: 'sha256', salt: 's', digest: 'd' };

describe('useGatedWrites — run atomicity', () => {
  it('four machine channels are one run, one confirm', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, 'confirmed');
    const { result } = render(gate, machineHandles(log), { confirm: true });
    let r: unknown;
    await act(async () => {
      r = await result.current.write(VALUES);
    });
    expect(runs(log)).toEqual([
      {
        kind: 'run',
        writes: MACHINE.map((pv, i) => ({ pv, value: VALUES[i] })),
        options: { confirm: true },
      },
    ]);
    expect(r).toHaveLength(4);
    expect(result.current.resetKey).toBe(0);
  });

  it('a declined run writes none of the channels and steps the reset key', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, 'declined');
    const hs = [
      handle(log, 'CAM:X'),
      handle(log, 'CAM:Y'),
      handle(log, LOCAL[0]),
      handle(log, LOCAL[1]),
    ];
    const { result } = render(gate, hs);
    let r: unknown;
    await act(async () => {
      r = await result.current.write(VALUES);
    });
    expect(r).toBe('declined');
    expect(kinds(log)).toEqual(['run']);
    expect(puts(log)).toEqual([]);
    expect(result.current.resetKey).toBe(1);
  });

  it('a refused run writes none of the local channels', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, () => [outcome('refused')]);
    const hs = [
      handle(log, 'CAM:X'),
      handle(log, 'CAM:Y'),
      handle(log, LOCAL[0]),
      handle(log, LOCAL[1]),
    ];
    const { result } = render(gate, hs);
    await act(async () => {
      await result.current.write(VALUES);
    });
    expect(puts(log)).toEqual([]);
    expect(result.current.resetKey).toBe(1);
  });

  it('a run stopped part-way writes none of the local channels', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, () => [outcome('confirmed'), outcome('unknown')]);
    const hs = [
      handle(log, 'CAM:X'),
      handle(log, 'CAM:Y'),
      handle(log, LOCAL[0]),
      handle(log, LOCAL[1]),
    ];
    const { result } = render(gate, hs);
    await act(async () => {
      await result.current.write(VALUES);
    });
    expect(puts(log)).toEqual([]);
  });

  it('a blocked node writes nothing, asks nothing and says why', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, 'confirmed', { password: [true] });
    const hs = [handle(log, 'CAM:X'), handle(log, LOCAL[1])];
    const { result } = render(gate, hs, { blocked: 'Read-only on this screen', password: HASH });
    expect(result.current.disabled).toBe(true);
    expect(result.current.reason).toBe('Read-only on this screen');
    expect(result.current.willAsk()).toBe(false);
    await act(async () => {
      await result.current.write([1, 2]);
    });
    expect(log).toEqual([{ kind: 'refused', text: 'Read-only on this screen' }]);
    expect(result.current.resetKey).toBe(1);
  });

  it('one disconnected channel makes the act inert: nothing written', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, 'confirmed');
    const hs = machineHandles(log);
    hs[2] = handle(log, 'CAM:W', { connected: false });
    const { result } = render(gate, hs);
    expect(result.current.disabled).toBe(true);
    expect(result.current.reason).toBe(CHANNEL_NOT_CONNECTED_REASON);
    let r: unknown;
    await act(async () => {
      r = await result.current.write(VALUES);
    });
    expect(r).toBe('skipped');
    expect(log).toEqual([]);
  });

  it('one channel served writable: false makes the act inert: nothing written', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, 'confirmed', { confirm: true });
    const hs = [
      handle(log, LOCAL[0]),
      handle(log, 'CAM:Y', { writable: false }),
      handle(log, LOCAL[2]),
    ];
    const { result } = render(gate, hs);
    expect(result.current.disabled).toBe(true);
    expect(result.current.reason).toBe(NOT_WRITABLE_REASON);
    expect(result.current.willAsk()).toBe(false);
    let r: unknown;
    await act(async () => {
      r = await result.current.write([1, 2, 3]);
    });
    expect(r).toBe('skipped');
    expect(log).toEqual([]);
  });

  it('a blank entry makes the act inert: nothing written', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, 'confirmed');
    const hs = machineHandles(log);
    hs[3] = handle(log, '');
    const { result } = render(gate, hs);
    expect(result.current.disabled).toBe(true);
    expect(result.current.reason).toBe(CHANNEL_NOT_NAMED_REASON);
    await act(async () => {
      await result.current.write(VALUES);
    });
    expect(log).toEqual([]);
  });

  it('values that do not match the channels one for one write nothing', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, 'confirmed');
    const { result } = render(gate, machineHandles(log));
    for (const values of [
      [1, 2],
      [1, 2, 3, 4, 5],
      [1, 2, Number.NaN, 4],
    ]) {
      let r: unknown;
      await act(async () => {
        r = await result.current.write(values);
      });
      expect(r).toBe('skipped');
    }
    expect(log).toEqual([]);
  });

  it('a channel served writable: false during the password prompt: nothing written', async () => {
    const log: Event[] = [];
    let answer: (given: boolean) => void = () => {};
    const gate = fakeGate(log, 'confirmed', { password: [] });
    gate.askPassword = () =>
      new Promise<boolean>((resolve) => {
        log.push({ kind: 'ask' });
        answer = resolve;
      });
    const hs = [handle(log, 'CAM:X'), handle(log, LOCAL[1])];
    const { result, rerender } = render(gate, hs, { password: HASH });
    let pending: Promise<unknown> = Promise.resolve();
    act(() => {
      pending = result.current.write([1, 2]);
    });
    rerender({
      hs: [hs[0]!, handle(log, LOCAL[1], { writable: false })],
      opts: { password: HASH },
    });
    await act(async () => {
      answer(true);
      expect(await pending).toBe('skipped');
    });
    expect(kinds(log)).toEqual(['ask']);
  });
});

describe('useGatedWrites — machine and local entries', () => {
  it('the machine run goes first; the local channels are put only after it was sent', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, 'mismatch');
    const hs = [
      handle(log, 'CAM:X'),
      handle(log, LOCAL[1]),
      handle(log, 'CAM:W'),
      handle(log, LOCAL[3]),
    ];
    const { result } = render(gate, hs);
    let r: unknown;
    await act(async () => {
      r = await result.current.write(VALUES);
    });
    expect(log).toEqual([
      {
        kind: 'run',
        writes: [
          { pv: 'CAM:X', value: 10.5 },
          { pv: 'CAM:W', value: 30 },
        ],
      },
      { kind: 'put', pv: LOCAL[1], value: 20.25 },
      { kind: 'put', pv: LOCAL[3], value: 40 },
    ]);
    expect(r).toHaveLength(2);
  });

  it('the local channels wait for the machine run to resolve', async () => {
    const log: Event[] = [];
    let resolveRun: (r: WriteRunResult) => void = () => {};
    const gate = fakeGate(log, 'confirmed');
    gate.run = (writes) =>
      new Promise((resolve) => {
        log.push({ kind: 'run', writes: [...writes] });
        resolveRun = resolve;
      });
    const hs = [handle(log, 'CAM:X'), handle(log, LOCAL[1])];
    const { result } = render(gate, hs);
    let pending: Promise<unknown> = Promise.resolve();
    await act(async () => {
      pending = result.current.write([1, 2]);
    });
    expect(kinds(log)).toEqual(['run']);
    await act(async () => {
      resolveRun([outcome('confirmed')]);
      await pending;
    });
    expect(kinds(log)).toEqual(['run', 'put']);
  });

  it('a coalesced machine run puts no local channel', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, () => [outcome('confirmed', true)]);
    const hs = [handle(log, 'CAM:X'), handle(log, LOCAL[1])];
    const { result } = render(gate, hs);
    await act(async () => {
      await result.current.write([1, 2]);
    });
    expect(puts(log)).toEqual([]);
  });

  it('an all-local list (tests.ui FIGX..FIGH) puts directly, no gate run', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, 'confirmed', { confirm: true });
    const { result } = render(
      gate,
      LOCAL.map((pv) => handle(log, pv))
    );
    expect(result.current.disabled).toBe(false);
    expect(result.current.willAsk()).toBe(false);
    let r: unknown;
    await act(async () => {
      r = await result.current.write(VALUES);
    });
    expect(r).toBe('passthrough');
    expect(log).toEqual(LOCAL.map((pv, i) => ({ kind: 'put', pv, value: VALUES[i] })));
  });

  it('an all-local list puts after the password, and nothing when it is refused', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, 'confirmed', { password: [false, true] });
    const { result } = render(
      gate,
      LOCAL.map((pv) => handle(log, pv)),
      { password: HASH }
    );
    await act(async () => {
      expect(await result.current.write(VALUES)).toBe('declined');
    });
    expect(kinds(log)).toEqual(['ask']);
    expect(result.current.resetKey).toBe(1);
    await act(async () => {
      await result.current.write(VALUES);
    });
    expect(kinds(log)).toEqual(['ask', 'ask', 'put', 'put', 'put', 'put']);
  });

  it('an all-local list with one channel not connected writes nothing', async () => {
    const log: Event[] = [];
    const hs = LOCAL.map((pv) => handle(log, pv));
    hs[0] = handle(log, LOCAL[0], { connected: false });
    const { result } = render(fakeGate(log, 'confirmed'), hs);
    expect(result.current.reason).toBe(CHANNEL_NOT_CONNECTED_REASON);
    await act(async () => {
      await result.current.write(VALUES);
    });
    expect(log).toEqual([]);
  });

  it('with no gate provided every channel is put through its handle', async () => {
    const log: Event[] = [];
    const { result } = render(null, machineHandles(log));
    let r: unknown;
    await act(async () => {
      r = await result.current.write(VALUES);
    });
    expect(r).toBe('passthrough');
    expect(log).toEqual(MACHINE.map((pv, i) => ({ kind: 'put', pv, value: VALUES[i] })));
  });
});

describe('useGatedWrites — password', () => {
  it('one prompt covers every channel of exactly this act; the next act asks again', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, 'confirmed', { password: [true, true] });
    const hs = [
      handle(log, 'CAM:X'),
      handle(log, 'CAM:Y'),
      handle(log, LOCAL[2]),
      handle(log, LOCAL[3]),
    ];
    const { result } = render(gate, hs, { password: HASH });
    expect(result.current.willAsk()).toBe(true);
    await act(async () => {
      await result.current.write(VALUES);
    });
    expect(kinds(log)).toEqual(['ask', 'run', 'put', 'put']);
    expect(result.current.willAsk()).toBe(true);
    await act(async () => {
      await result.current.write(VALUES);
    });
    expect(kinds(log)).toEqual(['ask', 'run', 'put', 'put', 'ask', 'run', 'put', 'put']);
  });

  it('a grant askPassword was given covers exactly the next act', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, 'confirmed', { password: [true, false] });
    const { result } = render(gate, machineHandles(log), { password: HASH });
    await act(async () => {
      expect(await result.current.askPassword!()).toBe(true);
    });
    expect(result.current.willAsk()).toBe(false);
    await act(async () => {
      await result.current.write(VALUES);
    });
    expect(kinds(log)).toEqual(['ask', 'run']);
    expect(result.current.willAsk()).toBe(true);
    await act(async () => {
      expect(await result.current.write(VALUES)).toBe('declined');
    });
    expect(kinds(log)).toEqual(['ask', 'run', 'ask']);
  });
});

describe('useGatedWrites — willAsk and quiet runs', () => {
  it('willAsk: the gate not asking, then asking', () => {
    const log: Event[] = [];
    let confirm = false;
    const gate = fakeGate(log, 'confirmed');
    gate.confirmWrites = () => confirm;
    const { result } = render(gate, machineHandles(log));
    expect(result.current.willAsk()).toBe(false);
    confirm = true;
    expect(result.current.willAsk()).toBe(true);
  });

  it('a quiet act carries the run option quiet', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, 'confirmed');
    const { result } = render(gate, machineHandles(log));
    await act(async () => {
      await result.current.write(VALUES, { quiet: true });
    });
    expect(runs(log)).toEqual([
      {
        kind: 'run',
        writes: MACHINE.map((pv, i) => ({ pv, value: VALUES[i] })),
        options: { quiet: true },
      },
    ]);
  });

  it('a coalesced quiet run does not step the reset key; a coalesced loud one does', async () => {
    const log: Event[] = [];
    // The SDK resolves a replaced write with the newer write's outcome, marked
    // coalesced: here the newer value was refused, which its own run reports.
    const gate = fakeGate(log, () => [outcome('confirmed'), outcome('refused', true)]);
    const { result } = render(gate, machineHandles(log));
    await act(async () => {
      await result.current.write(VALUES, { quiet: true });
    });
    expect(result.current.resetKey).toBe(0);
    await act(async () => {
      await result.current.write(VALUES);
    });
    expect(result.current.resetKey).toBe(1);
  });

  it('a quiet run that failed steps the reset key', async () => {
    const log: Event[] = [];
    const gate = fakeGate(log, () => [outcome('refused')]);
    const { result } = render(gate, machineHandles(log));
    await act(async () => {
      await result.current.write(VALUES, { quiet: true });
    });
    expect(result.current.resetKey).toBe(1);
  });
});
