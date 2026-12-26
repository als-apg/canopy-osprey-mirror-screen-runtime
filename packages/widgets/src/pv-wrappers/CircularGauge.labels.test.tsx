// caCircularGauge's inside scale, read whole (cagauge.cpp:639-732):
// - caQtDM draws every major label centred on the label radius in a 26 x 20
//   unit box (cagauge.cpp:639-662); a long label there runs onto the colour
//   ring. Here every drawn label lies whole inside the ring's inner circle,
//   pulled in toward the pivot as far as it needs, clear of the value box,
//   and the label font steps down by half points (never below 8 px, ND-64)
//   until all of them fit; only labels that still collide are left out.
// - The value text shrinks to fit its box (cagauge.cpp:664-702); where the
//   8 px floor still leaves it wider, the box widens round it.
// - The ring is one band of colour: neighbouring zone pieces overlap, so no
//   seam of the face shows between them (caQtDM paints one conical gradient,
//   cagauge.cpp:425-480).
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

interface State {
  connected: boolean;
  value: unknown;
  lowerLimit?: number;
  upperLimit?: number;
}
let pvState: State;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: pvState.connected,
    value: pvState.value,
    displayValue: String(pvState.value),
    units: '',
    severity: 0,
    precision: 0,
    lowerLimit: pvState.lowerLimit,
    upperLimit: pvState.upperLimit,
  }),
}));

const { CarbonPVMeter } = await import('./CarbonWidgets.js');
const Meter = CarbonPVMeter as React.FC<WidgetRendererProps>;

afterEach(cleanup);
beforeEach(() => {
  pvState = { connected: true, value: 2 };
});

