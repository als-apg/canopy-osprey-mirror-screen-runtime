// The head of a screen: two rows on the top edge of the pane, above the
// screen and outside its zoom.
//
// Row 1, left to right: Back and Forward (the tab's history; disabled when
// that stack is empty), the path of pages above the screen as links with a
// chevron after each (the page's `path`, else its way `up`, else none), the
// screen's title in bold as the last step, and the identifier of the thing
// in a monospace chip. At the right end, four controls: Notes (the
// information icon and the count of notes on the data), the zoom chip (the
// scale in effect; its menu holds zoom out and zoom in, which keep it open,
// and Fit width, Fit page and 100% as a choice of one), Pin, and More: Plot in
// Data Browser (when there is a data browser) and Copy link first, then
// Reload, Download screen, Export PNG, Log this screen (when the host has a
// log), Add to open draft (while the log names one, asked when More opens) and
// Print.
//
// Row 2, only when the page has tabs or a line about the thing: one tab per
// screen of the page, the open one underlined, and the line about the thing
// at the right end, muted, cut short with the whole line in its tooltip.
//
// A path link and a tab open their screen in place of the open one, as a
// link in the screen does, so Back returns to the screen before; with ⌘ held
// on macOS, Ctrl elsewhere (openModifier), or a middle click, they open it
// beside the open screen instead (a new workspace tab, or a window where
// there is no workspace). The tab of the
// open screen is marked `aria-current="page"`, and a click on it does
// nothing. The identifier is text that can be selected and copied; its
// tooltip names the model stamp when the screen states one.
//
// The Notes button ("Notes 7": how many the open screen has) turns the notes
// on and off for every screen; it is pressed while they show.
//
// What the head acts with besides the page comes from its controls: a
// workspace gives each screen tab its own through PageHeadContext (the tab's
// history, its pin, the relay its shortcuts arrive through, the registry a
// host header reads its verbs from); the /s/ page gives its own. Without
// controls (a bare workspace) the head shows the page and the Notes button
// only. The head runs the screen actions itself (useScreenActions): their
// status text ("Copied") shows in it.
//
// A narrow head keeps every control reachable: as the row gets too short for
// what it holds (measured with everything showing), first the path shrinks
// to its last link with the pages above it in a small menu, then the zoom
// chip moves into More, then Pin does; only then is the title cut short. The
// tabs scroll sideways, the open one kept in view. The head is not printed.

import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, ReactNode, RefObject } from 'react';
import {
  ChartLineData,
  ChevronLeft,
  ChevronRight,
  Information,
  Link as LinkIcon,
  OverflowMenuHorizontal,
  Pin,
  PinFilled,
} from '@carbon/icons-react';
import { createPortal } from 'react-dom';
import { Menu, MenuItem, MenuItemDivider, MenuItemSelectable } from '@carbon/react';
import { ActionHostContext } from '@slaclab/canopy-screen-runtime';
import { PageHeadContext } from './headControls.js';
import type {
  PageHeadControls,
  ScreenHistory,
  ScreenHistoryStep,
  ScreenZoom,
} from './headControls.js';
import { setNotesShown, useNotesShown } from './notes.js';
import { pathOf } from './pageTabs.js';
import type { PageTab, StatedPage } from './pageTabs.js';
import { EmbedThemeContext } from './pages/EmbedPage.js';
import { SCREEN_ACTIONS } from './screenActions/actions.js';
import {
  ADD_TO_DRAFT_ID,
  LOG_SCREEN_ID,
  askOpenDraft,
  useOpenDraft,
  withLogActions,
} from './screenActions/logScreen.js';
import { openModifier, shortcutBindings, useShortcuts } from './screenActions/shortcuts.js';
import type { ScreenAction, ScreenTarget } from './screenActions/types.js';
import { actionLabel, useScreenActions } from './screenActions/useScreenActions.js';
import { formatPercent } from './zoom.js';
import './PageHead.css';

/** The Notes button's name and tooltip, for a screen with `count` notes on the data. */
export function notesLabel(count: number): string {
  return `Notes (${count}): show or hide`;
}
/** The More button's accessible name. */
export const MORE_LABEL = 'More';
/** The button of a shortened path's menu. */
export const PATH_MENU_LABEL = 'Pages above';
/** The Pin button's accessible name; pressed while the screen is pinned. */
export const PIN_LABEL = 'Pin';
/** The More entry's name while the screen is pinned. */
export const UNPIN_LABEL = 'Unpin';
/** The Pin button's tooltip while the screen is not pinned. */
export const PIN_TITLE = 'Pin: keep in the sidebar';
/** The Pin button's tooltip while the screen is pinned. */
export const UNPIN_TITLE = 'Unpin: remove from Pinned in the sidebar';

