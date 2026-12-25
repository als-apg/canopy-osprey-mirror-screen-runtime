// A text entry with limits: the stated `minValue`/`maxValue` pair, or with
// `limitsFromPV: true` the channel's display limits. Every numeric channel is
// checked, integer-valued or not; enum, string and local channels never are.
// Equal limits mean no check. An entry outside the limits is neither written
// nor staged, never reaches the gate, and the refused Enter's reason shows by
// the field (its accessible description; the screen draws it as a label)
// until the text changes or the field is left.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';
import type { StagingStore } from '../staging/staging.js';

interface Channel {
  connected: boolean;
  value: number | string;
  lowerLimit?: number;
  upperLimit?: number;
  enumChoices?: string[];
}

const puts: Array<[string, unknown]> = [];
let pvState: Record<string, Channel> = {};

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => {
    const ch = address ? pvState[address] : undefined;
    return {
      address: address ?? '',
      connected: ch?.connected ?? false,
      value: ch?.value,
      valueKind: ch?.enumChoices
        ? 'enum'
        : typeof ch?.value === 'string'
          ? 'string'
          : typeof ch?.value === 'number'
            ? 'scalar'
            : undefined,
      displayValue: String(ch?.value ?? ''),
      severity: 0,
      precision: 0,
      units: '',
      lowerLimit: ch?.lowerLimit ?? 0,
      upperLimit: ch?.upperLimit ?? 0,
      enumChoices: ch?.enumChoices,
      put: (v: unknown) => {
        if (address) puts.push([address, v]);
      },
    };
  },
}));

const W = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { Staging, createStagingStore } = await import('../staging/staging.js');
const { outOfRangeMessage } = await import('./numericEntry.js');
const { FieldMessageContext } = await import('../shared/fieldMessage.js');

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
      detail: 'written',
      coalesced: false,
    }));
  },
};

let store: StagingStore;

beforeEach(() => {
  puts.length = 0;
  runs = [];
  store = createStagingStore();
  pvState = {
    // A floating-point channel with display limits 0..10.
    'SIM:FLOAT': { connected: true, value: 2.5, lowerLimit: 0, upperLimit: 10 },
    // An integer-valued channel with the same limits.
    'SIM:INT': { connected: true, value: 3, lowerLimit: 0, upperLimit: 10 },
    // A channel that states no usable display range.
    'SIM:NOLIM': { connected: true, value: 1, lowerLimit: 5, upperLimit: 5 },
    'SIM:ENUM': {
      connected: true,
      value: 0,
      lowerLimit: 0,
      upperLimit: 1,
      enumChoices: ['Off', 'On', 'Fault'],
    },
    'SIM:TXT': { connected: true, value: 'a', lowerLimit: 0, upperLimit: 1 },
    'loc://x': { connected: true, value: 1, lowerLimit: 0, upperLimit: 10 },
  };
});
afterEach(cleanup);

