// Where a hover label and a field's message are drawn: the anchors a node's
// label hangs on, and the settling of the drawn label on the rendered layout,
// so that it shows whole. hover.tsx draws the labels.

import type { CSSProperties } from 'react';

/** Gap between the hover label and the node's edges, authored px. */
const LABEL_INSET = 6;

/**
 * Where a hover label is anchored: `at` is a point in the node's own frame,
 * `align` the transform that hangs the label on it. An outside placement
 * names the side it takes when its own would cut the label off.
 */
export interface LabelAnchor {
  readonly at: Pick<CSSProperties, 'left' | 'top'>;
  readonly align: string;
}

const far = `calc(100% - ${LABEL_INSET}px)`;
const beyond = `calc(100% + ${LABEL_INSET}px)`;

/** Inside the node: a corner of its box, a gap in, or its centre. */
export const PLACEMENTS = {
  'bottom-left': { at: { left: LABEL_INSET, top: far }, align: 'translate(0, -100%)' },
  'bottom-right': { at: { left: far, top: far }, align: 'translate(-100%, -100%)' },
  'top-left': { at: { left: LABEL_INSET, top: LABEL_INSET }, align: '' },
  'top-right': { at: { left: far, top: LABEL_INSET }, align: 'translate(-100%, 0)' },
  center: { at: { left: '50%', top: '50%' }, align: 'translate(-50%, -50%)' },
} as const satisfies Record<string, LabelAnchor>;

/** Outside the node: against one edge of its box, a gap away and centred along it. */
export const OUTSIDE_PLACEMENTS = {
  above: {
    at: { left: '50%', top: -LABEL_INSET },
    align: 'translate(-50%, -100%)',
    axis: 'y',
    opposite: 'below',
  },
  below: {
    at: { left: '50%', top: beyond },
    align: 'translate(-50%, 0)',
    axis: 'y',
    opposite: 'above',
  },
  'left-of': {
    at: { left: -LABEL_INSET, top: '50%' },
    align: 'translate(-100%, -50%)',
    axis: 'x',
    opposite: 'right-of',
  },
  'right-of': {
    at: { left: beyond, top: '50%' },
    align: 'translate(0, -50%)',
    axis: 'x',
    opposite: 'left-of',
  },
} as const satisfies Record<string, LabelAnchor & { axis: 'x' | 'y'; opposite: string }>;

type InsidePlacement = keyof typeof PLACEMENTS;
export type OutsidePlacement = keyof typeof OUTSIDE_PLACEMENTS;
export type HoverLabelPlacement = InsidePlacement | OutsidePlacement;

export const isOutside = (placement: HoverLabelPlacement): placement is OutsidePlacement =>
  Object.hasOwn(OUTSIDE_PLACEMENTS, placement);

/** The `hoverLabelPlacement` of `props`; bottom-left when absent or unknown. */
export function hoverLabelPlacement(props: Readonly<Record<string, unknown>>): HoverLabelPlacement {
  const placement = props.hoverLabelPlacement;
  return typeof placement === 'string' &&
    (Object.hasOwn(PLACEMENTS, placement) || Object.hasOwn(OUTSIDE_PLACEMENTS, placement))
    ? (placement as HoverLabelPlacement)
    : 'bottom-left';
}

/**
 * The widest a hover label is drawn, authored px: past it the text wraps.
 * About Carbon's tooltip width (18rem at 14 px), at the label's 16 px.
 */
export const LABEL_MAX_WIDTH = 320;

/** Room kept between a hover label and the edge of what shows, authored px. */
const LABEL_EDGE_GAP = 4;

/** How much the transforms of `element` and of everything around it scale its content. */
function renderedScale(element: Element): number {
  if (typeof DOMMatrixReadOnly === 'undefined') return 1;
  let matrix = new DOMMatrixReadOnly();
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    const transform = getComputedStyle(at).transform;
    if (!transform || transform === 'none') continue;
    matrix = new DOMMatrixReadOnly(transform).multiply(matrix);
  }
  return Math.hypot(matrix.a, matrix.b) || 1;
}

