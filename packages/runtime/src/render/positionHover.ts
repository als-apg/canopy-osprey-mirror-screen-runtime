// Hover by position: a node that has nothing to click still has a hover (a
// tooltip, or its part in a hover group), but it must not take the pointer,
// or a control drawn under it loses its clicks (converted screens draw labels
// and shapes over buttons). Such a node never takes the pointer; the screen
// finds it by where the pointer is.
//
// - Each such node registers its wrapper element with the store of its top
//   screen while it qualifies.
// - The screen root passes every mouse move to the store with the element the
//   browser hit. Of the registered elements whose box holds the pointer and
//   that are drawn in front of the hit element (later in document order, or
//   holding it), the last in document order is the hovered one: its `enter`
//   runs, and the `leave` of the one before.
// - A tooltip steps back where the hit node shows a hover label of its own
//   (`HOVER_OWN_LABEL_ATTR` on its wrapper): one label at a time.

import { createContext, useContext, useEffect, useRef, useState } from 'react';

/** Set on the wrapper of a node that takes the pointer and shows its own hover label. */
export const HOVER_OWN_LABEL_ATTR = 'data-canopy-hover-own-label';

/** How a node is found by position: a tooltip, or a hover-group member. */
export type PositionHoverKind = 'tooltip' | 'group';

interface Entry {
  readonly element: Element;
  readonly kind: PositionHoverKind;
  readonly enter: () => void;
  readonly leave: () => void;
}

function holds(element: Element, x: number, y: number): boolean {
  const box = element.getBoundingClientRect();
  return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
}

/** Whether `element` is drawn in front of `hit`: it holds it, or comes after it. */
function inFront(element: Element, hit: Element | null): boolean {
  if (hit === null || element === hit || element.contains(hit)) return true;
  return (hit.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

export class PositionHoverStore {
  private readonly entries = new Set<Entry>();
  private current: Entry | null = null;

  /** Registers a node; the returned function removes it (and leaves it, when hovered). */
  add(entry: Entry): () => void {
    this.entries.add(entry);
    return () => {
      this.entries.delete(entry);
      if (this.current === entry) {
        this.current = null;
        entry.leave();
      }
    };
  }

  /** The pointer is at (`x`, `y`) in client coordinates, on the element `hit`. */
  move(x: number, y: number, hit: Element | null): void {
    const ownLabel = hit?.closest('[data-node-id]')?.hasAttribute(HOVER_OWN_LABEL_ATTR) ?? false;
    let next: Entry | null = null;
    for (const entry of this.entries) {
      if (ownLabel && entry.kind === 'tooltip') continue;
      if (!holds(entry.element, x, y) || !inFront(entry.element, hit)) continue;
      if (next === null || inFront(entry.element, next.element)) next = entry;
    }
    this.show(next);
  }

  /** The pointer left the screen. */
  clear(): void {
    this.show(null);
  }

  private show(next: Entry | null): void {
    if (next === this.current) return;
    const previous = this.current;
    this.current = next;
    previous?.leave();
    next?.enter();
  }
}

export const PositionHoverStoreContext = createContext<PositionHoverStore | null>(null);

/**
 * Registers the node whose wrapper takes the returned ref with the screen's
 * store while `kind` is not null; `enter` and `leave` run as the pointer comes
 * onto it and leaves it. The latest `enter` and `leave` run.
 */
export function usePositionHover(
  kind: PositionHoverKind | null,
  enter: () => void,
  leave: () => void
): (element: Element | null) => void {
  const store = useContext(PositionHoverStoreContext);
  const [element, setElement] = useState<Element | null>(null);
  const handlers = useRef({ enter, leave });
  useEffect(() => {
    handlers.current = { enter, leave };
  });
  useEffect(() => {
    if (store === null || element === null || kind === null) return undefined;
    return store.add({
      element,
      kind,
      enter: () => handlers.current.enter(),
      leave: () => handlers.current.leave(),
    });
  }, [store, element, kind]);
  return setElement;
}
