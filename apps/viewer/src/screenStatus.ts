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

import type { PVData, PVService, SubscribeOptions, ValueKind } from '@slaclab/canopy-client';
import { isChannelHold } from '@slaclab/canopy-screen-runtime';

/** Whether the active screen is on screen: see the header. */
export type CanopyScreenStatus = 'loading' | 'drawn' | 'failed';

/** Merge-assign `screenStatus` onto window.__canopy, beside the other keys. */
export function publishScreenStatus(screenStatus: CanopyScreenStatus): void {
  if (window.__canopy?.screenStatus === screenStatus) return;
  window.__canopy = { ...window.__canopy, screenStatus };
}

/**
 * What a channel held when the screen was opened: the first value it delivered
 * while connected. A waveform or image channel keeps only its shape (the length
 * of each dimension); every other channel keeps its value. `valueKind` is the
 * kind that value was reported with, absent when the source named none.
 */
export type ChannelBaseline =
  | { readonly value: PVData['value']; readonly valueKind?: ValueKind }
  | { readonly shape: readonly number[]; readonly valueKind?: ValueKind };

/** A PVService that knows which of its channels have not answered yet. */
export interface ChannelTracker {
  /** `base`, with every subscription watched for its first frame. */
  pv: PVService;
  /** When the screen was opened (the tracker was made), ISO 8601 UTC. */
  readonly openedAt: string;
  /**
   * The channel's data now, in the form the screen reads it: as numbers when
   * only widgets that ask for a CHAR array's bytes (a table, a camera, a plot)
   * hold it, else in the default form. Undefined while it has not answered.
   */
  snapshot(pvName: string): PVData | undefined;
  /**
   * The channel's baseline in the form of `snapshot`, or undefined while it
   * has delivered no value while connected. Once taken it never changes for the
   * life of this tracker: the operator's reload subscribes again through the
   * same tracker and keeps it, while a reload of the screen's own and another
   * screen each get a new tracker.
   */
  baseline(pvName: string): ChannelBaseline | undefined;
  /** The subscribed channels that have neither a value nor a disconnect yet. */
  pending(): number;
  /** Called whenever a channel stops being pending. Returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
}

/**
 * How often each channel is subscribed on a page, over all its screens: by what
 * a screen shows (`shown`), and only to know whether it is connected (`held`).
 */
export interface ChannelUse {
  readonly shown: Map<string, number>;
  readonly held: Map<string, number>;
}

const pageUse = new WeakMap<object, ChannelUse>();

/** The one ChannelUse of the page that `page` (its services) stands for. */
export function channelUseOf(page: object): ChannelUse {
  let use = pageUse.get(page);
  if (use === undefined) {
    use = { shown: new Map(), held: new Map() };
    pageUse.set(page, use);
  }
  return use;
}

/** Counts one more use of `pvName`; the returned function takes it back, once. */
function counted(uses: Map<string, number>, pvName: string): () => void {
  uses.set(pvName, (uses.get(pvName) ?? 0) + 1);
  let counts = true;
  return () => {
    if (!counts) return;
    counts = false;
    const left = (uses.get(pvName) ?? 0) - 1;
    if (left > 0) uses.set(pvName, left);
    else uses.delete(pvName);
  };
}

/** The length of each dimension of an array value; [] for anything else. */
function shapeOf(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.length > 0 ? [value.length, ...shapeOf(value[0])] : [0];
}

const NUMBERS: SubscribeOptions = { charArrays: 'numbers' };

/** One form of the channels' data: the live subscriptions and the baselines by channel. */
interface ChannelForm {
  readonly options: SubscribeOptions | undefined;
  readonly held: Map<string, number>;
  readonly baselines: Map<string, ChannelBaseline>;
}

function channelForm(options?: SubscribeOptions): ChannelForm {
  return { options, held: new Map(), baselines: new Map() };
}

function baselineOf(data: PVData): ChannelBaseline {
  const kind = data.valueKind === undefined ? {} : { valueKind: data.valueKind };
  const shaped =
    data.valueKind === 'waveform' || data.valueKind === 'image' || Array.isArray(data.value);
  return shaped ? { shape: shapeOf(data.value), ...kind } : { value: data.value, ...kind };
}

/**
 * Wrap `base` so the channels still waiting for their first frame can be
 * counted. A channel has answered once a listener was called for it or the
 * service holds a snapshot of it: a first value, or a disconnected copy. A
 * channel nobody subscribes to any more is not waited for.
 *
 * The tracker also keeps each channel's baseline, the first value it delivers
 * while connected from now on, on both paths below: a channel another screen
 * already holds gives its current snapshot when that is connected.
 *
 * A subscription that only keeps a channel's connection known (the channels a
 * node's actions write, `isChannelHold`) is none of the screen's: it is not
 * waited for, it takes no baseline, and a channel nothing else on the page
 * (`use`) subscribes has no snapshot here, as if it were not subscribed.
 */
export function trackChannels(
  base: PVService,
  now: () => Date = () => new Date(),
  use: ChannelUse = { shown: new Map(), held: new Map() }
): ChannelTracker {
  const openedAt = now().toISOString();
  const plain = channelForm();
  const numbers = channelForm(NUMBERS);
  const formOf = (options: SubscribeOptions | undefined) =>
    options?.charArrays === 'numbers' ? numbers : plain;
  /** The form the screen reads the channel in: see `ChannelTracker.snapshot`. */
  const readForm = (pvName: string) =>
    numbers.held.has(pvName) && !plain.held.has(pvName) ? numbers : plain;
  const keep = ({ baselines }: ChannelForm, pvName: string, data: PVData | undefined) => {
    if (data?.connected === true && !baselines.has(pvName)) {
      baselines.set(pvName, baselineOf(data));
    }
  };
  /** `unsubscribe`, which also gives up the hold on `form` (once). */
  const releasing = (form: ChannelForm, pvName: string, unsubscribe: () => void) => {
    const giveUp = [counted(form.held, pvName), counted(use.shown, pvName)];
    return () => {
      unsubscribe();
      for (const end of giveUp) end();
    };
  };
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

  // `options` (`charArrays: 'numbers'` for a table, a camera or a plot) reach
  // the base service on every call: dropping them would hand a CHAR array's
  // text form to a widget that asked for its bytes. Each form is held, and has
  // its baseline, on its own.
  const subscribe: PVService['subscribe'] = (pvName, listener, options) => {
    if (isChannelHold(listener)) {
      const end = counted(use.held, pvName);
      const stop = base.subscribe(pvName, listener, options);
      return () => {
        stop();
        end();
      };
    }
    const form = formOf(options);
    const heard: typeof listener = (data) => {
      keep(form, pvName, data);
      answer(pvName);
      listener(data);
    };
    const snapshot = base.getSnapshot(pvName, options);
    if (answered.has(pvName) || snapshot !== undefined) {
      answered.add(pvName);
      keep(form, pvName, snapshot);
      return releasing(form, pvName, base.subscribe(pvName, heard, options));
    }
    waiting.set(pvName, (waiting.get(pvName) ?? 0) + 1);
    const unsubscribe = releasing(form, pvName, base.subscribe(pvName, heard, options));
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
    openedAt,
    snapshot: (pvName) =>
      use.held.has(pvName) && !use.shown.has(pvName)
        ? undefined
        : base.getSnapshot(pvName, readForm(pvName).options),
    baseline: (pvName) => readForm(pvName).baselines.get(pvName),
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
