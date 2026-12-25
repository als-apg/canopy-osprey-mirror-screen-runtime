// The frame contract as QFrame::drawFrame draws it: line and mid-line widths,
// an edge colour with the shades it derives (light = lighter(150), dark =
// darker(200)), the styled and win panels, and a fill under the whole box.

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { QtFrame } from './QtFrame.js';

afterEach(cleanup);

function frame(props: Record<string, unknown>) {
  const { container } = render(
    <div style={{ position: 'relative', width: 200, height: 100 }}>
      <QtFrame props={props} />
    </div>
  );
  const box = container.firstElementChild as HTMLElement;
  return {
    box,
    edge: box.querySelector<HTMLElement>('[data-frame-shape]'),
    fill: box.querySelector<HTMLElement>('[data-frame-fill]'),
  };
}

const sides = (el: HTMLElement) => ({
  width: el.style.borderTopWidth,
  top: el.style.borderTopColor,
  left: el.style.borderLeftColor,
  bottom: el.style.borderBottomColor,
  right: el.style.borderRightColor,
});

const WHITE = 'rgb(255, 255, 255)';
const DEFAULT_DARK = 'rgb(160, 160, 160)';
/** Fusion's PE_Frame line (qfusionstyle.cpp:601-614): the styled panel's one grey. */
const STYLED = 'rgb(184, 184, 184)';
/** #808080 lightened 150% and darkened 200%. */
const GREY_LIGHT = 'rgb(192, 192, 192)';
const GREY_DARK = 'rgb(64, 64, 64)';

describe('a frame with no new field', () => {
  it("keeps Qt's default 1 px bevels", () => {
    const panel = sides(frame({ frameShape: 'panel', frameShadow: 'raised' }).edge!);
    expect(panel).toEqual({
      width: '1px',
      top: WHITE,
      left: WHITE,
      bottom: DEFAULT_DARK,
      right: DEFAULT_DARK,
    });
    cleanup();
    const plain = frame({ frameShape: 'box' }).edge!;
    expect(plain.style.borderTopWidth).toBe('1px');
    expect(plain.style.borderTopColor).toBe('currentcolor');
  });

  it('draws no fill', () => {
    expect(frame({ frameShape: 'box' }).fill).toBeNull();
  });
});

describe('lineWidth and midLineWidth', () => {
  it('a plain or shaded panel is lineWidth px', () => {
    expect(frame({ frameShape: 'panel', frameLineWidth: 3 }).edge!.style.borderTopWidth).toBe(
      '3px'
    );
    cleanup();
    expect(
      frame({ frameShape: 'panel', frameShadow: 'sunken', frameLineWidth: 4 }).edge!.style
        .borderTopWidth
    ).toBe('4px');
  });

  it('a lineWidth of 0 draws no line', () => {
    expect(frame({ frameShape: 'box', frameLineWidth: 0 }).edge!.style.borderTopWidth).toBe('0px');
  });

  it('a negative or non-number width keeps the default', () => {
    for (const frameLineWidth of [-2, 'wide', Number.NaN]) {
      expect(frame({ frameShape: 'panel', frameLineWidth }).edge!.style.borderTopWidth).toBe('1px');
      cleanup();
    }
  });

  it('a shaded box is two lineWidth bevels, midLineWidth px of the mid shade apart', () => {
    const { edge } = frame({
      frameShape: 'box',
      frameShadow: 'sunken',
      frameLineWidth: 2,
      frameMidLineWidth: 3,
    });
    const inner = edge!.firstElementChild as HTMLElement;
    expect(edge!.style.borderTopWidth).toBe('2px');
    expect(edge!.style.padding).toBe('3px');
    expect(inner.style.borderTopWidth).toBe('2px');
    expect(inner.style.boxShadow).toContain('3px');
    // Sunken: the outer bevel shaded above, the inner one lit.
    expect(edge!.style.borderTopColor).toBe(DEFAULT_DARK);
    expect(inner.style.borderTopColor).toBe(WHITE);
  });

  it('a shaded box with no midLineWidth has no mid line', () => {
    const inner = frame({ frameShape: 'box', frameShadow: 'raised' }).edge!
      .firstElementChild as HTMLElement;
    expect(inner.style.boxShadow).toBe('');
  });

  it('a shaded line is two lineWidth lines and midLineWidth of mid shade', () => {
    const el = frame({
      frameShape: 'horizontal-line',
      frameShadow: 'raised',
      frameLineWidth: 2,
      frameMidLineWidth: 1,
    }).edge!;
    expect(el.style.height).toBe('5px');
    expect(el.style.borderTopWidth).toBe('2px');
    expect(el.style.borderBottomWidth).toBe('2px');
    expect(el.style.borderTopColor).toBe(WHITE);
    expect(el.style.backgroundColor).toBe('rgb(184, 184, 184)');
  });

  it('a plain vertical line is lineWidth thick', () => {
    const el = frame({ frameShape: 'vertical-line', frameLineWidth: 3 }).edge!;
    expect(el.style.width).toBe('3px');
    expect(el.style.borderLeftWidth).toBe('3px');
  });
});

