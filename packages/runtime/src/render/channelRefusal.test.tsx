// A plain channel the server refused (Hare's `invalid_pv_name`: the SDK
// delivers it disconnected, with PVData.error "<code>: <message>") says why in
// its node's hover, as a formula's problem does. A more specific hover wins
// (a formula's problem, the read-only reason of a disabled control), and a
// channel that has merely not connected yet, or lost its link without a
// reason, or is connected with a per-update error, gives no such hover.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { FormulaDeclaration, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import type { FormulaSpec, FormulaSubscribeOptions, FormulaSubscriber } from '../formula.js';
import { FormulaError, FormulaSubscriberContext } from '../formula.js';
import { ScreenRenderer } from './ScreenRenderer.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const REASON = 'invalid_pv_name: rejected 1 invalid PV name(s)';
const REFUSED: PVData = { ...DISCONNECTED_PV, error: REASON };

/** Serves each name the data in `data`; a name not in it never answers (pending). */
class StubService implements PVService {
  readonly isConnected = true;
  private readonly listeners = new Map<string, Set<PVListener>>();
  private readonly data: Map<string, PVData>;
  constructor(data: Map<string, PVData>) {
    this.data = data;
  }
  subscribe(name: string, listener: PVListener): () => void {
    let set = this.listeners.get(name);
    if (!set) this.listeners.set(name, (set = new Set()));
    set.add(listener);
    const data = this.data.get(name);
    if (data) listener(data);
    return () => set.delete(listener);
  }
  /** Deliver `data` for `name` to its listeners. */
  emit(name: string, data: PVData): void {
    this.data.set(name, data);
    act(() => {
      for (const listener of this.listeners.get(name) ?? []) listener(data);
    });
  }
  put(): void {}
  getSnapshot(name: string): PVData | undefined {
    return this.data.get(name);
  }
  connect(): void {}
  disconnect(): void {}
}

class Stub implements FormulaSubscriber {
  readonly subscriptions: { spec: FormulaSpec; options: FormulaSubscribeOptions }[] = [];
  subscribe(spec: FormulaSpec, options: FormulaSubscribeOptions): () => void {
    this.subscriptions.push({ spec, options });
    return () => {};
  }
  error(code: string, message: string): void {
    act(() => this.subscriptions[0]!.options.onError?.(new FormulaError(code, message, false)));
  }
}

const FORMULAS: FormulaDeclaration[] = [
  { name: 'calc', kind: 'scalar', expression: '{0} + 1', bindings: { '0': 'GOOD:PV' } },
];

function draw(
  children: WidgetNode[],
  data: Record<string, PVData>,
  formulas: Stub = new Stub()
): { node: (id: string) => HTMLElement; service: StubService } {
  const screen: ScreenJSON = {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: { title: 's', source: { type: 'hand-authored' }, size: { width: 400, height: 300 } },
    macros: [],
    formulas: FORMULAS,
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 300 },
      children,
    },
  };
  const service = new StubService(new Map(Object.entries(data)));
  const { container } = render(
    <PVServiceProvider service={service}>
      <FormulaSubscriberContext.Provider value={formulas}>
        <ScreenRenderer screen={screen} />
      </FormulaSubscriberContext.Provider>
    </PVServiceProvider>
  );
  return {
    node: (id) => container.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!,
    service,
  };
}

const label = (pv: string, extra: Partial<WidgetNode> = {}): WidgetNode =>
  ({
    id: 'r',
    type: 'pv-label',
    props: { pv },
    geometry: { x: 10, y: 10, width: 120, height: 20 },
    ...extra,
  }) as WidgetNode;

const input = (pv: string, props: Record<string, unknown> = {}): WidgetNode =>
  ({
    id: 'w',
    type: 'pv-text-input',
    props: { pv, ...props },
    geometry: { x: 10, y: 40, width: 120, height: 22 },
  }) as WidgetNode;

describe('the hover of a plain channel the server refused', () => {
  it('a readout on a refused channel: disconnected, and the hover gives the reason', () => {
    const { node } = draw([label('bsread://CH')], { 'bsread://CH': REFUSED });
    expect(node('r').getAttribute('data-pv-state')).toBe('disconnected');
    expect(node('r').getAttribute('title')).toBe(REASON);
  });

  it('the reason comes when the refusal does, after the node was pending', () => {
    const { node, service } = draw([label('bsread://CH')], {});
    expect(node('r').getAttribute('title')).toBeNull();
    service.emit('bsread://CH', REFUSED);
    expect(node('r').getAttribute('title')).toBe(REASON);
  });

  it('a channel not yet connected (no data yet): no such hover', () => {
    const { node } = draw([label('SLOW:PV')], {});
    expect(node('r').getAttribute('data-pv-state')).toBe('pending');
    expect(node('r').getAttribute('title')).toBeNull();
  });

  it('a lost channel without a reason: the cue, no hover', () => {
    const { node } = draw([label('LOST:PV')], { 'LOST:PV': { ...DISCONNECTED_PV } });
    expect(node('r').getAttribute('data-pv-state')).toBe('disconnected');
    expect(node('r').getAttribute('title')).toBeNull();
  });

  it('a connected channel with a per-update error: no refusal hover', () => {
    const { node } = draw([label('GOOD:PV')], {
      'GOOD:PV': { ...DISCONNECTED_PV, connected: true, value: 1, severity: 0, error: 'bad read' },
    });
    expect(node('r').getAttribute('title')).toBeNull();
  });

  it("a formula's problem on the same node outranks the refusal", () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const formulas = new Stub();
    const ruled = label('bsread://CH', {
      rules: [
        {
          id: 'r-r',
          name: 'state',
          targetProperty: 'foregroundColor',
          default: '#000000',
          pvs: [{ name: 'formula://calc', trigger: true }],
          conditions: [{ expression: '{0} > 1', value: '#ff0000' }],
        },
      ],
    } as Partial<WidgetNode>);
    const { node } = draw([ruled], { 'bsread://CH': REFUSED }, formulas);
    formulas.error('formula_eval_error', 'division by zero');
    expect(node('r').getAttribute('title')).toBe('formula_eval_error: division by zero');
  });

  it("a disabled control's read-only reason outranks the refusal", () => {
    const readOnly =
      "Read-only: it writes demo://CH, a channel with the prefix 'demo', which CANOPY does not serve";
    const { node } = draw(
      [input('demo://CH', { enabled: false, hoverLabel: readOnly, hoverLabelAlways: true })],
      { 'demo://CH': REFUSED }
    );
    expect(node('w').getAttribute('aria-disabled')).toBe('true');
    expect(node('w').getAttribute('title')).toBe(readOnly);
  });

  it('a writer on a refused channel is inert, and its hover gives the refusal', () => {
    const { node } = draw([input('bsread://CH')], { 'bsread://CH': REFUSED });
    expect(node('w').getAttribute('data-pv-state')).toBe('disconnected');
    const field = node('w').querySelector('input')!;
    expect(field.disabled || field.readOnly).toBe(true);
    expect(node('w').getAttribute('title')).toBe(REASON);
  });
});
