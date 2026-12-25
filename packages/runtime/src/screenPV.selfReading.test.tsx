// Self-reading formulas in a screen's PV scope (spec README, "Self-reading
// formulas"): evaluated in the page from the scope's start whether or not a
// widget reads them, shared by every reader, read by other formulas and by
// rules through `formula://`, stopped when the scope goes. Fake clock
// throughout, so the counts are exact.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import type { FormulaDeclaration, Rule } from '@slaclab/canopy-screen-ir';
import { PVServiceContext } from '@slaclab/canopy-screen-widgets';
import { useContext, useEffect } from 'react';
import type { FormulaSubscriber } from './formula.js';
import { FormulaSubscriberContext, useFormulaSubscriber } from './formula.js';
import type { FormulaChannelData } from './screenPV.js';
import { ScreenPVService } from './screenPV.js';
import { FormulaAnswerStore } from './screenPVSeeds.js';
import { ScreenPVScope } from './render/ScreenPVScope.js';
import { compileFormulaSpec, compileRule, toWireExpression } from './rules/compileRule.js';

/** A parent PV service a test drives by hand. */
class Parent {
  readonly data = new Map<string, PVData>();
  readonly listeners = new Map<string, Set<PVListener>>();
  readonly puts: [string, unknown][] = [];

  subscribe(name: string, listener: PVListener): () => void {
    let set = this.listeners.get(name);
    if (!set) {
      set = new Set();
      this.listeners.set(name, set);
    }
    set.add(listener);
    listener(this.data.get(name) ?? DISCONNECTED_PV);
    return () => set.delete(listener);
  }

  emit(name: string, value: number, connected = true): void {
    const data = { ...DISCONNECTED_PV, value, connected, severity: connected ? 0 : 4 } as PVData;
    this.data.set(name, data);
    for (const listener of this.listeners.get(name) ?? []) listener(data);
  }

  put(name: string, value: unknown): void {
    this.puts.push([name, value]);
  }

  getSnapshot(name: string): PVData | undefined {
    return this.data.get(name);
  }

  connect(): void {}
  disconnect(): void {}
  get isConnected(): boolean {
    return true;
  }

  get open(): number {
    return [...this.listeners.values()].reduce((n, set) => n + set.size, 0);
  }
}

const P = 400;

const FORMULAS: FormulaDeclaration[] = [
  // caQtDM's `A<9?A+0.1:0.1` over its own variable A.
  {
    name: 'angle',
    kind: 'scalar',
    expression: '{prev} + 0.1 if {prev} < 9 else 0.1',
    initialValue: 0,
    periodMs: P,
  } as FormulaDeclaration,
  { name: 'count', expression: '{prev} + 1', periodMs: P } as FormulaDeclaration,
  // A periodic formula over another periodic formula.
  {
    name: 'twice',
    expression: '{prev} + {c}',
    bindings: { c: 'formula://count' },
    periodMs: 1000,
  } as FormulaDeclaration,
  // A chain of plain dependents.
  { name: 'double', expression: '{c} * 2', bindings: { c: 'formula://count' } },
  { name: 'plusone', expression: '{d} + 1', bindings: { d: 'formula://double' } },
  // Over a channel that can be lost.
  {
    name: 'acc',
    expression: '{prev} + a',
    bindings: { a: 'X:STEP' },
    initialValue: 100,
  } as FormulaDeclaration,
  // A cycle.
  { name: 'ping', expression: '{p}', bindings: { p: 'formula://pong' } },
  { name: 'pong', expression: '{p} + {prev}', bindings: { p: 'formula://ping' } },
];

let parent: Parent;
let service: ScreenPVService;
let warn: MockInstance<(...args: unknown[]) => void>;

function values(listener: ReturnType<typeof vi.fn>): unknown[] {
  return listener.mock.calls.map(([data]) => (data as PVData).value);
}

function last(listener: ReturnType<typeof vi.fn>): FormulaChannelData {
  return listener.mock.lastCall![0] as FormulaChannelData;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(2_000_000);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  parent = new Parent();
  // No formula service at all: the page evaluates these itself.
  service = new ScreenPVService(parent as unknown as PVService, FORMULAS, {}, null);
});

afterEach(() => {
  service.dispose();
  cleanup();
  warn.mockRestore();
  vi.useRealTimers();
});

