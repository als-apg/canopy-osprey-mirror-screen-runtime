// Zoom arithmetic for the embed toolbar: the fit-width and fit-page scales,
// the manual zoom ladder, and the percentage label. Pure functions; ZoomContext.tsx holds
// the state and ScreenPage applies the scale as a CSS transform.

/** Manual zoom rungs, ascending. `−`/`+` move between neighbours. */
export const ZOOM_LADDER: readonly number[] = [
  0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 3, 4,
];

/** Float noise below this counts as "on the rung" (0.3333 steps like 0.33). */
const RUNG_TOLERANCE = 0.005;

/**
 * The scale that shows a whole `screenWidth` x `screenHeight` panel inside an
 * `availableWidth` x `availableHeight` area: the tighter axis wins, so the
 * panel keeps its aspect ratio and fills the area, shrinking or magnifying.
 * An unmeasured area (0, as in jsdom or before layout) or a degenerate screen
 * falls back to 1.
 */
export function fitScale(
  availableWidth: number,
  availableHeight: number,
  screenWidth: number,
  screenHeight: number
): number {
  const dims = [availableWidth, availableHeight, screenWidth, screenHeight];
  if (dims.some((d) => !Number.isFinite(d) || d <= 0)) return 1;
  return Math.min(availableWidth / screenWidth, availableHeight / screenHeight);
}

/** Fit width never magnifies past this: a narrow screen in a wide pane is centred instead. */
export const FIT_WIDTH_MAX_SCALE = 2;

/**
 * The scale that draws a `screenWidth` wide panel exactly `availableWidth`
 * wide, whatever its height (the rest scrolls), capped at
 * FIT_WIDTH_MAX_SCALE. An unmeasured area or a degenerate screen falls back
 * to 1.
 */
export function fitWidthScale(availableWidth: number, screenWidth: number): number {
  const dims = [availableWidth, screenWidth];
  if (dims.some((d) => !Number.isFinite(d) || d <= 0)) return 1;
  return Math.min(availableWidth / screenWidth, FIT_WIDTH_MAX_SCALE);
}

/**
 * The next ladder rung above (`direction` 1) or below (-1) `current`. An
 * off-ladder scale (a fit result such as 0.47) steps to the nearest rung in
 * that direction; the ends of the ladder clamp.
 */
export function stepZoom(current: number, direction: 1 | -1): number {
  const first = ZOOM_LADDER[0]!;
  const last = ZOOM_LADDER[ZOOM_LADDER.length - 1]!;
  if (direction > 0) {
    return ZOOM_LADDER.find((rung) => rung > current + RUNG_TOLERANCE) ?? last;
  }
  return [...ZOOM_LADDER].reverse().find((rung) => rung < current - RUNG_TOLERANCE) ?? first;
}

/** Whether `scale` is a usable manual zoom (inside the ladder's range). */
export function isValidScale(scale: unknown): scale is number {
  return (
    typeof scale === 'number' &&
    Number.isFinite(scale) &&
    scale >= ZOOM_LADDER[0]! &&
    scale <= ZOOM_LADDER[ZOOM_LADDER.length - 1]!
  );
}

/** `0.4666` -> `'47%'`. */
export function formatPercent(scale: number): string {
  return `${Math.round(scale * 100)}%`;
}

/** The least and the greatest manual scale: the ends of the ladder. */
export const MIN_SCALE = ZOOM_LADDER[0]!;
export const MAX_SCALE = ZOOM_LADDER[ZOOM_LADDER.length - 1]!;

/** `scale` held between MIN_SCALE and MAX_SCALE. */
export function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

/**
 * How fast a wheel or a pinch zooms: the scale is multiplied by
 * exp(-deltaY × rate), so a 100 px notch of a mouse wheel is about 18 %, and a
 * pinch, which sends many small deltas, zooms smoothly.
 */
export const WHEEL_ZOOM_RATE = 0.002;

/** Pixels per line and per page, for a wheel event that counts in those units. */
const LINE_PX = 16;
const PAGE_PX = 400;

/**
 * The scale after a zooming wheel event (Ctrl or Cmd held, or a trackpad
 * pinch) of `deltaY` in `deltaMode` units: up zooms in, down zooms out,
 * continuously, held within the ladder's ends.
 */
export function wheelScale(current: number, deltaY: number, deltaMode = 0): number {
  const px = deltaMode === 1 ? deltaY * LINE_PX : deltaMode === 2 ? deltaY * PAGE_PX : deltaY;
  return clampScale(current * Math.exp(-px * WHEEL_ZOOM_RATE));
}

/**
 * How far to scroll, along one axis, so the drawing's point `point` (in
 * drawn pixels, unscaled) is back under the pointer: `start` is where the
 * drawing now starts and `pointer` where the pointer is, both from the
 * viewport's edge, after the drawing was scaled to `scale`.
 */
export function anchorShift(start: number, point: number, scale: number, pointer: number): number {
  return start + point * scale - pointer;
}
