// A formula the page evaluates (spec README, "Self-reading formulas"): `{prev}`
// is its last answer, seeded by `initialValue` (else 0); it is evaluated once
// per binding update and once per tick at t0 + k * periodMs (k >= 1), never
// while a binding has no value; missed ticks are not made up. All under a fake
// clock, so the counts are exact.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import { FormulaError } from '../formula.js';
import type { FormulaSpec } from '../formula.js';
import type { PageFormulaMemory, PageFormulaSample, PageFormulaSource } from './pageFormula.js';
import { createPageAwareFormulaSubscriber, runPageFormula } from './pageFormula.js';
import { PyExprError } from './pyExpr.js';

/** Channels a test drives by hand; `subscribe` delivers the current sample at once. */
class Source implements PageFormulaSource {
  readonly samples = new Map<string, PageFormulaSample>();
  readonly listeners = new Map<string, Set<(data: PageFormulaSample) => void>>();

  subscribe(address: string, listener: (data: PageFormulaSample) => void): () => void {
    let set = this.listeners.get(address);
    if (!set) {
      set = new Set();
      this.listeners.set(address, set);
    }
    set.add(listener);
    const sample = this.samples.get(address);
    if (sample) listener(sample);
    return () => set.delete(listener);
  }

  emit(address: string, sample: PageFormulaSample): void {
    this.samples.set(address, sample);
    for (const listener of this.listeners.get(address) ?? []) listener(sample);
  }

  get open(): number {
    return [...this.listeners.values()].reduce((n, set) => n + set.size, 0);
  }
}

const P = 400;

/** caQtDM's `A<9?A+0.1:0.1` over its own variable, in the formula language. */
const WRAP = '{prev} + 0.1 if {prev} < 9 else 0.1';

