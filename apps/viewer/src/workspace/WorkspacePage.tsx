// The workspace (/embed/*): a screen tree on the left, a tab strip and the
// dock on the right. tabs.ts's reducer is the single source of truth (the
// layout holder): the open keys, the dock's layout (tiles, their tabs and
// showing tab, sizes) and the focused tile, whose showing tab is `active`.
// Every change to the layout goes through it: a drop, every close, a reopen
// (Recently closed, Undo), a restore, Reset. dockview draws what the holder
// says and nothing else; the URL and storage only mirror it.
//
// This page wires the parts together; each part's rules live with it:
//
//   dock         dock/: the content box holds the dock root (createDock) and
//                the overlay layer (DockOverlay) where the viewer renders every
//                panel itself, once, in strip order; useDockBridge is the one
//                decider between the holder and dockview, useDockPersistence
//                stores the layout. A layout change only rewrites an item's
//                geometry, so a screen never remounts because the layout
//                changed.
//   mount set    mountSet.tsx: which screens stay mounted, and what each
//                showing screen reports (title, zoom, open screen).
//   tool URL     workspaceUrl.ts: only the host's navigate message and its
//                same-origin framed first load carry a query, or a record to
//                open (record/openRecord.ts), on /embed/@<tool>.
//   hand-off     workspaceUrl.ts: the same two alone carry a view and a restore
//                for a screen (record/viewState.ts). They wait here under the
//                tab's key, outside the tabs state and so outside the saved
//                layout, until the mounted screen takes them or the tab closes.
//   tools        tools.ts, TraceTab.tsx: every open tool instance stays
//                mounted while it is open, keyed `<key>:<epoch>:<binding
//                generation>` inside its stable item, and is never moved (a
//                moved iframe reloads). The binding generation steps when the
//                data connection's last non-null binding moves to another
//                one, so every tool frame reloads against the new target but
//                one whose view, opened from a record, has no live curve.
//   headers      tileHeaders.tsx: the strip with one tile, a bar per tile from
//                two tiles on, a tool's log menu and Save view in the strip
//                row, and the shortcut relays; dock/WindowMenu.tsx: the one ☰ (⌥M), at the right end
//                of the top-right tile's bar or of the strip row.
//   zoom         per screen, remembered per user: a ZoomStore owned here
//                (ZoomContext.tsx): the display mode once for the viewer and a
//                manual zoom keyed category/id, read by each screen and
//                its tile's bar. A screen opens at its manual zoom, else in
//                the display mode; the latched ?_canopyZoom applies to the
//                URL-named key only, for this page view, and is never stored. Chrome off
//                keeps the app-level zoom: fit page unless ?_canopyZoom asks
//                otherwise, whatever display mode is remembered.
//   push         pushChannel.ts: what the workspace stream announces and
//                pushes; while it does, the manifest and collections polls
//                below stand down.
//   manifest     useWorkspaceManifest.ts: the page's polls. The listing (which
//                screens there are, their titles, the navigation) draws the
//                tree and names the tabs; from a server with the manifest's
//                tree view it is that small view. The whole manifest (where
//                each document is, at which revision) is then fetched only
//                while a screen tab is open; every mounted screen reads it
//                through SharedManifestContext.
//   URL          workspaceUrl.ts: the active tab, written with `replace`
//                only. A URL naming a tool instance that cannot open warns
//                once and is replaced by the active tab's URL; so is any
//                single-segment /embed/<seg> that is not a configured tool.
//   actions      one action host per mounted screen, bound to its tab key:
//                open_display replaces that screen in its own tile, focused or
//                not (tab/window targets append), and refuses tool URLs;
//                close_display closes that tab. A workspace-wide host acts on
//                the active tab. All their errors show in the banner.
//   collections  useCollections.ts owns every collection behaviour; the page
//                places its UI (popover, Quick open, the tree's branches, the
//                ☰ entry, the save dialog outside the dock).
//   views, plot  savedViews.ts, SaveView.tsx, PlotPVsDialog.tsx: their
//                dialogs render here, outside the dock.
//   agent        useWorkspaceSync.ts and workspaceApply.ts: the agent's
//                claim, state report and batches, through one ApplyPort.
//   host         host/: what an embedding host shell takes over
//                (hostCapabilities.ts), its header (useHostHeader.ts), its
//                navigation (useHostNavigation.ts) and the focus exit
//                (FocusSentinels.tsx); docs/host-embedding.md.
//   toasts       write toasts of every screen share one viewport-level column
//                (writeGate/toastHost), outside the dock, beside this page's
//                notification toasts (useToasts.tsx).
//   chrome off   `?_canopyChrome=0` (latched at first render, like
//                `?_canopyZoom`): one tile and no dock; only the showing tab's
//                content, no tree, strip, bars, and no URL or tabs writes.
//   test hook    the dock root carries data-showing (the showing keys, JSON,
//                in strip order), data-layout (the holder's layout, JSON) and
//                canopyDockLayout() (the live api.toJSON()), read-only, for the
//                end-to-end tests; nothing else is exposed.
//
// Workspace chrome uses no <main>: ScreenPage's <main> (the zoom scroller)
// stays the page's only one.

import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { useHref, useLocation, useNavigate } from 'react-router-dom';
import type { DockviewApi } from 'dockview-core';
import { ActionHostContext } from '@slaclab/canopy-screen-runtime';
import type { CorrelationHost } from '@slaclab/canopy-screen-runtime';
import { listedDocumentPath } from '../api.js';
import type { ListedScreen, ScreenListing } from '../api.js';
import { useViewerActionHost } from '../actionHost.js';
import type { WorkspaceTabs } from '../actionHost.js';
import type { ViewerConfig } from '../config.js';
import { ErrorPanel } from '../ErrorPanel.js';
import { EmbedThemeContext } from '../pages/EmbedPage.js';
import { ZOOM_PARAM, zoomFromParam } from '../pages/ScreenPage.js';
import { PageHeadContext } from '../headControls.js';
import type { PageHeadSource, ScreenHistory } from '../headControls.js';
import { refusalTitle } from '../macros.js';
import { SCREEN_ACTIONS, availableActions, copyLinkAction } from '../screenActions/actions.js';
import { copyText } from '../screenActions/clipboard.js';
import { PIN_LABEL, PIN_TITLE, UNPIN_LABEL, UNPIN_TITLE } from '../PageHead.js';
import { isMac, shortcutBindings, useShortcuts } from '../screenActions/shortcuts.js';
import type { ScreenAction, ScreenActionContext, ScreenTarget } from '../screenActions/types.js';
import { useToolLog } from '../screenActions/logTool.js';
import { ScreenVerbRegistry, useScreenVerbs } from '../screenActions/useScreenActions.js';
import { getShowSubScreens, setShowSubScreens, useShowSubScreens } from '../screenList.js';
import { placeTooltip, usePlaces } from '../screenPlaces.js';
import { getHoverDetails, setHoverDetails, useHoverDetailsShown } from '../hoverDetails.js';
import { publishScreenStatus } from '../screenStatus.js';
import { hasReservedMacro } from '../macros.js';
import { publishScreenRecord } from '../record/publish.js';
import type { ScreenHandoff, ShownRecord } from '../record/viewState.js';
import { useBackendBadge } from '../services.js';
import { createPushChannel } from '../pushChannel.js';
import { PREFETCH_TTL_MS, prefetchScreenDocument } from '../screenDocuments.js';
import { SharedManifestContext } from '../useManifestPoll.js';
import type { SharedManifest } from '../useManifestPoll.js';
import { ZoomStore, useKeyedZoom, useZoom } from '../ZoomContext.js';
import type { ZoomState } from '../ZoomContext.js';
import { stepZoom } from '../zoom.js';
import { armAgentGuard, isOperatorBusy, onBusyChange } from '../writeGate/guard.js';
import { createGateRegistry } from '../writeGate/machineToasts.js';
import {
  MachineGatesContext,
  MachineToasts,
  WriteToastColumn,
  pinLiveToasts,
} from '../writeGate/toastHost.js';
import { resolveViewDrop } from './browserDrop.js';
import { memberKey, resolveMember } from './collections.js';
import type { Member, MemberKey } from './collections.js';
import { CollectionsPopover, openCollections } from './CollectionsPopover.js';
import { deriveConnectionHealth } from './connectionHealth.js';
import { PlotPVsDialog } from './PlotPVsDialog.js';
import { MAX_PLOT_PVS, addPVQuery, correlationQuery, plotQuery } from './plotPVs.js';
import { QuickOpen, openQuickOpen } from './QuickOpen.js';
import {
  SaveCollectionDialog,
  finishSave,
  focusCollectionsTrigger,
  stripMembers,
} from './SaveCollection.js';
import { SaveViewButton, SaveViewDialog } from './SaveView.js';
import { useSavedViews } from './savedViews.js';
import type { SavedView } from './savedViews.js';
import { useDraftAnnotations } from './draftAnnotations.js';
import { DRAFTS_CATEGORY, ScreenTree } from './ScreenTree.js';
import type { ToolEntry } from './ScreenTree.js';
import { TabStrip, isReopenClosedShortcut } from './TabStrip.js';
import type { StripRects, TabStripTab } from './TabStrip.js';
import { tabPlaces } from './places.js';
import { TargetBadge } from './TargetBadge.js';
import { toolActionsStore, useToolActions } from './toolActionsStore.js';
import type { ToolOpened } from './toolFrames.js';
import { TraceTab } from './TraceTab.js';
import { OPEN_PARAM, screenMemberOfKey, useCollections } from './useCollections.js';
import type { Collection } from './useCollections.js';
import { LAYOUT_RESET, ToastContext, ToastRegion, useOfferUndo, useToasts } from './useToasts.js';
import type { OfferUndo } from './useToasts.js';
import { useWorkspaceSync } from './useWorkspaceSync.js';
import { ScreenReadiness, createBatchApplier, highlightTouched } from './workspaceApply.js';
import type { ApplyPort } from './workspaceApply.js';
import { buildState } from './workspaceState.js';
import type { BatchEvent } from './workspaceSync.js';
import { WorkspaceSidebar } from './WorkspaceSidebar.js';
import {
  KEEP_MOUNTED,
  MountedScreen,
  mountedScreens,
  showingKeys,
  tilesOf,
  useScreenReports,
} from './mountSet.js';
import { LogMenu, TileRunners, barPlacement } from './tileHeaders.js';
import { useWorkspaceManifest } from './useWorkspaceManifest.js';
import { reportPageReady } from './host/pageReady.js';
import {
  framedBySameOrigin,
  keyForUrl,
  hostTabOf,
  hostTabOutcome,
  screenHandoffOf,
  urlForKey,
  urlMacroRefusal,
} from './workspaceUrl.js';
import { createDock } from './dock/createDock.js';
import { DockOverlay, DockOverlayItem } from './dock/DockOverlay.js';
import { DropPreview } from './dock/DropPreview.js';
import { tileIdsOf, tileOf } from '@slaclab/canopy-dock-engine';
import type { Layout } from '@slaclab/canopy-dock-engine';
import {
  TileBarPortals,
  createTileHeaderActions,
  createTileHeaderRegistry,
  dockDragStart,
} from './dock/tabAdapter.js';
import type { TileHeaderEntry } from './dock/tabAdapter.js';
import { TileActions, TileBar } from './dock/TileBar.js';
import { isViewDrag, useDockBridge } from './dock/useDockBridge.js';
import type { BrowserDrag } from './dock/useDockBridge.js';
import { planDockLoad, useDockPersistence } from './dock/useDockPersistence.js';
import { focusTilePanel, tabPlacement } from './dock/useTileFocus.js';
import { useMaximizedTile } from './dock/useTileRect.js';
import { OPEN_BESIDE } from './dock/TabMenu.js';
import type { TabMenuItem } from './dock/TabMenu.js';
import {
  WindowMenu,
  closedTitles,
  isWindowMenuShortcut,
  topRightTile,
  windowMenuShortcutLabel,
} from './dock/WindowMenu.js';
import type { ClosedGroupItem } from './dock/WindowMenu.js';
import { FocusSentinels } from './host/FocusSentinels.js';
import type { HeaderActionContext } from './host/headerActions.js';
import type { HeaderInput, HeaderTab } from './host/headerComposer.js';
import { HostCapabilitiesContext, useHostCapabilities } from './host/hostCapabilities.js';
import { useHostHeader } from './host/useHostHeader.js';
import { useHostNavigation } from './host/useHostNavigation.js';
import {
  EMPTY_TABS,
  TRACE_KEY,
  canOpen,
  firstOpenKey,
  hasStoredTabs,
  instancesOf,
  mintClosedId,
  mruInstance,
  parseTabKey,
  readTabs,
  recordKeys,
  reopenClosed,
  shownQuery,
  stepTabs,
  tabsReducer,
  toolProblem,
  viewInstance,
  withShownQueries,
  writeTabs,
} from './tabs.js';
import type {
  ClosedAction,
  ClosedBy,
  CloseInfo,
  OpenMode,
  SavedTab,
  TabsAction,
  TabsState,
} from './tabs.js';
import {
  DEFAULT_TOOL,
  MAX_TOOL_INSTANCES,
  TOOLS,
  configuredTools,
  instanceLabel,
  isToolKey,
  onlyViewerParams,
  toolConfig,
  toolLabel,
  toolOf,
  toolSpec,
  toolKey,
  withChannels,
} from './tools.js';
import './workspace.css';
import './dock/dock-theme.css';

