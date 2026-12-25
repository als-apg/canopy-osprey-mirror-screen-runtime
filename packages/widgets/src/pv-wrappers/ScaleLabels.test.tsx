// Scale labels on a meter and a tank never overlap. A meter with
// `scaleDivisions` puts its ticks at that many equal steps across the range
// (caQtDM's caMeter steps at range/10, caCircularGauge has 11 major ticks);
// where the labels of every tick would collide at the label size, every k-th
// tick is labelled from the first: k divides the steps, so both ends keep
// their label, unless the ends themselves collide (a small dial).
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: true,
    value: 0.5,
    displayValue: '0.5',
    units: '',
    severity: 0,
    precision: 0,
  }),
}));

const { CarbonPVMeter, CarbonPVTank } = await import('./CarbonWidgets.js');
const Meter = CarbonPVMeter as React.FC<WidgetRendererProps>;
const Tank = CarbonPVTank as React.FC<WidgetRendererProps>;

afterEach(cleanup);

function draw(
  C: React.FC<WidgetRendererProps>,
  width: number,
  height: number,
  props: Record<string, unknown>
) {
  const { container } = render(
    <C
      id="w"
      type={C === Meter ? 'PVMeter' : 'PVTank'}
      layout={{ x: 0, y: 0, width, height }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:X', ...props }}
    />
  );
  return container.firstElementChild as HTMLElement;
}

/** A label's box: about 0.6 em a character, a line (1.15 em) high, centred on its anchor. */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const overlaps = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;
const noneOverlap = (boxes: Box[]) =>
  boxes.every((a, i) => boxes.every((b, j) => j <= i || !overlaps(a, b)));

// w-019: a 95x80 caMeter, exponential labels at caQtDM's size (8 px after the floor).
const METER = {
  min: 0,
  max: 1,
  sweepAngle: 270,
  scaleVisible: true,
  format: 'exponential',
  precision: 3,
  precisionFromPV: false,
  exponentForm: 'printf',
  fontSize: 8,
};

function meterLabels(m: HTMLElement): { text: string; box: Box }[] {
  return [...m.querySelectorAll('.carbon-pv-meter__label')].map((el) => {
    const font = Number(el.getAttribute('font-size'));
    const text = el.textContent ?? '';
    return {
      text,
      box: {
        x: Number(el.getAttribute('x')),
        y: Number(el.getAttribute('y')),
        w: text.length * 0.6 * font,
        h: font * 1.15,
      },
    };
  });
}

describe('a meter with scaleDivisions', () => {
  it('ticks the range at that many equal steps', () => {
    const m = draw(Meter, 300, 260, { ...METER, scaleDivisions: 10, fontSize: 6 });
    expect(m.querySelectorAll('.carbon-pv-meter__tick')).toHaveLength(11);
    expect(meterLabels(m).map((l) => l.text)).toEqual([
      '0.000e+00',
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => `${i}.000e-01`),
      '1.000e+00',
    ]);
  });

  it('without it keeps about five round ticks', () => {
    const m = draw(Meter, 300, 260, { ...METER, fontSize: 6 });
    expect(m.querySelectorAll('.carbon-pv-meter__tick')).toHaveLength(6);
  });
});

