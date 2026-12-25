// caCircularGauge (a meter with `scalePlacement`) drawn as cagauge.cpp draws
// it in its 100-unit window: the colour ring between its inner and outer
// radius, the face a disc inside the ring, the needle reaching the outer
// radius under the boxed value, then the scale and the red reference
// triangle. A meter's range falls back to the Screen IR's 0..100 when neither
// `min`/`max` nor a channel range is there. caMeter's QwtDial keeps its labels
// outside its ring.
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

function draw(props: Record<string, unknown>, width = 200, height = 200) {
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

// The fixture's w-247 caCircularGauge, at a square 200 px: 1 unit = 2 px.
const GAUGE = {
  min: 0,
  max: 5,
  zones: 'bands',
  sweepAngle: 300,
  scaleVisible: true,
  faceColor: '#efefef',
  scaleDivisions: 5,
  scaleMinorDivisions: 2,
  faceFill: 'circle',
  gaugeFormat: '%.0f',
  scalePlacement: 'inside',
};

/** The largest distance from the centre (100, 100) of the points in a path. */
function reach(d: string): number {
  const nums = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  let r = 0;
  // M/L/A coordinates: take every pair after the arc flags loosely; a path of
  // M x y A rx ry rot large sweep x y ... — the radius appears as rx.
  for (let i = 0; i + 1 < nums.length; i += 2) {
    r = Math.max(r, Math.hypot(nums[i]! - 100, nums[i + 1]! - 100));
  }
  return r;
}

describe('caCircularGauge geometry', () => {
  it('fills the ring from the inner to the outer radius (40..49 units, no reference)', () => {
    const zones = [...draw(GAUGE).querySelectorAll('.carbon-pv-meter__zone')];
    expect(zones.length).toBeGreaterThan(0);
    for (const z of zones) expect(Number(z.getAttribute('stroke-width'))).toBeCloseTo(18, 0);
    // The band's centre line sits at 44.5 units.
    expect(zones[0]!.getAttribute('d')).toContain('A 89 89 ');
  });

  it('with a reference the ring is 37..46 units and the reference is a red triangle outside it', () => {
    const g = draw({ ...GAUGE, showReferenceMarker: true, reference: 3 });
    expect(g.querySelector('.carbon-pv-meter__zone')!.getAttribute('d')).toContain('A 83 83 ');
    const ref = g.querySelector('.carbon-pv-meter__reference')!;
    expect(ref.tagName.toLowerCase()).toBe('path');
    expect(ref.getAttribute('fill')).toMatch(/rgba\(255, 0, 0/);
    expect(reach(ref.getAttribute('d')!)).toBeCloseTo(98, 0);
  });

  it('the face is a disc of the inner radius', () => {
    const d = draw(GAUGE).querySelector('.carbon-pv-meter__face')!.getAttribute('d')!;
    expect(d).toContain('A 80 80 ');
    expect(d).not.toContain(' L ');
  });

  it('the external scale: a 25..30 unit ring, ticks outward, labels at 46 units', () => {
    const g = draw({ ...GAUGE, scalePlacement: 'outside' });
    expect(g.querySelector('.carbon-pv-meter__zone')!.getAttribute('d')).toContain('A 55 55 ');
    expect(g.querySelector('.carbon-pv-meter__face')!.getAttribute('d')).toContain('A 50 50 ');
    const tick = g.querySelector('.carbon-pv-meter__tick')!;
    const r1 = Math.hypot(
      Number(tick.getAttribute('x1')) - 100,
      Number(tick.getAttribute('y1')) - 100
    );
    const r2 = Math.hypot(
      Number(tick.getAttribute('x2')) - 100,
      Number(tick.getAttribute('y2')) - 100
    );
    expect(r1).toBeCloseTo(60, 0);
    expect(r2).toBeCloseTo(76, 0);
    const label = g.querySelector('.carbon-pv-meter__label')!;
    expect(
      Math.hypot(Number(label.getAttribute('x')) - 100, Number(label.getAttribute('y')) - 100)
    ).toBeCloseTo(92, 0);
  });

  it("a stated fontSize leaves the labels in caQtDM's 5.4 pt, 5.5 pt outside (cagauge.cpp:643-646)", () => {
    const font = (g: HTMLElement) =>
      Number(g.querySelector('.carbon-pv-meter__label')!.getAttribute('font-size'));
    // 1 unit = 2 px: 5.4 pt is 7.2 px a unit, 14.4 px here.
    expect(font(draw({ ...GAUGE, fontSize: 20 }))).toBeCloseTo(14.4, 1);
    cleanup();
    expect(font(draw({ ...GAUGE, fontSize: 20, scalePlacement: 'outside' }))).toBeCloseTo(14.67, 1);
  });

  it('the external-scale face stays above the caption', () => {
    const g = draw({ ...GAUGE, scalePlacement: 'outside', label: 'test' });
    const caption = g.querySelector('.carbon-pv-meter__caption')!;
    // Caption at 40 units below the pivot; the face reaches 25.
    const y = Number(caption.getAttribute('y'));
    const font = Number(caption.getAttribute('font-size'));
    expect(y).toBeCloseTo(180, 0);
    const face = g.querySelector('.carbon-pv-meter__face')!.getAttribute('d')!;
    const faceRadius = Number(/A ([\d.]+) /.exec(face)![1]);
    expect(100 + faceRadius).toBeLessThan(y - font / 2);
  });

  it('the needle reaches the outer radius and is drawn before the boxed value and the scale', () => {
    const g = draw(GAUGE);
    const svg = g.querySelector('svg')!;
    const order = [...svg.children].map((el) => el.getAttribute('class') ?? el.tagName);
    const needle = order.indexOf('carbon-pv-meter__needle');
    const box = order.indexOf('carbon-pv-meter__value-box');
    const arc = order.indexOf('carbon-pv-meter__arc');
    expect(needle).toBeGreaterThan(-1);
    expect(box).toBeGreaterThan(needle);
    expect(arc).toBeGreaterThan(box);
    const outline = g.querySelector('.carbon-pv-meter__needle-outline')!.getAttribute('d')!;
    expect(reach(outline)).toBeCloseTo(98, 0);
    expect(g.querySelector('.carbon-pv-meter__value')!.textContent).toBe('2');
  });

  it('draws every major label, both ends kept', () => {
    const labels = [...draw(GAUGE).querySelectorAll('.carbon-pv-meter__label')].map(
      (el) => el.textContent
    );
    expect(labels).toEqual(['0', '1', '2', '3', '4', '5']);
  });

  it('a lost channel: a white ring, no needle, no value, the disconnected cue', () => {
    pvState = { connected: false, value: undefined };
    const g = draw(GAUGE);
    expect(g.getAttribute('data-pv-nostate')).toBe('true');
    const zones = [...g.querySelectorAll('.carbon-pv-meter__zone')];
    expect(zones).toHaveLength(1);
    expect(zones[0]!.getAttribute('stroke')).toBe('#ffffff');
    expect(g.querySelector('.carbon-pv-meter__needle')).toBeNull();
    expect(g.querySelector('.carbon-pv-meter__value')).toBeNull();
  });
});

describe('a meter range', () => {
  const ends = (g: HTMLElement) => {
    const labels = [...g.querySelectorAll('.carbon-pv-meter__label')].map((el) => el.textContent);
    return [labels[0], labels.at(-1)];
  };
  const PLAIN = { scaleVisible: true, scaleDivisions: 5, format: 'decimal', precision: 0 };

  it('without min/max and a channel without a range is 0..100, never duplicate labels', () => {
    pvState = { connected: true, value: 0, lowerLimit: 0, upperLimit: 0 };
    const g = draw(PLAIN, 300, 260);
    expect(ends(g)).toEqual(['0', '100']);
    const labels = [...g.querySelectorAll('.carbon-pv-meter__label')].map((el) => el.textContent);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("without min/max takes the channel's range when it is one", () => {
    pvState = { connected: true, value: 0, lowerLimit: -5, upperLimit: 5 };
    expect(ends(draw(PLAIN, 300, 260))).toEqual(['-5', '5']);
  });

  it('stated min/max win over the channel', () => {
    pvState = { connected: true, value: 0, lowerLimit: -5, upperLimit: 5 };
    expect(ends(draw({ ...PLAIN, min: 0, max: 10 }, 300, 260))).toEqual(['0', '10']);
  });
});

describe('a meter range with limitsFromPV', () => {
  const ends = (g: HTMLElement) => {
    const labels = [...g.querySelectorAll('.carbon-pv-meter__label')].map((el) => el.textContent);
    return [labels[0], labels.at(-1)];
  };
  // caCircularGauge on Channel limits: limitsFromPV true with the 0..1000 fallback.
  const CHANNEL = {
    scaleVisible: true,
    scaleDivisions: 5,
    format: 'decimal',
    precision: 0,
    limitsFromPV: true,
    min: 0,
    max: 1000,
  };

  it('true, differing channel limits: the channel range wins over min/max', () => {
    pvState = { connected: true, value: 0, lowerLimit: -5, upperLimit: 5 };
    expect(ends(draw(CHANNEL, 300, 260))).toEqual(['-5', '5']);
  });

  it('true, equal channel limits: min/max (0..1000)', () => {
    pvState = { connected: true, value: 0, lowerLimit: 3, upperLimit: 3 };
    expect(ends(draw(CHANNEL, 300, 260))).toEqual(['0', '1000']);
  });

  it('true, absent channel limits: min/max (0..1000)', () => {
    pvState = { connected: true, value: 0 };
    expect(ends(draw(CHANNEL, 300, 260))).toEqual(['0', '1000']);
  });

  it('true without min/max and no channel range: the defaults 0..100', () => {
    pvState = { connected: true, value: 0, lowerLimit: 0, upperLimit: 0 };
    expect(ends(draw({ ...CHANNEL, min: undefined, max: undefined }, 300, 260))).toEqual([
      '0',
      '100',
    ]);
  });

  it('false: min/max even when the channel states a range', () => {
    pvState = { connected: true, value: 0, lowerLimit: -5, upperLimit: 5 };
    expect(ends(draw({ ...CHANNEL, limitsFromPV: false }, 300, 260))).toEqual(['0', '1000']);
  });

  it('absent: a stated end wins, the unstated one takes the channel limit', () => {
    pvState = { connected: true, value: 0, lowerLimit: -5, upperLimit: 5 };
    expect(
      ends(draw({ ...CHANNEL, limitsFromPV: undefined, max: undefined, min: -2 }, 300, 260))
    ).toEqual(['-2', '5']);
  });
});

describe("caMeter's QwtDial", () => {
  it('w-019: no label crosses the ring, every label sits outside it', () => {
    const g = draw(
      {
        min: 0,
        max: 1,
        sweepAngle: 270,
        scaleVisible: true,
        format: 'exponential',
        precision: 3,
        precisionFromPV: false,
        exponentForm: 'printf',
        fontSize: 8,
        scaleDivisions: 10,
        faceFill: 'circle',
        faceColor: '#efefef',
      },
      95,
      80
    );
    const arc = g.querySelector('.carbon-pv-meter__arc')!.getAttribute('d')!;
    const ring = Number(arc.match(/A (\d+(\.\d+)?) /)![1]);
    const cx = 47.5;
    const cy = 40;
    for (const el of g.querySelectorAll('.carbon-pv-meter__label')) {
      const font = Number(el.getAttribute('font-size'));
      const w = (el.textContent ?? '').length * 0.5 * font;
      const x = Number(el.getAttribute('x'));
      const y = Number(el.getAttribute('y'));
      // The nearest point of the label's box to the pivot lies outside the ring.
      const dx = Math.max(0, Math.abs(x - cx) - w / 2);
      const dy = Math.max(0, Math.abs(y - cy) - font / 2);
      expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(ring);
    }
  });
});
