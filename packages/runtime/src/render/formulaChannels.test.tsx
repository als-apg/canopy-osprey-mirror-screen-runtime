// `formula://<name>` widget channels end-to-end through the renderer: the
// screen's formulas (with its effective macros) are subscribed through the
// ambient FormulaSubscriber and the result feeds the widget like a PV value;
// embedded screens evaluate their OWN formulas; mock mode (no Formula Engine) and
// unresolvable names degrade to the disconnected placeholder.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { LocalPVService, MockPVService, RoutedPVService } from '@slaclab/canopy-client';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type {
  FormulaDeclaration,
  PropertyValue,
  ScreenJSON,
  WidgetNode,
} from '@slaclab/canopy-screen-ir';
import byteLabels from '../../../../apps/viewer/e2e/fixtures/drafts/byte-labels.screen.json' with { type: 'json' };
import type { FormulaSpec, FormulaSubscribeOptions, FormulaSubscriber } from '../formula.js';
import { FormulaError, FormulaSubscriberContext } from '../formula.js';
import { createFormulaEngineSubscriber } from '../rules/formulaEngineAdapter.js';
import type { FormulaEngineServiceLike } from '../rules/formulaEngineAdapter.js';
import { createLocalAwareFormulaSubscriber } from '../rules/localFormula.js';
import { ElementChannelsPVService, elementChannelsOf } from './elementChannels.js';
import { ScreenRenderer } from './ScreenRenderer.js';

class StubSubscriber implements FormulaSubscriber {
  readonly subscriptions: { spec: FormulaSpec; options: FormulaSubscribeOptions }[] = [];

  subscribe(spec: FormulaSpec, options: FormulaSubscribeOptions): () => void {
    this.subscriptions.push({ spec, options });
    return () => {};
  }

  push(bindingFragment: string, value: number): void {
    const hit = this.subscriptions.find((s) =>
      Object.values(s.spec.bindings).some((b) => b.includes(bindingFragment))
    );
    if (!hit) throw new Error(`no formula subscription bound to '${bindingFragment}'`);
    act(() => hit.options.onResult(value, { severity: 'NO_ALARM' }));
  }

  error(bindingFragment: string, error: Error): void {
    const hits = this.subscriptions.filter((s) =>
      Object.values(s.spec.bindings).some((b) => b.includes(bindingFragment))
    );
    act(() => hits.at(-1)!.options.onError?.(error));
  }
}

function label(id: string, pv: string, y = 10): WidgetNode {
  return {
    id,
    type: 'pv-label',
    props: { pv },
    geometry: { x: 10, y, width: 120, height: 20 },
  };
}

function screenDoc(
  id: string,
  formulas: FormulaDeclaration[],
  children: WidgetNode[],
  macroDefault?: Record<string, string>
): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id,
    metadata: { title: id, source: { type: 'hand-authored' }, size: { width: 400, height: 300 } },
    macros: Object.entries(macroDefault ?? {}).map(([name, value]) => ({ name, default: value })),
    formulas,
    root: {
      id: `${id}-root`,
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 300 },
      children,
    },
  };
}

// The rvc300-fee shape: EDM `CALC\{100*(A-B)/A}($(DEV):X, $(DEV):Y)`.
const PCT: FormulaDeclaration = {
  name: 'f-001',
  kind: 'scalar',
  expression: '100*(A-B)/A',
  bindings: { A: '${DEV}:GetActualValueRaw', B: '${DEV}:GetPressSetpointRaw' },
};

let pv: MockPVService;
let stub: StubSubscriber;
let warn: MockInstance<(...args: unknown[]) => void>;

beforeAll(() => {
  registerBuiltinWidgets();
});

beforeEach(() => {
  pv = new MockPVService();
  pv.connect();
  stub = new StubSubscriber();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  pv.disconnect();
  warn.mockRestore();
});

