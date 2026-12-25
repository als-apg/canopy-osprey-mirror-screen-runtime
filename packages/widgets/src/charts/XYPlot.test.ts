// buildXYOption: the pure props + live-data → ECharts option mapping behind XYPlot.
import * as echarts from 'echarts';
import { createElement } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Every channel is disconnected unless a test puts it in `pvs`; the plot's
// subscribers re-read it on the rerender `setPV` triggers.
const pvs = new Map<string, Record<string, unknown>>();
vi.mock('@slaclab/canopy-react', () => ({
  usePV: (ch: string | undefined) =>
    (ch !== undefined && pvs.get(ch)) || { connected: false, value: undefined },
}));
const captured: Record<string, unknown>[] = [];
// Every chart's latest props, by its title: the align group tests draw them.
const charts = new Map<string, Record<string, unknown>>();
vi.mock('echarts-for-react', () => ({
  default: (p: { option: Record<string, unknown> }) => {
    captured.push(p.option);
    const title = (p.option.title as { text?: string } | undefined)?.text;
    if (title !== undefined) charts.set(title, p);
    return null;
  },
}));

const {
  buildXYOption,
  X_SYMBOL_PATH,
  XY_SYMBOL_PATHS,
  XYPlot,
  axisEvent,
  qwtAutoScaleStep,
  qwtTicks,
  plotBoxColor,
  leftTitleRoom,
  xTicks,
  timeLabel,
  leftAxisWidth,
  alignPadOf,
  drawnExtents,
} = await import('./XYPlot.js');
const { AlignGroups, alignGroupOf, alignGroupsOf } = await import('./alignGroup.js');
const { PLOT_COLORS } = await import('./plotTheme.js');

type Obj = Record<string, unknown>;
interface Opt {
  series: Obj[];
  xAxis: Obj;
  yAxis: Obj[];
  legend?: { data: string[] };
  grid: Obj;
  animation: unknown;
  backgroundColor: unknown;
}

function opt(props: Obj, live: Obj = {}): Opt {
  return buildXYOption(props, live as never) as unknown as Opt;
}

function series0(curve: Obj, live?: Obj): Obj {
  return opt({ curves: [curve] }, live ? { 0: live } : {}).series[0]!;
}

const AXIS = {
  name: 'x',
  label: '',
  autoRange: false,
  logMode: false,
  minRange: 0,
  maxRange: 5,
  grid: true,
  visible: true,
};

describe('buildXYOption axes', () => {
  it('normalises min/max and marks an inverted range', () => {
    const o = opt({ xAxis: { ...AXIS, minRange: 10, maxRange: -10 }, yAxes: [AXIS] });
    expect(o.xAxis).toMatchObject({ min: -10, max: 10, inverse: true, type: 'value' });
    expect(o.yAxis[0]).toMatchObject({ min: 0, max: 5, inverse: false });
  });

  it('autoRange drops the bounds', () => {
    const o = opt(
      { curves: [{ y_channel: 'Y' }], xAxis: { ...AXIS, autoRange: true }, yAxes: [] },
      { 0: { y: [1, 2] } }
    );
    expect(o.xAxis).not.toHaveProperty('min');
    expect(o.xAxis).not.toHaveProperty('max');
  });

  it('logMode gives a log axis', () => {
    expect(opt({ xAxis: { ...AXIS, logMode: true } }).xAxis.type).toBe('log');
  });

  it('maps visible, label and grid', () => {
    const o = opt({ xAxis: { ...AXIS, visible: false, label: 'pos', grid: false } });
    expect(o.xAxis).toMatchObject({ show: false, name: 'pos', splitLine: { show: false } });
    expect(opt({ xAxis: AXIS }).xAxis).toMatchObject({ splitLine: { show: true } });
  });

  it('falls back to one autoscaling axis for yAxes [] and a missing xAxis', () => {
    const o = opt({ curves: [{ y_channel: 'Y' }], yAxes: [] }, { 0: { y: [1, 2] } });
    expect(o.yAxis).toHaveLength(1);
    expect(o.yAxis[0]).not.toHaveProperty('min');
    expect(o.xAxis).not.toHaveProperty('min');
    expect(o.xAxis.type).toBe('value');
  });

  it('shows the range-end labels on every axis', () => {
    const o = opt({ xAxis: AXIS, yAxes: [AXIS, { ...AXIS, name: 'y1' }] });
    for (const axis of [o.xAxis, ...o.yAxis]) {
      expect(axis.axisLabel).toMatchObject({ showMinLabel: true, showMaxLabel: true });
    }
    const f = opt({});
    for (const axis of [f.xAxis, ...f.yAxis]) {
      expect(axis.axisLabel).toMatchObject({ showMinLabel: true, showMaxLabel: true });
    }
  });

  it('clamps yAxisIndex to an existing axis', () => {
    const o = opt({
      yAxes: [
        { ...AXIS, name: 'y0' },
        { ...AXIS, name: 'y1' },
      ],
      curves: [
        { y_channel: 'A', yAxisName: 'y1' },
        { y_channel: 'B', yAxisName: 'nope' },
        { y_channel: 'C' },
      ],
    });
    expect(o.series.map((s) => s.yAxisIndex)).toEqual([1, 0, 0]);
    expect(opt({ yAxes: [], curves: [{ yAxisName: 'y1' }] }).series[0]!.yAxisIndex).toBe(0);
  });
});

describe('buildXYOption symbols', () => {
  it.each([
    ['circle', 'circle'],
    ['square', 'square'],
    ['diamond', 'diamond'],
    ['triangle', 'triangle'],
    ['o', 'circle'],
    ['s', 'square'],
    ['d', 'diamond'],
    ['t', 'triangle'],
    ['x', X_SYMBOL_PATH],
    ['+', 'circle'],
    ['star', 'circle'],
    ['p', 'circle'],
    ['h', 'circle'],
    ['bogus', 'circle'],
    ['none', 'none'],
  ])('%s → %s', (symbol, expected) => {
    expect(series0({ y_channel: 'Y', symbol }).symbol).toBe(expected);
  });

  it('pins the x polygon', () => {
    expect(X_SYMBOL_PATH).toBe(
      'path://M-1,-0.7L-0.7,-1L0,-0.3L0.7,-1L1,-0.7L0.3,0L1,0.7L0.7,1L0,0.3L-0.7,1L-1,0.7L-0.3,0Z'
    );
  });

  it('{symbol: null} is a line series with symbol none', () => {
    const s = series0({ y_channel: 'Y', symbol: null });
    expect(s.type).toBe('line');
    expect(s.symbol).toBe('none');
  });

  it('undefined symbol is none', () => {
    expect(series0({ y_channel: 'Y' }).symbol).toBe('none');
  });

  it("{traceType:'none', symbol:'none'} is a scatter with symbol none", () => {
    const s = series0({ y_channel: 'Y', traceType: 'none', symbol: 'none' });
    expect(s.type).toBe('scatter');
    expect(s.symbol).toBe('none');
  });

  it('never sets showSymbol', () => {
    expect(series0({ y_channel: 'Y', symbol: 'circle' })).not.toHaveProperty('showSymbol');
    expect(series0({ y_channel: 'Y', traceType: 'none' })).not.toHaveProperty('showSymbol');
  });
});

describe('buildXYOption line rule and colour', () => {
  it('a dashed line series with square symbols carries the colour at series level', () => {
    const s = series0({
      y_channel: 'Y',
      traceType: 'line',
      lineStyle: 2,
      symbol: 'square',
      color: '#00ff00',
      lineWidth: 3,
    });
    expect(s.type).toBe('line');
    expect(s.lineStyle).toEqual({ type: 'dashed', width: 3 });
    expect(s.symbol).toBe('square');
    expect(s.color).toBe('#00ff00');
    expect(s.connectNulls).toBe(false);
  });

  it('{lineStyle: 4} is a dash-dot array', () => {
    expect((series0({ y_channel: 'Y', lineStyle: 4 }).lineStyle as Obj).type).toEqual([8, 4, 2, 4]);
  });

  it('absent traceType with lineStyle 0 is a scatter series at full opacity', () => {
    const s = series0({ y_channel: 'Y', lineStyle: 0 });
    expect(s.type).toBe('scatter');
    expect(s.itemStyle).toEqual({ opacity: 1 });
    expect(s).not.toHaveProperty('lineStyle');
  });

  it('omits colour when the curve has none', () => {
    expect(series0({ y_channel: 'Y' })).not.toHaveProperty('color');
  });

  it('passes symbolSize through', () => {
    expect(series0({ y_channel: 'Y', symbol: 'circle', symbolSize: 7 }).symbolSize).toBe(7);
  });
});

describe('buildXYOption layout and legend', () => {
  it('sets the compact grid, transparent background and no animation', () => {
    const o = opt({});
    expect(o.grid).toEqual({
      left: 4,
      right: 8,
      top: 8,
      bottom: 4,
      outerBoundsMode: 'same',
      outerBoundsContain: 'axisLabel',
    });
    expect(opt({ title: 'T' }).grid.top).toBe(28);
    expect(o.animation).toBe(false);
    expect(o.backgroundColor).toBe('transparent');
  });

  it('shows a legend only when showLegend is true', () => {
    const o = opt({ showLegend: true, curves: [{ name: 'a', y_channel: 'Y' }] });
    expect(o.legend!.data).toContain('a');
    expect(opt({})).not.toHaveProperty('legend');
    expect(opt({ showLegend: false, curves: [{ y_channel: 'Y' }] })).not.toHaveProperty('legend');
  });

  it('puts the x title under the tick labels and the legend in a row of its own below it', () => {
    const titled = { ...AXIS, label: '[kv]' };
    const o = opt({ xAxis: titled, showLegend: true, curves: [{ name: 'a', y_channel: 'Y' }] });
    expect(o.xAxis).toMatchObject({ name: '[kv]', nameLocation: 'middle', nameGap: 24 });
    // One row at the box's foot, paging rather than wrapping up over the plot.
    expect(o.legend).toMatchObject({ type: 'scroll', bottom: 0, height: 20 });
    // The grid keeps room under the labels for the title (18) and the legend (20).
    expect(o.grid.bottom).toBe(4 + 18 + 20);
    expect(opt({ xAxis: titled }).grid.bottom).toBe(4 + 18);
    expect(opt({ showLegend: true, curves: [{ y_channel: 'Y' }] }).grid.bottom).toBe(4 + 20);
    // No title, or a hidden axis: no row for it.
    expect(opt({ xAxis: AXIS }).xAxis).not.toHaveProperty('nameLocation');
    expect(opt({ xAxis: { ...titled, visible: false } }).grid.bottom).toBe(4);
  });

  it('names a nameless curve after its y channel, else by index', () => {
    const o = opt({ curves: [{ name: '', y_channel: 'Y' }, {}] });
    expect(o.series[0]!.name).toBe('Y');
    expect(o.series[1]!.name).toBe('Curve 2');
  });
});

describe('buildXYOption data', () => {
  const XY = { x_channel: 'X', y_channel: 'Y' };

  it('plots y over the index while x has not arrived', () => {
    expect(series0(XY, { y: [0.3] }).data).toEqual([[0, 0.3]]);
  });

  it('pairs x with y', () => {
    expect(series0(XY, { y: [0.3], x: [0.2] }).data).toEqual([[0.2, 0.3]]);
  });

  it('truncates to the shorter array', () => {
    expect(series0(XY, { y: [1, 2, 3], x: [10, 20] }).data).toEqual([
      [10, 1],
      [20, 2],
    ]);
  });

  it('uses the index without an x channel', () => {
    expect(series0({ y_channel: 'Y' }, { y: [1, 2] }).data).toEqual([
      [0, 1],
      [1, 2],
    ]);
  });

  it('keeps a gap in place', () => {
    expect(series0(XY, { y: [1, null, 3], x: [10, 20, 30] }).data).toEqual([
      [10, 1],
      null,
      [30, 3],
    ]);
    expect(series0(XY, { y: [1, 2], x: [null, 20] }).data).toEqual([null, [20, 2]]);
  });

  it('is empty before any data', () => {
    expect(series0(XY).data).toEqual([]);
  });
});

describe('buildXYOption _bpm fixture', () => {
  const bpm = {
    title: '',
    curves: [
      {
        x_channel: '${BPM_X}',
        y_channel: '${BPM_Y}',
        name: '',
        color: '#ff0000',
        symbol: 'circle',
        symbolSize: 7,
        traceType: 'none',
        lineWidth: 1,
        lineStyle: 1,
        yAxisName: 'y0',
      },
    ],
    xAxis: {
      name: 'x',
      label: '',
      autoRange: false,
      logMode: false,
      minRange: 10,
      maxRange: -10,
      grid: true,
      visible: true,
    },
    yAxes: [
      {
        name: 'y0',
        label: '',
        autoRange: false,
        logMode: false,
        minRange: -10,
        maxRange: 10,
        grid: true,
        visible: true,
      },
    ],
    showLegend: false,
  };

  it('is a red opaque scatter on an inverted -10..10 x axis', () => {
    const o = opt(bpm, { 0: { y: [0.3], x: [0.2] } });
    expect(o.xAxis).toMatchObject({ min: -10, max: 10, inverse: true });
    expect(o.yAxis[0]).toMatchObject({ min: -10, max: 10, inverse: false });
    const s = o.series[0]!;
    expect(s.type).toBe('scatter');
    expect(s.color).toBe('#ff0000');
    expect(s.symbol).toBe('circle');
    expect(s.symbolSize).toBe(7);
    expect(s.itemStyle).toEqual({ opacity: 1 });
    expect(s).not.toHaveProperty('lineStyle');
    expect(s.data).toEqual([[0.2, 0.3]]);
    expect(o).not.toHaveProperty('legend');
  });
});

