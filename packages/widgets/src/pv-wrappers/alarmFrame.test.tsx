// A state or control widget that asks for an alarm border
// (`alarmSensitiveBorder: true`) draws one in the severity's colour while its
// channel is in alarm; one that does not ask is drawn as before.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let severity: AlarmSeverity = AlarmSeverity.MAJOR;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: !!address,
    value: 1,
    displayValue: '1',
    enumChoices: ['Off', 'On'],
    severity,
    precision: 0,
    put: vi.fn(),
  }),
}));

const W = await import('./CarbonWidgets.js');

afterEach(cleanup);

const base = {
  id: 'a-1',
  layout: { x: 0, y: 0, width: 40, height: 20 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function draw(C: unknown, props: Record<string, unknown>, selector: string): HTMLElement {
  const Comp = C as React.FC<WidgetRendererProps>;
  const { container } = render(<Comp {...base} props={props} />);
  const el = container.querySelector(selector) as HTMLElement;
  return el;
}

describe('PVLed alarm border', () => {
  it('without alarmSensitiveBorder it keeps its 1 px border', () => {
    const el = draw(W.CarbonPVLed, { pvName: 'X' }, '.carbon-pv-led');
    expect(el.style.borderWidth).toBe('1px');
  });

  it('asked for, it draws the border while in alarm, and none without an alarm', () => {
    severity = AlarmSeverity.MAJOR;
    const el = draw(W.CarbonPVLed, { pvName: 'X', alarmSensitiveBorder: true }, '.carbon-pv-led');
    expect(el.style.borderWidth).toBe('2px');
    expect(el.style.borderStyle).toBe('solid');
    cleanup();
    severity = AlarmSeverity.NO_ALARM;
    const quiet = draw(
      W.CarbonPVLed,
      { pvName: 'X', alarmSensitiveBorder: true },
      '.carbon-pv-led'
    );
    expect(quiet.style.borderWidth).toBe('1px');
  });
});

describe('PVDropdown alarm border', () => {
  it('without alarmSensitiveBorder it has no border in alarm', () => {
    severity = AlarmSeverity.MAJOR;
    for (const props of [{ pvName: 'X' }, { pvName: 'X', customItems: ['A', 'B'] }]) {
      const el = draw(W.CarbonPVDropdown, props, 'div');
      expect(el.style.borderStyle).toBe('');
      cleanup();
    }
  });

  it('asked for, it draws the border while in alarm', () => {
    severity = AlarmSeverity.MINOR;
    for (const props of [{ pvName: 'X' }, { pvName: 'X', customItems: ['A', 'B'] }]) {
      const el = draw(W.CarbonPVDropdown, { ...props, alarmSensitiveBorder: true }, 'div');
      expect(el.style.borderWidth).toBe('2px');
      expect(el.style.borderStyle).toBe('solid');
      cleanup();
    }
  });
});

describe('PVButton alarm border', () => {
  it('without alarmSensitiveBorder it has no border in alarm', () => {
    severity = AlarmSeverity.MAJOR;
    const el = draw(W.CarbonPVButton, { controlPV: 'X', readbackPV: 'X', label: 'B' }, 'button');
    expect(el.style.borderWidth).toBe('');
  });

  it('asked for, it draws the border while its state channel is in alarm', () => {
    severity = AlarmSeverity.MAJOR;
    const props = { controlPV: 'X', readbackPV: 'X', label: 'B', alarmSensitiveBorder: true };
    const el = draw(W.CarbonPVButton, props, 'button');
    expect(el.style.borderWidth).toBe('2px');
    expect(el.style.borderStyle).toBe('solid');
  });
});

describe('PVButton without a control channel (a button that runs actions)', () => {
  it('draws the border in the severity of its readback', () => {
    severity = AlarmSeverity.MAJOR;
    const props = { readbackPV: 'X', label: 'B', alarmSensitiveBorder: true };
    const el = draw(W.CarbonPVButton, props, 'button');
    expect(el.style.borderWidth).toBe('2px');
    expect(el.style.borderStyle).toBe('solid');
  });
});

describe('PVToggle alarm border', () => {
  it('without alarmSensitiveBorder it has no border in alarm', () => {
    severity = AlarmSeverity.MAJOR;
    const el = draw(W.CarbonPVToggle, { pvName: 'X' }, 'div');
    expect(el.style.borderWidth).toBe('');
    expect(el.style.borderStyle).toBe('');
  });

  it('asked for, it draws the border while in alarm', () => {
    severity = AlarmSeverity.MAJOR;
    const el = draw(W.CarbonPVToggle, { pvName: 'X', alarmSensitiveBorder: true }, 'div');
    expect(el.style.borderWidth).toBe('2px');
    expect(el.style.borderStyle).toBe('solid');
  });
});
