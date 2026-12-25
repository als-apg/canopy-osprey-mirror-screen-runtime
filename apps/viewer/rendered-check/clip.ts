/**
 * Scroll areas in the rendered check: which nodes an area cuts, and which
 * areas need a scrolled view so that every node in them is pictured.
 */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Below a pixel, an edge past an area is rounding, not a cut. */
const SLACK = 0.5;

/**
 * How the scroll areas holding a node (`clips`: their visible boxes, page
 * coordinates) cut its `box`: `full` when no pixel of it shows (it is not
 * drawn), `part` when some of it shows, null when all of it shows. `visible`
 * is the box within every area, null when nothing shows.
 */
export function clipOf(
  box: Box,
  clips: readonly Box[]
): { clipped: 'full' | 'part' | null; visible: Box | null } {
  let left = box.x;
  let top = box.y;
  let right = box.x + box.width;
  let bottom = box.y + box.height;
  for (const c of clips) {
    left = Math.max(left, c.x);
    top = Math.max(top, c.y);
    right = Math.min(right, c.x + c.width);
    bottom = Math.min(bottom, c.y + c.height);
  }
  if (right - left <= SLACK || bottom - top <= SLACK) return { clipped: 'full', visible: null };
  const whole =
    left - box.x <= SLACK &&
    top - box.y <= SLACK &&
    box.x + box.width - right <= SLACK &&
    box.y + box.height - bottom <= SLACK;
  if (whole) return { clipped: null, visible: box };
  return {
    clipped: 'part',
    visible: { x: left, y: top, width: right - left, height: bottom - top },
  };
}

interface IrNode {
  id?: string;
  type?: string;
  geometry?: Partial<Box>;
  children?: IrNode[];
}

/** The tab pages to a node: [tabs node id, page index] from the outermost. */
type TabSteps = [string, number][];

/**
 * Every scroll area of a screen whose content reaches past the area's own
 * box (IR geometry, page coordinates), with the tab pages that hold it. An
 * operator sees that content only after scrolling the area.
 */
export function scrollViews(root: IrNode): { area: string; path: TabSteps }[] {
  const out: { area: string; path: TabSteps }[] = [];
  const reach = (n: IrNode, edge: { right: number; bottom: number }): void => {
    const g = n.geometry;
    if (g?.width && g.height) {
      edge.right = Math.max(edge.right, (g.x ?? 0) + g.width);
      edge.bottom = Math.max(edge.bottom, (g.y ?? 0) + g.height);
    }
    for (const c of n.children ?? []) reach(c, edge);
  };
  const walk = (n: IrNode, path: TabSteps): void => {
    const g = n.geometry;
    if (n.type === 'scroll-area' && n.id && g?.width && g.height) {
      const edge = { right: -Infinity, bottom: -Infinity };
      for (const c of n.children ?? []) reach(c, edge);
      if (edge.right > (g.x ?? 0) + g.width + SLACK || edge.bottom > (g.y ?? 0) + g.height + SLACK)
        out.push({ area: n.id, path });
    }
    (n.children ?? []).forEach((c, i) =>
      walk(c, n.type === 'tabs' && n.id ? [...path, [n.id, i]] : path)
    );
  };
  walk(root, []);
  return out;
}
