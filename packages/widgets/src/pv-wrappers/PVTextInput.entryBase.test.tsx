// pv-text-input with `entryBase` (octal or hex): caQtDM's caTextEntry in a
// base: what typed text reads as, what Enter writes, and when nothing is
// written. Without `entryBase` the entry keeps "no draft, no write" (the other-source case at the end).
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';

interface Channel {
  connected: boolean;
  value: number | string;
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

// Loaded after the mock above, as the other widget tests load the widgets.
const { CarbonPVTextInput } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const Input = CarbonPVTextInput as React.FC<WidgetRendererProps>;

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
  channel = scalar(15);
});

function scalar(value: number): Channel {
  return {
    connected: true,
    value,
    displayValue: String(value),
    units: '',
    precision: 0,
    valueKind: 'scalar',
    lowerLimit: 0,
    upperLimit: 0,
  };
}

const OCTAL = { entryBase: 'octal', format: 'octal' };
const HEX = { entryBase: 'hex', format: 'hex' };

function element(props: Record<string, unknown>) {
  return (
    <WriteGate.Provider value={gate}>
      <Input
        id="e"
        type="PVTextInput"
        layout={{ x: 0, y: 0, width: 100, height: 24 }}
        isSelected={false}
        isEditing={false}
        props={{ pvName: 'DEV:WORD', ...props }}
      />
    </WriteGate.Provider>
  );
}

