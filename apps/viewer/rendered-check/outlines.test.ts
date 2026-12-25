// What the check makes of an outline of an unanswered visibility rule (outlines.ts).

import { describe, expect, it } from 'vitest';
import {
  ancestorsOf,
  AWAITING_ANSWER,
  explainOutline,
  NO_ANSWER,
  outlineHolding,
  splitReasons,
} from './outlines.js';
import type { OutlineContext } from './outlines.js';
import { isRefused } from './pvNames.js';

const LOST = new Set(['CAM:LOST']);
const data: OutlineContext = {
  held: false,
  notServed: (pv) => isRefused(pv) || LOST.has(pv),
  engineFaults: [],
};

describe('reasons', () => {
  it('keeps a message that holds "; " in one reason', () => {
    const circular =
      "formula_circular_reference: Binding 'a' references a derived formula 'formula:x'; formula-of-formula composition is not supported";
    expect(splitReasons(`${circular}; ${NO_ANSWER}`)).toEqual([circular, NO_ANSWER]);
  });
});

describe('explainOutline', () => {
  it('explains a refusal by the server', () => {
    expect(
      explainOutline('invalid_pv_name: PV name contains an unexpected protocol prefix', data)
    ).toBe('the server refuses a binding (invalid_pv_name)');
  });

  it('explains a missing input only when the mock does not serve it', () => {
    expect(explainOutline("formula_input_missing: PVs not available: ['CAM:LOST']", data)).toBe(
      'input not served: CAM:LOST'
    );
    expect(
      explainOutline("formula_input_missing: PVs not available: ['CAM:SERVED']", data)
    ).toBeNull();
  });

  it('explains no answer by held rules or an evaluator fault, else not', () => {
    expect(explainOutline(NO_ANSWER, { ...data, held: true })).toBe('rules held');
    expect(explainOutline(NO_ANSWER, { ...data, engineFaults: ['{0} ~ {1}: unknown'] })).toBe(
      'the mock evaluator could not answer (engineFaults)'
    );
    expect(explainOutline(NO_ANSWER, data)).toBeNull();
  });

  it('never explains the start wait, an unreadable rule or no reason', () => {
    expect(explainOutline(AWAITING_ANSWER, { ...data, held: true })).toBeNull();
    expect(explainOutline('the rule that shows this widget cannot be evaluated', data)).toBeNull();
    expect(explainOutline('', data)).toBeNull();
  });

  it('needs every reason explained', () => {
    expect(
      explainOutline(
        `invalid_pv_name: PV name contains an unexpected protocol prefix; ${NO_ANSWER}`,
        data
      )
    ).toBeNull();
  });
});

describe('outlineHolding', () => {
  const ancestors = ancestorsOf({
    id: 'root',
    children: [{ id: 'w-1', children: [{ id: 'w-2', children: [{ id: 'w-3' }] }] }, { id: 'w-9' }],
  });

  it('finds the node itself or its nearest outlined ancestor', () => {
    expect(outlineHolding('w-3', ancestors, new Set(['w-1']))).toBe('w-1');
    expect(outlineHolding('w-3', ancestors, new Set(['w-1', 'w-2']))).toBe('w-2');
    expect(outlineHolding('w-2', ancestors, new Set(['w-2']))).toBe('w-2');
  });

  it('is null for a node no outline holds', () => {
    expect(outlineHolding('w-9', ancestors, new Set(['w-1']))).toBeNull();
    expect(outlineHolding('unknown', ancestors, new Set(['w-1']))).toBeNull();
  });
});
