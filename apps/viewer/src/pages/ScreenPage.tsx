// /s/:category/* — render one IR screen with ?MACRO=value query macros. The
// screen id is the splat, so nested ids ("CBXFEL/Landing") match.
//
// The workspace renders it with chrome={false}, explicit `category`/`id`/
// `macros` and `tabKey` (its tab, not the route) and `zoomable` (fit width by
// default, see zoom.ts / ZoomContext.tsx), and takes the title and the zoom
// scale back through `onTitle`/`onZoom` for its tab and the host header, and
// the open screen (document URL, displayed element, reload) through
// `onScreen` for the workspace's shortcuts. The callbacks are the report
// flag: a docked screen gets them, so every tile reports, and new ones make
// it report again at once; a hidden one gets none. `active` is separate:
// only the focused screen fits the print. With the chrome (the /s/ page) the
// page fits every print to the open screen.
//
// `onReady` is the screen-ready signal: called once per loaded document (and
// once for a load error) after it has rendered and every embed its renderer
// asked for has resolved or failed, with EMBED_QUIET_MS of quiet so the
// embeds an embed brings are waited for too.
//
// From the moment a screen is asked for until that same signal, the loading
// bar (LoadingBar.tsx) runs on the top edge of the pane: over the empty pane
// while the document loads, over the drawn screen while its embeds resolve,
// and again over the old render during an operator's reload. A draft's live
// reload draws none. A load that fails ends the bar and shows its error. The
// bar is a component of its own (ScreenLoading), so its coming and going
// re-renders nothing of the screen.
//
// The same signal feeds window.__canopy.screenStatus (screenStatus.ts), which
// the active screen publishes for headless consumers: `loading` until the
// signal, `drawn` once every channel the screen subscribed to has answered
// after it, `failed` when the page shows an error panel instead.
//
// The active screen is also the one window.__canopy.screenRecord answers for
// (record/publish.ts): the page builds the record from its live registry (the
// nodes its renderer mounts), its document, its channels and their
// baselines, its write gate's log and the backend badge. A screen that failed
// answers null, one still loading a record of status `unfinished`.
//
// A host may reopen a screen as a record saw it (record/viewState.ts): the
// workspace passes the hand-off on as `handoff`, a page of its own reads it
// from its URL. The pages it names go to the tab containers through the live
// registry; the link that reopens the screen never carries it. With a source
// to restore setpoints from, the restore bar (record/RestoreBar.tsx) lies
// above the screen.
//
// Every screen has its head (PageHead.tsx) on the pane's top edge, above the
// loading bar: the history, the path and title, the identifier and the
// Notes button, the zoom and the screen actions, and the tabs of its page
// (pageTabs.ts). A screen that is opened shows the head of its page at once,
// from what a screen of the page stated before, and its title from the
// manifest. Its notes on the data (notes.ts) are not drawn, and so not
// printed, until the Notes button turns them on. In the workspace the head
// takes its tab's controls from PageHeadContext; the /s/ page gives it its
// own, with the way to every screen before it and the target badge after.
//
// Loading: inside the workspace the document's path comes from the manifest
// the workspace already keeps (SharedManifestContext), so the document is
// requested at once; a page of its own reads the manifest first. Either way
// the document may already be on its way (screenDocuments.ts).
//
// With the chrome the page is a page of its own: it shows the target badge
// in its header and mounts the page's one Notices column (writeGate/
// toastHost.tsx) with its MachineToasts; its write gate's toasts go into
// that column too, so the two never stack in the same corner. Without the
// chrome (a workspace tab) it mounts neither and puts its write gate in the
// page's MachineGatesContext.