describe('buildXYOption colours of a converted plot', () => {
  type Axis = {
    axisLine: { lineStyle: { color: string } };
    axisLabel: { color: string };
    nameTextStyle: { color: string };
    splitLine: { lineStyle: { color: string } };
  };
  const props = {
    title: 'Orbit',
    showLegend: true,
    foregroundColor: '#ff0000',
    backgroundColor: '#bbbbbb',
    xAxis: AXIS,
    yAxes: [
      { ...AXIS, name: 'y0', color: '#0000ff' },
      { ...AXIS, name: 'y1' },
    ],
  };

  it('draws title, legend and the X axis in the foreground, on the background', () => {
    const o = buildXYOption(props, {}) as unknown as {
      title: { textStyle: { color: string } };
      legend: { textStyle: { color: string } };
      xAxis: Axis;
      backgroundColor: string;
    };
    expect(o.title.textStyle.color).toBe('#ff0000');
    expect(o.legend.textStyle.color).toBe('#ff0000');
    expect(o.xAxis.axisLine.lineStyle.color).toBe('#ff0000');
    expect(o.xAxis.axisLabel.color).toBe('#ff0000');
    expect(o.xAxis.nameTextStyle.color).toBe('#ff0000');
    expect(o.xAxis.splitLine.lineStyle.color).toBe('#ff0000');
    // The box is the wrapper's, so the viewer's disconnected cue stays on top of it.
    expect(o.backgroundColor).toBe('transparent');
    expect(plotBoxColor(props)).toBe('#bbbbbb');
  });

  it('draws a Y axis in its own colour, else the foreground', () => {
    const o = buildXYOption(props, {}) as unknown as { yAxis: Axis[] };
    expect(o.yAxis[0]!.axisLine.lineStyle.color).toBe('#0000ff');
    expect(o.yAxis[0]!.axisLabel.color).toBe('#0000ff');
    expect(o.yAxis[0]!.splitLine.lineStyle.color).toBe('#0000ff');
    expect(o.yAxis[1]!.axisLabel.color).toBe('#ff0000');
  });
});

// A PyDM and a Phoebus xy-plot as their converters emit them. Neither front end
// emits surroundColor, gridColor, the caQtDM trace types or the caQtDM symbol
// names, so both must draw exactly as before those were added. The snapshots
// were taken from the plot as it drew before them.
const PYDM_XY = {
  title: '<b>Orbit</b>',
  showLegend: true,
  foregroundColor: '#000000',
  backgroundColor: '#ffffff',
  xAxis: { name: 'bottom', label: 'x', autoRange: true, logMode: false, grid: true, visible: true },
  yAxes: [{ name: 'Axis 1', label: 'y', autoRange: false, minRange: -1, maxRange: 1, grid: false }],
  curves: [
    {
      name: 'a',
      x_channel: 'ca://X',
      y_channel: 'ca://Y',
      color: '#ff0000',
      lineStyle: 1,
      lineWidth: 2,
      symbol: 'o',
      symbolSize: 10,
      yAxisName: 'Axis 1',
      redraw_mode: 2,
      buffer_size: 1200,
      bufferSizeChannelAddress: null,
      barWidth: null,
    },
    {
      name: 'b',
      x_channel: null,
      y_channel: 'ca://Z',
      color: '#00ff00',
      lineStyle: 0,
      symbol: '+',
    },
    { name: 'c', x_channel: null, y_channel: 'ca://W', lineStyle: 2, symbol: 't1' },
    { name: 'd', x_channel: null, y_channel: 'ca://V', symbol: null },
  ],
};

const PHOEBUS_XY = {
  title: 'Phoebus plot',
  showLegend: false,
  foregroundColor: '#000000',
  backgroundColor: '#ffffff',
  xAxis: { label: 'X', autoRange: false, minRange: 0, maxRange: 100, grid: true, color: '#000000' },
  yAxes: [
    { name: 'y0', label: 'Y', autoRange: true, grid: true, color: '#0000ff' },
    { name: 'y1', label: 'Y2', autoRange: true, logMode: true, grid: false, color: '#ff00ff' },
  ],
  curves: [
    {
      name: 'line',
      y_channel: 'pva://A',
      color: '#ff0000',
      traceType: 'line',
      lineWidth: 2,
      symbol: 'none',
      yAxisName: 'y0',
    },
    {
      name: 'pts',
      y_channel: 'pva://B',
      color: '#00aa00',
      traceType: 'none',
      symbol: 'x',
      symbolSize: 6,
      yAxisName: 'y1',
    },
    { name: 'sq', y_channel: 'pva://C', traceType: 'line', symbol: 'square' },
    { name: 'tri', y_channel: 'pva://D', traceType: 'line', symbol: 'triangle' },
    { name: 'dia', y_channel: 'pva://E', traceType: 'none', symbol: 'diamond' },
    { name: 'circ', y_channel: 'pva://F', traceType: 'line', symbol: 'circle' },
  ],
};

const LIVE = { 0: { y: [1, 2, 3], x: [0, 1, 2] }, 1: { y: [3, NaN, 1] } };

describe('buildXYOption: the whole option of a PyDM and a Phoebus xy-plot', () => {
  it('a PyDM xy-plot', () => {
    expect(buildXYOption(PYDM_XY, LIVE as never)).toMatchInlineSnapshot(`
      {
        "animation": false,
        "backgroundColor": "transparent",
        "grid": {
          "bottom": 42,
          "left": 20,
          "outerBoundsContain": "axisLabel",
          "outerBoundsMode": "same",
          "right": 8,
          "top": 28,
        },
        "legend": {
          "bottom": 0,
          "data": [
            "a",
            "b",
            "c",
            "d",
          ],
          "height": 20,
          "itemHeight": 10,
          "padding": [
            0,
            5,
          ],
          "pageIconColor": "light-dark(#54555a, #c6c6c6)",
          "pageIconSize": 9,
          "pageTextStyle": {
            "color": "light-dark(#54555a, #c6c6c6)",
            "fontSize": 9,
          },
          "textStyle": {
            "color": "#000000",
            "fontSize": 9,
          },
          "type": "scroll",
        },
        "series": [
          {
            "color": "#ff0000",
            "connectNulls": false,
            "data": [
              [
                0,
                1,
              ],
              [
                1,
                2,
              ],
              [
                2,
                3,
              ],
            ],
            "emphasis": {
              "itemStyle": {
                "color": "#ff0000",
              },
              "lineStyle": {
                "color": "#ff0000",
              },
            },
            "lineStyle": {
              "type": "solid",
              "width": 2,
            },
            "name": "a",
            "symbol": "circle",
            "symbolSize": 10,
            "type": "line",
            "yAxisIndex": 0,
          },
          {
            "color": "#00ff00",
            "data": [
              [
                0,
                3,
              ],
              null,
              [
                2,
                1,
              ],
            ],
            "emphasis": {
              "itemStyle": {
                "color": "#00ff00",
              },
              "lineStyle": {
                "color": "#00ff00",
              },
            },
            "itemStyle": {
              "opacity": 1,
            },
            "name": "b",
            "symbol": "circle",
            "type": "scatter",
            "yAxisIndex": 0,
          },
          {
            "connectNulls": false,
            "data": [],
            "lineStyle": {
              "type": "dashed",
              "width": 1,
            },
            "name": "c",
            "symbol": "circle",
            "type": "line",
            "yAxisIndex": 0,
          },
          {
            "connectNulls": false,
            "data": [],
            "lineStyle": {
              "type": "solid",
              "width": 1,
            },
            "name": "d",
            "symbol": "none",
            "type": "line",
            "yAxisIndex": 0,
          },
        ],
        "title": {
          "left": "center",
          "padding": 0,
          "text": "Orbit",
          "textStyle": {
            "color": "#000000",
            "fontSize": 11,
          },
          "top": 4,
        },
        "xAxis": {
          "axisLabel": {
            "color": "#000000",
            "showMaxLabel": true,
            "showMinLabel": true,
          },
          "axisLine": {
            "lineStyle": {
              "color": "#000000",
            },
          },
          "name": "x",
          "nameGap": 24,
          "nameLocation": "middle",
          "nameTextStyle": {
            "color": "#000000",
          },
          "splitLine": {
            "lineStyle": {
              "color": "#000000",
              "type": [
                5,
                5,
              ],
            },
            "show": true,
          },
          "type": "value",
        },
        "yAxis": [
          {
            "axisLabel": {
              "color": "#000000",
              "showMaxLabel": true,
              "showMinLabel": true,
            },
            "axisLine": {
              "lineStyle": {
                "color": "#000000",
              },
            },
            "inverse": false,
            "max": 1,
            "min": -1,
            "name": "y",
            "nameGap": 2,
            "nameLocation": "middle",
            "nameMoveOverlap": true,
            "nameRotate": 90,
            "nameTextStyle": {
              "color": "#000000",
            },
            "splitLine": {
              "lineStyle": {
                "color": "#000000",
                "type": [
                  5,
                  5,
                ],
              },
              "show": false,
            },
            "type": "value",
          },
        ],
      }
    `);
  });

  it('a Phoebus xy-plot', () => {
    expect(buildXYOption(PHOEBUS_XY, LIVE as never)).toMatchInlineSnapshot(`
      {
        "animation": false,
        "backgroundColor": "transparent",
        "grid": {
          "bottom": 22,
          "left": 20,
          "outerBoundsContain": "axisLabel",
          "outerBoundsMode": "same",
          "right": 24,
          "top": 28,
        },
        "series": [
          {
            "color": "#ff0000",
            "connectNulls": false,
            "data": [
              [
                0,
                1,
              ],
              [
                1,
                2,
              ],
              [
                2,
                3,
              ],
            ],
            "emphasis": {
              "itemStyle": {
                "color": "#ff0000",
              },
              "lineStyle": {
                "color": "#ff0000",
              },
            },
            "lineStyle": {
              "type": "solid",
              "width": 2,
            },
            "name": "line",
            "symbol": "none",
            "type": "line",
            "yAxisIndex": 0,
          },
          {
            "color": "#00aa00",
            "data": [
              [
                0,
                3,
              ],
              null,
              [
                2,
                1,
              ],
            ],
            "emphasis": {
              "itemStyle": {
                "color": "#00aa00",
              },
              "lineStyle": {
                "color": "#00aa00",
              },
            },
            "itemStyle": {
              "opacity": 1,
            },
            "name": "pts",
            "symbol": "path://M-1,-0.7L-0.7,-1L0,-0.3L0.7,-1L1,-0.7L0.3,0L1,0.7L0.7,1L0,0.3L-0.7,1L-1,0.7L-0.3,0Z",
            "symbolSize": 6,
            "type": "scatter",
            "yAxisIndex": 1,
          },
          {
            "connectNulls": false,
            "data": [],
            "lineStyle": {
              "type": "solid",
              "width": 1,
            },
            "name": "sq",
            "symbol": "square",
            "type": "line",
            "yAxisIndex": 0,
          },
          {
            "connectNulls": false,
            "data": [],
            "lineStyle": {
              "type": "solid",
              "width": 1,
            },
            "name": "tri",
            "symbol": "triangle",
            "type": "line",
            "yAxisIndex": 0,
          },
          {
            "data": [],
            "itemStyle": {
              "opacity": 1,
            },
            "name": "dia",
            "symbol": "diamond",
            "type": "scatter",
            "yAxisIndex": 0,
          },
          {
            "connectNulls": false,
            "data": [],
            "lineStyle": {
              "type": "solid",
              "width": 1,
            },
            "name": "circ",
            "symbol": "circle",
            "type": "line",
            "yAxisIndex": 0,
          },
        ],
        "title": {
          "left": "center",
          "padding": 0,
          "text": "Phoebus plot",
          "textStyle": {
            "color": "#000000",
            "fontSize": 11,
          },
          "top": 4,
        },
        "xAxis": {
          "axisLabel": {
            "color": "#000000",
            "showMaxLabel": true,
            "showMinLabel": true,
          },
          "axisLine": {
            "lineStyle": {
              "color": "#000000",
            },
          },
          "inverse": false,
          "max": 100,
          "min": 0,
          "name": "X",
          "nameGap": 24,
          "nameLocation": "middle",
          "nameTextStyle": {
            "color": "#000000",
          },
          "splitLine": {
            "lineStyle": {
              "color": "#000000",
              "type": [
                5,
                5,
              ],
            },
            "show": true,
          },
          "type": "value",
        },
        "yAxis": [
          {
            "axisLabel": {
              "color": "#0000ff",
              "showMaxLabel": true,
              "showMinLabel": true,
            },
            "axisLine": {
              "lineStyle": {
                "color": "#0000ff",
              },
            },
            "name": "Y",
            "nameGap": 2,
            "nameLocation": "middle",
            "nameMoveOverlap": true,
            "nameRotate": 90,
            "nameTextStyle": {
              "color": "#0000ff",
            },
            "splitLine": {
              "lineStyle": {
                "color": "#0000ff",
                "type": [
                  5,
                  5,
                ],
              },
              "show": true,
            },
            "type": "value",
          },
          {
            "axisLabel": {
              "color": "#ff00ff",
              "showMaxLabel": true,
              "showMinLabel": true,
            },
            "axisLine": {
              "lineStyle": {
                "color": "#ff00ff",
              },
            },
            "name": "Y2",
            "nameGap": 2,
            "nameLocation": "middle",
            "nameMoveOverlap": true,
            "nameRotate": -90,
            "nameTextStyle": {
              "color": "#ff00ff",
            },
            "splitLine": {
              "lineStyle": {
                "color": "#ff00ff",
                "type": [
                  5,
                  5,
                ],
              },
              "show": false,
            },
            "type": "log",
          },
        ],
      }
    `);
  });

  it('every PyDM symbol name draws its own symbol, or a circle', () => {
    // pyqtgraph's symbol names, which PyDM passes through verbatim.
    const pydm = [
      'o',
      's',
      't',
      't1',
      't2',
      't3',
      'd',
      '+',
      'x',
      'p',
      'h',
      'star',
      '|',
      '_',
      'arrow_up',
      'arrow_right',
      'arrow_down',
      'arrow_left',
      'crosshair',
    ];
    const drawn = Object.fromEntries(
      pydm.map((s) => [s, series0({ y_channel: 'Y', symbol: s }).symbol])
    );
    expect(drawn).toEqual({
      o: 'circle',
      s: 'square',
      t: 'triangle',
      t1: 'circle',
      t2: 'circle',
      t3: 'circle',
      d: 'diamond',
      '+': 'circle',
      x: X_SYMBOL_PATH,
      p: 'circle',
      h: 'circle',
      star: 'circle',
      '|': 'circle',
      _: 'circle',
      arrow_up: 'circle',
      arrow_right: 'circle',
      arrow_down: 'circle',
      arrow_left: 'circle',
      crosshair: 'circle',
    });
  });
});

