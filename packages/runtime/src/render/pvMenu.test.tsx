// @vitest-environment jsdom
// The right-click menu of a node's channels: which channels it offers, what
// its entries hand to the host, and how a node with several channels picks one.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { DISCONNECTED_PV, MockPVService } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import {
  COPY_CSV_LABEL,
  PASTE_CSV_LABEL,
  WriteGate,
  registerBuiltinWidgets,
} from '@slaclab/canopy-screen-widgets';
import type { WriteGateService, WriteRequest } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';
import { ActionHostContext } from '../actions/ActionHostContext.js';
import type { ActionHost } from '../actions/ActionHostContext.js';
import { pvMenuChannels } from './pvMenu.js';

let service: MockPVService;

beforeAll(() => {
  registerBuiltinWidgets();
});

beforeEach(() => {
  service = new MockPVService();
  service.connect();
});

afterEach(() => {
  cleanup();
  service.disconnect();
  vi.restoreAllMocks();
});

function makeHost(extra: Partial<ActionHost> = {}): ActionHost {
  return {
    resolveManifest: () => null,
    navigate: vi.fn(),
    openWindow: vi.fn(),
    close: vi.fn(),
    showError: vi.fn(),
    ...extra,
  };
}

function correlationHost() {
  let x: string | null = null;
  return {
    x: () => x,
    pickX: vi.fn((pv: string) => {
      x = pv;
    }),
    plotY: vi.fn<(pv: string) => void>(),
  };
}

function node(id: string, type: string, props: Record<string, PropertyValue>): WidgetNode {
  return { id, type, props, geometry: { x: 10, y: 10, width: 100, height: 30 } };
}

function show(children: WidgetNode[], host: ActionHost): ReactNode {
  const doc: ScreenJSON = {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'top',
    metadata: {
      title: 'top',
      source: { type: 'hand-authored' },
      size: { width: 400, height: 300 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: 400, height: 300 },
      geometry: { x: 0, y: 0, width: 400, height: 300 },
      children,
    },
  };
  return (
    <PVServiceProvider service={service}>
      <ActionHostContext.Provider value={host}>
        <ScreenRenderer screen={doc} />
      </ActionHostContext.Provider>
    </PVServiceProvider>
  );
}

const wrapper = (id: string) => document.querySelector(`[data-node-id="${id}"]`) as HTMLElement;
const item = (name: string | RegExp) => screen.getByRole('menuitem', { name });

const CURVES = ['X', 'Y', 'Sum', 'Q', 'Phase'].map((name) => ({
  name,
  y_channel: `BPM:1:${name}`,
}));

describe('pvMenuChannels', () => {
  it('names a channel by what it is to the widget', () => {
    expect(pvMenuChannels('pv-label', { pv: 'A:RB' })).toEqual([
      { name: 'A:RB', label: 'Readback' },
    ]);
    expect(pvMenuChannels('pv-text-input', { pv: 'A:SP' })).toEqual([
      { name: 'A:SP', label: 'Setpoint' },
    ]);
    expect(pvMenuChannels('pv-led', { pv: 'A:ON' })).toEqual([{ name: 'A:ON', label: 'Status' }]);
  });

  it('puts the readback of a button before its command', () => {
    expect(pvMenuChannels('pv-button', { pv: 'A:CMD', readbackPV: 'A:STATE' })).toEqual([
      { name: 'A:STATE', label: 'Readback' },
      { name: 'A:CMD', label: 'Command' },
    ]);
  });

  it('names a plotted channel by its curve', () => {
    expect(pvMenuChannels('waveform-plot', { curves: CURVES }).map((c) => c.label)).toEqual([
      'X',
      'Y',
      'Sum',
      'Q',
      'Phase',
    ]);
  });

  it("leaves out the screen's own channels and lists a repeated one once", () => {
    expect(
      pvMenuChannels('pv-text-input', { pv: 'loc://entry<VString>("")', targetPV: 'A:SP' })
    ).toEqual([{ name: 'A:SP', label: 'Setpoint' }]);
    expect(pvMenuChannels('pv-button', { pv: 'A:CMD', readbackPV: 'A:CMD' })).toHaveLength(1);
    expect(pvMenuChannels('pv-label', { pv: 'formula://sum' })).toEqual([]);
  });
});

