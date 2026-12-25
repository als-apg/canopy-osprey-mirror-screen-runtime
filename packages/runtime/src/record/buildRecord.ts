// Builds a version 1 screen record (docs/screen-record.md) from what the page
// knows at one moment: the live registry's mounted nodes, the screen document,
// each channel's current data and baseline, the write gate's log, the backend
// badge, the page's value source and screen status. Pure: it reads its inputs
// and returns a new record; the size limit is `cutRecord`'s business.
//
// What the record never holds, by construction: the builder takes no staging
// store, no input text and no node props, so a staged value, unsent input or
// a write password cannot reach it. A node's `password` fact is read by
// nobody here.

import type { PVData } from '@slaclab/canopy-client';
import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import type { LiveChannel, LiveNodeEntry } from '@slaclab/canopy-screen-widgets';
import { isGateBypass } from '../channels.js';
import { singleValue } from './arrayWrite.js';
import type { ArrayWrite } from './arrayWrite.js';
import type {
  RecordNumber,
  RecordWriteValue,
  ScreenRecord,
  ScreenRecordArrayWrite,
  ScreenRecordChannel,
  ScreenRecordSeverity,
  ScreenRecordTarget,
  ScreenRecordValueKind,
  ScreenRecordValueWrite,
  ScreenRecordWidget,
  ScreenRecordWrite,
  ScreenRecordWriteOutcome,
} from './types.js';

/** A channel's data as the page's PV service holds it. */
export type RecordChannelData = Pick<PVData, 'value' | 'connected'> &
  Partial<
    Pick<
      PVData,
      | 'displayValue'
      | 'severity'
      | 'units'
      | 'lowerLimit'
      | 'upperLimit'
      | 'valueKind'
      | 'enumChoices'
    >
  >;

/** What a channel held when the screen was opened: a value, or a shape for an array. */
export type RecordBaseline = { readonly value: unknown } | { readonly shape: readonly number[] };

/** One write of the gate's log: of a single value, or of an array. */
export type RecordWriteLogEntry = {
  /** When it was sent, ISO 8601 UTC. */
  readonly time: string;
  readonly channel: string;
  readonly outcome: ScreenRecordWriteOutcome;
  readonly via?: string | null;
} & (
  | {
      /** The value just before the send; null or undefined when unknown. */
      readonly old: unknown;
      /** The value sent; the whole word for a bit write. */
      readonly value: unknown;
      readonly array?: undefined;
    }
  | {
      /** What a write of an array changed. */
      readonly array: ArrayWrite;
      readonly old?: undefined;
      readonly value?: undefined;
    }
);

/** The backend badge, as far as the record reads it. */
export interface RecordBadge {
  readonly label: string | null;
  readonly binding: string | null;
  /** `down` while the link is down: the record then names `lastBinding`. */
  readonly link?: string;
  /** The last non-null binding the page knew. */
  readonly lastBinding?: string | null;
}

/** An embedding node: the screen it shows and, when known, that screen's document. */
export interface RecordEmbed {
  readonly screenRef: string;
  /** Gives the embedded nodes their document order; absent, they sort by key. */
  readonly document?: ScreenJSON;
}

export interface BuildRecordInput {
  readonly origin: 'window' | 'headless';
  /** The page's screen status: `loading` is recorded as `unfinished`, with no widgets. */
  readonly screenStatus: 'drawn' | 'loading';
  readonly valueSource: 'live' | 'mock' | 'fixture';
  /** The backend badge; `null` without a live backend. */
  readonly badge: RecordBadge | null;
  readonly screen: {
    readonly category: string;
    readonly id: string;
    readonly rev: string | null;
    /** The macros the screen is drawn with. */
    readonly macros: Readonly<Record<string, string>>;
    /** The screen document; `null` while it has not loaded. */
    readonly document: ScreenJSON | null;
  };
  /** The live registry's entries (`LiveRegistry.entries()`). */
  readonly nodes: readonly LiveNodeEntry[];
  /** Embedding nodes by widget key. */
  readonly embeds?: Readonly<Record<string, RecordEmbed>>;
  /** A channel's current data; `undefined` while it has not answered. */
  readonly channel: (name: string) => RecordChannelData | undefined;
  /** A channel's baseline; `undefined` while it has delivered no value while connected. */
  readonly baseline: (name: string) => RecordBaseline | undefined;
  /** When the screen was opened, or last reloaded itself, ISO 8601 UTC. */
  readonly openedAt: string;
  /** The writes sent since then, oldest first; empty for a page without a write gate. */
  readonly writes: readonly RecordWriteLogEntry[];
  /** The capture time. */
  readonly now: Date;
}

const SEVERITIES: readonly ScreenRecordSeverity[] = ['NO_ALARM', 'MINOR', 'MAJOR', 'INVALID'];
const KINDS: ReadonlySet<string> = new Set(['scalar', 'enum', 'string', 'waveform', 'image']);

