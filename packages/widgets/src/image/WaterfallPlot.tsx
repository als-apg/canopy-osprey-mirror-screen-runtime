// `waterfall-plot`: caQtDM's caWaterfallPlot (`ctl/cawaterfallplot.cpp`). Every
// update is applied synchronously in a raw `service.subscribe` callback
// (never `usePV`, which coalesces); only drawing goes through `latestFrame`. The
// rows are painted to a `<canvas>` one pixel per cell; axes, titles, grid and
// colour bar are DOM/SVG.

import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PVServiceContext } from '@slaclab/canopy-react';
import type { PVData } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { PLOT_COLORS } from '../charts/plotTheme.js';
import { scaleTicks } from '../pv-wrappers/gaugeParts.js';
import { colorMapTable, latestFrame } from './core/index.js';
import {
  WaterfallModel,
  colorIndex,
  colorRange,
  waterfallSettings,
  type Intensity,
  type WaterfallSettings,
} from './waterfallModel.js';

/** The x axis before the first array (`nbCols`, `cawaterfallplot.h:338`). */
const DEMO_COLUMNS = 500;

/** caQtDM's fonts: Arial 11 for titles, Arial 10 for axis labels (`cawaterfallplot.cpp:149-150, 478`). */
const FONT = 'Arial, Helvetica, sans-serif';
const TITLE_FONT_PX = 15;
const AXIS_FONT_PX = 13;

/**
 * The margin around the plot. caWaterfallPlot puts its QwtPlot in a
 * QHBoxLayout on itself (`cawaterfallplot.cpp:42, 54`), and a layout on a
 * child widget keeps Qt's default child margin of 9 px on every side, so the
 * plot title and the x-axis title sit 9 px inside the widget's box. caQtDM
 * screens overlap stacked plots by about that much (waterfall.ui, tests.ui).
 */
export const LAYOUT_MARGIN = 9;

/** Room for each piece of chrome, in px. */
const TITLE_ROOM = 22;
const EDGE = 4;
const TICK = 6;
const AXIS_TITLE_ROOM = 18;
const X_LABEL_ROOM = 16;
const BAR_GAP = 8;
const BAR_WIDTH = 12;
const BAR_LABEL_ROOM = 40;
/** Room below the x-axis title's baseline for its descenders. */
const X_TITLE_DESCENT = 4;

/** The colour bar's title (`rightAxis->setTitle("Intensity")`, `cawaterfallplot.cpp:418`). */
const COLOR_BAR_TITLE = 'Intensity';

/** Stops of the colour bar's CSS gradient, sampled from the 256-entry table. */
const BAR_STOPS = 32;

/** What the chrome is drawn from; changes re-render, data updates do not. */
interface Chrome {
  readonly columns: number;
  readonly intensity: Intensity;
}

function sameChrome(a: Chrome, b: Chrome): boolean {
  return (
    a.columns === b.columns &&
    a.intensity.min === b.intensity.min &&
    a.intensity.max === b.intensity.max
  );
}

/** The colour bar as a CSS gradient, lowest intensity at the bottom. */
function barGradient(table: Uint8Array): string {
  const stops = Array.from({ length: BAR_STOPS + 1 }, (_, i) => {
    const k = Math.round((i * 255) / BAR_STOPS);
    return `rgb(${table[3 * k]}, ${table[3 * k + 1]}, ${table[3 * k + 2]}) ${(i * 100) / BAR_STOPS}%`;
  });
  return `linear-gradient(to top, ${stops.join(', ')})`;
}

