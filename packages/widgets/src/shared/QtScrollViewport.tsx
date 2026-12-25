// The viewport of a converted QScrollArea: its content cut at the viewport
// and scrolled under it, with the scroll bars its policies ask for drawn as Qt
// draws them, beside the viewport, whatever the platform does with its own.
//
// A browser's own bars cannot be relied on: overlay scrollbars (macOS, GTK,
// headless) are invisible until the content moves, so an "always on" bar
// would give no cue that the area hides content. The native bars are hidden;
// the browser still scrolls the viewport (wheel, touch, keyboard), and the
// drawn bars follow it and move it.

import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';

/** How thick Qt's scroll bar is (QStyle::PM_ScrollBarExtent, about 15 px). */
export const QT_SCROLL_BAR = 15;
/** The shortest a thumb is drawn, so it can always be grabbed. */
const MIN_THUMB = 16;

const TRACK = '#ececec';
const TRACK_EDGE = '#c8c8c8';
const THUMB = '#c6c6c6';
const THUMB_EDGE = '#8f8f8f';

/** A scroll bar policy as CSS overflow: `scroll` (always on), `hidden` (always off), `auto`. */
export type ScrollPolicy = 'scroll' | 'hidden' | 'auto';

type Axis = 'vertical' | 'horizontal';

interface Metrics {
  /** The content's own extent. */
  content: { width: number; height: number };
  /** The viewport's own size. */
  client: { width: number; height: number };
  top: number;
  left: number;
}

const NONE: Metrics = {
  content: { width: 0, height: 0 },
  client: { width: 0, height: 0 },
  top: 0,
  left: 0,
};

function measure(vp: HTMLElement): Metrics {
  return {
    content: contentOf(vp),
    client: { width: vp.clientWidth, height: vp.clientHeight },
    top: vp.scrollTop,
    left: vp.scrollLeft,
  };
}

/**
 * The content's own extent: its scroll size where it overflows the viewport,
 * else the far edges of its boxes. A viewport's scroll size is never less
 * than its own size, so before a bar takes its room it would report content
 * that fits beside the bar as filling the viewport, and draw the other bar.
 */
function contentOf(vp: HTMLElement): { width: number; height: number } {
  let width = 0;
  let height = 0;
  for (const child of Array.from(vp.children) as HTMLElement[]) {
    width = Math.max(width, child.offsetLeft + child.offsetWidth);
    height = Math.max(height, child.offsetTop + child.offsetHeight);
  }
  return {
    width: vp.scrollWidth > vp.clientWidth ? vp.scrollWidth : width,
    height: vp.scrollHeight > vp.clientHeight ? vp.scrollHeight : height,
  };
}

const same = (a: Metrics, b: Metrics) =>
  a.top === b.top &&
  a.left === b.left &&
  a.content.width === b.content.width &&
  a.content.height === b.content.height &&
  a.client.width === b.client.width &&
  a.client.height === b.client.height;

/**
 * Which bars show in a viewport of `width` x `height` (inside the frame):
 * an always-on bar always, an as-needed one when the content overflows the
 * room the other bar leaves, as QAbstractScrollArea lays them out.
 */
export function barsShown(
  policy: { x: ScrollPolicy; y: ScrollPolicy },
  room: { width: number; height: number },
  content: { width: number; height: number }
): { across: boolean; down: boolean } {
  let down = policy.y === 'scroll';
  let across = policy.x === 'scroll';
  for (let pass = 0; pass < 2; pass++) {
    if (policy.y === 'auto') down = content.height > room.height - (across ? QT_SCROLL_BAR : 0);
    if (policy.x === 'auto') across = content.width > room.width - (down ? QT_SCROLL_BAR : 0);
  }
  return { across, down };
}

/**
 * A scroll area's viewport inside its frame (`inset` px from the box), with
 * the bars `scrollX` / `scrollY` ask for. The viewport takes the pointer, as
 * Qt's does, so the wheel scrolls it over any of its content.
 */
