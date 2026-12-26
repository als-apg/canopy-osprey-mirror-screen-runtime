// Where a scale widget asks the lost cue to lie, and how its signs read.
// caQtDM draws no cue (CANOPY's own mark, linkCue.tsx in the runtime); a
// scale widget gives a cue box (`data-canopy-cue-box`) one clear pixel round
// every glyph it draws, so the cue never lies on a label, never stands
// against a minus (a dash beside "-50" reads "50"), and hugs a dial that
// leaves its box's edge empty. A minus on an 8 px SVG label is stroked to the
// text's darkness, so "-1.000e+01" never reads "1.000e+01".
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let channel: Record<string, unknown>;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    severity: 0,
    displayValue: '',
    units: '',
    precision: 0,
    ...channel,
  }),
}));

const { CarbonPVMeter, CarbonPVTank, CarbonPVSlider, sliderScaleLayout, svgSigned } =
  await import('./CarbonWidgets.js');
const Meter = CarbonPVMeter as React.FC<WidgetRendererProps>;
const Tank = CarbonPVTank as React.FC<WidgetRendererProps>;
const Slider = CarbonPVSlider as React.FC<WidgetRendererProps>;

afterEach(cleanup);
beforeEach(() => {
  channel = { connected: false, value: undefined };
});

function draw(
  C: React.FC<WidgetRendererProps>,
  type: string,
  props: Record<string, unknown>,
  width: number,
  height: number
) {
  const { container } = render(
    <C
      id="w"
      type={type as WidgetRendererProps['type']}
      layout={{ x: 0, y: 0, width, height }}
      isSelected={false}
      isEditing={false}
      props={{ pvName: 'DEV:X', ...props }}
    />
  );
  return container;
}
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

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function cueBox(root: Element): Box {
  const boxes = root.querySelectorAll<HTMLElement>('[data-canopy-cue-box]');
  expect(boxes, 'one cue box').toHaveLength(1);
  const s = boxes[0]!.style;
  const x0 = parseFloat(s.left);
  const y0 = parseFloat(s.top);
  return { x0, y0, x1: x0 + parseFloat(s.width), y1: y0 + parseFloat(s.height) };
}

/** The unit squares of an SVG path of `M x y h w v h h -w z` cells, as [x, y, size]. */
function cells(d: string): [number, number, number][] {
  return [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)h([\d.]+)v[\d.]+h-[\d.]+z/g)].map((m) => [
    Number(m[1]),
    Number(m[2]),
    Number(m[3]),
  ]);
}

/** REF's box: its pixel capitals at 12 px or less, else its text's capitals. */
function refBox(root: Element): Box {
  const px = root.querySelector('.carbon-pv-tank__reference .carbon-pv-tank__ref-glyphs');
  expect(px, 'REF in pixel capitals').not.toBeNull();
  const c = cells(px!.getAttribute('d')!);
  return {
    x0: Math.min(...c.map(([x]) => x)),
    y0: Math.min(...c.map(([, y]) => y)),
    x1: Math.max(...c.map(([x, , s]) => x + s)),
    y1: Math.max(...c.map(([, y, s]) => y + s)),
  };
}

/** Each glyph box lies inside the cue box with the cue's pixel and a clear one between. */
function expectClear(cue: Box, glyphs: readonly (Box & { text: string })[]) {
  expect(glyphs.length).toBeGreaterThan(0);
  for (const g of glyphs) {
    expect(g.x0 - cue.x0, `'${g.text}' left`).toBeGreaterThanOrEqual(2);
    expect(g.y0 - cue.y0, `'${g.text}' top`).toBeGreaterThanOrEqual(2);
    expect(cue.x1 - g.x1, `'${g.text}' right`).toBeGreaterThanOrEqual(2);
    expect(cue.y1 - g.y1, `'${g.text}' bottom`).toBeGreaterThanOrEqual(2);
  }
}

/** A centred SVG label's glyph box: its advance wide, one em high. */
function centred(l: Element) {
  const font = n(l, 'font-size');
  const text = l.textContent ?? '';
  const hw = textWidth(text, font) / 2;
  return {
    text,
    x0: n(l, 'x') - hw,
    x1: n(l, 'x') + hw,
    y0: n(l, 'y') - font / 2,
    y1: n(l, 'y') + font / 2,
  };
}

