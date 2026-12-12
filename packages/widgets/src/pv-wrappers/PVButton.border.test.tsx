// A PV button draws the border its props state (`borderWidth`, `borderStyle`,
// `borderColor`), such as caQtDM's caMessageButton's 3 px outset edge in a
// darker shade of its background, so adjacent buttons stand apart. A button
// that states none is drawn as before; an alarm border still wins.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let severity: AlarmSeverity = AlarmSeverity.NO_ALARM;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: !!address,
    value: 1,
    displayValue: '1',
    severity,
    precision: 0,
    put: vi.fn(),
  }),
}));

const W = await import('./CarbonWidgets.js');

afterEach(cleanup);

const base = {
  id: 'b-1',
  layout: { x: 0, y: 0, width: 131, height: 31 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function button(props: Record<string, unknown>): HTMLElement {
  const Comp = W.CarbonPVButton as React.FC<WidgetRendererProps>;
  const { container } = render(<Comp {...base} props={props} />);
  return container.querySelector('button') as HTMLElement;
}

describe('PVButton stated border', () => {
  it('draws an outset border in a darker shade of its background, as caMessageButton does', () => {
    const el = button({
      label: 'Standard',
      backgroundColor: '#e8e8e8',
      borderWidth: 3,
      borderStyle: 'outset',
    });
    expect(el.style.borderWidth).toBe('3px');
    expect(el.style.borderStyle).toBe('outset');
    // #e8e8e8 darker(150): (155, 155, 155).
    expect(el.style.borderColor).toBe('rgb(155, 155, 155)');
  });

  it('draws a stated border colour', () => {
    const el = button({ label: 'B', borderWidth: 2, borderStyle: 'solid', borderColor: '#ff0000' });
    expect(el.style.border).toBe('2px solid rgb(255, 0, 0)');
  });

  it('states none: no border, as before', () => {
    const el = button({ label: 'B', backgroundColor: '#e8e8e8' });
    expect(['', 'none']).toContain(el.style.borderStyle);
    expect(el.style.borderWidth).toBe('');
  });

  it('an alarm border wins over the stated one while in alarm', () => {
    severity = AlarmSeverity.MAJOR;
    const el = button({
      controlPV: 'X',
      readbackPV: 'X',
      label: 'B',
      alarmSensitiveBorder: true,
      borderWidth: 3,
      borderStyle: 'outset',
    });
    expect(el.style.borderStyle).toBe('solid');
    severity = AlarmSeverity.NO_ALARM;
  });
});
