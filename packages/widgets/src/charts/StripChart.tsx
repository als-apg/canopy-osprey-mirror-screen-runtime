// ECharts strip chart: each trace's channel recorded over time from when the
// screen opens, drawn against a time axis that ends now and spans `timeRange`.

import type { ComponentType, CSSProperties } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
// echarts-for-react is CJS; under NodeNext + verbatimModuleSyntax its default
// import isn't typed as a callable component, so resolve it at runtime below.
import * as EChartsReactModule from 'echarts-for-react';
import { usePV } from '@slaclab/canopy-react';
import { useChartFont } from '@slaclab/canopy-shell';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { PLOT_COLORS, emphasisFor, themedAxisParts } from './plotTheme.js';
import { SampleRing, decimate, type Sample } from './sampleRing.js';

interface EChartsProps {
  option: unknown;
  style?: CSSProperties;
  opts?: { renderer?: 'svg' | 'canvas' };
  notMerge?: boolean;
}
const _mod = EChartsReactModule as unknown as { default?: unknown };
const ReactECharts = (_mod.default ?? EChartsReactModule) as ComponentType<EChartsProps>;

/** One trace: its channel, name, axis and look. */
export interface StripTrace {
  pv?: string;
  name?: string;
  color?: string;
  lineWidth?: number;
  /** Index into `yAxes`. */
  axis?: number;
  /** `line`, `step` (hold each value until the next), `none` (points only). */
  traceType?: string;
  visible?: boolean;
}

/** One value axis. */
export interface StripAxis {
  title?: string;
  autoscale?: boolean;
  minimum?: number;
  maximum?: number;
  logScale?: boolean;
  grid?: boolean;
  visible?: boolean;
  color?: string;
}

/** How often the chart redraws, so the time axis moves while values hold still. */
const REDRAW_MS = 1000;

/** The time span shown when `timeRange` is not a positive number of seconds. */
const DEFAULT_RANGE_S = 60;

/** The plot area's margins in px, left and right of the time axis. */
const PLOT_LEFT = 48;
const PLOT_RIGHT = 16;

function asList<T>(value: unknown): T[] {
  return Array.isArray(value)
    ? value.filter((v): v is T => typeof v === 'object' && v !== null)
    : [];
}

/**
 * The recording each trace draws, by position: its channel and how many traces
 * before it show the same channel. A trace keeps its history when the list is
 * reordered; a trace without a channel records nothing.
 */
export function traceKeys(traces: readonly StripTrace[]): (string | undefined)[] {
  const seen = new Map<string, number>();
  return traces.map((trace) => {
    if (!trace.pv) return undefined;
    const n = seen.get(trace.pv) ?? 0;
    seen.set(trace.pv, n + 1);
    return `${trace.pv}\u0000${n}`;
  });
}

/**
 * The ECharts option of a strip chart over `samples` (per recording, keyed as
 * `traceKeys` names them) at time `now`.
 */
/** The room one time label takes along the axis, its gap included (px). */
const TIME_LABEL_PX = 64;
/** Steps between time labels, in seconds: whole seconds, minutes and hours. */
const TIME_STEPS_S = [
  1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200, 10800, 21600, 43200,
  86400,
];

/**
 * The step between time labels (ms) for `rangeMs` across `plotWidth` px: the
 * shortest whole step that leaves each label its room.
 */
function timeStep(rangeMs: number, plotWidth: number): number {
  const labels = Math.max(2, Math.floor(plotWidth / TIME_LABEL_PX));
  const least = rangeMs / labels / 1000;
  const step = TIME_STEPS_S.find((s) => s >= least) ?? Math.ceil(least / 86400) * 86400;
  return step * 1000;
}

export function buildStripOption(
  props: Record<string, unknown>,
  samples: Readonly<Record<string, readonly Sample[]>>,
  now: number,
  fontFamily?: string,
  plotWidth?: number
): Record<string, unknown> {
  const traces = asList<StripTrace>(props.traces);
  const axes = asList<StripAxis>(props.yAxes);
  const yAxes = axes.length > 0 ? axes : [{}];
  const rangeS =
    typeof props.timeRange === 'number' && props.timeRange > 0 ? props.timeRange : DEFAULT_RANGE_S;
  const grid = props.showGrid === true;
  const title = typeof props.title === 'string' ? props.title : '';
  const fg = typeof props.foregroundColor === 'string' ? props.foregroundColor : undefined;
  const text = fg ?? PLOT_COLORS.text;

  const step =
    plotWidth !== undefined && plotWidth > 0 ? timeStep(rangeS * 1000, plotWidth) : undefined;

  const keys = traceKeys(traces);
  const series = traces.flatMap((trace, i) => {
    if (trace.visible === false) return [];
    const key = keys[i];
    const recorded = (key !== undefined && samples[key]) || [];
    const last = recorded[recorded.length - 1];
    // The last value holds until now: the line reaches the right edge.
    const data = last !== undefined && last[1] !== null ? [...recorded, [now, last[1]]] : recorded;
    const axis = Math.min(Math.max(0, Math.trunc(trace.axis ?? 0)), yAxes.length - 1);
    const points = trace.traceType === 'none';
    return [
      {
        name: trace.name || trace.pv || `Trace ${i + 1}`,
        type: 'line' as const,
        yAxisIndex: axis,
        showSymbol: points,
        symbolSize: 4,
        connectNulls: false,
        ...(trace.traceType === 'step' ? { step: 'end' as const } : {}),
        data,
        lineStyle: {
          color: trace.color,
          width: points ? 0 : (trace.lineWidth ?? 2),
        },
        itemStyle: { color: trace.color },
        ...(emphasisFor(trace.color) ? { emphasis: emphasisFor(trace.color) } : {}),
      },
    ];
  });

  return {
    backgroundColor: 'transparent',
    animation: false,
    textStyle: { fontFamily },
    title: title
      ? { text: title, left: 'center', textStyle: { fontSize: 11, color: fg ?? PLOT_COLORS.title } }
      : undefined,
    grid: {
      left: PLOT_LEFT,
      right: PLOT_RIGHT,
      top: title ? 32 : 16,
      bottom: props.showLegend ? 44 : 28,
    },
    tooltip: { trigger: 'axis' as const },
    xAxis: {
      type: 'time' as const,
      min: now - rangeS * 1000,
      max: now,
      // Labels a step apart that leaves each its room, so they never meet.
      ...(step !== undefined ? { minInterval: step, maxInterval: step } : {}),
      ...themedAxisParts(fg),
      axisLabel: { fontSize: 9, color: text, hideOverlap: true },
      splitLine: { show: grid, lineStyle: themedAxisParts(fg).splitLine.lineStyle },
    },
    yAxis: yAxes.map((a, i) => ({
      type: a.logScale ? ('log' as const) : ('value' as const),
      name: a.title ?? '',
      show: a.visible !== false,
      position: i % 2 === 0 ? 'left' : 'right',
      scale: true,
      ...(a.autoscale === false || a.autoscale === undefined
        ? {
            ...(typeof a.minimum === 'number' ? { min: a.minimum } : {}),
            ...(typeof a.maximum === 'number' ? { max: a.maximum } : {}),
          }
        : {}),
      ...themedAxisParts(a.color ?? fg),
      axisLabel: { fontSize: 9, color: a.color ?? text },
      nameTextStyle: { color: a.color ?? text },
      splitLine: {
        show: grid || a.grid === true,
        lineStyle: themedAxisParts(a.color ?? fg).splitLine.lineStyle,
      },
    })),
    legend: props.showLegend ? { bottom: 0, textStyle: { fontSize: 9, color: text } } : undefined,
    series,
  };
}

