// Vertex editing (drag/add/remove points) lives in the builder; this is the
// render-only runtime widget.
import { useMemo } from 'react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { useRenderProfile } from '../renderMode.js';

interface Point {
  x: number;
  y: number;
}

/**
 * PolylineRepresentation's Arrow: a triangle with its tip at `tip`, `length` px
 * long back along the line towards `from`, its base reaching a quarter of the
 * length to each side; as SVG polygon points.
 */
function phoebusArrow(tip: Point, from: Point, length: number): string {
  const dx = tip.x - from.x;
  const dy = tip.y - from.y;
  const d = Math.hypot(dx, dy);
  const x0 = d !== 0 ? tip.x - (dx * length) / d : tip.x;
  const y0 = d !== 0 ? tip.y - (dy * length) / d : tip.y;
  const ox = (tip.y - y0) / 4;
  const oy = (tip.x - x0) / 4;
  return `${x0 + ox},${y0 - oy} ${tip.x},${tip.y} ${x0 - ox},${y0 + oy}`;
}

export function LineWidget({ id, layout, props, isSelected }: WidgetRendererProps) {
  const { phoebusLook } = useRenderProfile();
  const lineColor = (props.lineColor as string) ?? '#6f6f6f';
  const lineWidth = (props.lineWidth as number) ?? 2;
  const lineStyle = (props.lineStyle as string) ?? 'solid';
  const arrowStart = (props.arrowStart as boolean) ?? false;
  const arrowEnd = (props.arrowEnd as boolean) ?? true;
  const arrowSize = (props.arrowSize as number) ?? 10;

  // Points are stored relative to widget layout (0,0 = top-left of widget bounds)
  // Default: line from top-left to bottom-right. With the Phoebus look a line
  // of fewer than two points draws nothing, as a Phoebus polyline draws none.
  const rawPoints = props.points as Point[] | undefined;
  const noExtent = phoebusLook && (rawPoints === undefined || rawPoints.length < 2);
  const points: Point[] = useMemo(() => {
    if (rawPoints && rawPoints.length >= 2) return rawPoints;
    return [
      { x: 0, y: 0 },
      { x: layout.width, y: layout.height },
    ];
  }, [rawPoints, layout.width, layout.height]);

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

  // A line converted from Phoebus states its arrows' length (arrowLength): its
  // arrows are drawn as PolylineRepresentation draws them, filled and outlined
  // in the line colour at the line width; any other line uses markers.
  const arrowLength = typeof props.arrowLength === 'number' ? props.arrowLength : undefined;
  const markers = arrowLength === undefined;
  const heads: string[] = [];
  if (arrowLength !== undefined && points.length >= 2) {
    const n = points.length;
    if (arrowStart) heads.push(phoebusArrow(points[0], points[1], arrowLength));
    if (arrowEnd) heads.push(phoebusArrow(points[n - 1], points[n - 2], arrowLength));
  }

  // Arrow marker IDs (unique per widget to avoid SVG ID conflicts)
  const startMarkerId = `arrow-start-${id}`;
  const endMarkerId = `arrow-end-${id}`;

  if (noExtent) return null;
  return (
    <svg
      className={`line-widget ${isSelected ? 'line-widget--selected' : ''}`}
      width={layout.width}
      height={layout.height}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      style={{ overflow: 'visible' }}
    >
      <defs>
        {/* Start arrow marker */}
        {markers && arrowStart && (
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
        {markers && arrowEnd && (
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
        markerStart={markers && arrowStart ? `url(#${startMarkerId})` : undefined}
        markerEnd={markers && arrowEnd ? `url(#${endMarkerId})` : undefined}
        style={{ pointerEvents: 'none' }}
      />
      {heads.map((head, i) => (
        <polygon
          key={i}
          data-arrow-head
          points={head}
          fill={lineColor}
          stroke={lineColor}
          strokeWidth={Math.max(1, lineWidth)}
          strokeLinejoin="miter"
          style={{ pointerEvents: 'none' }}
        />
      ))}
    </svg>
  );
}
