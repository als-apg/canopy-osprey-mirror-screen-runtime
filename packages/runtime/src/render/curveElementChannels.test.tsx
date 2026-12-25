// A plot curve composed from member channels (yElementChannels,
// xElementChannels): the curve's channel is caQtDM's vector caCalc soft
// variable, whose array the viewer composes as a table's elementChannels does
// (caqtdm_lib.cpp:1581-1602, 5488-5491). caQtDM's caCartesianPlot reads an X
// or a Y channel through the same monitor (caqtdm_lib.cpp:3205-3240), so
// either may be one. The soft variable is never subscribed upstream, the
// composed channel takes no write, and a lost member draws the plot's cue.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';
import { compositionsOf, composedService } from './elementChannels.js';
import { cueLayer } from '../../test/cue.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(() => cleanup());

// Serves each listed name connected (its value from `values`, else 2) and a
// local channel as 0; any other name lost, as a service reports a lost
// channel: a disconnected copy.
class StubService implements PVService {
  readonly isConnected = true;
  readonly subscribed: string[] = [];
  readonly puts: string[] = [];
  private readonly live: ReadonlySet<string>;
  private readonly values: Readonly<Record<string, number>>;
  constructor(live: ReadonlySet<string>, values: Readonly<Record<string, number>> = {}) {
    this.live = live;
    this.values = values;
  }
  private data(name: string): PVData {
    // A local channel is always there (the soft variable read as itself: 0).
    if (name.startsWith('loc://')) return { ...DISCONNECTED_PV, connected: true, value: 0 };
    return this.live.has(name)
      ? { ...DISCONNECTED_PV, connected: true, value: this.values[name] ?? 2, severity: 0 }
      : { ...DISCONNECTED_PV };
  }
  subscribe(name: string, listener: PVListener): () => void {
    this.subscribed.push(name);
    listener(this.data(name));
    return () => {};
  }
  put(name: string): void {
    this.puts.push(name);
  }
  getSnapshot(name: string): PVData | undefined {
    return this.data(name);
  }
  connect(): void {}
  disconnect(): void {}
}

const curve = (members: (string | null)[]) => ({
  name: 'vec',
  y_channel: 'loc://vec',
  yElementChannels: members,
  color: '#ff0000',
  yAxisName: 'y0',
});

function draw(curves: object[], service: StubService) {
  const screen: ScreenJSON = {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: {
      title: 't',
      source: { type: 'caqtdm-converter' },
      size: { width: 400, height: 300 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 300 },
      children: [
        {
          id: 'p',
          type: 'xy-plot',
          props: {
            curves: curves as unknown as PropertyValue,
            yAxes: [{ name: 'y0' }] as unknown as PropertyValue,
          },
          geometry: { x: 10, y: 10, width: 300, height: 200 },
        } as WidgetNode,
      ],
    },
  };
  const { container } = render(
    <PVServiceProvider service={service}>
      <ScreenRenderer screen={screen} />
    </PVServiceProvider>
  );
  return container.querySelector<HTMLElement>('[data-node-id="p"]')!;
}

describe('the compositions of a node', () => {
  it("a table's pv and each curve's X and Y channel with its members", () => {
    expect(compositionsOf({ pv: 'loc://t', elementChannels: ['A', null] })).toEqual([
      { address: 'loc://t', members: ['A', null] },
    ]);
    expect(
      compositionsOf({
        curves: [
          { y_channel: 'loc://y', yElementChannels: ['A', 'formula://f'] },
          { x_channel: 'loc://x', xElementChannels: ['B'], y_channel: 'C:D' },
          { y_channel: 'C:E' },
        ],
      })
    ).toEqual([
      { address: 'loc://y', members: ['A', 'formula://f'] },
      { address: 'loc://x', members: ['B'] },
    ]);
  });

  it('none without a channel to compose or with no members', () => {
    expect(compositionsOf({ elementChannels: ['A'] })).toEqual([]);
    expect(compositionsOf({ curves: [{ yElementChannels: ['A'] }] })).toEqual([]);
    expect(compositionsOf({ curves: [{ y_channel: 'loc://y', yElementChannels: [] }] })).toEqual(
      []
    );
    expect(compositionsOf({ curves: 'x' })).toEqual([]);
  });
});

