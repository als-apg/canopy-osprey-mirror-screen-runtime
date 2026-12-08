import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { ScreenImageWidget } from './ScreenImageWidget.js';

afterEach(cleanup);

function renderWith(props: Record<string, unknown>) {
  const base = {
    id: 'img-1',
    layout: { x: 0, y: 0, width: 30, height: 30 },
    isSelected: false,
  };
  return render(<ScreenImageWidget {...(base as unknown as WidgetRendererProps)} props={props} />);
}

describe('ScreenImageWidget rotation', () => {
  it('turns the picture about its centre by its rotation', () => {
    const { container } = renderWith({ filename: 'step.png', rotation: 30 });
    const img = container.querySelector('img') as HTMLImageElement;
    expect(img.style.transform).toBe('rotate(30deg)');
  });

  it('draws the picture unturned without a rotation', () => {
    const { container } = renderWith({ filename: 'step.png' });
    const img = container.querySelector('img') as HTMLImageElement;
    expect(img.style.transform).toBe('');
  });
});
