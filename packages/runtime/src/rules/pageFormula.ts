// Formulas the page evaluates itself: a formula that reads its own last answer
// (`{prev}`) or is evaluated on a period (`periodMs`), and a formula that reads
// such a formula through a `formula://` binding (the Formula Engine sees
// neither the page's state nor its formulas). Spec README, "Self-reading
// formulas":
//
// - evaluated once for each update of a binding (a binding's first value is
//   an update), and once per tick at t0 + k * periodMs, k = 1, 2, ... (no tick
//   at t0; t0 is the screen's start);
// - an evaluation needs a value for every binding: while one has none, or its
//   channel is lost, the formula is not evaluated and gives no current result,
//   and `{prev}` keeps the last answer; a formula with no bindings is
//   evaluated at every tick;
// - a binding whose channel reports itself lost or refused (any delivery that
//   is not connected, except the service's nothing-yet placeholder
//   `DISCONNECTED_PV` itself) is an input without a value and is reported as
//   `formula_input_missing`, before the first answer as after it, so the
//   formula's seed is not shown (spec README "initialValue"); a binding that
//   has not reported yet is not, and the seed holds;
// - a failed evaluation gives no answer and leaves `{prev}` as it was;
// - a tick the browser delays fires once, and missed ticks are not made up:
//   the next tick is the next point of the t0 grid after the clock's now, so
//   a clock advanced by T from t0 with no updates evaluates exactly
//   floor(T / periodMs) times. The ticks read `Date.now()` and `setTimeout`,
//   the page's clock, which a test clock (vitest fake timers, Playwright's
//   `page.clock`) replaces. A tick is evaluated only once `Date.now()` has
//   reached it, so under a held clock (Playwright `setFixedTime`) no tick is
//   evaluated however long the timers run.
//
// An answer is a read-only formula value: nothing here writes a channel.

import type {
  FormulaResultMeta,
  FormulaSeverity,
  FormulaSubscribeOptions,
  FormulaSubscriber,
} from '../formula.js';
import { DISCONNECTED_PV } from '@slaclab/canopy-screen-widgets';
import { FormulaError } from '../formula.js';
import { isFormulaRef } from '../formulaRef.js';
import { evaluatePyExpr, PyExprError, type PyStatus, type PyValue } from './pyExpr.js';

/** The reserved token of a formula's own last answer. */
export const PREV_TOKEN = 'prev';

/** What one binding's channel reports (a slice of PVData). */
export interface PageFormulaSample {
  readonly value: unknown;
  readonly connected: boolean;
  readonly severity?: unknown;
  readonly enumChoices?: unknown;
}

/** Where a page formula reads its bindings: a PV service, formula channels included. */
export interface PageFormulaSource {
  subscribe(address: string, listener: (data: PageFormulaSample) => void): () => void;
}

/**
 * A page formula's state that outlives one run of its evaluator (a screen
 * scope started again, an embedded screen drawn again): its last answer.
 */
export interface PageFormulaMemory {
  /** `{prev}`: the last answer, else the seed (`initialValue`, or 0). */
  prev: PyValue;
}

interface PageFormulaInput {
  /** Wire expression: bindings as `{key}`, the formula's last answer as `{prev}`. */
  readonly expression: string;
  /** Binding key to channel address, macros resolved. */
  readonly bindings: Readonly<Record<string, string>>;
  /** Evaluate again every `periodMs` ms on the t0 grid; absent: binding updates only. */
  readonly periodMs?: number | undefined;
  /** The screen's start (epoch ms, the page's clock): the origin of the tick grid. */
  readonly t0: number;
}

const SEVERITY_NAMES: readonly FormulaSeverity[] = ['NO_ALARM', 'MINOR', 'MAJOR', 'INVALID'];

/** A channel's severity as 0 to 3; anything past MAJOR (disconnected too) is INVALID. */
function severityNumber(severity: unknown): number {
  if (typeof severity !== 'number' || !Number.isFinite(severity) || severity <= 0) return 0;
  return Math.min(3, Math.floor(severity));
}

function scalar(value: unknown): PyValue {
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  return null;
}

interface Input {
  value: PyValue;
  usable: boolean;
  status: PyStatus;
}

/**
 * Run one page formula: subscribe its bindings on `source`, evaluate as the
 * header says, and report each answer (`onResult`, with the worst input
 * severity) or why there is none (`onError`). Returns the stop function,
 * which clears the tick timer and releases every binding.
 */
