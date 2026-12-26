// Page senders (`selectsPage`): the radio group (Carbon and Phoebus variants),
// the enum combobox and the PV button select a page of their target container
// at every activation, re-choosing the current item included, before the write
// path and whatever becomes of the write. Only `enabled: false`, a disconnected
// stated channel and a button with no `page` select nothing. A node's
// `writesBlockedReason` makes every writer inert with the sentence; a sender
// still selects. With writes off a sender switches and attempts no write (the
// gate is not asked), as an inert writer makes none. A channel served
// `writable === false` takes no write from any sender, and every
// sender still switches: one rule for every refusal and every type. A sender
// that acts on a click is not aria-disabled; its description says that it only
// switches the page. A writer that is no sender stays inert under the denial.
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
const { Staging, createStagingStore } = await import('../staging/staging.js');

// jsdom has no scrollIntoView; Carbon's list calls it on the highlighted option.
Element.prototype.scrollIntoView ??= () => {};

const TARGET = 'tabs-1';
const REASON = 'This control is on a page caQtDM hides; its write is refused.';
const WRITES_OFF: WritesState = { disabled: true, reason: 'Writes are off for this screen' };
const WRITES_ON: WritesState = { disabled: false, reason: null };

/** The accessible description of `el`, by its aria-describedby. */
function description(el: Element): string | undefined {
  const id = el.getAttribute('aria-describedby');
  return id === null ? undefined : (document.getElementById(id)?.textContent ?? undefined);
}

/** What a sender that only switches says: its reason, then that it writes nothing. */
const ONLY_SWITCHES = (reason: string) =>
  `${reason.replace(/[.!?]$/, '')}. This control only switches the page; it writes nothing.`;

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

/** Open the combobox and choose the option named `name`. */
function choose(name: string) {
  fireEvent.click(screen.getByRole('combobox'));
  fireEvent.click(screen.getByRole('option', { name }));
}

const ENUM = ['Off', 'Standby', 'On'];