/** Room the title keeps before the path shortens and the zoom chip folds. */
export const MIN_TITLE_PX = 96;

/** The actions that sit in More at every width, in this order. */
const MENU_ACTIONS = ['reload', 'download', 'export-png', LOG_SCREEN_ID, ADD_TO_DRAFT_ID, 'print'];
/** The actions first in More, with their icons, in this order. */
const ICON_ACTIONS = ['plot-data-browser', 'copy-link'];
const ICONS: Record<string, typeof LinkIcon> = {
  'plot-data-browser': ChartLineData,
  'copy-link': LinkIcon,
};

/** How far the row has folded: 0 nothing; 1 the path; 2 the zoom chip; 3 Pin. */
export type Fold = 0 | 1 | 2 | 3;

type Go = (path: string, beside: boolean) => void;

/**
 * The screen a page tab click opened in place, until a head shows it as its
 * open tab: the workspace mounts a new head for it, and that head takes the
 * focus the clicked tab had.
 */
let tabFocus: string | null = null;

/** Click and middle-click handlers of a link to the screen at `path`. */
function linkHandlers(go: Go, path: string) {
  return {
    onClick: (event: MouseEvent) => go(path, openModifier(event)),
    onAuxClick: (event: MouseEvent) => {
      if (event.button !== 1) return;
      event.preventDefault();
      go(path, true);
    },
  };
}

function HistoryButton({
  step,
  label,
  children,
}: {
  step: ScreenHistoryStep;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="page-head__icon"
      aria-label={label}
      title={step.enabled && step.switchTo !== undefined ? `Switch to ${step.switchTo}` : label}
      disabled={!step.enabled}
      onClick={step.enabled ? step.onClick : undefined}
    >
      {children}
    </button>
  );
}

function HistoryGroup({ history }: { history: ScreenHistory }) {
  return (
    <div className="page-head__history" role="group" aria-label="History">
      <HistoryButton step={history.back} label="Back">
        <ChevronLeft size={16} aria-hidden="true" />
      </HistoryButton>
      <HistoryButton step={history.forward} label="Forward">
        <ChevronRight size={16} aria-hidden="true" />
      </HistoryButton>
    </div>
  );
}

/** The zoom in effect, as the chip's tooltip and name says it. */
export function zoomTitle(zoom: Pick<ScreenZoom, 'scale' | 'fit' | 'fitWidth'>): string {
  if (zoom.fitWidth) return 'Zoom: fit to width';
  if (zoom.fit) return 'Zoom: fit page';
  return `Zoom: ${formatPercent(zoom.scale)}`;
}

/** A box on screen, as getBoundingClientRect gives it. */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Room kept between the zoom menu and its chip, and between it and the window's edge. */
const MENU_GAP = 4;
const MENU_MARGIN = 8;

/**
 * Where the zoom menu goes (fixed, in window coordinates): below the chip,
 * its right edge on the chip's, shifted left or right to stay inside the
 * window's width, and above the chip when there is no room below and there
 * is above.
 */
export function placeZoomMenu(
  chip: Box,
  menu: { width: number; height: number },
  view: { width: number; height: number }
): { left: number; top: number } {
  const left = Math.max(
    MENU_MARGIN,
    Math.min(chip.right - menu.width, view.width - MENU_MARGIN - menu.width)
  );
  const below = chip.bottom + MENU_GAP;
  const above = chip.top - MENU_GAP - menu.height;
  const top =
    below + menu.height > view.height - MENU_MARGIN && above >= MENU_MARGIN ? above : below;
  return { left, top };
}

/** Whether a box is at least partly inside the window. */
function inView(box: Box): boolean {
  return box.bottom >= 0 && box.right >= 0 && box.top <= innerHeight && box.left <= innerWidth;
}

