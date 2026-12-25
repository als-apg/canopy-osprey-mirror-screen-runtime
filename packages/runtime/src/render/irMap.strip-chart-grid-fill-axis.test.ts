// A strip chart's grid colour, fill trace, time-axis title, per-end axis
// sources and time-axis form reach the StripChart widget through mapIRWidget
// as stated.

import { describe, expect, it } from 'vitest';
import { mapIRWidget } from './irMap.js';

describe('strip-chart through mapIRWidget', () => {
  it('passes gridColor, fill traces, xTitle, axis sources and the time-axis form', () => {
    const stated = {
      gridColor: '#808080',
      xTitle: 'time',
      timeAxis: 'elapsed',
      elapsedUnit: 'minute',
      xTicks: 6,
      traces: [{ pv: 'DEV:A', traceType: 'fill', color: '#ff0000', axis: 0 }],
      yAxes: [
        {
          autoscale: false,
          minimum: 0,
          maximum: 100,
          minSource: 'channel',
          maxSource: 'stated',
          logScale: true,
        },
      ],
      showLegend: true,
    };
    const m = mapIRWidget('strip-chart', stated);
    expect(m?.type).toBe('StripChart');
    expect(m?.props).toMatchObject(stated);
  });

  it('passes a strip chart without the new fields unchanged', () => {
    const stated = { traces: [{ pv: 'DEV:A' }], yAxes: [{ minimum: 0, maximum: 1 }] };
    const m = mapIRWidget('strip-chart', stated);
    expect(m?.props).toMatchObject(stated);
    expect(m?.props).not.toHaveProperty('timeAxis');
    expect(m?.props).not.toHaveProperty('gridColor');
  });
});
