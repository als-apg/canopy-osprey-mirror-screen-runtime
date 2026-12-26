// ScreenImage frames: `frameChannel` picks a frame by rounding (past the end
// keeps the frame, an invalid index draws solid black, a lost channel clears
// to white as caQtDM does), `framePeriodMs` cycles and wraps (0
// shows the first frame), a non-cycling image sets no timer, and with neither
// field the plain `<img>` path is unchanged. The decoder is mocked: jsdom has
// no ImageDecoder or canvas.
import { Profiler } from 'react';
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

// name -> PV state; an unknown name is a never-connected channel.
const pvs: Record<string, Record<string, unknown>> = {};
// A name nothing has reported for gets usePV's own placeholder, DISCONNECTED_PV.
vi.mock('@slaclab/canopy-react', () => ({
  usePV: (name: string | undefined) => (name !== undefined && pvs[name]) || DISCONNECTED_PV,
}));

// The decoder: `frameCount` frames per image, or null (no ImageDecoder).
let frameCount: number | null = 4;
const released: string[] = [];
const decodeImageFrames = vi.fn(async (url: string) => {
  if (frameCount === null) return null;
  const urls = Array.from({ length: frameCount }, (_, i) => `${url}#frame-${i}`);
  return { urls, release: () => released.push(url) };
});
vi.mock('./imageFrames.js', () => ({ decodeImageFrames }));

const { ScreenImageWidget } = await import('./ScreenImageWidget.js');
const Image = ScreenImageWidget as React.FC<WidgetRendererProps>;

const LAYOUT = { x: 0, y: 0, width: 40, height: 30 };

function widget(props: Record<string, unknown>) {
  return (
    <Image
      {...({
        id: 'img-1',
        layout: LAYOUT,
        props: { filename: 'anim.gif', ...props },
        isSelected: false,
      } as WidgetRendererProps)}
    />
  );
}

/** Render and let the (mocked) decode resolve. */
async function renderImage(props: Record<string, unknown>) {
  const result = render(widget(props));
  await act(async () => {
    await Promise.resolve();
  });
  return result;
}

function shownSrc(container: HTMLElement): string | null {
  return container.querySelector('img')?.getAttribute('src') ?? null;
}