describe('channel right-click menu', () => {
  it('shows the channel and copies its name', () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const host = makeHost({ pvInfo: () => ({ description: 'Quadrupole current', alarmHigh: 90 }) });
    render(show([node('rb', 'pv-label', { pv: 'A:RB' })], host));

    expect(fireEvent.contextMenu(wrapper('rb'))).toBe(false);
    const menu = screen.getByRole('menu');
    expect(within(menu).getByText('A:RB')).toBeTruthy();
    expect(within(menu).getByText('Quadrupole current')).toBeTruthy();
    expect(within(menu).getByText(/alarm above 90/)).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();

    fireEvent.click(item('Copy PV name'));
    expect(writeText).toHaveBeenCalledWith('A:RB');
    expect(screen.queryByRole('menu')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('keeps the browser menu with Shift, and on a node with no machine channel', () => {
    render(
      show(
        [
          node('rb', 'pv-label', { pv: 'A:RB' }),
          node('entry', 'pv-text-input', { pv: 'loc://entry<VString>("")' }),
        ],
        makeHost()
      )
    );

    expect(fireEvent.contextMenu(wrapper('rb'), { shiftKey: true })).toBe(true);
    expect(fireEvent.contextMenu(wrapper('entry'))).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens on an entry field for the channel it will write', () => {
    render(
      show(
        [node('entry', 'pv-text-input', { pv: 'loc://entry<VString>("")', targetPV: 'A:SP' })],
        makeHost()
      )
    );

    expect(fireEvent.contextMenu(wrapper('entry'))).toBe(false);
    expect(within(screen.getByRole('menu')).getByText('A:SP')).toBeTruthy();
  });

  it('hands the channel to the plots', () => {
    const host = makeHost({ plotPVs: vi.fn(), addToPlot: vi.fn(), pvDetails: vi.fn() });
    render(show([node('rb', 'pv-label', { pv: 'A:RB' })], host));

    fireEvent.contextMenu(wrapper('rb'));
    fireEvent.click(item('Plot history'));
    expect(host.plotPVs).toHaveBeenCalledWith(['A:RB']);

    fireEvent.contextMenu(wrapper('rb'));
    fireEvent.click(item('Add to history plot'));
    expect(host.addToPlot).toHaveBeenCalledWith('A:RB');

    fireEvent.contextMenu(wrapper('rb'));
    fireEvent.click(item('PV details…'));
    expect(host.pvDetails).toHaveBeenCalledWith('A:RB');
  });

  it('picks an X on one channel and plots another against it', () => {
    const correlation = correlationHost();
    render(
      show(
        [node('a', 'pv-label', { pv: 'A:RB' }), node('b', 'pv-label', { pv: 'B:RB' })],
        makeHost({ correlation })
      )
    );

    fireEvent.contextMenu(wrapper('a'));
    expect(item(/Correlation: add as Y/)).toHaveProperty('disabled', true);
    fireEvent.click(item(/Correlation: use as X/));
    expect(correlation.pickX).toHaveBeenCalledWith('A:RB');
    // The pick is shown; the menu stays open and its own channel cannot be the Y.
    expect(item(/Correlation: use as X/).textContent).toContain('picked');
    expect(item(/Correlation: add as Y/)).toHaveProperty('disabled', true);
    fireEvent.keyDown(window, { key: 'Escape' });

    fireEvent.contextMenu(wrapper('b'));
    expect(item(/Correlation: plot against/).textContent).toContain('A:RB');
    fireEvent.click(item(/Correlation: plot against/));
    expect(correlation.plotY).toHaveBeenCalledWith('B:RB');
  });

  it('marks only the picked channel, and unmarks it when another is picked', () => {
    render(show([node('plot', 'waveform-plot', { curves: CURVES })], makeHost()));
    fireEvent.contextMenu(wrapper('plot'));
    const borders = () => screen.getAllByRole('tab').map((tab) => tab.style.borderColor);
    const [picked, plain] = borders();
    expect(plain).not.toBe('');
    expect(picked).not.toBe(plain);
    fireEvent.click(screen.getAllByRole('tab')[1]!);
    expect(borders()).toEqual([plain, picked, plain]);
  });

  it('acts on the channel the switcher picks', () => {
    const host = makeHost({ plotPVs: vi.fn() });
    render(show([node('plot', 'waveform-plot', { curves: CURVES })], host));

    fireEvent.contextMenu(wrapper('plot'));
    const tabs = () => screen.getAllByRole('tab');
    // Five channels: two chips and the overflow.
    expect(tabs().map((tab) => tab.textContent)).toEqual(['X', 'Y', '3 more ▾']);
    expect(within(screen.getByTestId('canopy-pv-menu-head')).getByText('BPM:1:X')).toBeTruthy();

    fireEvent.click(tabs()[1]!);
    expect(within(screen.getByTestId('canopy-pv-menu-head')).getByText('BPM:1:Y')).toBeTruthy();

    fireEvent.click(tabs()[2]!);
    fireEvent.click(item(/Phase/));
    expect(tabs()[2]!.textContent).toBe('Phase ▾');
    fireEvent.click(item('Plot history'));
    expect(host.plotPVs).toHaveBeenCalledWith(['BPM:1:Phase']);

    fireEvent.contextMenu(wrapper('plot'));
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(within(screen.getByTestId('canopy-pv-menu-head')).getByText('BPM:1:Phase')).toBeTruthy();
    fireEvent.click(item('Plot history of all 5'));
    expect(host.plotPVs).toHaveBeenLastCalledWith(CURVES.map((curve) => curve.y_channel));
  });
});

// --- a waveform table's Copy/Paste rows -----------------------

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

const TABLE_PV = 'DEV:TBL';
const TABLE = { pv: TABLE_PV, rows: 2, columns: 2 };
const EDITABLE = { ...TABLE, editable: true };

function waveform(writable = true): Partial<PVData> {
  return { value: [1, 2, 3, 4], valueKind: 'waveform', writable };
}

function showTables(
  children: WidgetNode[],
  data: Record<string, Partial<PVData>>,
  options: { writesOff?: boolean; resolveScreen?: (file: string) => Promise<ScreenJSON> } = {}
) {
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
  if (options.writesOff === true) {
    gate.writes = () => ({ disabled: true, reason: 'Writes are off for this screen' });
  }
  const tables = new FixedService(data);
  const host = makeHost();
  const doc: ScreenJSON = {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'top',
    metadata: {
      title: 'top',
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
  render(
    <PVServiceProvider service={tables}>
      <ActionHostContext.Provider value={host}>
        <WriteGate.Provider value={gate}>
          <ScreenRenderer
            screen={doc}
            {...(options.resolveScreen ? { resolveScreen: options.resolveScreen } : {})}
          />
        </WriteGate.Provider>
      </ActionHostContext.Provider>
    </PVServiceProvider>
  );
  return { requests, tables, host };
}

const tableNode = (props: Record<string, PropertyValue>) => ({
  ...node('tbl', 'waveform-table', props),
  geometry: { x: 10, y: 10, width: 200, height: 80 },
});

/** Stubs the clipboard: `readText` gives `pasted`; returns both spies. */
function stubClipboard(pasted = '') {
  const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
  const readText = vi.fn(() => Promise.resolve(pasted));
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText, readText } });
  return { writeText, readText };
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

const queryItem = (name: string) => screen.queryByRole('menuitem', { name });

describe("a waveform table's Copy and Paste rows", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('Copy is always offered and copies the cells as CSV; a read-only table offers no Paste', async () => {
    const { writeText } = stubClipboard();
    showTables([tableNode(TABLE)], { [TABLE_PV]: waveform() });
    expect(fireEvent.contextMenu(wrapper('tbl'))).toBe(false);
    expect(queryItem(PASTE_CSV_LABEL)).toBeNull();
    fireEvent.click(item(COPY_CSV_LABEL));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0]![0]).toMatch(/^1,2\r?\n3,4/);
  });

  it('Paste is offered while the table is writable and writes the clipboard through the table', async () => {
    const { readText } = stubClipboard('10,20\n30,40');
    const { requests, tables } = showTables([tableNode(EDITABLE)], { [TABLE_PV]: waveform() });
    fireEvent.contextMenu(wrapper('tbl'));
    expect(item(COPY_CSV_LABEL)).toBeTruthy();
    fireEvent.click(item(PASTE_CSV_LABEL));
    await flush();
    expect(readText).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(requests).toEqual([
        {
          pv: TABLE_PV,
          elements: [
            { index: 0, value: 10 },
            { index: 1, value: 20 },
            { index: 2, value: 30 },
            { index: 3, value: 40 },
          ],
        },
      ])
    );
    expect(tables.puts).toEqual([]);
  });

  it('no Paste while the table is inert (writes off): Copy only, nothing written', async () => {
    stubClipboard('10,20\n30,40');
    const { requests } = showTables(
      [tableNode(EDITABLE)],
      { [TABLE_PV]: waveform() },
      { writesOff: true }
    );
    fireEvent.contextMenu(wrapper('tbl'));
    expect(item(COPY_CSV_LABEL)).toBeTruthy();
    expect(queryItem(PASTE_CSV_LABEL)).toBeNull();
    await flush();
    expect(requests).toEqual([]);
  });

  it('no Paste on a channel served writable: false: Copy only, nothing written', async () => {
    stubClipboard('10,20\n30,40');
    const { requests, tables } = showTables([tableNode(EDITABLE)], {
      [TABLE_PV]: waveform(false),
    });
    fireEvent.contextMenu(wrapper('tbl'));
    expect(item(COPY_CSV_LABEL)).toBeTruthy();
    expect(queryItem(PASTE_CSV_LABEL)).toBeNull();
    await flush();
    expect(requests).toEqual([]);
    expect(tables.puts).toEqual([]);
  });

  it('two instances of one screen share node ids: each Paste writes only its own channel', async () => {
    stubClipboard('10,20\n30,40');
    const inner: ScreenJSON = {
      schemaVersion: '1.0',
      kind: 'screen',
      id: 'panel',
      metadata: {
        title: 'panel',
        source: { type: 'hand-authored' },
        size: { width: 200, height: 100 },
      },
      macros: [{ name: 'P', default: 'UNSET' }],
      root: {
        id: 'p-root',
        type: 'absolute-canvas',
        props: {},
        geometry: { x: 0, y: 0, width: 200, height: 100 },
        children: [tableNode({ ...EDITABLE, pv: '${P}:TBL' })],
      },
    } as ScreenJSON;
    const embed = (id: string, p: string, y: number): WidgetNode => ({
      id,
      type: 'embedded-display',
      props: { file: 'panel.screen.json', macros: { P: p } },
      geometry: { x: 0, y, width: 200, height: 100 },
    });
    const { requests } = showTables(
      [embed('e-a', 'A', 0), embed('e-b', 'B', 120)],
      { 'A:TBL': waveform(), 'B:TBL': waveform() },
      { resolveScreen: () => Promise.resolve(inner) }
    );
    await waitFor(() => expect(document.querySelectorAll('[data-node-id="tbl"]')).toHaveLength(2));
    const second = document.querySelectorAll<HTMLElement>('[data-node-id="tbl"]')[1]!;
    fireEvent.contextMenu(second);
    fireEvent.click(item(PASTE_CSV_LABEL));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]!.pv).toBe('B:TBL');
    await flush();
    expect(requests.map((r) => r.pv)).toEqual(['B:TBL']);
  });
});