/** How long a bar says "Saved …" after a save. */
const SAVED_STATUS_MS = 2500;

/** Reserved query parameter: `0` renders the active tab without chrome. */
export const CHROME_PARAM = '_canopyChrome';

/** An agent command has committed once the page has rendered nothing for this long ... */
const SETTLE_QUIET_MS = 16;
/** ... or after this many such waits. */
const SETTLE_ROUNDS = 10;

/**
 * Reset layout: every tile of `layout`, tabs and showing tab
 * kept, as an equal column of one row; null when there is nothing to lay out.
 */
export function resetTiles(layout: Layout | null): Layout | null {
  const tiles = tilesOf(layout).map(({ tile, tabs, showing }) => ({ tile, tabs, showing }));
  if (tiles.length < 2) return null;
  return { split: 'row', items: tiles.map((t) => ({ ...t, size: 1 / tiles.length })) };
}

/** An agent's open_set members as the unlisted collection Open all opens. */
function agentSet(members: readonly Member[]): Collection {
  return {
    source: 'personal',
    ref: 'agent:open_set',
    id: 'open_set',
    name: 'The agent’s set',
    members: [...members],
    layout: null,
    default: false,
  };
}

/**
 * The dock's live-region text for a panel event. dockview narrates every
 * panel add and remove; the open path re-places panels that stay open, which
 * left "<open tab> closed" in the status region. A close of a tab that is still
 * open says nothing, and open/close name the tab by its title, not its raw key
 * (`@trace`). Other events keep dockview's default (undefined).
 */
export function dockAnnouncement(
  event: { kind: string; panel: { id: string } },
  openKeys: readonly string[],
  titleOf: (key: string) => string
): string | null | undefined {
  const key = event.panel.id;
  if (event.kind === 'open') return `${titleOf(key)} opened`;
  if (event.kind === 'close') return openKeys.includes(key) ? null : `${titleOf(key)} closed`;
  return undefined;
}

/**
 * Rendered with the error panel of an active tab whose screen the manifest
 * lacks: that panel is what the page shows for its screen (screenStatus.ts).
 */
function MissingScreenStatus() {
  useEffect(() => publishScreenStatus('failed'), []);
  return null;
}

/** The screen a tab key shows, 'category/id' without its macros. */
function tabScreen(key: string): string {
  const q = key.indexOf('?');
  return q < 0 ? key : key.slice(0, q);
}

function findEntry<S extends ListedScreen>(
  manifest: { screens: readonly S[] } | null,
  key: string
): S | undefined {
  const parsed = parseTabKey(key);
  if (!manifest || !parsed || parsed.kind !== 'screen') return undefined;
  return manifest.screens.find((s) => s.category === parsed.category && s.id === parsed.id);
}

/**
 * A tool instance's title: its loaded view's name, else the name of the
 * member it was opened from or saved as, else its label (+ " <n>").
 */
function toolTitle(state: TabsState, views: readonly SavedView[], key: string): string {
  const instance = state.instances[key];
  const view = instance?.view;
  const name = view ? views.find((v) => v.id === view)?.name : undefined;
  return name ?? (state.titles?.[key] || instanceLabel(key));
}

function tabTitle(
  manifest: ScreenListing | null,
  key: string,
  state: TabsState,
  views: readonly SavedView[]
): string {
  if (isToolKey(key)) return toolTitle(state, views, key);
  // A screen showing a named member is titled by that name.
  const named = state.titles?.[key];
  if (named !== undefined) return named;
  const entry = findEntry(manifest, key);
  if (entry) return entry.title;
  const parsed = parseTabKey(key);
  return parsed && parsed.kind === 'screen' ? parsed.id : key;
}

export interface WorkspacePageProps {
  /** Absolute screens base URL (manifest.json and screens/**). */
  screensBaseUrl: string;
  /** The viewer config; each tool's entry (`trace`, `correlation`) enables its tabs. */
  config?: Readonly<Partial<ViewerConfig>>;
}

/**
 * The generation of the data connection's binding: 0 at first, stepped each
 * time the last non-null binding (config.json, then heartbeats) changes from
 * one non-null value to another. Null to a first binding does not step it: a
 * page whose config.json served no binding had no target for its tool frames
 * to leave. Always 0 without a badge store (mock, fixture, no provider).
 */
function useBindingGeneration(): number {
  const binding = useBackendBadge()?.lastBinding ?? null;
  const [seen, setSeen] = useState({ binding, generation: 0 });
  if (binding === seen.binding) return seen.generation;
  // State from the previous render (React's derived-state pattern).
  const next = {
    binding,
    generation: seen.binding === null ? seen.generation : seen.generation + 1,
  };
  setSeen(next);
  return next.generation;
}

/**
 * The binding generation the frame of a tool tab is keyed with: the present
 * one, or the one it had, for a tab with a record whose view had no live curve
 * when the binding moved. That view does not depend on the target, so its frame stays.
 */
function useFrameGeneration(instances: TabsState['instances']): (key: string) => number {
  const generation = useBindingGeneration();
  const [seen, setSeen] = useState<{
    generation: number;
    stayed: Readonly<Record<string, number>>;
  }>({ generation, stayed: {} });
  let next = seen;
  if (generation !== seen.generation) {
    // State from the previous render, as in useBindingGeneration.
    const stayed = Object.entries(instances)
      .filter(([, { record, live }]) => record !== undefined && live === false)
      .map(([key]) => [key, seen.stayed[key] ?? seen.generation]);
    next = { generation, stayed: Object.fromEntries(stayed) as Record<string, number> };
    setSeen(next);
  }
  return (key) => next.stayed[key] ?? next.generation;
}

const NO_VIEWS: readonly SavedView[] = [];

/** The zoom state a latched ?_canopyZoom value stands for. */
function latchedZoom(value: 'width' | 'fit' | number): ZoomState {
  return typeof value === 'number' ? { mode: 'manual', scale: value } : { mode: value, scale: 1 };
}

const NO_BINDINGS: ReadonlyMap<string, ScreenAction> = new Map();

/** Warns when `url` is a screen URL whose macros are refused; true when it is. */
function warnRefusedMacros(url: string): boolean {
  const refusal = urlMacroRefusal(url);
  if (refusal === null) return false;
  console.warn(`Workspace: macros not accepted (${refusal.detail}); ignoring ${url}.`);
  return true;
}

/** The hand-offs waiting for their tab's screen, by tab key. */
type PendingHandoffs = Readonly<Record<string, ScreenHandoff>>;

/** `pending` without the hand-offs of `keys` (`pending` itself when it has none). */
function withoutHandoffs(pending: PendingHandoffs, keys: readonly string[]): PendingHandoffs {
  if (!keys.some((key) => key in pending)) return pending;
  return Object.fromEntries(Object.entries(pending).filter(([key]) => !keys.includes(key)));
}

/** `member` ({ref, macros?}) without its ref when a macro has a reserved name. */
function checkedMember(member: unknown): unknown {
  if (typeof member !== 'object' || member === null) return member;
  const { ref, ...rest } = member as Record<string, unknown>;
  return ref !== undefined && hasReservedMacro(rest.macros) ? rest : member;
}

/**
 * `batch` with every screen that carries a `_canopy` macro (open's, a drop's
 * new one, an open_set member) stripped of its ref: the precheck then refuses
 * the command `invalid_args`, where the tab key alone would drop the macro and
 * open the screen as if it had not been asked for.
 */
function refusingReservedMacros(batch: BatchEvent): BatchEvent {
  const commands = batch.commands.map((command) => {
    const { args } = command;
    if (args === undefined) return command;
    const next = { ...(checkedMember(args) as Record<string, unknown>) };
    const source = next.source as { new?: unknown } | null | undefined;
    if (typeof source === 'object' && source !== null && 'new' in source) {
      next.source = { ...source, new: checkedMember(source.new) };
    }
    if (Array.isArray(next.members)) next.members = next.members.map(checkedMember);
    return { ...command, args: next };
  });
  return { ...batch, commands };
}

