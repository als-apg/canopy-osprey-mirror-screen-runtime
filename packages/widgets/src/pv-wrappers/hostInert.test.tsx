// A host-set inert reason (the `writesInert` prop) alone makes each writing
// control inert: `aria-disabled`, the reason as its hover and accessible
// description, still a focus stop, and neither its write key nor a pointer
// press writes anything. Its channel is live and the gate accepts writes, so
// the prop is the only thing that stops the write. Without the prop the same
// key and press write, as they always have.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';

const puts: Record<string, unknown[]> = {};
let pvState: Record<
  string,
  { value: number | string | number[]; enumChoices?: string[]; valueKind?: string }
> = {};

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => {
    const state = address ? pvState[address] : undefined;
    return {
      address: address ?? '',
      connected: state !== undefined,
      value: state?.value,
      displayValue: String(state?.value ?? ''),
      enumChoices: state?.enumChoices,
      valueKind:
        state?.valueKind ??
        (state?.enumChoices ? 'enum' : typeof state?.value === 'string' ? 'string' : 'scalar'),
      severity: 0,
      precision: 0,
      put: (v: unknown) => {
        if (address) (puts[address] ??= []).push(v);
      },
    };
  },
}));

const W = await import('./CarbonWidgets.js');
const { WaveformTable } = await import('../tables/WaveformTable.js');
const { LiveImage } = await import('../image/LiveImage.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { WRITES_INERT_PROP } = await import('../writeGate/inert.js');

let runs: WriteRequest[][] = [];
const LIVE = Object.freeze({ disabled: false, reason: null });
const gate: WriteGateService = {
  confirmWrites: () => false,
  writes: () => LIVE,
  subscribeWrites: () => () => {},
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

// jsdom scrolls nothing; Carbon's list scrolls its highlighted item into view.
Element.prototype.scrollIntoView ??= () => {};

// jsdom has no PointerEvent: a mouse event carries the pointer's position.
if (!('PointerEvent' in window)) {
  Object.assign(window, { PointerEvent: MouseEvent });
}

afterEach(cleanup);
beforeEach(() => {
  for (const k of Object.keys(puts)) delete puts[k];
  pvState = {
    'SIM:SP': { value: 5 },
    'SIM:EN': { value: 0 },
    'SIM:MODE': { value: 'A' },
    'SIM:ENUM': { value: 0, enumChoices: ['Off', 'On'] },
    'SIM:SEL': { value: 0 },
    'SIM:WAVE': { value: [1, 2, 3, 4], valueKind: 'waveform' },
    'SIM:IMG': { value: [0, 1, 2, 3] },
    'SIM:IMG:W': { value: 2 },
    'SIM:IMG:H': { value: 2 },
    'SIM:ROI:X': { value: 0 },
    'SIM:ROI:Y': { value: 0 },
    'SIM:ROI:W': { value: 0 },
    'SIM:ROI:H': { value: 0 },
  };
  runs = [];
});

const REASON = 'Awaiting the visibility rule';

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/** The text of the node `el` names as its description. */
function description(el: Element): string | null {
  const ids = el.getAttribute('aria-describedby');
  if (ids === null) return null;
  return ids
    .split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
}

/** `el` is inert with the reason as hover and description, and still a focus stop. */
function expectInert(el: HTMLElement, hover: Element = el) {
  expect(el.getAttribute('aria-disabled')).toBe('true');
  expect(hover.getAttribute('title')).toBe(REASON);
  expect(description(el)).toBe(REASON);
  expect(el.hasAttribute('disabled')).toBe(false);
  el.focus();
  expect(document.activeElement).toBe(el);
}

/** Focuses `el` as the keyboard reaches it and presses `key` on it. */
function press(el: HTMLElement, key: string) {
  el.focus();
  const code = { Enter: 13, ' ': 32, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[key];
  fireEvent.keyDown(document.activeElement ?? el, { key, code: key, keyCode: code, which: code });
  fireEvent.keyUp(document.activeElement ?? el, { key, code: key, keyCode: code, which: code });
}

interface Case {
  name: string;
  C: unknown;
  props: Record<string, unknown>;
  /** The control's focus stop, which is inert; and where its hover is, when elsewhere. */
  focus: () => HTMLElement;
  hover?: () => Element;
  /** What the keyboard does to write. */
  key: (el: HTMLElement) => void;
  /** What the pointer does to write, where it can. */
  pointer?: () => void;
}

const CASES: Case[] = [
  {
    name: 'text input',
    C: W.CarbonPVTextInput,
    props: { pvName: 'SIM:SP' },
    focus: () => screen.getByRole('textbox'),
    key: (el) => {
      el.focus();
      fireEvent.change(el, { target: { value: '7' } });
      press(el, 'Enter');
    },
  },
  {
    name: 'spinbox',
    C: W.CarbonPVSpinbox,
    props: { pvName: 'SIM:SP', increment: 1 },
    focus: () => screen.getByRole('textbox'),
    key: (el) => press(el, 'ArrowUp'),
    pointer: () => fireEvent.click(screen.getByRole('button', { name: 'Increase' })),
  },
  {
    name: 'slider',
    C: W.CarbonPVSlider,
    props: { pvName: 'SIM:SP', minValue: 0, maxValue: 100 },
    focus: () => document.querySelector('.carbon-pv-slider') as HTMLElement,
    key: () => press(screen.getByRole('slider'), 'ArrowRight'),
  },
  {
    name: 'scrollbar',
    C: W.CarbonPVScrollbar,
    props: { pvName: 'SIM:SP', minValue: 0, maxValue: 100 },
    focus: () => screen.getByRole('scrollbar'),
    key: (el) => press(el, 'ArrowRight'),
    pointer: () => fireEvent.click(screen.getByRole('button', { name: 'Increase' })),
  },
  {
    name: 'toggle',
    C: W.CarbonPVToggle,
    props: { pvName: 'SIM:EN' },
    focus: () => screen.getByRole('switch'),
    key: (el) => {
      press(el, ' ');
      fireEvent.click(el);
    },
    pointer: () => fireEvent.click(screen.getByRole('switch')),
  },
  {
    name: 'checkbox',
    C: W.CarbonPVCheckbox,
    props: { pvName: 'SIM:EN', label: 'cb' },
    focus: () => screen.getByRole('checkbox'),
    // Carbon draws the box on the label, which carries the hover.
    hover: () => document.body.querySelector('label') as Element,
    key: (el) => {
      press(el, ' ');
      fireEvent.click(el);
    },
    pointer: () => fireEvent.click(document.body.querySelector('label') as Element),
  },
  {
    name: 'dropdown with stated items',
    C: W.CarbonPVDropdown,
    props: { pvName: 'SIM:MODE', customItems: ['A', 'B'] },
    focus: () => screen.getByRole('combobox'),
    key: (el) => {
      press(el, 'ArrowDown');
      press(el, 'ArrowDown');
      press(el, 'Enter');
    },
    pointer: () => {
      fireEvent.click(screen.getByRole('combobox'));
      const b = screen.queryByRole('option', { name: 'B' });
      if (b) fireEvent.click(b);
    },
  },
  {
    name: 'dropdown of an enum channel',
    C: W.CarbonPVDropdown,
    props: { pvName: 'SIM:ENUM' },
    focus: () => screen.getByRole('combobox'),
    key: (el) => {
      press(el, 'ArrowDown');
      press(el, 'ArrowDown');
      press(el, 'Enter');
    },
    pointer: () => {
      fireEvent.click(screen.getByRole('combobox'));
      const on = screen.queryByRole('option', { name: 'On' });
      if (on) fireEvent.click(on);
    },
  },
  {
    name: 'radio group',
    C: W.CarbonPVRadioGroup,
    props: { pvName: 'SIM:SEL', items: ['Off', 'On'] },
    focus: () => screen.getByLabelText('Off'),
    key: (el) => {
      press(el, 'ArrowDown');
      press(screen.getByLabelText('On'), ' ');
      fireEvent.click(screen.getByLabelText('On'));
    },
    pointer: () => fireEvent.click(screen.getByLabelText('On')),
  },
  {
    name: 'radio group drawn as Phoebus radios',
    C: W.CarbonPVRadioGroup,
    props: { pvName: 'SIM:SEL', items: ['Off', 'On'], variant: 'radio' },
    focus: () => screen.getByLabelText('Off'),
    key: (el) => {
      press(el, 'ArrowDown');
      press(screen.getByLabelText('On'), ' ');
      fireEvent.click(screen.getByLabelText('On'));
    },
    pointer: () => fireEvent.click(screen.getByLabelText('On')),
  },
  {
    name: 'radio group drawn as Phoebus choice buttons',
    C: W.CarbonPVRadioGroup,
    props: { pvName: 'SIM:SEL', items: ['Off', 'On'], variant: 'buttons' },
    focus: () => screen.getByRole('radio', { name: 'Off' }),
    key: () => {
      press(screen.getByRole('radio', { name: 'On' }), 'Enter');
      fireEvent.click(screen.getByRole('radio', { name: 'On' }));
    },
    pointer: () => fireEvent.click(screen.getByRole('radio', { name: 'On' })),
  },
  {
    name: 'button',
    C: W.CarbonPVButton,
    props: { controlPV: 'SIM:SP', label: 'Go', pressValue: '1' },
    focus: () => screen.getByRole('button', { name: 'Go' }),
    key: (el) => {
      press(el, 'Enter');
      fireEvent.click(el);
    },
    pointer: () => {
      const btn = screen.getByRole('button', { name: 'Go' });
      fireEvent.pointerDown(btn);
      fireEvent.pointerUp(btn);
      fireEvent.click(btn);
    },
  },
  {
    // Its write gesture is a double-click on a cell, then Enter.
    name: 'waveform table',
    C: WaveformTable,
    props: { pv: 'SIM:WAVE', rows: 2, columns: 2, editable: true },
    focus: () => document.querySelector('[data-widget="waveform-table"]') as HTMLElement,
    key: () => {
      fireEvent.doubleClick(document.querySelector('td[data-cell="0"]') as Element);
      const input = document.querySelector('input[data-cell-editor]');
      if (!input) return;
      fireEvent.change(input, { target: { value: '7' } });
      fireEvent.keyDown(input, { key: 'Enter' });
    },
  },
  {
    // A ROI has no write key: its one write gesture is the drag,
    // which ends with the final run on release.
    name: 'live image (ROI)',
    C: LiveImage,
    props: {
      pv: 'SIM:IMG',
      widthChannel: 'SIM:IMG:W',
      heightChannel: 'SIM:IMG:H',
      roiWriteType: 'corners',
      roiWriteChannels: ['SIM:ROI:X', 'SIM:ROI:Y', 'SIM:ROI:W', 'SIM:ROI:H'],
    },
    focus: () => document.querySelector('[data-live-image-area]') as HTMLElement,
    key: (el) => {
      fireEvent.pointerDown(el, { button: 0, clientX: 1, clientY: 1 });
      fireEvent.pointerMove(el, { clientX: 3, clientY: 2 });
      fireEvent.pointerUp(el);
    },
  },
];

const base = {
  id: 'w',
  layout: { x: 0, y: 0, width: 200, height: 32 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function show(c: Case, props: Record<string, unknown>) {
  const Comp = c.C as React.FC<WidgetRendererProps>;
  render(
    <WriteGate.Provider value={gate}>
      <Comp {...base} props={props} />
    </WriteGate.Provider>
  );
}

const wrote = () => runs.length + Object.values(puts).flat().length;

describe('the host-set inert reason alone makes a control inert', () => {
  for (const c of CASES) {
    describe(c.name, () => {
      it('without the prop, its write key writes', async () => {
        show(c, c.props);
        c.key(c.focus());
        await flush();
        expect(wrote()).toBeGreaterThan(0);
      });

      if (c.pointer) {
        it('without the prop, a pointer press writes', async () => {
          show(c, c.props);
          c.pointer!();
          await flush();
          expect(wrote()).toBeGreaterThan(0);
        });
      }

      it('with it: inert, the reason as hover, and its write key writes nothing', async () => {
        show(c, { ...c.props, [WRITES_INERT_PROP]: REASON });
        expectInert(c.focus(), c.hover?.());
        c.key(c.focus());
        await flush();
        expect(runs).toEqual([]);
        expect(puts).toEqual({});
      });

      if (c.pointer) {
        it('with it, a pointer press writes nothing', async () => {
          show(c, { ...c.props, [WRITES_INERT_PROP]: REASON });
          c.pointer!();
          await flush();
          expect(runs).toEqual([]);
          expect(puts).toEqual({});
        });
      }
    });
  }
});

// A page sender stays operable while the gate's own reasons make its write
// inert, but a host reason stops its write as it stops any other control's.
const SENDS = { selectsPage: { target: 'T', page: 1 } };
const SENDERS = CASES.filter((c) =>
  [
    'dropdown with stated items',
    'dropdown of an enum channel',
    'radio group',
    'radio group drawn as Phoebus radios',
    'radio group drawn as Phoebus choice buttons',
    'button',
  ].includes(c.name)
);

describe('the host-set inert reason stops a page sender writing', () => {
  it('covers every sender kind', () => {
    expect(SENDERS).toHaveLength(6);
  });

  for (const c of SENDERS) {
    describe(`${c.name} that selects a page`, () => {
      it('without the prop, its write key writes', async () => {
        show(c, { ...c.props, ...SENDS });
        c.key(c.focus());
        await flush();
        expect(wrote()).toBeGreaterThan(0);
      });

      it('with it: inert, and its write key writes nothing', async () => {
        show(c, { ...c.props, ...SENDS, [WRITES_INERT_PROP]: REASON });
        expect(c.focus().getAttribute('aria-disabled')).toBe('true');
        c.key(c.focus());
        await flush();
        expect(runs).toEqual([]);
        expect(puts).toEqual({});
      });

      it('with it, a pointer press writes nothing', async () => {
        show(c, { ...c.props, ...SENDS, [WRITES_INERT_PROP]: REASON });
        c.pointer!();
        await flush();
        expect(runs).toEqual([]);
        expect(puts).toEqual({});
      });
    });
  }
});
