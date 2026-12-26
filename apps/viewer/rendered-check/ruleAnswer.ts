/**
 * What a rule answers in the rendered check, from the channels the page is
 * served. A rule reads a channel exactly as a widget is served it: the value
 * and connection of the mock's frame (hareFrames.ts), so a channel no fixture
 * names reads as the mock's default (the value 1, connected), and a channel
 * the mock serves unconnected gives no value. The expression is the runtime's
 * own compilation (compileRule.ts) evaluated by the runtime's evaluator
 * (pyExpr.ts).
 */
import type { FormulaDeclaration, MacroValues, Rule } from '@slaclab/canopy-screen-ir';
import { buildHareFrames } from '../e2e/hareFrames.js';
import type { MockChannel } from '../e2e/hareFrames.js';
import {
  compileRule,
  DEFAULT_ARM,
  RuleCompileError,
} from '../../../packages/runtime/src/rules/compileRule.js';
import { evaluatePyExpr, PyExprError } from '../../../packages/runtime/src/rules/pyExpr.js';
import type { PyStatus, PyValue } from '../../../packages/runtime/src/rules/pyExpr.js';
import { ENABLED_PROP, isDisabled } from '../../../packages/widgets/src/writeGate/inert.js';

const SEVERITY: Record<string, number> = { NO_ALARM: 0, MINOR: 1, MAJOR: 2, INVALID: 3 };

/** The channels a page is served, and how the pass serves them. */
export interface Served {
  channels: Readonly<Record<string, MockChannel>>;
  formulas: readonly FormulaDeclaration[];
  macros: MacroValues;
  /** The disconnected pass: every channel a fixture names is lost. */
  lost: boolean;
  isServed: (pv: string) => boolean;
}

/** The value, connection and severity a widget subscribed to `pv` receives. */
export function servedTo(
  pv: string,
  channels: Readonly<Record<string, MockChannel>>
): { value: unknown; connected: boolean; severity: string } {
  const frame = buildHareFrames({ type: 'diff', pvs: [pv], channels }) as {
    data: Record<string, { value: unknown; connected: boolean; severity: string }>;
  };
  return frame.data[pv]!;
}

export type Answer = { value: number | string } | { missing: string } | { fault: string };

/** An expression over `{token}` bindings, answered as the Formula Engine would. */
export function answer(expression: string, bindings: Record<string, string>, at: Served): Answer {
  const values = new Map<string, PyValue>();
  const status = new Map<string, PyStatus>();
  for (const [token, pv] of Object.entries(bindings)) {
    const dto = servedTo(pv, at.channels);
    if (!dto.connected || (at.lost && at.isServed(pv))) return { missing: pv };
    const v = dto.value;
    values.set(token, typeof v === 'number' || typeof v === 'string' ? v : null);
    status.set(token, {
      severity: SEVERITY[dto.severity] ?? 0,
      connected: true,
      labels: at.channels[pv]?.enumChoices,
    });
  }
  try {
    const value = evaluatePyExpr(expression, values, status);
    if (value === null) return { fault: `${expression}: no value` };
    return { value: typeof value === 'boolean' ? Number(value) : value };
  } catch (error) {
    if (!(error instanceof PyExprError)) throw error;
    return { fault: `${expression}: ${error.message}` };
  }
}

/**
 * The answer of every rule on `enabled` over a node: its own and its
 * ancestors' (`chain`, outermost first). 'none' without such a rule,
 * 'unanswered' when one has no answer (the node is then inert for want of
 * one), false when one disables it, else true.
 */
export type RuleEnabled = boolean | 'none' | 'unanswered';
export function ruleEnabled(
  chain: readonly { rules?: readonly Rule[] }[],
  at: Served
): RuleEnabled {
  let seen = false;
  let off = false;
  for (const node of chain)
    for (const rule of node.rules ?? []) {
      if (rule.targetProperty !== 'enabled') continue;
      seen = true;
      let compiled;
      try {
        compiled = compileRule(rule, at.formulas, at.macros);
      } catch (error) {
        if (error instanceof RuleCompileError) return 'unanswered';
        throw error;
      }
      let value: unknown;
      if (compiled.kind === 'static') value = compiled.value;
      else {
        const spec = compiled.spec as { expression?: string; bindings?: Record<string, string> };
        if (spec.expression === undefined) return 'unanswered';
        const a = answer(spec.expression, spec.bindings ?? {}, at);
        if (!('value' in a)) return 'unanswered';
        if (compiled.kind === 'formula') value = a.value;
        else if (a.value === DEFAULT_ARM) value = compiled.default;
        else if (typeof a.value === 'number' && a.value >= 0 && a.value < compiled.values.length)
          value = compiled.values[a.value];
        else return 'unanswered';
      }
      if (isDisabled({ [ENABLED_PROP]: value })) off = true;
    }
  return !seen ? 'none' : off ? false : true;
}
