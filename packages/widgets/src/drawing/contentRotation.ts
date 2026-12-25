// `contentRotation`: the drawing of an image or a shape turned clockwise
// inside its unchanged box and clipped to it, as caQtDM draws `tiltAngle`.
// The box itself does not turn; that is the renderer's undeclared wrapper
// `rotation`, which is separate and left alone.
//
// - An image turns about caQtDM's pivot (caimage.cpp renderFrame): the point
//   half the source image's height from its top-left corner on both axes, in
//   source pixels, mapped into the box with the image. That is the centre for
//   a square image.
// - A shape's turned outline is scaled down uniformly to fit the box and
//   centred in it (cagraphics.cpp rotateObject). The line width is kept: the
//   outline is scaled, the stroke is not.

export interface Point {
  x: number;
  y: number;
}

/**
 * The turn `props.contentRotation` asks for, in degrees clockwise within
 * (0, 360), or 0 when there is none: absent, not a finite number, or a whole
 * number of turns. 0 means "draw as without the field".
 */
export function readContentRotation(props: Record<string, unknown>): number {
  const value = props.contentRotation;
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return ((value % 360) + 360) % 360;
}

/** A number for an SVG or CSS transform: rounded, so float noise stays out. */
function num(value: number): string {
  const rounded = Math.round(value * 1e6) / 1e6;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** The uniform factor that fits a `bw`×`bh` outline into `w`×`h`, never above 1. */
function fitScale(bw: number, bh: number, w: number, h: number): number {
  let scale = 1;
  if (bw > 0) scale = Math.min(scale, w / bw);
  if (bh > 0) scale = Math.min(scale, h / bh);
  return Math.max(scale, 0);
}

/**
 * `points` (box coordinates) turned `degrees` clockwise, scaled down to fit
 * the box less the line width, and centred in the box. The points are moved,
 * not the stroke, so the line width and any arrowheads keep their size.
 */
export function turnPoints(
  points: readonly Point[],
  degrees: number,
  width: number,
  height: number,
  lineWidth: number
): Point[] {
  if (points.length === 0) return [];
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const turned = points.map((p) => ({ x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos }));
  const xs = turned.map((p) => p.x);
  const ys = turned.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const bw = Math.max(...xs) - minX;
  const bh = Math.max(...ys) - minY;
  const scale = fitScale(bw, bh, Math.max(width - lineWidth, 0), Math.max(height - lineWidth, 0));
  const cx = minX + bw / 2;
  const cy = minY + bh / 2;
  return turned.map((p) => ({
    x: scale * (p.x - cx) + width / 2,
    y: scale * (p.y - cy) + height / 2,
  }));
}

/**
 * The SVG `transform` that turns a rectangle or an ellipse drawn centred in
 * the box (inset by half the line width on each side) `degrees` clockwise,
 * scaled down to fit the box and centred. Pair it with
 * `vector-effect="non-scaling-stroke"` so the line width is kept.
 */
export function turnedShapeTransform(
  shape: 'rect' | 'ellipse',
  degrees: number,
  width: number,
  height: number,
  lineWidth: number
): string {
  const w = Math.max(width - lineWidth, 0);
  const h = Math.max(height - lineWidth, 0);
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  let bw: number;
  let bh: number;
  if (shape === 'rect') {
    bw = w * cos + h * sin;
    bh = w * sin + h * cos;
  } else {
    // The bounding box of an ellipse with half-axes w/2, h/2 turned by rad.
    bw = 2 * Math.hypot((w / 2) * cos, (h / 2) * sin);
    bh = 2 * Math.hypot((w / 2) * sin, (h / 2) * cos);
  }
  const scale = fitScale(bw, bh, w, h);
  const cx = width / 2;
  const cy = height / 2;
  return (
    `translate(${num(cx)} ${num(cy)}) scale(${num(scale)}) ` +
    `rotate(${num(degrees)}) translate(${num(-cx)} ${num(-cy)})`
  );
}

/** How a CSS `object-fit` maps the source image into the box. */
function fitMapping(
  fit: string,
  box: { width: number; height: number },
  source: { width: number; height: number }
): { kx: number; ky: number; ox: number; oy: number } {
  const sx = box.width / source.width;
  const sy = box.height / source.height;
  let kx: number;
  let ky: number;
  switch (fit) {
    case 'fill':
      return { kx: sx, ky: sy, ox: 0, oy: 0 };
    case 'cover':
      kx = ky = Math.max(sx, sy);
      break;
    case 'none':
      kx = ky = 1;
      break;
    default: // contain
      kx = ky = Math.min(sx, sy);
  }
  // object-position's default, 50% 50%: the image centred in the box.
  return {
    kx,
    ky,
    ox: (box.width - source.width * kx) / 2,
    oy: (box.height - source.height * ky) / 2,
  };
}

/**
 * The CSS `transform` (with `transform-origin: 0 0`) for an `<img>` laid out
 * at its natural `source` size at the box's top-left: placed and scaled as
 * `fit` would draw it, and turned `degrees` clockwise about caQtDM's pivot
 * in source pixels. As in caQtDM, the turn happens in source pixels and the
 * scale after it.
 */
export function turnedImageTransform(
  degrees: number,
  fit: string,
  box: { width: number; height: number },
  source: { width: number; height: number }
): string {
  const { kx, ky, ox, oy } = fitMapping(fit, box, source);
  const pivot = source.height / 2;
  return (
    `translate(${num(ox)}px, ${num(oy)}px) scale(${num(kx)}, ${num(ky)}) ` +
    `translate(${num(pivot)}px, ${num(pivot)}px) rotate(${num(degrees)}deg) ` +
    `translate(${num(-pivot)}px, ${num(-pivot)}px)`
  );
}
