// Vertex editing (drag/add/remove points) lives in the builder; this is the
// render-only runtime widget.
import { useMemo } from 'react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { readContentRotation, turnPoints } from './contentRotation.js';
import type { Point } from './contentRotation.js';

export function LineWidget({ id, layout, props, isSelected }: WidgetRendererProps) {
  const lineColor = (props.lineColor as string) ?? '#6f6f6f';
  const lineWidth = (props.lineWidth as number) ?? 2;
  const lineStyle = (props.lineStyle as string) ?? 'solid';
  const arrowStart = (props.arrowStart as boolean) ?? false;
  // No arrow unless asked for, at either end (Qt, caQtDM, EDM and Phoebus all
  // default to none; the builder places new lines with both false).
  const arrowEnd = (props.arrowEnd as boolean) ?? false;
  const arrowSize = (props.arrowSize as number) ?? 10;

  // Points are stored relative to widget layout (0,0 = top-left of widget
  // bounds). A stated list of fewer than two points draws nothing (an empty
  // polyline); without a list the line runs from top-left to bottom-right,
  // as the builder places a new one.
  // `contentRotation` turns the line inside its box, scaled down to fit and
  // centred (caQtDM's caGraphics); the line width and arrows keep their size.
  const rawPoints = props.points as Point[] | undefined;
  const turn = readContentRotation(props);
  const points: Point[] = useMemo(() => {
    const stated: Point[] = Array.isArray(rawPoints)
      ? rawPoints
      : [
          { x: 0, y: 0 },
          { x: layout.width, y: layout.height },
        ];
    if (turn === 0) return stated;
    return turnPoints(stated, turn, layout.width, layout.height, lineWidth);
  }, [rawPoints, layout.width, layout.height, turn, lineWidth]);

  // Build SVG path
  const pathD = useMemo(() => {
    if (points.length < 2) return '';
    const [first, ...rest] = points;
    return `M ${first.x} ${first.y} ${rest.map((p) => `L ${p.x} ${p.y}`).join(' ')}`;
  }, [points]);

  // Dash array for line style
  const dashArray = useMemo(() => {
    switch (lineStyle) {
      case 'dashed':
        return `${lineWidth * 4} ${lineWidth * 3}`;
      case 'dotted':
        return `${lineWidth} ${lineWidth * 2}`;
      default:
        return 'none';
    }
  }, [lineStyle, lineWidth]);

  // Arrow marker IDs (unique per widget to avoid SVG ID conflicts)
  const startMarkerId = `arrow-start-${id}`;
  const endMarkerId = `arrow-end-${id}`;

  return (
    <svg
      className={`line-widget ${isSelected ? 'line-widget--selected' : ''}`}
      width={layout.width}
      height={layout.height}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      style={{ overflow: turn === 0 ? 'visible' : 'hidden' }}
    >
      <defs>
        {/* Start arrow marker */}
        {arrowStart && (
          <marker
            id={startMarkerId}
            viewBox="0 0 10 10"
            refX="2"
            refY="5"
            markerWidth={arrowSize / 2}
            markerHeight={arrowSize / 2}
            orient="auto-start-reverse"
          >
            <path d="M 10 0 L 0 5 L 10 10 Z" fill={lineColor} />
          </marker>
        )}
        {/* End arrow marker */}
        {arrowEnd && (
          <marker
            id={endMarkerId}
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth={arrowSize / 2}
            markerHeight={arrowSize / 2}
            orient="auto"
          >
            <path d="M 0 0 L 10 5 L 0 10 Z" fill={lineColor} />
          </marker>
        )}
      </defs>

      {/* Visible line */}
      <path
        d={pathD}
        fill="none"
        stroke={lineColor}
        strokeWidth={lineWidth}
        strokeDasharray={dashArray}
        strokeLinecap="round"
        strokeLinejoin="round"
        markerStart={arrowStart ? `url(#${startMarkerId})` : undefined}
        markerEnd={arrowEnd ? `url(#${endMarkerId})` : undefined}
        style={{ pointerEvents: 'none' }}
      />
    </svg>
  );
}