function withServices(
  children: ReactNode,
  service: PVService = pv,
  subscriber: FormulaSubscriber | null = stub
) {
  return (
    <PVServiceProvider service={service}>
      <FormulaSubscriberContext.Provider value={subscriber}>
        {children}
      </FormulaSubscriberContext.Provider>
    </PVServiceProvider>
  );
}

// Disconnection is asserted through carbon mode's '---' placeholder (edm mode
// draws EDM's empty outlined box instead; see renderMode.test.tsx).
describe('formula:// widget channels', () => {
  it('evaluates the screen formula with caller macros and shows the result', () => {
    const doc = screenDoc('pct', [PCT], [label('w-040', 'formula://f-001')], { DEV: 'UNSET' });
    render(
      withServices(
        <ScreenRenderer screen={doc} macros={{ DEV: 'DEMO:VAC:GAUGE1' }} renderMode="carbon" />
      )
    );

    expect(screen.getByText('---')).toBeTruthy();
    expect(stub.subscriptions.map((s) => s.spec)).toEqual([
      {
        kind: 'scalar',
        expression: '100*({A}-{B})/{A}',
        bindings: {
          A: 'DEMO:VAC:GAUGE1:GetActualValueRaw',
          B: 'DEMO:VAC:GAUGE1:GetPressSetpointRaw',
        },
      },
    ]);

    stub.push('GetActualValueRaw', (100 * (1.731 - 1.759)) / 1.731);
    expect(screen.getByText('-1.61756')).toBeTruthy();
    expect(screen.queryByText('---')).toBeNull();
  });

  it("formats with the label's authored precision (formula channels carry none)", () => {
    const doc = screenDoc(
      'pct',
      [PCT],
      [
        {
          id: 'w-040',
          type: 'pv-label',
          props: { pv: 'formula://f-001', precision: 3, showUnits: true },
          geometry: { x: 192, y: 172, width: 88, height: 28 },
        },
      ],
      { DEV: 'DEMO:VAC:GAUGE1' }
    );
    render(withServices(<ScreenRenderer screen={doc} />));
    stub.push('GetActualValueRaw', (100 * (1.731 - 1.759)) / 1.731);
    expect(screen.getByText('-1.618')).toBeTruthy();
  });

  it('shares one subscription between widgets reading the same formula', () => {
    const doc = screenDoc(
      'pct',
      [PCT],
      [label('a', 'formula://f-001', 10), label('b', 'formula://f-001', 40)],
      { DEV: 'D' }
    );
    render(withServices(<ScreenRenderer screen={doc} />));
    expect(stub.subscriptions).toHaveLength(1);
    stub.push('D:GetActualValueRaw', 12);
    expect(screen.getAllByText('12')).toHaveLength(2);
  });

  it('embedded screens evaluate their own formulas with their own macros', async () => {
    const child = screenDoc(
      'child',
      [{ name: 'f-001', expression: 'A * 2', bindings: { A: '${P}:CHILD' } }],
      [label('c-lbl', 'formula://f-001')]
    );
    const host = screenDoc(
      'host',
      [{ name: 'f-001', expression: 'A + 1', bindings: { A: '${P}:HOST' } }],
      [
        label('h-lbl', 'formula://f-001'),
        {
          id: 'h-embed',
          type: 'embedded-display',
          props: { file: 'child.screen.json', macros: { P: '${P}:SUB' } },
          geometry: { x: 10, y: 100, width: 300, height: 150 },
        },
      ],
      { P: 'TOP' }
    );
    const resolveScreen = vi.fn().mockResolvedValue(child);
    render(withServices(<ScreenRenderer screen={host} resolveScreen={resolveScreen} />));
    await screen.findByTestId('embedded-screen');
    // The child's channel subscribes in an effect, after the embed is in the DOM.
    await waitFor(() => expect(stub.subscriptions).toHaveLength(2));

    expect(stub.subscriptions.map((s) => s.spec)).toEqual(
      expect.arrayContaining([
        { kind: 'scalar', expression: '{A} + 1', bindings: { A: 'TOP:HOST' } },
        { kind: 'scalar', expression: '{A} * 2', bindings: { A: 'TOP:SUB:CHILD' } },
      ])
    );
    expect(stub.subscriptions).toHaveLength(2);

    stub.push('TOP:HOST', 101);
    stub.push('TOP:SUB:CHILD', 202);
    expect(screen.getByText('101')).toBeTruthy();
    expect(screen.getByText('202')).toBeTruthy();
  });

  it('plain PV channels still read the page PV service', () => {
    const doc = screenDoc('mixed', [PCT], [label('pv', 'DEV:PRESSURE')], { DEV: 'D' });
    const subscribe = vi.spyOn(pv, 'subscribe');
    render(withServices(<ScreenRenderer screen={doc} />));
    expect(subscribe).toHaveBeenCalledWith('DEV:PRESSURE', expect.any(Function), undefined);
    expect(stub.subscriptions).toHaveLength(0);
  });

  it('unknown formula names render disconnected with a warning (no crash)', () => {
    const doc = screenDoc('bad', [PCT], [label('w', 'formula://missing')], { DEV: 'D' });
    render(withServices(<ScreenRenderer screen={doc} renderMode="carbon" />));
    expect(screen.getByText('---')).toBeTruthy();
    expect(screen.queryByTestId('widget-error')).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("'missing'"));
  });

  it('mock mode (no Formula Engine): gateway formulas stay disconnected, loc:// formulas evaluate locally', () => {
    const locals = new LocalPVService();
    locals.connect();
    const page = new RoutedPVService({ 'loc://': locals }, pv);
    const mockSubscriber = createLocalAwareFormulaSubscriber(locals, null);
    const doc = screenDoc(
      'mock',
      [
        PCT,
        {
          name: 'sum',
          expression: 'A + B',
          bindings: { A: 'loc://a?type=int&init=2', B: 'loc://b?type=int&init=3' },
        },
      ],
      [label('pct', 'formula://f-001', 10), label('sum', 'formula://sum', 40)],
      { DEV: 'D' }
    );
    render(withServices(<ScreenRenderer screen={doc} renderMode="carbon" />, page, mockSubscriber));

    expect(screen.getByText('---')).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.queryByTestId('widget-error')).toBeNull();
  });
});