/** How far a span from `low` to `high` moves to lie between `min` and `max`. */
function shiftInto(low: number, high: number, min: number, max: number): number {
  if (high - low > max - min || low < min) return min - low;
  return high > max ? max - high : 0;
}

interface Region {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** `region` cut to the box `[left, top, right, bottom]` along the axes asked. */
function cutTo(region: Region, box: Region, x = true, y = true): void {
  if (x) {
    region.left = Math.max(region.left, box.left);
    region.right = Math.min(region.right, box.right);
  }
  if (y) {
    region.top = Math.max(region.top, box.top);
    region.bottom = Math.min(region.bottom, box.bottom);
  }
}

/** `region` cut to every box around `inner`, up to `outer` (not itself), that clips its content. */
function cutToClips(region: Region, inner: Element, outer: Element | null = null): void {
  for (let at = inner.parentElement; at !== null && at !== outer; at = at.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(at);
    const clipsX = overflowX !== '' && overflowX !== 'visible';
    const clipsY = overflowY !== '' && overflowY !== 'visible';
    if (clipsX || clipsY) cutTo(region, at.getBoundingClientRect(), clipsX, clipsY);
  }
}

/**
 * The part of the display a label can show in at all: the label layer, cut
 * to the viewport and to every box around the layer that clips its content.
 */
function visibleArea(layer: HTMLElement): Region {
  const { left, top, right, bottom } = layer.getBoundingClientRect();
  const area = { left, top, right, bottom };
  cutTo(area, { left: 0, top: 0, right: innerWidth, bottom: innerHeight });
  cutToClips(area, layer);
  return area;
}

/** The outermost screen holding `mark`, or null. */
function outermostScreen(mark: Element): Element | null {
  let outer = mark.closest('.canopy-screen');
  for (let up = outer?.parentElement?.closest('.canopy-screen'); up; ) {
    outer = up;
    up = up.parentElement?.closest('.canopy-screen');
  }
  return outer;
}

/**
 * `region` cut to every box around the outermost screen holding `mark` that
 * clips its content: to what shows of that screen at all. A host that
 * scrolls the screen in a box under its own bar keeps a label below the bar.
 */
function cutToHost(region: Region, mark: HTMLElement): void {
  const outer = outermostScreen(mark);
  if (outer !== null) cutToClips(region, outer);
}

/**
 * The part of its screen a label of the node around `mark` shows in when it
 * fits there: the screen, cut to every container between the two that clips
 * its content (an embedded screen, a scrolling group). Null when the node is
 * in no screen.
 */
function screenRegion(mark: HTMLElement): Region | null {
  const screen = mark.closest('.canopy-screen');
  if (screen === null) return null;
  const { left, top, right, bottom } = screen.getBoundingClientRect();
  const region = { left, top, right, bottom };
  cutToClips(region, mark, screen);
  return region;
}

/**
 * Draws the label of the node around `mark` in the screen's label layer: on
 * the point `mark` holds, at the node's scale, wrapped to at most
 * {@link LABEL_MAX_WIDTH} (less where the visible area is narrower), and
 * moved back inside a region where an edge would cut it off. The region is
 * what shows of the node's screen where the label fits in it, else the
 * visible area around the screen, below the host's bar: both are cut to what
 * shows of the outermost screen. An outside placement first takes the
 * opposite side where its own would cut the label off and the opposite one
 * would not. Positions stay as they are where the layout cannot be measured.
 */
export function settleLabel(
  layer: HTMLElement,
  mark: HTMLElement,
  chip: HTMLElement,
  anchor: LabelAnchor,
  placement: OutsidePlacement | null
): void {
  const at = placeLabel(layer, mark, chip, anchor);
  if (at === null) return;
  const { put, region, shift } = at;
  if (placement !== null) {
    const { axis, opposite } = OUTSIDE_PLACEMENTS[placement];
    const isCut = () => {
      const box = chip.getBoundingClientRect();
      return axis === 'y'
        ? box.top < region.top || box.bottom > region.bottom
        : box.left < region.left || box.right > region.right;
    };
    if (isCut()) {
      put(OUTSIDE_PLACEMENTS[opposite]);
      if (isCut()) put(anchor);
    }
  }
  shift();
}

/** A label's placement on the rendered layout (see {@link placeLabel}). */
interface LabelPlacing {
  /** Hangs the label on `anchor`, unshifted. */
  put(anchor: LabelAnchor): void;
  /** Where the label shows: its screen where it fits there, else the visible area. */
  region: Region;
  /** Moves the label back inside `region`, as far as it takes. */
  shift(): void;
  /** Moves the label by (`dx`, `dy`) client px. */
  move(dx: number, dy: number): void;
  /** Client px per authored px at the node: its scale times the screen's zoom. */
  drawn: number;
}

/**
 * Hangs the label of the node around `mark` on `anchor`, at the node's scale
 * and wrapped to the room the visible area leaves (see {@link settleLabel}),
 * and says where it may show. Null where the layout cannot be measured: the
 * label stays on `anchor`.
 */
function placeLabel(
  layer: HTMLElement,
  mark: HTMLElement,
  chip: HTMLElement,
  anchor: LabelAnchor
): LabelPlacing | null {
  const frame = layer.getBoundingClientRect();
  // The layer is as large as the screen, so the two give the screen's zoom.
  const zoom = layer.offsetWidth > 0 && frame.width > 0 ? frame.width / layer.offsetWidth : 1;
  const scale = renderedScale(mark) / renderedScale(layer);
  const sized = Math.abs(scale - 1) > 1e-3 ? `scale(${scale}) ` : '';
  const put = ({ at, align }: LabelAnchor) => {
    Object.assign(mark.style, {
      left: typeof at.left === 'number' ? `${at.left}px` : at.left,
      top: typeof at.top === 'number' ? `${at.top}px` : at.top,
    });
    const point = mark.getBoundingClientRect();
    chip.style.left = `${(point.left - frame.left) / zoom}px`;
    chip.style.top = `${(point.top - frame.top) / zoom}px`;
    chip.style.transform = `${sized}${align}`.trim();
  };
  const area = visibleArea(layer);
  cutToHost(area, mark);
  const gap = LABEL_EDGE_GAP * zoom;
  const drawn = scale * zoom;
  const room = (area.right - area.left - 2 * gap) / drawn;
  chip.style.maxWidth = `${Math.max(0, Math.min(LABEL_MAX_WIDTH, room))}px`;
  put(anchor);
  const own = screenRegion(mark);
  if (own === null || area.right <= area.left) return null;
  cutTo(own, area);
  const fits = (r: Region) => {
    const box = chip.getBoundingClientRect();
    return box.width <= r.right - r.left - 2 * gap && box.height <= r.bottom - r.top - 2 * gap;
  };
  const region = fits(own) ? own : area;
  const move = (dx: number, dy: number) => {
    if (dx === 0 && dy === 0) return;
    chip.style.left = `${parseFloat(chip.style.left) + dx / zoom}px`;
    chip.style.top = `${parseFloat(chip.style.top) + dy / zoom}px`;
  };
  const shift = () => {
    const box = chip.getBoundingClientRect();
    const dx = shiftInto(box.left, box.right, region.left + gap, region.right - gap);
    const dy = shiftInto(box.top, box.bottom, region.top + gap, region.bottom - gap);
    move(dx, dy);
  };
  return { put, region, shift, move, drawn };
}

/** What a field message keeps clear of, first of all: a control a click or a key acts on. */
const CONTROL =
  'button, input, select, textarea, a[href], [role="button"], [role="checkbox"], ' +
  '[role="combobox"], [role="link"], [role="radio"], [role="slider"], ' +
  '[role="spinbutton"], [role="switch"], [role="tab"]';

/** How much a control covered counts against a spot, beside any other node. */
const CONTROL_WEIGHT = 1000;

/** The area two boxes share. */
function overlap(a: Region, b: Region): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * The boxes a field message should not cover, around the node of `mark`: the
 * node itself, and every other node of the outermost screen that holds no
 * other node, is drawn, and is no backdrop of the field (does not hold its
 * box). A node that is or holds a control weighs {@link CONTROL_WEIGHT}.
 */
function fieldSurroundings(
  mark: HTMLElement
): { field: Region; others: [Region, number][] } | null {
  const field = mark.parentElement?.closest('[data-node-id]');
  const screen = outermostScreen(mark);
  if (field == null || screen === null) return null;
  const own = field.getBoundingClientRect();
  const others: [Region, number][] = [];
  for (const node of screen.querySelectorAll('[data-node-id]')) {
    if (node === field || field.contains(node) || node.contains(field)) continue;
    if (node.querySelector('[data-node-id]') !== null) continue;
    const box = node.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) continue;
    if (overlap(box, own) >= own.width * own.height) continue;
    const control = node.matches(CONTROL) || node.querySelector(CONTROL) !== null;
    others.push([box, control ? CONTROL_WEIGHT : 1]);
  }
  return { field: own, others };
}

