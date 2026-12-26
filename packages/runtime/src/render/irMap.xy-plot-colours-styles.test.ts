// A caCartesianPlot's surround and grid colours, its caQtDM trace types and
// symbol names reach the XYPlot widget through mapIRWidget as stated, and a
// PyDM or Phoebus xy-plot without them maps as before.

import { describe, expect, it } from 'vitest';
import { mapIRWidget } from './irMap.js';

describe('xy-plot through mapIRWidget', () => {
  it('passes surroundColor, gridColor and the caQtDM trace types and symbols', () => {
    const stated = {
      foregroundColor: '#000000',
      backgroundColor: '#000000',
      surroundColor: '#85bee8',
      gridColor: '#a0a0a4',
      curves: [
        {
          x_channel: 'X',
          y_channel: 'A',
          traceType: 'sticks',
          symbol: 'triangleDown',
          symbolSize: 6,
        },
        { x_channel: 'X', y_channel: 'B', traceType: 'horizontalSticks', symbol: 'hexagon' },
        { x_channel: 'X', y_channel: 'C', traceType: 'step', symbol: 'star2' },
        { x_channel: 'X', y_channel: 'D', traceType: 'fill', color: '#ff0000' },
        { x_channel: 'X', y_channel: 'E', traceType: 'none', symbol: 'cross' },
      ],
    };
    const m = mapIRWidget('xy-plot', stated);
    expect(m?.type).toBe('XYPlot');
    expect(m?.props).toMatchObject(stated);
  });

  it('maps a PyDM xy-plot without the new fields unchanged', () => {
    const stated = {
      title: 'Orbit',
      showLegend: true,
      foregroundColor: '#000000',
      backgroundColor: '#ffffff',
      curves: [
        {
          name: 'a',
          x_channel: null,
          y_channel: 'ca://Y',
          lineStyle: 1,
          symbol: 'o',
          redraw_mode: 2,
          bufferSizeChannelAddress: null,
        },
      ],
      yAxes: [{ name: 'Axis 1', label: null, autoRange: true }],
    };
    const m = mapIRWidget('xy-plot', stated);
    expect(m?.props).toEqual(stated);
  });

  it('maps a Phoebus xy-plot without the new fields unchanged', () => {
    const stated = {
      title: 'Phoebus',
      foregroundColor: '#000000',
      backgroundColor: '#ffffff',
      xAxis: { label: 'X', autoRange: false, minRange: 0, maxRange: 10, grid: true },
      yAxes: [{ name: 'y0', color: '#0000ff', grid: true }],
      curves: [{ y_channel: 'pva://A', traceType: 'line', symbol: 'x', color: '#ff0000' }],
    };
    const m = mapIRWidget('xy-plot', stated);
    expect(m?.props).toEqual(stated);
    expect(m?.props).not.toHaveProperty('surroundColor');
    expect(m?.props).not.toHaveProperty('gridColor');
  });
});