describe('buildXYOption: surroundColor and gridColor (caCartesianPlot)', () => {
  const caqtdm = {
    foregroundColor: '#000000',
    backgroundColor: '#101010',
    surroundColor: '#85bee8',
    gridColor: '#a0a0a4',
    xAxis: { ...AXIS, grid: true },
    yAxes: [
      { ...AXIS, name: 'y0', grid: true },
      { ...AXIS, name: 'y1', grid: true, color: '#00ff00' },
    ],
    curves: [{ y_channel: 'Y' }],
  };

  it('paints the band in the surround and the plot area in the background', () => {
    const o = opt(caqtdm);
    expect(o.backgroundColor).toBe('transparent');
    expect(plotBoxColor(caqtdm)).toBe('#85bee8');
    expect(o.grid).toMatchObject({ show: true, backgroundColor: '#101010', borderWidth: 0 });
  });

  it('with a surround and no background, paints the whole box in the surround', () => {
    const o = opt({ ...caqtdm, backgroundColor: undefined });
    expect(plotBoxColor({ ...caqtdm, backgroundColor: undefined })).toBe('#85bee8');
    expect(o.grid).not.toHaveProperty('backgroundColor');
    expect(o.grid).not.toHaveProperty('show');
  });

  it('without a surround, paints the whole box in the background', () => {
    const o = opt({ ...caqtdm, surroundColor: undefined });
    expect(plotBoxColor({ ...caqtdm, surroundColor: undefined })).toBe('#101010');
    expect(o.grid).not.toHaveProperty('backgroundColor');
    expect(o.grid).not.toHaveProperty('show');
  });

  it('draws every grid line in the grid colour, dashed, keeping each axis grid on or off', () => {
    const o = opt({ ...caqtdm, yAxes: [...caqtdm.yAxes, { ...AXIS, name: 'y2', grid: false }] });
    const lines = [o.xAxis, ...o.yAxis].map((a) => a.splitLine as Obj);
    for (const l of lines) expect(l.lineStyle).toEqual({ color: '#a0a0a4', type: [5, 5] });
    expect(lines.map((l) => l.show)).toEqual([true, true, true, false]);
  });

  it('keeps the axes, their labels and the title in the foreground', () => {
    const o = opt({ ...caqtdm, title: 'T' }) as unknown as {
      xAxis: { axisLine: { lineStyle: { color: string } }; axisLabel: { color: string } };
      title: { textStyle: { color: string } };
    };
    expect(o.xAxis.axisLine.lineStyle.color).toBe('#000000');
    expect(o.xAxis.axisLabel.color).toBe('#000000');
    expect(o.title.textStyle.color).toBe('#000000');
  });

  it('a grid colour on an axis without a grid setting colours the default grid', () => {
    const o = opt({ gridColor: '#a0a0a4', curves: [{ y_channel: 'Y' }] });
    expect((o.yAxis[0]!.splitLine as Obj).lineStyle).toEqual({ color: '#a0a0a4', type: [5, 5] });
  });

  it('without a grid colour, the grid has the axis colour', () => {
    const o = opt({ ...caqtdm, gridColor: undefined });
    expect((o.xAxis.splitLine as Obj).lineStyle).toEqual({ color: '#000000', type: [5, 5] });
    expect((o.yAxis[1]!.splitLine as Obj).lineStyle).toEqual({ color: '#00ff00', type: [5, 5] });
  });
});

describe('buildXYOption: caCartesianPlot trace types (cacartesianplot.cpp:738-759)', () => {
  const live = { y: [2, -1, 3], x: [10, 20, 30] };
  const curve = { y_channel: 'Y', x_channel: 'X', color: '#ff0000', lineWidth: 3 };

  it('sticks: a vertical line from y=0 to each point, the symbol only at the point', () => {
    const s = series0({ ...curve, traceType: 'sticks', symbol: 'diamond' }, live);
    expect(s.type).toBe('line');
    expect(s.connectNulls).toBe(false);
    expect(s.lineStyle).toEqual({ type: 'solid', width: 3 });
    expect(s.symbol).toBe('diamond');
    expect(s.data).toEqual([
      { value: [10, 0], symbol: 'none' },
      [10, 2],
      null,
      { value: [20, 0], symbol: 'none' },
      [20, -1],
      null,
      { value: [30, 0], symbol: 'none' },
      [30, 3],
      null,
    ]);
  });

  it('horizontalSticks: a horizontal line from x=0 to each point', () => {
    const s = series0({ ...curve, traceType: 'horizontalSticks' }, live);
    expect(s.type).toBe('line');
    expect(s.data).toEqual([
      { value: [0, 2], symbol: 'none' },
      [10, 2],
      null,
      { value: [0, -1], symbol: 'none' },
      [20, -1],
      null,
      { value: [0, 3], symbol: 'none' },
      [30, 3],
      null,
    ]);
  });

  it('sticks leave a gap where a point is missing', () => {
    const s = series0({ ...curve, traceType: 'sticks' }, { y: [2, NaN], x: [10, 20] });
    expect(s.data).toEqual([{ value: [10, 0], symbol: 'none' }, [10, 2], null, null]);
  });

  it('step: each value holds from the previous point, rising at the previous x', () => {
    const s = series0({ ...curve, traceType: 'step' }, live);
    expect(s.type).toBe('line');
    expect(s.step).toBe('start');
    expect(s.data).toEqual([
      [10, 2],
      [20, -1],
      [30, 3],
    ]);
    expect(s.lineStyle).toEqual({ type: 'solid', width: 3 });
  });

  it('fill: filled to y=0 in the curve colour, outlined 2 px in the foreground', () => {
    const o = opt(
      { foregroundColor: '#123456', curves: [{ ...curve, traceType: 'fill' }] },
      { 0: live }
    );
    const s = o.series[0]!;
    expect(s.type).toBe('line');
    expect(s.areaStyle).toEqual({ color: '#ff0000', opacity: 1, origin: 0 });
    expect(s.lineStyle).toEqual({ type: 'solid', width: 2, color: '#123456' });
    expect(s.emphasis).toMatchObject({ lineStyle: { color: '#123456' } });
    expect(s.data).toEqual([
      [10, 2],
      [20, -1],
      [30, 3],
    ]);
  });

  it('fill without a foreground outlines in the theme axis colour', () => {
    const s = series0({ ...curve, traceType: 'fill' }, live);
    expect((s.lineStyle as Obj).color).toBe(PLOT_COLORS.axisLine);
    expect((s.lineStyle as Obj).width).toBe(2);
  });

  it('a curve without traceType or symbol draws a line without symbols', () => {
    const s = series0({ ...curve }, live);
    expect(s).toEqual({
      name: 'Y',
      type: 'line',
      symbol: 'none',
      yAxisIndex: 0,
      data: [
        [10, 2],
        [20, -1],
        [30, 3],
      ],
      color: '#ff0000',
      emphasis: { lineStyle: { color: '#ff0000' }, itemStyle: { color: '#ff0000' } },
      lineStyle: { type: 'solid', width: 3 },
      connectNulls: false,
    });
  });

  it('line draws no steps and no area, none only the points', () => {
    expect(series0({ ...curve, traceType: 'line' }, live)).not.toHaveProperty('step');
    expect(series0({ ...curve, traceType: 'line' }, live)).not.toHaveProperty('areaStyle');
    expect(series0({ ...curve, traceType: 'none' }, live).type).toBe('scatter');
  });
});

describe('buildXYOption: caCartesianPlot symbols (cacartesianplot.cpp:698-736)', () => {
  it.each([
    'triangleDown',
    'triangleLeft',
    'triangleRight',
    'cross',
    'hline',
    'vline',
    'star1',
    'star2',
    'hexagon',
  ])('%s draws its own shape, scaled without stretching', (symbol) => {
    const s = series0({ y_channel: 'Y', symbol });
    expect(s.symbol).toMatch(/^path:\/\/M/);
    expect(s.symbol).toBe(XY_SYMBOL_PATHS[symbol]);
    expect(s.symbolKeepAspect).toBe(true);
  });

  it('the nine new shapes are all different from each other and from the x', () => {
    const paths = Object.values(XY_SYMBOL_PATHS);
    expect(paths).toHaveLength(9);
    expect(new Set([...paths, X_SYMBOL_PATH]).size).toBe(10);
  });

  it('the triangles point down, left and right', () => {
    expect(XY_SYMBOL_PATHS.triangleDown).toBe('path://M-1,-1L1,-1L0,1Z');
    expect(XY_SYMBOL_PATHS.triangleLeft).toBe('path://M1,-1L1,1L-1,0Z');
    expect(XY_SYMBOL_PATHS.triangleRight).toBe('path://M-1,-1L-1,1L1,0Z');
  });

  it('a symbol the plot already drew keeps drawing without keepAspect', () => {
    for (const symbol of ['circle', 'square', 'diamond', 'triangle', 'x', 'bogus']) {
      expect(series0({ y_channel: 'Y', symbol })).not.toHaveProperty('symbolKeepAspect');
    }
  });
});