beforeEach(() => {
  frameCount = 4;
  released.length = 0;
  decodeImageFrames.mockClear();
  for (const key of Object.keys(pvs)) delete pvs[key];
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('ScreenImage with neither frame field', () => {
  it('draws the plain <img> and decodes nothing', async () => {
    const { container } = await renderImage({ stretchMode: 'stretch' });
    const img = container.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('anim.gif');
    expect(img.getAttribute('alt')).toBe('anim.gif');
    expect(img.style.objectFit).toBe('fill');
    expect(img.style.width).toBe('40px');
    expect(img.style.display).toBe('block');
    expect(decodeImageFrames).not.toHaveBeenCalled();
  });
});

describe('ScreenImage without its file', () => {
  it('draws an empty box on a running screen: no broken-image glyph, no file name', async () => {
    const { container } = await renderImage({ filename: undefined });
    const box = container.querySelector('[data-image-missing]') as HTMLElement;
    expect(box).not.toBeNull();
    expect(box.textContent).toBe('');
    expect(box.style.border).toBe('');
    expect(box.style.width).toBe('40px');
    expect(container.querySelector('img')).toBeNull();
  });

  it('draws an empty box when the file does not load', async () => {
    const { container } = await renderImage({ filename: 'fourcolors.gif' });
    const img = container.querySelector('img')!;
    await act(async () => {
      img.dispatchEvent(new Event('error'));
    });
    const box = container.querySelector('[data-image-missing]') as HTMLElement;
    expect(box.getAttribute('data-image-missing')).toBe('fourcolors.gif');
    expect(box.textContent).toBe('');
    expect(container.querySelector('img')).toBeNull();
  });

  it('keeps the labelled placeholder in the editor', async () => {
    const { container } = render(
      <Image
        {...({
          id: 'img-1',
          layout: LAYOUT,
          props: { filename: undefined },
          isSelected: false,
          isEditing: true,
        } as WidgetRendererProps)}
      />
    );
    expect(container.querySelector('[data-image-missing]')).toBeNull();
    expect(container.textContent).toContain('No image');
  });
});

describe('ScreenImage while its frames decode', () => {
  it('marks the empty box until the frames arrive', async () => {
    const { container } = render(widget({ framePeriodMs: 0 }));
    expect(container.querySelector('[data-image-decoding]')).not.toBeNull();
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelector('[data-image-decoding]')).toBeNull();
    expect(shownSrc(container)).toBe('anim.gif#frame-0');
  });
});

describe('ScreenImage framePeriodMs', () => {
  it('cycles one frame per period and wraps after the last', async () => {
    vi.useFakeTimers();
    const { container } = await renderImage({ framePeriodMs: 100 });
    expect(shownSrc(container)).toBe('anim.gif#frame-0');
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) {
      act(() => {
        vi.advanceTimersByTime(100);
      });
      seen.push(shownSrc(container)!);
    }
    expect(seen).toEqual([
      'anim.gif#frame-1',
      'anim.gif#frame-2',
      'anim.gif#frame-3',
      'anim.gif#frame-0',
      'anim.gif#frame-1',
    ]);
  });

  it('lands ten periods within 10% of ten times the period', async () => {
    vi.useFakeTimers();
    const period = 120;
    const { container } = await renderImage({ framePeriodMs: period });
    const changes: number[] = [];
    let last = shownSrc(container);
    for (let t = 1; t <= period * 12; t++) {
      act(() => {
        vi.advanceTimersByTime(1);
      });
      const now = shownSrc(container);
      if (now !== last) changes.push(t);
      last = now;
    }
    expect(changes.length).toBeGreaterThanOrEqual(10);
    const tenth = changes[9]!;
    expect(Math.abs(tenth - 10 * period)).toBeLessThanOrEqual(period); // 10% of 10 periods
  });

  it('shows the first frame and sets no timer at 0', async () => {
    vi.useFakeTimers();
    const { container } = await renderImage({ framePeriodMs: 0 });
    expect(shownSrc(container)).toBe('anim.gif#frame-0');
    expect(vi.getTimerCount()).toBe(0);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(shownSrc(container)).toBe('anim.gif#frame-0');
  });

  it('a single-frame image sets no timer and draws as it does today', async () => {
    vi.useFakeTimers();
    frameCount = 1;
    const { container } = await renderImage({ framePeriodMs: 100 });
    expect(vi.getTimerCount()).toBe(0);
    expect(shownSrc(container)).toBe('anim.gif');
  });

  it('draws the plain image when the browser cannot decode frames', async () => {
    frameCount = null;
    const { container } = await renderImage({ framePeriodMs: 100 });
    expect(shownSrc(container)).toBe('anim.gif');
  });

  it('keeps the box style of the plain image on a frame', async () => {
    const { container } = await renderImage({ framePeriodMs: 0, stretchMode: 'fill' });
    const img = container.querySelector('img')!;
    expect(img.style.objectFit).toBe('cover');
    expect(img.style.height).toBe('30px');
    expect(img.getAttribute('alt')).toBe('anim.gif');
  });

  it('releases the decoded frames on unmount', async () => {
    const { unmount } = await renderImage({ framePeriodMs: 0 });
    unmount();
    expect(released).toEqual(['anim.gif']);
  });
});

