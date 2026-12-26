// The live registry: what the mounted nodes of one page's screen show now,
// by widget key (`<screen instance>#<nodeId>`, the top screen's instance
// empty). It is the screen record's view of the running screen.
//
// Two sides report into it. The host (the renderer) reports each mounted
// node's own facts through `useLiveNode`: its type, its enclosing node, the
// active arm of each rule, its channels with their write kind and bit, its
// own visibility, and whether it carries a write password (the fact only,
// never the password). The widget reports what only it knows through the
// node's `LiveNodeContext`: the text it shows for each channel
// (`useLiveDisplay`), that it hides itself (`useLiveHidden`), and the page a
// tab container shows (`useLiveTab`).
//
// An entry exists while its node is mounted and leaves when it unmounts. A
// node that is not mounted (base-hidden, on a tab page not shown, under a
// node its rules hide) has no entry. The registry holds no staged value and
// no unsent input: a widget reports the text it formats from the channel's
// value, never what the operator typed or staged.
//
// A widget that writes a setpoint also reports its restore offer
// (restoreOffer.ts), a function a reader asks for the write of a recorded
// value. It is read by key, not as part of an entry: an entry stays plain
// facts, and reporting an offer announces no change.

import { createContext, useContext, useLayoutEffect } from 'react';
import { widgetBit } from '../pv-wrappers/bits.js';
import { actionWriteTargets, writeKind } from './writeKind.js';
import type { WriteKind } from './writeKind.js';
import type { RestoreOffer, RestoreReport } from './restoreOffer.js';

/** The widget key of node `nodeId` in screen instance `instanceKey` (`''` for the top screen). */
export function widgetKey(instanceKey: string, nodeId: string): string {
  return `${instanceKey}#${nodeId}`;
}

/** The active arm of one rule: its index in the rule's conditions, `null` when none applies. */
export interface LiveRuleArm {
  /** The property the rule drives. */
  readonly prop: string;
  readonly arm: number | null;
}

/** One channel of a node, as the node names it. */
export interface LiveChannel {
  /** The node prop that names the channel (`actions` for a channel an action writes). */
  readonly prop: string;
  readonly name: string;
  readonly write: WriteKind;
  /** The bit index when the widget writes one bit of the channel. */
  readonly bit?: number;
}

/** What the host knows of a mounted node. */
export interface LiveNodeFacts {
  readonly nodeId: string;
  /** The node's Screen IR type. */
  readonly type: string;
  /** The enclosing node's key, or `null`. */
  readonly parent: string | null;
  readonly rules: readonly LiveRuleArm[];
  readonly channels: readonly LiveChannel[];
  /** The node's own visibility, rules applied. */
  readonly visible: boolean;
  /** Whether the node carries a write password. */
  readonly password: boolean;
}

/** One mounted node, as the registry reads it. */
export interface LiveNodeEntry extends LiveNodeFacts {
  readonly key: string;
  /** The text the widget shows for each channel, by channel name; only connected channels. */
  readonly display: Readonly<Record<string, string>>;
  /** The page a tab container shows, else `null`. */
  readonly tab: number | null;
  /**
   * Whether the node draws anything: `false` when its rules hide it, when
   * the widget hides itself (a visibility channel, `invisible`), or when an
   * enclosing node does not draw.
   */
  readonly draws: boolean;
}

interface WidgetFacts {
  readonly display: Map<string, string>;
  hidden: boolean;
  tab: number | null;
}

const NO_ENTRIES: readonly LiveNodeEntry[] = [];

/** True when two fact sets say the same. */
function sameFacts(a: LiveNodeFacts, b: LiveNodeFacts): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The live registry of one page's screen. One registry serves the screen and
 * every screen embedded in it; their nodes report under their own instance
 * keys. Readers take `entries()` or `get(key)`, and `subscribe` to hear of a
 * change.
 */
export class LiveRegistry {
  private readonly nodes = new Map<string, LiveNodeFacts>();
  private readonly widgets = new Map<string, WidgetFacts>();
  private readonly restores = new Map<string, RestoreReport>();
  private readonly listeners = new Set<() => void>();
  private snapshot: readonly LiveNodeEntry[] | null = NO_ENTRIES;

  /** Reports a mounted node's host facts, replacing what it reported before. */
  setNode(key: string, facts: LiveNodeFacts): void {
    const before = this.nodes.get(key);
    if (before !== undefined && sameFacts(before, facts)) return;
    this.nodes.set(key, facts);
    this.changed();
  }

  /** Removes a node that unmounted. */
  removeNode(key: string): void {
    if (this.nodes.delete(key)) this.changed();
  }