describe('caCircularGauge: the cue box and the signs', () => {
  const sf014 = {
    min: -10,
    max: 10,
    foregroundColor: '#000000',
    fontSize: 8,
    sweepAngle: 300,
    scaleVisible: true,
    faceColor: '#efefef',
    scaleDivisions: 10,
    scaleMinorDivisions: 5,
    showReferenceMarker: true,
    reference: 3,
    faceFill: 'circle',
    gaugeFormat: '%.3e',
    scalePlacement: 'inside',
  };

  it('every drawn label of a lost inside gauge lies a clear pixel inside the cue box (status-fidelity w-014)', () => {
    const root = draw(Meter, 'PVMeter', sf014, 110, 110);
    const labels = [...root.querySelectorAll('.carbon-pv-meter__label')].map(centred);
    expectClear(cueBox(root), labels);
  });

  it('a minus on a label is stroked in the label colour, the text kept (status-fidelity w-014)', () => {
    const root = draw(Meter, 'PVMeter', sf014, 110, 110);
    const low = [...root.querySelectorAll('.carbon-pv-meter__label')].find((l) =>
      (l.textContent ?? '').startsWith('-')
    );
    expect(low?.textContent).toBe('-1.000e+01');
    const minus = low!.querySelector('tspan.carbon-pv-minus') as SVGElement | null;
    expect(minus?.textContent).toBe('-');
    expect(minus!.style.stroke).toBe('#000000');
    expect(Number(minus!.style.strokeWidth)).toBeGreaterThanOrEqual(1);
  });

  it("the value text's minus is stroked too", () => {
    channel = { connected: true, value: -5 };
    const root = draw(Meter, 'PVMeter', sf014, 110, 110);
    const value = root.querySelector('text.carbon-pv-meter__value');
    expect(value?.textContent).toBe('-5.000e+00');
    expect(value!.querySelector('tspan.carbon-pv-minus')).not.toBeNull();
  });

  it('an inside label keeps its glyphs whole over the needle: a halo in the face colour, drawn under it', () => {
    channel = { connected: true, value: -10 };
    const root = draw(Meter, 'PVMeter', sf014, 110, 110);
    const label = root.querySelector('.carbon-pv-meter__label')!;
    expect(label.getAttribute('paint-order')).toBe('stroke');
    expect(label.getAttribute('stroke')).toBe('#efefef');
  });

  it('both end labels stand alike, symmetric about the pivot (gauges-formats w-005)', () => {
    channel = { connected: true, value: -0.0013 };
    const root = draw(
      Meter,
      'PVMeter',
      {
        min: -0.002,
        max: 0.002,
        foregroundColor: '#000000',
        fontSize: 12,
        sweepAngle: 300,
        scaleVisible: true,
        faceColor: '#efefef',
        scaleDivisions: 4,
        scaleMinorDivisions: 2,
        faceFill: 'circle',
        gaugeFormat: '%6.1eng',
        scalePlacement: 'inside',
      },
      160,
      160
    );
    const labels = [...root.querySelectorAll('.carbon-pv-meter__label')];
    const first = labels[0]!;
    const last = labels[labels.length - 1]!;
    expect(Math.abs(n(first, 'y') - n(last, 'y'))).toBeLessThanOrEqual(1);
    expect(Math.abs(80 - n(first, 'x') - (n(last, 'x') - 80))).toBeLessThanOrEqual(1);
  });

  it('an outside gauge in a wide box: the cue box hugs the dial, the box edge left empty (tests w-247)', () => {
    const root = draw(
      Meter,
      'PVMeter',
      {
        min: 0,
        max: 5,
        label: 'test',
        foregroundColor: '#000000',
        fontSize: 17,
        sweepAngle: 300,
        scaleVisible: true,
        faceColor: '#efefef',
        scaleDivisions: 5,
        scaleMinorDivisions: 2,
        showReferenceMarker: true,
        reference: 3,
        faceFill: 'circle',
        gaugeFormat: '%.0f',
        scalePlacement: 'outside',
      },
      346,
      231
    );
    const cue = cueBox(root);
    expect(cue.x0).toBeGreaterThan(0);
    expect(cue.x1).toBeLessThan(346);
    expect(cue.y0).toBeGreaterThan(0);
    expectClear(cue, [...root.querySelectorAll('.carbon-pv-meter__label')].map(centred));
  });

  it('a meter with a surround keeps the cue on its box', () => {
    const root = draw(Meter, 'PVMeter', { ...sf014, backgroundColor: '#c8c8c8' }, 110, 110);
    expect(cueBox(root)).toEqual({ x0: 0, y0: 0, x1: 110, y1: 110 });
  });
});

