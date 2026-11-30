// The head of a screen: two rows on the top edge of the pane, above the
// screen and outside its zoom.
//
// Row 1, left to right: Back and Forward (the tab's history; disabled when
// that stack is empty), the path of pages above the screen as links with a
// chevron after each (the page's `path`, else its way `up`, else none), the
// screen's title in bold as the last step, and the identifier of the thing
// in a monospace chip. At the right end: the Notes button with its count,
// the zoom group (zoom out, the scale, zoom in, then Fit and 100% as a
// pressed pair; Fit is fit width), the icon buttons Plot in Data Browser
// (when there is a data browser), Copy link and Pin, and More: Reload,
// Download screen, Export PNG and Print, and Fit page.
//
// Row 2, only when the page has tabs or a line about the thing: one tab per
// screen of the page, the open one underlined, and the line about the thing
// at the right end, muted, cut short with the whole line in its tooltip.
//
// A path link and a tab open their screen in place of the open one, as a
// link in the screen does, so Back returns to the screen before; with Ctrl or
// Cmd held, or a middle click, they open it beside the open screen instead (a
// new workspace tab, or a window where there is no workspace). The tab of the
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
// A narrow head keeps every control reachable: as the row gets too short
// for what it holds (measured with everything showing), first the icon
// buttons move into More, then the path shrinks to its last link with the
// pages above it in a small menu, then the zoom group moves into More; only
// then is the title cut short. The tabs scroll sideways, the open one kept in
// view. The head is not printed.

import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, ReactNode, RefObject } from 'react';
import {
  ChartLineData,
  ChevronLeft,
  ChevronRight,
  Information,
  Link as LinkIcon,
  OverflowMenuHorizontal,
  Pin,
  PinFilled,
  ZoomIn,
  ZoomOut,
} from '@carbon/icons-react';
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
import { shortcutBindings, useShortcuts } from './screenActions/shortcuts.js';
import type { ScreenAction, ScreenTarget } from './screenActions/types.js';
import { actionLabel, useScreenActions } from './screenActions/useScreenActions.js';
import { formatPercent } from './zoom.js';
import './PageHead.css';

/** What the Notes button does, as its name and its tooltip. */
export const NOTES_LABEL = 'Notes on the data: what is inferred or not stated';
/** The More button's accessible name. */
export const MORE_LABEL = 'More';
/** The button of a shortened path's menu. */
export const PATH_MENU_LABEL = 'Pages above';
/** The Pin button's accessible name; pressed while the screen is pinned. */
export const PIN_LABEL = 'Pin';

/** Room the title keeps before the path shortens and the zoom group folds. */
export const MIN_TITLE_PX = 96;

/** The actions that sit in More at every width, in this order. */
const MENU_ACTIONS = ['reload', 'download', 'export-png', 'print'];
/** The actions shown as icon buttons while the row has room, in this order. */
const ICON_ACTIONS = ['plot-data-browser', 'copy-link'];
const ICONS: Record<string, typeof LinkIcon> = {
  'plot-data-browser': ChartLineData,
  'copy-link': LinkIcon,
};

/** How far the row has folded: 0 nothing; 1 the icon buttons; 2 the path; 3 the zoom group. */
type Fold = 0 | 1 | 2 | 3;

type Go = (path: string, beside: boolean) => void;

