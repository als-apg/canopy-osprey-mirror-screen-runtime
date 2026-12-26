// caLed's radial gradient on the multi-state LED: with `gradient` the LED is
// filled with caQtDM's ELed radial gradient (white highlight up and left,
// the state colour, the border colour at the rim) in the current state's
// colour; without it, it is filled flat as before.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

type State = { connected: boolean; value: unknown; severity: number };
let pvState: State;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: pvState.connected,
    value: pvState.value,
    severity: pvState.severity,
  }),
}));

const { CarbonPVMultiStateLed } = await import('./CarbonWidgets.js');
const Led = CarbonPVMultiStateLed as React.FC<WidgetRendererProps>;

afterEach(cleanup);
beforeEach(() => {
  pvState = { connected: true, value: 1, severity: 0 };
});

const STATES = [
  { value: 0, label: 'Off', color: '#ff0000' },
  { value: 1, label: 'On', color: '#00ff00' },
];

function show(props: Record<string, unknown>, width = 22, height = 22) {
  const { container } = render(
    <Led
      id="m"
      type="PVMultiStateLed"
      layout={{ x: 0, y: 0, width, height }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:STATE', states: STATES, ...props }}
    />
  );
  return container.querySelector('.carbon-pv-multi-state-led') as HTMLElement;
}

function stops(led: HTMLElement) {
  return [...led.querySelectorAll('radialGradient stop')].map((s) => [
    s.getAttribute('offset'),
    s.getAttribute('stop-color'),
  ]);
}

describe('PVMultiStateLed gradient', () => {
  it('draws caLed radial gradient in the current state colour', () => {
    const led = show({ gradient: true, lineColor: '#000000' });
    const grad = led.querySelector('radialGradient') as SVGElement;
    expect(grad).not.toBeNull();
    expect(stops(led)).toEqual([
      ['0.1', '#ffffff'],
      ['0.95', '#00ff00'],
      ['1', '#000000'],
    ]);
    expect(led.style.backgroundColor).toBe('transparent');
    expect(led.textContent).toBe('On');
  });

  it('follows the state colour as the value changes', () => {
    pvState.value = 0;
    const led = show({ gradient: true });
    expect(stops(led)[1]).toEqual(['0.95', '#ff0000']);
  });

  it('places the gradient as ELed does: radius 0.45 of the short side, focus up and left', () => {
    // A 40 x 20 box with a 1 px border: the inner box is 38 x 18.
    const led = show({ gradient: true }, 40, 20);
    const grad = led.querySelector('radialGradient') as SVGElement;
    const r = 0.45 * 18;
    expect(Number(grad.getAttribute('cx'))).toBeCloseTo(19);
    expect(Number(grad.getAttribute('cy'))).toBeCloseTo(9);
    expect(Number(grad.getAttribute('r'))).toBeCloseTo(r);
    expect(Number(grad.getAttribute('fx'))).toBeCloseTo(0.5 * (38 - r));
    expect(Number(grad.getAttribute('fy'))).toBeCloseTo(0.5 * (18 - r));
    expect(grad.getAttribute('gradientUnits')).toBe('userSpaceOnUse');
  });

  it('uses the fallback colour when no state matches', () => {
    pvState.value = 7;
    const led = show({ gradient: true, fallbackColor: '#123456' });
    expect(stops(led)[1]).toEqual(['0.95', '#123456']);
  });

  it('draws flat without gradient', () => {
    for (const gradient of [undefined, false]) {
      const led = show({ gradient });
      expect(led.querySelector('radialGradient')).toBeNull();
      expect(led.querySelector('svg')).toBeNull();
      expect(led.style.backgroundColor).toBe('rgb(0, 255, 0)');
      cleanup();
    }
  });

  it('draws no gradient without a state', () => {
    pvState.connected = false;
    const led = show({ gradient: true });
    expect(led.getAttribute('data-pv-nostate')).toBe('true');
    expect(led.querySelector('radialGradient')).toBeNull();
  });
});
