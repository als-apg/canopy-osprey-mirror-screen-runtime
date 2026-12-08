// Zoom by gesture on a screen's drawing: a wheel with Ctrl or Cmd held, or a
// trackpad pinch (a `wheel` with `ctrlKey` in Chromium and Firefox, the
// `gesturestart` / `gesturechange` events in Safari), zooms the screen
// continuously (zoom.ts wheelScale) and is cancelled, so the browser does not
// zoom the page. The zoom is a manual zoom of that screen, written through the
// same setter as the head's zoom out and zoom in, within the same least and
// greatest scale; the point of the drawing under the pointer stays under it
// (the scroll is moved once the new scale is laid out). A plain wheel scrolls
// as before: the listener does nothing unless a modifier is held. The
// browser's own Ctrl + / − / 0 are left alone.

import { useEffect, useLayoutEffect, useRef } from 'react';
import { anchorShift, clampScale, wheelScale } from './zoom.js';

/** Safari's gesture event: the pinch's scale since it started, and where. */
interface GestureEvent extends Event {
  scale: number;
  clientX: number;
  clientY: number;
}

export interface ZoomGesture {
  /** The element that scrolls the drawing; null while there is none (no gesture). */
  scroller: HTMLElement | null;
  /** The drawing at its scaled size. */
  drawing: HTMLElement | null;
  /** The scale in effect. */
  scale: number;
  /** Sets a manual zoom of the screen. */
  setManual(scale: number): void;
}

export function useZoomGesture({ scroller, drawing, scale, setManual }: ZoomGesture): void {
  const latest = useRef({ scale, setManual, drawing });
  useLayoutEffect(() => {
    latest.current = { scale, setManual, drawing };
  });
  /** The scale a Safari pinch started at. */
  const pinchBase = useRef(1);
  /** The drawing's point under the pointer, the pointer, and the scale the last zoom asked for. */
  const anchor = useRef<{ x: number; y: number; px: number; py: number; scale: number } | null>(
    null
  );

  useEffect(() => {
    if (scroller === null) return;
    const zoomTo = (asked: number, clientX: number, clientY: number) => {
      const { scale: now, drawing: box } = latest.current;
      const next = clampScale(asked);
      if (next === now || !Number.isFinite(next)) {
        anchor.current = null;
        return;
      }
      const view = scroller.getBoundingClientRect();
      const drawn = (box ?? scroller).getBoundingClientRect();
      anchor.current = {
        x: (clientX - drawn.left) / now,
        y: (clientY - drawn.top) / now,
        px: clientX - view.left,
        py: clientY - view.top,
        scale: next,
      };
      latest.current.setManual(next);
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomTo(
        wheelScale(latest.current.scale, event.deltaY, event.deltaMode),
        event.clientX,
        event.clientY
      );
    };
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      pinchBase.current = latest.current.scale;
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      const gesture = event as GestureEvent;
      zoomTo(clampScale(pinchBase.current * gesture.scale), gesture.clientX, gesture.clientY);
    };
    scroller.addEventListener('wheel', onWheel, { passive: false });
    scroller.addEventListener('gesturestart', onGestureStart);
    scroller.addEventListener('gesturechange', onGestureChange);
    return () => {
      scroller.removeEventListener('wheel', onWheel);
      scroller.removeEventListener('gesturestart', onGestureStart);
      scroller.removeEventListener('gesturechange', onGestureChange);
    };
  }, [scroller]);

  // Once the new scale is laid out, the anchored point goes back under the
  // pointer. Any other scale (the zoom was refused, then the pane refitted)
  // drops the anchor and leaves the scroll alone.
  useLayoutEffect(() => {
    const at = anchor.current;
    if (at === null || scroller === null) return;
    anchor.current = null;
    if (at.scale !== scale) return;
    const view = scroller.getBoundingClientRect();
    const drawn = (drawing ?? scroller).getBoundingClientRect();
    scrollBy(
      scroller,
      anchorShift(drawn.left - view.left, at.x, scale, at.px),
      anchorShift(drawn.top - view.top, at.y, scale, at.py)
    );
  }, [scale, scroller, drawing]);
}

/** Scrolls `element` by (dx, dy) pixels. */
function scrollBy(element: HTMLElement, dx: number, dy: number): void {
  element.scrollLeft += dx;
  element.scrollTop += dy;
}
