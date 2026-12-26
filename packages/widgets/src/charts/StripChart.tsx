// ECharts strip chart: each trace's channel recorded over time from when the
// screen opens, drawn against a time axis that ends now and spans `timeRange`.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { usePV } from '@slaclab/canopy-react';
import { useChartFont } from '@slaclab/canopy-shell';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { ReactECharts } from './ReactECharts.js';
import { finiteOrUndefined, isFiniteNumber } from './chartValues.js';
import { SampleRing, decimate, type Sample } from './sampleRing.js';
import { clipSeriesToCanvas, settleQwtCanvas } from './qwtCanvas.js';
import { timeAxisForm } from './stripTimeAxis.js';
import {
  rangeSeconds,
  PLOT_LEFT,
  PLOT_RIGHT,
  asList,
  traceKeys,
  buildStripOption,
} from './stripOption.js';
import type { StripTrace, ChannelLimits } from './stripOption.js';

// The option's parts, for the tests that read them through this file.
export { traceKeys, legendLimit, buildStripOption } from './stripOption.js';

/**
 * A caStripPlot's series are clipped to its canvas after every render, before
 * the frame is shown (the handler runs in the render's task). Its grid is moved
 * onto pixel centres after each option and on the first draw (StripChart's
 * layout effect): ECharts takes no setOption while it renders.
 */
const CLIP_TO_CANVAS = {
  rendered: (_: unknown, chart: unknown) => {
    clipSeriesToCanvas(chart);
  },
};

/** How often the chart redraws, so the time axis moves while values hold still. */
const REDRAW_MS = 1000;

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
  onLimits,
}: {
  recording: string;
  pv: string;
  repeats: boolean;
  onSample: (recording: string, value: number | null, repeats: boolean) => void;
  onLimits: (pv: string, lower: number | undefined, upper: number | undefined) => void;
}): null {
  const data = usePV(pv);
  const lower = finiteOrUndefined(data.lowerLimit);
  const upper = finiteOrUndefined(data.upperLimit);
  // caQtDM takes a channel's limits at a connect only (caqtdm_lib.cpp:6481-6495):
  // before one the axis keeps its stated range, after a loss the last limits.
  const connected = data.connected === true;
  useEffect(() => {
    if (connected && (lower !== undefined || upper !== undefined)) onLimits(pv, lower, upper);
  }, [pv, connected, lower, upper, onLimits]);
  const value = data.connected && isFiniteNumber(data.value) ? data.value : null;
  useEffect(() => {
    onSample(recording, value, repeats);
  }, [recording, value, data.timestamp, repeats, onSample]);
  return null;
}

/**
 * A caStripPlot draws its plain curves without antialiasing: castripplot.cpp
 * turns it on for fill and error curves only (:1492, :1503), and QwtPlotCurve
 * takes it from RenderAntialiased, off by default (qwt_plot_curve.cpp:1107). A
 * 1 px trace is one solid pixel row, not two half-bright ones. The plain curves'
 * paths are the square-capped ones (their pen, in buildStripOption; ECharts
 * joins every line with a bevel, so the join marks nothing).
 */
const PLAIN_CURVE_CSS = '[data-castrip] path[stroke-linecap="square"]{shape-rendering:crispEdges}';

/** StripChart — each trace's channel over the last `timeRange` seconds. */
export function StripChart({ layout, props }: WidgetRendererProps) {
  const traces = useMemo(() => asList<StripTrace>(props.traces), [props.traces]);
  const keys = useMemo(() => traceKeys(traces), [traces]);
  const rangeMs = rangeSeconds(props) * 1000;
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

  // Each channel's display limits as last reported, for axes that take an end from them.
  const [limits, setLimits] = useState<Record<string, ChannelLimits>>({});
  const onLimits = useCallback(
    (pv: string, lower: number | undefined, upper: number | undefined) =>
      setLimits((prev) =>
        prev[pv]?.lower === lower && prev[pv]?.upper === upper
          ? prev
          : { ...prev, [pv]: { lower, upper } }
      ),
    []
  );

  const wrapperRef = useRef<HTMLDivElement>(null);
  const { fontFamily, ready } = useChartFont(wrapperRef);
  const option = buildStripOption(
    props,
    view.samples,
    view.now,
    ready ? fontFamily : undefined,
    columns,
    limits
  );
  // A caStripPlot's grid moves onto pixel centres once ECharts has laid it out
  // from its labels, and its series are clipped to the canvas of that grid
  // (settleQwtCanvas), before the browser paints: after each option (this
  // layout effect runs after the chart's own update) and on the first draw.
  const qwt = timeAxisForm(props) !== undefined;
  const chartRef = useRef<unknown>(null);
  const onReady = useCallback((chart: unknown) => {
    chartRef.current = chart;
    settleQwtCanvas(chart);
  }, []);
  useLayoutEffect(() => {
    if (qwt && chartRef.current) settleQwtCanvas(chartRef.current);
  });
  const bg =
    typeof props.surroundColor === 'string'
      ? props.surroundColor
      : typeof props.backgroundColor === 'string'
        ? props.backgroundColor
        : undefined;

  return (
    <div
      ref={wrapperRef}
      style={{
        width: layout.width,
        height: layout.height,
        overflow: 'hidden',
        backgroundColor: bg,
      }}
      {...(qwt ? { 'data-castrip': '' } : {})}
    >
      {qwt ? <style>{PLAIN_CURVE_CSS}</style> : null}
      {traces.map((t, i) => {
        const key = keys[i];
        return key === undefined || !t.pv ? null : (
          <TraceRecorder
            key={key}
            recording={key}
            pv={t.pv}
            repeats={t.traceType === 'none'}
            onSample={onSample}
            onLimits={onLimits}
          />
        );
      })}
      <ReactECharts
        option={option}
        style={{ width: '100%', height: '100%' }}
        opts={{ renderer: 'svg' }}
        notMerge
        {...(qwt ? { onEvents: CLIP_TO_CANVAS, onChartReady: onReady } : {})}
      />
    </div>
  );
}
