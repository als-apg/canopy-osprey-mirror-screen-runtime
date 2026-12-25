// A button on a channel that is not connected is inert, for every source: its
// press, its press and release, and its toggle never reach the write path. A
// local channel nothing has written yet reads as not connected too, and takes
// its first write. The channels a node's actions write stay subscribed while
// the node is on the screen, so the write gate knows whether they are connected.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { WriteGate, registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { WriteGateService, WriteRequest } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';

class Channels implements PVService {
  readonly held = new Map<string, Set<PVListener>>();
  readonly puts: [string, unknown][] = [];
  private readonly data = new Map<string, PVData>();
  readonly isConnected = true;
  connect(): void {}
  disconnect(): void {}
  set(pv: string, d: Partial<PVData>): void {
    const next: PVData = { ...DISCONNECTED_PV, connected: true, valueKind: 'scalar', ...d };
    this.data.set(pv, next);
    for (const l of this.held.get(pv) ?? []) l(next);
  }
  subscribe(pv: string, listener: PVListener): () => void {
    if (!this.held.has(pv)) this.held.set(pv, new Set());
    this.held.get(pv)!.add(listener);
    listener(this.getSnapshot(pv));
    return () => {
      const set = this.held.get(pv);
      set?.delete(listener);
      if (set?.size === 0) this.held.delete(pv);
    };
  }
  getSnapshot(pv: string): PVData {
    return this.data.get(pv) ?? DISCONNECTED_PV;
  }
  put(pv: string, value: unknown): void {
    this.puts.push([pv, value]);
  }
}

beforeAll(() => registerBuiltinWidgets());
afterEach(cleanup);

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

function doc(node: Partial<WidgetNode>, source: string | undefined): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'lost',
    metadata: {
      title: 'lost',
      source: { type: source ?? 'manual' },
      size: { width: 400, height: 200 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 200 },
      children: [{ id: 'n', geometry: { x: 0, y: 0, width: 90, height: 24 }, ...node }],
    },
  } as unknown as ScreenJSON;
}

/** The node on `channels`, over a gate that sends whatever reaches it. */
function show(channels: Channels, node: Partial<WidgetNode>, source?: string) {
  const sent: unknown[] = [];
  const gate: WriteGateService = {
    confirmWrites: () => false,
    run: async (writes, options) => {
      const all: WriteRequest[] = [...writes];
      sent.push(...writes.map((w) => w.value));
      const tail = (await options?.tail) ?? [];
      sent.push(...tail.map((w) => w.value));
      return [...all, ...tail].map(() => ({
        outcome: 'confirmed' as const,
        row: 'confirmed' as const,
        code: null,
        status: null,
        detail: '',
        coalesced: false,
      }));
    },
  };
  const view = render(
    <PVServiceProvider service={channels}>
      <WriteGate.Provider value={gate}>
        <ScreenRenderer screen={doc(node, source)} />
      </WriteGate.Provider>
    </PVServiceProvider>
  );
  return { sent, ...view };
}

const button = () => screen.getByRole('button', { name: 'Go' });
async function pressAndRelease(): Promise<void> {
  fireEvent.pointerDown(button(), { button: 0, pointerId: 1 });
  fireEvent.pointerUp(window, { button: 0, pointerId: 1 });
  fireEvent.click(button(), { detail: 1 });
  await flush();
}

const BUTTONS: [string, Record<string, unknown>, unknown[]][] = [
  ['a press', { pressValue: '2' }, [2]],
  ['a press with no value stated', {}, [1]],
  ['a press and its release', { pressValue: '1', releaseValue: '0' }, [1, 0]],
  ['a release alone', { writesOnPress: false, releaseValue: '5' }, [5]],
  ['a toggle', { buttonType: 'toggle' }, [1]],
];
const SOURCES = [['caqtdm-converter'], ['bob-converter'], ['edl-converter'], [undefined]] as const;

