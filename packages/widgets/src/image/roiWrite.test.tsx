// The ROI drag of a `live-image` camera: what it writes, and when it writes nothing.
// The drag model is driven with a fake interval timer; the widget through a
// fake write gate. jsdom lays nothing out: the canvas sits at 0,0, so a
// pointer at clientX 25 with a scale of 10 is image x 2.5.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import type { WriteGateService, WriteOutcome, WriteRequest } from '../writeGate/types.js';
import type { GatedWriteResult } from '../writeGate/useGatedWrite.js';

if (typeof window.PointerEvent === 'undefined') {
  class PointerEventPolyfill extends MouseEvent {
    readonly pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
    }
  }
  window.PointerEvent = PointerEventPolyfill as unknown as typeof PointerEvent;
}

interface Channel {
  connected: boolean;
  value: unknown;
  writable?: boolean | null;
}
let pvs: Record<string, Channel> = {};
const puts: Record<string, unknown[]> = {};

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (name?: string) => ({
    address: name ?? '',
    put: (v: unknown) => (puts[name ?? ''] ??= []).push(v),
    ...(pvs[name ?? ''] ?? { connected: false, value: undefined }),
  }),
}));

const {
  RoiDrag,
  roiValues,
  roiWriteRule,
  wroteAll,
  ROI_CHANNELS_MISMATCH_REASON,
  ROI_WRITE_PERIOD_MS,
} = await import('./roiWrite.js');
const { LiveImage } = await import('./LiveImage.js');
const { WriteGate } = await import('../writeGate/WriteGate.js');
const { NOT_WRITABLE_REASON } = await import('../writeGate/useGatedWrite.js');
const { CHANNEL_NOT_CONNECTED_REASON, CHANNEL_NOT_NAMED_REASON } =
  await import('../writeGate/useGatedWrites.js');
const { NOT_WRITABLE_ATTR } = await import('../writeGate/inert.js');
type RoiDragHost = import('./roiWrite.js').RoiDragHost;
type RoiValues = import('./roiWrite.js').RoiValues;

const P = (x: number, y: number) => ({ x, y });

// ---------------------------------------------------------------------------
// The values per type
// ---------------------------------------------------------------------------

describe('the values a drag writes, per type and drag direction', () => {
  // Every direction from P1 (2, 3): to the lower right, upper right, lower left, upper left.
  const P1 = P(2, 3);
  const DIRECTIONS = [
    { name: 'down-right', p2: P(6.5, 8) },
    { name: 'up-right', p2: P(6.5, 1) },
    { name: 'down-left', p2: P(0.5, 8) },
    { name: 'up-left', p2: P(0.5, 1) },
  ];

  for (const d of DIRECTIONS) {
    it(`corners, ${d.name}: P1 then P2, not normalised`, () => {
      expect(roiValues('corners', P1, d.p2)).toEqual([2, 3, d.p2.x, d.p2.y]);
    });
    it(`upper-left-lower-right, ${d.name}: min x, min y, max x, max y`, () => {
      expect(roiValues('upper-left-lower-right', P1, d.p2)).toEqual([
        Math.min(2, d.p2.x),
        Math.min(3, d.p2.y),
        Math.max(2, d.p2.x),
        Math.max(3, d.p2.y),
      ]);
    });
    it(`center-size, ${d.name}: centre and |w|, |h|`, () => {
      expect(roiValues('center-size', P1, d.p2)).toEqual([
        (2 + d.p2.x) / 2,
        (3 + d.p2.y) / 2,
        Math.abs(d.p2.x - 2),
        Math.abs(d.p2.y - 3),
      ]);
    });
  }

  it('fractional and unclamped: a pointer outside the image keeps its coordinates', () => {
    expect(roiValues('corners', P(-1.25, 2), P(120.5, -3))).toEqual([-1.25, 2, 120.5, -3]);
  });

  it('without a width or a height, upper-left-lower-right is no region; the others are', () => {
    for (const p2 of [P1, P(2, 9), P(9, 3)])
      expect(roiValues('upper-left-lower-right', P1, p2)).toBeNull();
    expect(roiValues('corners', P1, P1)).toEqual([2, 3, 2, 3]);
    expect(roiValues('corners', P1, P(9, 3))).toEqual([2, 3, 9, 3]);
    expect(roiValues('center-size', P1, P1)).toEqual([2, 3, 0, 0]);
    expect(roiValues('center-size', P1, P(9, 3))).toEqual([5.5, 3, 7, 0]);
  });
});

