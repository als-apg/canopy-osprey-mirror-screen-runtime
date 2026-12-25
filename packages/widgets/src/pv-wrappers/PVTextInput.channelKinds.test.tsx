// pv-text-input without `entryBase`: what Enter writes by the kind of channel.
// A string channel takes the typed text; an enum channel one of its states, by
// label or by number, and nothing else; a numeric channel number text only.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';

interface Channel {
  value: number | string | boolean | null;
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
const { CarbonPVTextInput, CarbonPVSpinbox } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const Input = CarbonPVTextInput as React.FC<WidgetRendererProps>;
const Spinbox = CarbonPVSpinbox as React.FC<WidgetRendererProps>;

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
async function enter(
  on: Channel,
  text: string,
  props: Record<string, unknown> = {},
  Widget: React.FC<WidgetRendererProps> = Input
) {
  cleanup();
  runs = [];
  channel = on;
  const { container } = render(
    <WriteGate.Provider value={gate}>
      <Widget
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

describe('a text entry on an enum channel', () => {
  const RATES: Channel = {
    value: 0,
    displayValue: '1 Hz',
    enumChoices: ['1 Hz', '10 Hz', '120 Hz'],
    valueKind: 'enum',
  };

  it.each([['10 Hz'], ['1 Hz'], ['120 Hz']])('writes the state label %j', async (text) => {
    const { refusal } = await enter(RATES, text);
    expect(written()).toEqual([[text]]);
    expect(refusal).toBeNull();
  });

  it('reads a label with blanks around it', async () => {
    await enter(RATES, '  10 Hz ');
    expect(written()).toEqual([['10 Hz']]);
  });

  it.each([
    ['On', 'On '],
    ['On ', 'On '],
    ['1', ' 1'],
    [' 1 ', ' 1'],
    ['b', 'b'],
    ['3', 3],
  ])('writes %j as %j, a label exactly as the channel states it', async (text, value) => {
    await enter({ ...RATES, displayValue: 'a', enumChoices: ['a', 'b', ' 1', 'On '] }, text);
    expect(written()).toEqual([[value]]);
  });

  it('takes the label typed exactly before another that differs in blanks', async () => {
    const on = { ...RATES, displayValue: 'x', enumChoices: ['On', 'On ', 'x'] };
    await enter(on, 'On ');
    expect(written()).toEqual([['On ']]);
    await enter(on, 'On');
    expect(written()).toEqual([['On']]);
  });

  it('a label that reads as a number is the label, not the state of that number', async () => {
    await enter({ ...RATES, displayValue: '2', enumChoices: ['2', '1', '0'] }, '1');
    expect(written()).toEqual([['1']]);
  });

  it.each([
    ['2', 2],
    [' 1 ', 1],
    ['0', 0],
  ])('writes %j, the number of a state, as %d', async (text, value) => {
    await enter(RATES, text);
    expect(written()).toEqual([[value]]);
  });

  it.each([['10'], ['3'], ['-1'], ['1.5'], ['1e0'], ['0x1'], ['10 hz'], ['2 Hz'], ['OFF']])(
    'writes nothing for %j and says why',
    async (text) => {
      const { el, refusal } = await enter(RATES, text);
      expect(written()).toEqual([]);
      expect(el.value).toBe(text);
      expect(el.getAttribute('aria-invalid')).toBe('true');
      expect(refusal).toBe('Not a state of this channel');
    }
  );

  it.each([[''], ['   ']])(
    'writes nothing for %j, a state without a label included',
    async (text) => {
      const { refusal } = await enter({ ...RATES, enumChoices: ['1 Hz', ''] }, text);
      expect(written()).toEqual([]);
      expect(refusal).toBe('Enter a state');
    }
  );

  it('writes nothing while the channel states no states', async () => {
    const { el } = await enter({ value: 0, valueKind: 'enum' }, '1');
    expect(written()).toEqual([]);
    expect(document.getElementById(el.getAttribute('aria-describedby')!)?.textContent).toBe(
      'The channel has no states to choose'
    );
  });
});

describe('a typed number on a numeric channel', () => {
  const NUMBER: Channel = { value: 3, valueKind: 'scalar' };

  describe.each([
    ['text entry', Input],
    ['spin box', Spinbox],
  ] as const)('in a %s', (_, Widget) => {
    it.each([
      ['5', 5],
      ['-0.5', -0.5],
      ['+.5', 0.5],
      ['1e3', 1000],
      ['0x10', 16],
      [' 12 ', 12],
    ])('writes %j as %d', async (text, value) => {
      await enter(NUMBER, text, {}, Widget);
      expect(written()).toEqual([[value]]);
    });

    it.each([['0b101'], ['0B1'], ['0o17'], ['0O7'], ['12abc'], ['-0x10'], ['']])(
      'refuses %j',
      async (text) => {
        const { el } = await enter(NUMBER, text, {}, Widget);
        expect(written()).toEqual([]);
        expect(el.value).toBe(text);
        expect(el.getAttribute('aria-invalid')).toBe('true');
      }
    );

    it('a field in the binary format reads the binary text it shows', async () => {
      await enter(NUMBER, '0b101', { format: 'binary' }, Widget);
      expect(written()).toEqual([[5]]);
      await enter(NUMBER, '0o17', { format: 'binary' }, Widget);
      expect(written()).toEqual([]);
    });
  });
});

describe('a text entry on a numeric channel whose value is no number now', () => {
  const VALUES: [string, Channel][] = [
    ['true', { value: true, valueKind: 'scalar' }],
    ['false', { value: false, valueKind: 'scalar' }],
    ['null', { value: null, valueKind: 'scalar' }],
  ];

  describe.each(VALUES)('(%s)', (_, on) => {
    it.each([
      ['1', 1],
      ['0', 0],
      ['1.5', 1.5],
      ['0x10', 16],
      ['1e3', 1000],
    ])('writes %j as %d', async (text, value) => {
      await enter(on, text);
      expect(written()).toEqual([[value]]);
    });

    it.each([['0b101'], ['0o17'], ['12abc'], ['abc'], ['true'], ['false'], ['']])(
      'writes nothing for %j and says why',
      async (text) => {
        const { el, refusal } = await enter(on, text);
        expect(written()).toEqual([]);
        expect(el.value).toBe(text);
        expect(refusal).toBe(text === '' ? 'Enter a number' : 'Not a number');
      }
    );

    it('keeps to the limits of the entry', async () => {
      const limits = { limitsFromPV: false, minValue: 0, maxValue: 5000 };
      const { refusal } = await enter(on, '99999', limits);
      expect(written()).toEqual([]);
      expect(refusal).toBe('Out of range: 0 to 5000');
      await enter(on, '5000', limits);
      expect(written()).toEqual([[5000]]);
    });
  });
});

describe('a text entry on a channel that states no kind', () => {
  it.each([['5'], ['12 mm'], ['RESET'], ['']])('writes nothing for %j', async (text) => {
    await enter({ value: 0 }, text);
    expect(written()).toEqual([]);
    await enter({ value: 'idle' }, text);
    expect(written()).toEqual([]);
  });
});
