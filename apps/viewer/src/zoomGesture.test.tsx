// Zoom by gesture on a screen's drawing: Ctrl or Cmd with the wheel and a
// pinch set a manual zoom and cancel the event; a plain wheel does neither;
// the scroll keeps the drawing's point under the pointer; without a scroller
// (a tool, a page that does not zoom) nothing listens.

import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MAX_SCALE, WHEEL_ZOOM_RATE } from './zoom.js';
import { useZoomGesture } from './zoomGesture.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function rect(left: number, top: number): DOMRect {
  return { left, top, right: 0, bottom: 0, width: 0, height: 0, x: left, y: top } as DOMRect;
}

/** A scroller at (0, 0) holding a drawing 16 px in, less what is scrolled. */
function Harness({
  initial = 1,
  setManual,
  listen = true,
  refuse = false,
}: {
  initial?: number;
  setManual?: (scale: number) => void;
  listen?: boolean;
  /** The store refuses every manual zoom (the scale stays). */
  refuse?: boolean;
}) {
  const [scale, setScale] = useState(initial);
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [drawing, setDrawing] = useState<HTMLElement | null>(null);
  useZoomGesture({
    scroller: listen ? scroller : null,
    drawing,
    scale,
    setManual: (next) => {
      setManual?.(next);
      if (!refuse) setScale(next);
    },
  });
  return (
    <div ref={setScroller} data-testid="scroller">
      <div ref={setDrawing} data-testid="drawing" data-scale={scale} />
      {/* A scale change of its own, as fit page on a resize. */}
      <button type="button" data-testid="refit" onClick={() => setScale(0.5)} />
    </div>
  );
}

function stubLayout() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.getAttribute('data-testid') !== 'drawing') return rect(0, 0);
    const scroller = this.parentElement!;
    return rect(16 - scroller.scrollLeft, 16 - scroller.scrollTop);
  });
}

function wheel(target: Element, init: WheelEventInit): WheelEvent {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe('zoom by gesture', () => {
  it('zooms with Ctrl or Cmd and the wheel, and cancels the event', () => {
    stubLayout();
    const setManual = vi.fn();
    render(<Harness setManual={setManual} />);
    const scroller = screen.getByTestId('scroller');
    const down = wheel(scroller, { deltaY: 100, ctrlKey: true, clientX: 216, clientY: 116 });
    expect(down.defaultPrevented).toBe(true);
    expect(setManual).toHaveBeenLastCalledWith(Math.exp(-100 * WHEEL_ZOOM_RATE));
    const up = wheel(scroller, { deltaY: -50, metaKey: true, clientX: 216, clientY: 116 });
    expect(up.defaultPrevented).toBe(true);
    expect(setManual).toHaveBeenCalledTimes(2);
  });

  it('leaves a plain wheel to scroll', () => {
    const setManual = vi.fn();
    render(<Harness setManual={setManual} />);
    const event = wheel(screen.getByTestId('scroller'), { deltaY: 100 });
    expect(event.defaultPrevented).toBe(false);
    expect(setManual).not.toHaveBeenCalled();
  });

  it('zooms with a Safari pinch from the scale it started at, within the greatest scale', () => {
    stubLayout();
    const setManual = vi.fn();
    render(<Harness initial={2} setManual={setManual} />);
    const scroller = screen.getByTestId('scroller');
    const start = new Event('gesturestart', { cancelable: true });
    scroller.dispatchEvent(start);
    expect(start.defaultPrevented).toBe(true);
    const change = Object.assign(new Event('gesturechange', { cancelable: true }), {
      scale: 1.5,
      clientX: 100,
      clientY: 100,
    });
    scroller.dispatchEvent(change);
    expect(setManual).toHaveBeenLastCalledWith(3);
    const more = Object.assign(new Event('gesturechange', { cancelable: true }), {
      scale: 5,
      clientX: 100,
      clientY: 100,
    });
    scroller.dispatchEvent(more);
    expect(setManual).toHaveBeenLastCalledWith(MAX_SCALE);
  });

  it('keeps the point of the drawing under the pointer', () => {
    stubLayout();
    render(<Harness />);
    const scroller = screen.getByTestId('scroller');
    // jsdom keeps no scroll position: hold one.
    for (const name of ['scrollLeft', 'scrollTop']) {
      Object.defineProperty(scroller, name, { value: 0, writable: true, configurable: true });
    }
    // Over drawn (200, 100) at 100%; zooming in by a factor f, the point
    // moves to 16 + f·200, so the scroll moves by f·200 − 200.
    act(() => {
      wheel(scroller, { deltaY: -100, ctrlKey: true, clientX: 216, clientY: 116 });
    });
    const f = Math.exp(100 * WHEEL_ZOOM_RATE);
    expect(scroller.scrollLeft).toBeCloseTo(f * 200 - 200, 0);
    expect(scroller.scrollTop).toBeCloseTo(f * 100 - 100, 0);
  });

  it('leaves the scroll alone on a later scale change after a zoom that changed nothing', () => {
    stubLayout();
    const setManual = vi.fn();
    render(<Harness refuse setManual={setManual} />);
    const scroller = screen.getByTestId('scroller');
    for (const name of ['scrollLeft', 'scrollTop']) {
      Object.defineProperty(scroller, name, { value: 0, writable: true, configurable: true });
    }
    act(() => {
      wheel(scroller, { deltaY: -100, ctrlKey: true, clientX: 216, clientY: 116 });
    });
    expect(setManual).toHaveBeenCalledTimes(1);
    act(() => screen.getByTestId('refit').click());
    expect(screen.getByTestId('drawing').dataset.scale).toBe('0.5');
    expect(scroller.scrollLeft).toBe(0);
    expect(scroller.scrollTop).toBe(0);
  });

  it('listens to nothing without a scroller', () => {
    const setManual = vi.fn();
    render(<Harness setManual={setManual} listen={false} />);
    const event = wheel(screen.getByTestId('scroller'), { deltaY: 100, ctrlKey: true });
    expect(event.defaultPrevented).toBe(false);
    expect(setManual).not.toHaveBeenCalled();
  });
});
