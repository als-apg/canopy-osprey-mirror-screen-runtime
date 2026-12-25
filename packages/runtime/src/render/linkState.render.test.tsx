// The cue drivers of multi-channel widgets, through the renderer: a lost
// channel the widget draws in place (a table row, a byte LED's names) draws no
// whole-widget cue, a lost main `pv` does. Also: `pv-table` and `analog-clock`
// render as themselves, and a table's channels reach the PV menu.

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';
import { cueOutline } from '../../test/cue.js';
import { pvMenuChannels } from './pvMenu.js';
import { mapIRWidget } from './irMap.js';

beforeAll(() => {
  registerBuiltinWidgets();
});

afterEach(() => {
  cleanup();
});

// Serves each listed name as connected; any other name is disconnected.
class StubService implements PVService {
  readonly isConnected = true;
  private readonly live: ReadonlySet<string>;
  constructor(live: ReadonlySet<string>) {
    this.live = live;
  }
  private data(name: string): PVData {
    return this.live.has(name)
      ? { ...DISCONNECTED_PV, connected: true, value: 1 }
      : { ...DISCONNECTED_PV };
  }
  subscribe(name: string, listener: PVListener): () => void {
    listener(this.data(name));
    return () => {};
  }
  put(): void {}
  getSnapshot(name: string): PVData | undefined {
    return this.data(name);
  }
  connect(): void {}
  disconnect(): void {}
}

function screenWith(type: string, props: Record<string, PropertyValue>): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'one-widget',
    metadata: { title: 't', source: { type: 'hand-authored' }, size: { width: 300, height: 200 } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 300, height: 200 },
      children: [
        {
          id: 'w-x',
          type,
          props,
          geometry: { x: 10, y: 10, width: 200, height: 100 },
        } as WidgetNode,
      ],
    },
  };
}

function renderNode(type: string, props: Record<string, PropertyValue>, live: string[]) {
  const { container } = render(
    <PVServiceProvider service={new StubService(new Set(live))}>
      <ScreenRenderer screen={screenWith(type, props)} />
    </PVServiceProvider>
  );
  const node = container.querySelector<HTMLElement>('[data-pv]');
  return { container, node };
}

function cued(node: HTMLElement | null): boolean {
  return cueOutline(node).includes('dashed');
}

describe('new widget types render as themselves', () => {
  it.each([
    ['pv-table', { channels: ['T:A', 'T:B'], names: ['a', 'b'] }],
    ['analog-clock', { pv: 'T:CLOCK', timeSource: 'receive' }],
  ] as const)('renders %s with no placeholder', (type, props) => {
    const { container } = renderNode(type, props as Record<string, PropertyValue>, []);
    expect(container.querySelectorAll('[data-testid="widget-placeholder"]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid="widget-error"]')).toHaveLength(0);
    expect(container.querySelector(`[data-widget="${type}"]`)).not.toBeNull();
  });

  it('maps pv-table and analog-clock props through verbatim', () => {
    expect(
      mapIRWidget('pv-table', { channels: ['A', 'B'], names: ['a'], columnWidths: [40, 60] })
    ).toEqual({
      type: 'PVTable',
      props: { channels: ['A', 'B'], names: ['a'], columnWidths: [40, 60] },
    });
    expect(mapIRWidget('analog-clock', { pv: 'C', timeSource: 'receive' })).toEqual({
      type: 'AnalogClock',
      props: { pv: 'C', pvName: 'C', timeSource: 'receive' },
    });
  });
});

describe('pv-table channels', () => {
  it('lists every row channel in the PV menu, once each, in order', () => {
    const names = pvMenuChannels('pv-table', {
      channels: ['T:A', 'T:B', 'T:A', 'loc://x'],
    }).map((channel) => channel.name);
    expect(names).toEqual(['T:A', 'T:B']);
  });

  it('carries every row channel as data-pv but draws no whole-widget cue for a lost row', () => {
    const { node } = renderNode('pv-table', { channels: ['T:A', 'T:B'] }, ['T:A']);
    expect(node?.getAttribute('data-pv')).toContain('T:B');
    expect(cued(node)).toBe(false);
  });
});

describe('cue drivers of a byte LED', () => {
  const props = { pv: 'B:WORD', labelsChannel: 'B:NAMES' };

  it('draws no whole-widget cue for a lost labelsChannel', () => {
    const { node } = renderNode('pv-byte-led', props, ['B:WORD']);
    expect(node?.getAttribute('data-pv-state')).toBe('connected');
    expect(cued(node)).toBe(false);
  });

  it('draws the cue for a lost pv', () => {
    const { node } = renderNode('pv-byte-led', props, ['B:NAMES']);
    expect(node?.getAttribute('data-pv-state')).toBe('disconnected');
    expect(cued(node)).toBe(true);
  });
});

describe('cue driver of an analog clock', () => {
  it('draws the cue for a lost pv', () => {
    const { node } = renderNode('analog-clock', { pv: 'T:CLOCK' }, []);
    expect(cued(node)).toBe(true);
  });
});