import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';
import { Link, useHref, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { PVServiceProvider } from '@slaclab/canopy-react';
import {
  isSupportedSchemaVersion,
  SUPPORTED_SCHEMA_VERSIONS,
  validate,
} from '@slaclab/canopy-screen-ir';
import type { ScreenJSON } from '@slaclab/canopy-screen-ir';
import {
  ActionHostContext,
  FormulaSubscriberContext,
  ScreenRenderer,
  collectScreenPVs,
  newDisplayId,
  parseRenderMode,
} from '@slaclab/canopy-screen-runtime';
import type { ActionHost } from '@slaclab/canopy-screen-runtime';
import { LiveRegistry } from '@slaclab/canopy-screen-widgets';
import type { Manifest, ManifestScreen } from '../api.js';
import {
  fetchScreenDocument,
  listedDocumentPath,
  makeResolveAsset,
  makeResolveScreen,
  screenDocumentUrl,
} from '../api.js';
import { useColorScheme } from '../colorSchemeContext.js';
import type { ViewerConfig } from '../config.js';
import { ErrorPanel, ScreenErrorBoundary } from '../ErrorPanel.js';
import { InvalidScreenNotice } from '../InvalidScreenNotice.js';
import { LOADING_TEXT_DELAY_MS, LoadingStatus } from '../LoadingBar.js';
import {
  macrosFromSearch,
  refusalTitle,
  RENDER_QUERY_PARAM,
  type MacroIntake,
  type MacroRefusal,
} from '../macros.js';
import type { PageHeadControls, ScreenZoom } from '../headControls.js';
import { countNotes, isNote, useNotesShown } from '../notes.js';
import { PageHead } from '../PageHead.js';
import { EMPTY_PAGE, heldPage, holdPage, readPage } from '../pageTabs.js';
import { learnPage } from '../screenPlaces.js';
import { printScreen, usePrintFit } from '../screenActions/print.js';
import type { ScreenTarget } from '../screenActions/types.js';
import { useServices } from '../services.js';
import { fetchManifestShared, loadScreenDocument } from '../screenDocuments.js';
import {
  channelUseOf,
  createScreenStatusReporter,
  publishScreenStatus,
  trackChannels,
} from '../screenStatus.js';
import type { CanopyScreenStatus } from '../screenStatus.js';
import { useRecordProvider } from '../record/publish.js';
import { RestoreBar } from '../record/RestoreBar.js';
import {
  handoffFromSearch,
  RESTORE_PARAM,
  VIEW_PARAM,
  withoutHandoff,
} from '../record/viewState.js';
import type { ScreenHandoff } from '../record/viewState.js';
import { SharedManifestContext, useManifestPoll } from '../useManifestPoll.js';
import { useScreenWriteGate, ScreenWriteGateProvider } from '../writeGate/WriteGateView.js';
import { createGateRegistry } from '../writeGate/machineToasts.js';
import {
  MachineToasts,
  WriteToastColumn,
  WriteToastHostContext,
  useMachineGates,
} from '../writeGate/toastHost.js';
import type { WriteToastHost } from '../writeGate/toastHost.js';
import { TargetBadge } from '../workspace/TargetBadge.js';
import { urlForKey } from '../workspace/workspaceUrl.js';
import { useZoom } from '../ZoomContext.js';
import { fitScale, fitWidthScale, stepZoom } from '../zoom.js';
import { useZoomGesture } from '../zoomGesture.js';

/** The macros a screen reloaded itself with, for the screen, tab and given macros of `key`. */
interface HeldMacros {
  key: string;
  macros: Record<string, string>;
}

/** The names of the macros `screen` computes itself (`hostValue`, `derivedFrom`). */
function computedMacroNames(screen: ScreenJSON | undefined): readonly string[] {
  return (screen?.macros ?? [])
    .filter((m) => m.hostValue !== undefined || m.derivedFrom !== undefined)
    .map((m) => m.name);
}

/** Ask for `element` full screen; a browser that refuses leaves it as it is. */
function requestFullScreen(element: HTMLElement | null): void {
  void element?.requestFullscreen?.().catch(() => {});
}

/** .viewer-canvas padding (index.css, 1rem) — the fit area excludes it on each side. */
const CANVAS_PADDING = 16;

/** Reserved query parameter (`_canopy*`, never a macro): `width`, `fit` (fit page) or a percentage. */
export const ZOOM_PARAM = '_canopyZoom';

/** A `?_canopyZoom` value: 'width', 'fit', a scale (percent / 100), or null when unusable. */
export function zoomFromParam(value: string | null): 'width' | 'fit' | number | null {
  if (value === 'width' || value === 'fit') return value;
  if (value !== null && /^\d+(\.\d+)?$/.test(value)) return Number(value) / 100;
  return null;
}

/** `length` x `scale` in px, rounded to 1/100 px (400 x 1.1 is 440, not 440.00000000000006). */
function scaledPx(length: number, scale: number): number {
  return Math.round(length * scale * 100) / 100;
}

/**
 * The client (inner, scrollbar-excluded) size of `element`, kept current by a
 * ResizeObserver. Measured in a layout effect so the first fitted scale is in
 * place before the screen paints, and again after every commit of the page:
 * a commit that changes the room around the pane (a notice drawn above it)
 * resizes it before paint, while the observer reports only in a later
 * rendering frame. 0 x 0 when unmeasurable (jsdom).
 */
export function useClientSize(element: HTMLElement | null): ClientSize {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (element === null) return;
    const measure = () => setSize((prev) => clientSizeOf(element, prev));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(element);
    return () => ro.disconnect();
  }, [element]);
  // Every commit: the observer has not reported a change made by this commit.
  useLayoutEffect(() => {
    if (element === null) return;
    const remeasure = () => setSize((prev) => clientSizeOf(element, prev));
    remeasure();
  });
  return size;
}

interface ClientSize {
  width: number;
  height: number;
}

/** The client size of `element`: `prev` itself while it is unchanged. */
function clientSizeOf(element: HTMLElement, prev: ClientSize): ClientSize {
  const { clientWidth: width, clientHeight: height } = element;
  return prev.width === width && prev.height === height ? prev : { width, height };
}

/** What the head's title tooltip adds: `category/id`, plus `?MACRO=value` when macros are set. */
function screenDetail({ category, id, macros }: ScreenTarget): string {
  const query = new URLSearchParams(macros as Record<string, string>).toString();
  return query ? `${category}/${id}?${query}` : `${category}/${id}`;
}

const NO_MACROS: Record<string, string> = {};

/** How long no embed may be in flight before a ready screen counts as settled. */
export const EMBED_QUIET_MS = 50;

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; title: string; detail?: string }
  // `problems`: validate()'s messages for the loaded document; empty when it
  // meets the contract. A document with problems still renders, under a notice.
  | { status: 'ready'; entry: ManifestScreen; screen: ScreenJSON; problems: readonly string[] };

/** The load an operator is waiting for: one per screen and per reload of it. */
function loadId(key: string, reloads: number): string {
  return `${key}|${reloads}`;
}

/** A value of the page, readable without re-rendering whoever writes it. */
interface Signal<T> {
  get: () => T;
  set: (next: T) => void;
  subscribe: (listener: () => void) => () => void;
}

function createSignal<T>(initial: T): Signal<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      if (next === value) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * The pane's loading bar: up while the load `wanted` has no answer yet
 * (`pending`), and after a document answered it until `signal` names it
 * settled. The text is drawn only over an empty pane (no document yet), and
 * only once the load has lasted LOADING_TEXT_DELAY_MS.
 */
