// The scrollbar: arrows, keys and track presses write the value plus or minus
// a step or a page within the range, all through the gate; the channel's
// limits when it states them; inert while disabled; the confirmation asked.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService } from '../writeGate/types.js';

let pvState: {
  value: number | undefined;
  lowerLimit?: number;
  upperLimit?: number;
  connected?: boolean;
};

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: !!address && pvState.connected !== false,
    value: pvState.value,
    valueKind: 'scalar',
    lowerLimit: pvState.lowerLimit,
    upperLimit: pvState.upperLimit,
    severity: 0,
    put: () => {
      throw new Error('a write must go through the gate');
    },
  }),
}));

const { CarbonPVScrollbar } = await import('./CarbonWidgets.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const Bar = CarbonPVScrollbar as React.FC<WidgetRendererProps>;

let runs: { value: unknown; confirm?: boolean }[] = [];
const gate: WriteGateService = {
  confirmWrites: () => false,
  run: async (writes, options) => {
    for (const w of writes) runs.push({ value: w.value, confirm: options?.confirm });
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

// jsdom has no PointerEvent: a mouse event carries the pointer's position.
if (!('PointerEvent' in window)) {
  Object.assign(window, { PointerEvent: MouseEvent });
}

afterEach(cleanup);
beforeEach(() => {
  pvState = { value: 50 };
  runs = [];
});

function show(props: Record<string, unknown>) {
  render(
    <WriteGate.Provider value={gate}>
      <Bar
        id="b"
        type="PVScrollbar"
        layout={{ x: 0, y: 0, width: 200, height: 20 }}
        isSelected={false}
        isEditing={false}
        props={{ pvName: 'DEV:POS', limitsFromPV: false, ...props }}
      />
    </WriteGate.Provider>
  );
  return screen.getByRole('scrollbar');
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

describe('PVScrollbar', () => {
  it('steps by the increment with the arrows and the keys, by a page with the page keys', async () => {
    const bar = show({ increment: 2, minValue: 0, maxValue: 51 });
    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    fireEvent.click(screen.getByRole('button', { name: 'Decrease' }));
    fireEvent.keyDown(bar, { key: 'ArrowRight' });
    fireEvent.keyDown(bar, { key: 'ArrowLeft' });
    fireEvent.keyDown(bar, { key: 'ArrowUp' });
    fireEvent.keyDown(bar, { key: 'ArrowDown' });
    fireEvent.keyDown(bar, { key: 'PageDown' });
    fireEvent.keyDown(bar, { key: 'PageUp' });
    await flush();
    // The page is the default bar length, 10; PageUp stops at the maximum.
    expect(runs.map((r) => r.value)).toEqual([51, 48, 51, 48, 51, 48, 40, 51]);
  });

  it('on a vertical bar the keys move as the arrows do, the maximum at the bottom', async () => {
    const bar = show({ orientation: 'vertical', increment: 2, barLength: 5 });
    fireEvent.click(screen.getByRole('button', { name: 'Decrease' }));
    fireEvent.keyDown(bar, { key: 'ArrowUp' });
    fireEvent.keyDown(bar, { key: 'PageUp' });
    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    fireEvent.keyDown(bar, { key: 'ArrowDown' });
    fireEvent.keyDown(bar, { key: 'PageDown' });
    await flush();
    expect(runs.map((r) => r.value)).toEqual([48, 48, 45, 52, 52, 55]);
    expect(screen.getByRole('button', { name: 'Decrease' }).textContent).toBe('▲');
  });

  it('writes nothing from the keys or the arrows while the value is not known', async () => {
    for (const state of [{ value: 50, connected: false }, { value: undefined }]) {
      pvState = state;
      const bar = show({});
      for (const key of ['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown'])
        fireEvent.keyDown(bar, { key });
      fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
      cleanup();
    }
    await flush();
    expect(runs).toEqual([]);
  });

  it('writes nothing when the thumb is let go where it was taken', async () => {
    pvState = { value: 100 / 3 };
    const bar = show({ barLength: 10, minValue: 0, maxValue: 100 });
    const track = bar.querySelector('.carbon-pv-scrollbar__track') as HTMLElement;
    track.getBoundingClientRect = () => ({ left: 20, top: 0, width: 160, height: 20 }) as DOMRect;
    // Track 160 px, thumb 16 px, value 33.3: the thumb spans 48 to 64.
    fireEvent.pointerDown(track, { clientX: 77, clientY: 10 });
    fireEvent.pointerUp(track, { clientX: 77, clientY: 10 });
    fireEvent.pointerDown(track, { clientX: 77, clientY: 10 });
    fireEvent.pointerMove(track, { clientX: 120, clientY: 10 });
    fireEvent.pointerMove(track, { clientX: 77, clientY: 10 });
    fireEvent.pointerUp(track, { clientX: 77, clientY: 10 });
    await flush();
    expect(runs).toEqual([]);
  });

  it('writes nothing from a drag when the thumb fills the track', async () => {
    const bar = show({ barLength: 200, minValue: 0, maxValue: 100 });
    const track = bar.querySelector('.carbon-pv-scrollbar__track') as HTMLElement;
    track.getBoundingClientRect = () => ({ left: 20, top: 0, width: 160, height: 20 }) as DOMRect;
    fireEvent.pointerDown(track, { clientX: 100, clientY: 10 });
    fireEvent.pointerMove(track, { clientX: 150, clientY: 10 });
    fireEvent.pointerUp(track, { clientX: 150, clientY: 10 });
    await flush();
    expect(runs).toEqual([]);
  });

  it('reads the pointer in layout pixels inside a scaled embed', async () => {
    const bar = show({ barLength: 10, minValue: 0, maxValue: 100 });
    const track = bar.querySelector('.carbon-pv-scrollbar__track') as HTMLElement;
    // Drawn at half size: the 160 px track is 80 px on screen.
    track.getBoundingClientRect = () => ({ left: 10, top: 0, width: 80, height: 10 }) as DOMRect;
    // The thumb spans 72 to 88 layout px, 36 to 44 on screen.
    fireEvent.pointerDown(track, { clientX: 50, clientY: 5 });
    fireEvent.pointerUp(track, { clientX: 86, clientY: 5 });
    await flush();
    expect(runs.map((r) => r.value)).toEqual([100]);
  });

  it('pages by the bar length on a track press away from the thumb', async () => {
    const bar = show({ barLength: 10, minValue: 0, maxValue: 100 });
    const track = bar.querySelector('.carbon-pv-scrollbar__track') as HTMLElement;
    track.getBoundingClientRect = () => ({ left: 20, top: 0, width: 160, height: 20 }) as DOMRect;
    fireEvent.pointerDown(track, { clientX: 21, clientY: 10 });
    await flush();
    expect(runs.map((r) => r.value)).toEqual([40]);
  });

  it('writes a dragged thumb once, where it is let go', async () => {
    const bar = show({ barLength: 10, minValue: 0, maxValue: 100 });
    const track = bar.querySelector('.carbon-pv-scrollbar__track') as HTMLElement;
    track.getBoundingClientRect = () => ({ left: 20, top: 0, width: 160, height: 20 }) as DOMRect;
    // Track 160 px, thumb 16 px, value 50: the thumb spans 72 to 88.
    fireEvent.pointerDown(track, { clientX: 100, clientY: 10 });
    fireEvent.pointerMove(track, { clientX: 140, clientY: 10 });
    await flush();
    expect(runs).toEqual([]);
    fireEvent.pointerUp(track, { clientX: 172, clientY: 10 });
    await flush();
    expect(runs.map((r) => r.value)).toEqual([100]);
  });

  it('takes the channel limits when it states them', async () => {
    pvState = { value: 5, lowerLimit: 0, upperLimit: 6 };
    show({ limitsFromPV: true, increment: 4, minValue: 0, maxValue: 100 });
    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    await flush();
    expect(runs.map((r) => r.value)).toEqual([6]);
  });

  it('asks for confirmation when the node does', async () => {
    show({ confirmWrites: true });
    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    await flush();
    expect(runs).toEqual([{ value: 51, confirm: true }]);
  });

  it('writes nothing while disabled', async () => {
    const bar = show({ enabled: false });
    expect(bar.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
    fireEvent.keyDown(bar, { key: 'ArrowUp' });
    await flush();
    expect(runs).toEqual([]);
  });

  it('lays out vertically when asked', () => {
    const bar = show({ orientation: 'vertical' });
    expect(bar.getAttribute('aria-orientation')).toBe('vertical');
    expect(bar.style.flexDirection).toBe('column');
  });
});
