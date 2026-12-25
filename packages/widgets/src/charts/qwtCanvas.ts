/**
 * A Qwt plot's canvas in an ECharts chart.
 *
 * Qwt maps a scale onto the canvas's pixel rows and columns, the lower bound
 * on the bottom row and the upper on the top one (QwtPlot::canvasMap,
 * qwt_plot.cpp:812-843, over canvas->contentsRect()), and paints its curves
 * inside the canvas. ECharts draws a value at a grid edge on the pixel row
 * below (right of) that edge: a 1 px line at the grid's bottom, the lower
 * bound, lands on the first row under the grid's background, off the canvas.
 * So the canvas is the grid's rect and one more row and column: every value
 * on the scale lands on it. The axis lines stand one pixel off the grid,
 * outside the canvas, as Qwt's scale backbones stand outside it.
 *
 * Qwt draws a curve's cosmetic pen unblended on whole pixels; a browser
 * blends a line that straddles two rows into both at half intensity. So a Qwt
 * plot's grid edges stand on pixel centres (x.5): a 1 px line at a scale end
 * fills the canvas's edge row or column alone, in full, as the grid line at
 * that value does. The canvas covers whole pixels only.
 */

/** How far a Qwt plot's axis lines stand off the grid (px): just outside the canvas. */
export const QWT_AXIS_OFFSET = 1;

/**
 * The series that paints a Qwt plot's canvas in `color`: the grid's rect plus
 * one row and one column, under the grid lines and the curves. It holds no
 * value, so no axis extent, tooltip or legend takes it in.
 */
export function qwtCanvasSeries(color: string): Record<string, unknown> {
  return {
    type: 'custom',
    id: 'qwt-canvas',
    silent: true,
    z: -1,
    clip: false,
    tooltip: { show: false },
    legendHoverLink: false,
    data: [[NaN, NaN]],
    renderItem: (params: { coordSys: { x: number; y: number; width: number; height: number } }) => {
      return {
        type: 'rect',
        silent: true,
        shape: canvasOfGrid(params.coordSys),
        style: { fill: color },
      };
    },
  };
}

/** A grid's rect in the chart, in px. */
interface GridRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The canvas of a grid: from the pixel holding the grid's first edge to the one
 * holding its last, both included, so no partly covered column or row beside it.
 */
function canvasOfGrid(c: GridRect): GridRect {
  const x = Math.floor(c.x);
  const y = Math.floor(c.y);
  return {
    x,
    y,
    width: Math.floor(c.x + c.width) + 1 - x,
    height: Math.floor(c.y + c.height) + 1 - y,
  };
}

/** The part of an ECharts instance its laid out grid is read from. */
interface LaidOutChart {
  getModel?: () => {
    getComponent?: (
      type: string,
      index: number
    ) => { coordinateSystem?: { getRect?: () => GridRect } } | undefined;
  };
}

/** A drawn chart's first grid, as ECharts laid it out; undefined before a draw. */
export function firstGridRect(chart: unknown): GridRect | undefined {
  const c = chart as LaidOutChart | null | undefined;
  return c?.getModel?.()?.getComponent?.('grid', 0)?.coordinateSystem?.getRect?.();
}

/** A drawn element, as far as its clip is read and set. */
interface Clipped {
  getClipPath?: () => { shape?: Partial<GridRect>; setShape?: (s: GridRect) => void } | undefined;
  traverse?: (cb: (el: Clipped) => void) => void;
}

/** The part of an ECharts instance whose series views are clipped. */
interface ClipChart {
  getModel?: () => { eachSeries?: (cb: (series: unknown) => void) => void };
  getViewOfSeriesModel?: (series: unknown) => { group?: Clipped } | undefined;
  getZr?: () => { refreshImmediately?: () => void };
}

/**
 * Clips every series of a drawn chart to its first grid's canvas exactly
 * (`canvasOfGrid`), as Qwt clips each plot item to the canvas
 * (qwt_plot_abstract_canvas.cpp:823). ECharts widens a line's clip by half its
 * width and rounds it outward (chart/helper/createClipPathFromCoordSys.js), so
 * a curve or an area at a scale end paints a column or row off the canvas.
 * Returns whether it changed a clip; a second call finds them in place.
 */
export function clipSeriesToCanvas(chart: unknown): boolean {
  const c = chart as ClipChart | null | undefined;
  try {
    const rect = firstGridRect(chart);
    if (!rect) return false;
    const canvas = canvasOfGrid(rect);
    let changed = false;
    c?.getModel?.()?.eachSeries?.((series) => {
      c?.getViewOfSeriesModel?.(series)?.group?.traverse?.((el) => {
        const clip = el.getClipPath?.();
        const s = clip?.shape;
        if (!clip?.setShape || !s || s.width === undefined || s.height === undefined) return;
        if (
          s.x === canvas.x &&
          s.y === canvas.y &&
          s.width === canvas.width &&
          s.height === canvas.height
        )
          return;
        clip.setShape(canvas);
        changed = true;
      });
    });
    if (changed) c?.getZr?.()?.refreshImmediately?.();
    return changed;
  } catch {
    return false;
  }
}

/**
 * What a Qwt plot does after each draw: its grid onto pixel centres
 * (`snapGridToPixelCentres`), then every series clipped to the canvas of that
 * grid (`clipSeriesToCanvas`). A grid ECharts laid out from its labels stands
 * on fractions (a Y scale title of 61.84 px); its canvas would then take the
 * column the Y scale line rounds to, and a trace there would paint over the
 * line. The scale titles and labels keep their distance to the scale line
 * through the snap. Returns whether it changed anything.
 */
