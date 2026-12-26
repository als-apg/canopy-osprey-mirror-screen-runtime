// Where the dashed cue of a lost node lies (linkCue.tsx). caQtDM draws no
// cue; CANOPY's must never hide a glyph or stand against one. A widget that
// draws less than its box, or draws glyphs on its edge, gives a cue box
// (`data-canopy-cue-box`) and the cue lies on that box's outermost pixel;
// any other node's cue is its box's outermost pixel. Either is cut to what
// the screen shows of the node now (its fixed clips, a scroll area's
// viewport where it is scrolled to), so a node that overhangs its canvas or
// that a viewport cuts keeps the cue on all four sides of what is seen.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';
import { LinkCue, cueRect } from './linkCue.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(() => cleanup());

/** A node box `w` x `h` holding `inner` (HTML), in a document. */
function nodeOf(w: number, h: number, inner = ''): HTMLElement {
  const host = document.createElement('div');
  host.setAttribute('data-node-id', 'canvas');
  const node = document.createElement('div');
  node.setAttribute('data-node-id', 'n');
  node.style.position = 'absolute';
  node.style.width = `${w}px`;
  node.style.height = `${h}px`;
  node.innerHTML = inner;
  host.appendChild(node);
  document.body.appendChild(host);
  return node;
}

const rectAt = (left: number, top: number, width: number, height: number) =>
  ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  }) as DOMRect;

describe('cueRect', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it("a node without a cue box: the node's box", () => {
    expect(cueRect(nodeOf(100, 50))).toEqual({ x: 0, y: 0, width: 100, height: 50 });
  });

  it("a widget's cue box, which may reach past the node's box", () => {
    const node = nodeOf(
      100,
      50,
      '<div><span data-canopy-cue-box="" style="left:-2px;top:3px;width:104px;height:40px"></span></div>'
    );
    expect(cueRect(node)).toEqual({ x: -2, y: 3, width: 104, height: 40 });
  });

  it("a child node's cue box is not the node's", () => {
    const node = nodeOf(
      100,
      50,
      '<div data-node-id="c"><span data-canopy-cue-box="" style="left:5px;top:5px;width:10px;height:10px"></span></div>'
    );
    expect(cueRect(node)).toEqual({ x: 0, y: 0, width: 100, height: 50 });
  });

  it('a node that overhangs a clipping canvas: the cue is cut to what the canvas shows (bpminclude_child1)', () => {
    const node = nodeOf(20, 80);
    const canvas = node.parentElement!;
    canvas.style.overflow = 'hidden';
    // The tank at (-1, -2) on a 94 x 360 canvas.
    node.getBoundingClientRect = () => rectAt(9, 18, 20, 80);
    canvas.getBoundingClientRect = () => rectAt(10, 20, 94, 360);
    Object.defineProperty(canvas, 'clientWidth', { value: 94 });
    Object.defineProperty(canvas, 'clientHeight', { value: 360 });
    expect(cueRect(node)).toEqual({ x: 1, y: 2, width: 19, height: 78 });
  });

  it('an embedded screen scaled 2x: its clip in its own pixels, scaled to the page', () => {
    const node = nodeOf(20, 80);
    const embed = node.parentElement!;
    embed.style.overflow = 'hidden';
    // The node drawn at 2x, its embed's 20 x 80 box clipping it whole.
    node.getBoundingClientRect = () => rectAt(10, 20, 40, 160);
    embed.getBoundingClientRect = () => rectAt(10, 20, 40, 160);
    Object.defineProperty(embed, 'offsetWidth', { value: 20 });
    Object.defineProperty(embed, 'offsetHeight', { value: 80 });
    Object.defineProperty(embed, 'clientWidth', { value: 20 });
    Object.defineProperty(embed, 'clientHeight', { value: 80 });
    expect(cueRect(node)).toEqual({ x: 0, y: 0, width: 20, height: 80 });
  });

  it("the screen's root clips too, though it is no node", () => {
    const node = nodeOf(20, 80);
    const canvas = node.parentElement!;
    const root = document.createElement('div');
    root.setAttribute('data-testid', 'screen-root');
    root.style.overflow = 'hidden';
    canvas.remove();
    root.appendChild(canvas);
    document.body.appendChild(root);
    node.getBoundingClientRect = () => rectAt(9, 18, 20, 80);
    root.getBoundingClientRect = () => rectAt(10, 20, 94, 360);
    Object.defineProperty(root, 'clientWidth', { value: 94 });
    Object.defineProperty(root, 'clientHeight', { value: 360 });
    expect(cueRect(node)).toEqual({ x: 1, y: 2, width: 19, height: 78 });
  });

  it("a scroll area's viewport cuts the cue to what it shows now (tests w-533 in w-530)", () => {
    const node = nodeOf(20, 80);
    const pane = node.parentElement!;
    pane.style.overflow = 'auto';
    Object.defineProperty(pane, 'clientWidth', { value: 94 });
    Object.defineProperty(pane, 'clientHeight', { value: 60 });
    Object.defineProperty(pane, 'offsetWidth', { value: 94 });
    Object.defineProperty(pane, 'offsetHeight', { value: 60 });
    node.getBoundingClientRect = () => rectAt(9, 18, 20, 80);
    pane.getBoundingClientRect = () => rectAt(10, 20, 94, 60);
    expect(cueRect(node)).toEqual({ x: 1, y: 2, width: 19, height: 60 });
  });

  it('a node sized to its content has no rect: the cue covers it as laid out', () => {
    const node = nodeOf(10, 10);
    node.style.width = 'auto';
    expect(cueRect(node)).toBeNull();
  });
});

