// useGatedWrite with a node's `writesBlockedReason`: the sentence comes first
// in disabled/reason, and write/press/askPassword refuse with it before any
// password prompt or gate lookup, on any channel (loc:// included).
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { WriteGate } from './WriteGate.js';
import { gatedWriteOptions, useGatedWrite, writesBlockedReason } from './useGatedWrite.js';
import type { WritableHandle } from './useGatedWrite.js';
import type { WriteGateService, WriteRequest, WriteValue, WritesState } from './types.js';

afterEach(cleanup);

const REASON = 'This control sits on a page caQtDM hides; its write is refused.';
const HASH = {
  algorithm: 'sha-256',
  salt: '012bc6799943663ba590f80a501991b8',
  digest: '83dec332b79b0643a902f6720757b62eea0482a9ea87a5453bb4b5389c52e0f3',
};

function recordingGate(writes?: WritesState) {
  const runs: WriteRequest[][] = [];
  const refused: string[] = [];
  const asked: unknown[] = [];
  const gate: WriteGateService = {
    confirmWrites: () => false,
    run: async (w) => {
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
    refused: (text) => void refused.push(text),
    askPassword: async (request) => {
      asked.push(request);
      return true;
    },
  };
  if (writes !== undefined) gate.writes = () => writes;
  return { gate, runs, refused, asked };
}

function handle(address: string) {
  const puts: WriteValue[] = [];
  const h: WritableHandle = { address, put: (v) => void puts.push(v) };
  return { h, puts };
}

const withGate =
  (gate: WriteGateService | null) =>
  ({ children }: { children: ReactNode }) =>
    createElement(WriteGate.Provider, { value: gate }, children);

describe('writesBlockedReason in the gated-write options', () => {
  it('reads a non-empty sentence from the node props', () => {
    expect(writesBlockedReason({ writesBlockedReason: REASON })).toBe(REASON);
    expect(writesBlockedReason({ writesBlockedReason: '  ' })).toBeNull();
    expect(writesBlockedReason({ writesBlockedReason: 3 })).toBeNull();
    expect(writesBlockedReason({})).toBeNull();
    expect(gatedWriteOptions({ writesBlockedReason: REASON }).blocked).toBe(REASON);
    expect(gatedWriteOptions({}).blocked).toBeUndefined();
  });
});

describe('useGatedWrite with writesBlockedReason', () => {
  it('comes first in disabled/reason, ahead of writes-off and an unavailable password', () => {
    const { gate } = recordingGate({ disabled: true, reason: 'Writes are off' });
    delete gate.askPassword;
    const { h } = handle('SIM:X');
    const options = gatedWriteOptions({ writesBlockedReason: REASON, writePasswordHash: HASH });
    const { result } = renderHook(() => useGatedWrite(h, options), { wrapper: withGate(gate) });
    expect(result.current.disabled).toBe(true);
    expect(result.current.reason).toBe(REASON);
  });

  it('is disabled with the reason on a loc:// channel and with no gate', () => {
    const { h } = handle('loc://x');
    const options = gatedWriteOptions({ writesBlockedReason: REASON });
    const local = renderHook(() => useGatedWrite(h, options), {
      wrapper: withGate(recordingGate().gate),
    });
    expect(local.result.current).toMatchObject({ disabled: true, reason: REASON });
    const none = renderHook(() => useGatedWrite(handle('SIM:X').h, options), {
      wrapper: withGate(null),
    });
    expect(none.result.current).toMatchObject({ disabled: true, reason: REASON });
  });

  it('a direct write() is refused with the reason, with no password prompt and no run', async () => {
    const { gate, runs, refused, asked } = recordingGate();
    const { h, puts } = handle('SIM:X');
    const options = gatedWriteOptions({ writesBlockedReason: REASON, writePasswordHash: HASH });
    const { result } = renderHook(() => useGatedWrite(h, options), { wrapper: withGate(gate) });
    let r: unknown;
    await act(async () => {
      r = await result.current.write(1);
    });
    expect(r).toEqual([]);
    expect(refused).toEqual([REASON]);
    expect(asked).toEqual([]);
    expect(runs).toEqual([]);
    expect(puts).toEqual([]);
    expect(result.current.resetKey).toBe(1);
  });

  it('refuses a write on a loc:// channel: nothing goes through the handle', async () => {
    const { gate, refused } = recordingGate();
    const { h, puts } = handle('loc://x');
    const options = gatedWriteOptions({ writesBlockedReason: REASON });
    const { result } = renderHook(() => useGatedWrite(h, options), { wrapper: withGate(gate) });
    await act(async () => {
      await result.current.write(1);
    });
    expect(puts).toEqual([]);
    expect(refused).toEqual([REASON]);
  });

  it('refuses a press, and says it on the console with no gate', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { h, puts } = handle('loc://x');
    const options = gatedWriteOptions({ writesBlockedReason: REASON });
    const { result } = renderHook(() => useGatedWrite(h, options), { wrapper: withGate(null) });
    await act(async () => {
      await result.current.press(1, 0, 1);
    });
    expect(puts).toEqual([]);
    expect(warn).toHaveBeenCalledWith(`[canopy] ${REASON}`);
    warn.mockRestore();
  });

  it('askPassword answers false before any prompt, so nothing is staged', async () => {
    const { gate, asked, refused } = recordingGate();
    const { h } = handle('SIM:X');
    const options = gatedWriteOptions({ writesBlockedReason: REASON });
    const { result } = renderHook(() => useGatedWrite(h, options), { wrapper: withGate(gate) });
    expect(result.current.askPassword).not.toBeNull();
    let given: unknown;
    await act(async () => {
      given = await result.current.askPassword!();
    });
    expect(given).toBe(false);
    expect(asked).toEqual([]);
    expect(refused).toEqual([REASON]);
  });

  it('without the reason, nothing changes', () => {
    const { h } = handle('SIM:X');
    const { result } = renderHook(() => useGatedWrite(h, gatedWriteOptions({})), {
      wrapper: withGate(recordingGate().gate),
    });
    expect(result.current).toMatchObject({ disabled: false, reason: null, askPassword: null });
  });
});
