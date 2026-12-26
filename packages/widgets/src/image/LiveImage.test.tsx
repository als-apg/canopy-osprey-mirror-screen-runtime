// live-image, camera mode: caQtDM's caCamera.
// jsdom has no canvas: the 2D context is stubbed and animation frames are run
// by hand; the hooks after real painting are proven in the browser suite.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

interface Channel {
  connected: boolean;
  value: unknown;
}

// jsdom has no PointerEvent: without one a pointer event carries neither its
// button nor its coordinates, which the readout turns on.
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

let pvs: Record<string, Channel> = {};
const puts: unknown[] = [];
const LOST: Channel = { connected: false, value: undefined };

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (name?: string) => ({
    address: name ?? '',
    put: (v: unknown) => puts.push(v),
    ...(pvs[name ?? ''] ?? LOST),
  }),
}));

const { LiveImage, frameData, frameState, levelsSetting } = await import('./LiveImage.js');
const Camera = LiveImage as React.FC<WidgetRendererProps>;

// --- canvas and animation-frame stubs ---
let painted: { width: number; height: number; data: Uint8ClampedArray }[] = [];
let frames: ((t: number) => void)[] = [];
const originalGetContext = HTMLCanvasElement.prototype.getContext;

beforeEach(() => {
  pvs = {};
  puts.length = 0;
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

const on = (value: unknown): Channel => ({ connected: true, value });

const BASE = { pv: 'CAM:DATA', widthChannel: 'CAM:W', heightChannel: 'CAM:H' };

function draw(props: Record<string, unknown>, size = { width: 200, height: 150 }) {
  const el = (p: Record<string, unknown>) => (
    <Camera
      id="c"
      type={'live-image' as WidgetRendererProps['type']}
      layout={{ x: 0, y: 0, ...size } as WidgetRendererProps['layout']}
      props={p as WidgetRendererProps['props']}
      isSelected={false}
      isEditing={false}
    />
  );
  const r = render(el(props));
  return { ...r, redraw: (p: Record<string, unknown> = props) => r.rerender(el(p)) };
}

const root = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-widget="live-image"]')!;
const lastPixel = (i: number) => {
  const img = painted[painted.length - 1]!;
  return Array.from(img.data.slice(4 * i, 4 * i + 4));
};

function camera(data: unknown, width: unknown, height: unknown) {
  pvs['CAM:DATA'] = on(data);
  pvs['CAM:W'] = on(width);
  pvs['CAM:H'] = on(height);
}

describe('frame from data, width and height (cacamera.cpp:1900-1904)', () => {
  it('draws no image until width and height are above 0', () => {
    camera([1, 2, 3, 4], 0, 2);
    const { container } = draw({ ...BASE, simpleView: true });
    expect(root(container).dataset.frame).toBe('waiting');
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.textContent).toContain('Rendering initial image, please wait...');
    runFrames();
    expect(painted).toHaveLength(0);
  });

  it('draws nothing without width and height channels', () => {
    pvs['CAM:DATA'] = on([1, 2, 3, 4]);
    const { container } = draw({ pv: 'CAM:DATA', simpleView: true });
    expect(root(container).dataset.frame).toBe('waiting');
  });

  it('paints a mono frame on the next animation frame, as-is grey under auto levels', () => {
    camera([0, 100, 200, 300], 2, 2);
    const { container } = draw({ ...BASE, simpleView: true });
    expect(root(container).dataset.frame).toBe('image');
    expect(painted).toHaveLength(0);
    runFrames();
    expect(painted).toHaveLength(1);
    expect(painted[0]!.width).toBe(2);
    expect(painted[0]!.height).toBe(2);
    // auto levels 0..300: as-is maps value × 255 / 300 without subtracting min.
    expect(lastPixel(0)).toEqual([0, 0, 0, 255]);
    expect(lastPixel(3)).toEqual([255, 255, 255, 255]);
    expect(lastPixel(1)[0]).toBe(Math.trunc(Math.fround(100 * Math.fround(255 / 300))));
  });

  it('a frame shorter than width × height shows the invalid cue and paints nothing', () => {
    camera([1, 2, 3], 2, 2);
    const { container } = draw({ ...BASE, simpleView: true });
    expect(root(container).dataset.frame).toBe('invalid');
    expect(container.querySelector('[data-invalid-frame]')?.textContent).toContain(
      '3 of 4 samples'
    );
    runFrames();
    expect(painted).toHaveLength(0);
  });

  it('a longer frame draws from its first samples', () => {
    camera([0, 255, 0, 255, 99, 99], 2, 2);
    const { container } = draw({ ...BASE, simpleView: true });
    expect(root(container).dataset.frame).toBe('image');
    runFrames();
    expect(painted[0]!.data.length).toBe(16);
  });

  it('yuv421 shows caQtDM\'s "specified format not supported" panel', () => {
    camera([1, 2, 3, 4], 2, 2);
    const { container } = draw({ ...BASE, simpleView: true, encoding: 'yuv421' });
    expect(root(container).dataset.frame).toBe('unsupported');
    expect(container.textContent).toContain('specified format not supported:YUV421');
  });

  it('a lost data, width or height channel draws the disconnected panel', () => {
    camera([1, 2, 3, 4], 2, 2);
    pvs['CAM:H'] = LOST;
    const { container } = draw({ ...BASE, simpleView: true });
    expect(root(container).dataset.frame).toBe('disconnected');
    expect(container.querySelector('canvas')).toBeNull();
  });

  it('the disconnected panel leaves the box edge to the renderer cue, in simple view too', () => {
    camera([1, 2, 3, 4], 2, 2);
    pvs['CAM:H'] = LOST;
    for (const simpleView of [true, false]) {
      const { container, unmount } = draw({ ...BASE, simpleView });
      const panel = container.querySelector('[data-live-image-lost]') as HTMLElement;
      expect(panel.style.inset).toBe('1px');
      expect(panel.style.background).toContain('255, 255, 255');
      unmount();
    }
  });
});

