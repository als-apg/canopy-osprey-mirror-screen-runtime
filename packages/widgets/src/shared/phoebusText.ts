// Text laid out as a Phoebus (JavaFX) label lays it out: lines of the font's
// line height, wrapped at the box when the widget wraps its words. A wrapping
// text keeps only the lines that fit the box whole (JavaFX's
// computeClippedWrappedText cuts the text at the line under the box's bottom
// edge); a text that does not wrap keeps all its authored lines, and its
// pixels are clipped at the box (LabeledSkinBase's text clip). The lines are
// placed by the widget's alignment.

import type { CSSProperties } from 'react';

/**
 * The line height of Liberation Sans, Phoebus's default family, per px of font
 * size: (ascent + descent + line gap) / units per em = (1854 + 434 + 67) / 2048.
 */
export const PHOEBUS_LINE_HEIGHT = 1.15;

export type VerticalAlign = 'top' | 'middle' | 'bottom';

/** The flex alignment that places a block at the top, middle or bottom of its box. */
export const FLEX_VERTICAL: Readonly<Record<VerticalAlign, 'flex-start' | 'center' | 'flex-end'>> =
  {
    top: 'flex-start',
    middle: 'center',
    bottom: 'flex-end',
  };

/** The IR's `valign`, else `fallback`. */
export function verticalAlign(value: unknown, fallback: VerticalAlign): VerticalAlign {
  return value === 'top' || value === 'middle' || value === 'bottom' ? value : fallback;
}

/** The px height of one line at `fontSize`. */
export function phoebusLineHeight(fontSize: number): number {
  return Math.round(fontSize * PHOEBUS_LINE_HEIGHT * 100) / 100;
}

/**
 * The style of a text block in a box `boxHeight` px high: its lines at the
 * Phoebus line height, and its words wrapped where the box ends when `wrap` is
 * set. A wrapping text is cut after the last line that fits whole; a text that
 * does not wrap is clipped at the box's height, so a line partly below the box
 * still shows its upper part. Either way at least one line is kept (JavaFX
 * keeps a text whole in a box lower than a line); the widget's box clips it.
 * A wrapping word too long for the box breaks at the character where the box ends and
 * goes on on the next line, as JavaFX's text layout breaks a line with no
 * break opportunity, so a one-line box shows the characters that fit whole; a
 * line that does not wrap is cut at the box's edge.
 */
export function phoebusTextBlock(
  boxHeight: number,
  fontSize: number,
  wrap: boolean
): CSSProperties {
  const line = phoebusLineHeight(fontSize);
  const height = wrap ? Math.max(1, Math.floor(boxHeight / line)) * line : boxHeight;
  return {
    lineHeight: `${line}px`,
    maxHeight: Math.max(line, height),
    overflow: 'hidden',
    whiteSpace: wrap ? 'pre-wrap' : 'pre',
    ...(wrap ? { overflowWrap: 'anywhere' as const } : {}),
    textOverflow: 'clip',
    minWidth: 0,
    maxWidth: '100%',
  };
}
