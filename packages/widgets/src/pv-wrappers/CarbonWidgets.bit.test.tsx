// A button or checkbox on one bit of a channel (`bit`) shows that bit and
// writes only it: the gate is handed the bit and the state asked for at the
// click, and the word is computed from the channel's value when the write is
// sent (`valueToSend`). A control writes nothing while the current word is not
// known. Without `bit` they behave as before.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';

let pvState: Record<
  string,
  { connected: boolean; value: number | string | undefined; valueKind?: string }
> = {};
let puts: [string, unknown][] = [];

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: (address && pvState[address]?.connected) || false,
    value: address ? pvState[address]?.value : undefined,
    valueKind: address
      ? (pvState[address]?.valueKind ??
        (typeof pvState[address]?.value === 'string' ? 'string' : 'scalar'))
      : undefined,
    displayValue: address ? String(pvState[address]?.value ?? '') : '',
    severity: 0,
    precision: 0,
    // A local channel never reaches the gate: it is written through the handle.
    put: (value: unknown) => {
      if (!address?.startsWith('loc://')) throw new Error('a write must go through the gate');
      puts.push([address, value]);
    },
  }),
}));

const W = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { BIT_NOT_VALID, BIT_VALUE_UNKNOWN } = await import('./bits.js');
const { valueToSend } = await import('../writeGate/types.js');

/** The channel's value as a gate reads it when it sends: none while disconnected. */
const valueNow = (pv: string): unknown => (pvState[pv]?.connected ? pvState[pv]?.value : undefined);

let runs: WriteRequest[][] = [];
/** What a gate sent: each write's value computed when it was sent. */
let sentWords: [string, unknown][] = [];
const gate: WriteGateService = {
  confirmWrites: () => false,
  run: async (writes, options) => {
    // A momentary press runs with its release as the tail, sent when the hold ends.
    const all = [...writes, ...(options?.tail ? await options.tail : [])];
    runs.push(all);
    for (const w of all) sentWords.push([w.pv, valueToSend(w, valueNow(w.pv))]);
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
  sentWords = [];
  puts = [];
});

