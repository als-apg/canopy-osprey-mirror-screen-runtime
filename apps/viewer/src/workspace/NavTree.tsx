// A small WAI-ARIA tree (https://www.w3.org/WAI/ARIA/apg/patterns/treeview/)
// for the workspace's sidebar. Presentational: the nodes, which branches are
// expanded and which node is selected come in as props; what a node does when
// activated or right-clicked goes out through callbacks.
//
//   window      the tree is one flat list of its visible rows, and only the
//               rows in or near the viewport of the element that scrolls it
//               are in the DOM (treeWindow.ts): gaps stand in for the rest,
//               so the list keeps its height. Every treeitem therefore states
//               its own aria-level, aria-setsize and aria-posinset. The row
//               in the tab order, a row being dragged and a row being edited
//               stay in the DOM wherever the list is scrolled, so focus, a
//               drag and a field survive scrolling away from them.
//   rows        one row per visible node, indented by depth, with a guide line
//               per ancestor level. The depth is the `--nav-tree-depth`
//               property of the treeitem; NavTree.css turns it into the
//               row's indent, so a sheet of the tree's user can set indents
//               of its own per aria-level. A branch shows a chevron that rotates when
//               it opens. A plain folder (no `onActivate`) toggles from its
//               whole row; a branch that is also an action (the data browser,
//               which lists saved views) runs the action from its row and
//               toggles from its chevron.
//   focus       roving tabindex: one row is in the tab order (the focused one,
//               else the selected one, else the first). Up/Down move through
//               visible rows, Right opens a branch or enters it, Left closes it
//               or goes to the parent, Home/End jump, Enter and Space activate
//               (a plain folder toggles), Shift+F10 / the context-menu key
//               open the row's menu.
//   labels      text only; every treeitem is named by its own label, never
//               its children.
//   shape       each row is a host-contract `.canopy-row` (text-md at the
//               control-h-xs height) with its icon and label as the recipe's
//               `__icon` and `__label`; NavTree.css adds only what is the
//               tree's own (indent, guides, chevron, colours, selection).
//   action      a node may carry one trailing button (the Tools entries'
//               '+'); it is a pointer shortcut, out of the tab order, so its
//               action must also be on the node's menu.
//   drag        a node with `onDragStart` is an HTML5 drag source from its
//               row (not the whole item, so a branch's ghost is its own row):
//               the callback writes the transfer, the row dims until dragend.
//               A pointer gesture only; keyboard and click are unchanged.
//   disabled    a disabled node never activates, but still opens its menu
//               when it has one (a saved view of a tool not served here keeps
//               its Delete).
//   modifiers   activation passes `newTab`, the browser's new-tab gesture:
//               Shift, or ⌘ on macOS / Ctrl elsewhere (openModifier), held on
//               a click or on Enter, or a middle-click (auxclick, button 1;
//               its mousedown is cancelled so the browser does not autoscroll).
//               A Ctrl-click on macOS is the context-menu click: it opens the
//               row menu and never activates.
//   marker      an icon-only, decorative glyph after the label (the Browse
//               tree's pinned star); `hoverAction` is a trailing button shown
//               on row hover or item focus only (unless `persistent`), for rows
//               without an `action` (the Browse tree's Pin star). Both are
//               pointer affordances; what they do is also on the node's menu.
//   rowClass    `rowClassName` lands on the row itself (the Browse tree's
//               top-level branch rows carry `.canopy-section-heading`).
//   editor      a node with `editor` shows it in place of its label (the
//               inline rename field): the row neither activates, opens its
//               menu nor drags from inside it, and the field owns its keys.
//   remove      `removeAction` is a second trailing hover button after
//               `hoverAction` (the × of a collection member).
//   move        a node with `onMove` moves with Alt+Up / Alt+Down; focus stays
//               on the moved row once the tree re-renders it elsewhere.
//   drop        `dropZone` makes the row a drop target for the drags it
//               `accepts` (checked from the dataTransfer's types on dragover);
//               the row is outlined while one is over it. A zone with `edge`
//               instead draws a line on the row's top or bottom edge, the
//               side `edge` names for the pointer's half of the row, and
//               refuses the drag where `edge` gives null; its `onDrop` gets
//               that side. `onDragEnd` runs when a drag from the row ends,
//               dropped or not.
//   breadcrumb  folded folder names (treeCompaction.ts) render muted before
//               the label, joined by ›, and are part of the row's name.
//   count       a number after the label (RECENT's size); it is the row's
//               description (aria-describedby), not part of its name.
//   context     muted text after the label, inside its box (where a Recent
//               screen is): part of the row's name, and cut short before
//               the label is.
//   chip        a node with `chip` is drawn as a small box showing that short
//               text (a sector's number), CHIPS_PER_LINE to a line with the
//               chip siblings next to it, in place of a row; its `label`
//               stays its name and its tooltip. It is a treeitem like any
//               row: the keys, the selection and the menu work the same. The
//               window counts the lines the rows take, so a run of chips takes
//               the room of its lines, not of its rows. Where the grid starts
//               and ends, its gap and the space after its last line are the
//               properties --nav-tree-chip-start, -end, -gap and -after
//               (NavTree.css has the defaults).
//   badge       a short text after the label (a draft's state chip), and
//   detail      a second, muted line under the label. Both describe the row
//               and are not part of its name. A row with a detail is two rows
//               tall (treeWindow.ts counts it as two).
//   link        a link at the row's end, before the hover action: it opens
//               in a new browser tab cut off from this page. Like the row's
//               buttons it is out of the tab order; the row's menu offers
//               the same.

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  CSSProperties,
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  ReactNode,
} from 'react';
import { ChevronRight } from '@carbon/icons-react';
import { isMac, openModifier } from '../screenActions/shortcuts.js';
import { BREADCRUMB_SEPARATOR } from './treeCompaction.js';
import { renderPlan, rowWindow, rowsOfUnits, visibleRows } from './treeWindow.js';
import type { RowWindow, TreeRow } from './treeWindow.js';
import './NavTree.css';

