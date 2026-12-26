// caSlider's value text (scaleValueEnabled, caslider.cpp:805-890) is the
// slider's `showValue` (runtime prop `showValueLabel`, irMap): written in the widget's format, centred under a
// horizontal slider and at the left of an upright one; none without
// showValue or without a value.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let pvState: { connected: boolean; value: number };

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: pvState.connected,
    value: pvState.value,
    displayValue: String(pvState.value),
    severity: 0,
    precision: 2,
    lowerLimit: 0,
    upperLimit: 0,
    put: vi.fn(),
  }),
}));

const { CarbonPVSlider } = await import('./CarbonWidgets.js');
const Slider = CarbonPVSlider as React.FC<WidgetRendererProps>;

beforeEach(() => {
  pvState = { connected: true, value: 42.5 };
});
afterEach(cleanup);

function slider(props: Record<string, unknown>, layout = { width: 211, height: 53 }) {
  const { container } = render(
    <Slider
      id="s"
      type="PVSlider"
      layout={{ x: 0, y: 0, ...layout }}
      props={{ pvName: 'DEV:S', min: 0, max: 100, ...props }}
      isSelected={false}
      isEditing={false}
    />
  );
  return container.querySelector('.carbon-pv-slider') as HTMLElement;
}

const valueOf = (root: HTMLElement) =>
  root.querySelector('.carbon-pv-slider__value') as HTMLElement | null;

describe('PVSlider showValueLabel', () => {
  it('writes the value in the widget format when showValueLabel is true', () => {
    expect(valueOf(slider({ showValueLabel: true, format: 'decimal' }))?.textContent).toBe('42.50');
    cleanup();
    expect(valueOf(slider({ showValueLabel: true }))?.textContent).toBe('42.5');
  });

  it('writes no value when showValueLabel is false or absent (an unstated IR showValue)', () => {
    expect(valueOf(slider({ showValueLabel: false }))).toBeNull();
    cleanup();
    expect(valueOf(slider({}))).toBeNull();
  });

  it('writes no value while the channel is lost', () => {
    pvState = { connected: false, value: 42.5 };
    expect(valueOf(slider({ showValueLabel: true }))).toBeNull();
  });

  it('centres the value under a horizontal slider', () => {
    const root = slider({ showValueLabel: true });
    const v = valueOf(root)!;
    expect(v.style.textAlign).toBe('center');
    expect(v.previousElementSibling).not.toBeNull();
    expect(v.nextElementSibling).toBeNull();
  });

  it('puts the value at the left of an upright slider, left-aligned', () => {
    const root = slider(
      { showValueLabel: true, orientation: 'vertical' },
      { width: 60, height: 200 }
    );
    const v = valueOf(root)!;
    expect(v.style.textAlign).toBe('left');
    expect(v.previousElementSibling).toBeNull();
    expect(v.nextElementSibling).not.toBeNull();
  });

  it('keeps the slider control itself', () => {
    const root = slider({ showValueLabel: true });
    expect(root.querySelector('[role="slider"], input[type="range"]')).not.toBeNull();
  });
});