const base = {
  id: 'w-1',
  layout: { x: 0, y: 0, width: 40, height: 40 },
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

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

describe('button and checkbox on one bit', () => {
  it('a toggle flips only its bit of the current word', async () => {
    pvState['W'] = { connected: true, value: 0b1001 };
    show(W.CarbonPVButton, {
      controlPV: 'W',
      readbackPV: 'W',
      bit: 1,
      buttonType: 'toggle',
      label: 'B',
    });
    fireEvent.click(screen.getByRole('button'));
    await flush();
    expect(runs).toEqual([[{ pv: 'W', bit: { index: 1, on: true } }]]);
    expect(sentWords).toEqual([['W', 0b1011]]);
  });

  it('a push button sets its bit on press and clears it on release', async () => {
    pvState['W'] = { connected: true, value: 0b0100 };
    show(W.CarbonPVButton, {
      controlPV: 'W',
      bit: 0,
      buttonType: 'push',
      pressValue: 1,
      releaseValue: 0,
      label: 'B',
    });
    fireEvent.pointerDown(screen.getByRole('button'), { pointerId: 1 });
    fireEvent.pointerUp(window, { pointerId: 1 });
    await flush();
    expect(runs.flat()).toEqual([
      { pv: 'W', bit: { index: 0, on: true } },
      { pv: 'W', bit: { index: 0, on: false }, release: true },
    ]);
    expect(sentWords).toEqual([
      ['W', 0b0101],
      ['W', 0b0100],
    ]);
  });

  it('a checkbox shows its bit and writes only it', async () => {
    pvState['W'] = { connected: true, value: 0b0110 };
    show(W.CarbonPVCheckbox, { pvName: 'W', bit: 2, label: 'cb' });
    const cb = screen.getByRole('checkbox') as HTMLInputElement;
    expect(cb.checked).toBe(true);
    fireEvent.click(cb);
    await flush();
    expect(runs).toEqual([[{ pv: 'W', bit: { index: 2, on: false } }]]);
    expect(sentWords).toEqual([['W', 0b0010]]);
  });

  it('writes nothing while the current word is not known', async () => {
    pvState['W'] = { connected: true, value: 'busy', valueKind: 'scalar' };
    show(W.CarbonPVButton, { controlPV: 'W', bit: 3, buttonType: 'toggle', label: 'B' });
    const btn = screen.getByRole('button');
    expect(btn.getAttribute('title')).toBe(BIT_VALUE_UNKNOWN);
    fireEvent.click(btn);
    show(W.CarbonPVCheckbox, { pvName: 'W', bit: 3, label: 'cb' });
    fireEvent.click(screen.getByRole('checkbox'));
    await flush();
    expect(runs).toEqual([]);
  });

  it('without a bit, a toggle of a non-zero word writes 0', async () => {
    pvState['W'] = { connected: true, value: 0b1001 };
    show(W.CarbonPVButton, { controlPV: 'W', readbackPV: 'W', buttonType: 'toggle', label: 'B' });
    fireEvent.click(screen.getByRole('button'));
    await flush();
    expect(runs).toEqual([[{ pv: 'W', value: 0 }]]);
  });
});

describe('a control on a signed word', () => {
  it('a toggle writes the signed word back signed', async () => {
    pvState['W'] = { connected: true, value: -2 };
    show(W.CarbonPVButton, { controlPV: 'W', bit: 0, buttonType: 'toggle', label: 'B' });
    fireEvent.click(screen.getByRole('button'));
    await flush();
    expect(runs).toEqual([[{ pv: 'W', bit: { index: 0, on: true } }]]);
    expect(sentWords).toEqual([['W', -1]]);
  });

  it('a fractional value shows and changes the bits of its whole part, as the byte indicator reads it', async () => {
    // An ao at 48.7: the indicator shows bits 4 and 5 (48); the control on bit 4 shows it set,
    // and a toggle of bit 0 writes 49.
    pvState['W'] = { connected: true, value: 48.7 };
    show(W.CarbonPVByteIndicator, {
      pvName: 'W',
      numBits: 8,
      onColor: '#ff0000',
      offColor: '#00ff00',
    });
    const cells = Array.from(
      document.querySelectorAll<HTMLElement>('.carbon-pv-byte > div'),
      (c) => c.style.backgroundColor
    );
    const red = 'rgb(255, 0, 0)';
    expect(cells.flatMap((c, i) => (c === red ? [i] : []))).toEqual([4, 5]);
    show(W.CarbonPVButton, {
      controlPV: 'W',
      readbackPV: 'W',
      bit: 4,
      buttonType: 'toggle',
      label: '4',
      onColor: '#ff0000',
      offColor: '#00ff00',
    });
    const four = screen.getByRole('button');
    expect(four.getAttribute('title')).not.toBe(BIT_VALUE_UNKNOWN);
    expect(four.style.backgroundColor).toBe(red);
    show(W.CarbonPVButton, { controlPV: 'W', bit: 0, buttonType: 'toggle', label: '0' });
    fireEvent.click(screen.getByRole('button', { name: '0' }));
    await flush();
    expect(sentWords).toEqual([['W', 49]]);
  });

  it('a word out of the 32-bit range writes nothing', async () => {
    pvState['W'] = { connected: true, value: 2 ** 32 };
    show(W.CarbonPVButton, { controlPV: 'W', bit: 0, buttonType: 'toggle', label: 'B' });
    const btn = screen.getByRole('button');
    expect(btn.getAttribute('title')).toBe(BIT_VALUE_UNKNOWN);
    fireEvent.click(btn);
    show(W.CarbonPVCheckbox, { pvName: 'W', bit: 0, label: 'cb' });
    fireEvent.click(screen.getByRole('checkbox'));
    await flush();
    expect(runs).toEqual([]);
  });
});

describe('a control whose bit is set but not valid', () => {
  it.each(['${CH}', '32', 'x'])('writes nothing and says why (bit %j)', async (bit) => {
    pvState['W'] = { connected: true, value: 0b1001 };
    show(W.CarbonPVButton, {
      controlPV: 'W',
      readbackPV: 'W',
      bit,
      buttonType: 'toggle',
      label: 'B',
    });
    const btn = screen.getByRole('button');
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    expect(btn.getAttribute('title')).toBe(BIT_NOT_VALID);
    fireEvent.click(btn);
    show(W.CarbonPVButton, {
      controlPV: 'W',
      bit,
      buttonType: 'push',
      pressValue: 1,
      releaseValue: 0,
      label: 'P',
    });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'P' }), { pointerId: 1 });
    fireEvent.pointerUp(window, { pointerId: 1 });
    show(W.CarbonPVCheckbox, { pvName: 'W', bit, label: 'cb' });
    fireEvent.click(screen.getByRole('checkbox'));
    show(W.CarbonPVToggle, { pvName: 'W', bit, label: 'tg' });
    fireEvent.click(screen.getByRole('switch'));
    await flush();
    expect(runs).toEqual([]);
  });
});

