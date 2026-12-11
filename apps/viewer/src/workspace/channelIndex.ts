// A library folder's channel index: which screens show a channel, so Quick
// open finds a screen by the name of a channel on it.
//
//   file      `channel-index.json` beside the screens of one folder of the
//             library, served where they are: a screen at
//             `<screens base>/library/screens/<folder>/<path>.screen.json`
//             has its folder's index at
//             `<screens base>/library/screens/<folder>/channel-index.json`.
//             `{ "version": 1, "screens": ["<path in the folder, without
//             .screen.json>", ...], "channels": { "<channel>": [<index into
//             screens>, ...] } }`, one to three screens per channel, best
//             first. An optional `"pages": { "<path>": [[<where>, ...],
//             <tab> | null, <first tab's path> | null] }` says where each
//             screen of the folder is: the labels of its page's path below
//             the top page, the label of its own tab, and the path of the
//             first tab of its page when it is a later tab.
//   folders   the first id segment of every `library` screen of the
//             manifest; one request per folder.
//   loading   on demand (Quick open asks on its first open), once per URL for
//             the session, in a worker (channelIndexWorker.ts, reached through
//             channelIndexClient.ts), so neither the download nor the parse
//             holds up the page: the answer is kept. A folder without an index
//             (404), a body over 16 MB, more than 500,000 channels or any
//             shape but the one above leaves the folder out, with one console
//             note for it; those answers are kept too. A server error or a
//             failed request leaves the folder out for this ask only: the
//             next ask fetches it again.
//   search    in the worker too: a query of CHANNEL_QUERY_MIN or more characters, case-
//             insensitive, anywhere in the name; exact names first, then
//             names that start with it, then the rest, each in index order;
//             at most `cap` hits. Each folder's names are one lower-cased
//             string, searched with indexOf, so a query costs one pass over
//             the text and the hits it keeps. A hit opens the first of its
//             channel's screens that `resolve` finds in the manifest; a
//             channel with none is skipped.
//   pages     pageLookup answers, for a library screen, where it is and
//             (when the index names one the manifest lists) the first tab
//             of its page; a screen the index does not name has no entry.

import type { ListedScreen } from '../api.js';

export const CHANNEL_INDEX_FILE = 'channel-index.json';
/** The largest index body read, in bytes (decoded). */
export const CHANNEL_INDEX_MAX_BYTES = 16 * 1024 * 1024;
/** The most channels one index may hold. */
export const CHANNEL_INDEX_MAX_CHANNELS = 500_000;
/** The most screens one channel may name. */
const MAX_SCREENS_PER_CHANNEL = 3;
/** The shortest query that searches channel names. */
export const CHANNEL_QUERY_MIN = 3;
/** The most channel hits listed. */
export const CHANNEL_HITS_CAP = 20;

/** The manifest category the library's screens carry. */
const LIBRARY = 'library';

/** Where a screen of the folder is, as its index says. */
export interface IndexedPage {
  /** The labels of its page's path below the top page, the top first. */
  where: readonly string[];
  /** The label of its own tab; null when its page has no tabs. */
  tab: string | null;
  /** The path in the folder of its page's first tab when it is a later tab; else null. */
  first: string | null;
}

/** One folder's index, ready to search. */
export interface ChannelTable {
  folder: string;
  /** Channel names, in the index's order. */
  names: readonly string[];
  /** The names lower-cased and joined by '\n'. */
  text: string;
  /** Where each name starts in `text`. */
  starts: Int32Array;
  /** Each channel's screens, as indexes into `screens`, best first. */
  targets: readonly (readonly number[])[];
  /** The folder's screens: paths in the folder, without `.screen.json`. */
  screens: readonly string[];
  /** Where the screens are, by path in the folder (`pages`); empty without it. */
  pages: ReadonlyMap<string, IndexedPage>;
}

