import { describe, expect, it } from 'vitest';
import type { Rule } from '@slaclab/canopy-screen-ir';
import { answer, ruleEnabled, servedTo } from './ruleAnswer.js';

const served = (pv: string) => pv.startsWith('SRV:');
const enabledRule = (pv: string, expression = '{0} == 0'): Rule =>
  ({
    targetProperty: 'enabled',
    pvs: [{ name: pv, trigger: true }],
    conditions: [{ expression, value: true }],
    default: false,
  }) as unknown as Rule;
const at = (channels = {}, lost = false) => ({
  channels,
  formulas: [],
  macros: {},
  lost,
  isServed: served,
});

describe('what a rule reads is what a widget is served', () => {
  it('an unlisted channel: the mock default, 1, connected', () => {
    expect(servedTo('NOT:LISTED', {})).toMatchObject({ value: 1, connected: true });
    expect(answer('{0} == 1', { '0': 'NOT:LISTED' }, at())).toEqual({ value: 1 });
  });

  it('a stated value is read as stated', () => {
    expect(answer('{0} + 1', { '0': 'SRV:A' }, at({ 'SRV:A': { value: 0.5 } }))).toEqual({
      value: 1.5,
    });
  });

  it('a channel that is not connected gives no value, whether a fixture names it or not', () => {
    expect(answer('{0}', { '0': 'SRV:A' }, at({ 'SRV:A': { connected: false } }))).toMatchObject({
      missing: 'SRV:A',
    });
    expect(answer('{0}', { '0': 'X:A' }, at({ 'X:A': { connected: false } }))).toMatchObject({
      missing: 'X:A',
    });
  });

  it('the disconnected pass loses every served input, and leaves the others as served', () => {
    expect(answer('{0}', { '0': 'SRV:A' }, at({}, true))).toMatchObject({ missing: 'SRV:A' });
    expect(answer('{0}', { '0': 'X:A' }, at({}, true))).toEqual({ value: 1 });
  });

  it('an expression outside the evaluator is a fault, not a value', () => {
    expect(answer('{0} ~~ 1', { '0': 'X:A' }, at())).toHaveProperty('fault');
  });
});

describe('the answer of the enabled rules over a node', () => {
  it('no enabled rule on the node or above it', () => {
    expect(ruleEnabled([{}, { rules: [] }], at())).toBe('none');
  });

  it('false while the condition does not hold, true while it does', () => {
    const chain = [{}, { rules: [enabledRule('SRV:AO')] }];
    expect(ruleEnabled(chain, at({ 'SRV:AO': { value: 0.5 } }))).toBe(false);
    expect(ruleEnabled(chain, at({ 'SRV:AO': { value: 0 } }))).toBe(true);
  });

  it('a rule on an ancestor counts as the node’s own', () => {
    expect(
      ruleEnabled([{ rules: [enabledRule('SRV:AO')] }, {}], at({ 'SRV:AO': { value: 2 } }))
    ).toBe(false);
  });

  it('a rule without an answer is unanswered, and outranks every other answer', () => {
    const chain = [{ rules: [enabledRule('SRV:AO')] }, { rules: [enabledRule('SRV:B')] }];
    expect(ruleEnabled(chain, at({ 'SRV:AO': { value: 5 }, 'SRV:B': { connected: false } }))).toBe(
      'unanswered'
    );
  });

  it('rules on other properties are not read', () => {
    const shown = { ...enabledRule('SRV:AO'), targetProperty: 'visible' } as unknown as Rule;
    expect(ruleEnabled([{ rules: [shown] }], at({ 'SRV:AO': { value: 5 } }))).toBe('none');
  });
});
