// The read-only cue: a two-pixel dotted frame on the edge of a control's box,
// so its inner edge is two pixels inside it. Carbon marks a read-only control
// on its edge (the field's border turns subtle, its fill goes); a node's
// stated fill stays, the screen's colour, so the edge is marked on every
// side. It is neither the faded look of a disabled button nor the dashed
// no-state cue. It lies over the control's edge and lays nothing out: the
// widget keeps its whole box, so a control looks the same framed or not but
// for the band. A lost control carries the no-state cue alone, never the
// frame too (ScreenRenderer).
//
// Two framed controls side by side share one band: a control drops the side
// of its frame that a framed neighbour's frame already draws along the whole
// edge (its left side against a neighbour's right, its top against a
// neighbour's bottom), so the line is not doubled.
//
// Its colour reaches 3:1 against what is drawn behind it (WCAG 2's contrast
// for a graphical object): the colour the value is drawn in where that does,
// else the scheme's text colour, else black or white. Where no colour does
// against all of it (a spin box's field and the stepper beside it), it
// reaches 3:1 against the fill under most of the frame.
//
// Colours are measured as the page draws them: a colour role resolves only
// against the live scheme and mode, and the fill under the frame is often
// the widget's own (a spin box's field), not the node's.

import { useContext, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { subscribe as subscribeMode } from '../theme/modeStore.js';
import { meets } from './edges.js';
import type { Edges } from './edges.js';
import { ScreenModeContext } from './screenMode.js';

/** The contrast a frame reaches against what is behind it. */
export const FRAME_CONTRAST = 3;

type RGB = readonly [number, number, number];
type RGBA = readonly [number, number, number, number];

/** A computed `rgb()`/`rgba()` colour; null for any other form. */
export function parseRgb(css: string): RGBA | null {
  const m = /^rgba?\(([^)]+)\)$/.exec(css.trim());
  if (!m) return null;
  const raw = m[1]!.split(/[\s,/]+/).filter(Boolean);
  // A channel as 0..255, the alpha as 0..1; either may be a percentage.
  const num = (p: string, full: number) =>
    p.endsWith('%') ? (Number(p.slice(0, -1)) / 100) * full : Number(p);
  const [r, g, b, a] = [
    ...raw.slice(0, 3).map((p) => num(p, 255)),
    raw[3] === undefined ? 1 : num(raw[3], 1),
  ];
  if (raw.length < 3 || [r, g, b, a].some((v) => v === undefined || Number.isNaN(v))) return null;
  return [r!, g!, b!, a!];
}

/** `top` composed over the opaque `under`. */
export function over(top: RGBA, under: RGB): RGB {
  const a = top[3];
  return [0, 1, 2].map((i) => top[i]! * a + under[i]! * (1 - a)) as unknown as RGB;
}

