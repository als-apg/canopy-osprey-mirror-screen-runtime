// A waveform table's array composed from member channels (`elementChannels`),
// as caQtDM's vector caCalc builds its soft variable (caqtdm_lib.cpp:1581-1602,
// 5488-5491; mutexKnobData.cpp:323-358).
//
// The renderer gives a node that carries `elementChannels` a node-scoped
// PVService: this wrapper over the screen-scoped service. Its `pv` (the soft
// variable's name) is never subscribed upstream; a subscription to it opens
// one subscription per member through the wrapped service, so a `formula://`
// member is evaluated by the screen's formula path, a `loc://` member by the
// local service and a control-system member by the served or mock service.
//
// Element i is member i's value as a number: an enum's state index, a boolean
// as 0/1. It is NaN while the member has not reported, has lost its
// connection, or carries no number (text, an array, a table), and always for
// a null entry. Until the first member reports, the channel is disconnected
// (the table shows no value); a member reported lost is a report, so a table
// whose members are all lost shows 'nan' in each cell, as caQtDM's does. The
// service's bare DISCONNECTED_PV placeholder (nothing known yet) is not a
// report. The array has no alarm severity, precision or
// units of its own, and a write to it is rejected as a formula channel's is.
// Every other address passes through to the wrapped service untouched.

import type { SubscribeOptions } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-screen-widgets';
import { AlarmSeverity, DISCONNECTED_PV } from '@slaclab/canopy-screen-widgets';

/** One `elementChannels` entry: a channel address, or null for an empty entry. */
type ElementChannel = string | null;

/**
 * The node's `elementChannels`, when its props carry a non-empty array of
 * strings and nulls; null otherwise (the node reads its `pv` as usual).
 */
export function elementChannelsOf(
  props: Readonly<Record<string, unknown>>
): ElementChannel[] | null {
  return membersOf(props.elementChannels);
}

/** A member list: a non-empty array of strings and nulls; null otherwise. */
function membersOf(raw: unknown): ElementChannel[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  if (!raw.every((m) => m === null || typeof m === 'string')) return null;
  return raw.map((m) => (typeof m === 'string' && m.trim() !== '' ? m : null));
}

/** One composed channel of a node: the soft variable's address and its members. */
export interface Composition {
  readonly address: string;
  readonly members: ElementChannel[];
}

/**
 * The channels a node composes: a table's `pv` with its `elementChannels`,
 * and each plot curve's `y_channel` and `x_channel` with its
 * `yElementChannels` and `xElementChannels`. caQtDM's caCartesianPlot reads
 * an X or a Y channel through the same monitor (caqtdm_lib.cpp:3205-3240), so
 * a vector caCalc's soft variable may be either.
 */
export function compositionsOf(props: Readonly<Record<string, unknown>>): Composition[] {
  const out: Composition[] = [];
  const add = (address: unknown, raw: unknown) => {
    const members = membersOf(raw);
    if (typeof address === 'string' && address !== '' && members !== null) {
      out.push({ address, members });
    }
  };
  add(props.pv, props.elementChannels);
  if (Array.isArray(props.curves)) {
    for (const curve of props.curves) {
      if (curve === null || typeof curve !== 'object') continue;
      const c = curve as Readonly<Record<string, unknown>>;
      add(c.y_channel, c.yElementChannels);
      add(c.x_channel, c.xElementChannels);
    }
  }
  return out;
}

/**
 * The node-scoped service of a node that composes channels
 * ({@link compositionsOf}): one {@link ElementChannelsPVService} per composed
 * channel over `parent`, each passing every other address on. Null when the
 * node composes nothing.
 */
export function composedService(
  parent: PVService,
  props: Readonly<Record<string, unknown>>
): PVService | null {
  const compositions = compositionsOf(props);
  if (compositions.length === 0) return null;
  return compositions.reduce<PVService>(
    (service, { address, members }) => new ElementChannelsPVService(service, address, members),
    parent
  );
}

