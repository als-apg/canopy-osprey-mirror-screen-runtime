// The read-only frame's place: it lies over the control's edge and lays
// nothing out, so the control keeps its whole box and its layout (a slider's
// scale, a fitted readout) framed or not; a read-only control whose channel
// is lost carries the no-state cue alone, no frame; two framed controls side
// by side share one band.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';
import { cueOffset, cueOutline } from '../../test/cue.js';
import { READ_ONLY_BAND, droppedSides, readOnlyCue } from './readOnlyFrame.js';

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

function draw(props: Record<string, PropertyValue>, live: string[]) {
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
          id: 'w',
          type: 'pv-spinbox',
          props,
          geometry: { x: 10, y: 10, width: 100, height: 50 },
        } as WidgetNode,
      ],
    },
  };
  const { container } = render(
    <PVServiceProvider service={new StubService(new Set(live))}>
      <ScreenRenderer screen={screen} />
    </PVServiceProvider>
  );
  const node = container.querySelector<HTMLElement>('[data-node-id="w"]')!;
  return {
    node,
    frame: node.querySelector<HTMLElement>(':scope > [data-canopy-read-only]'),
    // The widget as the host places it: its root element, first in the node.
    widget: node.firstElementChild as HTMLElement,
  };
}

const box = (el: HTMLElement) =>
  [el.tagName, el.className, el.style.left, el.style.top, el.style.width, el.style.height].join(
    ' '
  );

describe('the read-only frame lays nothing out', () => {
  const writable = () => box(draw({ pv: 'M:A' }, ['M:A']).widget);

  it('draws a 2 px band on the edge of a read-only control, which keeps its whole box', () => {
    const whole = writable();
    cleanup();
    const { frame, widget } = draw({ pv: 'M:A', enabled: false }, ['M:A']);
    expect(frame).not.toBeNull();
    expect(['0', '0px']).toContain(frame!.style.inset);
    expect(frame!.style.borderTop).toContain('2px dotted');
    expect(box(widget)).toBe(whole);
  });

  // ND-105, ND-115: the band beside the cue would fuse with its dashes.
  it('a lost read-only control shows the no-state cue on its edge alone, no frame', () => {
    const whole = writable();
    cleanup();
    const { node, frame, widget } = draw({ pv: 'M:A', enabled: false }, []);
    expect(node.getAttribute('data-pv-state')).toBe('disconnected');
    expect(cueOutline(node)).toContain('dashed');
    expect(cueOffset(node)).toBe('-1px');
    expect(frame).toBeNull();
    expect(box(widget)).toBe(whole);
  });

  it('reaches in by the band', () => {
    expect(READ_ONLY_BAND).toBe(2);
  });
});

describe('framed neighbours share one band', () => {
  const at = (left: number, top: number, w: number, h: number) => ({
    left,
    top,
    right: left + w,
    bottom: top + h,
  });

  it("drops the left side against a neighbour's right edge along all of it", () => {
    expect(droppedSides(at(500, 30, 21, 111), [at(480, 30, 20, 111)])).toEqual({
      left: true,
      top: false,
    });
  });

  it("drops the top side against a neighbour's bottom edge", () => {
    expect(droppedSides(at(10, 40, 50, 20), [at(0, 0, 80, 40)])).toEqual({
      left: false,
      top: true,
    });
  });

  it('keeps every side against a neighbour that meets only part of the edge, or none', () => {
    expect(droppedSides(at(500, 30, 21, 111), [at(480, 60, 20, 40)])).toEqual({
      left: false,
      top: false,
    });
    expect(droppedSides(at(500, 30, 21, 111), [at(470, 30, 20, 111)])).toEqual({
      left: false,
      top: false,
    });
    // Its own right edge against a neighbour: that neighbour drops its left.
    expect(droppedSides(at(480, 30, 20, 111), [at(500, 30, 21, 111)])).toEqual({
      left: false,
      top: false,
    });
  });

  // Two lost read-only controls side by side: each draws the cue alone on its
  // edge, no frame. At the seam the left (upper) one draws the shared cue
  // line and the right (lower) one drops its cue side there.
  it('two lost neighbours: no frame, one cue line at the seam', () => {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element
    ) {
      const id = (this as HTMLElement).getAttribute('data-node-id');
      const x = id === 'a' ? 10 : id === 'b' ? 30 : 0;
      return {
        left: x,
        top: 10,
        right: x + 20,
        bottom: 120,
        width: 20,
        height: 110,
        x,
        y: 10,
        toJSON: () => ({}),
      } as DOMRect;
    });
    try {
      const slider = (id: string, x: number) =>
        ({
          id,
          type: 'pv-spinbox',
          props: { pv: `M:${id}`, enabled: false },
          geometry: { x, y: 10, width: 20, height: 110 },
        }) as WidgetNode;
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
          children: [slider('a', 10), slider('b', 30)],
        },
      };
      const { container } = render(
        <PVServiceProvider service={new StubService(new Set())}>
          <ScreenRenderer screen={screen} />
        </PVServiceProvider>
      );
      expect(container.querySelector('[data-canopy-read-only]')).toBeNull();
      const cueOf = (id: string) =>
        container.querySelector<HTMLElement>(`[data-node-id="${id}"] > [data-canopy-link-cue]`)!;
      // Its left side between its corners: the stack's outer cue stays unbroken.
      expect(cueOf('b').style.clipPath).toBe(
        'polygon(0px 0px, 20px 0px, 20px 110px, 0px 110px, 0px 109px, 1px 109px, 1px 1px, 0px 1px)'
      );
      expect(cueOf('a').style.clipPath).toBe('');
    } finally {
      rect.mockRestore();
    }
  });

  // Qt geometry from a .ui file often overlaps by a pixel (modbus.ui's 21 px
  // slider between two of 20): the overlap is a seam as an exact meeting is.
  it('a neighbour overlapping the edge by up to a pixel meets it', () => {
    expect(droppedSides(at(520, 30, 20, 111), [at(500, 30, 21, 111)])).toEqual({
      left: true,
      top: false,
    });
    expect(droppedSides(at(10, 40, 50, 20), [at(0, 0, 80, 41)])).toEqual({
      left: false,
      top: true,
    });
    // Two pixels is no longer a seam: the boxes cross.
    expect(droppedSides(at(520, 30, 20, 111), [at(500, 30, 22, 111)])).toEqual({
      left: false,
      top: false,
    });
  });

  it('a dropped side draws no line', () => {
    const style = readOnlyCue('#000000', { left: true, top: false });
    expect(style.borderLeft).toBe('none');
    expect([style.borderTop, style.borderRight, style.borderBottom]).toEqual([
      '2px dotted #000000',
      '2px dotted #000000',
      '2px dotted #000000',
    ]);
  });
});