/** WCAG 2 relative luminance. */
function luminance(c: RGB): number {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG 2 contrast ratio of two opaque colours. */
export function contrast(a: RGB, b: RGB): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const BLACK: RGBA = [0, 0, 0, 1];
const WHITE: RGBA = [255, 255, 255, 1];

/**
 * The colour of a frame over the fills in `behind` (sampled along it), of
 * `candidates` (computed colours, in order of preference) and then black and
 * white:
 * - the first whose least contrast against every fill reaches
 *   {@link FRAME_CONTRAST};
 * - else, where no colour does (a frame over two fills, one light and one
 *   dark: a spin box's field and Carbon's stepper beside it), the first that
 *   reaches it against the fill under most of the frame (black or white
 *   always does: one of them reaches 4.5:1 against any colour).
 *
 * Its index in `candidates`, or `'black'`/`'white'`.
 */
export function pickFrameColor(
  candidates: readonly (RGBA | null)[],
  behind: readonly RGB[]
): number | 'black' | 'white' {
  const all: (RGBA | null)[] = [...candidates, BLACK, WHITE];
  const named = (i: number) =>
    i < candidates.length ? i : i === candidates.length ? 'black' : 'white';
  const reaches = (c: RGBA | null, fills: readonly RGB[]) =>
    c !== null && fills.every((b) => contrast(over(c, b), b) >= FRAME_CONTRAST);
  const everywhere = all.findIndex((c) => reaches(c, behind));
  if (everywhere >= 0) return named(everywhere);
  const most = predominant(behind);
  return named(all.findIndex((c) => reaches(c, [most])));
}

/** The fill that occurs most often in `fills` (the first of equals). */
function predominant(fills: readonly RGB[]): RGB {
  const key = (c: RGB) => c.map((v) => Math.round(v)).join(',');
  const counts = new Map<string, number>();
  for (const c of fills) counts.set(key(c), (counts.get(key(c)) ?? 0) + 1);
  let best = fills[0]!;
  for (const c of fills) if (counts.get(key(c))! > counts.get(key(best))!) best = c;
  return best;
}

/** The node's ancestors, from the page down. */
function ancestors(node: Element): Element[] {
  const chain: Element[] = [];
  for (let e = node.parentElement; e; e = e.parentElement) chain.unshift(e);
  return chain;
}

/**
 * The elements drawn before `node`, which may lie behind it, in the order
 * they are painted in, one over the other (tree order: a screen places its
 * nodes side by side, none above another): each ancestor, then whatever it
 * holds before the branch that leads to `node`. That is where a container
 * draws its fill when the fill is a layer of its own beside its children (a
 * tab container's page fill), and where a shape drawn under a control lies.
 */
function drawnBefore(node: Element): Element[] {
  const out: Element[] = [];
  for (const a of ancestors(node)) {
    out.push(a);
    for (const c of Array.from(a.children)) {
      if (c.contains(node)) break;
      out.push(c, ...Array.from(c.querySelectorAll('*')));
    }
  }
  return out;
}

/** An element drawn behind the frame, where its box lies and its fill. */
interface Layer {
  readonly box: DOMRect;
  readonly fill: RGBA;
  readonly ancestor: boolean;
}

/**
 * Whether a layer lies under a point on a side of the frame. A line no
 * thicker than twice the frame's band across that side (a slider's track,
 * which runs to the edge and is dark where it is full) crosses the frame and
 * lies under a dot or two of it, not behind it: the value does not choose the
 * frame's colour.
 */
function under(layer: Layer, x: number, y: number, along: 'x' | 'y', line: number): boolean {
  const { box } = layer;
  if (x < box.left || x >= box.right || y < box.top || y >= box.bottom) return false;
  if (layer.ancestor) return true;
  return (along === 'x' ? box.width : box.height) > line;
}

/**
 * The layers that may lie behind the frame of `node`: those drawn before the
 * node and its own elements, in paint order, with a fill and over its box.
 * An element's borders are layers of their own, drawn over its fill: the
 * frame lies over the control's edge, often its own border (a caQtDM
 * button's dark bevel), and a frame in the border's colour would not show.
 */
function layersBehind(node: HTMLElement, frame: Element, box: DOMRect): Layer[] {
  // The node's box holds every point, as its ancestors' do.
  const chain = new Set([...ancestors(node), node]);
  const own = Array.from(node.querySelectorAll('*')).filter(
    (e) => e !== frame && !frame.contains(e)
  );
  const out: Layer[] = [];
  for (const e of [...drawnBefore(node), node, ...own]) {
    const s = getComputedStyle(e);
    const ancestor = chain.has(e);
    if (!ancestor && (s.visibility === 'hidden' || s.opacity === '0')) continue;
    const r = e.getBoundingClientRect();
    if (!ancestor && (r.right <= box.left || r.left >= box.right)) continue;
    if (!ancestor && (r.bottom <= box.top || r.top >= box.bottom)) continue;
    const fill = parseRgb(s.backgroundColor);
    if (fill && fill[3] > 0) out.push({ box: r, fill, ancestor });
    // Ancestors' borders lie outside the node's box or along it as its own do.
    out.push(...borderLayers(s, r));
  }
  return out;
}

/** The sides of an element's border that are drawn, each as a layer over its own strip. */
function borderLayers(s: CSSStyleDeclaration, r: DOMRect): Layer[] {
  const out: Layer[] = [];
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    const w = parseFloat(s.getPropertyValue(`border-${side}-width`));
    const style = s.getPropertyValue(`border-${side}-style`);
    const fill = parseRgb(s.getPropertyValue(`border-${side}-color`));
    if (!(w > 0) || style === 'none' || style === 'hidden' || !fill || fill[3] === 0) continue;
    const box =
      side === 'top'
        ? new DOMRect(r.left, r.top, r.width, w)
        : side === 'bottom'
          ? new DOMRect(r.left, r.bottom - w, r.width, w)
          : side === 'left'
            ? new DOMRect(r.left, r.top, w, r.height)
            : new DOMRect(r.right - w, r.top, w, r.height);
    out.push({ box, fill, ancestor: false });
  }
  return out;
}

