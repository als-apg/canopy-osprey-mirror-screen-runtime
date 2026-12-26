// A converted caStripPlot (the strip that states its time-axis form): its text,
// legend, Y scale and the limits it takes from its channel, as caQtDM draws them.
import * as echarts from 'echarts';
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

type PV = { connected: boolean; value: unknown; lowerLimit?: number; upperLimit?: number };
const pvs: Record<string, PV> = {};
vi.mock('@slaclab/canopy-react', () => ({
  usePV: (name: string | undefined) =>
    (name !== undefined && pvs[name]) || { connected: false, value: undefined },
}));

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const captured: Obj[] = [];
vi.mock('echarts-for-react', () => ({
  default: (p: { option: Obj }) => {
    captured.push(p.option);
    return null;
  },
}));

const { StripChart, buildStripOption, legendLimit } = await import('./StripChart.js');
const Chart = StripChart as React.FC<WidgetRendererProps>;

const now = 100_000;
/** A caStripPlot as the converter writes it: a clock axis, one fixed Y axis. */
const strip = (over: Obj = {}, axis: Obj = {}) => ({
  title: 'Strip',
  timeRange: 60,
  timeAxis: 'clock',
  xTicks: 6,
  showLegend: true,
  foregroundColor: '#000000',
  traces: [
    { pv: 'FX:SY', name: 'FX:SY', axis: 0, color: '#ff0000' },
    { pv: 'FX:B', name: 'FX:B', axis: 0, color: '#00ff00' },
  ],
  yAxes: [
    {
      title: 'calcVarY',
      autoscale: false,
      minimum: 0,
      maximum: 100,
      minSource: 'channel',
      maxSource: 'channel',
      ...axis,
    },
  ],
  ...over,
});
const option = (props: Obj, limits: Obj = {}) =>
  buildStripOption(props, {}, now, undefined, 300, limits) as Obj;

describe('caStripPlot text', () => {
  it('draws axis labels and legend in Arial 9, the Y title in Arial 10', () => {
    const o = option(strip());
    expect(o.xAxis.axisLabel.fontSize).toBe(12);
    expect(o.yAxis[0].axisLabel.fontSize).toBe(12);
    expect(o.legend.textStyle.fontSize).toBe(12);
    expect(o.yAxis[0].nameTextStyle.fontSize).toBe(13);
  });

  it('draws the title plain, not bold', () => {
    expect(option(strip()).title.textStyle.fontWeight).toBe('normal');
  });

  it('prints Y labels without group separators', () => {
    expect(option(strip()).yAxis[0].axisLabel.formatter(100000)).toBe('100000');
  });

  it('a strip that states no time-axis form keeps today’s text', () => {
    const plain = { ...strip(), timeAxis: undefined, xTicks: undefined };
    const o = option(plain);
    expect(o.yAxis[0].axisLabel.fontSize).toBe(9);
    expect(o.legend).toEqual({ bottom: 0, textStyle: { fontSize: 9, color: '#000000' } });
    expect(o.title.textStyle).not.toHaveProperty('fontWeight');
  });
});

describe('strip chart Y axis title', () => {
  it('stands rotated along the axis, beside the labels, not above the plot', () => {
    expect(option(strip()).yAxis[0]).toMatchObject({
      name: 'calcVarY',
      nameLocation: 'middle',
      nameRotate: 90,
      nameMoveOverlap: true,
    });
  });

  it('a right axis turns its title the other way; an untitled axis states no placement', () => {
    const o = option(strip({}, {}));
    const two = option({
      ...strip(),
      yAxes: [{ autoscale: true }, { title: 'right', autoscale: true }],
    });
    expect(two.yAxis[0]).not.toHaveProperty('nameLocation');
    expect(two.yAxis[1]).toMatchObject({ nameLocation: 'middle', nameRotate: -90 });
    expect(o.yAxis[0].nameRotate).toBe(90);
  });
});

