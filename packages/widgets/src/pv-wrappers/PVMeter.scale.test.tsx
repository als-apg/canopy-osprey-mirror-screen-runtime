// The meter's caQtDM fields: the dial's sweep (`sweepAngle`), a labelled
// scale (`scaleVisible`), alarm zones as arc bands, the face and value
// colours, alarm colouring of the face and surround, and the value text's
// number format. With none of them the meter draws today's 180° dial with
// five unlabelled ticks.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

interface State {
  connected: boolean;
  value: unknown;
  severity?: number;
  precision?: number;
  units?: string;
  alarmLimits?: Record<string, number | null>;
}
let pvState: State;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: pvState.connected,
    value: pvState.value,
    displayValue: String(pvState.value),
    units: pvState.units ?? '',
    severity: pvState.severity ?? 0,
    precision: pvState.precision ?? 0,
    alarmLimits: pvState.alarmLimits,
  }),
}));

const { CarbonPVMeter } = await import('./CarbonWidgets.js');
const Meter = CarbonPVMeter as React.FC<WidgetRendererProps>;

afterEach(cleanup);
beforeEach(() => {
  pvState = { connected: true, value: 25 };
});

const W = 200;
const H = 120;

function show(props: Record<string, unknown>) {
  const { container } = render(
    <Meter
      id="m"
      type="PVMeter"
      layout={{ x: 0, y: 0, width: W, height: H }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:M', min: 0, max: 100, ...props }}
    />
  );
  return container.firstElementChild as HTMLElement;
}

const svg = (m: HTMLElement) => m.querySelector('svg') as SVGSVGElement;
const arc = (m: HTMLElement) => m.querySelector('.carbon-pv-meter__arc') as SVGPathElement;
const ticks = (m: HTMLElement) => [...m.querySelectorAll('.carbon-pv-meter__tick')];
const labels = (m: HTMLElement) =>
  [...m.querySelectorAll('.carbon-pv-meter__label')].map((t) => t.textContent);
const needle = (m: HTMLElement) =>
  m.querySelector('.carbon-pv-meter__needle') as SVGLineElement | null;
const face = (m: HTMLElement) => m.querySelector('.carbon-pv-meter__face') as SVGPathElement | null;
const zones = (m: HTMLElement) =>
  [...m.querySelectorAll('.carbon-pv-meter__zone')].map((z) => z.getAttribute('stroke'));
const valueText = (m: HTMLElement) =>
  m.querySelector('.carbon-pv-meter__value') as HTMLElement | null;
const num = (el: Element, a: string) => Number(el.getAttribute(a));

describe('a meter without the new fields', () => {
  it('draws the 180° dial with five unlabelled ticks, no face and no zones', () => {
    const m = show({});
    // The 180° arc runs over the top: a small arc, from left to right.
    expect(arc(m).getAttribute('d')).toMatch(/^M [\d.]+ [\d.]+ A [\d.]+ [\d.]+ 0 0 1 /);
    expect(ticks(m)).toHaveLength(5);
    expect(labels(m)).toEqual([]);
    expect(face(m)).toBeNull();
    expect(zones(m)).toEqual([]);
    expect(svg(m).querySelectorAll('text')).toHaveLength(0);
  });

  it('points the needle left at the minimum and right at the maximum', () => {
    pvState.value = 0;
    const low = needle(show({}))!;
    expect(num(low, 'x2')).toBeLessThan(num(low, 'x1'));
    expect(Math.abs(num(low, 'y2') - num(low, 'y1'))).toBeLessThan(1e-6);
    cleanup();
    pvState.value = 100;
    const high = needle(show({}))!;
    expect(num(high, 'x2')).toBeGreaterThan(num(high, 'x1'));
  });
});

describe('sweepAngle', () => {
  it('270° draws a large arc and puts the minimum below the pivot, to the left', () => {
    pvState.value = 0;
    const m = show({ sweepAngle: 270 });
    expect(arc(m).getAttribute('d')).toMatch(/ A [\d.]+ [\d.]+ 0 1 1 /);
    const n = needle(m)!;
    expect(num(n, 'x2')).toBeLessThan(num(n, 'x1'));
    expect(num(n, 'y2')).toBeGreaterThan(num(n, 'y1'));
  });

  it('90° puts the minimum up and to the left at 45°', () => {
    pvState.value = 0;
    const n = needle(show({ sweepAngle: 90 }))!;
    const dx = num(n, 'x2') - num(n, 'x1');
    const dy = num(n, 'y2') - num(n, 'y1');
    expect(dx).toBeLessThan(0);
    expect(dy).toBeLessThan(0);
    expect(Math.abs(dx)).toBeCloseTo(Math.abs(dy), 6);
  });

  it('360° draws a whole circle; the minimum and maximum both point straight down', () => {
    pvState.value = 0;
    const m = show({ sweepAngle: 360 });
    // A full circle as two half arcs.
    expect(arc(m).getAttribute('d')!.match(/ A /g)).toHaveLength(2);
    const n = needle(m)!;
    expect(Math.abs(num(n, 'x2') - num(n, 'x1'))).toBeLessThan(1e-6);
    expect(num(n, 'y2')).toBeGreaterThan(num(n, 'y1'));
  });

  it('a sweep outside 1..360 is today’s 180°', () => {
    expect(show({ sweepAngle: 0 }).querySelector('.carbon-pv-meter__arc')!.getAttribute('d')).toBe(
      arc(show({})).getAttribute('d')
    );
  });
});

describe('scaleVisible', () => {
  it('true labels round ticks across the range in the foreground colour', () => {
    const m = show({ scaleVisible: true, foregroundColor: '#123456' });
    expect(labels(m)).toEqual(['0', '20', '40', '60', '80', '100']);
    expect(ticks(m)).toHaveLength(6);
    for (const t of m.querySelectorAll('.carbon-pv-meter__label'))
      expect(t.getAttribute('fill')).toBe('#123456');
    for (const t of ticks(m)) expect(t.getAttribute('stroke')).toBe('#123456');
  });

  it('false draws no ticks and no labels', () => {
    const m = show({ scaleVisible: false });
    expect(ticks(m)).toHaveLength(0);
    expect(labels(m)).toEqual([]);
  });

  it('labels take the widget’s number format', () => {
    expect(labels(show({ scaleVisible: true, formatTemplate: '%.1f' }))[0]).toBe('0.0');
    cleanup();
    // Long labels that would collide are drawn at every k-th tick; the ends keep theirs.
    const exp = labels(
      show({
        scaleVisible: true,
        format: 'exponential',
        precision: 1,
        precisionFromPV: false,
        exponentForm: 'printf',
      })
    );
    expect([exp[0], exp.at(-1)]).toEqual(['0.0e+00', '1.0e+02']);
  });
});

describe('zones', () => {
  const STATED = {
    zoneLimitsFrom: 'stated',
    zoneLimits: { lowAlarm: 10, lowWarning: 20, highWarning: 80, highAlarm: 90 },
    normalZoneColor: '#00ff00',
    warningZoneColor: '#ffff00',
    alarmZoneColor: '#ff0000',
  };

  it('bands draws the five zones as arc bands in their colours', () => {
    const m = show({ zones: 'bands', ...STATED });
    expect(zones(m)).toEqual(['#ff0000', '#ffff00', '#00ff00', '#ffff00', '#ff0000']);
    // The bands sit on the arc's radius band, not on the needle.
    for (const z of m.querySelectorAll('.carbon-pv-meter__zone'))
      expect(z.getAttribute('d')).toMatch(/ A /);
  });

  it('bands from the channel’s alarm limits', () => {
    pvState.alarmLimits = { lowAlarm: 10, lowWarning: 20, highWarning: 80, highAlarm: 90 };
    const m = show({
      zones: 'bands',
      normalZoneColor: '#00ff00',
      warningZoneColor: '#ffff00',
      alarmZoneColor: '#ff0000',
    });
    expect(zones(m)).toEqual(['#ff0000', '#ffff00', '#00ff00', '#ffff00', '#ff0000']);
  });

  it('blend draws the arc through the zone gradient, starting and ending in the alarm colour', () => {
    const colours = zones(show({ zones: 'blend', ...STATED }));
    expect(colours.length).toBeGreaterThan(5);
    expect(colours[0]).toBe('rgb(255, 0, 0)');
    expect(colours).toContain('rgb(0, 255, 0)');
  });

  it('value colours the scale arc with the zone the value is in', () => {
    pvState.value = 85;
    const m = show({ zones: 'value', ...STATED, foregroundColor: '#000000' });
    expect(arc(m).getAttribute('stroke')).toBe('#ffff00');
    expect(zones(m)).toEqual([]);
  });

  it('none draws no zones', () => {
    expect(zones(show({ zones: 'none', ...STATED }))).toEqual([]);
  });
});

describe('colours', () => {
  it('faceColor fills the dial face', () => {
    expect(face(show({ faceColor: '#334455' }))!.getAttribute('fill')).toBe('#334455');
  });

  it('valueColor colours the value text, else the foreground does', () => {
    const m = show({ valueColor: '#00aa00', foregroundColor: '#aa0000' });
    // The value and the label share the text block under the dial.
    expect(valueText(m)!.parentElement!.style.color).toBe('rgb(0, 170, 0)');
    cleanup();
    expect(valueText(show({ foregroundColor: '#aa0000' }))!.parentElement!.style.color).toBe(
      'rgb(170, 0, 0)'
    );
  });
});

describe('alarmSensitive', () => {
  it('fills the face with the severity colour and the surround with it darkened 150%', () => {
    pvState.severity = 2; // MAJOR: #ff0000 in the edm palette
    const m = show({
      alarmSensitive: true,
      faceColor: '#334455',
      backgroundColor: '#bbbbbb',
      needleColor: '#0000ff',
    });
    expect(face(m)!.getAttribute('fill')).toBe('#ff0000');
    expect(m.style.backgroundColor).toBe('rgb(170, 0, 0)');
    // The needle keeps its own colour.
    expect(needle(m)!.getAttribute('stroke')).toBe('#0000ff');
  });

  it('takes the minor colour, darkened in the same way', () => {
    pvState.severity = 1; // MINOR: #ffff00
    const m = show({ alarmSensitive: true });
    expect(face(m)!.getAttribute('fill')).toBe('#ffff00');
    expect(m.style.backgroundColor).toBe('rgb(170, 170, 0)');
  });

  it('is white, on a surround of white darkened 150%, while disconnected', () => {
    pvState = { connected: false, value: undefined };
    const m = show({ alarmSensitive: true, faceColor: '#334455', backgroundColor: '#bbbbbb' });
    expect(face(m)!.getAttribute('fill')).toBe('#ffffff');
    expect(m.style.backgroundColor).toBe('rgb(170, 170, 170)');
  });

  // caMeter's NOTCONNECTED colour is white in every colour mode, Static too
  // (cameter.cpp:385-387), and caQtDM sets it on every lost meter
  // (caqtdm_lib.cpp:5885-5887): the source look `disconnectedLook: 'white'`.
  it('a caQtDM meter in its own colours is white, on white darkened 150%, while disconnected', () => {
    pvState = { connected: false, value: undefined };
    const m = show({ disconnectedLook: 'white', faceColor: '#334455', backgroundColor: '#bbbbbb' });
    expect(face(m)!.getAttribute('fill')).toBe('#ffffff');
    expect(m.style.backgroundColor).toBe('rgb(170, 170, 170)');
  });

  it('a caQtDM meter in its own colours keeps them while connected, whatever the severity', () => {
    pvState.severity = 2;
    const m = show({ disconnectedLook: 'white', faceColor: '#334455', backgroundColor: '#bbbbbb' });
    expect(face(m)!.getAttribute('fill')).toBe('#334455');
    expect(m.style.backgroundColor).toBe('rgb(187, 187, 187)');
  });

  it('a meter without the look keeps its own colours while disconnected', () => {
    pvState = { connected: false, value: undefined };
    const m = show({ faceColor: '#334455', backgroundColor: '#bbbbbb' });
    expect(face(m)!.getAttribute('fill')).toBe('#334455');
    expect(m.style.backgroundColor).toBe('rgb(187, 187, 187)');
  });

  it('answers to the widget name alarmSensitiveContent too', () => {
    pvState.severity = 2;
    expect(face(show({ alarmSensitiveContent: true }))!.getAttribute('fill')).toBe('#ff0000');
  });

  it('without it the face and surround keep their own colours whatever the severity', () => {
    pvState.severity = 2;
    const m = show({ faceColor: '#334455', backgroundColor: '#bbbbbb' });
    expect(face(m)!.getAttribute('fill')).toBe('#334455');
    expect(m.style.backgroundColor).toBe('rgb(187, 187, 187)');
  });
});

describe('the value text', () => {
  it('is written in format, precision and exponentForm', () => {
    pvState.value = 25;
    const m = show({
      format: 'exponential',
      precision: 2,
      precisionFromPV: false,
      exponentForm: 'printf',
    });
    expect(valueText(m)!.textContent).toBe('2.50e+01');
  });

  it('takes the channel’s precision when precisionFromPV is not false', () => {
    pvState = { connected: true, value: 25, precision: 3 };
    expect(valueText(show({ format: 'decimal', precision: 1 }))!.textContent).toBe('25.000');
  });

  it('is written in formatTemplate over format', () => {
    pvState.value = 25;
    expect(valueText(show({ formatTemplate: 'V=%.1f', format: 'exponential' }))!.textContent).toBe(
      'V=25.0'
    );
  });
});