function mount(props: Record<string, unknown>) {
  const view = render(element(props));
  const el = view.container.querySelector('input') as HTMLInputElement;
  return { el, rerender: () => view.rerender(element(props)) };
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

const written = () => runs.map((w) => w.map((r) => r.value));

async function typeEnter(el: HTMLInputElement, text: string, init: { repeat?: boolean } = {}) {
  fireEvent.change(el, { target: { value: text } });
  fireEvent.keyDown(el, { key: 'Enter', ...init });
  await flush();
}

async function enter(el: HTMLInputElement, init: { repeat?: boolean } = {}) {
  fireEvent.keyDown(el, { key: 'Enter', ...init });
  await flush();
}

describe('pv-text-input entryBase', () => {
  it('typed octal text writes its signed 32-bit word on a scalar channel', async () => {
    const { el } = mount(OCTAL);
    for (const [text, value] of [
      ['17', 15],
      ['O17', 15],
      ['  17  ', 15],
      ['20000000000', -(2 ** 31)],
      ['37777777771', -7],
    ] as const) {
      runs = [];
      await typeEnter(el, text);
      expect(written(), text).toEqual([[value]]);
    }
  });

  it('a trailing shown unit is ignored', async () => {
    channel = { ...scalar(15), units: 'cnt' };
    const { el } = mount({ ...OCTAL, showUnits: true });
    expect(el.value).toBe('O17 cnt');
    await typeEnter(el, 'O20 cnt');
    expect(written()).toEqual([[16]]);
  });

  it('nothing is written for the texts the row refuses, and the field says why', async () => {
    const { el } = mount(OCTAL);
    for (const text of ['', 'O', ' O17', 'o17', '-1', '+1', '18', '17a', '40000000000']) {
      await typeEnter(el, text);
      expect(el.getAttribute('aria-invalid'), text).toBe('true');
      fireEvent.keyDown(el, { key: 'Escape' });
    }
    expect(written()).toEqual([]);
  });

  it('nothing is written outside minValue/maxValue when they differ', async () => {
    const { el } = mount({ ...OCTAL, minValue: 0, maxValue: 10 });
    await typeEnter(el, '13');
    expect(written()).toEqual([]);
    fireEvent.keyDown(el, { key: 'Escape' });
    await typeEnter(el, '12');
    expect(written()).toEqual([[10]]);
  });

  it('equal minValue/maxValue check nothing', async () => {
    const { el } = mount({ ...OCTAL, minValue: 5, maxValue: 5 });
    await typeEnter(el, '13');
    expect(written()).toEqual([[11]]);
  });

  it("nothing is written outside the channel's display limits with limitsFromPV", async () => {
    channel = { ...scalar(15), lowerLimit: 0, upperLimit: 20 };
    const { el } = mount({ ...OCTAL, limitsFromPV: true });
    await typeEnter(el, '25');
    expect(written()).toEqual([]);
    fireEvent.keyDown(el, { key: 'Escape' });
    await typeEnter(el, '24');
    expect(written()).toEqual([[20]]);
  });

  it('on a string channel the typed text verbatim, empty included, with no base reading', async () => {
    channel = { ...scalar(0), value: 'idle', displayValue: 'idle', valueKind: 'string' };
    const { el } = mount({ ...OCTAL, minValue: 0, maxValue: 1 });
    expect(el.value).toBe('idle');
    await typeEnter(el, ' 17 ');
    await typeEnter(el, '');
    await typeEnter(el, 'O99x');
    expect(written()).toEqual([[' 17 '], [''], ['O99x']]);
  });

  it('nothing is written on an enum channel', async () => {
    channel = {
      ...scalar(1),
      displayValue: 'ON',
      enumChoices: ['OFF', 'ON'],
      valueKind: 'enum',
    };
    const { el } = mount(OCTAL);
    expect(el.value).toBe('ON');
    await typeEnter(el, '0');
    await enter(el);
    expect(written()).toEqual([]);
  });

  it.each([
    ['octal', OCTAL, 'No state can be entered in octal'],
    ['hex', HEX, 'No state can be entered in hex'],
  ])('an enum channel refuses an %s entry beside the field', async (_, props, message) => {
    channel = { ...scalar(1), displayValue: 'ON', enumChoices: ['OFF', 'ON'], valueKind: 'enum' };
    const { el } = mount(props);
    const refusal = () => {
      const id = el.getAttribute('aria-describedby');
      return id === null ? null : (document.getElementById(id)?.textContent ?? null);
    };
    for (const text of ['OFF', '0', 'xyz', '']) {
      await typeEnter(el, text);
      expect(el.value, text).toBe(text);
      expect(el.getAttribute('aria-invalid'), text).toBe('true');
      expect(refusal(), text).toBe(message);
    }
    fireEvent.keyDown(el, { key: 'Escape' });
    expect(el.value).toBe('ON');
    expect(el.getAttribute('aria-invalid')).not.toBe('true');
    // Enter with nothing typed would write the shown text on another channel.
    await enter(el);
    expect(refusal()).toBe(message);
    expect(written()).toEqual([]);
  });

  it('nothing is written on a channel of another or no known kind', async () => {
    for (const valueKind of ['waveform', undefined]) {
      channel = { ...scalar(15), valueKind };
      const { el } = mount(OCTAL);
      await typeEnter(el, '17');
      await enter(el);
      cleanup();
    }
    expect(written()).toEqual([]);
  });

  it('nothing is written on Enter auto-repeat', async () => {
    const { el } = mount(OCTAL);
    await typeEnter(el, '17', { repeat: true });
    await enter(el, { repeat: true });
    expect(written()).toEqual([]);
  });

  it('nothing is written by an inert entry', async () => {
    const { el } = mount({ ...OCTAL, writeOnEnter: false });
    await typeEnter(el, '17');
    await enter(el);
    expect(written()).toEqual([]);
  });

  it('Enter on untouched octal text writes the value it shows', async () => {
    const { el } = mount(OCTAL);
    expect(el.value).toBe('O17');
    await enter(el);
    expect(written()).toEqual([[15]]);
    expect(runs[0]![0]!.entered).toBe('O17');
  });

  it('the shown value is the readback truncated toward zero', async () => {
    channel = scalar(15.9);
    const { el } = mount(OCTAL);
    fireEvent.focus(el);
    await enter(el);
    channel = scalar(-7.5);
    cleanup();
    const { el: neg } = mount(OCTAL);
    await enter(neg);
    expect(written()).toEqual([[15], [-7]]);
  });

  it('on a string channel the shown text, as a string', async () => {
    channel = { ...scalar(0), value: 'idle', displayValue: 'idle', valueKind: 'string' };
    const { el } = mount(OCTAL);
    await enter(el);
    expect(written()).toEqual([['idle']]);
  });

  it('nothing is written before the first readback, on an enum channel, outside the limits, on auto-repeat or inert', async () => {
    channel = { ...scalar(0), connected: false, valueKind: undefined };
    let { el } = mount(OCTAL);
    await enter(el);
    cleanup();
    channel = { ...scalar(1), displayValue: 'ON', enumChoices: ['OFF', 'ON'], valueKind: 'enum' };
    ({ el } = mount(OCTAL));
    await enter(el);
    cleanup();
    channel = scalar(15);
    ({ el } = mount({ ...OCTAL, minValue: 0, maxValue: 10 }));
    await enter(el);
    cleanup();
    ({ el } = mount(OCTAL));
    await enter(el, { repeat: true });
    cleanup();
    ({ el } = mount({ ...OCTAL, writeOnEnter: false }));
    await enter(el);
    // A readback outside the 32-bit word does not read back as itself.
    cleanup();
    channel = scalar(2 ** 33);
    ({ el } = mount(OCTAL));
    await enter(el);
    expect(written()).toEqual([]);
  });

  it('typed hex text writes its signed 32-bit word on a scalar channel', async () => {
    const { el } = mount(HEX);
    for (const [text, value] of [
      ['1f', 31],
      ['0x1F', 31],
      ['0X1f', 31],
      [' ff ', 255],
      ['fffffff9', -7],
      ['80000000', -(2 ** 31)],
    ] as const) {
      runs = [];
      await typeEnter(el, text);
      expect(written(), text).toEqual([[value]]);
    }
  });

  it('nothing is written for the texts the row refuses, an enum channel or auto-repeat', async () => {
    const { el } = mount(HEX);
    for (const text of ['', '0x', 'g1', '-1', '1g', '100000000']) {
      await typeEnter(el, text);
      expect(el.getAttribute('aria-invalid'), text).toBe('true');
      fireEvent.keyDown(el, { key: 'Escape' });
    }
    await typeEnter(el, '1f', { repeat: true });
    cleanup();
    // A hex-looking state label is never read as a number.
    channel = { ...scalar(0), displayValue: 'ADD', enumChoices: ['ADD', 'SUB'], valueKind: 'enum' };
    const { el: e2 } = mount(HEX);
    expect(e2.value).toBe('ADD');
    await enter(e2);
    await typeEnter(e2, 'ADD');
    expect(written()).toEqual([]);
  });

  it('on a string channel the typed text verbatim', async () => {
    channel = { ...scalar(0), value: 'x', displayValue: 'x', valueKind: 'string' };
    const { el } = mount(HEX);
    await typeEnter(el, '0x1f');
    expect(written()).toEqual([['0x1f']]);
  });

  it('Enter on untouched hex text writes the value it shows', async () => {
    channel = scalar(-7);
    const { el } = mount(HEX);
    expect(el.value).toBe('0xfffffff9');
    await enter(el);
    expect(written()).toEqual([[-7]]);
  });

  it('nothing is written (no readback, enum, limits)', async () => {
    channel = { ...scalar(0), connected: false, valueKind: undefined };
    let { el } = mount(HEX);
    await enter(el);
    cleanup();
    channel = { ...scalar(0), displayValue: 'ADD', enumChoices: ['ADD'], valueKind: 'enum' };
    ({ el } = mount(HEX));
    await enter(el);
    cleanup();
    channel = scalar(255);
    ({ el } = mount({ ...HEX, minValue: 0, maxValue: 10 }));
    await enter(el);
    expect(written()).toEqual([]);
  });

  it('the shown text is the 32-bit word in the base, unpadded; nothing is written', async () => {
    channel = scalar(-7);
    let { el } = mount(OCTAL);
    expect(el.value).toBe('O37777777771');
    cleanup();
    ({ el } = mount(HEX));
    expect(el.value).toBe('0xfffffff9');
    // Typed fffffff9 then writes -7: the 32-bit pattern is read signed.
    await typeEnter(el, 'fffffff9');
    expect(written()).toEqual([[-7]]);
    cleanup();
    runs = [];
    channel = scalar(255);
    ({ el } = mount({ ...HEX, precision: 8, precisionFromPV: false }));
    expect(el.value).toBe('0xff');
    await flush();
    expect(written()).toEqual([]);
  });

  it('the arrows set the draft to the shown word ± 1 (Shift ± 10) in the base, and write nothing', async () => {
    const { el } = mount(OCTAL);
    fireEvent.keyDown(el, { key: 'ArrowUp' });
    expect(el.value).toBe('O20');
    fireEvent.keyDown(el, { key: 'ArrowUp', shiftKey: true });
    expect(el.value).toBe('O32');
    fireEvent.keyDown(el, { key: 'ArrowDown' });
    expect(el.value).toBe('O31');
    await flush();
    expect(written()).toEqual([]);
    // Only a following Enter writes the draft.
    await enter(el);
    expect(written()).toEqual([[25]]);
  });

  it('the word is held within 0 … 2^32 − 1, never wrapping', async () => {
    channel = scalar(0);
    let { el } = mount(HEX);
    fireEvent.keyDown(el, { key: 'ArrowDown' });
    expect(el.value).toBe('0x0');
    fireEvent.keyDown(el, { key: 'ArrowDown', shiftKey: true });
    expect(el.value).toBe('0x0');
    cleanup();
    channel = scalar(-1);
    ({ el } = mount(HEX));
    expect(el.value).toBe('0xffffffff');
    fireEvent.keyDown(el, { key: 'ArrowUp' });
    expect(el.value).toBe('0xffffffff');
    fireEvent.keyDown(el, { key: 'ArrowDown', shiftKey: true });
    expect(el.value).toBe('0xfffffff5');
    await flush();
    expect(written()).toEqual([]);
  });

  it('the arrows step a typed draft, and change nothing on a string or enum channel or when inert', async () => {
    let { el } = mount(HEX);
    fireEvent.change(el, { target: { value: 'a' } });
    fireEvent.keyDown(el, { key: 'ArrowUp' });
    expect(el.value).toBe('0xb');
    cleanup();
    channel = { ...scalar(0), value: 'idle', displayValue: 'idle', valueKind: 'string' };
    ({ el } = mount(HEX));
    fireEvent.keyDown(el, { key: 'ArrowUp' });
    expect(el.value).toBe('idle');
    cleanup();
    channel = { ...scalar(1), displayValue: 'ON', enumChoices: ['OFF', 'ON'], valueKind: 'enum' };
    ({ el } = mount(HEX));
    fireEvent.keyDown(el, { key: 'ArrowUp' });
    expect(el.value).toBe('ON');
    cleanup();
    channel = scalar(15);
    ({ el } = mount({ ...HEX, writeOnEnter: false }));
    fireEvent.keyDown(el, { key: 'ArrowUp' });
    expect(el.value).toBe('0xf');
    await flush();
    expect(written()).toEqual([]);
  });

  it('dropped text, leaving the field and Escape write nothing and restore the readback text', async () => {
    const { el } = mount(OCTAL);
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    fireEvent.change(el, { target: { value: '7' } });
    fireEvent(el, drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(el.value).toBe('O17');
    fireEvent.focus(el);
    fireEvent.change(el, { target: { value: '7' } });
    fireEvent.blur(el);
    expect(el.value).toBe('O17');
    fireEvent.change(el, { target: { value: '7' } });
    fireEvent.keyDown(el, { key: 'Escape' });
    expect(el.value).toBe('O17');
    await flush();
    expect(written()).toEqual([]);
  });

  it('a readback that changes while a draft is typed replaces the draft; Enter writes what is shown', async () => {
    const { el, rerender } = mount(HEX);
    fireEvent.focus(el);
    fireEvent.change(el, { target: { value: '7' } });
    expect(el.value).toBe('7');
    // The same readback again replaces nothing.
    rerender();
    expect(el.value).toBe('7');
    channel = scalar(32);
    rerender();
    expect(el.value).toBe('0x20');
    await flush();
    expect(written()).toEqual([]);
    await enter(el);
    expect(written()).toEqual([[32]]);
  });

  it('no context menu or input dialog writes', async () => {
    const { el, container } = { ...mount(OCTAL), container: document.body };
    fireEvent.change(el, { target: { value: '17' } });
    fireEvent.contextMenu(el);
    await flush();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(written()).toEqual([]);
  });

  it('no file dialog writes, on a string channel either', async () => {
    channel = { ...scalar(0), value: '/tmp/a', displayValue: '/tmp/a', valueKind: 'string' };
    const { el } = mount(OCTAL);
    fireEvent.contextMenu(el);
    await flush();
    expect(document.body.querySelector('input[type="file"]')).toBeNull();
    expect(written()).toEqual([]);
  });

  it('other sources: without entryBase, Enter with no draft writes nothing, and hex keeps its look', async () => {
    let { el } = mount({ format: 'hex' });
    expect(el.value).toBe('0xF');
    await enter(el);
    cleanup();
    ({ el } = mount({ entryBase: 'decimal' }));
    expect(el.value).toBe('15');
    await enter(el);
    cleanup();
    ({ el } = mount({}));
    await enter(el);
    expect(written()).toEqual([]);
    // A typed draft is read as before: decimal, not in a base.
    await typeEnter(el, '17');
    expect(written()).toEqual([[17]]);
  });
});
