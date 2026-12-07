// The tank and the thermometer: filled to the value within their range, the channel's limits when
// it states them; a scale of round values; no level without a state.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let pvState: { connected: boolean; value: unknown; lowerLimit?: number; upperLimit?: number };

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: pvState.connected,
    value: pvState.value,
    lowerLimit: pvState.lowerLimit,
    upperLimit: pvState.upperLimit,
    severity: 0,
  }),
}));

const { CarbonPVTank, scaleTicks } = await import('./CarbonWidgets.js');
const Tank = CarbonPVTank as React.FC<WidgetRendererProps>;

afterEach(cleanup);
beforeEach(() => {
  pvState = { connected: true, value: 25 };
});

function show(props: Record<string, unknown>) {
  const { container } = render(
    <Tank
      id="t"
      type="PVTank"
      layout={{ x: 0, y: 0, width: 80, height: 200 }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:LVL', ...props }}
    />
  );
  return container.querySelector('.carbon-pv-tank') as HTMLElement;
}

const fill = (tank: HTMLElement) =>
  tank.querySelector('.carbon-pv-tank__fill') as HTMLElement | null;

describe('PVTank', () => {
  it('fills to the value within the widget range, in its colours', () => {
    const tank = show({ minValue: 0, maxValue: 50, limitsFromPV: false, fillColor: '#ff0000' });
    expect(fill(tank)!.style.height).toBe('50%');
    expect(fill(tank)!.style.backgroundColor).toBe('rgb(255, 0, 0)');
  });

  it('takes the channel limits when it states them', () => {
    pvState = { connected: true, value: 25, lowerLimit: 0, upperLimit: 100 };
    expect(fill(show({ minValue: 0, maxValue: 50 }))!.style.height).toBe('25%');
  });

  it('fills from the left when horizontal, and clamps to the range', () => {
    pvState.value = 500;
    expect(fill(show({ orientation: 'horizontal', limitsFromPV: false }))!.style.width).toBe(
      '100%'
    );
  });

  it('shows a scale unless hidden', () => {
    const tank = show({ minValue: 0, maxValue: 10, limitsFromPV: false });
    expect(tank.querySelector('.carbon-pv-tank__scale')!.textContent).toBe('0246810');
    cleanup();
    expect(show({ scaleVisible: false }).querySelector('.carbon-pv-tank__scale')).toBeNull();
  });

  it('shows no level without a state', () => {
    pvState.connected = false;
    const tank = show({});
    expect(tank.getAttribute('data-pv-nostate')).toBe('true');
    expect(fill(tank)).toBeNull();
  });

  it('picks round ticks', () => {
    expect(scaleTicks(0, 100)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(scaleTicks(-1, 1)).toEqual([-1, -0.5, 0, 0.5, 1]);
  });
});

describe('PVThermometer', () => {
  it('fills the tube to the value within the range', async () => {
    const { CarbonPVThermometer } = await import('./CarbonWidgets.js');
    const Thermo = CarbonPVThermometer as React.FC<WidgetRendererProps>;
    pvState = { connected: true, value: 30, lowerLimit: 0, upperLimit: 0 };
    const { container } = render(
      <Thermo
        id="th"
        type="PVThermometer"
        layout={{ x: 0, y: 0, width: 40, height: 160 }}
        isSelected={false}
        isEditing={false}
        props={{ pvName: 'DEV:T', minValue: 0, maxValue: 60, fillColor: '#ff0000' }}
      />
    );
    const fill = container.querySelector('.carbon-pv-thermometer__fill') as HTMLElement;
    expect(fill.style.height).toBe('50%');
    expect(fill.style.backgroundColor).toBe('rgb(255, 0, 0)');
  });

  it('is empty without a state', async () => {
    const { CarbonPVThermometer } = await import('./CarbonWidgets.js');
    const Thermo = CarbonPVThermometer as React.FC<WidgetRendererProps>;
    pvState = { connected: false, value: 0 };
    const { container } = render(
      <Thermo
        id="th"
        type="PVThermometer"
        layout={{ x: 0, y: 0, width: 40, height: 160 }}
        isSelected={false}
        isEditing={false}
        props={{ pvName: 'DEV:T' }}
      />
    );
    expect(container.querySelector('.carbon-pv-thermometer__fill')).toBeNull();
  });
});
