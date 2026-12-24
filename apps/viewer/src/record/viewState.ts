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
// The pages wait in the TabView of the screen's live registry under their
// containers' widget keys. A container takes its own when it mounts, so one in
// an embedded screen still loading gets it later, and at once when it is
// mounted already. A taken page is gone: a container that mounts again starts
// as the screen says. A key no container has is never taken, and a container
// ignores an index it has no page for (TabPages.tsx).

import { LiveRegistry } from '@slaclab/canopy-screen-widgets';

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

/** The pages a hand-off asks for that no tab container has taken yet. */
export class TabView {
  private pages = new Map<string, number>();
  private readonly listeners = new Set<() => void>();

  /** Asks for `pages`, in place of whatever was asked for before. */
  open(pages: ReadonlyMap<string, number>): void {
    this.pages = new Map(pages);
    for (const listener of [...this.listeners]) listener();
  }

  /** The page asked for in container `key`. */
  peek(key: string): number | undefined {
    return this.pages.get(key);
  }

  /** The same, and it is asked for no longer. */
  take(key: string): number | undefined {
    const page = this.pages.get(key);
    this.pages.delete(key);
    return page;
  }

  /** Calls `listener` after every `open`; returns the unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

/**
 * The live registry of a screen the viewer opens: also where its tab
 * containers find the page to show (TabPages.tsx reads `tabView`).
 */
export class ScreenRegistry extends LiveRegistry {
  readonly tabView = new TabView();
}
