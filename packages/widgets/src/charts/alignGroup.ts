// The xy-plots of one window that share an `alignGroup` give their left Y axes
// one width, the widest of the group, as caQtDM's
// `CartesianPlotsVerticalAlign` sets one minimum extent per group
// (caqtdm_lib.cpp:893-906, 11032-11063).
//
// A window is the element its host marks with `data-canopy-window` (the
// screen renderer marks the top screen's root, so every screen it includes
// is in it); a plot outside any marked element is in its document's window.

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { RefObject } from 'react';

/** The attribute that marks a window's root element. */
const ALIGN_WINDOW_ATTR = 'data-canopy-window';

/**
 * The group a plot's `alignGroup` names, or undefined for none: an integer of
 * at least 1, also as the text a macro resolved to. Anything else (an
 * unresolved macro, 0, a fraction) aligns nothing.
 */
export function alignGroupOf(value: unknown): number | undefined {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\s*\d+\s*$/.test(value)
        ? Number(value)
        : NaN;
  return Number.isInteger(n) && n >= 1 ? n : undefined;
}

/** The left axis widths the plots of one window report, per group. */
export class AlignGroups {
  private readonly groups = new Map<number, Map<object, number>>();
  private readonly listeners = new Set<() => void>();

  /** Sets one plot's own left axis width in its group. */
  report(group: number, plot: object, width: number): void {
    let members = this.groups.get(group);
    if (!members) this.groups.set(group, (members = new Map()));
    if (members.get(plot) === width) return;
    members.set(plot, width);
    this.emit();
  }

  /** Takes a plot out of its group. */
  remove(group: number, plot: object): void {
    const members = this.groups.get(group);
    if (!members?.delete(plot)) return;
    if (members.size === 0) this.groups.delete(group);
    this.emit();
  }

  /** The widest left axis of the group, or undefined while no plot reported one. */
  width(group: number): number | undefined {
    const members = this.groups.get(group);
    if (!members || members.size === 0) return undefined;
    return Math.max(...members.values());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}

const registries = new WeakMap<object, AlignGroups>();

/** The groups of the window an element is drawn in. */
export function alignGroupsOf(el: Element): AlignGroups {
  const root: object = el.closest(`[${ALIGN_WINDOW_ATTR}]`) ?? el.ownerDocument;
  let groups = registries.get(root);
  if (!groups) registries.set(root, (groups = new AlignGroups()));
  return groups;
}

const noSubscribe = () => () => {};
const noWidth = () => undefined;

/**
 * One plot's place in its group: `report` sets its own left axis width, and
 * the result is the group's width, undefined without a group or before any
 * plot of it reported. The window is found from `ref` once mounted.
 */
export function useAlignGroup(
  ref: RefObject<Element | null>,
  group: number | undefined
): { width: number | undefined; report: (width: number) => void } {
  const [groups, setGroups] = useState<AlignGroups | undefined>(undefined);
  useEffect(() => {
    const el = ref.current;
    setGroups(group !== undefined && el ? alignGroupsOf(el) : undefined);
  }, [ref, group]);
  const [plot] = useState(() => ({}));
  useEffect(() => {
    if (!groups || group === undefined) return undefined;
    return () => groups.remove(group, plot);
  }, [groups, group, plot]);
  const width = useSyncExternalStore(
    groups?.subscribe ?? noSubscribe,
    groups && group !== undefined ? () => groups.width(group) : noWidth
  );
  const report = useCallback(
    (w: number) => {
      if (groups && group !== undefined) groups.report(group, plot, w);
    },
    [groups, group, plot]
  );
  return { width, report };
}
