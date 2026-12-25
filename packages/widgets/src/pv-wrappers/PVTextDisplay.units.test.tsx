// A pv-label shows the channel's units after the value unless it states
// showUnits: false. A caQtDM readout states it always (caLineEdit shows units
// only when the .ui sets unitsEnabled, calineedit.cpp:79), so a readout whose
// units a separate .EGU readout prints shows the bare value; a label that
// states nothing keeps the units, as every other source's labels do today. The
// props are those the converter writes on a caLineEdit at User precision.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let pvState = { value: 11 as number | number[], precision: 3, units: 'kG' };

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => {
    const bound = !!address;
    const { value, precision, units } = pvState;
    const text = Array.isArray(value) ? 'waveform[2]' : `${value.toFixed(precision)} ${units}`;
    return {
      address: address ?? '',
      connected: bound,
      value: bound ? value : undefined,
      displayValue: bound ? text : '',
      units,
      precision,
      enumChoices: undefined,
      severity: AlarmSeverity.NO_ALARM,
      put: vi.fn(),
    };
  },
}));

const { CarbonPVTextDisplay } = await import('./CarbonWidgets.js');
const Display = CarbonPVTextDisplay as React.FC<WidgetRendererProps>;

afterEach(cleanup);
beforeEach(() => {
  pvState = { value: 11, precision: 3, units: 'kG' };
});

const base: WidgetRendererProps = {
  id: 'w-1',
  layout: { x: 0, y: 0, width: 100, height: 24 },
  props: {},
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

const CALINEEDIT = { format: 'decimal', precisionFromPV: false, arrayText: 'first' };

function shown(props: Record<string, unknown>): string {
  const { container } = render(<Display {...base} props={props} />);
  return (container.querySelector('.carbon-pv-display__value') as HTMLElement).textContent ?? '';
}

describe('pv-label showUnits', () => {
  it('showUnits: false shows the bare value', () => {
    expect(shown({ ...CALINEEDIT, pvName: 'QUAD1:IST:3', precision: 3, showUnits: false })).toBe(
      '11.000'
    );
  });

  it("showUnits: false shows a numeric array's first value bare", () => {
    pvState = { value: [22, 23], precision: 2, units: 'A' };
    expect(shown({ ...CALINEEDIT, pvName: 'QUAD1:IST:2', precision: 2, showUnits: false })).toBe(
      '22.00'
    );
  });

  it('showUnits: true shows the units after the value', () => {
    expect(shown({ ...CALINEEDIT, pvName: 'QUAD1:IST:3', precision: 3, showUnits: true })).toBe(
      '11.000 kG'
    );
  });

  it('a label that states no showUnits keeps the units', () => {
    expect(shown({ ...CALINEEDIT, pvName: 'QUAD1:IST:3', precision: 3 })).toBe('11.000 kG');
  });
});