describe('a radio group sender', () => {
  it('selects the clicked state plus offset, before the write', async () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ENUM };
    renderSender(W.CarbonPVRadioGroup, {
      pvName: 'SIM:MODE',
      selectsPage: sends({ offset: 1 }),
    });
    fireEvent.click(screen.getAllByRole('radio')[2]!);
    await flush();
    expect(selections).toEqual([{ index: 3, axis: undefined }]);
    expect(shown()).toBe(3);
    expect(order).toEqual(['select', 'write']);
    expect(runs).toEqual([[{ pv: 'SIM:MODE', value: 2 }]]);
  });

  it('selects on re-choosing the current state', () => {
    pvState['SIM:MODE'] = { connected: true, value: 1, enumChoices: ENUM };
    renderSender(W.CarbonPVRadioGroup, { pvName: 'SIM:MODE', selectsPage: sends() });
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    expect(selections.map((s) => s.index)).toEqual([1]);
  });

  it.each(['buttons', 'radio'])(
    'the Phoebus %s variant selects, a re-chosen item too, with its axis',
    (variant) => {
      pvState['SIM:MODE'] = { connected: true, value: 1, enumChoices: ENUM };
      renderSender(W.CarbonPVRadioGroup, {
        pvName: 'SIM:MODE',
        variant,
        selectsPage: sends({ axis: 'row' }),
      });
      fireEvent.click(screen.getAllByRole('radio')[1]!);
      fireEvent.click(screen.getAllByRole('radio')[2]!);
      expect(selections).toEqual([
        { index: 1, axis: 'row' },
        { index: 2, axis: 'row' },
      ]);
    }
  );

  it('writable false still switches, writes nothing and says it only switches', async () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ENUM, writable: false };
    renderSender(W.CarbonPVRadioGroup, { pvName: 'SIM:MODE', selectsPage: sends() });
    const radio = screen.getAllByRole('radio')[2]!;
    // An acting sender keeps its sender look: not aria-disabled, no not-allowed cue.
    expect(radio.getAttribute('aria-disabled')).toBeNull();
    expect(radio.closest('[data-canopy-not-writable]')).toBeNull();
    expect(description(radio)).toBe(ONLY_SWITCHES('The channel does not accept writes'));
    fireEvent.click(radio);
    await flush();
    expect(shown()).toBe(2);
    expect(runs).toEqual([]);
    expect(puts).toEqual([]);
    expect(refused).toEqual([]);
  });

  it('with writes off it switches, asks no gate, and says it only switches', async () => {
    writesState = WRITES_OFF;
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ENUM };
    const { container } = renderSender(W.CarbonPVRadioGroup, {
      pvName: 'SIM:MODE',
      selectsPage: sends(),
    });
    const radio = screen.getAllByRole('radio')[2]!;
    expect(radio.getAttribute('aria-disabled')).toBeNull();
    expect(description(radio)).toBe(ONLY_SWITCHES(WRITES_OFF.reason!));
    expect(
      container.querySelector(`[title="${ONLY_SWITCHES(WRITES_OFF.reason!)}"]`)
    ).not.toBeNull();
    fireEvent.click(radio);
    await flush();
    expect(shown()).toBe(2);
    expect(runs).toEqual([]);
    expect(refused).toEqual([]);
  });

  it.each(['buttons', 'radio'])(
    'as a Phoebus %s, with writes off it switches and asks no gate',
    async (variant) => {
      writesState = WRITES_OFF;
      pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ENUM };
      renderSender(W.CarbonPVRadioGroup, { pvName: 'SIM:MODE', variant, selectsPage: sends() });
      const radio = screen.getAllByRole('radio')[2]!;
      expect(radio.getAttribute('aria-disabled')).toBeNull();
      expect(description(radio)).toBe(ONLY_SWITCHES(WRITES_OFF.reason!));
      fireEvent.click(radio);
      await flush();
      expect(shown()).toBe(2);
      expect(runs).toEqual([]);
      expect(refused).toEqual([]);
    }
  );

  it('a disconnected sender, which does not act, stays aria-disabled with writes off', () => {
    writesState = WRITES_OFF;
    pvState['SIM:MODE'] = { connected: false, value: 0, enumChoices: ENUM };
    renderSender(W.CarbonPVRadioGroup, {
      pvName: 'SIM:MODE',
      variant: 'buttons',
      selectsPage: sends(),
    });
    const radio = screen.getAllByRole('radio')[2]!;
    expect(radio.getAttribute('aria-disabled')).toBe('true');
    expect(description(radio)).toBe(WRITES_OFF.reason);
  });

  it('disabled (enabled false) selects nothing and writes nothing', async () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ENUM };
    renderSender(W.CarbonPVRadioGroup, {
      pvName: 'SIM:MODE',
      enabled: false,
      selectsPage: sends(),
    });
    fireEvent.click(screen.getAllByRole('radio')[2]!);
    await flush();
    expect(selections).toEqual([]);
    expect(runs).toEqual([]);
  });

  it('a disconnected sender selects nothing', () => {
    pvState['SIM:MODE'] = { connected: false, value: 0, enumChoices: ENUM };
    renderSender(W.CarbonPVRadioGroup, {
      pvName: 'SIM:MODE',
      variant: 'buttons',
      selectsPage: sends(),
    });
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    expect(selections).toEqual([]);
  });
});

