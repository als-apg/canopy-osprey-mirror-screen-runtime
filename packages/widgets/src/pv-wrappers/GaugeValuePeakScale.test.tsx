// The tank's value written on the bar (`showValue`, caThermo
// scaleValueEnabled), its decaying peak line (`peakDecayTime`, caThermo
// decayOption/decayTime), and the meter's external scale (`scalePlacement:
// 'outside'`, caCircularGauge externalScale). Without its field each draws none
// of it.
import type React from 'react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

interface State {
  connected: boolean;
  value: unknown;
  precision?: number;
}
let pvState: State;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: pvState.connected,
    value: pvState.value,
    severity: 0,
    precision: pvState.precision ?? 0,
  }),
}));

const { CarbonPVTank, CarbonPVMeter } = await import('./CarbonWidgets.js');
const Tank = CarbonPVTank as React.FC<WidgetRendererProps>;
const Meter = CarbonPVMeter as React.FC<WidgetRendererProps>;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
beforeEach(() => {
  pvState = { connected: true, value: 25 };
});

const RANGE = { pvName: 'DEV:LVL', minValue: 0, maxValue: 100, limitsFromPV: false };

function tankElement(props: Record<string, unknown>, width = 80, height = 200) {
  return (
    <Tank
      id="t"
      type="PVTank"
      layout={{ x: 0, y: 0, width, height }}
      isSelected={false}
      isEditing={false}
      props={{ ...RANGE, ...props }}
    />
  );
}

function tank(props: Record<string, unknown>, width = 80, height = 200) {
  const view = render(tankElement(props, width, height));
  const root = () => view.container.querySelector('.carbon-pv-tank') as HTMLElement;
  /** Set the channel's value and redraw. */
  const set = (value: number) => {
    pvState = { ...pvState, value };
    view.rerender(tankElement(props, width, height));
  };
  return { root, set };
}

const valueText = (t: HTMLElement) =>
  t.querySelector('.carbon-pv-tank__value') as HTMLElement | null;
const peakLine = (t: HTMLElement) => t.querySelector('.carbon-pv-tank__peak') as HTMLElement | null;
const scaleLabels = (t: HTMLElement) =>
  [...t.querySelectorAll('.carbon-pv-tank__scale span')].map((s) => s.textContent);

describe('tank showValue', () => {
  it('writes the value centred on a horizontal bar, in the scale labels format', () => {
    pvState = { connected: true, value: 42.5, precision: 1 };
    const t = tank(
      { orientation: 'horizontal', showValue: true, foregroundColor: '#102030' },
      200,
      60
    ).root();
    const text = valueText(t)!;
    expect(text.textContent).toBe('42.5');
    expect(text.style.transform).toBe('');
    expect(text.style.color).toBe('rgb(16, 32, 48)');
    const box = text.parentElement!;
    expect(box.style.inset).toBe('0');
    expect(box.style.justifyContent).toBe('center');
    expect(box.style.alignItems).toBe('center');
  });

  it('writes it with gaugeFormat when stated, as the scale labels are', () => {
    pvState = { connected: true, value: 42.5, precision: 1 };
    const t = tank(
      { orientation: 'horizontal', showValue: true, gaugeFormat: '%.3f' },
      200,
      60
    ).root();
    expect(valueText(t)!.textContent).toBe('42.500');
    expect(scaleLabels(t)).toContain('0.000');
  });

  it('turns it 270° on a vertical bar, against the left edge with the scale on the left', () => {
    pvState = { connected: true, value: 42.5, precision: 1 };
    const t = tank({ showValue: true, fontSize: 10, fontWeight: 'bold' }).root();
    const text = valueText(t)!;
    expect(text.textContent).toBe('42.5');
    expect(text.style.transform).toBe('rotate(270deg)');
    expect(text.style.fontSize).toBe('10px');
    expect(text.style.fontWeight).toBe('bold');
    const box = text.parentElement!;
    expect(box.style.left).toBe('0px');
    expect(box.style.width).toBe('12px');
    expect(box.style.inset).toBe('');
  });

  it('turns it on a vertical bar with gaugeFormat', () => {
    pvState = { connected: true, value: 7, precision: 0 };
    const t = tank({ showValue: true, gaugeFormat: '%.2f' }).root();
    expect(valueText(t)!.textContent).toBe('7.00');
    expect(valueText(t)!.style.transform).toBe('rotate(270deg)');
  });

  it('centres it across a vertical bar whose scale is on the right only', () => {
    const t = tank({ showValue: true, scaleVisible: false, oppositeScaleVisible: true }).root();
    const box = valueText(t)!.parentElement!;
    expect(box.style.inset).toBe('0');
    expect(valueText(t)!.style.transform).toBe('rotate(270deg)');
  });

  it('writes nothing without showValue, with it false, or without a value', () => {
    expect(valueText(tank({}).root())).toBeNull();
    cleanup();
    expect(valueText(tank({ showValue: false }).root())).toBeNull();
    cleanup();
    pvState = { connected: false, value: undefined };
    expect(valueText(tank({ showValue: true }).root())).toBeNull();
  });
});

