// pv-spinbox with `digitStepping`: caQtDM's digit wheel: the value
// each gesture writes, and when nothing is written, which always includes an
// inert control and a channel without write access.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService } from '../writeGate/types.js';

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
const { wheelDigits, wheelRange, limitSource, shownFixed } = await import('./DigitWheel.js');
const Spin = CarbonPVSpinbox as React.FC<WidgetRendererProps>;

let runs: unknown[] = [];
let asks = false;
const gate: WriteGateService = {
  confirmWrites: () => asks,
  run: async (writes) => {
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
  vi.useRealTimers();
});
beforeEach(() => {
  runs = [];
  asks = false;
  channel = scalar(5);
});

const base = {
  id: 'w',
  layout: { x: 0, y: 0, width: 200, height: 40 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

const PER = { digitStepping: 'per-digit', integerDigits: 2, decimalDigits: 1 };
const SEL = { digitStepping: 'selected-digit', integerDigits: 2, decimalDigits: 1 };

function show(props: Record<string, unknown>) {
  const tree = (p: Record<string, unknown>) => (
    <WriteGate.Provider value={gate}>
      <Spin {...base} props={{ pvName: 'DEV:SP', ...p }} />
    </WriteGate.Provider>
  );
  const r = render(tree(props));
  const wheel = () => r.container.querySelector('.carbon-pv-digit-wheel') as HTMLElement;
  return {
    wheel,
    /** The shown text: sign, digits and point, as drawn. */
    text: () => {
      const w = wheel();
      return (
        Array.from(w.querySelectorAll('[data-sign],[data-digit],[data-point]'))
          // A blank leading digit (enumeric.cpp:578-582) reads as Qt's " ".
          .map((e) => (e.hasAttribute('data-digit') && e.textContent === '' ? ' ' : e.textContent))
          .join('')
      );
    },
    digit: (i: number) => wheel().querySelector(`[data-digit="${i}"]`) as HTMLElement,
    count: () => wheel().querySelectorAll('[data-digit]').length,
    up: (i?: number) =>
      r.getByRole('button', { name: i === undefined ? 'Increase' : `Increase digit ${i}` }),
    down: (i?: number) =>
      r.getByRole('button', { name: i === undefined ? 'Decrease' : `Decrease digit ${i}` }),
    selected: () => wheel().querySelector('[data-selected="true"]')?.getAttribute('data-digit'),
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

describe('fixed digits', () => {
  it('the stated integerDigits/decimalDigits are the digits, and nothing is written', async () => {
    channel = scalar(12.5, { precision: 4 });
    const w = show({ digitStepping: 'per-digit', integerDigits: 3, decimalDigits: 2 });
    expect(w.text()).toBe('+ 12.50');
    await flush();
    expect(runs).toEqual([]);
  });

  it('integer digits are held within 1–18 and decimals within 0–(18 − integer digits)', () => {
    const pv = scalar(0);
    expect(wheelDigits({ integerDigits: 0, decimalDigits: 1 }, pv)).toEqual({ int: 1, dec: 1 });
    expect(wheelDigits({ integerDigits: 25, decimalDigits: 3 }, pv)).toEqual({ int: 18, dec: 0 });
    expect(wheelDigits({ integerDigits: 16, decimalDigits: 5 }, pv)).toEqual({ int: 16, dec: 2 });
  });

  it('fixed digits do not follow a later limits or precision change', () => {
    channel = scalar(1, { precision: 1, lowerLimit: 0, upperLimit: 10 });
    const w = show({ digitStepping: 'per-digit', integerDigits: 2, decimalDigits: 1 });
    expect(w.text()).toBe('+ 1.0');
    channel = scalar(1, { precision: 3, lowerLimit: 0, upperLimit: 50000 });
    w.rerender();
    expect(w.text()).toBe('+ 1.0');
  });
});

describe('digits sized from the channel', () => {
  it('decimals are the channel precision (not a .ui decimals), capped at maxChannelPrecision', () => {
    const pv = (precision: number) => scalar(0, { precision, lowerLimit: 0, upperLimit: 10 });
    expect(wheelDigits({}, pv(3))).toEqual({ int: 2, dec: 3 });
    expect(wheelDigits({}, pv(7))).toEqual({ int: 2, dec: 4 });
    expect(wheelDigits({ maxChannelPrecision: 6 }, pv(7))).toEqual({ int: 2, dec: 6 });
    expect(wheelDigits({}, pv(-2))).toEqual({ int: 2, dec: 0 });
  });

  it('integer digits are ⌊log10 M⌋ + 1 over the limit source and |value|, else 1', () => {
    const at = (value: number, lowerLimit: number, upperLimit: number) =>
      wheelDigits({}, scalar(value, { precision: 0, lowerLimit, upperLimit })).int;
    expect(at(0, 0, 1000)).toBe(4);
    expect(at(0, -250, 10)).toBe(3);
    expect(at(25000, 0, 10)).toBe(5);
    expect(at(0.5, 0, 1)).toBe(1);
    // limits within 0.001: the source is ±100000
    expect(at(0, 3, 3.0005)).toBe(6);
    // user limits are the source with limitsFromPV false
    expect(
      wheelDigits({ limitsFromPV: false, minValue: -5, maxValue: 500 }, scalar(0, { precision: 0 }))
        .int
    ).toBe(3);
  });

  it('a channel whose precision differs from the decimals a screen might expect draws its own', () => {
    channel = scalar(1.23456, { precision: 3, lowerLimit: 0, upperLimit: 10 });
    const w = show({ digitStepping: 'per-digit' });
    expect(w.text()).toBe('+ 1.235');
  });

  it('resized at a limits and precision change after connect, not at a value change', async () => {
    channel = scalar(1, { precision: 1, lowerLimit: 0, upperLimit: 10 });
    const w = show({ digitStepping: 'per-digit' });
    expect(w.text()).toBe('+ 1.0');
    channel = scalar(500, { precision: 1, lowerLimit: 0, upperLimit: 10 });
    w.rerender();
    // the value alone does not resize: 500 does not fit 2 digits
    expect(w.text()).toBe('+**.*');
    channel = scalar(500, { precision: 2, lowerLimit: 0, upperLimit: 1000 });
    w.rerender();
    expect(w.text()).toBe('+ 500.00');
    // a reconnect sizes again from that event's values
    channel = { ...channel, connected: false };
    w.rerender();
    channel = scalar(20000, { precision: 0, lowerLimit: 0, upperLimit: 1000 });
    w.rerender();
    expect(w.text()).toBe('+20000');
    await flush();
    expect(runs).toEqual([]);
  });
});

describe('User precision', () => {
  it('a stated decimalDigits is kept, the integer digits sized from the channel', () => {
    const pv = scalar(0, { precision: 5, lowerLimit: 0, upperLimit: 300 });
    expect(wheelDigits({ decimalDigits: 2 }, pv)).toEqual({ int: 3, dec: 2 });
    // the clamp kept: 0–(18 − integer digits)
    expect(wheelDigits({ decimalDigits: 17 }, pv)).toEqual({ int: 3, dec: 15 });
  });

  it('a User-precision numeric resizes its integer digits after connect, not its decimals', () => {
    channel = scalar(2, { precision: 5, lowerLimit: 0, upperLimit: 50 });
    const w = show({ digitStepping: 'per-digit', decimalDigits: 2 });
    expect(w.text()).toBe('+ 2.00');
    channel = scalar(2, { precision: 0, lowerLimit: 0, upperLimit: 5000 });
    w.rerender();
    expect(w.text()).toBe('+   2.00');
  });
});

describe('the range', () => {
  it('the limit source intersected with the digit capacity', () => {
    const digits = { int: 2, dec: 1 };
    expect(wheelRange({}, scalar(0, { lowerLimit: -5, upperLimit: 5 }), digits)).toEqual({
      low: -5,
      high: 5,
    });
    expect(wheelRange({}, scalar(0, { lowerLimit: 0, upperLimit: 0 }), digits)).toEqual({
      low: -99.9,
      high: 99.9,
    });
    expect(
      wheelRange({ limitsFromPV: false, minValue: -1, maxValue: 1000 }, scalar(0), digits)
    ).toEqual({ low: -1, high: 99.9 });
    expect(limitSource({ limitsFromPV: false, minValue: 1 }, scalar(0))).toBeNull();
  });

  it('a step outside the range writes nothing; inside it writes', async () => {
    channel = scalar(9.5, { lowerLimit: 0, upperLimit: 10 });
    const w = show({ ...PER, integerDigits: 2 });
    await press(w.up(2)); // 10.5 > 10
    expect(runs).toEqual([]);
    await press(w.up(3)); // 9.6
    expect(runs).toEqual([9.6]);
  });

  it('limits are used as given; a crossed source refuses every step and typed write', async () => {
    channel = scalar(0);
    const w = show({ ...PER, limitsFromPV: false, minValue: 5, maxValue: -5 });
    await press(w.up(3));
    await press(w.down(3));
    fireEvent.doubleClick(w.digit(0));
    const input = w.r.queryByLabelText('Type a value') as HTMLInputElement | null;
    if (input) {
      fireEvent.change(input, { target: { value: '1' } });
      fireEvent.keyDown(input, { key: 'Enter' });
    }
    await flush();
    expect(runs).toEqual([]);
  });

  it('user limits not stated write nothing', async () => {
    const w = show({ ...PER, limitsFromPV: false, minValue: -5 });
    await press(w.up(3));
    expect(runs).toEqual([]);
  });

  it('the capacity bounds a step: 99.0 at 2/1 digits does not step up to 100', async () => {
    channel = scalar(99, { lowerLimit: 0, upperLimit: 0 });
    const w = show(PER);
    await press(w.up(1));
    expect(runs).toEqual([]);
    await press(w.up(3));
    expect(runs).toEqual([99.1]);
  });

  it('recomputed at a limits change after connect', async () => {
    channel = scalar(4.5, { lowerLimit: 0, upperLimit: 10 });
    const w = show(PER);
    channel = scalar(4.5, { lowerLimit: 0, upperLimit: 5 });
    w.rerender();
    await press(w.up(2)); // 5.5 > 5
    expect(runs).toEqual([]);
    await press(w.up(3));
    expect(runs).toEqual([4.6]);
  });

  it('bounds the spin box (no digitStepping) when integerDigits is set', async () => {
    channel = scalar(9.5, { lowerLimit: 0, upperLimit: 0 });
    const w = show({ integerDigits: 1, decimalDigits: 1 });
    fireEvent.click(w.r.getByRole('button', { name: 'Increase' }));
    await flush();
    expect(runs).toEqual([9.9]);
  });

  it('a crossed source refuses the spin box with integerDigits set', async () => {
    channel = scalar(0);
    const w = show({ integerDigits: 2, limitsFromPV: false, minValue: 5, maxValue: -5 });
    fireEvent.click(w.r.getByRole('button', { name: 'Increase' }));
    await flush();
    expect(runs).toEqual([]);
  });
});

describe('per-digit step buttons', () => {
  it('the shown value is the readback rounded and held in the capacity; down writes 98.9', async () => {
    channel = scalar(99.96, { lowerLimit: 0, upperLimit: 0 });
    const w = show(PER);
    expect(w.text()).toBe('+99.9');
    await press(w.down(2));
    expect(runs).toEqual([98.9]);
  });

  it('steps are exact in fixed point and accumulate from the shown value', async () => {
    channel = scalar(0.1);
    const w = show(PER);
    await press(w.up(3));
    await press(w.up(3));
    expect(runs).toEqual([0.2, 0.3]);
  });

  it('one write per click, no auto-repeat on a held button', async () => {
    vi.useFakeTimers();
    const w = show(PER);
    fireEvent.mouseDown(w.up(2), { button: 0 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(runs).toEqual([]);
    fireEvent.mouseUp(w.up(2), { button: 0 });
    fireEvent.click(w.up(2), { button: 0 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(runs).toEqual([6]);
  });

  it('a click with a modifier key writes nothing', async () => {
    const w = show(PER);
    for (const mod of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey']) {
      await press(w.up(2), { [mod]: true });
    }
    expect(runs).toEqual([]);
  });

  it('a value that does not fit the digits shows * and writes nothing', async () => {
    channel = scalar(150);
    const w = show(PER);
    expect(w.text()).toBe('+**.*');
    await press(w.down(1));
    await press(w.down(3));
    expect(runs).toEqual([]);
  });

  it('no readback yet writes nothing', async () => {
    channel = scalar(undefined);
    const w = show(PER);
    await press(w.up(2));
    expect(runs).toEqual([]);
  });

  it('an enum, a string, an unknown-kind or a disconnected channel writes nothing', async () => {
    for (const extra of [
      { valueKind: 'enum', enumChoices: ['A', 'B'] },
      { valueKind: 'string' },
      { valueKind: 'waveform' },
      { valueKind: undefined },
      { connected: false },
    ] as Partial<Channel>[]) {
      channel = scalar(1, extra);
      const w = show(PER);
      await press(w.up(3));
      cleanup();
    }
    expect(runs).toEqual([]);
  });

  it('inert (writesInert, enabled false) writes nothing, and the wheel says why', async () => {
    for (const p of [{ writesInert: 'hidden by a rule' }, { enabled: false }]) {
      const w = show({ ...PER, ...p });
      expect(w.wheel().getAttribute('aria-disabled')).toBe('true');
      await press(w.up(2));
      fireEvent.keyUp(w.up(2), { key: ' ' });
      fireEvent.mouseDown(w.digit(1));
      fireEvent.keyUp(w.wheel(), { key: 'ArrowUp' });
      await flush();
      cleanup();
    }
    expect(runs).toEqual([]);
  });

  it('while editing the screen nothing is written', async () => {
    render(
      <WriteGate.Provider value={gate}>
        <Spin {...base} isEditing props={{ pvName: 'DEV:SP', ...PER }} />
      </WriteGate.Provider>
    );
    fireEvent.click(document.querySelector('[aria-label="Increase digit 2"]') as Element);
    await flush();
    expect(runs).toEqual([]);
  });
});

describe('per-digit selection and arrow keys', () => {
  it('a mouse press on a digit selects it; ArrowUp/ArrowDown key-up steps it', async () => {
    const w = show(PER);
    fireEvent.mouseDown(w.digit(1), { button: 2 }); // any button
    expect(w.selected()).toBe('1');
    fireEvent.keyDown(w.wheel(), { key: 'ArrowUp' });
    await flush();
    expect(runs).toEqual([]); // key-down writes nothing
    fireEvent.keyUp(w.wheel(), { key: 'ArrowUp' });
    await flush();
    expect(runs).toEqual([6]);
    fireEvent.keyUp(w.wheel(), { key: 'ArrowDown', shiftKey: true }); // modifiers ignored
    await flush();
    expect(runs).toEqual([6, 5]);
  });

  it('ArrowLeft/ArrowRight from no selection select digit 0, then move and stop at the ends', () => {
    const w = show(PER);
    fireEvent.keyUp(w.wheel(), { key: 'ArrowLeft' });
    expect(w.selected()).toBe('0');
    fireEvent.keyUp(w.wheel(), { key: 'ArrowLeft' });
    expect(w.selected()).toBe('0');
    w.rerender();
    fireEvent.mouseLeave(w.wheel());
    fireEvent.keyUp(w.wheel(), { key: 'ArrowRight' });
    expect(w.selected()).toBe('0');
    fireEvent.keyUp(w.wheel(), { key: 'ArrowRight' });
    fireEvent.keyUp(w.wheel(), { key: 'ArrowRight' });
    fireEvent.keyUp(w.wheel(), { key: 'ArrowRight' });
    expect(w.selected()).toBe('2');
  });

  it('no digit selected writes nothing; hover and a press on a step button never select', async () => {
    const w = show(PER);
    fireEvent.mouseOver(w.digit(1));
    fireEvent.mouseDown(w.up(2), { button: 0 });
    expect(w.selected()).toBeUndefined();
    fireEvent.keyUp(w.wheel(), { key: 'ArrowUp' });
    await flush();
    expect(runs).toEqual([]);
  });

  it('an out-of-range step by key writes nothing', async () => {
    channel = scalar(9.5, { lowerLimit: 0, upperLimit: 10 });
    const w = show(PER);
    fireEvent.mouseDown(w.digit(1));
    fireEvent.keyUp(w.wheel(), { key: 'ArrowUp' });
    await flush();
    expect(runs).toEqual([]);
  });

  it('the pointer leaving clears the selection and shows the readback again', async () => {
    const w = show(PER);
    fireEvent.mouseDown(w.digit(1));
    fireEvent.keyUp(w.wheel(), { key: 'ArrowUp' });
    await flush();
    expect(w.text()).toBe('+ 6.0');
    fireEvent.mouseLeave(w.wheel());
    expect(w.selected()).toBeUndefined();
    expect(w.text()).toBe('+ 5.0');
    fireEvent.keyUp(w.wheel(), { key: 'ArrowUp' });
    await flush();
    expect(runs).toEqual([6]);
  });
});

describe('per-digit typed entry', () => {
  function typeIn(w: ReturnType<typeof show>, text: string, key = 'Enter') {
    fireEvent.doubleClick(w.digit(0));
    const input = w.r.getByLabelText('Type a value') as HTMLInputElement;
    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyDown(input, { key });
    return input;
  }

  it('a double-click opens the entry; Enter writes the number rounded to the decimals', async () => {
    const w = show(PER);
    const input = typeIn(w, '12.34');
    expect(input.maxLength).toBe(5); // digits + 2
    await flush();
    expect(runs).toEqual([12.3]);
    expect(w.r.queryByLabelText('Type a value')).toBeNull();
  });

  it('opens on the sign, the point and the margin too', () => {
    const w = show(PER);
    for (const sel of ['[data-sign]', '[data-point]']) {
      fireEvent.doubleClick(w.wheel().querySelector(sel) as Element);
      expect(w.r.getByLabelText('Type a value')).toBeTruthy();
      fireEvent.keyDown(w.r.getByLabelText('Type a value'), { key: 'Escape' });
    }
    fireEvent.doubleClick(w.wheel());
    expect(w.r.getByLabelText('Type a value')).toBeTruthy();
  });

  it('not decimal number text writes nothing (hex, number-like, blank)', async () => {
    const w = show(PER);
    for (const t of ['0x10', '12abc', '0b101', ' ', '']) typeIn(w, t);
    await flush();
    expect(runs).toEqual([]);
  });

  it('outside the range, or equal to the shown value, writes nothing', async () => {
    channel = scalar(5, { lowerLimit: 0, upperLimit: 10 });
    const w = show(PER);
    typeIn(w, '11');
    typeIn(w, '5.0');
    typeIn(w, '5.04'); // rounds to the shown 5.0
    await flush();
    expect(runs).toEqual([]);
  });

  it('Escape or leaving the entry writes nothing', async () => {
    const w = show(PER);
    typeIn(w, '7', 'Escape');
    fireEvent.doubleClick(w.digit(0));
    const input = w.r.getByLabelText('Type a value');
    fireEvent.change(input, { target: { value: '7' } });
    fireEvent.blur(input);
    await flush();
    expect(runs).toEqual([]);
    expect(w.r.queryByLabelText('Type a value')).toBeNull();
  });

  it('a value shown as * opens no entry and writes nothing', async () => {
    channel = scalar(150);
    const w = show(PER);
    fireEvent.doubleClick(w.digit(0));
    expect(w.r.queryByLabelText('Type a value')).toBeNull();
    await flush();
    expect(runs).toEqual([]);
  });

  it('enum and string channels write nothing', async () => {
    for (const extra of [{ valueKind: 'enum', enumChoices: ['A'] }, { valueKind: 'string' }]) {
      channel = scalar(1, extra as Partial<Channel>);
      const w = show(PER);
      fireEvent.doubleClick(w.digit(0));
      const input = w.r.queryByLabelText('Type a value');
      if (input) {
        fireEvent.change(input, { target: { value: '3' } });
        fireEvent.keyDown(input, { key: 'Enter' });
      }
      cleanup();
    }
    await flush();
    expect(runs).toEqual([]);
  });

  it('a double-click on a step button is two step clicks and opens no entry', async () => {
    const w = show(PER);
    await press(w.up(2));
    await press(w.up(2));
    fireEvent.doubleClick(w.up(2));
    await flush();
    expect(runs).toEqual([6, 7]);
    expect(w.r.queryByLabelText('Type a value')).toBeNull();
  });
});

describe('selected-digit buttons', () => {
  it('with a digit selected, the step is written on release over the button, never on press', async () => {
    const w = show(SEL);
    fireEvent.mouseDown(w.digit(1));
    fireEvent.mouseDown(w.up(), { button: 0 });
    await flush();
    expect(runs).toEqual([]);
    fireEvent.mouseUp(w.up(), { button: 0 });
    fireEvent.click(w.up(), { button: 0 });
    await flush();
    expect(runs).toEqual([6]);
    await press(w.down());
    await press(w.down());
    expect(runs).toEqual([6, 5, 4]);
  });

  it('no digit selected writes nothing', async () => {
    const w = show(SEL);
    await press(w.up());
    expect(runs).toEqual([]);
  });

  it('a release off the button writes nothing', async () => {
    const w = show(SEL);
    fireEvent.mouseDown(w.digit(1));
    fireEvent.mouseDown(w.up(), { button: 0 });
    fireEvent.mouseUp(window, { button: 0 });
    await flush();
    expect(runs).toEqual([]);
  });

  it('a modifier, the range, no readback, enum and string channels write nothing', async () => {
    channel = scalar(9.9, { lowerLimit: 0, upperLimit: 10 });
    let w = show(SEL);
    fireEvent.mouseDown(w.digit(1));
    await press(w.up(), { shiftKey: true });
    await press(w.up()); // 10.9 > 10, checked on the shown value
    expect(runs).toEqual([]);
    cleanup();
    for (const extra of [
      { value: undefined },
      { valueKind: 'enum', enumChoices: ['A'] },
      { valueKind: 'string' },
    ] as Partial<Channel>[]) {
      channel = scalar(1, extra);
      w = show(SEL);
      fireEvent.mouseDown(w.digit(1));
      await press(w.up());
      cleanup();
    }
    expect(runs).toEqual([]);
  });

  it('a click from the keyboard writes nothing', async () => {
    const w = show(SEL);
    fireEvent.mouseDown(w.digit(1));
    fireEvent.keyDown(w.up(), { key: 'Enter' });
    fireEvent.click(w.up(), { detail: 0 });
    await flush();
    expect(runs).toEqual([]);
  });

  it('the pointer leaving clears the selection and resets the shown value to the readback', async () => {
    const w = show(SEL);
    fireEvent.mouseDown(w.digit(1));
    await press(w.up());
    expect(w.text()).toBe('+ 6.0');
    fireEvent.mouseLeave(w.wheel());
    expect(w.selected()).toBeUndefined();
    expect(w.text()).toBe('+ 5.0');
    await press(w.up());
    expect(runs).toEqual([6]);
  });
});

describe('holding a selected-digit button', () => {
  async function advance(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  it('a step at 500 ms, then every 200 ms; a release over the button writes one more', async () => {
    vi.useFakeTimers();
    const w = show(SEL);
    fireEvent.mouseDown(w.digit(2));
    fireEvent.mouseDown(w.up(), { button: 0 });
    await advance(499);
    expect(runs).toEqual([]);
    await advance(1);
    expect(runs).toEqual([5.1]);
    await advance(200);
    expect(runs).toEqual([5.1, 5.2]);
    fireEvent.mouseUp(w.up(), { button: 0 });
    fireEvent.click(w.up(), { button: 0 });
    await advance(1000);
    expect(runs).toEqual([5.1, 5.2, 5.3]);
  });

  it('a release off the button writes nothing more', async () => {
    vi.useFakeTimers();
    const w = show(SEL);
    fireEvent.mouseDown(w.digit(2));
    fireEvent.mouseDown(w.up(), { button: 0 });
    await advance(500);
    fireEvent.mouseUp(window, { button: 0 });
    await advance(1000);
    expect(runs).toEqual([5.1]);
  });

  it('leaving the widget stops the ticks', async () => {
    vi.useFakeTimers();
    const w = show(SEL);
    fireEvent.mouseDown(w.digit(2));
    fireEvent.mouseDown(w.down(), { button: 0 });
    await advance(700);
    fireEvent.mouseLeave(w.wheel());
    await advance(1000);
    expect(runs).toEqual([4.9, 4.8]);
  });

  it('each tick reads the selection, the range and inert again', async () => {
    vi.useFakeTimers();
    channel = scalar(5, { lowerLimit: 0, upperLimit: 5.25 });
    const w = show(SEL);
    fireEvent.mouseDown(w.digit(2));
    fireEvent.mouseDown(w.up(), { button: 0 });
    await advance(500);
    await advance(200);
    await advance(200); // 5.3 > 5.25: nothing
    expect(runs).toEqual([5.1, 5.2]);
    w.rerender({ ...SEL, writesInert: 'hidden by a rule' });
    await advance(600);
    expect(runs).toEqual([5.1, 5.2]);
  });

  it('while a write asks (willAsk), a press makes one step only', async () => {
    vi.useFakeTimers();
    asks = true;
    const w = show(SEL);
    fireEvent.mouseDown(w.digit(2));
    fireEvent.mouseDown(w.up(), { button: 0 });
    await advance(3000);
    expect(runs).toEqual([]);
    fireEvent.mouseUp(w.up(), { button: 0 });
    fireEvent.click(w.up(), { button: 0 });
    await advance(10);
    expect(runs).toEqual([5.1]);
  });
});

describe('selected-digit arrow keys', () => {
  it('ArrowUp/ArrowDown key-up with a digit selected writes one step; key-down nothing', async () => {
    const w = show(SEL);
    fireEvent.keyUp(w.wheel(), { key: 'ArrowRight' }); // digit 0
    fireEvent.keyUp(w.wheel(), { key: 'ArrowRight' }); // digit 1
    fireEvent.keyDown(w.wheel(), { key: 'ArrowUp' });
    await flush();
    expect(runs).toEqual([]);
    fireEvent.keyUp(w.wheel(), { key: 'ArrowUp', ctrlKey: true }); // modifiers ignored
    await flush();
    expect(runs).toEqual([6]);
  });

  it('no digit selected, or a step the button would refuse, writes nothing', async () => {
    channel = scalar(9.9, { lowerLimit: 0, upperLimit: 10 });
    const w = show(SEL);
    fireEvent.keyUp(w.wheel(), { key: 'ArrowUp' });
    fireEvent.mouseDown(w.digit(1));
    fireEvent.keyUp(w.wheel(), { key: 'ArrowUp' });
    await flush();
    expect(runs).toEqual([]);
  });
});

describe('selected-digit double-click', () => {
  it('a double-click on the digits writes nothing and opens no entry', async () => {
    const w = show(SEL);
    fireEvent.mouseDown(w.digit(1));
    fireEvent.doubleClick(w.digit(1));
    await flush();
    expect(w.r.queryByLabelText('Type a value')).toBeNull();
    expect(runs).toEqual([]);
  });

  it('a double-click on a step button is two step clicks', async () => {
    const w = show(SEL);
    fireEvent.mouseDown(w.digit(1));
    await press(w.up());
    await press(w.up());
    fireEvent.doubleClick(w.up());
    await flush();
    expect(runs).toEqual([6, 7]);
  });
});

describe('mouse wheel', () => {
  it('the mouse wheel writes nothing on either wheel', async () => {
    for (const p of [PER, SEL]) {
      const w = show(p);
      fireEvent.mouseDown(w.digit(1));
      fireEvent.wheel(w.wheel(), { deltaY: -100 });
      fireEvent.wheel(w.digit(1), { deltaY: 100 });
      await flush();
      cleanup();
    }
    expect(runs).toEqual([]);
  });
});

describe('Space on a per-digit step button', () => {
  it('Space writes one step of the button, once per Space, modifiers ignored', async () => {
    const w = show(PER);
    fireEvent.keyDown(w.up(2), { key: ' ' });
    await flush();
    expect(runs).toEqual([]);
    fireEvent.keyUp(w.up(2), { key: ' ' });
    await flush();
    expect(runs).toEqual([6]);
    fireEvent.keyUp(w.down(3), { key: ' ', shiftKey: true });
    await flush();
    expect(runs).toEqual([6, 5.9]);
  });

  it('Enter writes nothing, and its native activation is held back', async () => {
    const w = show(PER);
    const down = fireEvent.keyDown(w.up(2), { key: 'Enter' });
    fireEvent.keyUp(w.up(2), { key: 'Enter' });
    await flush();
    expect(down).toBe(false); // default prevented: no click follows
    expect(runs).toEqual([]);
  });

  it('out of range, enum channel and inert write nothing', async () => {
    channel = scalar(9.5, { lowerLimit: 0, upperLimit: 10 });
    let w = show(PER);
    fireEvent.keyUp(w.up(2), { key: ' ' });
    cleanup();
    channel = scalar(1, { valueKind: 'enum', enumChoices: ['A', 'B'] });
    w = show(PER);
    fireEvent.keyUp(w.up(3), { key: ' ' });
    cleanup();
    channel = scalar(1);
    w = show({ ...PER, writesInert: 'hidden' });
    fireEvent.keyUp(w.up(3), { key: ' ' });
    await flush();
    expect(runs).toEqual([]);
  });
});

describe('Tab arriving restores the kept selection', () => {
  it('Tab key-up writes nothing and restores the selection kept at leave (per-digit)', async () => {
    const w = show(PER);
    fireEvent.mouseDown(w.digit(2));
    fireEvent.mouseLeave(w.wheel());
    expect(w.selected()).toBeUndefined();
    fireEvent.keyUp(w.wheel(), { key: 'Tab' });
    await flush();
    expect(runs).toEqual([]);
    expect(w.selected()).toBe('2');
    fireEvent.keyUp(w.wheel(), { key: 'ArrowUp' });
    await flush();
    expect(runs).toEqual([5.1]);
  });

  it('the same on a selected-digit wheel; with nothing kept, Tab selects nothing', async () => {
    const w = show(SEL);
    fireEvent.keyUp(w.wheel(), { key: 'Tab' });
    expect(w.selected()).toBeUndefined();
    fireEvent.mouseDown(w.digit(0));
    fireEvent.mouseLeave(w.wheel());
    fireEvent.keyUp(w.wheel(), { key: 'Tab' });
    expect(w.selected()).toBe('0');
    fireEvent.keyUp(w.wheel(), { key: 'ArrowDown' });
    await flush();
    expect(runs).toEqual([-5]);
  });
});

describe('no context menu', () => {
  it('a context menu changes no limits or precision and writes nothing', async () => {
    channel = scalar(9.5, { lowerLimit: 0, upperLimit: 10 });
    const w = show(PER);
    fireEvent.contextMenu(w.wheel());
    fireEvent.contextMenu(w.digit(1));
    expect(w.r.queryByRole('menu')).toBeNull();
    expect(w.text()).toBe('+ 9.5');
    await press(w.up(2)); // still refused by the channel's limits
    await flush();
    expect(runs).toEqual([]);
  });
});

describe('shown value helper', () => {
  it('shownFixed rounds then holds in the capacity, null when it does not fit', () => {
    expect(shownFixed(99.96, { int: 2, dec: 1 })).toBe(999n);
    expect(shownFixed(-1.25, { int: 1, dec: 1 })).toBe(-13n);
    expect(shownFixed(100, { int: 2, dec: 1 })).toBeNull();
    expect(shownFixed(Number.NaN, { int: 2, dec: 1 })).toBeNull();
  });
});

describe('apply mode (writeOn: apply): a gesture only sets the draft', () => {
  it('a per-digit step writes nothing, shows the draft and keeps it when the pointer leaves', async () => {
    const w = show({ ...PER, writeOn: 'apply' });
    await press(w.up(2));
    expect(runs).toEqual([]);
    expect(w.text()).toBe('+ 6.0');
    expect(w.wheel().getAttribute('data-draft')).toBe('true');
    fireEvent.mouseLeave(w.wheel());
    expect(w.text()).toBe('+ 6.0');
  });
});

// ENumeric and SNumeric blank the leading zeros of the integer part; the last
// integer digit always stays (enumeric.cpp:578-582, snumeric.cpp:562-566).
describe('leading zeros', () => {
  const cells = (w: ReturnType<typeof show>) =>
    Array.from({ length: w.count() }, (_, i) => w.digit(i).textContent);

  it.each([
    ['per-digit', 50, 6, 0, ['', '', '', '', '5', '0']],
    ['per-digit', 0, 3, 0, ['', '', '0']],
    ['per-digit', 1, 3, 0, ['', '', '1']],
    ['per-digit', -7.5, 3, 1, ['', '', '7', '5']],
    ['per-digit', 0.25, 2, 2, ['', '0', '2', '5']],
    ['per-digit', 105, 4, 0, ['', '1', '0', '5']],
    ['selected-digit', 50, 4, 0, ['', '', '5', '0']],
  ] as const)('%s %s with %i.%i digits shows %j', (stepping, value, int, dec, want) => {
    channel = scalar(value, { precision: dec, lowerLimit: -100000, upperLimit: 100000 });
    const w = show({ digitStepping: stepping, integerDigits: int, decimalDigits: dec });
    expect(cells(w)).toEqual(want);
  });

  it('a zero inside the number is drawn', () => {
    channel = scalar(1005, { precision: 0, lowerLimit: 0, upperLimit: 100000 });
    const w = show({ digitStepping: 'per-digit', integerDigits: 5, decimalDigits: 0 });
    expect(cells(w)).toEqual(['', '1', '0', '0', '5']);
  });
});
