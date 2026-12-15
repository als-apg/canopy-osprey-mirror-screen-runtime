// An arc with `fill: true` and a `fillColor` fills the pie slice it bounds
// under its line; without them it draws the line alone, as before.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { ArcWidget } from './ArcWidget.js';

afterEach(cleanup);

function draw(props: Record<string, unknown>) {
  const rendererProps = {
    id: 'a',
    layout: { x: 0, y: 0, width: 100, height: 100 },
    props,
    isSelected: false,
    isEditing: false,
  } as unknown as WidgetRendererProps;
  return render(<ArcWidget {...rendererProps} />).container;
}

describe('ArcWidget fill', () => {
  it('without fill draws only the line, as before', () => {
    for (const props of [{}, { fillColor: '#ff0000' }, { fill: false, fillColor: '#ff0000' }]) {
      const svg = draw({ startAngle: 0, spanAngle: 90, ...props });
      expect(svg.querySelectorAll('path')).toHaveLength(1);
      expect(svg.querySelector('[data-arc-fill]')).toBeNull();
      cleanup();
    }
  });

  it('with fill and a fillColor fills the slice from the centre, under the line', () => {
    const svg = draw({ startAngle: 0, spanAngle: 90, fill: true, fillColor: '#1e90ff' });
    const [pie, line] = svg.querySelectorAll('path');
    expect(pie!.getAttribute('fill')).toBe('#1e90ff');
    expect(pie!.getAttribute('d')).toMatch(/^M 50 50 L /);
    expect(line!.getAttribute('fill')).toBe('none');
  });
});

describe('ArcWidget direction', () => {
  /** The `A` command of a path: [largeArc, sweep, endX, endY]. */
  const arcOf = (d: string) => {
    const m = / A [\d.]+ [\d.]+ 0 (\d) (\d) ([\d.e-]+) ([\d.e-]+)/.exec(d)!;
    return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  };

  it('a positive span turns counterclockwise on screen: 45° to 135° is the top of the circle', () => {
    // Qt's drawArc (caGraphics Arc) and Phoebus: 0° at 3 o'clock, positive
    // counterclockwise. SVG's sweep-flag 1 is clockwise on screen, so 0.
    const svg = draw({ startAngle: 45, spanAngle: 90, lineWidth: 0 });
    const d = svg.querySelector('path')!.getAttribute('d')!;
    const [large, sweep, x, y] = arcOf(d);
    expect([large, sweep]).toEqual([0, 0]);
    expect(x).toBeCloseTo(50 - 50 * Math.SQRT1_2, 5);
    expect(y).toBeCloseTo(50 - 50 * Math.SQRT1_2, 5);
  });

  it('a negative span turns clockwise on screen', () => {
    const d = draw({ startAngle: 0, spanAngle: -90 }).querySelector('path')!.getAttribute('d')!;
    expect(arcOf(d)[1]).toBe(1);
  });

  it('a filled slice turns the same way as its line', () => {
    const svg = draw({ startAngle: 45, spanAngle: 90, fill: true, fillColor: '#1e90ff' });
    const [pie, line] = svg.querySelectorAll('path');
    expect(arcOf(pie!.getAttribute('d')!)[1]).toBe(0);
    expect(arcOf(line!.getAttribute('d')!)[1]).toBe(0);
  });
});
