// The enum combobox's mask (`offeredStatesChannel`): bit i of the mask
// channel's integer value offers state i. Until the mask has a value the
// combobox offers what it offers without one. A current state the mask leaves
// out shows blank. The chosen state is written as without a mask, and a page
// sender selects the chosen state's position among the offered states.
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
  writable?: boolean | null;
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
      ...(c !== undefined && 'writable' in c ? { writable: c.writable } : {}),
      severity: 0,
      precision: 0,
      put: () => {},
    };
  },
}));

const W = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { PageSelectionContext, PageSelectionStore } = await import('../shared/pageSelection.js');

// jsdom has no scrollIntoView; Carbon's list calls it on the highlighted option.
Element.prototype.scrollIntoView ??= () => {};

const TARGET = 'tabs-1';
const STATES = ['Off', 'Standby', 'On', 'Fault'];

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
  pvState = {};
  runs = [];
  selections = [];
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

const base = {
  id: 'w-1',
  layout: { x: 0, y: 0, width: 240, height: 32 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function show(props: Record<string, unknown>) {
  const Comp = W.CarbonPVDropdown as React.FC<WidgetRendererProps>;
  return render(
    <WriteGate.Provider value={gate}>
      <PageSelectionContext.Provider value={scope}>
        <Comp {...base} props={props} />
      </PageSelectionContext.Provider>
    </WriteGate.Provider>
  );
}

function options(): string[] {
  fireEvent.click(screen.getByRole('combobox'));
  return screen.queryAllByRole('option').map((o) => o.textContent ?? '');
}

function choose(name: string) {
  fireEvent.click(screen.getByRole('combobox'));
  fireEvent.click(screen.getByRole('option', { name }));
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

const masked = (extra: Record<string, unknown> = {}) => ({
  pvName: 'SIM:MODE',
  offeredStatesChannel: 'SIM:MASK',
  ...extra,
});

describe('a masked enum combobox', () => {
  it('offers only the states whose bit is set', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: STATES };
    pvState['SIM:MASK'] = { connected: true, value: 0b1010 };
    show(masked());
    expect(options()).toEqual(['Standby', 'Fault']);
  });

  it('truncates a fractional mask to its integer value', () => {
    pvState['SIM:MODE'] = { connected: true, value: 1, enumChoices: STATES };
    pvState['SIM:MASK'] = { connected: true, value: 5.9 };
    show(masked());
    expect(options()).toEqual(['Off', 'On']);
  });

  it('offers every state while the mask is not connected', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: STATES };
    pvState['SIM:MASK'] = { connected: false, value: 0b0001 };
    show(masked());
    expect(options()).toEqual(STATES);
  });

  it('offers every state while the mask has no value yet', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: STATES };
    pvState['SIM:MASK'] = { connected: true };
    show(masked());
    expect(options()).toEqual(STATES);
  });

  it('still hides an empty-labelled state the mask allows', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ['A', '', 'C'] };
    pvState['SIM:MASK'] = { connected: true, value: 0b111 };
    show(masked());
    expect(options()).toEqual(['A', 'C']);
  });

  it('follows a new mask value', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: STATES };
    pvState['SIM:MASK'] = { connected: true, value: 0b0011 };
    const view = show(masked());
    expect(options()).toEqual(['Off', 'Standby']);
    fireEvent.click(screen.getByRole('combobox'));
    pvState['SIM:MASK'] = { connected: true, value: 0b1100 };
    view.rerender(
      <WriteGate.Provider value={gate}>
        <PageSelectionContext.Provider value={scope}>
          <W.CarbonPVDropdown {...base} props={masked()} />
        </PageSelectionContext.Provider>
      </WriteGate.Provider>
    );
    expect(options()).toEqual(['On', 'Fault']);
  });

  it('shows the current state when the mask offers it', () => {
    pvState['SIM:MODE'] = { connected: true, value: 1, enumChoices: STATES };
    pvState['SIM:MASK'] = { connected: true, value: 0b0010 };
    show(masked());
    expect(screen.getByRole('combobox').textContent).toContain('Standby');
  });

  it('shows blank when the current state is masked out', () => {
    pvState['SIM:MODE'] = { connected: true, value: 2, enumChoices: STATES };
    pvState['SIM:MASK'] = { connected: true, value: 0b0011 };
    show(masked());
    const field = screen.getByRole('combobox');
    expect(field.textContent).not.toContain('On');
    expect(field.textContent).not.toContain('2');
  });

  it('shows blank when a string current state is masked out', () => {
    pvState['SIM:MODE'] = { connected: true, value: 'On', enumChoices: STATES };
    pvState['SIM:MASK'] = { connected: true, value: 0b0011 };
    show(masked());
    expect(screen.getByRole('combobox').textContent).not.toContain('On');
  });

  it('writes the chosen state as without a mask', async () => {
    pvState['SIM:MODE'] = { connected: true, value: 1, enumChoices: STATES };
    pvState['SIM:MASK'] = { connected: true, value: 0b1010 };
    show(masked());
    choose('Fault');
    await flush();
    expect(runs).toHaveLength(1);
    expect(runs[0]![0]).toMatchObject({ value: 'Fault' });
  });

  it("ignores the mask channel's write access", async () => {
    pvState['SIM:MODE'] = { connected: true, value: 1, enumChoices: STATES };
    pvState['SIM:MASK'] = { connected: true, value: 0b1010, writable: false };
    show(masked({ selectsPage: { target: TARGET } }));
    choose('Fault');
    await flush();
    expect(runs).toHaveLength(1);
    expect(selections).toEqual([1]);
  });

  it('is inert with a reason when the mask offers none of the states', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: STATES };
    pvState['SIM:MASK'] = { connected: true, value: 0 };
    show(masked());
    expect(screen.getByRole('combobox').getAttribute('title')).toBe(
      'Its mask channel offers none of the states'
    );
  });
});

describe('a masked combobox page sender', () => {
  it("selects the chosen item's position among the unmasked states", () => {
    pvState['SIM:MODE'] = { connected: true, value: 1, enumChoices: STATES };
    pvState['SIM:MASK'] = { connected: true, value: 0b1010 };
    show(masked({ selectsPage: { target: TARGET } }));
    choose('Fault');
    expect(selections).toEqual([1]);
  });

  it('adds the offset to the position', () => {
    pvState['SIM:MODE'] = { connected: true, value: 1, enumChoices: STATES };
    pvState['SIM:MASK'] = { connected: true, value: 0b1101 };
    show(masked({ selectsPage: { target: TARGET, offset: 2 } }));
    choose('Fault');
    expect(selections).toEqual([4]);
  });

  it('counts an empty-labelled state the mask allows', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ['A', '', 'C', 'D'] };
    pvState['SIM:MASK'] = { connected: true, value: 0b1011 };
    show(masked({ selectsPage: { target: TARGET } }));
    choose('D');
    expect(selections).toEqual([2]);
  });

  it('counts every state while the mask has no value', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: STATES };
    pvState['SIM:MASK'] = { connected: false };
    show(masked({ selectsPage: { target: TARGET } }));
    choose('Fault');
    expect(selections).toEqual([3]);
  });
});