/** A channel that matched: its name, the matched span and the screen it opens. */
export interface ChannelHit<S = ListedScreen> {
  folder: string;
  channel: string;
  /** [start, end) of the match in `channel`; null when it cannot be placed. */
  match: readonly [number, number] | null;
  screen: S;
}

/** Finds a screen of `folder` by its path in the folder; undefined when not listed. */
export type ResolveChannelScreen<S = ListedScreen> = (
  folder: string,
  path: string
) => S | undefined;

/** One folder's `pages`, as the page lookup reads them. */
export interface FolderPages {
  folder: string;
  pages: ReadonlyMap<string, IndexedPage>;
}

/** The library folders the manifest's screens are in, sorted. */
export function libraryFolders(screens: readonly ListedScreen[]): string[] {
  const folders = new Set<string>();
  for (const screen of screens) {
    if (screen.category !== LIBRARY) continue;
    const slash = screen.id.indexOf('/');
    if (slash > 0) folders.add(screen.id.slice(0, slash));
  }
  return [...folders].sort();
}

/** The URL of `folder`'s index under the screens base. */
export function channelIndexUrl(baseUrl: string, folder: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/${LIBRARY}/screens/${encodeURIComponent(folder)}/${CHANNEL_INDEX_FILE}`;
}

/** Whether a channel hit may open `screen`: a library screen the viewer renders. */
function openable(screen: ListedScreen): boolean {
  return screen.category === LIBRARY && screen.kind === 'ir';
}

/** The ids of the manifest's library screens a channel hit may open. */
export function libraryScreenIds(screens: readonly ListedScreen[]): string[] {
  return screens.filter(openable).map((screen) => screen.id);
}

/** A lookup of the manifest's library screens by folder and path. */
export function libraryResolver(screens: readonly ListedScreen[]): ResolveChannelScreen {
  const byId = new Map<string, ListedScreen>();
  for (const screen of screens) if (openable(screen)) byId.set(screen.id, screen);
  return (folder, path) => byId.get(`${folder}/${path}`);
}

/**
 * The table of a parsed index body, or the reason it is refused. Any entry of
 * the wrong shape refuses the whole file.
 */
export function channelTable(folder: string, data: unknown): ChannelTable | string {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return 'not a JSON object';
  const { version, screens, channels, pages } = data as {
    version?: unknown;
    screens?: unknown;
    channels?: unknown;
    pages?: unknown;
  };
  if (version !== 1) return `version ${JSON.stringify(version)}, not 1`;
  if (!Array.isArray(screens) || !screens.every((s) => typeof s === 'string' && s !== '')) {
    return 'screens is not a list of paths';
  }
  if (typeof channels !== 'object' || channels === null || Array.isArray(channels)) {
    return 'channels is not an object';
  }
  const places = pageTable(pages);
  if (typeof places === 'string') return places;
  const lists = channels as Record<string, unknown>;
  const names = Object.keys(lists);
  if (names.length > CHANNEL_INDEX_MAX_CHANNELS) {
    return `${names.length} channels, more than ${CHANNEL_INDEX_MAX_CHANNELS}`;
  }
  const targets: (readonly number[])[] = new Array(names.length);
  const lower: string[] = new Array(names.length);
  const starts = new Int32Array(names.length);
  let at = 0;
  for (let i = 0; i < names.length; i++) {
    const name = names[i]!;
    if (name === '' || name.includes('\n')) return `channel name ${JSON.stringify(name)}`;
    const list = lists[name];
    if (
      !Array.isArray(list) ||
      list.length === 0 ||
      list.length > MAX_SCREENS_PER_CHANNEL ||
      !list.every((n) => Number.isInteger(n) && n >= 0 && n < screens.length)
    ) {
      return `the screens of ${name}`;
    }
    targets[i] = list as number[];
    lower[i] = name.toLowerCase();
    starts[i] = at;
    at += lower[i]!.length + 1;
  }
  return {
    folder,
    names,
    text: lower.join('\n'),
    starts,
    targets,
    screens: screens as string[],
    pages: places,
  };
}

function isLabel(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/** The `pages` section as a map, or the reason it is refused; absent is empty. */
function pageTable(pages: unknown): Map<string, IndexedPage> | string {
  const out = new Map<string, IndexedPage>();
  if (pages === undefined) return out;
  if (typeof pages !== 'object' || pages === null || Array.isArray(pages)) {
    return 'pages is not an object';
  }
  for (const [path, entry] of Object.entries(pages as Record<string, unknown>)) {
    if (
      path === '' ||
      !Array.isArray(entry) ||
      entry.length !== 3 ||
      !Array.isArray(entry[0]) ||
      !entry[0].every(isLabel) ||
      !(entry[1] === null || isLabel(entry[1])) ||
      !(entry[2] === null || isLabel(entry[2]))
    ) {
      return `the page of ${JSON.stringify(path)}`;
    }
    out.set(path, { where: entry[0] as string[], tab: entry[1], first: entry[2] });
  }
  return out;
}

/** Where a manifest screen is, as an index says. */
export interface ScreenPageInfo {
  where: readonly string[];
  tab: string | null;
  /** The first tab of its page when it is a later tab and the manifest lists that tab. */
  first: ListedScreen | null;
}

/** Finds where a manifest screen is; undefined when no index names it. */
export type PageLookup = (screen: ListedScreen) => ScreenPageInfo | undefined;

/** The page lookup of `tables` (see `pages` in the header). */
export function pageLookup(
  tables: readonly FolderPages[],
  resolve: ResolveChannelScreen
): PageLookup {
  const byFolder = new Map(tables.map((table) => [table.folder, table]));
  return (screen) => {
    if (screen.category !== LIBRARY) return undefined;
    const slash = screen.id.indexOf('/');
    if (slash <= 0) return undefined;
    const folder = screen.id.slice(0, slash);
    const page = byFolder.get(folder)?.pages.get(screen.id.slice(slash + 1));
    if (!page) return undefined;
    return {
      where: page.where,
      tab: page.tab,
      first: page.first === null ? null : (resolve(folder, page.first) ?? null),
    };
  };
}

/** The channel hits of `query` over `tables` (see the header). */
export function searchChannels<S = ListedScreen>(
  tables: readonly ChannelTable[],
  query: string,
  resolve: ResolveChannelScreen<S>,
  cap: number = CHANNEL_HITS_CAP
): ChannelHit<S>[] {
  const q = query.trim().toLowerCase();
  if (q.length < CHANNEL_QUERY_MIN || q.includes('\n')) return [];
  const exact: ChannelHit<S>[] = [];
  const prefix: ChannelHit<S>[] = [];
  const inside: ChannelHit<S>[] = [];
  for (const table of tables) {
    const { text, starts, names, targets, screens, folder } = table;
    let channel = 0;
    let from = 0;
    while (exact.length < cap) {
      const at = text.indexOf(q, from);
      if (at === -1) break;
      while (channel + 1 < starts.length && starts[channel + 1]! <= at) channel += 1;
      const start = starts[channel]!;
      const length = (channel + 1 < starts.length ? starts[channel + 1]! - 1 : text.length) - start;
      from = start + length + 1;
      const bucket = at > start ? inside : q.length === length ? exact : prefix;
      if (bucket.length >= cap) continue;
      let screen: S | undefined;
      for (const index of targets[channel]!) {
        screen = resolve(folder, screens[index]!);
        if (screen) break;
      }
      if (!screen) continue;
      const name = names[channel]!;
      const offset = at - start;
      bucket.push({
        folder,
        channel: name,
        match: name.length === length ? [offset, offset + q.length] : null,
        screen,
      });
    }
  }
  return [...exact, ...prefix, ...inside].slice(0, cap);
}