function ScreenLoading({
  signal,
  wanted,
  pending,
  status,
}: {
  /** Which load has settled. */
  signal: Signal<string | null>;
  wanted: string;
  pending: boolean;
  status: LoadState['status'];
}) {
  const settled = useSyncExternalStore(signal.subscribe, signal.get);
  const busy = pending || (status === 'ready' && settled !== wanted);
  if (!busy) return null;
  return (
    <LoadingStatus
      // A new load starts the text's delay over.
      key={wanted}
      className="viewer-page__loading"
      label="Loading screen…"
      delayMs={LOADING_TEXT_DELAY_MS}
      quiet={status !== 'loading'}
    />
  );
}

/** What a manifest says of a screen, as one comparable string; '' when it lists none. */
function entrySignature(entry: ManifestScreen | undefined): string {
  return entry ? `${entry.kind}|${entry.path}|${entry.rev ?? ''}` : '';
}

/** The state a document that arrived for `entry` gives the page. */
function judged(entry: ManifestScreen, screen: ScreenJSON): LoadState {
  if (!isSupportedSchemaVersion(screen.schemaVersion)) {
    return {
      status: 'error',
      title: 'Schema version mismatch',
      detail:
        `'${entry.path}' declares schemaVersion ${String(screen.schemaVersion)}, ` +
        `but this viewer speaks ${SUPPORTED_SCHEMA_VERSIONS.join(', ')}. Re-save the screen with a matching ` +
        `canopy-screen-builder, or update the viewer.`,
    };
  }
  return { status: 'ready', entry, screen, problems: validate(screen) };
}

/** The error a page shows for URL macros the intake refused (macros.ts). */
function refusedState(refusal: MacroRefusal): LoadState {
  return {
    status: 'error',
    title: refusalTitle(refusal),
    detail: refusal.detail,
  };
}

function useScreenDocument(
  screensBaseUrl: string,
  category: string | undefined,
  id: string | undefined,
  reloads: number,
  refused: LoadState | null
): { state: LoadState; generation: number; wanted: string; answered: string | null } {
  // The result is tagged with the request it answered; a route change makes
  // it stale, so "loading" is derived instead of reset inside the effect.
  // Refused macros load nothing: the refusal is the page's state.
  const key = `${screensBaseUrl}|${category}|${id}`;
  const [loaded, setLoaded] = useState<{
    key: string;
    reloads: number;
    state: LoadState;
    /** The entry the load used, when the workspace's manifest named it. */
    kept: string | null;
  } | null>(null);
  const current: LoadState =
    refused ?? (loaded && loaded.key === key ? loaded.state : { status: 'loading' });

  // Drafts only (a static site's entries carry no rev and are never polled):
  // a rev change of the open document or of an entry beside it bumps the
  // generation, which refetches under the same route key — the last render
  // stays up until the new one lands.
  const openEntry = current.status === 'ready' ? current.entry : undefined;
  const generation = useManifestPoll(screensBaseUrl, openEntry?.path, openEntry?.rev);

  // The workspace's manifest, read when a load starts: a new manifest alone
  // never refetches the document (the generation above decides that).
  const shared = useContext(SharedManifestContext);
  const sharedManifest = useRef<Manifest | null>(null);
  const keptNow = shared !== null && shared.base === screensBaseUrl ? shared.manifest : null;
  useLayoutEffect(() => {
    sharedManifest.current = keptNow;
  });

  // The workspace hands out the manifest it last held while it asks for the
  // current one, so a load can fail on an entry that is no longer true (a
  // document that has moved since). Nothing watches a page that shows an
  // error, so it would stay: the load is tried once more when the manifest
  // then names the screen differently, or no longer at all.
  const [retry, setRetry] = useState({ count: 0, over: '' });
  const failedOn =
    !refused && loaded && loaded.key === key && current.status === 'error' ? loaded.kept : null;
  const namedNow =
    keptNow === null
      ? null
      : entrySignature(keptNow.screens.find((s) => s.category === category && s.id === id));
  if (failedOn !== null && namedNow !== null && namedNow !== failedOn) {
    // Once per disagreement: the try under way is not started again.
    const over = `${key}|${failedOn}|${namedNow}`;
    if (retry.over !== over) setRetry({ count: retry.count + 1, over });
  }
  const retries = retry.count;

  const isRefused = refused !== null;
  useEffect(() => {
    if (isRefused) return;
    let cancelled = false;
    // Set when the body came from a fetch nothing ties to the entry's rev.
    // The entry in use when the workspace's manifest named it.
    let keptEntry: string | null = null;
    const check: { taken: { entry: ManifestScreen; screen: ScreenJSON } | null } = { taken: null };
    let unverified = false;

    (async (): Promise<LoadState> => {
      // An operator's reload goes past the HTTP cache.
      const fresh = reloads > 0;
      const named = (manifest: Manifest) =>
        manifest.screens.find((s) => s.category === category && s.id === id);
      // The manifest the workspace keeps fresh names the document at once. A
      // page without one (the /s/ deep link), or a screen that manifest does
      // not list yet, reads the manifest itself.
      const kept = sharedManifest.current;
      const keptNamed = kept ? named(kept) : undefined;
      if (keptNamed) keptEntry = entrySignature(keptNamed);
      const entry = keptNamed ?? named(await fetchManifestShared(screensBaseUrl, { fresh }));
      if (!entry) {
        return {
          status: 'error',
          title: `No screen '${category}/${id}' in the manifest`,
        };
      }
      if (entry.kind !== 'ir') {
        return {
          status: 'error',
          title: `Screen '${entry.title}' is a ${entry.kind} screen`,
          detail: 'Only IR screens (.screen.json) are viewable in this version.',
        };
      }
      const screen = await loadScreenDocument(screensBaseUrl, entry.path, entry.rev, {
        fresh,
        unverified: () => {
          unverified = true;
        },
      });
      if (unverified) check.taken = { entry, screen };
      return judged(entry, screen);
    })().then(
      (next) => {
        if (cancelled) return;
        setLoaded({ key, reloads, state: next, kept: keptEntry });
        // A body fetched before its rev was known (the press on a tree row
        // asked for it ahead of the manifest) may be older than that rev,
        // and no manifest will say so: the rev it names is the one held.
        // The document is asked for once more, past the HTTP cache, now that
        // the rev is in hand; whatever differs from the body shown replaces it.
        const { taken } = check;
        if (taken === null) return;
        const shown = JSON.stringify(taken.screen);
        fetchScreenDocument(screensBaseUrl, taken.entry.path, { fresh: true }).then(
          (latest) => {
            if (cancelled || JSON.stringify(latest) === shown) return;
            setLoaded({ key, reloads, state: judged(taken.entry, latest), kept: keptEntry });
          },
          // The body shown stays; the next rev change reloads as always.
          () => {}
        );
      },
      (err: unknown) => {
        if (!cancelled)
          setLoaded({
            key,
            reloads,
            kept: keptEntry,
            state: {
              status: 'error',
              title: 'Could not load the screen',
              detail: err instanceof Error ? err.message : String(err),
            },
          });
      }
    );

    return () => {
      cancelled = true;
    };
  }, [screensBaseUrl, category, id, key, generation, reloads, retries, isRefused]);

  return {
    state: current,
    generation,
    wanted: loadId(key, reloads),
    // The load the state on screen answered; a draft's live reload keeps it.
    answered: isRefused
      ? loadId(key, reloads)
      : loaded && loaded.key === key
        ? loadId(key, loaded.reloads)
        : null,
  };
}

