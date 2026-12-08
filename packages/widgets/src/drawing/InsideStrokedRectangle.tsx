// A rectangle stroked inside its bounds, as Phoebus's RectangleRepresentation
// draws it (StrokeType.INSIDE, which only the .bob converter states with
// `strokeInside`): the line never reaches outside the box, so a box narrower
// than twice its line width is all line, and a 1 px wide box with a 3 px line
// is a 1 px line. The corners are rounded by `cornerWidth` x `cornerHeight`
// (the arc is twice the corner size there). Drawn as the shape filled, then a
// line twice as wide centred on its outline and clipped to the shape, which
// leaves exactly the inner half.

import { useId } from 'react';
import type { ReactNode } from 'react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

/**
 * JFXUtil.getDashArray: the dashes of a line style, scaled by the line width
 * above 4 px. Solid (and any other style) has none.
 */
function dashArray(style: unknown, lineWidth: number): string | undefined {
  const short = lineWidth > 4 || style === 'dotted' ? lineWidth : 4;
  const long = lineWidth > 4 ? 3 * lineWidth : 12;
  if (style === 'dashed') return `${long} ${short}`;
  if (style === 'dotted') return `${short} ${short}`;
  return undefined;
}

function size(value: unknown): number {
  return typeof value === 'number' && value > 0 ? value : 0;
}

export function InsideStrokedRectangle({
  layout,
  props,
  isSelected,
  children,
}: Pick<WidgetRendererProps, 'layout' | 'props' | 'isSelected'> & { children?: ReactNode }) {
  const clip = `inside-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const { width, height } = layout;
  const lineWidth = size(props.lineWidth ?? 1);
  const shape = {
    x: 0,
    y: 0,
    width,
    height,
    rx: size(props.cornerWidth),
    ry: size(props.cornerHeight),
  };
  return (
    <div
      style={{
        position: 'relative',
        width,
        height,
        outline: isSelected ? '2px solid #0f62fe' : 'none',
      }}
    >
      <svg
        aria-hidden
        width={width}
        height={height}
        style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}
      >
        <defs>
          <clipPath id={clip}>
            <rect {...shape} />
          </clipPath>
        </defs>
        {props.fill === true && (
          <rect data-rect-fill {...shape} fill={(props.fillColor as string) ?? '#393939'} />
        )}
        {lineWidth > 0 && (
          <rect
            data-rect-line
            {...shape}
            fill="none"
            stroke={(props.lineColor as string) ?? '#6f6f6f'}
            strokeWidth={2 * lineWidth}
            strokeDasharray={dashArray(props.lineStyle, Math.max(1, lineWidth))}
            clipPath={`url(#${clip})`}
          />
        )}
      </svg>
      {children}
    </div>
  );
}
