// The machine channels a node's actions write, held subscribed while the node is
// on the screen. No widget may show them, and the page knows the connection of a
// subscribed channel only: the write gate refuses one it does not know to be
// connected. The hold is that knowledge only: a host that reports what its screen
// shows (its status, its record) leaves such a subscription out (`isChannelHold`).

import { useEffect } from 'react';
import type { MacroValues } from '@slaclab/canopy-screen-ir';
import type { PVListener, PVService } from '@slaclab/canopy-screen-widgets';
import type { RuntimeAction } from '../actions/staged.js';
import { isGateBypass } from '../channels.js';
import { hasMacro, substituteMacros } from '../macros.js';

/** The channels of the `write_pv` and `restore_values` actions, each once, macros substituted. */
function machineTargets(actions: readonly RuntimeAction[], macros: MacroValues): string[] {
  const names = actions
    .flatMap((a) =>
      a.type === 'write_pv' ? [a.pvName] : a.type === 'restore_values' ? [...a.pvs] : []
    )
    .map((name) => substituteMacros(name, macros));
  return [...new Set(names)].filter(
    (name) => name !== '' && !hasMacro(name) && !isGateBypass(name)
  );
}

/** The listeners that only keep a channel subscribed. */
const holds = new WeakSet<PVListener>();

/** A listener that only keeps its channel subscribed: one per hold, as a service may keep a set of them. */
function channelHold(): PVListener {
  const hold: PVListener = () => {};
  holds.add(hold);
  return hold;
}

/** Whether `listener` only keeps its channel subscribed: nothing on the screen shows what it hears. */
export function isChannelHold(listener: PVListener): boolean {
  return holds.has(listener);
}

/** Holds a subscription to each machine channel `actions` write. */
export function useHeldActionChannels(
  service: PVService | null,
  actions: readonly RuntimeAction[],
  macros: MacroValues
): void {
  // The names as one text: the effect runs again only when they change.
  const names = JSON.stringify(machineTargets(actions, macros));
  useEffect(() => {
    if (service === null) return;
    const stops = (JSON.parse(names) as string[]).map((name) =>
      service.subscribe(name, channelHold())
    );
    return () => {
      for (const stop of stops) stop();
    };
  }, [service, names]);
}