describe.each(SOURCES)('a pv-button of source %s', (source) => {
  it.each(BUTTONS)(
    '%s is not sent on a lost or never connected channel',
    async (_, props, live) => {
      const node = (pv: string) => ({ type: 'pv-button', props: { pv, label: 'Go', ...props } });
      // The positive control: the same gesture, connected.
      const channels = new Channels();
      channels.set('X', { value: 0 });
      const { sent } = show(channels, node('X') as Partial<WidgetNode>, source);
      await pressAndRelease();
      expect(sent).toEqual(live);

      channels.set('X', { value: 0, connected: false });
      await flush();
      await pressAndRelease();
      expect(sent).toEqual(live);
      expect(button().getAttribute('aria-disabled')).toBe('true');

      channels.set('X', { value: 0 });
      await flush();
      expect(sent).toEqual(live);
      expect(button().getAttribute('aria-disabled')).toBeNull();

      cleanup();
      const never = show(new Channels(), node('X') as Partial<WidgetNode>, source);
      await pressAndRelease();
      expect(never.sent).toEqual([]);
    }
  );
});

describe('a button and the connection of its channel', () => {
  it.each([
    [{ pressValue: '2' }, [2]],
    [{ pressValue: 'RESET' }, ['RESET']],
    [{ pressValue: '0b101' }, []],
    [{ pressValue: ' ' }, []],
    [{}, [1]],
    [{ pressValue: '1', releaseValue: '0' }, [1, 0]],
    [{ buttonType: 'toggle' }, [1]],
  ])('%j writes %j to a local channel nothing has written yet', async (props, values) => {
    const channels = new Channels();
    show(channels, {
      type: 'pv-button',
      props: { pv: 'loc://a', label: 'Go', ...props },
    } as Partial<WidgetNode>);
    await pressAndRelease();
    expect(channels.puts.map(([, value]) => value)).toEqual(values);
  });

  it('sends the release of a press it sent, the channel lost during the hold', async () => {
    const channels = new Channels();
    channels.set('X', { value: 0 });
    const { sent } = show(channels, {
      type: 'pv-button',
      props: { pv: 'X', label: 'Go', pressValue: '1', releaseValue: '0' },
    } as Partial<WidgetNode>);
    fireEvent.pointerDown(button(), { button: 0, pointerId: 1 });
    await flush();
    act(() => channels.set('X', { value: 1, connected: false }));
    fireEvent.pointerUp(window, { button: 0, pointerId: 1 });
    await flush();
    expect(sent).toEqual([1, 0]);
  });

  it('a release alone is not sent when the channel was lost since the press', async () => {
    const channels = new Channels();
    channels.set('X', { value: 0 });
    const { sent } = show(channels, {
      type: 'pv-button',
      props: { pv: 'X', label: 'Go', writesOnPress: false, releaseValue: '5' },
    } as Partial<WidgetNode>);
    fireEvent.pointerDown(button(), { button: 0, pointerId: 1 });
    act(() => channels.set('X', { value: 0, connected: false }));
    fireEvent.pointerUp(window, { button: 0, pointerId: 1 });
    await flush();
    expect(sent).toEqual([]);
  });
});

describe('the channels a node writes by its actions', () => {
  const node = {
    type: 'regular-button',
    props: {
      text: 'Go',
      actions: [
        { type: 'write_pv', pvName: '$(P):X', value: 1 },
        { type: 'write_pv', pvName: 'loc://a', value: 1 },
        { type: 'write_pv', pvName: '$(NONE):X', value: 1 },
        { type: 'restore_values', set: 's', pvs: ['A', '$(P):X'] },
      ],
    },
  } as unknown as Partial<WidgetNode>;

  it('are subscribed while the node is on the screen', () => {
    const channels = new Channels();
    const json = doc(node, undefined);
    (json as unknown as { macros: unknown[] }).macros = [{ name: 'P', default: 'DEV' }];
    const view = render(
      <PVServiceProvider service={channels}>
        <ScreenRenderer screen={json} macros={{ P: 'DEV' }} />
      </PVServiceProvider>
    );
    expect([...channels.held.keys()].sort()).toEqual(['A', 'DEV:X']);
    view.unmount();
    expect(channels.held.size).toBe(0);
  });
});
