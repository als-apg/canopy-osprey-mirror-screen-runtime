// What a screen states about its page: the tabs of the page (several screens
// about one thing: a device's controls, its channels, its calibration, shown
// as one page with a tab for each), the path of pages above it, the way up to
// the screen the thing belongs to, the identifier of the thing, one line about
// it, and the stamp of the model the screen was drawn from.
//
// A screen states its page in a prop of its root node:
//
//   "page": {
//     "id": "SR01C:QF1",
//     "path": [
//       { "label": "Facility overview", "file": "../home.screen.json" },
//       { "label": "Sector 1", "file": "../sector/sr01.screen.json" }
//     ],
//     "up": { "label": "Sector 1", "file": "../sector/sr01.screen.json" },
//     "tab": "Channels",
//     "tabs": [
//       { "label": "Operate",  "file": "../card/qf1.screen.json" },
//       { "label": "Channels", "file": "../channels/qf1.screen.json" }
//     ],
//     "about": "powered by RACK01:PS4",
//     "model": "2e89c696"
//   }
//
// Every key is optional. `tabs` lists every screen of the page in display
// order, this screen included; `file` (also in `path` and `up`) is a display
// file as an `open_display` action names one, relative to the screen that
// states it. `tab` is the label of this screen's own entry. `path` lists the
// pages above this one, the top first; `up` is the page directly above (the
// last of `path` when both are stated). Every screen of a page states the
// same labels in the same order, and the same `id`, `path` and `up`, so the
// head does not move when a tab is opened. Each part is valid on a screen
// with no tabs.
//
// Each part is read alone: a part of any other shape is ignored, the console
// names what is wrong with it, and the parts that are right still show.
// Unknown keys are ignored.
//
// The pages the open screens stated are remembered by the document each tab
// opens (holdPage), so a tab that is opened shows its head at once, with its
// own entry marked, while its document loads.

import type { ScreenJSON } from '@slaclab/canopy-screen-ir';
import { normalizePath } from './actionHost.js';
import { directoryOf } from './api.js';

/** The root prop that states the page. */
export const PAGE_PROP = 'page';
/** The most tabs a page has. */
export const MAX_PAGE_TABS = 12;
/** The longest label of a tab, a path step or the way up, in characters. */
export const MAX_PAGE_TAB_LABEL = 40;
/** The longest identifier, in characters. */
export const MAX_PAGE_ID = 80;
/** The most pages a path lists. */
export const MAX_PAGE_PATH = 8;
/** The longest line about the thing, in characters. */
export const MAX_PAGE_ABOUT = 120;
/** The longest model stamp, in characters. */
export const MAX_PAGE_MODEL = 40;
/** The most documents a page is remembered for. */
export const MAX_HELD_ROWS = 256;

/** A tab or the way up, as written. */
export interface StatedTab {
  readonly label: string;
  /** The display file of its screen, relative to the screen that states it. */
  readonly file: string;
}

/** A `page` prop as written, each part null when absent or ignored. */
export interface ParsedPage {
  readonly tabs: { readonly tabs: readonly StatedTab[]; readonly current: number } | null;
  readonly id: string | null;
  readonly path: readonly StatedTab[] | null;
  readonly up: StatedTab | null;
  readonly about: string | null;
  readonly model: string | null;
  /** What is wrong with each ignored part. */
  readonly problems: readonly string[];
}

/** A tab, or the way up, with the manifest path of its document. */
export interface PageTab {
  readonly label: string;
  /** The manifest path of the document. */
  readonly path: string;
}

export interface PageTabs {
  readonly tabs: readonly PageTab[];
  /** The index in `tabs` of the open screen. */
  readonly current: number;
}

/** The page as it shows: each part null when the screen states none. */
export interface StatedPage {
  readonly tabs: PageTabs | null;
  /** The identifier of the thing the screen is about. */
  readonly id: string | null;
  /** The pages above this one, the top first. */
  readonly path: readonly PageTab[] | null;
  /** The screen the thing belongs to. */
  readonly up: PageTab | null;
  /** One line about the thing. */
  readonly about: string | null;
  /** The stamp of the model the screen was drawn from. */
  readonly model: string | null;
}

