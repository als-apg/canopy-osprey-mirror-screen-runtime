// A slider fills its box with the background it is given and draws its text
// and track in its foreground; with neither it keeps Carbon's look, as before.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    value: 5,
    displayValue: '5',
    severity: 0,
    precision: 0,
    put: vi.fn(),
  }),
}));

const { CarbonPVSlider } = await import('./CarbonWidgets.js');
const Slider = CarbonPVSlider as React.FC<WidgetRendererProps>;

afterEach(cleanup);

const base = {
  id: 's-1',
  layout: { x: 0, y: 0, width: 120, height: 24 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function box(props: Record<string, unknown>): HTMLElement {
  const { container } = render(
    <Slider {...base} props={{ pvName: 'X', minValue: 0, maxValue: 10, ...props }} />
  );
  return container.querySelector('.carbon-pv-slider') as HTMLElement;
}

describe('PVSlider colour', () => {
  it('without colours sets none, as before', () => {
    const el = box({});
    expect(el.style.backgroundColor).toBe('');
    expect(el.style.color).toBe('');
  });

  it('fills its box with backgroundColor and draws in foregroundColor', () => {
    const el = box({ backgroundColor: '#ffffff', foregroundColor: '#000000' });
    expect(el.style.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(el.style.color).toBe('rgb(0, 0, 0)');
    expect(el.style.getPropertyValue('--cds-text-primary')).toBe('#000000');
  });
});
