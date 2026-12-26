// caCamera's chrome outside the picture (`cacamera.cpp:591-790`) and the ROI
// marker geometry drawn over it (`imagewidget.cpp:211-432`).
//
// When `simpleView` is false caQtDM puts a values bar above the image
// (" Min: " [field] " Max: " [field] " Auto: " [box] " x/y/z: " readout) and a
// zoom column to its right (zoom in, a 0..120 slider, zoom out, the scale).
// Its colour bar is created hidden (`cacamera.cpp:741`) and the mode combo
// boxes are not in the `live-image` contract, so neither is drawn. The Min and
// Max fields and the Auto box are local to the widget: they change the levels
// this camera draws with and write nothing.

import type { CSSProperties, ReactNode, RefObject } from 'react';

/** Height of the values bar (10 pt labels and line edits in a row). */
export const VALUES_BAR_HEIGHT = 22;
/** Width of the zoom column (`zoomValue->setFixedWidth(60)`, `cacamera.cpp:737`). */
export const ZOOM_COLUMN_WIDTH = 60;
/** caQtDM's margin between the image and the chrome (`- 4`, `cacamera.cpp:1009-1018`). */
export const CHROME_GAP = 4;

/** The zoom slider's initial position, scale 1 (`m_zoom_value = 52`, `cacamera.cpp:74`). */
export const ZOOM_DEFAULT = 52;
/** The zoom slider's range (`cacamera.cpp:731-732`). */
const ZOOM_MIN = 0;
const ZOOM_MAX = 120;

/** The scale of a zoom slider position: 2^((v − 52) / 13), at most 32 (`cacamera.cpp:826-827`). */
export function zoomScale(slider: number): number {
  return Math.min(Math.pow(2, (slider - ZOOM_DEFAULT) / 13), 32);
}

/**
 * The slider position caQtDM shows for a fitted scale,
 * `(int)(13 log2(scale) + 52)` (`cacamera.cpp:1012`), held in the slider's range.
 */
export function zoomSliderFor(scale: number): number {
  if (!(scale > 0)) return ZOOM_MIN;
  const v = Math.trunc(13 * Math.log2(scale) + ZOOM_DEFAULT);
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v));
}

/** The scale label, `QString::number(scale, 'f', 3)`. */
export function zoomText(scale: number): string {
  return Number.isFinite(scale) ? scale.toFixed(3) : '';
}

/** `QString::toInt`: an integer in the text, else 0. */
export function qtToInt(text: string): number {
  return /^\s*[+-]?\d+\s*$/.test(text) ? Number.parseInt(text, 10) : 0;
}

/** Qt's `qRound`. */
export function qRound(d: number): number {
  return d >= 0 ? Math.trunc(d + 0.5) : Math.trunc(d - 0.5);
}

/**
 * The x/y/z readout (`cacamera.cpp:532-576`): "(x,y,z)" with the raw sample
 * under the pointer as an integer when the camera draws `mono`, "(x,y)" for
 * other modes or a negative sample, and "invalid" outside the image.
 * `x`, `y` are image pixels (pointer offset ÷ display scale).
 */
export function readoutText(
  x: number,
  y: number,
  frame: { readonly data: ArrayLike<number>; readonly width: number; readonly height: number },
  mono: boolean
): string {
  const ix = Math.trunc(x);
  const iy = Math.trunc(y);
  if (!mono) return `(${ix},${iy})`;
  const index = iy * frame.width + ix;
  const inside = x >= 0 && y >= 0 && x < frame.width && y < frame.height;
  if (!inside || index >= frame.data.length) return 'invalid';
  const z = Math.trunc(Number(frame.data[index]));
  return z >= 0 ? `(${ix},${iy},${z})` : `(${ix},${iy})`;
}

// --- ROI markers (imagewidget.cpp:211-432) ---

/** caQtDM's ROI types as the `live-image` contract names them (`cacamera.h:101-110`). */
type RoiType = 'none' | 'point' | 'corners' | 'upper-left-lower-right' | 'center-size';
/** caQtDM's ROI marker types (`cacamera.h:120-128`). */
type RoiMarker = 'box' | 'box-crosshairs' | 'line' | 'arrow';