describe('lineColor', () => {
  it('a plain edge draws in it', () => {
    for (const frameShape of ['box', 'panel', 'horizontal-line']) {
      const el = frame({ frameShape, frameLineColor: '#ff0000' }).edge!;
      expect(el.style.borderTopColor).toBe('rgb(255, 0, 0)');
      cleanup();
    }
  });

  it('a raised edge is lit in lighter(150) and shaded in darker(200); sunken the reverse', () => {
    const raised = sides(
      frame({ frameShape: 'panel', frameShadow: 'raised', frameLineColor: '#808080' }).edge!
    );
    expect(raised).toMatchObject({ top: GREY_LIGHT, left: GREY_LIGHT, bottom: GREY_DARK });
    cleanup();
    const sunken = sides(
      frame({ frameShape: 'panel', frameShadow: 'sunken', frameLineColor: '#808080' }).edge!
    );
    expect(sunken).toMatchObject({ top: GREY_DARK, right: GREY_LIGHT });
  });

  it('shades as QColor does: a value lightened past 255 takes the excess from the saturation', () => {
    const red = sides(
      frame({ frameShape: 'panel', frameShadow: 'raised', frameLineColor: 'rgb(255, 0, 0)' }).edge!
    );
    expect(red.top).toBe('rgb(255, 127, 127)');
    expect(red.bottom).toBe('rgb(127, 0, 0)');
  });

  it('a colour it cannot shade keeps the default bevels, and a plain edge still draws in it', () => {
    const shaded = sides(
      frame({ frameShape: 'panel', frameShadow: 'raised', frameLineColor: 'var(--x)' }).edge!
    );
    expect(shaded).toMatchObject({ top: WHITE, bottom: DEFAULT_DARK });
    cleanup();
    expect(
      frame({ frameShape: 'panel', frameLineColor: 'var(--x)' }).edge!.style.borderTopColor
    ).toBe('var(--x)');
  });
});

describe('styled-panel', () => {
  it("is Fusion's 1 px PE_Frame line (#b8b8b8), whatever the shadow or width", () => {
    for (const frameShadow of ['plain', 'raised', 'sunken']) {
      const el = frame({ frameShape: 'styled-panel', frameShadow, frameLineWidth: 4 }).edge!;
      expect(el.dataset.frameShape).toBe('styled-panel');
      expect(sides(el)).toEqual({
        width: '1px',
        top: STYLED,
        left: STYLED,
        bottom: STYLED,
        right: STYLED,
      });
      cleanup();
    }
  });

  it('draws in lineColor', () => {
    const el = frame({ frameShape: 'styled-panel', frameLineColor: '#00ff00' }).edge!;
    expect(el.style.borderTopColor).toBe('rgb(0, 255, 0)');
  });
});

describe('win-panel', () => {
  it('a plain one is a 2 px line, whatever lineWidth says', () => {
    const el = frame({
      frameShape: 'win-panel',
      frameLineWidth: 5,
      frameLineColor: '#0000ff',
    }).edge!;
    expect(el.style.borderTopWidth).toBe('2px');
    expect(el.style.borderTopColor).toBe('rgb(0, 0, 255)');
  });

  it('a raised one is two 1 px bevels: light and shadow outside, midlight and dark inside', () => {
    const el = frame({ frameShape: 'win-panel', frameShadow: 'raised', frameLineWidth: 5 }).edge!;
    const inner = el.firstElementChild as HTMLElement;
    expect(sides(el)).toMatchObject({ width: '1px', top: WHITE, bottom: 'rgb(118, 118, 118)' });
    expect(sides(inner)).toMatchObject({
      width: '1px',
      top: 'rgb(202, 202, 202)',
      bottom: DEFAULT_DARK,
    });
  });

  it('a sunken one is dark and light outside, shadow and midlight inside', () => {
    const el = frame({ frameShape: 'win-panel', frameShadow: 'sunken' }).edge!;
    const inner = el.firstElementChild as HTMLElement;
    expect(sides(el)).toMatchObject({ top: DEFAULT_DARK, bottom: WHITE });
    expect(sides(inner)).toMatchObject({ top: 'rgb(118, 118, 118)', bottom: 'rgb(202, 202, 202)' });
  });

  it('takes its shades from lineColor, with a black shadow as a palette built from it has', () => {
    const el = frame({
      frameShape: 'win-panel',
      frameShadow: 'raised',
      frameLineColor: '#808080',
    }).edge!;
    const inner = el.firstElementChild as HTMLElement;
    expect(sides(el)).toMatchObject({ top: GREY_LIGHT, bottom: 'rgb(0, 0, 0)' });
    expect(sides(inner)).toMatchObject({ top: 'rgb(160, 160, 160)', bottom: GREY_DARK });
  });
});

describe('backgroundColor', () => {
  it('fills the whole box under the edge', () => {
    const { box, edge, fill } = frame({ frameShape: 'box', frameFill: '#3a5eab' });
    expect(fill!.style.backgroundColor).toBe('rgb(58, 94, 171)');
    expect(fill!.style.inset).toMatch(/^0(px)?$/);
    expect(fill!.style.pointerEvents).toBe('none');
    expect(box.firstElementChild).toBe(fill);
    expect(fill!.nextElementSibling).toBe(edge);
  });

  it('fills the whole box of a line frame too, and of a frame that draws no edge', () => {
    for (const frameShape of ['horizontal-line', 'vertical-line', 'no-frame', undefined]) {
      const { fill } = frame({ frameShape, frameFill: '#3a5eab' });
      expect(fill!.style.inset).toMatch(/^0(px)?$/);
      expect(fill!.style.backgroundColor).toBe('rgb(58, 94, 171)');
      cleanup();
    }
  });
});
