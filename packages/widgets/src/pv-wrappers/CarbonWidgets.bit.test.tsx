// A button or checkbox on one bit of a channel (`bit`) shows that bit and
// writes the channel's current word with only that bit changed, through the
// gate, and writes nothing while the current word is not known. Without `bit`
// they behave as before.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteRequest } from '../writeGate/types.js';

let pvState: Record<string, { connected: boolean; value: number | string | undefined }> = {};
let puts: [string, unknown][] = [];

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: (address && pvState[address]?.connected) || false,
    value: address ? pvState[address]?.value : undefined,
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
const { BIT_NOT_VALID, BIT_VALUE_UNKNOWN, BIT_WORD_CHANGED } = await import('./bits.js');

let runs: WriteRequest[][] = [];
const gate: WriteGateService = {
  confirmWrites: () => false,
  run: async (writes, options) => {
    // A momentary press runs with its release as the tail, sent when the hold ends.
    const all = [...writes, ...(options?.tail ? await options.tail : [])];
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

afterEach(cleanup);
beforeEach(() => {
  pvState = {};
  runs = [];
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
    expect(runs).toEqual([[{ pv: 'W', value: 0b1011 }]]);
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
    expect(runs.flat().map((w) => [w.pv, w.value])).toEqual([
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
    expect(runs).toEqual([[{ pv: 'W', value: 0b0010 }]]);
  });

  it('writes nothing while the current word is not known', async () => {
    pvState['W'] = { connected: true, value: 'busy' };
    show(W.CarbonPVButton, { controlPV: 'W', bit: 3, buttonType: 'toggle', label: 'B' });
    const btn = screen.getByRole('button');
    expect(btn.getAttribute('title')).toBe(BIT_VALUE_UNKNOWN);
    fireEvent.click(btn);
    show(W.CarbonPVCheckbox, { pvName: 'W', bit: 3, label: 'cb' });
    fireEvent.click(screen.getByRole('checkbox'));
    await flush();
    expect(runs).toEqual([]);
  });

  it('without a bit, a toggle writes 0 or 1 as before', async () => {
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
    expect(runs).toEqual([[{ pv: 'W', value: -1 }]]);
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
  // asks the run's check, as a gate does, and sends nothing on a reason.
  let confirm: () => void = () => {};
  let checked: (string | null)[] = [];
  const asking: WriteGateService = {
    confirmWrites: () => true,
    run: (writes, options) =>
      new Promise((resolve) => {
        confirm = () => {
          const reasons = writes.map((w, i) => options?.check?.(w, i) ?? null);
          checked = reasons;
          if (reasons.some((r) => r !== null)) return resolve([]);
          runs.push([...writes]);
          resolve([]);
        };
      }),
  };
  beforeEach(() => {
    checked = [];
  });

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

  it.each([
    ['button', W.CarbonPVButton, { controlPV: 'W', bit: 0, buttonType: 'toggle', label: 'B' }],
    ['checkbox', W.CarbonPVCheckbox, { pvName: 'W', bit: 0, label: 'cb' }],
    ['toggle', W.CarbonPVToggle, { pvName: 'W', bit: 0, label: 'tg' }],
  ])(
    'a %s sends nothing when the word changed before the dialog was confirmed',
    async (_n, C, props) => {
      pvState['W'] = { connected: true, value: 0b0100 };
      const update = showAsking(C, props);
      const target =
        _n === 'button'
          ? screen.getByRole('button')
          : _n === 'checkbox'
            ? screen.getByRole('checkbox')
            : screen.getByRole('switch');
      fireEvent.click(target);
      await flush();
      pvState['W'] = { connected: true, value: 0b0110 };
      update();
      act(() => confirm());
      await flush();
      expect(checked).toEqual([BIT_WORD_CHANGED]);
      expect(runs).toEqual([]);
    }
  );

  it('sends the word when it did not change', async () => {
    pvState['W'] = { connected: true, value: 0b0100 };
    const update = showAsking(W.CarbonPVCheckbox, { pvName: 'W', bit: 0, label: 'cb' });
    fireEvent.click(screen.getByRole('checkbox'));
    await flush();
    update();
    act(() => confirm());
    await flush();
    expect(runs).toEqual([[{ pv: 'W', value: 0b0101 }]]);
  });

  it('a momentary press sends nothing when the word changed before the dialog was confirmed', async () => {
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
    // The press is refused; a release is never checked, and with the press
    // not sent it is not sent either.
    expect(checked).toEqual([BIT_WORD_CHANGED, null]);
    expect(runs).toEqual([]);
  });
});

describe('the release of a momentary button on one bit', () => {
  // A gate that sends each write as the real one does: the check before each
  // listed write, the value a write
  // computes when it is sent, and the release only after a press that went.
  // Sending changes the channel; `between` runs after the press is sent.
  let between: () => Promise<void> = async () => {};
  let refusePress = false;
  let sent: { value: unknown; release?: boolean }[] = [];
  const sending = (confirm: boolean): WriteGateService => ({
    confirmWrites: () => confirm,
    run: async (writes, options) => {
      const all = [...writes];
      for (const [i, w] of all.entries()) {
        if (refusePress && w.release !== true) return [];
        if (options?.check?.(w, i)) return [];
        const value = w.valueAtSend?.() ?? w.value;
        sent.push({ value, ...(w.release ? { release: true } : {}) });
        pvState['W'] = { connected: true, value: value as number };
        if (i === 0) await between();
      }
      for (const w of options?.tail ? await options.tail : []) {
        const value = w.valueAtSend?.() ?? w.value;
        sent.push({ value, ...(w.release ? { release: true } : {}) });
        pvState['W'] = { connected: true, value: value as number };
      }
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

  it('restores its bit in the word after the press when the word is not known at release', async () => {
    pvState['W'] = { connected: true, value: 0b0100 };
    const update = showWith(sending(false));
    fireEvent.pointerDown(screen.getByRole('button'), { pointerId: 1 });
    await flush();
    pvState['W'] = { connected: false, value: undefined };
    update();
    fireEvent.pointerUp(window, { pointerId: 1 });
    await flush();
    expect(sent).toEqual([{ value: 0b0101 }, { value: 0b0100, release: true }]);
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
