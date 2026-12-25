// caQtDM's caSlider look (runtime look `sliderLook: 'qwt'`, caQtDM screens
// only): QwtSlider's trough, Mid in a 1 px sunken frame, and a raised
// rectangular handle with a sunken line at the value (qwt_slider.cpp
// drawSlider and drawHandle, caslider.cpp:722-733). The look only: the handle
// is the audited drag zone along (14 px) at the audited value position
// (the range across the whole box), and every gesture writes what it wrote
// before. A slider from any other source keeps its round handle.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService } from '../writeGate/types.js';

let channel: Record<string, unknown>;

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
const gate: WriteGateService = {
  confirmWrites: () => false,
  controlLimits: () => ({ low: -1000, high: 1000 }),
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

beforeEach(() => {
  runs = [];
  channel = {
    connected: true,
    value: 50,
    timestamp: 1,
    valueKind: 'scalar',
    lowerLimit: 0,
    upperLimit: 100,
  };
});
afterEach(cleanup);

const RECT = { left: 0, top: 0, width: 200, height: 20 } as DOMRect;

function show(props: Record<string, unknown>) {
  const { container } = render(
    <WriteGate.Provider value={gate}>
      <Slider
        id="w"
        type="PVSlider"
        layout={{ x: 0, y: 0, width: 200, height: 20 }}
        isSelected={false}
        isEditing={false}
        props={{ pvName: 'DEV:SL', increment: 1, ...props }}
      />
    </WriteGate.Provider>
  );
  return container.querySelector('.carbon-pv-slider') as HTMLElement;
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/** A primary press at `at` px from the low end, and its release there. */
function press(at: number) {
  const el = screen.getByRole('slider');
  el.getBoundingClientRect = () => RECT;
  fireEvent.mouseDown(el, { button: 0, clientX: at, clientY: 10 });
  fireEvent.mouseUp(window, { button: 0, clientX: at, clientY: 10 });
}

describe('the caQtDM slider look', () => {
  it('draws the trough: Mid in a 1 px sunken frame', () => {
    const trough = show({ sliderLook: 'qwt' }).querySelector(
      '.carbon-pv-slider__trough'
    ) as HTMLElement;
    expect(trough.style.backgroundColor).toBe('rgb(184, 184, 184)');
    expect(trough.style.borderWidth).toBe('1px');
    expect(trough.style.borderTopColor).toBe('rgb(160, 160, 160)');
    expect(trough.style.borderBottomColor).toBe('rgb(255, 255, 255)');
  });

  it('draws a raised rectangular handle, the 14 px drag zone long, 2 px in across, in the background colour', () => {
    const handle = show({ sliderLook: 'qwt', backgroundColor: '#c8c8c8' }).querySelector(
      '.carbon-pv-slider__handle'
    ) as HTMLElement;
    expect(handle.style.width).toBe('14px');
    // 50 of 0..100: half way along the box.
    expect(handle.style.left).toBe('50%');
    expect(handle.style.top).toBe('2px');
    expect(handle.style.bottom).toBe('2px');
    expect(handle.style.borderRadius).toBe('');
    expect(handle.style.backgroundColor).toBe('rgb(200, 200, 200)');
    expect(handle.style.borderTopColor).toBe('rgb(255, 255, 255)');
    expect(handle.style.borderBottomColor).toBe('rgb(160, 160, 160)');
    expect(handle.querySelector('.carbon-pv-slider__handle-line')).not.toBeNull();
  });

  it("caSlider's default background is the handle's face without one", () => {
    const handle = show({ sliderLook: 'qwt' }).querySelector(
      '.carbon-pv-slider__handle'
    ) as HTMLElement;
    expect(handle.style.backgroundColor).toBe('rgb(224, 224, 224)');
  });

  // caQtDM draws the handle at the value on a slider it cannot write and only
  // refuses the gesture (caslider.cpp:647-649; handle caslider.cpp:726, 756),
  // so a read-only slider still shows its value.
  it('a read-only slider draws the handle at the value', () => {
    const root = show({ sliderLook: 'qwt', enabled: false });
    expect(root.querySelector('.carbon-pv-slider__trough')).not.toBeNull();
    const handle = root.querySelector('.carbon-pv-slider__handle') as HTMLElement;
    expect(handle).not.toBeNull();
    expect(handle.style.left).toBe('50%');
  });

  it('a read-only slider with its handle drawn writes nothing on a drag, a trough press or a key', async () => {
    show({ sliderLook: 'qwt', enabled: false });
    const el = screen.getByRole('slider');
    el.getBoundingClientRect = () => RECT;
    fireEvent.mouseDown(el, { button: 0, clientX: 100, clientY: 10 });
    fireEvent.mouseMove(window, { clientX: 161, clientY: 10 });
    fireEvent.mouseUp(window, { button: 0, clientX: 161, clientY: 10 });
    press(180);
    el.focus();
    fireEvent.keyDown(el, { key: 'ArrowRight' });
    fireEvent.keyUp(el, { key: 'ArrowRight' });
    await flush();
    expect(runs).toEqual([]);
  });

  it('a lost channel draws the trough and no handle', () => {
    channel = { connected: false, value: undefined };
    const root = show({ sliderLook: 'qwt' });
    expect(root.querySelector('.carbon-pv-slider__trough')).not.toBeNull();
    expect(root.querySelector('.carbon-pv-slider__handle')).toBeNull();
  });

  it('keeps the audited gestures: 8 px off the value is a trough step', async () => {
    show({ sliderLook: 'qwt' });
    press(108);
    await flush();
    expect(runs).toEqual([51]);
  });

  it('keeps the audited drag: the value under the pointer across the whole box', async () => {
    show({ sliderLook: 'qwt' });
    const el = screen.getByRole('slider');
    el.getBoundingClientRect = () => RECT;
    fireEvent.mouseDown(el, { button: 0, clientX: 100, clientY: 10 });
    fireEvent.mouseMove(window, { clientX: 161, clientY: 10 });
    fireEvent.mouseUp(window, { button: 0, clientX: 161, clientY: 10 });
    await flush();
    expect(runs).toEqual([80.5]);
  });

  it('a press past the handle steps the trough by the increment', async () => {
    show({ sliderLook: 'qwt' });
    press(150);
    await flush();
    expect(runs).toEqual([51]);
  });
});

describe('a slider from any other source', () => {
  it('keeps its round handle and no trough', () => {
    const root = show({});
    expect(root.querySelector('.carbon-pv-slider__trough')).toBeNull();
    const handle = root.querySelector('.carbon-pv-slider__handle') as HTMLElement;
    expect(handle.style.borderRadius).toBe('50%');
  });

  it('a press 8 px off the value is a trough step', async () => {
    show({});
    press(108);
    await flush();
    expect(runs).toEqual([51]);
  });
});