/**
 * The fills under a frame: under the inner pixel of its band, at a quarter,
 * half and three quarters along each side of `node`'s box, each as the
 * layers drawn there make it, over white.
 */
function fillsUnder(node: HTMLElement, frame: HTMLElement): RGB[] {
  const box = node.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return [];
  // The screen may be scaled: one of its pixels in client pixels.
  const k = node.offsetWidth > 0 ? box.width / node.offsetWidth : 1;
  // The middle of the inner pixel of the 2 px band, the one between the frame
  // and the value (the outer one lies on the box's edge).
  const d = 1.5 * k;
  const line = 4 * k;
  const points: [number, number, 'x' | 'y'][] = [];
  for (const t of [0.25, 0.5, 0.75]) {
    const x = box.left + box.width * t;
    const y = box.top + box.height * t;
    points.push(
      [x, box.top + d, 'x'],
      [box.right - d, y, 'y'],
      [x, box.bottom - d, 'x'],
      [box.left + d, y, 'y']
    );
  }
  const layers = layersBehind(node, frame, box);
  return points.map(([x, y, along]) =>
    layers.reduce<RGB>(
      (c, layer) => (under(layer, x, y, along, line) ? over(layer.fill, c) : c),
      [255, 255, 255]
    )
  );
}

/**
 * Whether a change to `target` (its style, its class, its children) may
 * change what is drawn behind the frame of `node`: an ancestor, the node or
 * an element of its own other than the frame, or an element drawn before the
 * node over its box.
 */
