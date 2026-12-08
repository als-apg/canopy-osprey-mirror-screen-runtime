// A label or readout of a converted Phoebus display draws its own border
// (borderWidth, borderColor) outside its box; an alarm frame replaces it while
// it shows. Other screens keep their look.

import type React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { widgetRegistry } from '../registry/WidgetRegistry.js';
import { registerBuiltinWidgets } from '../registry/registerBuiltins.js';
import { PhoebusAlarmContext, RenderModeContext } from '../renderMode.js';
import type { AlarmPalette } from '../alarm.js';

const livePV = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));
vi.mock('@slaclab/canopy-react', () => ({
  usePV: () => ({
    address: 'DEV:VALUE',
    connected: true,
    value: 1,
    displayValue: '1.00',
    severity: AlarmSeverity.NO_ALARM,
    precision: 2,
    put: vi.fn(),
    ...livePV.current,
  }),
}));

beforeAll(() => registerBuiltinWidgets());
afterEach(() => {
  cleanup();
  livePV.current = null;
});

const PALETTE: AlarmPalette = {
  [AlarmSeverity.NO_ALARM]: null,
  [AlarmSeverity.MINOR]: '#ffff00',
  [AlarmSeverity.MAJOR]: '#ff0000',
  [AlarmSeverity.INVALID]: '#ff00ff',
  [AlarmSeverity.DISCONNECTED]: '#c800c8',
};

function draw(
  type: 'StaticLabel' | 'PVTextDisplay',
  props: Record<string, unknown>,
  { palette = PALETTE, pv }: { palette?: AlarmPalette | null; pv?: Record<string, unknown> } = {}
): HTMLElement {
  livePV.current = pv ?? null;
  const C = widgetRegistry.get(type)!.component as React.FC<WidgetRendererProps>;
  return render(
    <RenderModeContext.Provider value="edm">
      <PhoebusAlarmContext.Provider value={palette}>
        <C
          id="w"
          type={type}
          layout={{ x: 0, y: 0, width: 98, height: 23 }}
          props={props}
          isSelected={false}
          isEditing={false}
        />
      </PhoebusAlarmContext.Provider>
    </RenderModeContext.Provider>
  ).container.firstElementChild as HTMLElement;
}

const BORDER = { borderWidth: 1, borderColor: '#000000' };

describe('Phoebus own border', () => {
  it('draws a label border outside the box', () => {
    const box = draw('StaticLabel', { text: 'Label', ...BORDER });
    expect(box.style.outlineWidth).toBe('1px');
    expect(box.style.outlineStyle).toBe('solid');
    expect(box.style.outlineColor).toBe('rgb(0, 0, 0)');
    expect(box.style.outlineOffset).toBe('0');
  });

  it('draws a readout border while there is no alarm', () => {
    const box = draw('PVTextDisplay', { pvName: 'DEV:VALUE', ...BORDER, borderColor: '#ff0000' });
    expect(box.style.outlineWidth).toBe('1px');
    expect(box.style.outlineColor).toBe('rgb(255, 0, 0)');
    expect(box.style.borderRadius).toBe('0');
  });

  it('lets the alarm frame replace the readout border', () => {
    const box = draw(
      'PVTextDisplay',
      { pvName: 'DEV:VALUE', alarmSensitiveBorder: true, ...BORDER },
      { pv: { severity: AlarmSeverity.MAJOR } }
    );
    expect(box.style.outlineWidth).toBe('3px');
    expect(box.style.outlineStyle).toBe('double');
    expect(box.style.outlineColor).toBe('rgb(255, 0, 0)');
  });

  it('lets the disconnected frame replace the readout border', () => {
    const box = draw(
      'PVTextDisplay',
      { pvName: 'DEV:VALUE', ...BORDER },
      { pv: { connected: false } }
    );
    expect(box.style.outlineWidth).toBe('4px');
    expect(box.style.outlineStyle).toBe('dotted');
  });

  it('draws no border of width 0 and none on other screens', () => {
    expect(draw('PVTextDisplay', { pvName: 'DEV:VALUE', borderWidth: 0 }).style.outlineWidth).toBe(
      ''
    );
    cleanup();
    expect(
      draw('PVTextDisplay', { pvName: 'DEV:VALUE', ...BORDER }, { palette: null }).style
        .outlineWidth
    ).toBe('');
    cleanup();
    expect(
      draw('StaticLabel', { text: 'Label', ...BORDER }, { palette: null }).style.outlineWidth
    ).toBe('');
  });
});
