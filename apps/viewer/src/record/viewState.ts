// Reopening a screen as a record saw it: the hand-off a host adds to the URL
// it navigates to, and the page each tab container then starts on.
//
// Two reserved parameters carry it, neither of them a macro:
//
//   _canopyView     the record's `view` as JSON, percent-encoded as any query
//                   value is: `{"tabs":{"<widget key>":<page index>}}`
//   _canopyRestore  the id of the source the screen's setpoints may be
//                   restored from
//
// The workspace takes them from the host's navigation only (workspaceUrl.ts)
// and gives them to the screen's tab once; a screen page of its own reads them
// from its URL. A value that cannot be read is ignored: the screen opens as it
// does without it.
//
// A tool tab opened from a record has two of its own, on `/embed/@<tool>`:
//
//   _canopyRecord   the id of the source the record is read from
//   _canopyShow     `recorded`: every curve from the record; `live`: the
//                   record's settings with their live curves
//
// They too count only from the host's navigation, and only as a pair. The tab
// keeps them beside its query (workspace/tabs.ts), not in it.
//
// The page hands the tab pages to the renderer once per hand-off, by their
// containers' widget keys (`openPages`); the screen's page store keeps them
// until their container is there, so one in an embedded screen still loading
// gets its page later. A key no container has is never used, and an index with
// no page is ignored (pageSelection.tsx in the widgets package).

/** The reserved query parameter with the record's `view`. */
export const VIEW_PARAM = '_canopyView';
/** The reserved query parameter with the id of the source to restore from. */
export const RESTORE_PARAM = '_canopyRestore';

/** The reserved query parameter with the id of the source a tool tab is opened from. */
export const RECORD_PARAM = '_canopyRecord';
/** The reserved query parameter that says how the record is shown. */
export const SHOW_PARAM = '_canopyShow';

/** The record a tool tab was opened from, and how it is shown. */
export interface ShownRecord {
  /** The record's source id. */
  readonly source: string;
  /** `recorded`: every curve from the record; `live`: its settings with their live curves. */
  readonly show: 'live' | 'recorded';
}

/** What a host hands over with a screen it opens. Each hand-off is its own object. */
export interface ScreenHandoff {
  /** The page to show in each tab container, by widget key; null without a readable view. */
  readonly tabs: ReadonlyMap<string, number> | null;
  /** The source id the restore is asked from, or null. */
  readonly restore: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The tab pages of a record's `view` in JSON; null when it cannot be read. */
function tabsOfView(text: string | null): ReadonlyMap<string, number> | null {
  if (text === null) return null;
  let view: unknown;
  try {
    view = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(view) || !isRecord(view.tabs)) return null;
  const pages = Object.entries(view.tabs).filter(
    (entry): entry is [string, number] => Number.isInteger(entry[1]) && (entry[1] as number) >= 0
  );
  return new Map(pages);
}

/** The hand-off a URL's query carries, or null when it carries none that can be read. */
export function handoffFromSearch(search: URLSearchParams): ScreenHandoff | null {
  const tabs = tabsOfView(search.get(VIEW_PARAM));
  const restore = search.get(RESTORE_PARAM) || null;
  return tabs === null && restore === null ? null : { tabs, restore };
}

/** `source` and `show` as a tab's record, or null when they do not name one. */
export function shownRecord(source: unknown, show: unknown): ShownRecord | null {
  if (typeof source !== 'string' || source === '') return null;
  return show === 'live' || show === 'recorded' ? { source, show } : null;
}

/** The record a tool URL's query names, or null. */
export function recordFromSearch(search: URLSearchParams): ShownRecord | null {
  return shownRecord(search.get(RECORD_PARAM), search.get(SHOW_PARAM));
}

/** `search` (with or without its `?`) without the hand-off; the other pairs keep their bytes. */
export function withoutHandoff(search: string): string {
  const kept = search
    .replace(/^\?/, '')
    .split('&')
    .filter((pair) => {
      const query = new URLSearchParams(pair);
      return !query.has(VIEW_PARAM) && !query.has(RESTORE_PARAM);
    })
    .join('&');
  return kept === '' ? '' : `?${kept}`;
}
