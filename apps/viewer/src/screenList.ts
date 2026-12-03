// Which manifest entries the screen list shows by default. Sub-screens are
// the pieces other screens embed (an `embedded/` directory, or a basename
// starting with `_`): not meant to be opened on their own, so the list hides
// them until the operator asks, and remembers that choice in browser storage
// (storageScope.ts), per mount and per host scope, so one user's choice never
// seeds another's. The "Browse all files" choice (the folder tree of every
// file in the sidebar) and whether the sidebar draws its Pinned and Recent
// sections are remembered the same way.

import { useSyncExternalStore } from 'react';
import { storageKey } from './storageScope.js';

const SHOW_SUB_SCREENS_NAME = 'canopy-viewer:show-sub-screens';
const BROWSE_ALL_FILES_NAME = 'canopy-viewer:browse-all-files';
const HIDE_PINNED_NAME = 'canopy-viewer:hide-pinned';
const HIDE_RECENT_NAME = 'canopy-viewer:hide-recent';

/** A sub-screen id: an `embedded` path segment, or a basename starting with `_`. */
export function isSubScreen(id: string): boolean {
  const segments = id.split('/');
  const basename = segments[segments.length - 1] ?? '';
  return segments.includes('embedded') || basename.startsWith('_');
}

// localStorage can be missing (Node >= 25 without --localstorage-file), or
// throw (blocked site data, sandboxed frames); either way the list falls back
// to hiding sub-screens and the checkbox still works for this page view.
export function browserStorage(): Storage | undefined {
  try {
    const value = (globalThis as { localStorage?: Storage }).localStorage;
    return typeof value?.getItem === 'function' ? value : undefined;
  } catch {
    return undefined;
  }
}

// --- remembered choices ------------------------------------------------------
//
// A choice of the screen list, stored under a storageKey name: one
// subscribable value read by the tree, both ⋯ menus and the host header
// composer, so a toggle in any of them re-renders the rest. The stored key
// stays the truth; a write the storage refuses is held in memory for this
// page view, never persisted.

/** Per key: the choice a refused write could not store. */
const unstored = new Map<string, boolean>();

function storedChoice(name: string) {
  const listeners = new Set<() => void>();
  const keyOf = (basename?: string) => storageKey(name, basename);
  const read = (basename?: string): boolean => {
    try {
      return browserStorage()?.getItem(keyOf(basename)) === '1';
    } catch {
      return false;
    }
  };
  const write = (on: boolean, basename?: string): void => {
    try {
      const store = browserStorage();
      if (!store) return;
      if (on) store.setItem(keyOf(basename), '1');
      else store.removeItem(keyOf(basename));
    } catch {
      // Not remembered; the current page still shows the choice.
    }
  };
  const get = (basename?: string): boolean => unstored.get(keyOf(basename)) ?? read(basename);
  const set = (on: boolean, basename?: string): void => {
    write(on, basename);
    const key = keyOf(basename);
    if (read(basename) === on) unstored.delete(key);
    else unstored.set(key, on);
    for (const listener of [...listeners]) listener();
  };
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return { keyOf, read, write, get, set, subscribe };
}

const subScreens = storedChoice(SHOW_SUB_SCREENS_NAME);

/** The key the show-sub-screens choice is stored under on this page. */
export const showSubScreensKey = subScreens.keyOf;
export const readShowSubScreens = subScreens.read;
export const writeShowSubScreens = subScreens.write;
/** The current show-sub-screens choice on this page (stored, or held after a refused write). */
export const getShowSubScreens = subScreens.get;
/** Stores the choice and notifies every subscriber. */
export const setShowSubScreens = subScreens.set;
/** Calls `listener` after every setShowSubScreens(); returns the unsubscribe. */
export const subscribeShowSubScreens = subScreens.subscribe;

/** The show-sub-screens choice, re-rendering on every change. */
export function useShowSubScreens(basename?: string): boolean {
  return useSyncExternalStore(
    subscribeShowSubScreens,
    () => getShowSubScreens(basename),
    () => false
  );
}

// "Browse all files": the folder tree of every screen file shown at the end
// of the sidebar's Browse section, beside the library's navigation.
const allFiles = storedChoice(BROWSE_ALL_FILES_NAME);

/** The current "Browse all files" choice on this page. */
export const getBrowseAllFiles = allFiles.get;
/** Stores the "Browse all files" choice and notifies every subscriber. */
export const setBrowseAllFiles = allFiles.set;

/** The "Browse all files" choice, re-rendering on every change. */
export function useBrowseAllFiles(basename?: string): boolean {
  return useSyncExternalStore(
    allFiles.subscribe,
    () => getBrowseAllFiles(basename),
    () => false
  );
}

// Whether the sidebar draws its Pinned and Recent sections: shown unless the
// operator hid them, so what is stored is the hiding ('1' while hidden).
// Hiding a section only stops drawing it; pins and recent entries are kept.
const hidePinned = storedChoice(HIDE_PINNED_NAME);
const hideRecent = storedChoice(HIDE_RECENT_NAME);

/** The key the hidden Pinned section is stored under on this page. */
export const hidePinnedKey = hidePinned.keyOf;
/** The key the hidden Recent section is stored under on this page. */
export const hideRecentKey = hideRecent.keyOf;

/** Shows or hides the sidebar's Pinned section and notifies every subscriber. */
export function setShowPinned(on: boolean, basename?: string): void {
  hidePinned.set(!on, basename);
}

/** Shows or hides the sidebar's Recent section and notifies every subscriber. */
export function setShowRecent(on: boolean, basename?: string): void {
  hideRecent.set(!on, basename);
}

/** Whether the sidebar draws Pinned, re-rendering on every change. */
export function useShowPinned(basename?: string): boolean {
  return !useSyncExternalStore(
    hidePinned.subscribe,
    () => hidePinned.get(basename),
    () => false
  );
}

/** Whether the sidebar draws Recent, re-rendering on every change. */
export function useShowRecent(basename?: string): boolean {
  return !useSyncExternalStore(
    hideRecent.subscribe,
    () => hideRecent.get(basename),
    () => false
  );
}

/** Test hook: forget every choice held after a refused write. */
export function resetShowSubScreensStore(): void {
  unstored.clear();
}