describe('a combobox sender', () => {
  it('selects the chosen position, a declined write notwithstanding', async () => {
    answer = 'declined';
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ENUM };
    renderSender(W.CarbonPVDropdown, { pvName: 'SIM:MODE', selectsPage: sends() });
    choose('On');
    await flush();
    expect(shown()).toBe(2);
    expect(order).toEqual(['select', 'write']);
  });

  it('counts the position over every state, empty labels included', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ['A', '', 'C'] };
    renderSender(W.CarbonPVDropdown, {
      pvName: 'SIM:MODE',
      selectsPage: sends({ offset: 1 }),
    });
    choose('C');
    expect(selections.map((s) => s.index)).toEqual([3]);
  });

  it('with no mask, still hides an empty-labelled state', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ['A', '', 'C'] };
    renderSender(W.CarbonPVDropdown, { pvName: 'SIM:MODE', selectsPage: sends() });
    fireEvent.click(screen.getByRole('combobox'));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['A', 'C']);
  });

  it('selects on re-choosing the current item', () => {
    pvState['SIM:MODE'] = { connected: true, value: 1, enumChoices: ENUM };
    renderSender(W.CarbonPVDropdown, { pvName: 'SIM:MODE', selectsPage: sends() });
    choose('Standby');
    expect(selections.map((s) => s.index)).toEqual([1]);
  });

  it('selects by keyboard: Enter on the open list', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ENUM };
    renderSender(W.CarbonPVDropdown, { pvName: 'SIM:MODE', selectsPage: sends() });
    const field = screen.getByRole('combobox');
    fireEvent.click(field);
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    const active = field.getAttribute('aria-activedescendant');
    expect(active).toBeTruthy();
    const at = screen.getAllByRole('option').findIndex((o) => o.id === active);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(selections.map((s) => s.index)).toEqual([at]);
  });

  it.each([
    ['true', true],
    ['null', null],
    ['absent', undefined],
  ] as const)('writable %s switches', (_, writable) => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ENUM };
    if (writable !== undefined) pvState['SIM:MODE'].writable = writable;
    renderSender(W.CarbonPVDropdown, { pvName: 'SIM:MODE', selectsPage: sends() });
    choose('On');
    expect(shown()).toBe(2);
  });

  it('a choice selects, then writes, once and in the one act', async () => {
    // The library reports the choice only after the selection re-renders; a
    // switch that leaves the combobox's page would unmount it first.
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ENUM };
    renderSender(W.CarbonPVDropdown, { pvName: 'SIM:MODE', selectsPage: sends() });
    choose('On');
    expect(order).toEqual(['select', 'write']);
    await flush();
    expect(runs).toHaveLength(1);
  });

  it('with writes off it switches, asks no gate, and says it only switches', async () => {
    writesState = WRITES_OFF;
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ENUM };
    renderSender(W.CarbonPVDropdown, { pvName: 'SIM:MODE', selectsPage: sends() });
    const field = screen.getByRole('combobox');
    expect(field.getAttribute('aria-disabled')).toBeNull();
    expect(field.getAttribute('title')).toBe(ONLY_SWITCHES(WRITES_OFF.reason!));
    expect(description(field)).toBe(ONLY_SWITCHES(WRITES_OFF.reason!));
    choose('On');
    await flush();
    expect(shown()).toBe(2);
    expect(runs).toEqual([]);
    expect(refused).toEqual([]);
  });

  it('a stated-items sender with writes off switches and asks no gate', async () => {
    writesState = WRITES_OFF;
    pvState['SIM:MODE'] = { connected: true, value: 'Off' };
    renderSender(W.CarbonPVDropdown, {
      pvName: 'SIM:MODE',
      customItems: ENUM,
      selectsPage: sends(),
    });
    expect(screen.getByRole('combobox').getAttribute('aria-disabled')).toBeNull();
    choose('On');
    await flush();
    expect(shown()).toBe(2);
    expect(runs).toEqual([]);
    expect(refused).toEqual([]);
  });

  it('disabled selects nothing', () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ENUM };
    renderSender(W.CarbonPVDropdown, {
      pvName: 'SIM:MODE',
      enabled: false,
      selectsPage: sends(),
    });
    fireEvent.click(screen.getByRole('combobox'));
    for (const option of screen.queryAllByRole('option')) fireEvent.click(option);
    expect(selections).toEqual([]);
  });
});

