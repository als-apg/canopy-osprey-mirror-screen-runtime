// The strip chart's recordings by trace and its props + samples → ECharts option.
import * as echarts from 'echarts';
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
      { traces: [{ pv: 'A' }], yAxes: [{ minimum: -1, maximum: 1, autoscale: true }] },
      { 'A\u00000': [[90_000, 3]] },
      now
    ) as { yAxis: Obj[] };
    expect(auto.yAxis[0]).not.toHaveProperty('min');
  });

  describe('a fixed axis that states no end', () => {
    // Samples outside 0 to 100: an axis that followed them would show it.
    const yOf = (yAxes: Obj[] | undefined, limits = {}) =>
      (
        buildStripOption(
          { traces: [{ pv: 'A' }], ...(yAxes ? { yAxes } : {}) },
          { 'A\u00000': [[90_000, 500]] },
          now,
          undefined,
          undefined,
          limits
        ) as { yAxis: Obj[] }
      ).yAxis[0];

    it('spans 0 to 100, each absent end on its own', () => {
      expect(yOf([{ autoscale: false }])).toMatchObject({ min: 0, max: 100 });
      expect(yOf([{ title: 'y' }])).toMatchObject({ min: 0, max: 100 });
      expect(yOf([{ autoscale: false, minimum: -5 }])).toMatchObject({ min: -5, max: 100 });
      expect(yOf([{ autoscale: false, maximum: 7 }])).toMatchObject({ min: 0, max: 7 });
    });

    it('starts three decades under its high end on a log scale, which cannot reach 0', () => {
      expect(yOf([{ logScale: true }])).toMatchObject({ min: 0.1, max: 100 });
      expect(yOf([{ logScale: true, minimum: 2 }])).toMatchObject({ min: 2, max: 100 });
    });

    it('takes 0 and 100 for a channel end until the channel reports its limits', () => {
      const axis = { autoscale: false, minSource: 'channel', maxSource: 'channel' };
      expect(yOf([axis])).toMatchObject({ min: 0, max: 100 });
      expect(yOf([axis], { A: { lower: -3, upper: 3 } })).toMatchObject({ min: -3, max: 3 });
    });

    it.each([
      ['a minimum above 100', { minimum: 200 }, 'min', 200],
      ['a minimum of 100', { minimum: 100 }, 'min', 100],
      ['a maximum below 0', { maximum: -5 }, 'max', -5],
      ['a maximum of 0', { maximum: 0 }, 'max', 0],
      ['a log minimum above 100', { minimum: 500, logScale: true }, 'min', 500],
      ['a channel minimum above 100', { minSource: 'channel' }, 'min', 200],
      ['a channel minimum of 100', { minSource: 'channel' }, 'min', 100],
    ])('lets the other end follow the data for %s', (_, axis, end, value) => {
      const y = yOf([{ autoscale: false, ...axis }], { A: { lower: value } });
      expect(y).toHaveProperty(end, value);
      expect(y).not.toHaveProperty(end === 'min' ? 'max' : 'min');
    });

    it('keeps two stated ends as they are, inverted ones included', () => {
      expect(yOf([{ minimum: 200, maximum: 100 }])).toMatchObject({ min: 200, max: 100 });
    });

    it('leaves the axis of a chart that states none following its data', () => {
      const y = yOf(undefined);
      expect(y).not.toHaveProperty('min');
      expect(y).not.toHaveProperty('max');
    });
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

describe('grid colour', () => {
  type Axis = { splitLine: { show: boolean; lineStyle: Obj }; axisLine: { lineStyle: Obj } };

  it('draws the grid dashed in gridColor on every axis, the axes in their own colour', () => {
    const o = buildStripOption(
      {
        foregroundColor: '#000000',
        gridColor: '#808080',
        showGrid: true,
        yAxes: [{ color: '#0000ff' }, {}],
      },
      {},
      100_000
    ) as unknown as { xAxis: Axis; yAxis: Axis[] };
    expect(o.xAxis.splitLine.lineStyle).toEqual({ color: '#808080', type: [5, 5] });
    expect(o.yAxis[0]!.splitLine.lineStyle).toEqual({ color: '#808080', type: [5, 5] });
    expect(o.yAxis[1]!.splitLine.lineStyle).toEqual({ color: '#808080', type: [5, 5] });
    expect(o.xAxis.axisLine.lineStyle.color).toBe('#000000');
    expect(o.yAxis[0]!.axisLine.lineStyle.color).toBe('#0000ff');
  });

  it('keeps the single axis colour for the grid without gridColor', () => {
    const o = buildStripOption(
      { foregroundColor: '#ff0000', showGrid: true },
      {},
      100_000
    ) as unknown as { xAxis: Axis; yAxis: Axis[] };
    expect(o.xAxis.splitLine.lineStyle).toEqual({ color: '#ff0000', type: [5, 5] });
    expect(o.yAxis[0]!.splitLine.lineStyle).toEqual({ color: '#ff0000', type: [5, 5] });
  });
});

describe('fill under a trace', () => {
  it('fills a fill trace down to 0 in its own colour, solid', () => {
    const o = buildStripOption(
      { traces: [{ pv: 'A', color: '#00ff00', traceType: 'fill' }, { pv: 'B' }] },
      { 'A\u00000': [[90_000, 3]] },
      100_000
    ) as { series: Obj[] };
    expect(o.series[0]).toMatchObject({
      type: 'line',
      showSymbol: false,
      areaStyle: { color: '#00ff00', opacity: 1, origin: 0 },
      lineStyle: { color: '#00ff00', width: 2 },
    });
    expect(o.series[0]).not.toHaveProperty('step');
    expect(o.series[1]).not.toHaveProperty('areaStyle');
  });
});

describe('time axis title', () => {
  it('titles the time axis with xTitle under the labels, and makes room for it', () => {
    const plain = buildStripOption({}, {}, 100_000) as { grid: Obj; xAxis: Obj };
    const o = buildStripOption({ xTitle: 'time', foregroundColor: '#112233' }, {}, 100_000) as {
      grid: Obj;
      xAxis: Obj;
    };
    expect(o.xAxis).toMatchObject({
      name: 'time',
      nameLocation: 'middle',
      nameTextStyle: { color: '#112233' },
    });
    expect(o.grid.bottom as number).toBeGreaterThan(plain.grid.bottom as number);
    expect(plain.xAxis).not.toHaveProperty('name');
  });
});

describe('channel limits per axis end', () => {
  const traces = [
    { pv: 'A', axis: 0 },
    { pv: 'B', axis: 1 },
    { pv: 'C', axis: 1 },
  ];
  const limits = {
    A: { lower: -5, upper: 5 },
    B: { lower: 2, upper: 8 },
    C: { lower: 100, upper: 200 },
  };
  const yOf = (yAxes: Obj[], lims: Record<string, { lower?: number; upper?: number }> = limits) =>
    (
      buildStripOption({ traces, yAxes }, {}, 100_000, undefined, undefined, lims) as {
        yAxis: Obj[];
      }
    ).yAxis;

  it("sets each channel end from the axis's first trace's display limits", () => {
    const y = yOf([
      { autoscale: false, minimum: 0, maximum: 100, minSource: 'channel', maxSource: 'channel' },
      { autoscale: false, minimum: 0, maximum: 100, minSource: 'channel', maxSource: 'channel' },
    ]);
    expect(y[0]).toMatchObject({ min: -5, max: 5 });
    expect(y[1]).toMatchObject({ min: 2, max: 8 });
  });

  it('mixes a channel end with a stated end, an absent end being stated', () => {
    const y = yOf([
      { autoscale: false, minimum: -1, maximum: 100, minSource: 'channel', maxSource: 'stated' },
      { autoscale: false, minimum: -1, maximum: 50, maxSource: 'channel' },
    ]);
    expect(y[0]).toMatchObject({ min: -5, max: 100 });
    expect(y[1]).toMatchObject({ min: -1, max: 8 });
  });

  it('falls back to 0..10 when the resulting ends are equal, stated ends included', () => {
    const y = yOf(
      [
        { autoscale: false, minimum: 0, maximum: 100, minSource: 'channel', maxSource: 'channel' },
        { autoscale: false, minimum: 3, maximum: 3, minSource: 'stated', maxSource: 'stated' },
      ],
      { A: { lower: 0, upper: 0 } }
    );
    expect(y[0]).toMatchObject({ min: 0, max: 10 });
    expect(y[1]).toMatchObject({ min: 0, max: 10 });
  });

  it('shows the stated range before the channel reports its limits', () => {
    const y = yOf(
      [{ autoscale: false, minimum: 0, maximum: 100, minSource: 'channel', maxSource: 'channel' }],
      {}
    );
    expect(y[0]).toMatchObject({ min: 0, max: 100 });
  });

  it('draws an axis with neither field as today, equal stated ends included', () => {
    const y = yOf([
      { autoscale: false, minimum: 3, maximum: 3 },
      { minimum: -1, maximum: 1 },
    ]);
    expect(y[0]).toMatchObject({ min: 3, max: 3 });
    expect(y[1]).toMatchObject({ min: -1, max: 1 });
  });

  it('ignores the fields on an autoscaled axis and on an axis no trace uses', () => {
    const y = (
      buildStripOption(
        {
          traces: [{ pv: 'A', axis: 0 }],
          yAxes: [
            { autoscale: true, minSource: 'channel', maxSource: 'channel' },
            {
              autoscale: false,
              minimum: 1,
              maximum: 2,
              minSource: 'channel',
              maxSource: 'channel',
            },
          ],
        },
        { 'A\u00000': [[90_000, 3]] },
        100_000,
        undefined,
        undefined,
        limits
      ) as { yAxis: Obj[] }
    ).yAxis;
    expect(y[0]).not.toHaveProperty('min');
    expect(y[0]).not.toHaveProperty('max');
    expect(y[1]).toMatchObject({ min: 1, max: 2 });
  });
});

describe('time axis forms', () => {
  const now = 1_000_000;
  type Fmt = (v: number) => string;
  const xOf = (props: Obj) =>
    buildStripOption(
      { timeRange: 60, ...props },
      { 'A\u00000': [[now - 30_000, 1]] },
      now,
      undefined,
      900
    ) as { xAxis: Obj & { axisLabel: { formatter: Fmt } }; series: Obj[] };
  const clock = (ms: number) => {
    const d = new Date(ms);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  };

  it('clock: wall-clock labels a period/xTicks apart over the last period', () => {
    const o = xOf({ timeAxis: 'clock', xTicks: 4, traces: [{ pv: 'A' }] });
    expect(o.xAxis).toMatchObject({ type: 'value', min: now - 60_000, max: now, interval: 15_000 });
    expect(o.xAxis).not.toHaveProperty('minInterval');
    expect(o.xAxis.axisLabel.formatter(990_000)).toBe(clock(990_000));
    // A step that is no whole second labels its tick with the seconds truncated.
    const seven = xOf({ timeAxis: 'clock', xTicks: 7 });
    expect(seven.xAxis.axisLabel.formatter((60_000 / 7) * 116)).toBe(clock(994_000));
    expect(o.xAxis.axisLabel.formatter(975_500)).toBe('');
    // An edge that is no tick step gets no label.
    expect(o.xAxis.axisLabel.formatter(now - 60_000 + 1)).toBe('');
    expect(o.series[0]).toMatchObject({
      data: [
        [now - 30_000, 1],
        [now, 1],
      ],
    });
  });

  it('clockFixed: the same ticks, exactly xTicks steps of the period', () => {
    const o = xOf({ timeAxis: 'clockFixed', xTicks: 6 });
    expect(o.xAxis).toMatchObject({ type: 'value', min: now - 60_000, max: now, interval: 10_000 });
    expect(o.xAxis.axisLabel.formatter(990_000)).toBe(clock(990_000));
  });

  it('clock: ticks at the multiples of the step when now is not on one', () => {
    // ECharts steps ticks from the axis min; an unaligned min would put none on the step.
    const off = 1_000_000 + 3_217;
    const o = buildStripOption(
      { timeRange: 60, timeAxis: 'clockFixed', xTicks: 6 },
      {},
      off,
      undefined,
      900
    ) as { xAxis: Obj & { axisLabel: { formatter: Fmt; customValues: number[] } } };
    const want = [950_000, 960_000, 970_000, 980_000, 990_000, 1_000_000];
    expect(o.xAxis.axisLabel.customValues).toEqual(want);
    expect((o.xAxis.axisTick as { customValues: number[] }).customValues).toEqual(want);
    for (const v of want) expect(o.xAxis.axisLabel.formatter(v)).toBe(clock(v));
    // A hidden axis keeps the aligned ticks for its grid lines.
    const hidden = buildStripOption(
      { timeRange: 60, timeAxis: 'clock', xTicks: 6, showXAxis: false },
      {},
      off
    ) as { xAxis: Obj };
    expect(hidden.xAxis.axisTick).toEqual({ show: false, customValues: want });
  });

  it("clock with xTicks only, and 6 ticks with timeAxis only (caQtDM's defaults)", () => {
    expect(xOf({ xTicks: 3 }).xAxis).toMatchObject({ type: 'value', interval: 20_000 });
    expect(xOf({ timeAxis: 'clock' }).xAxis).toMatchObject({ type: 'value', interval: 10_000 });
    expect(xOf({ timeAxis: 'clock', xTicks: 0 }).xAxis).toMatchObject({ interval: 60_000 });
  });

  it.each([
    ['millisecond', -60_000, 10_000, -30_000, '-30000'],
    ['second', -60, 10, -30, '-30'],
    ['minute', -1, 1 / 6, -0.5, '-0.5'],
    [undefined, -60, 10, -30, '-30'],
  ] as const)(
    'elapsed in %s: a number axis from minus the period to 0',
    (unit, min, interval, x, label) => {
      const o = xOf({
        timeAxis: 'elapsed',
        xTicks: 6,
        ...(unit ? { elapsedUnit: unit } : {}),
        traces: [{ pv: 'A' }],
      });
      expect(o.xAxis).toMatchObject({ type: 'value', max: 0 });
      expect(o.xAxis.min).toBeCloseTo(min);
      expect(o.xAxis.interval).toBeCloseTo(interval);
      const data = o.series[0]!.data as [number, number][];
      expect(data[0]![0]).toBeCloseTo(x);
      expect(data[1]![0]).toBe(0);
      expect(o.xAxis.axisLabel.formatter(x)).toBe(label);
      expect(o.xAxis.axisLabel.formatter(0)).toBe('0');
      expect(o.xAxis.axisLabel.formatter(-0)).toBe('0');
    }
  );
});

describe('a converted strip chart (caStripPlot shape)', () => {
  const props = {
    title: 'beam',
    timeRange: 60,
    foregroundColor: '#000000',
    backgroundColor: '#ffffff',
    surroundColor: '#85bee8',
    gridColor: '#808080',
    showGrid: true,
    showLegend: true,
    timeAxis: 'clock',
    xTicks: 6,
    xTitle: 'time',
    traces: [
      { pv: 'A', name: 'A', color: '#ff0000', axis: 0, traceType: 'fill' },
      { pv: 'B', name: 'B', color: '#0000ff', axis: 1, traceType: 'line' },
    ],
    yAxes: [
      { autoscale: false, minimum: 0, maximum: 100, minSource: 'channel', maxSource: 'channel' },
      {
        autoscale: false,
        minimum: 1,
        maximum: 1000,
        minSource: 'stated',
        maxSource: 'stated',
        logScale: true,
      },
    ],
  };

  it('draws the fill trace, the log axis and the legend', () => {
    const o = buildStripOption(props, {}, 100_000, undefined, 900, {
      A: { lower: -2, upper: 2 },
    }) as { series: Obj[]; yAxis: Obj[]; legend: Obj };
    expect(o.series[0]).toMatchObject({ areaStyle: { color: '#ff0000' } });
    expect(o.yAxis[0]).toMatchObject({ type: 'value', min: -2, max: 2 });
    expect(o.yAxis[1]).toMatchObject({ type: 'log', min: 1, max: 1000 });
    expect(o.legend).toMatchObject({ bottom: 0 });
  });
});

describe('a strip chart without the new fields', () => {
  it('draws as today', () => {
    const props = {
      timeRange: 60,
      foregroundColor: '#ff0000',
      showGrid: true,
      showLegend: true,
      traces: [{ pv: 'A', color: '#00ff00' }],
      yAxes: [{ minimum: 0, maximum: 0 }],
    };
    const o = buildStripOption(props, {}, 100_000, undefined, 923) as {
      xAxis: Obj;
      yAxis: Obj[];
      series: Obj[];
      grid: Obj;
    };
    expect(o.xAxis).toMatchObject({
      type: 'time',
      min: 40_000,
      max: 100_000,
      minInterval: 5_000,
      maxInterval: 5_000,
      splitLine: { show: true, lineStyle: { color: '#ff0000', type: [5, 5] } },
    });
    expect(o.xAxis).not.toHaveProperty('name');
    expect(o.yAxis[0]).toMatchObject({ min: 0, max: 0 });
    expect(o.series[0]).not.toHaveProperty('areaStyle');
    expect(o.grid).toMatchObject({ bottom: 44 });
  });
});

describe('hidden time axis (showXAxis false)', () => {
  type Opt = { grid: Obj; xAxis: Obj };
  const props = { timeRange: 60, showGrid: true, traces: [{ pv: 'A' }] };

  it('hides the axis line, its ticks and its labels, and keeps the grid lines', () => {
    const o = buildStripOption({ ...props, showXAxis: false }, {}, 100_000) as Opt;
    expect(o.xAxis).toMatchObject({
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { show: false },
      splitLine: { show: true },
    });
    expect(o.xAxis).not.toHaveProperty('name');
  });

  it('hides the xTitle with the axis', () => {
    const o = buildStripOption({ ...props, showXAxis: false, xTitle: 'time' }, {}, 100_000) as Opt;
    expect(o.xAxis).not.toHaveProperty('name');
    expect(o.xAxis).toMatchObject({ axisLabel: { show: false } });
  });

  it('gives the plot area the freed height', () => {
    const shown = buildStripOption({ ...props, xTitle: 'time' }, {}, 100_000) as Opt;
    const plainShown = buildStripOption(props, {}, 100_000) as Opt;
    const hidden = buildStripOption({ ...props, showXAxis: false }, {}, 100_000) as Opt;
    const hiddenTitled = buildStripOption(
      { ...props, showXAxis: false, xTitle: 'time' },
      {},
      100_000
    ) as Opt;
    expect(hidden.grid.bottom as number).toBeLessThan(plainShown.grid.bottom as number);
    expect(hiddenTitled.grid.bottom).toBe(hidden.grid.bottom);
    expect(hiddenTitled.grid.bottom as number).toBeLessThan(shown.grid.bottom as number);
  });

  it('keeps room for the legend under a hidden axis', () => {
    const hidden = buildStripOption({ ...props, showXAxis: false }, {}, 100_000) as Opt;
    const legended = buildStripOption(
      { ...props, showXAxis: false, showLegend: true },
      {},
      100_000
    ) as Opt & { legend: Obj };
    expect(legended.legend).toMatchObject({ bottom: 0 });
    expect(legended.grid.bottom as number).toBeGreaterThan(hidden.grid.bottom as number);
  });

  it('draws as today when showXAxis is true or absent, with every time-axis form', () => {
    const forms: Obj[] = [
      {},
      { timeAxis: 'clock' },
      { timeAxis: 'clockFixed' },
      { timeAxis: 'elapsed', elapsedUnit: 'minute' },
    ];
    for (const f of forms) {
      const absent = buildStripOption({ ...props, ...f, xTitle: 't' }, {}, 100_000, undefined, 923);
      const shown = buildStripOption(
        { ...props, ...f, xTitle: 't', showXAxis: true },
        {},
        100_000,
        undefined,
        923
      );
      // The label formatters are fresh closures per call; compare what they print.
      expect(JSON.stringify(shown)).toBe(JSON.stringify(absent));
      const fmt = (o: unknown) =>
        ((o as Opt).xAxis.axisLabel as { formatter?: (v: number) => string }).formatter?.(70_000);
      expect(fmt(shown)).toBe(fmt(absent));
      const x = (absent as Opt).xAxis;
      expect(x).toMatchObject({ name: 't' });
      expect((x.axisLabel as Obj).show).not.toBe(false);
      expect((x as { axisTick?: Obj }).axisTick?.show).not.toBe(false);
      expect((x.axisLine as Obj).show).not.toBe(false);
    }
  });
});

/**
 * The option drawn by ECharts itself (SVG, server side): the grid's plot area
 * and the outline of every area filled in `fill`.
 */
async function drawn(option: Record<string, unknown>, fill: string) {
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 400, height: 200 });
  chart.setOption(option);
  const svg = chart.renderToSVGString();
  const model = (chart as unknown as { getModel: () => unknown }).getModel() as {
    getComponent: (t: string, i: number) => { coordinateSystem: { getRect: () => DOMRect } };
  };
  const rect = model.getComponent('grid', 0).coordinateSystem.getRect();
  chart.dispose();
  const areas = [...svg.matchAll(/<path d="([^"]*)"[^>]*fill="([^"]*)"/g)]
    .filter((m) => m[2] === fill)
    .map((m) => [...m[1]!.matchAll(/-?[\d.]+/g)].map((n) => Number(n[0])));
  const lowest = Math.max(...areas.flatMap((a) => a.filter((_, i) => i % 2 === 1)));
  return { rect, areas, lowest, svg };
}

