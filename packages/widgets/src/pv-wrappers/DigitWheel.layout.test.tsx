// The per-digit wheel's layout, by caQtDM's ENumeric: one grid column per
// digit holding its ▲, the digit and its ▼ (enumeric.cpp:182-247), the digit
// font scaled to the widget (enumeric.cpp:856-872), and caApplyNumeric's 3:1
// split between the wheel and APPLY (eapplynumeric.cpp:86-91).
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

interface Channel {
  connected: boolean;
  value: number | undefined;
  precision: number;
  valueKind?: string;
  lowerLimit: number;
  upperLimit: number;
}

let channel: Channel;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    severity: 0,
    displayValue: '',
    units: '',
    ...channel,
    put: () => {},
  }),
}));

const { CarbonPVSpinbox } = await import('./CarbonWidgets.js');
const { wheelFontPt, applyFontPx } = await import('./DigitWheel.js');
const Spin = CarbonPVSpinbox as React.FC<WidgetRendererProps>;

beforeEach(() => {
  channel = {
    connected: true,
    value: 1,
    precision: 2,
    valueKind: 'scalar',
    lowerLimit: -100000,
    upperLimit: 100000,
  };
});
afterEach(cleanup);

function show(props: Record<string, unknown>, width: number, height: number) {
  const r = render(
    <Spin
      id="w"
      type={'pv-spinbox' as WidgetRendererProps['type']}
      layout={{ x: 0, y: 0, width, height } as WidgetRendererProps['layout']}
      props={{ pvName: 'DEV:SP', digitStepping: 'per-digit', ...props } as never}
      isSelected={false}
      isEditing={false}
    />
  );
  const wheel = r.container.querySelector('.carbon-pv-digit-wheel') as HTMLElement;
  const grid = wheel.querySelector('[data-digit-grid]') as HTMLElement;
  return { r, wheel, grid };
}

describe('per-digit wheel layout (enumeric.cpp:182-247)', () => {
  it('puts each digit and its two buttons in one grid column', () => {
    const { r, grid } = show({ integerDigits: 3, decimalDigits: 2 }, 111, 81);
    for (let i = 0; i < 5; i++) {
      // sign in column 1, integer digits from column 2, the point, then the decimals
      const column = String(i < 3 ? i + 2 : i + 3);
      const up = r.getByRole('button', { name: `Increase digit ${i + 1}` });
      const down = r.getByRole('button', { name: `Decrease digit ${i + 1}` });
      const digit = grid.querySelector(`[data-digit="${i}"]`) as HTMLElement;
      expect([up.style.gridColumn, digit.style.gridColumn, down.style.gridColumn]).toEqual([
        column,
        column,
        column,
      ]);
      expect([up.style.gridRow, digit.style.gridRow, down.style.gridRow]).toEqual(['1', '2', '3']);
    }
    expect((grid.querySelector('[data-sign]') as HTMLElement).style.gridColumn).toBe('1');
    expect((grid.querySelector('[data-point]') as HTMLElement).style.gridColumn).toBe('5');
  });

  it('stretches the columns 3 (sign), 10 per digit and 1 (point), never below their text, the rows equally', () => {
    const { grid } = show({ integerDigits: 2, decimalDigits: 1 }, 200, 60);
    expect(grid.style.gridTemplateColumns).toBe(
      'minmax(min-content, 3fr) minmax(min-content, 10fr) minmax(min-content, 10fr) minmax(min-content, 1fr) minmax(min-content, 10fr)'
    );
    expect(grid.style.gridTemplateRows).toBe('repeat(3, minmax(0, 1fr))');
  });

  it('keeps an empty point column of stretch 1 without decimals', () => {
    const { grid } = show({ integerDigits: 2, decimalDigits: 0 }, 200, 60);
    expect(grid.style.gridTemplateColumns).toBe(
      'minmax(min-content, 3fr) minmax(min-content, 10fr) minmax(min-content, 10fr) minmax(min-content, 1fr)'
    );
    expect((grid.querySelector('[data-point]') as HTMLElement).textContent).toBe('');
  });
});