describe('caLinearGauge: the cue box', () => {
  it('a vertical gauge: the cue stands a clear pixel past its right-aligned labels (tests w-232)', () => {
    const root = draw(
      Tank,
      'PVTank',
      {
        minValue: 0,
        maxValue: 1000,
        foregroundColor: '#000000',
        fillMode: 'zero',
        scaleDivisions: 5,
        scaleMinorDivisions: 5,
        barOutlineColor: '#000000',
        gaugeFormat: '%.0f',
      },
      71,
      261
    );
    const labels = [...root.querySelectorAll('.carbon-pv-tank__label')].map((l) => {
      const font = n(l, 'font-size');
      const text = l.textContent ?? '';
      return {
        text,
        x0: n(l, 'x') - textWidth(text, font),
        x1: n(l, 'x'),
        y0: n(l, 'y') - font / 2,
        y1: n(l, 'y') + font / 2,
      };
    });
    expectClear(cueBox(root), labels);
  });

  it('a horizontal gauge: the cue stands a clear pixel above its labels (status-fidelity w-010)', () => {
    const root = draw(
      Tank,
      'PVTank',
      {
        minValue: 0,
        maxValue: 1000,
        orientation: 'horizontal',
        foregroundColor: '#000000',
        fillMode: 'whole',
        reference: 3,
        scaleDivisions: 5,
        scaleMinorDivisions: 5,
        barOutlineColor: '#000000',
        showReferenceMarker: true,
        gaugeFormat: '%.2f',
      },
      160,
      30
    );
    const labels = [...root.querySelectorAll('.carbon-pv-tank__label')].map((l) => {
      const font = n(l, 'font-size');
      const text = l.textContent ?? '';
      const hw = textWidth(text, font) / 2;
      return { text, x0: n(l, 'x') - hw, x1: n(l, 'x') + hw, y0: n(l, 'y') - font, y1: n(l, 'y') };
    });
    expectClear(cueBox(root), labels);
  });
});

