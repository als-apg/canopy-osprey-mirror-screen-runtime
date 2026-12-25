// A combobox's `labelItem`, caQtDM's caMenu with labelDisplay: a fixed first
// item that the field always shows, whatever the channel's state
// (camenu.cpp:205-214, 241-243, 277-279). Choosing it writes nothing and
// selects no page; choosing any other item writes and selects as without
// it, and the field shows the label item again (caqtdm_lib.cpp:7262-7278).
// The label item is not counted in the position a `selectsPage` reads.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest, WriteRunResult } from '../writeGate/types.js';
import type { PageScope } from '../shared/pageSelection.js';

interface Channel {
  connected: boolean;
  value?: number | string;
  enumChoices?: string[];
}
let pvState: Record<string, Channel> = {};

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => {
    const c = address ? pvState[address] : undefined;
    return {
      address: address ?? '',
      connected: c?.connected ?? false,
      value: c?.value,
      valueKind: c?.enumChoices
        ? 'enum'
        : typeof c?.value === 'string'
          ? 'string'
          : typeof c?.value === 'number'
            ? 'scalar'
            : undefined,
      displayValue: c?.value === undefined ? '' : String(c.value),
      enumChoices: c?.enumChoices,
      severity: 0,
      precision: 0,
      put: () => {
        throw new Error('a write must go through the gate');
      },
    };
  },
}));

const W = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { PageSelectionContext, PageSelectionStore } = await import('../shared/pageSelection.js');

Element.prototype.scrollIntoView ??= () => {};

const TARGET = 'tabs-1';
const STATES = ['Off', 'Standby', 'On'];

// One object: the gate's writes state is read as a store snapshot.
const WRITES_ON = { disabled: false, reason: null };
let runs: WriteRequest[][] = [];
const gate: WriteGateService = {
  confirmWrites: () => false,
  writes: () => WRITES_ON,
  refused: () => {},
  run: (writes): Promise<WriteRunResult> => {
    runs.push([...writes]);
    return Promise.resolve(
      writes.map(() => ({
        outcome: 'confirmed',
        row: 'confirmed',
        code: null,
        status: null,
        detail: 'confirmed',
        coalesced: false,
      })) as WriteRunResult
    );
  },
};

let selections: number[] = [];
let scope: PageScope;

beforeEach(() => {
  runs = [];
  selections = [];
  pvState = { 'SIM:MODE': { connected: true, value: 1, enumChoices: STATES } };
  const store = new PageSelectionStore();
  const select = store.select.bind(store);
  store.select = (instanceKey, token, nodeId, spec, index, axis) => {
    selections.push(index);
    select(instanceKey, token, nodeId, spec, index, axis);
  };
  scope = {
    store,
    instanceKey: '',
    token: 't',
    specs: new Map([[TARGET, { pages: 8, activeTab: 0 }]]),
  };
});
afterEach(cleanup);

function show(props: Record<string, unknown>) {
  const Comp = W.CarbonPVDropdown as React.FC<WidgetRendererProps>;
  return render(
    <WriteGate.Provider value={gate}>
      <PageSelectionContext.Provider value={scope}>
        <Comp
          id="w-1"
          type={'PVDropdown' as WidgetRendererProps['type']}
          layout={{ x: 0, y: 0, width: 240, height: 32 } as WidgetRendererProps['layout']}
          props={{ pvName: 'SIM:MODE', ...props }}
          isSelected={false}
          isEditing={false}
        />
      </PageSelectionContext.Provider>
    </WriteGate.Provider>
  );
}

const field = () => screen.getByRole('combobox');

function options(): string[] {
  fireEvent.click(field());
  return screen.queryAllByRole('option').map((o) => o.textContent ?? '');
}

function chooseAt(at: number) {
  fireEvent.click(field());
  fireEvent.click(screen.getAllByRole('option')[at]!);
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

describe('an enum combobox with labelItem', () => {
  it('offers the label item first, then the states', () => {
    show({ labelItem: 'SIM' });
    expect(options()).toEqual(['SIM', ...STATES]);
  });

  it('shows the label item in the field, not the current state', () => {
    show({ labelItem: 'SIM' });
    expect(field().textContent).toContain('SIM');
    expect(field().textContent).not.toContain('Standby');
  });

  it('shows the label item while the channel is lost', () => {
    pvState['SIM:MODE'] = { connected: false };
    show({ labelItem: 'SIM' });
    expect(field().textContent).toContain('SIM');
  });

  it('writes nothing and selects no page when the label item is chosen', async () => {
    show({ labelItem: 'SIM', selectsPage: { target: TARGET } });
    chooseAt(0);
    await flush();
    expect(runs).toEqual([]);
    expect(selections).toEqual([]);
  });

  it('writes a chosen state, then shows the label item again', async () => {
    show({ labelItem: 'SIM' });
    chooseAt(3);
    await flush();
    expect(runs).toEqual([[{ pv: 'SIM:MODE', value: 'On' }]]);
    expect(field().textContent).toContain('SIM');
    expect(field().textContent).not.toContain('On');
  });

  it('writes the current state too: the field shows the label, not the state', async () => {
    show({ labelItem: 'SIM' });
    chooseAt(2);
    await flush();
    expect(runs).toEqual([[{ pv: 'SIM:MODE', value: 'Standby' }]]);
  });

  it('does not count the label item in the selectsPage position', async () => {
    show({ labelItem: 'SIM', selectsPage: { target: TARGET } });
    chooseAt(3);
    await flush();
    expect(selections).toEqual([2]);
    expect(runs).toEqual([[{ pv: 'SIM:MODE', value: 'On' }]]);
  });

  it('shows an empty label item blank', () => {
    show({ labelItem: '' });
    expect(options()).toEqual(['', ...STATES]);
    expect(field().textContent).not.toContain('Standby');
  });

  it('without labelItem shows the state and offers only the states', () => {
    show({});
    expect(field().textContent).toContain('Standby');
    expect(options()).toEqual(STATES);
  });
});

describe('a combobox over stated items with labelItem', () => {
  it('offers the label item first and shows it in the field', () => {
    pvState['SIM:MODE'] = { connected: true, value: 'B' };
    show({ customItems: ['A', 'B'], labelItem: 'SIM' });
    expect(field().textContent).toContain('SIM');
    expect(options()).toEqual(['SIM', 'A', 'B']);
  });

  it('writes nothing for the label item and the item text for any other', async () => {
    pvState['SIM:MODE'] = { connected: true, value: 'B' };
    show({ customItems: ['A', 'B'], labelItem: 'SIM' });
    chooseAt(0);
    await flush();
    expect(runs).toEqual([]);
    chooseAt(2);
    await flush();
    expect(runs).toEqual([[{ pv: 'SIM:MODE', value: 'B' }]]);
    expect(field().textContent).toContain('SIM');
  });
});
