// Text laid out as a Phoebus (JavaFX) label lays it out: lines of the font's
// line height, wrapped at the box when the widget wraps its words, and only
// the lines that fit the box whole. JavaFX drops a line that does not fit
// (with the clip overrun of Phoebus's text styles) rather than showing part
// of it, and places the lines it keeps by the widget's alignment.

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
 * Phoebus line height, cut after the last line that fits whole (at least one),
 * and its words wrapped where the box ends when `wrap` is set. A wrapping word
 * too long for the box breaks at the character where the box ends and goes on
 * on the next line, as JavaFX's text layout breaks a line with no break
 * opportunity, so a one-line box shows the characters that fit whole; a line
 * that does not wrap is cut at the box's edge.
 */
export function phoebusTextBlock(
  boxHeight: number,
  fontSize: number,
  wrap: boolean
): CSSProperties {
  const line = phoebusLineHeight(fontSize);
  const lines = Math.max(1, Math.floor(boxHeight / line));
  return {
    lineHeight: `${line}px`,
    maxHeight: lines * line,
    overflow: 'hidden',
    whiteSpace: wrap ? 'pre-wrap' : 'pre',
    ...(wrap ? { overflowWrap: 'anywhere' as const } : {}),
    textOverflow: 'clip',
    minWidth: 0,
    maxWidth: '100%',
  };
}
