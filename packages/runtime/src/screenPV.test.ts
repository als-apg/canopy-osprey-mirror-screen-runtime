// ScreenPVService: `formula://` widget channels resolve against the screen's
// formulas (macro-substituted), share one upstream subscription, surface
// value/severity/connected as PVData, reject writes, and degrade to
// disconnected + a warning on anything unresolvable. Other addresses go to
// the parent service untouched.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { AlarmSeverity, DISCONNECTED_PV, MockPVService } from '@slaclab/canopy-client';
import type { PVData } from '@slaclab/canopy-client';
import type { FormulaDeclaration } from '@slaclab/canopy-screen-ir';
import type { FormulaSpec, FormulaSubscribeOptions } from './formula.js';
import {
  FormulaError,
  formulaStartTimeoutMs,
  NO_ANSWER,
  setFormulaStartTimeoutMs,
} from './formula.js';
import type { FormulaChannelData } from './screenPV.js';
import { formatFormulaValue, ScreenPVService } from './screenPV.js';
import { FormulaAnswerStore } from './screenPVSeeds.js';
import { createFormulaEngineSubscriber } from './rules/formulaEngineAdapter.js';
import type { FormulaEngineServiceLike } from './rules/formulaEngineAdapter.js';
import { createLocalAwareFormulaSubscriber } from './rules/localFormula.js';
import type { LocalPVLike } from './rules/localFormula.js';

class StubSubscriber {
  readonly subscriptions: { spec: FormulaSpec; options: FormulaSubscribeOptions }[] = [];
  released = 0;

  subscribe(spec: FormulaSpec, options: FormulaSubscribeOptions): () => void {
    this.subscriptions.push({ spec, options });
    return () => {
      this.released += 1;
    };
  }

  get last(): FormulaSubscribeOptions {
    const sub = this.subscriptions.at(-1);
    if (!sub) throw new Error('no formula subscription');
    return sub.options;
  }
}

const FORMULAS: FormulaDeclaration[] = [
  {
    name: 'f-001',
    kind: 'scalar',
    expression: '100*(A-B)/A',
    bindings: { A: '${DEV}:GetActualValueRaw', B: '${DEV}:GetPressSetpointRaw' },
  },
  { name: 'wave', kind: 'waveform', expression: 'A * 2', bindings: { A: 'X:WF' } },
  { name: 'const', expression: '3.14', bindings: {} },
  { name: 'nested', expression: 'A + 1', bindings: { A: 'formula://f-001' } },
];

const MACROS = { DEV: 'DEMO:VAC:GAUGE1' };

let parent: MockPVService;
let stub: StubSubscriber;
let service: ScreenPVService;
let warn: MockInstance<(...args: unknown[]) => void>;

function lastData(listener: ReturnType<typeof vi.fn>): PVData {
  return listener.mock.lastCall![0] as PVData;
}

beforeEach(() => {
  parent = new MockPVService();
  parent.connect();
  stub = new StubSubscriber();
  service = new ScreenPVService(parent, FORMULAS, MACROS, stub);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  parent.disconnect();
  warn.mockRestore();
});

