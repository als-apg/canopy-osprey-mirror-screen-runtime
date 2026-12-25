// The cue of a waveform table composed from member channels (elementChannels):
// its own channel is the soft array, which is always there, so the members
// drive its cue. All of them lost, the table shows 'nan' in each cell (as
// caQtDM's does, caqtdm_lib.cpp:5490) and the dashed cue too; with some
// member live, each lost member's 'nan' cell tells it, and no cue shows.

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';
import { cueLayer } from '../../test/cue.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(() => cleanup());

// Serves each listed name connected (value 2); any other name lost, as a
// service reports a lost channel: a disconnected copy, not the bare placeholder.
class StubService implements PVService {
  readonly isConnected = true;
  private readonly live: ReadonlySet<string>;
  constructor(live: ReadonlySet<string>) {
    this.live = live;
  }
  private data(name: string): PVData {
    return this.live.has(name)
      ? { ...DISCONNECTED_PV, connected: true, value: 2, severity: 0 }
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

function draw(members: (string | null)[], live: string[]) {
  const screen: ScreenJSON = {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: {
      title: 't',
      source: { type: 'caqtdm-converter' },
      size: { width: 300, height: 200 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 300, height: 200 },
      children: [
        {
          id: 't',
          type: 'waveform-table',
          props: {
            pv: 'loc://vec',
            elementChannels: members as unknown as PropertyValue,
            rows: members.length,
            columns: 1,
          },
          geometry: { x: 10, y: 10, width: 120, height: 100 },
        } as WidgetNode,
      ],
    },
  };
  const { container } = render(
    <PVServiceProvider service={new StubService(new Set(live))}>
      <ScreenRenderer screen={screen} />
    </PVServiceProvider>
  );
  return container.querySelector<HTMLElement>('[data-node-id="t"]')!;
}

describe('the cue of a table composed from member channels', () => {
  it('all members lost: nan in each cell, and the dashed cue', () => {
    const node = draw(['A:X', 'A:Y'], []);
    expect(node.textContent).toContain('nan');
    expect(node.textContent).not.toContain('NC');
    expect(node.getAttribute('data-pv-state')).toBe('disconnected');
    expect(cueLayer(node)).not.toBeNull();
  });

  it('some member live: the lost one is nan, and no cue', () => {
    const node = draw(['A:X', 'A:Y'], ['A:X']);
    expect(node.textContent).toContain('nan');
    expect(node.getAttribute('data-pv-state')).toBe('connected');
    expect(cueLayer(node)).toBeNull();
  });

  it('every member live: no cue', () => {
    const node = draw(['A:X', null, 'A:Y'], ['A:X', 'A:Y']);
    expect(node.getAttribute('data-pv-state')).toBe('connected');
    expect(cueLayer(node)).toBeNull();
  });

  it('local members only: not machine-bound, no cue', () => {
    const node = draw(['loc://a', 'loc://b'], []);
    expect(node.getAttribute('data-pv-state')).toBeNull();
    expect(cueLayer(node)).toBeNull();
  });
});
