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
import { useRenderProfile } from '../renderMode.js';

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

/** A recorded sample: time in ms and the value, or null for a gap (no value). */
export type Sample = [number, number | null];

/** How often the chart redraws, so the time axis moves while values hold still. */
const REDRAW_MS = 1000;

/** The time span shown when `timeRange` is not a positive number of seconds. */
const DEFAULT_RANGE_S = 60;

function asList<T>(value: unknown): T[] {
  return Array.isArray(value)
    ? value.filter((v): v is T => typeof v === 'object' && v !== null)
    : [];
}

/**
 * `samples` with `sample` appended, keeping only what the window from
 * `now - rangeMs` still needs: the samples inside it and the last one before
 * it (the value held at the window's start). A repeat of the last value is
 * not appended.
 */
export function recordSample(
  samples: readonly Sample[],
  sample: Sample,
  now: number,
  rangeMs: number
): Sample[] {
  const last = samples[samples.length - 1];
  const out = last !== undefined && last[1] === sample[1] ? [...samples] : [...samples, sample];
  const start = now - rangeMs;
  let firstInside = out.findIndex(([t]) => t >= start);
  if (firstInside === -1) firstInside = out.length;
  return out.slice(Math.max(0, firstInside - 1));
}

/** The ECharts option of a strip chart over `samples` (per trace index) at time `now`. */
export function buildStripOption(
  props: Record<string, unknown>,
  samples: Readonly<Record<number, readonly Sample[]>>,
  now: number,
  fontFamily?: string,
  phoebus = false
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
  // A converted Phoebus strip chart (`phoebus`) shows each value axis on its configured
  // range until a trace on it has a value, its axis names beside the axes and its
  // legend from the left.
  const axisHasSamples = (axis: number): boolean =>
    traces.some(
      (t, i) => Math.trunc(t.axis ?? 0) === axis && (samples[i] ?? []).some(([, v]) => v !== null)
    );

  const series = traces.flatMap((trace, i) => {
    if (trace.visible === false) return [];
    const recorded = samples[i] ?? [];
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
    grid: { left: 48, right: 16, top: title ? 32 : 16, bottom: props.showLegend ? 44 : 28 },
    tooltip: { trigger: 'axis' as const },
    xAxis: {
      type: 'time' as const,
      min: now - rangeS * 1000,
      max: now,
      ...themedAxisParts(),
      axisLabel: { fontSize: 9, color: text },
      splitLine: { show: grid, lineStyle: { color: PLOT_COLORS.splitLine } },
    },
    yAxis: yAxes.map((a, i) => ({
      type: a.logScale ? ('log' as const) : ('value' as const),
      name: a.title ?? '',
      show: a.visible !== false,
      position: i % 2 === 0 ? 'left' : 'right',
      scale: true,
      ...(a.autoscale === false || a.autoscale === undefined || (phoebus && !axisHasSamples(i))
        ? {
            ...(typeof a.minimum === 'number' ? { min: a.minimum } : {}),
            ...(typeof a.maximum === 'number' ? { max: a.maximum } : {}),
          }
        : {}),
      ...themedAxisParts(),
      ...(phoebus ? { nameLocation: 'middle' as const } : {}),
      axisLabel: { fontSize: 9, color: a.color ?? text },
      nameTextStyle: { color: a.color ?? text },
      splitLine: { show: grid || a.grid === true, lineStyle: { color: PLOT_COLORS.splitLine } },
    })),
    legend: props.showLegend
      ? { ...(phoebus ? { left: 0 } : {}), bottom: 0, textStyle: { fontSize: 9, color: text } }
      : undefined,
    series,
  };
}

/**
 * Records one trace's channel: a sample at each new value or timestamp, a gap
 * when the channel loses its value. Renders nothing; a component per trace
 * keeps the hook count constant.
 */
function TraceRecorder({
  index,
  pv,
  onSample,
}: {
  index: number;
  pv: string | undefined;
  onSample: (index: number, value: number | null) => void;
}): null {
  const data = usePV(pv);
  const value =
    data.connected && typeof data.value === 'number' && Number.isFinite(data.value)
      ? data.value
      : null;
  useEffect(() => {
    if (pv) onSample(index, value);
  }, [index, pv, value, data.timestamp, onSample]);
  return null;
}

/** StripChart — each trace's channel over the last `timeRange` seconds. */
export function StripChart({ layout, props }: WidgetRendererProps) {
  const traces = useMemo(() => asList<StripTrace>(props.traces), [props.traces]);
  const rangeMs =
    (typeof props.timeRange === 'number' && props.timeRange > 0
      ? props.timeRange
      : DEFAULT_RANGE_S) * 1000;
  // Samples land in a ref as they arrive; the chart draws a copy taken on each
  // redraw tick, so a fast channel does not redraw it at every value.
  const samples = useRef<Record<number, Sample[]>>({});
  const [view, setView] = useState<{ now: number; samples: Record<number, Sample[]> }>(() => ({
    now: Date.now(),
    samples: {},
  }));

  useEffect(() => {
    const timer = setInterval(
      () => setView({ now: Date.now(), samples: { ...samples.current } }),
      REDRAW_MS
    );
    return () => clearInterval(timer);
  }, []);

  const onSample = useCallback(
    (index: number, value: number | null) => {
      const t = Date.now();
      samples.current[index] = recordSample(samples.current[index] ?? [], [t, value], t, rangeMs);
    },
    [rangeMs]
  );

  const wrapperRef = useRef<HTMLDivElement>(null);
  const { fontFamily, ready } = useChartFont(wrapperRef);
  const { phoebusLook } = useRenderProfile();
  const option = buildStripOption(
    props,
    view.samples,
    view.now,
    ready ? fontFamily : undefined,
    phoebusLook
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
      {traces.map((t, i) => (
        <TraceRecorder key={i} index={i} pv={t.pv} onSample={onSample} />
      ))}
      <ReactECharts
        option={option}
        style={{ width: '100%', height: '100%' }}
        opts={{ renderer: 'svg' }}
        notMerge
      />
    </div>
  );
}
