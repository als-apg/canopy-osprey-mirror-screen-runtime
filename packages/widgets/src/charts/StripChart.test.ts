// The strip chart's recording window and its props + samples → ECharts option.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: () => ({ connected: false, value: undefined }),
}));

const { buildStripOption, recordSample } = await import('./StripChart.js');

type Obj = Record<string, unknown>;

describe('recordSample', () => {
  it('keeps the window and the value held at its start', () => {
    let s = recordSample([], [0, 1], 0, 10_000);
    s = recordSample(s, [5_000, 2], 5_000, 10_000);
    s = recordSample(s, [12_000, 3], 12_000, 10_000);
    s = recordSample(s, [20_000, 4], 20_000, 10_000);
    // Window 10 s to 20 s: the value at 5 s holds at its start.
    expect(s).toEqual([
      [5_000, 2],
      [12_000, 3],
      [20_000, 4],
    ]);
    expect(recordSample([[0, 1]], [9_000, 2], 15_000, 10_000)).toEqual([
      [0, 1],
      [9_000, 2],
    ]);
  });

  it('does not repeat a value, and records a gap', () => {
    const s = recordSample([[0, 1]], [1_000, 1], 1_000, 10_000);
    expect(s).toEqual([[0, 1]]);
    expect(recordSample(s, [2_000, null], 2_000, 10_000)).toEqual([
      [0, 1],
      [2_000, null],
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
      { 0: [[90_000, 1]], 2: [[95_000, 2]] },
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
