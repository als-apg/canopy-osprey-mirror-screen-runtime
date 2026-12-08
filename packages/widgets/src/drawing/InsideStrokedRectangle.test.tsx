// A rectangle with strokeInside is stroked inside its bounds and rounded by its
// corner sizes; a rectangle without it keeps its CSS box.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { widgetRegistry } from '../registry/WidgetRegistry.js';
import { registerBuiltinWidgets } from '../registry/registerBuiltins.js';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(cleanup);

function draw(props: WidgetRendererProps['props'], width = 40, height = 30) {
  const def = widgetRegistry.get('Rectangle');
  if (!def) throw new Error('Rectangle is not registered');
  const Rectangle = def.component;
  return render(
    <Rectangle
      id="r"
      type="Rectangle"
      layout={{ x: 0, y: 0, width, height }}
      props={props}
      isSelected={false}
      isEditing={false}
    />
  ).container;
}

describe('Rectangle stroked inside', () => {
  it('keeps a 1 px wide box with a 3 px line 1 px wide, all of it line', () => {
    const box = draw(
      { strokeInside: true, lineWidth: 3, lineColor: '#0000ff', fill: true, fillColor: '#1e90ff' },
      1,
      50
    );
    const outer = box.firstElementChild as HTMLElement;
    expect(outer.style.width).toBe('1px');
    expect(outer.style.border).toBe('');
    const line = box.querySelector('[data-rect-line]') as SVGRectElement;
    expect(line.getAttribute('width')).toBe('1');
    expect(line.getAttribute('stroke')).toBe('#0000ff');
    // Twice the line width centred on the outline, clipped to the shape: the inner 3 px.
    expect(line.getAttribute('stroke-width')).toBe('6');
    const clip = box.querySelector('clipPath') as SVGClipPathElement;
    expect(line.getAttribute('clip-path')).toBe(`url(#${clip.id})`);
    expect(clip.querySelector('rect')?.getAttribute('width')).toBe('1');
    expect(box.querySelector('[data-rect-fill]')?.getAttribute('fill')).toBe('#1e90ff');
  });

  it('rounds the corners by the corner sizes', () => {
    const box = draw({ strokeInside: true, lineWidth: 3, cornerWidth: 16, cornerHeight: 8 });
    const line = box.querySelector('[data-rect-line]') as SVGRectElement;
    expect(line.getAttribute('rx')).toBe('16');
    expect(line.getAttribute('ry')).toBe('8');
    expect(box.querySelector('clipPath rect')?.getAttribute('rx')).toBe('16');
  });

  it('draws no line of width 0 and no fill without fill', () => {
    const box = draw({ strokeInside: true, lineWidth: 0, fill: false });
    expect(box.querySelector('[data-rect-line]')).toBeNull();
    expect(box.querySelector('[data-rect-fill]')).toBeNull();
  });

  it('dashes a dashed line as Phoebus does', () => {
    const thin = draw({ strokeInside: true, lineWidth: 2, lineStyle: 'dashed' });
    expect(thin.querySelector('[data-rect-line]')?.getAttribute('stroke-dasharray')).toBe('12 4');
    cleanup();
    const wide = draw({ strokeInside: true, lineWidth: 5, lineStyle: 'dotted' });
    expect(wide.querySelector('[data-rect-line]')?.getAttribute('stroke-dasharray')).toBe('5 5');
  });

  it('keeps the CSS box of a rectangle without strokeInside', () => {
    const box = draw({ lineWidth: 3, lineColor: '#0000ff' }, 1, 50);
    expect(box.querySelector('svg')).toBeNull();
    expect((box.firstElementChild as HTMLElement).style.border).toBe('3px solid rgb(0, 0, 255)');
  });
});
