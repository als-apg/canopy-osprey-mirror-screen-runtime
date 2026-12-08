// A label of a converted Phoebus display, as LabelRepresentation draws it: no
// inset, its lines placed by `align` and `valign` (top by default), its words
// wrapped at the box with `wrapWords`, only the lines that fit the box, and a
// `rotation` of 90, 180 or 270 degrees clockwise that lays the text out in a box
// of the turned size and turns that box about its centre. Its own border
// (`borderWidth`, `borderColor`) is drawn outside the box.

import type { CSSProperties, Ref } from 'react';
import type { WidgetRendererProps } from './WidgetRegistry.js';
import { textFaceStyle } from '../shared/textFace.js';
import { FLEX_VERTICAL, phoebusTextBlock, verticalAlign } from '../shared/phoebusText.js';
import { phoebusOwnBorder } from '../alarm.js';

const FLEX_ALIGN = { left: 'flex-start', center: 'center', right: 'flex-end' } as const;

export function PhoebusLabel({
  layout,
  props,
  isSelected,
  text,
  fontSize,
  textRef,
}: Pick<WidgetRendererProps, 'layout' | 'props' | 'isSelected'> & {
  text: string;
  fontSize: number;
  textRef: Ref<HTMLSpanElement>;
}) {
  const align = props.align === 'center' || props.align === 'right' ? props.align : 'left';
  const valign = verticalAlign(props.valign, 'top');
  const rotation =
    props.rotation === 90 || props.rotation === 180 || props.rotation === 270 ? props.rotation : 0;
  const quarter = rotation === 90 || rotation === 270;
  // The box the text is laid out in: the turned size for a quarter turn.
  const width = quarter ? layout.height : layout.width;
  const height = quarter ? layout.width : layout.height;
  const lines: CSSProperties = {
    width,
    height,
    display: 'flex',
    alignItems: FLEX_VERTICAL[valign],
    justifyContent: FLEX_ALIGN[align],
    overflow: 'hidden',
    ...(rotation === 0
      ? {}
      : {
          position: 'absolute',
          left: (layout.width - width) / 2,
          top: (layout.height - height) / 2,
          transform: `rotate(${rotation}deg)`,
        }),
  };
  const span = (
    <span
      ref={textRef}
      style={{
        fontSize,
        ...textFaceStyle(props, true),
        textAlign: align,
        ...phoebusTextBlock(height, fontSize, props.wrapWords === true),
      }}
    >
      {text}
    </span>
  );
  const box: CSSProperties = {
    width: layout.width,
    height: layout.height,
    color: props.foregroundColor as string | undefined,
    backgroundColor: (props.backgroundColor as string) ?? 'transparent',
    ...(isSelected
      ? { outlineWidth: 1, outlineStyle: 'solid', outlineColor: '#0f62fe' }
      : phoebusOwnBorder(props)),
    userSelect: 'none',
    boxSizing: 'border-box',
  };
  return rotation === 0 ? (
    <div style={{ ...box, ...lines }}>{span}</div>
  ) : (
    <div style={{ ...box, position: 'relative', overflow: 'hidden' }}>
      <div style={lines}>{span}</div>
    </div>
  );
}
