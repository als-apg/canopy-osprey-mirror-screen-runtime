// pv-text-input without `entryBase`: what Enter writes by the kind of channel.
// A string channel takes the typed text.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';

interface Channel {
  value: number | string;
  displayValue?: string;
  units?: string;
  enumChoices?: string[];
  valueKind?: string;
}

let channel: Channel;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    severity: 0,
    precision: 0,
    displayValue: String(channel.value),
    ...channel,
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

const written = () => runs.map((run) => run.map((w) => w.value));

/** Types `text` in a new field on `on` and presses Enter; the field after it. */
async function enter(on: Channel, text: string, props: Record<string, unknown> = {}) {
  cleanup();
  runs = [];
  channel = on;
  const { container } = render(
    <WriteGate.Provider value={gate}>
      <Input
        id="e"
        type="PVTextInput"
        layout={{ x: 0, y: 0, width: 100, height: 24 }}
        isSelected={false}
        isEditing={false}
        props={{ pvName: 'DEV:CH', ...props }}
      />
    </WriteGate.Provider>
  );
  const el = container.querySelector('input') as HTMLInputElement;
  // Two steps for text equal to what the field shows: the second is a change.
  if (el.value === text) fireEvent.change(el, { target: { value: `${text}~` } });
  fireEvent.change(el, { target: { value: text } });
  fireEvent.keyDown(el, { key: 'Enter' });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return {
    el,
    refusal: container.querySelector('[data-canopy-refusal]')?.textContent ?? null,
  };
}

describe('a text entry on a string channel', () => {
  const STRING: Channel = { value: 'idle', valueKind: 'string' };

  it.each([
    ['12:30:00'],
    ['2026-01-31'],
    ['10.0.0.1'],
    ['5'],
    ['0x1f'],
    ['1e3'],
    [' 7 '],
    ['12abc'],
    ['run 3'],
    ['Infinity'],
    [''],
  ])('writes %j as typed', async (text) => {
    await enter(STRING, text);
    expect(written()).toEqual([[text]]);
  });

  it('leaves the shown units out of what it writes', async () => {
    await enter({ ...STRING, units: 'mm' }, '12:30 mm', { showUnits: true });
    expect(written()).toEqual([['12:30']]);
  });
});

describe('a text entry on a channel that states no kind', () => {
  it.each([
    ['12 mm', 12],
    ['RESET', 'RESET'],
  ])('writes %j as %j', async (text, value) => {
    await enter({ value: 'idle' }, text);
    expect(written()).toEqual([[value]]);
  });
});
