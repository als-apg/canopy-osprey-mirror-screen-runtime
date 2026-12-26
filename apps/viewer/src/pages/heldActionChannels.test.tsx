// The channels a node's actions write are subscribed so that the write gate knows
// their connection. Nothing else of the page may tell: the screen is drawn
// without waiting for them, and its record reads them as before, not subscribed.
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { ScreenRenderer } from '@slaclab/canopy-screen-runtime';
import type { ScreenJSON } from '@slaclab/canopy-screen-ir';
import { createScreenStatusReporter, trackChannels } from '../screenStatus.js';

const VALUE: PVData = { ...DISCONNECTED_PV, value: 1, displayValue: '1', connected: true };

function server() {
  const listeners = new Map<string, Set<PVListener>>();
  const snapshots = new Map<string, PVData>();
  const service: PVService = {
    subscribe(pv, listener) {
      if (!listeners.has(pv)) listeners.set(pv, new Set());
      listeners.get(pv)!.add(listener);
      const now = snapshots.get(pv);
      if (now) listener(now);
      return () => {
        listeners.get(pv)?.delete(listener);
        if (listeners.get(pv)?.size === 0) listeners.delete(pv);
      };
    },
    put: () => {},
    getSnapshot: (pv) => snapshots.get(pv),
    connect: () => {},
    disconnect: () => {},
    isConnected: true,
  };
  return {
    service,
    held: () => [...listeners.keys()].sort(),
    deliver: (pv: string) => {
      snapshots.set(pv, VALUE);
      for (const l of [...(listeners.get(pv) ?? [])]) l(VALUE);
    },
  };
}

const button = (id: string) => ({
  id,
  type: 'regular-button',
  props: {
    text: id,
    actions: [
      { type: 'write_pv', pvName: 'A', value: 1 },
      { type: 'restore_values', set: 's', pvs: ['B'] },
    ],
  },
  geometry: { x: 0, y: 0, width: 80, height: 20 },
});

const screenOf = (...children: object[]) =>
  ({
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: { title: 's', source: { type: 'manual' }, size: { width: 100, height: 100 } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 100, height: 100 },
      children,
    },
  }) as unknown as ScreenJSON;

afterEach(cleanup);

describe('the channels only an action writes', () => {
  it('are subscribed, and neither waited for nor given a value or a baseline', () => {
    const s = server();
    const channels = trackChannels(s.service);
    render(
      <PVServiceProvider service={channels.pv}>
        <ScreenRenderer screen={screenOf(button('one'))} />
      </PVServiceProvider>
    );
    expect(s.held()).toEqual(['A', 'B']);
    expect(channels.pending()).toBe(0);
    act(() => s.deliver('A'));
    expect(channels.snapshot('A')).toBeUndefined();
    expect(channels.baseline('A')).toBeUndefined();
  });

  it('do not keep the screen from being drawn where they never answer', () => {
    const s = server();
    const channels = trackChannels(s.service);
    render(
      <PVServiceProvider service={channels.pv}>
        <ScreenRenderer screen={screenOf(button('one'))} />
      </PVServiceProvider>
    );
    const published: string[] = [];
    let frames: (() => void)[] = [];
    const reporter = createScreenStatusReporter(
      (status) => void published.push(status),
      (callback) => {
        frames.push(callback);
        return () => {};
      }
    );
    const paint = () => {
      for (let frame = 0; frame < 5; frame += 1) {
        const due = frames;
        frames = [];
        for (const callback of due) callback();
      }
    };
    reporter.setActive(true);
    // The control: a channel a widget shows is waited for.
    const stop = channels.pv.subscribe('SHOWN', () => {});
    reporter.mounted(channels);
    paint();
    expect(published).toEqual(['loading']);
    act(() => s.deliver('SHOWN'));
    paint();
    expect(published).toEqual(['loading', 'drawn']);
    expect(s.held()).toEqual(['A', 'B', 'SHOWN']);
    expect(s.service.getSnapshot('A')).toBeUndefined();
    stop();
  });

  it("are the screen's where a widget reads them too, on this screen or another", () => {
    const s = server();
    const use = { shown: new Map<string, number>(), held: new Map<string, number>() };
    const channels = trackChannels(s.service, undefined, use);
    render(
      <PVServiceProvider service={channels.pv}>
        <ScreenRenderer screen={screenOf(button('one'))} />
      </PVServiceProvider>
    );
    act(() => s.deliver('A'));
    const stop = channels.pv.subscribe('A', () => {});
    expect(channels.snapshot('A')).toEqual(VALUE);
    expect(channels.baseline('A')).toEqual({ value: 1 });
    stop();
    expect(channels.snapshot('A')).toBeUndefined();
    const other = trackChannels(s.service, undefined, use).pv.subscribe('A', () => {});
    expect(channels.snapshot('A')).toEqual(VALUE);
    other();
  });

  it('stay subscribed until the last node that writes them is gone', () => {
    const s = server();
    const channels = trackChannels(s.service);
    const view = (...ids: string[]) => (
      <PVServiceProvider service={channels.pv}>
        <ScreenRenderer screen={screenOf(...ids.map(button))} />
      </PVServiceProvider>
    );
    const { rerender, unmount } = render(view('one', 'two'));
    rerender(view('two'));
    expect(s.held()).toEqual(['A', 'B']);
    rerender(view());
    expect(s.held()).toEqual([]);
    rerender(view('one'));
    expect(s.held()).toEqual(['A', 'B']);
    unmount();
    expect(s.held()).toEqual([]);
  });
});
