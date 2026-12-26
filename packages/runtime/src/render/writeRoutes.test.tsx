// Every route by which a screen writes (a click on a node's actions, one a
// dialog confirms, a widget's own write, a press and its release, a staged
// value and its Apply, a pick from the right-click menu), on nodes that carry
// a write password: each asks for the node's password before anything is
// sent, every write goes through the one write gate (nothing through the PV
// service), and a write on one bit names the bit, its word computed from the
// channel's value when the gate sends it. The channel's other bits change
// while the prompt is open, so a word computed at the click would show.

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { WriteGate, registerBuiltinWidgets, valueToSend } from '@slaclab/canopy-screen-widgets';
import type { WriteGateService, WriteRequest } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';
import { ActionHostContext } from '../actions/ActionHostContext.js';

beforeAll(() => {
  registerBuiltinWidgets();
});
afterEach(cleanup);

const HASH = {
  algorithm: 'sha-256',
  salt: '012bc6799943663ba590f80a501991b8',
  digest: '83dec332b79b0643a902f6720757b62eea0482a9ea87a5453bb4b5389c52e0f3',
} as unknown as PropertyValue;

/** The word on W when the screen draws, and after the prompt has been open. */
const AT_CLICK = 0b1000;
const AT_SEND = 0b1100;

/** Channels with fixed values as the widgets see them; puts are recorded. */
class FixedService implements PVService {
  readonly isConnected = true;
  readonly puts: string[] = [];
  private readonly values: Record<string, number>;
  constructor(values: Record<string, number>) {
    this.values = values;
  }
  private data(pv: string): PVData | undefined {
    return pv in this.values
      ? { ...DISCONNECTED_PV, connected: true, value: this.values[pv]!, valueKind: 'scalar' }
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

/**
 * The one write gate: it logs each password asked for (by the node's label)
 * and each write it sends, computed from the channel's value at that moment
 * (`valueToSend`, as the viewer's gate does). The prompt answers yes after
 * another bit of W has changed.
 */
function recordingGate() {
  const log: string[] = [];
  const requests: WriteRequest[] = [];
  const machine: Record<string, number> = { W: AT_CLICK, SP: 1, RESET: 0 };
  const gate: WriteGateService = {
    confirmWrites: () => false,
    run: async (writes, options) => {
      const all = [...writes, ...(options?.tail ? await options.tail : [])];
      for (const w of all) {
        requests.push(w);
        log.push(`send ${w.pv}=${String(valueToSend(w, machine[w.pv]))}`);
      }
      return all.map(() => ({
        outcome: 'confirmed' as const,
        row: 'confirmed' as const,
        code: null,
        status: null,
        detail: '',
        coalesced: false,
      }));
    },
    askPassword: async (request) => {
      log.push(`ask ${request.dialog?.label ?? '?'}`);
      machine.W = AT_SEND;
      return true;
    },
  };
  return { gate, log, requests };
}

function node(id: string, type: string, props: Record<string, unknown>, y: number): WidgetNode {
  return {
    id,
    type,
    props: { ...props, writePasswordHash: HASH } as Record<string, PropertyValue>,
    geometry: { x: 10, y, width: 120, height: 30 },
  };
}

function doc(children: WidgetNode[]): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'routes',
    metadata: {
      title: 'routes',
      source: { type: 'hand-authored' },
      size: { width: 400, height: 400 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 400 },
      children,
    },
  };
}

function show(nodes: WidgetNode[]) {
  const { gate, log, requests } = recordingGate();
  const service = new FixedService({ W: AT_CLICK, SP: 1, RESET: 0 });
  const host = {
    resolveManifest: () => null,
    navigate: () => {},
    openWindow: () => {},
    close: () => {},
    showError: (text: string) => void log.push(`error ${text}`),
  };
  render(
    <PVServiceProvider service={service}>
      <ActionHostContext.Provider value={host}>
        <WriteGate.Provider value={gate}>
          <ScreenRenderer screen={doc(nodes)} />
        </WriteGate.Provider>
      </ActionHostContext.Provider>
    </PVServiceProvider>
  );
  return { log, requests, service };
}

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

interface Route {
  name: string;
  nodes: WidgetNode[];
  act(): Promise<void>;
  /** What the gate saw, in order. */
  log: string[];
}

