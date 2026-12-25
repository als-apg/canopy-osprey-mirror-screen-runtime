// screenStatus: the channel tracker counts the channels that have not answered,
// and a screen's reporter publishes loading / drawn / failed for the active
// screen only, drawn once no channel is pending and two frames have passed.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import {
  createScreenStatusReporter,
  PAINT_FRAMES,
  publishScreenStatus,
  trackChannels,
} from './screenStatus.js';
import type { CanopyScreenStatus } from './screenStatus.js';

const VALUE: PVData = { ...DISCONNECTED_PV, value: 1, displayValue: '1', connected: true };

/** A PVService that answers only when the test says so. */
function silentService() {
  const listeners = new Map<string, Set<PVListener>>();
  const snapshots = new Map<string, PVData>();
  const service: PVService = {
    subscribe(pvName, listener) {
      const set = listeners.get(pvName) ?? new Set();
      listeners.set(pvName, set);
      set.add(listener);
      const snapshot = snapshots.get(pvName);
      if (snapshot) listener(snapshot);
      return () => set.delete(listener);
    },
    put: () => {},
    getSnapshot: (pvName) => snapshots.get(pvName),
    connect: () => {},
    disconnect: () => {},
    isConnected: true,
  };
  return {
    service,
    deliver(pvName: string, data: PVData = VALUE) {
      snapshots.set(pvName, data);
      for (const listener of [...(listeners.get(pvName) ?? [])]) listener(data);
    },
  };
}

/** Animation frames run by hand. */
function frames() {
  let queue: Array<() => void> = [];
  return {
    next(callback: () => void) {
      queue.push(callback);
      return () => {
        queue = queue.filter((queued) => queued !== callback);
      };
    },
    run() {
      const due = queue;
      queue = [];
      for (const callback of due) callback();
    },
  };
}

beforeEach(() => {
  delete window.__canopy;
});
afterEach(() => {
  delete window.__canopy;
});

describe('publishScreenStatus', () => {
  it('merge-assigns screenStatus onto window.__canopy, beside the other keys', () => {
    window.__canopy = { pvStatus: 'connected' };
    publishScreenStatus('loading');
    expect(window.__canopy).toEqual({ pvStatus: 'connected', screenStatus: 'loading' });
    publishScreenStatus('drawn');
    expect(window.__canopy).toEqual({ pvStatus: 'connected', screenStatus: 'drawn' });
  });
});