describe('sample width (cacamera.cpp:2041-2044, 2080-2088)', () => {
  const fixed = { levels: 'fixed', minLevel: 0, maxLevel: 255, colorMap: 'as-is' };

  it("mono keeps the channel's element as it is", () => {
    camera([300, 10, 10, 10], 2, 2);
    draw({ ...BASE, ...fixed, simpleView: true });
    runFrames();
    expect(lastPixel(0)[0]).toBe(255);
  });

  it('mono8 reads each element as a byte', () => {
    camera([300, 10, 10, 10], 2, 2);
    draw({ ...BASE, ...fixed, simpleView: true, encoding: 'mono8' });
    runFrames();
    expect(lastPixel(0)[0]).toBe(300 & 0xff);
  });

  it('a typed array is read as it is', () => {
    camera(new Uint16Array([1000, 0, 0, 0]), 2, 2);
    draw({ ...BASE, levels: 'fixed', minLevel: 0, maxLevel: 1000, simpleView: true });
    runFrames();
    expect(lastPixel(0)[0]).toBe(255);
  });
});

describe('the drawn-frame hooks', () => {
  it('are present before any frame', () => {
    const { container } = draw({ ...BASE, simpleView: true });
    const r = root(container);
    expect(r.getAttribute('data-updates-applied')).toBe('0');
    expect(r.getAttribute('data-frames-drawn')).toBe('0');
    expect(r.getAttribute('data-drawn-seq')).toBe('');
  });

  it('count every frame received, draw the latest only, and record its raw element 0', () => {
    camera([7, 0, 0, 0], 2, 2);
    const { container, redraw } = draw({ ...BASE, simpleView: true });
    pvs['CAM:DATA'] = on([8, 0, 0, 0]);
    redraw();
    pvs['CAM:DATA'] = on([9, 0, 0, 0]);
    redraw();
    const r = root(container);
    expect(r.getAttribute('data-updates-applied')).toBe('3');
    expect(r.getAttribute('data-frames-drawn')).toBe('0');
    expect(frames).toHaveLength(1);
    runFrames();
    expect(painted).toHaveLength(1);
    expect(r.getAttribute('data-frames-drawn')).toBe('1');
    expect(r.getAttribute('data-drawn-seq')).toBe('9');
  });

  it('a re-render does not set the hooks back', () => {
    camera([5, 0, 0, 0], 2, 2);
    const { container, redraw } = draw({ ...BASE, simpleView: true });
    runFrames();
    redraw({ ...BASE, simpleView: true, colorMap: 'jet' });
    expect(root(container).getAttribute('data-frames-drawn')).toBe('1');
    expect(root(container).getAttribute('data-updates-applied')).toBe('1');
  });
});