describe('ScreenImage frameChannel', () => {
  async function renderChannel(value: unknown, extra: Record<string, unknown> = {}) {
    pvs['FRAME'] = { connected: true, value };
    return renderImage({ frameChannel: 'FRAME', ...extra });
  }

  function setChannel(
    rerender: (ui: React.ReactElement) => void,
    data: Record<string, unknown>,
    extra: Record<string, unknown> = {}
  ) {
    pvs['FRAME'] = data;
    rerender(widget({ frameChannel: 'FRAME', ...extra }));
  }

  it('shows the frame nearest the value', async () => {
    const { container, rerender } = await renderChannel(2.4);
    expect(shownSrc(container)).toBe('anim.gif#frame-2');
    setChannel(rerender, { connected: true, value: 2.5 });
    expect(shownSrc(container)).toBe('anim.gif#frame-3');
    setChannel(rerender, { connected: true, value: 0.49 });
    expect(shownSrc(container)).toBe('anim.gif#frame-0');
  });

  it('keeps the frame shown before for an index past the last frame', async () => {
    const { container, rerender } = await renderChannel(1);
    expect(shownSrc(container)).toBe('anim.gif#frame-1');
    setChannel(rerender, { connected: true, value: 4 });
    expect(shownSrc(container)).toBe('anim.gif#frame-1');
    setChannel(rerender, { connected: true, value: 99 });
    expect(shownSrc(container)).toBe('anim.gif#frame-1');
    setChannel(rerender, { connected: true, value: 3 });
    expect(shownSrc(container)).toBe('anim.gif#frame-3');
  });

  it('draws the box solid black with no image for a negative index', async () => {
    const { container, rerender } = await renderChannel(-1);
    expect(container.querySelector('img')).toBeNull();
    const box = container.querySelector('[data-image-invalid]') as HTMLElement;
    expect(box).not.toBeNull();
    expect(box.style.background).toMatch(/rgb\(0, 0, 0\)|#000/);
    expect(box.style.width).toBe('40px');
    expect(box.style.height).toBe('30px');
    setChannel(rerender, { connected: true, value: 2 });
    expect(shownSrc(container)).toBe('anim.gif#frame-2');
  });

  it('draws black for a non-finite value', async () => {
    const { container } = await renderChannel(Number.NaN);
    expect(container.querySelector('[data-image-invalid]')).not.toBeNull();
    expect(container.querySelector('img')).toBeNull();
  });

  it('draws black for a calc that fails', async () => {
    const { container, rerender } = await renderChannel(1);
    setChannel(rerender, { connected: false, value: 1, formulaError: 'division by zero' });
    expect(container.querySelector('[data-image-invalid]')).not.toBeNull();
    expect(container.querySelector('img')).toBeNull();
  });

  /** The white box caQtDM clears a lost caImage to: no picture, no black. */
  function expectClearedWhite(container: HTMLElement) {
    const lost = container.querySelector<HTMLElement>('[data-image-lost]');
    expect(lost).not.toBeNull();
    expect(lost!.style.background).toBe('rgb(255, 255, 255)');
    expect(container.querySelector('[data-image-invalid]')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
  }

  // caQtDM: a caImage's calc channels are its own monitors (InitVisibility,
  // caqtdm_lib.cpp:4816-4838), and one that is not connected clears the
  // image to white, setInvalid(Qt::white) (caqtdm_lib.cpp:6531-6533,
  // caimage.cpp:141-149): an empty white box, never a frame and never black.
  // The renderer draws the common cue around it.
  it('clears to an empty white box when its channel is lost, and shows the frame when it is back', async () => {
    const { container, rerender } = await renderChannel(2);
    setChannel(rerender, { connected: false, value: 0 });
    expectClearedWhite(container);
    setChannel(rerender, {
      connected: false,
      value: 0,
      formulaError: 'no answer from the formula service',
    });
    expectClearedWhite(container);
    setChannel(rerender, { connected: true, value: 1 });
    expect(shownSrc(container)).toBe('anim.gif#frame-1');
  });

  it('clears to white when an input of its calc is lost (ND-35: no current result)', async () => {
    const { container, rerender } = await renderChannel(2);
    setChannel(rerender, {
      connected: false,
      value: undefined,
      formulaError: "formula_input_missing: PVs not available: ['A']",
    });
    expectClearedWhite(container);
  });

  it('a calc whose input is lost before any value is white, never the first frame', async () => {
    pvs['FRAME'] = {
      connected: false,
      value: undefined,
      formulaError: "formula_input_missing: input 'loc://x' has no value",
    };
    const { container } = await renderImage({ frameChannel: 'FRAME' });
    expectClearedWhite(container);
  });

  it('a never-connected channel shows the first frame, not black', async () => {
    const { container } = await renderImage({ frameChannel: 'NOPE' });
    expect(container.querySelector('[data-image-invalid]')).toBeNull();
    expect(shownSrc(container)).toBe('anim.gif#frame-0');
  });

  it('ignores framePeriodMs and sets no timer', async () => {
    vi.useFakeTimers();
    const { container } = await renderChannel(1, { framePeriodMs: 50 });
    expect(vi.getTimerCount()).toBe(0);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(shownSrc(container)).toBe('anim.gif#frame-1');
  });

  it('causes no periodic re-render', async () => {
    vi.useFakeTimers();
    let renders = 0;
    pvs['FRAME'] = { connected: true, value: 1 };
    render(
      <Profiler id="img" onRender={() => renders++}>
        {widget({ frameChannel: 'FRAME' })}
      </Profiler>
    );
    await act(async () => {
      await Promise.resolve();
    });
    const settled = renders;
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(renders).toBe(settled);
    expect(vi.getTimerCount()).toBe(0);
  });
});
