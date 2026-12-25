// live-image, scan mode: caQtDM's caScan2D. Every update is fed through a raw `service.subscribe` (never `usePV`);
// jsdom has no canvas: the 2D context is stubbed and animation frames run by hand.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { PVData } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { colorMapTable, scanIndices, tableColor } from './core/index.js';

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

interface Channel {
  connected: boolean;
  value: unknown;
}

type Listener = (data: PVData) => void;
const listeners = new Map<string, Set<Listener>>();
let pvs: Record<string, Channel> = {};
const puts: { name: string; value: unknown }[] = [];
const LOST: Channel = { connected: false, value: undefined };

const service = {
  subscribe(name: string, listener: Listener) {
    let set = listeners.get(name);
    if (!set) listeners.set(name, (set = new Set()));
    set.add(listener);
    const now = pvs[name];
    if (now?.connected) listener(now as unknown as PVData);
    return () => set.delete(listener);
  },
  getSnapshot: () => undefined,
  put: () => {},
};

vi.mock('@slaclab/canopy-react', async () => {
  const { createContext } = await import('react');
  return {
    PVServiceContext: createContext(service),
    usePV: (name?: string) => ({
      address: name ?? '',
      put: (value: unknown) => puts.push({ name: name ?? '', value }),
      ...(pvs[name ?? ''] ?? LOST),
    }),
  };
});

const { LiveImage } = await import('./LiveImage.js');
const Scan = LiveImage as React.FC<WidgetRendererProps>;

let painted: { width: number; height: number; data: Uint8ClampedArray }[] = [];
let frames: ((t: number) => void)[] = [];
const originalGetContext = HTMLCanvasElement.prototype.getContext;

beforeEach(() => {
  pvs = {};
  puts.length = 0;
  listeners.clear();
  painted = [];
  frames = [];
  HTMLCanvasElement.prototype.getContext = function () {
    return {
      createImageData: (w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(4 * w * h),
      }),
      putImageData: (img: { width: number; height: number; data: Uint8ClampedArray }) => {
        painted.push({
          width: img.width,
          height: img.height,
          data: new Uint8ClampedArray(img.data),
        });
      },
    };
  } as unknown as typeof HTMLCanvasElement.prototype.getContext;
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => {
    frames.push(cb);
    return frames.length;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
});

afterEach(() => {
  cleanup();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  vi.unstubAllGlobals();
});

function runFrames() {
  act(() => {
    const due = frames.splice(0);
    for (const cb of due) cb(0);
  });
}

/** Sends an update on a channel: the raw subscription and the `usePV` view alike. */
function send(name: string, value: unknown, connected = true) {
  pvs[name] = { connected, value };
  act(() => {
    for (const l of listeners.get(name) ?? []) l({ connected, value } as unknown as PVData);
  });
}

const SCAN = {
  pv: 'SC:DATA',
  widthChannel: 'SC:W',
  heightChannel: 'SC:H',
  rowChannel: 'SC:YCPT',
  newScanChannel: 'SC:YNEW',
  simpleView: true,
};

function draw(props: Record<string, unknown>) {
  const el = (p: Record<string, unknown>) => (
    <Scan
      id="s"
      type={'live-image' as WidgetRendererProps['type']}
      layout={{ x: 0, y: 0, width: 200, height: 150 } as WidgetRendererProps['layout']}
      props={p as WidgetRendererProps['props']}
      isSelected={false}
      isEditing={false}
    />
  );
  const r = render(el(props));
  return { ...r, redraw: (p: Record<string, unknown>) => r.rerender(el(p)) };
}

const root = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-widget="live-image"]')!;
const pixel = (i: number) => {
  const img = painted[painted.length - 1]!;
  return Array.from(img.data.slice(4 * i, 4 * i + 3));
};
const color = (map: Parameters<typeof colorMapTable>[0], index: number) =>
  Array.from(tableColor(colorMapTable(map), index));

function ready(width = 2, height = 2) {
  pvs['SC:W'] = { connected: true, value: width };
  pvs['SC:H'] = { connected: true, value: height };
  pvs['SC:YCPT'] = { connected: true, value: 0 };
  pvs['SC:DATA'] = { connected: true, value: [] };
  pvs['SC:YNEW'] = { connected: true, value: 1 };
}