describe('tank peakDecayTime', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('holds a line at the level the value fell from, then lets it fall to the value', () => {
    pvState = { connected: true, value: 80 };
    const view = tank({ peakDecayTime: 1, foregroundColor: '#000080' });
    expect(peakLine(view.root())).toBeNull();

    act(() => view.set(30));
    const line = peakLine(view.root())!;
    expect(line.style.bottom).toBe('calc(80% - 1px)');
    expect(line.style.height).toBe('2px');
    // QColor::lighter(150) of #000080: its HSV value 128 → 192.
    expect(line.style.backgroundColor).toBe('rgb(0, 0, 192)');

    // 900 ms: 100 × 900 / 9000 / 1 = 10 down.
    act(() => vi.advanceTimersByTime(900));
    expect(peakLine(view.root())!.style.bottom).toBe('calc(70% - 1px)');

    // Past 4500 ms it would be at or below 30: gone.
    act(() => vi.advanceTimersByTime(4000));
    expect(peakLine(view.root())).toBeNull();
  });

  it('falls slower for a longer peakDecayTime, given as a substituted macro string', () => {
    pvState = { connected: true, value: 80 };
    const view = tank({ peakDecayTime: '2' });
    act(() => view.set(10));
    act(() => vi.advanceTimersByTime(1800));
    expect(peakLine(view.root())!.style.bottom).toBe('calc(70% - 1px)');
  });

  it('is gone when the value rises to the line', () => {
    pvState = { connected: true, value: 80 };
    const view = tank({ peakDecayTime: 1 });
    act(() => view.set(30));
    expect(peakLine(view.root())).not.toBeNull();
    act(() => view.set(90));
    expect(peakLine(view.root())).toBeNull();
  });

  it('draws no line on a horizontal bar', () => {
    pvState = { connected: true, value: 80 };
    const view = tank({ peakDecayTime: 1, orientation: 'horizontal' }, 200, 60);
    act(() => view.set(30));
    expect(peakLine(view.root())).toBeNull();
  });

  it('draws no line without the field or with one not above 0', () => {
    for (const props of [
      {},
      { peakDecayTime: 0 },
      { peakDecayTime: -1 },
      { peakDecayTime: '$(D)' },
    ]) {
      pvState = { connected: true, value: 80 };
      const view = tank(props);
      act(() => view.set(30));
      expect(peakLine(view.root())).toBeNull();
      cleanup();
    }
  });
});

function meter(props: Record<string, unknown>) {
  const { container } = render(
    <Meter
      id="m"
      type="PVMeter"
      layout={{ x: 0, y: 0, width: 200, height: 200 }}
      isSelected={false}
      isEditing={false}
      props={{
        pvName: 'DEV:M',
        min: 0,
        max: 100,
        scaleVisible: true,
        scaleMinorDivisions: 2,
        ...props,
      }}
    />
  );
  return container.firstElementChild as HTMLElement;
}