describe('a control on one bit behind a confirmation dialog', () => {
  // A gate whose dialog stays open until the test confirms it; confirming
  // computes each write from the channel's value then, as a gate does, and
  // sends nothing for a write it cannot compute.
  let confirm: () => void = () => {};
  const asking: WriteGateService = {
    confirmWrites: () => true,
    run: (writes) =>
      new Promise((resolve) => {
        confirm = () => {
          for (const w of writes) {
            const value = valueToSend(w, valueNow(w.pv));
            if (value === null) break;
            sentWords.push([w.pv, value]);
            pvState[w.pv] = { connected: true, value: value as number };
          }
          resolve([]);
        };
      }),
  };

  function showAsking(C: unknown, props: Record<string, unknown>) {
    const Comp = C as React.FC<WidgetRendererProps>;
    const el = () => (
      <WriteGate.Provider value={asking}>
        <Comp {...base} props={props} />
      </WriteGate.Provider>
    );
    const r = render(el());
    return () => r.rerender(el());
  }

  const TOGGLE = { controlPV: 'W', bit: 0, buttonType: 'toggle', label: 'B' };
  const CONTROLS = [
    ['button', W.CarbonPVButton, TOGGLE],
    ['checkbox', W.CarbonPVCheckbox, { pvName: 'W', bit: 0, label: 'cb' }],
    ['toggle', W.CarbonPVToggle, { pvName: 'W', bit: 0, label: 'tg' }],
  ] as const;
  const control = (kind: string) =>
    kind === 'button'
      ? screen.getByRole('button')
      : kind === 'checkbox'
        ? screen.getByRole('checkbox')
        : screen.getByRole('switch');

  it.each(CONTROLS)(
    'a %s sends its bit in the word the channel holds at the confirm',
    async (kind, C, props) => {
      pvState['W'] = { connected: true, value: 0b0100 };
      const update = showAsking(C, props);
      fireEvent.click(control(kind));
      await flush();
      // Another bit of the word changes while the dialog is open.
      pvState['W'] = { connected: true, value: 0b0110 };
      update();
      act(() => confirm());
      await flush();
      expect(sentWords).toEqual([['W', 0b0111]]);
    }
  );

  it.each([
    [0b0100, 0b0101, 0b0101],
    [0b0101, 0b0100, 0b0100],
  ])(
    'a toggle whose bit someone else changed while the dialog was open keeps the state asked for (%i, then %i)',
    async (atClick, meanwhile, sends) => {
      pvState['W'] = { connected: true, value: atClick };
      const update = showAsking(W.CarbonPVButton, TOGGLE);
      fireEvent.click(screen.getByRole('button'));
      await flush();
      pvState['W'] = { connected: true, value: meanwhile };
      update();
      act(() => confirm());
      await flush();
      expect(sentWords).toEqual([['W', sends]]);
    }
  );

  it('a momentary press and its release each change only their bit of the word at the confirm', async () => {
    pvState['W'] = { connected: true, value: 0b0100 };
    const update = showAsking(W.CarbonPVButton, {
      controlPV: 'W',
      bit: 0,
      buttonType: 'push',
      pressValue: 1,
      releaseValue: 0,
      label: 'P',
    });
    fireEvent.pointerDown(screen.getByRole('button'), { pointerId: 1 });
    await flush();
    pvState['W'] = { connected: true, value: 0b0110 };
    update();
    act(() => confirm());
    await flush();
    expect(sentWords).toEqual([
      ['W', 0b0111],
      ['W', 0b0110],
    ]);
  });

  it('sends nothing when the channel has no word at the confirm', async () => {
    pvState['W'] = { connected: true, value: 0b0100 };
    const update = showAsking(W.CarbonPVCheckbox, { pvName: 'W', bit: 0, label: 'cb' });
    fireEvent.click(screen.getByRole('checkbox'));
    await flush();
    pvState['W'] = { connected: false, value: undefined };
    update();
    act(() => confirm());
    await flush();
    expect(sentWords).toEqual([]);
  });
});

