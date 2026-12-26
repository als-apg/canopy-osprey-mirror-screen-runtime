// The dashed cue of a lost node (ND-53, ND-62), and where it lies.
//
// The cue is CANOPY's own mark; caQtDM draws none. It must never hide a
// glyph, strike through a neighbour's text, or stand so close to a glyph
// that it reads as part of it (a dash beside "-50" reads "50"). One rule
// places it for every node:
//
// - A widget that draws less than its box, or draws glyphs on its box's
//   edge (a dial, a scale's labels), gives its cue box: one clear pixel
//   round everything it draws, the cue on that box's outermost pixel. It
//   gives it on a hidden element carrying `data-canopy-cue-box`, its inline
//   left, top, width and height in the node's pixels. That box may reach
//   past the node's box (by the cue and its clear pixel) where the widget
//   draws to its edge.
// - Any other node's cue is its box's outermost pixel.
// - Either is cut to the part of the node its clipping ancestors show now: a
//   node that overhangs its canvas, or that a scroll area's viewport cuts,
//   keeps the cue whole on all four sides of what is seen (Qt clips a child
//   at its parent; the widget is cut there, the cue is not lost with it),
//   and after a scroll of any ancestor the cue follows what it shows.

import { useLayoutEffect, useRef } from 'react';
import { meets } from './edges.js';
import type { Edges } from './edges.js';

/** The attribute of the hidden element whose inline box is a widget's cue box. */
const CUE_BOX_ATTR = 'data-canopy-cue-box';

/** A rectangle in the node's own pixels. */
interface CueRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const px = (v: string): number | undefined => {
  if (!v.endsWith('px') && v !== '0') return undefined;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * Where a lost node's cue lies, in the node's own pixels: its widget's cue
 * box, else the node's box, cut to what the nearest clipping ancestor shows.
 * Null where the node's size is not stated in pixels (a node sized to its
 * content): the cue then covers the box as laid out. See ND-111.
 */