/** A number as the record writes it: a non-finite one is a string. */
function recordNumber(n: number): RecordNumber {
  if (Number.isFinite(n)) return n;
  if (Number.isNaN(n)) return 'NaN';
  return n > 0 ? 'Infinity' : '-Infinity';
}

/** The length of each dimension of an array value; `[0]` for an empty or non-array one. */
function shapeOf(value: unknown): number[] {
  if (!Array.isArray(value) || value.length === 0) return [0];
  return Array.isArray(value[0]) ? [value.length, ...shapeOf(value[0])] : [value.length];
}

/** The record's kind of a channel's data, or `null` when none the record holds is known. */
function kindOf(data: RecordChannelData): ScreenRecordValueKind | null {
  if (data.valueKind !== undefined) {
    return KINDS.has(data.valueKind) ? (data.valueKind as ScreenRecordValueKind) : null;
  }
  // A local or mock service may name no kind: read it from the value.
  const v = data.value;
  if (typeof v === 'number' || typeof v === 'boolean') return 'scalar';
  if (typeof v === 'string') return 'string';
  if (Array.isArray(v)) return 'waveform';
  return null;
}

/** `value` as the record holds a value of `kind`, or `undefined` when it is not one. */
function valueOf(
  kind: ScreenRecordValueKind,
  value: unknown
): RecordNumber | boolean | string | undefined {
  switch (kind) {
    case 'scalar':
      if (typeof value === 'number') return recordNumber(value);
      return typeof value === 'boolean' ? value : undefined;
    case 'enum':
      return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
    case 'string':
      return typeof value === 'string' ? value : undefined;
    default:
      return undefined;
  }
}

function recordChannel(
  live: LiveChannel,
  display: Readonly<Record<string, string>>,
  input: BuildRecordInput
): ScreenRecordChannel {
  const head = {
    prop: live.prop,
    name: live.name,
    local: isGateBypass(live.name),
    write: live.write,
    ...(live.bit !== undefined ? { bit: live.bit } : {}),
  };
  const data = input.channel(live.name);
  if (data === undefined) return { ...head, connected: null, kind: null };
  const kind = kindOf(data);
  if (data.connected !== true) return { ...head, connected: false, kind };
  if (kind === null) return { ...head, connected: true, kind };

  const facts: Partial<ScreenRecordChannel> = {};
  if (typeof data.units === 'string' && data.units !== '') facts.units = data.units;
  const severity = typeof data.severity === 'number' ? SEVERITIES[data.severity] : undefined;
  if (severity !== undefined) facts.severity = severity;
  const { lowerLimit: low, upperLimit: high } = data;
  if (typeof low === 'number' && typeof high === 'number' && !(low === 0 && high === 0)) {
    facts.limits = { low: recordNumber(low), high: recordNumber(high) };
  }

  if (kind === 'waveform' || kind === 'image') {
    return { ...head, connected: true, kind, ...facts, shape: shapeOf(data.value) };
  }
  const raw = valueOf(kind, data.value);
  // A value that is not of its kind is not recorded as one.
  if (raw === undefined) return { ...head, connected: true, kind: null };
  const shown =
    display[live.name] ??
    (typeof data.displayValue === 'string' && data.displayValue !== ''
      ? data.displayValue
      : String(raw));
  let opened = raw;
  if (input.origin === 'window') {
    const base = input.baseline(live.name);
    const value = base !== undefined && 'value' in base ? valueOf(kind, base.value) : undefined;
    // A channel connected before its baseline could be taken opened with what it holds.
    if (value !== undefined) opened = value;
  }
  return { ...head, connected: true, kind, raw, display: shown, opened, ...facts };
}

/** A single value of the write log as the record holds it, or `null` when it is none. */
function writeValue(value: unknown): RecordWriteValue | null {
  const single = singleValue(value);
  return typeof single === 'number' ? recordNumber(single) : single;
}

/** What a logged write says it sent, as the record holds it, or `null` when it says nothing. */
function writtenPart(
  entry: RecordWriteLogEntry
): Pick<ScreenRecordValueWrite, 'old' | 'new'> | Pick<ScreenRecordArrayWrite, 'array'> | null {
  if (entry.array !== undefined) {
    const { length, changed, more } = entry.array;
    return {
      array: {
        length,
        changed: changed.map((c) => ({
          index: c.index,
          old: writeValue(c.old),
          new: writeValue(c.new)!,
        })),
        more,
      },
    };
  }
  const sent = writeValue(entry.value);
  return sent === null ? null : { old: writeValue(entry.old), new: sent };
}

