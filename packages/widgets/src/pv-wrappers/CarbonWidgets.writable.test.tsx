// Served `writable: false` on the text entries, sliders, spin boxes, choices,
// buttons and toggles: each writer first writes by a gesture on a channel served writable (the
// positive control), then, on the same channel served `writable: false`,
// writes nothing — no gate run, no put — offers no input, and shows the one
// not-writable cue: `aria-disabled`, the reason as its description, and the
// not-allowed cursor attribute. A page sender is the one exception: it still
// switches its page, writes nothing and shows the channel's value
// (CarbonWidgets.selectsPage.test.tsx).
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest, WriteRunResult } from '../writeGate/types.js';

interface Channel {
  connected: boolean;
  value: number | string;
  enumChoices?: string[];
  writable?: boolean | null;
}
let pvState: Record<string, Channel> = {};
let puts: Array<[string, unknown]> = [];

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => {
    const c = address ? pvState[address] : undefined;
    return {
      address: address ?? '',
      connected: c?.connected ?? false,
      value: c?.value,
      displayValue: c === undefined ? '' : String(c.value),
      enumChoices: c?.enumChoices,
      ...(c !== undefined && 'writable' in c ? { writable: c.writable } : {}),
      severity: 0,
      precision: 1,
      units: '',
      valueKind: 'scalar',
      lowerLimit: -100,
      upperLimit: 100,
      put: (v: unknown) => {
        if (address) puts.push([address, v]);
      },
    };
  },
}));

const W = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { NOT_WRITABLE_REASON } = await import('../writeGate/useGatedWrite.js');
const { NOT_WRITABLE_ATTR } = await import('../writeGate/inert.js');

let runs: WriteRequest[][] = [];
const gate: WriteGateService = {
  confirmWrites: () => false,
  run: async (writes, options): Promise<WriteRunResult> => {
    const all = [...writes];
    if (options?.tail) all.push(...(await options.tail));
    runs.push(all);
    return all.map(() => ({
      outcome: 'confirmed' as const,
      row: 'confirmed' as const,
      code: null,
      status: null,
      detail: '',
      coalesced: false,
    }));
  },
};

beforeEach(() => {
  pvState = {};
  puts = [];
  runs = [];
});
afterEach(cleanup);

