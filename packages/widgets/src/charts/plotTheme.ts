// Plot chrome theming shared by every ECharts widget of this package.

/**
 * Plot chrome colours as CSS `light-dark()` strings, so the browser picks the arm from
 * the page's `color-scheme` and the option never depends on the mode. The light arm is
 * the colour ECharts 6.1.0 draws by default (`tokens.color` in echarts/lib/visual/tokens),
 * so light mode keeps ECharts' own look; the dark arm is the Carbon g100 token.
 */
export const PLOT_COLORS = {
  /** Title text: ECharts `primary` / g100 text-primary. */
  title: 'light-dark(#3c3c41, #f4f4f4)',
  /** Axis labels, axis names and legend text: ECharts `axisLabel`/`secondary` / g100 text-secondary. */
  text: 'light-dark(#54555a, #c6c6c6)',
  /** Axis line and ticks: ECharts `axisLine` / g100 border-strong-01. */
  axisLine: 'light-dark(#54555a, #6f6f6f)',
  /** Grid lines: ECharts `axisSplitLine` / g100 border-subtle-01. */
  splitLine: 'light-dark(#dbdee4, #393939)',
} as const;

/**
 * Axis chrome coloured with PLOT_COLORS; callers merge their own axis settings on top.
 * With `color` (a converted screen's own axis colour) line, labels, name and grid are
 * all drawn in it, the grid dashed, as Phoebus's plots draw an axis.
 */
export function themedAxisParts(color?: string): {
  axisLine: { lineStyle: { color: string } };
  axisLabel: { color: string };
  nameTextStyle: { color: string };
  splitLine: { lineStyle: { color: string; type?: number[] } };
} {
  if (color !== undefined && color !== '') {
    return {
      axisLine: { lineStyle: { color } },
      axisLabel: { color },
      nameTextStyle: { color },
      splitLine: { lineStyle: { color, type: [5, 5] } },
    };
  }
  return {
    axisLine: { lineStyle: { color: PLOT_COLORS.axisLine } },
    axisLabel: { color: PLOT_COLORS.text },
    nameTextStyle: { color: PLOT_COLORS.text },
    splitLine: { lineStyle: { color: PLOT_COLORS.splitLine } },
  };
}

/**
 * The grid line of an axis drawn in `axisColor`. A plot's own `gridColor` (a converted
 * caQtDM plot) overrides it, drawn dashed as caQtDM draws its grid; without one the grid
 * keeps the axis's colour, as `themedAxisParts` gives it.
 *
 * `wholePixels`: the grid's edges stand on pixel centres (a Qwt plot's,
 * qwtCanvas.ts). A browser blends a dash end that falls inside a pixel at part
 * intensity; Qt's cosmetic pen paints whole pixels. So the dash is 4 px with a
 * square cap, half a pixel on at each end: each dash covers 5 whole pixels and
 * each gap 5, the line's ends at the canvas edges included.
 */
export function gridLineStyle(
  gridColor: string | undefined,
  axisColor?: string,
  wholePixels = false
): { color: string; type?: number[]; cap?: 'square' } {
  if (gridColor !== undefined && gridColor !== '')
    return wholePixels
      ? { color: gridColor, type: [4, 6], cap: 'square' }
      : { color: gridColor, type: [5, 5] };
  return themedAxisParts(axisColor).splitLine.lineStyle;
}

/**
 * A plain number label, 6 significant digits and no group separators, as a Qwt
 * scale prints one under caQtDM (`QLocale().toString(value)`,
 * qwt_abstract_scale_draw.cpp:368-377, with the viewer's OmitGroupSeparator
 * locale, caQtDM.cpp:202-205).
 */
export function numberLabel(v: number): string {
  const n = Number(v.toPrecision(6));
  return Object.is(n, -0) ? '0' : String(n);
}

/**
 * Hover styling pinned to the series colour. ECharts' default emphasis lifts (lightens)
 * the normal colour, and that lift fails on CSS strings such as `var()` or
 * `light-dark()`, so a hovered line or symbol would vanish without this.
 */
export function emphasisFor(color: string | undefined): Record<string, unknown> | undefined {
  if (color === undefined || color === '') return undefined;
  return { lineStyle: { color }, itemStyle: { color } };
}

/** Height in px of the one-row legend a plot draws under its x axis. */
export const LEGEND_ROW_HEIGHT = 20;

/**
 * The legend under a plot and the room it needs. More than one curve gets a legend on the
 * bottom edge, and the grid's bottom margin grows by the legend's height, so the legend
 * stands below the x tick labels. The legend is one row that pages (`scroll`) when the
 * names outrun the width: a wrapping legend has no known height and would climb back
 * over the labels.
 */
export function bottomLegend(
  seriesCount: number,
  gridBottom: number
): { legend: Record<string, unknown> | undefined; gridBottom: number } {
  if (seriesCount <= 1) return { legend: undefined, gridBottom };
  return legendRow(gridBottom);
}

/** The one-row legend under a plot, whatever its number of curves, and the room it needs. */
export function legendRow(gridBottom: number): {
  legend: Record<string, unknown>;
  gridBottom: number;
} {
  return {
    legend: {
      type: 'scroll',
      bottom: 0,
      height: LEGEND_ROW_HEIGHT,
      padding: [0, 5],
      itemHeight: 10,
      pageIconSize: 9,
      pageIconColor: PLOT_COLORS.text,
      pageTextStyle: { fontSize: 9, color: PLOT_COLORS.text },
      textStyle: { fontSize: 9, color: PLOT_COLORS.text },
    },
    gridBottom: gridBottom + LEGEND_ROW_HEIGHT,
  };
}
