// A hover display: while the pointer is over a node whose props carry
// `hoverDisplay: { file, macros?, delayMs? }`, the named screen is drawn next
// to the pointer, as caQtDM's caWidget hover popup is (its own small window).
//
// - It opens `delayMs` after the pointer comes onto the node (absent or 0: at
//   once); leaving before then opens nothing. It follows the pointer while
//   open and goes away when the pointer leaves.
// - Its file resolves as an embedded screen's does (`embedFile`), with the
//   hosting screen's macros and the display's own `macros` list. A file that
//   does not resolve, or a screen that does not load, shows nothing and says
//   so once on the console.
// - It is drawn in the top screen's hover-label layer (a fixed layer over the
//   whole page), so no clipping screen root or container cuts it, and it is
//   flipped to the other side of the pointer where it would pass the edge of
//   the viewport.
// - It takes no input: no pointer (`pointer-events: none`, `inert`), and
//   every action inside it runs against an inert host, so it opens, closes,
//   navigates and reports nothing.
//
// This module owns the shell (timing, pointer, placement, portal, inert
// host). The screen inside is drawn by the renderer, which keeps the
// embedded-screen path to itself, through `render`.

import { useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { isSupportedSchemaVersion } from '@slaclab/canopy-screen-ir';
import type { MacroValues, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { RestoreOffersContext } from '@slaclab/canopy-screen-widgets';
import { ActionHostContext } from '../actions/ActionHostContext.js';
import type { ActionHost } from '../actions/ActionHostContext.js';
import { embedFile } from './collectPVs.js';
import { HoverLabelLayerContext } from './hover.js';
import { PositionHoverStoreContext } from './positionHover.js';

/** A node's `hoverDisplay` prop, read. */
export interface HoverDisplaySpec {
  /** The screen's file, as substituted with the hosting screen's macros. */
  readonly file: string;
  /** The macros handed to the screen, as written (resolved by `childMacros`). */
  readonly macros?: Record<string, string>;
  /** How long the pointer stays before the display opens, ms; 0 = at once. */
  readonly delayMs: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stringRecord(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) if (typeof v === 'string') out[k] = v;
  return out;
}

/** The node's hover display, or null where its props carry none (or no file). */
export function readHoverDisplay(
  props: Readonly<Record<string, unknown>>
): HoverDisplaySpec | null {
  const raw = props.hoverDisplay;
  if (!isRecord(raw) || typeof raw.file !== 'string' || raw.file === '') return null;
  const delay = raw.delayMs;
  const delayMs = typeof delay === 'number' && Number.isFinite(delay) && delay > 0 ? delay : 0;
  const macros = stringRecord(raw.macros);
  return macros === undefined ? { file: raw.file, delayMs } : { file: raw.file, macros, delayMs };
}

/** The node's `hoverDisplay` prop as authored (before macro substitution); empty when absent. */
function authoredHoverDisplay(node: WidgetNode): Record<string, unknown> {
  return isRecord(node.props.hoverDisplay) ? node.props.hoverDisplay : {};
}

/**
 * The hover display's file as an embedded screen's file resolves
 * (`embedFile`): the authored `hoverDisplay.file`, expanded with the hosting
 * screen's macros and the display's own `macros` list (as written, so a value
 * naming a hosting macro resolves once). Undefined where it does not resolve.
 */
export function hoverDisplayFile(
  node: WidgetNode,
  spec: HoverDisplaySpec,
  macros: MacroValues
): string | undefined {
  const authored = authoredHoverDisplay(node);
  const authoredMacros = hoverDisplayMacros(node, spec);
  const handed: Record<string, Record<string, string>> = authoredMacros === undefined
    ? {}
    : { macros: authoredMacros };
  const view: WidgetNode = {
    id: node.id,
    type: node.type,
    geometry: node.geometry,
    props: {
      ...(typeof authored.file === 'string' ? { file: authored.file } : {}),
      ...handed,
    },
  };
  return embedFile(view, { file: spec.file, ...handed }, macros);
}

/** The display's own macros list as written, for `childMacros`. */
export function hoverDisplayMacros(
  node: WidgetNode,
  spec: HoverDisplaySpec
): Record<string, string> | undefined {
  return stringRecord(authoredHoverDisplay(node).macros) ?? spec.macros;
}

/**
 * The host a hover display's actions run against: every member a silent
 * no-op, and no optional member, so nothing inside it opens, closes,
 * navigates, reloads, prints or reports anything.
 */
const inertActionHost: ActionHost = {
  resolveManifest: () => null,
  navigate: () => {},
  openWindow: () => {},
  close: () => {},
  showError: () => {},
};

// ── The pointer ─────────────────────────────────────────────────────────────

/** Where the pointer last was, in client coordinates; null before it moved. */
let pointer: { readonly x: number; readonly y: number } | null = null;
const pointerListeners = new Set<() => void>();
let tracking = false;

/** Starts tracking the pointer over the page (once; captured, so it is first). */
function trackPointer(): void {
  if (tracking || typeof document === 'undefined') return;
  tracking = true;
  document.addEventListener(
    'mousemove',
    (e) => {
      pointer = { x: e.clientX, y: e.clientY };
      for (const listener of pointerListeners) listener();
    },
    { capture: true, passive: true }
  );
}

function subscribePointer(listener: () => void): () => void {
  pointerListeners.add(listener);
  return () => pointerListeners.delete(listener);
}

const noSubscribe = () => () => {};
const pointerNow = () => pointer;

// ── Placement ───────────────────────────────────────────────────────────────

/** Room between the pointer and the display, viewport px. */
const HOVER_DISPLAY_OFFSET = 12;

/**
 * Where the display's top-left corner goes in its layer (layer px): beside
 * the pointer, below and to the right, flipped to the left of or above it
 * where it would pass the viewport's right or bottom edge, and kept on the
 * viewport. `size` is the display's own size (authored px); `zoom` is how
 * much the layer scales what is drawn in it.
 */
export function placeHoverDisplay(
  at: { x: number; y: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  layer: { left: number; top: number; zoom: number }
): { left: number; top: number } {
  const w = size.width * layer.zoom;
  const h = size.height * layer.zoom;
  const side = (p: number, extent: number, room: number) => {
    const after = p + HOVER_DISPLAY_OFFSET;
    if (after + extent <= room) return after;
    return Math.max(0, p - HOVER_DISPLAY_OFFSET - extent);
  };
  const x = side(at.x, w, viewport.width);
  const y = side(at.y, h, viewport.height);
  return { left: (x - layer.left) / layer.zoom, top: (y - layer.top) / layer.zoom };
}

function layerFrame(layer: HTMLElement): { left: number; top: number; zoom: number } {
  const rect = layer.getBoundingClientRect();
  const zoom = layer.offsetWidth > 0 && rect.width > 0 ? rect.width / layer.offsetWidth : 1;
  return { left: rect.left, top: rect.top, zoom };
}

// ── The display ─────────────────────────────────────────────────────────────

const warned = new Set<string>();

function warnOnce(ref: string, why: string): void {
  if (warned.has(ref)) return;
  warned.add(ref);
  console.warn(`[canopy-screen-runtime] hover display '${ref}' not shown: ${why}`);
}

type Loaded = { ref: string; screen: ScreenJSON | null };

interface HoverDisplayProps {
  /** Whether the pointer is over the hosting node. */
  over: boolean;
  /** The display's delay, ms (0: at once). */
  delayMs: number;
  /** The resolved, root-relative ref of the screen; undefined where it does not resolve. */
  screenRef: string | undefined;
  /** Why the screen may not be loaded here (a cycle, too deep), or null. */
  refused: string | null;
  resolveScreen?: (ref: string) => Promise<ScreenJSON>;
  /** Draws the loaded screen as a screen root, opened at `openedAt`. */
  render: (screen: ScreenJSON, screenRef: string, openedAt: Date) => ReactNode;
}

/**
 * The hover display of one node: nothing while closed; while open, the
 * screen `render` draws, in the top screen's hover-label layer beside the
 * pointer, taking no input.
 */
export function HoverDisplay({
  over,
  delayMs,
  screenRef,
  refused,
  resolveScreen,
  render,
}: HoverDisplayProps) {
  const layer = useContext(HoverLabelLayerContext);
  // When the display opened: its own open time, as caQtDM's popup is a
  // window of its own; null while closed.
  const [openedAt, setOpenedAt] = useState<Date | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(trackPointer, []);

  // The pointer coming on opens at once without a delay; leaving closes.
  // Adjusted as the node renders, so no frame shows the old state.
  const [wasOver, setWasOver] = useState(over);
  if (over !== wasOver) {
    setWasOver(over);
    setOpenedAt(over && delayMs <= 0 ? new Date() : null);
  }
  // With a delay, it opens only if the pointer stays that long.
  useEffect(() => {
    if (!over || delayMs <= 0) return undefined;
    const timer = setTimeout(() => setOpenedAt(new Date()), delayMs);
    return () => clearTimeout(timer);
  }, [over, delayMs]);

  const open = openedAt !== null;
  const why =
    screenRef === undefined
      ? 'its file does not resolve'
      : refused !== null
        ? refused
        : resolveScreen === undefined
          ? 'no resolveScreen provided'
          : null;
  const current = loaded !== null && loaded.ref === screenRef ? loaded : null;

  useEffect(() => {
    if (!open) return undefined;
    if (why !== null) {
      warnOnce(screenRef ?? '(unresolved file)', why);
      return undefined;
    }
    if (current !== null || screenRef === undefined || resolveScreen === undefined)
      return undefined;
    let cancelled = false;
    resolveScreen(screenRef).then(
      (screen) => {
        if (cancelled) return;
        if (!isSupportedSchemaVersion(screen.schemaVersion)) {
          warnOnce(screenRef, `schema version ${String(screen.schemaVersion)} is not supported`);
          setLoaded({ ref: screenRef, screen: null });
        } else setLoaded({ ref: screenRef, screen });
      },
      (err: unknown) => {
        if (cancelled) return;
        warnOnce(screenRef, err instanceof Error ? err.message : String(err));
        setLoaded({ ref: screenRef, screen: null });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [open, why, current, screenRef, resolveScreen]);

  const at = useSyncExternalStore(open ? subscribePointer : noSubscribe, pointerNow, pointerNow);

  if (!open || layer === null || at === null || current === null || current.screen === null)
    return null;
  const screen = current.screen;
  const place = placeHoverDisplay(at, screen.metadata.size, viewportSize(), layerFrame(layer));
  return createPortal(
    <ActionHostContext.Provider value={inertActionHost}>
      <RestoreOffersContext.Provider value={false}>
        <PositionHoverStoreContext.Provider value={null}>
          <div
            data-canopy-hover-display=""
            inert
            style={{
              position: 'absolute',
              left: place.left,
              top: place.top,
              pointerEvents: 'none',
            }}
          >
            {render(screen, current.ref, openedAt)}
          </div>
        </PositionHoverStoreContext.Provider>
      </RestoreOffersContext.Provider>
    </ActionHostContext.Provider>,
    layer
  );
}

function viewportSize(): { width: number; height: number } {
  return { width: window.innerWidth, height: window.innerHeight };
}