describe('the release of a momentary button on one bit', () => {
  // A gate that sends each write as the real one does: the value computed when
  // it is sent, and the release only after a press that went. Sending changes
  // the channel; `between` runs after the press is sent.
  let between: () => Promise<void> = async () => {};
  let refusePress = false;
  let sent: { value: unknown; release?: boolean }[] = [];
  const sending = (confirm: boolean): WriteGateService => ({
    confirmWrites: () => confirm,
    run: async (writes, options) => {
      const send = (w: WriteRequest): boolean => {
        const value = valueToSend(w, valueNow(w.pv));
        if (value === null) return false;
        sent.push({ value, ...(w.release ? { release: true } : {}) });
        pvState['W'] = { connected: true, value: value as number };
        return true;
      };
      for (const [i, w] of writes.entries()) {
        if (refusePress && w.release !== true) return [];
        if (!send(w)) return [];
        if (i === 0) await between();
      }
      for (const w of options?.tail ? await options.tail : []) send(w);
      return [];
    },
  });
  beforeEach(() => {
    between = async () => {};
    refusePress = false;
    sent = [];
  });

  const props = {
    controlPV: 'W',
    bit: 0,
    buttonType: 'push',
    pressValue: 1,
    releaseValue: 0,
    label: 'P',
  };
  function showWith(gate: WriteGateService) {
    const el = () => (
      <WriteGate.Provider value={gate}>
        <W.CarbonPVButton {...base} props={props} />
      </WriteGate.Provider>
    );
    const r = render(el());
    return () => r.rerender(el());
  }

  it('is sent after the press changed the word, in one run with the press', async () => {
    pvState['W'] = { connected: true, value: 0b0100 };
    const update = showWith(sending(true));
    between = async () => {
      update();
    };
    fireEvent.pointerDown(screen.getByRole('button'), { pointerId: 1 });
    await flush();
    expect(sent).toEqual([{ value: 0b0101 }, { value: 0b0100, release: true }]);
  });

  it('is sent after the press changed the word, held until the pointer comes up', async () => {
    pvState['W'] = { connected: true, value: 0b0100 };
    const update = showWith(sending(false));
    fireEvent.pointerDown(screen.getByRole('button'), { pointerId: 1 });
    await flush();
    update();
    fireEvent.pointerUp(window, { pointerId: 1 });
    await flush();
    expect(sent).toEqual([{ value: 0b0101 }, { value: 0b0100, release: true }]);
  });

  it('keeps another bit that changed between press and release, in one run', async () => {
    pvState['W'] = { connected: true, value: 0b0100 };
    const update = showWith(sending(true));
    between = async () => {
      pvState['W'] = { connected: true, value: 0b1101 };
      update();
    };
    fireEvent.pointerDown(screen.getByRole('button'), { pointerId: 1 });
    await flush();
    expect(sent).toEqual([{ value: 0b0101 }, { value: 0b1100, release: true }]);
  });

  it('keeps another bit that changed between press and release, held', async () => {
    pvState['W'] = { connected: true, value: 0b0100 };
    const update = showWith(sending(false));
    fireEvent.pointerDown(screen.getByRole('button'), { pointerId: 1 });
    await flush();
    pvState['W'] = { connected: true, value: 0b1101 };
    update();
    fireEvent.pointerUp(window, { pointerId: 1 });
    await flush();
    expect(sent).toEqual([{ value: 0b0101 }, { value: 0b1100, release: true }]);
  });

  it('hands the gate the release as its bit, so a channel lost before the release sends none', async () => {
    pvState['W'] = { connected: true, value: 0b0100 };
    const update = showWith(sending(false));
    fireEvent.pointerDown(screen.getByRole('button'), { pointerId: 1 });
    await flush();
    pvState['W'] = { connected: false, value: undefined };
    update();
    fireEvent.pointerUp(window, { pointerId: 1 });
    await flush();
    expect(sent).toEqual([{ value: 0b0101 }]);
  });

  it('sends no release when the press was refused', async () => {
    pvState['W'] = { connected: true, value: 0b0100 };
    refusePress = true;
    showWith(sending(true));
    fireEvent.pointerDown(screen.getByRole('button'), { pointerId: 1 });
    await flush();
    expect(sent).toEqual([]);
  });
});