const base = {
  id: 'w-1',
  layout: { x: 0, y: 0, width: 240, height: 32 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function show(C: unknown, props: Record<string, unknown>) {
  const Comp = C as React.FC<WidgetRendererProps>;
  return render(
    <WriteGate.Provider value={gate}>
      <Comp {...base} props={props} />
    </WriteGate.Provider>
  );
}

// jsdom has no scrollIntoView; Carbon's list calls it on the highlighted option.
Element.prototype.scrollIntoView ??= () => {};

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/** The accessible description of `el`, by its aria-describedby. */
function description(el: Element): string | undefined {
  const id = el.getAttribute('aria-describedby');
  return id === null ? undefined : (document.getElementById(id)?.textContent ?? undefined);
}

/** The one not-writable cue on `el`: inert, the reason, and the not-allowed cursor. */
function expectNotWritableCue(el: Element) {
  expect(el.getAttribute('aria-disabled')).toBe('true');
  expect(description(el)).toBe(NOT_WRITABLE_REASON);
  expect(el.closest(`[${NOT_WRITABLE_ATTR}]`)).not.toBeNull();
}

/** No write reached the gate or the handle. */
function expectNothingWritten() {
  expect(runs).toEqual([]);
  expect(puts).toEqual([]);
}

/** Runs `gesture` on a channel served writable, then served `writable: false`. */
async function writableThenNot(
  pv: string,
  channel: Omit<Channel, 'writable'>,
  draw: () => void,
  gesture: () => Promise<void>,
  check: (writes: WriteRequest[][]) => void,
  inertElement: () => Element
) {
  pvState[pv] = { ...channel, writable: true };
  draw();
  await gesture();
  check(runs);
  expect(document.querySelector(`[${NOT_WRITABLE_ATTR}]`)).toBeNull();
  cleanup();
  runs = [];
  puts = [];
  pvState[pv] = { ...channel, writable: false };
  draw();
  expectNotWritableCue(inertElement());
  await gesture();
  expectNothingWritten();
}

describe('served writable: false on every writer of one value', () => {
  it('a text entry writes on Enter while writable, and nothing when not', async () => {
    let input = () => document.querySelector('input') as HTMLInputElement;
    await writableThenNot(
      'SIM:SP',
      { connected: true, value: 1 },
      () => show(W.CarbonPVTextInput, { pvName: 'SIM:SP' }),
      async () => {
        fireEvent.change(input(), { target: { value: '2.5' } });
        fireEvent.keyDown(input(), { key: 'Enter' });
        fireEvent.blur(input());
        await flush();
      },
      (writes) => expect(writes).toEqual([[{ pv: 'SIM:SP', value: 2.5, entered: '2.5' }]]),
      () => input()
    );
    // No input offered: the field is read-only.
    input = () => document.querySelector('input') as HTMLInputElement;
    expect(input().readOnly).toBe(true);
  });

  it('a slider writes a key step while writable, and nothing when not', async () => {
    const right = { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39, which: 39 };
    await writableThenNot(
      'SIM:SL',
      { connected: true, value: 10 },
      () => show(W.CarbonPVSlider, { pvName: 'SIM:SL', minValue: 0, maxValue: 100 }),
      async () => {
        fireEvent.keyDown(screen.getByRole('slider'), right);
        fireEvent.keyUp(screen.getByRole('slider'), right);
        await flush();
      },
      (writes) => expect(writes).toEqual([[{ pv: 'SIM:SL', value: 11 }]]),
      () => document.querySelector('.carbon-pv-slider')!
    );
  });

  it('a digit wheel writes a step while writable, and nothing when not', async () => {
    const click = async (name: string) => {
      const el = screen.getByRole('button', { name });
      fireEvent.mouseDown(el, { button: 0 });
      fireEvent.mouseUp(el, { button: 0 });
      fireEvent.click(el, { button: 0 });
      await flush();
    };
    await writableThenNot(
      'SIM:NUM',
      { connected: true, value: 5 },
      () =>
        show(W.CarbonPVSpinbox, {
          pvName: 'SIM:NUM',
          digitStepping: 'per-digit',
          integerDigits: 2,
          decimalDigits: 1,
        }),
      async () => {
        await click('Increase digit 1');
        fireEvent.keyDown(document.querySelector('.carbon-pv-digit-wheel')!, { key: 'ArrowUp' });
        await flush();
      },
      (writes) => {
        expect(writes.length).toBeGreaterThan(0);
        expect(writes.every((w) => w.every((r) => r.pv === 'SIM:NUM'))).toBe(true);
      },
      () => document.querySelector('.carbon-pv-digit-wheel')!
    );
  });

  it('a spin box writes a step while writable, and nothing when not', async () => {
    await writableThenNot(
      'SIM:SPIN',
      { connected: true, value: 5 },
      () => show(W.CarbonPVSpinbox, { pvName: 'SIM:SPIN', increment: 1 }),
      async () => {
        const up = screen.queryByRole('button', { name: 'Increase' });
        if (up !== null) fireEvent.click(up);
        fireEvent.keyDown(screen.getByRole('textbox'), { key: 'ArrowUp' });
        await flush();
      },
      (writes) => expect(writes[0]).toEqual([{ pv: 'SIM:SPIN', value: 6 }]),
      () => screen.getByRole('textbox')
    );
  });

  it('an on/off check box writes its on value while writable, and nothing when not', async () => {
    await writableThenNot(
      'SIM:RUN',
      { connected: true, value: 3 },
      () => show(W.CarbonPVCheckbox, { pvName: 'SIM:RUN', label: 'Run', onValue: 5, offValue: 3 }),
      async () => {
        fireEvent.click(document.querySelector('input[type="checkbox"]')!);
        await flush();
      },
      (writes) => expect(writes).toEqual([[{ pv: 'SIM:RUN', value: 5 }]]),
      () => document.querySelector('input[type="checkbox"]')!
    );
  });

  it('a message button writes its press while writable, and nothing when not', async () => {
    await writableThenNot(
      'SIM:CMD',
      { connected: true, value: 0 },
      () =>
        show(W.CarbonPVButton, {
          controlPV: 'SIM:CMD',
          label: 'Go',
          pressValue: '1',
          releaseValue: '0',
        }),
      async () => {
        const btn = screen.getByRole('button', { name: 'Go' });
        fireEvent.pointerDown(btn, { button: 0, pointerId: 1 });
        fireEvent.pointerUp(window, { pointerId: 1 });
        fireEvent.click(btn);
        fireEvent.keyDown(btn, { key: 'Enter' });
        await flush();
      },
      (writes) => {
        expect(writes[0]).toEqual([
          { pv: 'SIM:CMD', value: 1 },
          { pv: 'SIM:CMD', value: 0, release: true },
        ]);
      },
      () => screen.getByRole('button', { name: 'Go' })
    );
  });

  it('a menu writes the chosen item while writable, and nothing when not', async () => {
    await writableThenNot(
      'SIM:MODE',
      { connected: true, value: 'A' },
      () => show(W.CarbonPVDropdown, { pvName: 'SIM:MODE', customItems: ['A', 'B'] }),
      async () => {
        fireEvent.click(screen.getByRole('combobox'));
        const option = screen.queryByRole('option', { name: 'B' });
        if (option !== null) fireEvent.click(option);
        await flush();
      },
      (writes) => expect(writes).toEqual([[{ pv: 'SIM:MODE', value: 'B' }]]),
      () => screen.getByRole('combobox')
    );
    // No input offered: the list does not open, by click or by key.
    expect(screen.queryByRole('option', { name: 'B' })).toBeNull();
    const field = screen.getByRole('combobox');
    for (const key of ['Enter', ' ', 'ArrowDown']) fireEvent.keyDown(field, { key });
    expect(screen.queryAllByRole('option')).toEqual([]);
    expect(field.getAttribute('aria-expanded')).not.toBe('true');
  });

  it('a page-sending enum menu served writable: false opens its list, writes nothing and keeps the channel value', async () => {
    pvState['SIM:MODE'] = {
      connected: true,
      value: 0,
      enumChoices: ['Zero', 'One'],
      writable: false,
    };
    show(W.CarbonPVDropdown, {
      pvName: 'SIM:MODE',
      selectsPage: { target: 'tabs', offset: 0 },
    });
    const field = screen.getByRole('combobox');
    expect(field.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(field);
    fireEvent.click(screen.getByRole('option', { name: 'One' }));
    await flush();
    expect(field.textContent).toContain('Zero');
    expect(runs).toEqual([]);
    expect(puts).toEqual([]);
  });

  it('a choice writes the clicked state while writable, and nothing when not', async () => {
    await writableThenNot(
      'SIM:SEL',
      { connected: true, value: 0 },
      () => show(W.CarbonPVRadioGroup, { pvName: 'SIM:SEL', items: ['Off', 'On'] }),
      async () => {
        fireEvent.click(screen.getByLabelText('On'));
        await flush();
      },
      (writes) => expect(writes.flat().map((w) => [w.pv, w.value])).toEqual([['SIM:SEL', 1]]),
      () => screen.getByLabelText('On')
    );
    expect((screen.getByLabelText('Off') as HTMLInputElement).checked).toBe(true);
  });

  it('a byte-controller cell writes its bit while writable, and nothing when not', async () => {
    await writableThenNot(
      'SIM:WORD',
      { connected: true, value: 0b1001 },
      () =>
        show(W.CarbonPVButton, {
          controlPV: 'SIM:WORD',
          readbackPV: 'SIM:WORD',
          bit: 1,
          buttonType: 'toggle',
          label: 'B1',
        }),
      async () => {
        fireEvent.click(screen.getByRole('button', { name: 'B1' }));
        await flush();
      },
      (writes) => expect(writes).toEqual([[{ pv: 'SIM:WORD', bit: { index: 1, on: true } }]]),
      () => screen.getByRole('button', { name: 'B1' })
    );
  });

  it('writable null or absent leaves the writer live', async () => {
    for (const writable of [null, undefined]) {
      pvState['SIM:SP'] = { connected: true, value: 1 };
      if (writable !== undefined) pvState['SIM:SP'].writable = writable;
      show(W.CarbonPVTextInput, { pvName: 'SIM:SP' });
      const input = document.querySelector('input') as HTMLInputElement;
      expect(input.getAttribute('aria-disabled')).toBeNull();
      fireEvent.change(input, { target: { value: '3' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      await flush();
      cleanup();
    }
    expect(runs).toEqual([
      [{ pv: 'SIM:SP', value: 3, entered: '3' }],
      [{ pv: 'SIM:SP', value: 3, entered: '3' }],
    ]);
  });
});
