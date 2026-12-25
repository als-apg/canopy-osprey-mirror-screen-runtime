// The controls that write one value, on a channel whose value is not one (an
// array, a table, an image): each is inert, says why, and writes nothing. On a
// channel that holds one value, or states no kind, they write as ever.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';
import type { PageScope } from '../shared/pageSelection.js';

interface Channel {
  value: unknown;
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
    lowerLimit: 0,
    upperLimit: 100,
    ...channel,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

// Loaded after the mock above, as the other widget tests load the widgets.
const {
  CarbonPVButton,
  CarbonPVCheckbox,
  CarbonPVRadioGroup,
  CarbonPVSlider,
  CarbonPVSpinbox,
  CarbonPVTextInput,
  CarbonPVToggle,
  PRESS_WRITES_NOTHING,
} = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { SelfDisabledContext } = await import('../writeGate/inert.js');
const { PageSelectionContext, PageSelectionStore } = await import('../shared/pageSelection.js');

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

type Act = (el: HTMLElement) => void;
interface Control {
  name: string;
  Widget: React.FC<WidgetRendererProps>;
  props: Record<string, unknown>;
  /** The element the gesture is on. */
  selector: string;
  /** The element that is inert, where it is another one. */
  inertSelector?: string;
  act: Act;
  /** Can switch a page too (`selectsPage`). */
  switchesPage?: true;
  /** What the gesture writes on a scalar channel at 0. */
  writes: number;
  reason: string;
}

const NOT_ONE_VALUE = 'Writes nothing: the channel does not hold a single value';
const typeFive: Act = (el) => {
  fireEvent.change(el, { target: { value: '5' } });
  fireEvent.keyDown(el, { key: 'Enter' });
};
const click: Act = (el) => {
  fireEvent.pointerDown(el, { button: 0, pointerId: 1 });
  fireEvent.pointerUp(el, { button: 0, pointerId: 1 });
  fireEvent.click(el, { detail: 1 });
};
const slide: Act = (el) => {
  const right = { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39, which: 39 };
  fireEvent.keyDown(el, right);
  fireEvent.keyUp(el, right);
};

const CONTROLS: Control[] = [
  {
    name: 'text entry',
    Widget: CarbonPVTextInput as React.FC<WidgetRendererProps>,
    props: { pvName: 'W' },
    selector: 'input',
    act: typeFive,
    writes: 5,
    reason: NOT_ONE_VALUE,
  },
  {
    name: 'spin box',
    Widget: CarbonPVSpinbox as React.FC<WidgetRendererProps>,
    props: { pvName: 'W' },
    selector: 'input',
    act: typeFive,
    writes: 5,
    reason: NOT_ONE_VALUE,
  },
  {
    name: 'slider',
    Widget: CarbonPVSlider as React.FC<WidgetRendererProps>,
    props: { pvName: 'W' },
    selector: '[role="slider"]',
    inertSelector: '.carbon-pv-slider',
    act: slide,
    writes: 1,
    reason: NOT_ONE_VALUE,
  },
  {
    name: 'toggle',
    Widget: CarbonPVToggle as React.FC<WidgetRendererProps>,
    props: { pvName: 'W' },
    selector: 'button',
    act: (el) => fireEvent.click(el),
    writes: 1,
    reason: NOT_ONE_VALUE,
  },
  {
    name: 'check box',
    Widget: CarbonPVCheckbox as React.FC<WidgetRendererProps>,
    props: { pvName: 'W' },
    selector: 'input',
    act: (el) => fireEvent.click(el),
    writes: 1,
    reason: NOT_ONE_VALUE,
  },
  {
    name: 'push button without a press value',
    Widget: CarbonPVButton as React.FC<WidgetRendererProps>,
    props: { controlPV: 'W', label: 'Go' },
    switchesPage: true,
    selector: 'button',
    act: click,
    writes: 1,
    reason: PRESS_WRITES_NOTHING,
  },
  {
    name: 'toggle button',
    Widget: CarbonPVButton as React.FC<WidgetRendererProps>,
    props: { controlPV: 'W', readbackPV: 'W', label: 'Go', buttonType: 'toggle' },
    switchesPage: true,
    selector: 'button',
    act: click,
    writes: 1,
    reason: NOT_ONE_VALUE,
  },
  {
    name: 'radio group',
    Widget: CarbonPVRadioGroup as React.FC<WidgetRendererProps>,
    props: { pvName: 'W', items: ['A', 'B'] },
    switchesPage: true,
    selector: 'input[value="1"]',
    act: (el) => fireEvent.click(el),
    writes: 1,
    reason: NOT_ONE_VALUE,
  },
  {
    name: 'group of choice buttons',
    Widget: CarbonPVRadioGroup as React.FC<WidgetRendererProps>,
    props: { pvName: 'W', items: ['A', 'B'], variant: 'buttons' },
    switchesPage: true,
    selector: '[role="radio"]:nth-of-type(2)',
    act: (el) => fireEvent.click(el),
    writes: 1,
    reason: NOT_ONE_VALUE,
  },
];

async function gesture(control: Control, on: Channel, scope: PageScope | null = null) {
  channel = on;
  const reasons = new Map<string, string | null>();
  const { container } = render(
    <SelfDisabledContext.Provider
      value={(key, off, reason) => void (off ? reasons.set(key, reason) : reasons.delete(key))}
    >
      <WriteGate.Provider value={gate}>
        <PageSelectionContext.Provider value={scope}>
          <control.Widget
            id="c"
            type="PVTextInput"
            layout={{ x: 0, y: 0, width: 100, height: 24 }}
            isSelected={false}
            isEditing={false}
            props={control.props}
          />
        </PageSelectionContext.Provider>
      </WriteGate.Provider>
    </SelfDisabledContext.Provider>
  );
  const el = container.querySelector(control.selector) as HTMLElement;
  control.act(el);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return {
    inert: container.querySelector(control.inertSelector ?? control.selector) as HTMLElement,
    /** Why the widget says it is off: what its host frames it read-only with. */
    told: [...reasons.values()],
    written: runs.map((run) => run.map((w) => w.value)),
  };
}

describe.each(CONTROLS)('$name', (control) => {
  it.each([
    ['waveform', [1, 2, 3]],
    ['waveform', []],
    ['table', {}],
    ['image', null],
    ['unsupported', null],
  ])('writes nothing on a channel of kind %s (%j) and says why', async (valueKind, value) => {
    const { told, written } = await gesture(control, { value, valueKind });
    expect(written).toEqual([]);
    expect(told).toEqual([control.reason]);
  });

  it('writes as ever on a scalar channel and on one that states no kind', async () => {
    for (const valueKind of ['scalar', undefined]) {
      cleanup();
      runs = [];
      const { told, written } = await gesture(control, { value: 0, valueKind });
      expect(written, String(valueKind)).toEqual([[control.writes]]);
      expect(told).toEqual([]);
    }
  });
});

it.each(CONTROLS.filter((c) => c.reason === NOT_ONE_VALUE))(
  '$name is inert and described by the reason, with no host too',
  async (control) => {
    const { inert } = await gesture(control, { value: [1, 2], valueKind: 'waveform' });
    expect(inert.getAttribute('aria-disabled')).toBe('true');
    const note = document.getElementById(inert.getAttribute('aria-describedby') ?? '');
    expect(note?.textContent).toBe(NOT_ONE_VALUE);
  }
);

it.each(CONTROLS.filter((c) => c.switchesPage))(
  'a $name that switches a page still does, and writes nothing',
  async (control) => {
    const store = new PageSelectionStore();
    const spec = { pages: 8, activeTab: 0 };
    const sender = {
      ...control,
      props: { ...control.props, selectsPage: { target: 'tabs', page: 3 } },
    };
    const { told, written } = await gesture(
      sender,
      { value: [1, 2], valueKind: 'waveform' },
      { store, instanceKey: '', token: 't', specs: new Map([['tabs', spec]]) }
    );
    expect(store.shown('', 't', 'tabs', spec)).toBe(3);
    expect(written).toEqual([]);
    expect(told).toEqual([]);
  }
);