// The xy-plot axes as caCartesianPlot draws them.
describe('caCartesianPlot axes: time scale and tick count', () => {
  it('a time X axis labels ms since the epoch as hh:mm:ss over dd-MM-yy in local time', () => {
    const t = new Date(2026, 11, 18, 9, 5, 7).getTime();
    expect(timeLabel(t)).toBe('09:05:07\n18-12-26');
    const o = opt({ xAxis: { ...AXIS, timeScale: true, minRange: t, maxRange: t + 60_000 } });
    const fmt = (o.xAxis.axisLabel as Obj).formatter as (v: number) => string;
    expect(fmt(t)).toBe('09:05:07\n18-12-26');
    expect(o.xAxis.type).toBe('value');
  });

  it('a time axis is cut into exactly n equal steps, both edges ticked', () => {
    expect(xTicks(0, 3_600_000, 4, true)).toEqual([0, 900_000, 1_800_000, 2_700_000, 3_600_000]);
    const o = opt({ xAxis: { ...AXIS, timeScale: true, ticks: 3, minRange: 0, maxRange: 60_000 } });
    expect((o.xAxis.axisTick as Obj).customValues).toEqual([0, 20_000, 40_000, 60_000]);
    expect((o.xAxis.axisLabel as Obj).customValues).toEqual([0, 20_000, 40_000, 60_000]);
  });

  it('a linear axis ticks the multiples of (max-min)/n inside the range', () => {
    // User −30..30 with n=5: step 12, no ticks at ±30.
    const o = opt({ xAxis: { ...AXIS, ticks: 5, minRange: -30, maxRange: 30 } });
    expect(o.xAxis).toMatchObject({ min: -30, max: 30 });
    expect((o.xAxis.axisTick as Obj).customValues).toEqual([-24, -12, 0, 12, 24]);
    expect(xTicks(0, 10, 5, false)).toEqual([0, 2, 4, 6, 8, 10]);
    expect(xTicks(0, 12, 5, false)).toEqual([0, 2.4, 4.8, 7.2, 9.6, 12]);
  });

  it('an autoscaled axis with a tick count takes the Qwt-aligned bounds of the data', () => {
    const bounds = (lo: number, hi: number) => qwtAutoScaleStep(lo, hi, false).slice(0, 2);
    expect(bounds(0, 26)).toEqual([0, 30]);
    expect(bounds(0, 11)).toEqual([0, 12]);
    expect(bounds(0, 3)).toEqual([0, 3]);
    expect(bounds(0, 999)).toEqual([0, 1000]);
    // Zero width widens to ±0.5, then aligns outward to the step 0.2.
    expect(bounds(0, 0)).toEqual([-0.6, 0.6]);
    const y = Array.from({ length: 27 }, (_, i) => i);
    const o = opt(
      { curves: [{ y_channel: 'Y' }], xAxis: { autoRange: true, ticks: 5 } },
      { 0: { y } }
    );
    expect(o.xAxis).toMatchObject({ min: 0, max: 30 });
    expect((o.xAxis.axisTick as Obj).customValues).toEqual([0, 6, 12, 18, 24, 30]);
  });

  it('an autoscaled axis with a tick count and no data shows 0..1000', () => {
    const o = opt({ curves: [{ y_channel: 'Y' }], xAxis: { autoRange: true, ticks: 5 } });
    expect(o.xAxis).toMatchObject({ min: 0, max: 1000 });
    expect((o.xAxis.axisTick as Obj).customValues).toEqual([0, 200, 400, 600, 800, 1000]);
  });

  it('an autoscaled time axis aligns to a date step', () => {
    const t0 = new Date(2026, 11, 18, 9, 0, 13).getTime();
    const [a, b] = qwtAutoScaleStep(t0, t0 + 70_000, true);
    expect(new Date(a).getSeconds() % 10).toBe(0);
    expect(new Date(b).getSeconds() % 10).toBe(0);
    expect(a).toBeLessThanOrEqual(t0);
    expect(b).toBeGreaterThanOrEqual(t0 + 70_000);
  });

  it('a log axis ignores the tick count', () => {
    const o = opt({ xAxis: { ...AXIS, logMode: true, ticks: 5, minRange: 1, maxRange: 100 } });
    expect(o.xAxis.type).toBe('log');
    expect(o.xAxis.axisTick ?? {}).not.toHaveProperty('customValues');
  });

  it('an axis without the fields keeps the automatic ticks (PyDM and Phoebus)', () => {
    for (const props of [PYDM_XY, PHOEBUS_XY]) {
      const o = buildXYOption(props, LIVE as never) as unknown as Opt;
      for (const a of [o.xAxis, ...o.yAxis]) {
        expect(a.axisTick ?? {}).not.toHaveProperty('customValues');
        expect(a.axisLabel ?? {}).not.toHaveProperty('customValues');
        expect(a.axisLabel ?? {}).not.toHaveProperty('formatter');
      }
      expect(buildXYOption(props, LIVE as never, {})).toEqual(buildXYOption(props, LIVE as never));
    }
  });
});

describe('caCartesianPlot axes: range from the channel (axisEvent)', () => {
  const CH = { ...AXIS, rangeFromChannel: true, autoRange: false, minRange: 0, maxRange: 1 };
  // A plot with data: an autoscaled end is ECharts' own then.
  const x = (live: unknown, axis: Obj = CH) =>
    (
      buildXYOption(
        { xAxis: axis, curves: [{ y_channel: 'Y' }] },
        { 0: { y: [1, 2] } } as never,
        { x: live } as never
      ) as unknown as Opt
    ).xAxis;

  it('before the first connect the axis shows minRange..maxRange, or autoscales without them', () => {
    expect(x({})).toMatchObject({ min: 0, max: 1 });
    const bare = { rangeFromChannel: true, autoRange: false };
    expect(x({}, bare)).not.toHaveProperty('min');
    expect(x({}, bare)).not.toHaveProperty('max');
  });

  it('the first connect takes the display limits', () => {
    const s = axisEvent(undefined, { kind: 'connect', lower: -5, upper: 5 });
    expect(x(s)).toMatchObject({ min: -5, max: 5, inverse: false });
  });

  it('equal, absent or 0/0 limits autoscale for good, across a reconnect', () => {
    for (const [lower, upper] of [
      [3, 3],
      [0, 0],
      [undefined, undefined],
      [undefined, 4],
    ] as const) {
      let s = axisEvent(undefined, { kind: 'connect', lower, upper });
      expect(x(s)).not.toHaveProperty('min');
      expect(x(s)).not.toHaveProperty('max');
      s = axisEvent(s, { kind: 'connect', lower: -1, upper: 1 });
      expect(x(s)).not.toHaveProperty('min');
      expect(x(s)).not.toHaveProperty('max');
    }
  });

  it('a reconnect after unequal limits takes the limits it reads then', () => {
    let s = axisEvent(undefined, { kind: 'connect', lower: 0, upper: 10 });
    s = axisEvent(s, { kind: 'limit', end: 'max', value: 7 });
    s = axisEvent(s, { kind: 'connect', lower: -2, upper: 2 });
    expect(x(s)).toMatchObject({ min: -2, max: 2 });
  });

  it('a limit channel value moves its own end only', () => {
    let s = axisEvent(undefined, { kind: 'connect', lower: 0, upper: 10 });
    s = axisEvent(s, { kind: 'limit', end: 'min', value: 4 });
    expect(x(s)).toMatchObject({ min: 4, max: 10 });
    s = axisEvent(s, { kind: 'limit', end: 'max', value: 8 });
    expect(x(s)).toMatchObject({ min: 4, max: 8 });
    // Before any connect, over the stated range.
    expect(x(axisEvent(undefined, { kind: 'limit', end: 'max', value: 0.5 }))).toMatchObject({
      min: 0,
      max: 0.5,
    });
  });

  it('a Y axis takes its own live state', () => {
    const o = buildXYOption(
      { yAxes: [CH, CH] },
      {},
      {
        y1: axisEvent(undefined, { kind: 'connect', lower: 2, upper: 3 }),
      }
    ) as unknown as Opt;
    expect(o.yAxis[0]).toMatchObject({ min: 0, max: 1 });
    expect(o.yAxis[1]).toMatchObject({ min: 2, max: 3 });
  });
});

describe('XYPlot subscribes to the axis channels', () => {
  afterEach(() => {
    cleanup();
    pvs.clear();
    captured.length = 0;
  });

  const layout = { x: 0, y: 0, width: 200, height: 100 };
  const xAxisOf = () => captured.at(-1)!.xAxis as Obj;
  const yAxisOf = () => (captured.at(-1)!.yAxis as Obj[])[0]!;
  const PROPS = {
    curves: [{ x_channel: 'X', y_channel: 'Y' }],
    xAxis: { name: 'x', rangeFromChannel: true, autoRange: false, minRange: 0, maxRange: 1 },
    yAxes: [{ name: 'y', rangeFromChannel: true, autoRange: false, minRange: 0, maxRange: 1 }],
  };

  function mount(props: Obj) {
    const el = () => createElement(XYPlot, { layout, props, isEditing: false } as never);
    const r = render(el());
    return (ch: string, pv: Obj) => {
      pvs.set(ch, pv);
      act(() => r.rerender(el()));
    };
  }

  it('takes curve 0 channel limits at each connect; equal limits stay autoscaled', () => {
    const setPV = mount(PROPS);
    expect(xAxisOf()).toMatchObject({ min: 0, max: 1 });
    setPV('X', { connected: true, value: [1, 2], lowerLimit: -10, upperLimit: 10 });
    setPV('Y', { connected: true, value: [1, 2], lowerLimit: 5, upperLimit: 5 });
    expect(xAxisOf()).toMatchObject({ min: -10, max: 10 });
    expect(yAxisOf()).not.toHaveProperty('min');
    // Both reconnect with new limits: X takes them, Y stays autoscaled.
    setPV('X', { connected: false, value: undefined });
    setPV('Y', { connected: false, value: undefined });
    setPV('X', { connected: true, value: [1, 2], lowerLimit: -3, upperLimit: 3 });
    setPV('Y', { connected: true, value: [1, 2], lowerLimit: 0, upperLimit: 9 });
    expect(xAxisOf()).toMatchObject({ min: -3, max: 3 });
    expect(yAxisOf()).not.toHaveProperty('min');
    expect(yAxisOf()).not.toHaveProperty('max');
  });

  it('a live limit channel value moves its own end', () => {
    const setPV = mount({
      ...PROPS,
      xAxis: { ...PROPS.xAxis, rangeFromChannel: false, minChannel: 'LO', maxChannel: 'HI' },
    });
    setPV('HI', { connected: true, value: 0.25 });
    expect(xAxisOf()).toMatchObject({ min: 0, max: 0.25 });
    setPV('LO', { connected: true, value: -4 });
    setPV('HI', { connected: true, value: 6 });
    expect(xAxisOf()).toMatchObject({ min: -4, max: 6 });
  });
});

// ---------------------------------------------------------------------------
// caCartesianPlot acquisition.

const { acquisitionEvent, initialAcquisition, countNumber } = await import('./curveData.js');
type Acq = ReturnType<typeof initialAcquisition>;
type AcqConfig = Parameters<typeof initialAcquisition>[0];
type AcqEvent = Parameters<typeof acquisitionEvent>[2];

function run(config: AcqConfig, events: AcqEvent[], from?: Acq): Acq {
  return events.reduce(
    (s, e) => acquisitionEvent(s, config, e),
    from ?? initialAcquisition(config)
  );
}
const data = (y: (number | null)[], x?: (number | null)[], index = 0): AcqEvent => ({
  kind: 'data',
  index,
  data: { y, x },
});
const pts = (s: Acq, i = 0) => {
  const c = s.shown[i];
  return c ? c.y.map((y, k) => [c.x![k], y]) : undefined;
};
const XY: AcqConfig = { triggered: false, kinds: ['xy'] };
const TRIG: AcqConfig = { triggered: true, kinds: ['xy', 'yOnly'] };

describe('caCartesianPlot acquisition: trigger (cacartesianplot.cpp:397-425)', () => {
  it('without a trigger every update draws at once', () => {
    expect(pts(run(XY, [data([1, 2], [10, 20])]))).toEqual([
      [10, 1],
      [20, 2],
    ]);
  });

  it('with a trigger the data waits; the trigger draws every curve with its latest data', () => {
    let s = run(TRIG, [data([1], [5]), data([2], [6]), data([7, 8], undefined, 1)]);
    expect(s.shown).toEqual({});
    s = run(TRIG, [{ kind: 'trigger' }], s);
    expect(pts(s)).toEqual([[6, 2]]);
    expect(pts(s, 1)).toEqual([
      [0, 7],
      [1, 8],
    ]);
    // New data after the trigger is not drawn until the next one.
    s = run(TRIG, [data([3], [9])], s);
    expect(pts(s)).toEqual([[6, 2]]);
    expect(pts(run(TRIG, [{ kind: 'trigger' }], s))).toEqual([[9, 3]]);
  });

  it('a trigger before any data draws nothing; the data then waits for the next trigger', () => {
    let s = run(TRIG, [{ kind: 'trigger' }]);
    expect(pts(s)).toEqual([]);
    s = run(TRIG, [data([4], [1])], s);
    expect(pts(s)).toEqual([]);
    expect(pts(run(TRIG, [{ kind: 'trigger' }], s))).toEqual([[1, 4]]);
  });

  it('a scalar curve under a trigger gains one point per trigger, not per data update', () => {
    const c: AcqConfig = { triggered: true, count: 10, kinds: ['xy'] };
    let s = run(c, [data([1], [1]), data([2], [2]), data([3], [3]), { kind: 'trigger' }]);
    expect(pts(s)).toEqual([[3, 3]]);
    // A trigger with the data unchanged still adds a point.
    s = run(c, [{ kind: 'trigger' }, data([4], [4]), { kind: 'trigger' }], s);
    expect(pts(s)).toEqual([
      [3, 3],
      [3, 3],
      [4, 4],
    ]);
  });
});

describe('caCartesianPlot acquisition: erase (caqtdm_lib.cpp:6403-6410)', () => {
  const filled = (c: AcqConfig) => run(c, [data([1], [1]), data([2], [2])]);

  it('ifNotZero (and absent): a value whose integer part is not 0 clears every curve', () => {
    for (const eraseMode of ['ifNotZero', undefined] as const) {
      const c: AcqConfig = { ...XY, count: 5, eraseMode };
      const s = filled(c);
      expect(pts(run(c, [{ kind: 'erase', value: 0 }], s))).toHaveLength(2);
      expect(pts(run(c, [{ kind: 'erase', value: -0.9 }], s))).toHaveLength(2);
      const cleared = run(c, [{ kind: 'erase', value: 1.7 }], s);
      expect(pts(cleared)).toEqual([]);
      // The collection starts over.
      expect(pts(run(c, [data([9], [9])], cleared))).toEqual([[9, 9]]);
    }
  });

  it('ifZero: a value whose integer part is 0 clears; any other does not', () => {
    const c: AcqConfig = { ...XY, count: 5, eraseMode: 'ifZero' };
    const s = filled(c);
    expect(pts(run(c, [{ kind: 'erase', value: 1 }], s))).toHaveLength(2);
    expect(pts(run(c, [{ kind: 'erase', value: 0.4 }], s))).toEqual([]);
  });

  it('an erase clears the held data too: a trigger after it draws nothing', () => {
    const s = run(TRIG, [data([1], [1]), { kind: 'trigger' }, { kind: 'erase', value: 1 }]);
    expect(pts(s)).toEqual([]);
    expect(pts(run(TRIG, [{ kind: 'trigger' }], s))).toEqual([]);
  });
});

