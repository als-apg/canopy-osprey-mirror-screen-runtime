/**
 * The outlines of widgets whose `visible` rule has no answer (ND-106), drawn
 * once per spot. Screens often stack alternative widgets on nearly the same
 * box, each shown by its own rule (a status text per state, boxes a few
 * pixels apart, as on caQtDM's CameraExpert). With no answer each would draw
 * its outline, and the nested, offset rectangles read as a drawing glitch,
 * not as one mark. Siblings whose boxes nearly coincide (`nearlySameBox`, and
 * on through such pairs) form one group, and one member draws the group's
 * outline, around all of their boxes.
 */

import { useLayoutEffect, useSyncExternalStore } from 'react';

/** A box in its parent's coordinates. */
export interface OutlineBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A member of a group, and the reason its rule has no answer. */
interface OutlineMember {
  id: string;
  reason: string;
}

/** What one member of a group draws. */
interface OutlineDrawn {
  /** The member that draws the group's outline. */
  drawer: string;
  /** The group's outline: around every member's box. */
  box: OutlineBox;
}

/** How much of the smaller of two boxes their overlap must cover for one outline. */
const OUTLINE_MERGE_SHARE = 0.8;

/** How large the smaller box must be, against the larger, for one outline. */
const OUTLINE_MERGE_SIZE = 0.5;

/**
 * Whether `a` and `b` are nearly the same box: of nearly one size, their
 * overlap covering most of the smaller. A small box inside a large one is
 * not: each is a mark of its own.
 */
export function nearlySameBox(a: OutlineBox, b: OutlineBox): boolean {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return false;
  const areaA = a.width * a.height;
  const areaB = b.width * b.height;
  const smaller = Math.min(areaA, areaB);
  return (
    smaller > 0 &&
    smaller >= OUTLINE_MERGE_SIZE * Math.max(areaA, areaB) &&
    w * h >= OUTLINE_MERGE_SHARE * smaller
  );
}

function around(boxes: readonly OutlineBox[]): OutlineBox {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x, y, width: right - x, height: bottom - y };
}

const sameBox = (a: OutlineBox, b: OutlineBox): boolean =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/**
 * The outlines drawn among the children of each parent (`group`) of one
 * screen scope. The member with the top-most, then left-most box (then the
 * lowest id) draws its group's outline.
 */
export class OutlineGroupStore {
  private readonly groups = new Map<string, Map<string, { box: OutlineBox; reason: string }>>();
  private readonly listeners = new Map<string, Set<() => void>>();

  set(group: string, id: string, box: OutlineBox, reason = ''): void {
    let boxes = this.groups.get(group);
    if (!boxes) {
      boxes = new Map();
      this.groups.set(group, boxes);
    }
    const before = boxes.get(id);
    if (before !== undefined && sameBox(before.box, box) && before.reason === reason) return;
    boxes.set(id, { box, reason });
    this.notify(group);
  }

  delete(group: string, id: string): void {
    const boxes = this.groups.get(group);
    if (!boxes?.delete(id)) return;
    if (boxes.size === 0) this.groups.delete(group);
    this.notify(group);
  }

  subscribe(group: string, listener: () => void): () => void {
    let set = this.listeners.get(group);
    if (!set) {
      set = new Set();
      this.listeners.set(group, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0 && this.listeners.get(group) === set) this.listeners.delete(group);
    };
  }

  /** What `id` draws: its own box until it is registered. */
  drawn(group: string, id: string, own: OutlineBox): OutlineDrawn {
    const boxes = this.groups.get(group);
    const ordered = this.groupOf(group, id);
    if (!boxes || ordered.length === 0) return { drawer: id, box: own };
    return { drawer: ordered[0]!, box: around(ordered.map((m) => boxes.get(m)!.box)) };
  }

  /** The members of `id`'s group with their reasons, drawer first; none until it is registered. */
  members(group: string, id: string): OutlineMember[] {
    const boxes = this.groups.get(group);
    return this.groupOf(group, id).map((m) => ({ id: m, reason: boxes!.get(m)!.reason }));
  }

  /** `id`'s group, the drawer first: on through nearly coincident pairs. */
  private groupOf(group: string, id: string): string[] {
    const boxes = this.groups.get(group);
    if (!boxes?.has(id)) return [];
    const members = new Set([id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const [other, { box }] of boxes) {
        if (members.has(other)) continue;
        if ([...members].some((m) => nearlySameBox(boxes.get(m)!.box, box))) {
          members.add(other);
          grew = true;
        }
      }
    }
    return [...members].sort((a, b) => {
      const ba = boxes.get(a)!.box;
      const bb = boxes.get(b)!.box;
      return ba.y - bb.y || ba.x - bb.x || (a < b ? -1 : a > b ? 1 : 0);
    });
  }

  private notify(group: string): void {
    for (const listener of [...(this.listeners.get(group) ?? [])]) listener();
  }
}

/** One store per screen scope. */
const stores = new WeakMap<object, OutlineGroupStore>();

function storeOf(scope: object): OutlineGroupStore {
  let store = stores.get(scope);
  if (!store) {
    store = new OutlineGroupStore();
    stores.set(scope, store);
  }
  return store;
}

/** What a member draws, and its group's members when it has others (for the hover). */
interface OutlineGroupView extends OutlineDrawn {
  members: OutlineMember[];
}

/**
 * What the outline of node `id`, a child of `group` in screen scope `scope`,
 * draws while it is mounted: the group's drawer and the group's box, in the
 * parent's coordinates, and the group's members with their reasons when it
 * has more than one.
 */
export function useOutlineGroup(
  scope: object,
  group: string,
  id: string,
  own: OutlineBox,
  reason = ''
): OutlineGroupView {
  const store = storeOf(scope);
  const { x, y, width, height } = own;
  useLayoutEffect(() => {
    store.set(group, id, { x, y, width, height }, reason);
  }, [store, group, id, x, y, width, height, reason]);
  useLayoutEffect(() => () => store.delete(group, id), [store, group, id]);
  // A string snapshot: equal while nothing this member draws has changed.
  const key = useSyncExternalStore(
    (listener) => store.subscribe(group, listener),
    () => {
      const members = store.members(group, id);
      return JSON.stringify({
        ...store.drawn(group, id, { x, y, width, height }),
        members: members.length > 1 ? members : [],
      });
    }
  );
  return JSON.parse(key) as OutlineGroupView;
}
