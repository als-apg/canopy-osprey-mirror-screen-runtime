// The strip-chart showXAxis (caStripPlot XaxisEnabled):
// it reaches the StripChart widget through mapIRWidget as stated, and a strip
// chart without it maps without it, so the widget draws its time axis as today.

import { describe, expect, it } from 'vitest';
import { mapIRWidget } from './irMap.js';

describe('strip-chart showXAxis through mapIRWidget', () => {
  it('passes showXAxis false', () => {
    const stated = { showXAxis: false, xTitle: 'time', traces: [{ pv: 'DEV:A' }] };
    const m = mapIRWidget('strip-chart', stated);
    expect(m?.type).toBe('StripChart');
    expect(m?.props).toMatchObject(stated);
  });

  it('passes showXAxis true', () => {
    const m = mapIRWidget('strip-chart', { showXAxis: true, traces: [{ pv: 'DEV:A' }] });
    expect(m?.props).toMatchObject({ showXAxis: true });
  });

  it('maps a strip chart without showXAxis without it', () => {
    const m = mapIRWidget('strip-chart', { traces: [{ pv: 'DEV:A' }] });
    expect(m?.type).toBe('StripChart');
    expect(m?.props).not.toHaveProperty('showXAxis');
  });
});