  /** The text the widget of node `key` shows for `channel`; `undefined` removes it. */
  setDisplay(key: string, channel: string, text: string | undefined): void {
    const facts = this.widgetFacts(key);
    if (facts.display.get(channel) === text) return;
    if (text === undefined) facts.display.delete(channel);
    else facts.display.set(channel, text);
    this.settle(key, facts);
  }

  /** Whether the widget of node `key` hides itself. */
  setHidden(key: string, hidden: boolean): void {
    const facts = this.widgetFacts(key);
    if (facts.hidden === hidden) return;
    facts.hidden = hidden;
    this.settle(key, facts);
  }

  /** The page the tab container of node `key` shows; `null` removes it. */
  setTab(key: string, page: number | null): void {
    const facts = this.widgetFacts(key);
    if (facts.tab === page) return;
    facts.tab = page;
    this.settle(key, facts);
  }

  /** What the control of node `key` answers a restore with; `null` removes it. */
  setRestore(key: string, report: RestoreReport | null): void {
    if (report === null) this.restores.delete(key);
    else this.restores.set(key, report);
  }

  /** The restore offer of node `key`: only a mounted control that writes a setpoint has one. */
  restoreOffer(key: string): RestoreOffer | undefined {
    return this.restores.get(key)?.offer;
  }

  /**
   * Whether a value is staged for `channel` now, in any entry of the page's
   * screens. A staged value lives only while its entry is mounted, and every
   * mounted entry reports here.
   */
  hasStaged(channel: string): boolean {
    const name = channel.trim();
    return [...this.restores.values()].some((r) => r.stagedChannel()?.trim() === name);
  }

  /** The entry of node `key`, while it is mounted. */
  get(key: string): LiveNodeEntry | undefined {
    return this.entries().find((entry) => entry.key === key);
  }

  /**
   * Every mounted node's entry. The order is not document order: a reader
   * that needs it walks the screen. The same array until something changes.
   */
  entries(): readonly LiveNodeEntry[] {
    if (this.snapshot === null) this.snapshot = this.build();
    return this.snapshot;
  }

  /** Calls `listener` after every change; returns the unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private widgetFacts(key: string): WidgetFacts {
    let facts = this.widgets.get(key);
    if (facts === undefined) {
      facts = { display: new Map(), hidden: false, tab: null };
      this.widgets.set(key, facts);
    }
    return facts;
  }

  /** Drops widget facts that say nothing, then announces the change. */
  private settle(key: string, facts: WidgetFacts): void {
    if (facts.display.size === 0 && !facts.hidden && facts.tab === null) this.widgets.delete(key);
    this.changed();
  }

  private changed(): void {
    this.snapshot = null;
    for (const listener of [...this.listeners]) listener();
  }

  private build(): readonly LiveNodeEntry[] {
    const draws = new Map<string, boolean>();
    const drawsOf = (key: string, seen: Set<string>): boolean => {
      const known = draws.get(key);
      if (known !== undefined) return known;
      const node = this.nodes.get(key);
      // An enclosing node that has not reported (or a cycle) hides nothing.
      if (node === undefined || seen.has(key)) return true;
      seen.add(key);
      const own = node.visible && this.widgets.get(key)?.hidden !== true;
      const result = own && (node.parent === null || drawsOf(node.parent, seen));
      draws.set(key, result);
      return result;
    };
    const entries: LiveNodeEntry[] = [];
    for (const [key, node] of this.nodes) {
      const widget = this.widgets.get(key);
      entries.push({
        ...node,
        key,
        display: Object.fromEntries(widget?.display ?? []),
        tab: widget?.tab ?? null,
        draws: drawsOf(key, new Set()),
      });
    }
    return entries;
  }
}

/** The page's live registry, provided above the screen; null where nothing records. */
export const LiveRegistryContext = createContext<LiveRegistry | null>(null);

/** A mounted node's place in the registry: what its widget reports through. */
export interface LiveNodeHandle {
  readonly registry: LiveRegistry;
  readonly key: string;
}

/**
 * The node a widget belongs to, provided by the host around the node's
 * widget and the nodes under it; null where no registry listens.
 */
export const LiveNodeContext = createContext<LiveNodeHandle | null>(null);

/**
 * The host's report of a mounted node: `facts` while it is mounted, its
 * entry removed on unmount. A no-op with a null handle.
 */
