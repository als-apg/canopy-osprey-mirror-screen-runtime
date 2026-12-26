// A node's `writesBlockedReason` makes its write-bearing actions inert with the
// sentence, on any channel (loc:// included), and leaves actions that write
// nothing alone. Rendered end to end, a page sender (`selectsPage`) switches
// its target's page while writes are off and while its own writes are blocked.
// A `reload_display` counts as a write (it restarts the screen), and a macro
// chooser, whose choice reloads the screen, follows the same rule.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { WriteGate, registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { WriteGateService, WriteRequest } from '@slaclab/canopy-screen-widgets';

type WritesState = ReturnType<NonNullable<WriteGateService['writes']>>;
import type { MacroValues, PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';
import { READ_ONLY_BAND } from './readOnlyFrame.js';
import { ActionHostContext } from '../actions/ActionHostContext.js';
import {
  ROI_CHANNELS,
  TABLE_PV,
  dataImage,
  dataTable,
  mountOverData,
  restoreCanvas,
  stubCanvas,
  tryDrag,
  tryEdit,
} from '../../test/dataWriters.js';

beforeAll(() => {
  registerBuiltinWidgets();
});
afterEach(cleanup);

const REASON = 'This control sits on a page caQtDM hides; its write is refused.';
const WRITES_OFF: WritesState = { disabled: true, reason: 'Writes are off for this screen' };

class FixedService implements PVService {
  readonly isConnected = true;
  readonly puts: string[] = [];
  private readonly values: Record<string, number>;
  constructor(values: Record<string, number>) {
    this.values = values;
  }
  private data(pv: string): PVData | undefined {
    return pv in this.values
      ? { ...DISCONNECTED_PV, connected: true, value: this.values[pv]! }
      : undefined;
  }
  subscribe(pv: string, listener: PVListener): () => void {
    const data = this.data(pv);
    if (data) listener(data);
    return () => {};
  }
  put(pv: string, value: number | string | boolean): void {
    this.puts.push(`${pv}=${String(value)}`);
  }
  getSnapshot(pv: string): PVData | undefined {
    return this.data(pv);
  }
  connect(): void {}
  disconnect(): void {}
}

function recordingGate(writes?: WritesState) {
  const requests: WriteRequest[] = [];
  const refused: string[] = [];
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
    refused: (text) => void refused.push(text),
  };
  if (writes !== undefined) gate.writes = () => writes;
  return { gate, requests, refused };
}

function node(
  id: string,
  type: string,
  props: Record<string, unknown>,
  y: number,
  height = 30
): WidgetNode {
  return {
    id,
    type,
    props: props as Record<string, PropertyValue>,
    geometry: { x: 10, y, width: 160, height },
  };
}

function page(id: string, text: string): WidgetNode {
  return {
    id,
    type: 'group',
    props: { layoutMode: 'absolute' },
    geometry: { x: 10, y: 50, width: 300, height: 150 },
    children: [
      {
        id: `${id}-l`,
        type: 'text-label',
        props: { text },
        geometry: { x: 15, y: 60, width: 120, height: 20 },
      },
    ],
  };
}

function stack(count: number): WidgetNode {
  return {
    id: 'stack',
    type: 'tabs',
    props: { tabs: Array.from({ length: count }, () => ''), tabHeight: 0 },
    geometry: { x: 10, y: 200, width: 300, height: 200 },
    children: Array.from({ length: count }, (_, i) => page(`p${i}`, `stack page ${i}`)),
  };
}

function doc(children: WidgetNode[]): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'blocked',
    metadata: {
      title: 'blocked',
      source: { type: 'hand-authored' },
      size: { width: 400, height: 500 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 500 },
      children,
    },
  };
}

