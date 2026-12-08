// The fill, frame and title of a group converted from Phoebus, as
// GroupRepresentation draws them. `frameStyle` (which only the .bob converter
// states) names the style:
//  - box: a 1 px line in `lineColor`, inset from the edge by half the title
//    height (`frameInset`), with the title on its top edge at `frameInset`
//    from the left; the line stops at the title;
//  - title: a 1 px line at the edge and a bar `frameInset` high across the top,
//    filled in `lineColor`, the title in it;
//  - line: a 1 px line at the edge;
//  - none: no frame.
// Every style fills the whole group with `backgroundColor` (absent for a
// transparent group). The title is drawn in `foregroundColor` at the group's
// font. The children's places already include the inset: the converter adds
// it to their geometry.

import type { CSSProperties, ReactNode } from 'react';
import type { WidgetRendererProps } from './WidgetRegistry.js';
import { textFaceStyle } from '../shared/textFace.js';
import { phoebusLineHeight } from '../shared/phoebusText.js';

export type PhoebusFrameStyle = 'box' | 'title' | 'line' | 'none';

const STYLES: readonly PhoebusFrameStyle[] = ['box', 'title', 'line', 'none'];

/** The group's frame style, or undefined for a group that states none. */
export function phoebusFrameStyle(
  props: WidgetRendererProps['props']
): PhoebusFrameStyle | undefined {
  const style = props.frameStyle;
  return STYLES.includes(style as PhoebusFrameStyle) ? (style as PhoebusFrameStyle) : undefined;
}

/** GroupWidget's default font size. */
const DEFAULT_FONT_SIZE = 14;

function colour(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

export function PhoebusGroup({
  layout,
  props,
  isSelected,
  isEditing,
  style,
  children,
}: Pick<WidgetRendererProps, 'layout' | 'props' | 'isSelected' | 'isEditing'> & {
  style: PhoebusFrameStyle;
  children?: ReactNode;
}) {
  const line = colour(props.lineColor) ?? 'currentColor';
  const fill = colour(props.backgroundColor);
  const fontSize =
    typeof props.fontSize === 'number' && props.fontSize > 0 ? props.fontSize : DEFAULT_FONT_SIZE;
  const text: CSSProperties = {
    color: colour(props.foregroundColor),
    fontSize,
    ...textFaceStyle(props, true),
    lineHeight: `${phoebusLineHeight(fontSize)}px`,
    whiteSpace: 'pre',
    // JavaFX's label padding (1, 3, 1, 3).
    padding: '1px 3px',
    boxSizing: 'border-box',
  };
  const title = typeof props.label === 'string' && props.label !== '' ? props.label : undefined;
  // The title height of a box or a title bar: `frameInset`, else what
  // GroupRepresentation computes from the font size, 2 + int(1.2 * size).
  const inset =
    typeof props.frameInset === 'number' && props.frameInset > 0
      ? props.frameInset
      : 2 + Math.floor(1.2 * fontSize);
  const frame = ((): ReactNode => {
    switch (style) {
      case 'box': {
        // Java's int division: the line lies inset / 2 px in from each edge.
        const half = Math.floor(inset / 2);
        const width = Math.max(0, layout.width - 2 * half);
        const height = Math.max(0, layout.height - 2 * half);
        const top: CSSProperties = { borderTop: `1px solid ${line}`, height: 0 };
        return (
          <>
            <div
              data-phoebus-frame="box"
              style={{
                position: 'absolute',
                left: half,
                top: half,
                width,
                height,
                border: `1px solid ${line}`,
                borderTop: 'none',
                boxSizing: 'border-box',
              }}
            />
            {/* The top line, broken where the title stands. */}
            <div
              style={{
                position: 'absolute',
                left: half,
                top: half,
                width,
                display: 'flex',
                alignItems: 'flex-start',
              }}
            >
              <div style={{ ...top, flex: 'none', width: Math.min(width, inset - half) }} />
              {title !== undefined && (
                <span style={{ ...text, flex: 'none', marginTop: -half }}>{title}</span>
              )}
              <div style={{ ...top, flex: '1 1 0', minWidth: 0 }} />
            </div>
          </>
        );
      }
      case 'title':
        return (
          <>
            <div
              data-phoebus-frame="title"
              style={{
                position: 'absolute',
                inset: 0,
                border: `1px solid ${line}`,
                boxSizing: 'border-box',
              }}
            />
            <div
              style={{
                ...text,
                position: 'absolute',
                left: 0,
                top: 1,
                width: layout.width,
                height: inset,
                backgroundColor: line,
                display: 'flex',
                alignItems: 'center',
                overflow: 'hidden',
              }}
            >
              {title !== undefined && (
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
                  {title}
                </span>
              )}
            </div>
          </>
        );
      case 'line':
        return (
          <div
            data-phoebus-frame="line"
            style={{
              position: 'absolute',
              inset: 0,
              border: `1px solid ${line}`,
              boxSizing: 'border-box',
            }}
          />
        );
      case 'none':
        return null;
    }
  })();
  return (
    <div
      style={{
        position: 'relative',
        width: layout.width,
        height: layout.height,
        backgroundColor: fill ?? 'transparent',
        // The editor's outline of a group, drawn outside so that it moves nothing.
        outline: isEditing ? `1px dashed ${isSelected ? '#0f62fe' : '#525252'}` : 'none',
      }}
    >
      {frame !== null && (
        <div aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          {frame}
        </div>
      )}
      {children}
    </div>
  );
}
