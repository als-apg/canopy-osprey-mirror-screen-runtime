// useGatedWrite.willAsk / controlLimits: whether a write through the
// handle would open a dialog (the gate's confirmation, the handle's own
// `confirm`, a write password not yet granted), and the control limits the
// gate states for the handle's channel.
import type React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { WriteGate } from './WriteGate.js';
import { gatedWriteOptions, useGatedWrite } from './useGatedWrite.js';
import type { GatedWriteOptions, WritableHandle } from './useGatedWrite.js';
import type { WriteGateService, WriteValue } from './types.js';

afterEach(cleanup);

const HASH = {
  algorithm: 'sha-256',
  salt: '012bc6799943663ba590f80a501991b8',
  digest: '83dec332b79b0643a902f6720757b62eea0482a9ea87a5453bb4b5389c52e0f3',
};
const WITH_PASSWORD = gatedWriteOptions({ writePasswordHash: HASH });

/**
 * A gate confirming every write; `confirm` is its `confirmWrites()`, `answer`
 * what its password prompt answers (`'no prompt'`: it has none).
 */
function fakeGate(confirm = false, answer: boolean | 'no prompt' = true) {
  let asking = confirm;
  const asked: unknown[] = [];
  const gate: WriteGateService = {
    confirmWrites: () => asking,
    run: async (writes) =>
      writes.map(() => ({
        outcome: 'confirmed' as const,
        row: 'confirmed' as const,
        code: null,
        status: null,
        detail: 'ok',
        coalesced: false,
      })),
  };
  if (answer !== 'no prompt') {
    gate.askPassword = async (request) => {
      asked.push(request);
      return answer;
    };
  }
  return {
    gate,
    asked,
    setConfirm: (on: boolean) => {
      asking = on;
    },
  };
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

function hook(address: string, gate: WriteGateService | null, options?: GatedWriteOptions) {
  const { h, puts } = handle(address);
  const rendered = renderHook(() => useGatedWrite(h, options), { wrapper: withGate(gate) });
  return { ...rendered, puts };
}

describe('useGatedWrite.willAsk', () => {
  it('is true under a gate whose confirmWrites() is true, read at each call', () => {
    const { gate, setConfirm } = fakeGate(true);
    const { result } = hook('SIM:X', gate);
    expect(result.current.willAsk()).toBe(true);
    setConfirm(false);
    expect(result.current.willAsk()).toBe(false);
  });

  it('is true under the handle confirm option', () => {
    const { gate } = fakeGate(false);
    const { result } = hook('SIM:X', gate, { confirm: true });
    expect(result.current.willAsk()).toBe(true);
  });

  it('is false on a machine channel with nothing asking', () => {
    const { gate } = fakeGate(false);
    expect(hook('SIM:X', gate).result.current.willAsk()).toBe(false);
    expect(hook('SIM:X', null).result.current.willAsk()).toBe(false);
  });

  it('is true under an ungranted write password, on a machine channel and on loc://', () => {
    const { gate } = fakeGate(false);
    expect(hook('SIM:X', gate, WITH_PASSWORD).result.current.willAsk()).toBe(true);
    expect(hook('loc://x', gate, WITH_PASSWORD).result.current.willAsk()).toBe(true);
  });

  it('a loc:// handle without a password never asks, whatever the gate or the confirm option', () => {
    const { gate } = fakeGate(true);
    expect(hook('loc://x', gate).result.current.willAsk()).toBe(false);
    expect(hook('loc://x', gate, { confirm: true }).result.current.willAsk()).toBe(false);
    expect(hook('formula://x', gate, { confirm: true }).result.current.willAsk()).toBe(false);
  });

  it('is false after the password is granted, and the write that follows asks nothing', async () => {
    const { gate, asked } = fakeGate(false);
    const { result, puts } = hook('loc://x', gate, WITH_PASSWORD);
    let given: boolean | undefined;
    await act(async () => {
      given = await result.current.askPassword!();
    });
    expect(given).toBe(true);
    expect(result.current.willAsk()).toBe(false);
    await act(async () => {
      await result.current.write(3);
    });
    expect(asked).toHaveLength(1);
    expect(puts).toEqual([3]);
    // The grant held for that one write: the next asks again.
    expect(result.current.willAsk()).toBe(true);
  });

  it('a granted password still asks where the gate confirms', async () => {
    const { gate } = fakeGate(true);
    const { result } = hook('SIM:X', gate, WITH_PASSWORD);
    await act(async () => {
      await result.current.askPassword!();
    });
    expect(result.current.willAsk()).toBe(true);
  });

  it('a cancelled prompt grants nothing', async () => {
    const { gate } = fakeGate(false, false);
    const { result } = hook('SIM:X', gate, WITH_PASSWORD);
    await act(async () => {
      await result.current.askPassword!();
    });
    expect(result.current.willAsk()).toBe(true);
  });

  it('is false where no prompt opens: a password that cannot be asked for, or a blocked node', () => {
    const { gate: noPrompt } = fakeGate(false, 'no prompt');
    expect(hook('SIM:X', noPrompt, WITH_PASSWORD).result.current.willAsk()).toBe(false);
    const { gate } = fakeGate(true);
    const blocked = gatedWriteOptions({ writesBlockedReason: 'Not here.', confirmWrites: true });
    expect(hook('SIM:X', gate, blocked).result.current.willAsk()).toBe(false);
  });
});

describe('useGatedWrite.controlLimits', () => {
  it("returns the gate's limits for the handle's channel", () => {
    const { gate } = fakeGate(false);
    const seen: string[] = [];
    gate.controlLimits = (pv) => {
      seen.push(pv);
      return { low: -5, high: 10 };
    };
    const { result } = hook('SIM:X', gate);
    expect(result.current.controlLimits()).toEqual({ low: -5, high: 10 });
    expect(seen).toEqual(['SIM:X']);
  });

  it('is null for a gate without the member, one stating none, no gate, or a local channel', () => {
    const { gate: without } = fakeGate(false);
    expect(hook('SIM:X', without).result.current.controlLimits()).toBeNull();
    const { gate: none } = fakeGate(false);
    none.controlLimits = () => null;
    expect(hook('SIM:X', none).result.current.controlLimits()).toBeNull();
    expect(hook('SIM:X', null).result.current.controlLimits()).toBeNull();
    const { gate: stating } = fakeGate(false);
    stating.controlLimits = () => ({ low: 0, high: 1 });
    expect(hook('loc://x', stating).result.current.controlLimits()).toBeNull();
  });
});