let source: Source;
let results: unknown[];
let errors: Error[];
const options = () => ({
  onResult: (value: unknown) => results.push(value),
  onError: (error: Error) => errors.push(error),
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  source = new Source();
  results = [];
  errors = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('runPageFormula', () => {
  it('a counter with wrap counts once per period from {prev}, seeded by initialValue', () => {
    const memory: PageFormulaMemory = { prev: 0 };
    const stop = runPageFormula(
      source,
      { expression: WRAP, bindings: {}, periodMs: P, t0: Date.now() },
      memory,
      options()
    );
    // No tick at t0.
    expect(results).toEqual([]);
    vi.advanceTimersByTime(P - 1);
    expect(results).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(results).toHaveLength(1);
    expect(results[0]).toBeCloseTo(0.1);
    vi.advanceTimersByTime(2 * P);
    expect(results).toHaveLength(3);
    expect(memory.prev).toBeCloseTo(0.3);
    // It climbs by 0.1 to 9 (in floating point, as caQtDM's doubles), then wraps to 0.1.
    vi.advanceTimersByTime(100 * P);
    const values = results as number[];
    expect(values).toHaveLength(103);
    const wrap = values.findIndex((v, i) => i > 0 && v < values[i - 1]!);
    expect(wrap).toBeGreaterThanOrEqual(89);
    expect(values[wrap - 1]).toBeGreaterThan(8.99);
    expect(values[wrap]).toBeCloseTo(0.1);
    stop();
  });

  it('the converter shape of tests.ui angleVar: +5 per period, back to 0 at 360', () => {
    const stop = runPageFormula(
      source,
      {
        expression: '(1 if {prev} == 0 else 0) if {prev} >= 360 else {prev} + 5',
        bindings: {},
        periodMs: P,
        t0: Date.now(),
      },
      { prev: 0.0 },
      options()
    );
    vi.advanceTimersByTime(72 * P);
    expect(results.at(-1)).toBe(360);
    vi.advanceTimersByTime(2 * P);
    expect(results.slice(-2)).toEqual([0, 5]);
    stop();
  });

  it('a clock advanced by T with no updates evaluates exactly floor(T / periodMs) times', () => {
    const stop = runPageFormula(
      source,
      { expression: '{prev} + 1', bindings: {}, periodMs: P, t0: Date.now() },
      { prev: 5 },
      options()
    );
    vi.advanceTimersByTime(2_500);
    expect(results).toEqual([6, 7, 8, 9, 10, 11]);
    stop();
  });

  it('the tick grid counts from t0, not from when the evaluator starts', () => {
    const t0 = Date.now();
    vi.advanceTimersByTime(250);
    const stop = runPageFormula(
      source,
      { expression: '{prev} + 1', bindings: {}, periodMs: P, t0 },
      { prev: 0 },
      options()
    );
    vi.advanceTimersByTime(149);
    expect(results).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(results).toEqual([1]);
    stop();
  });

  it('a delayed tick (hidden page) evaluates once, and missed ticks are not made up', () => {
    const stop = runPageFormula(
      source,
      { expression: '{prev} + 1', bindings: {}, periodMs: P, t0: Date.now() },
      { prev: 0 },
      options()
    );
    // The browser holds the timer back for ten periods.
    vi.setSystemTime(Date.now() + 10 * P + 50);
    vi.advanceTimersToNextTimer();
    expect(results).toEqual([1]);
    // The next tick is the next grid point, not a burst.
    vi.advanceTimersByTime(P - 50 - 1);
    expect(results).toEqual([1]);
    vi.advanceTimersByTime(1);
    expect(results).toEqual([1, 2]);
    stop();
  });

  it('a held clock (Playwright setFixedTime) evaluates no tick; each step of one period, one', () => {
    let now = Date.now();
    const held = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const stop = runPageFormula(
      source,
      { expression: '{prev} + 1', bindings: {}, periodMs: P, t0: now },
      { prev: 0 },
      options()
    );
    // Timers run for a long while; the page's clock stays put.
    vi.advanceTimersByTime(20 * P);
    expect(results).toEqual([]);
    expect(vi.getTimerCount()).toBe(1);
    // Stepped one period at a time, then the timers let run: one tick each.
    for (let step = 1; step <= 3; step += 1) {
      now += P;
      vi.advanceTimersByTime(P);
    }
    expect(results).toEqual([1, 2, 3]);
    // A jump of five periods at once is one tick (missed ticks are not made up).
    now += 5 * P;
    vi.advanceTimersByTime(P);
    expect(results).toEqual([1, 2, 3, 4]);
    held.mockRestore();
    stop();
  });

  it('each binding update evaluates once, besides the ticks', () => {
    source.emit('loc://step', { value: 2, connected: true });
    const stop = runPageFormula(
      source,
      { expression: '{prev} + {a}', bindings: { a: 'loc://step' }, t0: Date.now() },
      { prev: 10 },
      options()
    );
    // The binding's first value is an update.
    expect(results).toEqual([12]);
    source.emit('loc://step', { value: 3, connected: true });
    expect(results).toEqual([12, 15]);
    // No period: time alone evaluates nothing.
    vi.advanceTimersByTime(10_000);
    expect(results).toEqual([12, 15]);
    expect(vi.getTimerCount()).toBe(0);
    stop();
  });

  it('a lost binding: no evaluation, one error, {prev} frozen; it resumes from the last answer', () => {
    source.emit('X:IN', { value: 1, connected: true });
    const memory: PageFormulaMemory = { prev: 0 };
    const stop = runPageFormula(
      source,
      { expression: '{prev} + {a}', bindings: { a: 'X:IN' }, periodMs: P, t0: Date.now() },
      memory,
      options()
    );
    vi.advanceTimersByTime(2 * P);
    expect(results).toEqual([1, 2, 3]);
    source.emit('X:IN', { value: 1, connected: false });
    source.emit('X:IN', { value: 1, connected: false });
    vi.advanceTimersByTime(5 * P);
    expect(results).toEqual([1, 2, 3]);
    expect(memory.prev).toBe(3);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(FormulaError);
    expect((errors[0] as FormulaError).retryable).toBe(true);
    // Back: that update evaluates, and the ticks go on from the last answer.
    source.emit('X:IN', { value: 1, connected: true });
    expect(results).toEqual([1, 2, 3, 4]);
    vi.advanceTimersByTime(P);
    expect(results).toEqual([1, 2, 3, 4, 5]);
    stop();
  });

  it('a binding reported lost before any value: no evaluation, one input-missing error', () => {
    // A lost channel is an input without a value (spec README "initialValue"):
    // the formula has no current result, before its first answer as after it.
    const stop = runPageFormula(
      source,
      { expression: '{prev} + {a}', bindings: { a: 'X:IN' }, periodMs: P, t0: Date.now() },
      { prev: 0 },
      options()
    );
    source.emit('X:IN', { value: 0, connected: false });
    source.emit('X:IN', { value: 0, connected: false });
    vi.advanceTimersByTime(3 * P);
    expect(results).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(FormulaError);
    expect((errors[0] as FormulaError).code).toBe('formula_input_missing');
    expect((errors[0] as FormulaError).retryable).toBe(true);
    source.emit('X:IN', { value: 1, connected: true });
    expect(results).toEqual([1]);
    stop();
  });

  it("the service's nothing-yet placeholder (DISCONNECTED_PV itself) is not a loss", () => {
    source.emit('formula://up', DISCONNECTED_PV);
    const stop = runPageFormula(
      source,
      { expression: '{a} + 1', bindings: { a: 'formula://up' }, t0: Date.now() },
      { prev: 0 },
      options()
    );
    vi.advanceTimersByTime(3 * P);
    expect(results).toEqual([]);
    expect(errors).toEqual([]);
    // A copy of it is a report: the channel was lost (HarePVService's disconnected copies).
    source.emit('formula://up', { ...DISCONNECTED_PV });
    expect(errors).toHaveLength(1);
    stop();
  });

  it('a binding that never had a value: no evaluation and no error', () => {
    const stop = runPageFormula(
      source,
      { expression: '{prev} + {a}', bindings: { a: 'X:IN' }, periodMs: P, t0: Date.now() },
      { prev: 0 },
      options()
    );
    vi.advanceTimersByTime(10 * P);
    expect(results).toEqual([]);
    expect(errors).toEqual([]);
    stop();
  });

  it('a failed evaluation gives no answer and leaves {prev} as it was', () => {
    source.emit('X:IN', { value: 0, connected: true });
    const memory: PageFormulaMemory = { prev: 4 };
    const stop = runPageFormula(
      source,
      { expression: '{prev} / {a}', bindings: { a: 'X:IN' }, t0: Date.now() },
      memory,
      options()
    );
    // 4 / 0 is not a finite number: no answer.
    expect(results).toEqual([]);
    expect(errors[0]).toBeInstanceOf(FormulaError);
    expect(memory.prev).toBe(4);
    source.emit('X:IN', { value: 2, connected: true });
    expect(results).toEqual([2]);
    stop();
  });

  it('an expression the language refuses gives no answer and an error each time', () => {
    const memory: PageFormulaMemory = { prev: 1 };
    const stop = runPageFormula(
      source,
      { expression: '{prev} + nosuch', bindings: {}, periodMs: P, t0: Date.now() },
      memory,
      options()
    );
    vi.advanceTimersByTime(2 * P);
    expect(results).toEqual([]);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toBeInstanceOf(PyExprError);
    expect(memory.prev).toBe(1);
    stop();
  });

  it('reports the worst input severity with each answer', () => {
    source.emit('X:IN', { value: 1, connected: true, severity: 2 });
    const meta: unknown[] = [];
    const stop = runPageFormula(
      source,
      { expression: '{a} * 2', bindings: { a: 'X:IN' }, t0: Date.now() },
      { prev: 0 },
      { onResult: (_value, m) => meta.push(m) }
    );
    expect(meta).toEqual([{ severity: 'MAJOR' }]);
    stop();
  });

  it('stop clears the timer and releases every binding', () => {
    source.emit('X:IN', { value: 1, connected: true });
    const stop = runPageFormula(
      source,
      { expression: '{prev} + {a}', bindings: { a: 'X:IN' }, periodMs: P, t0: Date.now() },
      { prev: 0 },
      options()
    );
    expect(vi.getTimerCount()).toBe(1);
    expect(source.open).toBe(1);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(source.open).toBe(0);
    const before = results.length;
    vi.advanceTimersByTime(10 * P);
    expect(results).toHaveLength(before);
  });
});

describe('createPageAwareFormulaSubscriber', () => {
  it('evaluates a spec over a formula channel in the page and passes others on', () => {
    const inner = { subscribe: vi.fn(() => () => {}) };
    const subscriber = createPageAwareFormulaSubscriber(source, inner);
    const plain: FormulaSpec = { kind: 'scalar', expression: '{0}', bindings: { '0': 'X:IN' } };
    subscriber.subscribe(plain, options());
    expect(inner.subscribe).toHaveBeenCalledTimes(1);

    source.emit('formula://counter', { value: 7, connected: true });
    const ref: FormulaSpec = {
      kind: 'scalar',
      expression: '0 if {0} > 5 else -1',
      bindings: { '0': 'formula://counter' },
    };
    const stop = subscriber.subscribe(ref, options());
    expect(inner.subscribe).toHaveBeenCalledTimes(1);
    expect(results).toEqual([0]);
    stop();
    expect(source.open).toBe(0);
  });
});