/** A page that states nothing. */
export const EMPTY_PAGE: StatedPage = {
  tabs: null,
  id: null,
  path: null,
  up: null,
  about: null,
  model: null,
};

/** The links above the page, the top first: its path, else its way up, else none. */
export function pathOf(page: StatedPage): readonly PageTab[] {
  if (page.path !== null) return page.path;
  return page.up !== null ? [page.up] : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= max;
}

function isLine(value: unknown, max: number): value is string {
  return isText(value, max) && !/[\r\n]/.test(value);
}

function isFile(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** `tab` and `tabs` of a page, or what is wrong with them. */
function parseTabs(tab: unknown, tabs: unknown): ParsedPage['tabs'] | string {
  if (!Array.isArray(tabs)) return 'page.tabs: not a list';
  if (tabs.length < 2) return 'page.tabs: a page has at least two tabs';
  if (tabs.length > MAX_PAGE_TABS) return `page.tabs: more than ${MAX_PAGE_TABS} tabs`;
  const out: StatedTab[] = [];
  const labels = new Set<string>();
  for (const [index, item] of tabs.entries()) {
    const here = `page.tabs[${index}]`;
    if (!isRecord(item)) return `${here}: not an object`;
    const { label, file } = item;
    if (!isLine(label, MAX_PAGE_TAB_LABEL)) {
      return `${here}: label is not one line of 1 to ${MAX_PAGE_TAB_LABEL} characters`;
    }
    if (labels.has(label)) return `${here}: label "${label}" is stated twice`;
    if (!isFile(file)) return `${here}: no file`;
    labels.add(label);
    out.push({ label, file });
  }
  const current = out.findIndex((entry) => entry.label === tab);
  if (current === -1) return 'page.tab: names no label of page.tabs';
  return { tabs: out, current };
}

/** The way up of a page, or what is wrong with it. */
function parseUp(up: unknown): StatedTab | string {
  if (!isRecord(up)) return 'page.up: not an object';
  const { label, file } = up;
  if (!isLine(label, MAX_PAGE_TAB_LABEL)) {
    return `page.up: label is not one line of 1 to ${MAX_PAGE_TAB_LABEL} characters`;
  }
  if (!isFile(file)) return 'page.up: no file';
  return { label, file };
}

/** The path of a page, or what is wrong with it. */
function parsePath(path: unknown): StatedTab[] | string {
  if (!Array.isArray(path)) return 'page.path: not a list';
  if (path.length > MAX_PAGE_PATH) return `page.path: more than ${MAX_PAGE_PATH} pages`;
  const out: StatedTab[] = [];
  for (const [index, item] of path.entries()) {
    const here = `page.path[${index}]`;
    if (!isRecord(item)) return `${here}: not an object`;
    const { label, file } = item;
    if (!isLine(label, MAX_PAGE_TAB_LABEL)) {
      return `${here}: label is not one line of 1 to ${MAX_PAGE_TAB_LABEL} characters`;
    }
    if (!isFile(file)) return `${here}: no file`;
    out.push({ label, file });
  }
  return out;
}

const NOTHING: Omit<ParsedPage, 'problems'> = {
  tabs: null,
  id: null,
  path: null,
  up: null,
  about: null,
  model: null,
};

/** A root node's `page` prop, part by part; null when the prop is absent. */
export function parsePage(raw: unknown): ParsedPage | null {
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw)) return { ...NOTHING, problems: ['page: not an object'] };
  const problems: string[] = [];
  let tabs: ParsedPage['tabs'] = null;
  if (raw.tab !== undefined || raw.tabs !== undefined) {
    const parsed = parseTabs(raw.tab, raw.tabs);
    if (typeof parsed === 'string') problems.push(parsed);
    else tabs = parsed;
  }
  let id: string | null = null;
  if (raw.id !== undefined) {
    if (isLine(raw.id, MAX_PAGE_ID)) id = raw.id;
    else problems.push(`page.id: not one line of 1 to ${MAX_PAGE_ID} characters`);
  }
  let up: StatedTab | null = null;
  if (raw.up !== undefined) {
    const parsed = parseUp(raw.up);
    if (typeof parsed === 'string') problems.push(parsed);
    else up = parsed;
  }
  let path: StatedTab[] | null = null;
  if (raw.path !== undefined) {
    const parsed = parsePath(raw.path);
    if (typeof parsed === 'string') problems.push(parsed);
    else path = parsed;
  }
  let about: string | null = null;
  if (raw.about !== undefined) {
    if (isLine(raw.about, MAX_PAGE_ABOUT)) about = raw.about;
    else problems.push(`page.about: not one line of 1 to ${MAX_PAGE_ABOUT} characters`);
  }
  let model: string | null = null;
  if (raw.model !== undefined) {
    if (isLine(raw.model, MAX_PAGE_MODEL)) model = raw.model;
    else problems.push(`page.model: not one line of 1 to ${MAX_PAGE_MODEL} characters`);
  }
  return { tabs, id, path, up, about, model, problems };
}

