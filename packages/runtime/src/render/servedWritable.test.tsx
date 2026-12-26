// The two writers that keep the `readback` role, an `editable`
// waveform table and a ROI-writing live image, rendered end to end with their
// channel served `writable: false`: nothing written, no cell edit and no ROI
// drag, and the not-allowed cue. The same nodes served writable edit and
// drag, so the refusals are the channel's and not the fixture's.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { WriteGate, registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { WriteGateService, WriteRequest } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';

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

/** Serves fixed channels, each with what `data` states over a connected default. */
class FixedService implements PVService {
  readonly isConnected = true;
  readonly puts: string[] = [];
  private readonly data: Record<string, Partial<PVData>>;
  constructor(data: Record<string, Partial<PVData>>) {
    this.data = data;
  }
  private get(pv: string): PVData | undefined {
    const d = this.data[pv];
    return d ? { ...DISCONNECTED_PV, connected: true, ...d } : undefined;
  }
  subscribe(pv: string, listener: PVListener): () => void {
    const d = this.get(pv);
    if (d) listener(d);
    return () => {};
  }
  put(pv: string, value: number | string | boolean): void {
    this.puts.push(`${pv}=${String(value)}`);
  }
  getSnapshot(pv: string): PVData | undefined {
    return this.get(pv);
  }
  connect(): void {}
  disconnect(): void {}
}

/** The not-allowed cue of a channel served `writable: false` (the widgets' `NOT_WRITABLE_ATTR`). */
const NOT_WRITABLE_ATTR = 'data-canopy-not-writable';
const TABLE_PV = 'DEV:TBL';
const ROI_CHANNELS = ['ROI:X', 'ROI:Y', 'ROI:W', 'ROI:H'];

function channels(writable: (pv: string) => boolean): Record<string, Partial<PVData>> {
  const data: Record<string, Partial<PVData>> = {
    [TABLE_PV]: { value: [1, 2, 3, 4], valueKind: 'waveform', writable: writable(TABLE_PV) },
    'CAM:DATA': { value: Array.from({ length: 100 }, (_, i) => i), valueKind: 'waveform' },
    'CAM:W': { value: 10 },
    'CAM:H': { value: 10 },
  };
  for (const c of ROI_CHANNELS) data[c] = { value: 0, writable: writable(c) };
  return data;
}

function table(): WidgetNode {
  return {
    id: 'tbl',
    type: 'waveform-table',
    props: { pv: TABLE_PV, rows: 2, columns: 2, editable: true },
    geometry: { x: 10, y: 10, width: 200, height: 80 },
  };
}

function camera(): WidgetNode {
  return {
    id: 'cam',
    type: 'live-image',
    props: {
      pv: 'CAM:DATA',
      widthChannel: 'CAM:W',
      heightChannel: 'CAM:H',
      fit: true,
      roiWriteType: 'corners',
      roiWriteChannels: ROI_CHANNELS as unknown as PropertyValue,
    },
    geometry: { x: 10, y: 100, width: 164, height: 126 },
  };
}

function doc(children: WidgetNode[]): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'served',
    metadata: {
      title: 'served',
      source: { type: 'hand-authored' },
      size: { width: 400, height: 300 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 300 },
      children,
    },
  };
}

function show(node: WidgetNode, writable: (pv: string) => boolean) {
  const requests: WriteRequest[] = [];
  const gate: WriteGateService = {
    confirmWrites: () => false,
    run: async (w) => {
      requests.push(...w);
      return w.map(() => ({
        outcome: 'confirmed' as const,
        row: 'confirmed' as const,
        code: null,
        status: null,
        detail: '',
        coalesced: false,
      }));
    },
  };
  const service = new FixedService(channels(writable));
  render(
    <PVServiceProvider service={service}>
      <WriteGate.Provider value={gate}>
        <ScreenRenderer screen={doc([node])} />
      </WriteGate.Provider>
    </PVServiceProvider>
  );
  return { requests, service };
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

const cell = (i: number) => document.querySelector<HTMLElement>(`td[data-cell="${i}"]`)!;
const editor = () => document.querySelector('input[data-cell-editor]');
const tableRoot = () => document.querySelector<HTMLElement>('[data-widget="waveform-table"]')!;
const imageArea = () => document.querySelector<HTMLElement>('[data-live-image-area]')!;

async function editCell(i: number, text: string) {
  fireEvent.doubleClick(cell(i));
  const input = editor() as HTMLInputElement | null;
  if (input === null) return;
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await flush();
}

async function drag() {
  const area = imageArea();
  fireEvent.pointerDown(area, { button: 0, clientX: 25, clientY: 35 });
  fireEvent.pointerMove(area, { clientX: 65, clientY: 81 });
  fireEvent.pointerUp(area);
  await flush();
}

const ALL = () => true;
const NOT = (target: string) => (pv: string) => pv !== target;

const originalGetContext = HTMLCanvasElement.prototype.getContext;
beforeAll(() => {
  registerBuiltinWidgets();
});
beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => {
  cleanup();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  vi.unstubAllGlobals();
});

describe('an editable waveform table', () => {
  it('served writable: a cell edit writes its element through the gate', async () => {
    const { requests } = show(table(), ALL);
    await editCell(0, '9');
    expect(requests).toEqual([{ pv: TABLE_PV, element: { index: 0, value: 9 } }]);
  });

  it('served writable: false: no edit, nothing written, the not-allowed cue', async () => {
    const { requests, service } = show(table(), NOT(TABLE_PV));
    fireEvent.doubleClick(cell(0));
    expect(editor()).toBeNull();
    await flush();
    expect(requests).toEqual([]);
    expect(service.puts).toEqual([]);
    expect(tableRoot().getAttribute(NOT_WRITABLE_ATTR)).toBe('true');
    expect(tableRoot().getAttribute('aria-disabled')).toBe('true');
  });
});

describe('a live image that writes its ROI', () => {
  it('served writable: a drag writes the four ROI channels through the gate', async () => {
    const { requests } = show(camera(), ALL);
    await drag();
    expect(requests.map((w) => w.pv)).toEqual(ROI_CHANNELS);
  });

  it('one ROI channel served writable: false: no drag, nothing written, the not-allowed cue', async () => {
    const { requests, service } = show(camera(), NOT('ROI:W'));
    await drag();
    expect(requests).toEqual([]);
    expect(service.puts).toEqual([]);
    expect(document.querySelector('[data-roi-marker]')).toBeNull();
    expect(imageArea().getAttribute(NOT_WRITABLE_ATTR)).toBe('true');
    expect(imageArea().getAttribute('aria-disabled')).toBe('true');
  });
});
