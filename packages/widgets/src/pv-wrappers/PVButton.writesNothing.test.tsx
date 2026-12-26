// A pv-button whose press writes nothing, by its own values read on its
// channel's kind (message text on a numeric channel, ND-5; no message
// and no release value), tells its host it disables itself and
// why. The host makes it inert with that reason and frames a caQtDM button
// read-only (ND-105: "as on any control that writes nothing"), one rule for
// every control; the widget draws no cue of its own. caQtDM writes such a
// button's integer reading (camessagebutton.cpp, ND-5) or nothing.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';

interface Channel {
  connected: boolean;
  value: unknown;
  valueKind?: string;
}
let pvState: Record<string, Channel> = {};

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => {
    const c = address ? pvState[address] : undefined;
    return {
      address: address ?? '',
      connected: c?.connected ?? false,
      value: c?.value,
      valueKind: c?.valueKind,
      displayValue: String(c?.value ?? ''),
      severity: 0,
      precision: 0,
      put: () => {
        throw new Error('a write must go through the gate');
      },
    };
  },
}));

const { CarbonPVButton, DRIVES_NOTHING, PRESS_WRITES_NOTHING } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { SelfDisabledContext, WRITES_INERT_PROP } = await import('../writeGate/inert.js');

let runs: WriteRequest[][] = [];
const gate: WriteGateService = {
  confirmWrites: () => false,
  run: async (writes) => {
    runs.push([...writes]);
    return writes.map(() => ({
      outcome: 'confirmed' as const,
      row: 'confirmed' as const,
      code: null,
      status: null,
      detail: '',
      coalesced: false,
    }));
  },
};

afterEach(cleanup);
beforeEach(() => {
  pvState = { M: { connected: true, value: 0, valueKind: 'scalar' } };
  runs = [];
});

const base = {
  id: 'w-1',
  layout: { x: 0, y: 0, width: 60, height: 24 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;
const Btn = CarbonPVButton as React.FC<WidgetRendererProps>;

/**
 * The button, and what it tells its host about disabling itself: off while
 * any of its reports is, with the first reason one gives (as the host reads
 * them).
 */
function show(props: Record<string, unknown>) {
  const reported: { off: boolean | null; reason: string | null } = { off: null, reason: null };
  const all = new Map<string, string | null>();
  const report = (key: string, off: boolean, reason: string | null) => {
    if (off) all.set(key, reason);
    else all.delete(key);
    const reasons = [...all.values()];
    reported.off = all.size > 0;
    reported.reason = reasons.find((r) => r !== null) ?? null;
  };
  render(
    <SelfDisabledContext.Provider value={report}>
      <WriteGate.Provider value={gate}>
        <Btn {...base} props={props} />
      </WriteGate.Provider>
    </SelfDisabledContext.Provider>
  );
  return { btn: screen.getByRole('button'), reported };
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

describe('a pv-button whose press writes nothing', () => {
  it('message text on a numeric channel (ND-5): disables itself, with the reason, and writes nothing', async () => {
    const { btn, reported } = show({ controlPV: 'M', label: 'Clear', pressValue: 'CLEAR' });
    expect(reported).toEqual({ off: true, reason: PRESS_WRITES_NOTHING });
    // The host, not the widget, makes it inert.
    expect(btn.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(btn, { detail: 1 });
    await flush();
    expect(runs).toEqual([]);
  });

  it('no message and no release value (writesOnPress false): the same', () => {
    const { reported } = show({ controlPV: 'M', label: 'none', writesOnPress: false });
    expect(reported).toEqual({ off: true, reason: PRESS_WRITES_NOTHING });
  });

  it('with the reason its host hands back: inert with it, as a disabled one is', () => {
    const { btn } = show({
      controlPV: 'M',
      label: 'Clear',
      pressValue: 'CLEAR',
      [WRITES_INERT_PROP]: PRESS_WRITES_NOTHING,
    });
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    expect(btn.getAttribute('title')).toBe(PRESS_WRITES_NOTHING);
  });

  it('a press value its channel takes: live, a click writes', async () => {
    const { btn, reported } = show({ controlPV: 'M', label: 'Set', pressValue: '1' });
    expect(btn.getAttribute('aria-disabled')).toBeNull();
    expect(reported).toEqual({ off: false, reason: null });
    fireEvent.click(btn, { detail: 1 });
    await flush();
    expect(runs).toHaveLength(1);
  });

  it('a release value alone: live (it writes at the release)', () => {
    const { btn, reported } = show({
      controlPV: 'M',
      label: 'Rel',
      writesOnPress: false,
      releaseValue: '0',
    });
    expect(btn.getAttribute('aria-disabled')).toBeNull();
    expect(reported.off).toBe(false);
  });

  it('a toggle: live (it writes 0 or 1)', () => {
    const { reported } = show({
      controlPV: 'M',
      label: 'T',
      buttonType: 'toggle',
      pressValue: 'X',
    });
    expect(reported.off).toBe(false);
  });

  it('with no channel and no page to switch (wmsignal w-007): disables itself, as it drives nothing', () => {
    const { reported } = show({ label: 'Standard', writesOnPress: false });
    expect(reported).toEqual({ off: true, reason: DRIVES_NOTHING });
  });

  it('a page sender: not reported, as its press still switches its page', () => {
    const { reported } = show({
      controlPV: 'M',
      label: 'Page 0',
      pressValue: 'CLEAR',
      selectsPage: { target: 'w-5', page: 0 },
    });
    expect(reported.off).toBe(false);
  });

  it('a channel not connected yet: off, whatever its press would write', () => {
    pvState = {};
    const { reported } = show({ controlPV: 'M', label: 'Clear', pressValue: 'CLEAR' });
    expect(reported.off).toBe(true);
  });
});
