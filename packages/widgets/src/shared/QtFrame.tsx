// The edge a Qt QFrame (and caQtDM's caFrame) draws around its children, from
// the shape and shadow the Screen IR's frame declares (QFrame::drawFrame), in
// Qt's default 1 px lines and palette: the IR declares no line width or
// colour. It is drawn under the children and takes no pointer. A scroll
// area's own edge is not a frame shape: see ScrollAreaFrame.

import type { CSSProperties, ReactElement } from 'react';

/** Qt's default palette: the lit and the shaded side of a 3D edge. */
const LIGHT = '#ffffff';
const DARK = '#a0a0a0';
/** The edge of QScrollArea's sunken styled panel. */
const STYLED_EDGE = '#a0a0a0';

type Shadow = 'plain' | 'raised' | 'sunken';

/** QFrame's default lineWidth and midLineWidth, in px. */
const LINE = 1;
const MID = 0;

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
 * The frame of a Group whose `frameShape` is one the Screen IR's frame
 * declares (box, panel, horizontal-line, vertical-line) in its `frameShadow`
 * (plain, the default; raised; sunken); a plain line is in the text colour.
 * No shape, `no-frame` or any other value: null.
 */
export function QtFrame({ props }: { props: Readonly<Record<string, unknown>> }) {
  const shape = props.frameShape;
  const shadow: Shadow =
    props.frameShadow === 'raised' || props.frameShadow === 'sunken' ? props.frameShadow : 'plain';
  const line = LINE;
  const mid = MID;
  const fg = 'currentColor';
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
    case 'horizontal-line':
    case 'vertical-line': {
      const across = shape === 'horizontal-line';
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

/** How far {@link ScrollAreaFrame} reaches in from the box: where the viewport starts. */
export const SCROLL_AREA_FRAME_WIDTH = 1;

/**
 * The edge QScrollArea draws by default, a sunken styled panel: one 1 px
 * line in the palette's shade. The Screen IR's scroll-area declares no frame,
 * so every scroll area draws this one.
 */
export function ScrollAreaFrame() {
  return (
    <div
      aria-hidden
      data-scroll-area-frame
      style={{ ...COVER, border: `${SCROLL_AREA_FRAME_WIDTH}px solid ${STYLED_EDGE}` }}
    />
  );
}
