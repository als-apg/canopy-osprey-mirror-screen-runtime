// Notes on the data: nodes of a screen that say something about the data
// rather than show it (what a model does not state, how a fact was obtained,
// a legend for such marks). A generator marks such a node with the token
// `item: note` in its `meta.comment`, a free text that may hold other
// `key: value` items beside it ("layer: back; item: note").
//
// The viewer does not draw a marked node unless the operator turns the notes
// on (the Notes button of the page row): the renderer is handed `isNote` as
// its `hideNode`, so a marked node keeps its place empty, subscribes nothing
// and nothing else moves. The choice is one for the whole viewer, kept in
// memory for the page's lifetime: it stays while screens and tabs change and
// starts off again on a reload.

import { useSyncExternalStore } from 'react';
import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { expandScreen } from '@slaclab/canopy-screen-runtime';
import type { CollectScreenPVsOptions } from '@slaclab/canopy-screen-runtime';

// `item` not the end of a longer word, `note` not the start of one.
const NOTE_MARK = /(?:^|[^\w-])item:[ \t]*note(?![\w-])/;

/** Whether `node` is marked as a note on the data. */
export function isNote(node: WidgetNode): boolean {
  const comment = node.meta?.comment;
  return typeof comment === 'string' && NOTE_MARK.test(comment);
}

// The ids of each document's notes, a note inside another left out.
const notesOf = new WeakMap<ScreenJSON, ReadonlySet<string>>();

function noteIds(doc: ScreenJSON): ReadonlySet<string> {
  const known = notesOf.get(doc);
  if (known) return known;
  const ids = new Set<string>();
  const visit = (node: WidgetNode) => {
    if (isNote(node)) ids.add(node.id);
    else node.children?.forEach(visit);
  };
  visit(doc.root);
  notesOf.set(doc, ids);
  return ids;
}

/**
 * How many notes `screen` draws with `options` (those of the screens it
 * embeds included): the marked nodes the renderer would mount, a note inside
 * another counted once.
 */
export async function countNotes(
  screen: ScreenJSON,
  options: CollectScreenPVsOptions = {}
): Promise<number> {
  // expandScreen names each node's document by the ref it was resolved by.
  const docs = new Map<string, ScreenJSON>([[options.screenPath ?? '', screen]]);
  const { resolveScreen } = options;
  const recording = resolveScreen && {
    resolveScreen: async (ref: string) => {
      const doc = await resolveScreen(ref);
      docs.set(ref, doc);
      return doc;
    },
  };
  const { nodes } = await expandScreen(screen, { ...options, ...recording });
  let count = 0;
  for (const { screenRef, nodeId } of nodes) {
    const doc = docs.get(screenRef);
    if (doc && noteIds(doc).has(nodeId)) count += 1;
  }
  return count;
}

// The operator's choice, and who is told when it changes.
let shown = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Show (true) or hide the notes on every screen. */
export function setNotesShown(value: boolean): void {
  if (value === shown) return;
  shown = value;
  for (const listener of listeners) listener();
}

/** Whether the notes are shown; re-renders when that changes. */
export function useNotesShown(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => shown,
    () => shown
  );
}

/** Hide the notes again (tests). */
export function resetNotes(): void {
  setNotesShown(false);
}