// ── Formula initial values and declared local channels ─────────────────────

const SEEDED: FormulaDeclaration = {
  name: 'calc',
  expression: 'A + 1',
  bindings: { A: 'X:IN' },
  initialValue: 42,
};

function withLocals(doc: ScreenJSON, extra: Partial<Parameters<typeof ScreenRenderer>[0]> = {}) {
  const locals = new LocalPVService();
  locals.connect();
  const page = new RoutedPVService({ 'loc://': locals }, pv);
  const view = render(
    withServices(
      <ScreenRenderer screen={doc} renderMode="carbon" {...extra} />,
      page,
      createLocalAwareFormulaSubscriber(locals, stub)
    )
  );
  return { locals, page, view };
}

describe('a formula initialValue', () => {
  it('shows from the first frame until the first computed answer', () => {
    const doc = screenDoc('seed', [SEEDED], [label('w', 'formula://calc')]);
    render(withServices(<ScreenRenderer screen={doc} renderMode="carbon" />));
    expect(screen.getByText('42')).toBeTruthy();
    expect(screen.queryByText('---')).toBeNull();
    stub.push('X:IN', 3);
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.queryByText('42')).toBeNull();
  });

  it('once answered, a lost input shows the disconnected cue, never the initial value again', () => {
    const doc = screenDoc('seed', [SEEDED], [label('w', 'formula://calc')]);
    render(withServices(<ScreenRenderer screen={doc} renderMode="carbon" />));
    stub.push('X:IN', 3);
    stub.error(
      'X:IN',
      new FormulaError('formula_input_missing', "PVs not available: ['X:IN']", true)
    );
    expect(screen.getByText('---')).toBeTruthy();
    expect(screen.queryByText('42')).toBeNull();
  });

  /** Renders the seeded label through the engine adapter; returns its error sink. */
  function throughEngine() {
    let onError: ((e: { code: string; message: string; retryable?: boolean }) => void) | undefined;
    const engine: FormulaEngineServiceLike = {
      subscribe(_spec, options) {
        onError = options.onError;
        return () => {};
      },
    };
    const doc = screenDoc('seed', [SEEDED], [label('w', 'formula://calc')]);
    const view = render(
      withServices(
        <ScreenRenderer screen={doc} renderMode="carbon" />,
        pv,
        createFormulaEngineSubscriber(engine)
      )
    );
    return {
      view,
      error: (e: { code: string; message: string; retryable?: boolean }) => onError!(e),
    };
  }

  it('an engine error that says nothing of the inputs, before the first answer, keeps it (through the engine adapter)', () => {
    const { error } = throughEngine();
    act(() =>
      error({ code: 'pv_not_buffered', message: 'X:IN not buffered yet', retryable: true })
    );
    expect(screen.getByText('42')).toBeTruthy();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('pv_not_buffered'));
  });

  // Spec README "initialValue": an input without a value is an answer. The
  // formula has no current result, so its reader shows the disconnected cue,
  // not the seed as a live value.
  it('a lost input before the first answer: no initial value, the disconnected cue (through the engine adapter)', () => {
    const { view, error } = throughEngine();
    act(() =>
      error({
        code: 'formula_input_missing',
        message: "PVs not available: ['X:IN']",
        retryable: true,
      })
    );
    expect(screen.queryByText('42')).toBeNull();
    expect(screen.getByText('---')).toBeTruthy();
    const node = view.container.querySelector('[data-node-id="w"]')!;
    expect(node.getAttribute('data-pv-state')).toBe('disconnected');
    expect(node.querySelector(':scope > [data-canopy-link-cue]')).not.toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('formula_input_missing'));
  });
});