function recordWrites(input: BuildRecordInput): ScreenRecordWrite[] {
  if (input.origin === 'headless') return [];
  const writes: ScreenRecordWrite[] = [];
  for (const entry of input.writes) {
    if (isGateBypass(entry.channel)) continue;
    const written = writtenPart(entry);
    if (written === null) continue;
    const write: ScreenRecordWrite = {
      at: new Date(entry.time).toISOString(),
      channel: entry.channel,
      ...written,
      outcome: entry.outcome,
    };
    if (typeof entry.via === 'string' && entry.via !== '') write.via = entry.via;
    writes.push(write);
  }
  return writes;
}

/** Each node id's position in a depth-first walk of `doc`. */
function documentRanks(doc: ScreenJSON): Map<string, number> {
  const ranks = new Map<string, number>();
  const walk = (node: WidgetNode) => {
    if (!ranks.has(node.id)) ranks.set(node.id, ranks.size);
    for (const child of node.children ?? []) walk(child);
  };
  walk(doc.root);
  return ranks;
}

/** The screen instance part of a widget key. */
function instanceOf(key: string): string {
  return key.slice(0, key.lastIndexOf('#'));
}

/** The drawn entries in document order: each node, then the nodes it encloses. */
function documentOrder(input: BuildRecordInput, drawn: readonly LiveNodeEntry[]): LiveNodeEntry[] {
  const byKey = new Map(drawn.map((entry) => [entry.key, entry]));
  const children = new Map<string | null, LiveNodeEntry[]>();
  for (const entry of drawn) {
    const parent = entry.parent !== null && byKey.has(entry.parent) ? entry.parent : null;
    const list = children.get(parent) ?? [];
    list.push(entry);
    children.set(parent, list);
  }
  // The document of each screen instance: the page's own, and each embed's.
  const ranks = new Map<string, Map<string, number>>();
  if (input.screen.document !== null) ranks.set('', documentRanks(input.screen.document));
  for (const [key, embed] of Object.entries(input.embeds ?? {})) {
    if (embed.document === undefined) continue;
    const embedded = (children.get(key) ?? []).find((c) => instanceOf(c.key) !== instanceOf(key));
    if (embedded !== undefined) ranks.set(instanceOf(embedded.key), documentRanks(embed.document));
  }
  const rank = (entry: LiveNodeEntry) =>
    ranks.get(instanceOf(entry.key))?.get(entry.nodeId) ?? Number.POSITIVE_INFINITY;
  const ordered: LiveNodeEntry[] = [];
  const visit = (parent: string | null) => {
    const list = [...(children.get(parent) ?? [])].sort(
      (a, b) => rank(a) - rank(b) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
    );
    for (const entry of list) {
      ordered.push(entry);
      visit(entry.key);
    }
  };
  visit(null);
  return ordered;
}

function recordTarget(badge: RecordBadge | null): ScreenRecordTarget | null {
  if (badge === null) return null;
  const binding = badge.link === 'down' ? (badge.lastBinding ?? badge.binding) : badge.binding;
  return { label: badge.label, binding: binding ?? null };
}

/**
 * The version 1 record of the page's screen now, uncut (`truncated: null`).
 * Only the nodes that are mounted and draw are listed; a loading screen is
 * `unfinished` with no widgets and an empty view. A headless record has
 * `opened` equal to `raw` and no writes.
 */
export function buildRecord(input: BuildRecordInput): ScreenRecord {
  const doc = input.screen.document;
  const drawn = input.screenStatus === 'drawn' ? input.nodes.filter((n) => n.draws) : [];
  const widgets: ScreenRecordWidget[] = [];
  const tabs: Record<string, number> = {};
  for (const entry of documentOrder(input, drawn)) {
    const widget: ScreenRecordWidget = {
      key: entry.key,
      nodeId: entry.nodeId,
      type: entry.type,
      parent: entry.parent,
    } as ScreenRecordWidget;
    const embed = input.embeds?.[entry.key];
    if (embed !== undefined) widget.screenRef = embed.screenRef;
    if (entry.rules.length > 0) widget.rules = entry.rules.map(({ prop, arm }) => ({ prop, arm }));
    widget.channels = entry.channels.map((c) => recordChannel(c, entry.display, input));
    widgets.push(widget);
    if (entry.tab !== null) tabs[entry.key] = entry.tab;
  }
  const source = doc?.metadata.source;
  return {
    format: 'canopy-screen-record',
    version: 1,
    origin: input.origin,
    status: input.screenStatus === 'drawn' ? 'drawn' : 'unfinished',
    valueSource: input.valueSource,
    target: recordTarget(input.badge),
    screen: {
      category: input.screen.category,
      id: input.screen.id,
      rev: input.screen.rev,
      title: doc?.metadata.title ?? null,
      macros: { ...input.screen.macros },
      source:
        source === undefined
          ? null
          : (JSON.parse(JSON.stringify(source)) as Record<string, unknown>),
    },
    openedAt: new Date(input.openedAt).toISOString(),
    capturedAt: input.now.toISOString(),
    view: { tabs },
    widgets,
    writes: recordWrites(input),
    truncated: null,
  };
}
