// The tabs of a page: several screens about one thing (a device's controls,
// its channels, its calibration), shown as one page with a tab for each.
//
// A screen states the page it belongs to in a prop of its root node:
//
//   "page": {
//     "tab": "Channels",
//     "tabs": [
//       { "label": "Operate",  "file": "../card/qf1.screen.json" },
//       { "label": "Channels", "file": "../channels/qf1.screen.json" }
//     ]
//   }
//
// `tabs` lists every screen of the page in display order, this screen
// included; `file` is a display file as an `open_display` action names one,
// relative to the screen that states it. `tab` is the label of this screen's
// own entry. Every screen of a page states the same labels in the same order,
// so the row does not move when a tab is opened.
//
// Any other shape is no page: the screen is shown without a tab row, and the
// console names what is wrong with the value.
//
// The rows the open screens stated are remembered by the document each tab
// opens (holdPageTabs), so a tab that is opened shows its row at once, with
// its own entry marked, while its document loads.

import type { ScreenJSON } from '@slaclab/canopy-screen-ir';
import { normalizePath } from './actionHost.js';
import { directoryOf } from './api.js';

/** The root prop that states the page. */
export const PAGE_PROP = 'page';
/** The most tabs a page has. */
export const MAX_PAGE_TABS = 12;
/** The longest tab label, in characters. */
export const MAX_PAGE_TAB_LABEL = 40;
/** The most documents a row is remembered for. */
export const MAX_HELD_ROWS = 256;

/** One entry of a `page` prop, as written. */
export interface StatedTab {
  readonly label: string;
  /** The display file of the tab's screen, relative to the screen that states it. */
  readonly file: string;
}

export type ParsedPage =
  | { readonly tabs: readonly StatedTab[]; readonly current: number }
  | { readonly error: string };

export interface PageTab {
  readonly label: string;
  /** The manifest path of the tab's document. */
  readonly path: string;
}

export interface PageTabs {
  readonly tabs: readonly PageTab[];
  /** The index in `tabs` of the open screen. */
  readonly current: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isLabel(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= MAX_PAGE_TAB_LABEL;
}

/** A root node's `page` prop, or what is wrong with it; null when the prop is absent. */
export function parsePage(raw: unknown): ParsedPage | null {
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw)) return { error: 'page: not an object' };
  const { tab, tabs } = raw;
  if (!Array.isArray(tabs)) return { error: 'page.tabs: not a list' };
  if (tabs.length < 2) return { error: 'page.tabs: a page has at least two tabs' };
  if (tabs.length > MAX_PAGE_TABS) return { error: `page.tabs: more than ${MAX_PAGE_TABS} tabs` };
  const out: StatedTab[] = [];
  const labels = new Set<string>();
  for (const [index, item] of tabs.entries()) {
    const here = `page.tabs[${index}]`;
    if (!isRecord(item)) return { error: `${here}: not an object` };
    const { label, file } = item;
    if (!isLabel(label)) {
      return { error: `${here}: label is not a text of 1 to ${MAX_PAGE_TAB_LABEL} characters` };
    }
    if (labels.has(label)) return { error: `${here}: label "${label}" is stated twice` };
    if (typeof file !== 'string' || file.trim() === '') return { error: `${here}: no file` };
    labels.add(label);
    out.push({ label, file });
  }
  const current = out.findIndex((entry) => entry.label === tab);
  if (current === -1) return { error: 'page.tab: names no label of page.tabs' };
  return { tabs: out, current };
}

/**
 * The tabs `screen` states, each with the manifest path of its document
 * (`screenPath` is the path of `screen`'s own), or null when it states none
 * or states them wrongly.
 */
export function readPageTabs(screen: ScreenJSON, screenPath: string): PageTabs | null {
  const props: unknown = screen.root.props;
  const parsed = parsePage(isRecord(props) ? props[PAGE_PROP] : undefined);
  if (parsed === null) return null;
  if ('error' in parsed) {
    console.warn(`[canopy-viewer] screen '${screen.id}': ${parsed.error}; shown without tabs`);
    return null;
  }
  const directory = directoryOf(screenPath);
  return {
    tabs: parsed.tabs.map(({ label, file }) => ({ label, path: normalizePath(directory + file) })),
    current: parsed.current,
  };
}

// The row last stated for each document a tab opens, newest last.
const held = new Map<string, PageTabs>();

function heldKey(screensBaseUrl: string, path: string): string {
  return `${screensBaseUrl}|${path}`;
}

/** Remember `page` for the document of each of its tabs, with that tab marked. */
export function holdPageTabs(screensBaseUrl: string, page: PageTabs): void {
  for (const [current, entry] of page.tabs.entries()) {
    const key = heldKey(screensBaseUrl, entry.path);
    held.delete(key);
    held.set(key, current === page.current ? page : { tabs: page.tabs, current });
  }
  for (const key of held.keys()) {
    if (held.size <= MAX_HELD_ROWS) break;
    held.delete(key);
  }
}

/** The row remembered for the document at `path`, or null. */
export function heldPageTabs(screensBaseUrl: string, path: string): PageTabs | null {
  return held.get(heldKey(screensBaseUrl, path)) ?? null;
}

/** Forget every remembered row (tests). */
export function resetPageTabs(): void {
  held.clear();
}
