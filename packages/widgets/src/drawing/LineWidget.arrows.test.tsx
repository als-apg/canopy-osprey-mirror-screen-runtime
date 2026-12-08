// A line with arrowLength (a converted Phoebus polyline) draws its arrows as
// PolylineRepresentation does: a filled triangle arrowLength long from the tip,
// its base a quarter of the length to each side. Other lines keep their markers.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { LineWidget } from './LineWidget.js';

afterEach(cleanup);

const POINTS = [
  { x: 0, y: 0 },
  { x: 0, y: 40 },
];

function draw(props: Record<string, unknown>) {
  const rendererProps = {
    id: 'l',
    layout: { x: 0, y: 0, width: 1, height: 40 },
    props: { points: POINTS, lineColor: '#000000', lineWidth: 1, ...props },
    isSelected: false,
    isEditing: false,
  } as unknown as WidgetRendererProps;
  return render(<LineWidget {...rendererProps} />).container;
}

describe('Phoebus arrow heads', () => {
  it('draws the head at the last point, arrowLength long and half as wide', () => {
    const svg = draw({ arrowEnd: true, arrowStart: false, arrowLength: 20 });
    const heads = svg.querySelectorAll('[data-arrow-head]');
    expect(heads).toHaveLength(1);
    expect(heads[0].getAttribute('points')).toBe('5,20 0,40 -5,20');
    expect(heads[0].getAttribute('fill')).toBe('#000000');
    expect(svg.querySelector('marker')).toBeNull();
    expect(svg.querySelector('path[fill="none"]')?.getAttribute('marker-end')).toBeNull();
  });

  it('draws the head at the first point for an arrow at the start', () => {
    const svg = draw({ arrowEnd: false, arrowStart: true, arrowLength: 15 });
    const heads = svg.querySelectorAll('[data-arrow-head]');
    expect(heads).toHaveLength(1);
    expect(heads[0].getAttribute('points')).toBe('-3.75,15 0,0 3.75,15');
  });

  it('keeps the markers of a line without arrowLength', () => {
    const svg = draw({ arrowEnd: true });
    expect(svg.querySelector('[data-arrow-head]')).toBeNull();
    expect(svg.querySelector('marker')).not.toBeNull();
  });
});
