// What an agent's Trace query may carry: ranges in local time and UTC, on every
// plot, and at most 12 channels over all plots and formula inputs.

import { describe, expect, it } from 'vitest';
import { isAgentQuery, toolSpec, withChannels } from './tools.js';

const trace = toolSpec('trace')!;
const NOW = Date.parse('2026-10-18T12:00:00Z');
const accepts = (query: string) => isAgentQuery(trace, query, NOW);
const plots = (value: object) => `plots=${encodeURIComponent(JSON.stringify({ v: 1, ...value }))}`;
const names = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `P${from + i}`);
const pvKeys = (pvs: readonly string[]) => pvs.map((pv) => `pv=${pv}`).join('&');

describe("the range of an agent's Trace query", () => {
  it.each([
    'from=2026-09-30T17:00:00Z&to=2026-09-30T18:00:00Z',
    'from=2026-09-30T17:00Z&to=2026-09-30T17:00:00.250Z',
    'from=2026-09-30T17:00:00Z',
    'from=2026-10-18T11:59:59Z',
    'from=2026-09-30T10:00&to=2026-09-30T11:30',
  ])('is read: %s', (range) => {
    expect(accepts(`pv=A&range=custom&${range}`)).toBe(true);
  });

  it.each([
    'from=2026-09-30Z',
    'from=2026-09-30T17Z',
    'from=2026-13-30T17:00:00Z',
    'from=2026-09-30T17:00:00ZZ',
    'from=2026-09-30T17:00:00z',
    'from=2026-09-30T17:00:00%2B02:00',
    'from=2026-09-30T17:00:00Z&to=2026-09-30T18Z',
    'from=2026-09-30T18:00:00Z&to=2026-09-30T17:00:00Z',
    'from=2026-09-30T18:00:00Z&to=2026-09-30T18:00:00Z',
    'from=2026-10-18T12:00:01Z',
  ])('is refused: %s', (range) => {
    expect(accepts(`pv=A&range=custom&${range}`)).toBe(false);
  });

  it.each(['-40s', '-37.5s', '-1.5h', '-1M'])('may be relative: %s', (range) => {
    expect(accepts(`pv=A&range=${range}`)).toBe(true);
    expect(accepts(`pv=A&${plots({ plots: [{ range }] })}`)).toBe(true);
  });

  it('is read on every plot', () => {
    const on2 = (entry: object) => accepts(`pv=A&range=-1h&${plots({ plots: [entry] })}`);
    expect(on2({ pvs: ['B'] })).toBe(true);
    expect(on2({ range: '-2d' })).toBe(true);
    expect(on2({ range: 'custom', from: '2026-09-30T17:00:00Z' })).toBe(true);
    expect(on2({ range: 'custom', from: '2026-09-30T17Z' })).toBe(false);
    expect(on2({ range: 'custom' })).toBe(false);
    expect(on2({ range: 'yesterday' })).toBe(false);
    expect(on2({ range: 5 })).toBe(false);
    expect(on2({ range: ['-1h'] })).toBe(false);
    expect(on2({ range: { toString: 1 } })).toBe(false);
  });
});

describe('the cap of 12 channels', () => {
  const first = `${pvKeys(names(1, 6))}&range=-1h`;
  const on2 = (pvs: string[], inputs: Record<string, string> = {}) =>
    `${first}&${plots({ plots: [{ pvs }], formulas: [{ plot: 1, expression: '{a}', inputs }] })}`;

  it('counts each channel of all plots and formula inputs once', () => {
    expect(accepts(on2(names(5, 12), { a: 'P7', b: 'P12' }))).toBe(true);
    expect(accepts(on2(names(7, 13)))).toBe(false);
    expect(accepts(on2(names(7, 12), { a: 'P13' }))).toBe(false);
  });

  it('does not count a formula curve Trace drops', () => {
    const plot5 = { plot: 5, expression: '{a}', inputs: { a: 'P13' } };
    expect(accepts(`${pvKeys(names(1, 12))}&${plots({ formulas: [plot5] })}`)).toBe(true);
    expect(accepts(`${pvKeys(names(1, 12))}&${plots({ formulas: [{ ...plot5, plot: 0 }] })}`)).toBe(
      false
    );
  });

  it('holds for a channel added to a tab opened from a record', () => {
    const query = on2(names(7, 11));
    expect(withChannels(trace, query, ['P12'])).toBe(`${query}&pv=P12`);
    expect(withChannels(trace, query, ['P12', 'P13'])).toBeNull();
    // A channel of another plot takes no room on the first one.
    expect(withChannels(trace, on2(names(7, 12)), ['P12'])).toBe(`${on2(names(7, 12))}&pv=P12`);
  });

  it('leaves a query over the cap as it is when its first plot has the channel', () => {
    const query = on2(names(7, 13));
    expect(withChannels(trace, query, ['P1'])).toBe(query);
  });
});
