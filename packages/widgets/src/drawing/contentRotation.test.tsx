// `contentRotation` turns the drawing clockwise inside its unchanged box,
// clipped to it, as caQtDM draws `tiltAngle`:
// - an image about caQtDM's pivot (caimage.cpp renderFrame): half the source
//   height from the top-left on both axes, in source pixels, then scaled
//   into the box; frames included;
// - a rectangle, ellipse, polygon or line with its turned outline scaled
//   down uniformly to fit the box and centred (cagraphics.cpp rotateObject),
//   the line width kept.
// Without the field, or at 0, each widget draws as it does today.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { widgetRegistry } from '../registry/WidgetRegistry.js';
import { registerBuiltinWidgets } from '../registry/registerBuiltins.js';
import { LineWidget } from './LineWidget.js';
import { PolygonWidget } from './PolygonWidget.js';
import { ScreenImageWidget } from './ScreenImageWidget.js';
import {
  readContentRotation,
  turnPoints,
  turnedImageTransform,
  turnedShapeTransform,
} from './contentRotation.js';

vi.mock('@slaclab/canopy-react', () => ({
  usePV: () => ({ connected: false, value: undefined }),
}));
const { decodeImageFrames } = vi.hoisted(() => ({
  decodeImageFrames: async (url: string) => ({
    urls: [0, 1, 2].map((i) => `${url}#frame-${i}`),
    release: () => {},
  }),
}));
vi.mock('./imageFrames.js', () => ({ decodeImageFrames }));

registerBuiltinWidgets();

afterEach(cleanup);

function rendererProps(
  type: string,
  width: number,
  height: number,
  props: Record<string, unknown>
): WidgetRendererProps {
  return {
    id: 'w',
    type,
    layout: { x: 0, y: 0, width, height },
    props,
    isSelected: false,
    isEditing: false,
  } as WidgetRendererProps;
}

function renderWidget(
  Component: React.ComponentType<WidgetRendererProps>,
  type: string,
  width: number,
  height: number,
  props: Record<string, unknown>
) {
  return render(<Component {...rendererProps(type, width, height, props)} />);
}

/** Pairs of numbers out of an SVG points/path string. */
function pointsOf(text: string): [number, number][] {
  const nums = (text.match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) out.push([nums[i], nums[i + 1]]);
  return out;
}

function expectPoints(actual: [number, number][], expected: [number, number][]) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach(([x, y], i) => {
    expect(x).toBeCloseTo(expected[i][0], 4);
    expect(y).toBeCloseTo(expected[i][1], 4);
  });
}

/** The scale and rotation of a turnedShapeTransform string. */
function shapeTransformParts(transform: string) {
  const m =
    /translate\(([-\d.e]+) ([-\d.e]+)\) scale\(([-\d.e]+)\) rotate\(([-\d.e]+)\) translate\(([-\d.e]+) ([-\d.e]+)\)/.exec(
      transform
    );
  expect(m).not.toBeNull();
  const [, tx, ty, scale, rotate, bx, by] = m!.map(Number);
  return { tx, ty, scale, rotate, bx, by };
}

describe('readContentRotation', () => {
  it('reads degrees clockwise, folded into one turn', () => {
    expect(readContentRotation({ contentRotation: 90 })).toBe(90);
    expect(readContentRotation({ contentRotation: 45 })).toBe(45);
    expect(readContentRotation({ contentRotation: 450 })).toBe(90);
    expect(readContentRotation({ contentRotation: -90 })).toBe(270);
  });

  it('is 0 without the field, at 0 or 360, and for a non-number', () => {
    expect(readContentRotation({})).toBe(0);
    expect(readContentRotation({ contentRotation: 0 })).toBe(0);
    expect(readContentRotation({ contentRotation: 360 })).toBe(0);
    expect(readContentRotation({ contentRotation: '90' })).toBe(0);
    expect(readContentRotation({ contentRotation: Number.NaN })).toBe(0);
  });
});

