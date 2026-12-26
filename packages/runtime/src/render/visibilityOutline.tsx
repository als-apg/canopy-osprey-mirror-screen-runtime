// The outline of a widget whose rule on `visible` has no answer (ND-106).

import type { CSSProperties } from 'react';
import { useOutlineGroup } from './outlineGroups.js';
import type { OutlineBox } from './outlineGroups.js';

/** The first line of the hover of a widget drawn as an outline only. */
const VISIBILITY_UNKNOWN = 'shown or hidden by a rule with no answer';

/** How wide the edge of that outline is that takes the pointer, for its hover. */
const OUTLINE_EDGE_PX = 3;

const OUTLINE_EDGES: readonly CSSProperties[] = [
  { top: 0, left: 0, width: '100%', height: OUTLINE_EDGE_PX },
  { bottom: 0, left: 0, width: '100%', height: OUTLINE_EDGE_PX },
  { top: 0, left: 0, width: OUTLINE_EDGE_PX, height: '100%' },
  { top: 0, right: 0, width: OUTLINE_EDGE_PX, height: '100%' },
];

/**
 * The no-answer outline's two tones and width: a dark dash over a light band,
 * so that one of the two stands out on any backdrop, and the outline is not
 * the single-colour dash of a lost channel's cue.
 */
const NO_ANSWER_DASH = '#000';

const NO_ANSWER_BAND = '#fff';

const NO_ANSWER_PX = 2;

/**
 * The no-answer outline's gap, and the shortest and longest dash it fits its
 * sides with (px).
 */
const NO_ANSWER_GAP_PX = 4;

const NO_ANSWER_DASH_MIN_PX = 5;

const NO_ANSWER_DASH_MAX_PX = 7;

/** `total` px shared out over `count` runs in whole pixels: they differ by a pixel at most. */
function shareOut(total: number, count: number): number[] {
  return Array.from(
    { length: count },
    (_, i) => Math.floor(((i + 1) * total) / count) - Math.floor((i * total) / count)
  );
}

/**
 * How a side of `side` px is cut: its dashes and the gaps between them, in
 * whole pixels, the first and last dash ending at the side's corners. Dashes
 * are 5 to 7 px and differ by a pixel at most; gaps are 4 px. A few lengths
 * cannot be cut that way (13, 19 to 22, 30, 31: two 7 px dashes and a 4 px
 * gap make 18, three 5 px dashes and two gaps 23); there the gaps take the
 * least change from 4 px that fits, 3 px at least, differing by a pixel at
 * most. A side too short for two dashes and a 3 px gap is one dash.
 */
function noAnswerRuns(side: number): { dashes: number[]; gaps: number[] } {
  let best: { dashes: number[]; gaps: number[]; cost: number } | null = null;
  for (let count = 2; count * NO_ANSWER_DASH_MIN_PX + 3 * (count - 1) <= side; count++) {
    for (
      let black = count * NO_ANSWER_DASH_MIN_PX;
      black <= count * NO_ANSWER_DASH_MAX_PX;
      black++
    ) {
      const gaps = shareOut(side - black, count - 1);
      if (Math.min(...gaps) < 3) break;
      const off = Math.max(...gaps.map((g) => Math.abs(g - NO_ANSWER_GAP_PX)));
      const cost = off * 100 + Math.abs(black / count - 6);
      if (best === null || cost < best.cost) best = { dashes: shareOut(black, count), gaps, cost };
    }
  }
  return best ?? { dashes: [side], gaps: [] };
}

/**
 * One side's dashes over its `length` px, along `to` (noAnswerRuns): dashes of
 * NO_ANSWER_DASH between gaps of NO_ANSWER_BAND. The first and last dash end at
 * the side's corners, so all four corners are black, and every dash end falls
 * on a pixel edge; a CSS dashed outline spreads its dashes over the side on
 * part pixels.
 */
function noAnswerDashes(to: 'right' | 'bottom', length: number): string {
  const side = Math.max(0, Math.round(length));
  const { dashes, gaps } = noAnswerRuns(side);
  const stops: string[] = [];
  let at = 0;
  for (const [i, dash] of dashes.entries()) {
    stops.push(`${NO_ANSWER_DASH} ${at}px ${at + dash}px`);
    at += dash;
    const gap = gaps[i];
    if (gap !== undefined) {
      stops.push(`${NO_ANSWER_BAND} ${at}px ${at + gap}px`);
      at += gap;
    }
  }
  return `linear-gradient(to ${to}, ${stops.join(', ')})`;
}