describe('ScreenPVService', () => {
  it('delegates non-formula addresses to the parent service', () => {
    const listener = vi.fn();
    service.subscribe('DEV:PRESSURE', listener);
    expect(listener).toHaveBeenCalled();
    expect(lastData(listener).connected).toBe(true);
    expect(service.getSnapshot('DEV:PRESSURE')).toBe(parent.getSnapshot('DEV:PRESSURE'));
    expect(stub.subscriptions).toHaveLength(0);

    const put = vi.spyOn(parent, 'put');
    service.put('DEV:PRESSURE', 5);
    expect(put).toHaveBeenCalledWith('DEV:PRESSURE', 5);
  });

  it('forwards subscribe options to the parent for a non-formula channel', () => {
    const subscribe = vi.spyOn(parent, 'subscribe');
    const getSnapshot = vi.spyOn(parent, 'getSnapshot');
    const numbers = { charArrays: 'numbers' } as const;
    const listener = vi.fn();
    service.subscribe('DEV:WAVE', listener, numbers);
    service.getSnapshot('DEV:WAVE', numbers);
    expect(subscribe).toHaveBeenCalledWith('DEV:WAVE', listener, numbers);
    expect(getSnapshot).toHaveBeenCalledWith('DEV:WAVE', numbers);

    // Without options the parent is still asked without them.
    service.subscribe('DEV:TEXT', listener);
    expect(subscribe).toHaveBeenLastCalledWith('DEV:TEXT', listener, undefined);
  });

  it('a formula channel drops subscribe options and never reaches the parent', () => {
    const subscribe = vi.spyOn(parent, 'subscribe');
    const getSnapshot = vi.spyOn(parent, 'getSnapshot');
    const listener = vi.fn();
    service.subscribe('formula://f-001', listener, { charArrays: 'numbers' });
    expect(listener).toHaveBeenCalled();
    expect(service.getSnapshot('formula://f-001', { charArrays: 'numbers' })).toBe(
      service.getSnapshot('formula://f-001')
    );
    expect(subscribe).not.toHaveBeenCalled();
    expect(getSnapshot).not.toHaveBeenCalled();
    expect(stub.subscriptions).toHaveLength(1);
  });

  it('compiles the named formula with the screen macros and subscribes once', () => {
    const a = vi.fn();
    const b = vi.fn();
    service.subscribe('formula://f-001', a);
    service.subscribe('formula://f-001', b);

    expect(stub.subscriptions).toHaveLength(1);
    expect(stub.subscriptions[0]!.spec).toEqual({
      kind: 'scalar',
      expression: '100*({A}-{B})/{A}',
      bindings: {
        A: 'DEMO:VAC:GAUGE1:GetActualValueRaw',
        B: 'DEMO:VAC:GAUGE1:GetPressSetpointRaw',
      },
    });
    // Delivered synchronously as disconnected until the first result.
    expect(lastData(a)).toEqual(DISCONNECTED_PV);
    expect(lastData(b)).toEqual(DISCONNECTED_PV);
  });

  it('maps results onto PVData: value, display text, severity, connected, timestamp', () => {
    const listener = vi.fn();
    service.subscribe('formula://f-001', listener);

    stub.last.onResult(-1.6175621028307337, { severity: 'MINOR', timestampMs: 1234 });
    expect(lastData(listener)).toMatchObject({
      value: -1.6175621028307337,
      displayValue: '-1.61756',
      severity: AlarmSeverity.MINOR,
      connected: true,
      timestamp: 1234,
    });
    expect(service.getSnapshot('formula://f-001')).toBe(lastData(listener));

    // No metadata (e.g. page-local evaluation): NO_ALARM.
    stub.last.onResult(7);
    expect(lastData(listener)).toMatchObject({
      value: 7,
      displayValue: '7',
      severity: AlarmSeverity.NO_ALARM,
    });
  });

  it('a late subscriber starts from the shared snapshot', () => {
    service.subscribe('formula://f-001', vi.fn());
    stub.last.onResult(42);
    const late = vi.fn();
    service.subscribe('formula://f-001', late);
    expect(late).toHaveBeenCalledTimes(1);
    expect(lastData(late)).toMatchObject({ value: 42, connected: true });
  });

  it('releases the upstream subscription with the last listener', () => {
    const stopA = service.subscribe('formula://f-001', vi.fn());
    const stopB = service.subscribe('formula://f-001', vi.fn());
    stopA();
    expect(stub.released).toBe(0);
    stopB();
    stopB(); // idempotent
    expect(stub.released).toBe(1);
    expect(service.getSnapshot('formula://f-001')).toBeUndefined();

    // Re-subscribing opens a fresh upstream subscription.
    service.subscribe('formula://f-001', vi.fn());
    expect(stub.subscriptions).toHaveLength(2);
  });

  it('ignores results that race the release', () => {
    const listener = vi.fn();
    const stop = service.subscribe('formula://f-001', listener);
    const { onResult } = stub.last;
    stop();
    listener.mockClear();
    onResult(1);
    expect(listener).not.toHaveBeenCalled();
  });

  it('an evaluation error disconnects; a later result reconnects', () => {
    const listener = vi.fn();
    service.subscribe('formula://f-001', listener);
    stub.last.onResult(1.5);

    stub.last.onError?.(new Error('FORMULA_INPUT_MISSING: PVs not available'));
    expect(lastData(listener)).toMatchObject({
      connected: false,
      severity: AlarmSeverity.DISCONNECTED,
    });
    // Recurring identical errors warn once.
    stub.last.onError?.(new Error('FORMULA_INPUT_MISSING: PVs not available'));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain("'formula://f-001'");

    stub.last.onResult(2.5);
    expect(lastData(listener)).toMatchObject({ value: 2.5, connected: true });
  });

  it('rejects writes to formula channels', () => {
    const put = vi.spyOn(parent, 'put');
    service.subscribe('formula://f-001', vi.fn());
    service.put('formula://f-001', 3);
    expect(put).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('read-only formula channel'));
  });

  it('unknown formula name: disconnected + warning, no subscription, no throw', () => {
    const listener = vi.fn();
    expect(() => service.subscribe('formula://nope', listener)).not.toThrow();
    expect(lastData(listener)).toEqual(DISCONNECTED_PV);
    expect(stub.subscriptions).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("'nope'"));
  });

  it.each([
    ['formula://wave', 'scalar only'],
    ['formula://const', 'no {token} inputs'],
    ['formula://nested', 'formula-of-formula'],
  ])('%s cannot evaluate: disconnected + warning', (address, reason) => {
    const listener = vi.fn();
    service.subscribe(address, listener);
    expect(lastData(listener)).toEqual(DISCONNECTED_PV);
    expect(stub.subscriptions).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(reason));
  });

  it('without a formula subscriber, formula channels stay disconnected', () => {
    const bare = new ScreenPVService(parent, FORMULAS, MACROS, null);
    const listener = vi.fn();
    bare.subscribe('formula://f-001', listener);
    expect(lastData(listener)).toEqual(DISCONNECTED_PV);
    expect(warn).not.toHaveBeenCalled();
  });

  it('connect/disconnect leave the parent lifecycle alone', () => {
    const disconnect = vi.spyOn(parent, 'disconnect');
    service.disconnect();
    service.connect();
    expect(disconnect).not.toHaveBeenCalled();
    expect(service.isConnected).toBe(true);
  });
});

