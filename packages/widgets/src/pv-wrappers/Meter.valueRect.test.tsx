// caMeter writes its value in the rect (0.2 w, 0.85 h, 0.6 w, 0.1 h),
// bottom-aligned and centred, its font shrunk from 80 pt by 5 % steps until
// the text fits that rect (drawScaleContents, cameter.cpp:168-203); here
// never below 8 px (ND-64), the rect widening to the box where the text at
// 8 px is wider and rising where it is taller, so the text stays whole.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let pvState: { connected: boolean; value: unknown };

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: pvState.connected,
    value: pvState.value,
    displayValue: String(pvState.value),
    units: '',
    severity: 0,
    precision: 0,
  }),
}));

const { CarbonPVMeter } = await import('./CarbonWidgets.js');
const Meter = CarbonPVMeter as React.FC<WidgetRendererProps>;

afterEach(cleanup);
beforeEach(() => {
  pvState = { connected: true, value: 500 };
});

function draw(props: Record<string, unknown>, width: number, height: number) {
  const { container } = render(
    <Meter
      id="w"
      type="PVMeter"
      layout={{ x: 0, y: 0, width, height }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:F', ...props }}
    />
  );
  return container.firstElementChild as HTMLElement;
}
const px = (v: string) => Number.parseFloat(v);

// status-fidelity w-019: a caMeter, 95 x 80.
const CAMETER = {
  min: 0,
  max: 1000,
  fontSize: 8,
  format: 'exponential',
  precision: 3,
  precisionFromPV: false,
  exponentForm: 'printf',
  sweepAngle: 270,
  scaleVisible: true,
  faceFill: 'circle',
  valuePlacement: 'dial',
};

describe("caMeter's value rect", () => {
  it('sits in the 0.6 w wide rect whose foot is at 0.95 h, centred', () => {
    const m = draw(CAMETER, 200, 200);
    const holder = m.querySelector('.carbon-pv-meter__value')!.parentElement as HTMLElement;
    expect(px(holder.style.left)).toBeCloseTo(40, 3);
    expect(px(holder.style.width)).toBeCloseTo(120, 3);
    // The line box's foot: top plus 1.15 em.
    expect(px(holder.style.top) + 1.15 * px(holder.style.fontSize)).toBeCloseTo(190, 3);
    expect(holder.style.textAlign).toBe('center');
  });

  it('shrinks the font to the rect, never below 8 px (w-019, 95 x 80)', () => {
    const m = draw(CAMETER, 95, 80);
    const holder = m.querySelector('.carbon-pv-meter__value')!.parentElement as HTMLElement;
    expect(px(holder.style.fontSize)).toBe(8);
    expect(px(holder.style.top) + 1.15 * px(holder.style.fontSize)).toBeCloseTo(76, 3);
  });

  it('grows the font with the rect on a large dial', () => {
    const m = draw(CAMETER, 400, 400);
    const holder = m.querySelector('.carbon-pv-meter__value')!.parentElement as HTMLElement;
    expect(px(holder.style.fontSize)).toBeGreaterThan(20);
  });
});

// QwtDial's labels (qwt_round_scale_draw.cpp drawLabel) on a small caMeter:
// labelStride keeps a quarter em between drawn neighbours, so "400.000" and
// "600.000" never run together into one number (status-fidelity w-020).
describe("caMeter's dial labels", () => {
  /** A sans face's advance (Helvetica, Arial), em. */
  const advance = (text: string) =>
    [...text].reduce(
      (em, c) =>
        em +
        (/[0-9]/.test(c)
          ? 0.556
          : (({ '.': 0.278, '-': 0.333 } as Record<string, number>)[c] ?? 0.6)),
      0
    );

  it('stand a quarter em apart at least (w-020, 95 x 80)', () => {
    const m = draw(
      {
        min: 0,
        max: 1000,
        fontSize: 8,
        format: 'compact',
        precision: 3,
        precisionFromPV: false,
        sweepAngle: 270,
        scaleVisible: true,
        faceFill: 'circle',
        valuePlacement: 'dial',
      },
      95,
      80
    );
    const ls = [...m.querySelectorAll('.carbon-pv-meter__label')].map((l) => {
      const font = Number(l.getAttribute('font-size'));
      return {
        x: Number(l.getAttribute('x')),
        y: Number(l.getAttribute('y')),
        hw: (advance(l.textContent ?? '') * font) / 2,
        font,
      };
    });
    expect(ls.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < ls.length; i++)
      for (let j = i + 1; j < ls.length; j++) {
        const a = ls[i]!;
        const b = ls[j]!;
        if (Math.abs(a.y - b.y) >= 1.2 * a.font) continue;
        expect(Math.abs(a.x - b.x) - a.hw - b.hw).toBeGreaterThanOrEqual(0.25 * a.font - 0.01);
      }
  });
});
