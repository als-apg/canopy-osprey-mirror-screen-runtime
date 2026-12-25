// pv-multi-state-led `gradientStyle`: with `gradient: true`, `linear` shades
// along the box diagonal, top-left to bottom-right (eled.cpp:119-131:
// QLinearGradient(rect.topLeft(), rect.bottomRight()), white at 0.10, the LED
// colour at 0.95, the border colour at 1); `radial` and an absent one keep
// caLed's radial highlight. No effect without `gradient: true`.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    value: 1,
    severity: 0,
  }),
}));

const { CarbonPVMultiStateLed } = await import('./CarbonWidgets.js');
const Led = CarbonPVMultiStateLed as React.FC<WidgetRendererProps>;

afterEach(cleanup);

function show(props: Record<string, unknown>) {
  const { container } = render(
    <Led
      id="m"
      type="PVMultiStateLed"
      layout={{ x: 0, y: 0, width: 62, height: 22 }}
      isSelected={false}
      isEditing={false}
      props={{
        pvName: 'DEV:STATE',
        states: [{ value: 1, label: 'On', color: '#00ff00' }],
        lineColor: '#000000',
        ...props,
      }}
    />
  );
  return container.querySelector('.carbon-pv-multi-state-led') as HTMLElement;
}

describe('pv-multi-state-led gradientStyle', () => {
  it('linear: a linear gradient from the top-left to the bottom-right corner', () => {
    const led = show({ gradient: true, gradientStyle: 'linear', square: true });
    expect(led.querySelector('radialGradient')).toBeNull();
    const g = led.querySelector('linearGradient')!;
    expect(g).not.toBeNull();
    expect(g.getAttribute('x1')).toBe('0');
    expect(g.getAttribute('y1')).toBe('0');
    expect(g.getAttribute('x2')).toBe('60');
    expect(g.getAttribute('y2')).toBe('20');
    const stops = [...g.querySelectorAll('stop')].map((s) => [
      s.getAttribute('offset'),
      s.getAttribute('stop-color'),
    ]);
    expect(stops).toEqual([
      ['0.1', '#ffffff'],
      ['0.95', '#00ff00'],
      ['1', '#000000'],
    ]);
    const fill = led.querySelector('rect')!.getAttribute('fill');
    expect(fill).toBe(`url(#${g.getAttribute('id')})`);
  });

  it('linear on a round LED too: the style is independent of the shape', () => {
    const led = show({ gradient: true, gradientStyle: 'linear' });
    expect(led.querySelector('linearGradient')).not.toBeNull();
    expect(led.style.borderRadius).toBe('50%');
  });

  it('radial and an absent gradientStyle keep the radial highlight', () => {
    expect(
      show({ gradient: true, gradientStyle: 'radial' }).querySelector('radialGradient')
    ).not.toBeNull();
    cleanup();
    const led = show({ gradient: true });
    expect(led.querySelector('radialGradient')).not.toBeNull();
    expect(led.querySelector('linearGradient')).toBeNull();
  });

  it('no gradient without gradient: true', () => {
    const led = show({ gradientStyle: 'linear' });
    expect(led.querySelector('svg')).toBeNull();
    expect(led.style.backgroundColor).toBe('rgb(0, 255, 0)');
  });
});
