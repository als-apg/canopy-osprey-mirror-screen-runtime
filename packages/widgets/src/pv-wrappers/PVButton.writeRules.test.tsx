// What a pv-button writes: with `writesOnPress: false` (a release-only
// caMessageButton, or one that writes nothing); every stated press and release
// value, read by the channel's kind; and the caByteController cells, with
// `signedWord` on the mapped bit 31. The gate records each run, and the word of a bit
// write is computed from the channel's value when it is sent (`valueToSend`).
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';

interface Channel {
  connected: boolean;
  value: unknown;
  valueKind?: string;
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
      valueKind: c?.valueKind,
      enumChoices: c?.enumChoices,
      displayValue: String(c?.value ?? ''),
      severity: 0,
      precision: 0,
      put: () => {
        throw new Error('a write must go through the gate');
      },
    };
  },
}));

// jsdom has no PointerEvent: without one a pointer event carries neither its
// button nor its pointer id, which the release-only button turns on.
if (typeof window.PointerEvent === 'undefined') {
  class PointerEventPolyfill extends MouseEvent {
    readonly pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
    }
  }
  window.PointerEvent = PointerEventPolyfill as unknown as typeof PointerEvent;
}

const { CarbonPVButton } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { BIT_NOT_ON_NUMBER, BIT_VALUE_UNKNOWN } = await import('./bits.js');
const { valueToSend } = await import('../writeGate/types.js');

const valueNow = (pv: string): unknown => (pvState[pv]?.connected ? pvState[pv]?.value : undefined);

