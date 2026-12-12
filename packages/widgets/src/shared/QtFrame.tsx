// The edge a Qt QFrame (and caQtDM's caFrame) draws around its children, from
// its shape, shadow and line widths (QFrame::drawFrame). It is drawn under
// the children and takes no pointer.

import type { CSSProperties, ReactElement } from 'react';

/** Qt's default palette: the lit and the shaded side of a 3D edge. */
const LIGHT = '#ffffff';
const DARK = '#a0a0a0';
/** The edge a styled panel draws in a raised or sunken frame. */
const STYLED_EDGE = '#a0a0a0';

type Shadow = 'plain' | 'raised' | 'sunken';

/** A non-negative number prop, else `fallback`. */
function width(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

type Shades = { light: string; dark: string };
const DEFAULT_SHADES: Shades = { light: LIGHT, dark: DARK };

/** `#rrggbb` as HSV: hue in degrees, saturation 0..1, value 0..255. */
function hsv(hex: string): { h: number; s: number; v: number } | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (m === null) return null;
  const n = parseInt(m[1]!, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = 60 * (((g - b) / d + 6) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function rgb({ h, s, v }: { h: number; s: number; v: number }): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const [r, g, b] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];
  const hex = (n: number) =>
    Math.round(n + m)
      .toString(16)
      .padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/**
 * The lit and shaded sides of a 3D edge in `color`, as a Qt palette built
 * from one colour has them (QPalette(QColor): light = lighter(150), dark =
 * darker(200)); caQtDM shades a caFrame's and a caInclude's edge so. A colour
 * that is not `#rrggbb` (a CSS variable, `currentColor`) gets Qt's default
 * palette's.
 */
export function qtShades(color: string | undefined): Shades {
  const c = color === undefined ? null : hsv(color);
  if (c === null) return DEFAULT_SHADES;
  // QColor::lighter: the value grows; past white the saturation gives way.
  let v = c.v * 1.5;
  let s = c.s;
  if (v > 255) {
    s = Math.max(0, s - (v - 255) / 255);
    v = 255;
  }
  return { light: rgb({ h: c.h, s, v }), dark: rgb({ ...c, v: c.v / 2 }) };
}

/**
 * `color` darkened as QColor::darker(`factor`) darkens it (the value divided
 * by factor / 100), or undefined for a colour that is not `#rrggbb`.
 */
export function qtDarker(color: string, factor: number): string | undefined {
  const c = hsv(color);
  return c === null ? undefined : rgb({ ...c, v: (c.v * 100) / factor });
}

/** A border of `w` px: lit above and left, shaded below and right (raised), or the reverse. */
function bevel(w: number, raised: boolean, shades: Shades): CSSProperties {
  const [topLeft, bottomRight] = raised ? [shades.light, shades.dark] : [shades.dark, shades.light];
  return {
    borderStyle: 'solid',
    borderWidth: w,
    borderTopColor: topLeft,
    borderLeftColor: topLeft,
    borderBottomColor: bottomRight,
    borderRightColor: bottomRight,
  };
}

const COVER: CSSProperties = {
  position: 'absolute',
  inset: 0,
  boxSizing: 'border-box',
  pointerEvents: 'none',
};

/**
 * The frame of a Group whose props name a Qt frame shape (`frameShape`:
 * box, panel, win-panel, styled-panel, h-line, v-line), with `frameShadow`
 * (plain, the default; raised; sunken), `frameLineWidth` (default 1),
 * `frameMidLineWidth` (default 0) and `frameColor` (a plain frame's line,
 * default the text colour). No shape, `no-frame` or an unknown one: null.
 */
export function QtFrame({ props }: { props: Readonly<Record<string, unknown>> }) {
  const shape = props.frameShape;
  const shadow: Shadow =
    props.frameShadow === 'raised' || props.frameShadow === 'sunken' ? props.frameShadow : 'plain';
  const line = width(props.frameLineWidth, 1);
  const mid = width(props.frameMidLineWidth, 0);
  const fg =
    typeof props.frameColor === 'string' && props.frameColor !== ''
      ? props.frameColor
      : 'currentColor';
  const plain: CSSProperties = { border: `${line}px solid ${fg}` };
  const raised = shadow === 'raised';
  const shades = qtShades(typeof props.frameColor === 'string' ? props.frameColor : undefined);

  const edge = (style: CSSProperties, inner?: ReactElement) => (
    <div aria-hidden data-frame-shape={String(shape)} style={{ ...COVER, ...style }}>
      {inner}
    </div>
  );

  switch (shape) {
    case 'box':
      if (shadow === 'plain') return edge(plain);
      // An etched edge: one bevel around the reverse one, midLineWidth apart.
      return edge(
        { ...bevel(line, raised, shades), padding: mid },
        <div
          style={{
            width: '100%',
            height: '100%',
            boxSizing: 'border-box',
            ...bevel(line, !raised, shades),
          }}
        />
      );
    case 'panel':
      return edge(shadow === 'plain' ? plain : bevel(line, raised, shades));
    case 'win-panel':
      // Always 2 px, whatever the line width.
      return edge(shadow === 'plain' ? { border: `2px solid ${fg}` } : bevel(2, raised, shades));
    case 'styled-panel':
      return edge(shadow === 'plain' ? plain : { border: `1px solid ${STYLED_EDGE}` });
    case 'h-line':
    case 'v-line': {
      const across = shape === 'h-line';
      // A plain line is lineWidth thick; a raised or sunken one is two
      // lineWidth lines, shaded and lit, midLineWidth apart.
      const thick = shadow === 'plain' ? line : 2 * line + mid;
      const [first, second] = raised ? [shades.light, shades.dark] : [shades.dark, shades.light];
      const along: CSSProperties = across
        ? { left: 0, right: 0, top: '50%', height: thick, marginTop: -thick / 2 }
        : { top: 0, bottom: 0, left: '50%', width: thick, marginLeft: -thick / 2 };
      const strokes: CSSProperties =
        shadow === 'plain'
          ? across
            ? { borderTop: `${line}px solid ${fg}` }
            : { borderLeft: `${line}px solid ${fg}` }
          : across
            ? {
                borderTop: `${line}px solid ${first}`,
                borderBottom: `${line}px solid ${second}`,
              }
            : {
                borderLeft: `${line}px solid ${first}`,
                borderRight: `${line}px solid ${second}`,
              };
      return (
        <div
          aria-hidden
          data-frame-shape={shape}
          style={{
            position: 'absolute',
            boxSizing: 'border-box',
            pointerEvents: 'none',
            ...along,
            ...strokes,
          }}
        />
      );
    }
    default:
      return null;
  }
}

/**
 * How far the edge {@link QtFrame} draws for `props` reaches in from the box
 * (QFrame::frameWidth): where a viewport inside the frame starts.
 */
export function qtFrameWidth(props: Readonly<Record<string, unknown>>): number {
  const shaded = props.frameShadow === 'raised' || props.frameShadow === 'sunken';
  const line = width(props.frameLineWidth, 1);
  switch (props.frameShape) {
    case 'box':
      return shaded ? 2 * line + width(props.frameMidLineWidth, 0) : line;
    case 'panel':
      return line;
    case 'win-panel':
      return 2;
    case 'styled-panel':
      return shaded ? 1 : line;
    default:
      return 0;
  }
}
