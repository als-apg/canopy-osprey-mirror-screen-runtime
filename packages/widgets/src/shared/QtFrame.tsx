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

/** A border of `w` px: lit above and left, shaded below and right (raised), or the reverse. */
function bevel(w: number, raised: boolean): CSSProperties {
  const [topLeft, bottomRight] = raised ? [LIGHT, DARK] : [DARK, LIGHT];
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
        { ...bevel(line, raised), padding: mid },
        <div
          style={{
            width: '100%',
            height: '100%',
            boxSizing: 'border-box',
            ...bevel(line, !raised),
          }}
        />
      );
    case 'panel':
      return edge(shadow === 'plain' ? plain : bevel(line, raised));
    case 'win-panel':
      // Always 2 px, whatever the line width.
      return edge(shadow === 'plain' ? { border: `2px solid ${fg}` } : bevel(2, raised));
    case 'styled-panel':
      return edge(shadow === 'plain' ? plain : { border: `1px solid ${STYLED_EDGE}` });
    case 'h-line':
    case 'v-line': {
      const across = shape === 'h-line';
      // A plain line is lineWidth thick; a raised or sunken one is two
      // lineWidth lines, shaded and lit, midLineWidth apart.
      const thick = shadow === 'plain' ? line : 2 * line + mid;
      const [first, second] = raised ? [LIGHT, DARK] : [DARK, LIGHT];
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