/** Click and middle-click handlers of a link to the screen at `path`. */
function linkHandlers(go: Go, path: string) {
  return {
    onClick: (event: MouseEvent) => go(path, event.ctrlKey || event.metaKey),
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

/** Zoom out, the scale, zoom in, and the Fit / 100% pair. */
function ZoomGroup({ zoom }: { zoom: ScreenZoom }) {
  const actual = !zoom.fitWidth && !zoom.fit && zoom.scale === 1;
  return (
    <div className="page-head__zoom" role="group" aria-label="Zoom" data-part="zoom">
      <button
        type="button"
        className="page-head__icon"
        aria-label="Zoom out"
        title="Zoom out"
        onClick={zoom.onZoomOut}
      >
        <ZoomOut size={16} aria-hidden="true" />
      </button>
      <span className="page-head__percent" data-testid="zoom-percent" aria-live="polite">
        {formatPercent(zoom.scale)}
      </span>
      <button
        type="button"
        className="page-head__icon"
        aria-label="Zoom in"
        title="Zoom in"
        onClick={zoom.onZoomIn}
      >
        <ZoomIn size={16} aria-hidden="true" />
      </button>
      <div className="page-head__pair" role="group" aria-label="Fit">
        <button
          type="button"
          aria-label="Fit width"
          aria-pressed={zoom.fitWidth}
          title="Fit the screen to the width of the pane; scroll for the rest"
          onClick={zoom.onFitWidth}
        >
          Fit
        </button>
        <button
          type="button"
          aria-pressed={actual}
          title="Actual size (100%)"
          onClick={zoom.onActualSize}
        >
          100%
        </button>
      </div>
    </div>
  );
}

/** A button and the menu it opens, placed beside it and painted in the page's theme. */
function MenuButton({
  label,
  title,
  className,
  children,
  content,
}: {
  label: string;
  title: string;
  className: string;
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
interface Widths {
  /** Every part that never folds, and the title's floor. */
  fixed: number;
  /** The path's links. */
  path: number;
  /** The shortened path: its last link and the menu button. */
  pathShort: number;
  zoom: number;
  actions: number;
}

/** The button of the path menu and a chevron. */
const PATH_MENU_PX = 40;

function measure(row: HTMLElement): Widths | null {
  const widths: Widths = { fixed: MIN_TITLE_PX, path: 0, pathShort: 0, zoom: 0, actions: 0 };
  const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
  for (const child of row.children) {
    if (!(child instanceof HTMLElement)) continue;
    const part = child.dataset.part;
    if (part === 'status' || part === 'grow') continue;
    widths.fixed += gap;
    if (part === 'zoom') widths.zoom = child.offsetWidth;
    else if (part === 'actions') widths.actions = child.offsetWidth;
    else if (part === 'path') {
      const steps = child.querySelector<HTMLElement>('[data-part="steps"]');
      const last = steps?.querySelector<HTMLElement>('.page-head__step:last-of-type');
      widths.path = steps?.offsetWidth ?? 0;
      widths.pathShort = last ? last.offsetWidth + PATH_MENU_PX : 0;
    } else widths.fixed += child.offsetWidth;
  }
  return row.offsetWidth > 0 ? widths : null;
}

/** The least fold that fits `width`. */
function foldFor(width: number, w: Widths): Fold {
  if (width >= w.fixed + w.path + w.zoom + w.actions) return 0;
  if (width >= w.fixed + w.path + w.zoom) return 1;
  if (width >= w.fixed + Math.min(w.path, w.pathShort) + w.zoom) return 2;
  return 3;
}

/**
 * How far the row folds. The widths are measured while nothing is folded and
 * kept while something is, so the row unfolds once it is wide enough again;
 * a new `content` unfolds it to measure afresh. A resize of the row or of any
 * of its parts checks again; ResizeObserver also reports once on observe.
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
  // The open screen's tab stays in view when the tabs are wider than the pane.
  useLayoutEffect(() => {
    openTab.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [tabs]);

  const { available, run, status, view, invoke } = useScreenActions({
    screen: controls ? screen : null,
    zoom: { scale: zoom?.scale ?? 1, fit: zoom?.fit ?? false, fitWidth: zoom?.fitWidth },
    config: controls?.config,
    link,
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

  const content = [title, id, ...path.map((step) => step.label)].join('\n');
  const fold = useFold(row, content);

  const go: Go = (target, beside) => {
    void (async () => {
      const url = await host.resolveManifest(target);
      if (url === null || url === undefined) {
        host.showError(`No screen for ${target}`);
        return;
      }
      if (beside) host.openWindow(url);
      else host.navigate(url);
    })().catch((err: unknown) => {
      host.showError(err instanceof Error ? err.message : String(err));
    });
  };

  const byId = (ids: readonly string[]) =>
    ids.flatMap((actionId) => available.filter((action) => action.id === actionId));
  const menuActions = byId(MENU_ACTIONS);
  const iconActions = byId(ICON_ACTIONS);
  const pin = controls?.pin;
  const iconsFolded = fold >= 1;
  const pathFolded = fold >= 2 && path.length > 1;
  const zoomFolded = fold >= 3;

  const steps: readonly PageTab[] = pathFolded ? path.slice(-1) : path;
  const above: readonly PageTab[] = pathFolded ? path.slice(0, -1) : [];
  const chipTitle = model !== null ? `Identifier\nmodel ${model}` : 'Identifier';
  const titleTip = [title, detail, id === null && model !== null ? `model ${model}` : undefined]
    .filter((line) => line !== undefined && line !== '')
    .join('\n');

  const pinButton = pin && (
    <button
      type="button"
      className="page-head__icon"
      aria-label={PIN_LABEL}
      aria-pressed={pin.pinned}
      title={pin.pinned ? 'Unpin: remove from Pinned in the sidebar' : 'Pin: keep in the sidebar'}
      onClick={pin.toggle}
    >
      {pin.pinned ? (
        <PinFilled size={16} aria-hidden="true" />
      ) : (
        <Pin size={16} aria-hidden="true" />
      )}
    </button>
  );

  const hasMore =
    menuActions.length > 0 ||
    zoom !== undefined ||
    (iconsFolded && (iconActions.length > 0 || pin !== undefined));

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
                      above.map((step) => (
                        <MenuItem
                          key={step.path}
                          label={step.label}
                          onClick={(event?: { ctrlKey?: boolean; metaKey?: boolean }) => {
                            close();
                            go(step.path, Boolean(event?.ctrlKey || event?.metaKey));
                          }}
                        />
                      ))
                    }
                  </MenuButton>
                  <ChevronRight className="page-head__sep" size={12} aria-hidden="true" />
                </>
              )}
              {steps.map((step) => (
                <span key={step.path} className="page-head__crumb">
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
            aria-label={NOTES_LABEL}
            title={NOTES_LABEL}
            aria-pressed={notesShown}
            onClick={() => setNotesShown(!notesShown)}
          >
            <Information size={16} aria-hidden="true" />
            <span>
              Notes <span className="page-head__count">{notes}</span>
            </span>
          </button>
        )}
        {zoom && !zoomFolded && <ZoomGroup zoom={zoom} />}
        {!iconsFolded && (iconActions.length > 0 || pinButton) && (
          <div
            className="page-head__actions"
            role="group"
            aria-label="Screen actions"
            data-part="actions"
          >
            {iconActions.map((action) => {
              const Icon = ICONS[action.id] ?? LinkIcon;
              const label = actionLabel(action);
              return (
                <button
                  key={action.id}
                  type="button"
                  className="page-head__icon"
                  aria-label={label}
                  title={label}
                  data-screen-action={action.id}
                  onClick={() => run(action)}
                >
                  <Icon size={16} aria-hidden="true" />
                </button>
              );
            })}
            {pinButton}
          </div>
        )}
        {hasMore && (
          <MenuButton
            label={MORE_LABEL}
            title="More: reload, download, export, print"
            className="page-head__icon page-head__more"
            content={<OverflowMenuHorizontal size={16} aria-hidden="true" />}
          >
            {(close) => (
              <>
                {iconsFolded &&
                  iconActions.map((action) => (
                    <MenuItem
                      key={action.id}
                      label={actionLabel(action)}
                      onClick={() => {
                        close();
                        run(action);
                      }}
                    />
                  ))}
                {iconsFolded && pin && (
                  <MenuItem
                    label={pin.pinned ? 'Unpin' : 'Pin'}
                    onClick={() => {
                      close();
                      pin.toggle();
                    }}
                  />
                )}
                {iconsFolded && (iconActions.length > 0 || pin) && <MenuItemDivider />}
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
                {zoom && menuActions.length > 0 && <MenuItemDivider />}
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
                {zoom && (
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
                const handlers = linkHandlers(go, entry.path);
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
