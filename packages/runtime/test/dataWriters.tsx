// The two writers that keep the `readback` role, in renderer tests: an
// `editable` waveform table and a live image that writes its ROI. Their
// channels, a mount with a gate that records the writes, and an operator's
// edit and drag on them.
//
// This harness is test-only and is not part of the published package.

import { act, fireEvent, render } from '@testing-library/react';
import { vi } from 'vitest';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { WriteGate } from '@slaclab/canopy-screen-widgets';
import type { WriteGateService, WriteRequest } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, Rule, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { FormulaSubscriberContext } from '../src/formula.js';
import type { FormulaSubscriber } from '../src/formula.js';
import { ScreenRenderer } from '../src/render/ScreenRenderer.js';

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
class DataService implements PVService {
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

export const TABLE_PV = 'DEV:TBL';
export const ROI_CHANNELS = ['ROI:X', 'ROI:Y', 'ROI:W', 'ROI:H'];
/** Every channel the two writers read, each connected and served writable. */
const DATA: Record<string, Partial<PVData>> = {
  [TABLE_PV]: { value: [1, 2, 3, 4], valueKind: 'waveform', writable: true },
  'CAM:DATA': { value: Array.from({ length: 100 }, (_, i) => i), valueKind: 'waveform' },
  'CAM:W': { value: 10 },
  'CAM:H': { value: 10 },
  ...Object.fromEntries(ROI_CHANNELS.map((c) => [c, { value: 0, writable: true }])),
};

/** An `editable` one of these is a writer. */
export function dataTable(id: string, extra: Record<string, unknown>, rules?: Rule[]): WidgetNode {
  return {
    id,
    type: 'waveform-table',
    props: { pv: TABLE_PV, rows: 2, columns: 2, ...extra } as Record<string, PropertyValue>,
    geometry: { x: 10, y: 10, width: 200, height: 80 },
    ...(rules === undefined ? {} : { rules }),
  } as WidgetNode;
}

/** A live image that writes its ROI, unless `extra` says otherwise. */
export function dataImage(id: string, extra: Record<string, unknown>, rules?: Rule[]): WidgetNode {
  return {
    id,
    type: 'live-image',
    props: {
      pv: 'CAM:DATA',
      widthChannel: 'CAM:W',
      heightChannel: 'CAM:H',
      fit: true,
      roiWriteType: 'corners',
      roiWriteChannels: ROI_CHANNELS,
      ...extra,
    } as Record<string, PropertyValue>,
    geometry: { x: 10, y: 100, width: 164, height: 126 },
    ...(rules === undefined ? {} : { rules }),
  } as WidgetNode;
}

/**
 * Mounts `screen` over {@link DATA} with a gate that records what it is asked
 * to write, and `subscriber` for its rules unless null.
 */
export function mountOverData(screen: ScreenJSON, subscriber: FormulaSubscriber | null = null) {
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
  const data = new DataService(DATA);
  const tree = <ScreenRenderer screen={screen} />;
  render(
    <PVServiceProvider service={data}>
      <WriteGate.Provider value={gate}>
        {subscriber === null ? (
          tree
        ) : (
          <FormulaSubscriberContext.Provider value={subscriber}>
            {tree}
          </FormulaSubscriberContext.Provider>
        )}
      </WriteGate.Provider>
    </PVServiceProvider>
  );
  return { requests, data };
}

export const flushData = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/** Double-clicks the first cell and, if an editor opens, types `9` and presses Enter. */
export async function tryEdit(): Promise<boolean> {
  fireEvent.doubleClick(document.querySelector<HTMLElement>('td[data-cell="0"]')!);
  const input = document.querySelector<HTMLInputElement>('input[data-cell-editor]');
  if (input === null) return false;
  fireEvent.change(input, { target: { value: '9' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await flushData();
  return true;
}

/** Drags across the image's area: press, move, release. */
export async function tryDrag() {
  const area = document.querySelector<HTMLElement>('[data-live-image-area]')!;
  fireEvent.pointerDown(area, { button: 0, clientX: 25, clientY: 35 });
  fireEvent.pointerMove(area, { clientX: 65, clientY: 81 });
  fireEvent.pointerUp(area);
  await flushData();
}

const originalGetContext = HTMLCanvasElement.prototype.getContext;
/** jsdom has no canvas: an image gets no context, and no frame is drawn. */
export function stubCanvas() {
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
}
export function restoreCanvas() {
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  vi.unstubAllGlobals();
}
