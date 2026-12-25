// A slider spans a real range and honours its orientation: a channel that
// states no range (limits 0 to 0) falls back to the widget's or 0..100, and a
// vertical slider is drawn upright, low at the bottom, and steps with the
// arrow keys.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let pvState: { value: number; lowerLimit?: number; upperLimit?: number };
const put = vi.fn();

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    value: pvState.value,
    valueKind: 'scalar',
    displayValue: String(pvState.value),
    severity: 0,
    precision: 0,
    lowerLimit: pvState.lowerLimit,
    upperLimit: pvState.upperLimit,
    put,
  }),
}));

const { CarbonPVSlider } = await import('./CarbonWidgets.js');
const Slider = CarbonPVSlider as React.FC<WidgetRendererProps>;

beforeEach(() => {
  pvState = { value: 50 };
  put.mockReset();
});
afterEach(cleanup);

function slider(props: Record<string, unknown>, layout = { width: 211, height: 53 }) {
  render(
    <Slider
      id="s"
      type="PVSlider"
      layout={{ x: 0, y: 0, ...layout }}
      props={{ pvName: 'loc://mySoft1', ...props }}
      isSelected={false}
      isEditing={false}
    />
  );
  return screen.getByRole('slider');
}

describe('PVSlider range', () => {
  it('a channel whose limits are 0 to 0 states no range: 0..100, the handle at the value', () => {
    pvState = { value: 50, lowerLimit: 0, upperLimit: 0 };
    const s = slider({});
    expect(s.getAttribute('aria-valuemin')).toBe('0');
    expect(s.getAttribute('aria-valuemax')).toBe('100');
    expect(s.getAttribute('aria-valuenow')).toBe('50');
  });

  it("uses the channel's range when it states one, and the authored one first", () => {
    pvState = { value: 5, lowerLimit: -10, upperLimit: 10 };
    expect(slider({}).getAttribute('aria-valuemax')).toBe('10');
    cleanup();
    expect(slider({ minValue: 20, maxValue: 80 }).getAttribute('aria-valuemax')).toBe('80');
  });
});

describe('PVSlider orientation', () => {
  // tests' caslider_4: a vertical caSlider in a 56×241 box.
  const upright = { width: 56, height: 241 };

  it('draws a vertical slider upright', () => {
    const s = slider({ orientation: 'vertical' }, upright);
    expect(s.getAttribute('aria-orientation')).toBe('vertical');
  });

  it('a vertical slider steps up with the arrow key and writes on release', () => {
    const s = slider({ orientation: 'vertical', minValue: 0, maxValue: 100 }, upright);
    fireEvent.keyDown(s, { key: 'ArrowUp' });
    expect(Number(s.getAttribute('aria-valuenow'))).toBeGreaterThan(50);
    fireEvent.keyUp(s, { key: 'ArrowUp' });
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('a horizontal slider stays horizontal', () => {
    expect(slider({ orientation: 'horizontal' }).getAttribute('aria-orientation')).not.toBe(
      'vertical'
    );
  });
});