// ---------------------------------------------------------------------------
// The rule
// ---------------------------------------------------------------------------

describe('which ROI props write', () => {
  const FOUR = ['A', 'B', 'C', 'D'];

  it('corners, upper-left-lower-right and center-size write with four named channels', () => {
    for (const t of ['corners', 'upper-left-lower-right', 'center-size']) {
      expect(roiWriteRule({ roiWriteType: t, roiWriteChannels: FOUR })).toEqual({
        kind: 'writes',
        type: t,
        channels: FOUR,
      });
    }
  });

  it('no type, or none, is no writer', () => {
    expect(roiWriteRule({ roiWriteChannels: FOUR })).toEqual({ kind: 'none' });
    expect(roiWriteRule({ roiWriteType: 'none', roiWriteChannels: FOUR })).toEqual({
      kind: 'none',
    });
  });

  it('simple view is no writer, whatever the type', () => {
    expect(
      roiWriteRule({ roiWriteType: 'corners', roiWriteChannels: FOUR, simpleView: true })
    ).toEqual({ kind: 'none' });
  });

  it('a point type writes nothing', () => {
    expect(roiWriteRule({ roiWriteType: 'point', roiWriteChannels: ['A', 'B'] })).toEqual({
      kind: 'refused',
      reason: ROI_CHANNELS_MISMATCH_REASON,
    });
    expect(roiWriteRule({ roiWriteType: 'point', roiWriteChannels: FOUR }).kind).toBe('refused');
  });

  it("a channel count other than the type's writes nothing", () => {
    for (const list of [[], ['A', 'B', 'C'], [...FOUR, 'E']]) {
      expect(roiWriteRule({ roiWriteType: 'corners', roiWriteChannels: list })).toEqual({
        kind: 'refused',
        reason: ROI_CHANNELS_MISMATCH_REASON,
      });
    }
    expect(roiWriteRule({ roiWriteType: 'corners' }).kind).toBe('refused');
  });

  it('a blank entry writes nothing', () => {
    expect(
      roiWriteRule({ roiWriteType: 'corners', roiWriteChannels: ['A', ' ', 'C', 'D'] })
    ).toEqual({ kind: 'refused', reason: CHANNEL_NOT_NAMED_REASON });
  });

  it('an unknown type writes nothing', () => {
    expect(roiWriteRule({ roiWriteType: 'ellipse', roiWriteChannels: FOUR }).kind).toBe('refused');
  });
});

// ---------------------------------------------------------------------------
// The drag's timing
// ---------------------------------------------------------------------------

interface Sent {
  values: readonly (number | string | boolean)[];
  quiet: boolean;
}

type WriteType = 'corners' | 'upper-left-lower-right' | 'center-size';

function fakeHost(opts: { asks?: boolean; type?: WriteType | null } = {}) {
  const sent: Sent[] = [];
  const markers: (RoiValues | null)[] = [];
  const state = {
    asks: opts.asks ?? false,
    type: (opts.type === undefined ? 'corners' : opts.type) as WriteType | null,
    result: [] as GatedWriteResult,
  };
  const host: RoiDragHost = {
    writeType: () => state.type,
    willAsk: () => state.asks,
    write: async (values, o) => {
      sent.push({ values: [...values], quiet: o?.quiet === true });
      return state.result;
    },
    showMarker: (values) => markers.push(values),
  };
  return { host, sent, markers, state };
}

const CONFIRMED: WriteOutcome = {
  outcome: 'confirmed',
  row: 'confirmed',
  code: null,
  status: null,
  detail: '',
  coalesced: false,
};