describe('a self-reading formula in a screen scope', () => {
  it('shows initialValue until the first tick, one period after the start', () => {
    service.start();
    const listener = vi.fn();
    service.subscribe('formula://angle', listener);
    expect(last(listener)).toMatchObject({ value: 0, connected: true });
    vi.advanceTimersByTime(P);
    expect(last(listener).value).toBeCloseTo(0.1);
    vi.advanceTimersByTime(P);
    expect(last(listener).value).toBeCloseTo(0.2);
  });

  it('is evaluated from the start whether or not a widget reads it', () => {
    service.start();
    vi.advanceTimersByTime(3 * P);
    const listener = vi.fn();
    service.subscribe('formula://count', listener);
    expect(last(listener).value).toBe(3);
  });

  it('two readers share one evaluation and one timer', () => {
    service.start();
    const a = vi.fn();
    const b = vi.fn();
    service.subscribe('formula://count', a);
    service.subscribe('formula://count', b);
    vi.advanceTimersByTime(2 * P);
    expect(values(a).slice(1)).toEqual([1, 2]);
    expect(values(b).slice(1)).toEqual([1, 2]);
  });

  it('keeps running when its last reader goes', () => {
    service.start();
    const listener = vi.fn();
    const off = service.subscribe('formula://count', listener);
    vi.advanceTimersByTime(P);
    off();
    vi.advanceTimersByTime(2 * P);
    const again = vi.fn();
    service.subscribe('formula://count', again);
    expect(last(again).value).toBe(3);
  });

  it('a periodic formula over another periodic formula', () => {
    service.start();
    const listener = vi.fn();
    service.subscribe('formula://twice', listener);
    // count: 1 at 400, 2 at 800, 3 at 1200 ... each is an update of twice's
    // binding; twice also ticks at 1000.
    vi.advanceTimersByTime(1000);
    // 0+1, 1+2, then the tick at 1000 reads 2 again: 3+2.
    expect(values(listener).slice(1)).toEqual([1, 3, 5]);
  });

  it('a chain of dependents follows each tick', () => {
    service.start();
    const listener = vi.fn();
    service.subscribe('formula://plusone', listener);
    vi.advanceTimersByTime(3 * P);
    expect(values(listener).filter((v) => v !== 0)).toEqual([3, 5, 7]);
    expect(last(listener).connected).toBe(true);
  });

  it('a lost binding: no current result, {prev} kept, it resumes from there', () => {
    parent.emit('X:STEP', 1);
    service.start();
    const listener = vi.fn();
    service.subscribe('formula://acc', listener);
    expect(last(listener).value).toBe(101);
    parent.emit('X:STEP', 2);
    expect(last(listener).value).toBe(103);
    parent.emit('X:STEP', 2, false);
    expect(last(listener)).toMatchObject({ connected: false });
    parent.emit('X:STEP', 5);
    expect(last(listener)).toMatchObject({ value: 108, connected: true });
  });

  it('a binding lost before its first value: the seed goes, the disconnected cue, the reason', () => {
    service.start();
    const listener = vi.fn();
    service.subscribe('formula://acc', listener);
    expect(last(listener)).toMatchObject({ value: 100, connected: true });
    parent.emit('X:STEP', 0, false);
    expect(last(listener)).toMatchObject({ connected: false });
    expect(last(listener).value).not.toBe(100);
    expect(last(listener).formulaError).toContain('formula_input_missing');
    parent.emit('X:STEP', 5);
    expect(last(listener)).toMatchObject({ value: 105, connected: true });
  });

  it('a periodic counter over a refused channel, and a calc over both: neither shows its seed', () => {
    // modbus.ui's caCalcs: trigger1 counts over a modbus channel the server
    // refuses; ACM:TEST:AO reads trigger1 and that channel (spec README
    // "initialValue": a lost or refused input ends the seed).
    const refused = 'modbus://host:502{"addr":10}';
    const scoped = new ScreenPVService(
      parent as unknown as PVService,
      [
        {
          name: 'trigger1',
          expression: '{prev} + {0} + 1',
          bindings: { 0: refused },
          initialValue: 0,
          periodMs: P,
        } as FormulaDeclaration,
        {
          name: 'over',
          expression: '{0} + {1} + 1',
          bindings: { 0: 'formula://trigger1', 1: refused },
          initialValue: 0,
        },
      ],
      {},
      null
    );
    scoped.start();
    const counter = vi.fn();
    const over = vi.fn();
    scoped.subscribe('formula://trigger1', counter);
    scoped.subscribe('formula://over', over);
    expect(last(counter)).toMatchObject({ value: 0, connected: true });
    expect(last(over)).toMatchObject({ value: 0, connected: true });
    // Hare refuses the name: a disconnected copy with the reason.
    const data = { ...DISCONNECTED_PV, error: 'invalid_pv_name: refused' } as PVData;
    parent.data.set(refused, data);
    for (const listener of parent.listeners.get(refused) ?? []) listener(data);
    vi.advanceTimersByTime(3 * P);
    expect(last(counter)).toMatchObject({ connected: false });
    expect(last(over)).toMatchObject({ connected: false });
    expect(last(counter).formulaError).toContain('formula_input_missing');
    expect(last(over).formulaError).toContain('formula_input_missing');
    scoped.dispose();
  });

  it('dispose stops every timer and binding; start resumes from the last answer', () => {
    parent.emit('X:STEP', 1);
    service.start();
    vi.advanceTimersByTime(2 * P);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    service.dispose();
    expect(vi.getTimerCount()).toBe(0);
    expect(parent.open).toBe(0);
    vi.advanceTimersByTime(10 * P);
    service.start();
    const listener = vi.fn();
    service.subscribe('formula://count', listener);
    expect(last(listener).value).toBe(2);
    vi.advanceTimersByTime(P);
    expect(last(listener).value).toBe(3);
  });

  it('an embed drawn again resumes from its last answer (the instance record)', () => {
    const store = new FormulaAnswerStore();
    store.bind('embed', 'doc');
    const first = new ScreenPVService(
      parent as unknown as PVService,
      FORMULAS,
      {},
      null,
      store.scope('embed')
    );
    first.start();
    vi.advanceTimersByTime(3 * P);
    first.dispose();
    const second = new ScreenPVService(
      parent as unknown as PVService,
      FORMULAS,
      {},
      null,
      store.scope('embed')
    );
    second.start();
    const listener = vi.fn();
    second.subscribe('formula://count', listener);
    // The seed never returns once answered; the next tick goes on from 3.
    vi.advanceTimersByTime(P);
    expect(last(listener).value).toBe(4);
    second.dispose();
  });

  it('a cycle of formula:// bindings does not resolve', () => {
    service.start();
    const listener = vi.fn();
    service.subscribe('formula://ping', listener);
    expect(last(listener)).toEqual(DISCONNECTED_PV);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('cycle'));
  });

  it('is never written: a put on it is refused', () => {
    service.start();
    service.put('formula://count', 5);
    expect(parent.puts).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('read-only formula channel'));
  });

  it('a non-scalar formula with a period does not resolve', () => {
    const odd = new ScreenPVService(
      parent as unknown as PVService,
      [{ name: 'w', kind: 'waveform', expression: '{prev}', periodMs: P } as FormulaDeclaration],
      {},
      null
    );
    odd.start();
    const listener = vi.fn();
    odd.subscribe('formula://w', listener);
    vi.advanceTimersByTime(3 * P);
    expect(last(listener)).toEqual(DISCONNECTED_PV);
    odd.dispose();
  });
});