describe('trackChannels', () => {
  it('counts a channel as pending until its first value', () => {
    const { service, deliver } = silentService();
    const channels = trackChannels(service);
    const seen = vi.fn();
    channels.pv.subscribe('A', seen);
    channels.pv.subscribe('B', () => {});
    expect(channels.pending()).toBe(2);
    deliver('A');
    expect(seen).toHaveBeenCalledWith(VALUE);
    expect(channels.pending()).toBe(1);
    deliver('B');
    expect(channels.pending()).toBe(0);
  });

  it('takes a disconnect report as an answer', () => {
    const { service, deliver } = silentService();
    const channels = trackChannels(service);
    channels.pv.subscribe('A', () => {});
    deliver('A', DISCONNECTED_PV);
    expect(channels.pending()).toBe(0);
  });

  it('never waits for a channel the service already holds a snapshot of', () => {
    const { service, deliver } = silentService();
    deliver('A');
    const channels = trackChannels(service);
    channels.pv.subscribe('A', () => {});
    expect(channels.pending()).toBe(0);
  });

  it('stops waiting for a channel nobody subscribes to any more', () => {
    const { service } = silentService();
    const channels = trackChannels(service);
    const first = channels.pv.subscribe('A', () => {});
    const second = channels.pv.subscribe('A', () => {});
    expect(channels.pending()).toBe(1);
    first();
    first();
    expect(channels.pending()).toBe(1);
    second();
    expect(channels.pending()).toBe(0);
  });

  it('tells its listeners when a channel stops being pending', () => {
    const { service, deliver } = silentService();
    const channels = trackChannels(service);
    const changed = vi.fn();
    const stop = channels.subscribe(changed);
    channels.pv.subscribe('A', () => {});
    const drop = channels.pv.subscribe('B', () => {});
    deliver('A');
    expect(changed).toHaveBeenCalledTimes(1);
    deliver('A');
    expect(changed).toHaveBeenCalledTimes(1);
    drop();
    expect(changed).toHaveBeenCalledTimes(2);
    stop();
    channels.pv.subscribe('C', () => {});
    deliver('C');
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('passes the rest of the service through', () => {
    const { service, deliver } = silentService();
    const put = vi.spyOn(service, 'put');
    const channels = trackChannels(service);
    channels.pv.put('A', 2);
    expect(put).toHaveBeenCalledWith('A', 2);
    deliver('A');
    expect(channels.pv.getSnapshot('A')).toBe(VALUE);
    expect(channels.pv.isConnected).toBe(true);
    // No checked writes and no heartbeat where the service has none.
    expect(channels.pv.submit).toBeUndefined();
    expect(channels.pv.heartbeat).toBeUndefined();
  });

  it('forwards subscribe options to the base on subscribe and getSnapshot', () => {
    const { service, deliver } = silentService();
    const subscribe = vi.spyOn(service, 'subscribe');
    const getSnapshot = vi.spyOn(service, 'getSnapshot');
    const numbers = { charArrays: 'numbers' } as const;
    const channels = trackChannels(service);

    // Not yet answered: the waiting path.
    channels.pv.subscribe('A', () => {}, numbers);
    expect(getSnapshot).toHaveBeenLastCalledWith('A', numbers);
    expect(subscribe).toHaveBeenLastCalledWith('A', expect.any(Function), numbers);

    // Answered: the pass-through path.
    deliver('A');
    channels.pv.subscribe('A', () => {}, numbers);
    expect(subscribe).toHaveBeenLastCalledWith('A', expect.any(Function), numbers);

    // getSnapshot is the base's own and keeps its options.
    channels.pv.getSnapshot('A', numbers);
    expect(getSnapshot).toHaveBeenLastCalledWith('A', numbers);
  });
});

describe('trackChannels baseline', () => {
  const at = (iso: string) => () => new Date(iso);
  const value = (v: number): PVData => ({ ...VALUE, value: v, displayValue: String(v) });

  it('stamps the time the screen was opened, in ISO 8601 UTC', () => {
    const { service } = silentService();
    const channels = trackChannels(service, at('2026-12-21T10:00:00.000Z'));
    expect(channels.openedAt).toBe('2026-12-21T10:00:00.000Z');
  });

  it('does not take a disconnected first frame as the baseline', () => {
    const { service, deliver } = silentService();
    const channels = trackChannels(service);
    channels.pv.subscribe('A', () => {});
    deliver('A', DISCONNECTED_PV);
    expect(channels.baseline('A')).toBeUndefined();
    deliver('A', value(5));
    expect(channels.baseline('A')).toEqual({ value: 5 });
  });

  it('keeps the first connected value while later values arrive', () => {
    const { service, deliver } = silentService();
    const channels = trackChannels(service);
    channels.pv.subscribe('A', () => {});
    deliver('A', { ...value(1), valueKind: 'scalar' });
    deliver('A', value(2));
    deliver('A', DISCONNECTED_PV);
    deliver('A', value(3));
    expect(channels.baseline('A')).toEqual({ value: 1, valueKind: 'scalar' });
  });

  it('has no baseline for a channel that never answers', () => {
    const { service } = silentService();
    const channels = trackChannels(service);
    channels.pv.subscribe('A', () => {});
    expect(channels.baseline('A')).toBeUndefined();
    expect(channels.baseline('never-subscribed')).toBeUndefined();
  });

  it('takes the value of a channel another screen already holds', () => {
    const { service, deliver } = silentService();
    deliver('A', value(7));
    const channels = trackChannels(service);
    channels.pv.subscribe('A', () => {});
    deliver('A', value(8));
    expect(channels.baseline('A')).toEqual({ value: 7 });
  });

  it('waits for the first connected value of a held channel that is disconnected', () => {
    const { service, deliver } = silentService();
    deliver('A', DISCONNECTED_PV);
    const channels = trackChannels(service);
    channels.pv.subscribe('A', () => {});
    expect(channels.baseline('A')).toBeUndefined();
    deliver('A', value(4));
    expect(channels.baseline('A')).toEqual({ value: 4 });
  });

  it('takes a held channel from its snapshot even when the service does not replay it', () => {
    const { service, deliver } = silentService();
    deliver('A', value(9));
    const quiet: PVService = { ...service, subscribe: () => () => {} };
    const channels = trackChannels(quiet);
    channels.pv.subscribe('A', () => {});
    expect(channels.baseline('A')).toEqual({ value: 9 });
  });

  it('keeps each form of a channel apart, and reads a channel held only as numbers as numbers', () => {
    const NUMBERS = { charArrays: 'numbers' } as const;
    const text: PVData = { ...VALUE, value: 'ab', valueKind: 'string' };
    const bytes: PVData = { ...VALUE, value: [97, 98], valueKind: 'waveform' };
    const heard: PVListener[] = [];
    const service: PVService = {
      ...silentService().service,
      getSnapshot: (_name, options) => (options?.charArrays === 'numbers' ? bytes : text),
      subscribe: (_name, listener) => {
        heard.push(listener);
        return () => {};
      },
    };
    const channels = trackChannels(service);
    const table = channels.pv.subscribe('A', () => {}, NUMBERS);
    expect(channels.snapshot('A')).toBe(bytes);
    expect(channels.baseline('A')).toEqual({ shape: [2], valueKind: 'waveform' });

    // A label on the same channel: the default form is the one read.
    const label = channels.pv.subscribe('A', () => {});
    expect(channels.snapshot('A')).toBe(text);
    expect(channels.baseline('A')).toEqual({ value: 'ab', valueKind: 'string' });

    // The label gone (twice given up, once counted), the numbers form again.
    label();
    label();
    expect(channels.snapshot('A')).toBe(bytes);
    table();
    expect(channels.snapshot('A')).toBe(text);
  });

  it('holds the shape only for waveform and image channels', () => {
    const { service, deliver } = silentService();
    const channels = trackChannels(service);
    for (const name of ['W', 'I', 'U', 'S', 'E']) channels.pv.subscribe(name, () => {});
    deliver('W', { ...VALUE, value: [1, 2, 3], valueKind: 'waveform' });
    deliver('I', { ...VALUE, value: [1, 2, 3, 4, 5, 6], valueKind: 'image' });
    deliver('U', { ...VALUE, value: ['a', 'b'] });
    deliver('S', { ...VALUE, value: 'text', valueKind: 'string' });
    deliver('E', { ...VALUE, value: 2, valueKind: 'enum' });
    expect(channels.baseline('W')).toEqual({ shape: [3], valueKind: 'waveform' });
    expect(channels.baseline('I')).toEqual({ shape: [6], valueKind: 'image' });
    expect(channels.baseline('U')).toEqual({ shape: [2] });
    expect(channels.baseline('S')).toEqual({ value: 'text', valueKind: 'string' });
    expect(channels.baseline('E')).toEqual({ value: 2, valueKind: 'enum' });
  });

  it('keeps the baseline across an operator reload: the same screen subscribes again', () => {
    const { service, deliver } = silentService();
    const channels = trackChannels(service, at('2026-12-21T10:00:00.000Z'));
    const drop = channels.pv.subscribe('A', () => {});
    deliver('A', value(1));
    drop();
    deliver('A', value(2));
    channels.pv.subscribe('A', () => {});
    deliver('A', value(3));
    expect(channels.baseline('A')).toEqual({ value: 1 });
    expect(channels.openedAt).toBe('2026-12-21T10:00:00.000Z');
  });

  it('starts a new baseline when another screen is opened', () => {
    const { service, deliver } = silentService();
    const first = trackChannels(service, at('2026-12-21T10:00:00.000Z'));
    first.pv.subscribe('A', () => {});
    deliver('A', value(1));
    deliver('A', value(2));
    const second = trackChannels(service, at('2026-12-21T11:00:00.000Z'));
    second.pv.subscribe('A', () => {});
    deliver('A', value(3));
    expect(first.baseline('A')).toEqual({ value: 1 });
    expect(second.baseline('A')).toEqual({ value: 2 });
    expect(second.openedAt).toBe('2026-12-21T11:00:00.000Z');
  });
});

describe('createScreenStatusReporter', () => {
  function reporter() {
    const published: CanopyScreenStatus[] = [];
    const clock = frames();
    const status = createScreenStatusReporter((next) => published.push(next), clock.next);
    return { published, clock, status };
  }
  const NONE_PENDING = { pending: () => 0, subscribe: () => () => {} };

  it('publishes loading when it becomes the active screen', () => {
    const { published, status } = reporter();
    expect(published).toEqual([]);
    status.setActive(true);
    expect(published).toEqual(['loading']);
  });

  it('is drawn two frames after a mounted screen has no channel pending', () => {
    const { published, clock, status } = reporter();
    status.setActive(true);
    status.mounted(NONE_PENDING);
    for (let frame = 1; frame < PAINT_FRAMES; frame += 1) {
      clock.run();
      expect(published).toEqual(['loading']);
    }
    clock.run();
    expect(published).toEqual(['loading', 'drawn']);
  });

  it('waits for every channel to answer before the frames', () => {
    const { service, deliver } = silentService();
    const channels = trackChannels(service);
    channels.pv.subscribe('A', () => {});
    channels.pv.subscribe('B', () => {});
    const { published, clock, status } = reporter();
    status.setActive(true);
    status.mounted(channels);
    clock.run();
    clock.run();
    expect(published).toEqual(['loading']);
    deliver('A');
    clock.run();
    clock.run();
    expect(published).toEqual(['loading']);
    deliver('B', DISCONNECTED_PV);
    clock.run();
    clock.run();
    expect(published).toEqual(['loading', 'drawn']);
  });

  it('goes back to loading when the screen changes, and drops the wait under way', () => {
    const { published, clock, status } = reporter();
    status.setActive(true);
    status.mounted(NONE_PENDING);
    clock.run();
    status.loading();
    clock.run();
    clock.run();
    expect(published).toEqual(['loading', 'loading']);
    status.mounted(NONE_PENDING);
    clock.run();
    clock.run();
    status.loading();
    expect(published).toEqual(['loading', 'loading', 'drawn', 'loading']);
  });

  it('publishes failed, and a later load starts over', () => {
    const { published, status } = reporter();
    status.setActive(true);
    status.failed();
    status.loading();
    expect(published).toEqual(['loading', 'failed', 'loading']);
  });

  it('publishes nothing while it is not the active screen, then the status it holds', () => {
    const { published, clock, status } = reporter();
    status.mounted(NONE_PENDING);
    clock.run();
    clock.run();
    expect(published).toEqual([]);
    status.setActive(true);
    expect(published).toEqual(['drawn']);
    status.setActive(false);
    status.loading();
    expect(published).toEqual(['drawn']);
  });

  it('drops the wait when disposed', () => {
    const { published, clock, status } = reporter();
    status.setActive(true);
    status.mounted(NONE_PENDING);
    status.dispose();
    clock.run();
    clock.run();
    expect(published).toEqual(['loading']);
  });
});
