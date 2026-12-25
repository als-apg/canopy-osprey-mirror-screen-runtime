// caLinearGauge (a tank with `scaleDivisions`) as cagauge.cpp:62-420 draws
// it: a square bar, tick marks between it and the labels, every major tick
// labelled, the value a dark-blue triangle (fillMode whole), the reference a
// red triangle labelled REF, the unfilled part in the window grey; vertical
// with the bar on the left and the labels on the right; white and markerless
// while the channel is lost.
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

// gauges-value-peak w-017: a horizontal caLinearGauge, 0..100, five steps.
const GAUGE = {
  minValue: 0,
  maxValue: 100,
  limitsFromPV: false,
  orientation: 'horizontal',
  fillMode: 'whole',
  zones: 'bands',
  scaleDivisions: 5,
  scaleMinorDivisions: 5,
  barOutlineColor: '#000000',
  foregroundColor: '#000000',
  gaugeFormat: '%.1f',
};

function draw(props: Record<string, unknown>, width = 200, height = 40) {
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
const labels = (g: HTMLElement) => all(g, '.carbon-pv-tank__label').map((l) => l.textContent);

describe('caLinearGauge, horizontal', () => {
  it('labels every major tick (w-017)', () => {
    expect(labels(draw(GAUGE))).toEqual(['0.0', '20.0', '40.0', '60.0', '80.0', '100.0']);
  });

  it('the bar is square, in 16..26 of 28 units across, outlined', () => {
    const g = draw(GAUGE);
    const bar = g.querySelector('.carbon-pv-tank__outline')!;
    expect(bar.getAttribute('rx')).toBeNull();
    expect(n(bar, 'y')).toBeCloseTo((40 * 16) / 28, 3);
    expect(n(bar, 'height')).toBeCloseTo((40 * 10) / 28, 3);
  });

  it('major ticks point up 8 units from the bar, minor ones 4', () => {
    const g = draw(GAUGE);
    const ticks = all(g, '.carbon-pv-tank__tick');
    expect(ticks).toHaveLength(6);
    expect(n(ticks[0]!, 'y1')).toBeCloseTo((40 * 16) / 28, 3);
    expect(n(ticks[0]!, 'y2')).toBeCloseTo((40 * 8) / 28, 3);
    const minors = all(g, '.carbon-pv-tank__minor-tick');
    expect(minors).toHaveLength(20);
    expect(n(minors[0]!, 'y2')).toBeCloseTo((40 * 12) / 28, 3);
  });

  it('fillMode whole: the value is a translucent dark-blue triangle on the bar', () => {
    const marker = draw(GAUGE).querySelector('.carbon-pv-tank__marker')!;
    expect(marker.tagName.toLowerCase()).toBe('polygon');
    expect(marker.getAttribute('fill')).toBe('rgba(0, 0, 128, 0.392)');
  });

  it('the reference is a red triangle in the ticks, labelled REF', () => {
    const ref = draw({ ...GAUGE, showReferenceMarker: true, reference: 30 }).querySelector(
      '.carbon-pv-tank__reference'
    )!;
    expect(ref.querySelector('polygon')!.getAttribute('fill')).toMatch(/rgba\(255, 0, 0/);
    expect(ref.textContent).toBe('REF');
  });

  it('fillMode reference: outside the run is the window grey #efefef', () => {
    const empties = all(
      draw({ ...GAUGE, fillMode: 'reference', reference: 20 }),
      '.carbon-pv-tank__empty'
    );
    expect(empties.length).toBeGreaterThan(0);
    for (const e of empties) expect(e.getAttribute('fill')).toBe('#efefef');
  });

  it('a stated emptyColor wins', () => {
    const e = draw({ ...GAUGE, fillMode: 'minimum', emptyColor: '#123456' }).querySelector(
      '.carbon-pv-tank__empty'
    )!;
    expect(e.getAttribute('fill')).toBe('#123456');
  });

  it('a lost channel: a white bar, no marker and no run, under the disconnected cue', () => {
    pvState = { connected: false, value: undefined };
    const g = draw(GAUGE);
    expect(g.getAttribute('data-pv-nostate')).toBe('true');
    const fills = all(g, '.carbon-pv-tank__fill');
    expect(fills).toHaveLength(1);
    expect(fills[0]!.getAttribute('fill')).toBe('#ffffff');
    expect(g.querySelector('.carbon-pv-tank__marker')).toBeNull();
    expect(g.querySelector('.carbon-pv-tank__empty')).toBeNull();
  });

  it('zones blend: one bar under a smooth gradient through the stops (QLinearGradient, cagauge.cpp:146-167)', () => {
    pvState = { connected: true, value: 0 };
    const g = draw({
      ...GAUGE,
      minValue: -10,
      maxValue: 10,
      zones: 'blend',
      zoneLimitsFrom: 'stated',
      zoneLimits: { lowAlarm: -8, lowWarning: -4, highWarning: 4, highAlarm: 8 },
      normalZoneColor: '#00ff00',
      warningZoneColor: '#f3ba07',
      alarmZoneColor: '#ff0000',
    });
    const fills = all(g, '.carbon-pv-tank__fill');
    expect(fills).toHaveLength(1);
    const ref = /^url\(#(.+)\)$/.exec(fills[0]!.getAttribute('fill') ?? '');
    expect(ref).not.toBeNull();
    const grad = g.querySelector(`linearGradient[id="${ref![1]}"]`)!;
    expect(grad).not.toBeNull();
    const stops = [...grad.querySelectorAll('stop')].map((s) => [
      Number(s.getAttribute('offset')),
      s.getAttribute('stop-color'),
    ]);
    // The normal zone's middle (0 of -10..10) is pure green, the ends red.
    expect(stops).toContainEqual([0.5, '#00ff00']);
    expect(stops[0]).toEqual([0, '#ff0000']);
    expect(stops[stops.length - 1]).toEqual([1, '#ff0000']);
  });

  it('labels that collide shrink the font before any is left out (gauges-formats w-007)', () => {
    const g = draw(
      {
        ...GAUGE,
        minValue: -0.002,
        maxValue: 0.002,
        scaleDivisions: 2,
        scaleMinorDivisions: 4,
        gaugeFormat: '%.2eng',
      },
      250,
      60
    );
    expect(labels(g)).toEqual(['--2.00e-03ng', '0.00e+00ng', '2.00e-03ng']);
    for (const l of all(g, '.carbon-pv-tank__label'))
      expect(n(l, 'font-size')).toBeGreaterThanOrEqual(8);
  });
});

describe('caLinearGauge, vertical', () => {
  const V = { ...GAUGE, orientation: 'vertical', min: undefined, gaugeFormat: '%.0f' };

  it('the bar on the left (0..10 of 32 units from −2), labels right-aligned at the right edge', () => {
    const g = draw(V, 64, 200);
    const bar = g.querySelector('.carbon-pv-tank__outline')!;
    expect(n(bar, 'x')).toBeCloseTo((64 * 2) / 32, 3);
    expect(n(bar, 'width')).toBeCloseTo((64 * 10) / 32, 3);
    const ls = all(g, '.carbon-pv-tank__label');
    expect(ls[0]!.getAttribute('text-anchor')).toBe('end');
    for (const l of ls) expect(n(l, 'x')).toBeCloseTo(64, 3);
  });

  it('the maximum is at the top', () => {
    const ls = all(draw(V, 64, 200), '.carbon-pv-tank__label');
    const top = ls.reduce((a, b) => (n(b, 'y') < n(a, 'y') ? b : a));
    expect(top.textContent).toBe('100');
  });

  it('ticks point right from the bar', () => {
    const t = draw(V, 64, 200).querySelector('.carbon-pv-tank__tick')!;
    expect(n(t, 'x1')).toBeCloseTo((64 * 12) / 32, 3);
    expect(n(t, 'x2')).toBeCloseTo((64 * 20) / 32, 3);
  });
});