describe('a PV button sender', () => {
  it('its description is a sentence of its own: the reason starts with a capital', () => {
    writesState = { disabled: true, reason: 'writes are off for Simulator' };
    pvState['SIM:GO'] = { connected: true, value: 0 };
    renderSender(W.CarbonPVButton, {
      controlPV: 'SIM:GO',
      label: 'Go',
      selectsPage: sends({ page: 1 }),
    });
    expect(description(screen.getByRole('button', { name: 'Go' }))).toBe(
      'Writes are off for Simulator. This control only switches the page; it writes nothing.'
    );
  });

  it('selects its page under a refusing gate', async () => {
    answer = 'refused';
    pvState['SIM:GO'] = { connected: true, value: 0 };
    renderSender(W.CarbonPVButton, {
      controlPV: 'SIM:GO',
      label: 'Go',
      selectsPage: sends({ page: 4 }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    await flush();
    expect(shown()).toBe(4);
    expect(order).toEqual(['select', 'write']);
  });

  it('a pointer click selects at the click, just before its write, not at pointerdown', async () => {
    // The click writes; a selection at pointerdown could take the button's
    // own page away before the click arrives (caQtDM writes, then switches).
    pvState['SIM:GO'] = { connected: true, value: 0 };
    renderSender(W.CarbonPVButton, {
      controlPV: 'SIM:GO',
      label: 'Go',
      pressValue: 5,
      selectsPage: sends({ page: 5 }),
    });
    const button = screen.getByRole('button', { name: 'Go' });
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
    expect(selections).toEqual([]);
    fireEvent.click(button, { detail: 1 });
    await flush();
    expect(selections.map((s) => s.index)).toEqual([5]);
    expect(runs).toHaveLength(1);
    expect(order).toEqual(['select', 'write']);
  });

  it('selects at the press even when the confirm dialog never resolves', async () => {
    answer = 'never';
    pvState['SIM:GO'] = { connected: true, value: 0 };
    renderSender(W.CarbonPVButton, {
      controlPV: 'SIM:GO',
      label: 'Go',
      pressValue: 1,
      releaseValue: 0,
      confirmWrites: true,
      selectsPage: sends({ page: 2 }),
    });
    const button = screen.getByRole('button', { name: 'Go' });
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
    // The click after the pointer press neither selects nor writes again.
    fireEvent.click(button, { detail: 1 });
    await flush();
    expect(selections.map((s) => s.index)).toEqual([2]);
    expect(runs).toHaveLength(1);
  });

  it.each([{}, { pressValue: 5 }, { writesOnPress: false }])(
    'a toggle has no press and no release: with a releaseValue and %j a click writes its toggle value at most',
    async (extra) => {
      const props = {
        controlPV: 'SIM:GO',
        readbackPV: 'SIM:GO',
        label: 'Go',
        buttonType: 'toggle',
        releaseValue: 7,
        ...extra,
      };
      for (const selectsPage of [undefined, sends({ page: 2 })]) {
        pvState['SIM:GO'] = { connected: true, value: 0 };
        order = [];
        runs = [];
        selections = [];
        const view = renderSender(W.CarbonPVButton, { ...props, selectsPage });
        const button = screen.getByRole('button', { name: 'Go' });
        fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
        fireEvent.pointerUp(window, { button: 0, pointerId: 1 });
        await flush();
        expect(order).toEqual([]);
        fireEvent.click(button, { detail: 1 });
        await flush();
        expect(runs).toEqual('writesOnPress' in extra ? [] : [[{ pv: 'SIM:GO', value: 1 }]]);
        expect(selections.map((s) => s.index)).toEqual(selectsPage === undefined ? [] : [2]);
        view.unmount();
      }
    }
  );

  it('a toggle whose readback is lost still selects, and writes nothing', async () => {
    pvState = {
      'SIM:GO': { connected: true, value: 1 },
      'SIM:RB': { connected: false, value: 1 },
    };
    renderSender(W.CarbonPVButton, {
      controlPV: 'SIM:GO',
      readbackPV: 'SIM:RB',
      label: 'Go',
      buttonType: 'toggle',
      selectsPage: sends({ page: 2 }),
    });
    const button = screen.getByRole('button', { name: 'Go' });
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(description(button)).toBe(
      ONLY_SWITCHES('The current state is not known, so it cannot be switched')
    );
    fireEvent.click(button, { detail: 1 });
    await flush();
    expect(shown()).toBe(2);
    expect(runs).toEqual([]);
    expect(puts).toEqual([]);
  });

  it('a button without page selects nothing (and still writes)', async () => {
    pvState['SIM:GO'] = { connected: true, value: 0 };
    renderSender(W.CarbonPVButton, { controlPV: 'SIM:GO', label: 'Go', selectsPage: sends() });
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    await flush();
    expect(selections).toEqual([]);
    expect(runs).toHaveLength(1);
  });

  it('a channel-less button with page switches', () => {
    renderSender(W.CarbonPVButton, { label: 'Page 3', selectsPage: sends({ page: 3 }) });
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }));
    expect(shown()).toBe(3);
    expect(runs).toEqual([]);
  });

  it('a disconnected button selects nothing', () => {
    pvState['SIM:GO'] = { connected: false, value: 0 };
    renderSender(W.CarbonPVButton, {
      controlPV: 'SIM:GO',
      label: 'Go',
      selectsPage: sends({ page: 3 }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(selections).toEqual([]);
  });

  it.each([
    ['true', true],
    ['null', null],
    ['absent', undefined],
  ] as const)('writable %s switches', (_, writable) => {
    pvState['SIM:GO'] = { connected: true, value: 0 };
    if (writable !== undefined) pvState['SIM:GO'].writable = writable;
    renderSender(W.CarbonPVButton, {
      controlPV: 'SIM:GO',
      label: 'Go',
      selectsPage: sends({ page: 5 }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(shown()).toBe(5);
  });

  it('with writes off it switches, asks no gate, and says it only switches', async () => {
    writesState = WRITES_OFF;
    pvState['SIM:GO'] = { connected: true, value: 0 };
    renderSender(W.CarbonPVButton, {
      controlPV: 'SIM:GO',
      label: 'Go',
      selectsPage: sends({ page: 1 }),
    });
    const button = screen.getByRole('button', { name: 'Go' });
    expect(button.getAttribute('title')).toBe(ONLY_SWITCHES(WRITES_OFF.reason!));
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(description(button)).toBe(ONLY_SWITCHES(WRITES_OFF.reason!));
    fireEvent.click(button);
    await flush();
    expect(shown()).toBe(1);
    expect(runs).toEqual([]);
    expect(refused).toEqual([]);
  });

  it('a momentary button sender with writes off switches and asks no gate', async () => {
    writesState = WRITES_OFF;
    pvState['SIM:GO'] = { connected: true, value: 0 };
    renderSender(W.CarbonPVButton, {
      controlPV: 'SIM:GO',
      label: 'Go',
      pressValue: 1,
      releaseValue: 0,
      selectsPage: sends({ page: 3 }),
    });
    const button = screen.getByRole('button', { name: 'Go' });
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(window, { pointerId: 1 });
    await flush();
    expect(shown()).toBe(3);
    expect(runs).toEqual([]);
    expect(refused).toEqual([]);
  });

  it('with writes off and writable false, it switches, writes nothing, and says writes are off', async () => {
    writesState = WRITES_OFF;
    pvState['SIM:GO'] = { connected: true, value: 0, writable: false };
    renderSender(W.CarbonPVButton, {
      controlPV: 'SIM:GO',
      label: 'Go',
      selectsPage: sends({ page: 1 }),
    });
    const button = screen.getByRole('button', { name: 'Go' });
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(description(button)).toBe(ONLY_SWITCHES(WRITES_OFF.reason!));
    fireEvent.click(button);
    await flush();
    expect(shown()).toBe(1);
    expect(runs).toEqual([]);
    expect(puts).toEqual([]);
  });

  it('disabled selects nothing and writes nothing', async () => {
    pvState['SIM:GO'] = { connected: true, value: 0 };
    renderSender(W.CarbonPVButton, {
      controlPV: 'SIM:GO',
      label: 'Go',
      enabled: false,
      selectsPage: sends({ page: 1 }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    await flush();
    expect(selections).toEqual([]);
    expect(runs).toEqual([]);
  });

  it('outside a screen renderer, a sender selects nothing and still writes', async () => {
    pvState['SIM:GO'] = { connected: true, value: 0 };
    const Comp = W.CarbonPVButton as React.FC<WidgetRendererProps>;
    render(
      <WriteGate.Provider value={gate}>
        <Comp
          {...base}
          props={{ controlPV: 'SIM:GO', label: 'Go', selectsPage: sends({ page: 1 }) }}
        />
      </WriteGate.Provider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    await flush();
    expect(selections).toEqual([]);
    expect(runs).toHaveLength(1);
  });
});

describe('writesBlockedReason', () => {
  it('a non-sender writer renders inert with the reason', async () => {
    pvState['SIM:GO'] = { connected: true, value: 0 };
    renderSender(W.CarbonPVButton, {
      controlPV: 'SIM:GO',
      label: 'Go',
      writesBlockedReason: REASON,
    });
    const button = screen.getByRole('button', { name: 'Go' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('title')).toBe(REASON);
    const described = document.getElementById(button.getAttribute('aria-describedby')!);
    expect(described?.textContent).toBe(REASON);
    fireEvent.click(button);
    fireEvent.click(button);
    await flush();
    expect(runs).toEqual([]);
    // Inert: a click says nothing.
    expect(refused).toEqual([]);
  });

  it('comes ahead of writes off as the reason shown', () => {
    writesState = WRITES_OFF;
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ENUM };
    renderSender(W.CarbonPVDropdown, { pvName: 'SIM:MODE', writesBlockedReason: REASON });
    expect(screen.getByRole('combobox').getAttribute('title')).toBe(REASON);
  });

  it('applies on a loc:// channel', async () => {
    pvState['loc://mode'] = { connected: true, value: 0, enumChoices: ENUM };
    renderSender(W.CarbonPVRadioGroup, {
      pvName: 'loc://mode',
      variant: 'buttons',
      writesBlockedReason: REASON,
    });
    const radio = screen.getAllByRole('radio')[2]!;
    expect(radio.getAttribute('title')).toBe(REASON);
    fireEvent.click(radio);
    await flush();
    expect(puts).toEqual([]);
  });

  it('a staging entry refuses to stage', async () => {
    pvState['SIM:SP'] = { connected: true, value: 1 };
    const staging = createStagingStore();
    const { container } = renderSender(
      W.CarbonPVTextInput,
      { pvName: 'SIM:SP', stage: 'view', writesBlockedReason: REASON },
      staging
    );
    const input = container.querySelector('input') as HTMLInputElement;
    expect(input.getAttribute('title')).toBe(REASON);
    fireEvent.change(input, { target: { value: '2' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await flush();
    expect(staging.list('view')).toEqual([]);
    expect(runs).toEqual([]);
  });

  it('a sender with the reason still switches, and writes and says nothing', async () => {
    pvState['SIM:MODE'] = { connected: true, value: 0, enumChoices: ENUM };
    renderSender(W.CarbonPVRadioGroup, {
      pvName: 'SIM:MODE',
      writesBlockedReason: REASON,
      selectsPage: sends(),
    });
    fireEvent.click(screen.getAllByRole('radio')[2]!);
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    await flush();
    expect(shown()).toBe(1);
    expect(runs).toEqual([]);
    expect(puts).toEqual([]);
    // As the plain writer with the reason: no message, on no click.
    expect(refused).toEqual([]);
  });

  it('a button sender with the reason switches too', async () => {
    pvState['SIM:GO'] = { connected: true, value: 0 };
    renderSender(W.CarbonPVButton, {
      controlPV: 'SIM:GO',
      label: 'Go',
      writesBlockedReason: REASON,
      selectsPage: sends({ page: 6 }),
    });
    const button = screen.getByRole('button', { name: 'Go' });
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(button.getAttribute('title')).toBe(ONLY_SWITCHES(REASON));
    expect(description(button)).toBe(ONLY_SWITCHES(REASON));
    fireEvent.click(button);
    fireEvent.click(button);
    await flush();
    expect(shown()).toBe(6);
    expect(runs).toEqual([]);
    expect(refused).toEqual([]);
  });
});

/** Every sender type, each as a screen draws it, and how an operator picks the third state. */
const SENDERS: Array<[string, unknown, Record<string, unknown>, () => void]> = [
  ['a Carbon radio group', W.CarbonPVRadioGroup, { pvName: 'SIM:MODE' }, pickRadio],
  [
    'a Phoebus buttons choice',
    W.CarbonPVRadioGroup,
    { pvName: 'SIM:MODE', variant: 'buttons' },
    pickRadio,
  ],
  [
    'a Phoebus radio choice',
    W.CarbonPVRadioGroup,
    { pvName: 'SIM:MODE', variant: 'radio' },
    pickRadio,
  ],
  ['an enum combobox', W.CarbonPVDropdown, { pvName: 'SIM:MODE' }, () => choose('On')],
  [
    'a stated-items combobox',
    W.CarbonPVDropdown,
    { pvName: 'SIM:MODE', customItems: ENUM },
    () => choose('On'),
  ],
  [
    'a PV button',
    W.CarbonPVButton,
    { controlPV: 'SIM:MODE', label: 'Go', pressValue: '2' },
    pickButton,
  ],
];
function pickRadio() {
  fireEvent.click(screen.getAllByRole('radio')[2]!);
}
function pickButton() {
  fireEvent.click(screen.getByRole('button', { name: 'Go' }));
}
/** The control an operator acts on, of whichever type is rendered. */
function control(): HTMLElement {
  return (
    screen.queryAllByRole('radio')[2] ??
    screen.queryByRole('combobox') ??
    screen.getByRole('button', { name: 'Go' })
  );
}
const denied = (stated: boolean) =>
  (pvState['SIM:MODE'] = {
    connected: true,
    value: stated ? 'Off' : 0,
    enumChoices: ENUM,
    writable: false,
  });

describe('a channel that denies writes: a page sender always switches, one rule for every type', () => {
  it.each(SENDERS)(
    '%s switches, is not framed, says it only switches, and writes nothing',
    async (_, C, props, pick) => {
      denied('customItems' in props);
      const page = C === W.CarbonPVButton ? { page: 2 } : {};
      renderSender(C, { ...props, selectsPage: sends(page) });
      const el = control();
      expect(el.getAttribute('aria-disabled')).toBeNull();
      expect(el.closest('[data-canopy-not-writable]')).toBeNull();
      expect(description(el)).toBe(ONLY_SWITCHES('The channel does not accept writes'));
      pick();
      await flush();
      expect(shown()).toBe(2);
      expect(runs).toEqual([]);
      expect(puts).toEqual([]);
      expect(refused).toEqual([]);
    }
  );

  it.each(SENDERS)(
    '%s that is no page sender stays inert and writes nothing',
    async (_, C, props, pick) => {
      denied('customItems' in props);
      renderSender(C, props);
      const el = control();
      expect(el.closest('[data-canopy-not-writable]')).not.toBeNull();
      expect(el.getAttribute('title') ?? description(el)).toBe(
        'The channel does not accept writes'
      );
      try {
        pick();
      } catch {
        // A combobox that offers no list: nothing to pick.
      }
      await flush();
      expect(selections).toEqual([]);
      expect(runs).toEqual([]);
      expect(puts).toEqual([]);
    }
  );
});