const ROUTES: Route[] = [
  {
    name: "a click on a node's actions",
    nodes: [
      node(
        'reset',
        'regular-button',
        { label: 'Reset', actions: [{ type: 'write_pv', pvName: 'RESET', value: 1 }] },
        10
      ),
    ],
    act: async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    },
    log: ['ask Reset', 'send RESET=1'],
  },
  {
    name: 'a click whose writes a dialog confirms',
    nodes: [
      node(
        'reset',
        'regular-button',
        {
          label: 'Reset',
          confirmWrites: true,
          actions: [{ type: 'write_pv', pvName: 'RESET', value: 1 }],
        },
        10
      ),
    ],
    act: async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    },
    log: ['ask Reset', 'send RESET=1'],
  },
  {
    name: "a widget's own write: a toggle on one bit",
    nodes: [node('bit', 'pv-button', { pv: 'W', bit: 1, buttonType: 'toggle', label: 'Bit' }, 10)],
    act: async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Bit' }));
    },
    log: ['ask Bit', `send W=${AT_SEND | 0b10}`],
  },
  {
    name: 'a press and its release: a push button on one bit',
    nodes: [
      node(
        'push',
        'pv-button',
        { pv: 'W', bit: 0, buttonType: 'push', pressValue: 1, releaseValue: 0, label: 'Push' },
        10
      ),
    ],
    act: async () => {
      const button = screen.getByRole('button', { name: 'Push' });
      fireEvent.pointerDown(button, { pointerId: 1 });
      fireEvent.pointerUp(window, { pointerId: 1 });
    },
    log: ['ask Push', `send W=${AT_SEND | 1}`, `send W=${AT_SEND}`],
  },
  {
    name: 'a staged value, then its Apply',
    nodes: [
      node('sp', 'pv-text-input', { pv: 'SP', stage: 'set', label: 'Setpoint' }, 10),
      node(
        'apply',
        'regular-button',
        { label: 'Apply', actions: [{ type: 'apply_staged', scope: 'set' }] },
        60
      ),
    ],
    act: async () => {
      const input = document.querySelector('[data-node-id="sp"] input') as HTMLInputElement;
      fireEvent.change(input, { target: { value: '2.5' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      await waitFor(() => expect(document.querySelector('[data-staged="true"]')).not.toBeNull());
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    },
    log: ['ask Setpoint', 'ask Apply', 'send SP=2.5'],
  },
  {
    name: 'a pick from the right-click menu',
    nodes: [
      node(
        'menu',
        'regular-button',
        {
          label: 'Menu',
          actionsOn: 'menu',
          actions: [{ type: 'write_pv', pvName: 'RESET', value: 1, description: 'Reset' }],
        },
        10
      ),
    ],
    act: async () => {
      fireEvent.contextMenu(document.querySelector('[data-node-id="menu"]')!);
      fireEvent.click(screen.getByRole('menuitem', { name: 'Reset' }));
    },
    log: ['ask Reset', 'send RESET=1'],
  },
];

describe('every route to a write', () => {
  it.each(ROUTES)('$name: password first, then the gate, a bit computed at send', async (r) => {
    const { log, requests, service } = show(r.nodes);
    await r.act();
    await waitFor(() => expect(log).toEqual(r.log));
    await flush();
    expect(log).toEqual(r.log);
    // Nothing reached the channel except through the gate.
    expect(service.puts).toEqual([]);
    // A bit control hands the gate the bit, never a word computed earlier.
    for (const w of requests.filter((w) => w.pv === 'W')) {
      expect(w.bit).toBeDefined();
      expect(w.value).toBeUndefined();
    }
  });

  it('a node whose password cannot be asked for is inert and says why', () => {
    const service = new FixedService({ RESET: 0 });
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc([
            node(
              'reset',
              'regular-button',
              { label: 'Reset', actions: [{ type: 'write_pv', pvName: 'RESET', value: 1 }] },
              10
            ),
          ])}
        />
      </PVServiceProvider>
    );
    const wrapper = document.querySelector('[data-node-id="reset"]')!;
    expect(wrapper.getAttribute('aria-disabled')).toBe('true');
    expect(wrapper.getAttribute('title')).toMatch(/password/);
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(service.puts).toEqual([]);
  });
});
