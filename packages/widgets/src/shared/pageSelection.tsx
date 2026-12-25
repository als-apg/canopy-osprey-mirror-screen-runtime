// Page selection: which page a tabbed container shows when something other
// than its own headers can switch it — a page channel (`pageChannel`), a
// sender (`selectsPage`) or the coordinates of a double-tab grid (`pageGrid`).
//
// The selected page and the page channel's trigger state belong to one
// rendered screen instance, not to the drawn container: `TabPages` mounts only
// the active page, so a container (or an embed holding it) on an inactive page
// is unmounted while caQtDM keeps it alive. A `PageSelectionStore` is created
// once by the top-level screen renderer and outlives every container; each
// screen instance provides a `PageScope` (its instance key, the token of its
// document and macros, and the containers that go through the store) and
// mounts one `<PageChannels>` inside its own PV scope, so `formula://`,
// `loc://` and macro channels resolve as every widget's do.
//
// Without a scope (codegen, the editor, a widget alone) a container keeps its
// own state and a sender selects nothing.

import { createContext, useCallback, useContext, useEffect } from 'react';
import { PVServiceContext } from '@slaclab/canopy-react';
import type { PVData } from '@slaclab/canopy-client';
import { widgetKey } from '../record/liveRegistry.js';

/** How a selection is read: a whole page, or one coordinate of a `pageGrid`. */
export type PageAxis = 'page' | 'row' | 'column';
/** When a page channel's value selects a page. */
export type PageTrigger = 'change' | 'first' | 'rise' | 'fall';

/** A container's page channel, read from its `pageChannel` prop. */
export interface PageChannelSpec {
  channel: string;
  trigger: PageTrigger;
  initialValue: number;
  axis: PageAxis;
}

/** What the store needs to know of one container, from its props alone. */
export interface PageSpec {
  /** The number of pages (its page titles). */
  pages: number;
  /** `pageGrid.columns`: the pages are a row-major grid of this many columns. */
  columns?: number;
  /** The page shown first (`activeTab`), clamped to the pages. */
  activeTab: number;
  channel?: PageChannelSpec;
}

/** The page titles of a group's `tabs` prop: a non-empty list of strings, else undefined. */
export function tabTitles(props: Readonly<Record<string, unknown>>): string[] | undefined {
  const tabs = props.tabs;
  return Array.isArray(tabs) && tabs.length > 0 && tabs.every((t) => typeof t === 'string')
    ? (tabs as string[])
    : undefined;
}