/** A paged container of `count` pages, each with a label `<id> page <i>`. */
function pages(id: string, count: number, props: Record<string, PropertyValue>): WidgetNode {
  return {
    id,
    type: 'tabs',
    props: { tabs: Array.from({ length: count }, (_, i) => `${id} ${i}`), ...props },
    geometry: { x: 10, y: 20, width: 300, height: 200 },
    children: Array.from({ length: count }, (_, i) => ({
      id: `${id}-p${i}`,
      type: 'group',
      props: { layoutMode: 'absolute' },
      geometry: { x: 10, y: 50, width: 300, height: 170 },
      children: [
        {
          id: `${id}-p${i}-l`,
          type: 'text-label',
          props: { text: `${id} page ${i}` },
          geometry: { x: 15, y: 60, width: 80, height: 20 },
        },
      ],
    })),
  };
}

/** The page of container `id` that shows, or null when none does. */
function shown(id: string): number | null {
  const found = Array.from(document.body.querySelectorAll('span'))
    .map((el) => new RegExp(`^${id} page (\\d+)$`).exec(el.textContent ?? ''))
    .filter((m): m is RegExpExecArray => m !== null);
  return found.length === 1 ? Number(found[0]![1]) : found.length === 0 ? null : -1;
}

function clickTab(id: string, index: number) {
  fireEvent.click(screen.getByRole('tab', { name: `${id} ${index}`, hidden: true }));
}