describe('ScreenPVScope', () => {
  function Reader({ onData }: { onData: (data: PVData) => void }) {
    const pv = useContext(PVServiceContext)!;
    useEffect(() => pv.subscribe('formula://count', onData), [pv, onData]);
    return null;
  }

  it('starts the formulas when it mounts and stops every timer when it unmounts', () => {
    const onData = vi.fn();
    const view = render(
      <PVServiceContext.Provider value={parent as unknown as PVService}>
        <ScreenPVScope formulas={FORMULAS} macros={{}}>
          <Reader onData={onData} />
        </ScreenPVScope>
      </PVServiceContext.Provider>
    );
    vi.advanceTimersByTime(2 * P);
    expect(values(onData).slice(1)).toEqual([1, 2]);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(parent.open).toBe(0);
  });

  it('gives its rules a subscriber that reads a self-reading formula in the page', () => {
    const inner: FormulaSubscriber = { subscribe: vi.fn(() => () => {}) };
    const results: unknown[] = [];
    const rule = {
      targetProperty: 'visible',
      pvs: [{ name: 'formula://count' }],
      conditions: [{ expression: '{0} >= 2', value: true }],
      default: false,
    } as unknown as Rule;
    function RuleReader() {
      const subscriber = useFormulaSubscriber()!;
      useEffect(() => {
        const compiled = compileRule(rule, FORMULAS, {});
        if (compiled.kind !== 'ladder') throw new Error(compiled.kind);
        return subscriber.subscribe(compiled.spec, { onResult: (v) => results.push(v) });
      }, [subscriber]);
      return null;
    }
    render(
      <FormulaSubscriberContext.Provider value={inner}>
        <PVServiceContext.Provider value={parent as unknown as PVService}>
          <ScreenPVScope formulas={FORMULAS} macros={{}}>
            <RuleReader />
          </ScreenPVScope>
        </PVServiceContext.Provider>
      </FormulaSubscriberContext.Provider>
    );
    vi.advanceTimersByTime(3 * P);
    expect(results).toEqual([-1, 0, 0]);
    expect(inner.subscribe).not.toHaveBeenCalled();
  });
});

describe('compiling a self-reading formula', () => {
  it('{prev} is not a binding, and bare keys beside it are tokenized', () => {
    expect(toWireExpression('{prev} + a', ['a'])).toBe('{prev} + {a}');
    expect(toWireExpression('{prev} + {a}', ['a'])).toBe('{prev} + {a}');
    expect(toWireExpression("'{prev}' + a", ['a'])).toBe("'{prev}' + {a}");
    const spec = compileFormulaSpec(FORMULAS[5]!, {});
    expect(spec).toEqual({ kind: 'scalar', expression: '{prev} + {a}', bindings: { a: 'X:STEP' } });
  });

  it('a self-reading formula needs no input', () => {
    expect(compileFormulaSpec(FORMULAS[1]!, {}).bindings).toEqual({});
  });

  it('a rule names a page formula by its channel, never inlined', () => {
    const compiled = compileRule(
      { targetProperty: 'text', formula: 'formula://angle' } as unknown as Rule,
      FORMULAS,
      {}
    );
    expect(compiled).toMatchObject({
      kind: 'formula',
      spec: { expression: '{0}', bindings: { '0': 'formula://angle' } },
    });
  });
});
