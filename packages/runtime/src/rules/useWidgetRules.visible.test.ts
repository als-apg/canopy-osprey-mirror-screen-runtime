// A rule on `visible` with no current result has a reason, as a rule on
// `enabled` has: before the first answer, when the formula service is silent,
// erroring or gone, when a result carries no value, and when a rule that had
// answered loses its service. The hook reports it beside `enabledUnanswered`
// and leaves the output undefined; the renderer draws the widget as an
// outline only. `visibleAwaiting` tells the first wait (nothing drawn yet)
// from a rule that has failed or timed out (the outline).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import type { Rule } from '@slaclab/canopy-screen-ir';
import type {
  FormulaScalarValue,
  FormulaSpec,
  FormulaSubscribeOptions,
  FormulaSubscriber,
} from '../formula.js';
import {
  AWAITING_ANSWER,
  FormulaError,
  FormulaSubscriberContext,
  formulaStartTimeoutMs,
  NO_ANSWER,
  setFormulaStartTimeoutMs,
} from '../formula.js';
import {
  NO_VALUE_ANSWER,
  UNREADABLE_RULE,
  UNREADABLE_VISIBLE_RULE,
  useWidgetRulesState,
} from './useWidgetRules.js';

class Stub implements FormulaSubscriber {
  readonly subscriptions: { spec: FormulaSpec; options: FormulaSubscribeOptions }[] = [];
  subscribe(spec: FormulaSpec, options: FormulaSubscribeOptions): () => void {
    this.subscriptions.push({ spec, options });
    return () => {};
  }
  result(value: FormulaScalarValue): void {
    act(() => {
      for (const s of this.subscriptions) s.options.onResult(value);
    });
  }
  noValue(): void {
    act(() => {
      for (const s of this.subscriptions) s.options.onNoValue?.();
    });
  }
  error(code: string, message: string, retryable = true): void {
    act(() => {
      for (const s of this.subscriptions)
        s.options.onError?.(new FormulaError(code, message, retryable));
    });
  }
}

const START = formulaStartTimeoutMs();
let stub: Stub;

