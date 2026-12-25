// The toggle on one bit (`bit`) shows that bit and writes only it (the gate
// sends the channel's word with that bit changed), and nothing while the word
// is not known; its `label`
// and switch colours show when set. Without them it is drawn as before.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';

let pvState: { connected: boolean; value: number | string | undefined };

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: pvState.connected,
    value: pvState.value,
    valueKind:
      typeof pvState.value === 'string'
        ? 'string'
        : typeof pvState.value === 'number'
          ? 'scalar'
          : undefined,
    severity: 0,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

const { CarbonPVToggle } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { BIT_VALUE_UNKNOWN } = await import('./bits.js');
const { valueToSend } = await import('../writeGate/types.js');
const Toggle = CarbonPVToggle as React.FC<WidgetRendererProps>;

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
  pvState = { connected: true, value: 0 };
  runs = [];
});

function show(props: Record<string, unknown>) {
  return render(
    <WriteGate.Provider value={gate}>
      <Toggle
        id="t"
        type="PVToggle"
        layout={{ x: 0, y: 0, width: 120, height: 24 }}
        isSelected={false}
        isEditing={false}
        props={{ pvName: 'W', ...props }}
      />
    </WriteGate.Provider>
  );
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

describe('PVToggle on one bit', () => {
  it('shows its bit and sets only it', async () => {
    pvState.value = 0b1001;
    show({ bit: 2 });
    const sw = screen.getByRole('switch');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    await flush();
    expect(runs).toEqual([[{ pv: 'W', bit: { index: 2, on: true } }]]);
    expect(valueToSend(runs[0]![0]!, pvState.value)).toBe(0b1101);
  });

  it('clears only its bit when switched off', async () => {
    pvState.value = 0b1101;
    show({ bit: 2 });
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('switch'));
    await flush();
    expect(runs).toEqual([[{ pv: 'W', bit: { index: 2, on: false } }]]);
    expect(valueToSend(runs[0]![0]!, pvState.value)).toBe(0b1001);
  });

  it('writes nothing while the word is not a whole number', async () => {
    pvState.value = 'x';
    const { container } = show({ bit: 1 });
    fireEvent.click(screen.getByRole('switch'));
    await flush();
    expect(runs).toEqual([]);
    expect(container.textContent).toContain(BIT_VALUE_UNKNOWN);
  });
});

describe('PVToggle label and colours', () => {
  it('shows a label and its switch colours when set', () => {
    const { container } = show({
      label: 'Pump',
      foregroundColor: '#112233',
      onColor: '#00ff00',
      offColor: '#3c643c',
    });
    const label = container.querySelector('.carbon-pv-toggle__label') as HTMLElement;
    expect(label.textContent).toBe('Pump');
    expect(label.style.color).toBe('rgb(17, 34, 51)');
    const box = container.firstElementChild as HTMLElement;
    expect(box.style.getPropertyValue('--cds-support-success')).toBe('#00ff00');
    expect(box.style.getPropertyValue('--cds-toggle-off')).toBe('#3c643c');
  });

  it('without them has no label and sets no colour', () => {
    const { container } = show({});
    expect(container.querySelector('.carbon-pv-toggle__label')).toBeNull();
    const box = container.firstElementChild as HTMLElement;
    expect(box.style.getPropertyValue('--cds-support-success')).toBe('');
    expect(box.style.getPropertyValue('--cds-toggle-off')).toBe('');
  });
});