const TRIGGERS: readonly PageTrigger[] = ['change', 'first', 'rise', 'fall'];
const AXES: readonly PageAxis[] = ['page', 'row', 'column'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** A container's `pageChannel` prop, or undefined when it names no channel. */
export function pageChannelOf(
  props: Readonly<Record<string, unknown>>
): PageChannelSpec | undefined {
  const raw = props.pageChannel;
  if (!isRecord(raw) || typeof raw.channel !== 'string' || raw.channel.trim() === '') return;
  const trigger = TRIGGERS.find((t) => t === raw.trigger);
  if (trigger === undefined) return;
  const initialValue =
    typeof raw.initialValue === 'number' && Number.isFinite(raw.initialValue)
      ? raw.initialValue
      : 0;
  const axis = AXES.find((a) => a === raw.axis) ?? 'page';
  return { channel: raw.channel.trim(), trigger, initialValue, axis };
}

/** `v` when it is a whole number, else undefined. */
function whole(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isInteger(v) ? v : undefined;
}

/** `pageGrid.columns` when it is an integer of at least 1. */
function columnsOf(props: Readonly<Record<string, unknown>>): number | undefined {
  const grid = props.pageGrid;
  if (!isRecord(grid)) return;
  const columns = whole(grid.columns);
  return columns !== undefined && columns >= 1 ? columns : undefined;
}

/**
 * Whether the container draws caDoubleTabWidget's two bars (`pageGrid.rowBar`
 * true on a valid grid) in place of the one merged bar.
 */
export function rowBarOf(props: Readonly<Record<string, unknown>>): boolean {
  const grid = props.pageGrid;
  return columnsOf(props) !== undefined && isRecord(grid) && grid.rowBar === true;
}

/** A sender's `selectsPage`: the paged container it selects in, and how. */
export interface PageSend {
  target: string;
  axis?: PageAxis;
  offset: number;
  page?: number;
}

/** The `selectsPage` of a sender's props, or null when it states none (or no target). */
export function pageSendOf(props: Readonly<Record<string, unknown>>): PageSend | null {
  const send = props.selectsPage;
  if (!isRecord(send)) return null;
  const { target, axis, offset, page } = send;
  if (typeof target !== 'string' || target === '') return null;
  const parsed: PageSend = { target, offset: whole(offset) ?? 0 };
  const statedAxis = AXES.find((a) => a === axis);
  if (statedAxis !== undefined) parsed.axis = statedAxis;
  const stated = whole(page);
  if (stated !== undefined) parsed.page = stated;
  return parsed;
}

/** The page a container of `pages` pages shows first: `activeTab`, clamped to the pages. */
export function firstPage(props: Readonly<Record<string, unknown>>, pages: number): number {
  const first = typeof props.activeTab === 'number' ? Math.trunc(props.activeTab) : 0;
  return Math.max(0, Math.min(first, pages - 1));
}

/** The page spec of a container's props; undefined when they name no pages (`tabs`). */
export function pageSpecOf(props: Readonly<Record<string, unknown>>): PageSpec | undefined {
  const titles = tabTitles(props);
  if (titles === undefined) return;
  const spec: PageSpec = { pages: titles.length, activeTab: firstPage(props, titles.length) };
  const columns = columnsOf(props);
  if (columns !== undefined) spec.columns = columns;
  const channel = pageChannelOf(props);
  if (channel !== undefined) spec.channel = channel;
  return spec;
}

/** Whether a container's own props send it through the store (a page channel or a grid). */
export function selfSelected(spec: PageSpec): boolean {
  return spec.channel !== undefined || spec.columns !== undefined;
}

/** Qt's `qRound`: to the nearest integer, halves away from zero. */
function qRound(value: number): number {
  return value >= 0 ? Math.floor(value + 0.5) : Math.ceil(value - 0.5);
}

/**
 * Where a container stands: the page shown and, on a grid, the stored row and
 * column (which may name no page: the page shown then stays as it was).
 */
export interface PagePosition {
  shown: number;
  row: number;
  column: number;
}

interface Entry extends PagePosition {
  /** The document-and-macros token of the instance the entry was made under. */
  token: string;
  /** `change`: the last page value seen (trunc), never touched by clicks or senders. */
  lastInt: number;
  /** `rise`/`fall`: the previous value, rounded. */
  previous: number;
}

/** Show page `k` if it exists; on a grid, take its coordinates too. */
function showPage(entry: PagePosition, spec: PageSpec, k: number): void {
  if (!Number.isInteger(k) || k < 0 || k >= spec.pages) return;
  entry.shown = k;
  if (spec.columns !== undefined) {
    entry.row = Math.floor(k / spec.columns);
    entry.column = k % spec.columns;
  }
}

/**
 * Request page (or row, or column) `index`. A page with no such page is
 * ignored. A row or column is stored whether or not a page exists at the
 * result, and the page at (row, column) shows only when there is one; a row
 * or column of a container with no grid is ignored.
 */
function request(entry: PagePosition, spec: PageSpec, index: number, axis: PageAxis): void {
  if (!Number.isInteger(index)) return;
  if (axis === 'page') {
    showPage(entry, spec, index);
    return;
  }
  const columns = spec.columns;
  if (columns === undefined) return;
  if (axis === 'row') entry.row = index;
  else entry.column = index;
  const { row, column } = entry;
  if (row < 0 || column < 0 || column >= columns) return;
  showPage(entry, spec, row * columns + column);
}

/** The position of a container at open with no page channel: `activeTab`, and its coordinates. */
export function openPosition(spec: PageSpec): PagePosition {
  const position: PagePosition = { shown: 0, row: 0, column: 0 };
  showPage(position, spec, spec.activeTab);
  return position;
}

/**
 * `position` after a request of page, row or column `index`, by the same rules
 * as the store's `select` (for a container that keeps its own state).
 */
export function selectedPosition(
  position: PagePosition,
  spec: PageSpec,
  index: number,
  axis: PageAxis
): PagePosition {
  const next = { ...position };
  request(next, spec, index, axis);
  return next;
}

/** A value of a page channel that counts: connected, numeric and finite. */
function countedValue(data: Pick<PVData, 'connected' | 'value'>): number | undefined {
  return data.connected === true && typeof data.value === 'number' && Number.isFinite(data.value)
    ? data.value
    : undefined;
}

/** The entry of a container at screen open: `activeTab`, then the page channel's open rule. */
function openEntry(spec: PageSpec, token: string): Entry {
  const entry: Entry = { token, shown: 0, row: 0, column: 0, lastInt: 0, previous: 0 };
  showPage(entry, spec, spec.activeTab);
  const channel = spec.channel;
  if (channel === undefined) return entry;
  const value = channel.initialValue;
  if (channel.trigger === 'rise' || channel.trigger === 'fall') {
    // Seeded as caQtDM's calc: the initial value is the previous value
    // (setInitialValue writes thisValue, cacalc.h:115-116), so the open's own
    // setValue(initialValue) finds no edge (cacalc.cpp:110-121) and nothing is
    // selected at open: the container stays on activeTab.
    entry.previous = qRound(value);
    return entry;
  }
  const page = Math.trunc(value);
  request(entry, spec, page, channel.axis);
  if (channel.trigger === 'change') entry.lastInt = page;
  return entry;
}

/** One sample of a page channel applied to an entry. */
function applySample(entry: Entry, channel: PageChannelSpec, spec: PageSpec, value: number): void {
  const page = Math.trunc(value);
  switch (channel.trigger) {
    case 'change':
      if (page !== entry.lastInt) request(entry, spec, page, channel.axis);
      entry.lastInt = page;
      break;
    case 'first':
      break;
    case 'rise':
    case 'fall': {
      const rounded = qRound(value);
      const edge =
        channel.trigger === 'rise'
          ? entry.previous === 0 && rounded === 1
          : entry.previous === 1 && rounded === 0;
      if (edge) request(entry, spec, page, channel.axis);
      entry.previous = rounded;
      break;
    }
  }
}

/** The store key of container `nodeId` in the instance `instanceKey`. */
function entryKey(instanceKey: string, nodeId: string): string {
  return `${instanceKey}\u0000${nodeId}`;
}

/**
 * The selected pages and page-channel trigger state of every screen instance
 * under one top-level renderer. An entry is made at first use from the
 * container's spec, so a container that was never switched reads its open
 * page; an entry made under another token (the instance's document or macros
 * changed) is read as absent, and replaced at the next write.
 *
 * A host that reopens a screen asks for the pages it showed ({@link open}).
 * Each is used once, over the container's open page: a page channel, a sender
 * or a click still moves the container afterwards.
 */
export class PageSelectionStore {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();
  /** The instances bound so far: the token and the paged containers of each. */
  private readonly bound = new Map<
    string,
    { readonly token: string; readonly specs: ReadonlyMap<string, PageSpec> }
  >();
  /** The pages asked for that no container has taken yet, by widget key. */
  private asked = new Map<string, number>();

  /** `asked`: the pages the host asks for, by widget key ({@link open}). */
  constructor(asked?: ReadonlyMap<string, number>) {
    if (asked !== undefined) this.asked = new Map(asked);
  }

  /**
   * Ask for the pages of containers by widget key, in place of what was asked
   * for before. A container of a bound instance shows its page now, any other
   * when its instance is bound. An index with no such page is ignored.
   */
  open(pages: ReadonlyMap<string, number>): void {
    this.asked = new Map(pages);
    for (const [instanceKey, { token, specs }] of this.bound) {
      this.takeAsked(instanceKey, token, specs);
    }
  }

  private takeAsked(
    instanceKey: string,
    token: string,
    specs: ReadonlyMap<string, PageSpec>
  ): void {
    for (const [nodeId, spec] of specs) {
      const key = widgetKey(instanceKey, nodeId);
      const page = this.asked.get(key);
      if (page === undefined) continue;
      // Taken first: the write then sees the container move to it.
      this.asked.delete(key);
      this.write(instanceKey, token, nodeId, spec, (entry) => showPage(entry, spec, page));
    }
  }

  /**
   * Bind an instance to the token of its document and macros. A token other
   * than the one bound before drops every entry of the instance, so a
   * document retargeted away and back starts afresh. Unmounting binds
   * nothing: an instance remounted under the same token finds its pages. The
   * instance's containers (`specs`) take the pages asked for.
   */
  bind(instanceKey: string, token: string, specs: ReadonlyMap<string, PageSpec> = new Map()): void {
    const before = this.bound.get(instanceKey)?.token;
    this.bound.set(instanceKey, { token, specs });
    if (before !== undefined && before !== token) {
      const prefix = entryKey(instanceKey, '');
      for (const key of [...this.entries.keys()]) {
        if (key.startsWith(prefix)) this.entries.delete(key);
      }
    }
    this.takeAsked(instanceKey, token, specs);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private current(instanceKey: string, token: string, nodeId: string): Entry | undefined {
    const entry = this.entries.get(entryKey(instanceKey, nodeId));
    return entry !== undefined && entry.token === token ? entry : undefined;
  }

  /** The container's entry, or the one it opens with: on the page asked for, if any. */
  private entry(instanceKey: string, token: string, nodeId: string, spec: PageSpec): Entry {
    const entry = this.current(instanceKey, token, nodeId);
    if (entry !== undefined) return entry;
    const opened = openEntry(spec, token);
    const asked = this.asked.get(widgetKey(instanceKey, nodeId));
    if (asked !== undefined) showPage(opened, spec, asked);
    return opened;
  }

  /** The page container `nodeId` of the instance shows, with its stored row and column. */
  position(instanceKey: string, token: string, nodeId: string, spec: PageSpec): PagePosition {
    const { shown, row, column } = this.entry(instanceKey, token, nodeId, spec);
    return { shown, row, column };
  }

  /** The page container `nodeId` of the instance shows. */
  shown(instanceKey: string, token: string, nodeId: string, spec: PageSpec): number {
    return this.entry(instanceKey, token, nodeId, spec).shown;
  }

  private write(
    instanceKey: string,
    token: string,
    nodeId: string,
    spec: PageSpec,
    change: (entry: Entry) => void
  ): void {
    const entry = this.entry(instanceKey, token, nodeId, spec);
    const { shown, row, column } = entry;
    change(entry);
    this.entries.set(entryKey(instanceKey, nodeId), entry);
    // A stored row or column that names no page changes no page but moves
    // the selected tab of a two-bar grid, so it notifies too.
    const moved = entry.shown !== shown || entry.row !== row || entry.column !== column;
    if (moved) for (const listener of [...this.listeners]) listener();
  }

  /** A sender's request: page, row or column `index` (an index with no such page is ignored). */
  select(
    instanceKey: string,
    token: string,
    nodeId: string,
    spec: PageSpec,
    index: number,
    axis: PageAxis = 'page'
  ): void {
    this.write(instanceKey, token, nodeId, spec, (entry) => request(entry, spec, index, axis));
  }

  /** An operator's click on page `page` (of the merged bar, on a grid). */
  click(instanceKey: string, token: string, nodeId: string, spec: PageSpec, page: number): void {
    this.write(instanceKey, token, nodeId, spec, (entry) => showPage(entry, spec, page));
  }

  /** One delivery of the container's page channel; only a connected finite number counts. */
  sample(
    instanceKey: string,
    token: string,
    nodeId: string,
    spec: PageSpec,
    data: Pick<PVData, 'connected' | 'value'>
  ): void {
    const channel = spec.channel;
    const value = countedValue(data);
    if (channel === undefined || value === undefined) return;
    this.write(instanceKey, token, nodeId, spec, (entry) =>
      applySample(entry, channel, spec, value)
    );
  }
}

/** One screen instance's view of the store. */
export interface PageScope {
  store: PageSelectionStore;
  /** The instance key (`''` for the top screen). */
  instanceKey: string;
  /** Changes when the instance's document or macros change; entries of an older token are dropped. */
  token: string;
  /** The containers of the instance that go through the store, by node id. */
  specs: ReadonlyMap<string, PageSpec>;
}

/** The page scope of the screen instance around; null outside a screen renderer. */
export const PageSelectionContext = createContext<PageScope | null>(null);

/** A page channel of the instance: the container it switches and its subscribed name. */
export interface InstancePageChannel {
  nodeId: string;
  /** The channel as subscribed (macros expanded). */
  channel: string;
}

/**
 * Subscribes the page channels of one screen instance and feeds each delivery
 * to the store, whether or not the container is mounted. Mount it inside the
 * instance's PV scope and page scope.
 */
export function PageChannels({ channels }: { channels: readonly InstancePageChannel[] }) {
  const scope = useContext(PageSelectionContext);
  const service = useContext(PVServiceContext);
  useEffect(() => {
    if (scope !== null) scope.store.bind(scope.instanceKey, scope.token, scope.specs);
  }, [scope]);
  useEffect(() => {
    if (scope === null || service === null) return;
    const { store, instanceKey, token, specs } = scope;
    const stops = channels.flatMap(({ nodeId, channel }) => {
      const spec = specs.get(nodeId);
      if (spec?.channel === undefined) return [];
      return [
        service.subscribe(channel, (data) => store.sample(instanceKey, token, nodeId, spec, data)),
      ];
    });
    return () => stops.forEach((stop) => stop());
  }, [scope, service, channels]);
  return null;
}

/** A sender's selection: page (or row, or column) `index` of the container `target`. */
export interface PageSelection {
  target: string;
  index: number;
  axis?: PageAxis;
}

/**
 * Select a page of a container in the sender's own screen instance, now. Does
 * nothing outside a screen renderer or for a target that is no paged
 * container of the instance.
 */
export function useSelectPage(): (selection: PageSelection) => void {
  const scope = useContext(PageSelectionContext);
  return useCallback(
    ({ target, index, axis }: PageSelection) => {
      const spec = scope?.specs.get(target);
      if (scope === null || spec === undefined) return;
      scope.store.select(scope.instanceKey, scope.token, target, spec, index, axis);
    },
    [scope]
  );
}