describe('fill under a trace on a log axis (qwt_plot_curve.cpp closePolyline)', () => {
  const props = {
    traces: [{ pv: 'A', color: '#00ff00', traceType: 'fill' }],
    yAxes: [{ logScale: true, minimum: 1, maximum: 1000 }],
  };
  // Every value well above the floor: a fill closed on its own ends stays above it.
  const samples = {
    'A\u00000': [
      [80_000, 10],
      [90_000, 100],
      [95_000, 20],
    ] as [number, number][],
  };

  it('fills down to the axis floor, as Qwt bounds the baseline 0 to LogMin', () => {
    const o = buildStripOption(props, samples, 100_000) as { series: Obj[] };
    expect((o.series[0]!.areaStyle as Obj).origin).toBe('start');
  });

  it('draws the area to the bottom of the plot, not on a line between the first and last point', async () => {
    const { rect, areas, lowest } = await drawn(
      buildStripOption(props, samples, 100_000),
      '#00ff00'
    );
    expect(areas.length).toBeGreaterThan(0);
    expect(lowest).toBeCloseTo(rect.y + rect.height, 0);
  });

  it('keeps the baseline 0 on a linear axis', () => {
    const o = buildStripOption(
      { ...props, yAxes: [{ minimum: 1, maximum: 1000 }] },
      samples,
      100_000
    ) as { series: Obj[] };
    expect((o.series[0]!.areaStyle as Obj).origin).toBe(0);
  });
});