let runs: WriteRequest[][] = [];
/** What the gate sent, in order: each write's value computed when it was sent. */
let sent: unknown[] = [];
const gate: WriteGateService = {
  confirmWrites: () => false,
  run: async (writes, options) => {
    const all = [...writes, ...(options?.tail ? await options.tail : [])];
    runs.push(all);
    for (const w of all) sent.push(valueToSend(w, valueNow(w.pv)));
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

afterEach(cleanup);
beforeEach(() => {
  pvState = {};
  runs = [];
  sent = [];
});

const base = {
  id: 'w-1',
  layout: { x: 0, y: 0, width: 60, height: 24 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;
const Btn = CarbonPVButton as React.FC<WidgetRendererProps>;

function view(props: Record<string, unknown>) {
  return (
    <WriteGate.Provider value={gate}>
      <Btn {...base} props={props} />
    </WriteGate.Provider>
  );
}
function show(props: Record<string, unknown>) {
  const utils = render(view(props));
  return { ...utils, btn: screen.getByRole('button') };
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

const scalar = (value: unknown = 0): Channel => ({ connected: true, value, valueKind: 'scalar' });

/** A converted release-only caMessageButton. */
const releaseOnly = (releaseValue: unknown, extra: Record<string, unknown> = {}) => ({
  controlPV: 'M',
  label: 'Go',
  writesOnPress: false,
  releaseValue,
  ...extra,
});

/** One primary-button press and its release, the release on the window. */
async function pressAndRelease(btn: HTMLElement, pointerId = 1) {
  fireEvent.pointerDown(btn, { pointerId, button: 0 });
  await flush();
  fireEvent.pointerUp(window, { pointerId, button: 0 });
  await flush();
}

describe('pv-button writesOnPress: false (release-only caMessageButton)', () => {
  it('a press writes nothing and arms the release', async () => {
    pvState.M = scalar();
    const { btn } = show(releaseOnly('5', { pressValue: '9' }));
    fireEvent.pointerDown(btn, { pointerId: 1, button: 0 });
    fireEvent.click(btn, { detail: 1 });
    await flush();
    expect(runs).toEqual([]);
    fireEvent.pointerUp(window, { pointerId: 1 });
    await flush();
    expect(sent).toEqual([5]);
  });

  it('the release ending that press writes the release value, wherever the pointer is', async () => {
    pvState.M = scalar();
    const { btn } = show(releaseOnly('5'));
    await pressAndRelease(btn);
    expect(runs).toEqual([[{ pv: 'M', value: 5 }]]);
  });

  it('nothing without a press armed on this button by the same pointer', async () => {
    pvState.M = scalar();
    const { btn } = show(releaseOnly('5'));
    fireEvent.pointerUp(window, { pointerId: 1 });
    await flush();
    expect(runs).toEqual([]);
    fireEvent.pointerDown(btn, { pointerId: 1, button: 0 });
    fireEvent.pointerUp(window, { pointerId: 2 });
    await flush();
    expect(runs).toEqual([]);
    fireEvent.pointerUp(window, { pointerId: 1 });
    await flush();
    expect(sent).toEqual([5]);
  });

  it('nothing for a release message empty or blank after expansion, or number-like', async () => {
    for (const text of ['', '   ', '0b101', '12abc']) {
      pvState.M = scalar();
      const { btn, unmount } = show(releaseOnly(text));
      await pressAndRelease(btn);
      unmount();
    }
    expect(runs).toEqual([]);
  });

  it('nothing when inert at the press, or at the release', async () => {
    pvState.M = scalar();
    const inertAtPress = show(releaseOnly('5', { enabled: false }));
    await pressAndRelease(inertAtPress.btn);
    inertAtPress.unmount();
    expect(runs).toEqual([]);

    const { btn, rerender } = show(releaseOnly('5'));
    fireEvent.pointerDown(btn, { pointerId: 1, button: 0 });
    rerender(view(releaseOnly('5', { enabled: false })));
    fireEvent.pointerUp(window, { pointerId: 1 });
    await flush();
    expect(runs).toEqual([]);
  });

  it('a cancelled pointer is no release and writes nothing', async () => {
    pvState.M = scalar();
    const { btn } = show(releaseOnly('5'));
    fireEvent.pointerDown(btn, { pointerId: 1, button: 0 });
    fireEvent.pointerCancel(window, { pointerId: 1 });
    fireEvent.pointerUp(window, { pointerId: 1 });
    await flush();
    expect(runs).toEqual([]);
  });

  it('the release value is read at the release, on the kind the channel has then', async () => {
    pvState.M = { connected: true, value: 'x', valueKind: 'string' };
    const { btn, rerender } = show(releaseOnly(' 7 '));
    fireEvent.pointerDown(btn, { pointerId: 1, button: 0 });
    pvState.M = scalar();
    rerender(view(releaseOnly(' 7 ')));
    fireEvent.pointerUp(window, { pointerId: 1 });
    await flush();
    expect(sent).toEqual([7]);
  });

  it('both messages empty writes nothing on press, release or click', async () => {
    pvState.M = scalar();
    for (const props of [
      { controlPV: 'M', label: 'Go', writesOnPress: false },
      { controlPV: 'M', label: 'Go', writesOnPress: false, pressValue: '', releaseValue: ' ' },
    ]) {
      const { btn, unmount } = show(props);
      await pressAndRelease(btn);
      fireEvent.click(btn, { detail: 1 });
      fireEvent.click(btn, { detail: 0 });
      await flush();
      unmount();
    }
    expect(runs).toEqual([]);
  });

  it('neither form writes from the keyboard (Space, Enter, a mnemonic)', async () => {
    pvState.M = scalar();
    for (const props of [
      releaseOnly('5'),
      { controlPV: 'M', label: '&Go', writesOnPress: false },
    ]) {
      const { btn, unmount } = show(props);
      btn.focus();
      for (const key of [' ', 'Enter']) {
        fireEvent.keyDown(btn, { key });
        fireEvent.keyUp(btn, { key });
      }
      fireEvent.keyDown(btn, { key: 'g', altKey: true });
      // The click a key activation raises carries no pointer press (detail 0).
      fireEvent.click(btn, { detail: 0 });
      fireEvent.pointerUp(window, { pointerId: 1 });
      await flush();
      unmount();
    }
    expect(runs).toEqual([]);
  });

  it('a double-click writes the release message twice and nothing on press', async () => {
    pvState.M = scalar();
    const { btn } = show(releaseOnly('5'));
    await pressAndRelease(btn);
    fireEvent.click(btn, { detail: 1 });
    await pressAndRelease(btn);
    fireEvent.click(btn, { detail: 2 });
    fireEvent.doubleClick(btn);
    await flush();
    expect(sent).toEqual([5, 5]);
  });

  it('a middle-button press and drag writes nothing', async () => {
    pvState.M = scalar();
    const { btn } = show(releaseOnly('5'));
    fireEvent.pointerDown(btn, { pointerId: 1, button: 1 });
    fireEvent.pointerMove(window, { pointerId: 1, button: 1 });
    fireEvent.pointerUp(window, { pointerId: 1, button: 1 });
    await flush();
    expect(runs).toEqual([]);
  });

  it('nothing is written without a gesture (no .ui connections are carried)', async () => {
    pvState.M = scalar(0);
    const { rerender } = show(releaseOnly('5'));
    pvState.M = scalar(3);
    rerender(view(releaseOnly('5')));
    pvState.M = scalar(4);
    rerender(view(releaseOnly('6')));
    await flush();
    expect(runs).toEqual([]);
  });
});

describe('pv-button press and release values', () => {
  async function pressWrites(channel: Channel, pressValue: unknown): Promise<unknown[]> {
    pvState.M = channel;
    sent = [];
    const { btn, unmount } = show({ controlPV: 'M', label: 'Go', pressValue });
    fireEvent.click(btn, { detail: 1 });
    await flush();
    unmount();
    return sent;
  }

  it('a string channel gets the text verbatim as a string', async () => {
    const str: Channel = { connected: true, value: 'idle', valueKind: 'string' };
    expect(await pressWrites(str, ' Go ')).toEqual([' Go ']);
    expect(await pressWrites(str, '0x1F')).toEqual(['0x1F']);
    expect(await pressWrites(str, 5)).toEqual(['5']);
  });

  it('an enum channel gets a state label as that string, else integer text naming a state', async () => {
    const en: Channel = {
      connected: true,
      value: 0,
      valueKind: 'enum',
      enumChoices: ['OFF', 'ADD', 'RESET'],
    };
    expect(await pressWrites(en, 'ADD')).toEqual(['ADD']);
    expect(await pressWrites(en, ' RESET ')).toEqual(['RESET']);
    expect(await pressWrites(en, '2')).toEqual([2]);
    expect(await pressWrites(en, ' 0 ')).toEqual([0]);
    // Nothing: no state of that number, not integer text, no such label.
    expect(await pressWrites(en, '3')).toEqual([]);
    expect(await pressWrites(en, '-1')).toEqual([]);
    expect(await pressWrites(en, '1.0')).toEqual([]);
    expect(await pressWrites(en, 'STOP')).toEqual([]);
  });

  it('a hex-looking label ADD is never read as a number', async () => {
    const en: Channel = {
      connected: true,
      value: 0,
      valueKind: 'enum',
      enumChoices: ['OFF', 'ON'],
    };
    expect(await pressWrites(en, 'ADD')).toEqual([]);
    expect(await pressWrites(scalar(), 'ADD')).toEqual([]);
  });

  it('a scalar channel gets number text as that number and nothing for other text', async () => {
    expect(await pressWrites(scalar(), '2')).toEqual([2]);
    expect(await pressWrites(scalar(), ' 2.5 ')).toEqual([2.5]);
    expect(await pressWrites(scalar(), '-1e3')).toEqual([-1000]);
    expect(await pressWrites(scalar(), '0x1F')).toEqual([31]);
    expect(await pressWrites(scalar(), 7)).toEqual([7]);
    for (const text of ['0b101', '0o17', '12abc', '1.5x', 'RESET'])
      expect(await pressWrites(scalar(), text)).toEqual([]);
  });

  it('a stated value empty or blank after expansion writes nothing, never the default 1', async () => {
    expect(await pressWrites(scalar(), '')).toEqual([]);
    expect(await pressWrites(scalar(), '   ')).toEqual([]);
    expect(await pressWrites({ connected: true, value: 'x', valueKind: 'string' }, '')).toEqual([]);
    // Unstated, a press still writes 1.
    expect(await pressWrites(scalar(), undefined)).toEqual([1]);
  });

  it('no write on a channel of another kind (waveform)', async () => {
    expect(await pressWrites({ connected: true, value: [1], valueKind: 'waveform' }, '1')).toEqual(
      []
    );
  });

  it('a momentary press reads its press and release values the same way', async () => {
    pvState.M = scalar();
    const { btn } = show({ controlPV: 'M', label: 'Go', pressValue: '0x2', releaseValue: '0' });
    await pressAndRelease(btn);
    expect(sent).toEqual([2, 0]);
  });

  it('writes nothing where the source states no kind for a connected channel', async () => {
    const unknown: Channel = { connected: true, value: 0 };
    for (const value of ['2', 'RESET', '0b101', '  ', undefined])
      expect(await pressWrites(unknown, value), String(value)).toEqual([]);
  });

  it('before its channel connects, number text is a number, other text as written, number-like text nothing', async () => {
    const waiting: Channel = { connected: false, value: 0 };
    expect(await pressWrites(waiting, '2')).toEqual([2]);
    expect(await pressWrites(waiting, 'RESET')).toEqual(['RESET']);
    expect(await pressWrites(waiting, '0b101')).toEqual([]);
    expect(await pressWrites(waiting, '  ')).toEqual([]);
    expect(await pressWrites(waiting, undefined)).toEqual([1]);
  });
});

describe('caByteController cells: pv-button on one bit', () => {
  const cell = (bit: number, extra: Record<string, unknown> = {}) => ({
    controlPV: 'B',
    readbackPV: 'B',
    bit,
    buttonType: 'toggle',
    label: String(bit),
    ...extra,
  });
  async function click(channel: Channel, props: Record<string, unknown>, detail = 1) {
    pvState.B = channel;
    sent = [];
    const { btn, unmount } = show(props);
    fireEvent.click(btn, { detail });
    await flush();
    unmount();
    return { sent, btn };
  }

  it('a click writes the last readback word with its bit flipped, in the readback sign', async () => {
    expect((await click(scalar(0b0001), cell(3))).sent).toEqual([0b1001]);
    expect((await click(scalar(0b1001), cell(3))).sent).toEqual([0b0001]);
    expect((await click(scalar(-8), cell(0))).sent).toEqual([-7]);
    expect((await click(scalar(2 ** 31), cell(0))).sent).toEqual([2 ** 31 + 1]);
  });

  it('nothing while the readback is not known', async () => {
    pvState.B = { connected: false, value: undefined };
    const { btn } = show(cell(3));
    fireEvent.click(btn, { detail: 1 });
    await flush();
    expect(runs).toEqual([]);
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    expect(document.body.textContent).toContain(BIT_VALUE_UNKNOWN);
  });

  it('nothing without write access', async () => {
    pvState.B = scalar(0);
    const { btn } = show(cell(3, { writesInert: 'No write access' }));
    fireEvent.click(btn, { detail: 1 });
    await flush();
    expect(runs).toEqual([]);
  });

  it('nothing on an enum or a string channel', async () => {
    const en: Channel = { connected: true, value: 1, valueKind: 'enum', enumChoices: ['A', 'B'] };
    const r = await click(en, cell(0));
    expect(r.sent).toEqual([]);
    pvState.B = en;
    show(cell(0));
    expect(document.body.textContent).toContain(BIT_NOT_ON_NUMBER);
    cleanup();
    expect(
      (await click({ connected: true, value: '5', valueKind: 'string' }, cell(0))).sent
    ).toEqual([]);
    expect(runs).toEqual([]);
  });

  it('with signedWord, setting the mapped bit 31 writes the negative 32-bit word', async () => {
    expect((await click(scalar(0), cell(31, { signedWord: true }))).sent).toEqual([-2147483648]);
    expect((await click(scalar(5), cell(31, { signedWord: true }))).sent).toEqual([-2147483643]);
    expect(runs.at(-1)).toEqual([{ pv: 'B', bit: { index: 31, on: true, signed: true } }]);
    // Without signedWord the word keeps the readback's sign.
    expect((await click(scalar(0), cell(31))).sent).toEqual([2147483648]);
  });

  it('the cell whose mapped bit is 31 is the signed one, whatever its label', async () => {
    const props = cell(31, { signedWord: true, label: '0' });
    expect((await click(scalar(1), props)).sent).toEqual([-2147483647]);
  });

  it('with signedWord, clearing the mapped bit 31 writes the word without it', async () => {
    expect((await click(scalar(-2147483648), cell(31, { signedWord: true }))).sent).toEqual([0]);
    expect((await click(scalar(-2147483643), cell(31, { signedWord: true }))).sent).toEqual([5]);
    // A readback stated unsigned (2^31 + 5) reads the same word.
    expect((await click(scalar(2 ** 31 + 5), cell(31, { signedWord: true }))).sent).toEqual([5]);
  });

  it('nothing while the readback is not known', async () => {
    const r = await click({ connected: false, value: undefined }, cell(31, { signedWord: true }));
    expect(r.sent).toEqual([]);
    expect(runs).toEqual([]);
  });

  it('Enter and Space activate a cell, bit 31 included, and write one click value', async () => {
    // The click a key activation raises carries no pointer press (detail 0).
    expect((await click(scalar(0), cell(31, { signedWord: true }), 0)).sent).toEqual([-2147483648]);
    expect((await click(scalar(0b0001), cell(3), 0)).sent).toEqual([0b1001]);
  });
});