/**
 * The zoom chip: the scale in effect; a press opens its menu. The menu holds
 * zoom out, the scale and zoom in on one line (a step keeps the menu open),
 * then Fit width, Fit page and 100% as a choice of one (the one in effect
 * checked; none while a manual zoom other than 100% stands), which close it.
 * The arrow keys move through the entries, Enter and Space act, Escape or a
 * press outside closes it and gives the focus back to the chip.
 *
 * The menu is rendered in the embed's root (where the head's other menus go),
 * fixed at a place computed from the chip's box (placeZoomMenu), so no
 * stacking context or overflow of the head, its tile or the drawing can cover
 * or clip it. It follows the chip on a scroll or a resize, and closes when the
 * chip leaves the window.
 */
function ZoomChip({ zoom }: { zoom: ScreenZoom }) {
  const { anchorRef } = useContext(EmbedThemeContext);
  /** Where the open menu is rendered; null while it is closed. */
  const [layer, setLayer] = useState<Element | null>(null);
  const open = layer !== null;
  const setOpen = (on: boolean) => setLayer(on ? (anchorRef.current ?? document.body) : null);
  const chip = useRef<HTMLButtonElement | null>(null);
  const menu = useRef<HTMLDivElement | null>(null);
  const id = useId();
  const percent = formatPercent(zoom.scale);
  const actual = !zoom.fitWidth && !zoom.fit && zoom.scale === 1;
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menu.current?.contains(target) || chip.current?.contains(target)) return;
      setLayer(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);
  // Placed before it is painted, and again on every scroll and resize.
  useLayoutEffect(() => {
    if (!open) return;
    const place = (): boolean => {
      const box = chip.current?.getBoundingClientRect();
      const element = menu.current;
      if (!box || !element) return false;
      const at = placeZoomMenu(
        box,
        { width: element.offsetWidth, height: element.offsetHeight },
        { width: innerWidth, height: innerHeight }
      );
      element.style.left = `${at.left}px`;
      element.style.top = `${at.top}px`;
      return inView(box);
    };
    place();
    const follow = () => {
      if (!place()) setLayer(null);
    };
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    return () => {
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
    };
  }, [open]);
  const close = () => {
    setOpen(false);
    chip.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []
    );
    const at = items.indexOf(document.activeElement as HTMLElement);
    const move = (to: number) => items[(to + items.length) % items.length]?.focus();
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        move(at + 1);
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        move(at - 1);
        break;
      case 'Home':
        move(0);
        break;
      case 'End':
        move(items.length - 1);
        break;
      case 'Escape':
        close();
        break;
      case 'Tab':
        setOpen(false);
        return;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  };
  const choose = (pick: () => void) => () => {
    pick();
    close();
  };
  const mode = (label: string, checked: boolean, title: string, pick: () => void) => (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      className="page-head__zoom-mode"
      title={title}
      tabIndex={-1}
      onClick={choose(pick)}
    >
      {label}
    </button>
  );
  return (
    <span className="page-head__zoom" data-part="zoom">
      <button
        ref={chip}
        type="button"
        className="page-head__zoom-chip"
        aria-label={zoomTitle(zoom)}
        title={zoomTitle(zoom)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <span data-testid="zoom-percent">{percent}</span>
      </button>
      {layer !== null &&
        createPortal(
          <div
            id={id}
            ref={menu}
            role="menu"
            aria-label="Zoom"
            className="page-head__zoom-menu"
            onKeyDown={onKeyDown}
          >
            <div className="page-head__zoom-steps" role="group" aria-label="Zoom steps">
              <button
                type="button"
                role="menuitem"
                aria-label="Zoom out"
                title="Zoom out"
                tabIndex={-1}
                onClick={zoom.onZoomOut}
              >
                {'\u2212'}
              </button>
              <span className="page-head__percent" aria-live="polite">
                {percent}
              </span>
              <button
                type="button"
                role="menuitem"
                aria-label="Zoom in"
                title="Zoom in"
                tabIndex={-1}
                onClick={zoom.onZoomIn}
              >
                +
              </button>
            </div>
            {mode(
              'Fit width',
              zoom.fitWidth,
              'Fit the screen to the width of the pane; scroll for the rest',
              zoom.onFitWidth
            )}
            {mode('Fit page', zoom.fit, 'Fit the whole screen in view', zoom.onFit)}
            {mode('100%', actual, 'Actual size (100%)', zoom.onActualSize)}
          </div>,
          layer
        )}
    </span>
  );
}