/**
 * What `screen` states about its page, with the manifest path of each tab's
 * document and of the way up (`screenPath` is the path of `screen`'s own),
 * or null when it states nothing that shows.
 */
export function readPage(screen: ScreenJSON, screenPath: string): StatedPage | null {
  // A document whose root is no widget node states nothing: the renderer's
  // error boundary reports it, not this read.
  const root: unknown = screen.root;
  const props: unknown = isRecord(root) ? root.props : undefined;
  const parsed = parsePage(isRecord(props) ? props[PAGE_PROP] : undefined);
  if (parsed === null) return null;
  for (const problem of parsed.problems) {
    console.warn(`[canopy-viewer] screen '${screen.id}': ${problem}; ignored`);
  }
  const { tabs, id, path, up, about, model } = parsed;
  if (
    tabs === null &&
    id === null &&
    path === null &&
    up === null &&
    about === null &&
    model === null
  ) {
    return null;
  }
  const directory = directoryOf(screenPath);
  const at = ({ label, file }: StatedTab): PageTab => ({
    label,
    path: normalizePath(directory + file),
  });
  return {
    tabs: tabs && { tabs: tabs.tabs.map(at), current: tabs.current },
    id,
    path: path && path.map(at),
    up: up && at(up),
    about,
    model,
  };
}

// The page last stated for each document a tab opens, newest last.
const held = new Map<string, StatedPage>();

function heldKey(screensBaseUrl: string, path: string): string {
  return `${screensBaseUrl}|${path}`;
}

function hold(key: string, page: StatedPage): void {
  held.delete(key);
  held.set(key, page);
}

/**
 * Remember `page`, stated by the document at `screenPath`, for that document
 * and for the document of each of its tabs, with that tab marked.
 */
export function holdPage(screensBaseUrl: string, screenPath: string, page: StatedPage): void {
  const { tabs } = page;
  if (tabs !== null) {
    for (const [current, entry] of tabs.tabs.entries()) {
      const marked = current === tabs.current ? page : { ...page, tabs: { ...tabs, current } };
      hold(heldKey(screensBaseUrl, entry.path), marked);
    }
  }
  hold(heldKey(screensBaseUrl, screenPath), page);
  for (const key of held.keys()) {
    if (held.size <= MAX_HELD_ROWS) break;
    held.delete(key);
  }
}

/** The page remembered for the document at `path`, or null. */
export function heldPage(screensBaseUrl: string, path: string): StatedPage | null {
  return held.get(heldKey(screensBaseUrl, path)) ?? null;
}

/** Forget every remembered page (tests). */
export function resetPages(): void {
  held.clear();
}