/** Paints the held rows, one pixel per cell; rows not yet filled take the colour of 0, as caQtDM's zeroed matrix. */
function paint(canvas: HTMLCanvasElement, model: WaterfallModel, table: Uint8Array): void {
  const { rows } = model;
  const cols = rows.columns;
  const height = rows.capacity;
  if (cols <= 0 || height <= 0) return;
  if (canvas.width !== cols) canvas.width = cols;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const image = ctx.createImageData(cols, height);
  const data = image.data;
  const range = colorRange(model.intensity);
  const held = rows.rows;
  for (let r = 0; r < height; r++) {
    const cells = held[r]?.cells;
    for (let c = 0; c < cols; c++) {
      const k = colorIndex(cells ? cells[c]! : 0, range);
      const o = 4 * (r * cols + c);
      if (k < 0) continue;
      data[o] = table[3 * k]!;
      data[o + 1] = table[3 * k + 1]!;
      data[o + 2] = table[3 * k + 2]!;
      data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

function seqsOf(model: WaterfallModel): string {
  return model.rows.rows.map((r) => String(r.seq)).join(',');
}

export function WaterfallPlot({ layout, props }: WidgetRendererProps) {
  const p = props as Readonly<Record<string, unknown>>;
  const settings = waterfallSettings(p);
  const key = JSON.stringify(settings);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the settings' value
  const stable: WaterfallSettings = useMemo(() => settings, [key]);
  const model = useMemo(() => new WaterfallModel(stable), [stable]);
  const table = useMemo(() => colorMapTable(stable.colorMap, stable.custom), [stable]);
  const service = useContext(PVServiceContext);

  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [chrome, setChrome] = useState<Chrome>({ columns: 0, intensity: model.intensity });

  // The hooks are always present; a new model starts them afresh.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.setAttribute('data-updates-applied', '0');
    root.setAttribute('data-drawn-seq', '');
    root.setAttribute('data-row-seqs', '');
    setChrome((prev) => {
      const next = { columns: 0, intensity: model.intensity };
      return sameChrome(prev, next) ? prev : next;
    });
  }, [model]);

  useEffect(() => {
    const frame = latestFrame<WaterfallModel>((m) => {
      const canvas = canvasRef.current;
      if (canvas) paint(canvas, m, table);
      const newest = m.rows.rows[m.rows.rows.length - 1];
      if (newest) rootRef.current?.setAttribute('data-drawn-seq', String(newest.seq));
    });
    const updateChrome = () => {
      const columns = model.rows.columns || (model.latest?.cells.length ?? 0);
      const next = { columns, intensity: model.intensity };
      setChrome((prev) => (sameChrome(prev, next) ? prev : next));
    };
    const changed = () => {
      rootRef.current?.setAttribute('data-row-seqs', seqsOf(model));
      frame.push(model);
      updateChrome();
    };
    const stops: (() => void)[] = [];
    if (service !== null && stable.pv !== '') {
      if (stable.countChannel !== '') {
        stops.push(
          service.subscribe(stable.countChannel, (data: PVData) =>
            model.applyCount(data.connected, data.value)
          )
        );
      }
      stops.push(
        service.subscribe(stable.pv, (data: PVData) => {
          if (!model.applyWave(data)) return;
          rootRef.current?.setAttribute('data-updates-applied', String(model.applied));
          if (stable.updateMode === 'monitor') changed();
          else updateChrome();
        })
      );
    }
    let timer: ReturnType<typeof setInterval> | undefined;
    if (stable.updateMode === 'period') {
      timer = setInterval(() => {
        if (model.tick()) changed();
      }, stable.periodMs);
    }
    return () => {
      stops.forEach((stop) => stop());
      if (timer !== undefined) clearInterval(timer);
      frame.cancel();
    };
  }, [service, model, stable, table]);

  const { width, height } = layout;
  const s = stable;
  const top = LAYOUT_MARGIN + (s.title !== '' ? TITLE_ROOM : EDGE);
  const left =
    LAYOUT_MARGIN + (s.showYAxis ? TICK + EDGE : EDGE) + (s.yTitle !== '' ? AXIS_TITLE_ROOM : 0);
  const bottom =
    LAYOUT_MARGIN +
    (s.showXAxis ? TICK + X_LABEL_ROOM : EDGE) +
    (s.xTitle !== '' ? AXIS_TITLE_ROOM : 0);
  const right = BAR_GAP + BAR_WIDTH + TICK + BAR_LABEL_ROOM + AXIS_TITLE_ROOM + LAYOUT_MARGIN;
  const plotW = Math.max(1, width - left - right);
  const plotH = Math.max(1, height - top - bottom);
  const columns = chrome.columns > 0 ? chrome.columns : DEMO_COLUMNS;
  const rows = Math.max(1, s.rows);
  const xTicks = scaleTicks(0, columns);
  const yTicks = scaleTicks(0, rows);
  const { min, max } = chrome.intensity;
  const barTicks = max > min ? scaleTicks(min, max) : [];
  const barX = left + plotW + BAR_GAP;
  const xAt = (t: number) => left + (t / columns) * plotW;
  const yAt = (t: number) => top + (t / rows) * plotH;
  const barY = (t: number) => top + plotH - ((t - min) / (max - min)) * plotH;
  const textStyle = { fontFamily: FONT, fill: PLOT_COLORS.text };

  return (
    <div
      ref={rootRef}
      data-widget="waterfall-plot"
      style={{ position: 'relative', width, height, overflow: 'hidden' }}
    >
      <canvas
        ref={canvasRef}
        data-part="rows"
        style={{
          position: 'absolute',
          left,
          top,
          width: plotW,
          height: plotH,
          imageRendering: 'pixelated',
        }}
      />
      <div
        data-part="color-bar"
        style={{
          position: 'absolute',
          left: barX,
          top,
          width: BAR_WIDTH,
          height: plotH,
          background: barGradient(table),
        }}
      />
      <svg
        width={width}
        height={height}
        style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}
      >
        {s.showGrid && (
          <g data-part="grid" stroke={PLOT_COLORS.splitLine} strokeDasharray="1 2">
            {xTicks.map((t) => (
              <line key={`x${t}`} x1={xAt(t)} x2={xAt(t)} y1={top} y2={top + plotH} />
            ))}
            {yTicks.map((t) => (
              <line key={`y${t}`} x1={left} x2={left + plotW} y1={yAt(t)} y2={yAt(t)} />
            ))}
          </g>
        )}
        {s.title !== '' && (
          <text
            data-part="title"
            x={left + plotW / 2}
            y={LAYOUT_MARGIN + TITLE_ROOM - 6}
            textAnchor="middle"
            fontSize={TITLE_FONT_PX}
            style={{ ...textStyle, fill: PLOT_COLORS.title }}
          >
            {s.title}
          </text>
        )}
        {s.showXAxis && (
          <g data-part="x-axis" stroke={PLOT_COLORS.axisLine}>
            <line x1={left} x2={left + plotW} y1={top + plotH} y2={top + plotH} />
            {xTicks.map((t) => (
              <g key={t}>
                <line x1={xAt(t)} x2={xAt(t)} y1={top + plotH} y2={top + plotH + TICK} />
                <text
                  x={xAt(t)}
                  y={top + plotH + TICK + AXIS_FONT_PX}
                  textAnchor="middle"
                  fontSize={AXIS_FONT_PX}
                  stroke="none"
                  style={textStyle}
                >
                  {t}
                </text>
              </g>
            ))}
          </g>
        )}
        {s.xTitle !== '' && (
          <text
            data-part="x-title"
            x={left + plotW / 2}
            y={height - LAYOUT_MARGIN - X_TITLE_DESCENT}
            textAnchor="middle"
            fontSize={TITLE_FONT_PX}
            style={textStyle}
          >
            {s.xTitle}
          </text>
        )}
        {s.showYAxis && (
          // caQtDM disables the left axis' labels (`updatePlot`, `cawaterfallplot.cpp:148`).
          <g data-part="y-axis" stroke={PLOT_COLORS.axisLine}>
            <line x1={left} x2={left} y1={top} y2={top + plotH} />
            {yTicks.map((t) => (
              <line key={t} x1={left - TICK} x2={left} y1={yAt(t)} y2={yAt(t)} />
            ))}
          </g>
        )}
        {s.yTitle !== '' && (
          <text
            data-part="y-title"
            transform={`translate(${LAYOUT_MARGIN + AXIS_TITLE_ROOM - 4} ${top + plotH / 2}) rotate(-90)`}
            textAnchor="middle"
            fontSize={TITLE_FONT_PX}
            style={textStyle}
          >
            {s.yTitle}
          </text>
        )}
        <g data-part="color-bar-axis" stroke={PLOT_COLORS.axisLine}>
          {barTicks.map((t) => (
            <g key={t}>
              <line x1={barX + BAR_WIDTH} x2={barX + BAR_WIDTH + TICK} y1={barY(t)} y2={barY(t)} />
              <text
                x={barX + BAR_WIDTH + TICK + 2}
                y={barY(t) + AXIS_FONT_PX / 3}
                fontSize={AXIS_FONT_PX}
                stroke="none"
                style={textStyle}
              >
                {t}
              </text>
            </g>
          ))}
          <text
            data-part="color-bar-title"
            transform={`translate(${width - LAYOUT_MARGIN - AXIS_TITLE_ROOM + 4} ${top + plotH / 2}) rotate(90)`}
            textAnchor="middle"
            fontSize={AXIS_FONT_PX}
            stroke="none"
            style={textStyle}
          >
            {COLOR_BAR_TITLE}
          </text>
        </g>
      </svg>
    </div>
  );
}