/** Every {@link RoiType}, in the contract's order. */
export const ROI_TYPES: readonly RoiType[] = [
  'none',
  'point',
  'corners',
  'upper-left-lower-right',
  'center-size',
];
/** Every {@link RoiMarker}, in the contract's order. */
export const ROI_MARKERS: readonly RoiMarker[] = ['box', 'box-crosshairs', 'line', 'arrow'];

/** The `roi*Type` prop, `none` when absent or unknown (caQtDM's default). */
export function roiType(v: unknown): RoiType {
  return ROI_TYPES.includes(v as RoiType) ? (v as RoiType) : 'none';
}
/** The `roi*Marker` prop, `box` when absent or unknown (caQtDM's default). */
export function roiMarker(v: unknown): RoiMarker {
  return ROI_MARKERS.includes(v as RoiMarker) ? (v as RoiMarker) : 'box';
}

/** One stroke of a marker, in display pixels. */
type MarkerShape =
  | {
      readonly kind: 'line';
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
    }
  | {
      readonly kind: 'rect';
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
    }
  | { readonly kind: 'polygon'; readonly points: readonly (readonly [number, number])[] };

type Point = readonly [number, number];

/** caQtDM's arrow head (`imagewidget.cpp:66-84`), with its `Pi = 3.14`. */
function arrowHead(p1: Point, p2: Point, size: number): Point[] {
  const Pi = 3.14;
  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  let angle = Math.acos(dx / Math.hypot(dx, dy));
  if (dy >= 0) angle = Pi * 2 - angle;
  const a1: Point = [
    p1[0] + Math.sin(angle + Pi / 3) * size,
    p1[1] + Math.cos(angle + Pi / 3) * size,
  ];
  const a2: Point = [
    p1[0] + Math.sin(angle + Pi - Pi / 3) * size,
    p1[1] + Math.cos(angle + Pi - Pi / 3) * size,
  ];
  return [p1, a1, a2, p1];
}

function lineOrArrow(
  marker: 'line' | 'arrow',
  p1: Point,
  p2: Point,
  headBase: number
): MarkerShape {
  const points: Point[] = [p1, p2];
  if (marker === 'arrow') {
    const size = qRound(Math.sqrt(0.5 * headBase));
    points.push(...arrowHead(p1, p2, size), ...arrowHead(p2, p1, size));
  }
  return { kind: 'polygon', points };
}

/** What a marker is drawn from. */
export interface MarkerInput {
  readonly type: RoiType;
  readonly marker: RoiMarker;
  /** The four values in display pixels, already `qRound`ed (x, y, w/x2, h/y2). */
  readonly values: readonly number[];
  /** Which of the four values are present. */
  readonly present: readonly boolean[];
  /** The image's drawn size in display pixels (the full-length crosshair lines). */
  readonly drawnWidth: number;
  readonly drawnHeight: number;
  /** The image's own size in pixels (caQtDM's arrow-head base for `corners`, `center-size`). */
  readonly imageWidth: number;
  readonly imageHeight: number;
}

/**
 * The strokes of one ROI marker, per type and marker as caQtDM's
 * `ImageWidget::paintEvent` draws them, including its skips (a box of 1 px or
 * less, a box whose corner is at 1 px or less).
 */