/**
 * How far from the field a field message is looked for, in label heights
 * beyond its own size: near enough to read as the field's.
 */
const FIELD_MESSAGE_REACH = 3;

/**
 * Draws a field's message as {@link settleLabel} draws a label, in free space
 * near the field. The label is measured once; then, of the places on a grid
 * around the field that lie whole inside the region the label shows in and
 * keep clear of the field, it takes the one that covers the least: a control
 * covered weighs {@link CONTROL_WEIGHT} (see {@link fieldSurroundings}), any
 * other node 1, and each pixel away from the field the label's width. A tie
 * goes to the place found first: below the field, then above, then beside.
 * Where no place qualifies, it hangs below the field, moved inside.
 */
export function settleFieldMessage(layer: HTMLElement, mark: HTMLElement, chip: HTMLElement): void {
  const below = OUTSIDE_PLACEMENTS.below;
  const at = placeLabel(layer, mark, chip, below);
  const around = at === null ? null : fieldSurroundings(mark);
  if (at === null || around === null) return;
  const { region } = at;
  const start = chip.getBoundingClientRect();
  const { width: w, height: h } = start;
  const f = around.field;
  const inset = LABEL_INSET * at.drawn;
  const reach = FIELD_MESSAGE_REACH * h;
  const step = Math.max(2, h / 4);
  /** What the label covers with its top-left corner at (`x`, `y`). */
  const cost = (x: number, y: number): number | null => {
    const box = { left: x, top: y, right: x + w, bottom: y + h };
    if (box.left < region.left || box.right > region.right) return null;
    if (box.top < region.top || box.bottom > region.bottom) return null;
    const clear = {
      left: f.left - inset,
      top: f.top - inset,
      right: f.right + inset,
      bottom: f.bottom + inset,
    };
    if (overlap(box, clear) > 0) return null;
    let covered = 0;
    for (const [other, weight] of around.others) covered += overlap(box, other) * weight;
    const dx = Math.max(0, f.left - box.right, box.left - f.right);
    const dy = Math.max(0, f.top - box.bottom, box.top - f.bottom);
    return covered + Math.hypot(dx, dy) * w;
  };
  // Below first, then above, then the rows beside the field; centred first.
  const centreX = (f.left + f.right) / 2 - w / 2;
  const centreY = (f.top + f.bottom) / 2 - h / 2;
  const xs: number[] = [];
  for (let d = 0; d <= w + (f.right - f.left) / 2 + reach; d += step)
    xs.push(centreX - d, centreX + d);
  const ys: number[] = [];
  for (let d = 0; d <= h + (f.bottom - f.top) / 2 + reach; d += step)
    ys.push(centreY + d, centreY - d);
  const rows = [
    ...ys.filter((y) => y >= f.bottom + inset - 0.5),
    ...ys.filter((y) => y + h <= f.top - inset + 0.5),
    ...ys.filter((y) => y < f.bottom + inset - 0.5 && y + h > f.top - inset + 0.5),
  ];
  let best: { x: number; y: number; cost: number } | null = null;
  for (const y of rows) {
    for (const x of xs) {
      const c = cost(x, y);
      if (c !== null && (best === null || c < best.cost)) best = { x, y, cost: c };
    }
  }
  if (best === null) {
    at.shift();
    return;
  }
  at.move(best.x - start.left, best.y - start.top);
}