/** A member's data as one element of the composed array. */
function memberElement(data: PVData | undefined): number {
  if (!data || !data.connected) return Number.NaN;
  const { value } = data;
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  // An enum delivered by its label: the state index.
  if (typeof value === 'string' && data.enumChoices) {
    const index = data.enumChoices.indexOf(value);
    if (index >= 0) return index;
  }
  return Number.NaN;
}

function composedData(
  elements: readonly number[],
  timestamp: number,
  seeds: readonly boolean[]
): PVData {
  // Every number in it a member's seed (a formula's initial value before its
  // first answer): the array is a seed too, no sample.
  const seeded =
    elements.some((e, i) => !Number.isNaN(e) && seeds[i]) &&
    elements.every((e, i) => Number.isNaN(e) || seeds[i]);
  return {
    ...(seeded ? { seeded: true } : {}),
    value: [...elements],
    displayValue: elements.map((e) => (Number.isNaN(e) ? 'nan' : String(e))).join(', '),
    severity: AlarmSeverity.NO_ALARM,
    connected: true,
    timestamp,
    units: '',
    precision: 0,
    lowerLimit: 0,
    upperLimit: 0,
    valueKind: 'waveform',
  };
}

interface ComposedChannel {
  readonly listeners: Set<PVListener>;
  readonly elements: number[];
  data: PVData;
  releases: (() => void)[];
}

export class ElementChannelsPVService implements PVService {
  private readonly parent: PVService;
  private readonly pvName: string;
  private readonly members: readonly ElementChannel[];
  private channel: ComposedChannel | null = null;

  constructor(parent: PVService, pvName: string, members: readonly ElementChannel[]) {
    this.parent = parent;
    this.pvName = pvName;
    this.members = members;
  }

  subscribe(pvName: string, listener: PVListener, options?: SubscribeOptions): () => void {
    if (pvName !== this.pvName) return this.parent.subscribe(pvName, listener, options);
    const channel = this.channel ?? this.open();
    channel.listeners.add(listener);
    listener(channel.data);
    return () => {
      if (!channel.listeners.delete(listener) || channel.listeners.size > 0) return;
      for (const release of channel.releases) release();
      channel.releases = [];
      if (this.channel === channel) this.channel = null;
    };
  }

  put(pvName: string, value: number | string | boolean): void {
    if (pvName !== this.pvName) {
      this.parent.put(pvName, value);
      return;
    }
    console.warn(
      `'${pvName}' is a read-only composed channel; write of ${JSON.stringify(value)} rejected`
    );
  }

  getSnapshot(pvName: string, options?: SubscribeOptions): PVData | undefined {
    if (pvName !== this.pvName) return this.parent.getSnapshot(pvName, options);
    return this.channel?.data;
  }

  /** No-op: the wrapped service's lifecycle is its owner's. */
  connect(): void {}

  /** No-op: the members release with the composed channel's last listener. */
  disconnect(): void {}

  get isConnected(): boolean {
    return this.parent.isConnected;
  }

  private open(): ComposedChannel {
    const channel: ComposedChannel = {
      listeners: new Set(),
      elements: this.members.map(() => Number.NaN),
      data: DISCONNECTED_PV,
      releases: [],
    };
    this.channel = channel;
    let reported = false;
    const seeds = this.members.map(() => false);
    this.members.forEach((member, index) => {
      if (member === null) return;
      const release = this.parent.subscribe(member, (data) => {
        const element = memberElement(data);
        const seed = (data as { seeded?: unknown }).seeded === true;
        const changed = !Object.is(channel.elements[index], element) || seeds[index] !== seed;
        channel.elements[index] = element;
        seeds[index] = seed;
        // The bare placeholder says nothing yet; a lost frame is a report.
        if (!reported && data === DISCONNECTED_PV) return;
        if (reported && !changed) return;
        reported = true;
        channel.data = composedData(channel.elements, data.timestamp || Date.now(), seeds);
        for (const listener of [...channel.listeners]) listener(channel.data);
      });
      channel.releases.push(release);
    });
    return channel;
  }
}