describe('a control on one bit of a local channel never written', () => {
  // An undeclared loc:// reads as disconnected until something writes it;
  // Phoebus reads it as 0, so a control on one of its bits starts from 0.
  function showLocal(C: unknown, props: Record<string, unknown>) {
    const Comp = C as React.FC<WidgetRendererProps>;
    const el = () => (
      <WriteGate.Provider value={gate}>
        <Comp {...base} props={props} />
      </WriteGate.Provider>
    );
    const r = render(el());
    return () => r.rerender(el());
  }

  it('a button on bit 0 writes 1 on the first click and 0 on the next', async () => {
    const update = showLocal(W.CarbonPVButton, {
      controlPV: 'loc://flag',
      readbackPV: 'loc://flag',
      bit: 0,
      buttonType: 'toggle',
      label: 'B',
    });
    const btn = screen.getByRole('button');
    expect(btn.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(btn);
    await flush();
    expect(puts).toEqual([['loc://flag', 1]]);
    pvState['loc://flag'] = { connected: true, value: 1 };
    update();
    fireEvent.click(screen.getByRole('button'));
    await flush();
    expect(puts).toEqual([
      ['loc://flag', 1],
      ['loc://flag', 0],
    ]);
  });

  it('a checkbox and a toggle on bit 0 write 1', async () => {
    showLocal(W.CarbonPVCheckbox, { pvName: 'loc://a', bit: 0, label: 'cb' });
    fireEvent.click(screen.getByRole('checkbox'));
    showLocal(W.CarbonPVToggle, { pvName: 'loc://b', bit: 0, label: 'tg' });
    fireEvent.click(screen.getByRole('switch'));
    await flush();
    expect(puts).toEqual([
      ['loc://a', 1],
      ['loc://b', 1],
    ]);
  });

  it('a momentary button releases its bit in the word the local channel holds at release', async () => {
    pvState['loc://w'] = { connected: true, value: 0b0100 };
    const update = showLocal(W.CarbonPVButton, {
      controlPV: 'loc://w',
      bit: 0,
      buttonType: 'push',
      pressValue: 1,
      releaseValue: 0,
      label: 'P',
    });
    fireEvent.pointerDown(screen.getByRole('button'), { pointerId: 1 });
    pvState['loc://w'] = { connected: true, value: 0b1101 };
    update();
    fireEvent.pointerUp(window, { pointerId: 1 });
    await flush();
    expect(puts).toEqual([
      ['loc://w', 0b0101],
      ['loc://w', 0b1100],
    ]);
  });

  it('a disconnected machine channel still writes nothing', async () => {
    pvState['W'] = { connected: false, value: 0 };
    show(W.CarbonPVButton, { controlPV: 'W', bit: 0, buttonType: 'toggle', label: 'B' });
    const btn = screen.getByRole('button');
    expect(btn.getAttribute('title')).toBe(BIT_VALUE_UNKNOWN);
    fireEvent.click(btn);
    await flush();
    expect(runs).toEqual([]);
  });
});

// caQtDM paints every cell of a lost word alike (`SetColorsNotConnected` →
// `setAlarmColors(NOTCONNECTED)`, cabytecontroller.cpp:219-229), so no bit
// reads as set. The cells are drawn as caBitnames' lost cells: no fill, a
// subtle outline, under the runtime's no-state cue.
describe('a bit cell on a lost word', () => {
  const CELL = {
    controlPV: 'DEV:WORD',
    readbackPV: 'DEV:WORD',
    bit: 3,
    label: '3',
    buttonType: 'toggle',
    onColor: '#0000ff',
    offColor: '#a0a0a4',
    foregroundColor: '#000000',
  };

  it('is not filled, neither in the on nor in the off colour', () => {
    pvState = { 'DEV:WORD': { connected: false, value: undefined } };
    show(W.CarbonPVButton, CELL);
    const cell = screen.getByRole('button', { name: '3' });
    expect(cell.getAttribute('data-pv-nostate')).toBe('true');
    expect(cell.style.backgroundColor).toBe('transparent');
    expect(cell.style.borderWidth).toBe('1px');
    expect(cell.style.borderStyle).toBe('solid');
  });

  it('keeps an authored background while lost', () => {
    pvState = { 'DEV:WORD': { connected: false, value: undefined } };
    show(W.CarbonPVButton, { ...CELL, backgroundColor: '#e8e8e8' });
    expect(screen.getByRole('button', { name: '3' }).style.backgroundColor).toBe(
      'rgb(232, 232, 232)'
    );
  });

  it('fills its state colour again once the word is back', () => {
    pvState = { 'DEV:WORD': { connected: true, value: 8 } };
    show(W.CarbonPVButton, CELL);
    expect(screen.getByRole('button', { name: '3' }).style.backgroundColor).toBe('rgb(0, 0, 255)');
  });
});
