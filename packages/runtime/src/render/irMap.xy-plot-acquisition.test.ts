// The xy-plot acquisition: a caCartesianPlot's trigger, erase and count
// channels, eraseMode, count and plotMode reach the XYPlot widget through
// mapIRWidget as stated, the three channels are channels of the node like its
// curve channels, and a PyDM or Phoebus xy-plot without the fields maps as
// before.

import { describe, expect, it } from 'vitest';
import { nodeChannels } from './collectPVs.js';
import { mapIRWidget } from './irMap.js';

const CURVES = [{ x_channel: 'SIM:X', y_channel: 'SIM:Y' }];

const TRIGGERED = {
  curves: CURVES,
  triggerChannel: 'SIM:TRIG',
  eraseChannel: 'SIM:ERASE',
  eraseMode: 'ifZero',
  countChannel: 'SIM:N',
  plotMode: 'stopAtCount',
};

const COUNTED = { curves: CURVES, count: 50, plotMode: 'lastCount' };

describe('xy-plot acquisition through mapIRWidget', () => {
  it('passes the trigger, erase and count channels, eraseMode, count and plotMode', () => {
    for (const source of [undefined, 'caqtdm-converter']) {
      for (const stated of [TRIGGERED, COUNTED]) {
        const m = mapIRWidget('xy-plot', stated, source);
        expect(m?.type).toBe('XYPlot');
        expect(m?.props).toMatchObject(stated);
      }
    }
  });

  it('names the trigger, erase and count channels among the node channels', () => {
    expect(nodeChannels('xy-plot', TRIGGERED as never)).toEqual([
      'SIM:X',
      'SIM:Y',
      'SIM:TRIG',
      'SIM:ERASE',
      'SIM:N',
    ]);
    expect(nodeChannels('xy-plot', COUNTED as never)).toEqual(['SIM:X', 'SIM:Y']);
  });

  it('maps a PyDM xy-plot without the fields unchanged', () => {
    const stated = {
      title: 'Orbit',
      curves: [{ name: 'a', x_channel: null, y_channel: 'ca://Y', lineStyle: 1, symbol: 'o' }],
      xAxis: { name: 'Axis X', label: 'pos', autoRange: true },
      yAxes: [{ name: 'Axis 1', label: null, autoRange: true }],
    };
    const m = mapIRWidget('xy-plot', stated, 'pydm-converter');
    expect(m?.props).toEqual(stated);
    for (const k of ['triggerChannel', 'eraseChannel', 'count', 'countChannel', 'plotMode']) {
      expect(m?.props).not.toHaveProperty(k);
    }
  });

  it('maps a Phoebus xy-plot without the fields unchanged', () => {
    const stated = {
      title: 'Phoebus',
      curves: [{ x_channel: 'pva://X', y_channel: 'pva://Y', color: '#0000ff' }],
      xAxis: { name: 'x', autoRange: false, minRange: 0, maxRange: 100 },
      yAxes: [{ name: 'y', autoRange: true }],
    };
    expect(mapIRWidget('xy-plot', stated, 'bob-converter')?.props).toEqual(stated);
  });
});