describe('an autoscaled axis with no samples (castripplot.cpp:122, 1136; caqtdm_lib.cpp:3515-3518)', () => {
  const y0 = (props: Obj, samples: Obj = {}) =>
    (buildStripOption(props, samples as never, 100_000) as { yAxis: Obj[] }).yAxis[0]!;

  it('shows its stated limits before any sample, as caQtDM sets them at start', () => {
    const a = y0({ traces: [{ pv: 'A' }], yAxes: [{ autoscale: true, minimum: -5, maximum: 50 }] });
    expect(a).toMatchObject({ min: -5, max: 50 });
  });

  it('shows 0..1000 without stated limits, the scale caStripPlot starts with', () => {
    expect(y0({ traces: [{ pv: 'A' }], yAxes: [{ autoscale: true }] })).toMatchObject({
      min: 0,
      max: 1000,
    });
  });

  it('a held gap is no sample: only finite values end the fallback', () => {
    const gap = { 'A\u00000': [[90_000, null]] };
    expect(y0({ traces: [{ pv: 'A' }], yAxes: [{ autoscale: true }] }, gap)).toMatchObject({
      min: 0,
      max: 1000,
    });
  });

  it('autoscales over its samples once it has one', () => {
    const a = y0(
      { traces: [{ pv: 'A' }], yAxes: [{ autoscale: true, minimum: -5, maximum: 50 }] },
      { 'A\u00000': [[90_000, 3]] }
    );
    expect(a).not.toHaveProperty('min');
    expect(a).not.toHaveProperty('max');
  });

  it('draws its labels', async () => {
    const o = buildStripOption(
      { traces: [{ pv: 'A' }], yAxes: [{ autoscale: true }] },
      {},
      100_000
    );
    const { svg } = await drawn(o, 'none');
    expect(svg).toContain('>1,000<');
  });
});

describe('the title row (castripplot: the Qwt title above the canvas)', () => {
  it('draws the title in its own row, clear of the grid top and its top Y label', async () => {
    const o = buildStripOption(
      { title: 'Strip FillUnder', showLegend: true, yAxes: [{ minimum: 1, maximum: 1000 }] },
      {},
      100_000,
      'sans-serif'
    );
    const { rect, svg } = await drawn(o, 'none');
    const text = svg.match(
      /<text[^>]*y="([\d.]+)"[^>]*translate\([\d.]+ ([\d.]+)\)[^>]*>Strip FillUnder</
    );
    expect(text).not.toBeNull();
    // The text's centre is its row's top plus half the 11 px line.
    const bottom = Number(text![2]) + 2 * Number(text![1]);
    // ECharts 6 put the title 20 px down, its text 20..31 on a grid top of 32.
    expect(bottom).toBeLessThanOrEqual(16);
    // Half of a 9 px top Y label stands over the grid top: the title ends above it.
    expect(bottom).toBeLessThan(rect.y - 6);
  });
});