/** A button and the menu it opens, placed beside it and painted in the page's theme. */
function MenuButton({
  label,
  title,
  className,
  children,
  content,
  onOpen,
}: {
  label: string;
  title: string;
  className: string;
  /** Called when the menu opens. */
  onOpen?: () => void;
  /** The menu's entries; called while it is open, with the close. */
  children: (close: () => void) => ReactNode;
  content: ReactNode;
}) {
  const { anchorRef } = useContext(EmbedThemeContext);
  const button = useRef<HTMLButtonElement | null>(null);
  const [place, setPlace] = useState<{
    x: [number, number];
    y: [number, number];
    target: Element | null;
  } | null>(null);
  const close = () => setPlace(null);
  const toggle = () => {
    if (place) return close();
    onOpen?.();
    const rect = button.current?.getBoundingClientRect();
    setPlace({
      x: [rect?.left ?? 0, rect?.right ?? 0],
      y: [rect?.top ?? 0, rect?.bottom ?? 0],
      target: anchorRef.current,
    });
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={label}
        title={title}
        aria-haspopup="menu"
        aria-expanded={place !== null}
        onClick={toggle}
      >
        {content}
      </button>
      {place && (
        <Menu
          label={label}
          mode="full"
          size="sm"
          open
          x={place.x}
          y={place.y}
          target={place.target ?? undefined}
          onClose={close}
        >
          {children(close)}
        </Menu>
      )}
    </>
  );
}

/** The shortcuts of the available actions, for a head that binds its own (the /s/ page). */
function HeadShortcuts({
  available,
  run,
}: {
  available: readonly ScreenAction[];
  run: (action: ScreenAction) => void;
}) {
  const bindings = useMemo(() => shortcutBindings(available), [available]);
  useShortcuts(bindings, run);
  return null;
}

/** What the row holds, measured with everything showing. */
export interface Widths {
  /** Every part that never folds, and the title's floor. */
  fixed: number;
  /** The path's links. */
  path: number;
  /** The shortened path: its last link and the menu button. */
  pathShort: number;
  zoom: number;
  pin: number;
}

/** The button of the path menu and a chevron. */
const PATH_MENU_PX = 40;

/**
 * The row's parts at their full width. A narrow row has already shrunk the
 * path and the identifier, so the row is laid out at its max-content width
 * for the reading and put back before anything is painted.
 */
function measure(row: HTMLElement): Widths | null {
  if (row.offsetWidth === 0) return null;
  const width = row.style.width;
  row.style.width = 'max-content';
  try {
    return measureParts(row);
  } finally {
    row.style.width = width;
  }
}

function measureParts(row: HTMLElement): Widths {
  const widths: Widths = { fixed: MIN_TITLE_PX, path: 0, pathShort: 0, zoom: 0, pin: 0 };
  const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
  for (const child of row.children) {
    if (!(child instanceof HTMLElement)) continue;
    const part = child.dataset.part;
    if (part === 'status' || part === 'grow') continue;
    widths.fixed += gap;
    if (part === 'zoom') widths.zoom = child.offsetWidth;
    else if (part === 'pin') widths.pin = child.offsetWidth;
    else if (part === 'path') {
      const steps = child.querySelector<HTMLElement>('[data-part="steps"]');
      const last = steps?.querySelector<HTMLElement>('.page-head__step:last-of-type');
      widths.path = steps?.offsetWidth ?? 0;
      widths.pathShort = last ? last.offsetWidth + PATH_MENU_PX : 0;
    } else widths.fixed += child.offsetWidth;
  }
  return widths;
}

/** The least fold that fits `width`: the path shortens, then the zoom chip, then Pin, folds. */
export function foldFor(width: number, w: Widths): Fold {
  const path = Math.min(w.path, w.pathShort);
  if (width >= w.fixed + w.path + w.zoom + w.pin) return 0;
  if (width >= w.fixed + path + w.zoom + w.pin) return 1;
  if (width >= w.fixed + path + w.pin) return 2;
  return 3;
}

/**
 * How far the row folds. The widths are measured while nothing is folded and
 * kept while something is, so the row unfolds once it is wide enough again;
 * a new `content` (every input that adds a part or changes its width) unfolds
 * it to measure afresh and observes the parts it has now. A resize of the row
 * or of any of its parts checks again; ResizeObserver also reports once on
 * observe.
 */
