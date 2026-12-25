// The controls that write one value, on a channel whose value is not one (an
// array, a table, an image) or whose source states no kind: each is inert, says
// why, and writes nothing. On a channel that holds one value they write, and so
// they do on a local channel nothing has written yet.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';
import type { PageScope } from '../shared/pageSelection.js';

interface Channel {
  connected?: boolean;
  value: unknown;
  enumChoices?: string[];
  valueKind?: string | null | undefined;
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
  CarbonPVDropdown,
  CarbonPVRadioGroup,
  CarbonPVScrollbar,
  CarbonPVSlider,
  CarbonPVSpinbox,
  CarbonPVTextInput,
  CarbonPVToggle,
  PRESS_WRITES_NOTHING,
} = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { SelfDisabledContext } = await import('../writeGate/inert.js');
const { PageSelectionContext, PageSelectionStore } = await import('../shared/pageSelection.js');

// jsdom has no scrollIntoView; Carbon's list calls it on the highlighted option.
Element.prototype.scrollIntoView ??= () => {};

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
const KIND_NOT_STATED = 'Writes nothing: the kind of value the channel holds is not known';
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
  ...(['per-digit', 'selected-digit'] as const).map(
    (digitStepping): Control => ({
      name: `digit wheel (${digitStepping})`,
      Widget: CarbonPVSpinbox as React.FC<WidgetRendererProps>,
      props: { pvName: 'W', digitStepping, integerDigits: 1, decimalDigits: 0 },
      selector: 'button[aria-label^="Increase"]',
      inertSelector: '.carbon-pv-digit-wheel',
      act: (el) => {
        // One pair of arrows steps the selected digit: select it first.
        const digit = el.closest('.carbon-pv-digit-wheel')!.querySelector('[data-digit]')!;
        fireEvent.mouseDown(digit, { button: 0 });
        fireEvent.mouseUp(digit, { button: 0 });
        fireEvent.mouseDown(el, { button: 0 });
        fireEvent.mouseUp(el, { button: 0 });
        fireEvent.click(el, { button: 0 });
      },
      writes: 1,
      reason: NOT_ONE_VALUE,
    })
  ),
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
    name: 'scrollbar',
    Widget: CarbonPVScrollbar as React.FC<WidgetRendererProps>,
    props: { pvName: 'W' },
    selector: '[role="scrollbar"]',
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

  it('writes as ever on a scalar channel', async () => {
    const { told, written } = await gesture(control, { value: 0, valueKind: 'scalar' });
    expect(written).toEqual([[control.writes]]);
    expect(told).toEqual([]);
  });

  it.each([[undefined], [null]])(
    'writes nothing where the source states no kind (%s) and says why',
    async (valueKind) => {
      const { told, written } = await gesture(control, { value: 0, valueKind });
      expect(written).toEqual([]);
      expect(told).toEqual([
        control.reason === PRESS_WRITES_NOTHING ? PRESS_WRITES_NOTHING : KIND_NOT_STATED,
      ]);
    }
  );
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

