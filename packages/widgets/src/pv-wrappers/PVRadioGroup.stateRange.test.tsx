// A radio group's state range (`firstState`..`lastState`, caQtDM's
// caRadioButton/caChoice): it offers only those states of its channel's
// choices, in both the Carbon and the Phoebus-variant paths, and writes the
// clicked item's state. A channel value outside the range checks no item.
// A ranged page sender selects the clicked state (`firstState` + position)
// plus its offset, not the position. Absent fields offer every state.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type {
  WriteGateService,
  WriteRequest,
  WriteRunResult,
  WritesState,
} from '../writeGate/types.js';
import type { PageScope } from '../shared/pageSelection.js';
import type { StagingStore } from '../staging/staging.js';

interface Channel {
  connected: boolean;
  value: number | string;
  enumChoices?: string[];
  writable?: boolean | null;
}
let pvState: Record<string, Channel> = {};
const puts: Array<[string, unknown]> = [];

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
      ...(c !== undefined && 'writable' in c ? { writable: c.writable } : {}),
      severity: 0,
      precision: 0,
      put: (v: unknown) => {
        if (address) puts.push([address, v]);
      },
    };
  },
}));

const W = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { PageSelectionContext, PageSelectionStore } = await import('../shared/pageSelection.js');
const { Staging } = await import('../staging/staging.js');

// jsdom has no scrollIntoView; Carbon's list calls it on the highlighted option.
Element.prototype.scrollIntoView ??= () => {};

const TARGET = 'tabs-1';
const WRITES_ON: WritesState = { disabled: false, reason: null };

type Answer = 'confirmed' | 'declined' | 'refused' | 'never';
let answer: Answer = 'confirmed';
let writesState: WritesState | undefined;
let runs: WriteRequest[][] = [];
let refused: string[] = [];
let order: string[] = [];

const gate: WriteGateService = {
  confirmWrites: () => false,
  writes: () => writesState ?? WRITES_ON,
  refused: (text) => void refused.push(text),
  run: (writes): Promise<WriteRunResult> => {
    order.push('write');
    runs.push([...writes]);
    if (answer === 'never') return new Promise(() => {});
    if (answer === 'declined') return Promise.resolve('declined');
    const kind = answer === 'refused' ? 'refused' : 'confirmed';
    return Promise.resolve(
      writes.map(() => ({
        outcome: kind,
        row: kind === 'confirmed' ? 'confirmed' : 'client-unknown',
        code: null,
        status: null,
        detail: kind,
        coalesced: false,
      })) as WriteRunResult
    );
  },
};

let store: InstanceType<typeof PageSelectionStore>;
let selections: Array<{ index: number; axis: string | undefined }> = [];
let scope: PageScope;