function useFold(row: RefObject<HTMLDivElement | null>, content: string): Fold {
  const [fold, setFold] = useState<Fold>(0);
  const widths = useRef<Widths | null>(null);
  const [measuredFor, setMeasuredFor] = useState(content);
  if (measuredFor !== content) {
    setMeasuredFor(content);
    setFold(0);
  }
  useLayoutEffect(() => {
    const el = row.current;
    // Without a ResizeObserver (an old embedder) the row stays whole.
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (fold === 0) widths.current = measure(el) ?? widths.current;
      // A width of 0 is no layout (jsdom, a hidden tab): nothing to fold for.
      const width = el.clientWidth;
      const w = widths.current;
      setFold(width > 0 && w !== null ? foldFor(width, w) : 0);
    });
    observer.observe(el);
    for (const part of el.children) observer.observe(part);
    return () => observer.disconnect();
  }, [row, fold, content]);
  return fold;
}

/** Tickets of which only the last taken holds. */
class Latest {
  private last = 0;

  take(): number {
    this.last += 1;
    return this.last;
  }

  holds(ticket: number): boolean {
    return ticket === this.last;
  }
}

export interface PageHeadProps {
  /** What the screen states about its page (EMPTY_PAGE when nothing). */
  page: StatedPage;
  /** The screen's title; empty while it is not known. */
  title: string;
  /** What the title's tooltip adds: the screen's `category/id?macros`. */
  detail?: string;
  /** How many notes on the data the open screen has (no Notes button with none). */
  notes?: number;
  /** The zoom of the pane, on a zoomable screen. */
  zoom?: ScreenZoom;
  /** The open screen the actions act on; null while it loads. */
  screen?: ScreenTarget | null;
  /** The absolute URL that reopens the screen (Copy link). */
  link?: string;
  /** The workspace tab of the screen: its controls come from PageHeadContext. */
  tabKey?: string;
  /** Controls of its own (the /s/ page); they take the place of the context's. */
  controls?: PageHeadControls;
  /** Before Back and Forward (the /s/ page's way to every screen). */
  lead?: ReactNode;
  /** At the right end (the /s/ page's target badge). */
  trail?: ReactNode;
}

