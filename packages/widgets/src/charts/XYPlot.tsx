// ECharts XY plot (x/y channel pairs per curve) with PyDM-shaped curves and axes.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { useChartFont } from '@slaclab/canopy-shell';
import { usePV } from '@slaclab/canopy-react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { ReactECharts } from './ReactECharts.js';
import { finiteOrUndefined } from './chartValues.js';
import { alignGroupOf, useAlignGroup } from './alignGroup.js';
import { snapGridToPixelCentres } from './qwtCanvas.js';
import {
  CurveSubscriber,
  acquisitionEvent,
  countNumber,
  initialAcquisition,
  toSamples,
  type AcquisitionConfig,
  type AcquisitionEvent,
  type AcquisitionState,
  type CurveData,
  type CurveKind,
} from './curveData.js';
import { axisEvent, isObject, asCurves, asAxes, isQwtPlot } from './xyAxes.js';
import type { XYCurve, XYAxis, AxesLive, AxisEvent, AxesHeld } from './xyAxes.js';
import { leftTitleRoom, seriesData, buildXYOption, plotBoxColor } from './xyOption.js';
import { gridMoved, leftAxisWidth, drawnExtents, drewData, sameHeld } from './xyDrawn.js';

// The plot's parts, for the tests that read them through this file.
export { leftAxisWidth, drawnExtents } from './xyDrawn.js';

export {
  X_SYMBOL_PATH,
  XY_SYMBOL_PATHS,
  qwtLegendRows,
  leftTitleRoom,
  buildXYOption,
  plotBoxColor,
} from './xyOption.js';

export {
  axisEvent,
  qwtAutoScaleStep,
  qwtTicks,
  xTicks,
  timeLabel,
  fittingLabels,
} from './xyAxes.js';

/**
 * The room an align group adds left of a plot's own left axis: the group's
 * width less its own, none without a group or before both are known.
 */
export function alignPadOf(groupWidth: number | undefined, own: number | undefined): number {
  return groupWidth !== undefined && own !== undefined ? Math.max(0, groupWidth - own) : 0;
}

/**
 * Reports each connect of a channel with its display limits (as pv-slider
 * reads them). A connect counts once the first value arrives, since the
 * limits come with it; a loss of connection arms the next. Renders nothing.
 */
function ConnectWatcher({
  channel,
  onConnect,
}: {
  channel: string;
  onConnect: (lower: number | undefined, upper: number | undefined) => void;
}): null {
  const pv = usePV(channel);
  const up = pv.connected && pv.value !== undefined;
  const lower = finiteOrUndefined(pv.lowerLimit);
  const upper = finiteOrUndefined(pv.upperLimit);
  const seen = useRef(false);
  useEffect(() => {
    if (!up) {
      seen.current = false;
    } else if (!seen.current) {
      seen.current = true;
      onConnect(lower, upper);
    }
  }, [up, lower, upper, onConnect]);
  return null;
}

/** Reports each finite value of an axis limit channel. Renders nothing. */
function LimitWatcher({
  channel,
  onValue,
}: {
  channel: string;
  onValue: (value: number) => void;
}): null {
  const pv = usePV(channel);
  const value = pv.connected ? finiteOrUndefined(pv.value) : undefined;
  useEffect(() => {
    if (value !== undefined) onValue(value);
  }, [value, pv.timestamp, onValue]);
  return null;
}

type AxesAction = { axis: string; event: AxisEvent } | { reset: true };

function axesReducer(state: AxesLive, action: AxesAction): AxesLive {
  if ('reset' in action) return {};
  const before = state[action.axis];
  const after = axisEvent(before, action.event);
  return after === before ? state : { ...state, [action.axis]: after };
}

/** One axis's channel subscriptions: which channel scales it and its limit channels. */
interface AxisWiring {
  key: string;
  connectChannel?: string;
  minChannel?: string;
  maxChannel?: string;
}