export function QtScrollViewport({
  inset,
  width,
  height,
  scrollX,
  scrollY,
  children,
}: {
  inset: number;
  width: number;
  height: number;
  scrollX: ScrollPolicy;
  scrollY: ScrollPolicy;
  children: ReactNode;
}) {
  const [vp, setVp] = useState<HTMLDivElement | null>(null);
  const [metrics, setMetrics] = useState<Metrics>(NONE);
  const update = useCallback(() => {
    if (vp === null) return;
    const next = measure(vp);
    setMetrics((prev) => (same(prev, next) ? prev : next));
  }, [vp]);

  // The first measure is taken before the area is first painted, as Qt lays
  // out its bars before showing the area: a ResizeObserver reports only in a
  // later rendering frame, which a busy page may not reach for a while. The
  // content's extent then changes with the viewport's size and its own.
  useLayoutEffect(() => {
    if (vp === null) return;
    const take = () => {
      const next = measure(vp);
      setMetrics((prev) => (same(prev, next) ? prev : next));
    };
    take();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(take);
    observer.observe(vp);
    for (const child of Array.from(vp.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [vp]);

  const room = { width: Math.max(0, width - 2 * inset), height: Math.max(0, height - 2 * inset) };
  const { across, down } = barsShown({ x: scrollX, y: scrollY }, room, metrics.content);

  return (
    <>
      <div
        ref={setVp}
        data-scroll-viewport=""
        onScroll={update}
        style={{
          position: 'absolute',
          left: inset,
          top: inset,
          width: room.width - (down ? QT_SCROLL_BAR : 0),
          height: room.height - (across ? QT_SCROLL_BAR : 0),
          overflowX: scrollX,
          overflowY: scrollY,
          // The bars below are the ones drawn; the browser's own stay hidden.
          scrollbarWidth: 'none',
          pointerEvents: 'auto',
        }}
      >
        {children}
      </div>
      {down && (
        <ScrollBar
          axis="vertical"
          vp={vp}
          metrics={metrics}
          style={{
            left: inset + room.width - QT_SCROLL_BAR,
            top: inset,
            width: QT_SCROLL_BAR,
            height: room.height - (across ? QT_SCROLL_BAR : 0),
          }}
        />
      )}
      {across && (
        <ScrollBar
          axis="horizontal"
          vp={vp}
          metrics={metrics}
          style={{
            left: inset,
            top: inset + room.height - QT_SCROLL_BAR,
            width: room.width - (down ? QT_SCROLL_BAR : 0),
            height: QT_SCROLL_BAR,
          }}
        />
      )}
      {down && across && (
        // The corner between the two bars.
        <div
          aria-hidden
          style={{
            position: 'absolute',
            left: inset + room.width - QT_SCROLL_BAR,
            top: inset + room.height - QT_SCROLL_BAR,
            width: QT_SCROLL_BAR,
            height: QT_SCROLL_BAR,
            backgroundColor: TRACK,
          }}
        />
      )}
    </>
  );
}

/** Where a thumb sits on a track of `track` px: its start and length. */
export function thumbOf(
  track: number,
  client: number,
  content: number,
  offset: number
): { start: number; length: number } {
  if (content <= client || track <= 0) return { start: 0, length: Math.max(0, track) };
  const length = Math.min(track, Math.max(MIN_THUMB, (track * client) / content));
  const range = content - client;
  const start = ((track - length) * Math.min(Math.max(offset, 0), range)) / range;
  return { start, length };
}

function ScrollBar({
  axis,
  vp,
  metrics,
  style,
}: {
  axis: Axis;
  vp: HTMLElement | null;
  metrics: Metrics;
  style: { left: number; top: number; width: number; height: number };
}) {
  const vertical = axis === 'vertical';
  const track = vertical ? style.height : style.width;
  const client = vertical ? metrics.client.height : metrics.client.width;
  const content = vertical ? metrics.content.height : metrics.content.width;
  const offset = vertical ? metrics.top : metrics.left;
  const thumb = thumbOf(track, client, content, offset);
  const drag = useRef<{ pointer: number; from: number; start: number } | null>(null);

  const scrollTo = (value: number) => {
    vp?.scrollTo(vertical ? { top: value } : { left: value });
  };
  const at = (e: ReactPointerEvent) => (vertical ? e.clientY : e.clientX);

  const onThumbDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointer: e.pointerId, from: at(e), start: offset };
  };
  const onThumbMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d === null || d.pointer !== e.pointerId) return;
    const free = track - thumb.length;
    if (free <= 0) return;
    scrollTo(d.start + ((at(e) - d.from) * (content - client)) / free);
  };
  const onThumbUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointer === e.pointerId) drag.current = null;
  };
  // A press on the track pages one viewport toward the press.
  const onTrackDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    const pos = at(e) - (vertical ? box.top : box.left);
    scrollTo(pos < thumb.start ? offset - client : offset + client);
  };

  const thumbStyle: CSSProperties = vertical
    ? { left: 1, right: 1, top: thumb.start, height: thumb.length }
    : { top: 1, bottom: 1, left: thumb.start, width: thumb.length };
  return (
    <div
      data-scroll-bar={axis}
      aria-hidden
      onPointerDown={onTrackDown}
      style={{
        position: 'absolute',
        ...style,
        boxSizing: 'border-box',
        backgroundColor: TRACK,
        [vertical ? 'borderLeft' : 'borderTop']: `1px solid ${TRACK_EDGE}`,
        pointerEvents: 'auto',
      }}
    >
      {content > client && (
        <div
          data-scroll-thumb=""
          onPointerDown={onThumbDown}
          onPointerMove={onThumbMove}
          onPointerUp={onThumbUp}
          onPointerCancel={onThumbUp}
          style={{
            position: 'absolute',
            ...thumbStyle,
            boxSizing: 'border-box',
            backgroundColor: THUMB,
            border: `1px solid ${THUMB_EDGE}`,
            borderRadius: 2,
          }}
        />
      )}
    </div>
  );
}
