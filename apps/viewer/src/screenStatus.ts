// window.__canopy.screenStatus — whether the active screen is on screen yet.
//
// `pvStatus` (services.ts) says the PV socket is up. It says nothing about the
// screen: a page whose socket is connected may still be fetching its document,
// mounting its widgets, or waiting for the first value of every channel. A
// headless consumer that captures the page (screenshotting) needs the second
// answer, so the viewer publishes it beside the first:
//
//   loading   from navigation until the active screen is drawn, and again
//             whenever the active screen changes or its document is replaced
//   drawn     the active screen's document is loaded, its widget tree is
//             mounted with every embed resolved or failed (ScreenPage's
//             screen-ready signal), every channel it subscribed to has
//             delivered a first value or been reported disconnected, and two
//             animation frames have passed since, so that state is painted
//   failed    the screen could not be loaded or rendered and the page shows
//             an error panel instead (or the page could not start at all)
//
// The active screen is the focused tile's showing tab in the workspace, the
// one screen of the chrome-less embed (`?_canopyChrome=0`), and the page's own
// screen on the /s/ route. Every mounted screen keeps its own status; only
// the active one publishes it.

import type { PVService } from '@slaclab/canopy-client';

/** Whether the active screen is on screen: see the header. */
export type CanopyScreenStatus = 'loading' | 'drawn' | 'failed';

/** Merge-assign `screenStatus` onto window.__canopy, beside the other keys. */
export function publishScreenStatus(screenStatus: CanopyScreenStatus): void {
  if (window.__canopy?.screenStatus === screenStatus) return;
  window.__canopy = { ...window.__canopy, screenStatus };
}

/** A PVService that knows which of its channels have not answered yet. */
export interface ChannelTracker {
  /** `base`, with every subscription watched for its first frame. */
  pv: PVService;
  /** The subscribed channels that have neither a value nor a disconnect yet. */
  pending(): number;
  /** Called whenever a channel stops being pending. Returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
}

/**
 * Wrap `base` so the channels still waiting for their first frame can be
 * counted. A channel has answered once a listener was called for it or the
 * service holds a snapshot of it: a first value, or a disconnected copy. A
 * channel nobody subscribes to any more is not waited for.
 */
export function trackChannels(base: PVService): ChannelTracker {
  const answered = new Set<string>();
  /** Live subscriptions per channel that has not answered. */
  const waiting = new Map<string, number>();
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of [...listeners]) listener();
  };
  const answer = (pvName: string) => {
    if (answered.has(pvName)) return;
    answered.add(pvName);
    if (waiting.delete(pvName)) emit();
  };

  const subscribe: PVService['subscribe'] = (pvName, listener) => {
    if (answered.has(pvName) || base.getSnapshot(pvName) !== undefined) {
      answered.add(pvName);
      return base.subscribe(pvName, listener);
    }
    waiting.set(pvName, (waiting.get(pvName) ?? 0) + 1);
    const unsubscribe = base.subscribe(pvName, (data) => {
      answer(pvName);
      listener(data);
    });
    let subscribed = true;
    return () => {
      unsubscribe();
      if (!subscribed) return;
      subscribed = false;
      const left = (waiting.get(pvName) ?? 0) - 1;
      if (left > 0) waiting.set(pvName, left);
      else if (waiting.delete(pvName)) emit();
    };
  };
  // Everything but subscribe is the base service's own, called on it.
  const pv = new Proxy(base, {
    get(target, property) {
      if (property === 'subscribe') return subscribe;
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

  return {
    pv,
    pending: () => waiting.size,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Frames to let pass after the last channel answered, so its value is painted. */
export const PAINT_FRAMES = 2;

/** One screen's status: kept for every mounted screen, published for the active one. */
export interface ScreenStatusReporter {
  /** A load began, or the document on screen is being replaced. */
  loading(): void;
  /** The page shows an error panel in place of the screen. */
  failed(): void;
  /**
   * The document is mounted and its embeds are settled: the screen is drawn
   * once `channels` has none pending and PAINT_FRAMES frames have passed.
   */
  mounted(channels: Pick<ChannelTracker, 'pending' | 'subscribe'>): void;
  /** Whether this is the active screen. Becoming it publishes the status held. */
  setActive(active: boolean): void;
  /** Drop any wait under way (the screen unmounts). */
  dispose(): void;
}

export function createScreenStatusReporter(
  publish: (status: CanopyScreenStatus) => void = publishScreenStatus,
  nextFrame: (callback: () => void) => () => void = (callback) => {
    const handle = requestAnimationFrame(callback);
    return () => cancelAnimationFrame(handle);
  }
): ScreenStatusReporter {
  let status: CanopyScreenStatus = 'loading';
  let active = false;
  let cancelWait: (() => void) | null = null;

  const stopWaiting = () => {
    cancelWait?.();
    cancelWait = null;
  };
  const set = (next: CanopyScreenStatus) => {
    stopWaiting();
    status = next;
    if (active) publish(status);
  };

  return {
    loading: () => set('loading'),
    failed: () => set('failed'),
    mounted(channels) {
      stopWaiting();
      let cancelFrame: (() => void) | null = null;
      let frames = 0;
      const paint = () => {
        frames += 1;
        if (frames < PAINT_FRAMES) cancelFrame = nextFrame(paint);
        else set('drawn');
      };
      const check = () => {
        if (cancelFrame !== null || channels.pending() > 0) return;
        cancelFrame = nextFrame(paint);
      };
      const unsubscribe = channels.subscribe(check);
      cancelWait = () => {
        unsubscribe();
        cancelFrame?.();
      };
      check();
    },
    setActive(next) {
      active = next;
      if (active) publish(status);
    },
    dispose: stopWaiting,
  };
}
