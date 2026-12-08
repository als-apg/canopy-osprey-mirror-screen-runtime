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