describe('levels', () => {
  it('auto levels by default; fixed from the props in simple view', () => {
    camera([500, 0, 0, 0], 2, 2);
    draw({ ...BASE, simpleView: true, levels: 'fixed', minLevel: 0, maxLevel: 1000 });
    runFrames();
    expect(lastPixel(0)[0]).toBe(Math.trunc(Math.fround(500 * Math.fround(255 / 1000))));
  });

  it('fixed levels from level channels outside simple view', () => {
    camera([500, 0, 0, 0], 2, 2);
    pvs['CAM:MIN'] = on(0);
    pvs['CAM:MAX'] = on(500);
    draw({
      ...BASE,
      levels: 'fixed',
      minLevelChannel: 'CAM:MIN',
      maxLevelChannel: 'CAM:MAX',
    });
    runFrames();
    expect(lastPixel(0)[0]).toBe(255);
  });

  it('a lost level channel draws auto levels outside simple view', () => {
    camera([500, 250, 250, 250], 2, 2);
    pvs['CAM:MIN'] = on(0);
    pvs['CAM:MAX'] = LOST;
    const { container } = draw({
      ...BASE,
      levels: 'fixed',
      minLevelChannel: 'CAM:MIN',
      maxLevelChannel: 'CAM:MAX',
    });
    runFrames();
    // auto 250..500: as-is maps 500 × 255 / 250, clamped at 255; the image is still drawn.
    expect(root(container).dataset.frame).toBe('image');
    expect(lastPixel(0)[0]).toBe(255);
    expect(lastPixel(1)[0]).toBe(255);
  });

  it('simple view ignores the level channels: authored fixed levels (cacamera.cpp:593)', () => {
    camera([500, 0, 0, 0], 2, 2);
    pvs['CAM:MIN'] = on(0);
    pvs['CAM:MAX'] = on(500);
    draw({
      ...BASE,
      simpleView: true,
      levels: 'fixed',
      minLevel: 0,
      maxLevel: 1000,
      minLevelChannel: 'CAM:MIN',
      maxLevelChannel: 'CAM:MAX',
    });
    runFrames();
    // 0..1000, not the channels' 0..500.
    expect(lastPixel(0)[0]).toBe(Math.trunc(Math.fround(500 * Math.fround(255 / 1000))));
  });

  it('simple view: a lost level channel does not force auto levels', () => {
    camera([500, 250, 250, 250], 2, 2);
    pvs['CAM:MIN'] = LOST;
    pvs['CAM:MAX'] = LOST;
    const { container } = draw({
      ...BASE,
      simpleView: true,
      levels: 'fixed',
      minLevel: 0,
      maxLevel: 1000,
      minLevelChannel: 'CAM:MIN',
      maxLevelChannel: 'CAM:MAX',
    });
    runFrames();
    expect(root(container).dataset.frame).toBe('image');
    expect(lastPixel(0)[0]).toBe(Math.trunc(Math.fround(500 * Math.fround(255 / 1000))));
  });

  it('simple view: auto levels from the frame, the channels ignored', () => {
    camera([500, 250, 250, 250], 2, 2);
    pvs['CAM:MIN'] = on(0);
    pvs['CAM:MAX'] = on(5000);
    draw({
      ...BASE,
      simpleView: true,
      minLevelChannel: 'CAM:MIN',
      maxLevelChannel: 'CAM:MAX',
    });
    runFrames();
    // auto 250..500 from the frame: as-is maps 500 × 255 / 250, clamped at 255.
    expect(lastPixel(0)[0]).toBe(255);
  });

  it('levelsSetting: auto, or fixed min/max', () => {
    expect(levelsSetting({ auto: true, channelLost: false, min: 1, max: 2 })).toEqual({
      mode: 'auto',
    });
    expect(levelsSetting({ auto: false, channelLost: true, min: 1, max: 2 })).toEqual({
      mode: 'auto',
    });
    expect(levelsSetting({ auto: false, channelLost: false, min: 1, max: 2 })).toEqual({
      mode: 'fixed',
      min: 1,
      max: 2,
    });
  });
});