describe('caStripPlot legend on a fixed scale', () => {
  it("names each curve with the limits in use and Qwt's 8x8 square icon", () => {
    const o = option(strip(), { 'FX:SY': { lower: 0, upper: 10 } });
    expect(o.legend).toMatchObject({ icon: 'rect', itemWidth: 8, itemHeight: 8 });
    expect(o.legend.formatter('FX:SY')).toBe('FX:SY [0,10]');
    // B has reported no limits: its stated ones.
    expect(o.legend.formatter('FX:B')).toBe('FX:B [0,100]');
  });

  it('an autoscaled axis names the curves alone', () => {
    const o = option(strip({}, { autoscale: true }));
    expect(o.legend.formatter('FX:SY')).toBe('FX:SY');
  });

  it("prints a limit as caQtDM's %.1f with the trailing zeros dropped", () => {
    expect(legendLimit(10)).toBe('10');
    expect(legendLimit(0)).toBe('0');
    expect(legendLimit(0.5)).toBe('0.5');
    expect(legendLimit(1234.56)).toBe('1234.6');
    expect(legendLimit(-2)).toBe('-2');
  });

  it('draws the fixed Y scale line and ticks in the colour of the curve that owns it', () => {
    // castripplot.cpp:682-686 recolours only QPalette::WindowText, which Qwt
    // draws the backbone and ticks with (qwt_abstract_scale_draw.cpp:202, 231).
    const y = option(strip()).yAxis[0];
    expect(y.axisLine.lineStyle.color).toBe('#ff0000');
    // A stated axis colour wins; an autoscaled axis keeps the foreground.
    expect(option(strip({}, { color: '#0000ff' })).yAxis[0].axisLine.lineStyle.color).toBe(
      '#0000ff'
    );
    expect(option(strip({}, { autoscale: true })).yAxis[0].axisLine.lineStyle.color).toBe(
      '#000000'
    );
  });

  it('keeps the fixed Y scale labels and title in the scale colour', () => {
    // Labels and title are drawn with QPalette::Text (qwt_abstract_scale_draw.cpp:182,
    // qwt_scale_widget.cpp:695), which setScaleColor sets (castripplot.cpp:1466-1478)
    // and the owner recolouring leaves alone.
    const y = option(strip()).yAxis[0];
    expect(y.axisLabel.color).toBe('#000000');
    expect(y.nameTextStyle.color).toBe('#000000');
    const stated = option(strip({}, { color: '#0000ff' })).yAxis[0];
    expect(stated.axisLabel.color).toBe('#0000ff');
    expect(stated.nameTextStyle.color).toBe('#0000ff');
  });
});

describe('caStripPlot scales stay on the canvas edges', () => {
  it('draws the time axis at the bottom and the Y axis at the left, wherever 0 is', () => {
    // Qwt keeps each scale in its own widget outside the canvas
    // (castripplot.cpp:1357, 1364): no axis line moves onto a 0 inside the plot.
    const o = option(strip({ timeAxis: 'elapsed' }, { minimum: -1, maximum: 1 }));
    expect(o.xAxis.axisLine.onZero).toBe(false);
    expect(o.yAxis[0].axisLine.onZero).toBe(false);
  });
});

describe('caStripPlot curves without antialiasing', () => {
  afterEach(() => cleanup());
  const box = (props: Obj) =>
    render(
      <Chart
        {...({
          id: 'w-1',
          layout: { x: 0, y: 0, width: 400, height: 200 },
          props,
          isSelected: false,
        } as WidgetRendererProps)}
      />
    ).container.firstChild as HTMLElement;

  const lines = (props: Obj) =>
    (option(props).series as Obj[]).filter((s) => s.type === 'line').map((s) => s.lineStyle as Obj);
  const fillStrip = () =>
    strip({
      traces: [
        { pv: 'FX:SY', name: 'FX:SY', axis: 0, color: '#ff0000' },
        { pv: 'FX:B', name: 'FX:B', axis: 0, color: '#00ff00', traceType: 'fill' },
      ],
    });

  it("draws a plain curve with Qt's default pen: square caps, bevel joins", () => {
    // castripplot.cpp:1486 gives a plain curve QPen(c, 0), whose cap and join are
    // Qt's defaults, Qt::SquareCap and Qt::BevelJoin.
    expect(lines(fillStrip())[0]).toMatchObject({ cap: 'square', join: 'bevel' });
  });

  it('draws a 1 px plain trace on one pixel row, not blended over two', () => {
    // A plain caStripPlot curve is drawn without antialiasing: castripplot.cpp
    // turns it on only for fill and error curves (:1492, :1503), and QwtPlotCurve
    // takes it from RenderAntialiased, off by default (qwt_plot_curve.cpp:1107).
    // The plain curves' paths are the square-capped ones.
    const el = box(strip());
    expect(el.querySelector('style')?.textContent).toBe(
      '[data-castrip] path[stroke-linecap="square"]{shape-rendering:crispEdges}'
    );
    expect(el.hasAttribute('data-castrip')).toBe(true);
  });

  it('keeps a fill curve antialiased, its edge and its area (castripplot.cpp:1490-1492)', async () => {
    expect(lines(fillStrip())[1]!.cap).toBeUndefined();
    const el = box(fillStrip());
    expect(el.style.shapeRendering).toBe('');
    // Drawn: the crisp rule's selector matches the plain (red) curve's path
    // only, never the fill (green) curve's edge or area.
    const rule = /path\[([\w-]+)="([^"]+)"\]/.exec(el.querySelector('style')?.textContent ?? '');
    expect(rule).not.toBeNull();
    const marker = `${rule![1]}="${rule![2]}"`;
    const t = now - 1000;
    const o = buildStripOption(
      fillStrip(),
      {
        'FX:SY': [
          [t - 4000, 3],
          [t, 4],
        ],
        'FX:B': [
          [t - 4000, 5],
          [t, 6],
        ],
      } as never,
      now,
      undefined,
      300,
      {}
    );
    const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 400, height: 200 });
    chart.setOption(o as never);
    const paths = [...chart.renderToSVGString().matchAll(/<path [^>]*>/g)].map((m) => m[0]);
    chart.dispose();
    const crisp = paths.filter((p) => p.includes(marker));
    expect(crisp.length).toBeGreaterThan(0);
    for (const p of crisp) expect(p).toContain('stroke="#ff0000"');
    expect(paths.some((p) => p.includes('#00ff00'))).toBe(true);
  });

  it('a strip that states no time-axis form keeps antialiased lines', () => {
    const plain = { ...strip(), timeAxis: undefined, xTicks: undefined };
    expect(box(plain).querySelector('style')).toBeNull();
    expect(lines(plain)[0]!.cap).toBeUndefined();
  });
});

