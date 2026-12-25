// caLinearGauge's labels stand in their own band, clear of the tick marks
// (cagauge.cpp:62-92: labels in 0..8 units above the ticks, or right-aligned in
// 18..30 beside them; drawLabels, cagauge.cpp:354-423), and no two drawn
// labels touch: drawLabels shrinks the font until each label fits its share
// of the bar (cagauge.cpp:403-421). Where the 8 px floor (ND-64) makes a label
// larger than its band, the bar and the marks give up the room; nothing is
// drawn outside the box.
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
    severity: 0,
    precision: 0,
  }),
}));

const { CarbonPVTank } = await import('./CarbonWidgets.js');
const Tank = CarbonPVTank as React.FC<WidgetRendererProps>;

afterEach(cleanup);
beforeEach(() => {
  pvState = { connected: true, value: 40 };
});

function draw(props: Record<string, unknown>, width: number, height: number) {
  const { container } = render(
    <Tank
      id="t"
      type="PVTank"
      layout={{ x: 0, y: 0, width, height }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:G', ...props }}
    />
  );
  return container.querySelector('.carbon-pv-tank') as HTMLElement;
}
const all = (root: HTMLElement, sel: string) => [...root.querySelectorAll(sel)];
const n = (el: Element, a: string) => Number(el.getAttribute(a));

/** A sans face's advance (Helvetica, Arial), em, as the runtime's labelBox reckons. */
function textWidth(text: string, font: number): number {
  let em = 0;
  for (const c of text)
    em += /[0-9]/.test(c)
      ? 0.556
      : (({ '.': 0.278, '-': 0.333, '+': 0.584, e: 0.556 } as Record<string, number>)[c] ?? 0.6);
  return em * font;
}

const GAUGE = {
  limitsFromPV: false,
  fillMode: 'whole',
  zones: 'bands',
  scaleMinorDivisions: 5,
  barOutlineColor: '#000000',
  foregroundColor: '#000000',
  showReferenceMarker: true,
  reference: 3,
};

describe('caLinearGauge, vertical: the labels clear of the marks (gauges-formats w-009)', () => {
  const W009 = {
    ...GAUGE,
    orientation: 'vertical',
    minValue: -20000,
    maxValue: 20000,
    scaleDivisions: 5,
    gaugeFormat: '%.3g',
    zones: 'value',
  };

  it('every label, minus sign included, starts right of the longest tick mark', () => {
    const g = draw(W009, 70, 130);
    const tickEnd = Math.max(...all(g, '.carbon-pv-tank__tick').map((t) => n(t, 'x2')));
    const ls = all(g, '.carbon-pv-tank__label');
    expect(ls.map((l) => l.textContent)).toContain('-1.2e+04');
    for (const l of ls) {
      const left = n(l, 'x') - textWidth(l.textContent ?? '', n(l, 'font-size'));
      expect(left).toBeGreaterThanOrEqual(tickEnd + 1);
      expect(n(l, 'x')).toBeLessThanOrEqual(70);
    }
  });

  it("where the labels fit their band the geometry is caQtDM's (32 units, bar 0..10)", () => {
    const g = draw({ ...W009, minValue: 0, maxValue: 100, gaugeFormat: '%.0f' }, 64, 200);
    const bar = g.querySelector('.carbon-pv-tank__outline')!;
    expect(n(bar, 'x')).toBeCloseTo((64 * 2) / 32, 3);
    expect(n(bar, 'width')).toBeCloseTo((64 * 10) / 32, 3);
  });
});

describe('caLinearGauge, horizontal: drawn labels never touch (status-fidelity w-010, gauges-value-peak w-017)', () => {
  const gaps = (g: HTMLElement) => {
    const ls = all(g, '.carbon-pv-tank__label').sort((a, b) => n(a, 'x') - n(b, 'x'));
    const out: number[] = [];
    for (let i = 0; i + 1 < ls.length; i++) {
      const a = ls[i]!;
      const b = ls[i + 1]!;
      const font = n(a, 'font-size');
      const gap =
        n(b, 'x') -
        n(a, 'x') -
        (textWidth(a.textContent ?? '', font) + textWidth(b.textContent ?? '', font)) / 2;
      out.push(gap / font);
    }
    return out;
  };

  it('-10..10 at 160 x 30: a quarter em at least between labels', () => {
    const g = draw(
      {
        ...GAUGE,
        orientation: 'horizontal',
        minValue: -10,
        maxValue: 10,
        scaleDivisions: 5,
        gaugeFormat: '%.2f',
      },
      160,
      30
    );
    const ls = all(g, '.carbon-pv-tank__label').map((l) => l.textContent);
    expect(ls[0]).toBe('-10.00');
    expect(ls.at(-1)).toBe('10.00');
    for (const gap of gaps(g)) expect(gap).toBeGreaterThanOrEqual(0.25);
  });

  it('0..100 at 140 x 50: "80.0" and "100.0" stand apart', () => {
    const g = draw(
      {
        ...GAUGE,
        orientation: 'horizontal',
        minValue: 0,
        maxValue: 100,
        scaleDivisions: 5,
        gaugeFormat: '%.1f',
      },
      140,
      50
    );
    for (const gap of gaps(g)) expect(gap).toBeGreaterThanOrEqual(0.25);
  });

  it('the end labels stand whole inside the box (status-fidelity w-010..w-013, 160 x 30)', () => {
    const g = draw(
      {
        ...GAUGE,
        orientation: 'horizontal',
        minValue: -10,
        maxValue: 10,
        scaleDivisions: 5,
        gaugeFormat: '%.2f',
      },
      160,
      30
    );
    for (const l of all(g, '.carbon-pv-tank__label')) {
      const half = textWidth(l.textContent ?? '', n(l, 'font-size')) / 2;
      expect(n(l, 'x') - half).toBeGreaterThanOrEqual(0);
      expect(n(l, 'x') + half).toBeLessThanOrEqual(160);
    }
  });

  it('a vertical gauge keeps its top and bottom labels inside the box', () => {
    const g = draw(
      {
        ...GAUGE,
        orientation: 'vertical',
        minValue: 0,
        maxValue: 100,
        scaleDivisions: 5,
        gaugeFormat: '%.0f',
      },
      60,
      60
    );
    for (const l of all(g, '.carbon-pv-tank__label')) {
      const font = n(l, 'font-size');
      expect(n(l, 'y') - font / 2).toBeGreaterThanOrEqual(0);
      expect(n(l, 'y') + font / 2).toBeLessThanOrEqual(60);
    }
  });

  it('a label line taller than its band moves the bar down, never out of the box', () => {
    const g = draw(
      {
        ...GAUGE,
        orientation: 'horizontal',
        minValue: -10,
        maxValue: 10,
        scaleDivisions: 5,
        gaugeFormat: '%.2f',
      },
      160,
      30
    );
    for (const l of all(g, '.carbon-pv-tank__label')) {
      // Bottom-aligned at y: the line's box (ascent and descent, about 1.15
      // em in a sans face) ends above it.
      expect(n(l, 'y') - 1.15 * n(l, 'font-size')).toBeGreaterThanOrEqual(-0.01);
    }
    const tickTop = Math.min(...all(g, '.carbon-pv-tank__tick').map((t) => n(t, 'y2')));
    const labelBottom = Math.max(...all(g, '.carbon-pv-tank__label').map((l) => n(l, 'y')));
    expect(tickTop).toBeGreaterThanOrEqual(labelBottom);
    const bar = g.querySelector('.carbon-pv-tank__outline')!;
    expect(n(bar, 'y') + n(bar, 'height')).toBeLessThanOrEqual(30);
  });
});
