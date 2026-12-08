// The Phoebus alarm presentation (PhoebusAlarmContext under the `edm` mode):
// the alarm border is an outline per severity in the screen's colours, a
// disconnected readout shows `<NAME>` in the dotted DISCONNECTED frame, and
// every PV widget that asks for a border draws it in that style.

import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { PhoebusAlarmContext, RenderModeContext } from '../renderMode.js';
import type { RenderMode } from '../renderMode.js';
import { alarmBorderStyle } from '../alarm.js';
import type { AlarmPalette } from '../alarm.js';

const livePV = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));
vi.mock('@slaclab/canopy-react', () => ({
  usePV: () => ({
    address: 'DEV:PV1',
    connected: true,
    value: 1,
    displayValue: '1.00',
    enumChoices: ['Off', 'On'],
    severity: AlarmSeverity.MINOR,
    precision: 2,
    put: vi.fn(),
    ...livePV.current,
  }),
}));

const W = await import('./CarbonWidgets.js');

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
  Comp: unknown,
  props: Record<string, unknown>,
  { mode = 'edm', pv }: { mode?: RenderMode; pv?: Record<string, unknown> } = {}
) {
  livePV.current = pv ?? null;
  const C = Comp as React.FC<WidgetRendererProps>;
  return render(
    <RenderModeContext.Provider value={mode}>
      <PhoebusAlarmContext.Provider value={PALETTE}>
        <C
          id="w"
          type="PVTextDisplay"
          layout={{ x: 0, y: 0, width: 80, height: 20 }}
          props={props}
          isSelected={false}
          isEditing={false}
        />
      </PhoebusAlarmContext.Provider>
    </RenderModeContext.Provider>
  ).container;
}

describe('alarmBorderStyle phoebus frame', () => {
  it.each([
    [AlarmSeverity.MINOR, 2, 'solid'],
    [AlarmSeverity.MAJOR, 3, 'double'],
    [AlarmSeverity.INVALID, 2, 'dashed'],
    [AlarmSeverity.DISCONNECTED, 4, 'dotted'],
  ])('severity %s draws a %s px %s outline outside the box', (severity, width, style) => {
    expect(alarmBorderStyle(severity, true, PALETTE, 'phoebus')).toEqual({
      outlineColor: PALETTE[severity],
      outlineWidth: width,
      outlineStyle: style,
      outlineOffset: 0,
    });
  });

  it('draws nothing at NO_ALARM or when the widget does not ask', () => {
    expect(alarmBorderStyle(AlarmSeverity.NO_ALARM, true, PALETTE, 'phoebus')).toEqual({});
    expect(alarmBorderStyle(AlarmSeverity.MAJOR, false, PALETTE, 'phoebus')).toEqual({});
  });
});

describe('readout under the Phoebus presentation', () => {
  const box = (c: HTMLElement) => c.querySelector('.carbon-pv-display') as HTMLElement;

  it('frames a MINOR value in the screen colour', () => {
    const c = draw(W.CarbonPVTextDisplay, { pvName: 'DEV:PV1', alarmSensitiveBorder: true });
    expect(box(c).style.outlineStyle).toBe('solid');
    expect(box(c).style.outlineColor).toBe('rgb(255, 255, 0)');
  });

  it('shows a disconnected channel as <NAME> in the dotted DISCONNECTED frame', () => {
    const c = draw(
      W.CarbonPVTextDisplay,
      { pvName: 'DEV:PV1', backgroundColor: '#dadada' },
      { pv: { connected: false, severity: AlarmSeverity.DISCONNECTED } }
    );
    expect(c.querySelector('.carbon-pv-display__value')?.textContent).toBe('<DEV:PV1>');
    expect(box(c).style.outlineStyle).toBe('dotted');
    expect(box(c).style.outlineWidth).toBe('4px');
    expect(box(c).style.outlineColor).toBe('rgb(200, 0, 200)');
    expect(box(c).style.backgroundColor).toBe('rgb(218, 218, 218)');
  });

  it("the 'carbon' mode ignores it", () => {
    const c = draw(
      W.CarbonPVTextDisplay,
      { pvName: 'DEV:PV1', alarmSensitiveBorder: true },
      { mode: 'carbon' }
    );
    expect(box(c).style.outlineStyle).toBe('');
    expect(box(c).style.borderStyle).toBe('solid');
  });
});

