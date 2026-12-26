// The spinner: the value in its format and precision, step buttons and arrow
// keys writing value ± increment within the limits, Enter writing a typed
// number, all through the gate; inert while disabled.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService } from '../writeGate/types.js';

let pvState: {
  value: number;
  lowerLimit: number;
  upperLimit: number;
  precision: number;
  connected?: boolean;
} = { value: 5, lowerLimit: 0, upperLimit: 0, precision: 1 };

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: !!address && pvState.connected !== false,
    value: pvState.value,
    valueKind: 'scalar',
    displayValue: String(pvState.value),
    units: '',
    precision: pvState.precision,
    lowerLimit: pvState.lowerLimit,
    upperLimit: pvState.upperLimit,
    severity: 0,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

const { CarbonPVSpinbox } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const Spin = CarbonPVSpinbox as React.FC<WidgetRendererProps>;

let runs: { value: unknown; confirm?: boolean }[] = [];
const gate: WriteGateService = {
  confirmWrites: () => false,
  run: async (writes, options) => {
    for (const w of writes) runs.push({ value: w.value, confirm: options?.confirm });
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
  pvState = { value: 5, lowerLimit: 0, upperLimit: 0, precision: 1 };
  runs = [];
});

const base = {
  id: 's',
  layout: { x: 0, y: 0, width: 120, height: 28 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function show(props: Record<string, unknown>) {
  render(
    <WriteGate.Provider value={gate}>
      <Spin {...base} props={{ pvName: 'DEV:SP', ...props }} />
    </WriteGate.Provider>
  );
  return screen.getByRole('textbox') as HTMLInputElement;
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

describe('PVSpinbox', () => {
  it('shows the value at the PV precision, or in its format', () => {
    expect(show({}).value).toBe('5.0');
    cleanup();
    expect(show({ format: 'exponential', precision: 2, precisionFromPV: false }).value).toBe(
      '5.00E0'
    );
  });

  it('steps by the increment with the buttons and the arrow keys', async () => {
    const input = show({ increment: 0.5 });
    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    await flush();
    expect(runs.map((r) => r.value)).toEqual([5.5, 4.5]);
  });

  it('keeps a step within the widget limits, or the channel limits when it states them', async () => {
    show({ increment: 10, minValue: 0, maxValue: 8, limitsFromPV: false });
    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    cleanup();
    pvState = { ...pvState, lowerLimit: 0, upperLimit: 6 };
    show({ increment: 10, minValue: 0, maxValue: 8 });
    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    await flush();
    expect(runs.map((r) => r.value)).toEqual([8, 6]);
  });

  it('writes a typed number on Enter, and refuses text', async () => {
    const input = show({});
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(input, { target: { value: '7.25' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await flush();
    expect(runs.map((r) => r.value)).toEqual([7.25]);
  });

  it('asks for confirmation when the node does', async () => {
    show({ confirmWrites: true });
    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    await flush();
    expect(runs).toEqual([{ value: 6, confirm: true }]);
  });

  it('writes nothing while disabled', async () => {
    const input = show({ enabled: false });
    expect(input.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    await flush();
    expect(runs).toEqual([]);
  });

  it.each([Number.NaN, Infinity, -Infinity])('steps nothing from a value of %s', async (value) => {
    pvState = { value, lowerLimit: 0, upperLimit: 10, precision: 1 };
    const input = show({ limitsFromPV: true });
    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    fireEvent.click(screen.getByRole('button', { name: 'Decrease' }));
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    await flush();
    expect(runs).toEqual([]);
  });

  it('writes nothing while disconnected, neither a step nor a typed number', async () => {
    pvState = { value: 5, lowerLimit: 0, upperLimit: 0, precision: 1, connected: false };
    const input = show({});
    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.change(input, { target: { value: '7' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await flush();
    expect(runs).toEqual([]);
  });
});
