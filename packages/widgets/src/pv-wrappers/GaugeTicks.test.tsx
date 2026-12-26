// caQtDM's gauge looks on the tank and the meter: `scaleDivisions` major
// steps, `scaleMinorDivisions` minor steps per major step, the tank's
// `barOutlineColor`, the reference marker (`showReferenceMarker` at
// `reference`) and the meter's `faceFill: circle`. Without them both draw as
// before.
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

const { CarbonPVTank, CarbonPVMeter, minorTicks, divisionTicks } =
  await import('./CarbonWidgets.js');
const Tank = CarbonPVTank as React.FC<WidgetRendererProps>;
const Meter = CarbonPVMeter as React.FC<WidgetRendererProps>;

afterEach(cleanup);
beforeEach(() => {
  pvState = { connected: true, value: 25 };
});

function tank(props: Record<string, unknown>) {
  const { container } = render(
    <Tank
      id="t"
      type="PVTank"
      layout={{ x: 0, y: 0, width: 80, height: 200 }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:LVL', minValue: 0, maxValue: 100, limitsFromPV: false, ...props }}
    />
  );
  return container.querySelector('.carbon-pv-tank') as HTMLElement;
}

function meter(props: Record<string, unknown>) {
  const { container } = render(
    <Meter
      id="m"
      type="PVMeter"
      layout={{ x: 0, y: 0, width: 200, height: 200 }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:M', min: 0, max: 100, ...props }}
    />
  );
  return container.firstElementChild as HTMLElement;
}

const all = (root: HTMLElement, cls: string) => [...root.querySelectorAll(cls)];
const scaleLabels = (t: HTMLElement) =>
  all(t, '.carbon-pv-tank__scale span').map((s) => s.textContent);

describe('minorTicks', () => {
  it('splits each major step into equal minor steps, majors left out', () => {
    expect(minorTicks([0, 10, 20], 4)).toEqual([2.5, 5, 7.5, 12.5, 15, 17.5]);
  });

  it('draws none for one minor step or fewer than two majors', () => {
    expect(minorTicks([0, 10, 20], 1)).toEqual([]);
    expect(minorTicks([5], 4)).toEqual([]);
  });

  it('agrees with divisionTicks: five steps give six ticks', () => {
    expect(divisionTicks(0, 100, 5)).toEqual([0, 20, 40, 60, 80, 100]);
  });
});

describe('tank ticks', () => {
  it('without a tick count, labels its automatic round ticks and draws no tick marks', () => {
    const t = tank({});
    expect(scaleLabels(t)).toEqual(['0', '20', '40', '60', '80', '100']);
    expect(all(t, '.carbon-pv-tank__tick')).toHaveLength(0);
    expect(all(t, '.carbon-pv-tank__minor-tick')).toHaveLength(0);
  });

  // With scaleDivisions the tank is caLinearGauge (LinearGauge.look.test.tsx).
  it('ticks the range in scaleDivisions equal steps: steps + 1 major ticks', () => {
    const t = tank({ scaleDivisions: 4 });
    expect(all(t, '.carbon-pv-tank__tick')).toHaveLength(5);
    expect(all(t, '.carbon-pv-tank__label').map((l) => l.textContent)).toEqual([
      '0',
      '25',
      '50',
      '75',
      '100',
    ]);
  });

  it('draws scaleMinorDivisions minor steps in every major step', () => {
    const t = tank({ scaleDivisions: 5, scaleMinorDivisions: 4 });
    expect(all(t, '.carbon-pv-tank__tick')).toHaveLength(6);
    // Three minor ticks inside each of the five steps.
    expect(all(t, '.carbon-pv-tank__minor-tick')).toHaveLength(15);
  });

  it('places a tick mark at its value along the bar', () => {
    const t = tank({ scaleDivisions: 2 });
    const ys = all(t, '.carbon-pv-tank__tick').map((m) => Number(m.getAttribute('y1')));
    // A vertical gauge: the minimum at the foot, the middle half-way up.
    expect(ys[0]!).toBeGreaterThan(ys[1]!);
    expect(ys[1]!).toBeGreaterThan(ys[2]!);
    expect(ys[1]!).toBeCloseTo((ys[0]! + ys[2]!) / 2, 3);
  });

  it('ignores a step count below one', () => {
    const t = tank({ scaleDivisions: 0, scaleMinorDivisions: 0 });
    expect(all(t, '.carbon-pv-tank__tick')).toHaveLength(0);
    expect(scaleLabels(t)).toEqual(['0', '20', '40', '60', '80', '100']);
  });
});

describe('tank bar outline and reference marker', () => {
  const body = (t: HTMLElement) => t.querySelector('.carbon-pv-tank__body') as HTMLElement;

  it('outlines the bar in barOutlineColor', () => {
    expect(body(tank({ barOutlineColor: '#000000' })).style.border).toBe('1px solid rgb(0, 0, 0)');
  });

  it('draws no outline without one', () => {
    expect(body(tank({})).style.border).toBe('');
  });

  it('draws the reference marker at reference when showReferenceMarker is true', () => {
    const t = tank({ showReferenceMarker: true, reference: 40 });
    const ref = t.querySelector('.carbon-pv-tank__reference') as HTMLElement;
    expect(ref).not.toBeNull();
    expect(ref.style.bottom).toBe('calc(40% - 1px)');
  });

  it('draws no reference marker when it is not asked for, or there is no reference', () => {
    expect(tank({ reference: 40 }).querySelector('.carbon-pv-tank__reference')).toBeNull();
    expect(
      tank({ showReferenceMarker: true }).querySelector('.carbon-pv-tank__reference')
    ).toBeNull();
  });
});

describe('meter ticks, reference marker and face', () => {
  it('draws no minor ticks without scaleMinorDivisions', () => {
    const m = meter({ scaleVisible: true, scaleDivisions: 10 });
    expect(all(m, '.carbon-pv-meter__tick')).toHaveLength(11);
    expect(all(m, '.carbon-pv-meter__minor-tick')).toHaveLength(0);
  });

  it('draws scaleMinorDivisions minor steps between its major ticks', () => {
    const m = meter({ scaleVisible: true, scaleDivisions: 10, scaleMinorDivisions: 5 });
    expect(all(m, '.carbon-pv-meter__tick')).toHaveLength(11);
    expect(all(m, '.carbon-pv-meter__minor-tick')).toHaveLength(40);
  });

  it('draws the reference marker only when asked for and given a reference', () => {
    expect(all(meter({ reference: 30 }), '.carbon-pv-meter__reference')).toHaveLength(0);
    expect(all(meter({ showReferenceMarker: true }), '.carbon-pv-meter__reference')).toHaveLength(
      0
    );
    cleanup();
    const ref = meter({ showReferenceMarker: true, reference: 50 }).querySelector(
      '.carbon-pv-meter__reference'
    ) as SVGLineElement;
    expect(ref).not.toBeNull();
    // 50 is the middle of a 180° dial: straight up from the pivot.
    expect(ref.getAttribute('x1')).toBe(ref.getAttribute('x2'));
    expect(Number(ref.getAttribute('y1'))).toBeGreaterThan(Number(ref.getAttribute('y2')));
  });

  it("faceFill circle fills the whole circle inside the arc, else the arc's sector", () => {
    const face = (props: Record<string, unknown>) =>
      meter({ faceColor: '#ffffff', ...props })
        .querySelector('.carbon-pv-meter__face')
        ?.getAttribute('d') ?? '';
    const sector = face({});
    cleanup();
    const circle = face({ faceFill: 'circle' });
    // The sector runs from the pivot; the circle is two half-circle arcs.
    expect(sector.startsWith('M 100 ')).toBe(true);
    expect(sector).toContain(' L ');
    expect(circle).not.toContain(' L ');
    expect(circle.match(/ A /g)).toHaveLength(2);
    cleanup();
    expect(face({ faceFill: 'sweep' })).toBe(sector);
  });
});