describe('turnPoints', () => {
  it('turns clockwise, fits the box less the line width and centres', () => {
    // A horizontal 100-wide line in a 100x20 box, line width 2, turned 90:
    // vertical, 100 long, scaled to the 18 px of height left, centred.
    const turned = turnPoints(
      [
        { x: 0, y: 10 },
        { x: 100, y: 10 },
      ],
      90,
      100,
      20,
      2
    );
    expectPoints(
      turned.map((p) => [p.x, p.y]),
      [
        [50, 1],
        [50, 19],
      ]
    );
  });

  it('never scales up', () => {
    const turned = turnPoints(
      [
        { x: 40, y: 50 },
        { x: 60, y: 50 },
      ],
      90,
      100,
      100,
      0
    );
    expectPoints(
      turned.map((p) => [p.x, p.y]),
      [
        [50, 40],
        [50, 60],
      ]
    );
  });
});

describe('Line contentRotation', () => {
  const POINTS = [
    { x: 0, y: 10 },
    { x: 100, y: 10 },
  ];
  const draw = (extra: Record<string, unknown>) => {
    const { container } = renderWidget(LineWidget, 'Line', 100, 20, {
      points: POINTS,
      lineWidth: 2,
      ...extra,
    });
    const svg = container.querySelector('svg')!;
    const path = container.querySelector('svg > path')!;
    return { svg, d: path.getAttribute('d')!, width: path.getAttribute('stroke-width') };
  };

  it('without the field draws the stated points, unclipped', () => {
    const { svg, d } = draw({});
    expect(d).toBe('M 0 10 L 100 10');
    expect(svg.style.overflow).toBe('visible');
  });

  it('at 0 draws as without the field', () => {
    expect(draw({ contentRotation: 0 })).toEqual(draw({}));
  });

  it('at 90 stands the line up, fitted and centred, clipped, line width kept', () => {
    const { svg, d, width } = draw({ contentRotation: 90 });
    expectPoints(pointsOf(d), [
      [50, 1],
      [50, 19],
    ]);
    expect(svg.style.overflow).toBe('hidden');
    expect(width).toBe('2');
  });

  it('at 45 fits the diagonal into the box', () => {
    const { d } = draw({ contentRotation: 45 });
    // Turned: a 45-degree diagonal with a 100/sqrt2 square bounding box,
    // scaled to the 18 px of height left.
    const half = 9;
    expectPoints(pointsOf(d), [
      [50 - half, 10 - half],
      [50 + half, 10 + half],
    ]);
  });
});

describe('Polygon contentRotation', () => {
  // A 60x20 rectangle outline in a 60x20 box, line width 0.
  const POINTS = [
    { x: 0, y: 0 },
    { x: 60, y: 0 },
    { x: 60, y: 20 },
    { x: 0, y: 20 },
  ];
  const draw = (extra: Record<string, unknown>) => {
    const { container } = renderWidget(PolygonWidget, 'Polygon', 60, 20, {
      points: POINTS,
      lineWidth: 0,
      hitArea: 'shape',
      ...extra,
    });
    const svg = container.querySelector('svg')!;
    const shapes = [...container.querySelectorAll('polygon')];
    return { svg, shapes: shapes.map((s) => s.getAttribute('points')!) };
  };

  it('without the field draws the stated points', () => {
    const { svg, shapes } = draw({});
    expect(shapes[0]).toBe('0,0 60,0 60,20 0,20');
    expect(svg.style.overflow).toBe('visible');
  });

  it('at 0 draws as without the field', () => {
    expect(draw({ contentRotation: 0 }).shapes).toEqual(draw({}).shapes);
  });

  it('at 90 turns the outline clockwise, fitted and centred; the hit target turns too', () => {
    const { svg, shapes } = draw({ contentRotation: 90 });
    // Turned: 20 wide, 60 tall; scaled by 20/60 to fit the height; centred.
    const s = 20 / 60;
    const w = 20 * s;
    const h = 60 * s;
    expectPoints(pointsOf(shapes[0]), [
      [30 + w / 2, 10 - h / 2],
      [30 + w / 2, 10 + h / 2],
      [30 - w / 2, 10 + h / 2],
      [30 - w / 2, 10 - h / 2],
    ]);
    expect(shapes[1]).toBe(shapes[0]);
    expect(svg.style.overflow).toBe('hidden');
  });

  it('at 45 keeps the turned outline inside the box', () => {
    const { shapes } = draw({ contentRotation: 45 });
    const pts = pointsOf(shapes[0]);
    const ys = pts.map(([, y]) => y);
    const xs = pts.map(([x]) => x);
    expect(Math.min(...ys)).toBeCloseTo(0, 4);
    expect(Math.max(...ys)).toBeCloseTo(20, 4);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(30, 4);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(20, 4);
  });
});

