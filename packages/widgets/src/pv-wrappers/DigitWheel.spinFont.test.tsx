// The selected-digit wheel (caSpinbox) scales its digit font to the widget
// as SNumeric does, whatever font the screen states (caspinbox.cpp:43,
// snumeric.cpp:790-800): min(80, h/2 + 2, w/(digits + 1)) pt, at least 3.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    severity: 0,
    displayValue: '',
    units: '',
    connected: true,
    value: 12,
    precision: 0,
    valueKind: 'scalar',
    lowerLimit: -100000,
    upperLimit: 100000,
    put: () => {},
  }),
}));

const { CarbonPVSpinbox } = await import('./CarbonWidgets.js');
const { spinFontPt } = await import('./DigitWheel.js');
const Spin = CarbonPVSpinbox as React.FC<WidgetRendererProps>;
afterEach(cleanup);

function digitFont(props: Record<string, unknown>, width: number, height: number): number {
  const r = render(
    <Spin
      id="w"
      type={'pv-spinbox' as WidgetRendererProps['type']}
      layout={{ x: 0, y: 0, width, height } as WidgetRendererProps['layout']}
      props={{ pvName: 'DEV:SP', digitStepping: 'selected-digit', ...props } as never}
      isSelected={false}
      isEditing={false}
    />
  );
  const digit = r.container.querySelector('[data-digit="0"]') as HTMLElement;
  return parseFloat(digit.style.fontSize);
}

describe('spinFontPt (snumeric.cpp:790-800)', () => {
  it('takes the smallest of 80, h/2 + 2 and w/(digits + 1), in whole points', () => {
    expect(spinFontPt(61, 30, { int: 2, dec: 0 })).toBe(17); // 30/2 + 2
    expect(spinFontPt(61, 60, { int: 2, dec: 0 })).toBe(20); // 61/3
    expect(spinFontPt(100, 30, { int: 4, dec: 2 })).toBe(14); // 100/7
    expect(spinFontPt(5000, 5000, { int: 1, dec: 0 })).toBe(80);
    expect(spinFontPt(10, 2, { int: 6, dec: 2 })).toBe(3);
  });
});

describe('selected-digit wheel font', () => {
  it('draws the digits at that size in pixels (96 dpi)', () => {
    const pt = spinFontPt(61, 30, { int: 2, dec: 0 });
    expect(digitFont({ integerDigits: 2, decimalDigits: 0 }, 61, 30)).toBeCloseTo(
      (pt * 96) / 72,
      2
    );
  });

  it('scales over a stated font size, as caSpinbox always does', () => {
    const pt = spinFontPt(61, 30, { int: 2, dec: 0 });
    expect(digitFont({ integerDigits: 2, decimalDigits: 0, fontSize: 40 }, 61, 30)).toBeCloseTo(
      (pt * 96) / 72,
      2
    );
  });
});