export function runPageFormula(
  source: PageFormulaSource,
  input: PageFormulaInput,
  memory: PageFormulaMemory,
  options: Pick<FormulaSubscribeOptions, 'onResult' | 'onError'>
): () => void {
  const keys = Object.keys(input.bindings);
  const inputs = new Map<string, Input>();
  let stopped = false;
  /** Whether every binding had a value at the last report (a loss is reported once). */
  let complete = false;
  /** Whether the missing input has been reported since the formula last had all of them. */
  let reported = false;

  const ready = () => keys.every((key) => inputs.get(key)?.usable === true);

  const evaluate = () => {
    if (stopped || !ready()) return;
    const values = new Map<string, PyValue>();
    const status = new Map<string, PyStatus>();
    for (const key of keys) {
      const own = inputs.get(key)!;
      values.set(key, own.value);
      status.set(key, own.status);
    }
    values.set(PREV_TOKEN, memory.prev);
    let value: PyValue;
    try {
      value = evaluatePyExpr(input.expression, values, status);
    } catch (err) {
      if (!(err instanceof PyExprError)) throw err;
      options.onError?.(err);
      return;
    }
    // Python None: no answer, as a local formula gives none.
    if (value === null) return;
    if (typeof value === 'number' && !Number.isFinite(value)) {
      options.onError?.(
        new FormulaError(
          'formula_type_error',
          `The result is not a finite number (${value})`,
          false
        )
      );
      return;
    }
    memory.prev = value;
    const worst = Math.max(0, ...keys.map((key) => inputs.get(key)!.status.severity));
    const meta: FormulaResultMeta = { severity: SEVERITY_NAMES[worst]! };
    options.onResult(value, meta);
  };

  const unsubscribes = Object.entries(input.bindings).map(([key, address]) =>
    source.subscribe(address, (data) => {
      if (stopped) return;
      const value = scalar(data.value);
      const usable = data.connected && value !== null;
      inputs.set(key, {
        value,
        usable,
        status: {
          connected: usable,
          severity: usable ? severityNumber(data.severity) : 3,
          labels:
            Array.isArray(data.enumChoices) && data.enumChoices.every((c) => typeof c === 'string')
              ? (data.enumChoices as string[])
              : undefined,
        },
      });
      if (!ready()) {
        // A loss after a full set, or a channel that reports itself lost or
        // refused before any value (the placeholder a service gives before its
        // first report is no report): an input without a value, once.
        const lost = !data.connected && data !== DISCONNECTED_PV;
        if ((complete || lost) && !reported) {
          complete = false;
          reported = true;
          options.onError?.(
            new FormulaError('formula_input_missing', `input '${address}' has no value`, true)
          );
        }
        return;
      }
      complete = true;
      reported = false;
      evaluate();
    })
  );

  let timer: ReturnType<typeof setTimeout> | undefined;
  const period = input.periodMs;
  if (period !== undefined && period > 0) {
    // k of the next tick; never repeats a k, whatever the clock says.
    let k = 0;
    const arm = () => {
      timer = setTimeout(tick, Math.max(0, input.t0 + k * period - Date.now()));
    };
    const next = () => {
      k = Math.max(k + 1, Math.floor((Date.now() - input.t0) / period) + 1);
      arm();
    };
    const tick = () => {
      if (stopped) return;
      // A timer that fires before the page's clock reaches its tick (a clock
      // held by a test, a timer run early) waits for it: the ticks follow the
      // clock, not the timer.
      if (Date.now() < input.t0 + k * period) {
        arm();
        return;
      }
      evaluate();
      next();
    };
    next();
  }

  return () => {
    stopped = true;
    clearTimeout(timer);
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}

/**
 * A screen scope's FormulaSubscriber for its rules: a spec that binds a
 * `formula://` channel (a rule over a formula the page evaluates, see
 * `compileRule`) is evaluated in the page over `source`, the scope's PV
 * service, which resolves that channel; every other spec goes to `inner`.
 */
export function createPageAwareFormulaSubscriber(
  source: PageFormulaSource,
  inner: FormulaSubscriber
): FormulaSubscriber {
  return {
    subscribe(spec, options) {
      if (!Object.values(spec.bindings).some(isFormulaRef)) return inner.subscribe(spec, options);
      return runPageFormula(
        source,
        { expression: spec.expression, bindings: spec.bindings, t0: Date.now() },
        { prev: 0 },
        options
      );
    },
  };
}
