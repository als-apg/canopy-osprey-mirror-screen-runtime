// The link state of a set of PV channels: are the values a widget shows
// current, or is some channel down?
//
// `usePV` starts every channel disconnected, so it cannot tell "no data yet"
// from "dead". This hook reads the per-instance service directly instead:
// `getSnapshot` (undefined = nothing delivered yet) and `subscribe` (every
// later delivery). States:
//   - `pending`: some channel has delivered nothing yet; no cue is drawn.
//   - `connected`: every channel's latest snapshot is connected.
//   - `partial`: some, not all, channels are connected.
//   - `disconnected`: no channel is connected.
// `loc://` locals are skipped (they never reach a machine); `formula://` formula
// channels are included: a Formula Engine formula whose input is in an outage fails at
// once, so it is as machine-bound as a gateway PV.

import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { PVServiceContext } from '@slaclab/canopy-react';
import { isLocalChannel } from '../channels.js';
import { isFormulaRef } from '../formulaRef.js';
import type { PVData } from '@slaclab/canopy-screen-widgets';

export type PVLinkState = 'pending' | 'connected' | 'partial' | 'disconnected';

/** The channels a link state covers: trimmed, blanks and `loc://` dropped, unique, in order. */
export function linkChannels(names: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    if (name === '' || isLocalChannel(name) || out.includes(name)) continue;
    out.push(name);
  }
  return out;
}

/**
 * The link state of channels whose latest snapshots are `snapshots`
 * (`undefined` = nothing delivered yet). Null for no channel at all.
 */
export function linkStateOf(snapshots: readonly (PVData | undefined)[]): PVLinkState | null {
  if (snapshots.length === 0) return null;
  let connected = 0;
  for (const snapshot of snapshots) {
    if (snapshot === undefined) return 'pending';
    if (snapshot.connected) connected += 1;
  }
  if (connected === snapshots.length) return 'connected';
  return connected === 0 ? 'disconnected' : 'partial';
}
/**
 * Why the plain channels among `snapshots` are down, when their service says:
 * the `error` of each disconnected non-`formula://` snapshot (a channel the
 * server refused), unique, joined with `; `. Undefined when none gives one:
 * a channel with nothing delivered yet, one lost without a reason, and one
 * connected with a per-update error give none. Formula channels are left
 * out: their problems come through the formula report.
 */
function linkReasonOf(
  channels: readonly string[],
  snapshots: readonly (PVData | undefined)[]
): string | undefined {
  const reasons: string[] = [];
  snapshots.forEach((snapshot, i) => {
    if (snapshot === undefined || snapshot.connected || isFormulaRef(channels[i])) return;
    const reason = snapshot.error;
    if (typeof reason === 'string' && reason !== '' && !reasons.includes(reason)) {
      reasons.push(reason);
    }
  });
  return reasons.length > 0 ? reasons.join('; ') : undefined;
}

/** The link state of a set of channels, and why its plain channels are down (see `linkReasonOf`). */
interface PVLink {
  readonly state: PVLinkState | null;
  readonly reason: string | undefined;
}

const NO_LINK: PVLink = { state: null, reason: undefined };

function linkOf(channels: readonly string[], snapshots: readonly (PVData | undefined)[]): PVLink {
  const state = linkStateOf(snapshots);
  return state === null ? NO_LINK : { state, reason: linkReasonOf(channels, snapshots) };
}

/**
 * The link state of `names` (see the module comment) on the ambient
 * PVService; null when no machine channel is left after dropping `loc://`
 * names. Without a PVService in context the channels can never connect, so
 * the state is `disconnected`. The state is set only when it changes.
 */
export function usePVLinkState(names: readonly string[]): PVLinkState | null {
  return usePVLink(names).state;
}

/**
 * `usePVLinkState` with the reason the server gave for a down plain channel
 * (see `linkReasonOf`), from the same subscriptions. A new value is set only
 * when the state or the reason changes.
 */
export function usePVLink(names: readonly string[]): PVLink {
  const service = useContext(PVServiceContext);
  // Keyed on the joined names, so a fresh array with the same names keeps
  // the subscriptions.
  const key = linkChannels(names).join('\n');
  const channels = useMemo(() => (key === '' ? [] : key.split('\n')), [key]);

  const initial = (): PVLink => {
    if (channels.length === 0) return NO_LINK;
    if (!service) return { state: 'disconnected', reason: undefined };
    return linkOf(
      channels,
      channels.map((name) => service.getSnapshot(name))
    );
  };
  const [link, setLink] = useState<PVLink>(initial);
  // The last value set, so a delivery that leaves it unchanged schedules no
  // render at all (a same-value setState can still re-render once).
  const current = useRef(link);

  useEffect(() => {
    const set = (next: PVLink) => {
      const before = current.current;
      if (before.state === next.state && before.reason === next.reason) return;
      current.current = next;
      setLink(next);
    };
    if (channels.length === 0) {
      set(NO_LINK);
      return;
    }
    if (!service) {
      set({ state: 'disconnected', reason: undefined });
      return;
    }
    const latest = new Map<string, PVData | undefined>(
      channels.map((name) => [name, service.getSnapshot(name)])
    );
    let subscribed = false;
    const recompute = () =>
      set(
        linkOf(
          channels,
          channels.map((name) => latest.get(name))
        )
      );
    const unsubscribes = channels.map((name) =>
      service.subscribe(name, (data) => {
        latest.set(name, data);
        if (subscribed) recompute();
      })
    );
    subscribed = true;
    recompute();
    return () => {
      for (const unsubscribe of unsubscribes) unsubscribe();
    };
  }, [service, channels]);

  return link;
}