export function settleQwtCanvas(chart: unknown): boolean {
  const moved = snapGridToPixelCentres(chart, true);
  return clipSeriesToCanvas(chart) || moved;
}

/** Whether `v` is on a pixel's centre. */
const onCentre = (v: number) => Math.abs(v - Math.floor(v) - 0.5) < 1e-6;

/**
 * The grid insets that put the edges of `rect` on pixel centres, each moved
 * inward by less than a pixel so the labels laid out around it keep their
 * room; undefined when they are on centres already. For a chart of
 * `width` x `height`.
 */
export function pixelCentreGrid(
  rect: GridRect,
  width: number,
  height: number
): { left: number; top: number; right: number; bottom: number } | undefined {
  const ends = [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height];
  if (ends.every(onCentre)) return undefined;
  const first = (v: number) => Math.ceil(v - 0.5 - 1e-6) + 0.5;
  const last = (v: number) => Math.floor(v - 0.5 + 1e-6) + 0.5;
  return {
    left: first(rect.x),
    top: first(rect.y),
    right: width - last(rect.x + rect.width),
    bottom: height - last(rect.y + rect.height),
  };
}

/**
 * Where ECharts draws a 1 px axis line laid out at `p` (zrender's
 * subPixelOptimize, as AxisBuilder calls it): onto a pixel centre, towards the
 * higher coordinate. Its ticks, labels and name keep `p` itself.
 */
function axisLineAt(p: number): number {
  const doubled = Math.round(p * 2);
  return (doubled + 1) % 2 === 0 ? doubled / 2 : (doubled + 1) / 2;
}

/** An axis as the chart's option holds it: where it stands and how far its labels are. */
interface AxisOption {
  position?: string;
  offset?: number;
  axisLabel?: { margin?: number };
}

/** The axis component of an option: one, several or none. */
const axesOf = (a: unknown): AxisOption[] =>
  Array.isArray(a) ? (a as AxisOption[]) : a ? [a as AxisOption] : [];

/**
 * The label margins that keep each axis's labels, and the name laid out past
 * them, at the distance from the drawn axis line they had in `rect`, once the
 * grid stands on `snapped`. ECharts lays an axis out at the grid's edge and
 * draws its line on the pixel centre next to it (`axisLineAt`); on a snapped
 * grid the line is where the axis is, so a label margin moves by what the line
 * had moved. Qwt keeps the backbone, labels and title a fixed distance apart
 * (qwt_scale_widget.cpp:589-590, 644-678).
 */
function marginsThroughSnap(
  axes: { x: AxisOption[]; y: AxisOption[] },
  rect: GridRect,
  snapped: GridRect
): { x: { axisLabel: { margin: number } }[]; y: { axisLabel: { margin: number } }[] } {
  const margin = (a: AxisOption, side: string) => {
    const m = a.axisLabel?.margin ?? 8;
    const o = a.offset ?? 0;
    const at = (r: GridRect) =>
      side === 'left'
        ? r.x - o
        : side === 'right'
          ? r.x + r.width + o
          : side === 'top'
            ? r.y - o
            : r.y + r.height + o;
    // How far the line had moved off its axis, and how far it does now.
    const moved = axisLineAt(at(rect)) - at(rect) - (axisLineAt(at(snapped)) - at(snapped));
    // Labels lie away from the canvas: left and above, a line moved towards higher
    // coordinates stood further from them; right and below, nearer.
    return { axisLabel: { margin: side === 'left' || side === 'top' ? m + moved : m - moved } };
  };
  return {
    x: axes.x.map((a) => margin(a, a.position ?? 'bottom')),
    y: axes.y.map((a) => margin(a, a.position ?? 'left')),
  };
}

/** The part of an ECharts instance the grid's insets are read from and set on. */
interface GridChart {
  getWidth?: () => number;
  getHeight?: () => number;
  getOption?: () => { xAxis?: unknown; yAxis?: unknown };
  setOption?: (option: unknown) => void;
}

/**
 * Moves a drawn chart's first grid onto pixel centres (`pixelCentreGrid`),
 * fixing its insets where ECharts laid it out from its labels (the outer
 * bounds give no say over fractions). Returns whether it moved it; a second
 * call finds it in place.
 *
 * With `keepAxisDistances`, each axis's labels and name keep the distance to
 * the drawn axis line they had before the snap (`marginsThroughSnap`), so
 * that only the line's whole-pixel move moves them. A caStripPlot asks for
 * it; a caCartesianPlot keeps its labels at the axis's own margin.
 */
export function snapGridToPixelCentres(chart: unknown, keepAxisDistances = false): boolean {
  const c = chart as GridChart | null | undefined;
  try {
    const rect = firstGridRect(chart);
    const width = c?.getWidth?.();
    const height = c?.getHeight?.();
    if (!rect || width === undefined || height === undefined) return false;
    const insets = pixelCentreGrid(rect, width, height);
    if (insets === undefined) return false;
    const snapped = {
      x: insets.left,
      y: insets.top,
      width: width - insets.right - insets.left,
      height: height - insets.bottom - insets.top,
    };
    const option = keepAxisDistances ? c?.getOption?.() : undefined;
    const margins = marginsThroughSnap(
      { x: axesOf(option?.xAxis), y: axesOf(option?.yAxis) },
      rect,
      snapped
    );
    c?.setOption?.({
      grid: { ...insets, outerBoundsMode: 'none' },
      ...(margins.x.length > 0 ? { xAxis: margins.x } : {}),
      ...(margins.y.length > 0 ? { yAxis: margins.y } : {}),
    });
    return true;
  } catch {
    return false;
  }
}
