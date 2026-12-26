// A focused text entry keeps the text it showed when it took the focus: a new
// value of the channel does not replace it while the operator is in the field,
// so a select-all and the typing after it act on the text that was selected.
// Enter, Escape or leaving the field shows the channel's value again.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';

const live = vi.hoisted(() => ({ value: 5 }));

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    value: live.value,
    valueKind: 'scalar',
    displayValue: live.value.toFixed(2),
    units: '',
    precision: 2,
    enumChoices: undefined,
    severity: 0,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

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
  live.value = 5;
});

function view() {
  const tree = () => (
    <WriteGate.Provider value={gate}>
      <Input
        id="e"
        type="PVTextInput"
        layout={{ x: 0, y: 0, width: 100, height: 24 }}
        isSelected={false}
        isEditing={false}
        props={{ pvName: 'DEV:PV1' }}
      />
    </WriteGate.Provider>
  );
  const { container, rerender } = render(tree());
  const el = container.querySelector('input') as HTMLInputElement;
  /** The channel's next value, rendered. */
  const update = (value: number) => {
    live.value = value;
    rerender(tree());
  };
  return { el, update };
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

describe('pv-text-input while focused', () => {
  it('keeps the text it showed at the focus when the channel updates', () => {
    const { el, update } = view();
    fireEvent.focus(el);
    update(39.21);
    expect(el.value).toBe('5.00');
  });

  it('types over the text that was selected, not over a value that arrived since', async () => {
    const { el, update } = view();
    fireEvent.focus(el);
    el.setSelectionRange(0, el.value.length);
    update(39.21);
    // The browser replaces the selection with the typed text.
    expect(el.value).toBe('5.00');
    fireEvent.change(el, { target: { value: '12' } });
    fireEvent.keyDown(el, { key: 'Enter' });
    await flush();
    expect(runs.map((w) => w.map((r) => r.value))).toEqual([[12]]);
  });

  it('shows the channel again on leaving, Enter or Escape', () => {
    const { el, update } = view();
    fireEvent.focus(el);
    update(6);
    fireEvent.blur(el);
    expect(el.value).toBe('6.00');

    fireEvent.focus(el);
    update(7);
    fireEvent.keyDown(el, { key: 'Enter' });
    expect(el.value).toBe('7.00');

    fireEvent.focus(el);
    update(8);
    fireEvent.keyDown(el, { key: 'Escape' });
    expect(el.value).toBe('8.00');
  });

  it('a focus that leaves without a draft writes nothing', async () => {
    const { el, update } = view();
    fireEvent.focus(el);
    update(9);
    fireEvent.blur(el);
    await flush();
    expect(runs).toEqual([]);
  });
});