describe('a formula initialValue in an embed that remounts', () => {
  it("a remounted embed's change page channel does not switch to the initial value's page", async () => {
    const child = () =>
      screenDoc(
        'child',
        [{ name: 'calc', expression: 'A', bindings: { A: 'X:PAGE' }, initialValue: 2 }],
        [pages('in', 3, { pageChannel: { channel: 'formula://calc', trigger: 'change' } })]
      );
    const resolveScreen = vi.fn(async () => child());
    const holder: WidgetNode = {
      id: 'emb',
      type: 'embedded-display',
      props: { file: 'child.screen.json' },
      geometry: { x: 10, y: 50, width: 300, height: 170 },
    };
    const outer: WidgetNode = {
      ...pages('out', 2, {}),
      children: [pages('out', 2, {}).children![0]!, holder],
    };
    render(
      withServices(
        <ScreenRenderer screen={screenDoc('top', [], [outer])} resolveScreen={resolveScreen} />
      )
    );
    clickTab('out', 1);
    // The initial value selects its page until the formula answers.
    await waitFor(() => expect(shown('in')).toBe(2));
    stub.push('X:PAGE', 1);
    expect(shown('in')).toBe(1);

    clickTab('out', 0);
    clickTab('out', 1);
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'in 0' })).not.toBeNull());
    await waitFor(() => expect(stub.subscriptions).toHaveLength(2));
    expect(shown('in')).toBe(1);
    expect(resolveScreen).toHaveBeenCalledTimes(2);
  });
});

describe('localChannels', () => {
  it("are declared when the screen starts: the screen's init beats a widget's own", () => {
    const doc: ScreenJSON = {
      ...screenDoc('locs', [], [label('w', 'loc://x?type=int&init=9')]),
      localChannels: ['loc://x?type=int&init=5'],
    };
    withLocals(doc);
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.queryByText('9')).toBeNull();
  });

  it('hold their initial value with no widget naming them drawn', () => {
    const doc: ScreenJSON = {
      ...screenDoc('locs', [], []),
      localChannels: ['loc://y?type=int&init=7'],
    };
    const { locals } = withLocals(doc);
    expect(locals.getSnapshot('loc://y')).toMatchObject({ value: 7, connected: true });
  });

  it('a formula over a declared local channel reads its declared value', () => {
    const doc: ScreenJSON = {
      ...screenDoc(
        'locs',
        [{ name: 'twice', expression: 'A * 2', bindings: { A: 'loc://z' }, initialValue: 0 }],
        [label('w', 'formula://twice')]
      ),
      localChannels: ['loc://z?type=int&init=21'],
    };
    withLocals(doc);
    expect(screen.getByText('42')).toBeTruthy();
  });

  it("an embed declares its own at its scope's creation, beating a widget init in it", async () => {
    const child: ScreenJSON = {
      ...screenDoc('child', [], [label('c', 'loc://e?type=int&init=8')]),
      localChannels: ['loc://e?type=int&init=4'],
    };
    const host = screenDoc(
      'host',
      [],
      [
        {
          id: 'h-embed',
          type: 'embedded-display',
          props: { file: 'child.screen.json' },
          geometry: { x: 10, y: 100, width: 300, height: 150 },
        },
      ]
    );
    const { locals } = withLocals(host, { resolveScreen: async () => child });
    await screen.findByTestId('embedded-screen');
    await waitFor(() => expect(screen.getByText('4')).toBeTruthy());
    expect(screen.queryByText('8')).toBeNull();
    expect(locals.getSnapshot('loc://e')).toMatchObject({ value: 4 });
  });

  it('a screen without localChannels declares nothing: an other-format loc:// fixture is unchanged', () => {
    const doc = byteLabels as unknown as ScreenJSON;
    expect(doc.localChannels).toBeUndefined();
    const locals = new LocalPVService();
    locals.connect();
    const subscribe = vi.spyOn(locals, 'subscribe');
    const page = new RoutedPVService({ 'loc://': locals }, pv);
    render(
      withServices(
        <ScreenRenderer screen={doc} />,
        page,
        createLocalAwareFormulaSubscriber(locals, stub)
      )
    );
    const addresses = new Set(subscribe.mock.calls.map(([address]) => address));
    expect(addresses).toEqual(new Set(['loc://bl_bits?type=int&init=5']));
    expect(locals.getSnapshot('loc://bl_bits')).toMatchObject({ value: 5 });
  });
});

