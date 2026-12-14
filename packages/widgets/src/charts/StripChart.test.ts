// The strip chart's recordings by trace and its props + samples → ECharts option.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: () => ({ connected: false, value: undefined }),
}));

const { buildStripOption, traceKeys } = await import('./StripChart.js');

type Obj = Record<string, unknown>;

describe('traceKeys', () => {
  it('names each recording by its channel, apart for the same channel twice', () => {
    expect(traceKeys([{ pv: 'A' }, {}, { pv: 'B' }, { pv: 'A' }])).toEqual([
      'A\u00000',
      undefined,
      'B\u00000',
      'A\u00001',
    ]);
  });
});

describe('buildStripOption', () => {
  const now = 100_000;

  it('spans timeRange seconds up to now on a time axis', () => {
    const o = buildStripOption({ timeRange: 30 }, {}, now) as { xAxis: Obj };
    expect(o.xAxis).toMatchObject({ type: 'time', min: 70_000, max: 100_000 });
  });

  it('draws each visible trace on its axis, held to now, stepped when asked', () => {
    const o = buildStripOption(
      {
        traces: [
          { pv: 'A', name: 'a', color: '#ff0000', axis: 1, traceType: 'step' },
          { pv: 'B', visible: false },
          { pv: 'C', axis: 5 },
        ],
        yAxes: [{ title: 'left' }, { title: 'right', logScale: true }],
      },
      { 'A\u00000': [[90_000, 1]], 'C\u00000': [[95_000, 2]] },
      now
    ) as { series: Obj[]; yAxis: Obj[] };
    expect(o.series.map((s) => s.name)).toEqual(['a', 'C']);
    expect(o.series[0]).toMatchObject({
      yAxisIndex: 1,
      step: 'end',
      data: [
        [90_000, 1],
        [now, 1],
      ],
    });
    expect(o.series[1]).toMatchObject({ yAxisIndex: 1 });
    expect(o.series[1]).not.toHaveProperty('step');
    expect(o.yAxis[1]).toMatchObject({ type: 'log', name: 'right', position: 'right' });
  });

  it('keeps fixed axis limits unless autoscaled', () => {
    const fixed = buildStripOption({ yAxes: [{ minimum: -1, maximum: 1 }] }, {}, now) as {
      yAxis: Obj[];
    };
    expect(fixed.yAxis[0]).toMatchObject({ min: -1, max: 1 });
    const auto = buildStripOption(
      { yAxes: [{ minimum: -1, maximum: 1, autoscale: true }] },
      {},
      now
    ) as { yAxis: Obj[] };
    expect(auto.yAxis[0]).not.toHaveProperty('min');
  });
});

describe('buildStripOption axis lines of a converted chart', () => {
  type Axis = {
    axisLine: { lineStyle: { color: string } };
    splitLine: { lineStyle: { color: string } };
  };

  it('draws the time axis in the foreground and a value axis in its own colour', () => {
    const o = buildStripOption(
      { foregroundColor: '#ff0000', showGrid: true, yAxes: [{ color: '#0000ff' }, {}] },
      {},
      100_000
    ) as unknown as { xAxis: Axis; yAxis: Axis[] };
    expect(o.xAxis.axisLine.lineStyle.color).toBe('#ff0000');
    expect(o.xAxis.splitLine.lineStyle.color).toBe('#ff0000');
    expect(o.yAxis[0]!.axisLine.lineStyle.color).toBe('#0000ff');
    expect(o.yAxis[0]!.splitLine.lineStyle.color).toBe('#0000ff');
    expect(o.yAxis[1]!.axisLine.lineStyle.color).toBe('#ff0000');
  });
});

describe('time labels', () => {
  const step = (timeRange: number, plotWidth: number) => {
    const o = buildStripOption({ timeRange }, {}, 1_000_000, undefined, plotWidth) as {
      xAxis: Obj;
    };
    expect(o.xAxis.minInterval).toBe(o.xAxis.maxInterval);
    return o.xAxis.minInterval as number;
  };

  it('steps far enough apart that the labels never meet', () => {
    // tests' caStripPlot_0: 60 s across 923 px of plot.
    expect(step(60, 923)).toBe(5_000);
    // Ten minutes in 212 px: three labels at most.
    expect(step(600, 212)).toBe(300_000);
  });

  it('keeps a whole second at the least, and hides any label that would still meet', () => {
    expect(step(5, 2000)).toBe(1_000);
    const o = buildStripOption({ timeRange: 60 }, {}, 0, undefined, 500) as { xAxis: Obj };
    expect(o.xAxis.axisLabel).toMatchObject({ hideOverlap: true });
  });
});