describe('caCartesianPlot acquisition: count on array curves (cacartesianplot.cpp:429-456, 532-537)', () => {
  const c: AcqConfig = { triggered: false, count: 2, kinds: ['xy', 'yOnly'] };

  it('caps both vectors, an X vector with a Y scalar, a Y vector with an X scalar', () => {
    expect(pts(run(c, [data([1, 2, 3], [10, 20, 30])]))).toEqual([
      [10, 1],
      [20, 2],
    ]);
    expect(pts(run(c, [data([5], [10, 20, 30])]))).toEqual([
      [10, 5],
      [20, 5],
    ]);
    expect(pts(run(c, [data([1, 2, 3], [7])]))).toEqual([
      [7, 1],
      [7, 2],
    ]);
    expect(pts(run(c, [data([1, 2, 3], undefined, 1)]), 1)).toEqual([
      [0, 1],
      [1, 2],
    ]);
  });

  it('without a cap a scalar against a vector repeats along all of it', () => {
    expect(pts(run({ ...c, count: undefined }, [data([5], [10, 20, 30])]))).toEqual([
      [10, 5],
      [20, 5],
      [30, 5],
    ]);
  });

  it('a count channel value is rounded; below 0.5 it leaves the cap as it was', () => {
    const cc: AcqConfig = { triggered: false, kinds: ['xy'] };
    const arr = data([1, 2, 3, 4], [1, 2, 3, 4]);
    expect(pts(run(cc, [arr]))).toHaveLength(4);
    expect(pts(run(cc, [{ kind: 'count', value: 2.6 }, arr]))).toHaveLength(3);
    expect(
      pts(run(cc, [{ kind: 'count', value: 2 }, { kind: 'count', value: 0.4 }, arr]))
    ).toHaveLength(2);
    expect(run(cc, [{ kind: 'count', value: 0.49 }]).cap).toBe(0);
  });

  it('a disconnect lifts the cap; a reconnect brings a numeric count back at once', () => {
    const arr = data([1, 2, 3], [1, 2, 3]);
    let s = run(c, [{ kind: 'connect' }, { kind: 'disconnect' }, arr]);
    expect(pts(s)).toHaveLength(3);
    s = run(c, [{ kind: 'connect' }, arr], s);
    expect(pts(s)).toHaveLength(2);
  });

  it('a count channel cap stays off after a reconnect until that channel updates again', () => {
    const cc: AcqConfig = { triggered: false, kinds: ['xy'] };
    const arr = data([1, 2, 3], [1, 2, 3]);
    let s = run(cc, [{ kind: 'connect' }, { kind: 'count', value: 2 }, arr]);
    expect(pts(s)).toHaveLength(2);
    s = run(cc, [{ kind: 'disconnect' }, { kind: 'connect' }, arr], s);
    expect(pts(s)).toHaveLength(3);
    s = run(cc, [{ kind: 'count', value: 2 }, arr], s);
    expect(pts(s)).toHaveLength(2);
  });

  it('reads a stated count as caQtDM does: an integer of at least 1, or integer text', () => {
    expect(countNumber(4)).toBe(4);
    expect(countNumber(' 7 ')).toBe(7);
    expect(countNumber(0)).toBeUndefined();
    expect(countNumber('-2')).toBeUndefined();
    expect(countNumber('2.5')).toBeUndefined();
    expect(countNumber('$(N)')).toBeUndefined();
  });
});

describe('caCartesianPlot acquisition: scalar curves (cacartesianplot.cpp:458-525)', () => {
  const updates = (...v: number[]) => v.map((n) => data([n], [n * 10]));

  it('with count at most 1 shows its latest point only', () => {
    for (const count of [undefined, 1]) {
      expect(pts(run({ ...XY, count }, updates(1, 2, 3)))).toEqual([[30, 3]]);
    }
  });

  it('stopAtCount stops adding at count, and ignores updates even after the cap is lowered', () => {
    const c: AcqConfig = { ...XY, plotMode: 'stopAtCount', count: 3 };
    let s = run(c, updates(1, 2, 3, 4, 5));
    expect(pts(s)!.map((p) => p[1])).toEqual([1, 2, 3]);
    s = run(c, [{ kind: 'count', value: 2 }, ...updates(6)], s);
    expect(pts(s)!.map((p) => p[1])).toEqual([1, 2, 3]);
    // A raised cap lets it go on.
    s = run(c, [{ kind: 'count', value: 4 }, ...updates(7, 8)], s);
    expect(pts(s)!.map((p) => p[1])).toEqual([1, 2, 3, 7]);
  });

  it('lastCount and an absent plotMode drop the oldest point for each new one', () => {
    for (const plotMode of ['lastCount', undefined] as const) {
      const s = run({ ...XY, plotMode, count: 3 }, updates(1, 2, 3, 4, 5));
      expect(pts(s)).toEqual([
        [30, 3],
        [40, 4],
        [50, 5],
      ]);
    }
  });

  it('lastCount: a cap lowered below the collected size restarts the collection', () => {
    const c: AcqConfig = { ...XY, plotMode: 'lastCount', count: 4 };
    let s = run(c, updates(1, 2, 3, 4));
    s = run(c, [{ kind: 'count', value: 2 }, ...updates(5)], s);
    expect(pts(s)).toEqual([[50, 5]]);
    s = run(c, updates(6, 7), s);
    expect(pts(s)!.map((p) => p[1])).toEqual([6, 7]);
    // Lowered to the collected size, it keeps sliding.
    s = run(c, [{ kind: 'count', value: 2 }, ...updates(8)], s);
    expect(pts(s)!.map((p) => p[1])).toEqual([7, 8]);
  });

  it('a Y-only or X-only scalar curve fills the missing coordinate with the point index', () => {
    const y: AcqConfig = { triggered: false, count: 3, kinds: ['yOnly'] };
    expect(pts(run(y, [data([5]), data([6]), data([7]), data([8])]))).toEqual([
      [0, 6],
      [1, 7],
      [2, 8],
    ]);
    const x: AcqConfig = { triggered: false, count: 3, kinds: ['xOnly'] };
    expect(pts(run(x, [data([], [5]), data([], [6])]))).toEqual([
      [5, 0],
      [6, 1],
    ]);
  });

  it('a disconnected curve keeps its collected points', () => {
    const c: AcqConfig = { ...XY, count: 3 };
    const s = run(c, [...updates(1, 2), data([], undefined)]);
    expect(pts(s)!.map((p) => p[1])).toEqual([1, 2]);
  });
});

describe('XYPlot subscribes to the acquisition channels', () => {
  afterEach(() => {
    cleanup();
    pvs.clear();
    captured.length = 0;
  });

  const layout = { x: 0, y: 0, width: 200, height: 100 };
  const seriesData = () => ((captured.at(-1)!.series as Obj[])[0]!.data as unknown[]) ?? [];
  let t = 0;
  function mount(props: Obj) {
    const el = () => createElement(XYPlot, { layout, props, isEditing: false } as never);
    const r = render(el());
    return (ch: string, pv: Obj) => {
      pvs.set(ch, { timestamp: ++t, ...pv });
      act(() => r.rerender(el()));
    };
  }
  const CURVES = [{ x_channel: 'X', y_channel: 'Y' }];

  it('a triggered plot redraws only when the trigger updates', () => {
    const setPV = mount({ curves: CURVES, triggerChannel: 'TRIG' });
    setPV('TRIG', { connected: true, value: 0 });
    setPV('X', { connected: true, value: [1, 2] });
    setPV('Y', { connected: true, value: [3, 4] });
    expect(seriesData()).toEqual([]);
    setPV('TRIG', { connected: true, value: 0 });
    expect(seriesData()).toEqual([
      [1, 3],
      [2, 4],
    ]);
    setPV('Y', { connected: true, value: [5, 6] });
    expect(seriesData()).toEqual([
      [1, 3],
      [2, 4],
    ]);
  });

  it('a scalar curve collects one point per update, an unchanged value too; an erase clears it', () => {
    const setPV = mount({ curves: CURVES, count: 5, eraseChannel: 'ERASE', eraseMode: 'ifZero' });
    // The X update finds no Y yet and adds nothing; each Y update adds one.
    setPV('X', { connected: true, value: 1 });
    setPV('Y', { connected: true, value: 2 });
    setPV('Y', { connected: true, value: 2 });
    setPV('X', { connected: true, value: 1 });
    expect(seriesData()).toEqual([
      [1, 2],
      [1, 2],
      [1, 2],
    ]);
    setPV('ERASE', { connected: true, value: 1 });
    expect(seriesData()).toHaveLength(3);
    setPV('ERASE', { connected: true, value: 0 });
    expect(seriesData()).toEqual([]);
  });

  it('an erased plot keeps the scale its axes last drew with data (qwt_plot_axis.cpp:711-725)', () => {
    const props = {
      title: 'held',
      curves: [{ ...CURVES[0], yAxisName: 'y0' }],
      xAxis: { autoRange: true, ticks: 5 },
      yAxes: [{ name: 'y0', autoRange: true }],
      count: 5,
      eraseChannel: 'ERASE',
      eraseMode: 'ifZero',
    };
    const setPV = mount(props);
    const yAxis0 = () => (captured.at(-1)!.yAxis as Obj[])[0]!;
    // Before any data: Qwt's 0..1000.
    expect(yAxis0()).toMatchObject({ min: 0, max: 1000 });
    setPV('X', { connected: true, value: 1 });
    setPV('Y', { connected: true, value: 30 });
    // With data, Qwt's autoscale of the single value 30: 15..45.
    expect(yAxis0()).toMatchObject({ min: 15, max: 45 });
    // The chart reports what it drew; a plot with data draws on without it.
    const drawnChart = (series: unknown[]) => ({
      getOption: () => ({ series: [{ data: series }] }),
      getModel: () => ({
        getComponent: (t: string, i: number) =>
          i === 0
            ? { axis: { scale: { getExtent: () => (t === 'xAxis' ? [0.4, 1.6] : [0, 40]) } } }
            : undefined,
      }),
    });
    const finished = (
      charts.get('held')!.onEvents as { finished: (p: unknown, c: unknown) => void }
    ).finished;
    const before = captured.at(-1);
    act(() => finished(null, drawnChart([[1, 30]])));
    expect(captured.at(-1)).toBe(before);
    setPV('ERASE', { connected: true, value: 0 });
    expect(seriesData()).toEqual([]);
    expect(yAxis0()).toMatchObject({ min: 0, max: 40 });
    expect(captured.at(-1)!.xAxis).toMatchObject({ min: 0.4, max: 1.6 });
    // A draw without data is not read: the held scale stays.
    act(() => finished(null, drawnChart([])));
    expect(yAxis0()).toMatchObject({ min: 0, max: 40 });
  });

  // caQtDM keeps a lost plot as it was: the old curve and its scale
  // (caqtdm_lib.cpp:6412-6416 sets only white colours and the count;
  // cacartesianplot.cpp:1142-1156 keeps the curve). CANOPY clears the curve and
  // keeps the scale; only a plot that never had a sample shows Qwt's 0..1000. A
  // formula's seed (its initialValue before the first answer) is no sample.
  const drewAt = (title: string, y: [number, number]) => {
    const finished = (charts.get(title)!.onEvents as { finished: (p: unknown, c: unknown) => void })
      .finished;
    act(() =>
      finished(null, {
        getOption: () => ({ series: [{ data: [[0, 0]] }] }),
        getModel: () => ({
          getComponent: (t: string, i: number) =>
            i === 0
              ? { axis: { scale: { getExtent: () => (t === 'xAxis' ? [0, 2] : y) } } }
              : undefined,
        }),
      })
    );
  };
  const lostProps = (title: string) => ({
    title,
    curves: [{ ...CURVES[0], yAxisName: 'y0' }],
    xAxis: { autoRange: true, ticks: 5 },
    yAxes: [{ name: 'y0', autoRange: true }],
  });

  it('a plot that drew a sample keeps its scale when its channel is lost', () => {
    const setPV = mount(lostProps('kept'));
    const yAxis0 = () => (captured.at(-1)!.yAxis as Obj[])[0]!;
    setPV('X', { connected: true, value: [0, 1, 2] });
    setPV('Y', { connected: true, value: [0, 0, 0] });
    drewAt('kept', [-0.6, 0.6]);
    setPV('Y', { connected: true, value: [Number.NaN, Number.NaN, Number.NaN] });
    expect(yAxis0()).toMatchObject({ min: -0.6, max: 0.6 });
    setPV('Y', { connected: false, value: undefined });
    expect(yAxis0()).toMatchObject({ min: -0.6, max: 0.6 });
    expect(captured.at(-1)!.xAxis).toMatchObject({ min: 0, max: 2 });
  });

  it("a seed is no sample: a plot that drew only formulas' initial values keeps no scale", () => {
    // multisoftpv w-016: a vector caCalc over formulas seeded 0, whose input is then lost.
    const setPV = mount(lostProps('seed'));
    const yAxis0 = () => (captured.at(-1)!.yAxis as Obj[])[0]!;
    setPV('X', { connected: true, value: [0, 1, 2] });
    setPV('Y', { connected: true, value: [0, 0, 0], seeded: true });
    drewAt('seed', [-0.6, 0.6]);
    setPV('Y', { connected: true, value: [Number.NaN, Number.NaN, Number.NaN] });
    expect(yAxis0()).toMatchObject({ min: 0, max: 1000 });
    expect(captured.at(-1)!.xAxis).toMatchObject({ min: 0, max: 1000 });
  });

  it('a count channel caps an array curv; a disconnect lifts it until the channel updates again', () => {
    const setPV = mount({ curves: CURVES, countChannel: 'N' });
    setPV('N', { connected: true, value: 2 });
    setPV('X', { connected: true, value: [1, 2, 3] });
    setPV('Y', { connected: true, value: [4, 5, 6] });
    expect(seriesData()).toHaveLength(2);
    setPV('Y', { connected: false, value: undefined });
    setPV('Y', { connected: true, value: [4, 5, 7] });
    expect(seriesData()).toHaveLength(3);
    setPV('N', { connected: true, value: 0.3 });
    setPV('Y', { connected: true, value: [4, 5, 8] });
    expect(seriesData()).toHaveLength(3);
    setPV('N', { connected: true, value: 2 });
    setPV('Y', { connected: true, value: [4, 5, 9] });
    expect(seriesData()).toHaveLength(2);
  });

  it('a numeric count comes back at once after a reconnect', () => {
    const setPV = mount({ curves: CURVES, count: 2 });
    setPV('X', { connected: true, value: [1, 2, 3] });
    setPV('Y', { connected: true, value: [4, 5, 6] });
    expect(seriesData()).toHaveLength(2);
    setPV('X', { connected: false, value: undefined });
    setPV('X', { connected: true, value: [1, 2, 3] });
    expect(seriesData()).toHaveLength(2);
  });

  it('without the six fields the plot draws the latest value of each channel', () => {
    const props = { curves: CURVES, xAxis: AXIS, yAxes: [AXIS] };
    const setPV = mount(props);
    setPV('X', { connected: true, value: 1 });
    setPV('Y', { connected: true, value: 2 });
    setPV('Y', { connected: true, value: 3 });
    expect(seriesData()).toEqual([[1, 3]]);
    const option = { ...captured.at(-1)! };
    delete option.textStyle;
    expect(option).toEqual(buildXYOption(props, { 0: { x: [1], y: [3] } }));
  });
});