export function PageHead({
  page,
  title,
  detail,
  notes = 0,
  zoom,
  screen = null,
  link,
  tabKey,
  controls: own,
  lead,
  trail,
}: PageHeadProps) {
  const source = useContext(PageHeadContext);
  const controls = own ?? (tabKey !== undefined && source ? source(tabKey) : null);
  const { tabs, id, about, model } = page;
  const path = pathOf(page);
  const notesShown = useNotesShown();
  const host = useContext(ActionHostContext);
  const row = useRef<HTMLDivElement | null>(null);
  const openTab = useRef<HTMLButtonElement | null>(null);
  // The open screen's tab stays in view when the tabs are wider than the pane,
  // and has the focus when a tab click opened its screen.
  useLayoutEffect(() => {
    openTab.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (tabs !== null && tabFocus !== null && tabs.tabs[tabs.current]?.path === tabFocus) {
      tabFocus = null;
      openTab.current?.focus();
    }
  }, [tabs]);

  const config = controls?.config;
  const openDraft = useOpenDraft();
  const actions = useMemo(
    () => withLogActions(SCREEN_ACTIONS, config, openDraft),
    [config, openDraft]
  );
  const logPath = config?.screenLog?.path;
  const { available, run, status, view, invoke } = useScreenActions({
    screen: controls ? screen : null,
    zoom: { scale: zoom?.scale ?? 1, fit: zoom?.fit ?? false, fitWidth: zoom?.fitWidth },
    config,
    link,
    actions,
    plotInDataBrowser: controls?.plotInDataBrowser,
    history: controls?.history,
    relay: controls?.relay ?? null,
  });
  // A host header reads the tab's verbs and runs them through `invoke`.
  const registry = controls?.verbs;
  useEffect(() => {
    if (registry && tabKey !== undefined) registry.set(tabKey, { view, invoke });
  }, [registry, tabKey, view, invoke]);
  useEffect(
    () => () => {
      if (registry && tabKey !== undefined) registry.set(tabKey, undefined);
    },
    [registry, tabKey]
  );

  const pin = controls?.pin;
  // Every input that adds a part to the row or changes a part's width (the
  // status text is left out: it may change at any time and is not measured).
  const content = JSON.stringify([
    title,
    id,
    path.map((step) => step.label),
    notes,
    available.map((action) => action.id),
    pin !== undefined,
    controls?.history !== undefined,
    zoom === undefined ? null : formatPercent(zoom.scale),
    lead !== undefined,
    trail !== undefined,
  ]);
  const fold = useFold(row, content);

  // Only the last step or tab opened in place opens: an earlier one whose
  // look-up ends later is dropped. One opened beside is never dropped.
  const [inPlace] = useState(() => new Latest());
  const go = (target: string, beside: boolean, fromTab = false) => {
    const ticket = beside ? null : inPlace.take();
    void (async () => {
      const url = await host.resolveManifest(target);
      if (ticket !== null && !inPlace.holds(ticket)) return;
      if (url === null || url === undefined) {
        host.showError(`No screen for ${target}`);
        return;
      }
      if (beside) host.openWindow(url);
      else {
        tabFocus = fromTab ? target : null;
        host.navigate(url);
      }
    })().catch((err: unknown) => {
      host.showError(err instanceof Error ? err.message : String(err));
    });
  };

  const byId = (ids: readonly string[]) =>
    ids.flatMap((actionId) => available.filter((action) => action.id === actionId));
  const menuActions = byId(MENU_ACTIONS);
  const iconActions = byId(ICON_ACTIONS);
  const pathFolded = fold >= 1 && path.length > 1;
  const zoomFolded = fold >= 2;
  const pinFolded = fold >= 3;

  const steps: readonly PageTab[] = pathFolded ? path.slice(-1) : path;
  const above: readonly PageTab[] = pathFolded ? path.slice(0, -1) : [];
  const chipTitle = model !== null ? `Identifier\nmodel ${model}` : 'Identifier';
  const titleTip = [title, detail, id === null && model !== null ? `model ${model}` : undefined]
    .filter((line) => line !== undefined && line !== '')
    .join('\n');

  const pinButton = pin && (
    <button
      type="button"
      className="page-head__icon page-head__pin"
      data-part="pin"
      aria-label={PIN_LABEL}
      aria-pressed={pin.pinned}
      title={pin.pinned ? UNPIN_TITLE : PIN_TITLE}
      onClick={pin.toggle}
    >
      {pin.pinned ? (
        <PinFilled size={16} aria-hidden="true" />
      ) : (
        <Pin size={16} aria-hidden="true" />
      )}
    </button>
  );

  // What More holds, as its tooltip names it.
  const moreHolds = [
    ...iconActions.map((action) => action.label),
    ...(pinFolded && pin ? [pin.pinned ? UNPIN_LABEL : PIN_LABEL] : []),
    ...menuActions.map((action) => action.label),
    ...(zoom && zoomFolded ? ['Zoom'] : []),
  ];
  const hasMore = moreHolds.length > 0;
  const moreTitle = `More: ${moreHolds.join(', ')}`;

  return (
    <div className="page-head" data-testid="page-head" data-fold={fold}>
      <div className="page-head__row" ref={row}>
        {lead}
        {controls?.history && <HistoryGroup history={controls.history} />}
        <nav className="page-head__path" aria-label="Path" data-part="path">
          {path.length > 0 && (
            <span className="page-head__steps" data-part="steps">
              {above.length > 0 && (
                <>
                  <MenuButton
                    label={PATH_MENU_LABEL}
                    title={above.map((step) => step.label).join(' › ')}
                    className="page-head__step page-head__step--menu"
                    content="…"
                  >
                    {(close) =>
                      // By place: two steps may name the same file.
                      above.map((step, index) => (
                        <MenuItem
                          key={index}
                          label={step.label}
                          onClick={(event?: { ctrlKey?: boolean; metaKey?: boolean }) => {
                            close();
                            go(
                              step.path,
                              openModifier({
                                ctrlKey: Boolean(event?.ctrlKey),
                                metaKey: Boolean(event?.metaKey),
                              })
                            );
                          }}
                        />
                      ))
                    }
                  </MenuButton>
                  <ChevronRight className="page-head__sep" size={12} aria-hidden="true" />
                </>
              )}
              {steps.map((step, index) => (
                <span key={index} className="page-head__crumb">
                  <button
                    type="button"
                    className="page-head__step"
                    title={step.label}
                    {...linkHandlers(go, step.path)}
                  >
                    {step.label}
                  </button>
                  <ChevronRight className="page-head__sep" size={12} aria-hidden="true" />
                </span>
              ))}
            </span>
          )}
          <h1 className="page-head__title" title={titleTip} data-testid="page-head-title">
            {title}
          </h1>
        </nav>
        {id !== null && (
          <span className="page-head__id" title={chipTitle} data-testid="page-id">
            {id}
          </span>
        )}
        <span className="page-head__grow" data-part="grow" />
        {controls && (
          <span
            className={'page-head__status' + (status?.error ? ' page-head__status--error' : '')}
            role="status"
            data-testid="screen-action-status"
            data-part="status"
          >
            {status?.text}
          </span>
        )}
        {notes > 0 && (
          <button
            type="button"
            className="page-head__notes"
            aria-label={notesLabel(notes)}
            title={notesLabel(notes)}
            aria-pressed={notesShown}
            onClick={() => setNotesShown(!notesShown)}
          >
            <Information size={16} aria-hidden="true" />
            <span className="page-head__count">{notes}</span>
          </button>
        )}
        {zoom && !zoomFolded && <ZoomChip zoom={zoom} />}
        {!pinFolded && pinButton}
        {/* More's place until the screen opens: the controls before it stay put. */}
        {controls && screen === null && !hasMore && (
          <span className="page-head__more-slot" data-part="more-slot" aria-hidden="true" />
        )}
        {hasMore && (
          <MenuButton
            label={MORE_LABEL}
            title={moreTitle}
            className="page-head__icon page-head__more"
            onOpen={logPath === undefined ? undefined : () => void askOpenDraft(logPath)}
            content={<OverflowMenuHorizontal size={16} aria-hidden="true" />}
          >
            {(close) => (
              <>
                {iconActions.map((action) => (
                  <MenuItem
                    key={action.id}
                    label={actionLabel(action)}
                    renderIcon={ICONS[action.id]}
                    data-screen-action={action.id}
                    onClick={() => {
                      close();
                      run(action);
                    }}
                  />
                ))}
                {pinFolded && pin && (
                  <MenuItem
                    label={pin.pinned ? UNPIN_LABEL : PIN_LABEL}
                    onClick={() => {
                      close();
                      pin.toggle();
                    }}
                  />
                )}
                {(iconActions.length > 0 || (pinFolded && pin)) && menuActions.length > 0 && (
                  <MenuItemDivider />
                )}
                {menuActions.map((action) => (
                  <MenuItem
                    key={action.id}
                    label={actionLabel(action)}
                    onClick={() => {
                      close();
                      run(action);
                    }}
                  />
                ))}
                {zoom && zoomFolded && <MenuItemDivider />}
                {zoom && zoomFolded && (
                  <>
                    <MenuItem
                      label={`Zoom out · ${formatPercent(zoom.scale)}`}
                      onClick={zoom.onZoomOut}
                    />
                    <MenuItem
                      label={`Zoom in · ${formatPercent(zoom.scale)}`}
                      onClick={zoom.onZoomIn}
                    />
                    <MenuItemSelectable
                      label="Fit width"
                      selected={zoom.fitWidth}
                      onChange={() => zoom.onFitWidth()}
                    />
                  </>
                )}
                {zoom && zoomFolded && (
                  <MenuItemSelectable
                    label="Fit page"
                    selected={zoom.fit}
                    onChange={() => zoom.onFit()}
                  />
                )}
                {zoom && zoomFolded && (
                  <MenuItemSelectable
                    label="100%"
                    selected={!zoom.fitWidth && !zoom.fit && zoom.scale === 1}
                    onChange={() => zoom.onActualSize()}
                  />
                )}
              </>
            )}
          </MenuButton>
        )}
        {trail}
        {controls && controls.relay === null && <HeadShortcuts available={available} run={run} />}
      </div>
      {(tabs || about !== null) && (
        <div className="page-head__sub">
          {tabs && (
            <nav className="page-head__tabs" aria-label="Views of this page">
              {tabs.tabs.map((entry, index) => {
                const current = index === tabs.current;
                const handlers = linkHandlers(
                  (target, beside) => go(target, beside, true),
                  entry.path
                );
                return (
                  <button
                    key={entry.label}
                    ref={current ? openTab : undefined}
                    type="button"
                    className={'page-head__tab' + (current ? ' page-head__tab--current' : '')}
                    aria-current={current ? 'page' : undefined}
                    onClick={current ? undefined : handlers.onClick}
                    onAuxClick={handlers.onAuxClick}
                  >
                    {entry.label}
                  </button>
                );
              })}
            </nav>
          )}
          {about !== null && (
            <span className="page-head__about" title={about} data-testid="page-about">
              {about}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
