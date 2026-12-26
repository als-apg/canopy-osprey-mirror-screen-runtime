// pv-spinbox with `writeOn: apply` (caApplyNumeric): what a click on
// the apply button writes, and when nothing is written, which always includes
// an inert control and a channel without write access.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRunOptions, WritesState } from '../writeGate/types.js';

interface Channel {
  connected: boolean;
  value: number | string | undefined;
  displayValue: string;
  units: string;
  precision: number;
  enumChoices?: string[];
  valueKind?: string;
  lowerLimit: number;
  upperLimit: number;
}

let channel: Channel;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    severity: 0,
    ...channel,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

const { CarbonPVSpinbox } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const Spin = CarbonPVSpinbox as React.FC<WidgetRendererProps>;

let runs: unknown[] = [];
let runOptions: (WriteRunOptions | undefined)[] = [];
let asks = false;
let writesState: WritesState = { disabled: false, reason: null };
const gate: WriteGateService = {
  confirmWrites: () => asks,
  writes: () => writesState,
  subscribeWrites: () => () => {},
  run: async (writes, options) => {
    runOptions.push(options);
    for (const w of writes) runs.push(w.value);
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

function scalar(value: number | undefined, extra: Partial<Channel> = {}): Channel {
  return {
    connected: true,
    value,
    displayValue: String(value),
    units: '',
    precision: 1,
    valueKind: 'scalar',
    lowerLimit: -100,
    upperLimit: 100,
    ...extra,
  };
}

afterEach(() => {
  cleanup();
});
beforeEach(() => {
  runs = [];
  runOptions = [];
  asks = false;
  writesState = { disabled: false, reason: null };
  channel = scalar(5);
});

const base = {
  id: 'w',
  layout: { x: 0, y: 0, width: 240, height: 40 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

const APPLY = {
  digitStepping: 'per-digit',
  integerDigits: 2,
  decimalDigits: 1,
  writeOn: 'apply',
};

function show(props: Record<string, unknown>) {
  const tree = (p: Record<string, unknown>) => (
    <WriteGate.Provider value={gate}>
      <Spin {...base} props={{ pvName: 'DEV:SP', ...p }} />
    </WriteGate.Provider>
  );
  const r = render(tree(props));
  const wheel = () => r.container.querySelector('.carbon-pv-digit-wheel') as HTMLElement;
  const apply = () => r.getByRole('button', { name: 'APPLY' });
  return {
    wheel,
    apply,
    text: () =>
      Array.from(wheel().querySelectorAll('[data-sign],[data-digit],[data-point]'))
        // A blank leading digit (enumeric.cpp:578-582) reads as Qt's " ".
        .map((e) => (e.hasAttribute('data-digit') && e.textContent === '' ? ' ' : e.textContent))
        .join(''),
    digit: (i: number) => wheel().querySelector(`[data-digit="${i}"]`) as HTMLElement,
    up: (i: number) => r.getByRole('button', { name: `Increase digit ${i}` }),
    down: (i: number) => r.getByRole('button', { name: `Decrease digit ${i}` }),
    /** The modified mark: set, and drawn red. */
    marked: () => apply().getAttribute('data-modified') === 'true',
    red: () => apply().style.color.includes('cds-text-error'),
    rerender: (p: Record<string, unknown> = props) => r.rerender(tree(p)),
    r,
  };
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/** A primary click: pointer press, then release over the element. */
async function press(el: HTMLElement, init: MouseEventInit = {}) {
  fireEvent.mouseDown(el, { button: 0, ...init });
  fireEvent.mouseUp(el, { button: 0, ...init });
  fireEvent.click(el, { button: 0, ...init });
  await flush();
}

describe('apply mode — a gesture sets the draft and the modified mark', () => {
  it('a step button writes nothing, shows the draft and marks APPLY red', async () => {
    const w = show(APPLY);
    expect(w.marked()).toBe(false);
    await press(w.up(2));
    await press(w.up(2));
    expect(runs).toEqual([]);
    expect(w.text()).toBe('+ 7.0');
    expect(w.marked()).toBe(true);
    expect(w.red()).toBe(true);
  });

  it('the arrow keys, the typed entry and Space only set the draft', async () => {
    const w = show(APPLY);
    fireEvent.mouseDown(w.digit(1));
    fireEvent.keyUp(w.wheel(), { key: 'ArrowUp' });
    await flush();
    expect(w.text()).toBe('+ 6.0');
    fireEvent.keyUp(w.up(3), { key: ' ' });
    await flush();
    expect(w.text()).toBe('+ 6.1');
    fireEvent.doubleClick(w.digit(0));
    const entry = w.r.getByRole('textbox', { name: 'Type a value' });
    fireEvent.change(entry, { target: { value: '12.3' } });
    fireEvent.keyDown(entry, { key: 'Enter' });
    await flush();
    expect(w.text()).toBe('+12.3');
    expect(runs).toEqual([]);
    expect(w.marked()).toBe(true);
  });

  it('an equal or an out-of-range value changes nothing and sets no mark', async () => {
    channel = scalar(5, { lowerLimit: 0, upperLimit: 9.5 });
    const w = show(APPLY);
    await press(w.up(1)); // 15.0 > 9.5
    fireEvent.doubleClick(w.digit(0));
    const entry = w.r.getByRole('textbox', { name: 'Type a value' });
    fireEvent.change(entry, { target: { value: '5' } }); // equal to the shown value
    fireEvent.keyDown(entry, { key: 'Enter' });
    await flush();
    expect(w.text()).toBe('+ 5.0');
    expect(w.marked()).toBe(false);
    expect(runs).toEqual([]);
  });

  it('inert or without write access the gestures do not change the draft', async () => {
    for (const p of [{ writesInert: 'hidden by a rule' }, { enabled: false }, {}]) {
      writesState = Object.keys(p).length
        ? { disabled: false, reason: null }
        : { disabled: true, reason: 'Writes are off' };
      const w = show({ ...APPLY, ...p });
      await press(w.up(2));
      fireEvent.mouseDown(w.digit(1));
      fireEvent.keyUp(w.wheel(), { key: 'ArrowUp' });
      await flush();
      expect(w.text()).toBe('+ 5.0');
      expect(w.marked()).toBe(false);
      cleanup();
    }
    expect(runs).toEqual([]);
  });

  it('leaving the widget keeps the draft and the mark', async () => {
    const w = show(APPLY);
    await press(w.down(2));
    fireEvent.mouseLeave(w.wheel());
    expect(w.text()).toBe('+ 4.0');
    expect(w.marked()).toBe(true);
    expect(runs).toEqual([]);
  });

  it('the mark is drawn red only while the widget is enabled', async () => {
    const w = show(APPLY);
    await press(w.up(2));
    expect(w.red()).toBe(true);
    w.rerender({ ...APPLY, enabled: false });
    expect(w.red()).toBe(false);
    w.rerender(APPLY);
    expect(w.red()).toBe(true);
  });

  it('without writeOn apply there is no APPLY button and a step writes', async () => {
    const w = show({ ...APPLY, writeOn: 'step' });
    expect(w.r.queryByRole('button', { name: 'APPLY' })).toBeNull();
    await press(w.up(2));
    expect(runs).toEqual([6]);
  });
});

describe('an APPLY click writes the shown value once', () => {
  it('writes the draft once and clears the mark', async () => {
    const w = show(APPLY);
    await press(w.up(2));
    await press(w.up(3));
    await press(w.apply());
    expect(runs).toEqual([6.1]);
    expect(w.marked()).toBe(false);
  });

  it('with nothing stepped, writes the readback at the digit scale', async () => {
    channel = scalar(5.04);
    const w = show(APPLY);
    await press(w.apply());
    expect(runs).toEqual([5]);
    await press(w.apply());
    expect(runs).toEqual([5, 5]); // one write per click
  });

  it('asks for no screen-requested confirmation; a deployment confirmation still runs at the gate', async () => {
    const w = show({ ...APPLY, confirmWrites: true });
    await press(w.up(2));
    await press(w.apply());
    expect(runs).toEqual([6]);
    expect(runOptions[0]?.confirm).not.toBe(true);
    cleanup();
    asks = true; // the deployment confirms every write: the gate decides
    const v = show(APPLY);
    await press(v.apply());
    expect(runs).toEqual([6, 5]);
  });

  it('a click with a modifier key writes nothing and keeps the mark', async () => {
    const w = show(APPLY);
    await press(w.up(2));
    for (const m of [{ shiftKey: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
      await press(w.apply(), m);
    }
    expect(runs).toEqual([]);
    expect(w.marked()).toBe(true);
  });

  it('a value shown as * writes nothing; the mark clears, written or not', async () => {
    const w = show(APPLY);
    await press(w.up(2));
    channel = scalar(500);
    w.rerender();
    expect(w.text()).toBe('+**.*');
    expect(w.marked()).toBe(true);
    await press(w.apply());
    expect(runs).toEqual([]);
    expect(w.marked()).toBe(false);
  });

  it('a min > max source writes nothing', async () => {
    const w = show({ ...APPLY, limitsFromPV: false, minValue: 10, maxValue: 0 });
    await press(w.apply());
    expect(runs).toEqual([]);
  });

  it('an enum, a string, an unknown-kind or a disconnected channel writes nothing', async () => {
    for (const extra of [
      { valueKind: 'enum', enumChoices: ['A', 'B'] },
      { valueKind: 'string' },
      { valueKind: undefined },
      { connected: false },
    ] as Partial<Channel>[]) {
      channel = scalar(1, extra);
      const w = show(APPLY);
      await press(w.apply());
      cleanup();
    }
    expect(runs).toEqual([]);
  });

  it('inert or without write access the APPLY button writes nothing', async () => {
    for (const p of [{ writesInert: 'hidden by a rule' }, { enabled: false }, {}]) {
      writesState = Object.keys(p).length
        ? { disabled: false, reason: null }
        : { disabled: true, reason: 'Writes are off' };
      const w = show({ ...APPLY, ...p });
      expect(w.apply().getAttribute('aria-disabled')).toBe('true');
      await press(w.apply());
      cleanup();
    }
    expect(runs).toEqual([]);
  });

  it('a draft made before an unanswered visible rule is not written', async () => {
    const w = show(APPLY);
    await press(w.up(2));
    w.rerender({ ...APPLY, writesInert: 'hidden by a rule' });
    await press(w.apply());
    expect(runs).toEqual([]);
  });

  it('while editing the screen nothing is written', async () => {
    render(
      <WriteGate.Provider value={gate}>
        <Spin {...base} isEditing props={{ pvName: 'DEV:SP', ...APPLY }} />
      </WriteGate.Provider>
    );
    const apply = document.querySelector('.carbon-pv-digit-wheel-apply') as HTMLElement;
    await press(apply);
    expect(runs).toEqual([]);
  });
});

describe('a readback update replaces the draft, not the mark', () => {
  it('the readback replaces the draft, the mark stays, and APPLY writes the readback', async () => {
    const w = show(APPLY);
    await press(w.up(2));
    expect(w.text()).toBe('+ 6.0');
    channel = scalar(7);
    w.rerender();
    expect(w.text()).toBe('+ 7.0');
    expect(w.marked()).toBe(true);
    expect(runs).toEqual([]);
    await press(w.apply());
    expect(runs).toEqual([7]);
    expect(w.marked()).toBe(false);
  });
});

describe('Space or Enter on the focused APPLY button', () => {
  it('Space or Enter writes nothing, and the native activation is held back', async () => {
    const w = show(APPLY);
    await press(w.up(2));
    const apply = w.apply();
    apply.focus();
    for (const key of [' ', 'Enter']) {
      const down = fireEvent.keyDown(apply, { key });
      expect(down).toBe(false); // default prevented
      fireEvent.keyUp(apply, { key });
      // the click a browser would synthesise from the key, with no pointer press
      fireEvent.click(apply, { button: 0 });
      await flush();
    }
    expect(runs).toEqual([]);
    expect(w.marked()).toBe(true);
    expect(w.text()).toBe('+ 6.0');
  });
});