const nums = (el: Element, ...names: string[]) => names.map((n) => Number(el.getAttribute(n)));
/** The radius of the arc path `d`: its first arc command's rx. */
const arcRadius = (m: HTMLElement) =>
  Number(/A ([\d.]+) /.exec(m.querySelector('.carbon-pv-meter__arc')!.getAttribute('d')!)![1]);
// The 200 × 200 dial at 180°: pivot (100, 144), outer radius R = 94.
const CX = 100;
const CY = 144;
const R = 94;
const dist = (x: number, y: number) => Math.hypot(x - CX, y - CY);
/** A caCircularGauge's distance from its centre, the middle of the box. */
const gaugeDist = (x: number, y: number) => Math.hypot(x - 100, y - 100);

describe('meter scalePlacement', () => {
  it('draws the ring at full radius and the ticks inside it when absent', () => {
    const m = meter({});
    expect(arcRadius(m)).toBe(R);
    const [x1, y1, x2, y2] = nums(
      m.querySelector('.carbon-pv-meter__tick')!,
      'x1',
      'y1',
      'x2',
      'y2'
    );
    expect(dist(x1!, y1!)).toBeCloseTo(R - 5, 4);
    expect(dist(x2!, y2!)).toBeCloseTo(R, 4);
  });

  it("inside: caCircularGauge's internal scale, the ring on 49 of the 100 units, ticks 8 units inward", () => {
    const m = meter({ scalePlacement: 'inside' });
    const ring = arcRadius(m);
    expect(ring).toBeCloseTo(98, 5);
    const unit = ring / 49;
    for (const t of m.querySelectorAll('.carbon-pv-meter__tick')) {
      const [x1, y1, x2, y2] = nums(t, 'x1', 'y1', 'x2', 'y2');
      expect(gaugeDist(x1!, y1!)).toBeCloseTo(ring - 8 * unit, 4);
      expect(gaugeDist(x2!, y2!)).toBeCloseTo(ring, 4);
    }
  });

  it('outside: major and minor ticks point outward from a ring on 30 units', () => {
    const m = meter({ scalePlacement: 'outside' });
    const ring = arcRadius(m);
    const unit = ring / 30;
    expect(ring).toBeLessThanOrEqual((98 * 30) / 49 + 1e-6);
    const ticks = [...m.querySelectorAll('.carbon-pv-meter__tick')];
    expect(ticks.length).toBeGreaterThan(2);
    for (const t of ticks) {
      const [x1, y1, x2, y2] = nums(t, 'x1', 'y1', 'x2', 'y2');
      expect(gaugeDist(x1!, y1!)).toBeCloseTo(ring, 4);
      expect(gaugeDist(x2!, y2!)).toBeCloseTo(ring + 8 * unit, 4);
    }
    const minors = [...m.querySelectorAll('.carbon-pv-meter__minor-tick')];
    expect(minors.length).toBeGreaterThan(0);
    for (const t of minors) {
      const [x1, y1, x2, y2] = nums(t, 'x1', 'y1', 'x2', 'y2');
      expect(gaugeDist(x1!, y1!)).toBeCloseTo(ring, 4);
      expect(gaugeDist(x2!, y2!)).toBeCloseTo(ring + 4 * unit, 4);
    }
  });

  it('outside: labels centred on 46 units in a font 5.5/5.4 of the inside one', () => {
    const insideFont = Number(
      meter({ scalePlacement: 'inside' })
        .querySelector('.carbon-pv-meter__label')!
        .getAttribute('font-size')
    );
    cleanup();
    const m = meter({ scalePlacement: 'outside' });
    const unit = arcRadius(m) / 30;
    const labels = [...m.querySelectorAll('.carbon-pv-meter__label')];
    expect(labels.length).toBeGreaterThan(2);
    for (const l of labels) {
      const [x, y] = nums(l, 'x', 'y');
      expect(gaugeDist(x!, y!)).toBeCloseTo(46 * unit, 4);
      // The font scales with the window: compare per unit (the outside scale may shrink to fit).
      expect(Number(l.getAttribute('font-size')) / unit).toBeCloseTo(
        ((insideFont / 2) * 5.5) / 5.4,
        4
      );
    }
  });
});
