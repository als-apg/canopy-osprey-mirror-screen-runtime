// A text entry with `showUnits` shows the channel's units after the value and
// reads a draft that still ends with them without them; with `revertOnBlur`
// it puts the channel's value back when it loses the focus with an edit Enter
// did not send, and writes nothing, as every entry now does (only Enter
// writes). Without `showUnits` it behaves as before.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    value: 5,
    valueKind: 'scalar',
    displayValue: '5.00 mA',
    units: 'mA',
    precision: 2,
    enumChoices: undefined,
    severity: 0,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

// Loaded after the mock above, as the other widget tests load the widgets.
const { CarbonPVTextInput } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const Input = CarbonPVTextInput as React.FC<WidgetRendererProps>;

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
  runs = [];
});

function input(props: Record<string, unknown>): HTMLInputElement {
  const { container } = render(
    <WriteGate.Provider value={gate}>
      <Input
        id="e"
        type="PVTextInput"
        layout={{ x: 0, y: 0, width: 100, height: 24 }}
        isSelected={false}
        isEditing={false}
        props={{ pvName: 'DEV:PV1', ...props }}
      />
    </WriteGate.Provider>
  );
  return container.querySelector('input') as HTMLInputElement;
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

const written = () => runs.map((w) => w.map((r) => r.value));

describe('pv-text-input showUnits', () => {
  it('shows the units after the value with showUnits, and none without', () => {
    expect(input({ showUnits: true }).value).toBe('5.00 mA');
    cleanup();
    expect(input({ showUnits: false }).value).toBe('5.00');
    cleanup();
    expect(input({}).value).toBe('5.00');
  });

  it('writes a draft that still ends with the units as its number', async () => {
    const el = input({ showUnits: true });
    fireEvent.change(el, { target: { value: '6.5 mA' } });
    fireEvent.keyDown(el, { key: 'Enter' });
    await flush();
    expect(written()).toEqual([[6.5]]);
  });
});

describe('pv-text-input revertOnBlur', () => {
  it('puts the value back and writes nothing when the field loses the focus', async () => {
    const el = input({ revertOnBlur: true });
    fireEvent.change(el, { target: { value: '7' } });
    expect(el.value).toBe('7');
    fireEvent.blur(el);
    await flush();
    expect(written()).toEqual([]);
    expect(el.value).toBe('5.00');
  });

  it('still writes on Enter', async () => {
    const el = input({ revertOnBlur: true });
    fireEvent.change(el, { target: { value: '7' } });
    fireEvent.keyDown(el, { key: 'Enter' });
    await flush();
    expect(written()).toEqual([[7]]);
  });

  it('without it, leaving the field writes nothing either: only Enter writes', async () => {
    const el = input({});
    fireEvent.change(el, { target: { value: '7' } });
    fireEvent.blur(el);
    await flush();
    expect(written()).toEqual([]);
    expect(el.value).toBe('5.00');
  });
});
