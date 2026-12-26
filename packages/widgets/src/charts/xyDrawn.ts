// What a drawn XY plot shows, read back from its ECharts instance.

import { isFiniteNumber } from './chartValues.js';
import { firstGridRect } from './qwtCanvas.js';
import type { AxesHeld } from './xyAxes.js';

/** The stated option of a drawn chart's first grid. */
function firstGridOption(
  chart: unknown
): { left?: unknown; outerBoundsMode?: unknown } | undefined {
  const c = chart as { getOption?: () => { grid?: unknown } } | null | undefined;
  const grid = c?.getOption?.()?.grid;
  return Array.isArray(grid) ? grid[0] : (grid as object | undefined);
}

/** Whether a drawn plot's grid was moved onto pixel centres (its insets then fixed). */
export function gridMoved(chart: unknown): boolean {
  try {
    return firstGridOption(chart)?.outerBoundsMode === 'none';
  } catch {
    return false;
  }
}

/**
 * The width a drawn plot's left Y axis takes, in whole pixels: from the grid's
 * stated left edge to where its plot area starts (the grid keeps the labels in,
 * so the difference is the axis with its labels). Undefined before a draw.
 */
export function leftAxisWidth(chart: unknown): number | undefined {
  try {
    const rect = firstGridRect(chart);
    const left = firstGridOption(chart)?.left;
    if (!rect || !isFiniteNumber(rect.x) || !isFiniteNumber(left)) return undefined;
    return Math.max(0, Math.ceil(rect.x - left - 1e-6));
  } catch {
    return undefined;
  }
}

/** The part of an ECharts instance a drawn axis extent is read from. */
interface ScaledChart {
  getModel?: () => {
    getComponent?: (
      type: string,
      index: number
    ) => { axis?: { scale?: { getExtent?: () => unknown } } } | undefined;
  };
}

/**
 * The extent each axis of a drawn chart spans, as `x`, `y0`, `y1`, ...; an
 * axis not drawn (or a chart not yet drawn) is left out.
 */
export function drawnExtents(chart: unknown): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  try {
    const model = (chart as ScaledChart | null | undefined)?.getModel?.();
    const extent = (type: string, i: number) => {
      const e = model?.getComponent?.(type, i)?.axis?.scale?.getExtent?.();
      return Array.isArray(e) && isFiniteNumber(e[0]) && isFiniteNumber(e[1])
        ? ([e[0], e[1]] as [number, number])
        : undefined;
    };
    const x = extent('xAxis', 0);
    if (x) out.x = x;
    for (let i = 0; ; i++) {
      const y = extent('yAxis', i);
      if (!y) break;
      out[`y${i}`] = y;
    }
  } catch {
    // A disposed chart has no model: nothing drawn to read.
  }
  return out;
}

/** Whether a drawn chart's series hold any point. */
export function drewData(chart: unknown): boolean {
  try {
    const option = (
      chart as { getOption?: () => { series?: unknown } } | null | undefined
    )?.getOption?.();
    const series = Array.isArray(option?.series) ? option.series : [];
    return series.some(
      (s: { data?: unknown }) => Array.isArray(s?.data) && s.data.some((p) => p !== null)
    );
  } catch {
    return false;
  }
}

/** The same extents, axis by axis. */
export function sameHeld(a: AxesHeld, b: AxesHeld): boolean {
  const ka = Object.keys(a);
  return (
    ka.length === Object.keys(b).length &&
    ka.every((k) => a[k]?.[0] === b[k]?.[0] && a[k]?.[1] === b[k]?.[1])
  );
}