/**
 * Records one trace's channel: a sample at each new value (and, for points,
 * at each new timestamp), a gap when the channel loses its value. Renders
 * nothing; a component per trace keeps the hook count constant.
 */
function TraceRecorder({
  recording,
  pv,
  repeats,
  onSample,
}: {
  recording: string;
  pv: string;
  repeats: boolean;
  onSample: (recording: string, value: number | null, repeats: boolean) => void;
}): null {
  const data = usePV(pv);
  const value =
    data.connected && typeof data.value === 'number' && Number.isFinite(data.value)
      ? data.value
      : null;
  useEffect(() => {
    onSample(recording, value, repeats);
  }, [recording, value, data.timestamp, repeats, onSample]);
  return null;
}

/** StripChart — each trace's channel over the last `timeRange` seconds. */
export function StripChart({ layout, props }: WidgetRendererProps) {
  const traces = useMemo(() => asList<StripTrace>(props.traces), [props.traces]);
  const keys = useMemo(() => traceKeys(traces), [traces]);
  const rangeMs =
    (typeof props.timeRange === 'number' && props.timeRange > 0
      ? props.timeRange
      : DEFAULT_RANGE_S) * 1000;
  const columns = Math.max(1, Math.round(layout.width - PLOT_LEFT - PLOT_RIGHT));
  // Samples land in per-trace rings as they arrive; each redraw tick draws them
  // reduced to the plot's pixel columns, so a fast channel neither redraws the
  // chart at every value nor hands it more points than it can show.
  const rings = useRef(new Map<string, SampleRing>());
  const [view, setView] = useState<{ now: number; samples: Record<string, Sample[]> }>(() => ({
    now: Date.now(),
    samples: {},
  }));

  const recordings = keys.filter((k): k is string => k !== undefined).join('\u0001');
  useEffect(() => {
    const current = new Set(recordings === '' ? [] : recordings.split('\u0001'));
    for (const key of rings.current.keys()) if (!current.has(key)) rings.current.delete(key);
    const timer = setInterval(() => {
      const now = Date.now();
      const samples: Record<string, Sample[]> = {};
      for (const [key, ring] of rings.current) {
        samples[key] = decimate(ring, now - rangeMs, now, columns);
      }
      setView({ now, samples });
    }, REDRAW_MS);
    return () => clearInterval(timer);
  }, [recordings, rangeMs, columns]);

  const onSample = useCallback(
    (recording: string, value: number | null, repeats: boolean) => {
      let ring = rings.current.get(recording);
      if (ring === undefined) {
        ring = new SampleRing();
        rings.current.set(recording, ring);
      }
      const t = Date.now();
      ring.push(t, value, t, rangeMs, repeats);
    },
    [rangeMs]
  );

  const wrapperRef = useRef<HTMLDivElement>(null);
  const { fontFamily, ready } = useChartFont(wrapperRef);
  const option = buildStripOption(
    props,
    view.samples,
    view.now,
    ready ? fontFamily : undefined,
    columns
  );
  const bg = typeof props.backgroundColor === 'string' ? props.backgroundColor : undefined;

  return (
    <div
      ref={wrapperRef}
      style={{
        width: layout.width,
        height: layout.height,
        overflow: 'hidden',
        backgroundColor: bg,
      }}
    >
      {traces.map((t, i) => {
        const key = keys[i];
        return key === undefined || !t.pv ? null : (
          <TraceRecorder
            key={key}
            recording={key}
            pv={t.pv}
            repeats={t.traceType === 'none'}
            onSample={onSample}
          />
        );
      })}
      <ReactECharts
        option={option}
        style={{ width: '100%', height: '100%' }}
        opts={{ renderer: 'svg' }}
        notMerge
      />
    </div>
  );
}
