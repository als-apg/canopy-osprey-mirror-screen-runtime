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
// The page hands the tab pages to the renderer once per hand-off, by their
// containers' widget keys (`openPages`); the screen's page store keeps them
// until their container is there, so one in an embedded screen still loading
// gets its page later. A key no container has is never used, and an index with
// no page is ignored (pageSelection.tsx in the widgets package).

/** The reserved query parameter with the record's `view`. */
export const VIEW_PARAM = '_canopyView';
/** The reserved query parameter with the id of the source to restore from. */
export const RESTORE_PARAM = '_canopyRestore';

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