function nonEmpty(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

/**
 * The channels each axis listens to: curve 0's X channel scales the X axis
 * and its Y channel every Y axis, when the axis takes its range from the
 * channel (caqtdm_lib.cpp:6341); a limit channel moves its own end.
 */
function axisWiring(props: Record<string, unknown>, curves: XYCurve[]): AxisWiring[] {
  const out: AxisWiring[] = [];
  const first = curves[0];
  const wire = (key: string, axis: XYAxis | undefined, channel: string | null | undefined) => {
    if (!axis) return;
    const w: AxisWiring = {
      key,
      connectChannel: axis.rangeFromChannel === true ? nonEmpty(channel) : undefined,
      minChannel: nonEmpty(axis.minChannel),
      maxChannel: nonEmpty(axis.maxChannel),
    };
    if (w.connectChannel || w.minChannel || w.maxChannel) out.push(w);
  };
  wire('x', isObject(props.xAxis) ? (props.xAxis as XYAxis) : undefined, first?.x_channel);
  asAxes(props.yAxes).forEach((a, i) => wire(`y${i}`, a, first?.y_channel));
  return out;
}

/** The watchers of one axis, with callbacks stable for its key. */
function AxisWatchers({
  wiring,
  dispatch,
}: {
  wiring: AxisWiring;
  dispatch: (action: AxesAction) => void;
}) {
  const { key } = wiring;
  const onConnect = useCallback(
    (lower: number | undefined, upper: number | undefined) =>
      dispatch({ axis: key, event: { kind: 'connect', lower, upper } }),
    [key, dispatch]
  );
  const onMin = useCallback(
    (value: number) => dispatch({ axis: key, event: { kind: 'limit', end: 'min', value } }),
    [key, dispatch]
  );
  const onMax = useCallback(
    (value: number) => dispatch({ axis: key, event: { kind: 'limit', end: 'max', value } }),
    [key, dispatch]
  );
  return (
    <>
      {wiring.connectChannel && (
        <ConnectWatcher channel={wiring.connectChannel} onConnect={onConnect} />
      )}
      {wiring.minChannel && <LimitWatcher channel={wiring.minChannel} onValue={onMin} />}
      {wiring.maxChannel && <LimitWatcher channel={wiring.maxChannel} onValue={onMax} />}
    </>
  );
}

/**
 * caCartesianPlot's acquisition fields, or undefined when the plot states none
 * of the six: it then draws every update.
 */
function acquisitionOf(
  props: Record<string, unknown>,
  curves: readonly XYCurve[]
): (AcquisitionConfig & { channels: AcquisitionChannels }) | undefined {
  const trigger = nonEmpty(props.triggerChannel);
  const erase = nonEmpty(props.eraseChannel);
  const countChannel = nonEmpty(props.countChannel);
  const stated = ['count', 'plotMode', 'eraseMode'].some((k) => props[k] !== undefined);
  if (!trigger && !erase && !countChannel && !stated) return undefined;
  const kinds = curves.map((c): CurveKind => {
    const x = nonEmpty(c.x_channel);
    const y = nonEmpty(c.y_channel);
    return x && y ? 'xy' : x ? 'xOnly' : 'yOnly';
  });
  return {
    triggered: trigger !== undefined,
    count: countChannel ? undefined : countNumber(props.count),
    plotMode: props.plotMode === 'stopAtCount' ? 'stopAtCount' : 'lastCount',
    eraseMode: props.eraseMode === 'ifZero' ? 'ifZero' : 'ifNotZero',
    kinds,
    channels: { trigger, erase, count: countChannel },
  };
}

interface AcquisitionChannels {
  trigger?: string;
  erase?: string;
  count?: string;
}

type AcquisitionAction =
  | { config: AcquisitionConfig; event: AcquisitionEvent }
  | { reset: AcquisitionConfig };

function acquisitionReducer(state: AcquisitionState, action: AcquisitionAction): AcquisitionState {
  if ('reset' in action) return initialAcquisition(action.reset);
  return acquisitionEvent(state, action.config, action.event);
}

/** Reports every update of a channel while it is connected, its value as a number. */
function UpdateWatcher({
  channel,
  onValue,
}: {
  channel: string;
  onValue: (value: number) => void;
}): null {
  const pv = usePV(channel);
  const value = pv.connected && pv.value !== undefined ? Number(pv.value) : undefined;
  const stamp = pv.timestamp;
  useEffect(() => {
    if (value !== undefined) onValue(value);
  }, [value, stamp, onValue]);
  return null;
}

/** Reports a channel's connects and its losses of connection. Renders nothing. */
function LinkWatcher({
  channel,
  onLink,
}: {
  channel: string;
  onLink: (up: boolean) => void;
}): null {
  const pv = usePV(channel);
  const up = pv.connected === true;
  const was = useRef<boolean | undefined>(undefined);
  useEffect(() => {
    if (up && was.current !== true) onLink(true);
    else if (!up && was.current === true) onLink(false);
    was.current = up;
  }, [up, onLink]);
  return null;
}

/** Every channel of the plot, once each: the curves', the acquisition and the axis channels. */
function plotChannels(
  props: Record<string, unknown>,
  curves: readonly XYCurve[],
  acquisition: AcquisitionChannels
): string[] {
  const out = new Set<string>();
  const add = (v: unknown) => {
    const c = nonEmpty(v);
    if (c) out.add(c);
  };
  for (const c of curves) {
    add(c.x_channel);
    add(c.y_channel);
  }
  add(acquisition.trigger);
  add(acquisition.erase);
  add(acquisition.count);
  const axes = [
    isObject(props.xAxis) ? (props.xAxis as XYAxis) : undefined,
    ...asAxes(props.yAxes),
  ];
  for (const a of axes) {
    add(a?.minChannel);
    add(a?.maxChannel);
  }
  return [...out];
}

export function XYPlot({ layout, props }: WidgetRendererProps) {
  const rawCurves = props.curves;
  const curves = useMemo(() => asCurves(rawCurves), [rawCurves]);

  // Channel-scaled axes: their state starts over when the axes or curves change.
  const wiring = useMemo(
    () => axisWiring(props, curves),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.xAxis, props.yAxes, curves]
  );
  const [axesLive, dispatch] = useReducer(axesReducer, {});
  const wiringKey = JSON.stringify(wiring);
  useEffect(() => () => dispatch({ reset: true }), [wiringKey]);

  // caCartesianPlot acquisition: every curve update goes through the reducer,
  // which keeps what each curve draws. It starts over when the fields change.
  const acquisition = useMemo(
    () => acquisitionOf(props, curves),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      curves,
      props.triggerChannel,
      props.eraseChannel,
      props.eraseMode,
      props.count,
      props.countChannel,
      props.plotMode,
    ]
  );
  // Read by the event callbacks; set before any passive effect of the commit
  // (the reset's cleanup, the subscribers' reports) runs.
  const acquisitionRef = useRef(acquisition);
  useLayoutEffect(() => {
    acquisitionRef.current = acquisition;
  }, [acquisition]);
  const [acquired, acquire] = useReducer(acquisitionReducer, acquisition, (c) =>
    initialAcquisition(c ?? { triggered: false, kinds: [] })
  );
  const acquisitionKey = JSON.stringify(acquisition ?? null);
  // In the cleanup, so the reset precedes the first data of the new fields;
  // the ref already holds them then.
  useEffect(
    () => () => acquire({ reset: acquisitionRef.current ?? { triggered: false, kinds: [] } }),
    [acquisitionKey]
  );
  const send = useCallback((event: AcquisitionEvent) => {
    const config = acquisitionRef.current;
    if (config) acquire({ config, event });
  }, []);
  const onAcquiredData = useCallback(
    (index: number, data: CurveData) => send({ kind: 'data', index, data }),
    [send]
  );
  const onTrigger = useCallback(() => send({ kind: 'trigger' }), [send]);
  const onErase = useCallback((value: number) => send({ kind: 'erase', value }), [send]);
  const onCount = useCallback((value: number) => send({ kind: 'count', value }), [send]);
  const onLink = useCallback(
    (up: boolean) => send({ kind: up ? 'connect' : 'disconnect' }),
    [send]
  );
  // Only a cap reads the connection: a loss lifts it, a connect restores a numeric count.
  const linkChannels =
    acquisition && (acquisition.count !== undefined || acquisition.channels.count)
      ? plotChannels(props, curves, acquisition.channels)
      : [];

  const [live, setLive] = useState<Record<number, CurveData>>({});
  const handleData = useCallback((index: number, data: CurveData) => {
    setLive((prev) => {
      const cur = prev[index];
      if (cur && cur.y === data.y && cur.x === data.x) return prev;
      return { ...prev, [index]: data };
    });
  }, []);

  // Chart text does not inherit CSS: draw with the wrapper's own family, named
  // only once it has loaded so the option changes (and the chart redraws) then.
  const wrapperRef = useRef<HTMLDivElement>(null);
  const { fontFamily, ready } = useChartFont(wrapperRef);
  const chartFont = ready ? fontFamily : undefined;

  // An align group: each draw reports this plot's own left axis width, and the
  // plot area starts where the group's widest ends. The width follows the
  // labels, as it is read again after every draw.
  const group = alignGroupOf(props.alignGroup);
  const aligned = useAlignGroup(wrapperRef, group);
  const [ownWidth, setOwnWidth] = useState<number | undefined>(undefined);
  const { report } = aligned;
  useEffect(() => {
    if (ownWidth !== undefined) report(ownWidth);
  }, [ownWidth, report]);
  const alignPad = group === undefined ? 0 : alignPadOf(aligned.width, ownWidth);
  // The left axis's own width takes in its title, which stands left of the
  // labels in room the grid keeps outside the measured part.
  const titleRoom = leftTitleRoom(props);
  const measure = useCallback(
    (chart: unknown) => {
      const w = leftAxisWidth(chart);
      if (w !== undefined) setOwnWidth(w + titleRoom);
    },
    [titleRoom]
  );
  // The extent each axis drew while the plot held data: an erased plot keeps
  // it, as Qwt keeps its last scale. Handed to the option only while empty, so
  // a plot with data does not draw again when it is read.
  const [held, setHeld] = useState<AxesHeld>({});
  const shown = acquisition ? acquired.shown : live;
  const empty = useMemo(
    () => curves.every((c, i) => seriesData(c, shown[i]).every((p) => p === null)),
    [curves, shown]
  );
  const heldShown = empty ? held : undefined;
  // A draw of seeds alone (formulas' initial values before their first answer,
  // a vector caCalc composed of them) is no sample: the plot keeps no scale
  // from it, and shows Qwt's 0..1000 until a sample comes.
  const latest = acquisition ? acquired.latest : live;
  const seedOnly = useMemo(
    () =>
      !curves.some(
        (c, i) => latest[i]?.seeded !== true && seriesData(c, latest[i]).some((p) => p !== null)
      ),
    [curves, latest]
  );
  // A Qwt plot's grid moves onto pixel centres once ECharts has laid it out
  // from its labels (qwtCanvas.ts), before the browser paints: after each
  // option (this layout effect runs after the chart's own update) and on the
  // first draw. The left axis is measured on ECharts' own layout, before the move.
  const qwtPlot = isQwtPlot(props);
  const chartRef = useRef<unknown>(null);
  const settle = useCallback(
    (chart: unknown) => {
      if (group !== undefined && !gridMoved(chart)) measure(chart);
      if (qwtPlot) snapGridToPixelCentres(chart);
    },
    [group, measure, qwtPlot]
  );
  const onReady = useCallback(
    (chart: unknown) => {
      chartRef.current = chart;
      settle(chart);
    },
    [settle]
  );
  useLayoutEffect(() => {
    if (qwtPlot && chartRef.current) settle(chartRef.current);
  });
  const events = useMemo(
    () => ({
      finished: (_: unknown, c: unknown) => {
        settle(c);
        if (!drewData(c) || seedOnly) return;
        const drawn = drawnExtents(c);
        setHeld((prev) => (sameHeld(prev, drawn) ? prev : drawn));
      },
    }),
    [settle, seedOnly]
  );

  const option = useMemo(
    () => ({
      ...buildXYOption(props, shown, axesLive, alignPad, heldShown, {
        width: layout.width,
        height: layout.height,
      }),
      textStyle: { fontFamily: chartFont },
    }),
    [props, shown, axesLive, alignPad, heldShown, chartFont, layout.width, layout.height]
  );

  return (
    <div
      ref={wrapperRef}
      style={{
        width: layout.width,
        height: layout.height,
        overflow: 'hidden',
        backgroundColor: plotBoxColor(props),
      }}
    >
      {/* A connect is taken before the data it brings, so the cap holds for it. */}
      {linkChannels.map((c) => (
        <LinkWatcher key={`link:${c}`} channel={c} onLink={onLink} />
      ))}
      {curves.map((c, i) => (
        <CurveSubscriber
          key={i}
          index={i}
          yChannel={c.y_channel}
          xChannel={c.x_channel ?? undefined}
          onData={acquisition ? onAcquiredData : handleData}
          sample={toSamples}
          everyUpdate={acquisition !== undefined}
        />
      ))}
      {acquisition?.channels.count && (
        <UpdateWatcher channel={acquisition.channels.count} onValue={onCount} />
      )}
      {acquisition?.channels.erase && (
        <UpdateWatcher channel={acquisition.channels.erase} onValue={onErase} />
      )}
      {acquisition?.channels.trigger && (
        <UpdateWatcher channel={acquisition.channels.trigger} onValue={onTrigger} />
      )}
      {wiring.map((w) => (
        <AxisWatchers key={JSON.stringify(w)} wiring={w} dispatch={dispatch} />
      ))}
      <ReactECharts
        option={option}
        opts={{ renderer: 'svg' }}
        notMerge
        style={{ width: '100%', height: '100%' }}
        onEvents={events}
        {...(group !== undefined || qwtPlot ? { onChartReady: onReady } : {})}
      />
    </div>
  );
}