describe('LinkCue', () => {
  // tests w-530end, w-598end: the cue kept the clip it had before the scroll.
  it('follows a scroll of any ancestor: placed again on what is seen now', () => {
    const { container } = render(
      <div data-pane="" style={{ overflow: 'auto' }}>
        <div>
          <div data-node-id="n" style={{ position: 'absolute', width: 20, height: 80 }}>
            <LinkCue color="#ff0000" />
          </div>
        </div>
      </div>
    );
    const pane = container.querySelector<HTMLElement>('[data-pane]')!;
    const node = container.querySelector<HTMLElement>('[data-node-id="n"]')!;
    const cue = container.querySelector<HTMLElement>('[data-canopy-link-cue]')!;
    for (const [k, v] of [
      ['clientWidth', 94],
      ['clientHeight', 60],
      ['offsetWidth', 94],
      ['offsetHeight', 60],
    ] as const)
      Object.defineProperty(pane, k, { value: v });
    pane.getBoundingClientRect = () => rectAt(10, 20, 94, 60);
    // The node's lower part under the viewport's bottom edge.
    node.getBoundingClientRect = () => rectAt(10, 40, 20, 80);
    act(() => {
      pane.dispatchEvent(new Event('scroll'));
    });
    expect([cue.style.top, cue.style.height]).toEqual(['0px', '40px']);
    // Scrolled down by 30: the top is cut now, the bottom seen whole.
    node.getBoundingClientRect = () => rectAt(10, 10, 20, 80);
    act(() => {
      pane.dispatchEvent(new Event('scroll'));
    });
    expect([cue.style.top, cue.style.height]).toEqual(['10px', '60px']);
  });

  it("lies on the widget's cue box", () => {
    const { container } = render(
      <div data-node-id="n" style={{ position: 'absolute', width: 100, height: 50 }}>
        <span
          data-canopy-cue-box=""
          style={{ position: 'absolute', left: -2, top: 4, width: 104, height: 30 }}
        />
        <LinkCue color="#ff0000" />
      </div>
    );
    const cue = container.querySelector<HTMLElement>('[data-canopy-link-cue]')!;
    expect([cue.style.left, cue.style.top, cue.style.width, cue.style.height]).toEqual([
      '-2px',
      '4px',
      '104px',
      '30px',
    ]);
    expect(cue.style.outline).toBe('1px dashed #ff0000');
    expect(cue.style.outlineOffset).toBe('-1px');
  });
});

class LostService implements PVService {
  readonly isConnected = true;
  subscribe(_name: string, listener: PVListener): () => void {
    listener({ ...DISCONNECTED_PV });
    return () => {};
  }
  put(): void {}
  getSnapshot(): PVData | undefined {
    return { ...DISCONNECTED_PV };
  }
  connect(): void {}
  disconnect(): void {}
}

function draw(node: WidgetNode) {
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
      children: [node],
    },
  };
  const { container } = render(
    <PVServiceProvider service={new LostService()}>
      <ScreenRenderer screen={screen} />
    </PVServiceProvider>
  );
  const el = container.querySelector<HTMLElement>(`[data-node-id="${node.id}"]`)!;
  return { node: el, cue: el.querySelector<HTMLElement>(':scope > [data-canopy-link-cue]') };
}