describe.each(['Rectangle', 'Ellipse'] as const)('%s contentRotation', (type) => {
  const Component = widgetRegistry.get(type)!.component as React.ComponentType<WidgetRendererProps>;
  const tag = type === 'Rectangle' ? 'rect' : 'ellipse';
  const draw = (extra: Record<string, unknown>) =>
    renderWidget(Component, type, 100, 60, {
      lineWidth: 2,
      lineColor: '#ff0000',
      fill: true,
      fillColor: '#00ff00',
      ...extra,
    }).container;

  it('without the field draws the box as today, with no SVG', () => {
    const box = draw({}).firstElementChild as HTMLElement;
    expect(box.tagName).toBe('DIV');
    expect(box.querySelector('svg')).toBeNull();
    expect(box.style.border).toBe('2px solid rgb(255, 0, 0)');
  });

  it('at 0 draws as without the field', () => {
    expect(draw({ contentRotation: 0 }).innerHTML).toBe(draw({}).innerHTML);
  });

  it('at 90 turns the outline inside the unchanged box, clipped, line width kept', () => {
    const container = draw({ contentRotation: 90 });
    const box = container.firstElementChild as HTMLElement;
    expect(box.style.width).toBe('100px');
    expect(box.style.height).toBe('60px');
    expect(box.style.border).toBe('');
    const svg = box.querySelector('svg')!;
    expect(svg.style.overflow).toBe('hidden');
    const shape = svg.querySelector(tag)!;
    expect(shape.getAttribute('stroke-width')).toBe('2');
    expect(shape.getAttribute('vector-effect')).toBe('non-scaling-stroke');
    expect(shape.getAttribute('stroke')).toBe('#ff0000');
    expect(shape.getAttribute('fill')).toBe('#00ff00');
    const t = shapeTransformParts(shape.getAttribute('transform')!);
    expect(t.rotate).toBe(90);
    // Inner 98x58 turned is 58x98: scaled by 58/98 to fit the height.
    expect(t.scale).toBeCloseTo(58 / 98, 5);
    expect([t.tx, t.ty, t.bx, t.by]).toEqual([50, 30, -50, -30]);
  });

  it('at 45 scales the turned outline down to fit', () => {
    const shape = draw({ contentRotation: 45 }).querySelector(tag)!;
    const t = shapeTransformParts(shape.getAttribute('transform')!);
    expect(t.rotate).toBe(45);
    const c = Math.SQRT1_2;
    const expected =
      type === 'Rectangle' ? 58 / ((98 + 58) * c) : 58 / (2 * Math.hypot(49 * c, 29 * c));
    expect(t.scale).toBeCloseTo(expected, 5);
  });

  it('keeps its children outside the turn', () => {
    const Comp = Component;
    const { container } = render(
      <Comp {...rendererProps(type, 100, 60, { contentRotation: 90 })}>
        <span data-child="" />
      </Comp>
    );
    const child = container.querySelector('[data-child]')!;
    expect(child.closest('svg')).toBeNull();
  });
});

describe('turnedShapeTransform', () => {
  it('at 90 on a square box turns without scaling', () => {
    const t = shapeTransformParts(turnedShapeTransform('rect', 90, 50, 50, 0));
    expect(t.scale).toBe(1);
  });
});