describe('meter labels never overlap', () => {
  it('w-019: a small 270° meter whose end labels collide labels every k-th tick from the first', () => {
    const m = draw(Meter, 95, 80, { ...METER, scaleDivisions: 10 });
    expect(m.querySelectorAll('.carbon-pv-meter__tick')).toHaveLength(11);
    const labels = meterLabels(m);
    expect(labels.map((l) => l.text)).toEqual(['0.000e+00', '4.000e-01', '8.000e-01']);
    expect(noneOverlap(labels.map((l) => l.box))).toBe(true);
  });

  it('w-014: a 300° gauge with long labels on 10 steps', () => {
    const m = draw(Meter, 110, 110, {
      ...METER,
      min: -10,
      max: 10,
      sweepAngle: 300,
      formatTemplate: '%.3e',
      scaleDivisions: 10,
    });
    const labels = meterLabels(m);
    expect(labels.length).toBeGreaterThanOrEqual(3);
    expect(labels[0]!.text).toBe('-1.000e+01');
    expect(noneOverlap(labels.map((l) => l.box))).toBe(true);
  });

  it('a 200 px dial at 8 px labels every second step, both ends kept', () => {
    const labels = meterLabels(draw(Meter, 200, 170, { ...METER, scaleDivisions: 10 }));
    expect(labels.map((l) => l.text)).toEqual([
      '0.000e+00',
      '2.000e-01',
      '4.000e-01',
      '6.000e-01',
      '8.000e-01',
      '1.000e+00',
    ]);
    expect(noneOverlap(labels.map((l) => l.box))).toBe(true);
  });

  it('labels that do not collide are all drawn', () => {
    const m = draw(Meter, 300, 260, { ...METER, format: 'decimal', precision: 0, max: 100 });
    expect(meterLabels(m).map((l) => l.text)).toEqual(['0', '20', '40', '60', '80', '100']);
  });
});

// A label's glyphs at a sans face's advances (Helvetica, Arial: a digit 0.556
// em, '.' 0.278, '-' 0.333, '+' 0.584, 'e' 0.556), one em high, centred on its
// anchor: the ink a browser draws, which must stay inside the widget's box.
const ADVANCE: Record<string, number> = { '.': 0.278, '-': 0.333, '+': 0.584, e: 0.556 };
function glyphs(el: Element): Box {
  const font = Number(el.getAttribute('font-size'));
  let em = 0;
  for (const c of el.textContent ?? '') em += /[0-9]/.test(c) ? 0.556 : (ADVANCE[c] ?? 0.6);
  return {
    x: Number(el.getAttribute('x')),
    y: Number(el.getAttribute('y')),
    w: em * font,
    h: font,
  };
}
/** The texts of the drawn labels whose glyphs leave a `width` x `height` box. */
function outside(m: HTMLElement, width: number, height: number): string[] {
  return [...m.querySelectorAll('.carbon-pv-meter__label')]
    .filter((el) => {
      const b = glyphs(el);
      return (
        b.x - b.w / 2 < 0 || b.x + b.w / 2 > width || b.y - b.h / 2 < 0 || b.y + b.h / 2 > height
      );
    })
    .map((el) => el.textContent ?? '');
}