describe('PV widgets that ask for an alarm border', () => {
  it.each([
    ['checkbox', W.CarbonPVCheckbox],
    ['byte indicator', W.CarbonPVByteIndicator],
    ['slider', W.CarbonPVSlider],
    ['progress bar', W.CarbonPVProgressBar],
    ['choice buttons', W.CarbonPVRadioGroup],
  ])('%s draws the frame while in alarm, and none without asking', (_name, Comp) => {
    const props = { pvName: 'DEV:PV1', variant: 'buttons', customItems: ['A', 'B'] };
    const asked = draw(Comp, { ...props, alarmSensitiveBorder: true });
    expect((asked.firstElementChild as HTMLElement).style.outlineStyle).toBe('solid');
    cleanup();
    const plain = draw(Comp, props);
    expect((plain.firstElementChild as HTMLElement).style.outlineStyle).toBe('');
  });
});

describe('the face of a readout of a converted Phoebus display', () => {
  it('draws its family with a generic fallback, in its weight', () => {
    const container = draw(W.CarbonPVTextDisplay, {
      pvName: 'DEV:PV1',
      fontFamily: 'Liberation Sans',
      fontBold: true,
    });
    const value = container.querySelector('.carbon-pv-display__value') as HTMLElement;
    expect(value.style.fontFamily).toBe('"Liberation Sans", sans-serif');
    expect(value.style.fontWeight).toBe('700');
  });
});

describe('a readout of a converted Phoebus display', () => {
  it('has no inset or field border, sets its value at the top and clips it at the box', () => {
    const container = draw(
      W.CarbonPVTextDisplay,
      { pvName: 'DEV:PV1', foregroundColor: '#000000', fontSize: 14 },
      { pv: { severity: AlarmSeverity.NO_ALARM } }
    );
    const box = container.querySelector('.carbon-pv-display') as HTMLElement;
    const value = container.querySelector('.carbon-pv-display__value') as HTMLElement;
    expect([box.style.paddingLeft, box.style.borderWidth, box.style.alignItems]).toEqual([
      '0px',
      '0px',
      'flex-start',
    ]);
    expect(value.style.textOverflow).toBe('clip');
    expect(value.style.whiteSpace).toBe('pre');
  });

  it('wraps a value with its units and keeps only the first line in a box one line high', () => {
    // "0.000 Ampere" in a box 20 px high: Phoebus wraps it in two lines and shows the first.
    const container = draw(
      W.CarbonPVTextDisplay,
      { pvName: 'DEV:PV1', foregroundColor: '#000000', fontSize: 14, wrapWords: true },
      { pv: { severity: AlarmSeverity.NO_ALARM, displayValue: '0.000 Ampere' } }
    );
    const value = container.querySelector('.carbon-pv-display__value') as HTMLElement;
    expect(value.textContent).toBe('0.000 Ampere');
    expect(value.style.whiteSpace).toBe('pre-wrap');
    expect(value.style.maxHeight).toBe('16.1px');
    expect(value.style.overflow).toBe('hidden');
  });

  it('breaks a value too wide for its box at the character, so the box shows what fits whole', () => {
    // "0.0000" is wider than 41 px at 14 px: Phoebus shows "0.000", its last digit on a hidden line.
    const container = draw(
      W.CarbonPVTextDisplay,
      { pvName: 'DEV:PV1', foregroundColor: '#000000', fontSize: 14, wrapWords: true },
      { pv: { severity: AlarmSeverity.NO_ALARM, displayValue: '0.0000' } }
    );
    const value = container.querySelector('.carbon-pv-display__value') as HTMLElement;
    expect(value.style.overflowWrap).toBe('anywhere');
    cleanup();
    // Without wrapWords the line is cut at the box's edge.
    const single = draw(
      W.CarbonPVTextDisplay,
      { pvName: 'DEV:PV1', foregroundColor: '#000000', fontSize: 14, wrapWords: false },
      { pv: { severity: AlarmSeverity.NO_ALARM, displayValue: '0.0000' } }
    );
    expect(
      (single.querySelector('.carbon-pv-display__value') as HTMLElement).style.overflowWrap
    ).toBe('');
  });
});

describe('a button of a converted Phoebus display', () => {
  it('wraps its label at the button, centred, and keeps the lines that fit', () => {
    const container = draw(W.CarbonPVButton, { label: 'SR Magnet Power Supplies', fontSize: 14 });
    const button = container.querySelector('button') as HTMLElement;
    const label = button.querySelector('span') as HTMLElement;
    expect(label.textContent).toBe('SR Magnet Power Supplies');
    expect([label.style.whiteSpace, label.style.textAlign]).toEqual(['pre-wrap', 'center']);
    // 20 px high: one line of 16.1 px.
    expect(label.style.maxHeight).toBe('16.1px');
    expect(button.style.padding).toBe('0px 1.4px');
  });
});