describe("caLinearGauge's REF", () => {
  // caQtDM draws REF at 3 pt, its baseline 5 units above the scale edge, just
  // under the labels' band (0..8 units, AlignBottom; cagauge.cpp:299-323,
  // 354-397): about 4 px high on a 30 px gauge, clear of the labels. Floored
  // at 8 px (ND-64) on that baseline its capitals rise into the band; the
  // baseline goes down until their top is a pixel below the band.
  it('REF stands a clear pixel below the labels (status-fidelity w-010)', () => {
    channel = { connected: true, value: 500 };
    const root = draw(
      Tank,
      'PVTank',
      {
        minValue: 0,
        maxValue: 1000,
        orientation: 'horizontal',
        foregroundColor: '#000000',
        fillMode: 'whole',
        reference: 3,
        scaleDivisions: 5,
        scaleMinorDivisions: 5,
        barOutlineColor: '#000000',
        showReferenceMarker: true,
        gaugeFormat: '%.2f',
      },
      160,
      30
    );
    // A label's y is its em box's foot (text-after-edge); its digits end on
    // the baseline, the font's descent (0.21 em, Helvetica, Arial) above it.
    const labelInkFoot = Math.max(
      ...[...root.querySelectorAll('.carbon-pv-tank__label')].map(
        (l) => n(l, 'y') - 0.21 * n(l, 'font-size')
      )
    );
    expect(refBox(root).y0).toBeGreaterThanOrEqual(Math.ceil(labelInkFoot) + 1);
    // And its last row a clear pixel above the bar's edge line (1 px, on
    // the row its stroke centre lies in).
    const edge = Math.floor(n(root.querySelector('.carbon-pv-tank__outline')!, 'y') - 0.5);
    expect(refBox(root).y1).toBeLessThanOrEqual(edge - 1);
  });

  // caQtDM draws REF over its marker, the baseline a unit above the marker's
  // top (cagauge.cpp:316-318). Where the 8 px floor leaves no room there, REF
  // stands beside the marker: the two never overprint (status-fidelity
  // w-010/011/013 read as a marker over the R).
  it.each([
    ['horizontal', 0, 160, 30],
    ['horizontal', 3, 160, 30],
    ['horizontal', 500, 160, 30],
    ['horizontal', 1000, 160, 30],
    ['vertical', 3, 40, 160],
    ['vertical', 1000, 40, 160],
  ] as const)(
    'REF and its marker stand a pixel apart (%s, reference %s)',
    (orientation, reference, w, h) => {
      channel = { connected: true, value: 500 };
      const root = draw(
        Tank,
        'PVTank',
        {
          minValue: 0,
          maxValue: 1000,
          orientation,
          foregroundColor: '#000000',
          fillMode: 'whole',
          reference,
          scaleDivisions: 5,
          scaleMinorDivisions: 5,
          barOutlineColor: '#000000',
          showReferenceMarker: true,
          gaugeFormat: '%.2f',
        },
        w,
        h
      );
      const pts = root
        .querySelector('.carbon-pv-tank__reference polygon')!
        .getAttribute('points')!
        .split(' ')
        .map((p) => p.split(',').map(Number));
      // The marker with its 1 px stroke.
      const mark = {
        x0: Math.min(...pts.map((p) => p[0]!)) - 0.5,
        x1: Math.max(...pts.map((p) => p[0]!)) + 0.5,
        y0: Math.min(...pts.map((p) => p[1]!)) - 0.5,
        y1: Math.max(...pts.map((p) => p[1]!)) + 0.5,
      };
      const text = refBox(root);
      const gap = Math.max(
        text.x0 - mark.x1,
        mark.x0 - text.x1,
        text.y0 - mark.y1,
        mark.y0 - text.y1
      );
      expect(gap).toBeGreaterThanOrEqual(1);
      // And REF stays in the widget.
      expect(text.x0).toBeGreaterThanOrEqual(0);
      expect(text.x1).toBeLessThanOrEqual(w);
    }
  );

  // caQtDM draws REF in Qt::red after the ticks (cagauge.cpp:306-308, 323).
  // At 8 px a face's 1 px strokes fall between pixels and antialias to pink
  // (246,127,127: 2.3:1 on #efefef), and the minor ticks run through it. At
  // 12 px or less REF is drawn in pixel capitals on the pixel grid, solid
  // #ff0000, and the ticks are cut by the same pixels grown by one (a mask,
  // so no colour is assumed behind them; ND-64).
  it('REF is solid red, the ticks cut a pixel round its glyphs (status-fidelity w-010)', () => {
    channel = { connected: true, value: 500 };
    const root = draw(
      Tank,
      'PVTank',
      {
        minValue: 0,
        maxValue: 1000,
        orientation: 'horizontal',
        foregroundColor: '#000000',
        fillMode: 'whole',
        reference: 3,
        scaleDivisions: 5,
        scaleMinorDivisions: 5,
        barOutlineColor: '#000000',
        showReferenceMarker: true,
        gaugeFormat: '%.2f',
      },
      160,
      30
    );
    const ref = root.querySelector('.carbon-pv-tank__reference .carbon-pv-tank__ref-glyphs')!;
    expect(ref).not.toBeNull();
    expect(ref.getAttribute('fill')).toBe('#ff0000');
    expect(ref.getAttribute('shape-rendering')).toBe('crispEdges');
    expect(ref.getAttribute('aria-label')).toBe('REF');
    // Whole pixels, spelling REF six rows high.
    const lit = cells(ref.getAttribute('d')!);
    for (const [x, y, size] of lit) {
      expect(Number.isInteger(x) && Number.isInteger(y), `${x},${y} on the grid`).toBe(true);
      expect(size).toBe(1);
    }
    const x0 = Math.min(...lit.map(([x]) => x));
    const y0 = Math.min(...lit.map(([, y]) => y));
    const rows = Array.from({ length: 6 }, (_, r) =>
      Array.from({ length: 14 }, (_, c) =>
        lit.some(([x, y]) => x === x0 + c && y === y0 + r) ? '#' : '.'
      ).join('')
    );
    expect(rows).toEqual([
      '###..####.####',
      '#..#.#....#...',
      '###..###..###.',
      '#.#..#....#...',
      '#..#.#....#...',
      '#..#.####.#...',
    ]);
    // The ticks are cut by every lit pixel grown by one on each side.
    const ticks = root.querySelector('g.carbon-pv-tank__ticks')!;
    expect(ticks.querySelectorAll('line.carbon-pv-tank__minor-tick').length).toBeGreaterThan(0);
    const id = /^url\(#(.+)\)$/.exec(ticks.getAttribute('mask') ?? '')?.[1];
    expect(id).toBeDefined();
    const cut = root.querySelector(`mask[id="${id}"] path`)!;
    expect(cut.getAttribute('fill')).toBe('#000000');
    expect(cut.getAttribute('shape-rendering')).toBe('crispEdges');
    const holes = cells(cut.getAttribute('d')!);
    for (const [x, y] of lit)
      expect(
        holes.some(
          ([hx, hy, s]) => hx <= x - 1 && hy <= y - 1 && hx + s >= x + 2 && hy + s >= y + 2
        ),
        `the cut round ${x},${y}`
      ).toBe(true);
  });
});

/**
 * Each tick's pieces left by the REF cut, as runs of rows (a horizontal
 * gauge's ticks are vertical): every pixel the line covers that no hole of
 * the mask (its paths' cells, its black rects) takes. `edge` marks the run
 * on the bar's edge.
 */
function tickPieces(
  root: Element
): { tick: string; length: number; edge: boolean; span: number }[][] {
  const g = root.querySelector('g.carbon-pv-tank__ticks')!;
  const id = /^url\(#(.+)\)$/.exec(g.getAttribute('mask') ?? '')?.[1];
  expect(id, 'the ticks are masked').toBeDefined();
  const mask = root.querySelector(`mask[id="${id}"]`)!;
  const holes = new Set<string>();
  for (const p of mask.querySelectorAll('path'))
    for (const [x, y, s] of cells(p.getAttribute('d')!))
      for (let i = 0; i < s; i += 1) for (let j = 0; j < s; j += 1) holes.add(`${x + i},${y + j}`);
  for (const r of mask.querySelectorAll('rect[fill="#000000"]'))
    for (let i = 0; i < n(r, 'width'); i += 1)
      for (let j = 0; j < n(r, 'height'); j += 1) holes.add(`${n(r, 'x') + i},${n(r, 'y') + j}`);
  return [...g.querySelectorAll('line')].map((l) => {
    const x = n(l, 'x1');
    expect(n(l, 'x2')).toBe(x);
    const cols = [Math.floor(x - 0.5), Math.ceil(x + 0.5) - 1];
    const [y1, y2] = [n(l, 'y1'), n(l, 'y2')];
    const lo = Math.floor(Math.min(y1, y2));
    const hi = Math.ceil(Math.max(y1, y2)) - 1;
    const edgeRow = y1 > y2 ? hi : lo;
    const runs: { tick: string; length: number; edge: boolean; span: number }[] = [];
    let run: number[] = [];
    const close = () => {
      if (run.length > 0)
        runs.push({
          tick: `x ${x}`,
          length: run.length,
          edge: run.includes(edgeRow),
          span: hi - lo + 1,
        });
      run = [];
    };
    for (let r = lo; r <= hi; r += 1) {
      const kept = cols.some((c) => c >= 0 && !holes.has(`${c},${r}`));
      if (kept) run.push(r);
      else close();
    }
    close();
    return runs;
  });
}

describe("caLinearGauge's REF cut", () => {
  // The cut round REF leaves the piece of a tick on the bar's edge; a piece
  // apart from it shorter than 3 px floats beside a glyph and reads as part
  // of it (gauges-value-peak w-017: a 1-row speck above F's top bar). It goes.
  it.each([
    ['gauges-value-peak w-017', 140, 50, 3, '%.1f', 0, 100],
    ['status-fidelity w-010', 160, 30, 3, '%.2f', 0, 1000],
  ] as const)(
    'no piece of a cut tick apart from the bar is shorter than 3 px (%s)',
    (_, w, h, reference, gaugeFormat, minValue, maxValue) => {
      channel = { connected: true, value: (minValue + maxValue) / 2 };
      const root = draw(
        Tank,
        'PVTank',
        {
          minValue,
          maxValue,
          orientation: 'horizontal',
          foregroundColor: '#000000',
          fillMode: 'whole',
          reference,
          scaleDivisions: 5,
          scaleMinorDivisions: 5,
          barOutlineColor: '#000000',
          showReferenceMarker: true,
          gaugeFormat,
        },
        w,
        h
      );
      const pieces = tickPieces(root);
      // REF cuts some tick: the check is not vacuous.
      const isCut = (runs: { length: number; span: number }[]) =>
        runs.length === 0 || runs.reduce((a, r) => a + r.length, 0) < runs[0]!.span;
      expect(pieces.some(isCut)).toBe(true);
      for (const runs of pieces)
        for (const r of runs)
          if (!r.edge)
            expect(r.length, `${r.tick}: a piece apart from the bar`).toBeGreaterThanOrEqual(3);
    }
  );
});

describe('caThermo (a pv-tank with a scale): the cue box (ND-111)', () => {
  // QwtThermo runs its end labels to the widget's edge (cathermo.cpp:257-293),
  // so a cue on the box's edge lies on them (status-fidelity w-015, w-017,
  // w-018; tests w-348). Without a layout engine the cue box is the box and
  // a clear pixel round it.
  it.each([
    ['vertical', { orientation: 'vertical' }, 65, 330],
    [
      'horizontal, the scale above',
      { orientation: 'horizontal', scaleVisible: false, oppositeScaleVisible: true },
      150,
      40,
    ],
  ] as const)(
    'a lost tank with a scale stands its cue a clear pixel past its box (%s)',
    (_, p, w, h) => {
      const root = draw(
        Tank,
        'PVTank',
        {
          minValue: -100,
          maxValue: 900,
          foregroundColor: '#000000',
          backgroundColor: '#ffffff',
          fontSize: 8,
          ...p,
        },
        w,
        h
      );
      expect(cueBox(root)).toEqual({ x0: -2, y0: -2, x1: w + 2, y1: h + 2 });
    }
  );

  it('a tank without a scale keeps the cue on its box', () => {
    const root = draw(
      Tank,
      'PVTank',
      { minValue: 0, maxValue: 10, scaleVisible: false, orientation: 'vertical' },
      40,
      200
    );
    expect(root.querySelectorAll('[data-canopy-cue-box]')).toHaveLength(0);
  });
});

describe("caQtDM's doubled minus", () => {
  // eng_notation.cpp:96-97 puts '-' before a string already signed: two
  // hyphens. Each stroked 1 px (ND-64) they join into one bar; the second
  // stands apart by a clear gap (gauges-formats w-005, w-007).
  it("'--1.2e-03' keeps its two minus signs apart", () => {
    const { container } = render(
      <svg>
        <text fontSize={8}>{svgSigned('--1.2e-03', '#000000', 8)}</text>
      </svg>
    );
    const m = container.querySelectorAll('tspan.carbon-pv-minus');
    // The two leading signs and the exponent's.
    expect(m).toHaveLength(3);
    expect(m[0]!.getAttribute('dx')).toBeNull();
    expect(Number(m[1]!.getAttribute('dx'))).toBeGreaterThanOrEqual(1.5);
    expect(m[2]!.getAttribute('dx')).toBeNull();
    expect(container.textContent).toBe('--1.2e-03');
  });

  it('a single minus, and one inside an exponent, are not moved', () => {
    const { container } = render(
      <svg>
        <text fontSize={8}>{svgSigned('-1.2e-03', '#000000', 8)}</text>
      </svg>
    );
    const m = container.querySelectorAll('tspan.carbon-pv-minus');
    expect(m).toHaveLength(2);
    for (const t of m) expect(t.getAttribute('dx')).toBeNull();
  });
});

describe('caSlider: the cue box', () => {
  // The qwt trough runs to the box's edge on the side away from the scale;
  // the cue stands a clear pixel past it (tests w-788).
  it('the cue stands a clear pixel past the trough at the box edge (tests w-788)', () => {
    const root = draw(
      Slider,
      'PVSlider',
      {
        sliderLook: 'qwt',
        minValue: -50,
        maxValue: 50,
        showValue: true,
        orientation: 'horizontal',
        increment: 1,
        scalePosition: 'trailing',
        valueColor: '#000000',
        format: 'decimal',
      },
      211,
      53
    );
    const cue = cueBox(root);
    expect(cue.y1).toBeGreaterThanOrEqual(53 + 2);
    expect(cue.x1).toBeGreaterThanOrEqual(211 + 2);
  });

  it('the cue stands a clear pixel past the end label "-50" (tests w-788)', () => {
    const root = draw(
      Slider,
      'PVSlider',
      {
        sliderLook: 'qwt',
        minValue: -50,
        maxValue: 50,
        showValue: true,
        orientation: 'horizontal',
        increment: 1,
        scalePosition: 'trailing',
        valueColor: '#000000',
        format: 'decimal',
      },
      211,
      53
    );
    const label = root.querySelector('.carbon-pv-slider__scale-label[data-value="-50"]');
    expect(label?.textContent).toBe('-50');
    // As the slider lays it out: 11 px asked, every major label (no showValueLabel).
    const lay = sliderScaleLayout(-50, 50, 53, 11, false, false, 211);
    // The end label is centred on the end tick, scaleLow from the box's left.
    const left = lay.scaleLow - textWidth('-50', lay.fontSize) / 2;
    expect(left - cueBox(root).x0).toBeGreaterThanOrEqual(2);
  });
});
