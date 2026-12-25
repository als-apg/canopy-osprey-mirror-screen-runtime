// pv-slider with `increment` set: caQtDM's caSlider stepping: what each
// gesture writes, and when nothing is written, which always includes an inert
// control and a channel without write access. Without `increment` the slider
// keeps the Carbon behaviour.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService } from '../writeGate/types.js';

interface Channel {
  connected: boolean;
  value: number | string | undefined;
  timestamp: number;
  valueKind?: string;
  enumChoices?: string[];
  lowerLimit?: number;
  upperLimit?: number;
}

let channel: Channel;
let tick = 1;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    severity: 0,
    displayValue: '',
    units: '',
    precision: 0,
    ...channel,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

const { CarbonPVSlider } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const Slider = CarbonPVSlider as React.FC<WidgetRendererProps>;

let runs: unknown[] = [];
let asks = false;
let limits: { low: number; high: number } | null = null;
const gate: WriteGateService = {
  confirmWrites: () => asks,
  controlLimits: () => limits,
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

/** One readback update: a new monitor value with a new timestamp. */
function readback(value: Channel['value'], kind = 'scalar', extra: Partial<Channel> = {}): Channel {
  tick += 1;
  return {
    connected: true,
    value,
    timestamp: tick,
    valueKind: kind,
    lowerLimit: 0,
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
  limits = { low: -1000, high: 1000 };
  channel = readback(50);
});

const base = {
  id: 'w',
  layout: { x: 0, y: 0, width: 200, height: 20 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

// The slider rectangle: 200 px along (horizontal) or up (vertical), 0…100,
// so the handle of the shown value v sits at 2·v px from the low end.
const RECT = { left: 0, top: 0, width: 200, height: 20 } as DOMRect;
const UPRIGHT = { left: 0, top: 0, width: 20, height: 200 } as DOMRect;

function show(props: Record<string, unknown> = {}) {
  const tree = (p: Record<string, unknown>) => (
    <WriteGate.Provider value={gate}>
      <Slider {...base} props={{ pvName: 'DEV:SL', increment: 1, ...p }} />
    </WriteGate.Provider>
  );
  const r = render(tree(props));
  const el = () => screen.getByRole('slider');
  const vertical = props.orientation === 'vertical';
  el().getBoundingClientRect = () => (vertical ? UPRIGHT : RECT);
  /** A pointer at `at` px from the low end of the slider. */
  const point = (at: number) =>
    vertical ? { clientX: 10, clientY: 200 - at } : { clientX: at, clientY: 10 };
  return {
    el,
    point,
    rerender: (p: Record<string, unknown> = props) => {
      r.rerender(tree(p));
      el().getBoundingClientRect = () => (vertical ? UPRIGHT : RECT);
    },
    /** A primary press at `at`, and its release there. */
    press: (at: number, init: Record<string, unknown> = {}) => {
      fireEvent.mouseDown(el(), { button: 0, ...point(at), ...init });
      fireEvent.mouseUp(window, { button: 0, ...point(at), ...init });
    },
    /** Keyboard focus, as a click on the handle gives it (no write: no move). */
    focus: () => {
      const at = (Number(el().getAttribute('aria-valuenow')) / 100) * 200;
      fireEvent.mouseDown(el(), { button: 0, ...point(at) });
      fireEvent.mouseUp(window, { button: 0, ...point(at) });
    },
    key: (key: string, init: Record<string, unknown> = {}) => {
      fireEvent.keyDown(el(), { key, ...init });
      fireEvent.keyUp(el(), { key, ...init });
    },
  };
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('arrow keys', () => {
  it('ArrowRight/ArrowLeft step the shown value by increment, written once at key-up', async () => {
    const s = show({ increment: 2 });
    s.focus();
    expect(document.activeElement).toBe(s.el());
    fireEvent.keyDown(s.el(), { key: 'ArrowRight' });
    fireEvent.keyDown(s.el(), { key: 'ArrowRight' });
    fireEvent.keyDown(s.el(), { key: 'ArrowRight' });
    await flush();
    expect(runs).toEqual([]);
    fireEvent.keyUp(s.el(), { key: 'ArrowRight' });
    await flush();
    expect(runs).toEqual([56]);
    channel = readback(50);
    s.rerender();
    s.key('ArrowLeft');
    await flush();
    expect(runs).toEqual([56, 48]);
  });

  it('Ctrl or Cmd steps 10 × increment; Shift no multiplier', async () => {
    const s = show({ increment: 2 });
    s.focus();
    s.key('ArrowRight', { ctrlKey: true });
    await flush();
    channel = readback(50);
    s.rerender();
    s.key('ArrowLeft', { metaKey: true });
    await flush();
    channel = readback(50);
    s.rerender();
    s.key('ArrowRight', { shiftKey: true });
    await flush();
    expect(runs).toEqual([70, 30, 52]);
  });

  it('the shown value is the readback bounded to the range (120 on 0…100: Down writes 99)', async () => {
    channel = readback(120);
    const s = show({ orientation: 'vertical' });
    s.focus();
    s.key('ArrowDown');
    await flush();
    expect(runs).toEqual([99]);
  });

  it('the result is bounded to the range', async () => {
    channel = readback(99.5);
    const s = show({ increment: 2 });
    s.focus();
    s.key('ArrowRight');
    await flush();
    expect(runs).toEqual([100]);
  });

  it('an upright slider steps on ArrowUp/ArrowDown', async () => {
    const s = show({ orientation: 'vertical' });
    s.focus();
    s.key('ArrowUp');
    await flush();
    channel = readback(50);
    s.rerender();
    s.key('ArrowDown');
    await flush();
    expect(runs).toEqual([51, 49]);
  });

  it('perpendicular arrows, Home, End, PageUp and PageDown write nothing', async () => {
    const h = show();
    h.focus();
    for (const k of ['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']) h.key(k);
    await flush();
    cleanup();
    const v = show({ orientation: 'vertical' });
    v.focus();
    for (const k of ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']) v.key(k);
    await flush();
    expect(runs).toEqual([]);
  });

  it('no keyboard focus writes nothing: never by Tab, and lost when the pointer leaves', async () => {
    const s = show();
    expect(s.el().getAttribute('tabindex')).toBe('-1');
    s.key('ArrowRight'); // no focus yet
    await flush();
    s.focus();
    fireEvent.mouseLeave(s.el());
    expect(document.activeElement).not.toBe(s.el());
    s.key('ArrowRight');
    await flush();
    expect(runs).toEqual([]);
  });

  it('a result equal to the shown value writes nothing', async () => {
    channel = readback(100);
    const s = show();
    s.focus();
    s.key('ArrowRight');
    await flush();
    expect(runs).toEqual([]);
  });

  it('an enum or a string channel writes nothing; inert writes nothing', async () => {
    channel = readback(1, 'enum', { enumChoices: ['A', 'B', 'C'] });
    let s = show();
    s.focus();
    s.key('ArrowRight');
    cleanup();
    channel = readback('abc', 'string');
    s = show();
    s.focus();
    s.key('ArrowRight');
    cleanup();
    channel = readback(50);
    s = show({ writesInert: 'hidden by a rule' });
    s.focus();
    s.key('ArrowRight');
    await flush();
    expect(runs).toEqual([]);
  });

  // A step taken while the last step's put is still unanswered (no answer,
  // no readback yet) is one put of one step as well: Right then Left from 50
  // puts 51, then 50. The channel is never left at 51 under a slider that
  // shows 50 (ArrowLeft after a late answer).
  it('a key step while the last put is unanswered is put too (51, then 50)', async () => {
    const saved = gate.run;
    let answer: () => void = () => {};
    const held = new Promise<void>((r) => {
      answer = r;
    });
    gate.run = async (writes, ...rest) => {
      const out = await saved(writes, ...rest);
      await held;
      return out;
    };
    try {
      const s = show();
      s.focus();
      s.key('ArrowRight');
      await flush();
      expect(runs).toEqual([51]);
      expect(s.el().getAttribute('aria-valuenow')).toBe('51');
      s.key('ArrowLeft');
      await flush();
      expect(s.el().getAttribute('aria-valuenow')).toBe('50');
      answer();
      await flush();
      expect(runs).toEqual([51, 50]);
    } finally {
      gate.run = saved;
    }
  });

  it('a key step does not move the trough base', async () => {
    const s = show();
    s.focus();
    fireEvent.keyDown(s.el(), { key: 'ArrowRight' });
    s.key('ArrowRight');
    await flush();
    expect(runs).toEqual([52]);
    s.press(190); // base is still the readback 50
    await flush();
    expect(runs).toEqual([52, 51]);
  });
});

describe('a press on the trough', () => {
  it('steps the base by increment toward the pointer, never a jump to it', async () => {
    const s = show({ increment: 3 });
    s.press(190);
    await flush();
    expect(runs).toEqual([53]);
    s.press(10); // the base moved to 53
    await flush();
    expect(runs).toEqual([53, 50]);
  });

  it('the base is the last readback, moved by each trough step since', async () => {
    const s = show();
    s.press(190);
    s.press(190);
    await flush();
    expect(runs).toEqual([51, 52]);
    channel = readback(70);
    s.rerender();
    s.press(190);
    await flush();
    expect(runs).toEqual([51, 52, 71]);
  });

  it('not snapped to a grid', async () => {
    channel = readback(50.25);
    const s = show({ increment: 10 });
    s.press(190);
    await flush();
    expect(runs).toEqual([60.25]);
  });

  it('above the control high → the control high; below the control low → the control low', async () => {
    limits = { low: 48.5, high: 50.5 };
    const s = show({ increment: 2 });
    s.press(190);
    await flush();
    channel = readback(50);
    s.rerender();
    s.press(10);
    await flush();
    expect(runs).toEqual([50.5, 48.5]);
  });

  it('a step that crosses a display limit from inside stops at it', async () => {
    channel = readback(96);
    const s = show({ increment: 5 });
    s.press(10); // handle at 192: a lower press first
    await flush();
    channel = readback(96);
    s.rerender();
    s.press(199.9);
    await flush();
    expect(runs).toEqual([91, 100]);
  });

  it('a base outside the range is not bounded first (120 on 0…100: a lower press writes 119)', async () => {
    channel = readback(120);
    const s = show();
    s.press(50);
    await flush();
    expect(runs).toEqual([119]);
  });

  it('control limits absent or equal (0/0 included) write nothing', async () => {
    for (const l of [null, { low: 0, high: 0 }, { low: 5, high: 5 }, { low: 9, high: 1 }]) {
      limits = l;
      const s = show();
      s.press(190);
      await flush();
      cleanup();
    }
    expect(runs).toEqual([]);
  });

  it('a press on the handle, outside the rectangle, or not with the primary button writes nothing', async () => {
    const s = show();
    s.press(100); // the handle
    s.press(250); // outside the slider rectangle
    s.press(-5);
    for (const button of [1, 2, 3, 4]) s.press(190, { button });
    await flush();
    expect(runs).toEqual([]);
  });

  it('an enum or a string channel writes nothing; inert writes nothing', async () => {
    channel = readback(1, 'enum', { enumChoices: ['A', 'B', 'C'] });
    let s = show();
    s.press(190);
    cleanup();
    channel = readback('abc', 'string');
    s = show();
    s.press(190);
    cleanup();
    channel = readback(50);
    s = show({ writesInert: 'hidden by a rule' });
    s.press(190);
    cleanup();
    s = show({ enabled: false });
    s.press(190);
    await flush();
    expect(runs).toEqual([]);
  });

  it('an upright slider steps toward the pointer above or below the handle', async () => {
    const s = show({ orientation: 'vertical' });
    s.press(190);
    s.press(10);
    await flush();
    expect(runs).toEqual([51, 50]);
  });
});

describe('holding the trough press', () => {
  it('repeats every 200 ms (first tick 200 ms after the press); release ends it', async () => {
    vi.useFakeTimers();
    const s = show();
    fireEvent.mouseDown(s.el(), { button: 0, ...s.point(190) });
    await advance(0);
    expect(runs).toEqual([51]);
    await advance(199);
    expect(runs).toEqual([51]);
    await advance(1);
    expect(runs).toEqual([51, 52]);
    await advance(200);
    expect(runs).toEqual([51, 52, 53]);
    fireEvent.mouseUp(window, { button: 0 });
    await advance(1000);
    expect(runs).toEqual([51, 52, 53]);
  });

  it('the direction is fixed at the press; it continues past the pointer to the limit and is not stopped by leaving', async () => {
    vi.useFakeTimers();
    limits = { low: 0, high: 53.5 };
    const s = show();
    fireEvent.mouseDown(s.el(), { button: 0, ...s.point(110) }); // right of the handle
    fireEvent.mouseLeave(s.el());
    fireEvent.mouseMove(window, { ...s.point(0) });
    await advance(800);
    fireEvent.mouseUp(window, { button: 0 });
    expect(runs.slice(0, 4)).toEqual([51, 52, 53, 53.5]);
    expect(Math.max(...(runs as number[]))).toBe(53.5);
  });

  it('each tick is judged again: inert or control limits lost there write nothing', async () => {
    vi.useFakeTimers();
    const s = show();
    fireEvent.mouseDown(s.el(), { button: 0, ...s.point(190) });
    await advance(200);
    expect(runs).toEqual([51, 52]);
    limits = null;
    await advance(400);
    expect(runs).toEqual([51, 52]);
    limits = { low: -1000, high: 1000 };
    s.rerender({ writesInert: 'hidden by a rule' });
    await advance(400);
    expect(runs).toEqual([51, 52]);
    fireEvent.mouseUp(window, { button: 0 });
  });

  it('while a write asks (willAsk), a press makes one step only', async () => {
    vi.useFakeTimers();
    asks = true;
    const s = show();
    fireEvent.mouseDown(s.el(), { button: 0, ...s.point(190) });
    await advance(1000);
    fireEvent.mouseUp(window, { button: 0 });
    await advance(10);
    expect(runs).toEqual([51]);
  });
});

describe('the mouse wheel', () => {
  it('the base + increment in the direction of the delta, no focus needed, one write per event', async () => {
    const s = show({ increment: 2 });
    fireEvent.wheel(s.el(), { deltaY: -100 });
    fireEvent.wheel(s.el(), { deltaY: -3 });
    await flush();
    expect(runs).toEqual([52, 54]);
    fireEvent.wheel(s.el(), { deltaY: 100 });
    await flush();
    expect(runs).toEqual([52, 54, 52]);
  });

  it('clamped as a trough step', async () => {
    limits = { low: 0, high: 50.5 };
    channel = readback(50);
    const s = show({ increment: 2 });
    fireEvent.wheel(s.el(), { deltaY: -100 });
    await flush();
    channel = readback(99);
    limits = { low: -1000, high: 1000 };
    s.rerender();
    fireEvent.wheel(s.el(), { deltaY: -100 });
    await flush();
    expect(runs).toEqual([50.5, 100]);
  });

  it('a zero delta, control limits absent or equal (0/0) write nothing', async () => {
    let s = show();
    fireEvent.wheel(s.el(), { deltaY: 0 });
    for (const l of [null, { low: 0, high: 0 }]) {
      limits = l;
      fireEvent.wheel(s.el(), { deltaY: -100 });
    }
    cleanup();
    limits = { low: -1000, high: 1000 };
    channel = readback(1, 'enum', { enumChoices: ['A', 'B', 'C'] });
    s = show();
    fireEvent.wheel(s.el(), { deltaY: -100 });
    cleanup();
    channel = readback('abc', 'string');
    s = show();
    fireEvent.wheel(s.el(), { deltaY: -100 });
    cleanup();
    channel = readback(50);
    s = show({ writesInert: 'hidden by a rule' });
    fireEvent.wheel(s.el(), { deltaY: -100 });
    await flush();
    expect(runs).toEqual([]);
  });
});

describe('dragging the handle', () => {
  it('the value under the pointer, written once at release, not snapped to the increment', async () => {
    const s = show({ increment: 10 });
    fireEvent.mouseDown(s.el(), { button: 0, ...s.point(100) });
    fireEvent.mouseMove(window, { ...s.point(130) });
    fireEvent.mouseMove(window, { ...s.point(147) });
    await flush();
    expect(runs).toEqual([]);
    expect(s.el().getAttribute('aria-valuenow')).toBe('73.5');
    fireEvent.mouseUp(window, { button: 0, ...s.point(147) });
    await flush();
    expect(runs).toEqual([73.5]);
  });

  it('control limits are not needed; the drag is bounded to the range', async () => {
    limits = null;
    const s = show();
    fireEvent.mouseDown(s.el(), { button: 0, ...s.point(100) });
    fireEvent.mouseMove(window, { ...s.point(400) });
    fireEvent.mouseUp(window, { button: 0 });
    await flush();
    expect(runs).toEqual([100]);
  });

  it('an enum or a string channel writes nothing; inert writes nothing', async () => {
    const drag = (s: ReturnType<typeof show>, from: number) => {
      fireEvent.mouseDown(s.el(), { button: 0, ...s.point(from) });
      fireEvent.mouseMove(window, { ...s.point(160) });
      fireEvent.mouseUp(window, { button: 0 });
    };
    channel = readback(1, 'enum', { enumChoices: ['A', 'B', 'C'] });
    drag(show(), 2);
    cleanup();
    channel = readback('abc', 'string');
    drag(show(), 0);
    cleanup();
    channel = readback(50);
    drag(show({ writesInert: 'hidden by a rule' }), 100);
    await flush();
    expect(runs).toEqual([]);
  });
});

describe('the context menu', () => {
  it('no Change Increment / Value Apply menu; nothing is written', async () => {
    const s = show();
    fireEvent.contextMenu(s.el(), { button: 2, ...s.point(190) });
    fireEvent.mouseDown(s.el(), { button: 2, ...s.point(190) });
    fireEvent.mouseUp(window, { button: 2 });
    await flush();
    expect(screen.queryByText(/Change Increment/i)).toBeNull();
    expect(screen.queryByText(/Value Apply/i)).toBeNull();
    expect(runs).toEqual([]);
  });
});

describe('without increment', () => {
  it('keeps the Carbon slider: no trough step and no wheel step', async () => {
    render(
      <WriteGate.Provider value={gate}>
        <Slider {...base} props={{ pvName: 'DEV:SL' }} />
      </WriteGate.Provider>
    );
    expect(document.querySelector('.carbon-pv-slider__stepping')).toBeNull();
    expect(document.querySelector('.cds--slider')).not.toBeNull();
    const el = screen.getByRole('slider');
    fireEvent.wheel(el, { deltaY: -100 });
    await flush();
    expect(runs).toEqual([]);
  });
});
