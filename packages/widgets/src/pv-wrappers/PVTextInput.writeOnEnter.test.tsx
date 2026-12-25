// The spec's pv-text-input "Writes on Enter" (`writeOnEnter`, default true).
// Typed text is written by Enter alone: leaving the field (a click elsewhere,
// Tab) writes nothing and shows the channel's value again, whatever the node
// states of `writeOnEnter` and `revertOnBlur`. `writeOnEnter: false` names no
// key that writes, and the spec declares no other, so that entry is read-only
// and says why.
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

describe('pv-text-input writeOnEnter', () => {
  for (const props of [
    {},
    { writeOnEnter: true },
    { revertOnBlur: false },
    { writeOnEnter: true, revertOnBlur: false },
    { revertOnBlur: true },
  ]) {
    const name = JSON.stringify(props);
    it(`${name}: leaving the field writes nothing and shows the channel again`, async () => {
      const el = input(props);
      fireEvent.focus(el);
      fireEvent.change(el, { target: { value: '7' } });
      expect(el.value).toBe('7');
      fireEvent.blur(el);
      await flush();
      expect(written()).toEqual([]);
      expect(el.value).toBe('5.00');
    });

    it(`${name}: Enter writes the typed value`, async () => {
      const el = input(props);
      fireEvent.change(el, { target: { value: '7' } });
      fireEvent.keyDown(el, { key: 'Enter' });
      await flush();
      expect(written()).toEqual([[7]]);
    });
  }

  it('a text channel: leaving the field writes nothing either', async () => {
    const el = input({});
    fireEvent.change(el, { target: { value: 'RESET' } });
    fireEvent.blur(el);
    await flush();
    expect(written()).toEqual([]);
  });

  it('writeOnEnter false: read-only, says why, and Enter or leaving writes nothing', async () => {
    const el = input({ writeOnEnter: false });
    expect(el.readOnly).toBe(true);
    expect(el.getAttribute('aria-disabled')).toBe('true');
    expect(el.getAttribute('title')).toBe(
      'writes on no key: writeOnEnter is false, and the Screen IR declares no other'
    );
    fireEvent.change(el, { target: { value: '7' } });
    fireEvent.keyDown(el, { key: 'Enter' });
    fireEvent.blur(el);
    await flush();
    expect(written()).toEqual([]);
    expect(el.value).toBe('5.00');
  });

  it('a writeOnEnter that is no boolean is the default: Enter writes', async () => {
    const el = input({ writeOnEnter: 'no' });
    expect(el.readOnly).toBe(false);
    fireEvent.change(el, { target: { value: '7' } });
    fireEvent.keyDown(el, { key: 'Enter' });
    await flush();
    expect(written()).toEqual([[7]]);
  });
});
