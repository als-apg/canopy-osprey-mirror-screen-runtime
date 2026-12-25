// The label of a button framed read-only is fitted to the area inside the
// read-only frame and the button's own frame, as caQtDM fits a button's text
// to the area inside its border (epushbutton.cpp:89-98,
// fontscalingwidget.cpp:173-200). jsdom lays nothing out: the text's box is
// modelled here as a face 0.55 em wide a character and 1.15 em high.

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { FRAMED_INSET_PROP, FramedLabel, framedInset } from './framedLabel.js';
import { MIN_FONT_SIZE } from './useFitText.js';

const px = (el: HTMLElement) => parseFloat(el.style.fontSize) || 0;
const saved = {
  scrollWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth'),
  offsetHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight'),
};

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return (this.textContent ?? '').length * 0.55 * px(this);
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return 1.15 * px(this);
    },
  });
});
afterAll(() => {
  for (const [key, d] of Object.entries(saved)) {
    if (d) Object.defineProperty(HTMLElement.prototype, key, d);
  }
});
afterEach(cleanup);

function size(text: string, fontSize: number, width: number, height: number): number {
  const { container } = render(
    <FramedLabel text={text} fontSize={fontSize} width={width} height={height} />
  );
  return px(container.querySelector<HTMLElement>('[data-framed-label]')!);
}

describe('FramedLabel', () => {
  it('shrinks the font until the line box fits the height', () => {
    // pages-guarded-sender w-002: 23 px in 120 x 30, inside a 2 px read-only
    // frame and a 3 px outset frame: 110 x 20 for the label.
    const s = size('Page 1', 23, 110, 20);
    expect(s).toBeLessThan(23);
    expect(1.15 * s).toBeLessThanOrEqual(20.5);
    expect(1.15 * (s + 1)).toBeGreaterThan(20.5);
  });

  it('shrinks the font until the text fits the width', () => {
    const s = size('A long caption', 16, 100, 40);
    expect(14 * 0.55 * s).toBeLessThanOrEqual(100.5);
    expect(14 * 0.55 * (s + 1)).toBeGreaterThan(100.5);
  });

  it('keeps a font that fits, and never grows it', () => {
    expect(size('Go', 12, 100, 40)).toBe(12);
  });

  it('stops at the smallest font, where the label is cut', () => {
    expect(size('Page 1', 23, 4, 4)).toBe(MIN_FONT_SIZE);
  });
});

describe('framedInset', () => {
  it('reads the width of the frame the renderer passes', () => {
    expect(framedInset({ [FRAMED_INSET_PROP]: 3 })).toBe(3);
    expect(framedInset({ [FRAMED_INSET_PROP]: 0 })).toBe(0);
  });

  it('is null on a widget the renderer does not frame', () => {
    expect(framedInset({})).toBeNull();
    expect(framedInset({ [FRAMED_INSET_PROP]: -1 })).toBeNull();
    expect(framedInset({ [FRAMED_INSET_PROP]: '3' })).toBeNull();
  });
});