describe('the node-scoped service of a composed curve', () => {
  it('composes the X and Y arrays, passes other channels through, writes nothing', () => {
    const parent = new StubService(new Set(['A', 'B', 'C']), { A: 1, B: 3, C: 7 });
    const service = composedService(parent, {
      curves: [
        {
          x_channel: 'loc://x',
          xElementChannels: ['B', 'A'],
          y_channel: 'loc://y',
          yElementChannels: ['A', null, 'B'],
        },
      ],
    })!;
    const seen: Record<string, unknown> = {};
    service.subscribe('loc://y', (d) => (seen.y = d.value));
    service.subscribe('loc://x', (d) => (seen.x = d.value));
    service.subscribe('C', (d) => (seen.c = d.value));
    expect(seen.y).toEqual([1, Number.NaN, 3]);
    expect(seen.x).toEqual([3, 1]);
    expect(seen.c).toBe(7);
    expect(parent.subscribed).not.toContain('loc://y');
    expect(parent.subscribed).not.toContain('loc://x');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    service.put('loc://y', 1);
    service.put('loc://x', 1);
    warn.mockRestore();
    expect(parent.puts).toEqual([]);
  });

  it('none for a node with nothing to compose', () => {
    expect(composedService(new StubService(new Set()), { pv: 'A' })).toBeNull();
  });

  it('an array of seeds alone is a seed; one answered member makes it a sample', () => {
    // multisoftpv vec_Calc1: formulas seeded 0 (their initialValue) beside a CA member.
    const listeners = new Map<string, PVListener>();
    const seed = { ...DISCONNECTED_PV, connected: true, value: 0, seeded: true } as PVData;
    const parent = {
      isConnected: true,
      subscribe(name: string, listener: PVListener) {
        listeners.set(name, listener);
        listener(name === 'CA' ? { ...DISCONNECTED_PV } : seed);
        return () => {};
      },
      put() {},
      getSnapshot: () => undefined,
    } as unknown as PVService;
    const service = composedService(parent, {
      pv: 'loc://v',
      elementChannels: ['F1', 'F2', 'CA'],
    })!;
    let seen: PVData | undefined;
    service.subscribe('loc://v', (d) => (seen = d));
    expect(seen).toMatchObject({ value: [0, 0, Number.NaN], seeded: true });
    // The same value, now answered: a sample.
    listeners.get('F1')!({ ...DISCONNECTED_PV, connected: true, value: 0 });
    expect(seen!.value).toEqual([0, 0, Number.NaN]);
    expect((seen as { seeded?: unknown }).seeded).toBeUndefined();
  });
});

describe('a plot curve composed from member channels', () => {
  it('reads the composed array: the soft variable is never subscribed, its members are', () => {
    const service = new StubService(new Set(['A:X', 'A:Y']));
    const node = draw([curve(['A:X', 'A:Y'])], service);
    expect(service.subscribed).toContain('A:X');
    expect(service.subscribed).toContain('A:Y');
    expect(service.subscribed).not.toContain('loc://vec');
    expect(node.getAttribute('data-pv-state')).toBe('connected');
    expect(cueLayer(node)).toBeNull();
  });

  it('a member lost: the plot draws the cue', () => {
    const node = draw([curve(['A:X', 'A:Y'])], new StubService(new Set(['A:X'])));
    expect(cueLayer(node)).not.toBeNull();
  });

  it('every member lost: the plot draws the cue', () => {
    const node = draw([curve(['A:X', 'A:Y'])], new StubService(new Set()));
    expect(node.getAttribute('data-pv-state')).toBe('disconnected');
    expect(cueLayer(node)).not.toBeNull();
  });

  it('local members only: not machine-bound, no cue', () => {
    const node = draw([curve(['loc://a', 'loc://b'])], new StubService(new Set()));
    expect(cueLayer(node)).toBeNull();
  });
});