describe('caStripPlot grid above its curves and fills', () => {
  // Qwt paints a plot's items by ascending z (qwt_plot_dict.cpp:54, qwt_plot.cpp:764-768).
  // A grid has z 10 (qwt_plot_grid.cpp:54); caStripPlot sets curve i and fill i to z i,
  // i < MAXCURVES = 7, so every trace and fill lies under the grid
  // (castripplot.cpp:140-142, 783-788). Its error curves (z i + 10, the first one
  // tied with the grid and attached after it, so drawn above) are not converted.
  const both = () =>
    strip({
      showGrid: true,
      gridColor: '#808080',
      traces: [
        { pv: 'FX:SY', name: 'FX:SY', axis: 0, color: '#ff0000' },
        { pv: 'FX:B', name: 'FX:B', axis: 0, color: '#00ff00', traceType: 'fill' },
      ],
    });
  const zOf = (o: Obj) => {
    const axes = [o.xAxis, ...(o.yAxis as Obj[])].map((a: Obj) => a.z ?? 0);
    const lines = (o.series as Obj[]).filter((s) => s.type === 'line').map((s) => s.z ?? 3);
    return { axes, lines };
  };

  it('puts every grid line above every curve and fill', () => {
    const { axes, lines } = zOf(option(both()));
    expect(lines.length).toBe(2);
    for (const a of axes) expect(a).toBeGreaterThan(Math.max(...lines));
  });

  it('paints the grid dashes after the trace and the fill', async () => {
    const t = now - 1000;
    const o = buildStripOption(
      both(),
      {
        'FX:SY': [
          [t - 30_000, 20],
          [t, 80],
        ],
        'FX:B': [
          [t - 30_000, 50],
          [t, 50],
        ],
      } as never,
      now,
      undefined,
      300,
      {}
    );
    const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 400, height: 200 });
    chart.setOption(o as never);
    const paths = [...chart.renderToSVGString().matchAll(/<path [^>]*>/g)].map((m) => m[0]);
    chart.dispose();
    // The series' paths: the trace's 2 px pen, the fill's area and edge (the Y
    // scale's ticks share the trace's colour, the legend icons both colours).
    const grid = paths.findIndex((p) => p.includes('stroke="#808080"'));
    const series = paths.flatMap((p, i) =>
      (p.includes('stroke="#ff0000" stroke-width="2"') || p.includes('#00ff00')) &&
      !p.includes('ecmeta_ssr_type="legend"')
        ? [i]
        : []
    );
    expect(grid).toBeGreaterThan(-1);
    expect(series.length).toBe(3);
    expect(grid).toBeGreaterThan(Math.max(...series));
  });

  it('a strip that states no time-axis form keeps its curves above the grid', () => {
    const { axes, lines } = zOf(option({ ...both(), timeAxis: undefined, xTicks: undefined }));
    for (const a of axes) expect(a).toBeLessThan(Math.min(...lines));
  });
});

describe('caStripPlot limits from the channel', () => {
  const chart = (props: Obj) => (
    <Chart
      {...({
        id: 'w-1',
        layout: { x: 0, y: 0, width: 400, height: 200 },
        props,
        isSelected: false,
      } as WidgetRendererProps)}
    />
  );
  const yAxis = () => captured[captured.length - 1]!.yAxis[0] as Obj;

  beforeEach(() => {
    vi.useFakeTimers();
    captured.length = 0;
    for (const k of Object.keys(pvs)) delete pvs[k];
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('a channel that never connects leaves the stated range, whatever limits it carries', () => {
    // Equal limits on a connected channel would give 0..10.
    pvs['FX:SY'] = { connected: false, value: undefined, lowerLimit: 0, upperLimit: 0 };
    render(chart(strip()));
    expect(yAxis()).toMatchObject({ min: 0, max: 100 });
  });

  it('takes the limits at a connect and keeps them after a loss', () => {
    pvs['FX:SY'] = { connected: true, value: 1, lowerLimit: -5, upperLimit: 5 };
    const r = render(chart(strip()));
    expect(yAxis()).toMatchObject({ min: -5, max: 5 });
    pvs['FX:SY'] = { connected: false, value: undefined, lowerLimit: 0, upperLimit: 0 };
    act(() => r.rerender(chart(strip())));
    expect(yAxis()).toMatchObject({ min: -5, max: 5 });
  });
});