describe('digit font (enumeric.cpp:856-872)', () => {
  it('is min(80, h/4 - 2, w/(digits + 2 with decimals, + 1 without)) points, at least 5', () => {
    expect(wheelFontPt(111, 81, { int: 6, dec: 2 })).toBe(11); // 111/10
    expect(wheelFontPt(100, 40, { int: 6, dec: 2 })).toBe(8); // 40/4 - 2
    expect(wheelFontPt(100, 200, { int: 3, dec: 0 })).toBe(25); // 100/4
    expect(wheelFontPt(2000, 1000, { int: 1, dec: 0 })).toBe(80);
    expect(wheelFontPt(20, 20, { int: 6, dec: 2 })).toBe(5);
  });

  it('draws the sign, digits and point at that size in pixels (96 dpi)', () => {
    const { grid } = show({ integerDigits: 6, decimalDigits: 2 }, 100, 61);
    // min(61/4 - 2 = 13, 100/10 = 10) = 10 pt = 13.33 px
    for (const sel of ['[data-sign]', '[data-digit="0"]', '[data-point]']) {
      const el = grid.querySelector(sel) as HTMLElement;
      expect(parseFloat(el.style.fontSize)).toBeCloseTo((10 * 96) / 72, 2);
    }
  });

  it('scales an apply wheel to its 3/4 share of the width', () => {
    const { grid } = show({ integerDigits: 6, decimalDigits: 2, writeOn: 'apply' }, 160, 70);
    // the wheel is 120 of 160: min(70/4 - 2 = 15, 120/10 = 12) = 12 pt
    const digit = grid.querySelector('[data-digit="0"]') as HTMLElement;
    expect(parseFloat(digit.style.fontSize)).toBeCloseTo((12 * 96) / 72, 2);
  });
});

describe('apply wheel (eapplynumeric.cpp:86-91)', () => {
  it('splits the width 3:1 between the wheel and APPLY', () => {
    const { r, grid } = show({ integerDigits: 3, decimalDigits: 2, writeOn: 'apply' }, 111, 81);
    expect(grid.style.flex).toBe('3 1 0px');
    expect(r.getByRole('button', { name: 'APPLY' }).style.flex).toBe('1 1 0px');
  });

  it('fits the APPLY text to its quarter of the widget', () => {
    const { r } = show({ integerDigits: 6, decimalDigits: 2, writeOn: 'apply' }, 111, 81);
    const size = parseFloat(r.getByRole('button', { name: 'APPLY' }).style.fontSize);
    expect(size).toBeCloseTo(applyFontPx(111 / 4, 81), 5);
    // the text (3.3 em) fits the 27.75 px button less its borders
    expect(size * 3.3).toBeLessThanOrEqual(111 / 4 - 4 + 1e-9);
  });

  it('draws no APPLY without the apply mode', () => {
    const { r } = show({ integerDigits: 3, decimalDigits: 2 }, 111, 81);
    expect(r.queryByRole('button', { name: 'APPLY' })).toBeNull();
  });
});

describe('a disconnected wheel', () => {
  it('blanks the point with the sign and the digits', () => {
    channel = { ...channel, connected: false, value: undefined };
    const { grid } = show({ integerDigits: 3, decimalDigits: 2 }, 111, 81);
    expect((grid.querySelector('[data-point]') as HTMLElement).textContent).toBe('');
    expect((grid.querySelector('[data-sign]') as HTMLElement).textContent).toBe('');
    expect((grid.querySelector('[data-digit="0"]') as HTMLElement).textContent).toBe('');
  });

  it('keeps the point while connected', () => {
    const { grid } = show({ integerDigits: 3, decimalDigits: 2 }, 111, 81);
    expect((grid.querySelector('[data-point]') as HTMLElement).textContent).toBe('.');
  });
});