describe('chrome when simpleView is false (cacamera.cpp:591-790)', () => {
  const field = (c: HTMLElement, k: string) =>
    c.querySelector<HTMLInputElement>(`[data-level="${k}"]`)!;

  it('simple view has no chrome', () => {
    camera([1, 2, 3, 4], 2, 2);
    const { container } = draw({ ...BASE, simpleView: true });
    expect(container.querySelector('[data-live-image-values]')).toBeNull();
    expect(container.querySelector('[data-live-image-zoom]')).toBeNull();
  });

  it('Auto on: the fields show the levels the frame was drawn with', () => {
    camera([10, 20, 30, 40], 2, 2);
    const { container } = draw({ ...BASE });
    expect(field(container, 'auto').checked).toBe(true);
    runFrames();
    expect(field(container, 'min').value).toBe('10');
    expect(field(container, 'max').value).toBe('40');
  });

  it('levels fixed: Auto off, the fields hold the authored levels and set the drawing', () => {
    camera([500, 0, 0, 0], 2, 2);
    const { container } = draw({ ...BASE, levels: 'fixed', minLevel: 0, maxLevel: 1000 });
    expect(field(container, 'auto').checked).toBe(false);
    expect(field(container, 'min').value).toBe('0');
    expect(field(container, 'max').value).toBe('1000');
    runFrames();
    expect(lastPixel(0)[0]).toBe(Math.trunc(Math.fround(500 * Math.fround(255 / 1000))));
  });

  it('editing Max is local: it changes the drawing and writes nothing', () => {
    camera([500, 0, 0, 0], 2, 2);
    const { container } = draw({ ...BASE, levels: 'fixed', minLevel: 0, maxLevel: 1000 });
    runFrames();
    const max = field(container, 'max');
    max.value = '500';
    fireEvent.input(max);
    runFrames();
    expect(lastPixel(0)[0]).toBe(255);
    expect(puts).toEqual([]);
  });

  it('toggling Auto redraws with auto levels and writes nothing', () => {
    camera([500, 250, 250, 250], 2, 2);
    const { container } = draw({ ...BASE, levels: 'fixed', minLevel: 0, maxLevel: 1000 });
    runFrames();
    fireEvent.click(field(container, 'auto'));
    runFrames();
    expect(field(container, 'min').value).toBe('250');
    expect(field(container, 'max').value).toBe('500');
    expect(puts).toEqual([]);
  });

  it('a level channel update replaces the field text (lib:6723-6726)', () => {
    camera([500, 0, 0, 0], 2, 2);
    pvs['CAM:MAX'] = on(700);
    const { container, redraw } = draw({ ...BASE, levels: 'fixed', maxLevelChannel: 'CAM:MAX' });
    expect(field(container, 'max').value).toBe('700');
    pvs['CAM:MAX'] = on(800.9);
    redraw();
    expect(field(container, 'max').value).toBe('800');
  });

  it('zoom: scale 1 at first; zoom in steps the slider and leaves fit', () => {
    camera([1, 2, 3, 4], 2, 2);
    const { container } = draw({ ...BASE, fit: true });
    const value = () => container.querySelector('[data-zoom="value"]')!.textContent;
    const canvas = () => container.querySelector<HTMLCanvasElement>('canvas')!;
    // fit: the image area is (200 − 60 − 4) × (150 − 22 − 4) = 136 × 124; scale min(68, 62).
    expect(value()).toBe('62.000');
    expect(canvas().style.width).toBe('124px');
    fireEvent.click(container.querySelector('[data-zoom="in"]')!);
    const slider = container.querySelector<HTMLInputElement>('[data-zoom="slider"]')!;
    expect(Number(slider.value)).toBe(Math.min(120, Math.trunc(13 * Math.log2(62) + 52) + 1));
    expect(value()).toBe('32.000');
    expect(canvas().style.width).toBe('64px');
  });

  it('without fit the image is drawn at the slider scale, 1 at first', () => {
    camera([1, 2, 3, 4], 2, 2);
    const { container } = draw({ ...BASE });
    expect(container.querySelector<HTMLCanvasElement>('canvas')!.style.width).toBe('2px');
    fireEvent.change(container.querySelector('[data-zoom="slider"]')!, { target: { value: '65' } });
    expect(container.querySelector<HTMLCanvasElement>('canvas')!.style.width).toBe('4px');
  });

  it('the x/y/z readout follows a press and a drag, and writes nothing', () => {
    camera([10, 20, 30, 40], 2, 2);
    const { container } = draw({ ...BASE });
    runFrames();
    const area = container.querySelector('[data-live-image-area]')!;
    const readout = () => container.querySelector('[data-readout]')!.textContent;
    fireEvent.pointerMove(area, { clientX: 1, clientY: 1 });
    expect(readout()).toBe('');
    fireEvent.pointerDown(area, { button: 0, clientX: 1, clientY: 0 });
    expect(readout()).toBe('(1,0,20)');
    fireEvent.pointerMove(area, { clientX: 1, clientY: 1 });
    expect(readout()).toBe('(1,1,40)');
    fireEvent.pointerMove(area, { clientX: 5, clientY: 1 });
    expect(readout()).toBe('invalid');
    fireEvent.pointerUp(area);
    fireEvent.pointerMove(area, { clientX: 0, clientY: 0 });
    expect(readout()).toBe('invalid');
    expect(puts).toEqual([]);
  });

  it('a colour mode reads (x,y) only', () => {
    camera(new Array(12).fill(1), 2, 2);
    const { container } = draw({ ...BASE, encoding: 'rgb8' });
    const area = container.querySelector('[data-live-image-area]')!;
    fireEvent.pointerDown(area, { button: 0, clientX: 1, clientY: 1 });
    expect(container.querySelector('[data-readout]')!.textContent).toBe('(1,1)');
  });
});