export function WorkspacePage({ screensBaseUrl, config }: WorkspacePageProps) {
  const location = useLocation();
  const navigate = useNavigate();
  // useHref('/') is the router basename (`/` when there is none).
  const basename = useHref('/');
  const trace = config?.trace;
  const tools = useMemo(() => configuredTools(config), [config]);
  const urlKey = keyForUrl(location.pathname + location.search);

  // Latched at first render: later URL writes drop the reserved parameters.
  const [latched] = useState(() => {
    const params = new URLSearchParams(location.search);
    return {
      chrome: params.get(CHROME_PARAM) !== '0',
      zoom: zoomFromParam(params.get(ZOOM_PARAM)),
      // The deep link the collections hook runs once the dock is laid out.
      open: params.get(OPEN_PARAM),
    };
  });
  const chrome = latched.chrome;
  // What the host takes over (hostCapabilities.ts); everything below reads it.
  const capabilities = useHostCapabilities();
  const { headerOwnedByHost, homeOnFirstOpen } = capabilities;
  // The record of the focused tile's showing tab, null while that is a tool
  // tab or nothing is open: the screen tab registers itself (ScreenPage).
  useEffect(publishScreenRecord, []);

  // A first visit (nothing stored this session) on a bare /embed/ opens the
  // data browser (with homeOnFirstOpen, the home screen once the manifest is
  // in); a session whose tabs were all closed stays empty. The stored dock
  // layout is read here, once: a reload reconciles it
  // against the session's tabs, a new session reopens its stored panels.
  // The restored keys (the stored tabs) and the URL's key are latched too:
  // Recent records the URL's screen at mount only when restore did not bring
  // it back (a fresh `src` navigation, not a reload).
  // The host's first load of a tool URL with a query or a record brings its own
  // tab, so no data browser joins it unless it is refused. On any other load
  // both are ignored (toolUrlOf says why).
  const [{ initial, restoredKeys, mountUrlKey, mountNotice }] = useState(() => {
    const stored = chrome ? readTabs(basename) : EMPTY_TABS;
    const handed = framedBySameOrigin() ? hostTabOf(location.pathname + location.search) : null;
    const plan = (key: string | null, suppressFirstVisit: boolean) =>
      planDockLoad({
        chrome,
        basename,
        stored,
        urlKey: key,
        tools,
        newSession: !hasStoredTabs(basename),
        suppressFirstVisit,
        homeOnFirstOpen,
        // Chrome off: one tile, no dock; the reducer refuses drops and arrangements.
        ...(chrome ? {} : { oneTile: true }),
      });
    // A deep link brings its own members: no data browser joins them.
    const deepLink = latched.open !== null;
    let loaded = plan(handed === null ? urlKey : null, deepLink || handed !== null);
    let toolNotice: string | null = null;
    if (handed !== null) {
      const outcome = hostTabOutcome(
        withShownQueries(loaded.state),
        handed,
        tools,
        toolConfig(config, handed.tool)?.query,
        Date.now()
      );
      if ('notice' in outcome) {
        toolNotice = outcome.notice;
        loaded = plan(null, deepLink);
      } else {
        loaded = { ...loaded, state: tabsReducer(loaded.state, outcome.action) };
      }
    }
    return {
      initial: loaded,
      restoredKeys: stored.keys,
      // Without chrome nothing is stored, so a reload cannot be told apart: no record.
      mountUrlKey: chrome ? urlKey : null,
      mountNotice: toolNotice,
    };
  });
  const [state, dispatch] = useReducer(tabsReducer, initial.state);
  const frameGeneration = useFrameGeneration(state.instances);

  const [handoffs, setHandoffs] = useState<PendingHandoffs>(() => {
    const first = framedBySameOrigin()
      ? screenHandoffOf(location.pathname + location.search)
      : null;
    return first === null ? {} : { [first.key]: first.handoff };
  });
  const onHandoffTaken = useCallback(
    (key: string, handoff: ScreenHandoff) =>
      setHandoffs((prev) => (prev[key] === handoff ? withoutHandoffs(prev, [key]) : prev)),
    []
  );

  const warned = useRef(false);
  useEffect(() => {
    if (warned.current) return;
    warned.current = true;
    for (const warning of initial.warnings) console.warn(`Workspace: ${warning}`);
  }, [initial]);

  // Zoom (chrome): per screen. The latched ?_canopyZoom is latched (in
  // memory, never stored) on the URL-named key before the first render reads
  // it, ahead of everything remembered; other keys read theirs or the display mode.
  const [zoomStore] = useState(() => {
    const store = new ZoomStore(basename);
    if (chrome && latched.zoom !== null && urlKey !== null) {
      store.latch(urlKey, latchedZoom(latched.zoom));
    }
    return store;
  });
  // Without chrome: the app-level zoom, latched once before the first paint.
  const appZoom = useZoom();
  const { latch: appLatch } = appZoom;
  useLayoutEffect(() => {
    if (chrome || latched.zoom === null) return;
    appLatch?.(latchedZoom(latched.zoom));
  }, [chrome, latched, appLatch]);

  // Mirror the tabs into sessionStorage (keyed by the mount) and the active
  // tab into the URL.
  const here = location.pathname + location.search;
  useEffect(() => {
    if (!chrome) return;
    writeTabs(state, basename);
  }, [basename, chrome, state]);
  // useNavigate's identity follows the location, so it is read through a ref:
  // only a tab change writes the URL (else a URL the workspace did not write
  // would be overwritten before its tab opens, and the two would ping-pong).
  const navigateRef = useRef(navigate);
  useLayoutEffect(() => {
    navigateRef.current = navigate;
  }, [navigate]);
  // The router's location reaches a render only after a write lands, so two
  // focus changes in quick succession (a press that focuses a tile, then its
  // × that closes it) would compare the second target against a stale
  // `here` and skip the write, and the late echo of the first write would
  // then read as a navigation to a tab the workspace has just left. The URL
  // last written or seen is kept here, and every write is queued until the
  // router reports it back, so an echo of the workspace's own write is never
  // taken for an outside navigation.
  const knownUrl = useRef(here);
  const ownWrites = useRef<string[]>([]);
  useLayoutEffect(() => {
    knownUrl.current = here;
  }, [here]);
  const writeUrl = useCallback((target: string) => {
    knownUrl.current = target;
    ownWrites.current.push(target);
    void navigateRef.current(target, { replace: true });
  }, []);
  useEffect(() => {
    if (!chrome) return;
    const target = urlForKey(state.active);
    if (target !== knownUrl.current) writeUrl(target);
  }, [chrome, state.active, writeUrl]);

  // The latest state, for effects and callbacks that must not re-run on it.
  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Back to the active tab's URL (the URL is otherwise written only when the
  // active tab changes). Without chrome the workspace writes no tab URL: a
  // refused URL falls back to /embed/ with its query.
  const restoreUrl = useCallback(() => {
    if (chrome) {
      writeUrl(urlForKey(stateRef.current.active));
    } else {
      void navigateRef.current(
        { pathname: '/embed/', search: window.location.search },
        {
          replace: true,
        }
      );
    }
  }, [chrome, writeUrl]);

  // A URL the workspace did not write (a link, a host navigation) opens its
  // tab; a tool instance that cannot open, or a screen URL whose macros the
  // hub would refuse (macros.ts), warns and restores the URL.
  const lastUrlKey = useRef(urlKey);
  useEffect(() => {
    warnRefusedMacros(here);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Recent's choke point, set once the collections hook exists (below).
  const recordUrlOpen = useRef<(key: string) => void>(() => {});
  /** Opens the tab `key` of a URL the workspace did not write. */
  const openUrlKey = useCallback(
    (key: string) => {
      // An outside navigation (a link, a host or agent open) is history (Recent).
      recordUrlOpen.current(key);
      const now = stateRef.current;
      if (key === now.active) return;
      if (key.startsWith('@')) {
        const problem =
          toolProblem(key, tools) ??
          (canOpen(now, key)
            ? null
            : `At most ${MAX_TOOL_INSTANCES} ${toolLabel(toolOf(key)!)} tabs`);
        if (problem !== null) {
          console.warn(`Workspace: ${problem}; ignoring /embed/${key}.`);
          restoreUrl();
          return;
        }
      }
      dispatch({ type: 'open', key, mode: 'append' });
    },
    [restoreUrl, tools]
  );
  useEffect(() => {
    if (urlKey === lastUrlKey.current) {
      // A write that only dropped a tool URL's query still comes back as our own.
      const same = ownWrites.current.indexOf(here);
      if (same >= 0) ownWrites.current.splice(0, same + 1);
      return;
    }
    lastUrlKey.current = urlKey;
    const echo = ownWrites.current.indexOf(here);
    if (echo >= 0) {
      // The workspace's own write coming back (earlier unseen ones are dropped
      // with it). A stale one, with no later write still in flight, is put right.
      ownWrites.current.splice(0, echo + 1);
      if (urlKey !== state.active && ownWrites.current.length === 0) restoreUrl();
      return;
    }
    if (urlKey === null) {
      if (warnRefusedMacros(here)) restoreUrl();
      return;
    }
    openUrlKey(urlKey);
    // The key too: a navigation to the URL already shown also reports a write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlKey, here, location.key]);

  // Refused at mount: with chrome the active tab's URL is written anyway;
  // without it, of the URL's query only the viewer's own parameters stay.
  useEffect(() => {
    if (chrome || mountNotice === null) return;
    const kept = onlyViewerParams(window.location.search.slice(1));
    void navigateRef.current(
      { pathname: '/embed/', search: kept === '' ? '' : `?${kept}` },
      { replace: true }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A single-segment /embed/<seg> that is not a configured tool names no tab
  // (a category alone, a tool not served here): back to the active tab's URL,
  // on mount and whenever the URL changes to one — keyForUrl is null for
  // both /embed/ and /embed/SR, so the urlKey effect never sees that change.
  const pathname = location.pathname;
  useEffect(() => {
    const single = /^\/embed\/([^/]+)\/?$/.exec(pathname);
    if (!single) return;
    const key = keyForUrl(pathname);
    if (key !== null && toolProblem(key, tools) === null) return;
    restoreUrl();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // What the workspace stream pushes (pushChannel.ts): told by the sync below,
  // read by the manifest and collections loops, which then stop polling.
  const push = useMemo(() => createPushChannel(), []);
  const collectionsPush = useMemo(() => push.source('collections'), [push]);
  // `manifest` is the listing: every reader below needs only which screens
  // there are and their titles. Where a screen's document is, and at which
  // revision, is in the whole manifest, wanted while a screen tab is open.
  const screenOpen = useMemo(
    () => state.keys.some((key) => parseTabKey(key)?.kind === 'screen'),
    [state.keys]
  );
  // A pressed row wants it too, for as long as a started fetch is kept: the
  // click that follows opens the tab, which then wants it for itself.
  const [intentWanted, setIntentWanted] = useState(false);
  const {
    listing: manifest,
    status: listingStatus,
    manifest: wholeManifest,
    refetch: refetchManifest,
  } = useWorkspaceManifest(screensBaseUrl, {
    channel: push,
    wholeWanted: screenOpen || intentWanted,
  });
  // The host's loading indicator over this tile ends on the first outcome.
  useEffect(() => {
    if (listingStatus !== 'loading') reportPageReady(listingStatus);
  }, [listingStatus]);
  // A tree row was pressed: its screen's document is asked for now, and the
  // ScreenPage the click mounts takes that request (screenDocuments.ts). A
  // screen already open is not fetched again for it. With no screen open
  // there may be no whole manifest to name the document: the document is
  // then asked for at the path its listing entry implies, and the whole
  // manifest in the same moment, so the page the click mounts waits for
  // neither longer than for the slower of the two.
  const intent = useRef({ listing: manifest, manifest: wholeManifest, keys: state.keys });
  useLayoutEffect(() => {
    intent.current = { listing: manifest, manifest: wholeManifest, keys: state.keys };
  });
  /** Lets the whole manifest go again when the press opened nothing. */
  const intentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onScreenIntent = useCallback(
    (key: string) => {
      const { listing, manifest: whole, keys } = intent.current;
      if (keys.includes(key)) return;
      const entry = findEntry(whole, key);
      if (entry !== undefined) {
        if (entry.kind === 'ir') prefetchScreenDocument(screensBaseUrl, entry.path, entry.rev);
        return;
      }
      const listed = findEntry(listing, key);
      if (listed?.kind !== 'ir') return;
      prefetchScreenDocument(screensBaseUrl, listedDocumentPath(listed));
      if (intentTimer.current !== null) clearTimeout(intentTimer.current);
      intentTimer.current = setTimeout(() => {
        intentTimer.current = null;
        setIntentWanted(false);
      }, PREFETCH_TTL_MS);
      setIntentWanted(true);
    },
    [screensBaseUrl]
  );
  useEffect(
    () => () => {
      if (intentTimer.current !== null) clearTimeout(intentTimer.current);
    },
    []
  );
  const sharedManifest = useMemo<SharedManifest>(
    () => ({ base: screensBaseUrl, manifest: wholeManifest }),
    [screensBaseUrl, wholeManifest]
  );

  // The home screen on a first open (homeOnFirstOpen): a never-stored base
  // path opened nothing at mount. When the first manifest arrives and nothing is open yet, open the
  // configured home, else the first screen of the tree, else nothing —
  // through the reducer, so Recent records nothing. One shot.
  const pendingHome = useRef(initial.pendingHome === true);
  const homeScreen = config?.home?.screen;
  useEffect(() => {
    if (!pendingHome.current || manifest === null) return;
    pendingHome.current = false;
    if (state.keys.length > 0) return;
    const key = firstOpenKey(manifest.screens, homeScreen);
    if (key !== null) dispatch({ type: 'open', key, mode: 'append' });
  }, [manifest, homeScreen, state.keys.length]);

  // The action host drives the reducer; it reads these through a ref.
  const activeRef = useRef(state.active);
  useLayoutEffect(() => {
    activeRef.current = state.active;
  }, [state.active]);
  // The tabs an action host drives: bound to tab `tile` (a screen's own
  // host), or with null to whichever tab is active (the workspace-wide one).

  // The one close path: every close, from the strip, a tile bar, a
  // screen's own close action or a workspace command, goes through the
  // reducer, which records its group with an id and its closer, and offers it
  // for Undo as the one toast. offerUndo is created further down; it is read
  // through a ref here.
  const offerUndoRef = useRef<OfferUndo>(() => {});
  const closeTabs = useCallback(
    (
      keys: readonly string[],
      make: (closed: CloseInfo) => TabsAction,
      closedBy: ClosedBy = 'you'
    ): string | null => {
      const now = stateRef.current;
      const closing = now.keys.filter((k) => keys.includes(k));
      if (closing.length === 0) return null;
      const id = mintClosedId(now.closedStack);
      dispatch(make({ id, closedBy }));
      setHandoffs((prev) => withoutHandoffs(prev, closing));
      offerUndoRef.current(id, closing.length);
      return id;
    },
    []
  );
  // PVs a screen hands over to plot (a device's "Open in Trace") take the
  // "Plot in Data Browser" path; the handler is defined further down.
  const plotPVsRef = useRef<(pvs: readonly string[]) => void>(() => {});
  // A PV's right-click menu: one more PV for the data browser, and the
  // correlation plot. The X picked there is the workspace's, so a pick on one
  // screen serves a Y on another; it is not kept across a reload.
  const addToPlotRef = useRef<(pv: string) => void>(() => {});
  const plotYRef = useRef<(pv: string) => void>(() => {});
  // The page's notice line, for a screen action the URL intake refuses; set
  // once the notice state exists below.
  const noticeRef = useRef<(notice: string) => void>(() => {});
  const correlationX = useRef<string | null>(null);
  const correlation = useMemo<CorrelationHost>(
    () => ({
      x: () => correlationX.current,
      pickX: (pv) => {
        correlationX.current = pv;
      },
      plotY: (pv) => plotYRef.current(pv),
    }),
    []
  );
  // The dock, for a screen's maximize_display; set once the dock exists below.
  const dockApiRef = useRef<DockviewApi | null>(null);
  const tabsFor = useCallback(
    (tile: string | null): WorkspaceTabs => ({
      plotPVs: (pvs: readonly string[]) => plotPVsRef.current(pvs),
      addToPlot: (pv: string) => addToPlotRef.current(pv),
      correlation,
      open: (url: string, mode: OpenMode) => {
        // A display whose macros the URL intake refuses opens nothing and
        // says why, as the standalone screen page does.
        const refusal = urlMacroRefusal(url);
        if (refusal !== null) {
          console.warn(`Workspace: macros not accepted (${refusal.detail}); ignoring ${url}.`);
          noticeRef.current(`${refusalTitle(refusal)}: ${refusal.detail}`);
          return;
        }
        const key = keyForUrl(url);
        // A screen action never opens a tool: that would bypass the opening
        // rules and the instance cap.
        if (key === null || key.startsWith('@')) {
          console.warn(`Workspace: no tab for ${url}`);
          return;
        }
        // A replace targets the action host's own tab when it is open, else
        // the focused tile; never another open screen.
        const target = mode === 'replace' && tile !== null ? tile : undefined;
        dispatch(
          target === undefined ? { type: 'open', key, mode } : { type: 'open', key, mode, target }
        );
      },
      close: () => {
        if (tile === null) {
          const focused = stateRef.current.active;
          if (focused !== null) closeTabs([focused], (closed) => ({ type: 'closeActive', closed }));
        } else {
          closeTabs([tile], (closed) => ({ type: 'close', key: tile, closed }));
        }
      },
      // A screen's maximize_display maximizes its own tile (dockview's group
      // maximize); without a dock, or for a tab not in a tile, nothing happens.
      maximize: () => {
        const api = dockApiRef.current;
        const key = tile ?? activeRef.current;
        const panel = key === null ? undefined : api?.getPanel(key);
        if (api && panel) api.maximizeGroup(panel);
      },
      currentPathname: () => {
        const key = tile ?? activeRef.current;
        if (key === null || isToolKey(key)) return undefined;
        const url = urlForKey(key);
        const cut = url.indexOf('?');
        return cut === -1 ? url : url.slice(0, cut);
      },
    }),
    [closeTabs, correlation]
  );
  const tabs = useMemo(() => tabsFor(null), [tabsFor]);
  const { host, error, clearError, hostFor } = useViewerActionHost(screensBaseUrl, tabs, {
    plot: trace !== undefined,
    correlation: tools.includes('correlation'),
    detailsUrl: config?.pvDetails?.url,
    valueSetsPath: config?.valueSets?.path,
  });
  const hostForTab = useCallback((key: string) => hostFor(tabsFor(key)), [hostFor, tabsFor]);

  const onOpen = useCallback((key: string, mode: OpenMode) => {
    dispatch({ type: 'open', key, mode });
  }, []);
  const onFocus = useCallback((key: string) => dispatch({ type: 'focus', key }), []);
  const onClose = useCallback(
    (key: string) => void closeTabs([key], (closed) => ({ type: 'close', key, closed })),
    [closeTabs]
  );
  // Close others / close to the right act within the tab's tile (one group).
  const onCloseOthers = useCallback(
    (key: string) => {
      const tile = tileOf(stateRef.current.layout, key);
      if (tile === null) return;
      closeTabs(
        tile.tabs.filter((k) => k !== key),
        (closed) => ({ type: 'closeOthers', key, closed })
      );
    },
    [closeTabs]
  );
  const onCloseToRight = useCallback(
    (key: string) => {
      const tile = tileOf(stateRef.current.layout, key);
      if (tile === null) return;
      closeTabs(tile.tabs.slice(tile.tabs.indexOf(key) + 1), (closed) => ({
        type: 'closeToRight',
        key,
        closed,
      }));
    },
    [closeTabs]
  );
  const onCloseAll = useCallback(
    () => void closeTabs(stateRef.current.keys, (closed) => ({ type: 'closeAll', closed })),
    [closeTabs]
  );
  const onOpenTool = useCallback((tool: string) => dispatch({ type: 'openTool', tool }), []);
  const onNewTool = useCallback((tool: string) => dispatch({ type: 'newInstance', tool }), []);
  const onToolQuery = useCallback(
    (key: string, query: string) => dispatch({ type: 'setQuery', key, query }),
    []
  );
  const onToolLive = useCallback(
    (key: string, live: boolean) => dispatch({ type: 'setLive', key, live }),
    []
  );
  const onToolOpened = useCallback(
    (key: string, record: ShownRecord, opened: ToolOpened) =>
      dispatch({ type: 'recordOpened', key, record, ...opened }),
    []
  );

  // What every showing ScreenPage reported (title, scale, open screen), by tab
  // key; a screen's entry goes when it unmounts.
  const { reported, onTitle, onZoom, onScreen, onDrop } = useScreenReports();
  const active = state.active;

  const { mode, id } = useContext(EmbedThemeContext);
  const activeParsed = active === null ? null : parseTabKey(active);
  const activeIsScreen = activeParsed?.kind === 'screen';
  const missing =
    activeIsScreen && manifest !== null && active !== null && !findEntry(manifest, active);
  // What the embedding host says about the drafts: asked again when the set
  // of drafts changes. Read by the Drafts branch and by the strip above each
  // open draft.
  const draftIds = useMemo(
    () =>
      (manifest?.screens ?? [])
        .filter((entry) => entry.category === DRAFTS_CATEGORY)
        .map((entry) => entry.id)
        .sort()
        .join('\n'),
    [manifest]
  );
  const draftAnnotations = useDraftAnnotations(config?.hostSections, draftIds);
  const onRefreshListing = useCallback(() => void refetchManifest(), [refetchManifest]);
  /** A tab that shows a draft the listing has: the draft strip lies above it. */
  const isDraft = (key: string): boolean => {
    const parsed = parseTabKey(key);
    return (
      parsed?.kind === 'screen' &&
      parsed.category === DRAFTS_CATEGORY &&
      findEntry(manifest, key) !== undefined
    );
  };
  const activeTool = toolOf(active);

  // The keys some tile shows, in strip order: shown, reporting and mounted.
  const showing = useMemo(() => showingKeys(state.keys, state.layout), [state.keys, state.layout]);
  // The screen tabs focused most recently, newest first; with the showing ones
  // they are the screens kept mounted. Long enough to hold KEEP_MOUNTED
  // hidden ones besides the showing; a tab that falls off is forgotten, so a
  // later close never brings an evicted screen back.
  // Updated during render (React's "adjust state on a prop change"), so the
  // switch that changes the active tab already mounts the right screens.
  const [recent, setRecent] = useState<string[]>([]);
  if (active !== null && activeIsScreen && recent[0] !== active) {
    setRecent(
      [active, ...recent.filter((k) => k !== active)].slice(0, KEEP_MOUNTED + showing.length)
    );
  }
  // A screen key the (fresh) manifest lacks: shown as tab-missing, never mounted.
  const isMissing = useCallback(
    (key: string) =>
      manifest !== null && parseTabKey(key)?.kind === 'screen' && !findEntry(manifest, key),
    [manifest]
  );
  // The shared write-toast column (chrome mode) and the screens with a live
  // toast in it: those stay mounted past KEEP_MOUNTED until it is gone.
  const [toastColumn, setToastColumn] = useState<HTMLDivElement | null>(null);
  // The page's write gates, watched by its machine toasts.
  const machineGates = useMemo(() => createGateRegistry(), []);
  // The notification toasts: one store, shown beside the write column.
  const toasts = useToasts();
  const [toastLive, setToastLive] = useState<readonly string[]>([]);
  const onToastsLive = useCallback(
    (key: string, live: boolean) =>
      setToastLive((prev) =>
        live
          ? prev.includes(key)
            ? prev
            : [...prev, key]
          : prev.includes(key)
            ? prev.filter((k) => k !== key)
            : prev
      ),
    []
  );
  const mounted = useMemo(() => {
    const isScreen = (key: string) => parseTabKey(key)?.kind === 'screen' && !isMissing(key);
    return pinLiveToasts(
      mountedScreens(state.keys, showing, recent, isScreen),
      state.keys,
      toastLive,
      isScreen
    );
  }, [state.keys, showing, recent, isMissing, toastLive]);

  // Saved views of every kind (config.views), shared through the server.
  const saved = useSavedViews(config?.views?.path, document.baseURI);
  const views = config?.views === undefined ? NO_VIEWS : saved.views;

  // Each tab with its title; a title two open tabs share gets where each
  // screen is (places.ts), the tooltip the whole path.
  const places = usePlaces();
  const titled = useMemo(
    () => state.keys.map((key) => ({ key, title: tabTitle(manifest, key, state, views) })),
    [state, manifest, views]
  );
  const placed = useMemo(() => tabPlaces(titled, places), [titled, places]);
  const stripTabs: TabStripTab[] = useMemo(
    () =>
      titled.map((tab) => {
        const place = placed.get(tab.key);
        return { ...tab, context: place?.context, tooltip: place?.tooltip };
      }),
    [titled, placed]
  );

  // The focused tile's zoom (chrome), else the app-level one.
  const focusedZoom = useKeyedZoom(zoomStore, active ?? '');
  const zoom = chrome ? focusedZoom : appZoom;

  const own = active === null ? undefined : reported[active];
  // The focused tab's title: what its screen reported, else the strip's.
  const title = active === null ? '' : (own?.title ?? tabTitle(manifest, active, state, views));
  const scale = own?.scale ?? (zoom.mode === 'manual' ? zoom.scale : 1);

  // The URL that reopens the active tab: the workspace URL naming it.
  const activeHref = useHref(urlForKey(active));
  const fit = zoom.mode === 'fit';
  const fitWidth = zoom.mode === 'width';
  const ownScreen = activeIsScreen && !missing ? (own?.screen ?? null) : null;

  // The document's title (which a shell framing the page shows) follows the
  // focused tile's; the page's own comes back when the workspace goes.
  useEffect(() => {
    if (title === '') return;
    const previous = document.title;
    document.title = title;
    return () => {
      document.title = previous;
    };
  }, [title]);
  // The screen whose PVs the "Plot in Data Browser" chooser offers, while open.
  const [plotTarget, setPlotTarget] = useState<ScreenTarget | null>(null);
  const plotInDataBrowser = trace === undefined ? undefined : setPlotTarget;
  const actions = useMemo<ScreenActionContext | undefined>(
    () =>
      ownScreen
        ? {
            screen: ownScreen,
            zoom: { scale, fit, fitWidth },
            config,
            link: new URL(activeHref, window.location.href).href,
            plotInDataBrowser,
          }
        : undefined,
    [ownScreen, scale, fit, fitWidth, config, activeHref, plotInDataBrowser]
  );

  // The one shortcut listener: bound to the focused screen's available
  // actions, which it runs through that tab's head (its relay's runner), so
  // the outcome shows in that head as a click's would. The heads bind none.
  const [runners] = useState(() => new TileRunners());
  // Every mounted screen's head publishes its verbs here, for the host header.
  const [screenVerbs] = useState(() => new ScreenVerbRegistry());
  const shortcutKeys = useMemo(
    () =>
      chrome && actions ? shortcutBindings(availableActions(actions, SCREEN_ACTIONS)) : NO_BINDINGS,
    [chrome, actions]
  );
  const onShortcut = useCallback(
    (action: ScreenAction) => {
      if (active !== null) runners.run(active, action);
    },
    [runners, active]
  );
  useShortcuts(shortcutKeys, onShortcut);

  const [viewError, setViewError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(mountNotice);
  useLayoutEffect(() => {
    noticeRef.current = setNotice;
  }, []);

  const instanceQuery = (key: string): string =>
    shownQuery(state.instances[key], toolConfig(config, toolOf(key) ?? '')?.query);

  // At a tool's instance cap a view loads into the most recently used
  // instance (as the reducer does); the notice names it.
  const capTarget = useCallback(
    (now: TabsState, kind: string): string => {
      const target = mruInstance(now, kind)!;
      setNotice(
        `At most ${MAX_TOOL_INSTANCES} ${toolLabel(kind)} tabs; loaded into ${toolTitle(
          now,
          saved.views,
          target
        )}`
      );
      return target;
    },
    [saved.views]
  );
  const onOpenView = useCallback(
    (view: SavedView, newTab: boolean) => {
      if (!tools.includes(view.kind)) return;
      const now = stateRef.current;
      const showing = newTab ? null : viewInstance(now, view.kind, view.id);
      if (showing === null && instancesOf(now, view.kind).length >= MAX_TOOL_INSTANCES) {
        capTarget(now, view.kind);
      }
      dispatch({ type: 'openView', tool: view.kind, query: view.query, view: view.id, newTab });
    },
    [tools, capTarget]
  );
  // canopy:trace-open from any tool frame: a registered tool and a
  // query valid for it, else ignored; an unconfigured tool gets a notice. It
  // opens a new instance, or at the cap loads into the most recently used.
  const onTraceOpen = useCallback(
    (tool: string, query: string) => {
      const spec = toolSpec(tool);
      if (spec === undefined || !spec.isValidQuery(query)) return;
      if (!tools.includes(tool)) {
        setNotice(`${toolLabel(tool)} is not available here`);
        return;
      }
      const now = stateRef.current;
      if (instancesOf(now, tool).length >= MAX_TOOL_INSTANCES) {
        dispatch({ type: 'load', key: capTarget(now, tool), query, view: null });
      } else {
        dispatch({ type: 'newInstance', tool, query });
      }
    },
    [tools, capTarget]
  );
  // The member keys the Browse tree renders, which alone a drop is trusted
  // for: the set the tree reports (onRenderedKeys), read through a ref so the
  // bridge's options do not churn with it. Empty until the tree reports.
  const renderedKeys = useRef<ReadonlySet<MemberKey>>(new Set());
  const onRenderedKeys = useCallback((keys: ReadonlySet<MemberKey>) => {
    renderedKeys.current = keys;
  }, []);
  // A screen-browser row dragged into the dock: the key its click would reach
  // (resolveMember for a member, which also refuses what the tree does not
  // render, since the payload is the DataTransfer's; resolveViewDrop for a
  // saved view) is resolved at the drag's start and recorded as the dock's
  // `{new: key}` source, so the bridge decides the drop and the reducer
  // places it. A query (a view, a tool member) loads once that drop has
  // changed the layout, so the load finds its instance open where it was
  // dropped instead of opening it into the focused tile; the drag's end
  // forgets a load no drop took.
  const pendingLoad = useRef<{
    key: string;
    load: { query: string; view: string | null };
    atCap?: string;
    layout: Layout | null;
  } | null>(null);
  const onBrowserDragStart = useCallback(
    (drag: BrowserDrag, dataTransfer: DataTransfer | null) => {
      const now = stateRef.current;
      let target: { key: string; load?: { query: string; view: string | null }; atCap?: string };
      if (isViewDrag(drag)) {
        const view = resolveViewDrop(drag.id, { state: now, tools, views: saved.views });
        if (view === null) return;
        target = view;
      } else {
        const resolved = resolveMember(
          drag,
          {
            state: now,
            screens: manifest?.screens ?? null,
            tools,
            renderedKeys: renderedKeys.current,
          },
          { source: 'drop', atCap: 'mru' }
        );
        if (resolved.status !== 'resolved') return;
        target = resolved;
      }
      pendingLoad.current = target.load
        ? {
            key: target.key,
            load: target.load,
            ...(target.atCap !== undefined ? { atCap: target.atCap } : {}),
            layout: now.layout,
          }
        : null;
      dockDragStart({ new: target.key }, dataTransfer);
      const forget = () => {
        document.removeEventListener('dragend', forget, true);
        // A turn later: the drop's own render has run its load by then.
        setTimeout(() => {
          pendingLoad.current = null;
        }, 0);
      };
      document.addEventListener('dragend', forget, true);
    },
    [manifest, tools, saved.views]
  );
  useLayoutEffect(() => {
    const pending = pendingLoad.current;
    if (pending === null || state.layout === pending.layout) return;
    if (!state.keys.includes(pending.key)) return;
    pendingLoad.current = null;
    if (pending.atCap !== undefined) capTarget(state, pending.atCap);
    dispatch({ type: 'load', key: pending.key, ...pending.load });
  }, [state, capTarget]);
  const onRevertView = useCallback((view: SavedView) => {
    const key = viewInstance(stateRef.current, view.kind, view.id);
    if (key !== null) dispatch({ type: 'load', key, query: view.query, view: view.id });
  }, []);
  const { remove: removeView, save: saveView } = saved;
  const onDeleteView = useCallback(
    (view: SavedView) => {
      removeView(view.id).catch((err: unknown) =>
        setViewError(err instanceof Error ? err.message : String(err))
      );
    },
    [removeView]
  );
  const activeView = activeTool === undefined ? null : (state.instances[active!]?.view ?? null);
  const viewsEnabled = config?.views !== undefined;

  // Views whose instance has drifted from them: "Revert to saved".
  const revertable = useMemo(() => {
    const ids = new Set<string>();
    for (const view of views) {
      if (!tools.includes(view.kind)) continue;
      const key = viewInstance(state, view.kind, view.id);
      const cfg = toolConfig(config, view.kind);
      if (key !== null && shownQuery(state.instances[key], cfg?.query) !== view.query) {
        ids.add(view.id);
      }
    }
    return ids;
  }, [views, tools, state, config]);

  // "Plot in Data Browser" targets the most recently used data browser
  // instance (instance 1 when none is open), and keeps that one's time range.
  const plotKey = mruInstance(state, DEFAULT_TOOL) ?? TRACE_KEY;
  const onPlot = useCallback(
    (query: string) => {
      setPlotTarget(null);
      dispatch({ type: 'load', key: plotKey, query, view: null });
    },
    [plotKey]
  );
  // PVs plotted from a screen (`x`: against that one) on an instance opened
  // from a record are added to what it shows, so that the recorded data stays.
  // Only the tool's own report is the whole query of such a tab; before there
  // is one the PVs get a tab of their own. False for an instance without a
  // record. The dialog's plot, which says that it replaces, never comes here.
  const plotOnRecord = (key: string, pvs: readonly string[], x?: string): boolean => {
    const instance = state.instances[key];
    const spec = toolSpec(toolOf(key) ?? '');
    if (instance?.record === undefined || spec === undefined) return false;
    if (instance.query === null) {
      onTraceOpen(spec.id, x === undefined ? plotQuery(pvs) : correlationQuery(x, pvs[0]!));
      return true;
    }
    const query = withChannels(spec, instance.query, pvs, x);
    if (query === null) {
      const what = pvs.length === 1 ? pvs[0]! : `${pvs.length} PVs`;
      setNotice(`${spec.label} has no room for ${what} (at most ${spec.maxPvs}); nothing added`);
    } else if (query === instance.query) {
      dispatch({ type: 'open', key, mode: 'append' });
    } else {
      dispatch({ type: 'load', key, query, view: null, keepRecord: true });
    }
    return true;
  };
  // Every render: the handler reads this render's instances and target.
  useLayoutEffect(() => {
    plotPVsRef.current = (all) => {
      const pvs = all.slice(0, MAX_PLOT_PVS);
      if (!trace || plotOnRecord(plotKey, pvs)) return;
      onPlot(plotQuery(pvs, instanceQuery(plotKey)));
    };
    addToPlotRef.current = (pv) => {
      if (!trace || plotOnRecord(plotKey, [pv])) return;
      const query = addPVQuery(instanceQuery(plotKey), pv);
      if (query === null) setNotice(`The data browser plots at most ${MAX_PLOT_PVS} PVs`);
      else onPlot(query);
    };
    plotYRef.current = (y) => {
      const x = correlationX.current;
      if (x === null || !tools.includes('correlation')) return;
      const open = mruInstance(state, 'correlation');
      if (open !== null && plotOnRecord(open, [y], x)) return;
      dispatch({
        type: 'load',
        key: open ?? toolKey('correlation'),
        query: correlationQuery(x, y, open === null ? '' : instanceQuery(open)),
        view: null,
      });
    };
  });
  const plotDialog = plotTarget ? (
    <PlotPVsDialog
      screen={plotTarget}
      currentQuery={trace ? instanceQuery(plotKey) : ''}
      onPlot={onPlot}
      onClose={() => setPlotTarget(null)}
    />
  ) : null;

  const toolEntries = useMemo<ToolEntry[]>(
    () =>
      TOOLS.filter((tool) => tools.includes(tool.id)).map((tool) => ({
        id: tool.id,
        label: tool.label,
        treeLabel: tool.treeLabel,
        full: instancesOf(state, tool.id).length >= MAX_TOOL_INSTANCES,
      })),
    [tools, state]
  );

  // The dock (chrome only): created once its root is in the DOM, disposed
  // with it. Without chrome there is no dock and the bridge gets no api.
  // Every tile gets one bar (its tabs) and one actions slot (the showing
  // tab's header): the group header actions are set on the api before the
  // first layout, so the first tile already has them.
  const dockRoot = useRef<HTMLDivElement>(null);
  // The dock root as state: the bridge attaches its drop and resize listeners to it.
  const [dockRootEl, setDockRootEl] = useState<HTMLDivElement | null>(null);
  const [dockApi, setDockApi] = useState<DockviewApi | null>(null);
  const [tileHeaders] = useState(() => createTileHeaderRegistry());
  useLayoutEffect(() => {
    const root = dockRoot.current;
    if (!chrome || !root) return;
    const api = createDock(root);
    api.updateOptions(createTileHeaderActions(tileHeaders));
    setDockApi(api);
    setDockRootEl(root);
    return () => {
      setDockApi(null);
      setDockRootEl(null);
      api.dispose();
    };
  }, [chrome, tileHeaders]);
  useLayoutEffect(() => {
    dockApiRef.current = dockApi;
  }, [dockApi]);
  // The tile a screen maximized (dockview's group id), or null: its bar
  // offers the way back, as Esc does. Never part of the persisted layout
  // (useDockPersistence writes the holder's state, which has no maximize).
  const maximizedTile = useMaximizedTile(dockApi);
  // A new panel's title, read through a ref so the bridge's options never churn.
  const titleSource = useRef((key: string) => key);
  useLayoutEffect(() => {
    titleSource.current = (key: string) => tabTitle(manifest, key, state, views);
  });
  const titleOf = useCallback((key: string) => titleSource.current(key), []);
  // The dock's live region never says "<open tab> closed".
  useLayoutEffect(() => {
    dockApi?.updateOptions({
      getAnnouncement: (event) => dockAnnouncement(event, stateRef.current.keys, titleOf),
    });
  }, [dockApi, titleOf]);
  // The one decider: it applies the holder's layout to the dock (the mount's
  // too, once the api exists; never while a drag is live), turns drops into
  // `drop` and sash moves and dock size changes into `resized`.
  const bridge = useDockBridge(dockApi, state, dispatch, { root: dockRootEl, titleOf });
  // The window's side of canopy_mcp's workspace hub (chrome only, and only
  // when config.json advertises it): claim, stream, and the throttled state report.
  // The state is built at send time from the latest values.
  const syncState = useRef(() =>
    buildState({ tabs: stateRef.current, zoomOf: (key) => zoomStore.get(key) })
  );
  useLayoutEffect(() => {
    syncState.current = () =>
      buildState({
        tabs: withShownQueries(stateRef.current),
        zoomOf: (key) => zoomStore.get(key),
        labelOf: (key) => titleSource.current(key),
        defaultQueryOf: (tool) => toolConfig(config, tool)?.query,
      });
  });
  // The apply loop for the agent's batches (workspaceApply.ts): it reads the
  // window through `applyPort`, whose methods read the latest values below.
  const applyPort = useRef<ApplyPort | null>(null);
  const applier = useRef<((batch: BatchEvent) => Promise<void>) | null>(null);
  const onBatch = useCallback((batch: BatchEvent) => {
    applier.current ??= createBatchApplier(() => applyPort.current!);
    void applier.current(refusingReservedMacros(batch));
  }, []);
  const workspaceSync = useWorkspaceSync({
    enabled: chrome,
    workspace: config?.workspace,
    getState: () => syncState.current(),
    keepsRecords: (tool) => toolConfig(config, tool)?.records !== undefined,
    onBatch,
    push,
  });
  // Every layout change (sizes included) is a holder change.
  useEffect(() => {
    workspaceSync.current?.changed();
  }, [workspaceSync, state, manifest, views]);
  useEffect(
    () => zoomStore.subscribe(() => workspaceSync.current?.changed()),
    [workspaceSync, zoomStore]
  );
  // Writes the holder's layout back, armed by the first trusted event
  // inside the workspace; never without chrome.
  const workspaceRef = useRef<HTMLDivElement>(null);
  const persistence = useDockPersistence({
    state,
    basename,
    enabled: chrome,
    root: workspaceRef,
  });
  // Reopen a closed group: `id`, else the newest (⌘⇧T, "Reopen closed
  // tab"); the toast's Undo, "Recently closed" and the agent's `reopen` call
  // it too. The reducer brings the record back where it was (a layout group
  // replaces the dock with the one it recorded, against the tabs open now).
  // Tool tabs refused at their instance cap get one notice. Returns the
  // group, or null when there is none.
  const reopenGroup = useCallback((id?: string): ClosedAction | null => {
    const { entry, skipped } = reopenClosed(stateRef.current, id);
    if (entry === undefined) return null;
    dispatch({ type: 'reopenClosed', id: entry.id });
    if (skipped.length > 0) {
      const labels = [...new Set(skipped.map((key) => toolLabel(toolOf(key) ?? key)))];
      setNotice(`At most ${MAX_TOOL_INSTANCES} tabs per tool; not reopened: ${labels.join(', ')}`);
    }
    return entry;
  }, []);
  const offerUndo = useOfferUndo(toasts, reopenGroup);
  useLayoutEffect(() => {
    offerUndoRef.current = offerUndo;
  }, [offerUndo]);
  // ⌘⇧T (Ctrl+Shift+T elsewhere), where the browser lets the page have it.
  useEffect(() => {
    if (!chrome) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !isReopenClosedShortcut(e, isMac)) return;
      e.preventDefault();
      reopenGroup();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chrome, reopenGroup]);
  // "Reset layout": every tile as an equal column, tabs kept, through the
  // reducer as one layout group offered for Undo; persisted as the
  // operator's act. Null below two tiles (nothing done).
  const resetLayoutBy = useCallback(
    (closedBy: ClosedBy): string | null => {
      const now = stateRef.current;
      const layout = resetTiles(now.layout);
      if (layout === null) return null;
      const id = mintClosedId(now.closedStack);
      dispatch({ type: 'replaceLayout', layout, closed: { id, closedBy } });
      persistence.schedule(true);
      offerUndo(id, 0, 'layout');
      return id;
    },
    [persistence, offerUndo]
  );
  const onResetLayout = useCallback(() => void resetLayoutBy('you'), [resetLayoutBy]);
  const tileCount = tileIdsOf(state.layout).length;
  const resetDisabled = tileCount < 2;
  // "Recently closed": the closed groups newest first, each with its closer.
  // A layout group (Reset, an arrangement, Close all) brings back the whole
  // dock it recorded: it is a layout reset while some of its tabs are open,
  // and names its tabs when none is (a closed dock).
  const closedGroups = useMemo((): ClosedGroupItem[] => {
    const titleOfKey = (key: string) => tabTitle(manifest, key, state, views);
    return [...(state.closedStack ?? [])].reverse().map((entry) => {
      const keys = recordKeys(entry);
      const reset = entry.kind === 'layout' && keys.some((key) => state.keys.includes(key));
      return {
        id: entry.id,
        closedBy: entry.closedBy,
        label: reset ? LAYOUT_RESET : closedTitles(keys.map(titleOfKey)),
      };
    });
  }, [state, manifest, views]);
  const onReopenGroup = useCallback((id: string) => void reopenGroup(id), [reopenGroup]);

  // Collections (config.collections): the hook owns every orchestration
  // (Open all, a layout's apply, the _canopyOpen deep link and its URL
  // removal, Recent); the page passes it what it reads and places its UI.
  // The page's own writeUrl is passed so the deep link's removal is known as
  // the workspace's own write, not an outside navigation.
  // A member open matches an instance on its tool's config default against
  // the member a save stores for it: the reducer is config-free, so the
  // default rides on the action.
  const collectionsDispatch = useCallback(
    (action: TabsAction) => {
      if (action.type === 'openMember' && 'tool' in action.member) {
        const defaultQuery = toolConfig(config, action.member.tool)?.query;
        if (defaultQuery !== undefined && action.defaultQuery === undefined) {
          dispatch({ ...action, defaultQuery });
          return;
        }
      }
      dispatch(action);
    },
    [config]
  );
  const collections = useCollections({
    path: config?.collections?.path,
    base: document.baseURI,
    state,
    stateRef,
    dispatch: collectionsDispatch,
    screens: manifest?.screens ?? null,
    tools,
    chrome,
    persistence,
    notify: setNotice,
    openRef: latched.open,
    here,
    writeUrl,
    root: workspaceRef,
    push: collectionsPush,
    urlKey: mountUrlKey,
    restoredKeys,
  });
  const { recordOpen } = collections;
  useLayoutEffect(() => {
    recordUrlOpen.current = (key) => {
      const member = screenMemberOfKey(key);
      if (member !== null) void recordOpen(member);
    };
  }, [recordOpen]);
  // The agent's batches (see workspaceApply.ts). The loop holds one port for
  // the page's life; every method reads the latest render's values (`live`),
  // since a batch outlives the render it started in.
  const [readiness] = useState(() => new ScreenReadiness());
  // The window's changes made while no agent command is in flight are the
  // operator's: one between two commands fails the next stale_state.
  const applying = useRef(false);
  const operatorChanges = useRef(0);
  useLayoutEffect(() => {
    if (!applying.current) operatorChanges.current += 1;
  }, [state]);
  useEffect(
    () =>
      zoomStore.subscribe(() => {
        if (!applying.current) operatorChanges.current += 1;
      }),
    [zoomStore]
  );
  // Commits, counted so a command waits until the page has gone quiet.
  const commits = useRef(0);
  useLayoutEffect(() => {
    commits.current += 1;
  });
  const settled = useCallback(async (): Promise<void> => {
    for (let round = 0; round < SETTLE_ROUNDS; round += 1) {
      const before = commits.current;
      await new Promise((resolve) => setTimeout(resolve, SETTLE_QUIET_MS));
      if (commits.current === before) return;
    }
  }, []);
  const live = useRef({ manifest, mounted, reported, collections });
  useLayoutEffect(() => {
    live.current = { manifest, mounted, reported, collections };
  });
  useLayoutEffect(() => {
    applyPort.current = {
      tabs: () => withShownQueries(stateRef.current),
      dispatch,
      closeTabs,
      reopenGroup,
      resetLayout: (closedBy) => resetLayoutBy(closedBy),
      zoomOf: (key) => zoomStore.get(key),
      setZoom: (key, zoomState) => zoomStore.set(key, zoomState),
      reportedScale: (key) => live.current.reported[key]?.scale,
      // open_collection names a listed collection; open_set's members open
      // as an unlisted one, through the same Open all (caller agent).
      openAll: async (source, { as, layout, closedBy }) => {
        const collection =
          typeof source === 'string'
            ? live.current.collections.collections.find((c) => c.ref === source)
            : agentSet(source);
        if (collection === undefined) return null;
        const opened = await live.current.collections.openAll(collection, {
          caller: 'agent',
          closedBy,
          ...(as !== undefined ? { as } : {}),
          ...(layout !== undefined ? { layout } : {}),
        });
        if (opened.group !== null) offerUndoRef.current(opened.group, 0, 'layout');
        return opened;
      },
      toolQuery: (tool) => toolConfig(config, tool)?.query,
      settled,
      precheckInputs: () => ({
        screens: live.current.manifest?.screens ?? [],
        tools,
        collections: live.current.collections.collections.map(({ ref, members }) => ({
          ref,
          members,
        })),
        toolQuery: (tool) => toolConfig(config, tool)?.query,
      }),
      refetch: async () => {
        live.current.collections.refresh();
        const fresh = await refetchManifest();
        if (fresh !== null) live.current = { ...live.current, manifest: fresh };
        await settled();
      },
      seq: () => workspaceSync.current?.seq() ?? 0,
      operatorChanges: () => operatorChanges.current,
      setApplying: (on) => {
        applying.current = on;
      },
      mounted: () => live.current.mounted,
      screenReady: (key) => readiness.whenReady(key),
      isBusy: isOperatorBusy,
      onBusyChange,
      arm: armAgentGuard,
      highlight: (touched) => {
        highlightTouched(workspaceRef.current ?? document, touched);
      },
      post: (result) => workspaceSync.current?.postResult(result) ?? Promise.resolve(0),
    };
  });

  // The host's in-place navigation (host/useHostNavigation.ts).
  const { runDeepLink } = collections;
  // A tool URL with a query or a record is the host handing over a tab: it goes straight to
  // the holder, so neither ever sits in the router's location. A screen's
  // hand-off waits for its tab, and the router gets the URL without it.
  const navigateReplace = useCallback(
    (to: string) => {
      const handed = hostTabOf(to);
      if (handed === null) {
        const forScreen = screenHandoffOf(to);
        if (forScreen !== null) {
          setHandoffs((prev) => ({ ...prev, [forScreen.key]: forScreen.handoff }));
        }
        const url = forScreen?.url ?? to;
        const key = keyForUrl(url);
        if (key === null) {
          void navigateRef.current(url, { replace: true });
          return;
        }
        // The tab opens now, not when the router shows the URL: it shows no
        // change when the URL is the one it still shows, a write of the
        // workspace's own (a tab just closed) being on its way.
        writeUrl(url);
        openUrlKey(key);
        return;
      }
      const outcome = hostTabOutcome(
        withShownQueries(stateRef.current),
        handed,
        tools,
        toolConfig(config, handed.tool)?.query,
        Date.now()
      );
      if ('notice' in outcome) {
        console.warn(`Workspace: ${outcome.notice}.`);
        setNotice(outcome.notice);
      } else {
        // The next message may arrive before this one commits.
        stateRef.current = tabsReducer(stateRef.current, outcome.action);
        dispatch(outcome.action);
      }
    },
    [tools, config, writeUrl, openUrlKey]
  );
  useHostNavigation({ basename, runDeepLink, navigate: navigateReplace });
  // Save open tabs as collection: opened from the strip's menu and the
  // popover footer, rendered outside the dock like the Save view dialog.
  const [savingCollection, setSavingCollection] = useState(false);
  const onSaveCollection = useCallback(() => setSavingCollection(true), []);
  const { save: saveCollection, tick: tickCollection } = collections;
  // After a save, focus goes to the Collections trigger once the dialog is gone.
  const [savedCollection, setSavedCollection] = useState(0);
  useEffect(() => {
    if (savedCollection > 0 && !savingCollection) focusCollectionsTrigger();
  }, [savedCollection, savingCollection]);
  const collectionToolQuery = useCallback(
    (tool: string) => toolConfig(config, tool)?.query,
    [config]
  );
  const collectionTitleOf = useCallback(
    (key: string) => tabTitle(manifest, key, state, views),
    [manifest, state, views]
  );
  const { collections: collectionList } = collections;
  const onSaveCollectionDraft = useCallback(
    async (...args: Parameters<typeof saveCollection>) => {
      const [draft] = args;
      // The tabs the draft holds, paired with their tab keys as the dialog
      // built them: once saved, each records its member's name (a tool tab
      // its member too), so its title is the saved name and Open all focuses it.
      const strip = stripMembers(withShownQueries(stateRef.current), collectionList, views, {
        toolQuery: collectionToolQuery,
        titleOf: collectionTitleOf,
      });
      const saved = new Map(draft.members.map((m) => [memberKey(m), m]));
      const entries: SavedTab[] = [];
      strip.members.forEach((m, i) => {
        const from = memberKey(m);
        const member = saved.get(from);
        if (member === undefined) return;
        const entry: SavedTab = { key: strip.tabKeys[i]!, from };
        if (member.name !== undefined) entry.title = member.name;
        entries.push(entry);
      });
      const result = finishSave(await saveCollection(...args), draft.name, {
        show: (spec) => toasts.show(spec),
        tick: tickCollection,
        close: () => {
          setSavingCollection(false);
          setSavedCollection((n) => n + 1);
        },
      });
      if (result.ok && entries.length > 0) dispatch({ type: 'membersSaved', entries });
      return result;
    },
    [
      saveCollection,
      tickCollection,
      toasts,
      collectionList,
      views,
      collectionToolQuery,
      collectionTitleOf,
    ]
  );
  const shownState = useMemo(() => withShownQueries(state), [state]);
  const collectionDialog =
    savingCollection && collections.enabled ? (
      <SaveCollectionDialog
        state={shownState}
        collections={collections.collections}
        views={views}
        toolQuery={collectionToolQuery}
        titleOf={collectionTitleOf}
        onCancel={() => setSavingCollection(false)}
        onSave={onSaveCollectionDraft}
      />
    ) : null;
  // canopy:quick-open from a tool frame: the palette opens with the frame as
  // its opener (Esc then returns focus to the tree search).
  const onQuickOpen = useCallback((frame: HTMLIFrameElement) => {
    openQuickOpen(frame);
  }, []);

  // Save view. A tool's tile bar holds only the button, which names
  // its own instance; the dialog's open state lives here and the dialog
  // renders outside the dock, beside the plot dialog, because nothing a bar
  // opens may render inside dockview's tab element. The view is saved for the
  // instance whose bar asked, focused or not.
  const [saveTarget, setSaveTarget] = useState<string | null>(null);
  const [savedStatus, setSavedStatus] = useState<{ key: string; text: string } | null>(null);
  const onSaveView = useCallback(
    async (key: string, name: string, query: string) => {
      const kind = toolOf(key);
      if (kind === undefined) throw new Error('Not a tool tab');
      const view = await saveView(name, query, kind);
      // The instance now shows this view; its stored panel names it, so the
      // layout is written again (the save is the operator's act).
      dispatch({ type: 'setView', key, view: view.id });
      if (stateRef.current.keys.includes(key)) persistence.schedule(true);
      setSaveTarget(null);
      const status = { key, text: `Saved “${view.name}”` };
      setSavedStatus(status);
      setTimeout(() => setSavedStatus((prev) => (prev === status ? null : prev)), SAVED_STATUS_MS);
    },
    [saveView, persistence]
  );
  // Opens Save view for the tool instance `key`, as its bar's button does;
  // nothing for a screen, and without saved views. The tool frame's
  // canopy:save-view (its ⌘S while the host owns the header) lands here too.
  const openSaveViewFor = (key: string) => {
    if (!viewsEnabled || toolSpec(toolOf(key) ?? '') === undefined) return;
    setSavedStatus((prev) => (prev?.key === key ? null : prev));
    setSaveTarget(key);
  };
  // The Save view button of the tool instance `key`; null for a screen, and
  // without saved views.
  const saveButtonFor = (key: string): ReactNode => {
    const tool = toolSpec(toolOf(key) ?? '');
    if (!viewsEnabled || tool === undefined) return null;
    return (
      <SaveViewButton
        tool={tool}
        query={instanceQuery(key)}
        status={savedStatus?.key === key ? savedStatus.text : null}
        onOpen={() => openSaveViewFor(key)}
      />
    );
  };
  // The log actions of the tool tabs (screenActions/logTool.ts). The host's bar
  // shows the focused one's while there is one tile.
  const toolLog = useToolLog(
    config,
    (message) => toasts.show({ message }),
    headerOwnedByHost && tileCount < 2 && activeTool !== undefined ? active : null
  );
  // The controls of the tool instance `key` in a bar the viewer draws: its log
  // menu, then Save view; null when it has neither.
  const toolControlsFor = (key: string): ReactNode => {
    const entries = toolLog.entries(key);
    const save = saveButtonFor(key);
    if (entries.length === 0) return save;
    return (
      <>
        <LogMenu
          key={key}
          entries={entries}
          onOpen={toolLog.askDraft}
          onRun={(id) => toolLog.run(key, id)}
          compact={tileCount >= 2}
        />
        {save}
      </>
    );
  };
  // Open only while its instance is: closing the tab closes the dialog.
  const saveTool =
    saveTarget !== null && viewsEnabled && state.keys.includes(saveTarget)
      ? toolSpec(toolOf(saveTarget) ?? '')
      : undefined;
  const saveDialog =
    saveTarget !== null && saveTool !== undefined ? (
      <SaveViewDialog
        key={saveTarget}
        tool={saveTool}
        query={instanceQuery(saveTarget)}
        views={views}
        initialName={views.find((v) => v.id === state.instances[saveTarget]?.view)?.name ?? ''}
        onCancel={() => setSaveTarget(null)}
        onSave={(name) => onSaveView(saveTarget, name, instanceQuery(saveTarget))}
      />
    ) : null;
  // The read-only test surface: the live layout on the dock root.
  useLayoutEffect(() => {
    const root = dockRoot.current;
    if (!root || !dockApi) return;
    Object.defineProperty(root, 'canopyDockLayout', {
      configurable: true,
      enumerable: false,
      value: () => dockApi.toJSON(),
    });
    return () => {
      delete (root as { canopyDockLayout?: unknown }).canopyDockLayout;
    };
  }, [dockApi]);

  // Whether the document (the CANOPY frame) has focus: with more than one tile
  // in the dock, the focused tile's bar shows its focus mark only then.
  const [documentFocused, setDocumentFocused] = useState(() => document.hasFocus());
  useEffect(() => {
    const update = () => setDocumentFocused(document.hasFocus());
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    return () => {
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
    };
  }, []);

  // A screen tab's ◀ ▶: each enabled when its stack has an entry, titled
  // "Switch to <title>" when that entry is open in another tab (the click
  // focuses it there). No keyboard binding.
  const historyFor = (key: string): ScreenHistory => {
    const entry = state.history?.[key];
    const step = (stack: readonly string[] | undefined, type: 'historyBack' | 'historyForward') => {
      const target = stack?.[stack.length - 1];
      return {
        enabled: target !== undefined,
        switchTo:
          target !== undefined && state.keys.includes(target)
            ? tabTitle(manifest, target, state, views)
            : undefined,
        onClick: () => dispatch({ type, key }),
      };
    };
    return {
      back: step(entry?.back, 'historyBack'),
      forward: step(entry?.forward, 'historyForward'),
    };
  };

  // A screen tab's head (PageHead.tsx, in its pane) takes its controls from
  // here: its ◀ ▶, its pin, the relay the shortcut listener runs it
  // through, and the registry the host header reads its verbs from. A bare
  // workspace gives none unless the host owns the header, whose verbs need
  // the heads' runners.
  const headSource: PageHeadSource | null =
    chrome || headerOwnedByHost
      ? (key) => {
          const member = screenMemberOfKey(key);
          const pinned = member !== null && collections.pinnedKeys.has(memberKey(member));
          return {
            config,
            plotInDataBrowser,
            history: historyFor(key),
            pin:
              collections.enabled && member !== null
                ? {
                    pinned,
                    toggle: () =>
                      void (pinned ? collections.unpin(member) : collections.pin(member)),
                  }
                : undefined,
            relay: runners.relayFor(key),
            verbs: screenVerbs,
          };
        }
      : null;
  // One tile shows its tabs in the strip row and has no bar; two or more
  // tiles each have a bar (tileHeaders.ts). With one tile and a header the
  // viewer draws itself, a focused tool's log menu and Save view sit at the end
  // of the strip row, before the connection badge and the ☰.
  // A tab's menu (dock/TabMenu.tsx), in the strip and in a tile bar alike, adds before its
  // close set: the pin of a screen, exactly the head's (headSource), Copy link, and Open
  // beside. Copy link copies the link the head copies (the workspace URL of the tab): a
  // showing screen through its own head's runner, so the outcome shows in its head as a
  // click there shows it; any other tab with the clipboard and the same "Copied" as a toast.
  // Open beside is the drop of the tab on its tile's right edge: a new tile at the right,
  // focused; disabled when that drop would change nothing (the only tab of a tile).
  const copyTabLink = (key: string) => {
    if (parseTabKey(key)?.kind === 'screen' && showing.includes(key) && runners.has(key)) {
      runners.run(key, copyLinkAction);
      return;
    }
    const link = new URL(`${basename.replace(/\/+$/, '')}${urlForKey(key)}`, window.location.href)
      .href;
    copyText(link).then(
      () => toasts.show({ message: 'Copied' }),
      (err: unknown) =>
        toasts.show({
          message: `${copyLinkAction.label} failed: ${err instanceof Error ? err.message : String(err)}`,
        })
    );
  };
  const besideAction = (key: string): TabsAction | null => {
    const now = stateRef.current;
    const tile = tileOf(now.layout, key);
    if (tile === null) return null;
    const action: TabsAction = {
      type: 'drop',
      source: { tab: key },
      target: { tile: tile.tile, edge: 'right' },
    };
    return stepTabs(now, action).state === now ? null : action;
  };
  const tabMenuItems = (key: string): TabMenuItem[] => {
    const items: TabMenuItem[] = [];
    const pin = headSource?.(key)?.pin;
    if (pin) {
      items.push({
        label: pin.pinned ? UNPIN_LABEL : PIN_LABEL,
        title: pin.pinned ? UNPIN_TITLE : PIN_TITLE,
        run: pin.toggle,
      });
    }
    items.push({ label: copyLinkAction.label, run: () => copyTabLink(key) });
    const beside = besideAction(key);
    items.push({
      label: OPEN_BESIDE,
      disabled: beside === null,
      title:
        beside === null ? 'The only tab of its tile' : 'Move this tab to a new tile at the right',
      run: () => {
        if (beside === null) return;
        dispatch(beside);
        requestAnimationFrame(() => focusTilePanel(key));
      },
    });
    return items;
  };

  const bars = barPlacement(tileCount, { chrome, headerOwnedByHost });
  const tileChrome = bars.tileBars;
  const stripTool = bars.stripTool && active !== null ? toolControlsFor(active) : null;

  // The host header (host/useHostHeader.ts), armed while the host owns the
  // header: the focused tab's inputs, and the actions its clicks run against
  // the focused tile.
  const badge = useBackendBadge();
  const health = deriveConnectionHealth(badge);
  const showSubScreens = useShowSubScreens();
  const showHoverDetails = useHoverDetailsShown();
  const focusedVerbs = useScreenVerbs(screenVerbs, activeIsScreen && !missing ? active : null);
  const focusedToolKey = activeTool !== undefined ? active : null;
  const focusedToolReport = useToolActions(focusedToolKey);
  const focusedToolLog = toolLog.entries(focusedToolKey);
  const activeKind = activeParsed?.kind ?? null;
  const headerTab = useMemo((): HeaderTab | null => {
    if (active === null || activeKind === null) return null;
    if (activeKind !== 'screen') return { kind: 'tool', title };
    const macros = own?.screen?.macros;
    return macros && Object.keys(macros).length > 0
      ? { kind: 'screen', title, id: active, macros }
      : { kind: 'screen', title, id: active };
  }, [active, activeKind, title, own?.screen?.macros]);
  const headerInput = useMemo(
    (): HeaderInput => ({
      activeTab: headerTab,
      screenView: focusedVerbs?.view ?? null,
      toolActions: focusedToolReport,
      toolLog: focusedToolLog,
      savedViewsEnabled: viewsEnabled,
      collectionsEnabled: collections.enabled,
      dockAvailable: dockApi !== null,
      resetDisabled,
      multiTile: tileCount >= 2,
      health,
      showSubScreens,
      showHoverDetails,
    }),
    [
      headerTab,
      focusedVerbs,
      focusedToolReport,
      focusedToolLog,
      viewsEnabled,
      collections.enabled,
      dockApi,
      resetDisabled,
      tileCount,
      health,
      showSubScreens,
      showHoverDetails,
    ]
  );
  // Bound to the focused tile on every render.
  const headerContext: HeaderActionContext = {
    toast: (message) => toasts.show({ message }),
    focusViewer: () => window.focus(),
    openQuickOpen: () => openQuickOpen(),
    saveView:
      focusedToolKey !== null && viewsEnabled ? () => setSaveTarget(focusedToolKey) : undefined,
    openSaveCollection: collections.enabled ? onSaveCollection : undefined,
    resetLayout: dockApi !== null && !resetDisabled ? onResetLayout : undefined,
    getShowSubScreens: () => getShowSubScreens(),
    setShowSubScreens: (show) => setShowSubScreens(show),
    getShowHoverDetails: () => getHoverDetails(),
    setShowHoverDetails: (show) => setHoverDetails(show),
    openCollections,
    history: active !== null && activeIsScreen && !missing ? historyFor(active) : null,
    screenVerbs: focusedVerbs ?? null,
    zoom:
      active !== null && activeIsScreen && !missing
        ? {
            zoomIn: () => focusedZoom.setManual(stepZoom(scale, 1)),
            zoomOut: () => focusedZoom.setManual(stepZoom(scale, -1)),
            fitWidth: () => focusedZoom.setFitWidth(),
            fit: () => focusedZoom.setFit(),
            actual: () => focusedZoom.setActual(),
          }
        : null,
    tool:
      focusedToolKey !== null
        ? {
            report: focusedToolReport,
            invoke: (toolAction) => toolActionsStore.invoke(focusedToolKey, toolAction),
          }
        : null,
    logTool: focusedToolKey !== null ? (id) => toolLog.run(focusedToolKey, id) : undefined,
  };
  useHostHeader({
    enabled: headerOwnedByHost,
    input: headerInput,
    context: headerContext,
    // ⌘S on a tool tab opens Save view with saved views and does nothing
    // without; a screen tab keeps Download through the shortcut listener.
    onSaveKey: () => {
      const key = stateRef.current.active;
      if (toolOf(key) === undefined) return false;
      if (viewsEnabled && key !== null) setSaveTarget(key);
      return true;
    },
  });

  // One bar and one actions slot per tile (only with two or more tiles). The
  // bar lists the tile's tabs, marks the showing one and is the drag handle
  // (a tab, or the bar's free end for the whole tile); a tab click shows it
  // and focuses its tile, a tab's ×
  // closes it through the one close path. The actions slot holds a showing
  // tool's log menu and Save view; a screen's controls are in its head.
  const renderTileHeader = (entry: TileHeaderEntry) => {
    if (!tileChrome) return null;
    const key = entry.showing;
    if (key === null) return null;
    const keyTitle = (k: string) => reported[k]?.title ?? tabTitle(manifest, k, state, views);
    if (entry.slot === 'actions') {
      const header = toolControlsFor(key);
      return (
        <TileActions
          tile={entry.tile}
          header={header ?? undefined}
          menu={entry.tile === menuTile ? windowEnd : undefined}
          onRestore={
            maximizedTile !== null && entry.tile === maximizedTile
              ? () => dockApi?.exitMaximizedGroup()
              : undefined
          }
        />
      );
    }
    return (
      <TileBar
        tile={entry.tile}
        tabs={entry.tabs.map((tab) => ({
          key: tab.key,
          title: keyTitle(tab.key),
          context: placed.get(tab.key)?.context,
          tooltip: placeTooltip(keyTitle(tab.key), placed.get(tab.key)?.place),
        }))}
        panelKey={key}
        title={keyTitle(key)}
        focused={entry.tile === state.focusedTile}
        multiTile={tileChrome}
        documentFocused={documentFocused}
        onFocus={onFocus}
        onShow={(shown) => {
          entry.activate(shown);
          onFocus(shown);
        }}
        onCloseTab={onClose}
        onCloseOthers={onCloseOthers}
        onCloseToRight={onCloseToRight}
        menuItems={tabMenuItems}
      />
    );
  };

  // A strip tab drags as the dock's `{tab: key}` source.
  const onStripDragStart = useCallback(
    (key: string, dataTransfer: DataTransfer | null) => dockDragStart({ tab: key }, dataTransfer),
    []
  );
  // The strip shows only with one tile and is then that tile's bar: a drag
  // over it or a drop on it goes to the bridge with the strip's rects keyed to
  // the one tile.
  const stripShown = bars.strip;
  const [windowMenuOpen, setWindowMenuOpen] = useState(false);
  const stripTile = (rects: StripRects) => {
    const id = tileIdsOf(stateRef.current.layout)[0];
    return id === undefined ? undefined : { [id]: rects };
  };
  const onStripDragOver = (event: Parameters<typeof bridge.stripDragOver>[0], rects: StripRects) =>
    bridge.stripDragOver(event, stripTile(rects));
  const onStripDrop = (event: Parameters<typeof bridge.stripDrop>[0], rects: StripRects) =>
    bridge.stripDrop(event, stripTile(rects));

  // The ☰ window menu and, unless the host owns the header, the target badge
  // left of it:
  // the strip row's right end with one tile, else the right end of the
  // top-right tile's bar. Exactly one is mounted.
  const windowEnd = (
    <>
      {!headerOwnedByHost && <TargetBadge chrome={chrome} />}
      <WindowMenu
        open={windowMenuOpen}
        onOpenChange={setWindowMenuOpen}
        tabCount={state.keys.length}
        onReset={dockApi ? onResetLayout : undefined}
        resetDisabled={resetDisabled}
        onSaveAsCollection={collections.enabled ? onSaveCollection : undefined}
        closedGroups={closedGroups}
        onReopenGroup={onReopenGroup}
        onCloseAll={onCloseAll}
        toolLinks={focusedToolReport?.links}
        shortcutLabel={windowMenuShortcutLabel(isMac)}
      />
    </>
  );
  const menuTile = stripShown ? null : topRightTile(state.layout);
  // ⌥M (Alt+M elsewhere) opens the ☰ wherever it sits; the open state lives
  // here so the one listener reaches whichever ☰ is mounted.
  useEffect(() => {
    if (!chrome) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !isWindowMenuShortcut(e)) return;
      e.preventDefault();
      setWindowMenuOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chrome]);

  const noticeBar =
    notice !== null ? (
      <div className="viewer-action-error workspace__notice" role="status">
        <span>{notice}</span>
        <button type="button" onClick={() => setNotice(null)}>
          Dismiss
        </button>
      </div>
    ) : null;

  const banner =
    error !== null || viewError !== null ? (
      <div className="viewer-action-error">
        <ErrorPanel title="Action failed" detail={error ?? viewError ?? ''} />
        <button
          type="button"
          onClick={() => {
            if (error !== null) clearError();
            else setViewError(null);
          }}
        >
          Dismiss
        </button>
      </div>
    ) : null;

  const missingPanel = (key: string, focused: boolean) => {
    const parsed = parseTabKey(key);
    const name = parsed?.kind === 'screen' ? `${parsed.category}/${parsed.id}` : key;
    return (
      <div className="workspace__missing" data-testid="tab-missing">
        {focused && <MissingScreenStatus />}
        <ErrorPanel
          title={`Screen '${name}' is not in the manifest`}
          detail="It may have been removed or renamed."
        />
        <button type="button" onClick={() => onClose(key)}>
          Close tab
        </button>
      </div>
    );
  };

  const toolFrame = (key: string, shown: boolean) => {
    const tool = toolOf(key)!;
    const cfg = toolConfig(config, tool);
    if (!cfg) return null;
    const instance = state.instances[key];
    return (
      <TraceTab
        key={`${key}:${instance?.epoch ?? 0}:${frameGeneration(key)}`}
        tool={toolSpec(tool)}
        tabKey={key}
        title={toolTitle(state, views, key)}
        mode={mode}
        theme={id}
        showing={shown}
        path={cfg.path}
        query={shownQuery(instance, cfg.query)}
        onQuery={(query) => onToolQuery(key, query)}
        record={instance?.record}
        recordPath={config?.recordRestore?.path}
        onOpened={(record, opened) => onToolOpened(key, record, opened)}
        onLive={(live) => onToolLive(key, live)}
        onOpen={onTraceOpen}
        onQuickOpen={onQuickOpen}
        onSaveView={() => openSaveViewFor(key)}
      />
    );
  };

  // Every panel, once, in strip order, each in its own overlay item: mounted
  // screens, showing screens the manifest lacks (their tab-missing in their
  // tile) and every configured tool instance.
  const dockContent = (
    <div className="workspace__content">
      <div
        ref={dockRoot}
        className="workspace__dock"
        data-testid="workspace-dock"
        data-showing={JSON.stringify(showing)}
        data-layout={JSON.stringify(state.layout)}
        data-dragging={bridge.dragging ? 'true' : undefined}
      />
      <DockOverlay dragging={bridge.dragging} onFocus={onFocus}>
        {state.keys.map((key) => {
          const placement = tabPlacement(state.layout, state.focusedTile, key);
          let child: ReactNode;
          if (isToolKey(key)) {
            if (!toolConfig(config, toolOf(key)!)) return null;
            child = toolFrame(key, placement.showing);
          } else if (mounted.includes(key)) {
            child = (
              <MountedScreen
                screensBaseUrl={screensBaseUrl}
                tab={key}
                showing={placement.showing}
                focused={placement.focused}
                onTitle={onTitle}
                onZoom={onZoom}
                onScreen={onScreen}
                onDrop={onDrop}
                toastColumn={toastColumn}
                toastTitle={tabTitle(manifest, key, state, views)}
                onToastsLive={onToastsLive}
                zoomStore={zoomStore}
                hostFor={hostForTab}
                readiness={readiness}
                draft={isDraft(key)}
                draftAnnotation={draftAnnotations.of(tabScreen(key))}
                draftSummary={draftAnnotations.draftSummary}
                handoff={handoffs[key]}
                onHandoffTaken={onHandoffTaken}
              />
            );
          } else if (placement.showing && isMissing(key)) {
            child = missingPanel(key, placement.focused);
          } else {
            return null;
          }
          return (
            <DockOverlayItem key={key} api={dockApi} tileKey={key} focused={placement.focused}>
              {child}
            </DockOverlayItem>
          );
        })}
      </DockOverlay>
      <DropPreview
        target={bridge.preview.target}
        result={bridge.preview.result}
        dockRoot={dockRootEl}
        onClear={bridge.clearPreview}
      />
      <TileBarPortals registry={tileHeaders} renderBar={renderTileHeader} />
      {state.keys.length === 0 && (
        <div className="workspace__empty workspace__dock-notice" data-testid="workspace-empty">
          <p>No tab open.</p>
          <p>Pick a screen from the tree on the left.</p>
        </div>
      )}
    </div>
  );

  // Without chrome: one tile and no dock; only the tile's showing tab shows.
  const bareContent = (
    <div className="workspace__content">
      {active === null && (
        <div className="workspace__empty" data-testid="workspace-empty">
          <p>No tab open.</p>
        </div>
      )}
      {missing && (
        <div className="workspace__missing" data-testid="tab-missing">
          <MissingScreenStatus />
          <ErrorPanel
            title={`Screen '${activeParsed.category}/${activeParsed.id}' is not in the manifest`}
            detail="It may have been removed or renamed."
          />
          <button type="button" onClick={() => onClose(active)}>
            Close tab
          </button>
        </div>
      )}
      {mounted.map((key) => (
        <MountedScreen
          key={key}
          screensBaseUrl={screensBaseUrl}
          tab={key}
          showing={showing.includes(key)}
          focused={key === active}
          onTitle={onTitle}
          onZoom={onZoom}
          onScreen={onScreen}
          onDrop={onDrop}
          hostFor={hostForTab}
          readiness={readiness}
          handoff={handoffs[key]}
          onHandoffTaken={onHandoffTaken}
        />
      ))}
      {state.keys.filter(isToolKey).map((key) => toolFrame(key, showing.includes(key)))}
    </div>
  );

  return (
    <HostCapabilitiesContext.Provider value={capabilities}>
      <SharedManifestContext.Provider value={sharedManifest}>
        <MachineGatesContext.Provider value={machineGates}>
          <ToastContext.Provider value={toasts}>
            <ActionHostContext.Provider value={host}>
              <PageHeadContext.Provider value={headSource}>
                <FocusSentinels>
                  {chrome ? (
                    <div className="workspace" data-testid="workspace" ref={workspaceRef}>
                      <WorkspaceSidebar
                        basename={basename}
                        collections={collections.enabled}
                        header={
                          <>
                            <CollectionsPopover
                              api={collections}
                              onSave={onSaveCollection}
                              trigger={false}
                            />
                            <QuickOpen
                              screens={manifest?.screens ?? null}
                              tools={tools}
                              views={views}
                              collections={collections}
                              onOpen={onOpen}
                              onOpenTool={onOpenTool}
                              onNewTool={onNewTool}
                              onOpenView={viewsEnabled ? onOpenView : undefined}
                              tabs={stripTabs}
                              activeKey={active}
                              onFocusTab={onFocus}
                              screensBaseUrl={screensBaseUrl}
                              trigger={false}
                            />
                          </>
                        }
                      >
                        <ScreenTree
                          screens={manifest?.screens ?? []}
                          listing={listingStatus}
                          navigation={manifest?.navigation}
                          tools={toolEntries}
                          onOpen={onOpen}
                          onOpenTool={onOpenTool}
                          onNewTool={onNewTool}
                          activeKey={active}
                          views={views}
                          activeViewId={activeView}
                          onOpenView={viewsEnabled ? onOpenView : undefined}
                          revertable={revertable}
                          onRevertView={viewsEnabled ? onRevertView : undefined}
                          onDeleteView={viewsEnabled ? onDeleteView : undefined}
                          onIntent={onScreenIntent}
                          onDragStart={dockApi ? onBrowserDragStart : undefined}
                          tabs={state}
                          collections={collections}
                          onRenderedKeys={onRenderedKeys}
                          onNotice={setNotice}
                          hostSections={config?.hostSections}
                          draftAnnotations={draftAnnotations}
                          onRefreshListing={onRefreshListing}
                        />
                      </WorkspaceSidebar>
                      <section className="workspace__main" aria-label="Workspace">
                        {stripShown && (
                          <div className="workspace__strip">
                            <TabStrip
                              tabs={stripTabs}
                              activeKey={active}
                              onFocus={onFocus}
                              onClose={onClose}
                              onDragStart={dockApi ? onStripDragStart : undefined}
                              onDragOver={dockApi ? onStripDragOver : undefined}
                              onDrop={dockApi ? onStripDrop : undefined}
                              onCloseOthers={onCloseOthers}
                              onCloseToRight={onCloseToRight}
                              menuItems={tabMenuItems}
                            />
                            {stripTool}
                            {windowEnd}
                          </div>
                        )}
                        {banner}
                        {noticeBar}
                        {dockContent}
                      </section>
                      {plotDialog}
                      {saveDialog}
                      {collectionDialog}
                      <WriteToastColumn onElement={setToastColumn} />
                      <MachineToasts column={toastColumn} gates={machineGates} />
                      <ToastRegion store={toasts} />
                    </div>
                  ) : (
                    <div className="workspace workspace--bare" data-testid="workspace">
                      {banner}
                      {noticeBar}
                      {bareContent}
                    </div>
                  )}
                </FocusSentinels>
              </PageHeadContext.Provider>
            </ActionHostContext.Provider>
          </ToastContext.Provider>
        </MachineGatesContext.Provider>
      </SharedManifestContext.Provider>
    </HostCapabilitiesContext.Provider>
  );
}
