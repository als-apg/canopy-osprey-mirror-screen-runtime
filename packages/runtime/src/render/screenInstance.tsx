// What one screen instance holds for its nodes: its staged values, its pages,
// and the gate's word on machine writes.

import { useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { MacroValues, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import {
  PageChannels,
  PageSelectionContext,
  PageSelectionStore,
  Staging,
  createStagingStore,
  pageSendOf,
  pageSpecOf,
  selfSelected,
} from '@slaclab/canopy-screen-widgets';
import type {
  InstancePageChannel,
  PageScope,
  PageSpec,
  StagingStore,
  WriteGateService,
} from '@slaclab/canopy-screen-widgets';
import { isStagingAction } from '../actions/staged.js';
import type { RuntimeAction } from '../actions/staged.js';
import { substituteMacros, substituteProps } from '../macros.js';

/** Re-renders the caller on every change of `store` (never, when null). */
export function useStagingChanges(store: StagingStore | null): void {
  const subscribe = useCallback(
    (listener: () => void) => store?.subscribe(listener) ?? NO_SUBSCRIPTION,
    [store]
  );
  const version = useCallback(() => store?.version() ?? 0, [store]);
  useSyncExternalStore(subscribe, version, version);
}

/** The scopes of `actions`' staging actions, each once, macros substituted. */
export function stagingScopes(actions: readonly RuntimeAction[], macros: MacroValues): string[] {
  return [
    ...new Set(actions.filter(isStagingAction).map((a) => substituteMacros(a.scope, macros))),
  ];
}

/**
 * The staging store of one screen instance: a new one for each screen
 * document and each set of macro values, answering to the store of the screen
 * embedding it (the one in context) while mounted. Values staged on a screen
 * go when the screen is reloaded, replaced or re-targeted.
 */
export function useStagingInstance(screen: ScreenJSON, macros: MacroValues): StagingStore {
  const parent = useContext(Staging);
  const key = JSON.stringify(macros);
  const [held, setHeld] = useState(() => ({
    screen,
    key,
    parent,
    store: createStagingStore(parent),
  }));
  if (held.screen !== screen || held.key !== key || held.parent !== parent) {
    setHeld({ screen, key, parent, store: createStagingStore(parent) });
  }
  const store = held.store;
  useEffect(() => store.link(), [store]);
  return store;
}

const NO_SUBSCRIPTION = () => {};

// ── Page selection ──────────────────────────────────────────────────────────

interface InstancePages {
  /** The containers that go through the page-selection store, by node id. */
  specs: ReadonlyMap<string, PageSpec>;
  channels: InstancePageChannel[];
}

/**
 * The paged containers of one screen instance that go through the store: one
 * carrying a page channel or a page grid, or one a `selectsPage` of the same
 * instance targets. Every other container keeps its own page. Every node of
 * the document is read, mounted or not (a container on an inactive page is
 * switched all the same); props are macro-substituted with the instance's.
 */
function instancePages(screen: ScreenJSON, macros: MacroValues): InstancePages {
  const targets = new Set<string>();
  const found: { id: string; spec: PageSpec }[] = [];
  const walk = (node: WidgetNode, chain: readonly string[]): void => {
    if (chain.includes(node.id)) return; // aliased node, as the renderer guards
    const props = substituteProps(node.props, macros);
    const target = pageSendOf(props)?.target;
    if (target !== undefined) targets.add(target);
    const spec = pageSpecOf(props);
    if (spec !== undefined) found.push({ id: node.id, spec });
    for (const child of node.children ?? []) walk(child, [...chain, node.id]);
  };
  walk(screen.root, []);
  const specs = new Map<string, PageSpec>();
  const channels: InstancePageChannel[] = [];
  for (const { id, spec } of found) {
    if (!selfSelected(spec) && !targets.has(id)) continue;
    specs.set(id, spec);
    if (spec.channel !== undefined) channels.push({ nodeId: id, channel: spec.channel.channel });
  }
  return { specs, channels };
}

const docTokens = new WeakMap<ScreenJSON, number>();

let nextDocToken = 0;

/** A token for one top-level document object, so an opened document starts with fresh pages. */
export function docToken(screen: ScreenJSON): number {
  let token = docTokens.get(screen);
  if (token === undefined) {
    token = nextDocToken += 1;
    docTokens.set(screen, token);
  }
  return token;
}

/**
 * One screen instance's page scope and page channels, around its widget tree
 * and inside its ScreenPVScope. `token` names the instance's document and
 * macros: a change of either starts the instance's pages afresh, as its
 * staging store does. With no store (no renderer above) the tree renders bare.
 */
export function PageInstance({
  store,
  instanceKey,
  token,
  screen,
  macros,
  children,
}: {
  store: PageSelectionStore | null;
  instanceKey: string;
  token: string;
  screen: ScreenJSON;
  macros: MacroValues;
  children: ReactNode;
}) {
  const pages = useMemo(() => instancePages(screen, macros), [screen, macros]);
  const scope = useMemo<PageScope | null>(
    () => (store === null ? null : { store, instanceKey, token, specs: pages.specs }),
    [store, instanceKey, token, pages]
  );
  if (scope === null) return <>{children}</>;
  return (
    <PageSelectionContext.Provider value={scope}>
      <PageChannels channels={pages.channels} />
      {children}
    </PageSelectionContext.Provider>
  );
}

/**
 * Why the gate does not accept machine writes now, or null while it does —
 * always null with no gate, or a gate that makes no statement.
 */
export function useWritesInertReason(gate: WriteGateService | null): string | null {
  const subscribe = useCallback(
    (listener: () => void) => gate?.subscribeWrites?.(listener) ?? NO_SUBSCRIPTION,
    [gate]
  );
  const snapshot = useCallback(() => {
    const writes = gate?.writes?.();
    return writes?.disabled ? (writes.reason ?? '') : null;
  }, [gate]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