export interface NavNode {
  /** Unique within the tree; also the expansion key. */
  id: string;
  label: string;
  /** Rendered before the label (16 px). */
  icon?: ReactNode;
  /** Children make the node a branch. */
  children?: readonly NavNode[];
  disabled?: boolean;
  /** Tooltip. */
  title?: string;
  /** Extra class on the treeitem. */
  className?: string;
  /** Extra attributes on the treeitem (data-* hooks). */
  data?: Readonly<Record<`data-${string}`, string>>;
  /** Extra class on the row element (the `.canopy-row`). */
  rowClassName?: string;
  /**
   * What activating the node does. Absent on a branch: the row toggles it.
   * Absent on a leaf: the leaf does nothing (a disabled one, say).
   */
  onActivate?: (modifiers: NavActivation) => void;
  /**
   * The row was pressed (primary or middle button), before the click that
   * activates it: the earliest sign of what is about to open.
   */
  onIntent?: () => void;
  /** Right-click or the keyboard menu key, at a viewport position. */
  onMenu?: (x: number, y: number) => void;
  /** A trailing button in the row. */
  action?: NavNodeAction;
  /** An icon-only decorative marker after the label (16 px). */
  marker?: ReactNode;
  /** Folded folder names shown muted before the label (`a › b › label`), outermost first. */
  breadcrumb?: readonly string[];
  /** A count shown after the label (a section heading's size); it describes the row. */
  count?: number;
  /** Muted text after the label, cut short first (where the row's screen is). */
  context?: string;
  /** A short text after the label (a state chip); it describes the row. */
  badge?: NavNodeBadge;
  /** A second, muted line under the label; it describes the row, which is two rows tall. */
  detail?: string;
  /** A link at the row's end, opened in a new browser tab. */
  link?: NavNodeLink;
  /** A trailing button shown on row hover or item focus (always when `persistent`). */
  hoverAction?: NavNodeAction & { persistent?: boolean };
  /** Makes the row a drag source: `dragstart` with the transfer to write. */
  onDragStart?: (dataTransfer: DataTransfer | null) => void;
  /** A drag from the row ended (dropped or cancelled). */
  onDragEnd?: () => void;
  /** Shown in place of the label (an inline field). */
  editor?: ReactNode;
  /** A second trailing hover button, after `hoverAction`. */
  removeAction?: NavNodeAction;
  /** Alt+Up (-1) / Alt+Down (+1) on the focused row. */
  onMove?: (delta: -1 | 1) => void;
  /** Makes the row a drop target for the drags it accepts. */
  dropZone?: NavDropZone;
  /** Draws the node as a chip showing this short text (see the header); `label` names it. */
  chip?: string;
}

export interface NavDropZone {
  /** Whether a drag carrying this transfer may drop here (types only, on dragover). */
  accepts: (dataTransfer: DataTransfer | null) => boolean;
  /**
   * Where a drop lands for the pointer over the row's lower half or not: a
   * line on that edge, or null for no drop. Without it the row is outlined.
   */
  edge?: (dataTransfer: DataTransfer | null, lowerHalf: boolean) => NavDropEdge | null;
  onDrop: (dataTransfer: DataTransfer | null, edge?: NavDropEdge) => void;
}

/** The edge of a row a drop line is drawn on. */
export type NavDropEdge = 'before' | 'after';

/** The line a zone with `edge` draws, by edge. */
const DROP_LINE: Record<NavDropEdge, CSSProperties> = {
  before: { boxShadow: 'inset 0 2px 0 var(--canopy-accent, currentColor)' },
  after: { boxShadow: 'inset 0 -2px 0 var(--canopy-accent, currentColor)' },
};

