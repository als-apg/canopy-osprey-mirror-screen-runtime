// What the one-bar and the two-bar tab containers share: where the container's
// page is kept in the screen instance's store, their props, and their looks.

import { useContext, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { PageSelectionContext } from './pageSelection.js';
import type { PageAxis, PagePosition } from './pageSelection.js';

const NO_SUBSCRIPTION = () => () => {};

/**
 * The page the screen instance's store holds for container `nodeId`, re-read
 * on every change of the store, and the click that selects one there; null
 * for a container the instance's page scope does not list (or no scope).
 */
export function useStoredPage(
  nodeId: string | undefined
): { page: number; click: (index: number) => void } | null {
  const scope = useContext(PageSelectionContext);
  const spec = nodeId === undefined ? undefined : scope?.specs.get(nodeId);
  const listed = scope !== null && nodeId !== undefined && spec !== undefined;
  const subscribe = listed ? scope.store.subscribe : NO_SUBSCRIPTION;
  const snapshot = () =>
    listed ? scope.store.shown(scope.instanceKey, scope.token, nodeId, spec) : null;
  const page = useSyncExternalStore(subscribe, snapshot, snapshot);
  if (!listed || page === null) return null;
  const { store, instanceKey, token } = scope;
  return { page, click: (index) => store.click(instanceKey, token, nodeId, spec, index) };
}

/**
 * Where a two-bar grid container stands, from the screen instance's store
 * (re-read on every change of the store) and the request of a row or column
 * there; null for a container the instance's page scope does not list.
 */
export function useStoredPosition(
  nodeId: string | undefined
): { position: PagePosition; select: (index: number, axis: PageAxis) => void } | null {
  const scope = useContext(PageSelectionContext);
  const spec = nodeId === undefined ? undefined : scope?.specs.get(nodeId);
  const listed = scope !== null && nodeId !== undefined && spec !== undefined;
  const subscribe = listed ? scope.store.subscribe : NO_SUBSCRIPTION;
  // A string, so an unchanged position reads as the same snapshot.
  const snapshot = () => {
    if (!listed) return null;
    const { shown, row, column } = scope.store.position(
      scope.instanceKey,
      scope.token,
      nodeId,
      spec
    );
    return `${shown},${row},${column}`;
  };
  const key = useSyncExternalStore(subscribe, snapshot, snapshot);
  if (!listed || key === null) return null;
  const [shown, row, column] = key.split(',').map(Number) as [number, number, number];
  const { store, instanceKey, token } = scope;
  return {
    position: { shown, row, column },
    select: (index, axis) => store.select(instanceKey, token, nodeId, spec, index, axis),
  };
}

export const DEFAULT_TAB_HEIGHT = 30;

export const SELECTED_BAR = 3;

export interface TabPagesProps {
  titles: string[];
  width: number;
  height: number;
  props: Readonly<Record<string, unknown>>;
  children: ReactNode;
  /**
   * The container's node id: with it, a container the screen instance's page
   * scope lists keeps its page there; without it, or without a scope, the
   * page is this element's own state.
   */
  nodeId?: string;
}
