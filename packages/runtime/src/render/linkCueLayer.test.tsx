// The no-state cue (ND-53, ND-62) is a layer drawn after the widget, not the
// node's own outline. A widget whose root or Carbon child is positioned (a
// drop-down's list box, a digit wheel's root) is painted after its parent's
// outline and covered it; a positioned layer that follows the widget in the
// node is painted over it, as the resting outline is.

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(() => cleanup());

// Serves each listed name as connected; any other name is disconnected.
class StubService implements PVService {
  readonly isConnected = true;
  private readonly live: ReadonlySet<string>;
  constructor(live: ReadonlySet<string>) {
    this.live = live;
  }
  private data(name: string): PVData {
    return this.live.has(name)
      ? { ...DISCONNECTED_PV, connected: true, value: 1, writable: true }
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

function draw(type: string, props: Record<string, PropertyValue>, live: string[]) {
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
        { id: 'w', type, props, geometry: { x: 10, y: 10, width: 120, height: 30 } } as WidgetNode,
      ],
    },
  };
  const { container } = render(
    <PVServiceProvider service={new StubService(new Set(live))}>
      <ScreenRenderer screen={screen} />
    </PVServiceProvider>
  );
  const node = container.querySelector<HTMLElement>('[data-node-id="w"]')!;
  return { node, cue: node.querySelector<HTMLElement>(':scope > [data-canopy-link-cue]') };
}

describe('the no-state cue is a layer after the widget', () => {
  it.each([
    ['pv-enum-combobox', 'a drop-down'],
    ['pv-spinbox', 'a digit wheel'],
    ['pv-label', 'a readout'],
  ])('%s (%s): the lost node draws the cue as its last layer', (type) => {
    const { node, cue } = draw(type, { pv: 'M:A' }, []);
    expect(node.getAttribute('data-pv-state')).toBe('disconnected');
    // Not the node's own outline, which a positioned child paints over.
    expect(node.style.outline).toBe('');
    expect(cue).not.toBeNull();
    // Positioned and after the widget: painted over a positioned child.
    expect(node.lastElementChild).toBe(cue);
    expect(cue!.style.position).toBe('absolute');
    expect(cue!.style.outline).toMatch(/^1px dashed /);
    expect(cue!.style.outlineOffset).toBe('-1px');
    expect(cue!.style.pointerEvents).toBe('none');
    expect(cue!.getAttribute('aria-hidden')).toBe('true');
  });

  it('a connected node draws no cue layer', () => {
    const { node, cue } = draw('pv-enum-combobox', { pv: 'M:A' }, ['M:A']);
    expect(node.getAttribute('data-pv-state')).toBe('connected');
    expect(cue).toBeNull();
  });

  // A lost caMessageButton keeps its frame: setAlarmColors(NOTCONNECTED)
  // calls setColors with its border colour (camessagebutton.cpp:144-153), so
  // the 3 px #9b9b9b outset border stays (camessagebutton.cpp:79-87). The
  // outline lies one pixel inside the cue, so both show.
  it('a lost node keeps its resting outline one pixel inside the cue, the cue drawn last', () => {
    const { node, cue } = draw(
      'pv-button',
      {
        pv: 'M:A',
        label: 'Go',
        backgroundColor: '#d0d0d0',
        outlineColor: '#9b9b9b',
        outlineWidth: 3,
        outlineStyle: 'outset',
      },
      []
    );
    const resting = node.querySelector<HTMLElement>(':scope > [data-outline-resting]');
    expect(resting).not.toBeNull();
    expect(resting!.style.boxShadow).toMatch(/inset 3px 3px/);
    expect(resting!.style.top).toBe('1px');
    expect(resting!.style.left).toBe('1px');
    expect(resting!.style.width).toBe('calc(100% - 2px)');
    expect(resting!.style.height).toBe('calc(100% - 2px)');
    expect(cue).not.toBeNull();
    expect(node.lastElementChild).toBe(cue);
  });

  // A caLineDraw paints its frame whenever m_FramePresent is set, connected or
  // not (calinedraw.cpp:752-759): a plain (solid) caQtDM frame stays on a lost
  // readout as an outset one does, one pixel inside the cue.
  it('a lost caQtDM readout keeps its plain frame one pixel inside the cue', () => {
    const { node, cue } = draw(
      'pv-label',
      { pv: 'M:A', outlineColor: '#000000', outlineWidth: 2, backgroundColor: '#ffff7f' },
      []
    );
    const resting = node.querySelector<HTMLElement>(':scope > [data-outline-resting]');
    expect(resting).not.toBeNull();
    expect(resting!.style.outline).toBe('2px solid #000000');
    expect(resting!.style.top).toBe('1px');
    expect(resting!.style.width).toBe('calc(100% - 2px)');
    expect(cue).not.toBeNull();
    expect(node.lastElementChild).toBe(cue);
  });

  it('a connected node draws its resting outline on the box edge', () => {
    const { node, cue } = draw(
      'pv-button',
      { pv: 'M:A', label: 'Go', outlineColor: '#9b9b9b', outlineWidth: 3, outlineStyle: 'outset' },
      ['M:A']
    );
    const resting = node.querySelector<HTMLElement>(':scope > [data-outline-resting]');
    expect(cue).toBeNull();
    expect(resting!.style.top).toBe('0px');
    expect(resting!.style.width).toBe('100%');
  });

  // A native select draws its own grey border on the box's outer pixel, where
  // the cue's dashes lie: there the cue cannot be seen. Lost, the chooser
  // draws its control one pixel inside the cue.
  it('a lost macro chooser draws its control one pixel inside the cue', () => {
    const { node, cue } = draw(
      'macro-chooser',
      { macroName: 'NAME', entry: 'channel', pv: 'CHOOSER:mode' },
      []
    );
    expect(cue).not.toBeNull();
    const select = node.querySelector<HTMLElement>('select')!;
    expect(select.style.margin).toBe('1px');
    expect(select.style.width).toBe('calc(100% - 2px)');
    expect(select.style.height).toBe('calc(100% - 2px)');
  });

  it('a connected macro chooser fills its box', () => {
    const { node, cue } = draw(
      'macro-chooser',
      { macroName: 'NAME', entry: 'channel', pv: 'CHOOSER:mode' },
      ['CHOOSER:mode']
    );
    expect(cue).toBeNull();
    const select = node.querySelector<HTMLElement>('select')!;
    expect(select.style.margin).toBe('');
    expect(select.style.width).toBe('100%');
  });

  it('a lost read-only control draws the cue alone, last', () => {
    const { node, cue } = draw('pv-spinbox', { pv: 'M:A', enabled: false }, []);
    expect(node.querySelector(':scope > [data-canopy-read-only]')).toBeNull();
    expect(cue).not.toBeNull();
    expect(node.lastElementChild).toBe(cue);
  });
});
