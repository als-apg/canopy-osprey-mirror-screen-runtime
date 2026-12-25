// A text entry shows its value in the format it declares; without one, or with
// `default`, it shows what it showed before.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let pvState = { value: 255 as number, precision: 2 };

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: !!address,
    value: pvState.value,
    valueKind: 'scalar',
    displayValue: pvState.value.toFixed(pvState.precision),
    units: '',
    precision: pvState.precision,
    enumChoices: undefined,
    severity: AlarmSeverity.NO_ALARM,
    put: vi.fn(),
  }),
}));

const { CarbonPVTextInput } = await import('./CarbonWidgets.js');
const Input = CarbonPVTextInput as React.FC<WidgetRendererProps>;

afterEach(cleanup);
beforeEach(() => {
  pvState = { value: 255, precision: 2 };
});

const base = {
  id: 'w-1',
  layout: { x: 0, y: 0, width: 100, height: 24 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function input(props: Record<string, unknown>): HTMLInputElement {
  const { container } = render(<Input {...base} props={{ pvName: 'X', ...props }} />);
  return container.querySelector('input') as HTMLInputElement;
}

describe('pv-text-input format', () => {
  it('without format, or with format default, shows the value in fixed decimals', () => {
    expect(input({}).value).toBe('255.00');
    cleanup();
    expect(input({ format: 'default' }).value).toBe('255.00');
  });

  it('shows the value in its format', () => {
    expect(input({ format: 'hex', precision: 4, precisionFromPV: false }).value).toBe('0x00FF');
    cleanup();
    expect(input({ format: 'exponential' }).value).toBe('2.55E2');
  });

  it('steps a hex value by one with the arrow keys, kept in hex', () => {
    const el = input({ format: 'hex', precision: 2, precisionFromPV: false });
    fireEvent.keyDown(el, { key: 'ArrowUp' });
    expect(el.value).toBe('0x100');
  });
});
