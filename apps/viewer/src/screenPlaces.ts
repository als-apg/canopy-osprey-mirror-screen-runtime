// Where each screen is: the pages above it, as the screen states them in its
// `page` (pageTabs.ts), remembered for the screens the viewer has loaded. The
// sidebar's Recent and the workspace's tab row read it to tell apart screens
// with one title (a magnet of each sector).
//
//   learn     a loaded screen that states a page records, for itself and for
//             the screen of each of its tabs: the labels of `page.path` (the
//             top page first) and, for a tab that is not the first of the
//             page, the screen of the first tab. A screen is named by its
//             `<category>/<id>`; a tab's document path is turned back into
//             one (listedDocumentPath's form), a path of another form is
//             skipped. A page with no path and no tabs forgets the screen.
//   context   the last label below the top page (`path[1:]`), shown after a
//             title; none when the path holds the top page alone.
//   storage   one localStorage record, storageKey(PLACES_STORAGE_NAME): the
//             newest MAX_PLACES screens, so a reload keeps them. A record of
//             any other shape is ignored; a write the storage refuses keeps
//             the places for this page view only.

import { useSyncExternalStore } from 'react';
import type { StatedPage } from './pageTabs.js';
import { browserStorage } from './screenList.js';
import { storageKey } from './storageScope.js';

export const PLACES_STORAGE_NAME = 'canopy-viewer:screen-places';
/** The most screens remembered. */
export const MAX_PLACES = 512;
/** Between the labels of a path as text. */
export const PLACE_SEPARATOR = ' › ';

/** Where a screen is. */
export interface ScreenPlace {
  /** The labels of the pages above it, the top page first. */
  readonly path: readonly string[];
  /** The first tab of its page (`<category>/<id>`) when it is a later tab; else null. */
  readonly first: string | null;
}

/** The label shown after a title: the last of `path[1:]`; null when there is none. */
export function placeContext(place: ScreenPlace | null | undefined): string | null {
  if (!place || place.path.length < 2) return null;
  return place.path[place.path.length - 1]!;
}

/** The whole path as one line; '' when it is empty. */
export function placeText(place: ScreenPlace | null | undefined): string {
  return place ? place.path.join(PLACE_SEPARATOR) : '';
}

/** A tooltip: the title, and on a second line the whole path when there is one. */
export function placeTooltip(title: string, place: ScreenPlace | null | undefined): string {
  const path = placeText(place);
  return path === '' ? title : `${title}\n${path}`;
}

/**
 * The screen (`<category>/<id>`) whose document is at `path`, the inverse of
 * listedDocumentPath; null for a path of another form.
 */
export function screenOfDocument(path: string): string | null {
  const match = /^(?:([^/]+)\/)?screens\/(.+)\.screen\.json$/.exec(path);
  if (!match) return null;
  const [, category, id] = match;
  return `${category ?? 'drafts'}/${id}`;
}

/** Looks up where a screen (`<category>/<id>`) is; null when it is not known. */
export type PlaceLookup = (screen: string) => ScreenPlace | null;

let places: Map<string, ScreenPlace> | null = null;
/** The lookup as of the last change: a new function after each one. */
let lookup: PlaceLookup = (screen) => screenPlace(screen);
const listeners = new Set<() => void>();

function notify(): void {
  lookup = (screen) => screenPlace(screen);
  for (const listener of [...listeners]) listener();
}

function isPlaceRow(row: unknown): row is [string, string[], string | null] {
  return (
    Array.isArray(row) &&
    row.length === 3 &&
    typeof row[0] === 'string' &&
    Array.isArray(row[1]) &&
    row[1].every((label) => typeof label === 'string') &&
    (row[2] === null || typeof row[2] === 'string')
  );
}

function load(): Map<string, ScreenPlace> {
  if (places) return places;
  places = new Map();
  try {
    const raw: unknown = JSON.parse(
      browserStorage()?.getItem(storageKey(PLACES_STORAGE_NAME)) ?? '[]'
    );
    if (Array.isArray(raw) && raw.every(isPlaceRow)) {
      for (const [screen, path, first] of raw.slice(-MAX_PLACES)) {
        places.set(screen, { path, first });
      }
    }
  } catch {
    // Unreadable: start empty.
  }
  return places;
}

function save(map: Map<string, ScreenPlace>): void {
  try {
    const rows = [...map].map(([screen, place]) => [screen, place.path, place.first]);
    browserStorage()?.setItem(storageKey(PLACES_STORAGE_NAME), JSON.stringify(rows));
  } catch {
    // Not stored: this page view keeps them.
  }
}

function samePlace(a: ScreenPlace | undefined, b: ScreenPlace | null): boolean {
  if (!a || !b) return a === undefined && b === null;
  return (
    a.first === b.first &&
    a.path.length === b.path.length &&
    a.path.every((label, i) => label === b.path[i])
  );
}

/** Records what `page`, stated by screen `screen` (`<category>/<id>`), says (see the header). */
export function learnPage(screen: string, page: StatedPage): void {
  const map = load();
  const path = (page.path ?? []).map((step) => step.label);
  const learned = new Map<string, ScreenPlace | null>();
  const place = (first: string | null) =>
    path.length === 0 && first === null ? null : { path, first };
  const tabs = page.tabs;
  if (tabs !== null) {
    const firstScreen = screenOfDocument(tabs.tabs[0]!.path);
    tabs.tabs.forEach((tab, index) => {
      const of = screenOfDocument(tab.path);
      if (of !== null) learned.set(of, place(index > 0 ? firstScreen : null));
    });
    learned.set(screen, place(tabs.current > 0 ? firstScreen : null));
  } else {
    learned.set(screen, place(null));
  }
  let changed = false;
  let moved = false;
  for (const [of, next] of learned) {
    const before = map.get(of);
    if (!samePlace(before, next)) changed = true;
    if (before !== undefined) {
      map.delete(of);
      moved = true;
    }
    if (next !== null) map.set(of, next);
  }
  for (const of of map.keys()) {
    if (map.size <= MAX_PLACES) break;
    map.delete(of);
  }
  if (changed || moved) save(map);
  if (changed) notify();
}

/** Where screen `screen` (`<category>/<id>`) is; null when it is not known. */
export function screenPlace(screen: string): ScreenPlace | null {
  return load().get(screen) ?? null;
}

/** Calls `listener` whenever a place changes; returns the unsubscribe. */
export function subscribePlaces(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The place lookup, re-rendering with a new one whenever a place changes. */
export function usePlaces(): PlaceLookup {
  return useSyncExternalStore(
    subscribePlaces,
    () => lookup,
    () => lookup
  );
}

/** Forgets every place, the stored ones too (tests). */
export function resetPlaces(): void {
  places = null;
  try {
    browserStorage()?.removeItem(storageKey(PLACES_STORAGE_NAME));
  } catch {
    // Nothing stored.
  }
  notify();
}