describe('on a screen', () => {
  it("a lost vertical caLinearGauge's cue stands past its right-aligned labels (tests w-232)", () => {
    const props: Record<string, PropertyValue> = {
      pv: 'ACM:TEST:AO',
      minValue: 0,
      maxValue: 1000,
      foregroundColor: '#000000',
      fillMode: 'zero',
      scaleDivisions: 5,
      scaleMinorDivisions: 5,
      barOutlineColor: '#000000',
      gaugeFormat: '%.0f',
    };
    const { node, cue } = draw({
      id: 'w',
      type: 'pv-tank',
      props,
      geometry: { x: 20, y: 20, width: 71, height: 261 },
    } as WidgetNode);
    expect(node.getAttribute('data-pv-state')).toBe('disconnected');
    const box = node.querySelector<HTMLElement>('[data-canopy-cue-box]');
    expect(box).not.toBeNull();
    expect(cue!.style.left).toBe(box!.style.left);
    expect(cue!.style.width).toBe(box!.style.width);
    expect(parseFloat(cue!.style.left) + parseFloat(cue!.style.width)).toBeGreaterThan(71);
  });

  it("a lost readout keeps the cue on its box's outermost pixel", () => {
    const { cue } = draw({
      id: 'w',
      type: 'pv-label',
      props: { pv: 'M:A' },
      geometry: { x: 20, y: 20, width: 120, height: 30 },
    } as WidgetNode);
    expect([cue!.style.left, cue!.style.top, cue!.style.width, cue!.style.height]).toEqual([
      '0px',
      '0px',
      '120px',
      '30px',
    ]);
  });
});

// A channel each test sets: connected or lost, and changed while drawn.
class SwitchService implements PVService {
  readonly isConnected = true;
  private readonly live = new Set<string>();
  private readonly listeners = new Map<string, PVListener>();
  private data(name: string): PVData {
    return this.live.has(name)
      ? { ...DISCONNECTED_PV, connected: true, value: 1 }
      : { ...DISCONNECTED_PV };
  }
  set(name: string, connected: boolean): void {
    if (connected) this.live.add(name);
    else this.live.delete(name);
    this.listeners.get(name)?.(this.data(name));
  }
  subscribe(name: string, listener: PVListener): () => void {
    this.listeners.set(name, listener);
    listener(this.data(name));
    return () => this.listeners.delete(name);
  }
  put(): void {}
  getSnapshot(name: string): PVData | undefined {
    return this.data(name);
  }
  connect(): void {}
  disconnect(): void {}
}