describe('meter labels stay inside the box', () => {
  // Every source's meter: caQtDM's dials (scaleDivisions, sweepAngle, a label
  // font), a PyDM meter (plain props, the default label size) and a Phoebus
  // meter (180°, its own font). The scale shrinks until every drawn label fits.
  const cases: [string, number, number, Record<string, unknown>][] = [
    ['caQtDM w-019, 270° exponential', 95, 80, { ...METER, scaleDivisions: 10 }],
    [
      'caQtDM w-014, 300° %.3e from -10',
      110,
      110,
      { ...METER, min: -10, max: 10, sweepAngle: 300, formatTemplate: '%.3e', scaleDivisions: 10 },
    ],
    [
      'caQtDM caMeter, 180° %.3e from -10',
      100,
      70,
      { ...METER, min: -10, max: 10, sweepAngle: 180, formatTemplate: '%.3e', scaleDivisions: 10 },
    ],
    [
      'caQtDM w-247, 300° at 17 px',
      346,
      231,
      {
        ...METER,
        min: 0,
        max: 5,
        sweepAngle: 300,
        formatTemplate: '%.0f',
        fontSize: 17,
        scaleDivisions: 10,
      },
    ],
    [
      'PyDM, 180° at the default label size',
      120,
      70,
      { min: 0, max: 10000, scaleVisible: true, format: 'decimal', precision: 1 },
    ],
    [
      'Phoebus, 180° at 14 px',
      160,
      100,
      { min: 0, max: 10000, scaleVisible: true, format: 'decimal', precision: 2, fontSize: 14 },
    ],
  ];

  it.each(cases)('%s: no label glyph leaves the box', (_, width, height, props) => {
    const m = draw(Meter, width, height, props);
    expect(meterLabels(m).length).toBeGreaterThanOrEqual(1);
    expect(outside(m, width, height)).toEqual([]);
  });

  it.each(cases)('%s: labels still never overlap', (_, width, height, props) => {
    // At the glyphs' own advances (labels like 10000.0 are mostly digits, narrower than 0.6 em).
    const m = draw(Meter, width, height, props);
    const boxes = [...m.querySelectorAll('.carbon-pv-meter__label')].map((el) => {
      const b = glyphs(el);
      return { ...b, h: b.h * 1.15 };
    });
    expect(noneOverlap(boxes)).toBe(true);
  });

  it('a meter whose labels already fit keeps its radius', () => {
    // 200x120 at 180°: pivot at 0.72 of the height, radius 6 px short of it.
    const m = draw(Meter, 200, 120, {
      min: 0,
      max: 100,
      scaleVisible: true,
      format: 'decimal',
      precision: 0,
    });
    const d = m.querySelector('.carbon-pv-meter__arc')!.getAttribute('d')!;
    expect(d.startsWith('M 19.6 86.4 ')).toBe(true);
    expect(outside(m, 200, 120)).toEqual([]);
  });

  it('shrinks the whole scale, arc and ticks with the labels', () => {
    const props = {
      ...METER,
      min: -10,
      max: 10,
      sweepAngle: 180,
      formatTemplate: '%.3e',
      scaleDivisions: 10,
    };
    const m = draw(Meter, 100, 70, props);
    const x0 = Number(m.querySelector('.carbon-pv-meter__arc')!.getAttribute('d')!.split(' ')[1]);
    // Unshrunk, the arc would start 6 px in from the left edge (r = 44.4).
    expect(x0).toBeGreaterThan(6);
    const tick = m.querySelector('.carbon-pv-meter__tick')!;
    expect(Number(tick.getAttribute('x2'))).toBeCloseTo(x0, 3);
  });
});

describe('tank labels never overlap', () => {
  // w-017: a horizontal 150x30 caThermo, exponential labels at 8 px.
  const TANK = {
    minValue: 0,
    maxValue: 10,
    limitsFromPV: false,
    orientation: 'horizontal',
    scaleVisible: false,
    oppositeScaleVisible: true,
    format: 'exponential',
    precision: 2,
    precisionFromPV: false,
    exponentForm: 'printf',
    fontSize: 8,
  };
  const texts = (t: HTMLElement) =>
    [...t.querySelectorAll('.carbon-pv-tank__scale span')].map((s) => s.textContent);

  it('a narrow horizontal tank labels every k-th tick, both ends kept', () => {
    const labels = texts(draw(Tank, 150, 30, TANK));
    expect(labels[0]).toBe('0.00e+00');
    expect(labels.at(-1)).toBe('1.00e+01');
    expect(labels.length).toBeLessThan(6);
  });

  it('a tank whose labels fit draws them all', () => {
    expect(texts(draw(Tank, 400, 30, { ...TANK, format: 'decimal', precision: 0 }))).toEqual([
      '0',
      '2',
      '4',
      '6',
      '8',
      '10',
    ]);
  });

  it('w-010: labels that fit edge to edge are all kept', () => {
    expect(
      texts(
        draw(Tank, 160, 30, {
          minValue: -10,
          maxValue: 10,
          limitsFromPV: false,
          orientation: 'horizontal',
          formatTemplate: '%.2f',
        })
      )
    ).toEqual(['-10.00', '-5.00', '0.00', '5.00', '10.00']);
  });

  it('a vertical tank keeps every label that has a line of its own', () => {
    expect(
      texts(draw(Tank, 30, 110, { ...TANK, orientation: 'vertical', format: 'decimal' }))
    ).toEqual(['0.00', '2.00', '4.00', '6.00', '8.00', '10.00']);
  });
});
