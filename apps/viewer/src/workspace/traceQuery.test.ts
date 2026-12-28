import { describe, expect, it } from 'vitest';
import { describeTraceQuery, readTraceQuery } from './traceQuery.js';

const json = (value: unknown) => encodeURIComponent(JSON.stringify(value));
const plots = (value: object) => `plots=${json({ v: 1, ...value })}`;

describe('readTraceQuery', () => {
  it('reads the first plot from its keys and the others from plots=', () => {
    const second = { range: 'custom', from: '2026-09-30T10:00Z', pvs: ['B', 'C'], plot: {} };
    const query = `pv=A&range=-2h&plot=${json({ v: 1 })}&${plots({ plots: [second, {}] })}`;
    expect(readTraceQuery(query)).toEqual({
      plots: [
        { pvs: ['A'], range: '-2h', from: '', to: '', settings: true },
        { pvs: ['B', 'C'], range: 'custom', from: '2026-09-30T10:00Z', to: '', settings: true },
        { pvs: [], range: null, from: '', to: '', settings: false },
      ],
      formulas: [],
    });
  });

  it('reads the inputs of every formula curve, and drops one without an expression', () => {
    const formulas = [
      { plot: 0, expression: '{a}+{b}', inputs: { a: 'A', b: 'B' } },
      { expression: '1' },
      { inputs: { a: 'C' } },
      7,
    ];
    expect(readTraceQuery(`pv=A&${plots({ formulas })}`).formulas).toEqual([
      { inputs: ['A', 'B'] },
      { inputs: [] },
    ]);
  });

  it('ignores blank and unusable names', () => {
    const query = `pv=&pv=+&pv=A&${plots({ plots: [{ pvs: ['', ' ', 3, 'B'] }, { pvs: 'C' }, 'D'] })}`;
    expect(readTraceQuery(query).plots.map((plot) => plot.pvs)).toEqual([['A'], ['B'], [], []]);
  });

  it.each([
    '{',
    '[]',
    'null',
    '{"v":2,"plots":[{"pvs":["B"]}]}',
    '{"v":1,"plots":{},"formulas":1}',
  ])('has the first plot only when Trace does not read plots=%s', (value) => {
    const read = readTraceQuery(`pv=A&plots=${encodeURIComponent(value)}`);
    expect(read.plots.map((plot) => plot.pvs)).toEqual([['A']]);
    expect(read.formulas).toEqual([]);
  });
});

describe('describeTraceQuery', () => {
  const formula = { plot: 1, expression: '{a}*2', inputs: { a: 'B' } };

  it('counts the channels of every plot, each once', () => {
    expect(describeTraceQuery('pv=A&range=-1h')).toBe('1 PV and the time range');
    expect(describeTraceQuery(`pv=A&pv=B&${plots({ plots: [{ pvs: ['B', 'C'] }] })}`)).toBe(
      '3 PVs and the time range'
    );
  });

  it('names the formula curves, whose inputs are no curves of their own', () => {
    const more = { plots: [{ pvs: ['B'] }], formulas: [formula] };
    expect(describeTraceQuery(`pv=A&${plots(more)}`)).toBe(
      '2 PVs, 1 formula curve and the time range'
    );
    const two = { ...more, formulas: [formula, { ...formula, inputs: { a: 'X' } }] };
    expect(describeTraceQuery(`pv=A&plot=${json({ v: 1 })}&${plots(two)}`)).toBe(
      '2 PVs, 2 formula curves, the time range and the axis settings'
    );
  });

  it('names the axis settings of any plot', () => {
    const more = { plots: [{ pvs: ['B'], plot: { title: 'Second' } }] };
    expect(describeTraceQuery(`pv=A&${plots(more)}`)).toBe(
      '2 PVs, the time range and the axis settings'
    );
  });
});
