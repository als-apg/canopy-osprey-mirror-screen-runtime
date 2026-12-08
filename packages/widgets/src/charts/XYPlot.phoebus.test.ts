// The Phoebus look of an xy plot (a converted Phoebus display): its axes in the
// plot's foreground with rtplot's tick steps, an autoscaled axis on 0 to 10 until
// it has data, and the legend under the plot from its left edge. Without it the
// plot keeps the chrome and ranges it always had.
import { describe, expect, it, vi } from 'vitest';
import { buildXYOption } from './XYPlot.js';
import { phoebusTicks } from './plotTheme.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: () => ({ connected: false, value: undefined }),
}));

type Obj = Record<string, unknown>;

const AXIS = {
  name: 'y0',
  label: 'V',
  autoRange: true,
  logMode: false,
  minRange: 0,
  maxRange: 100,
  grid: true,
  visible: true,
};

const SIZE = { width: 880, height: 240 };

function plot(extra: Obj = {}): Obj {
  return {
    foregroundColor: '#ffffff',
    backgroundColor: '#000088',
    showLegend: true,
    curves: [{ name: 'Voltage A', y_channel: 'DEV:V', yAxisName: 'y0', color: '#ff5050' }],
    xAxis: { ...AXIS, name: 'x', label: 'Sample', autoRange: false, minRange: 0, maxRange: 250 },
    yAxes: [AXIS],
    ...extra,
  };
}

describe('phoebusTicks', () => {
  it('fills 70 % of the axis with labels of the wider end and rounds the step up to a nice one', () => {
    // "250" is 23 px at 14 px: 830 px hold 36, 70 % is 25, so a step of 10.
    expect(phoebusTicks(0, 250, 830)).toEqual({ step: 10, decimals: 0 });
    // "10.0" is 31 px: 170 px hold 5, 70 % is 3, so 3.3, rounded up to 5.
    expect(phoebusTicks(0, 10, 170)).toEqual({ step: 5, decimals: 0 });
    expect(phoebusTicks(0, 1, 170)).toEqual({ step: 0.5, decimals: 1 });
  });
});

describe('buildXYOption with the Phoebus look', () => {
  it('starts an autoscaled axis with no data on 0 to 10, with its tick step', () => {
    const o = buildXYOption(plot({ xAxis: { ...AXIS, name: 'x' } }), {}, SIZE) as unknown as Obj;
    expect(o.yAxis).toMatchObject([{ min: 0, max: 10, interval: 5 }]);
    expect(o.xAxis).toMatchObject({ min: 0, max: 10 });
  });

  it('leaves an autoscaled axis to autoscale once a curve has values', () => {
    const o = buildXYOption(plot(), { 0: { y: [1, 4] } }, SIZE) as unknown as Obj;
    const y = (o.yAxis as Obj[])[0] as Obj;
    expect(y).not.toHaveProperty('min');
    expect(y).not.toHaveProperty('interval');
  });

  it('draws the axes in the plot foreground with their names beside them and a dashed grid', () => {
    const o = buildXYOption(plot(), {}, SIZE) as unknown as Obj;
    expect((o.yAxis as Obj[])[0]).toMatchObject({
      name: 'V',
      nameLocation: 'middle',
      axisLabel: { color: '#ffffff' },
      splitLine: { lineStyle: { type: 'dashed' } },
    });
    expect(o.xAxis).toMatchObject({ name: 'Sample', nameLocation: 'middle', interval: 10 });
  });

  it('puts the legend under the plot from its left edge and leaves the grid room for it', () => {
    const o = buildXYOption(plot(), {}, SIZE) as unknown as Obj;
    expect(o.legend).toMatchObject({ left: 0, bottom: 0 });
    expect((o.grid as Obj).bottom).toBeGreaterThan(4);
  });
});

describe('buildXYOption without the Phoebus look', () => {
  it('keeps the theme chrome, the empty autoscaled range and the centred legend', () => {
    const o = buildXYOption(plot(), {}) as unknown as Obj;
    const y = (o.yAxis as Obj[])[0] as Obj;
    expect(y).not.toHaveProperty('min');
    expect(y).not.toHaveProperty('nameLocation');
    expect(o.xAxis).not.toHaveProperty('interval');
    expect((o.legend as Obj).left).toBeUndefined();
    expect((o.grid as Obj).bottom).toBe(4);
  });
});