/** Whether a drag event's pointer is over the lower half of `row`. */
function inLowerHalf(event: ReactDragEvent, row: Element): boolean {
  const rect = row.getBoundingClientRect();
  return event.clientY > rect.top + rect.height / 2;
}

/** What was held when a node was activated. */
export interface NavActivation {
  /** Shift, the platform's open modifier, or a middle-click: open in a new tab. */
  newTab: boolean;
}

/** Whether a click or key event asks for a new tab (Shift or the open modifier). */
function wantsNewTab(event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): boolean {
  return event.shiftKey || openModifier(event, isMac);
}

export interface NavNodeAction {
  /** Accessible name. */
  label: string;
  /** Tooltip (say why, when disabled). */
  title?: string;
  /** The glyph (16 px). */
  icon: ReactNode;
  disabled?: boolean;
  onClick: () => void;
}

/** A link at the row's end, before its hover action. */
export interface NavNodeLink {
  /** Accessible name. */
  label: string;
  /** Tooltip. */
  title?: string;
  /** The glyph (16 px). */
  icon: ReactNode;
  /** An http(s) URL, opened in a new browser tab cut off from this page. */
  href: string;
  /** Extra class on the link. */
  className?: string;
  /** Extra attributes on the link (data-* hooks). */
  data?: Readonly<Record<`data-${string}`, string>>;
}

export interface NavNodeBadge {
  text: string;
  /** Extra class on the badge. */
  className?: string;
}

/** Folded folder names: muted, before the label. */
const BREADCRUMB_STYLE = { color: 'var(--cds-text-secondary, inherit)' } as const;

/** A row's context: muted, after the label, in its box. */
const CONTEXT_STYLE = {
  color: 'var(--canopy-text-muted, var(--cds-text-secondary, inherit))',
  fontWeight: 'normal',
} as const;

/** A heading's count: muted, after the label. */
const COUNT_STYLE = {
  flex: 'none',
  paddingInlineStart: '0.25rem',
  color: 'var(--cds-text-secondary, inherit)',
  fontWeight: 'normal',
} as const;

const ACTION_STYLE = {
  marginLeft: 'auto',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flex: 'none',
  width: '1.25rem',
  height: '1.25rem',
  padding: 0,
  border: 0,
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
} as const;

export interface NavTreeProps {
  /** Accessible name of the tree. */
  label: string;
  nodes: readonly NavNode[];
  /** Ids of the expanded branches. */
  expanded: ReadonlySet<string>;
  onExpandedChange: (id: string, expanded: boolean) => void;
  /** The selected node's id (aria-selected), if any. */
  selectedId?: string | null;
  /** DOM id prefix for the rows (`<prefix><node id>`). */
  idPrefix: string;
}

type Row = TreeRow<NavNode>;

/** A row's height before one is measured, px (the host's `control-h-xs`). */
export const DEFAULT_ROW_PX = 24;

/** The viewport assumed while none can be measured (a hidden panel), px. */
export const UNMEASURED_VIEWPORT_PX = 1200;

/** The nearest ancestor that scrolls `el` vertically; null when the page does. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  const view = el.ownerDocument.defaultView;
  for (let node = el.parentElement; node !== null; node = node.parentElement) {
    const overflow = view?.getComputedStyle(node).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return node;
  }
  return null;
}

function sameWindow(a: RowWindow, b: RowWindow): boolean {
  return a.start === b.start && a.end === b.end;
}

const INDENT_REM = 1;

const NO_SPANS: ReadonlyMap<string, number> = new Map();

/** How far a drawn row's units may be from its nominal ones before they count. */
const SPAN_TOLERANCE = 0.05;

/** How many chips share a line. */
export const CHIPS_PER_LINE = 6;

/**
 * The line each row starts on, in units of one row's height, and at
 * `rows.length` the number of lines: a row takes a line of its own, a row
 * with a detail two, and a chip shares one with up to CHIPS_PER_LINE - 1 chips
 * of the same parent right before it. A row in `spans` takes the units given
 * there instead: its height as last drawn (a section heading a host draws
 * taller than a row), so a gap that stands in for it keeps that height.
 */
export function lineStarts(
  rows: readonly TreeRow<NavNode>[],
  spans: ReadonlyMap<string, number> = NO_SPANS
): number[] {
  const lines: number[] = [];
  let next = 0;
  let run = 0;
  rows.forEach((row, index) => {
    const prev = rows[index - 1];
    const inRun =
      row.node.chip !== undefined &&
      prev?.node.chip !== undefined &&
      prev.parent === row.parent &&
      run % CHIPS_PER_LINE !== 0;
    run = row.node.chip !== undefined ? (inRun ? run + 1 : 1) : 0;
    const start = inRun ? lines[index - 1]! : next;
    if (!inRun) next = start + (spans.get(row.node.id) ?? (row.node.detail !== undefined ? 2 : 1));
    lines.push(start);
  });
  lines.push(next);
  return lines;
}