describe('a channel whose source states no kind', () => {
  const NO_KIND: Channel = { value: 0 };
  const button = CONTROLS.find((c) => c.name === 'push button without a press value')!;

  it.each([
    [{ pressValue: 2 }],
    [{ pressValue: '2' }],
    [{ pressValue: 'RESET' }],
    [{ pressValue: 1, releaseValue: 0 }],
    [{ writesOnPress: false, releaseValue: 'RESET' }],
    [{ bit: 3 }],
    [{ bit: 3, buttonType: 'toggle' }],
  ])('takes nothing from a button with %j', async (props) => {
    const control = { ...button, props: { ...button.props, ...props } };
    expect((await gesture(control, NO_KIND)).written).toEqual([]);
  });

  it.each(CONTROLS.filter((c) => c.name === 'toggle' || c.name === 'check box'))(
    'takes no bit from a $name',
    async (control) => {
      const onBit = { ...control, props: { ...control.props, bit: 3 } };
      expect((await gesture(onBit, NO_KIND)).written).toEqual([]);
    }
  );

  it('takes no state from a check box with values of its own', async () => {
    const control = CONTROLS.find((c) => c.name === 'check box')!;
    const states = { ...control, props: { ...control.props, onValue: 'On', offValue: 'Off' } };
    expect((await gesture(states, NO_KIND)).written).toEqual([]);
  });

  it.each([
    ['of the screen', { customItems: ['A', 'B'] }, {}],
    ["of the channel's states", {}, { enumChoices: ['A', 'B'] }],
  ])('and an array take no choice from a drop-down %s', async (_, props, facts) => {
    const control: Control = {
      name: 'drop-down',
      Widget: CarbonPVDropdown as React.FC<WidgetRendererProps>,
      props: { pvName: 'W', ...props },
      selector: '[role="combobox"]',
      act: (el) => {
        fireEvent.click(el);
        const option = [...document.querySelectorAll('[role="option"]')].at(-1);
        if (option !== undefined) fireEvent.click(option);
      },
      writes: 0,
      reason: KIND_NOT_STATED,
    };
    for (const [on, reason] of [
      [NO_KIND, KIND_NOT_STATED],
      [{ value: [1, 2], valueKind: 'waveform' }, NOT_ONE_VALUE],
      [{ value: {}, valueKind: 'table' }, NOT_ONE_VALUE],
    ] as const) {
      const { inert, told, written } = await gesture(control, { ...on, ...facts });
      expect(written).toEqual([]);
      expect(told).toEqual([reason]);
      expect(inert.getAttribute('aria-disabled')).toBe('true');
      cleanup();
    }
    // The positive control: the same gesture on a channel of states writes.
    const states = { value: 0, valueKind: 'enum', enumChoices: ['A', 'B'] };
    expect((await gesture(control, states)).written).toHaveLength(1);
  });

  it('a button on a channel that is not connected is not one: the write path answers it', async () => {
    const { told, written } = await gesture(button, { value: 0, connected: false });
    expect(written).toEqual([[1]]);
    expect(told).toEqual([]);
  });
});

describe('a channel that holds text or a state', () => {
  const NOT_A_NUMBER = 'Writes nothing: the channel does not hold a number';
  const STATES = ['Off', 'Standby', 'On', 'Fault'];
  const TEXT_AND_STATES: [string, Channel][] = [
    ['a string channel', { value: 'RUN', valueKind: 'string' }],
    ['a string channel holding a number text', { value: '2', valueKind: 'string' }],
    ['an enum channel', { value: 2, valueKind: 'enum', enumChoices: STATES }],
    ['an enum channel with no labels', { value: 2, valueKind: 'enum' }],
  ];
  const named = (...names: string[]) => CONTROLS.filter((c) => names.includes(c.name));
  const wheels = CONTROLS.filter((c) => c.name.startsWith('digit wheel'));

  describe.each([...named('slider', 'spin box', 'scrollbar'), ...wheels])('a $name', (control) => {
    it.each(TEXT_AND_STATES)('writes nothing on %s and says why', async (_, on) => {
      const { inert, told, written } = await gesture(control, on);
      expect(written).toEqual([]);
      expect(told).toEqual([NOT_A_NUMBER]);
      expect(inert.getAttribute('aria-disabled')).toBe('true');
    });
  });

  it.each([
    ['the arrow of a spin box', 'spin box', 'button[aria-label="Increase"]'],
    ['the arrow of a scrollbar', 'scrollbar', 'button[aria-label="Increase"]'],
  ])('takes nothing from %s', async (_, name, selector) => {
    const control = { ...named(name)[0]!, selector, act: (el: HTMLElement) => fireEvent.click(el) };
    for (const [, on] of TEXT_AND_STATES)
      expect((await gesture(control as Control, on)).written).toEqual([]);
  });

  it.each(named('toggle button', 'check box', 'toggle'))(
    'takes 1 and 0 from a $name on an enum channel',
    async (control) => {
      const at = (value: number): Channel => ({ value, valueKind: 'enum', enumChoices: STATES });
      expect((await gesture(control, at(0))).written).toEqual([[1]]);
      cleanup();
      runs = [];
      const { told, written } = await gesture(control, at(1));
      expect(written).toEqual([[0]]);
      expect(told).toEqual([]);
    }
  );
});