beforeEach(() => {
  pvState = {};
  puts.length = 0;
  answer = 'confirmed';
  writesState = undefined;
  runs = [];
  refused = [];
  order = [];
  selections = [];
  store = new PageSelectionStore();
  const select = store.select.bind(store);
  store.select = (instanceKey, token, nodeId, spec, index, axis) => {
    order.push('select');
    selections.push({ index, axis });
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

function renderSender(
  C: unknown,
  props: Record<string, unknown>,
  staging: StagingStore | null = null
) {
  const Comp = C as React.FC<WidgetRendererProps>;
  return render(
    <WriteGate.Provider value={gate}>
      <Staging.Provider value={staging}>
        <PageSelectionContext.Provider value={scope}>
          <Comp {...base} props={props} />
        </PageSelectionContext.Provider>
      </Staging.Provider>
    </WriteGate.Provider>
  );
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

const shown = () => store.shown('', 't', TARGET, { pages: 8, activeTab: 0 });
const sends = (extra: Record<string, unknown> = {}) => ({ target: TARGET, ...extra });

const STATES = ['S0', 'S1', 'S2', 'S3', 'S4', 'S5'];
const VARIANTS = [undefined, 'buttons', 'radio'] as const;

/** The labels of the offered items, in order. */
function offered(container: HTMLElement): string[] {
  return screen.getAllByRole('radio').map((radio) => {
    const label = radio.closest('label') ?? container.querySelector(`label[for="${radio.id}"]`);
    return (label?.textContent ?? radio.textContent ?? '').trim();
  });
}

/** Which offered items are checked. */
function checked(): boolean[] {
  return screen
    .getAllByRole('radio')
    .map((radio) =>
      radio instanceof HTMLInputElement
        ? radio.checked
        : radio.getAttribute('aria-checked') === 'true'
    );
}

describe.each(VARIANTS)('a radio group (variant %s) with a state range', (variant) => {
  const v = variant === undefined ? {} : { variant };

  it('offers only states firstState..lastState', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: STATES };
    const { container } = renderSender(W.CarbonPVRadioGroup, {
      pvName: 'SIM:MODE',
      firstState: 2,
      lastState: 4,
      ...v,
    });
    expect(offered(container)).toEqual(['S2', 'S3', 'S4']);
  });

  it('checks the item of a value inside the range', () => {
    pvState['SIM:MODE'] = { connected: true, value: 3, enumChoices: STATES };
    renderSender(W.CarbonPVRadioGroup, {
      pvName: 'SIM:MODE',
      firstState: 2,
      lastState: 4,
      ...v,
    });
    expect(checked()).toEqual([false, true, false]);
  });

  it('checks no item for a value outside the range', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: STATES };
    renderSender(W.CarbonPVRadioGroup, {
      pvName: 'SIM:MODE',
      firstState: 2,
      lastState: 4,
      ...v,
    });
    expect(checked()).toEqual([false, false, false]);
  });

  it('checks no item for a string value outside the range', () => {
    pvState['SIM:MODE'] = { connected: true, value: 'S5', enumChoices: STATES };
    renderSender(W.CarbonPVRadioGroup, {
      pvName: 'SIM:MODE',
      firstState: 2,
      lastState: 4,
      ...v,
    });
    expect(checked()).toEqual([false, false, false]);
  });

  it('with firstState 2, a click on the second offered item writes state 3 and selects page 3 + offset', async () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: STATES };
    renderSender(W.CarbonPVRadioGroup, {
      pvName: 'SIM:MODE',
      firstState: 2,
      lastState: 5,
      selectsPage: sends({ offset: 1 }),
      ...v,
    });
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    await flush();
    expect(selections.map((s) => s.index)).toEqual([4]);
    expect(shown()).toBe(4);
    expect(runs).toEqual([[{ pv: 'SIM:MODE', value: 3 }]]);
  });

  it('firstState alone offers firstState to the last choice', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: STATES };
    const { container } = renderSender(W.CarbonPVRadioGroup, {
      pvName: 'SIM:MODE',
      firstState: 3,
      ...v,
    });
    expect(offered(container)).toEqual(['S3', 'S4', 'S5']);
  });

  it('lastState alone offers the first choice to lastState', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: STATES };
    const { container } = renderSender(W.CarbonPVRadioGroup, {
      pvName: 'SIM:MODE',
      lastState: 1,
      ...v,
    });
    expect(offered(container)).toEqual(['S0', 'S1']);
  });

  it('a lastState past the last choice offers up to the last choice', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: STATES };
    const { container } = renderSender(W.CarbonPVRadioGroup, {
      pvName: 'SIM:MODE',
      firstState: 4,
      lastState: 15,
      ...v,
    });
    expect(offered(container)).toEqual(['S4', 'S5']);
  });

  it('absent fields offer every state and write the clicked position', async () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: STATES };
    const { container } = renderSender(W.CarbonPVRadioGroup, {
      pvName: 'SIM:MODE',
      selectsPage: sends(),
      ...v,
    });
    expect(offered(container)).toEqual(STATES);
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    await flush();
    expect(selections.map((s) => s.index)).toEqual([1]);
    expect(runs).toEqual([[{ pv: 'SIM:MODE', value: 1 }]]);
  });
});