describe('drag timing', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const tick = (n = 1) => vi.advanceTimersByTime(ROI_WRITE_PERIOD_MS * n);

  it('a press without a drag writes nothing, on any tick or on release', () => {
    const f = fakeHost();
    const d = new RoiDrag(f.host);
    d.press(P(1, 1));
    tick(5);
    d.release();
    expect(f.sent).toEqual([]);
    expect(f.markers).toEqual([]);
  });

  it('a move to the press point itself is no drag', () => {
    const f = fakeHost();
    const d = new RoiDrag(f.host);
    d.press(P(1, 1));
    d.move(P(1, 1));
    tick(2);
    d.release();
    expect(f.sent).toEqual([]);
  });

  it('a press followed by a timer tick before any move writes nothing', () => {
    const f = fakeHost();
    const d = new RoiDrag(f.host);
    // An earlier drag left its corner behind.
    d.press(P(1, 1));
    d.move(P(5, 5));
    d.release();
    f.sent.length = 0;
    // The next press, then the timer, before the pointer moves: never P1 with the old P2.
    d.press(P(2, 2));
    tick();
    expect(f.sent).toEqual([]);
    d.move(P(3, 4));
    tick();
    expect(f.sent).toEqual([{ values: [2, 2, 3, 4], quiet: true }]);
  });

  it('not asking, at most one quiet run per 200 ms while the rectangle changed, then the final on release', () => {
    const f = fakeHost();
    const d = new RoiDrag(f.host);
    d.press(P(1, 1));
    d.move(P(2, 2));
    d.move(P(3, 3));
    expect(f.sent).toEqual([]);
    tick();
    expect(f.sent).toEqual([{ values: [1, 1, 3, 3], quiet: true }]);
    // Unchanged: no run on the next ticks.
    tick(3);
    expect(f.sent).toHaveLength(1);
    d.move(P(4, 3));
    d.move(P(5, 3));
    tick();
    expect(f.sent).toEqual([
      { values: [1, 1, 3, 3], quiet: true },
      { values: [1, 1, 5, 3], quiet: true },
    ]);
    d.move(P(6, 7));
    d.release();
    expect(f.sent.at(-1)).toEqual({ values: [1, 1, 6, 7], quiet: false });
    expect(f.sent).toHaveLength(3);
    // The timer stopped with the release.
    tick(5);
    expect(f.sent).toHaveLength(3);
  });

  describe.each([false, true])('upper-left-lower-right, asking %s', (asks) => {
    const settled = () => vi.advanceTimersByTimeAsync(0);
    const drag = () => {
      const f = fakeHost({ asks, type: 'upper-left-lower-right' });
      f.state.result = [CONFIRMED, CONFIRMED, CONFIRMED, CONFIRMED];
      return { f, d: new RoiDrag(f.host) };
    };

    it.each([
      ['no height', P(9, 1)],
      ['no width', P(1, 9)],
    ])('a drag with %s writes nothing and leaves no marker', async (_, to) => {
      const { f, d } = drag();
      d.press(P(1, 1));
      d.move(to);
      tick(3);
      d.release();
      await settled();
      expect(f.sent).toEqual([]);
      expect(f.markers.at(-1)).toBeNull();
    });

    it('a drag that starts straight writes from when it has a size', () => {
      const { f, d } = drag();
      d.press(P(1, 1));
      d.move(P(9, 1));
      tick();
      expect(f.sent).toEqual([]);
      d.move(P(9, 5));
      tick();
      expect(f.sent).toEqual(asks ? [] : [{ values: [1, 1, 9, 5], quiet: true }]);
      d.release();
      expect(f.sent.at(-1)).toEqual({ values: [1, 1, 9, 5], quiet: false });
    });

    it('a drag that ends with no size leaves the last region written, and its marker', async () => {
      const { f, d } = drag();
      d.press(P(1, 1));
      d.move(P(9, 5));
      tick();
      d.move(P(9, 1));
      tick();
      d.release();
      await settled();
      const wrote: Sent[] = asks ? [] : [{ values: [1, 1, 9, 5], quiet: true }];
      expect(f.sent).toEqual(wrote);
      expect(f.markers.at(-1)).toEqual(asks ? null : [1, 1, 9, 5]);
    });
  });

  it('asking (willAsk), one run on release only', () => {
    const f = fakeHost({ asks: true });
    const d = new RoiDrag(f.host);
    d.press(P(1, 1));
    d.move(P(2, 2));
    tick(3);
    d.move(P(8, 9));
    tick(3);
    expect(f.sent).toEqual([]);
    d.release();
    expect(f.sent).toEqual([{ values: [1, 1, 8, 9], quiet: false }]);
  });

  it('the last-sent memory is cleared at pointer-down', () => {
    const f = fakeHost();
    const d = new RoiDrag(f.host);
    d.press(P(1, 1));
    d.move(P(3, 3));
    tick();
    d.release();
    // The same rectangle again: its quiet run is sent again.
    d.press(P(1, 1));
    d.move(P(3, 3));
    tick();
    expect(f.sent.map((s) => s.quiet)).toEqual([true, false, true]);
  });

  it('a cancelled pointer ends the drag without a final run', () => {
    const f = fakeHost({ asks: true });
    const d = new RoiDrag(f.host);
    d.press(P(1, 1));
    d.move(P(3, 3));
    d.cancel();
    d.release();
    tick(3);
    expect(f.sent).toEqual([]);
  });

  it('a ROI that does not write now starts no drag and writes nothing', () => {
    const f = fakeHost({ type: null });
    const d = new RoiDrag(f.host);
    d.press(P(1, 1));
    d.move(P(3, 3));
    tick(2);
    d.release();
    expect(f.sent).toEqual([]);
    expect(d.active).toBe(false);
  });

  it('turning inert mid-drag stops the runs, read at each gesture', () => {
    const f = fakeHost();
    const d = new RoiDrag(f.host);
    d.press(P(1, 1));
    d.move(P(3, 3));
    f.state.type = null;
    tick(2);
    d.release();
    expect(f.sent).toEqual([]);
    expect(f.markers.at(-1)).toBeNull();
  });

  it('the marker follows the drag; a final run that wrote nothing removes it', async () => {
    const f = fakeHost({ asks: true });
    f.state.result = 'declined';
    const d = new RoiDrag(f.host);
    d.press(P(1, 1));
    d.move(P(3, 3));
    expect(f.markers).toEqual([[1, 1, 3, 3]]);
    d.release();
    await Promise.resolve();
    await Promise.resolve();
    expect(f.markers.at(-1)).toBeNull();
  });

  it('a final run that wrote keeps the marker', async () => {
    const f = fakeHost({ asks: true });
    f.state.result = [CONFIRMED, CONFIRMED, CONFIRMED, CONFIRMED];
    const d = new RoiDrag(f.host);
    d.press(P(1, 1));
    d.move(P(3, 3));
    d.release();
    await Promise.resolve();
    await Promise.resolve();
    expect(f.markers).toEqual([[1, 1, 3, 3]]);
  });

  it('wroteAll: only a run that sent every write', () => {
    expect(wroteAll('passthrough')).toBe(true);
    expect(wroteAll('skipped')).toBe(false);
    expect(wroteAll('declined')).toBe(false);
    expect(wroteAll([])).toBe(false);
    expect(wroteAll([CONFIRMED, { ...CONFIRMED, outcome: 'refused' }])).toBe(false);
    expect(wroteAll([CONFIRMED, { ...CONFIRMED, outcome: 'unconfirmed' }])).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// The widget: simple view, one act, the marker, not writable, inert
// ---------------------------------------------------------------------------

const Camera = LiveImage as React.FC<WidgetRendererProps>;
const CHANNELS = ['ROI:X', 'ROI:Y', 'ROI:W', 'ROI:H'];
const ROI = {
  pv: 'CAM:DATA',
  widthChannel: 'CAM:W',
  heightChannel: 'CAM:H',
  fit: true,
  roiWriteType: 'corners',
  roiWriteChannels: CHANNELS,
};
// A 10 × 10 frame fitted in a 100 × 100 area: scale 10.
const LAYOUT = { x: 0, y: 0, width: 164, height: 126 };

let runs: { writes: WriteRequest[]; quiet: boolean }[] = [];
let confirms = false;
let answer: (writes: readonly WriteRequest[]) => readonly WriteOutcome[] | 'declined' = (w) =>
  w.map(() => CONFIRMED);
const LIVE = Object.freeze({ disabled: false, reason: null });
const gate: WriteGateService = {
  confirmWrites: () => confirms,
  writes: () => LIVE,
  subscribeWrites: () => () => {},
  run: async (writes, options) => {
    runs.push({ writes: [...writes], quiet: options?.quiet === true });
    return answer(writes) as never;
  },
};

const originalGetContext = HTMLCanvasElement.prototype.getContext;
beforeEach(() => {
  pvs = {
    'CAM:DATA': { connected: true, value: Array.from({ length: 100 }, (_, i) => i) },
    'CAM:W': { connected: true, value: 10 },
    'CAM:H': { connected: true, value: 10 },
  };
  for (const c of CHANNELS) pvs[c] = { connected: true, value: 0, writable: true };
  for (const k of Object.keys(puts)) delete puts[k];
  runs = [];
  confirms = false;
  answer = (w) => w.map(() => CONFIRMED);
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => {
  cleanup();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  vi.unstubAllGlobals();
});

const BASE = {
  id: 'cam',
  layout: LAYOUT,
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function show(props: Record<string, unknown>) {
  const r = render(
    <WriteGate.Provider value={gate}>
      <Camera {...BASE} props={props} />
    </WriteGate.Provider>
  );
  const area = r.container.querySelector('[data-live-image-area]') as HTMLElement;
  return { ...r, area };
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/** Press at (x1, y1), move to (x2, y2), release; display pixels. */
async function drag(area: HTMLElement, x1: number, y1: number, x2: number, y2: number) {
  fireEvent.pointerDown(area, { button: 0, clientX: x1, clientY: y1 });
  fireEvent.pointerMove(area, { clientX: x2, clientY: y2 });
  fireEvent.pointerUp(area);
  await flush();
}

const marker = (c: HTMLElement) => c.querySelector('[data-roi-marker="write"]');

describe('the ROI drag in the widget', () => {
  it('confirm on, one run of all four channels on release, values in image coordinates', async () => {
    confirms = true;
    const { area } = show(ROI);
    await drag(area, 25, 35, 65.5, 81);
    expect(runs).toEqual([
      {
        writes: [
          { pv: 'ROI:X', value: 2.5 },
          { pv: 'ROI:Y', value: 3.5 },
          { pv: 'ROI:W', value: 6.55 },
          { pv: 'ROI:H', value: 8.1 },
        ],
        quiet: false,
      },
    ]);
  });

  it('center-size in the widget writes the centre and the size', async () => {
    const { area } = show({ ...ROI, roiWriteType: 'center-size' });
    await drag(area, 60, 60, 20, 40);
    expect(runs.at(-1)!.writes.map((w) => w.value)).toEqual([4, 5, 4, 2]);
  });

  it('under a CSS zoom around the widget, the ROI and the readout are the pixel under the pointer', async () => {
    // The viewer's fit-width zoom scales the screen by a CSS transform: the
    // canvas drawn 100 × 100 (scale 10) renders 120 × 120 at 10,20, so image
    // x 2.5 is at clientX 10 + 2.5 × 12 = 40 (offset/scale alone would say 3).
    confirms = true;
    const { area, container } = show(ROI);
    const canvas = container.querySelector('canvas')!;
    canvas.getBoundingClientRect = () =>
      ({
        left: 10,
        top: 20,
        width: 120,
        height: 120,
        right: 130,
        bottom: 140,
        x: 10,
        y: 20,
      }) as DOMRect;
    fireEvent.pointerDown(area, { button: 0, clientX: 10 + 4.5 * 12, clientY: 20 + 2.5 * 12 });
    // Pixel (4, 2) of the 0..99 ramp holds 24 (offset/scale alone would read (5, 3)).
    expect(container.querySelector('[data-readout]')!.textContent).toBe('(4,2,24)');
    fireEvent.pointerMove(area, { clientX: 10 + 6.55 * 12, clientY: 20 + 8.1 * 12 });
    fireEvent.pointerUp(area);
    await flush();
    const values = runs.at(-1)!.writes.map((w) => w.value as number);
    expect(values[0]).toBeCloseTo(4.5, 9);
    expect(values[1]).toBeCloseTo(2.5, 9);
    expect(values[2]).toBeCloseTo(6.55, 9);
    expect(values[3]).toBeCloseTo(8.1, 9);
  });

  it('a press without a drag writes nothing', async () => {
    const { area } = show(ROI);
    fireEvent.pointerDown(area, { button: 0, clientX: 20, clientY: 20 });
    fireEvent.pointerUp(area);
    await flush();
    expect(runs).toEqual([]);
  });

  it('declined, nothing written and no marker left', async () => {
    confirms = true;
    answer = () => 'declined';
    const { area, container } = show(ROI);
    await drag(area, 10, 10, 50, 50);
    expect(runs).toHaveLength(1);
    expect(puts).toEqual({});
    expect(marker(container)).toBeNull();
  });

  it('refused by the gate, no marker left', async () => {
    answer = (w) => w.map(() => ({ ...CONFIRMED, outcome: 'refused' as const }));
    const { area, container } = show(ROI);
    await drag(area, 10, 10, 50, 50);
    expect(marker(container)).toBeNull();
  });

  it('after release the written ROI stays drawn as the green write marker', async () => {
    const { area, container } = show({ ...ROI, roiWriteMarker: 'box' });
    await drag(area, 10, 20, 50, 60);
    const m = marker(container);
    expect(m).not.toBeNull();
    const rect = m!.querySelector('rect')!;
    expect(rect.getAttribute('stroke')).toBe('#00ff00');
    expect([
      rect.getAttribute('x'),
      rect.getAttribute('y'),
      rect.getAttribute('width'),
      rect.getAttribute('height'),
    ]).toEqual(['10', '20', '40', '40']);
  });

  it('simple view ignores the mouse and writes nothing', async () => {
    const { area } = show({ ...ROI, simpleView: true });
    await drag(area, 10, 10, 50, 50);
    expect(runs).toEqual([]);
    expect(area.getAttribute('aria-disabled')).toBeNull();
  });

  it('one channel served writable: false, the ROI is inert with the not-allowed cue and writes none', async () => {
    pvs['ROI:W'] = { connected: true, value: 0, writable: false };
    const { area } = show(ROI);
    expect(area.getAttribute('aria-disabled')).toBe('true');
    expect(area.getAttribute('title')).toBe(NOT_WRITABLE_REASON);
    expect(area.getAttribute(NOT_WRITABLE_ATTR)).toBe('true');
    await drag(area, 10, 10, 50, 50);
    expect(runs).toEqual([]);
    expect(puts).toEqual({});
  });

  it('one channel disconnected, the ROI is inert and writes none', async () => {
    delete pvs['ROI:Y'];
    const { area } = show(ROI);
    expect(area.getAttribute('title')).toBe(CHANNEL_NOT_CONNECTED_REASON);
    await drag(area, 10, 10, 50, 50);
    expect(runs).toEqual([]);
    expect(puts).toEqual({});
  });

  it('a point type writes nothing', async () => {
    const { area } = show({ ...ROI, roiWriteType: 'point', roiWriteChannels: ['ROI:X', 'ROI:Y'] });
    expect(area.getAttribute('title')).toBe(ROI_CHANNELS_MISMATCH_REASON);
    await drag(area, 10, 10, 50, 50);
    expect(runs).toEqual([]);
    expect(puts).toEqual({});
  });

  it("a channel count other than the type's writes nothing", async () => {
    const { area } = show({ ...ROI, roiWriteChannels: CHANNELS.slice(0, 3) });
    await drag(area, 10, 10, 50, 50);
    expect(runs).toEqual([]);
    expect(puts).toEqual({});
  });

  it('writesBlockedReason without a write type renders inert, unfaded, and writes nothing', async () => {
    const { area } = show({
      ...ROI,
      roiWriteType: undefined,
      writesBlockedReason: 'Read-only in this conversion',
    });
    expect(area.getAttribute('aria-disabled')).toBe('true');
    expect(area.getAttribute('title')).toBe('Read-only in this conversion');
    await drag(area, 10, 10, 50, 50);
    expect(runs).toEqual([]);
  });

  it('enabled false makes the ROI inert', async () => {
    const { area } = show({ ...ROI, enabled: false });
    expect(area.getAttribute('aria-disabled')).toBe('true');
    await drag(area, 10, 10, 50, 50);
    expect(runs).toEqual([]);
  });

  it('a camera without a write type is no writer: no inert cue, no focus stop', () => {
    const { area } = show({ ...ROI, roiWriteType: undefined });
    expect(area.getAttribute('aria-disabled')).toBeNull();
    expect(area.hasAttribute('tabindex')).toBe(false);
  });

  it('all-local channels are put directly, each its value', async () => {
    const local = ['loc://x', 'loc://y', 'loc://w', 'loc://h'];
    for (const c of local) pvs[c] = { connected: true, value: 0 };
    const { area } = show({ ...ROI, roiWriteChannels: local });
    await drag(area, 10, 10, 50, 50);
    expect(runs).toEqual([]);
    expect(puts).toEqual({ 'loc://x': [1], 'loc://y': [1], 'loc://w': [5], 'loc://h': [5] });
  });
});