describe('formatFormulaValue', () => {
  it.each([
    [-1.6175621028307337, '-1.61756'],
    [0.1 + 0.2, '0.3'],
    [42, '42'],
    [1.5e-9, '1.5e-9'],
    [Number.NaN, 'NaN'],
    [true, 'true'],
    ['ON', 'ON'],
  ])('%s -> %s', (value, text) => {
    expect(formatFormulaValue(value)).toBe(text);
  });
});

describe('a formula with an initialValue (the seed)', () => {
  const SEEDED: FormulaDeclaration[] = [
    { name: 'calc', expression: 'A + 1', bindings: { A: 'X:IN' }, initialValue: 2 },
    { name: 'text', expression: 'A', bindings: { A: 'X:TXT' }, initialValue: 'idle' },
    { name: 'plain', expression: 'A + 1', bindings: { A: 'X:IN' } },
    { name: 'broken', kind: 'waveform', expression: 'A', bindings: { A: 'X:W' }, initialValue: 9 },
  ];
  const START = formulaStartTimeoutMs();
  let seeded: ScreenPVService;

  beforeEach(() => {
    seeded = new ScreenPVService(parent, SEEDED, {}, stub);
  });

  afterEach(() => {
    setFormulaStartTimeoutMs(START);
    vi.useRealTimers();
  });

  it('shows the initial value from the first frame, connected', () => {
    const listener = vi.fn();
    seeded.subscribe('formula://calc', listener);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(lastData(listener)).toMatchObject({ value: 2, displayValue: '2', connected: true });
    expect(seeded.getSnapshot('formula://calc')).toMatchObject({ value: 2, connected: true });
  });

  it('the seed is marked as one, no sample; the first answer is not', () => {
    const listener = vi.fn();
    seeded.subscribe('formula://calc', listener);
    expect(lastData(listener)).toMatchObject({ value: 2, seeded: true });
    stub.last.onResult(2);
    expect(lastData(listener)).toMatchObject({ value: 2, connected: true });
    expect((lastData(listener) as { seeded?: unknown }).seeded).toBeUndefined();
  });

  it('a text initial value shows as text', () => {
    const listener = vi.fn();
    seeded.subscribe('formula://text', listener);
    expect(lastData(listener)).toMatchObject({
      value: 'idle',
      displayValue: 'idle',
      connected: true,
    });
  });

  it('the first computed answer replaces it', () => {
    const listener = vi.fn();
    seeded.subscribe('formula://calc', listener);
    stub.last.onResult(5, { severity: 'NO_ALARM' });
    expect(lastData(listener)).toMatchObject({ value: 5, displayValue: '5', connected: true });
  });

  it('a formula without one stays disconnected until it answers, as today', () => {
    const listener = vi.fn();
    seeded.subscribe('formula://plain', listener);
    expect(lastData(listener)).toEqual(DISCONNECTED_PV);
  });

  it('is not placed when the formula does not resolve', () => {
    const listener = vi.fn();
    seeded.subscribe('formula://broken', listener);
    expect(lastData(listener)).toEqual(DISCONNECTED_PV);
    expect(stub.subscriptions).toHaveLength(0);
  });

  it('is not placed without a formula service', () => {
    const none = new ScreenPVService(parent, SEEDED, {}, null);
    const listener = vi.fn();
    none.subscribe('formula://calc', listener);
    expect(lastData(listener)).toEqual(DISCONNECTED_PV);
  });

  it('does not arm the start timer: past the start window it still shows the seed, no error', () => {
    vi.useFakeTimers();
    const listener = vi.fn();
    seeded.subscribe('formula://calc', listener);
    vi.advanceTimersByTime(formulaStartTimeoutMs() + 1000);
    const data = lastData(listener) as FormulaChannelData;
    expect(data).toMatchObject({ value: 2, connected: true });
    expect(data.formulaError).toBeUndefined();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('an unseeded formula still gets the no-answer stamp (fake timers)', () => {
    vi.useFakeTimers();
    const listener = vi.fn();
    seeded.subscribe('formula://plain', listener);
    vi.advanceTimersByTime(formulaStartTimeoutMs() + 1);
    expect((lastData(listener) as FormulaChannelData).formulaError).toBe(NO_ANSWER);
  });

  // Spec README "initialValue": the seed shows only while no answer of any
  // kind has come. An error that says nothing of the formula's inputs (the
  // engine has no sample yet, the link to it dropped) is no answer.
  for (const code of ['pv_not_buffered', 'ws_disconnected']) {
    it(`a ${code} error before the first answer keeps the seed and records the error`, () => {
      const listener = vi.fn();
      seeded.subscribe('formula://calc', listener);
      stub.last.onError?.(new FormulaError(code, 'not yet', true));
      const data = lastData(listener) as FormulaChannelData;
      expect(data).toMatchObject({ value: 2, displayValue: '2', connected: true });
      expect(data.formulaError).toContain(`${code}: not yet`);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('not yet'));
      // The first answer still replaces it.
      stub.last.onResult(4);
      expect(lastData(listener)).toMatchObject({ value: 4, connected: true });
    });
  }

  // An input without a value (a binding with none, a lost channel) is an
  // answer: the formula has no current result, before its first answer as
  // after it. The seed goes for good, the readers show the disconnected cue
  // and the reason, and the value comes with the input.
  for (const code of ['formula_input_missing', 'input_disconnected']) {
    it(`${code} before the first answer: the seed goes, the disconnected cue and the reason`, () => {
      const listener = vi.fn();
      const off = seeded.subscribe('formula://calc', listener);
      stub.last.onError?.(new FormulaError(code, 'input X:IN is missing', true));
      const data = lastData(listener) as FormulaChannelData;
      expect(data).toMatchObject({ connected: false, severity: AlarmSeverity.DISCONNECTED });
      expect(data.value).not.toBe(2);
      expect(data.displayValue).not.toBe('2');
      expect(data.formulaError).toContain('input X:IN is missing');
      // A reader that subscribes again does not get the seed back.
      off();
      const again = vi.fn();
      seeded.subscribe('formula://calc', again);
      expect(lastData(again)).toMatchObject({ connected: false });
      expect(lastData(again).value).not.toBe(2);
      // The input comes: the value with it.
      stub.last.onResult(4);
      expect(lastData(again)).toMatchObject({ value: 4, connected: true });
    });
  }

  it('a refusal before the first answer (not retryable): the seed goes, the disconnected cue and the reason', () => {
    // The engine refuses the spec for good (InvalidPVName on a binding, an id-less
    // error frame): the formula will never answer, so its initial value is not shown
    // as a live value.
    const listener = vi.fn();
    seeded.subscribe('formula://calc', listener);
    stub.last.onError?.(
      new FormulaError('bad_request', 'PV name contains an unexpected protocol prefix', false)
    );
    const data = lastData(listener) as FormulaChannelData;
    expect(data).toMatchObject({ connected: false, severity: AlarmSeverity.DISCONNECTED });
    expect(data.value).not.toBe(2);
    expect(data.displayValue).not.toBe('2');
    expect(data.formulaError).toContain('unexpected protocol prefix');
    // A reader that subscribes again does not get the seed back.
    const again = vi.fn();
    seeded.subscribe('formula://calc', again);
    expect(lastData(again)).toMatchObject({ connected: false });
    expect(lastData(again).value).not.toBe(2);
  });

  it('once answered, a lost input gives no current result, never the seed', () => {
    const listener = vi.fn();
    seeded.subscribe('formula://calc', listener);
    stub.last.onResult(5);
    stub.last.onError?.(new FormulaError('formula_input_missing', 'input X:IN is missing', true));
    expect(lastData(listener)).toMatchObject({
      value: 5,
      connected: false,
      severity: AlarmSeverity.DISCONNECTED,
    });
    stub.last.onNoValue?.();
    expect(lastData(listener)).toMatchObject({ connected: false });
    expect(lastData(listener).value).not.toBe(2);
  });

  it('a no-value is an answer: the seed goes and does not come back', () => {
    const listener = vi.fn();
    const off = seeded.subscribe('formula://calc', listener);
    stub.last.onNoValue?.();
    expect(lastData(listener)).toMatchObject({ connected: false });
    off();
    const again = vi.fn();
    seeded.subscribe('formula://calc', again);
    expect(lastData(again)).toEqual(DISCONNECTED_PV);
  });

  it('subscribe, answer, unsubscribe, lose the input, resubscribe: the disconnected cue, not the seed', () => {
    const listener = vi.fn();
    const off = seeded.subscribe('formula://calc', listener);
    stub.last.onResult(5);
    off();
    const again = vi.fn();
    seeded.subscribe('formula://calc', again);
    expect(stub.subscriptions).toHaveLength(2);
    expect(lastData(again)).toEqual(DISCONNECTED_PV);
    stub.last.onError?.(new FormulaError('formula_input_missing', 'input X:IN is missing', true));
    const data = lastData(again) as FormulaChannelData;
    expect(data.connected).toBe(false);
    expect(data.value).not.toBe(2);
    expect(data.formulaError).toContain('input X:IN is missing');
  });

  it('a resubscribed answered channel gets the start timer again', () => {
    vi.useFakeTimers();
    const off = seeded.subscribe('formula://calc', vi.fn());
    stub.last.onResult(5);
    off();
    const again = vi.fn();
    seeded.subscribe('formula://calc', again);
    vi.advanceTimersByTime(formulaStartTimeoutMs() + 1);
    expect((lastData(again) as FormulaChannelData).formulaError).toBe(NO_ANSWER);
  });

  it('unsubscribed before any answer: the next reader sees the seed again', () => {
    const off = seeded.subscribe('formula://calc', vi.fn());
    off();
    const again = vi.fn();
    seeded.subscribe('formula://calc', again);
    expect(lastData(again)).toMatchObject({ value: 2, connected: true });
  });

  it('the answered record in a FormulaAnswerStore outlives the service (an embed that remounts)', () => {
    const store = new FormulaAnswerStore();
    store.bind('/0:emb', 't1');
    const first = new ScreenPVService(parent, SEEDED, {}, stub, store.scope('/0:emb'));
    const off = first.subscribe('formula://calc', vi.fn());
    stub.last.onResult(5);
    off();

    const remounted = new ScreenPVService(parent, SEEDED, {}, stub, store.scope('/0:emb'));
    const listener = vi.fn();
    remounted.subscribe('formula://calc', listener);
    expect(lastData(listener)).toEqual(DISCONNECTED_PV);

    // Another instance of the same screen has not answered: it is seeded.
    const other = new ScreenPVService(parent, SEEDED, {}, stub, store.scope('/1:emb'));
    const otherListener = vi.fn();
    other.subscribe('formula://calc', otherListener);
    expect(lastData(otherListener)).toMatchObject({ value: 2, connected: true });
  });

  it('a new token (document or macros) for the instance starts it afresh', () => {
    const store = new FormulaAnswerStore();
    store.bind('', 'a');
    store.mark('', 'calc');
    store.bind('', 'a');
    expect(store.has('', 'calc')).toBe(true);
    store.bind('', 'b');
    expect(store.has('', 'calc')).toBe(false);
  });

  it('formula_input_missing before the first result, from the engine adapter: the seed goes, the error is recorded', () => {
    let onError: ((e: { code: string; message: string; retryable?: boolean }) => void) | undefined;
    const engine: FormulaEngineServiceLike = {
      subscribe(_spec, options) {
        onError = options.onError;
        return () => {};
      },
    };
    const viaEngine = new ScreenPVService(
      parent,
      SEEDED,
      {},
      createFormulaEngineSubscriber(engine)
    );
    const listener = vi.fn();
    viaEngine.subscribe('formula://calc', listener);
    onError!({
      code: 'formula_input_missing',
      message: "PVs not available: ['X:IN']",
      retryable: true,
    });
    const data = lastData(listener) as FormulaChannelData;
    expect(data).toMatchObject({ connected: false, severity: AlarmSeverity.DISCONNECTED });
    expect(data.value).not.toBe(2);
    expect(data.formulaError).toContain("PVs not available: ['X:IN']");
  });

  it('formula_input_missing before the first result, from the page evaluator: the seed goes, the error is recorded', () => {
    const listeners = new Map<
      string,
      (d: { value: unknown; connected: boolean; severity?: number }) => void
    >();
    const local: LocalPVLike = {
      subscribe(address, listener) {
        listeners.set(address, listener);
        return () => listeners.delete(address);
      },
    };
    const formulas: FormulaDeclaration[] = [
      {
        name: 'top',
        expression: 'max({*})',
        bindings: { a: 'loc://a', b: 'loc://b' },
        initialValue: 7,
      },
    ];
    const viaPage = new ScreenPVService(
      parent,
      formulas,
      {},
      createLocalAwareFormulaSubscriber(local, null)
    );
    const listener = vi.fn();
    viaPage.subscribe('formula://top', listener);
    expect(lastData(listener)).toMatchObject({ value: 7, connected: true });
    listeners.get('loc://a')!({ value: 1, connected: true, severity: 0 });
    listeners.get('loc://b')!({ value: null, connected: true, severity: 0 });
    const data = lastData(listener) as FormulaChannelData;
    expect(data).toMatchObject({ connected: false, severity: AlarmSeverity.DISCONNECTED });
    expect(data.value).not.toBe(7);
    expect(data.formulaError).toContain('formula_input_missing');
    // The first result replaces the seed.
    listeners.get('loc://b')!({ value: 5, connected: true, severity: 0 });
    expect(lastData(listener)).toMatchObject({ value: 5, connected: true });
  });
});
