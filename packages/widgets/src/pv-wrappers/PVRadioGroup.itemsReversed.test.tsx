// A radio group's `itemsReversed`, caQtDM's caChoice with RowInverse
// (cachoice.cpp:168-172): the items are laid out last first. Only the order of
// drawing changes: each button stands for, writes and selects the page of the
// same state as without the flag.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest, WriteRunResult } from '../writeGate/types.js';
import type { PageScope } from '../shared/pageSelection.js';

interface Channel {
  connected: boolean;
  value: number | string;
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
      displayValue: c === undefined ? '' : String(c.value),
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

const TARGET = 'tabs-1';
const STATES = ['A', 'B', 'C'];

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
  // A value no item stands for, so that every item's click writes.
  pvState = { 'SIM:SEL': { connected: true, value: 7, enumChoices: STATES } };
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
  const Comp = W.CarbonPVRadioGroup as React.FC<WidgetRendererProps>;
  return render(
    <WriteGate.Provider value={gate}>
      <PageSelectionContext.Provider value={scope}>
        <Comp
          id="r"
          type={'PVRadioGroup' as WidgetRendererProps['type']}
          layout={{ x: 0, y: 0, width: 90, height: 120 } as WidgetRendererProps['layout']}
          props={{ pvName: 'SIM:SEL', orientation: 'vertical', ...props }}
          isSelected={false}
          isEditing={false}
        />
      </PageSelectionContext.Provider>
    </WriteGate.Provider>
  );
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/** Each drawn item's text, in drawing order, and what clicking it writes. */
async function drawnWrites(
  props: Record<string, unknown>,
  click: (text: string) => void
): Promise<Array<[string, unknown]>> {
  const { container } = show(props);
  const drawn = Array.from(
    container.querySelectorAll<HTMLElement>(
      props.variant === 'buttons' ? '[role="radio"]' : 'label'
    )
  )
    .map((el) => el.textContent ?? '')
    .filter((text) => STATES.includes(text));
  const out: Array<[string, unknown]> = [];
  for (const text of drawn) {
    runs = [];
    click(text);
    await flush();
    out.push([text, runs[0]?.[0]?.value]);
  }
  return out;
}

const clickButton = (text: string) => fireEvent.click(screen.getByRole('radio', { name: text }));
const clickRadio = (text: string) => fireEvent.click(screen.getByLabelText(text));

describe.each([
  ['caChoice buttons', { variant: 'buttons' }, clickButton],
  ['Phoebus radio', { variant: 'radio' }, clickRadio],
  ['Carbon radio group', {}, clickRadio],
] as const)('%s with itemsReversed', (_name, variant, click) => {
  it('writes the same state for each button with and without the flag', async () => {
    const plain = await drawnWrites({ ...variant }, click);
    cleanup();
    const reversed = await drawnWrites({ ...variant, itemsReversed: true }, click);
    expect(plain).toEqual([
      ['A', 0],
      ['B', 1],
      ['C', 2],
    ]);
    expect(reversed).toEqual([
      ['C', 2],
      ['B', 1],
      ['A', 0],
    ]);
  });

  it('itemsReversed false draws in the authored order', async () => {
    const plain = await drawnWrites({ ...variant, itemsReversed: false }, click);
    expect(plain.map(([text]) => text)).toEqual(['A', 'B', 'C']);
  });
});

describe('itemsReversed and the rest of an item', () => {
  it('a string channel gets the same item text written', async () => {
    pvState['SIM:SEL'] = { connected: true, value: 'none', enumChoices: undefined };
    const writes = await drawnWrites(
      { variant: 'buttons', itemsFromPV: false, items: STATES, itemsReversed: true },
      clickButton
    );
    expect(writes).toEqual([
      ['C', 'C'],
      ['B', 'B'],
      ['A', 'A'],
    ]);
  });

  it("a page sender selects the clicked item's own state", async () => {
    show({ variant: 'buttons', itemsReversed: true, selectsPage: { target: TARGET } });
    clickButton('C');
    await flush();
    clickButton('A');
    await flush();
    expect(selections).toEqual([2, 0]);
  });

  it('the live value checks its own item, wherever it is drawn', () => {
    pvState['SIM:SEL'] = { connected: true, value: 0, enumChoices: STATES };
    show({ variant: 'buttons', itemsReversed: true });
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.textContent)).toEqual(['C', 'B', 'A']);
    expect(radios[2]!.getAttribute('aria-checked')).toBe('true');
  });

  it('a state range is reversed as offered', () => {
    pvState['SIM:SEL'] = { connected: true, value: 7, enumChoices: ['A', 'B', 'C', 'D'] };
    show({ variant: 'buttons', firstState: 1, lastState: 3, itemsReversed: true });
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['D', 'C', 'B']);
  });
});
