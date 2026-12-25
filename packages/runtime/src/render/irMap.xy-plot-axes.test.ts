// The xy-plot axes: a caCartesianPlot's time X axis, tick count and
// channel-scaled ranges reach the XYPlot widget through mapIRWidget as stated,
// the limit channels are channels of the node like its curve channels, and a
// PyDM or Phoebus xy-plot without the fields maps as before.

import { describe, expect, it } from 'vitest';
import { nodeChannels } from './collectPVs.js';
import { mapIRWidget } from './irMap.js';

const CAQTDM_XY = {
  curves: [{ x_channel: 'SIM:X', y_channel: 'SIM:Y' }],
  xAxis: {
    name: 'x',
    timeScale: true,
    ticks: 5,
    rangeFromChannel: true,
    autoRange: false,
    minRange: 0,
    maxRange: 1,
  },
  yAxes: [
    {
      name: 'y',
      rangeFromChannel: true,
      autoRange: false,
      minChannel: 'SIM:YLO',
      maxChannel: 'SIM:YHI',
    },
  ],
};

describe('xy-plot axes through mapIRWidget', () => {
  it('passes timeScale, ticks, rangeFromChannel and the limit channels', () => {
    for (const source of [undefined, 'caqtdm-converter']) {
      const m = mapIRWidget('xy-plot', CAQTDM_XY, source);
      expect(m?.type).toBe('XYPlot');
      expect(m?.props).toMatchObject(CAQTDM_XY);
    }
  });

  it('names the limit channels among the node channels, beside the curve channels', () => {
    expect(nodeChannels('xy-plot', CAQTDM_XY as never)).toEqual([
      'SIM:X',
      'SIM:Y',
      'SIM:YLO',
      'SIM:YHI',
    ]);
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
    expect(m?.props.xAxis).not.toHaveProperty('ticks');
  });

  it('maps a Phoebus xy-plot without the fields unchanged', () => {
    const stated = {
      title: 'Phoebus',
      foregroundColor: '#000000',
      backgroundColor: '#ffffff',
      curves: [{ x_channel: 'pva://X', y_channel: 'pva://Y', color: '#0000ff' }],
      xAxis: { name: 'x', autoRange: false, minRange: 0, maxRange: 100 },
      yAxes: [{ name: 'y', autoRange: true, color: '#ff0000' }],
    };
    const m = mapIRWidget('xy-plot', stated, 'bob-converter');
    expect(m?.props).toEqual(stated);
  });
});