function show(nodes: WidgetNode[], writes?: WritesState, macros?: MacroValues) {
  const { gate, requests, refused } = recordingGate(writes);
  const service = new FixedService({ 'SIM:MODE': 0, 'SIM:GO': 0, 'loc://x': 0 });
  const reload = vi.fn<(macros?: MacroValues) => void>();
  const host = {
    resolveManifest: () => null,
    navigate: () => {},
    openWindow: () => {},
    close: () => {},
    showError: () => {},
    reload,
  };
  render(
    <PVServiceProvider service={service}>
      <ActionHostContext.Provider value={host}>
        <WriteGate.Provider value={gate}>
          <ScreenRenderer screen={doc(nodes)} {...(macros ? { macros } : {})} />
        </WriteGate.Provider>
      </ActionHostContext.Provider>
    </PVServiceProvider>
  );
  return { requests, refused, service, reload };
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/** The stack page that shows, by its label; null when none does. */
function stackPage(): number | null {
  const found = Array.from(document.querySelectorAll('span'))
    .map((el) => /^stack page (\d+)$/.exec(el.textContent ?? ''))
    .filter((m): m is RegExpExecArray => m !== null);
  return found.length === 1 ? Number(found[0]![1]) : null;
}

describe('writesBlockedReason on a node with actions', () => {
  it('a node action that writes is inert with the reason, on a loc:// channel too', async () => {
    const { requests, service } = show([
      node(
        'set',
        'regular-button',
        {
          label: 'Set',
          writesBlockedReason: REASON,
          actions: [{ type: 'write_pv', pvName: 'loc://x', value: 1 }],
        },
        10
      ),
    ]);
    const wrapper = document.querySelector('[data-node-id="set"]')!;
    expect(wrapper.getAttribute('aria-disabled')).toBe('true');
    expect(wrapper.getAttribute('title')).toBe(REASON);
    const button = screen.getByRole('button', { name: 'Set' });
    expect(button.getAttribute('title')).toBe(REASON);
    fireEvent.click(button);
    await flush();
    expect(service.puts).toEqual([]);
    expect(requests).toEqual([]);
  });

  it('a machine write action is inert with the reason ahead of writes off', () => {
    show(
      [
        node(
          'set',
          'regular-button',
          {
            label: 'Set',
            writesBlockedReason: REASON,
            actions: [{ type: 'write_pv', pvName: 'SIM:GO', value: 1 }],
          },
          10
        ),
      ],
      WRITES_OFF
    );
    expect(document.querySelector('[data-node-id="set"]')!.getAttribute('title')).toBe(REASON);
  });

  it('actions that write nothing are left alone', () => {
    show([
      node(
        'open',
        'regular-button',
        {
          label: 'Open',
          writesBlockedReason: REASON,
          actions: [{ type: 'open_display', file: 'other.json' }],
        },
        10
      ),
    ]);
    const wrapper = document.querySelector('[data-node-id="open"]')!;
    expect(wrapper.getAttribute('aria-disabled')).toBeNull();
  });
});

describe('a rendered page sender', () => {
  const button = (props: Record<string, unknown>) =>
    node('go', 'pv-button', { pv: 'SIM:GO', label: 'Go', ...props }, 10);

  it('with writes off, a PV button switches the stack and attempts no write', async () => {
    const { requests, refused } = show(
      [button({ selectsPage: { target: 'stack', page: 2 } }), stack(3)],
      WRITES_OFF
    );
    expect(stackPage()).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    await flush();
    expect(stackPage()).toBe(2);
    // As an inert writer makes no write: the gate is not asked, nothing is said.
    expect(requests).toEqual([]);
    expect(refused).toEqual([]);
  });

  it('with writes off, a radio group switches the stack', async () => {
    show(
      [
        node(
          'mode',
          'pv-radio-group',
          { pv: 'SIM:MODE', items: ['A', 'B', 'C'], selectsPage: { target: 'stack' } },
          10,
          90
        ),
        stack(3),
      ],
      WRITES_OFF
    );
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    await flush();
    expect(stackPage()).toBe(1);
  });

  it('a sender with writesBlockedReason still switches, and writes and says nothing', async () => {
    const { requests, refused } = show([
      button({ selectsPage: { target: 'stack', page: 1 }, writesBlockedReason: REASON }),
      stack(3),
    ]);
    const go = screen.getByRole('button', { name: 'Go' });
    // It acts on a click, so it is not announced as disabled.
    expect(go.getAttribute('aria-disabled')).toBeNull();
    expect(go.getAttribute('title')).toBe(
      'This control sits on a page caQtDM hides; its write is refused. This control only switches the page; it writes nothing.'
    );
    fireEvent.click(go);
    fireEvent.click(go);
    await flush();
    expect(stackPage()).toBe(1);
    expect(requests).toEqual([]);
    // As a plain writer with the reason: no message, on no click.
    expect(refused).toEqual([]);
  });
});

describe('writesBlockedReason on a reload and a macro chooser', () => {
  const reloadButton = (extra: Record<string, unknown> = {}) =>
    node(
      'rl',
      'regular-button',
      { label: 'Reload', actions: [{ type: 'reload_display' }], ...extra },
      10
    );
  const chooser = (extra: Record<string, unknown> = {}) =>
    node(
      'mc',
      'macro-chooser',
      {
        macroName: 'NAME',
        entry: 'list',
        choices: ['', 'a', 'b'],
        reloadOnChange: true,
        ...extra,
      },
      60
    );

  it('a reload_display button is inert with the reason and does not reload', async () => {
    const { reload } = show([reloadButton({ writesBlockedReason: REASON })]);
    const wrapper = document.querySelector('[data-node-id="rl"]')!;
    expect(wrapper.getAttribute('aria-disabled')).toBe('true');
    expect(wrapper.getAttribute('title')).toBe(REASON);
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    await flush();
    expect(reload).not.toHaveBeenCalled();
  });

  it('a reload_display button without the reason reloads, also with writes off', async () => {
    const { reload, requests } = show([reloadButton()], WRITES_OFF);
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    await flush();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(requests).toEqual([]);
  });

  // Framed as every control that writes nothing, at full colours: not the
  // browser's faded disabled look (ND-115).
  it('a macro chooser is framed and inert with the reason: no choice, no reload', async () => {
    const { reload } = show([chooser({ writesBlockedReason: REASON })], undefined, { NAME: 'a' });
    const wrapper = document.querySelector('[data-node-id="mc"]')!;
    expect(wrapper.getAttribute('aria-disabled')).toBe('true');
    expect(wrapper.getAttribute('title')).toBe(REASON);
    expect(wrapper.querySelector(':scope > [data-canopy-read-only]')).not.toBeNull();
    const select = wrapper.querySelector('select')!;
    expect(select.disabled).toBe(false);
    expect(select.getAttribute('aria-disabled')).toBe('true');
    expect(select.getAttribute('title')).toBe(REASON);
    fireEvent.change(select, { target: { value: '2' } });
    await flush();
    expect(reload).not.toHaveBeenCalled();
  });

  it('a macro chooser without the reason reloads on a choice, also with writes off', async () => {
    const { reload } = show([chooser()], WRITES_OFF, { NAME: 'a' });
    const select = document.querySelector<HTMLSelectElement>('[data-node-id="mc"] select')!;
    expect(select.disabled).toBe(false);
    fireEvent.change(select, { target: { value: '2' } });
    await flush();
    expect(reload).toHaveBeenCalledWith({ NAME: 'b' });
  });
});

// --- the writers that keep the `readback` role ------------------
// An `editable` waveform table and a live image that writes its ROI are
// writers by their props; a table without `editable` and an image whose ROI
// writes nothing (`roiWriteType: none`, or simple view) are not. Each reads
// `writesBlockedReason` itself: inert with the sentence, drawn unfaded.

const mountData = (nodes: WidgetNode[]) => mountOverData(doc(nodes));

describe('writesBlockedReason on a waveform table or live image', () => {
  beforeEach(stubCanvas);
  afterEach(restoreCanvas);

  const wrapperOf = (id: string) => document.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!;

  it('an editable table: inert with the reason, drawn unfaded, no edit, nothing written', async () => {
    const { requests, data } = mountData([
      dataTable('tbl', { editable: true, writesBlockedReason: REASON }),
    ]);
    const root = document.querySelector<HTMLElement>('[data-widget="waveform-table"]')!;
    expect(root.getAttribute('aria-disabled')).toBe('true');
    expect(root.getAttribute('title')).toBe(REASON);
    expect(['', '1']).toContain(wrapperOf('tbl').style.opacity);
    expect(['', '1']).toContain(root.style.opacity);
    expect(await tryEdit()).toBe(false);
    expect(requests).toEqual([]);
    expect(data.puts).toEqual([]);
  });

  it('a blocked table keeps its cell grid inside the read-only frame', () => {
    mountData([dataTable('tbl', { editable: true, writesBlockedReason: REASON })]);
    const vp = wrapperOf('tbl').querySelector<HTMLElement>('[data-scroll-viewport]')!;
    expect(vp.style.left).toBe(`${READ_ONLY_BAND}px`);
    expect(vp.style.top).toBe(`${READ_ONLY_BAND}px`);
  });

  it('a table that writes fills its box', () => {
    mountData([dataTable('tbl', { editable: true })]);
    const vp = wrapperOf('tbl').querySelector<HTMLElement>('[data-scroll-viewport]')!;
    expect(vp.style.left).toBe('0px');
    expect(vp.style.top).toBe('0px');
  });

  it('a ROI-writing image: inert with the reason, drawn unfaded, no drag, nothing written', async () => {
    const { requests, data } = mountData([dataImage('cam', { writesBlockedReason: REASON })]);
    const area = document.querySelector<HTMLElement>('[data-live-image-area]')!;
    expect(area.getAttribute('aria-disabled')).toBe('true');
    expect(area.getAttribute('title')).toBe(REASON);
    expect(['', '1']).toContain(wrapperOf('cam').style.opacity);
    await tryDrag();
    expect(requests).toEqual([]);
    expect(data.puts).toEqual([]);
    expect(document.querySelector('[data-roi-marker]')).toBeNull();
  });

  it('without the reason, the same two write through the gate', async () => {
    const { requests } = mountData([dataTable('tbl', { editable: true }), dataImage('cam', {})]);
    expect(await tryEdit()).toBe(true);
    await tryDrag();
    expect(requests.map((w) => w.pv)).toEqual([TABLE_PV, ...ROI_CHANNELS]);
  });
});
