// A channel handed from a widget that leaves to one that arrives in the same
// React commit (a tab's page switched for another, both reading one channel):
// React runs the commit's cleanups before its new effects, so the leaving
// reader releases before the arriving one subscribes. If that release reached
// the channel service at once it would be the channel's last hold: the service
// would drop the channel and forget its value, and every reader would see it
// lost until the server answered the new subscribe (a lost cue blinks, a
// formula input reported lost ends its seed, a plot's count cap lifts). In
// caQtDM every tab page lives at once and a channel stays connected across a
// tab switch. So the last hold a screen scope has on a channel is released at
// the end of the task (a microtask), and a subscribe within it keeps the
// channel held throughout.

import { describe, expect, it, vi } from 'vitest';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService, SubscribeOptions } from '@slaclab/canopy-client';
import { ScreenPVService } from './screenPV.js';

const NUMBERS = { charArrays: 'numbers' } as const;

/**
 * A channel service that holds channels as the Hare client does: one hold per
 * channel while a listener of either form is held; the last release drops the
 * channel (`drops`) and forgets its value; a new hold re-adds it (`adds`) and
 * hears nothing until the server answers (`answer`).
 */
class HoldingParent {
  readonly listeners = new Map<string, Set<PVListener>>();
  readonly snapshots = new Map<string, PVData>();
  readonly adds: string[] = [];
  readonly drops: string[] = [];

  private key(pvName: string, options?: SubscribeOptions): string {
    return `${pvName}|${options?.charArrays ?? 'default'}`;
  }

  held(pvName: string): boolean {
    return this.listeners.has(this.key(pvName)) || this.listeners.has(this.key(pvName, NUMBERS));
  }

  subscribe(pvName: string, listener: PVListener, options?: SubscribeOptions): () => void {
    if (!this.held(pvName)) this.adds.push(pvName);
    const key = this.key(pvName, options);
    let set = this.listeners.get(key);
    if (!set) {
      set = new Set();
      this.listeners.set(key, set);
    }
    set.add(listener);
    const snapshot = this.snapshots.get(key) ?? this.snapshots.get(this.key(pvName));
    if (snapshot) listener(snapshot);
    return () => {
      set.delete(listener);
      if (set.size > 0) return;
      this.listeners.delete(key);
      if (this.held(pvName)) return;
      this.drops.push(pvName);
      this.snapshots.delete(this.key(pvName));
      this.snapshots.delete(this.key(pvName, NUMBERS));
    };
  }

  /** A frame: `value` in the default form, `numbers` in the numbers form. */
  answer(pvName: string, value: number, numbers = value): void {
    if (!this.held(pvName)) return;
    const data = (v: number): PVData => ({
      ...DISCONNECTED_PV,
      connected: true,
      value: v,
      severity: 0,
      timestamp: 1,
    });
    for (const [options, v] of [
      [undefined, value],
      [NUMBERS, numbers],
    ] as const) {
      const key = this.key(pvName, options);
      this.snapshots.set(key, data(v));
      for (const l of this.listeners.get(key) ?? []) l(data(v));
    }
  }

  getSnapshot(pvName: string, options?: SubscribeOptions): PVData | undefined {
    return this.snapshots.get(this.key(pvName, options));
  }

  put(): void {}
  connect(): void {}
  disconnect(): void {}
  get isConnected(): boolean {
    return true;
  }
}

/** The end of the task's microtasks. */
const endOfTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function setup() {
  const parent = new HoldingParent();
  const service = new ScreenPVService(parent as unknown as PVService, [], {}, null);
  return { parent, service };
}

/** Every value a listener was handed. */
const seen = (listener: ReturnType<typeof vi.fn>): PVData[] =>
  listener.mock.calls.map((call) => call[0] as PVData);