describe('caCartesianPlot align group (caqtdm_lib.cpp:893-906, 11032-11063)', () => {
  describe('alignGroupOf', () => {
    it('takes an integer of at least 1, also as the text a macro resolved to', () => {
      expect(alignGroupOf(1)).toBe(1);
      expect(alignGroupOf(3)).toBe(3);
      expect(alignGroupOf('2')).toBe(2);
      expect(alignGroupOf(' 4 ')).toBe(4);
    });

    it('aligns nothing for an absent, unresolved, zero or fractional group', () => {
      for (const v of [undefined, null, 0, -1, 1.5, '', '$(GROUP)', '${G}', 'a', true]) {
        expect(alignGroupOf(v)).toBeUndefined();
      }
    });
  });

  describe('AlignGroups', () => {
    it('gives each group the widest left axis of its plots', () => {
      const g = new AlignGroups();
      const [a, b, c] = [{}, {}, {}];
      expect(g.width(1)).toBeUndefined();
      g.report(1, a, 15);
      g.report(1, b, 52);
      g.report(2, c, 30);
      expect(g.width(1)).toBe(52);
      expect(g.width(2)).toBe(30);
    });

    it('follows a plot whose labels change, and one that leaves', () => {
      const g = new AlignGroups();
      const [a, b] = [{}, {}];
      g.report(1, a, 15);
      g.report(1, b, 52);
      g.report(1, b, 30);
      expect(g.width(1)).toBe(30);
      g.remove(1, b);
      expect(g.width(1)).toBe(15);
      g.remove(1, a);
      expect(g.width(1)).toBeUndefined();
    });

    it('tells its listeners of a change only', () => {
      const g = new AlignGroups();
      const heard = vi.fn();
      const off = g.subscribe(heard);
      const a = {};
      g.report(1, a, 15);
      g.report(1, a, 15);
      g.remove(1, {});
      expect(heard).toHaveBeenCalledTimes(1);
      off();
      g.report(1, a, 20);
      expect(heard).toHaveBeenCalledTimes(1);
    });
  });

  it('keeps one registry per window: the marked root, else the document', () => {
    const w1 = document.createElement('div');
    const w2 = document.createElement('div');
    w1.setAttribute('data-canopy-window', '');
    w2.setAttribute('data-canopy-window', '');
    const inner = document.createElement('div');
    const nested = document.createElement('div');
    w1.append(inner);
    inner.append(nested);
    const loose = document.createElement('div');
    document.body.append(w1, w2, loose);
    try {
      expect(alignGroupsOf(nested)).toBe(alignGroupsOf(w1));
      expect(alignGroupsOf(inner)).toBe(alignGroupsOf(w1));
      expect(alignGroupsOf(w2)).not.toBe(alignGroupsOf(w1));
      expect(alignGroupsOf(loose)).not.toBe(alignGroupsOf(w1));
      expect(alignGroupsOf(loose)).toBe(alignGroupsOf(document.body));
    } finally {
      w1.remove();
      w2.remove();
      loose.remove();
    }
  });

  it('leftAxisWidth: from the grid left edge to the plot area, in whole pixels', () => {
    const chart = (left: unknown, x: number) => ({
      getOption: () => ({ grid: [{ left }] }),
      getModel: () => ({
        getComponent: () => ({ coordinateSystem: { getRect: () => ({ x }) } }),
      }),
    });
    expect(leftAxisWidth(chart(4, 18.72))).toBe(15);
    expect(leftAxisWidth(chart(41, 55.72))).toBe(15);
    expect(leftAxisWidth(chart(4, 4))).toBe(0);
    expect(leftAxisWidth(chart('10%', 20))).toBeUndefined();
    expect(leftAxisWidth({})).toBeUndefined();
    expect(leftAxisWidth(undefined)).toBeUndefined();
    expect(
      leftAxisWidth({
        getOption: () => {
          throw new Error('disposed');
        },
      })
    ).toBeUndefined();
  });

  it('alignPadOf: the group width less the plot own, none before both are known', () => {
    expect(alignPadOf(52, 15)).toBe(37);
    expect(alignPadOf(52, 52)).toBe(0);
    expect(alignPadOf(15, 52)).toBe(0);
    expect(alignPadOf(undefined, 15)).toBe(0);
    expect(alignPadOf(52, undefined)).toBe(0);
  });

  it('buildXYOption: the pad widens the left margin, none by default', () => {
    expect(opt({}).grid.left).toBe(4);
    expect((buildXYOption({}, {}, {}, 37) as unknown as Opt).grid.left).toBe(41);
    expect((buildXYOption({}, {}, {}, -5) as unknown as Opt).grid.left).toBe(4);
  });

  describe('XYPlot in a window', () => {
    const roots: HTMLElement[] = [];
    afterEach(() => {
      cleanup();
      for (const r of roots.splice(0)) r.remove();
      charts.clear();
      captured.length = 0;
    });

    const layout = { x: 0, y: 0, width: 200, height: 100 };

    function windowRoot(): HTMLElement {
      const el = document.createElement('div');
      el.setAttribute('data-canopy-window', '');
      document.body.append(el);
      roots.push(el);
      return el;
    }

    /** Mounts a plot titled `title` in `root` and returns its unmount. */
    function mount(root: HTMLElement, title: string, props: Obj = {}) {
      const r = render(
        createElement(XYPlot, { layout, props: { title, ...props }, isEditing: false } as never),
        { container: root.appendChild(document.createElement('div')) }
      );
      return () => r.unmount();
    }

    const chartOf = (title: string) => charts.get(title)!;
    const leftOf = (title: string) => (chartOf(title).option as Opt).grid.left as number;

    /** A drawn chart whose left axis takes `width` px at its current margin. */
    function fake(title: string, width: number) {
      return {
        getOption: () => ({ grid: [{ left: leftOf(title) }] }),
        getModel: () => ({
          getComponent: () => ({
            coordinateSystem: { getRect: () => ({ x: leftOf(title) + width }) },
          }),
        }),
      };
    }

    /** Reports a draw of the chart, as ECharts' `finished` does. */
    function draw(title: string, width: number) {
      const events = chartOf(title).onEvents as Record<string, (p: unknown, c: unknown) => void>;
      act(() => events.finished!({}, fake(title, width)));
    }

    function ready(title: string, width: number) {
      const onReady = chartOf(title).onChartReady as (c: unknown) => void;
      act(() => onReady(fake(title, width)));
    }

    it('gives two plots with different label widths the widest left axis', () => {
      const root = windowRoot();
      mount(root, 'A', { alignGroup: 1 });
      mount(root, 'B', { alignGroup: 1 });
      ready('A', 15);
      ready('B', 52);
      expect(leftOf('A')).toBe(4 + 37);
      expect(leftOf('B')).toBe(4);
      // Drawn again at its new margin, A measures the same axis: it stays put.
      draw('A', 15);
      expect(leftOf('A')).toBe(41);
    });

    it('follows the widest axis as labels change, and a plot that leaves', () => {
      const root = windowRoot();
      mount(root, 'A', { alignGroup: 1 });
      const unmountB = mount(root, 'B', { alignGroup: 1 });
      ready('A', 15);
      ready('B', 52);
      draw('B', 30);
      expect(leftOf('A')).toBe(4 + 15);
      draw('A', 60);
      expect(leftOf('A')).toBe(4);
      expect(leftOf('B')).toBe(4 + 30);
      unmountB();
      draw('A', 15);
      expect(leftOf('A')).toBe(4);
    });

    it('aligns a plot nested deeper in the window, as one of an included screen', () => {
      const root = windowRoot();
      const included = root.appendChild(document.createElement('div'));
      mount(root, 'A', { alignGroup: 2 });
      mount(included, 'B', { alignGroup: '2' });
      ready('A', 15);
      ready('B', 52);
      expect(leftOf('A')).toBe(41);
    });

    it('keeps two groups of one window apart', () => {
      const root = windowRoot();
      mount(root, 'A', { alignGroup: 1 });
      mount(root, 'B', { alignGroup: 1 });
      mount(root, 'C', { alignGroup: 2 });
      mount(root, 'D', { alignGroup: 2 });
      ready('A', 15);
      ready('B', 20);
      ready('C', 52);
      ready('D', 40);
      expect(leftOf('A')).toBe(4 + 5);
      expect(leftOf('B')).toBe(4);
      expect(leftOf('C')).toBe(4);
      expect(leftOf('D')).toBe(4 + 12);
    });

    it('keeps one group of two windows apart', () => {
      mount(windowRoot(), 'A', { alignGroup: 1 });
      mount(windowRoot(), 'B', { alignGroup: 1 });
      ready('A', 15);
      ready('B', 52);
      expect(leftOf('A')).toBe(4);
      expect(leftOf('B')).toBe(4);
    });

    it('a plot without alignGroup is not measured and gets no margin', () => {
      const root = windowRoot();
      mount(root, 'A', { alignGroup: 1 });
      mount(root, 'B');
      ready('A', 15);
      expect(chartOf('B').onChartReady).toBeUndefined();
      // B's draws are read only for the scale it holds, never for its width.
      const finished = (chartOf('B').onEvents as { finished: (p: unknown, c: unknown) => void })
        .finished;
      act(() => finished(null, fake('B', 52)));
      expect(leftOf('B')).toBe(4);
      expect(leftOf('A')).toBe(4);
    });
  });
});

/**
 * The option drawn by ECharts itself (SVG, server side): the plot area, the
 * text it prints and the outline of every area filled in `fill`.
 */
async function drawn(option: unknown, fill = '', width = 400, height = 200) {
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width, height });
  chart.setOption(option as never);
  const svg = chart.renderToSVGString();
  const model = (chart as unknown as { getModel: () => unknown }).getModel() as {
    getComponent: (t: string, i: number) => { coordinateSystem: { getRect: () => DOMRect } };
  };
  const rect = model.getComponent('grid', 0).coordinateSystem.getRect();
  chart.dispose();
  const texts = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!);
  const areas = [...svg.matchAll(/<path d="([^"]*)"[^>]*fill="([^"]*)"/g)]
    .filter((m) => m[2] === fill)
    .map((m) => [...m[1]!.matchAll(/-?[\d.]+/g)].map((n) => Number(n[0])));
  const lowest = Math.max(...areas.flatMap((a) => a.filter((_, i) => i % 2 === 1)));
  return { rect, texts, areas, lowest, svg };
}

describe('caCartesianPlot fill on a log Y axis (qwt_plot_curve.cpp closePolyline)', () => {
  const props = {
    curves: [
      { y_channel: 'Y', x_channel: 'X', color: '#00ff00', traceType: 'fill', yAxisName: 'y' },
    ],
    xAxis: { ...AXIS, minRange: 0, maxRange: 30 },
    yAxes: [{ ...AXIS, name: 'y', logMode: true, minRange: 1, maxRange: 1000 }],
  };
  // Every value well above the floor: a fill closed on its own ends stays above it.
  const live = { 0: { y: [10, 100, 20], x: [0, 15, 30] } };

  it('fills down to the axis floor, as Qwt bounds the baseline 0 to LogMin', () => {
    expect(opt(props, live).series[0]!.areaStyle).toEqual({
      color: '#00ff00',
      opacity: 1,
      origin: 'start',
    });
  });

  it('draws the area to the bottom of the plot, not on a line between the first and last point', async () => {
    const { rect, areas, lowest } = await drawn(buildXYOption(props, live as never), '#00ff00');
    expect(areas.length).toBeGreaterThan(0);
    expect(lowest).toBeCloseTo(rect.y + rect.height, 0);
  });
});

