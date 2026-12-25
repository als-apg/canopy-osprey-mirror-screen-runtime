// The tank's caQtDM fields: the fill direction (`fillReversed`), the six
// `fillMode`s, alarm zones from the channel's alarm limits, the scale-label
// format, and alarm colouring of the fill. With none of them the tank draws as
// before (PVLevel.test.tsx).
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

interface State {
  connected: boolean;
  value: unknown;
  lowerLimit?: number;
  upperLimit?: number;
  severity?: number;
  precision?: number;
  alarmLimits?: Record<string, number | null>;
}
let pvState: State;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: pvState.connected,
    value: pvState.value,
    lowerLimit: pvState.lowerLimit,
    upperLimit: pvState.upperLimit,
    severity: pvState.severity ?? 0,
    precision: pvState.precision ?? 0,
    alarmLimits: pvState.alarmLimits,
  }),
}));

const { CarbonPVTank } = await import('./CarbonWidgets.js');
const Tank = CarbonPVTank as React.FC<WidgetRendererProps>;

afterEach(cleanup);
beforeEach(() => {
  pvState = { connected: true, value: 25 };
});

const RANGE = { minValue: 0, maxValue: 100, limitsFromPV: false };

function show(props: Record<string, unknown>) {
  const { container } = render(
    <Tank
      id="t"
      type="PVTank"
      layout={{ x: 0, y: 0, width: 80, height: 200 }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:LVL', ...RANGE, ...props }}
    />
  );
  return container.querySelector('.carbon-pv-tank') as HTMLElement;
}

const fill = (tank: HTMLElement) =>
  tank.querySelector('.carbon-pv-tank__fill') as HTMLElement | null;
const marker = (tank: HTMLElement) =>
  tank.querySelector('.carbon-pv-tank__marker') as HTMLElement | null;
const labels = (tank: HTMLElement) =>
  [...tank.querySelector('.carbon-pv-tank__scale')!.querySelectorAll('span')].map(
    (s) => s.textContent
  );

describe('PVTank fill direction', () => {
  it('fills from the bottom by default', () => {
    const f = fill(show({}))!;
    expect(f.style.bottom).toBe('0px');
    expect(f.style.height).toBe('25%');
  });

  it('fills from the top when reversed (vertical)', () => {
    const f = fill(show({ fillReversed: true }))!;
    expect(f.style.top).toBe('0%');
    expect(f.style.bottom).toBe('');
    expect(f.style.height).toBe('25%');
  });

  it('fills from the right when reversed (horizontal)', () => {
    const f = fill(show({ orientation: 'horizontal', fillReversed: true }))!;
    expect(f.style.right).toBe('0%');
    expect(f.style.left).toBe('');
    expect(f.style.width).toBe('25%');
  });
});

describe('PVTank fillMode', () => {
  it('minimum fills from the range start', () => {
    pvState = { connected: true, value: 40 };
    const f = fill(show({ fillMode: 'minimum', minValue: -100 }))!;
    expect(f.style.height).toBe('70%');
  });

  it('zero fills from 0 to the value, below 0 too', () => {
    pvState = { connected: true, value: -50 };
    const f = fill(show({ fillMode: 'zero', minValue: -100 }))!;
    expect(f.style.bottom).toBe('25%');
    expect(f.style.height).toBe('25%');
  });

  it('reference fills from the reference', () => {
    pvState = { connected: true, value: 80 };
    const f = fill(show({ fillMode: 'reference', reference: 60 }))!;
    expect(f.style.bottom).toBe('60%');
    expect(f.style.height).toBe('20%');
  });

  it('center fills from the middle of the range', () => {
    pvState = { connected: true, value: 20 };
    const f = fill(show({ fillMode: 'center' }))!;
    expect(f.style.bottom).toBe('20%');
    expect(f.style.height).toBe('30%');
  });

  it('center fills from the middle, from the top when reversed', () => {
    pvState = { connected: true, value: 20 };
    const f = fill(show({ fillMode: 'center', fillReversed: true }))!;
    expect(f.style.top).toBe('20%');
    expect(f.style.height).toBe('30%');
  });

  it('whole fills the bar and marks the value', () => {
    const tank = show({ fillMode: 'whole', foregroundColor: '#00ff00' });
    expect(fill(tank)!.style.height).toBe('100%');
    const m = marker(tank)!;
    expect(m.style.bottom).toBe('calc(25% - 1px)');
    expect(m.style.backgroundColor).toBe('rgb(0, 255, 0)');
  });

  it('marker draws only a narrow band at the value', () => {
    const f = fill(show({ fillMode: 'marker', fillColor: '#ff0000' }))!;
    expect(f.style.bottom).toBe('calc(25% - 2px)');
    expect(f.style.height).toBe('4px');
    expect(f.style.backgroundColor).toBe('rgb(255, 0, 0)');
  });

  it('marker band runs across when horizontal', () => {
    const f = fill(show({ fillMode: 'marker', orientation: 'horizontal' }))!;
    expect(f.style.left).toBe('calc(25% - 2px)');
    expect(f.style.width).toBe('4px');
  });
});

describe('PVTank zones', () => {
  const COLORS = {
    normalZoneColor: '#00ff00',
    warningZoneColor: '#ffff00',
    alarmZoneColor: '#ff0000',
  };
  const LIMITS = { lowAlarm: 10, lowWarning: 20, highWarning: 70, highAlarm: 90 };

  it('value colours the fill by the zone the value is in, from the channel limits', () => {
    pvState = { connected: true, value: 15, alarmLimits: LIMITS };
    expect(fill(show({ zones: 'value', ...COLORS }))!.style.backgroundColor).toBe(
      'rgb(255, 255, 0)'
    );
    cleanup();
    pvState = { connected: true, value: 50, alarmLimits: LIMITS };
    expect(fill(show({ zones: 'value', ...COLORS }))!.style.backgroundColor).toBe('rgb(0, 255, 0)');
  });

  it('bands draws the five zones under the fill, clipped to the level', () => {
    pvState = { connected: true, value: 50, alarmLimits: LIMITS };
    const f = fill(show({ zones: 'bands', ...COLORS }))!;
    const image = f.getAttribute('style')!;
    expect(image).toContain('linear-gradient(to top');
    expect(image).toContain('#ff0000 0%');
    expect(image).toContain('#ff0000 10%');
    expect(image).toContain('#ffff00 10%');
    expect(image).toContain('#00ff00 20%');
    expect(image).toContain('#00ff00 70%');
    expect(f.style.clipPath).toBe('inset(50% 0 0% 0)');
  });

  it('blend draws a gradient with stops at the limit midpoints', () => {
    pvState = { connected: true, value: 50, alarmLimits: LIMITS };
    const image = fill(show({ zones: 'blend', ...COLORS, fillReversed: true }))!.getAttribute(
      'style'
    )!;
    expect(image).toContain('linear-gradient(to bottom');
    expect(image).toContain('#ffff00 15%');
    expect(image).toContain('#00ff00 45%');
  });

  it('stated limits win when zoneLimitsFrom is stated', () => {
    pvState = { connected: true, value: 50, alarmLimits: LIMITS };
    const f = fill(
      show({
        zones: 'value',
        zoneLimitsFrom: 'stated',
        zoneLimits: { lowAlarm: 0, lowWarning: 0, highWarning: 40, highAlarm: 60 },
        ...COLORS,
      })
    )!;
    expect(f.style.backgroundColor).toBe('rgb(255, 255, 0)');
  });
});

describe('PVTank scale labels', () => {
  it('stays the bare numbers when no format is stated', () => {
    expect(labels(show({ maxValue: 10 }))).toEqual(['0', '2', '4', '6', '8', '10']);
  });

  it('writes the labels with the format and the widget precision', () => {
    expect(
      labels(show({ maxValue: 10, format: 'decimal', precision: 1, precisionFromPV: false }))
    ).toEqual(['0.0', '2.0', '4.0', '6.0', '8.0', '10.0']);
  });

  it('takes the channel precision unless precisionFromPV is false', () => {
    pvState = { connected: true, value: 2, precision: 2 };
    expect(labels(show({ maxValue: 10, format: 'decimal' }))[1]).toBe('2.00');
  });

  it('writes the exponent in printf form when asked', () => {
    expect(
      labels(
        show({
          maxValue: 10,
          format: 'exponential',
          precision: 1,
          precisionFromPV: false,
          exponentForm: 'printf',
        })
      )[1]
    ).toBe('2.0e+00');
  });

  it('formatTemplate overrides format and precision', () => {
    expect(labels(show({ maxValue: 10, format: 'decimal', formatTemplate: '%.2f V' }))[1]).toBe(
      '2.00 V'
    );
  });
});

describe('PVTank alarm colouring', () => {
  it('fills with the severity colour', () => {
    pvState = { connected: true, value: 25, severity: 2 };
    const f = fill(show({ alarmSensitiveContent: true, fillColor: '#0000ff' }))!;
    expect(f.style.backgroundColor).toBe('rgb(255, 0, 0)');
  });

  it('keeps fillColor when not alarm-sensitive', () => {
    pvState = { connected: true, value: 25, severity: 2 };
    expect(fill(show({ fillColor: '#0000ff' }))!.style.backgroundColor).toBe('rgb(0, 0, 255)');
  });

  it('fills white while disconnected', () => {
    pvState = { connected: false, value: 25 };
    const f = fill(show({ alarmSensitiveContent: true }))!;
    expect(f.style.backgroundColor).toBe('rgb(255, 255, 255)');
  });

  // A lost caThermo is white in every colour mode, Static too: caqtdm_lib.cpp:5774
  // SetColorsNotConnected -> setAlarmColors(NOTCONNECTED) -> setColors(white,
  // white, white) (cathermo.cpp:315-325, 145-154).
  it("with the source look disconnectedLook 'white', a static-colour tank goes white when lost", () => {
    pvState = { connected: false, value: 25 };
    const tank = show({
      disconnectedLook: 'white',
      fillColor: '#ffaa00',
      backgroundColor: '#ffaa00',
      emptyColor: '#cc8800',
    });
    expect(tank.style.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(fill(tank)!.style.backgroundColor).toBe('rgb(255, 255, 255)');
  });

  it('keeps its static colours when connected, and without the look when lost', () => {
    const props = { fillColor: '#ffaa00', backgroundColor: '#ffaa00', emptyColor: '#cc8800' };
    expect(show({ disconnectedLook: 'white', ...props }).style.backgroundColor).toBe(
      'rgb(255, 170, 0)'
    );
    cleanup();
    pvState = { connected: false, value: 25 };
    const tank = show(props);
    expect(tank.style.backgroundColor).toBe('rgb(255, 170, 0)');
    expect(fill(tank)).toBeNull();
  });
});

describe("the bar keeps caThermo's pipe width beside its scale", () => {
  function sized(width: number, height: number, props: Record<string, unknown>) {
    const { container } = render(
      <Tank
        id="t"
        type="PVTank"
        layout={{ x: 0, y: 0, width, height }}
        isSelected={false}
        isEditing={false}
        props={{ pvName: 'DEV:LVL', ...RANGE, ...props }}
      />
    );
    const tank = container.querySelector('.carbon-pv-tank') as HTMLElement;
    return {
      body: tank.querySelector('.carbon-pv-tank__body') as HTMLElement,
      scale: tank.querySelector('.carbon-pv-tank__scale') as HTMLElement | null,
    };
  }

  it('a narrow vertical tank: two fifths of its width less 4 px, the scale giving way', () => {
    // cathermo.cpp:431: pipewidth = width()*2/5-4; 30 px -> 8 px.
    const { body, scale } = sized(30, 110, {});
    expect(body.style.minWidth).toBe('8px');
    expect(scale!.style.flexShrink).toBe('1');
    expect(scale!.style.minWidth).toBe('0');
  });

  it('a horizontal tank: two fifths of its height less 4 px', () => {
    const { body } = sized(150, 30, { orientation: 'horizontal' });
    expect(body.style.minHeight).toBe('8px');
    expect(body.style.minWidth).toBe('0');
  });

  it('without a scale the bar has the whole box and no minimum', () => {
    const { body, scale } = sized(30, 110, { scaleVisible: false });
    expect(scale).toBeNull();
    expect(body.style.minWidth).toBe('0');
  });
});