export function markerShapes(input: MarkerInput): MarkerShape[] {
  const { type, marker, present: p } = input;
  const v = input.values;
  const fullV = (x: number): MarkerShape => ({
    kind: 'line',
    x1: x,
    y1: 0,
    x2: x,
    y2: input.drawnHeight,
  });
  const fullH = (y: number): MarkerShape => ({
    kind: 'line',
    x1: 0,
    y1: y,
    x2: input.drawnWidth,
    y2: y,
  });
  const all = p[0] && p[1] && p[2] && p[3];
  const out: MarkerShape[] = [];
  switch (type) {
    case 'none':
      return out;
    case 'point':
      if (!p[0] || !p[1]) return out;
      return [fullV(v[0]!), fullH(v[1]!)];
    case 'corners': {
      if (!all) return out;
      const xnew = Math.trunc((v[0]! + v[2]!) / 2);
      const ynew = Math.trunc((v[1]! + v[3]!) / 2);
      if (marker === 'box' || marker === 'box-crosshairs') {
        if (marker === 'box-crosshairs') out.push(fullV(xnew), fullH(ynew));
        const x = Math.min(v[0]!, v[2]!);
        const y = Math.min(v[1]!, v[3]!);
        out.push({ kind: 'rect', x, y, w: Math.abs(v[2]! - v[0]!), h: Math.abs(v[3]! - v[1]!) });
        return out;
      }
      const base = Math.min(input.imageWidth, input.imageHeight);
      return [lineOrArrow(marker, [v[0]!, v[1]!], [v[2]!, v[3]!], base)];
    }
    case 'upper-left-lower-right': {
      if (!all) return out;
      const xnew = Math.trunc((v[0]! + v[2]!) / 2);
      const ynew = Math.trunc((v[1]! + v[3]!) / 2);
      const width = Math.abs(v[0]! - v[2]!);
      const height = Math.abs(v[1]! - v[3]!);
      if (marker === 'box' || marker === 'box-crosshairs') {
        if (marker === 'box-crosshairs') out.push(fullV(xnew), fullH(ynew));
        if (width <= 1 || height <= 1) return out;
        out.push({ kind: 'rect', x: v[0]!, y: v[1]!, w: width, h: height });
        return out;
      }
      return [lineOrArrow(marker, [v[0]!, v[1]!], [v[2]!, v[3]!], Math.min(width, height))];
    }
    case 'center-size': {
      const halfW = Math.trunc(v[2]! / 2);
      const halfH = Math.trunc(v[3]! / 2);
      const cornerShown = all && v[0]! - halfW > 1 && v[1]! - halfH > 1;
      if (marker === 'box' || marker === 'box-crosshairs') {
        if (marker === 'box-crosshairs') {
          if (!p[0] || !p[1]) return out;
          out.push(fullV(v[0]!), fullH(v[1]!));
        }
        if (cornerShown)
          out.push({ kind: 'rect', x: v[0]! - halfW, y: v[1]! - halfH, w: v[2]!, h: v[3]! });
        return out;
      }
      if (!cornerShown) return out;
      const base = Math.min(input.imageWidth, input.imageHeight);
      return [
        lineOrArrow(marker, [v[0]! - halfW, v[1]! - halfH], [v[0]! + halfW, v[1]! + halfH], base),
      ];
    }
  }
}

/**
 * The read ROI's values in display pixels, or null when caQtDM hides the read
 * marker (`imagewidget.cpp:211-221`): the first value missing, or the
 * read x or y at or below 0 once scaled.
 */
export function readMarkerValues(
  raw: readonly (number | null)[],
  scale: number
): { values: number[]; present: boolean[] } | null {
  const present = [0, 1, 2, 3].map((i) => raw[i] !== null && raw[i] !== undefined);
  const geo = [0, 1, 2, 3].map((i) => (present[i] ? raw[i]! * scale : 0));
  if (!present[0] || geo[1]! <= 0 || geo[0]! <= 0) return null;
  return { values: geo.map(qRound), present };
}

/** An SVG overlay of marker strokes, sized to the drawn image. */
export function MarkerOverlay({
  shapes,
  color,
  width,
  height,
  name,
}: {
  shapes: readonly MarkerShape[];
  color: string;
  width: number;
  height: number;
  name: string;
}) {
  return (
    <svg
      data-roi-marker={name}
      width={width}
      height={height}
      style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}
    >
      {shapes.map((s, i) => {
        const stroke = { stroke: color, strokeWidth: 2, fill: 'none' };
        if (s.kind === 'line') {
          return (
            <line key={i} data-shape="line" x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} {...stroke} />
          );
        }
        if (s.kind === 'rect') {
          return (
            <rect key={i} data-shape="rect" x={s.x} y={s.y} width={s.w} height={s.h} {...stroke} />
          );
        }
        return (
          <polygon
            key={i}
            data-shape="polygon"
            points={s.points.map(([x, y]) => `${x},${y}`).join(' ')}
            {...stroke}
          />
        );
      })}
    </svg>
  );
}

