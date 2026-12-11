// The weight and slant of a widget's text, as the screen states them.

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