export function cueRect(node: HTMLElement): CueRect | null {
  const w = px(node.style.width);
  const h = px(node.style.height);
  if (w === undefined || h === undefined) return null;
  let x0 = 0;
  let y0 = 0;
  let x1 = w;
  let y1 = h;
  // The node's own widget's box, not one of a child node's.
  const own = [...node.querySelectorAll<HTMLElement>(`[${CUE_BOX_ATTR}]`)].find(
    (el) => el.parentElement?.closest('[data-node-id]') === node
  );
  if (own !== undefined) {
    const bx = px(own.style.left);
    const by = px(own.style.top);
    const bw = px(own.style.width);
    const bh = px(own.style.height);
    if (bx !== undefined && by !== undefined && bw !== undefined && bh !== undefined) {
      x0 = bx;
      y0 = by;
      x1 = bx + bw;
      y1 = by + bh;
    }
  }
  // What the screen shows of the node now, as laid out on the page (an
  // embedded screen may be scaled): each ancestor up to the screen's root,
  // the root too, that does not let its content overflow cuts the box: a
  // fixed clip, and a scroll area's viewport where it is scrolled to now
  // (the cue is placed again on every scroll, see LinkCue).
  const at = node.getBoundingClientRect();
  if (at.width > 0 && at.height > 0) {
    const sx = at.width / w;
    const sy = at.height / h;
    const clips = (o: string, all: string) => {
      const v = o || all;
      return v !== '' && v !== 'visible';
    };
    for (let up = node.parentElement; up !== null; up = up.parentElement) {
      const style = getComputedStyle(up);
      const r = up.getBoundingClientRect();
      // The ancestor's own scale on the page: its client box is in its pixels.
      const ax = up.offsetWidth > 0 ? r.width / up.offsetWidth : 1;
      const ay = up.offsetHeight > 0 ? r.height / up.offsetHeight : 1;
      if (clips(style.overflowX, style.overflow)) {
        const left = r.left + up.clientLeft * ax;
        x0 = Math.max(x0, (left - at.left) / sx);
        x1 = Math.min(x1, (left + up.clientWidth * ax - at.left) / sx);
      }
      if (clips(style.overflowY, style.overflow)) {
        const top = r.top + up.clientTop * ay;
        y0 = Math.max(y0, (top - at.top) / sy);
        y1 = Math.min(y1, (top + up.clientHeight * ay - at.top) / sy);
      }
      if (up.matches('[data-testid="screen-root"]')) break;
    }
  }
  if (!(x1 - x0 >= 2 && y1 - y0 >= 2)) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Lays the cue `el` out on its node's cueRect. */
function placeCue(el: HTMLElement | null): void {
  const node = el?.parentElement;
  if (el === null || node === null || node === undefined) return;
  const r = cueRect(node);
  el.style.left = r === null ? '0px' : `${r.x}px`;
  el.style.top = r === null ? '0px' : `${r.y}px`;
  el.style.width = r === null ? '100%' : `${r.width}px`;
  el.style.height = r === null ? '100%' : `${r.height}px`;
  seamAround(el);
}

/** The cues drawn, for the seams between them. */
const drawn = new Set<HTMLElement>();
/** Where each cue lay when its seams were last settled. */
const lastAt = new WeakMap<HTMLElement, Edges>();

/**
 * A scroll of any element moves what it shows: every cue inside it is placed
 * again on what is seen of its node now. One listener for every cue, in the
 * capture phase (a scroll event does not bubble), while any cue is drawn.
 */
function onScroll(e: Event): void {
  const scrolled = e.target;
  for (const el of drawn)
    if (scrolled === document || (scrolled instanceof Node && scrolled.contains(el))) placeCue(el);
}
const SCROLL = { capture: true, passive: true } as const;

/**
 * Where the cue `el` lies on the page: its box in its node's pixels, scaled
 * as its node is laid out (an embedded screen may be scaled). Null for a cue
 * not shown (a hidden page's node has no box).
 */
function cueOnPage(el: HTMLElement): Edges | null {
  const node = el.parentElement;
  if (node === null || !el.isConnected) return null;
  const at = node.getBoundingClientRect();
  if (!(at.width > 0 && at.height > 0)) return null;
  const w = px(node.style.width);
  const h = px(node.style.height);
  const sx = w ? at.width / w : 1;
  const sy = h ? at.height / h : 1;
  const x = px(el.style.left);
  const y = px(el.style.top);
  const cw = px(el.style.width);
  const ch = px(el.style.height);
  if (x === undefined || y === undefined || cw === undefined || ch === undefined)
    return { left: at.left, top: at.top, right: at.right, bottom: at.bottom };
  const left = at.left + x * sx;
  const top = at.top + y * sy;
  return { left, top, right: left + cw * sx, bottom: top + ch * sy };
}

/** The intervals in `spans` merged, each cut to [lo, hi]; empty ones dropped. */
function merged(spans: [number, number][], lo: number, hi: number): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of spans
    .map(([a, b]): [number, number] => [Math.max(a, lo), Math.min(b, hi)])
    .filter(([a, b]) => b - a >= 0.5)
    .sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/**
 * The clip of a `w` x `h` cue that cuts its top row along `top` (x spans),
 * its left column along `left` (y spans), and its right column and bottom
 * row along `right` (y) and `bottom` (x), in the cue's own pixels: the
 * outline traced round the box with a 1 px notch per span.
 */
function cueClip(
  w: number,
  h: number,
  top: readonly [number, number][],
  left: readonly [number, number][],
  right: readonly [number, number][] = [],
  bottom: readonly [number, number][] = []
): string {
  if (top.length + left.length + right.length + bottom.length === 0) return '';
  const p = (x: number, y: number) => `${x}px ${y}px`;
  const points = [p(0, 0)];
  for (const [a, b] of top) points.push(p(a, 0), p(a, 1), p(b, 1), p(b, 0));
  points.push(p(w, 0));
  for (const [a, b] of right) points.push(p(w, a), p(w - 1, a), p(w - 1, b), p(w, b));
  points.push(p(w, h));
  for (const [a, b] of [...bottom].reverse())
    points.push(p(b, h), p(b, h - 1), p(a, h - 1), p(a, h));
  points.push(p(0, h));
  for (const [a, b] of [...left].reverse()) points.push(p(0, b), p(1, b), p(1, a), p(0, a));
  return `polygon(${points.join(', ')})`;
}

/**
 * One cue line at a seam. Where a lost neighbour's cue line lies on this
 * cue's left (top) edge, this cue cuts that part of its side and the
 * neighbour's line is the seam's, so the left (upper) node draws it, read-only
 * or not:
 * - boxes that meet: the neighbour's line lies beside this cue's, which goes;
 * - boxes that overlap by a pixel share the row: the node drawn later is on
 *   top and its face hides the other's line there, so it keeps its own, and
 *   the node under it cuts its right (bottom) side there: one cue paint on
 *   the row;
 * - the cut is only the part the neighbour's line covers, between this cue's
 *   corners: a stack's outer cue runs unbroken past every seam.
 */
function seam(el: HTMLElement): void {
  const me = cueOnPage(el);
  let clip = '';
  if (me !== null) {
    const top: [number, number][] = [];
    const left: [number, number][] = [];
    const right: [number, number][] = [];
    const bottom: [number, number][] = [];
    for (const o of drawn) {
      const b = o === el ? null : cueOnPage(o);
      if (b === null) continue;
      // This node is drawn after the neighbour: on top of it where they overlap.
      const later = (o.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      if (meets(b.right, me.left) && !(later && b.right > me.left + 0.5))
        left.push([b.top, b.bottom]);
      if (meets(b.bottom, me.top) && !(later && b.bottom > me.top + 0.5))
        top.push([b.left, b.right]);
      // The neighbour is drawn on top of this cue's right (bottom) side.
      if (!later && meets(me.right, b.left) && me.right > b.left + 0.5)
        right.push([b.top, b.bottom]);
      if (!later && meets(me.bottom, b.top) && me.bottom > b.top + 0.5)
        bottom.push([b.left, b.right]);
    }
    // In the cue's own pixels (the screen may be scaled), whole ones, corners kept.
    const w = px(el.style.width) ?? px(el.parentElement?.style.width ?? '');
    const h = px(el.style.height) ?? px(el.parentElement?.style.height ?? '');
    if (w !== undefined && h !== undefined && w > 2 && h > 2) {
      const sx = (me.right - me.left) / w;
      const sy = (me.bottom - me.top) / h;
      const local = (spans: [number, number][], from: number, k: number): [number, number][] =>
        spans.map(([a, b]) => [Math.round((a - from) / k), Math.round((b - from) / k)]);
      clip = cueClip(
        w,
        h,
        merged(local(top, me.left, sx), 1, w - 1),
        merged(local(left, me.top, sy), 1, h - 1),
        merged(local(right, me.top, sy), 1, h - 1),
        merged(local(bottom, me.left, sx), 1, w - 1)
      );
    }
    lastAt.set(el, me);
  } else lastAt.delete(el);
  if (el.style.clipPath !== clip) el.style.clipPath = clip;
}

/** Whether cues at `b` and `o` may share a seam, either on the left (top). */
function adjoins(b: Edges, o: Edges): boolean {
  return (
    Math.abs(o.left - b.right) < 2 ||
    Math.abs(o.top - b.bottom) < 2 ||
    Math.abs(b.left - o.right) < 2 ||
    Math.abs(b.top - o.bottom) < 2
  );
}

/**
 * Settles the seams of the cue `el` (null when it is gone) and of the cues
 * beside where it lies or lay: one that met it may meet it no longer, or now
 * does.
 */
function seamAround(el: HTMLElement): void {
  const was = lastAt.get(el);
  if (drawn.has(el)) seam(el);
  const now = drawn.has(el) ? lastAt.get(el) : undefined;
  for (const o of drawn) {
    if (o === el) continue;
    const at = lastAt.get(o) ?? cueOnPage(o);
    if (at && ((now && adjoins(now, at)) || (was && adjoins(was, at)))) seam(o);
  }
}

/**
 * The cue: a 1 px dashed outline on the outermost pixel of `cueRect`. It is
 * laid out once the widget has drawn (a layout effect, after the widget's
 * own), so the widget's cue box is read as drawn.
 */
export function LinkCue({ color }: { color: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    if (drawn.size === 0) document.addEventListener('scroll', onScroll, SCROLL);
    drawn.add(el);
    return () => {
      drawn.delete(el);
      if (drawn.size === 0) document.removeEventListener('scroll', onScroll, SCROLL);
      seamAround(el);
      lastAt.delete(el);
    };
  }, []);
  useLayoutEffect(() => placeCue(ref.current));
  // A widget redraws on its own (a new range from its channel moves its
  // labels): the cue follows its cue box.
  useLayoutEffect(() => {
    const node = ref.current?.parentElement;
    if (node === null || node === undefined || typeof MutationObserver === 'undefined') return;
    const watch = new MutationObserver((changes) => {
      if (changes.some((c) => (c.target as Element).hasAttribute?.(CUE_BOX_ATTR)))
        placeCue(ref.current);
    });
    watch.observe(node, { subtree: true, attributes: true, attributeFilter: ['style'] });
    return () => watch.disconnect();
  }, []);
  return (
    <span
      ref={ref}
      aria-hidden
      data-canopy-link-cue=""
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        outline: `1px dashed ${color}`,
        outlineOffset: -1,
      }}
    />
  );
}