export function NavTree({
  label,
  nodes,
  expanded,
  onExpandedChange,
  selectedId = null,
  idPrefix,
}: NavTreeProps) {
  const rows = useMemo(() => visibleRows(nodes, expanded), [nodes, expanded]);
  // Where each row is, and the rows that show a field in place of their label.
  const { indexById, editing: editingRows } = useMemo(() => {
    const indexById = new Map<string, number>();
    const editing: number[] = [];
    rows.forEach((row, index) => {
      indexById.set(row.node.id, index);
      if (row.node.editor !== undefined) editing.push(index);
    });
    return { indexById, editing };
  }, [rows]);
  const count = rows.length;
  /**
   * The line each row starts on, in units of one row's height (chips share a
   * line, a row with a detail takes two), and the number of lines.
   */
  /** A row's node id by its element id. */
  const nodeIdByDomId = useMemo(() => {
    const byDomId = new Map<string, string>();
    for (const row of rows)
      byDomId.set(`${idPrefix}${encodeURIComponent(row.node.id)}`, row.node.id);
    return byDomId;
  }, [rows, idPrefix]);
  /** The rows drawn at a height other than their nominal units, in units (see lineStarts). */
  const [spans, setSpans] = useState<ReadonlyMap<string, number>>(NO_SPANS);
  const starts = useMemo(() => lineStarts(rows, spans), [rows, spans]);
  const lineCount = starts[count]!;
  /** One row's height as laid out, px. */
  const [rowPx, setRowPx] = useState(DEFAULT_ROW_PX);
  /** The rows in or near the viewport. */
  const [win, setWin] = useState<RowWindow>(() =>
    rowsOfUnits(
      starts,
      rowWindow({
        count: lineCount,
        rowPx: DEFAULT_ROW_PX,
        offsetPx: 0,
        viewportPx: UNMEASURED_VIEWPORT_PX,
      })
    )
  );
  const [focusId, setFocusId] = useState<string | null>(null);
  /** The row a control inside it (its pin or remove button) holds the focus in, if any. */
  const [withinId, setWithinId] = useState<string | null>(null);
  /** The node whose row is being dragged (dimmed), if any. */
  const [draggingId, setDraggingId] = useState<string | null>(null);
  /** The row a drop-zone drag is over, if any. */
  const [dropId, setDropId] = useState<string | null>(null);
  /** The edge the drop line is on, for a zone with `edge`; null: an outline. */
  const [dropEdge, setDropEdge] = useState<NavDropEdge | null>(null);
  const treeRef = useRef<HTMLUListElement>(null);
  /** The row to focus once the render that puts it in the DOM has committed. */
  const pendingFocus = useRef<string | null>(null);

  // Reads where the list sits in what scrolls it and, from that, which rows
  // are in view. Cheap enough for every scroll event: two rectangles, and a
  // new render only when the window moved by a row.
  const measure = useCallback(() => {
    const tree = treeRef.current;
    if (!tree) return;
    const scroller = scrollerOf(tree);
    const viewportTop = scroller ? scroller.getBoundingClientRect().top : 0;
    const viewportPx =
      (scroller ? scroller.clientHeight : (tree.ownerDocument.defaultView?.innerHeight ?? 0)) ||
      UNMEASURED_VIEWPORT_PX;
    // The height most rows have: the median of those rendered. The first row
    // alone would not do, since a host may give a section heading a height of
    // its own, and a list laid out by a taller row than most leaves the end of
    // the viewport empty.
    const heights = Array.from(
      tree.querySelectorAll('.nav-tree__row:not(.nav-tree__row--two-line)'),
      (el) => el.getBoundingClientRect().height
    )
      .filter((height) => height > 0)
      .sort((a, b) => a - b);
    const sample = heights[heights.length >> 1] ?? 0;
    if (sample > 0) setRowPx((prev) => (Math.abs(prev - sample) < 0.01 ? prev : sample));
    // Each drawn row's height with its margins, in units of that height: a row
    // that is not its nominal units tall keeps its own in the window's sums.
    if (sample > 0) {
      const view = tree.ownerDocument.defaultView;
      const drawn = new Map<string, number>();
      for (const row of tree.querySelectorAll<HTMLElement>(
        ':scope > [role="treeitem"]:not(.nav-tree__item--chip) > .nav-tree__row'
      )) {
        const id = nodeIdByDomId.get(row.parentElement!.id);
        if (id === undefined) continue;
        const style = view?.getComputedStyle(row);
        const margins =
          (parseFloat(style?.marginTop ?? '') || 0) + (parseFloat(style?.marginBottom ?? '') || 0);
        const units = (row.getBoundingClientRect().height + margins) / sample;
        const nominal = row.classList.contains('nav-tree__row--two-line') ? 2 : 1;
        if (units > 0 && Math.abs(units - nominal) > SPAN_TOLERANCE) drawn.set(id, units);
        else drawn.set(id, NaN);
      }
      setSpans((prev) => {
        let changed = false;
        const next = new Map(prev);
        for (const [id, units] of drawn) {
          if (Number.isNaN(units)) {
            if (next.delete(id)) changed = true;
          } else if (Math.abs((prev.get(id) ?? NaN) - units) > 0.01 || !prev.has(id)) {
            next.set(id, units);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
    const next = rowsOfUnits(
      starts,
      rowWindow({
        count: lineCount,
        rowPx,
        offsetPx: viewportTop - tree.getBoundingClientRect().top,
        viewportPx,
      })
    );
    setWin((prev) => (sameWindow(prev, next) ? prev : next));
  }, [starts, lineCount, rowPx, nodeIdByDomId]);

  // Measured before the first paint and again whenever the list scrolls, the
  // element that scrolls it is resized (a panel shown again, a splitter moved)
  // or the list's length or row height changes.
  useLayoutEffect(() => {
    const tree = treeRef.current;
    if (!tree) return;
    const view = tree.ownerDocument.defaultView;
    const scroller = scrollerOf(tree);
    const scrolled: EventTarget | null = scroller ?? view;
    measure();
    scrolled?.addEventListener('scroll', measure, { passive: true });
    view?.addEventListener('resize', measure);
    const observer =
      scroller && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (scroller) observer?.observe(scroller);
    return () => {
      scrolled?.removeEventListener('scroll', measure);
      view?.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [measure]);
  /** The row moved with Alt+Up/Down: refocused when a re-render dropped its focus. */
  const moved = useRef<string | null>(null);

  useLayoutEffect(() => {
    const id = moved.current;
    if (id === null) return;
    const doc = treeRef.current?.ownerDocument;
    const el = doc?.getElementById(`${idPrefix}${encodeURIComponent(id)}`);
    if (!doc || !el) return;
    const active = doc.activeElement;
    if (active === el) return;
    // The re-render moved the row and dropped its focus: put it back, once.
    if (active === null || active === doc.body) el.focus();
    moved.current = null;
  });

  // The row in the tab order: the focused one if still visible, else the
  // selected one, else the first.
  const tabId =
    (focusId !== null && indexById.has(focusId) && focusId) ||
    (selectedId !== null && indexById.has(selectedId) && selectedId) ||
    rows[0]?.node.id ||
    null;

  const domId = useCallback((id: string) => `${idPrefix}${encodeURIComponent(id)}`, [idPrefix]);

  // Focusing a row puts it in the tab order, which keeps it in the DOM; a row
  // outside the window is focused by the effect below once it is rendered.
  // Focus scrolls the row into view, and the scroll moves the window to it.
  const focusRow = useCallback(
    (id: string) => {
      setFocusId(id);
      const el = treeRef.current?.ownerDocument.getElementById(domId(id));
      if (el) el.focus();
      else pendingFocus.current = id;
    },
    [domId]
  );

  useLayoutEffect(() => {
    const id = pendingFocus.current;
    if (id === null) return;
    pendingFocus.current = null;
    treeRef.current?.ownerDocument.getElementById(domId(id))?.focus();
  });

  const activate = (row: Row, newTab = false) => {
    if (row.node.disabled) return;
    if (row.node.onActivate) row.node.onActivate({ newTab });
    else if (row.branch) onExpandedChange(row.node.id, !row.open);
  };

  const openMenu = (row: Row, x: number, y: number) => {
    if (!row.node.onMenu) return;
    row.node.onMenu(x, y);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>, row: Row) => {
    const index = indexById.get(row.node.id) ?? -1;
    if (row.node.onMove && event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      event.stopPropagation();
      moved.current = row.node.id;
      row.node.onMove(event.key === 'ArrowUp' ? -1 : 1);
      return;
    }
    let handled = true;
    switch (event.key) {
      case 'ArrowDown':
        if (index < rows.length - 1) focusRow(rows[index + 1]!.node.id);
        break;
      case 'ArrowUp':
        if (index > 0) focusRow(rows[index - 1]!.node.id);
        break;
      case 'Home':
        if (rows.length > 0) focusRow(rows[0]!.node.id);
        break;
      case 'End':
        if (rows.length > 0) focusRow(rows[rows.length - 1]!.node.id);
        break;
      case 'ArrowRight':
        if (row.branch && !row.open) onExpandedChange(row.node.id, true);
        else if (row.branch && row.open) focusRow(rows[index + 1]!.node.id);
        break;
      case 'ArrowLeft':
        if (row.branch && row.open) onExpandedChange(row.node.id, false);
        else if (row.parent !== null) focusRow(row.parent);
        break;
      case 'Enter':
      case ' ':
        activate(row, wantsNewTab(event));
        break;
      case 'ContextMenu':
        menuFromKeyboard(event, row);
        break;
      case 'F10':
        if (event.shiftKey) menuFromKeyboard(event, row);
        else handled = false;
        break;
      default:
        handled = false;
    }
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const menuFromKeyboard = (event: ReactKeyboardEvent<HTMLElement>, row: Row) => {
    const rect = event.currentTarget.getBoundingClientRect();
    openMenu(row, rect.left + 16, rect.top + rect.height);
  };

  /**
   * A chip's box: CHIPS_PER_LINE share the line between the grid's start and
   * end, the first of each line set in by the start; the chips of the grid's
   * last line keep its space after them.
   */
  const chipPlace = (index: number, depth: number) => {
    const line = starts[index];
    const first = starts[index - 1] !== line;
    const last = starts[index + 1] !== line || rows[index + 1]?.node.chip === undefined;
    let next = index + 1;
    while (next < count && starts[next] === line) next += 1;
    const after = rows[next];
    const lastLine = after?.node.chip === undefined || after.parent !== rows[index]!.parent;
    return {
      '--nav-tree-depth': depth,
      width: `calc((100% - var(--nav-tree-chip-start) - var(--nav-tree-chip-end) - ${CHIPS_PER_LINE - 1} * var(--nav-tree-chip-gap)) / ${CHIPS_PER_LINE})`,
      marginInlineStart: first ? 'var(--nav-tree-chip-start)' : 0,
      marginInlineEnd: last ? 0 : 'var(--nav-tree-chip-gap)',
      marginBlockEnd: lastLine ? 'var(--nav-tree-chip-after)' : undefined,
    } as CSSProperties;
  };

  const renderRow = (row: Row, index: number) => {
    const { node, depth } = row;
    const chip = node.chip !== undefined;
    const labelId = `${domId(node.id)}__label`;
    const countId = `${domId(node.id)}__count`;
    const badgeId = `${domId(node.id)}__badge`;
    const detailId = `${domId(node.id)}__detail`;
    const describedBy = [
      node.count !== undefined ? countId : null,
      node.badge ? badgeId : null,
      node.detail !== undefined ? detailId : null,
    ]
      .filter(Boolean)
      .join(' ');
    const selected = selectedId === node.id;
    const classes = [
      'nav-tree__item',
      row.branch ? 'nav-tree__item--branch' : 'nav-tree__item--leaf',
      chip ? 'nav-tree__item--chip' : '',
      node.disabled ? 'nav-tree__item--disabled' : '',
      node.className ?? '',
    ]
      .filter(Boolean)
      .join(' ');
    const toggle = (event: ReactMouseEvent) => {
      event.stopPropagation();
      setFocusId(node.id);
      onExpandedChange(node.id, !row.open);
    };
    const editing = node.editor !== undefined;
    const dragSource = node.onDragStart !== undefined && !node.disabled && !editing;
    const zone = node.dropZone;
    const rowClasses = [
      'canopy-row',
      'nav-tree__row',
      node.rowClassName ?? '',
      node.detail !== undefined ? 'nav-tree__row--two-line' : '',
      selected ? 'nav-tree__row--selected' : '',
      draggingId === node.id ? 'nav-tree__row--dragging' : '',
      dropId === node.id && dropEdge === null ? 'nav-tree__row--drop-target' : '',
      dropId === node.id && dropEdge !== null ? `nav-tree__row--drop-${dropEdge}` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const label = (
      <span className="canopy-row__label nav-tree__label" id={labelId}>
        {node.breadcrumb && node.breadcrumb.length > 0 && (
          <span className="nav-tree__breadcrumb" style={BREADCRUMB_STYLE}>
            {[...node.breadcrumb, ''].join(BREADCRUMB_SEPARATOR)}
          </span>
        )}
        {node.label}
        {node.context && (
          <span className="nav-tree__context" style={CONTEXT_STYLE}>
            {` ${node.context}`}
          </span>
        )}
      </span>
    );
    return (
      <li
        key={node.id}
        id={domId(node.id)}
        role="treeitem"
        className={classes}
        aria-labelledby={chip ? undefined : labelId}
        aria-label={chip ? node.label : undefined}
        aria-describedby={describedBy || undefined}
        aria-level={depth + 1}
        aria-setsize={row.setSize}
        aria-posinset={row.posInSet}
        aria-expanded={row.branch ? row.open : undefined}
        aria-selected={selected}
        aria-disabled={node.disabled ? true : undefined}
        tabIndex={tabId === node.id ? 0 : -1}
        title={chip ? (node.title ?? node.label) : node.title}
        style={chip ? chipPlace(index, depth) : ({ '--nav-tree-depth': depth } as CSSProperties)}
        onKeyDown={(event) => {
          if (event.target === event.currentTarget) onKeyDown(event, row);
        }}
        onFocus={(event) => {
          if (event.target !== event.currentTarget) {
            setWithinId(node.id);
            return;
          }
          setFocusId(node.id);
          if (moved.current !== node.id) moved.current = null;
        }}
        onBlur={(event) => {
          const row = event.currentTarget;
          if (row.contains(event.relatedTarget)) return;
          // The window or the frame lost the focus, not the row: the element
          // stays the document's active one and takes the focus back with it.
          if (event.relatedTarget === null && row.contains(row.ownerDocument.activeElement)) return;
          setWithinId((prev) => (prev === node.id ? null : prev));
        }}
        {...node.data}
      >
        <div
          className={rowClasses}
          style={
            dropId !== node.id
              ? undefined
              : dropEdge !== null
                ? DROP_LINE[dropEdge]
                : { boxShadow: 'inset 0 0 0 2px var(--canopy-focus, currentColor)' }
          }
          draggable={dragSource || undefined}
          onDragStart={
            dragSource
              ? (event: ReactDragEvent) => {
                  event.stopPropagation();
                  node.onDragStart!(event.dataTransfer ?? null);
                  setDraggingId(node.id);
                }
              : undefined
          }
          onDragEnd={
            dragSource
              ? () => {
                  setDraggingId(null);
                  node.onDragEnd?.();
                }
              : undefined
          }
          onDragOver={
            zone
              ? (event: ReactDragEvent) => {
                  const transfer = event.dataTransfer ?? null;
                  if (!zone.accepts(transfer)) return;
                  const edge = zone.edge
                    ? zone.edge(transfer, inLowerHalf(event, event.currentTarget))
                    : null;
                  if (zone.edge && edge === null) {
                    if (dropId === node.id) setDropId(null);
                    return;
                  }
                  event.preventDefault();
                  event.stopPropagation();
                  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
                  if (dropId !== node.id) setDropId(node.id);
                  if (dropEdge !== edge) setDropEdge(edge);
                }
              : undefined
          }
          onDragLeave={
            zone
              ? () => {
                  if (dropId === node.id) setDropId(null);
                }
              : undefined
          }
          onDrop={
            zone
              ? (event: ReactDragEvent) => {
                  setDropId(null);
                  const transfer = event.dataTransfer ?? null;
                  if (!zone.accepts(transfer)) return;
                  const edge = zone.edge
                    ? zone.edge(transfer, inLowerHalf(event, event.currentTarget))
                    : null;
                  if (zone.edge && edge === null) return;
                  event.preventDefault();
                  event.stopPropagation();
                  zone.onDrop(transfer, edge ?? undefined);
                }
              : undefined
          }
          onClick={(event) => {
            event.stopPropagation();
            if (editing) return;
            setFocusId(node.id);
            // A Ctrl-click on macOS is the context-menu click: the
            // contextmenu event opens the menu, so it never navigates too.
            if (isMac && event.ctrlKey && !event.metaKey) return;
            activate(row, wantsNewTab(event));
          }}
          onMouseDown={(event) => {
            // A middle press would start the browser's autoscroll.
            if (event.button === 1) event.preventDefault();
            if (node.disabled || editing) return;
            if (event.button === 0 || event.button === 1) node.onIntent?.();
          }}
          onAuxClick={(event) => {
            if (event.button !== 1) return;
            event.preventDefault();
            event.stopPropagation();
            if (node.disabled || !node.onActivate) return;
            setFocusId(node.id);
            activate(row, true);
          }}
          onContextMenu={(event) => {
            if (editing) return;
            event.preventDefault();
            event.stopPropagation();
            openMenu(row, event.clientX, event.clientY);
          }}
        >
          {!chip &&
            Array.from({ length: depth }, (_, level) => (
              <span
                key={level}
                className="nav-tree__guide"
                aria-hidden="true"
                style={{ left: `${level * INDENT_REM + 0.75}rem` }}
              />
            ))}
          {chip ? null : row.branch ? (
            <span
              className={'nav-tree__chevron' + (row.open ? ' nav-tree__chevron--open' : '')}
              aria-hidden="true"
              onClick={node.onActivate ? toggle : undefined}
              data-testid="nav-tree-chevron"
            >
              <ChevronRight size={16} />
            </span>
          ) : (
            <span className="nav-tree__chevron nav-tree__chevron--none" aria-hidden="true" />
          )}
          {node.icon && (
            <span className="canopy-row__icon nav-tree__icon" aria-hidden="true">
              {node.icon}
            </span>
          )}
          {editing ? (
            <span
              className="canopy-row__label nav-tree__label nav-tree__label--editing"
              id={labelId}
              aria-label={node.label}
              style={{ display: 'flex', overflow: 'visible' }}
            >
              {node.editor}
            </span>
          ) : chip ? (
            <span className="canopy-row__label nav-tree__label nav-tree__chip" aria-hidden="true">
              {node.chip}
            </span>
          ) : node.detail !== undefined ? (
            <span className="nav-tree__lines">
              {label}
              <span
                className="nav-tree__detail"
                id={detailId}
                // Starts under the label and runs to the row's end, below the
                // badge and the controls: past the chevron and the icon
                // (NavTree.css adds the row's indent).
                style={
                  {
                    '--nav-tree-detail-lead': node.icon ? 'calc(2rem + 8px)' : 'calc(1rem + 4px)',
                  } as CSSProperties
                }
              >
                {node.detail}
              </span>
            </span>
          ) : (
            label
          )}
          {node.count !== undefined && (
            <span className="nav-tree__count" id={countId} style={COUNT_STYLE}>
              {node.count}
            </span>
          )}
          {node.badge && (
            <span
              className={
                'nav-tree__badge' + (node.badge.className ? ` ${node.badge.className}` : '')
              }
              id={badgeId}
            >
              {node.badge.text}
            </span>
          )}
          {node.marker && (
            <span className="nav-tree__marker" aria-hidden="true">
              {node.marker}
            </span>
          )}
          {node.action && (
            <button
              type="button"
              className="nav-tree__action"
              aria-label={node.action.label}
              title={node.action.title ?? node.action.label}
              // aria-disabled, not disabled: a click still lands here and
              // never falls through to the row's own action.
              aria-disabled={node.action.disabled ? true : undefined}
              tabIndex={-1}
              style={
                node.action.disabled
                  ? { ...ACTION_STYLE, cursor: 'not-allowed', opacity: 0.4 }
                  : ACTION_STYLE
              }
              onClick={(event) => {
                event.stopPropagation();
                if (!node.action!.disabled) node.action!.onClick();
              }}
            >
              {node.action.icon}
            </button>
          )}
          {node.link && (
            <a
              className={
                'nav-tree__action nav-tree__link' +
                (node.link.className ? ` ${node.link.className}` : '')
              }
              href={node.link.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={node.link.label}
              title={node.link.title ?? node.link.label}
              tabIndex={-1}
              draggable={false}
              style={ACTION_STYLE}
              onClick={(event) => event.stopPropagation()}
              onAuxClick={(event) => event.stopPropagation()}
              {...node.link.data}
            >
              {node.link.icon}
            </a>
          )}
          {!node.action && node.hoverAction && (
            <button
              type="button"
              className={
                'nav-tree__action nav-tree__action--hover' +
                (node.hoverAction.persistent ? ' nav-tree__action--persistent' : '')
              }
              aria-label={node.hoverAction.label}
              title={node.hoverAction.title ?? node.hoverAction.label}
              aria-disabled={node.hoverAction.disabled ? true : undefined}
              tabIndex={-1}
              style={ACTION_STYLE}
              onClick={(event) => {
                event.stopPropagation();
                if (!node.hoverAction!.disabled) node.hoverAction!.onClick();
              }}
            >
              {node.hoverAction.icon}
            </button>
          )}
          {!editing && node.removeAction && (
            <button
              type="button"
              className="nav-tree__action nav-tree__action--hover nav-tree__action--remove"
              aria-label={node.removeAction.label}
              title={node.removeAction.title ?? node.removeAction.label}
              aria-disabled={node.removeAction.disabled ? true : undefined}
              tabIndex={-1}
              style={
                !node.action && node.hoverAction ? { ...ACTION_STYLE, marginLeft: 0 } : ACTION_STYLE
              }
              onClick={(event) => {
                event.stopPropagation();
                if (!node.removeAction!.disabled) node.removeAction!.onClick();
              }}
            >
              {node.removeAction.icon}
            </button>
          )}
        </div>
      </li>
    );
  };

  // The window, plus the rows that stay in the DOM wherever the list is
  // scrolled: the one in the tab order (so Tab reaches the tree and a focused
  // row keeps its focus), one whose button holds the focus (it would drop to
  // the page otherwise), one being dragged (its dragend must still fire) and
  // one being edited (its field holds what was typed). The selected row is
  // not among them for being selected: scrolled out of the window it is not
  // in the DOM, like any other row, and says it is selected when rendered.
  const kept = [...editingRows];
  for (const id of [tabId, withinId, draggingId]) {
    const index = id === null ? undefined : indexById.get(id);
    if (index !== undefined) kept.push(index);
  }
  const plan = renderPlan(
    count,
    { start: Math.min(win.start, count), end: Math.min(win.end, count) },
    kept
  );

  return (
    <ul ref={treeRef} role="tree" aria-label={label} className="nav-tree">
      {plan.map((step) =>
        step.kind === 'row' ? (
          renderRow(rows[step.index]!, step.index)
        ) : (
          <li
            key={`gap:${step.before}`}
            role="none"
            aria-hidden="true"
            className="nav-tree__gap"
            style={{
              height: `${(starts[step.before]! - starts[step.before - step.rows]!) * rowPx}px`,
            }}
          />
        )
      )}
    </ul>
  );
}