// Adjoining lost nodes, read-only or not, show one cue line at a seam
// (multisoftpv's columns of calc readouts, 70 x 20 on a 20 px pitch; tests'
// byte cells; object_quad's pairs). caQtDM draws no cue: a doubled line, or
// none, would be CANOPY's alone.
// - Boxes that meet: the left (upper) node's line is the seam, the right
//   (lower) one cuts its side along the part its neighbour's line covers.
// - Boxes that overlap by a pixel share the row: the node drawn on top keeps
//   its line there, as its face hides the other's (tests w-425 over w-448).
// - The cut never takes a corner: the stack's outer cue runs unbroken.
describe('adjoining lost nodes share one cue line', () => {
  /** Lost readouts at `boxes` ([x, y, w, h], in drawing order); `live` names those connected. */
  function drawAll(boxes: Record<string, [number, number, number, number]>, live: string[] = []) {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element
    ) {
      const b = boxes[(this as HTMLElement).getAttribute('data-node-id') ?? ''];
      return b ? rectAt(...b) : rectAt(0, 0, 0, 0);
    });
    const service = new SwitchService();
    for (const id of live) service.set(`M:${id}`, true);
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
        children: Object.entries(boxes).map(
          ([id, [x, y, width, height]]) =>
            ({
              id,
              type: 'pv-label',
              props: { pv: `M:${id}` },
              geometry: { x, y, width, height },
            }) as WidgetNode
        ),
      },
    };
    const { container } = render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={screen} />
      </PVServiceProvider>
    );
    const cueOf = (id: string) =>
      container.querySelector<HTMLElement>(`[data-node-id="${id}"] > [data-canopy-link-cue]`);
    return { cueOf, service, rect };
  }

  /** The clip of a w x h cue that cuts its top along [a, b] (x) and its left along [c, d] (y). */
  const cut = (w: number, h: number, top?: [number, number], left?: [number, number]) =>
    `polygon(${[
      '0px 0px',
      ...(top ? [`${top[0]}px 0px`, `${top[0]}px 1px`, `${top[1]}px 1px`, `${top[1]}px 0px`] : []),
      `${w}px 0px`,
      `${w}px ${h}px`,
      `0px ${h}px`,
      ...(left
        ? [`0px ${left[1]}px`, `1px ${left[1]}px`, `1px ${left[0]}px`, `0px ${left[0]}px`]
        : []),
    ].join(', ')})`;

  it('stacked readouts that meet: the lower one cuts its top between its corners', () => {
    const { cueOf, rect } = drawAll({
      a: [70, 40, 70, 20],
      b: [70, 60, 70, 20],
      c: [70, 80, 70, 20],
    });
    try {
      expect(cueOf('a')!.style.clipPath).toBe('');
      expect(cueOf('b')!.style.clipPath).toBe(cut(70, 20, [1, 69]));
      expect(cueOf('c')!.style.clipPath).toBe(cut(70, 20, [1, 69]));
    } finally {
      rect.mockRestore();
    }
  });

  it('side by side that meet: the right one cuts its left between its corners', () => {
    const { cueOf, rect } = drawAll({ a: [10, 10, 20, 110], b: [30, 10, 20, 110] });
    try {
      expect(cueOf('a')!.style.clipPath).toBe('');
      expect(cueOf('b')!.style.clipPath).toBe(cut(20, 110, undefined, [1, 109]));
    } finally {
      rect.mockRestore();
    }
  });

  it('overlapping by a pixel: the node drawn on top keeps its line on the shared row', () => {
    // The lower one drawn last (tests w-448 under w-425): its face hides the
    // upper one's bottom line, so it keeps its top.
    const last = drawAll({ a: [0, 0, 200, 51], b: [50, 50, 60, 20] });
    try {
      expect(last.cueOf('b')!.style.clipPath).toBe('');
    } finally {
      last.rect.mockRestore();
      cleanup();
    }
    // The upper one drawn last: its line lies over the lower one's top row.
    const first = drawAll({ b: [50, 50, 60, 20], a: [0, 0, 200, 51] });
    try {
      expect(first.cueOf('b')!.style.clipPath).toBe(cut(60, 20, [1, 59]));
      expect(first.cueOf('a')!.style.clipPath).toBe('');
    } finally {
      first.rect.mockRestore();
    }
  });

  it('edges of different lengths: the cut is the part the neighbour covers, never a corner', () => {
    const { cueOf, rect } = drawAll({
      // A short one over a long one: the long one cuts only under it.
      a: [50, 0, 60, 50],
      b: [0, 50, 200, 20],
      // Two side by side over one: their lines together cover it, corner to corner.
      c: [0, 100, 100, 50],
      d: [100, 100, 100, 50],
      e: [0, 150, 200, 20],
      // A long one over a short one: the short one cuts all of its top.
      f: [250, 0, 140, 50],
      g: [300, 50, 40, 20],
    });
    try {
      expect(cueOf('b')!.style.clipPath).toBe(cut(200, 20, [50, 110]));
      expect(cueOf('e')!.style.clipPath).toBe(cut(200, 20, [1, 199]));
      expect(cueOf('d')!.style.clipPath).toBe(cut(100, 50, undefined, [1, 49]));
      expect(cueOf('g')!.style.clipPath).toBe(cut(40, 20, [1, 39]));
    } finally {
      rect.mockRestore();
    }
  });

  it('overlapping by a pixel: the node drawn under cuts its line where the one on top keeps it', () => {
    // modbus w-012 (500, 21 wide) under w-013 (520), drawn after it: one cue
    // paint on the shared column, w-013's; w-012 cuts its right side there.
    const side = drawAll({ a: [500, 30, 21, 111], b: [520, 30, 20, 111] });
    try {
      expect(side.cueOf('b')!.style.clipPath).toBe('');
      expect(side.cueOf('a')!.style.clipPath).toBe(
        'polygon(0px 0px, 21px 0px, 21px 1px, 20px 1px, 20px 110px, 21px 110px, 21px 111px, 0px 111px)'
      );
    } finally {
      side.rect.mockRestore();
      cleanup();
    }
    // tests w-425 under w-448: the camera cuts its bottom row under the group.
    const stack = drawAll({ a: [0, 0, 200, 51], b: [50, 50, 60, 20] });
    try {
      expect(stack.cueOf('a')!.style.clipPath).toBe(
        'polygon(0px 0px, 200px 0px, 200px 51px, 110px 51px, 110px 50px, 50px 50px, 50px 51px, 0px 51px)'
      );
    } finally {
      stack.rect.mockRestore();
    }
  });

  it('keeps its whole cue against a gap or a live neighbour', () => {
    const { cueOf, rect } = drawAll(
      {
        c: [100, 10, 40, 20],
        d: [100, 32, 40, 20],
        e: [200, 10, 40, 20],
        f: [200, 30, 40, 20],
      },
      ['e']
    );
    try {
      expect(cueOf('d')!.style.clipPath).toBe('');
      expect(cueOf('e')).toBeNull();
      expect(cueOf('f')!.style.clipPath).toBe('');
    } finally {
      rect.mockRestore();
    }
  });

  it('the lower one draws its whole cue again once the upper one is connected, and cuts it once lost', () => {
    const { cueOf, service, rect } = drawAll({ a: [70, 40, 70, 20], b: [70, 60, 70, 20] });
    try {
      expect(cueOf('b')!.style.clipPath).toBe(cut(70, 20, [1, 69]));
      act(() => service.set('M:a', true));
      expect(cueOf('a')).toBeNull();
      expect(cueOf('b')!.style.clipPath).toBe('');
      act(() => service.set('M:a', false));
      expect(cueOf('b')!.style.clipPath).toBe(cut(70, 20, [1, 69]));
    } finally {
      rect.mockRestore();
    }
  });
});