describe('caCartesianPlot with no data (qwt_plot_axis.cpp:24-26, 711-725)', () => {
  // The erase look's plot: X ticked, Y not, both autoscaled.
  const props = {
    curves: [
      { y_channel: 'SY', x_channel: 'SX', traceType: 'none', symbol: 'circle', yAxisName: 'y0' },
    ],
    xAxis: { ...AXIS, autoRange: true, ticks: 5 },
    yAxes: [{ ...AXIS, name: 'y0', autoRange: true }],
  };

  it('an autoscaled Y axis shows Qwt default 0..1000, whatever the tick setting', () => {
    const o = opt(props);
    expect(o.yAxis[0]).toMatchObject({ min: 0, max: 1000 });
    expect(o.yAxis[0]!.show).not.toBe(false);
    expect(opt({ curves: props.curves }).yAxis[0]).toMatchObject({ min: 0, max: 1000 });
    expect(opt({ ...props, xAxis: { ...AXIS, autoRange: true } }).xAxis).toMatchObject({
      min: 0,
      max: 1000,
    });
  });

  it('an autoscaled log axis falls back to 1..1000, as it cannot reach 0', () => {
    const log = { ...AXIS, name: 'y0', autoRange: true, logMode: true };
    expect(opt({ ...props, yAxes: [log] }).yAxis[0]).toMatchObject({ min: 1, max: 1000 });
  });

  it('draws the Y labels and keeps the plot area inset from the left edge', async () => {
    const { rect, texts } = await drawn(buildXYOption(props, {}));
    expect(texts).toContain('1000');
    expect(rect.x).toBeGreaterThan(20);
  });

  it('after an erase every autoscaled axis keeps the scale it last drew with data', () => {
    const held = { x: [0.4, 1.6], y0: [0, 40] } as const;
    const o = buildXYOption(props, {}, {}, 0, held) as unknown as Opt;
    expect(o.xAxis).toMatchObject({ min: 0.4, max: 1.6 });
    expect((o.xAxis.axisTick as Obj).customValues).toEqual(xTicks(0.4, 1.6, 5, false));
    expect(o.yAxis[0]).toMatchObject({ min: 0, max: 40 });
  });

  it('a stated end and live data both win over the held scale', () => {
    const held = { x: [0.4, 1.6], y0: [0, 40] } as const;
    const stated = { ...props, yAxes: [{ ...AXIS, name: 'y0', minRange: -5, maxRange: 5 }] };
    expect((buildXYOption(stated, {}, {}, 0, held) as unknown as Opt).yAxis[0]).toMatchObject({
      min: -5,
      max: 5,
    });
    const withData = buildXYOption(props, { 0: { y: [3], x: [1] } } as never, {}, 0, held);
    // Qwt's autoscale of the single value 3: 1.5..4.5.
    expect((withData as unknown as Opt).yAxis[0]).toMatchObject({ min: 1.5, max: 4.5 });
  });

  it('drawnExtents: each axis extent as the chart drew it, x then y0, y1', () => {
    const extents: Record<string, [number, number]> = {
      'xAxis.0': [0, 30],
      'yAxis.0': [0, 40],
      'yAxis.1': [1, 1000],
    };
    const chart = {
      getModel: () => ({
        getComponent: (t: string, i: number) => {
          const e = extents[`${t}.${i}`];
          return e ? { axis: { scale: { getExtent: () => e } } } : undefined;
        },
      }),
    };
    expect(drawnExtents(chart)).toEqual({ x: [0, 30], y0: [0, 40], y1: [1, 1000] });
    expect(drawnExtents({})).toEqual({});
    expect(drawnExtents(undefined)).toEqual({});
  });
});

describe('caCartesianPlot title (Qwt lays the title out above the canvas)', () => {
  const props = {
    title: 'Erase channel, ifzero',
    curves: [{ y_channel: 'Y', x_channel: 'X', traceType: 'none', symbol: 'circle' }],
    xAxis: { ...AXIS, minRange: 0, maxRange: 2 },
    yAxes: [{ ...AXIS, name: 'y0', minRange: 0, maxRange: 40 }],
  };
  const live = { 0: { y: [10, 20], x: [0.5, 1.5] } };

  // The title row ends above the canvas and above the half of the top Y label
  // that stands over it (12 px labels, centred on the top tick), at any size.
  for (const [w, h] of [
    [400, 200],
    [250, 120],
    [160, 90],
    [600, 400],
  ] as const) {
    it(`has a row of its own over the canvas at ${w}x${h}`, async () => {
      const { rect, svg } = await drawn(buildXYOption(props, live as never), '', w, h);
      // The title is drawn centred on its line (dominant-baseline central).
      const tag = svg.match(/<text([^>]*)>Erase channel, ifzero</)?.[1];
      expect(tag).toBeDefined();
      const size = tag!.match(/font-size:([\d.]+)px/)![1];
      const dy = tag!.match(/ y="([\d.-]+)"/)?.[1] ?? '0';
      const ty = tag!.match(/translate\([\d.-]+ ([\d.-]+)\)/)![1];
      expect(tag).toContain('dominant-baseline="central"');
      const centre = Number(ty) + Number(dy);
      const top = centre - Number(size) / 2;
      const bottom = centre + Number(size) / 2;
      expect(top).toBeGreaterThanOrEqual(0);
      expect(bottom).toBeLessThanOrEqual(rect.y - 6);
    });
  }
});

describe('caCartesianPlot sticks on a log axis (drawn to the axis floor)', () => {
  const live = { 0: { y: [10, 100, 20], x: [3, 15, 30] } };
  const LOG = { ...AXIS, logMode: true };
  const stick = (traceType: string, xAxis: Obj, yAxis: Obj, l: Obj = live) =>
    opt(
      {
        curves: [{ y_channel: 'Y', x_channel: 'X', color: '#00ff00', traceType, yAxisName: 'y' }],
        xAxis,
        yAxes: [{ ...yAxis, name: 'y' }],
      },
      l
    ).series[0]!;
  const bases = (s: Obj) =>
    (s.data as unknown[]).filter(
      (d): d is { value: [number, number] } => typeof d === 'object' && d !== null && 'value' in d
    );

  it('sticks start at the stated floor of a log Y axis, not at 0', () => {
    const s = stick(
      'sticks',
      { ...AXIS, minRange: 0, maxRange: 30 },
      { ...LOG, minRange: 1, maxRange: 1000 }
    );
    expect(bases(s).map((b) => b.value)).toEqual([
      [3, 1],
      [15, 1],
      [30, 1],
    ]);
  });

  it('an inverted log range starts the sticks at its lower value', () => {
    const s = stick(
      'sticks',
      { ...AXIS, minRange: 0, maxRange: 30 },
      { ...LOG, minRange: 1000, maxRange: 2 }
    );
    expect(bases(s).map((b) => b.value[1])).toEqual([2, 2, 2]);
  });

  it('an autoscaled log Y axis starts the sticks at the decade under the lowest value', () => {
    const s = stick(
      'sticks',
      { ...AXIS, minRange: 0, maxRange: 30 },
      { ...LOG, autoRange: true },
      { 0: { y: [30, 400, 7000], x: [3, 15, 30] } }
    );
    expect(bases(s).map((b) => b.value[1])).toEqual([10, 10, 10]);
  });

  it('horizontalSticks start at the floor of a log X axis', () => {
    const s = stick(
      'horizontalSticks',
      { ...LOG, minRange: 2, maxRange: 100 },
      { ...AXIS, maxRange: 200 }
    );
    expect(bases(s).map((b) => b.value)).toEqual([
      [2, 10],
      [2, 100],
      [2, 20],
    ]);
  });

  it('a linear axis keeps the baseline 0', () => {
    const s = stick('sticks', { ...AXIS, minRange: 0, maxRange: 30 }, { ...AXIS, maxRange: 200 });
    expect(bases(s).map((b) => b.value[1])).toEqual([0, 0, 0]);
  });

  /** The y of every point of the stroked paths in `stroke`. */
  function strokeYs(svg: string, stroke: string): number[] {
    return [...svg.matchAll(/<path d="([^"]*)"[^>]*stroke="([^"]*)"/g)]
      .filter((m) => m[2] === stroke)
      .flatMap((m) => [...m[1]!.matchAll(/-?[\d.]+/g)].map((n) => Number(n[0])))
      .filter((_, i) => i % 2 === 1);
  }

  for (const [name, yAxis] of [
    ['stated', { ...LOG, minRange: 1, maxRange: 1000 }],
    ['autoscaled', { ...LOG, autoRange: true }],
  ] as const) {
    it(`draws each stick down to the bottom of the plot (${name} log axis)`, async () => {
      const props = {
        curves: [
          { y_channel: 'Y', x_channel: 'X', color: '#00ff00', traceType: 'sticks', yAxisName: 'y' },
        ],
        xAxis: { ...AXIS, minRange: 0, maxRange: 30 },
        yAxes: [{ ...yAxis, name: 'y' }],
      };
      // The lowest value is no decade: a stick that stops there misses the floor.
      const data = { 0: { y: [30, 400, 70], x: [3, 15, 30] } };
      const { rect, svg } = await drawn(buildXYOption(props, data as never));
      const ys = strokeYs(svg, '#00ff00');
      expect(ys.length).toBeGreaterThan(0);
      expect(Math.max(...ys)).toBeCloseTo(rect.y + rect.height, 0);
    });
  }
});

// A converted caCartesianPlot: its X axis states the tick count, its Y axis autoscales.
describe('caCartesianPlot Y axis: Qwt autoscale and scale division', () => {
  const qwtProps = (y: Obj = {}) => ({
    curves: [{ y_channel: 'Y', x_channel: 'X', traceType: 'none', yAxisName: 'y0' }],
    xAxis: { ...AXIS, autoRange: true, ticks: 5 },
    yAxes: [{ ...AXIS, name: 'y0', autoRange: true, ...y }],
  });
  const yOf = (props: Obj, x: number[], y: number[]) =>
    opt(props, { 0: { x, y } }).yAxis[0]! as Obj & {
      axisLabel: Obj & { customValues?: number[]; formatter?: (v: number) => string };
      axisTick: Obj & { customValues?: number[] };
    };

  it('widens a single value around it, so the point stands mid-plot, not on the axis line', () => {
    // Qwt: 0 widens to -0.5..0.5, step 0.2, aligned outward (qwt_scale_engine.cpp:395-407, 546-553).
    const y = yOf(qwtProps(), [1], [0]);
    expect(y).toMatchObject({ min: -0.6, max: 0.6 });
    expect(y.axisLabel.customValues).toEqual([-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6]);
  });

  it('aligns the data outward to a 1-2-5 step of at most 8, never pulling the range to 0', () => {
    const ramp = Array.from({ length: 20 }, (_, i) => i);
    const a = yOf(qwtProps(), ramp, ramp);
    expect(a).toMatchObject({ min: 0, max: 20 });
    expect(a.axisLabel.customValues).toEqual([0, 5, 10, 15, 20]);
    const b = yOf(qwtProps(), [0, 1, 2, 3, 4, 5], [3, 5, 4, 7, 6, 8]);
    expect(b).toMatchObject({ min: 3, max: 8 });
    expect(b.axisLabel.customValues).toEqual([3, 4, 5, 6, 7, 8]);
    const c = yOf(qwtProps(), [0, 1, 2, 3, 4], [10, 20, 30, 40, 50]);
    expect(c).toMatchObject({ min: 10, max: 50 });
    expect(c.axisLabel.customValues).toEqual([10, 15, 20, 25, 30, 35, 40, 45, 50]);
    // The ticks and the labels are the same values: every major tick is labelled.
    expect(c.axisTick.customValues).toEqual(c.axisLabel.customValues);
  });

  it('autoscales each Y axis over its own curves only', () => {
    const props = {
      curves: [
        { y_channel: 'A', yAxisName: 'y0' },
        { y_channel: 'B', yAxisName: 'y1' },
      ],
      xAxis: { ...AXIS, autoRange: true, ticks: 5 },
      yAxes: [
        { ...AXIS, name: 'y0', autoRange: true },
        { ...AXIS, name: 'y1', autoRange: true },
      ],
    };
    const o = opt(props, { 0: { y: [0, 1] }, 1: { y: [100, 300] } });
    expect(o.yAxis[0]).toMatchObject({ min: 0, max: 1 });
    expect(o.yAxis[1]).toMatchObject({ min: 100, max: 300 });
  });

  it('labels every major tick of a stated or empty range, none thinned out', () => {
    const stated = opt(qwtProps({ autoRange: false, minRange: 0, maxRange: 1 })).yAxis[0]!;
    expect((stated.axisLabel as Obj).customValues).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    const empty = opt({ ...qwtProps(), curves: [] }).yAxis[0]!;
    expect(empty).toMatchObject({ min: 0, max: 1000 });
    expect((empty.axisLabel as Obj).customValues).toEqual([0, 200, 400, 600, 800, 1000]);
  });

  it('divides as QwtLinearScaleEngine::divideScale with 8 major steps', () => {
    expect(qwtTicks(0, 1000)).toEqual([0, 200, 400, 600, 800, 1000]);
    expect(qwtTicks(-30, 30)).toEqual([-30, -20, -10, 0, 10, 20, 30]);
    // An autoscale hands its own step on: 1..17 aligns to 0..18 in steps of 2.
    expect(qwtTicks(0, 18, 2)).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18]);
    expect(yOf(qwtProps(), [0, 1], [1, 17]).axisLabel.customValues).toEqual([
      0, 2, 4, 6, 8, 10, 12, 14, 16, 18,
    ]);
  });

  it('prints axis labels without group separators, as caQtDM sets its locale', async () => {
    const y = yOf(qwtProps(), [0, 1], [-100000, 100000]);
    expect(y.axisLabel.formatter!(100000)).toBe('100000');
    expect(y.axisLabel.formatter!(-50000)).toBe('-50000');
    const { texts } = await drawn(buildXYOption({ ...qwtProps(), curves: [] }, {}));
    expect(texts).toContain('1000');
    expect(texts.some((t) => t.includes(','))).toBe(false);
  });

  it('leaves a log Y axis to ECharts', () => {
    const y = yOf(qwtProps({ logMode: true }), [0, 1], [1, 100]);
    expect(y.type).toBe('log');
    expect(y.axisTick ?? {}).not.toHaveProperty('customValues');
  });
});