export function useLiveNode(node: LiveNodeHandle | null, facts: LiveNodeFacts): void {
  const factsKey = node === null ? '' : JSON.stringify(facts);
  useLayoutEffect(() => {
    if (!node) return;
    node.registry.setNode(node.key, JSON.parse(factsKey) as LiveNodeFacts);
  }, [node, factsKey]);
  useLayoutEffect(() => {
    if (!node) return;
    return () => node.registry.removeNode(node.key);
  }, [node]);
}

/**
 * The widget's report of the text it shows for channel `channel`, formatted
 * from the channel's value. An empty text says the widget shows nothing for
 * the value it holds (a choice none of whose items stands for it, a state
 * captioned with nothing); `undefined`
 * reports nothing (not connected, or a widget that shows the value without
 * text), and the record then takes the channel's own text. Never typed or
 * staged text. A no-op outside a node a registry listens to,
 * or without a channel.
 */
export function useLiveDisplay(channel: unknown, text: string | undefined): void {
  const node = useContext(LiveNodeContext);
  const name = typeof channel === 'string' && channel.trim() !== '' ? channel.trim() : null;
  useLayoutEffect(() => {
    if (!node || name === null) return;
    node.registry.setDisplay(node.key, name, text);
  }, [node, name, text]);
  useLayoutEffect(() => {
    if (!node || name === null) return;
    return () => node.registry.setDisplay(node.key, name, undefined);
  }, [node, name]);
}

/**
 * As {@link useLiveDisplay}, for a widget that shows one text for each of
 * several channels it does not subscribe to by name (a table composed of
 * member channels): the text of each, by channel name.
 */
export function useLiveDisplays(texts: Readonly<Record<string, string>>): void {
  const node = useContext(LiveNodeContext);
  const textsKey = JSON.stringify(texts);
  useLayoutEffect(() => {
    if (!node) return;
    const entries = Object.entries(JSON.parse(textsKey) as Record<string, string>);
    for (const [name, text] of entries) node.registry.setDisplay(node.key, name, text);
    return () => {
      for (const [name] of entries) node.registry.setDisplay(node.key, name, undefined);
    };
  }, [node, textsKey]);
}

/** The widget's report that it hides itself (draws nothing) while `hidden`. */
export function useLiveHidden(hidden: boolean): void {
  const node = useContext(LiveNodeContext);
  useLayoutEffect(() => {
    if (!node) return;
    node.registry.setHidden(node.key, hidden);
    return () => node.registry.setHidden(node.key, false);
  }, [node, hidden]);
}

/** A tab container's report of the page it shows; `null` when it shows no single page. */
export function useLiveTab(page: number | null): void {
  const node = useContext(LiveNodeContext);
  useLayoutEffect(() => {
    if (!node) return;
    node.registry.setTab(node.key, page);
    return () => node.registry.setTab(node.key, null);
  }, [node, page]);
}

/**
 * A node's channels with how its widget writes each: `sources` are the
 * channels the node's props name (prop and name, in prop order), `type` and
 * `widgetProps` the widget the node maps to (absent for a node with no
 * widget), `nodeProps` the node's props, whose actions add the channels they
 * write as commands. A channel is matched to the widget's
 * written channel by name. The bit is given only on a written channel.
 */
export function liveChannels(
  sources: readonly { readonly prop: string; readonly name: string }[],
  widget: { readonly type: string; readonly props: Readonly<Record<string, unknown>> } | undefined,
  nodeProps: Readonly<Record<string, unknown>>
): LiveChannel[] {
  const written = new Map<string, Exclude<WriteKind, null>>();
  if (widget !== undefined) {
    for (const [prop, value] of Object.entries(widget.props)) {
      const kind = writeKind(widget.type, widget.props, prop);
      if (kind === null) continue;
      // A prop names one channel, or a list of them (a camera region's four).
      for (const item of Array.isArray(value) ? (value as unknown[]) : [value]) {
        const name = typeof item === 'string' ? item.trim() : '';
        if (name !== '' && !written.has(name)) written.set(name, kind);
      }
    }
  }
  const bit = widget !== undefined ? widgetBit(widget.props) : undefined;
  const channels: LiveChannel[] = sources.map(({ prop, name }) => {
    const write = written.get(name) ?? null;
    return write !== null && bit !== undefined ? { prop, name, write, bit } : { prop, name, write };
  });
  for (const target of actionWriteTargets(nodeProps)) {
    const name = target.channel.trim();
    const listed = channels.findIndex((c) => c.name === name);
    if (listed === -1) channels.push({ prop: 'actions', name, write: 'command' });
    else if (channels[listed]!.write === null) {
      channels[listed] = { ...channels[listed]!, write: 'command' };
    }
  }
  return channels;
}