describe('ScreenPVService: a channel handed over within one commit', () => {
  it('tab switch: no reader ever reads it lost, and the channel is never dropped and re-added', async () => {
    const { parent, service } = setup();
    const leaving = vi.fn();
    const stopLeaving = service.subscribe('CAM:FPICTURE', leaving, NUMBERS);
    parent.answer('CAM:FPICTURE', 7);
    expect(parent.adds).toEqual(['CAM:FPICTURE']);

    // One commit: the leaving page's cleanup, then the arriving page's effects.
    stopLeaving();
    const link = vi.fn();
    const bytes = vi.fn();
    service.subscribe('CAM:FPICTURE', link);
    service.subscribe('CAM:FPICTURE', bytes, NUMBERS);
    expect(service.getSnapshot('CAM:FPICTURE')).toMatchObject({ connected: true, value: 7 });
    expect(service.getSnapshot('CAM:FPICTURE', NUMBERS)).toMatchObject({ connected: true });
    await endOfTask();
    parent.answer('CAM:FPICTURE', 8);

    expect(parent.drops).toEqual([]);
    expect(parent.adds).toEqual(['CAM:FPICTURE']);
    for (const listener of [leaving, link, bytes]) {
      expect(seen(listener).every((d) => d.connected)).toBe(true);
    }
    expect(seen(link).map((d) => d.value)).toEqual([7, 8]);
    expect(seen(bytes).map((d) => d.value)).toEqual([7, 8]);
    // The leaving reader's hold ended with the task: it hears no later frame.
    expect(seen(leaving).map((d) => d.value)).toEqual([7]);
  });

  it('a channel no one takes over is released at the end of the task, not after a delay', async () => {
    const { parent, service } = setup();
    const stop = service.subscribe('CAM:WIDTH', vi.fn());
    parent.answer('CAM:WIDTH', 200);
    stop();
    await Promise.resolve();
    expect(parent.held('CAM:WIDTH')).toBe(false);
    expect(parent.drops).toEqual(['CAM:WIDTH']);
  });

  it('a release that is not the scope’s last hold on the channel reaches the parent at once', () => {
    const { parent, service } = setup();
    const stays = vi.fn();
    service.subscribe('CAM:WIDTH', stays);
    const leaves = vi.fn();
    const stop = service.subscribe('CAM:WIDTH', leaves);
    stop();
    expect(parent.listeners.get('CAM:WIDTH|default')?.has(leaves)).toBe(false);
    expect(parent.listeners.get('CAM:WIDTH|default')?.has(stays)).toBe(true);
  });

  it('released twice: the second call does nothing', async () => {
    const { parent, service } = setup();
    const stop = service.subscribe('CAM:WIDTH', vi.fn());
    stop();
    stop();
    service.subscribe('CAM:WIDTH', vi.fn());
    await endOfTask();
    expect(parent.held('CAM:WIDTH')).toBe(true);
  });

  it('across scopes: an embedded screen hands the channel to its parent screen within the commit', async () => {
    const { parent, service } = setup();
    const inner = new ScreenPVService(service, [], {}, null);
    const stop = inner.subscribe('CAM:FPICTURE', vi.fn(), NUMBERS);
    parent.answer('CAM:FPICTURE', 3);
    stop();
    const arriving = vi.fn();
    service.subscribe('CAM:FPICTURE', arriving, NUMBERS);
    await endOfTask();
    expect(parent.drops).toEqual([]);
    expect(seen(arriving).every((d) => d.connected)).toBe(true);
    expect(seen(arriving)).toHaveLength(1);
  });

  it('dispose within the hand-over window releases the held channel at once', () => {
    const { parent, service } = setup();
    service.start();
    const stop = service.subscribe('CAM:WIDTH', vi.fn());
    parent.answer('CAM:WIDTH', 200);
    stop();
    expect(parent.held('CAM:WIDTH')).toBe(true);
    service.dispose();
    expect(parent.held('CAM:WIDTH')).toBe(false);
    expect(parent.listeners.size).toBe(0);
  });

  it('after dispose a release reaches the parent at once; after start it is held again', async () => {
    const { parent, service } = setup();
    service.start();
    const stop = service.subscribe('CAM:WIDTH', vi.fn());
    service.dispose();
    // The scope's own readers let go after it (a deleted tree's cleanups run parent first).
    stop();
    expect(parent.listeners.size).toBe(0);
    service.start();
    const again = service.subscribe('CAM:WIDTH', vi.fn());
    again();
    expect(parent.held('CAM:WIDTH')).toBe(true);
    await Promise.resolve();
    expect(parent.held('CAM:WIDTH')).toBe(false);
  });
});