const base = {
  id: 'w-1',
  layout: { x: 0, y: 0, width: 200, height: 32 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function renderEntry(props: Record<string, unknown>, staging: StagingStore | null = store) {
  const Comp = W.CarbonPVTextInput as React.FC<WidgetRendererProps>;
  return render(
    <WriteGate.Provider value={gate}>
      <Staging.Provider value={staging}>
        <Comp {...base} props={props} />
      </Staging.Provider>
    </WriteGate.Provider>
  );
}

const input = () => document.querySelector('input') as HTMLInputElement;
/** The refused Enter's reason, as the field describes it; null while there is none. */
function message(): string | null {
  const ids = input().getAttribute('aria-describedby')?.split(' ') ?? [];
  const note = ids
    .map((id) => document.getElementById(id))
    .find((el) => el?.dataset.canopyRefusal !== undefined);
  return note?.textContent ?? null;
}
const invalid = () => input().getAttribute('aria-invalid') === 'true';
const written = () => runs.map((r) => r.map((w) => ({ pv: w.pv, value: w.value })));
const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

async function enter(text: string) {
  fireEvent.change(input(), { target: { value: text } });
  fireEvent.keyDown(input(), { key: 'Enter' });
  await flush();
}

describe('a text entry with stated limits', () => {
  it('refuses an entry outside the pair before any run and says why', async () => {
    renderEntry({ pvName: 'SIM:FLOAT', minValue: -1, maxValue: 4 });
    fireEvent.change(input(), { target: { value: '5' } });
    expect(message()).toBeNull(); // nothing is refused while typing
    fireEvent.keyDown(input(), { key: 'Enter' });
    await flush();
    expect(message()).toBe(outOfRangeMessage(-1, 4));
    expect(invalid()).toBe(true);
    expect(runs).toEqual([]);
    expect(puts).toEqual([]);
    expect(input().value).toBe('5'); // the draft stays, with its reason

    await enter('-2');
    expect(runs).toEqual([]);
  });

  it('writes an entry inside the pair, ends included', async () => {
    renderEntry({ pvName: 'SIM:FLOAT', minValue: -1, maxValue: 4 });
    await enter('4');
    expect(message()).toBeNull();
    await enter('-1');
    await enter('0.5');
    expect(written()).toEqual([
      [{ pv: 'SIM:FLOAT', value: 4 }],
      [{ pv: 'SIM:FLOAT', value: -1 }],
      [{ pv: 'SIM:FLOAT', value: 0.5 }],
    ]);
  });

  it('uses the stated pair, not the channel limits, without limitsFromPV', async () => {
    // The channel states 0..10; the widget states 0..2. 5 is outside the pair.
    renderEntry({ pvName: 'SIM:FLOAT', minValue: 0, maxValue: 2 });
    await enter('5');
    expect(runs).toEqual([]);
    expect(message()).toBe(outOfRangeMessage(0, 2));
  });

  it('drops a refused draft when the field loses the focus, writing nothing', async () => {
    renderEntry({ pvName: 'SIM:FLOAT', minValue: 0, maxValue: 2 });
    fireEvent.change(input(), { target: { value: '7' } });
    fireEvent.blur(input());
    await flush();
    expect(runs).toEqual([]);
    expect(input().value).toBe('2.5');
  });

  it('checks nothing when the stated limits are equal', async () => {
    renderEntry({ pvName: 'SIM:FLOAT', minValue: 3, maxValue: 3 });
    await enter('99');
    expect(written()).toEqual([[{ pv: 'SIM:FLOAT', value: 99 }]]);
  });

  it('checks nothing when only one bound is stated', async () => {
    renderEntry({ pvName: 'SIM:FLOAT', maxValue: 2 });
    await enter('99');
    cleanup();
    renderEntry({ pvName: 'SIM:FLOAT', minValue: 2 });
    await enter('-99');
    expect(written()).toEqual([
      [{ pv: 'SIM:FLOAT', value: 99 }],
      [{ pv: 'SIM:FLOAT', value: -99 }],
    ]);
  });

  it('checks nothing with no limits stated, even when the channel states some', async () => {
    // `limitsFromPV` absent means false: the channel's 0..10 do not apply.
    renderEntry({ pvName: 'SIM:FLOAT' });
    await enter('99');
    expect(written()).toEqual([[{ pv: 'SIM:FLOAT', value: 99 }]]);
  });
});

describe('a text entry with limitsFromPV', () => {
  it("refuses an entry outside the channel's display limits", async () => {
    renderEntry({ pvName: 'SIM:FLOAT', limitsFromPV: true });
    await enter('10.5');
    expect(message()).toBe(outOfRangeMessage(0, 10));
    expect(runs).toEqual([]);
    await enter('10');
    expect(written()).toEqual([[{ pv: 'SIM:FLOAT', value: 10 }]]);
  });

  it('prefers the channel limits to a stated pair', async () => {
    renderEntry({ pvName: 'SIM:FLOAT', limitsFromPV: true, minValue: 0, maxValue: 2 });
    await enter('5');
    expect(written()).toEqual([[{ pv: 'SIM:FLOAT', value: 5 }]]);
  });

  it('checks nothing when the channel limits are equal', async () => {
    renderEntry({ pvName: 'SIM:NOLIM', limitsFromPV: true });
    await enter('99');
    expect(written()).toEqual([[{ pv: 'SIM:NOLIM', value: 99 }]]);
  });

  it('checks an integer-valued channel like a floating-point one', async () => {
    renderEntry({ pvName: 'SIM:INT', limitsFromPV: true });
    await enter('11');
    expect(message()).toBe(outOfRangeMessage(0, 10));
    expect(runs).toEqual([]);
    await enter('7');
    expect(written()).toEqual([[{ pv: 'SIM:INT', value: 7 }]]);
  });
});

describe('channels a text entry never checks', () => {
  it('an enum channel', async () => {
    renderEntry({ pvName: 'SIM:ENUM', limitsFromPV: true, minValue: 0, maxValue: 1 });
    await enter('2');
    expect(message()).toBeNull();
    expect(written()).toEqual([[{ pv: 'SIM:ENUM', value: 2 }]]);
  });

  it('a string channel', async () => {
    renderEntry({ pvName: 'SIM:TXT', minValue: 0, maxValue: 1 });
    await enter('5');
    expect(message()).toBeNull();
    expect(written()).toEqual([[{ pv: 'SIM:TXT', value: '5' }]]);
  });

  it('a loc:// channel', async () => {
    renderEntry({ pvName: 'loc://x', minValue: 0, maxValue: 2 });
    await enter('50');
    expect(message()).toBeNull();
    expect(puts).toEqual([['loc://x', 50]]);
  });

  it('a loc:// channel with limitsFromPV', async () => {
    renderEntry({ pvName: 'loc://x', limitsFromPV: true });
    await enter('50');
    expect(puts).toEqual([['loc://x', 50]]);
  });
});

describe("a refused entry's reason", () => {
  it('goes when the text changes, and comes back at the next refused Enter', async () => {
    renderEntry({ pvName: 'SIM:FLOAT', minValue: 0, maxValue: 2 });
    await enter('5');
    expect(message()).toBe(outOfRangeMessage(0, 2));
    fireEvent.change(input(), { target: { value: '50' } });
    expect(message()).toBeNull();
    expect(invalid()).toBe(false);
    fireEvent.keyDown(input(), { key: 'Enter' });
    await flush();
    expect(message()).toBe(outOfRangeMessage(0, 2));
  });

  it('goes when the field is left, and on Escape', async () => {
    renderEntry({ pvName: 'SIM:FLOAT', minValue: 0, maxValue: 2 });
    await enter('5');
    fireEvent.blur(input());
    expect(message()).toBeNull();
    await enter('5');
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(message()).toBeNull();
  });

  it('is drawn by the host while it shows, not in the field', async () => {
    const drawn: string[] = [];
    const draw = (text: string) => {
      drawn.push(text);
      return <span data-testid="host-message">{text}</span>;
    };
    const Comp = W.CarbonPVTextInput as React.FC<WidgetRendererProps>;
    const { queryByTestId } = render(
      <FieldMessageContext.Provider value={draw}>
        <WriteGate.Provider value={gate}>
          <Comp {...base} props={{ pvName: 'SIM:FLOAT', minValue: 0, maxValue: 2 }} />
        </WriteGate.Provider>
      </FieldMessageContext.Provider>
    );
    await enter('5');
    expect(queryByTestId('host-message')?.textContent).toBe(outOfRangeMessage(0, 2));
    expect(document.querySelector('.cds--form-requirement')).toBeNull();
    fireEvent.change(input(), { target: { value: '1' } });
    expect(queryByTestId('host-message')).toBeNull();
    expect(drawn).toContain(outOfRangeMessage(0, 2));
  });
});

describe('a staging text entry with limits', () => {
  it('stages nothing outside the limits and says why', async () => {
    renderEntry({ pvName: 'SIM:FLOAT', stage: 'view', minValue: 0, maxValue: 2 });
    await enter('5');
    expect(store.list('view')).toEqual([]);
    expect(message()).toBe(outOfRangeMessage(0, 2));
    expect(runs).toEqual([]);
    expect(puts).toEqual([]);
  });

  it('stages an entry inside the limits', async () => {
    renderEntry({ pvName: 'SIM:FLOAT', stage: 'view', limitsFromPV: true });
    await enter('9.5');
    expect(store.list('view')).toEqual([
      { pv: 'SIM:FLOAT', value: 9.5, entered: '9.5', madeFor: { kind: 'scalar' } },
    ]);
    expect(runs).toEqual([]);
  });
});
