// waterfall-plot widget: the model fed by a raw subscribe, the hooks, the chrome.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { AlarmSeverity, type PVData } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { colorMapTable, tableColor } from './core/index.js';

type Listener = (data: PVData) => void;
const listeners = new Map<string, Set<Listener>>();

const service = {
  subscribe(name: string, listener: Listener) {
    let set = listeners.get(name);
    if (!set) listeners.set(name, (set = new Set()));
    set.add(listener);
    return () => set.delete(listener);
  },
  getSnapshot: () => undefined,
  put: () => {},
};

vi.mock('@slaclab/canopy-react', async () => {
  const { createContext } = await import('react');
  return { PVServiceContext: createContext(service) };
});

const { WaterfallPlot, LAYOUT_MARGIN } = await import('./WaterfallPlot.js');
const Plot = WaterfallPlot as React.FC<WidgetRendererProps>;

let frames: (() => void)[] = [];
let painted: { width: number; height: number; data: Uint8ClampedArray } | null = null;

const fakeContext = {
  createImageData: (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  }),
  putImageData: (image: { width: number; height: number; data: Uint8ClampedArray }) => {
    painted = image;
  },
};

function flushFrames() {
  const run = frames;
  frames = [];
  act(() => run.forEach((f) => f()));
}

function send(name: string, value: unknown, extra: Partial<PVData> = {}) {
  const data: PVData = {
    value: value as PVData['value'],
    displayValue: '',
    severity: AlarmSeverity.NO_ALARM,
    connected: true,
    timestamp: 0,
    units: '',
    precision: 0,
    lowerLimit: 0,
    upperLimit: 0,
    ...extra,
  };
  act(() => listeners.get(name)?.forEach((l) => l(data)));
}

function draw(props: Record<string, unknown>) {
  const result = render(
    <Plot
      id="w"
      type={'waterfall-plot' as WidgetRendererProps['type']}
      layout={{ x: 0, y: 0, width: 400, height: 300 } as WidgetRendererProps['layout']}
      props={props as WidgetRendererProps['props']}
      isSelected={false}
      isEditing={false}
    />
  );
  const root = result.container.querySelector<HTMLElement>('[data-widget="waterfall-plot"]')!;
  return { ...result, root };
}