describe('ROI read markers', () => {
  const ROI = {
    ...BASE,
    roiReadChannels: ['R:X', 'R:Y', 'R:W', 'R:H'],
    roiReadType: 'center-size',
    roiReadMarker: 'box',
  };
  const roi = (x: number, y: number, w: number, h: number) => {
    pvs['R:X'] = on(x);
    pvs['R:Y'] = on(y);
    pvs['R:W'] = on(w);
    pvs['R:H'] = on(h);
  };
  const marker = (c: HTMLElement) => c.querySelector('[data-roi-marker="read"]');

  it('draws the read region in red over the image', () => {
    camera(new Array(100 * 80).fill(1), 100, 80);
    roi(50, 40, 20, 10);
    const { container } = draw(ROI);
    const rect = marker(container)!.querySelector('rect')!;
    expect(rect.getAttribute('x')).toBe('40');
    expect(rect.getAttribute('y')).toBe('35');
    expect(rect.getAttribute('stroke')).toBe('#ff0000');
  });

  it('hidden while read x or y is at or below 0', () => {
    camera(new Array(100 * 80).fill(1), 100, 80);
    roi(0, 40, 20, 10);
    const { container } = draw(ROI);
    expect(marker(container)).toBeNull();
  });

  it('a lost ROI channel hides the marker and nothing else', () => {
    camera(new Array(100 * 80).fill(1), 100, 80);
    roi(50, 40, 20, 10);
    pvs['R:W'] = LOST;
    const { container } = draw(ROI);
    expect(marker(container)).toBeNull();
    expect(root(container).dataset.frame).toBe('image');
  });

  it('not drawn in simple view (imagewidget.cpp:136-139)', () => {
    camera(new Array(100 * 80).fill(1), 100, 80);
    roi(50, 40, 20, 10);
    const { container } = draw({ ...ROI, simpleView: true });
    expect(marker(container)).toBeNull();
  });
});

describe('helpers', () => {
  it('frameData takes arrays and typed arrays as they are, a number as one sample', () => {
    const a = [1, 2];
    expect(frameData(a)).toBe(a);
    const t = new Int16Array([3]);
    expect(frameData(t)).toBe(t);
    expect(frameData(4)).toEqual([4]);
    expect(frameData('text')).toBeNull();
    expect(frameData(undefined)).toBeNull();
  });

  it("frameState checks size, format and length in caQtDM's order", () => {
    expect(frameState([1, 2, 3, 4], 2, 0, 'mono', 'none')).toBe('waiting');
    expect(frameState(null, 2, 2, 'mono', 'none')).toBe('waiting');
    expect(frameState([], 2, 2, 'yuv421', 'none')).toBe('unsupported');
    expect(frameState([1, 2, 3], 2, 2, 'mono', 'none')).toBe('invalid');
    expect(frameState([1, 2, 3, 4], 2, 2, 'mono', 'none')).toBe('image');
    expect(frameState(new Array(11).fill(0), 2, 2, 'rgb8', 'none')).toBe('invalid');
  });
});
