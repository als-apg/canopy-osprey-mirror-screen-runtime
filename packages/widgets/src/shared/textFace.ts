// How a widget's text is set, as the screen states it: its weight and slant,
// its vertical placement, and its direction (turned text).

import type { CSSProperties } from 'react';
import type { WidgetProps } from '../types.js';

/**
 * `fontWeight` (`normal` | `bold`) and `fontStyle` (`normal` | `italic`) as
 * style; a value the format does not have, or none, sets nothing, so the
 * widget's own face applies.
 */
export function textFace(props: WidgetProps): Pick<CSSProperties, 'fontWeight' | 'fontStyle'> {
  const face: Pick<CSSProperties, 'fontWeight' | 'fontStyle'> = {};
  if (props.fontWeight === 'normal' || props.fontWeight === 'bold')
    face.fontWeight = props.fontWeight;
  if (props.fontStyle === 'normal' || props.fontStyle === 'italic')
    face.fontStyle = props.fontStyle;
  return face;
}

/** The flex placement of each `verticalAlign`. */
export const FLEX_VERTICAL = { top: 'flex-start', middle: 'center', bottom: 'flex-end' } as const;

/** The flex placement `verticalAlign` asks for; undefined when absent or outside the format. */
export function verticalFlex(value: unknown): CSSProperties['alignItems'] | undefined {
  return value === 'top' || value === 'middle' || value === 'bottom'
    ? FLEX_VERTICAL[value]
    : undefined;
}

/**
 * The clockwise turn `textDirection` asks for, as caLabelVertical paints it
 * (calabelvertical.cpp:131-176): `down` reads top to bottom (90°), `up`
 * bottom to top (270°); null for horizontal, absent or a value outside the
 * format.
 */
export function textTurn(
  props: WidgetProps
): { direction: 'up' | 'down'; degrees: 90 | 270 } | null {
  if (props.textDirection === 'down') return { direction: 'down', degrees: 90 };
  if (props.textDirection === 'up') return { direction: 'up', degrees: 270 };
  return null;
}

/**
 * The box turned text is laid out in: the widget's box on its side
 * (`height` wide, `width` high), centred on it and turned `degrees`, so the
 * text runs along the box's height and `align` along the text.
 */
export function turnedTextBox(degrees: number, width: number, height: number): CSSProperties {
  return {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: height,
    height: width,
    transform: `translate(-50%, -50%) rotate(${degrees}deg)`,
    boxSizing: 'border-box',
  };
}
