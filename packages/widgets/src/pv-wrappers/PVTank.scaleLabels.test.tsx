// caThermo's scale labels on the tank (runtime look `tankLook: 'qwt'`):
// - Qwt writes each label as QLocale().toString(value)
//   (qwt_abstract_scale_draw.cpp:375-378); caThermo has no scale draw of its
//   own, its format writes only the value text (cathermo.cpp:495-522, 558-585).
// - A range stated high to low (minValue 900, maxValue -100) is QwtThermo's
//   inverted scale (qwt_thermo_marker.cpp:366, 657-737), not 0..100.
// - Every label lies whole inside the box: the labels never leave the scale's
//   room, the pipe gives up room before a label is cut.
// - A minus sign is a solid one-pixel rule, so "-100" never reads "100".
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

type State = {
  connected: boolean;
  value: unknown;
  lowerLimit?: number;
  upperLimit?: number;
};
let pvState: State;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: pvState.connected,
    value: pvState.value,
    lowerLimit: pvState.lowerLimit,
    upperLimit: pvState.upperLimit,
    severity: 0,
    precision: 2,
  }),
}));

const { CarbonPVTank } = await import('./CarbonWidgets.js');
const Tank = CarbonPVTank as React.FC<WidgetRendererProps>;

afterEach(cleanup);
beforeEach(() => {
  pvState = { connected: true, value: 60 };
});