// --- the values bar and the zoom column ---

const chromeFont: CSSProperties = { fontSize: '10pt', lineHeight: `${VALUES_BAR_HEIGHT}px` };
const fieldStyle: CSSProperties = {
  width: 52,
  height: VALUES_BAR_HEIGHT - 4,
  fontSize: '10pt',
  padding: '0 2px',
  boxSizing: 'border-box',
};

/** The values bar: Min, Max, Auto and the x/y/z readout. */
export function ValuesBar({
  minRef,
  maxRef,
  auto,
  onAuto,
  onLevelEdit,
  readout,
}: {
  /** The Min field; the camera writes its text while Auto is on or a level channel updates. */
  minRef: RefObject<HTMLInputElement | null>;
  maxRef: RefObject<HTMLInputElement | null>;
  auto: boolean;
  onAuto(auto: boolean): void;
  /** Called when the user edits Min or Max. */
  onLevelEdit(): void;
  readout: string;
}) {
  const label = (text: string): ReactNode => (
    <span style={{ ...chromeFont, whiteSpace: 'pre' }}>{text}</span>
  );
  return (
    <div
      data-live-image-values=""
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 2,
        height: VALUES_BAR_HEIGHT,
        overflow: 'hidden',
        whiteSpace: 'nowrap',
      }}
    >
      {label(' Min: ')}
      <input
        ref={minRef}
        data-level="min"
        aria-label="Min"
        type="text"
        defaultValue=""
        onInput={onLevelEdit}
        style={fieldStyle}
      />
      {label(' Max: ')}
      <input
        ref={maxRef}
        data-level="max"
        aria-label="Max"
        type="text"
        defaultValue=""
        onInput={onLevelEdit}
        style={fieldStyle}
      />
      {label(' Auto: ')}
      <input
        data-level="auto"
        aria-label="Auto"
        type="checkbox"
        checked={auto}
        onChange={(e) => onAuto(e.currentTarget.checked)}
        style={{ margin: 0 }}
      />
      {label(' x/y/z: ')}
      <span data-readout="" style={{ ...chromeFont, whiteSpace: 'pre' }}>
        {readout}
      </span>
    </div>
  );
}

const zoomButton: CSSProperties = {
  width: 24,
  height: 24,
  padding: 0,
  fontSize: 14,
  lineHeight: '20px',
};

/** The zoom column: zoom in, the slider, zoom out and the scale. */
export function ZoomColumn({
  slider,
  scale,
  onZoom,
  height,
}: {
  slider: number;
  scale: number;
  onZoom(slider: number): void;
  height: number;
}) {
  const step = (d: number) => onZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, slider + d)));
  const sliderLength = Math.max(0, height - 2 * 24 - VALUES_BAR_HEIGHT - 8);
  return (
    <div
      data-live-image-zoom=""
      style={{
        width: ZOOM_COLUMN_WIDTH,
        height,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 2,
        overflow: 'hidden',
      }}
    >
      <button
        type="button"
        aria-label="Zoom in"
        data-zoom="in"
        style={zoomButton}
        onClick={() => step(1)}
      >
        +
      </button>
      <input
        type="range"
        aria-label="Zoom"
        data-zoom="slider"
        min={ZOOM_MIN}
        max={ZOOM_MAX}
        step={1}
        value={slider}
        onChange={(e) => onZoom(Number(e.currentTarget.value))}
        style={{
          writingMode: 'vertical-lr',
          direction: 'rtl',
          width: 20,
          height: sliderLength,
          margin: 0,
        }}
      />
      <button
        type="button"
        aria-label="Zoom out"
        data-zoom="out"
        style={zoomButton}
        onClick={() => step(-1)}
      >
        −
      </button>
      <span
        data-zoom="value"
        style={{ ...chromeFont, width: ZOOM_COLUMN_WIDTH, textAlign: 'center' }}
      >
        {zoomText(scale)}
      </span>
    </div>
  );
}