beforeEach(() => {
  listeners.clear();
  frames = [];
  painted = null;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => fakeContext as unknown as CanvasRenderingContext2D
  );
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('waterfall-plot hooks', () => {
  it('are present before any data', () => {
    const { root } = draw({ pv: 'ca://W', updateMode: 'monitor' });
    expect(root.getAttribute('data-updates-applied')).toBe('0');
    expect(root.getAttribute('data-drawn-seq')).toBe('');
    expect(root.getAttribute('data-row-seqs')).toBe('');
  });

  it('monitor: applies every update synchronously, draws on the animation frame', () => {
    const { root } = draw({ pv: 'ca://W', updateMode: 'monitor', rows: 3 });
    for (let s = 1; s <= 5; s++) send('ca://W', [s, 0, 0, 0]);
    expect(root.getAttribute('data-updates-applied')).toBe('5');
    expect(root.getAttribute('data-row-seqs')).toBe('3,4,5');
    expect(root.getAttribute('data-drawn-seq')).toBe('');
    expect(frames.length).toBe(1); // latest wins, one frame requested
    flushFrames();
    expect(root.getAttribute('data-drawn-seq')).toBe('5');
  });

  it('a scalar channel adds a one-element row per update', () => {
    const { root } = draw({ pv: 'ca://S', updateMode: 'monitor' });
    send('ca://S', 7);
    send('ca://S', 8);
    expect(root.getAttribute('data-row-seqs')).toBe('7,8');
    flushFrames();
    expect(root.querySelector('[data-part="x-axis"]')!.textContent).toContain('1');
  });

  it('period: adds the latest array once per period, repeating it', () => {
    vi.useFakeTimers();
    const { root } = draw({ pv: 'ca://W', updateMode: 'period', periodMs: 150 });
    act(() => vi.advanceTimersByTime(300));
    expect(root.getAttribute('data-row-seqs')).toBe(''); // nothing before the first array
    send('ca://W', [1, 1]);
    send('ca://W', [2, 2]);
    expect(root.getAttribute('data-updates-applied')).toBe('2');
    act(() => vi.advanceTimersByTime(150));
    act(() => vi.advanceTimersByTime(150));
    expect(root.getAttribute('data-row-seqs')).toBe('2,2');
  });

  it('period: absent props run at caQtDM default 200 ms', () => {
    vi.useFakeTimers();
    const { root } = draw({ pv: 'ca://W' });
    send('ca://W', [4]);
    act(() => vi.advanceTimersByTime(199));
    expect(root.getAttribute('data-row-seqs')).toBe('');
    act(() => vi.advanceTimersByTime(1));
    expect(root.getAttribute('data-row-seqs')).toBe('4');
  });

  it('draws nothing before the count channel has sent', () => {
    const { root } = draw({ pv: 'ca://W', countChannel: 'ca://N', updateMode: 'monitor' });
    send('ca://W', [1, 2, 3]);
    expect(root.getAttribute('data-updates-applied')).toBe('0');
    send('ca://N', 2);
    send('ca://W', [1, 2, 3]);
    expect(root.getAttribute('data-row-seqs')).toBe('1');
  });
});

describe('waterfall-plot painting', () => {
  function pixel(x: number, y: number): number[] {
    const o = 4 * (y * painted!.width + x);
    return [...painted!.data.slice(o, o + 4)];
  }

  it('paints one pixel per cell, rows from the top, unfilled rows in the colour of 0', () => {
    const table = colorMapTable('grey');
    draw({
      pv: 'ca://W',
      updateMode: 'monitor',
      rows: 3,
      intensityFromPV: 'none',
      intensityMax: 1000,
      colorMap: 'grey',
    });
    send('ca://W', [0, 2000]);
    flushFrames();
    expect(painted!.width).toBe(2);
    expect(painted!.height).toBe(3);
    expect(pixel(0, 0)).toEqual([...tableColor(table, 0), 255]);
    expect(pixel(1, 0)).toEqual([...tableColor(table, 255), 255]);
    expect(pixel(1, 2)).toEqual([...tableColor(table, 0), 255]);
  });

  it('paints nothing visible when the intensity range is empty', () => {
    draw({
      pv: 'ca://W',
      updateMode: 'monitor',
      rows: 1,
      intensityFromPV: 'none',
      intensityMin: 5,
      intensityMax: 5,
    });
    send('ca://W', [5]);
    flushFrames();
    expect(pixel(0, 0)[3]).toBe(0);
  });
});

describe('waterfall-plot chrome', () => {
  it('shows a colour bar titled Intensity over the intensity range (both: channel limits)', () => {
    const { root } = draw({ pv: 'ca://W', updateMode: 'monitor' });
    expect(root.querySelector('[data-part="color-bar-title"]')!.textContent).toBe('Intensity');
    expect(root.querySelector('[data-part="color-bar-axis"]')!.textContent).toContain('1000');
    send('ca://W', [1], { lowerLimit: 0, upperLimit: 0 });
    const axis = root.querySelector('[data-part="color-bar-axis"]')!.textContent!;
    expect(axis).toContain('10');
    expect(axis).not.toContain('1000');
  });

  it('draws titles, grid and axes as the props say', () => {
    const { root } = draw({
      pv: 'ca://W',
      title: 'Profile',
      xTitle: 'pixel',
      yTitle: 'time',
      showGrid: false,
      showXAxis: false,
    });
    expect(root.querySelector('[data-part="title"]')!.textContent).toBe('Profile');
    expect(root.querySelector('[data-part="x-title"]')!.textContent).toBe('pixel');
    expect(root.querySelector('[data-part="y-title"]')!.textContent).toBe('time');
    expect(root.querySelector('[data-part="grid"]')).toBeNull();
    expect(root.querySelector('[data-part="x-axis"]')).toBeNull();
    expect(root.querySelector('[data-part="y-axis"]')).not.toBeNull();
  });

  it('by default shows grid and both axes, no titles, x axis 0..500 before data', () => {
    const { root } = draw({ pv: 'ca://W' });
    expect(root.querySelector('[data-part="grid"]')).not.toBeNull();
    expect(root.querySelector('[data-part="y-axis"]')).not.toBeNull();
    expect(root.querySelector('[data-part="title"]')).toBeNull();
    expect(root.querySelector('[data-part="x-axis"]')!.textContent).toContain('500');
  });
});

// On waterfall.ui and tests.ui caQtDM stacks plots that overlap
// by 11 px; the x-axis title of the upper one must not run into the title of
// the lower one. caQtDM lays the QwtPlot out inside a QHBoxLayout
// (`cawaterfallplot.cpp:42, 54`), which keeps Qt's 9 px child margin on every side.
describe('waterfall-plot title box (cawaterfallplot.cpp:42, 54)', () => {
  const TITLE_PX = 15;

  it('keeps the plot title and x-axis title inside the 9 px layout margin', () => {
    expect(LAYOUT_MARGIN).toBe(9);
    const { root } = draw({ pv: 'ca://W', title: 'FillPattern', xTitle: 'Bucket', yTitle: 'Fill' });
    const title = root.querySelector('[data-part="title"]')!;
    const xTitle = root.querySelector('[data-part="x-title"]')!;
    // the title's glyphs (baseline minus font size) start at or below the margin
    expect(Number(title.getAttribute('y')) - TITLE_PX).toBeGreaterThanOrEqual(LAYOUT_MARGIN);
    // the x-title's baseline and descenders end above the bottom margin (height 300)
    expect(Number(xTitle.getAttribute('y')) + 4).toBeLessThanOrEqual(300 - LAYOUT_MARGIN);
  });

  it('two plots overlapping by 11 px, as waterfall.ui stacks them, do not overlap their titles', () => {
    const { root } = draw({ pv: 'ca://W', title: 'FillPattern', xTitle: 'Bucket' });
    const upperXTitleBottom =
      Number(root.querySelector('[data-part="x-title"]')!.getAttribute('y')) + 4;
    const lowerOffset = 300 - 11;
    const lowerTitleTop =
      lowerOffset + Number(root.querySelector('[data-part="title"]')!.getAttribute('y')) - TITLE_PX;
    expect(upperXTitleBottom).toBeLessThan(lowerTitleTop);
  });

  it('keeps the canvas inside the margin on every side', () => {
    const { root } = draw({ pv: 'ca://W', title: 't', xTitle: 'x', yTitle: 'y' });
    const canvas = root.querySelector<HTMLCanvasElement>('[data-part="rows"]')!;
    expect(parseFloat(canvas.style.left)).toBeGreaterThanOrEqual(LAYOUT_MARGIN);
    expect(parseFloat(canvas.style.top)).toBeGreaterThanOrEqual(LAYOUT_MARGIN);
    expect(parseFloat(canvas.style.top) + parseFloat(canvas.style.height)).toBeLessThanOrEqual(
      300 - LAYOUT_MARGIN
    );
    const bar = root.querySelector<HTMLElement>('[data-part="color-bar"]')!;
    expect(parseFloat(bar.style.left) + parseFloat(bar.style.width)).toBeLessThanOrEqual(
      400 - LAYOUT_MARGIN
    );
  });
});
