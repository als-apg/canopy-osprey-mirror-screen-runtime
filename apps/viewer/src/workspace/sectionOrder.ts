// The order of the sidebar's sections (ScreenTree.tsx): the operator's own
// arrangement, laid over the default order.
//
// The default puts Tools first, then Drafts, Pinned, Recent, the collections,
// the host sections and Browse. The operator moves a section by dragging its
// heading, or with Move up / Move down on the heading's menu (Alt+Up /
// Alt+Down on the focused heading). The arrangement is a list of section ids
// (the branch node ids), stored in this browser under one storageKey record,
// so it is per user and per mount, as the collapsed set is; nothing goes to a
// server.
//
// A section the list does not name (a collection ticked after the last move)
// sits after the section it follows by default. A move keeps the place of a
// section not shown at the time (a hidden Recent, an empty collection), so it
// comes back where it was. A stored value that is not a list of strings reads
// as no arrangement. A write the storage refuses is held in memory for this
// page view, never persisted. The value is read again whenever its stored
// text changes, so a move made in another tab of the same page shows here.

import { useSyncExternalStore } from 'react';
import { browserStorage } from '../screenList.js';
import { storageKey } from '../storageScope.js';

/** The arrangement's record name (a storageKey name). */
export const SECTION_ORDER_STORAGE_NAME = 'canopy-viewer:section-order';

/** The arrangement's browser key on this page. */
export function sectionOrderKey(basename?: string): string {
  return storageKey(SECTION_ORDER_STORAGE_NAME, basename);
}

/**
 * `primary` in its order (each id once), with every id of `secondary` it
 * lacks put directly after the nearest id before it in `secondary` that is
 * already placed, or first when there is none.
 */
export function mergeOrder(primary: readonly string[], secondary: readonly string[]): string[] {
  const out = [...new Set(primary)];
  const placed = new Set(out);
  secondary.forEach((id, index) => {
    if (placed.has(id)) return;
    let at = 0;
    for (let back = index - 1; back >= 0; back -= 1) {
      const before = out.indexOf(secondary[back]!);
      if (before >= 0) {
        at = before + 1;
        break;
      }
    }
    out.splice(at, 0, id);
    placed.add(id);
  });
  return out;
}

/** The shown sections (`shown`, in default order) in the order `stored` arranges. */
export function orderedSections(shown: readonly string[], stored: readonly string[]): string[] {
  const present = new Set(shown);
  return mergeOrder(
    stored.filter((id) => present.has(id)),
    shown
  );
}

/**
 * The arrangement after section `id` moves in front of `beforeId` (null: to
 * the end) among the shown sections (`shown`, in the order they are shown);
 * the sections `stored` names that are not shown keep their place.
 */
export function placeSection(
  stored: readonly string[],
  shown: readonly string[],
  id: string,
  beforeId: string | null
): string[] {
  const order = shown.filter((other) => other !== id);
  const at = beforeId === null ? -1 : order.indexOf(beforeId);
  order.splice(at < 0 ? order.length : at, 0, id);
  return mergeOrder(order, stored);
}

/** The arrangement after section `id` moves one place up (-1) or down (+1) among `shown`. */
export function moveSection(
  stored: readonly string[],
  shown: readonly string[],
  id: string,
  delta: -1 | 1
): string[] {
  const at = shown.indexOf(id);
  const to = at + delta;
  if (at < 0 || to < 0 || to >= shown.length) return mergeOrder(shown, stored);
  const beforeId = delta < 0 ? shown[to]! : (shown[to + 1] ?? null);
  return placeSection(stored, shown, id, beforeId);
}

// --- the stored arrangement --------------------------------------------------

const NONE: readonly string[] = Object.freeze([]);

function parse(raw: string | null): readonly string[] {
  if (!raw) return NONE;
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : NONE;
  } catch {
    return NONE;
  }
}

function rawText(basename?: string): string | null {
  try {
    return browserStorage()?.getItem(sectionOrderKey(basename)) ?? null;
  } catch {
    return null;
  }
}

/** The stored arrangement on this page (none: an empty list). */
export function readSectionOrder(basename?: string): string[] {
  return [...parse(rawText(basename))];
}

/** Per key: the arrangement a refused write could not store. */
const unstored = new Map<string, readonly string[]>();
/** The last text parsed and its value, so an unchanged record reads as the same list. */
let held: { key: string; raw: string | null; value: readonly string[] } | null = null;
const listeners = new Set<() => void>();

/** The arrangement in force on this page: stored, or held after a refused write. */
export function getSectionOrder(basename?: string): readonly string[] {
  const key = sectionOrderKey(basename);
  const kept = unstored.get(key);
  if (kept) return kept;
  const raw = rawText(basename);
  if (held === null || held.key !== key || held.raw !== raw) {
    held = { key, raw, value: Object.freeze([...parse(raw)]) };
  }
  return held.value;
}

/** Stores an arrangement and notifies every subscriber. */
export function setSectionOrder(order: readonly string[], basename?: string): void {
  const key = sectionOrderKey(basename);
  const text = JSON.stringify(order);
  try {
    browserStorage()?.setItem(key, text);
  } catch {
    // Not remembered; this page view still shows it.
  }
  if (rawText(basename) === text) unstored.delete(key);
  else unstored.set(key, Object.freeze([...order]));
  for (const listener of [...listeners]) listener();
}

/** Calls `listener` after every change, here or in another tab; returns the unsubscribe. */
export function subscribeSectionOrder(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === sectionOrderKey()) listener();
  };
  globalThis.addEventListener?.('storage', onStorage);
  return () => {
    listeners.delete(listener);
    globalThis.removeEventListener?.('storage', onStorage);
  };
}

/** The arrangement in force, re-rendering on every change. */
export function useSectionOrder(): readonly string[] {
  return useSyncExternalStore(
    subscribeSectionOrder,
    () => getSectionOrder(),
    () => NONE
  );
}

/** Forgets what this page view holds (tests). */
export function resetSectionOrderStore(): void {
  unstored.clear();
  held = null;
}