describe('scan mode: rows at the row index (cascan2d.cpp:790-808)', () => {
  it('waits until a row is placed, then draws the held image', () => {
    ready();
    const { container } = draw(SCAN);
    expect(root(container).getAttribute('data-frame')).toBe('waiting');
    send('SC:DATA', [100, 200]);
    runFrames();
    expect(root(container).getAttribute('data-frame')).toBe('image');
    expect(painted.length).toBeGreaterThan(0);
    expect(painted[painted.length - 1]!.width).toBe(2);
    expect(painted[painted.length - 1]!.height).toBe(2);
  });

  it('places each row at its index, keeps a filled row, and loses no update', () => {
    ready(1, 3);
    const { container } = draw(SCAN);
    send('SC:DATA', [10]);
    send('SC:YCPT', 2);
    send('SC:DATA', [11]);
    send('SC:DATA', [12]);
    send('SC:YCPT', 1);
    send('SC:DATA', [13]);
    const r = root(container);
    expect(r.getAttribute('data-updates-applied')).toBe('4');
    expect(r.getAttribute('data-rows-filled')).toBe('3');
    expect(r.getAttribute('data-row-seqs')).toBe('0:10,1:13,2:11');
    runFrames();
    expect(r.getAttribute('data-drawn-seq')).toBe('13');
    // row 0 = 10 (min), row 1 = 13 (max), row 2 = 11: the repeat (12) was not kept.
    const want = scanIndices([10, 13, 11], { mode: 'auto' });
    expect([want[0], want[2]]).toEqual([0, 85]);
    expect(pixel(0)).toEqual(color('wavelength', want[0]!));
    expect(pixel(1)).toEqual(color('wavelength', want[1]!));
    expect(pixel(2)).toEqual(color('wavelength', want[2]!));
  });

  it('newScanChannel → 0 clears the image; a repeat and a non-zero value do nothing', () => {
    ready(2, 1);
    const { container } = draw(SCAN);
    send('SC:DATA', [1, 9]);
    send('SC:YNEW', 2);
    expect(root(container).getAttribute('data-rows-filled')).toBe('1');
    send('SC:YNEW', 0);
    expect(root(container).getAttribute('data-rows-filled')).toBe('0');
    expect(root(container).getAttribute('data-row-seqs')).toBe('');
    runFrames();
    expect(pixel(1)).toEqual(color('wavelength', 0));
    send('SC:DATA', [5, 3]);
    send('SC:YNEW', 0);
    expect(root(container).getAttribute('data-row-seqs')).toBe('0:5');
  });
});

describe('the held image normalised before levels and map (cascan2d.cpp:814-845)', () => {
  it('fixed levels 0..65535 do not draw small values black; wavelength by default', () => {
    ready(2, 1);
    draw({ ...SCAN, levels: 'fixed', minLevel: 0, maxLevel: 65535 });
    send('SC:DATA', [100, 200]);
    runFrames();
    expect(pixel(0)).toEqual(color('wavelength', 0));
    expect(pixel(1)).not.toEqual(color('wavelength', 0));
  });

  it('an authored colour map is used', () => {
    ready(2, 1);
    draw({ ...SCAN, colorMap: 'jet' });
    send('SC:DATA', [0, 10]);
    runFrames();
    expect(pixel(0)).toEqual(color('jet', 0));
  });
});

describe('cue drivers', () => {
  it('a lost row channel draws the disconnected panel', () => {
    ready();
    pvs['SC:YCPT'] = LOST;
    const { container } = draw(SCAN);
    expect(root(container).getAttribute('data-frame')).toBe('disconnected');
  });
});

describe('a drag writes nothing', () => {
  const ROI = {
    roiWriteType: 'corners',
    roiWriteChannels: ['R:X1', 'R:Y1', 'R:X2', 'R:Y2'],
  };
  function drag(container: HTMLElement) {
    const area = container.querySelector('[data-live-image-area]')!;
    fireEvent.pointerDown(area, { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(area, { clientX: 1, clientY: 1 });
    fireEvent.pointerUp(area);
  }
  function roiChannels() {
    for (const c of ROI.roiWriteChannels) pvs[c] = { connected: true, value: 0 };
  }

  it('positive control: the same drag on a camera writes its ROI', async () => {
    roiChannels();
    pvs['SC:W'] = { connected: true, value: 2 };
    pvs['SC:H'] = { connected: true, value: 2 };
    pvs['SC:DATA'] = { connected: true, value: [1, 2, 3, 4] };
    const camera = {
      pv: SCAN.pv,
      widthChannel: SCAN.widthChannel,
      heightChannel: SCAN.heightChannel,
    };
    const { container } = draw({ ...camera, ...ROI, simpleView: false });
    runFrames();
    drag(container);
    await act(async () => {});
    expect(puts.length).toBeGreaterThan(0);
  });

  it('a scan with a four-channel ROI write type writes nothing', async () => {
    roiChannels();
    ready();
    const { container } = draw({ ...SCAN, ...ROI, simpleView: false });
    send('SC:DATA', [1, 2]);
    runFrames();
    drag(container);
    await act(async () => {});
    expect(puts).toEqual([]);
    expect(container.querySelector('[data-marker="write"]')).toBeNull();
  });

  it("tests.ui's caScan2D (type none, five-entry list) is no writer and writes nothing", async () => {
    ready();
    const { container } = draw({
      ...SCAN,
      simpleView: false,
      roiWriteType: 'none',
      roiWriteChannels: ['roi:x', 'roi:y', 'roi:w', 'roi:h', ''],
    });
    send('SC:DATA', [1, 2]);
    runFrames();
    const area = container.querySelector('[data-live-image-area]')!;
    expect(area.getAttribute('tabindex')).toBeNull();
    drag(container);
    await act(async () => {});
    expect(puts).toEqual([]);
  });
});