beforeEach(() => {
  stub = new Stub();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  setFormulaStartTimeoutMs(START);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ladder = (target: string): Rule =>
  ({
    id: `r-${target}`,
    name: target,
    targetProperty: target,
    default: false,
    pvs: [{ name: 'DEV:SHOW', trigger: true }],
    conditions: [{ expression: '{0} == 1', value: true }],
  }) as Rule;

const staticVisible: Rule = {
  id: 'r-static',
  name: 'static',
  targetProperty: 'visible',
  default: true,
  pvs: [],
  conditions: [],
} as Rule;

const brokenVisible: Rule = {
  id: 'r-broken',
  name: 'broken',
  targetProperty: 'visible',
  default: true,
  formula: 'nope',
} as Rule;

const NO_MACROS = {};
const NO_FORMULAS: never[] = [];

function withStub({ children }: { children: ReactNode }) {
  return createElement(FormulaSubscriberContext.Provider, { value: stub }, children);
}

function withoutService({ children }: { children: ReactNode }) {
  return createElement(FormulaSubscriberContext.Provider, { value: null }, children);
}

function renderRules(rules: readonly Rule[], wrapper: typeof withStub = withStub) {
  return renderHook(() => useWidgetRulesState(rules, NO_FORMULAS, NO_MACROS), { wrapper });
}

describe('useWidgetRulesState: visibleUnanswered', () => {
  it('awaiting the first answer: the reason says so, the output stays undefined', () => {
    const { result } = renderRules([ladder('visible')]);
    expect(result.current.visibleUnanswered).toBe(AWAITING_ANSWER);
    expect(result.current.outputs).toEqual([undefined]);
    expect(result.current.enabledUnanswered).toBeNull();
  });

  it('an answer clears it and the output follows the answer', () => {
    const { result } = renderRules([ladder('visible')]);
    stub.result(0);
    expect(result.current.visibleUnanswered).toBeNull();
    expect(result.current.outputs).toEqual([true]);
  });

  it('silent service: no answer in time gives NO_ANSWER', () => {
    vi.useFakeTimers();
    setFormulaStartTimeoutMs(20);
    const { result } = renderRules([ladder('visible')]);
    act(() => {
      vi.advanceTimersByTime(25);
    });
    expect(result.current.visibleUnanswered).toBe(NO_ANSWER);
    expect(result.current.outputs).toEqual([undefined]);
  });

  it('no formula service in context: NO_ANSWER', () => {
    const { result } = renderRules([ladder('visible')], withoutService);
    expect(result.current.visibleUnanswered).toBe(NO_ANSWER);
    expect(result.current.outputs).toEqual([undefined]);
  });

  it('an error gives its message', () => {
    const { result } = renderRules([ladder('visible')]);
    stub.error('FORMULA_INVALID', 'bad spec', false);
    expect(result.current.visibleUnanswered).toBe(
      new FormulaError('FORMULA_INVALID', 'bad spec', false).message
    );
    expect(result.current.outputs).toEqual([undefined]);
  });

  it('a result without a value gives NO_VALUE_ANSWER', () => {
    const { result } = renderRules([ladder('visible')]);
    stub.noValue();
    expect(result.current.visibleUnanswered).toBe(NO_VALUE_ANSWER);
    expect(result.current.outputs).toEqual([undefined]);
  });

  it('answered, then the service is lost: the reason is back', () => {
    const { result } = renderRules([ladder('visible')]);
    stub.result(0);
    expect(result.current.visibleUnanswered).toBeNull();
    stub.error('ws_disconnected', 'Formula connection lost.');
    expect(result.current.visibleUnanswered).toBe(
      new FormulaError('ws_disconnected', 'Formula connection lost.', true).message
    );
    expect(result.current.outputs).toEqual([undefined]);
  });

  it('a static rule on visible has a result: null', () => {
    const { result } = renderRules([staticVisible]);
    expect(result.current.visibleUnanswered).toBeNull();
    expect(result.current.outputs).toEqual([true]);
  });

  it('an unreadable rule on visible names visibility, not enabling', () => {
    const { result } = renderRules([brokenVisible]);
    expect(result.current.visibleUnanswered).toBe(UNREADABLE_VISIBLE_RULE);
    expect(UNREADABLE_VISIBLE_RULE).toBe('the rule that shows this widget cannot be evaluated');
    expect(result.current.enabledUnanswered).toBeNull();
    expect(result.current.outputs).toEqual([undefined]);
  });

  it('keeps visible and enabled apart: each reason comes from its own rules', () => {
    const { result } = renderRules([ladder('visible'), brokenVisible, ladder('foregroundColor')]);
    expect(result.current.visibleUnanswered).toBe(`${AWAITING_ANSWER}; ${UNREADABLE_VISIBLE_RULE}`);
    expect(result.current.enabledUnanswered).toBeNull();

    const enabled = renderRules([{ ...brokenVisible, targetProperty: 'enabled' } as Rule]);
    expect(enabled.result.current.enabledUnanswered).toBe(UNREADABLE_RULE);
    expect(enabled.result.current.visibleUnanswered).toBeNull();
  });
});

describe('useWidgetRulesState: visibleAwaiting', () => {
  it('true while the rule waits for its first answer, within the start wait', () => {
    const { result } = renderRules([ladder('visible')]);
    expect(result.current.visibleAwaiting).toBe(true);
  });

  it('false once the start wait has passed with no answer', () => {
    vi.useFakeTimers();
    setFormulaStartTimeoutMs(20);
    const { result } = renderRules([ladder('visible')]);
    expect(result.current.visibleAwaiting).toBe(true);
    act(() => {
      vi.advanceTimersByTime(25);
    });
    expect(result.current.visibleAwaiting).toBe(false);
    expect(result.current.visibleUnanswered).toBe(NO_ANSWER);
  });

  it('false on an answer, an error, a result without a value, and with no service', () => {
    const answered = renderRules([ladder('visible')]);
    stub.result(0);
    expect(answered.result.current.visibleAwaiting).toBe(false);

    stub = new Stub();
    const errored = renderRules([ladder('visible')]);
    stub.error('formula_input_missing', 'input DEV:SHOW has no value');
    expect(errored.result.current.visibleAwaiting).toBe(false);

    stub = new Stub();
    const empty = renderRules([ladder('visible')]);
    stub.noValue();
    expect(empty.result.current.visibleAwaiting).toBe(false);

    expect(renderRules([ladder('visible')], withoutService).result.current.visibleAwaiting).toBe(
      false
    );
  });

  it('false when another rule on visible has already failed', () => {
    const { result } = renderRules([ladder('visible'), brokenVisible]);
    expect(result.current.visibleAwaiting).toBe(false);
  });

  it('false for a rule on another prop that waits', () => {
    const { result } = renderRules([ladder('enabled')]);
    expect(result.current.visibleAwaiting).toBe(false);
  });
});