function touchesBackdrop(target: Node, node: HTMLElement, frame: Element): boolean {
  if (target === frame || frame.contains(target)) return false;
  if (target.contains(node) || node.contains(target)) return true;
  if (!(target instanceof Element)) return false;
  if (!(target.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
  const r = target.getBoundingClientRect();
  const box = node.getBoundingClientRect();
  return r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom;
}

/**
 * The width of the frame's band, in px: how far into the node's box it
 * reaches. A caQtDM button fits its label inside it (ScreenRenderer).
 */
export const READ_ONLY_BAND = 2;

/** The sides of a frame that a neighbour's frame draws already. */
interface DroppedSides {
  readonly left: boolean;
  readonly top: boolean;
}

const NONE_DROPPED: DroppedSides = { left: false, top: false };

/** The style of the frame, drawn in `color` on the box's edge, without the `dropped` sides. */
export function readOnlyCue(color: string, dropped: DroppedSides = NONE_DROPPED): CSSProperties {
  // Each side on its own (no `border` shorthand), so a side dropped or
  // brought back on a later render changes that side alone.
  const line = `${READ_ONLY_BAND}px dotted ${color}`;
  return {
    position: 'absolute',
    inset: 0,
    borderTop: dropped.top ? 'none' : line,
    borderRight: line,
    borderBottom: line,
    borderLeft: dropped.left ? 'none' : line,
    boxSizing: 'border-box',
    pointerEvents: 'none',
  };
}

/**
 * The sides of the frame on `box` that a framed neighbour (`others`, their
 * boxes) draws already: the left side when a neighbour's right edge meets it
 * along all of it (half a pixel of slack at its ends), the top when a
 * neighbour's bottom edge does.
 */
export function droppedSides(box: Edges, others: readonly Edges[]): DroppedSides {
  const covers = (from: number, to: number, start: number, end: number) =>
    from <= start + 0.5 && to >= end - 0.5;
  return {
    left: others.some(
      (o) => meets(o.right, box.left) && covers(o.top, o.bottom, box.top, box.bottom)
    ),
    top: others.some(
      (o) => meets(o.bottom, box.top) && covers(o.left, o.right, box.left, box.right)
    ),
  };
}

/**
 * The frame of a read-only control, inside the node's wrapper: in
 * `valueColor` where that reaches 3:1 against what is behind it, else in
 * `textColor`, else in black or white. It is measured after every render of
 * the node, after anything behind the frame changes (the widget redraws
 * itself, a rule recolours a container's fill, the theme the page's) and a
 * fill has faded in, when the node's box changes (a hidden page shown), and
 * after a change of mode on a screen that follows the viewer's.
 */
export function ReadOnlyFrame({
  valueColor,
  textColor,
}: {
  valueColor: string;
  textColor: string;
}): React.ReactElement {
  const ref = useRef<HTMLSpanElement>(null);
  const [color, setColor] = useState(valueColor);
  const [dropped, setDropped] = useState<DroppedSides>(NONE_DROPPED);
  // The latest measure, for the observers set up once below.
  const measure = useRef<() => void>(() => {});
  // A screen in a stated mode draws in it whatever the viewer's: a flip
  // changes nothing behind its frames.
  const statedMode = useContext(ScreenModeContext);
  useLayoutEffect(() => {
    measure.current = () => {
      const frame = ref.current;
      const node = frame?.parentElement;
      if (!frame || !node) return;
      // A frame shares a side with a neighbour's frame on the same line.
      const others = Array.from(document.querySelectorAll<HTMLElement>('[data-canopy-read-only]'))
        .filter((f) => f !== frame && f.parentElement)
        .map((f) => f.parentElement!.getBoundingClientRect());
      const next = droppedSides(node.getBoundingClientRect(), others);
      setDropped((was) => (was.left === next.left && was.top === next.top ? was : next));
      const behind = fillsUnder(node, frame);
      if (behind.length === 0) return;
      // Each candidate resolved by the page, through the frame's `color`, which
      // nothing else sets: a longhand of its border would undo a `var()` in the
      // border shorthand.
      const resolve = (css: string) => {
        frame.style.color = css;
        return parseRgb(getComputedStyle(frame).color);
      };
      const candidates = [valueColor, textColor];
      const resolved = candidates.map(resolve);
      frame.style.color = '';
      const pick = pickFrameColor(resolved, behind);
      setColor(pick === 'black' ? '#000000' : pick === 'white' ? '#ffffff' : candidates[pick]!);
    };
    measure.current();
  });
  useLayoutEffect(() => {
    const node = ref.current?.parentElement;
    let frameId = 0;
    const later = () => {
      cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => measure.current());
    };
    const unsubscribe = statedMode === null ? subscribeMode(later) : () => {};
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later);
    if (node) observer?.observe(node);
    // A widget redraws itself, not through the node (its value comes, its
    // field takes its fill); a rule recolours a container's fill, a theme
    // the page's: a change to anything behind the frame but the frame.
    const redrawn =
      typeof MutationObserver === 'undefined'
        ? null
        : new MutationObserver((records) => {
            const frame = ref.current;
            if (!node || !frame) return;
            if (
              records.some(
                (r) => touchesBackdrop(r.target, node, frame) || addsFrame(r.addedNodes, frame)
              )
            )
              later();
          });
    redrawn?.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['style', 'class'],
    });
    // Carbon fades a field's fill in: measured once it has.
    node?.addEventListener('transitionend', later);
    node?.addEventListener('transitioncancel', later);
    return () => {
      cancelAnimationFrame(frameId);
      unsubscribe();
      observer?.disconnect();
      redrawn?.disconnect();
      node?.removeEventListener('transitionend', later);
      node?.removeEventListener('transitioncancel', later);
    };
  }, [statedMode]);
  return (
    <span
      ref={ref}
      data-canopy-read-only=""
      aria-hidden="true"
      style={readOnlyCue(color, dropped)}
    />
  );
}

/** Whether `added` brings another read-only frame, a neighbour that may share an edge. */
function addsFrame(added: NodeList, frame: Element): boolean {
  return Array.from(added).some(
    (n) =>
      n instanceof Element &&
      n !== frame &&
      (n.hasAttribute('data-canopy-read-only') ||
        n.querySelector('[data-canopy-read-only]') !== null)
  );
}