export function ScreenPage({
  screensBaseUrl,
  chrome,
  category: categoryProp,
  id: idProp,
  macros: macrosProp,
  tabKey,
  handoff: handoffProp,
  zoomable = false,
  onTitle,
  onZoom,
  onScreen,
  config,
  active = true,
  onReady,
  underHead,
  showing = true,
}: {
  screensBaseUrl: string;
  /** A page of its own (/s/): its head has its own controls and the target badge. */
  chrome: boolean;
  /** The screen's category; defaults to the route's `:category`. */
  category?: string;
  /** The screen id; defaults to the route's splat. */
  id?: string;
  /** Macro values; default from the URL query (see macros.ts). */
  macros?: Record<string, string>;
  /** The workspace tab that shows the screen: its head's controls and its link. */
  tabKey?: string;
  /** With a tabKey: what the host handed over for the tab. A new object is applied anew. */
  handoff?: ScreenHandoff;
  /**
   * With chrome={false}: zoom the screen (the host renders the controls from
   * onZoom and the ZoomContext, and owns `?_canopyZoom`).
   */
  zoomable?: boolean;
  /** Called with the screen's title once loaded and on every change. */
  onTitle?: (title: string) => void;
  /** Called with the scale in effect whenever it changes (zoomed pages only). */
  onZoom?: (scale: number) => void;
  /** Called with the open screen whenever it changes, and null while there is none. */
  onScreen?: (screen: ScreenTarget | null) => void;
  /** The viewer config, for the head's actions and the restore bar (chrome only). */
  config?: Readonly<Partial<ViewerConfig>>;
  /**
   * Workspace chrome drawn between the head and the screen (the draft strip,
   * DraftStrip.tsx): under the head, so the showing tab and the head stay one
   * surface, and outside the screen's own element.
   */
  underHead?: ReactNode;
  /**
   * False while a workspace keeps this screen mounted but hidden, or shows it
   * in a tile without focus: only an active screen fits the print.
   */
  active?: boolean;
  /** The screen-ready signal: rendered, with every embed resolved or failed (see the header). */
  onReady?: () => void;
  /**
   * False while a workspace keeps this screen's tab mounted but not shown:
   * the macros a screen reloaded itself with are dropped then.
   */
  showing?: boolean;
}) {
  const params = useParams();
  const category = categoryProp ?? params.category;
  const id = idProp ?? params['*']; // splat holds the (possibly slashed) screen id
  const [searchParams] = useSearchParams();
  const services = useServices();
  const colorScheme = useColorScheme();
  // Each reload re-fetches the document and remounts the renderer (keyed by
  // the count), so every widget resubscribes its PVs.
  const [reloads, setReloads] = useState(0);
  // Every ?NAME=value query parameter is a macro value, except the viewer's
  // reserved parameters, and only within the hub's rule (see macros.ts): a URL
  // that breaks it shows the refusal and loads nothing.
  const intake = useMemo<MacroIntake>(
    () => (macrosProp ? { ok: true, macros: macrosProp } : macrosFromSearch(searchParams)),
    [macrosProp, searchParams]
  );
  const macros = intake.ok ? intake.macros : NO_MACROS;
  const refused = useMemo(() => (intake.ok ? null : refusedState(intake.refusal)), [intake]);
  // The screen's own reload (its `reload_display`, a macro chooser's): a
  // count of its own, so the operator's reload above keeps its local
  // channels, and the macros it reloaded with — the ones it was given plus
  // the replaced ones — held in memory for this screen, in this tab, with
  // these given macros. The URL and the tab keep what the caller passed; the
  // held macros go when the screen, the tab or the given macros change, or
  // the tab stops showing.
  const [screenReloads, setScreenReloads] = useState(0);
  const heldKey = useMemo(
    () => JSON.stringify([tabKey ?? null, category ?? null, id ?? null, macros]),
    [tabKey, category, id, macros]
  );
  const [held, setHeld] = useState<HeldMacros | null>(null);
  const holding = held !== null && held.key === heldKey && showing;
  if (held !== null && !holding) setHeld(null);
  const screenMacros = holding ? held.macros : macros;
  const { state, generation, wanted, answered } = useScreenDocument(
    screensBaseUrl,
    category,
    id,
    reloads + screenReloads,
    refused
  );

  // loc:// locals are screen-scoped (EDM window-local lifetime): every screen
  // gets its own scope, cleared when the rendered screen changes or the page
  // unmounts, so one screen's tab state can't leak into the next, nor into a
  // workspace tab kept mounted beside it. The screen's own reload starts it
  // with fresh ones too; the operator's reload keeps them.
  const scope = useMemo(
    () => services.screenScope(),
    // category/id: a new screen in the same page gets a fresh scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [services, category, id, screenReloads]
  );
  useEffect(() => {
    return () => scope.locals.clear();
  }, [scope]);
  // The scope's PV service as the widgets get it: the channels that have not
  // answered yet are counted, for the screen status below.
  const channels = useMemo(
    () => trackChannels(scope.pv, undefined, channelUseOf(services)),
    [scope, services]
  );
  // This screen's status, kept whether or not the screen is active, for its
  // record and its restore; the active screen's is the page's
  // (screenStatus.ts).
  const [{ status, screenStatus }] = useState(() => {
    const signal = createSignal<CanopyScreenStatus>('loading');
    const reporter = createScreenStatusReporter(signal.set);
    reporter.setActive(true);
    return { status: reporter, screenStatus: signal };
  });
  useLayoutEffect(() => {
    if (!active) return;
    const publish = () => publishScreenStatus(screenStatus.get());
    publish();
    return screenStatus.subscribe(publish);
  }, [screenStatus, active]);
  useEffect(() => () => status.dispose(), [status]);
  // Set when the renderer threw: the error boundary's panel stays up until
  // the page loads another screen.
  const crashed = useRef(false);
  const onCrash = useCallback(() => {
    crashed.current = true;
    status.failed();
  }, [status]);

  // Machine writes go through this screen's write gate (hare mode only; none
  // in mock or fixture mode). Like the scope, a new screen gets a new gate,
  // and the old one's queued runs are dropped. The origin is the manifest
  // screen and its revision (drafts only).
  const entry = state.status === 'ready' ? state.entry : undefined;
  const writeOrigin = useMemo(
    () => ({ screen: entry?.id ?? id ?? '', rev: entry?.rev ?? null }),
    [entry, id]
  );
  const writeGate = useScreenWriteGate(services.writes, writeOrigin, `${category}/${id}`);
  // A reload, the operator's or the screen's own, removes the controls that
  // asked, and so may a draft's: what the gate asks then is closed and its
  // write dropped.
  const drawing = `${reloads}/${screenReloads}`;
  const drawn = state.status === 'ready' ? state.screen : null;
  const reload = useCallback(() => {
    writeGate?.dropOpen();
    setReloads((n) => n + 1);
  }, [writeGate]);
  useLayoutEffect(() => () => writeGate?.dropOpen(true), [writeGate, drawing, drawn]);
  // The record lists the writes sent since the screen was opened or last
  // reloaded itself: from this place in its gate's order of sending on. A new
  // screen has a new gate, and all of its writes are listed.
  const [reloadedAt, setReloadedAt] = useState<{ gate: typeof writeGate; sent: number } | null>(
    null
  );
  const firstWrite = reloadedAt !== null && reloadedAt.gate === writeGate ? reloadedAt.sent : 0;
  // The page's write gates: its own with the chrome, else the workspace's.
  const ownGates = useMemo(() => (chrome ? createGateRegistry() : null), [chrome]);
  const pageGates = useMachineGates();
  const gates = ownGates ?? pageGates;
  useEffect(() => {
    if (!gates || !writeGate) return;
    return gates.add(writeGate);
  }, [gates, writeGate]);
  const [noticeColumn, setNoticeColumn] = useState<HTMLDivElement | null>(null);

  // What the mounted nodes of this screen (and of its embeds) show now: one
  // registry per open screen, like the scope.
  const liveRegistry = useMemo(
    () => new LiveRegistry(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scope]
  );
  // In the workspace the URL is the active tab's, so only a page of its own
  // reads a hand-off there.
  const viewParam = searchParams.get(VIEW_PARAM);
  const restoreParam = searchParams.get(RESTORE_PARAM);
  const urlHandoff = useMemo(
    () => handoffFromSearch(searchParams),
    // The two values, so that another parameter's change is no new hand-off.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewParam, restoreParam]
  );
  const handoff = tabKey === undefined ? urlHandoff : (handoffProp ?? null);
  // Its tab pages are for the drawing it opened: a reload, the operator's or
  // the screen's own, starts on the screen's first pages.
  const [opened, setOpened] = useState({ handoff, drawing });
  if (opened.handoff !== handoff) setOpened({ handoff, drawing });
  const openPages =
    opened.handoff === handoff && opened.drawing === drawing
      ? (handoff?.tabs ?? undefined)
      : undefined;
  const address = { category: category ?? '', id: id ?? '', macros };
  useRecordProvider(active, address, () => {
    if (state.status === 'error' || crashed.current) return null;
    const drawn = state.status === 'ready' ? screenStatus.get() : 'loading';
    if (drawn === 'failed') return null;
    const badge = services.backend?.getSnapshot() ?? null;
    return {
      screenStatus: drawn,
      valueSource: services.valueSource ?? 'mock',
      badge,
      screen: {
        category: category ?? '',
        id: id ?? '',
        rev: state.status === 'ready' ? (state.entry.rev ?? null) : null,
        macros: screenMacros,
        document: state.status === 'ready' ? state.screen : null,
      },
      nodes: liveRegistry.entries(),
      channel: (name) => channels.snapshot(name),
      baseline: (name) => channels.baseline(name),
      openedAt: channels.openedAt,
      writes: writeGate?.writeLog().filter(({ order }) => order >= firstWrite) ?? [],
    };
  });

  // The screen's `$(DID)`: one per open screen, the same in the PV list. A new
  // screen in the same page (a page tab or a link followed in place on /s/)
  // is another open screen and gets a new one, as it gets a new scope.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const displayId = useMemo(() => newDisplayId(), [category, id]);
  // ?render=edm|carbon overrides the configured render mode (main.tsx's
  // RenderModeContext) for this page; an unknown value is ignored.
  const renderMode = parseRenderMode(searchParams.get(RENDER_QUERY_PARAM)) ?? undefined;

  const resolveScreen = useMemo(
    () =>
      state.status === 'ready' ? makeResolveScreen(screensBaseUrl, state.entry.path) : undefined,
    // generation: a new identity makes ScreenRenderer refetch its embeds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [screensBaseUrl, state, generation]
  );
  // The embeds in flight, counted through the resolver the renderer gets.
  const embeds = useRef({ pending: 0, onSettle: null as (() => void) | null });
  const trackedResolve = useMemo(() => {
    if (resolveScreen === undefined) return undefined;
    const tracked: typeof resolveScreen = (ref) => {
      embeds.current.pending += 1;
      const pending = resolveScreen(ref);
      const done = () => {
        embeds.current.pending -= 1;
        embeds.current.onSettle?.();
      };
      pending.then(done, done);
      return pending;
    };
    return tracked;
  }, [resolveScreen]);
  const onReadyRef = useRef(onReady);
  useLayoutEffect(() => {
    onReadyRef.current = onReady;
  });
  const settledFor = useRef<LoadState | null>(null);
  // Tells the loading bar, which alone re-renders for it.
  const [settleSignal] = useState(() => createSignal<string | null>(null));
  useEffect(() => {
    if (state.status === 'loading') {
      crashed.current = false;
      status.loading();
      return;
    }
    if (settledFor.current === state) return;
    if (state.status === 'error') status.failed();
    else if (!crashed.current) status.loading();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (embeds.current.pending > 0 || settledFor.current === state) return;
        settledFor.current = state;
        if (answered !== null) settleSignal.set(answered);
        onReadyRef.current?.();
        if (state.status === 'ready' && !crashed.current) status.mounted(channels);
      }, EMBED_QUIET_MS);
    };
    const counter = embeds.current;
    counter.onSettle = check;
    check();
    return () => {
      clearTimeout(timer);
      if (counter.onSettle === check) counter.onSettle = null;
    };
    // `answered` changes only together with `state`.
  }, [state, answered, settleSignal, status, channels]);
  const resolveAsset = useMemo(
    () =>
      state.status === 'ready' ? makeResolveAsset(screensBaseUrl, state.entry.path) : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [screensBaseUrl, state, generation]
  );

  const title = state.status === 'ready' ? state.screen.metadata.title : 'Canopy Screens';
  const noticeHost = useMemo<WriteToastHost | null>(
    () => (chrome ? { element: noticeColumn, title } : null),
    [chrome, noticeColumn, title]
  );

  // Zoom (zoomable pages only). The fit area is the scroll container's client
  // box less the canvas padding; it depends only on the page layout, never on
  // the scaled screen: in fit-page mode the container does not scroll, and in
  // fit-width mode it keeps its vertical scrollbar's room whether or not the
  // bar shows (index.css), so no scrollbar can appear, shrink the area, and
  // re-trigger a fit.
  const zoom = useZoom();
  const zoomed = !chrome && zoomable;
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const area = useClientSize(zoomed ? scroller : null);
  const screenSize = state.status === 'ready' ? state.screen.metadata.size : undefined;
  const fitting = zoom.mode === 'fit';
  const fittingWidth = zoom.mode === 'width';
  const scale = !zoomed
    ? 1
    : fitting
      ? fitScale(
          area.width - 2 * CANVAS_PADDING,
          area.height - 2 * CANVAS_PADDING,
          screenSize?.width ?? 0,
          screenSize?.height ?? 0
        )
      : fittingWidth
        ? fitWidthScale(area.width - 2 * CANVAS_PADDING, screenSize?.width ?? 0)
        : zoom.scale;
  // A screen opened in this tab (a link followed, Back, Forward) starts at its
  // top-left corner, not where the screen before it was scrolled to.
  useLayoutEffect(() => {
    scroller?.scrollTo?.(0, 0);
  }, [scroller, category, id]);

  const readyTitle = state.status === 'ready' ? title : undefined;
  useEffect(() => {
    if (readyTitle !== undefined) onTitle?.(readyTitle);
  }, [readyTitle, onTitle]);
  // A layout effect, so the host's title bar shows the new scale in the same
  // frame as the canvas (a passive effect leaves it one render behind).
  useLayoutEffect(() => {
    if (zoomed) onZoom?.(scale);
  }, [zoomed, scale, onZoom]);

  // The element that shows the screen as displayed: the zoom box, which has
  // the scaled size, or unzoomed the box that shrink-wraps the screen root.
  const [zoomBox, setZoomBox] = useState<HTMLDivElement | null>(null);
  const [screenBox, setScreenBox] = useState<HTMLDivElement | null>(null);
  const element = zoomed ? zoomBox : screenBox;
  // Ctrl or Cmd with the wheel, or a pinch, on the drawing zooms it (zoomGesture.ts).
  useZoomGesture({
    scroller: zoomed ? scroller : null,
    drawing: zoomBox,
    scale,
    setManual: zoom.setManual,
  });

  const ready = state.status === 'ready' ? state : undefined;
  // The page: the open screen's, and while a document loads or when it fails,
  // the page a screen stated for it before (none when no such screen was open).
  const statedPage = useMemo(
    () => (ready ? readPage(ready.screen, ready.entry.path) : null),
    [ready]
  );
  const readyPath = ready?.entry.path;
  const readyScreen = ready ? `${ready.entry.category}/${ready.entry.id}` : undefined;
  useEffect(() => {
    if (statedPage && readyPath !== undefined) holdPage(screensBaseUrl, readyPath, statedPage);
  }, [screensBaseUrl, readyPath, statedPage]);
  // Where the screen is, for Recent and the tab row (screenPlaces.ts).
  useEffect(() => {
    if (readyScreen !== undefined) learnPage(readyScreen, statedPage ?? EMPTY_PAGE);
  }, [readyScreen, statedPage]);
  // The manifest's entry for the screen, for the head while its document
  // loads or fails.
  const shared = useContext(SharedManifestContext);
  const listed =
    shared !== null && shared.base === screensBaseUrl
      ? shared.manifest?.screens.find((s) => s.category === category && s.id === id)
      : undefined;
  // A document that failed keeps the held page too, so the operator can still
  // pick another tab. The page is held under the document's manifest path.
  const headPage =
    ready || category === undefined || id === undefined
      ? statedPage
      : heldPage(screensBaseUrl, listed?.path ?? listedDocumentPath({ category, id }));
  // The PVs as rendered: same document, macros and embed resolver (whose
  // fetches the renderer already made, so collecting costs no requests), and
  // without the notes while they are hidden.
  const notesShown = useNotesShown();
  const collectPVs = useMemo(
    () =>
      ready
        ? () =>
            collectScreenPVs(ready.screen, {
              macros: screenMacros,
              resolveScreen,
              displayId,
              ...(notesShown ? {} : { hideNode: isNote }),
            })
        : undefined,
    [ready, screenMacros, resolveScreen, displayId, notesShown]
  );
  // Notes on the data (notes.ts): how many the open screen has, its embeds
  // included, counted once its document is here; drawn only while shown.
  const [notes, setNotes] = useState<{ of: LoadState; count: number } | null>(null);
  useEffect(() => {
    if (!ready) return;
    let live = true;
    countNotes(ready.screen, { macros: screenMacros, resolveScreen, displayId }).then(
      (count) => {
        if (live) setNotes({ of: ready, count });
      },
      () => {}
    );
    return () => {
      live = false;
    };
  }, [ready, screenMacros, resolveScreen, displayId]);
  const noteCount = notes !== null && notes.of === ready ? notes.count : 0;
  const target = useMemo<ScreenTarget | null>(
    () =>
      ready && category !== undefined && id !== undefined
        ? {
            category,
            id,
            title: ready.screen.metadata.title,
            macros,
            element,
            documentUrl: screenDocumentUrl(screensBaseUrl, ready.entry.path),
            size: ready.screen.metadata.size,
            reload,
            collectPVs,
          }
        : null,
    [ready, category, id, macros, element, screensBaseUrl, reload, collectPVs]
  );
  useEffect(() => {
    onScreen?.(target);
  }, [onScreen, target]);
  useEffect(() => () => onScreen?.(null), [onScreen]);

  // Only the shown screen fits the print (hidden workspace tabs stay mounted).
  usePrintFit(active ? ready?.screen.metadata.size : undefined);

  // The window commands of the screen's widgets act on this screen: the
  // host the page sits in, with reload, print and maximize bound here.
  const outerHost = useContext(ActionHostContext);
  const live = useRef({ heldKey, screenMacros, target, element, writeGate });
  useLayoutEffect(() => {
    live.current = { heldKey, screenMacros, target, element, writeGate };
  });
  const reloadScreen = useCallback((replaced?: Readonly<Record<string, string>>) => {
    const now = live.current;
    // What the action list asks after this is its own and stays open.
    now.writeGate?.dropOpen();
    setHeld({ key: now.heldKey, macros: { ...now.screenMacros, ...replaced } });
    setReloadedAt({ gate: now.writeGate, sent: now.writeGate?.sentCount() ?? 0 });
    setScreenReloads((n) => n + 1);
  }, []);
  const printThis = useCallback(() => {
    const now = live.current.target;
    if (now === null || now.element === null) return;
    printScreen(now.element, now.size);
  }, []);
  const computedMacros = useMemo(() => computedMacroNames(ready?.screen), [ready]);
  const screenHost = useMemo<ActionHost>(
    () => ({
      ...outerHost,
      reload: reloadScreen,
      print: printThis,
      maximize: (fullScreen: boolean) => {
        if (!fullScreen && outerHost.maximize) outerHost.maximize(false);
        else requestFullScreen(live.current.element);
      },
      computedMacros,
    }),
    [outerHost, reloadScreen, printThis, computedMacros]
  );

  // The link that reopens the screen: its workspace tab's URL, or the /s/
  // page's own.
  const location = useLocation();
  const href = useHref(
    tabKey !== undefined ? urlForKey(tabKey) : location.pathname + withoutHandoff(location.search)
  );
  const link = useMemo(() => new URL(href, window.location.href).href, [href]);
  // The /s/ page's head binds its own shortcuts.
  const ownControls = useMemo<PageHeadControls | undefined>(
    () => (chrome ? { config, relay: null } : undefined),
    [chrome, config]
  );
  const headZoom: ScreenZoom | undefined = zoomed
    ? {
        scale,
        fitWidth: fittingWidth,
        fit: fitting,
        onZoomOut: () => zoom.setManual(stepZoom(scale, -1)),
        onZoomIn: () => zoom.setManual(stepZoom(scale, 1)),
        onFitWidth: zoom.setFitWidth,
        onFit: zoom.setFit,
        onActualSize: zoom.setActual,
      }
    : undefined;
  // The title: the open screen's, and while it loads or fails, the manifest's.
  const headTitle = ready ? title : (listed?.title ?? id ?? '');

  const renderer =
    state.status === 'ready' ? (
      <ScreenRenderer
        key={drawing}
        screen={state.screen}
        macros={screenMacros}
        displayId={displayId}
        resolveScreen={trackedResolve}
        resolveAsset={resolveAsset}
        colorScheme={colorScheme}
        renderMode={renderMode}
        hideNode={notesShown ? undefined : isNote}
        liveRegistry={liveRegistry}
        openPages={openPages}
      />
    ) : null;

  const page = (
    <div className="viewer-page">
      <PageHead
        page={headPage ?? EMPTY_PAGE}
        title={headTitle}
        detail={target ? screenDetail(target) : undefined}
        notes={noteCount}
        zoom={headZoom}
        screen={target}
        link={link}
        tabKey={tabKey}
        controls={ownControls}
        lead={
          chrome ? (
            <Link className="viewer-back" to="/">
              All screens
            </Link>
          ) : undefined
        }
        trail={chrome ? <TargetBadge /> : undefined}
      />
      {underHead}
      {state.status === 'ready' && state.problems.length > 0 && (
        // Above <main>, not inside it: the zoom fit measures <main>'s client
        // box, so the notice takes its height from the column, not the fit.
        <InvalidScreenNotice path={state.entry.path} problems={state.problems} />
      )}
      {handoff !== null && handoff.restore !== null && (
        // Above <main> for the same reason, and outside the screen's own
        // element, so no picture of the screen shows it.
        <RestoreBar
          handoff={handoff}
          tabKey={tabKey}
          config={chrome ? config : undefined}
          page={{
            category,
            id,
            macros: screenMacros,
            registry: liveRegistry,
            drawing,
            gate: writeGate,
            writes: services.writes,
          }}
          status={screenStatus}
        />
      )}
      <ScreenLoading
        signal={settleSignal}
        wanted={wanted}
        pending={answered !== wanted}
        status={state.status}
      />
      <main
        ref={zoomed ? setScroller : undefined}
        className={
          'viewer-content viewer-content--screen' +
          (zoomed && fitting ? ' viewer-content--fit' : '') +
          (zoomed && fittingWidth ? ' viewer-content--fit-width' : '')
        }
      >
        {state.status === 'error' && <ErrorPanel title={state.title} detail={state.detail} />}
        {state.status === 'ready' && (
          <ActionHostContext.Provider value={screenHost}>
            <ScreenErrorBoundary screenId={state.screen.id} onError={onCrash}>
              <PVServiceProvider service={channels.pv}>
                <ScreenWriteGateProvider gate={writeGate}>
                  <FormulaSubscriberContext.Provider value={scope.formulas}>
                    <div className="viewer-canvas">
                      {zoomed && screenSize ? (
                        // The outer box takes the scaled size, so layout and
                        // scrollbars see the zoomed extent; the inner box keeps
                        // the authored size and scales from its top-left corner.
                        // Hit-testing follows the transform, so widgets stay
                        // clickable at any zoom.
                        <div
                          ref={setZoomBox}
                          className="viewer-zoom"
                          style={{
                            width: scaledPx(screenSize.width, scale),
                            height: scaledPx(screenSize.height, scale),
                          }}
                        >
                          <div
                            className="viewer-zoom__scaled"
                            style={{
                              width: screenSize.width,
                              height: screenSize.height,
                              transform: `scale(${scale})`,
                            }}
                          >
                            {renderer}
                          </div>
                        </div>
                      ) : (
                        <div ref={setScreenBox} className="viewer-screen">
                          {renderer}
                        </div>
                      )}
                    </div>
                  </FormulaSubscriberContext.Provider>
                </ScreenWriteGateProvider>
              </PVServiceProvider>
            </ScreenErrorBoundary>
          </ActionHostContext.Provider>
        )}
      </main>
    </div>
  );
  if (!chrome) return page;
  return (
    <WriteToastHostContext.Provider value={noticeHost}>
      {page}
      <WriteToastColumn onElement={setNoticeColumn} />
      <MachineToasts column={noticeColumn} gates={gates} />
    </WriteToastHostContext.Provider>
  );
}
