// pv-checkbox with `onValue` and `offValue`: caQtDM's three-state toggle:
// what each click writes, and when nothing is written, which always includes
// an inert control and a channel without write access. Without the two props the checkbox stays the two-state 1/0 box.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRunResult } from '../writeGate/types.js';

interface Channel {
  connected: boolean;
  value: number | string | number[] | undefined;
  timestamp: number;
  enumChoices?: string[];
  valueKind?: string;
}

let channel: Channel;
let tick = 1;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    severity: 0,
    displayValue: '',
    units: '',
    precision: 0,
    ...channel,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

const { CarbonPVCheckbox } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const Box = CarbonPVCheckbox as React.FC<WidgetRendererProps>;

let runs: unknown[] = [];
/** How the gate ends a run; `null`: every write is confirmed. */
let ends: WriteRunResult | null = null;
const gate: WriteGateService = {
  confirmWrites: () => false,
  run: async (writes) => {
    for (const w of writes) runs.push(w.value);
    if (ends !== null) return ends;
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

/** One readback update: a new monitor value with a new timestamp. */
function readback(value: Channel['value'], kind: string, extra: Partial<Channel> = {}): Channel {
  tick += 1;
  return { connected: true, value, timestamp: tick, valueKind: kind, ...extra };
}
const scalar = (v: number) => readback(v, 'scalar');
const LABELS = ['OFF', 'ON', 'FAULT'];
const enumOf = (i: number) => readback(i, 'enum', { enumChoices: LABELS });
const stringOf = (s: string) => readback(s, 'string');

afterEach(() => cleanup());
beforeEach(() => {
  runs = [];
  ends = null;
  channel = scalar(0);
});

const base = {
  id: 'w',
  layout: { x: 0, y: 0, width: 200, height: 30 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

function show(props: Record<string, unknown>) {
  const tree = () => (
    <WriteGate.Provider value={gate}>
      <Box {...base} props={{ pvName: 'DEV:TOGGLE', label: 'Run', ...props }} />
    </WriteGate.Provider>
  );
  const r = render(tree());
  const input = () => r.container.querySelector('input[type="checkbox"]') as HTMLInputElement;
  return {
    input,
    /** The box as drawn: checked, partial (indeterminate) or unchecked. */
    state: () => {
      const el = input();
      return el.indeterminate ? 'partial' : el.checked ? 'checked' : 'unchecked';
    },
    /** A primary click on the box (Space on a focused checkbox is the same click). */
    click: async () => {
      fireEvent.click(input());
      await flush();
    },
    /** Deliver a readback update. */
    update: async (c: Channel) => {
      channel = c;
      r.rerender(tree());
      await flush();
    },
    r,
  };
}

const FIVE_THREE = { onValue: 5, offValue: 3 };
const ONE_ZERO = { onValue: 1, offValue: 0 };
const ON_OFF = { onValue: 'ON', offValue: 'OFF' };

describe('click on an unchecked box writes trueValue and steps to partial', () => {
  it('scalar channel 5/3, readback 3 → writes 5, box partial', async () => {
    channel = scalar(3);
    const b = show(FIVE_THREE);
    expect(b.state()).toBe('unchecked');
    await b.click();
    expect(runs).toEqual([5]);
    expect(b.state()).toBe('partial');
  });

  it('scalar channel 1/0, readback 0 → writes 1, box partial', async () => {
    channel = scalar(0);
    const b = show(ONE_ZERO);
    expect(b.state()).toBe('unchecked');
    await b.click();
    expect(runs).toEqual([1]);
    expect(b.state()).toBe('partial');
  });

  it('enum channel ON/OFF, readback label OFF → writes "ON" as a string', async () => {
    channel = enumOf(0);
    const b = show(ON_OFF);
    expect(b.state()).toBe('unchecked');
    await b.click();
    expect(runs).toEqual(['ON']);
    expect(b.state()).toBe('partial');
  });

  it('two clicks with no readback change step from the stepped state, not the readback', async () => {
    channel = scalar(3);
    const b = show(FIVE_THREE);
    await b.click();
    expect(b.state()).toBe('partial');
    await b.click();
    expect(b.state()).toBe('checked');
    expect(runs).toEqual([5, 5]);
    await b.click();
    expect(b.state()).toBe('unchecked');
    expect(runs).toEqual([5, 5, 3]);
  });
});

describe('click on a partially checked box writes trueValue and steps to checked', () => {
  it('scalar channel 5/3, readback 7 (neither) → partial; click writes 5, box checked', async () => {
    channel = scalar(7);
    const b = show(FIVE_THREE);
    expect(b.state()).toBe('partial');
    await b.click();
    expect(runs).toEqual([5]);
    expect(b.state()).toBe('checked');
  });

  it('enum channel, readback label FAULT → partial; click writes "ON"', async () => {
    channel = enumOf(2);
    const b = show(ON_OFF);
    expect(b.state()).toBe('partial');
    await b.click();
    expect(runs).toEqual(['ON']);
    expect(b.state()).toBe('checked');
  });

  it('string channel is always partial; click writes the on text as a string', async () => {
    channel = stringOf('ON');
    const b = show(ON_OFF);
    expect(b.state()).toBe('partial');
    await b.click();
    expect(runs).toEqual(['ON']);
    expect(b.state()).toBe('checked');
  });

  it('string channel, two clicks with no readback change: ON then OFF', async () => {
    channel = stringOf('whatever');
    const b = show(ON_OFF);
    await b.click();
    await b.click();
    expect(runs).toEqual(['ON', 'OFF']);
    expect(b.state()).toBe('unchecked');
  });
});

describe('click on a checked box writes falseValue and steps to unchecked', () => {
  it('scalar channel 5/3, readback 5 → writes 3, box unchecked', async () => {
    channel = scalar(5);
    const b = show(FIVE_THREE);
    expect(b.state()).toBe('checked');
    await b.click();
    expect(runs).toEqual([3]);
    expect(b.state()).toBe('unchecked');
  });

  it('scalar channel 1/0, readback 1 → writes 0', async () => {
    channel = scalar(1);
    const b = show(ONE_ZERO);
    expect(b.state()).toBe('checked');
    await b.click();
    expect(runs).toEqual([0]);
    expect(b.state()).toBe('unchecked');
  });

  it('enum channel, readback label ON → writes "OFF"', async () => {
    channel = enumOf(1);
    const b = show(ON_OFF);
    expect(b.state()).toBe('checked');
    await b.click();
    expect(runs).toEqual(['OFF']);
    expect(b.state()).toBe('unchecked');
  });
});

describe('values and box state', () => {
  it('scalar state compares numerically: on text " 5 " matches readback 5', async () => {
    channel = scalar(5);
    const b = show({ onValue: ' 5 ', offValue: '3' });
    expect(b.state()).toBe('checked');
    await b.update(scalar(3));
    expect(b.state()).toBe('unchecked');
    await b.update(scalar(4));
    expect(b.state()).toBe('partial');
  });

  it('each readback update sets the box, even when the value is unchanged', async () => {
    channel = scalar(3);
    const b = show(FIVE_THREE);
    await b.click();
    await b.click();
    expect(b.state()).toBe('checked');
    await b.update(scalar(3));
    expect(b.state()).toBe('unchecked');
    await b.click();
    expect(runs).toEqual([5, 5, 5]);
  });

  it('enum state compares the readback state label', async () => {
    channel = enumOf(1);
    const b = show(ON_OFF);
    expect(b.state()).toBe('checked');
    await b.update(enumOf(0));
    expect(b.state()).toBe('unchecked');
    await b.update(enumOf(2));
    expect(b.state()).toBe('partial');
  });

  // An on or off value is read as the write reads it: a state's label first,
  // else integer text as the state's number. caQtDM compares integer text with
  // the number alone (getStatesToggleAndLed, caqtdm_lib.cpp:7059-7089). The off
  // test runs last, so it wins a tie, as there.
  it('integer on/off values on an enum channel compare the index, not the label', async () => {
    const digits = ['zero', 'one', 'two', 'three'];
    channel = readback(0, 'enum', { enumChoices: digits });
    const b = show({ onValue: 2, offValue: 0 });
    expect(b.state()).toBe('unchecked');
    await b.update(readback(2, 'enum', { enumChoices: digits }));
    expect(b.state()).toBe('checked');
    await b.update(readback(1, 'enum', { enumChoices: digits }));
    expect(b.state()).toBe('partial');
  });

  it('integer on/off text that is a label of an enum channel is that label, not the index', async () => {
    const swapped = ['1', '0'];
    channel = readback(0, 'enum', { enumChoices: swapped });
    const b = show({ onValue: '1', offValue: '0' });
    expect(b.state()).toBe('checked');
    await b.update(readback(1, 'enum', { enumChoices: swapped }));
    expect(b.state()).toBe('unchecked');
  });

  it('an enum channel mixes an integer on value with a label off value', async () => {
    channel = enumOf(1);
    const b = show({ onValue: '1', offValue: 'OFF' });
    expect(b.state()).toBe('checked');
    await b.update(enumOf(0));
    expect(b.state()).toBe('unchecked');
    await b.update(enumOf(2));
    expect(b.state()).toBe('partial');
  });

  it('an enum channel whose on and off values both match reads unchecked', async () => {
    channel = enumOf(1);
    const b = show({ onValue: 'ON', offValue: '1' });
    expect(b.state()).toBe('unchecked');
  });

  it('a string channel is always partial, even when the readback is the on text', async () => {
    channel = stringOf('ON');
    const b = show(ON_OFF);
    expect(b.state()).toBe('partial');
    await b.update(stringOf('OFF'));
    expect(b.state()).toBe('partial');
  });

  it('values are trimmed before they are written', async () => {
    channel = stringOf('x');
    const b = show({ onValue: '  ON ', offValue: ' OFF' });
    await b.click();
    await b.click();
    expect(runs).toEqual(['ON', 'OFF']);
  });

  it('integer text on a scalar channel is written as that number', async () => {
    channel = scalar(3);
    const b = show({ onValue: ' 5', offValue: '3' });
    await b.click();
    expect(runs).toEqual([5]);
  });

  it('integer text that is a label of an enum channel is written as that label', async () => {
    channel = readback(0, 'enum', { enumChoices: ['0', '1'] });
    const b = show(ONE_ZERO);
    expect(b.state()).toBe('unchecked');
    await b.click();
    expect(runs).toEqual(['1']);
  });

  it('integer text that is no label of an enum channel is written as the state number', async () => {
    const states = { enumChoices: ['FALSE', 'TRUE'] };
    channel = readback(1, 'enum', states);
    const b = show(ONE_ZERO);
    expect(b.state()).toBe('checked');
    await b.click();
    await b.update(readback(0, 'enum', states));
    expect(b.state()).toBe('unchecked');
    await b.click();
    expect(runs).toEqual([0, 1]);
  });

  it('integer text that is the label of another state is that label, not the number', async () => {
    // "1" is the label of state 0: the write names state 0 by its label.
    channel = readback(1, 'enum', { enumChoices: ['1', 'RUN'] });
    const b = show({ onValue: '1', offValue: 'RUN' });
    expect(b.state()).toBe('unchecked');
    await b.click();
    expect(runs).toEqual(['1']);
  });

  it('integer text past the last state of an enum channel writes nothing', async () => {
    channel = readback(0, 'enum', { enumChoices: ['FALSE', 'TRUE'] });
    const b = show({ onValue: 2, offValue: 0 });
    await b.click();
    expect(runs).toEqual([]);
  });

  it('integer text on a string channel is written as a string', async () => {
    channel = stringOf('0');
    const b = show(FIVE_THREE);
    await b.click();
    await b.click();
    expect(runs).toEqual(['5', '3']);
  });

  it('non-integer text on a scalar channel writes nothing and the box does not step', async () => {
    channel = scalar(0);
    const b = show(ON_OFF);
    const before = b.state();
    await b.click();
    await b.click();
    expect(runs).toEqual([]);
    expect(b.state()).toBe(before);
  });

  it.each([['2.5'], ['1.0'], ['1e0'], ['0x1'], ['0b1'], ['  ']])(
    'number-like value %j writes nothing on a scalar or an enum channel',
    async (text) => {
      for (const c of [scalar(0), enumOf(0)]) {
        channel = c;
        const b = show({ onValue: text, offValue: text });
        await b.click();
        await b.click();
        expect(runs).toEqual([]);
        cleanup();
      }
    }
  );

  it('a channel of any other kind, or no kind, writes nothing', async () => {
    for (const c of [readback([1, 2], 'waveform'), { connected: true, value: 5, timestamp: 9 }]) {
      channel = c as Channel;
      const b = show(FIVE_THREE);
      await b.click();
      expect(runs).toEqual([]);
      cleanup();
    }
  });

  it('without onValue/offValue the box stays the two-state 1/0 checkbox', async () => {
    channel = scalar(0);
    const b = show({});
    expect(b.state()).toBe('unchecked');
    await b.click();
    expect(runs).toEqual([1]);
    await b.update(scalar(1));
    expect(b.state()).toBe('checked');
    await b.click();
    expect(runs).toEqual([1, 0]);
  });

  it('only one of the two props keeps the two-state box', async () => {
    channel = scalar(7);
    const b = show({ onValue: 5 });
    expect(b.state()).toBe('checked');
    await b.click();
    expect(runs).toEqual([0]);
  });
});

describe('a write that is not confirmed leaves the box at the readback', () => {
  const ended = (
    outcome: 'refused' | 'unknown' | 'mismatch',
    row: 'connector-refused' | 'client-unknown' | 'mismatch'
  ): WriteRunResult => [{ outcome, row, code: null, status: null, detail: '', coalesced: false }];

  it.each([
    ['declined in the dialog', 'declined'],
    ['refused', ended('refused', 'connector-refused')],
    ['failed', ended('unknown', 'client-unknown')],
    ['not the value the channel then holds', ended('mismatch', 'mismatch')],
    ['not sent', []],
  ] as [string, WriteRunResult][])('%s', async (_, result) => {
    ends = result;
    const states = { enumChoices: ['FALSE', 'TRUE'] };
    channel = readback(1, 'enum', states);
    const b = show(ONE_ZERO);
    await b.click();
    expect(b.state()).toBe('checked');
    // The next click asks for the same write again, not for the opposite one.
    await b.click();
    expect(runs).toEqual([0, 0]);
    expect(b.state()).toBe('checked');
  });

  it('a confirmed write shows its step until the readback changes', async () => {
    channel = scalar(1);
    const b = show(ONE_ZERO);
    await b.click();
    expect(b.state()).toBe('unchecked');
    await b.update(scalar(1));
    expect(b.state()).toBe('checked');
    await b.click();
    await b.update(scalar(0));
    expect(b.state()).toBe('unchecked');
  });

  it('a declined write drops only the step: a confirmed one after it steps again', async () => {
    channel = scalar(1);
    const b = show(ONE_ZERO);
    ends = 'declined';
    await b.click();
    expect(b.state()).toBe('checked');
    ends = null;
    await b.click();
    expect(runs).toEqual([0, 0]);
    expect(b.state()).toBe('unchecked');
  });
});

describe('the label mnemonic', () => {
  it('Alt + the label mnemonic writes nothing and leaves the box as it is', async () => {
    channel = scalar(3);
    const b = show({ ...FIVE_THREE, label: '&Run' });
    b.input().focus();
    fireEvent.keyDown(b.input(), { key: 'r', code: 'KeyR', altKey: true });
    fireEvent.keyUp(b.input(), { key: 'r', code: 'KeyR', altKey: true });
    fireEvent.keyDown(document.body, { key: 'r', code: 'KeyR', altKey: true });
    await flush();
    expect(runs).toEqual([]);
    expect(b.state()).toBe('unchecked');
  });
});