/** The outline's four edges in a cue of `width` x `height`: top, bottom, left, right. */
function noAnswerEdges(width: number, height: number): CSSProperties[] {
  const across = noAnswerDashes('right', width);
  const down = noAnswerDashes('bottom', height);
  return [
    { top: 0, left: 0, width: '100%', height: NO_ANSWER_PX, backgroundImage: across },
    { bottom: 0, left: 0, width: '100%', height: NO_ANSWER_PX, backgroundImage: across },
    { top: 0, left: 0, width: NO_ANSWER_PX, height: '100%', backgroundImage: down },
    { top: 0, right: 0, width: NO_ANSWER_PX, height: '100%', backgroundImage: down },
  ];
}

/**
 * How far the no-answer outline stands inside its box (px): a neighbour drawn
 * on the box edge keeps a clear pixel, and two adjacent outlines are told
 * apart. A box too small for it keeps the outline on its edge.
 */
const NO_ANSWER_INSET = 2;

/** The outline's inset in a box of `width` x `height`: up to NO_ANSWER_INSET, 4 px clear inside. */
function noAnswerInset(width: number, height: number): number {
  return Math.max(0, Math.min(NO_ANSWER_INSET, Math.floor((Math.min(width, height) - 8) / 2)));
}

/**
 * A widget whose rule on `visible` has no answer: its box with a two-tone
 * dashed outline and nothing of its content, no text, no control, no child,
 * so nothing in it is drawn over another widget and nothing in it can be
 * reached by the keyboard or the pointer. The box takes no pointer, so what
 * lies under it stays operable; its edge does, for the hover, which says why.
 * Siblings on nearly the same box draw one outline, around all of their boxes
 * (outlineGroups.ts); each keeps its box and edge, and the hover on its edge
 * names every member and its reason. caQtDM keeps the
 * widget drawn instead, a not-connected caLabel recoloured white
 * (caqtdm_lib.cpp:5520-5543, 209-211; calabel.cpp:114-117): ND-106.
 */
export function VisibilityUnknownOutline({
  attrs,
  style,
  reason,
  scope,
  group,
  box,
}: {
  attrs: Record<string, string>;
  style: CSSProperties;
  reason: string;
  /** The screen instance, and the parent whose children are grouped. */
  scope: object;
  group: string;
  /** The node's box, in its parent's coordinates. */
  box: OutlineBox;
}) {
  const id = attrs['data-node-id'] ?? '';
  const drawn = useOutlineGroup(scope, group, id, box, reason);
  const draws = drawn.drawer === id;
  const inset = noAnswerInset(drawn.box.width, drawn.box.height);
  // The wrapper keeps the member's own hover;
  // the edges of a merged outline's members name every member and its reason.
  const groupTitle =
    drawn.members.length > 1
      ? [VISIBILITY_UNKNOWN, ...drawn.members.map((m) => `${m.id}: ${m.reason}`)].join('\n')
      : undefined;
  return (
    <div
      {...attrs}
      data-canopy-visible-unanswered=""
      data-canopy-outline-drawn-by={draws ? undefined : drawn.drawer}
      title={`${VISIBILITY_UNKNOWN}\n${reason}`}
      style={{ ...style, pointerEvents: 'none' }}
    >
      {OUTLINE_EDGES.map((edge, index) => (
        <span
          key={index}
          aria-hidden
          data-canopy-outline-edge=""
          title={groupTitle}
          style={{ position: 'absolute', pointerEvents: 'auto', ...edge }}
        />
      ))}
      {draws && (
        <span
          aria-hidden
          data-canopy-link-cue=""
          style={{
            position: 'absolute',
            left: drawn.box.x - box.x + inset,
            top: drawn.box.y - box.y + inset,
            width: drawn.box.width - 2 * inset,
            height: drawn.box.height - 2 * inset,
            pointerEvents: 'none',
          }}
        >
          {noAnswerEdges(drawn.box.width - 2 * inset, drawn.box.height - 2 * inset).map(
            (edge, index) => (
              <span
                key={index}
                data-canopy-outline-dash=""
                style={{ position: 'absolute', ...edge }}
              />
            )
          )}
        </span>
      )}
    </div>
  );
}
