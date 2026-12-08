// Plot chrome theming shared by every ECharts widget of this package.

/**
 * Plot chrome colours as CSS `light-dark()` strings, so the browser picks the arm from
 * the page's `color-scheme` and the option never depends on the mode. The light arm is
 * the colour ECharts 6.1.0 draws by default (`tokens.color` in echarts/lib/visual/tokens),
 * so light mode renders exactly as it did before; the dark arm is the Carbon g100 token.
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

/** Axis chrome coloured with PLOT_COLORS; callers merge their own axis settings on top. */
export function themedAxisParts(): {
  axisLine: { lineStyle: { color: string } };
  axisLabel: { color: string };
  nameTextStyle: { color: string };
  splitLine: { lineStyle: { color: string } };
} {
  return {
    axisLine: { lineStyle: { color: PLOT_COLORS.axisLine } },
    axisLabel: { color: PLOT_COLORS.text },
    nameTextStyle: { color: PLOT_COLORS.text },
    splitLine: { lineStyle: { color: PLOT_COLORS.splitLine } },
  };
}

/**
 * Axis chrome of a Phoebus plot: the axis lines, labels and name in the plot's
 * foreground, and a dashed grid in the same colour (Phoebus draws its grid dashed).
 */
export function phoebusAxisParts(color: string): {
  axisLine: { lineStyle: { color: string } };
  axisLabel: { color: string };
  nameTextStyle: { color: string };
  splitLine: { lineStyle: { color: string; type: 'dashed' } };
} {
  return {
    axisLine: { lineStyle: { color } },
    axisLabel: { color },
    nameTextStyle: { color },
    splitLine: { lineStyle: { color, type: 'dashed' } },
  };
}

/** Liberation Sans's digit advance per px of font size (1139 / 2048 units). */
const PHOEBUS_DIGIT_WIDTH = 0.556;

/** rtplot's share of an axis that tick labels may fill, in percent (Ticks.FILL_PERCENTAGE). */
const PHOEBUS_TICK_FILL = 70;

/** LinearTicks.determinePrecision: the decimals to show a number of this size with. */
function phoebusPrecision(value: number): number {
  return value > 10 ? 0 : 2 - Math.ceil(Math.log10(value));
}

/** LinearTicks.selectNiceStep: the smallest of 1, 2, 5, 10 times a power of ten that is at least `distance`. */
function niceTickStep(distance: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(distance));
  return [1, 2, 5, 10].map((m) => m * magnitude).find((step) => step >= distance) ?? distance;
}

/**
 * The major tick step and label decimals of a Phoebus plot's linear axis from
 * `low` to `high` that is `length` px long, as rtplot's LinearTicks.compute picks
 * them: as many labels of the wider end's text (in the 14 px scale font) as fill
 * 70 % of the axis, the step rounded up to a nice one, and the decimals that step
 * needs. Each label's width is estimated from Liberation Sans's digit width.
 */
export function phoebusTicks(
  low: number,
  high: number,
  length: number,
  fontSize = 14
): { step: number; decimals: number } {
  const range = low === high ? 2 : Math.abs(high - low);
  const decimals = Math.max(0, phoebusPrecision(range / 2));
  const chars = Math.max(low.toFixed(decimals).length, high.toFixed(decimals).length);
  const labelWidth = Math.max(1, Math.floor(chars * PHOEBUS_DIGIT_WIDTH * fontSize));
  const fits = Math.max(1, Math.floor((Math.floor(length / labelWidth) * PHOEBUS_TICK_FILL) / 100));
  const step = niceTickStep(range / fits);
  return { step, decimals: Math.max(0, phoebusPrecision(step) - 1) };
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