describe('turnedImageTransform', () => {
  /** Apply a turnedImageTransform to a source point. */
  function apply(transform: string, x: number, y: number): [number, number] {
    const steps = [...transform.matchAll(/(translate|scale|rotate)\(([^)]*)\)/g)].map((m) => ({
      op: m[1],
      args: m[2].split(',').map((a) => parseFloat(a)),
    }));
    let p: [number, number] = [x, y];
    for (const { op, args } of steps.reverse()) {
      if (op === 'translate') p = [p[0] + args[0], p[1] + args[1]];
      else if (op === 'scale') p = [p[0] * args[0], p[1] * args[1]];
      else {
        const r = (args[0] * Math.PI) / 180;
        p = [p[0] * Math.cos(r) - p[1] * Math.sin(r), p[0] * Math.sin(r) + p[1] * Math.cos(r)];
      }
    }
    return p;
  }

  it('a square image turns about its centre', () => {
    // 40x40 source contained in a 40x30 box: scale 0.75, 5 px in from the left.
    const t = turnedImageTransform(
      90,
      'contain',
      { width: 40, height: 30 },
      { width: 40, height: 40 }
    );
    const [px, py] = apply(t, 20, 20);
    expect(px).toBeCloseTo(20, 6);
    expect(py).toBeCloseTo(15, 6);
    // The top-left corner goes to the top-right after a clockwise quarter turn.
    const [x, y] = apply(t, 0, 0);
    expect(x).toBeCloseTo(35, 6);
    expect(y).toBeCloseTo(0, 6);
  });

  it('a non-square image turns about half its height from the top-left, in source pixels', () => {
    // 80x40 source stretched into a 40x30 box: x by 0.5, y by 0.75. The
    // pivot is source (20, 20), not the image's centre (40, 20).
    const t = turnedImageTransform(
      90,
      'fill',
      { width: 40, height: 30 },
      { width: 80, height: 40 }
    );
    const [px, py] = apply(t, 20, 20);
    expect(px).toBeCloseTo(10, 6);
    expect(py).toBeCloseTo(15, 6);
    // Source (0, 0) turns to (40, 0) in source pixels, then scales to (20, 0).
    const [x, y] = apply(t, 0, 0);
    expect(x).toBeCloseTo(20, 6);
    expect(y).toBeCloseTo(0, 6);
  });
});

describe('ScreenImage contentRotation', () => {
  const Image = ScreenImageWidget as React.FC<WidgetRendererProps>;

  function load(img: HTMLImageElement, width: number, height: number) {
    Object.defineProperty(img, 'naturalWidth', { value: width, configurable: true });
    Object.defineProperty(img, 'naturalHeight', { value: height, configurable: true });
    fireEvent.load(img);
  }

  const draw = (props: Record<string, unknown>) =>
    render(<Image {...rendererProps('ScreenImage', 40, 30, { filename: 'pic.png', ...props })} />)
      .container;

  it('without the field draws the plain <img> as today', () => {
    const container = draw({ stretchMode: 'stretch' });
    const img = container.querySelector('img')!;
    expect(img.style.objectFit).toBe('fill');
    expect(img.style.width).toBe('40px');
    expect(img.style.transform).toBe('');
    expect(img.parentElement).toBe(container);
  });

  it('at 0 draws as without the field', () => {
    expect(draw({ contentRotation: 0 }).innerHTML).toBe(draw({}).innerHTML);
  });

  it('at 90 hides the image until its size is known, then turns it about the pivot, clipped', () => {
    const container = draw({ contentRotation: 90, stretchMode: 'stretch' });
    const img = container.querySelector('img')!;
    expect(img.style.visibility).toBe('hidden');
    act(() => load(img, 80, 40));
    expect(img.style.visibility).toBe('');
    expect(img.style.width).toBe('80px');
    expect(img.style.height).toBe('40px');
    expect(img.style.transformOrigin).toBe('0 0');
    expect(img.style.transform).toBe(
      turnedImageTransform(90, 'fill', { width: 40, height: 30 }, { width: 80, height: 40 })
    );
    const box = img.parentElement!;
    expect(box.style.overflow).toBe('hidden');
    expect(box.style.width).toBe('40px');
    expect(box.style.height).toBe('30px');
  });

  it('at 45 turns a square image about its centre', () => {
    const img = draw({ contentRotation: 45 }).querySelector('img')!;
    act(() => load(img, 40, 40));
    expect(img.style.transform).toBe(
      turnedImageTransform(45, 'contain', { width: 40, height: 30 }, { width: 40, height: 40 })
    );
    expect(img.style.transform).toContain('rotate(45deg)');
  });

  it('turns the shown frame of a framed image', async () => {
    const { container } = render(
      <Image
        {...rendererProps('ScreenImage', 40, 30, {
          filename: 'anim.gif',
          framePeriodMs: 0,
          contentRotation: 90,
        })}
      />
    );
    await act(async () => {
      await Promise.resolve();
    });
    const img = container.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('anim.gif#frame-0');
    act(() => load(img, 40, 40));
    expect(img.style.transform).toContain('rotate(90deg)');
    expect(img.parentElement!.style.overflow).toBe('hidden');
  });
});