// ── A waveform table composed from member channels (elementChannels) ─────────
//
// caQtDM's vector caCalc feeding a soft caWaveTable: the table's array is
// built from the members, element i from member i (caqtdm_lib.cpp:1581-1602,
// 5488-5491), NaN while a member has no number.

class FakeService implements PVService {
  readonly listeners = new Map<string, Set<(data: PVData) => void>>();
  readonly puts: [string, unknown][] = [];
  readonly isConnected = true;

  subscribe(name: string, listener: (data: PVData) => void): () => void {
    let set = this.listeners.get(name);
    if (!set) {
      set = new Set();
      this.listeners.set(name, set);
    }
    set.add(listener);
    listener(DISCONNECTED_PV);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(name);
    };
  }

  emit(name: string, data: Partial<PVData>): void {
    const full: PVData = { ...DISCONNECTED_PV, connected: true, severity: 0, ...data };
    for (const listener of this.listeners.get(name) ?? []) listener(full);
  }

  put(name: string, value: number | string | boolean): void {
    this.puts.push([name, value]);
  }

  getSnapshot(name: string): PVData | undefined {
    return name === 'OTHER' ? { ...DISCONNECTED_PV, value: 9 } : undefined;
  }

  connect(): void {}
  disconnect(): void {}
}

function composed(members: (string | null)[]) {
  const parent = new FakeService();
  const service = new ElementChannelsPVService(parent, 'loc://vec', members);
  const seen: PVData[] = [];
  const release = service.subscribe('loc://vec', (d) => seen.push(d));
  const last = () => seen.at(-1)!;
  return { parent, service, seen, last, release };
}

describe('elementChannels: the composed array', () => {
  it('has one element per entry, null entries included, and is NaN until each member reports', () => {
    const { parent, last } = composed(['A', null, 'B']);
    parent.emit('A', { value: 4 });
    expect(last().connected).toBe(true);
    expect(last().value).toEqual([4, NaN, NaN]);
    parent.emit('B', { value: 2.5 });
    expect(last().value).toEqual([4, NaN, 2.5]);
  });

  it('shows no value before the first member reports', () => {
    const { last, service } = composed(['A', 'B']);
    expect(last()).toBe(DISCONNECTED_PV);
    expect(last().connected).toBe(false);
    expect(service.getSnapshot('loc://vec')).toBe(DISCONNECTED_PV);
  });

  it('a member reported lost from the start is NaN: the array shows, as caQtDM writes NaN', () => {
    // caqtdm_lib.cpp:5490: a vector caCalc writes NaN for a member that is
    // not connected, and its soft variable shows it ('nan').
    const { parent, last } = composed(['A', 'B']);
    parent.emit('A', { connected: false, value: 0 });
    expect(last().connected).toBe(true);
    expect(last().value).toEqual([NaN, NaN]);
    expect(last().displayValue).toBe('nan, nan');
  });

  it('a lost member is NaN, and its number again after reconnect', () => {
    const { parent, last } = composed(['A', 'B']);
    parent.emit('A', { value: 1 });
    parent.emit('B', { value: 2 });
    expect(last().value).toEqual([1, 2]);
    parent.emit('A', { connected: false, value: 1 });
    expect(last().value).toEqual([NaN, 2]);
    expect(last().connected).toBe(true);
    parent.emit('A', { value: 7 });
    expect(last().value).toEqual([7, 2]);
  });

  it('an enum gives its state index, a boolean 0/1, text and arrays NaN', () => {
    const { parent, last } = composed(['E', 'L', 'T', 'W', 'B']);
    parent.emit('E', { value: 2, enumChoices: ['a', 'b', 'c'], valueKind: 'enum' });
    parent.emit('L', { value: 'b', enumChoices: ['a', 'b', 'c'] });
    parent.emit('T', { value: 'hello', valueKind: 'string' });
    parent.emit('W', { value: [1, 2], valueKind: 'waveform' });
    parent.emit('B', { value: true });
    expect(last().value).toEqual([2, 1, NaN, NaN, 1]);
  });

  it('carries no severity, precision or units of its own', () => {
    const { parent, last } = composed(['A']);
    parent.emit('A', { value: 3, severity: 2, precision: 5, units: 'mm' });
    expect(last()).toMatchObject({ severity: 0, precision: 0, units: '', valueKind: 'waveform' });
  });

  it('passes every other address through, and rejects a write to the composed channel', () => {
    const { parent, service } = composed(['A']);
    const other: PVData[] = [];
    service.subscribe('OTHER', (d) => other.push(d));
    expect(parent.listeners.has('OTHER')).toBe(true);
    expect(service.getSnapshot('OTHER')).toMatchObject({ value: 9 });
    service.put('OTHER', 3);
    service.put('loc://vec', 3);
    expect(parent.puts).toEqual([['OTHER', 3]]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("'loc://vec' is a read-only"));
    expect(parent.listeners.has('loc://vec')).toBe(false);
  });

  it('releases the members with its last listener, and reopens fresh', () => {
    const { parent, service, release } = composed(['A', 'B']);
    parent.emit('A', { value: 1 });
    const second = vi.fn();
    const releaseSecond = service.subscribe('loc://vec', second);
    expect(second).toHaveBeenLastCalledWith(expect.objectContaining({ value: [1, NaN] }));
    release();
    expect(parent.listeners.has('A')).toBe(true);
    releaseSecond();
    expect(parent.listeners.size).toBe(0);
    const third = vi.fn();
    service.subscribe('loc://vec', third);
    expect(third).toHaveBeenLastCalledWith(DISCONNECTED_PV);
  });

  it('reads elementChannels only as a non-empty list of channels and nulls', () => {
    expect(elementChannelsOf({ elementChannels: ['A', null, ''] })).toEqual(['A', null, null]);
    expect(elementChannelsOf({ elementChannels: [] })).toBeNull();
    expect(elementChannelsOf({ elementChannels: 'A' })).toBeNull();
    expect(elementChannelsOf({ elementChannels: [1] })).toBeNull();
    expect(elementChannelsOf({})).toBeNull();
  });
});

