// The edge a Qt QFrame (and caQtDM's caFrame) draws around its children, from
// the shape, shadow, line widths and edge colour the Screen IR's frame
// declares, as QFrame::drawFrame draws them (QCommonStyle's CE_ShapedFrame),
// and the frame's fill under it. Without a line width or colour it is Qt's
// default 1 px lines and palette. It is drawn under the children and takes no
// pointer. A scroll area's own edge is not a frame shape: see ScrollAreaFrame.

import type { CSSProperties, ReactElement } from 'react';
import { parseRgbColor, qtShade, rgbCss, type Rgb } from './qtColor.js';
import { styleProp } from './styleProp.js';

/** Qt's default palette: the lit and the shaded side of a 3D edge. */
const LIGHT = '#ffffff';
const DARK = '#a0a0a0';
/** The default palette's mid shade (a raised or sunken frame's middle line), midlight and shadow. */
const MID = '#b8b8b8';
const MIDLIGHT = '#cacaca';
const SHADOW = '#767676';
/**
 * The edge of a styled panel (a styled-panel frame and QScrollArea's sunken one): Fusion's PE_Frame
 * draws it as one line in its outline (window.darker(140)) lighter(108): #efefef -> #ababab -> #b8b8b8,
 * qfusionstyle.cpp:601-614,
 * so it is the same grey as a framed widget's mid line.
 */
const STYLED_EDGE = '#b8b8b8';

type Shadow = 'plain' | 'raised' | 'sunken';

/** QFrame's default lineWidth and midLineWidth, in px. */
const LINE = 1;
const MID_LINE = 0;
/** A WinPanel is always 2 px: QFrame ignores its line widths. */
const WIN_PANEL = 2;

/** The shades a raised or sunken edge is drawn in. */
interface Shades {
  light: string;
  dark: string;
  midlight: string;
  shadow: string;
}

const DEFAULT_SHADES: Shades = { light: LIGHT, dark: DARK, midlight: MIDLIGHT, shadow: SHADOW };

/**
 * The shades a palette built from `color` has, as caFrame's does: light is
 * the colour lightened 150%, dark darkened 200%, midlight halfway between
 * the colour and light, and the shadow black. Null when `color` is not a
 * colour this can shade, so the default bevels stay.
 */
function frameShades(color: string): Shades | null {
  const rgb = parseRgbColor(color);
  if (rgb === null) return null;
  const light = qtShade(rgb, true, 150);
  const midlight = rgb.map((c, i) => Math.floor((c + light[i]!) / 2)) as unknown as Rgb;
  return {
    light: rgbCss(light),
    dark: rgbCss(qtShade(rgb, false, 200)),
    midlight: rgbCss(midlight),
    shadow: 'rgb(0, 0, 0)',
  };
}

/** A border of `w` px: `topLeft` above and left, `bottomRight` below and right. */
function edges(w: number, topLeft: string, bottomRight: string): CSSProperties {
  return {
    borderStyle: 'solid',
    borderWidth: w,
    borderTopColor: topLeft,
    borderLeftColor: topLeft,
    borderBottomColor: bottomRight,
    borderRightColor: bottomRight,
  };
}

/** A border of `w` px: lit above and left, shaded below and right (raised), or the reverse. */
function bevel(w: number, raised: boolean, { light, dark }: Shades): CSSProperties {
  return raised ? edges(w, light, dark) : edges(w, dark, light);
}

const COVER: CSSProperties = {
  position: 'absolute',
  inset: 0,
  boxSizing: 'border-box',
  pointerEvents: 'none',
};

/** A width prop in px: a finite number at least 0, else `fallback`. */
function width(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback;
}

/**
 * The frame of a Group whose `frameShape` is one the Screen IR's frame
 * declares (box, panel, styled-panel, win-panel, horizontal-line,
 * vertical-line) in its `frameShadow` (plain, the default; raised; sunken),
 * `frameLineWidth` and `frameMidLineWidth` px wide (1 and 0 by default).
 * A plain edge is in `frameLineColor`, else the text colour; a raised or
 * sunken one in the shades `frameLineColor` derives, else Qt's default
 * palette. `frameFill` fills the whole box under the edge, whatever the shape.
 * No shape, `no-frame` or any other value draws no edge.
 */
export function QtFrame({ props }: { props: Readonly<Record<string, unknown>> }) {
  const fill = styleProp(props.frameFill);
  const edge = frameEdge(props);
  if (fill === undefined) return edge;
  return (
    <>
      <div aria-hidden data-frame-fill style={{ ...COVER, backgroundColor: fill }} />
      {edge}
    </>
  );
}

function frameEdge(props: Readonly<Record<string, unknown>>): ReactElement | null {
  const shape = props.frameShape;
  const shadow: Shadow =
    props.frameShadow === 'raised' || props.frameShadow === 'sunken' ? props.frameShadow : 'plain';
  const line = width(props.frameLineWidth, LINE);
  const mid = width(props.frameMidLineWidth, MID_LINE);
  const lineColor = styleProp(props.frameLineColor);
  const fg = lineColor ?? 'currentColor';
  const shades = (lineColor !== undefined ? frameShades(lineColor) : null) ?? DEFAULT_SHADES;
  const plain = (w: number): CSSProperties => edges(w, fg, fg);
  const raised = shadow === 'raised';

  const edge = (style: CSSProperties, inner?: ReactElement) => (
    <div aria-hidden data-frame-shape={String(shape)} style={{ ...COVER, ...style }}>
      {inner}
    </div>
  );
  /** A box inside the edge, `style` drawn at its border. */
  const inside = (style: CSSProperties) => (
    <div style={{ width: '100%', height: '100%', boxSizing: 'border-box', ...style }} />
  );

  switch (shape) {
    case 'box':
      if (shadow === 'plain') return edge(plain(line));
      // qDrawShadeRect: one bevel around the reverse one, with midLineWidth
      // px of the mid shade between them.
      return edge(
        { ...bevel(line, raised, shades), padding: mid },
        inside({
          ...bevel(line, !raised, shades),
          ...(mid > 0 ? { boxShadow: `0 0 0 ${mid}px ${MID}` } : {}),
        })
      );
    case 'panel':
      return edge(shadow === 'plain' ? plain(line) : bevel(line, raised, shades));
    case 'styled-panel':
      // The style's own panel (PE_Frame): one 1 px line, in the edge colour
      // or the palette's shade.
      return edge(edges(1, lineColor ?? STYLED_EDGE, lineColor ?? STYLED_EDGE));
    case 'win-panel': {
      if (shadow === 'plain') return edge(plain(WIN_PANEL));
      // qDrawWinPanel: two 1 px bevels.
      const { light, dark, midlight, shadow: black } = shades;
      return raised
        ? edge(edges(1, light, black), inside(edges(1, midlight, dark)))
        : edge(edges(1, dark, light), inside(edges(1, black, midlight)));
    }
    case 'horizontal-line':
    case 'vertical-line': {
      const across = shape === 'horizontal-line';
      // A plain line is lineWidth thick; a raised or sunken one is two
      // lineWidth lines, shaded and lit, with midLineWidth px of the mid
      // shade between them (qDrawShadeLine).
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
          : {
              ...(across
                ? {
                    borderTop: `${line}px solid ${first}`,
                    borderBottom: `${line}px solid ${second}`,
                  }
                : {
                    borderLeft: `${line}px solid ${first}`,
                    borderRight: `${line}px solid ${second}`,
                  }),
              ...(mid > 0 ? { backgroundColor: MID, backgroundClip: 'content-box' } : {}),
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
