// Host sidebar sections: lists the embedding host adds to the Browse tree.
// config.json's `hostSections` names each section and a URL on the page's own
// origin (config.ts); this module fetches that URL and checks what comes back.
// The viewer does not know what a section holds: the host answers
//
//   { "items": [{ "label", "detail"?, "href"?, "screen"? }], "note"? }
//
//   label    required text of 1 to 200 characters; an item without one is
//            dropped.
//   detail   optional secondary text (1 to 200 characters), else left out.
//   href     optional absolute http(s) URL, opened in a new browser tab cut
//            off from this page; any other scheme is left out.
//   screen   optional screen id ('<category>/<id>', e.g. 'library/sr/main'),
//            opened as a tab like a row of the tree.
//   note     optional line (1 to 200 characters) shown under the heading.
//
// A body that is not an object, or whose `items` is not an array, is a failed
// load. At most HOST_SECTION_MAX_ITEMS items are kept. Every value is text for
// the tree to render as text: nothing here is ever parsed as markup.
//
// An entry of `hostSections` with `annotates` is not a section: this module's
// hook is handed the others (sectionsToDraw), and draftAnnotations.ts reads
// the one that annotates the drafts.
//
// The request is a GET with the page's credentials, `Accept:
// application/json` and `cache: no-store`. It is sent when the tree mounts
// and on refresh(id); the latest request of a section wins.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { HostSectionConfig } from '../config.js';

/** How many items of one section are drawn. */
export const HOST_SECTION_MAX_ITEMS = 200;
/** The longest label, detail and note. */
export const HOST_SECTION_TEXT_MAX = 200;

export interface HostSectionItem {
  label: string;
  detail?: string;
  /** An http(s) URL. */
  href?: string;
  /** A screen id, '<category>/<id>'. */
  screen?: string;
}

export interface HostSectionBody {
  items: HostSectionItem[];
  note?: string;
}

/** Where one section's list stands. */
export type HostSectionState =
  | { status: 'loading' }
  | { status: 'failed' }
  | ({ status: 'ready' } & HostSectionBody);

const LOADING: HostSectionState = { status: 'loading' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > HOST_SECTION_TEXT_MAX) return undefined;
  return value.trim() === '' ? undefined : value;
}

/** `href` when it is an absolute http(s) URL, else undefined. */
export function safeHref(href: unknown): string | undefined {
  if (typeof href !== 'string') return undefined;
  try {
    const { protocol } = new URL(href);
    return protocol === 'http:' || protocol === 'https:' ? href : undefined;
  } catch {
    return undefined;
  }
}

/** The section a host answered with, or null for a body of another shape. */
export function parseHostSectionBody(raw: unknown): HostSectionBody | null {
  if (!isRecord(raw) || !Array.isArray(raw.items)) return null;
  const items: HostSectionItem[] = [];
  for (const entry of raw.items) {
    if (items.length === HOST_SECTION_MAX_ITEMS) break;
    const label = isRecord(entry) ? text(entry.label) : undefined;
    if (!isRecord(entry) || label === undefined) continue;
    const item: HostSectionItem = { label };
    const detail = text(entry.detail);
    if (detail !== undefined) item.detail = detail;
    const href = safeHref(entry.href);
    if (href !== undefined) item.href = href;
    if (typeof entry.screen === 'string' && entry.screen !== '') item.screen = entry.screen;
    items.push(item);
  }
  const body: HostSectionBody = { items };
  const note = text(raw.note);
  if (note !== undefined) body.note = note;
  return body;
}

/**
 * What `url` (a path on this origin) answers, parsed by `parse`; null when it
 * cannot be had or `parse` refuses it.
 */
export async function loadHostJson<T>(
  url: string,
  parse: (raw: unknown) => T | null,
  signal?: AbortSignal
): Promise<T | null> {
  try {
    const target = new URL(url, window.location.origin);
    if (target.origin !== window.location.origin) return null;
    const response = await fetch(target, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!response.ok) return null;
    return parse(JSON.parse(await response.text()));
  } catch {
    // Network failure, an aborted request or a body that is not JSON.
    return null;
  }
}

/** One section's list from `url` (a path on this origin), or null when it cannot be had. */
export function loadHostSection(
  url: string,
  signal?: AbortSignal
): Promise<HostSectionBody | null> {
  return loadHostJson(url, parseHostSectionBody, signal);
}

/** The entries of `hostSections` that are sections of their own, in order. */
export function sectionsToDraw(sections: readonly HostSectionConfig[]): HostSectionConfig[] {
  return sections.filter((section) => section.annotates === undefined);
}

/** Open a host item's link in a new browser tab, cut off from this page. */
export function openHostLink(href: string): void {
  window.open(href, '_blank', 'noopener,noreferrer');
}

export interface HostSections {
  /** A section's state; 'loading' until its first answer. */
  stateOf: (id: string) => HostSectionState;
  /** Fetch a section's list again. */
  refresh: (id: string) => void;
}

/** The lists of `sections`: each fetched on mount, and again on refresh(id). */
export function useHostSections(sections: readonly HostSectionConfig[]): HostSections {
  const [states, setStates] = useState<Readonly<Record<string, HostSectionState>>>({});
  /** Per section, the number of its latest request: an older answer is dropped. */
  const latest = useRef(new Map<string, number>());
  const abort = useRef<AbortController | null>(null);
  // The config is read once per page, but a new array of the same sections
  // must not fetch again.
  const wanted = JSON.stringify(sections.map(({ id, url }) => [id, url]));

  const load = useCallback((id: string, url: string) => {
    const mine = (latest.current.get(id) ?? 0) + 1;
    latest.current.set(id, mine);
    void loadHostSection(url, abort.current?.signal).then((body) => {
      if (latest.current.get(id) !== mine || abort.current?.signal.aborted) return;
      const next: HostSectionState =
        body === null ? { status: 'failed' } : { status: 'ready', ...body };
      setStates((prev) => ({ ...prev, [id]: next }));
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    abort.current = controller;
    for (const [id, url] of JSON.parse(wanted) as [string, string][]) load(id, url);
    return () => controller.abort();
  }, [wanted, load]);

  const refresh = useCallback(
    (id: string) => {
      const section = sections.find((candidate) => candidate.id === id);
      if (!section) return;
      setStates((prev) => ({ ...prev, [id]: LOADING }));
      load(id, section.url);
    },
    [sections, load]
  );
  const stateOf = useCallback((id: string) => states[id] ?? LOADING, [states]);
  return { stateOf, refresh };
}