function draw(props: Record<string, unknown>, width: number, height: number) {
  const { container } = render(
    <Meter
      id="w"
      type="PVMeter"
      layout={{ x: 0, y: 0, width, height }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:X', ...props }}
    />
  );
  return container.firstElementChild as HTMLElement;
}
const all = (root: Element, sel: string) => [...root.querySelectorAll(sel)];
const n = (el: Element, a: string) => Number(el.getAttribute(a));

/** A sans face's advance (Helvetica, Arial), em, as the runtime's labelBox reckons. */
function textWidth(text: string, font: number): number {
  let em = 0;
  for (const c of text)
    em += /[0-9]/.test(c)
      ? 0.556
      : (({ '.': 0.278, '-': 0.333, '+': 0.584, e: 0.556, ' ': 0.278 } as Record<string, number>)[
          c
        ] ?? 0.6);
  return em * font;
}

/** The glyph box of a centred label: half its width, half an em high. */
function glyph(l: Element) {
  const font = n(l, 'font-size');
  const hw = textWidth(l.textContent ?? '', font) / 2;
  return { x: n(l, 'x'), y: n(l, 'y'), hw, hh: font / 2 };
}

/** The ring's inner radius in px, read off a zone band (its radius less half its stroke). */
function innerRadius(g: Element): number {
  const z = g.querySelector('.carbon-pv-meter__zone')!;
  const r = Number(/A (-?[\d.]+)/.exec(z.getAttribute('d')!)![1]);
  return r - n(z, 'stroke-width') / 2;
}

/** The ring's outer radius in px. */
function outerRadius(g: Element): number {
  const z = g.querySelector('.carbon-pv-meter__zone')!;
  const r = Number(/A (-?[\d.]+)/.exec(z.getAttribute('d')!)![1]);
  return r + n(z, 'stroke-width') / 2;
}

/**
 * Every label lies whole inside the ring's inner circle, or (an end label)
 * whole under the ring, in the 300 degree dial's open foot: its top below the
 * band's lowest corner, and inside the box.
 */
function expectWholeInsideRing(g: Element, size: number) {
  const inner = innerRadius(g);
  const lowest = outerRadius(g) * Math.cos(Math.PI / 6);
  const c = size / 2;
  const ls = all(g, '.carbon-pv-meter__label');
  for (const l of ls) {
    const b = glyph(l);
    const far = Math.hypot(Math.abs(b.x - c) + b.hw, Math.abs(b.y - c) + b.hh);
    const underRing =
      b.y - b.hh >= c + lowest && b.y + b.hh <= size && b.x - b.hw >= 0 && b.x + b.hw <= size;
    expect(far <= inner + 0.01 || underRing, l.textContent ?? '').toBe(true);
  }
  return ls;
}

function expectApart(g: Element) {
  const ls = all(g, '.carbon-pv-meter__label').map(glyph);
  for (let i = 0; i < ls.length; i++)
    for (let j = i + 1; j < ls.length; j++) {
      const a = ls[i]!;
      const b = ls[j]!;
      const clear = Math.abs(a.x - b.x) >= a.hw + b.hw || Math.abs(a.y - b.y) >= a.hh + b.hh;
      expect(clear).toBe(true);
    }
  const box = g.querySelector('.carbon-pv-meter__value-box');
  if (box === null) return;
  for (const b of ls) {
    const clear =
      b.x + b.hw <= n(box, 'x') ||
      b.x - b.hw >= n(box, 'x') + n(box, 'width') ||
      b.y + b.hh <= n(box, 'y') ||
      b.y - b.hh >= n(box, 'y') + n(box, 'height');
    expect(clear).toBe(true);
  }
}

const FIXTURE_LOOK = {
  zones: 'bands',
  sweepAngle: 300,
  scaleVisible: true,
  faceColor: '#efefef',
  faceFill: 'circle',
  scalePlacement: 'inside',
  foregroundColor: '#000000',
  fontSize: 12,
};

describe('gauges-formats w-004: 0..20000 in %.2eng, eleven labels, a reference', () => {
  const W004 = {
    ...FIXTURE_LOOK,
    min: 0,
    max: 20000,
    scaleDivisions: 10,
    scaleMinorDivisions: 5,
    showReferenceMarker: true,
    reference: 3,
    gaugeFormat: '%.2eng',
  };

  // At the 8 px floor a label is about 42 px wide; the two ends share the
  // 60 degree gap at the foot of a 118 px disc and cannot both stand there
  // whole, so the lower end is kept with every k-th label after it.
  it('every drawn label lies whole inside the ring, apart, both ends kept', () => {
    pvState = { connected: true, value: 12000 };
    const g = draw(W004, 160, 160);
    const ls = expectWholeInsideRing(g, 160);
    expect(ls.length).toBeGreaterThanOrEqual(3);
    expect(ls[0]!.textContent).toBe('0.00e+00ng');
    expect(ls.at(-1)!.textContent).toBe('2.00e+04ng');
    expectApart(g);
  });

  it('a wider gauge draws both ends', () => {
    pvState = { connected: true, value: 12000 };
    const g = draw(W004, 260, 260);
    const ls = expectWholeInsideRing(g, 260);
    expect(ls[0]!.textContent).toBe('0.00e+00ng');
    expect(ls.at(-1)!.textContent).toBe('2.00e+04ng');
    expectApart(g);
  });
});

describe('gauges-formats w-005: -0.002..0.002 in %6.1eng, five labels', () => {
  it('all five labels, minus signs inside the ring', () => {
    pvState = { connected: true, value: -0.001 };
    const g = draw(
      {
        ...FIXTURE_LOOK,
        min: -0.002,
        max: 0.002,
        scaleDivisions: 4,
        scaleMinorDivisions: 2,
        gaugeFormat: '%6.1eng',
      },
      160,
      160
    );
    const ls = expectWholeInsideRing(g, 160);
    expect(ls).toHaveLength(5);
    expectApart(g);
  });
});

describe('gauges-value-peak w-016: 0..100 in %.1f at 140 x 140', () => {
  // Strided labels keep caQtDM's 5.4 pt in window units (cagauge.cpp:643-646);
  // only labels with no whole place step the font down.
  it("keeps caQtDM's label font", () => {
    pvState = { connected: true, value: 40 };
    const g = draw(
      {
        ...FIXTURE_LOOK,
        min: 0,
        max: 100,
        fontSize: 10,
        scaleDivisions: 10,
        scaleMinorDivisions: 5,
        showReferenceMarker: true,
        reference: 3,
        gaugeFormat: '%.1f',
      },
      140,
      140
    );
    const unit = (innerRadius(g) + outerRadius(g)) / 2 / ((37 + 46) / 2);
    const l = g.querySelector('.carbon-pv-meter__label')!;
    expect(n(l, 'font-size') / unit).toBeCloseTo((5.4 * 4) / 3, 1);
    expectWholeInsideRing(g, 140);
    expectApart(g);
  });
});

describe('status-fidelity w-014: 110 x 110, -10..10 in %.3e, a blended ring', () => {
  const W014 = {
    ...FIXTURE_LOOK,
    min: 0,
    max: 1000,
    limitsFromPV: true,
    fontSize: 8,
    zones: 'blend',
    zoneLimitsFrom: 'stated',
    zoneLimits: { lowAlarm: -9, lowWarning: -5, highWarning: 5, highAlarm: 9 },
    scaleDivisions: 10,
    scaleMinorDivisions: 5,
    showReferenceMarker: true,
    reference: 3,
    gaugeFormat: '%.3e',
  };

  // Ten-character labels are about 41 px at 8 px, half the 81 px disc: what
  // can stand whole is drawn, nothing on the ring or the value box.
  it('labels lie whole inside the ring, apart from each other and the value box', () => {
    pvState = { connected: true, value: -1.234, lowerLimit: -10, upperLimit: 10 };
    const g = draw(W014, 110, 110);
    const ls = expectWholeInsideRing(g, 110);
    // Both ends of the range stand whole, under the ring's ends.
    expect(ls[0]!.textContent).toBe('-1.000e+01');
    expect(ls.at(-1)!.textContent).toBe('1.000e+01');
    expectApart(g);
  });

  it('the value text fits its box', () => {
    pvState = { connected: true, value: -1.234, lowerLimit: -10, upperLimit: 10 };
    const g = draw(W014, 110, 110);
    const box = g.querySelector('.carbon-pv-meter__value-box')!;
    const v = g.querySelector('.carbon-pv-meter__value')!;
    expect(v.textContent).toBe('-1.234e+00');
    const tw = textWidth(v.textContent!, n(v, 'font-size'));
    expect(tw).toBeLessThanOrEqual(n(box, 'width') - 2);
    expect(n(v, 'x') - tw / 2).toBeGreaterThanOrEqual(n(box, 'x'));
  });

  it('neighbouring blend pieces overlap, so no seam shows between them', () => {
    pvState = { connected: true, value: -1.234, lowerLimit: -10, upperLimit: 10 };
    const g = draw(W014, 110, 110);
    const c = 55;
    const ends = all(g, '.carbon-pv-meter__zone').map((z) => {
      const nums = (z.getAttribute('d')!.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
      const ang = (x: number, y: number) => Math.atan2(c - y, x - c);
      // M x0 y0 A r r rot large sweep x1 y1
      return { a0: ang(nums[0]!, nums[1]!), a1: ang(nums[7]!, nums[8]!) };
    });
    expect(ends.length).toBeGreaterThan(2);
    for (let i = 1; i < ends.length; i++) {
      // Clockwise on screen: angles fall; the next piece starts before the last ended.
      let d = ends[i]!.a0 - ends[i - 1]!.a1;
      if (d < -Math.PI) d += 2 * Math.PI;
      if (d > Math.PI) d -= 2 * Math.PI;
      expect(d).toBeGreaterThan(0);
    }
  });
});