function tank(props: Record<string, unknown>, width: number, height: number) {
  const { container } = render(
    <Tank
      id="t"
      type="PVTank"
      layout={{ x: 0, y: 0, width, height }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:LVL', tankLook: 'qwt', ...props }}
    />
  );
  return container.querySelector('.carbon-pv-tank') as HTMLElement;
}

const spans = (t: HTMLElement) => [
  ...t.querySelectorAll<HTMLElement>('.carbon-pv-tank__scale > span'),
];
const labels = (t: HTMLElement) => spans(t).map((s) => s.textContent);
const px = (v: string | undefined) => Number.parseFloat(v ?? '0');

/** A sans face's advance (Helvetica, Arial), em: what the runtime's labelBox reckons with. */
function textWidth(text: string, font: number): number {
  let em = 0;
  for (const c of text)
    em += /[0-9]/.test(c)
      ? 0.556
      : (({ '.': 0.278, '-': 0.333, '+': 0.584, e: 0.556 } as Record<string, number>)[c] ?? 0.6);
  return em * font;
}

// gauges-value-peak w-003..w-013: 45 x 150, 0..100, decimal format, 8 px.
const AUDIT = {
  minValue: 0,
  maxValue: 100,
  limitsFromPV: false,
  fillColor: '#000000',
  emptyColor: '#b3b3b3',
  foregroundColor: '#000000',
  backgroundColor: '#e0e0e0',
  fontSize: 8,
  format: 'decimal',
};

describe("caThermo's scale labels are Qwt's plain numbers", () => {
  it('0..100 in decimal format: 0, 20, ... 100, not the value format (w-003..w-013)', () => {
    expect(labels(tank({ ...AUDIT, precision: 3, precisionFromPV: false }, 45, 150))).toEqual([
      '0',
      '20',
      '40',
      '60',
      '80',
      '100',
    ]);
  });

  it('exponential format: 0, 2, ... 10 (status-fidelity w-016)', () => {
    pvState = { connected: true, value: 3, lowerLimit: 0, upperLimit: 10 };
    const t = tank(
      {
        ...AUDIT,
        minValue: undefined,
        maxValue: undefined,
        limitsFromPV: true,
        format: 'exponential',
        precision: 2,
        precisionFromPV: false,
        exponentForm: 'printf',
      },
      30,
      110
    );
    expect(labels(t)).toEqual(['0', '2', '4', '6', '8', '10']);
  });

  it('the value text keeps the widget format', () => {
    const t = tank({ ...AUDIT, showValue: true, precision: 3, precisionFromPV: false }, 45, 150);
    expect(t.querySelector('.carbon-pv-tank__value')!.textContent).toBe('60.000');
  });

  it('a tank from another source keeps its format on the scale', () => {
    const t = tank(
      { ...AUDIT, tankLook: undefined, precision: 1, precisionFromPV: false },
      65,
      330
    );
    expect(labels(t)).toContain('100.0');
  });
});

describe('a range stated high to low (tests w-362, w-370, w-371)', () => {
  const REVERSED = { ...AUDIT, minValue: 900, maxValue: -100, limitsFromPV: true };

  it('draws the reversed scale: 900 at the bottom, -100 at the top', () => {
    const t = tank(REVERSED, 65, 330);
    const at = Object.fromEntries(spans(t).map((s) => [s.textContent, s.style.bottom]));
    expect(at['900']).toBe('0%');
    expect(at['-100']).toBe('100%');
    expect(Object.keys(at)).toContain('400');
  });

  it('fills from the top (the -100 end) down to the value', () => {
    pvState = { connected: true, value: 400 };
    const fill = tank(REVERSED, 65, 330).querySelector<HTMLElement>('.carbon-pv-tank__fill')!;
    expect(fill.style.top).toBe('0%');
    expect(px(fill.style.height)).toBeCloseTo(50, 3);
  });

  it('a horizontal one runs 900 on the left', () => {
    pvState = { connected: true, value: 400 };
    const t = tank(
      { ...REVERSED, orientation: 'horizontal', scaleVisible: false, showValue: true },
      132,
      25
    );
    const fill = t.querySelector<HTMLElement>('.carbon-pv-tank__fill')!;
    expect(fill.style.right).toBe('0%');
    expect(px(fill.style.width)).toBeCloseTo(50, 3);
  });

  it('a range that is no range stays 0..100', () => {
    expect(labels(tank({ ...AUDIT, minValue: 5, maxValue: 5 }, 65, 330))).toEqual([
      '0',
      '20',
      '40',
      '60',
      '80',
      '100',
    ]);
  });
});

describe('every label lies whole inside the box', () => {
  /** The room across the box the scales and the pipe share, and what each takes. */
  function across(t: HTMLElement, horizontal: boolean, size: number) {
    const scales = [...t.querySelectorAll<HTMLElement>('.carbon-pv-tank__scale')];
    const body = t.querySelector<HTMLElement>('.carbon-pv-tank__body')!;
    const basis = (s: HTMLElement) => px(s.style.flex.split(' ')[2]);
    const pipe = px(horizontal ? body.style.minHeight : body.style.minWidth);
    return { scales, used: pipe + scales.reduce((a, s) => a + basis(s), 0), room: size - 4, basis };
  }

  it('a vertical scale never shrinks below its widest label and the gap (status-fidelity w-015)', () => {
    pvState = { connected: true, value: 3, lowerLimit: 0, upperLimit: 10 };
    const t = tank(
      { ...AUDIT, minValue: undefined, maxValue: undefined, limitsFromPV: true },
      30,
      110
    );
    const { scales, used, room, basis } = across(t, false, 30);
    expect(used).toBeLessThanOrEqual(room);
    for (const s of scales) {
      expect(s.style.flex.startsWith('0 0 ')).toBe(true);
      const font = px(s.style.fontSize);
      for (const l of s.querySelectorAll<HTMLElement>(':scope > span')) {
        const off = px(l.style.right || l.style.left);
        expect(off).toBeGreaterThanOrEqual(9);
        expect(off + textWidth(l.textContent ?? '', font)).toBeLessThanOrEqual(basis(s));
      }
    }
  });

  it('a horizontal tank of 45 x 150 with a 27 px font keeps its pipe and fits its labels along (gauges-value-peak w-008)', () => {
    const t = tank(
      {
        ...AUDIT,
        scaleVisible: false,
        oppositeScaleVisible: true,
        orientation: 'horizontal',
        fontSize: 27,
      },
      45,
      150
    );
    const pad = px(t.style.padding.split(' ')[1]);
    // The pipe keeps most of the length between the end labels.
    expect(45 - 2 * pad).toBeGreaterThanOrEqual(20);
    const shown = spans(t);
    expect(shown.length).toBeGreaterThanOrEqual(2);
    expect(shown[0]!.textContent).toBe('0');
    expect(shown[shown.length - 1]!.textContent).toBe('100');
    for (const s of shown) {
      const font = px(s.parentElement!.style.fontSize);
      // An end label's half lies inside the padding the bar is inset by.
      expect(textWidth(s.textContent ?? '', font) / 2).toBeLessThanOrEqual(pad + 0.5);
    }
  });

  it('labels that cannot fit whole even with the pipe at 4 px are left out, their marks kept', () => {
    pvState = { connected: true, value: 3, lowerLimit: -100000, upperLimit: 900000 };
    const t = tank(
      { ...AUDIT, minValue: undefined, maxValue: undefined, limitsFromPV: true },
      22,
      110
    );
    expect(spans(t)).toHaveLength(0);
    expect(t.querySelectorAll('.carbon-pv-tank__tick').length).toBeGreaterThan(0);
  });
});

describe('a minus sign at a small size (tests w-348, w-349)', () => {
  it('is a solid rule one pixel high in the label colour, the text still reading "-100"', () => {
    pvState = { connected: true, value: 3, lowerLimit: -100, upperLimit: 900 };
    const t = tank(
      { ...AUDIT, minValue: undefined, maxValue: undefined, limitsFromPV: true },
      65,
      330
    );
    const low = spans(t).find((s) => s.textContent === '-100')!;
    expect(low).toBeDefined();
    const minus = low.querySelector<HTMLElement>('.carbon-pv-tank__minus')!;
    expect(minus).not.toBeNull();
    expect(minus.style.borderTopWidth).toBe('1px');
    expect(minus.style.borderTopStyle).toBe('solid');
    expect(px(minus.style.width)).toBeGreaterThanOrEqual(3);
    expect(minus.style.color).toBe('transparent');
  });
});