describe('xy-plot Y axis title', () => {
  const props = {
    curves: [{ y_channel: 'Y', yAxisName: 'y0' }],
    xAxis: { ...AXIS, ticks: 5 },
    yAxes: [{ ...AXIS, name: 'y0', label: 'value' }],
  };

  it('stands rotated along the left axis, beside its labels, not above it', () => {
    const y = opt(props).yAxis[0]!;
    expect(y).toMatchObject({
      name: 'value',
      nameLocation: 'middle',
      nameRotate: 90,
      nameMoveOverlap: true,
    });
    expect(leftTitleRoom(props)).toBeGreaterThan(0);
    const untitled = opt({ ...props, yAxes: [{ ...AXIS, name: 'y0' }] });
    expect(opt(props).grid.left).toBe((untitled.grid.left as number) + leftTitleRoom(props));
  });

  it('is drawn left of the plot area and inside the box', async () => {
    const { rect, svg } = await drawn(buildXYOption(props, { 0: { y: [1, 2] } } as never));
    const m = svg.match(/<text[^>]*transform="([^"]*)"[^>]*>value<\/text>/);
    expect(m).not.toBeNull();
    const [tx] = [...m![1]!.matchAll(/-?[\d.]+/g)].slice(-2).map((n) => Number(n[0]));
    expect(tx).toBeGreaterThan(0);
    expect(tx).toBeLessThan(rect.x);
  });

  it('a second, right axis turns its title the other way, in room on the right', () => {
    const two = {
      ...props,
      yAxes: [...props.yAxes, { ...AXIS, name: 'y1', label: 'other' }],
    };
    const o = opt(two);
    expect(o.yAxis[1]).toMatchObject({ nameLocation: 'middle', nameRotate: -90 });
    expect(o.grid.right).toBeGreaterThan(opt(props).grid.right as number);
  });
});

describe('caCartesianPlot title and legend', () => {
  const props = {
    title: 'Plot',
    showLegend: true,
    curves: [
      { y_channel: 'A', lineWidth: 3, yAxisName: 'y0' },
      { y_channel: 'B', traceType: 'none', symbol: 'diamond', yAxisName: 'y0' },
    ],
    xAxis: { ...AXIS, ticks: 5 },
    yAxes: [{ ...AXIS, name: 'y0' }],
  };
  type Legend = { data: { name: string; icon: string }[]; itemWidth: number; itemHeight: number };

  it('draws the title in a plain font, not bold', () => {
    const o = buildXYOption(props, {}) as unknown as { title: { textStyle: Obj } };
    expect(o.title.textStyle.fontWeight).toBe('normal');
  });

  it("draws Qwt's 8x8 legend icon: a line in the curve's pen, no symbol", () => {
    const legend = opt(props).legend as unknown as Legend;
    expect(legend).toMatchObject({ itemWidth: 8, itemHeight: 8 });
    expect(legend.data).toEqual([
      { name: 'A', icon: 'path://M0,0L8,0L8,3L0,3Z' },
      { name: 'B', icon: 'path://M0,0L8,0L8,1L0,1Z' },
    ]);
  });

  it('a PyDM plot keeps its bold title and ECharts legend icons', () => {
    const pydm = { ...props, xAxis: AXIS };
    const o = buildXYOption(pydm, {}) as unknown as { title: { textStyle: Obj }; legend: Obj };
    expect(o.title.textStyle).not.toHaveProperty('fontWeight');
    expect(o.legend.data).toEqual(['A', 'B']);
  });
});

describe('XYPlot box and the disconnected cue', () => {
  afterEach(() => cleanup());

  it('paints its box on its own element, under the cue the renderer draws, not in the chart', () => {
    const props = {
      curves: [{ y_channel: 'GONE' }],
      backgroundColor: '#000000',
      surroundColor: '#ffffff',
    };
    const { container } = render(
      createElement(XYPlot, {
        layout: { x: 0, y: 0, width: 200, height: 100 },
        props,
        isEditing: false,
      } as never)
    );
    const box = container.firstElementChild as HTMLElement;
    expect(box.style.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(captured.at(-1)!.backgroundColor).toBe('transparent');
  });
});

describe('caCartesianPlot Y labels that fit the axis', () => {
  // tests w-789/w-790 (358x130) and MAIN w-525 (224x56), as converted.
  const plot = (y: Obj = {}, extra: Obj = {}) => ({
    title: 'Test Curve float',
    curves: [{ y_channel: 'F', traceType: 'fill', yAxisName: 'y0' }],
    xAxis: { ...AXIS, label: '[kv]', minRange: 0, maxRange: 10, ticks: 5 },
    yAxes: [{ ...AXIS, name: 'y0', label: 'uA', autoRange: true, ...y }],
    ...extra,
  });
  type Y = Obj & { axisLabel: { customValues: number[] }; axisTick: { customValues: number[] } };
  const yAt = (props: Obj, live: Obj, box: { width: number; height: number }) =>
    (buildXYOption(props, live as never, {}, 0, {}, box) as unknown as Opt).yAxis[0] as Y;

  it('thins the labels of a short axis evenly, both ends kept; ticks and grid stay at every major tick', () => {
    // Empty: Qwt's 0..1000 in steps of 200, 11 px apart on a 54 px axis.
    const y = yAt(plot(), {}, { width: 358, height: 130 });
    expect(y.axisTick.customValues).toEqual([0, 200, 400, 600, 800, 1000]);
    expect(y.axisLabel.customValues).toEqual([0, 1000]);
  });

  it('labels every other major tick where that is what fits', () => {
    // 0.45..1.55 aligns to 0.4..1.6 in steps of 0.2: 9 px apart.
    const y = yAt(plot(), { 0: { y: [0.45, 1, 1.55] } }, { width: 365, height: 130 });
    expect(y.axisTick.customValues).toEqual([0.4, 0.6, 0.8, 1, 1.2, 1.4, 1.6]);
    expect(y.axisLabel.customValues).toEqual([0.4, 0.8, 1.2, 1.6]);
  });

  it('a plot a few pixels tall keeps its two end labels apart', () => {
    const small = plot({ label: '' }, { title: undefined, xAxis: { ...AXIS, ticks: 5 } });
    expect(yAt(small, {}, { width: 224, height: 56 }).axisLabel.customValues).toEqual([0, 1000]);
  });

  it('a plot tall enough labels every major tick', () => {
    const y = yAt(plot(), {}, { width: 358, height: 400 });
    expect(y.axisLabel.customValues).toEqual([0, 200, 400, 600, 800, 1000]);
  });

  it('draws only the labels it keeps, none hidden or stacked by ECharts', async () => {
    const o = buildXYOption(
      plot(),
      { 0: { y: [0.45, 1, 1.55] } } as never,
      {},
      0,
      {},
      {
        width: 365,
        height: 130,
      }
    );
    const { svg } = await drawn(o, '', 365, 130);
    const ys = [
      ...svg.matchAll(/<text[^>]*transform="translate\(([\d.]+) ([\d.]+)\)"[^>]*>([^<]*)<\/text>/g),
    ]
      .filter((m) => ['0.4', '0.6', '0.8', '1', '1.2', '1.4', '1.6'].includes(m[3]!))
      .map((m) => [m[3], Number(m[2])] as const);
    expect(ys.map(([t]) => t).sort()).toEqual(['0.4', '0.8', '1.2', '1.6']);
    const at = ys.map(([, y]) => y).sort((a, b) => a - b);
    for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThanOrEqual(14);
  });
});

describe('caCartesianPlot scales stay on the canvas edges', () => {
  const props = {
    curves: [{ y_channel: 'Y', x_channel: 'X', yAxisName: 'y0' }],
    xAxis: { ...AXIS, minRange: -0.6, maxRange: 0.6, ticks: 5 },
    yAxes: [{ ...AXIS, name: 'y0', minRange: -1, maxRange: 1 }],
  };

  it('draws the X scale along the bottom and the Y scale along the left, wherever 0 is', () => {
    // Qwt keeps each scale in its own widget outside the canvas; QwtPlotGrid then
    // draws a line at 0 as at every major tick (qwt_plot_grid.cpp:316-323).
    const o = opt(props);
    expect((o.xAxis.axisLine as Obj).onZero).toBe(false);
    expect((o.yAxis[0]!.axisLine as Obj).onZero).toBe(false);
  });
});

describe('caCartesianPlot legend lays out every item (QwtLegend, cacartesianplot.cpp:198-211)', () => {
  const props = {
    title: 'Test Curve',
    showLegend: true,
    curves: [
      { name: 'ACM:TEST:DOUBLE_WAVEX / ACM:TEST:DOUBLE_WAVE', y_channel: 'A', yAxisName: 'y0' },
      { name: 'caCartesianPlot:curve2X / ACM:TEST:DOUBLE_WAVE', y_channel: 'B', yAxisName: 'y0' },
    ],
    xAxis: { ...AXIS, ticks: 5 },
    yAxes: [{ ...AXIS, name: 'y0' }],
  };
  const box = { width: 511, height: 315 };

  it('wraps the names onto rows of their own instead of paging them', async () => {
    const o = buildXYOption(props, {}, {}, 0, {}, box) as unknown as Opt & { legend: Obj };
    expect(o.legend.type).not.toBe('scroll');
    const { texts, rect } = await drawn(o, '', box.width, box.height);
    expect(texts).toContain(props.curves[0]!.name);
    expect(texts).toContain(props.curves[1]!.name);
    expect(texts.some((t) => /^\d+\/\d+$/.test(t))).toBe(false);
    // The grid keeps room for two rows: the plot ends above them.
    const one = buildXYOption(
      {
        ...props,
        curves: [
          { name: 'A', y_channel: 'A' },
          { name: 'B', y_channel: 'B' },
        ],
      },
      {},
      {},
      0,
      {},
      box
    ) as unknown as Opt;
    expect(o.grid.bottom as number).toBeGreaterThan(one.grid.bottom as number);
    expect(rect.y + rect.height).toBeLessThan(box.height - 40);
  });
});

describe('caCartesianPlot count arriving after the array (CameraExpert w-177)', () => {
  afterEach(() => {
    cleanup();
    pvs.clear();
    captured.length = 0;
  });

  it('a count update caps the array already drawn, as the next update of it would', () => {
    const cc: AcqConfig = { triggered: false, plotMode: 'stopAtCount', kinds: ['yOnly'] };
    const arr = data([5, 6, 7, 8]);
    expect(pts(run(cc, [{ kind: 'connect' }, arr, { kind: 'count', value: 2 }]))).toEqual([
      [0, 5],
      [1, 6],
    ]);
  });

  it('a triggered plot takes the new count at its next trigger, not at once', () => {
    const tc: AcqConfig = { triggered: true, kinds: ['yOnly'] };
    const s = run(tc, [data([5, 6, 7, 8]), { kind: 'trigger' }, { kind: 'count', value: 2 }]);
    expect(pts(s)).toHaveLength(4);
    expect(pts(run(tc, [{ kind: 'trigger' }], s))).toHaveLength(2);
  });

  it('a Y-only array and its count channel there at once draw count points', () => {
    pvs.set('N', { connected: true, value: 2, timestamp: 1 });
    pvs.set('Y', { connected: true, value: [5, 6, 7, 8], timestamp: 1 });
    render(
      createElement(XYPlot, {
        layout: { x: 0, y: 0, width: 200, height: 100 },
        props: { curves: [{ y_channel: 'Y' }], countChannel: 'N', plotMode: 'stopAtCount' },
        isEditing: false,
      } as never)
    );
    expect((captured.at(-1)!.series as Obj[])[0]!.data).toEqual([
      [0, 5],
      [1, 6],
    ]);
  });
});