describe('elementChannels on a rendered screen', () => {
  it('a loc member, a loc-only formula:// member and a mock CA member show numbers, a null entry nan', () => {
    const locals = new LocalPVService();
    locals.connect();
    const page = new RoutedPVService({ 'loc://': locals }, pv);
    const subscribe = vi.spyOn(page, 'subscribe');
    const doc = screenDoc(
      'vec',
      [
        {
          name: 'sum',
          expression: 'A + B',
          bindings: { A: 'loc://a?type=int&init=2', B: 'loc://b?type=int&init=3' },
        },
      ],
      [
        {
          id: 'w-vec',
          type: 'waveform-table',
          props: {
            pv: 'loc://vec_Calc1',
            elementChannels: ['loc://a?type=int&init=2', 'formula://sum', 'DEMO:MEMBER', null],
            rows: 4,
            columns: 1,
            precisionFromPV: false,
            precision: 3,
          },
          geometry: { x: 10, y: 10, width: 200, height: 200 },
        },
      ]
    );
    render(
      withServices(
        <ScreenRenderer screen={doc} renderMode="carbon" />,
        page,
        createLocalAwareFormulaSubscriber(locals, null)
      )
    );
    act(() => pv.put('DEMO:MEMBER', 7));

    expect(screen.getByText('2.000')).toBeTruthy();
    expect(screen.getByText('5.000')).toBeTruthy();
    expect(screen.getByText('7.000')).toBeTruthy();
    expect(screen.getByText('nan')).toBeTruthy();
    expect(screen.queryByTestId('widget-error')).toBeNull();
    // The soft variable's name is never subscribed upstream.
    expect(subscribe.mock.calls.map(([address]) => address)).not.toContain('loc://vec_Calc1');
  });
});
