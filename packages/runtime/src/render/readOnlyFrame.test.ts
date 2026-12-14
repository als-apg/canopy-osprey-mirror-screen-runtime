import { describe, expect, it } from 'vitest';
import { contrast, parseRgb, pickFrameColor } from './readOnlyFrame.js';

const CYAN = [170, 255, 255] as const;
const NAVY = [0, 0, 128] as const;
const GREY = [200, 200, 200] as const;

describe('the read-only frame colour', () => {
  it('reads computed colours, with or without alpha', () => {
    expect(parseRgb('rgb(253, 128, 8)')).toEqual([253, 128, 8, 1]);
    expect(parseRgb('rgba(0, 0, 0, 0.5)')).toEqual([0, 0, 0, 0.5]);
    expect(parseRgb('rgb(0 0 0 / 50%)')).toEqual([0, 0, 0, 0.5]);
    expect(parseRgb('var(--cr-1)')).toBeNull();
  });

  it("measures caNumeric_0's orange on cyan at 2.23:1", () => {
    expect(contrast([253, 128, 8], CYAN)).toBeCloseTo(2.23, 2);
  });

  it('keeps the value colour where it reaches 3:1', () => {
    expect(
      pickFrameColor(
        [
          [0, 0, 0, 1],
          [22, 22, 22, 1],
        ],
        [GREY]
      )
    ).toBe(0);
  });

  it("takes the scheme's text colour where the value colour falls short", () => {
    expect(
      pickFrameColor(
        [
          [253, 128, 8, 1],
          [22, 22, 22, 1],
        ],
        [CYAN]
      )
    ).toBe(1);
  });

  it('takes black or white where both fall short', () => {
    expect(
      pickFrameColor(
        [
          [48, 48, 48, 1],
          [22, 22, 22, 1],
        ],
        [NAVY]
      )
    ).toBe('white');
    expect(
      pickFrameColor(
        [
          [200, 200, 200, 1],
          [244, 244, 244, 1],
        ],
        [CYAN]
      )
    ).toBe('black');
  });

  it('reaches 3:1 against every fill behind it where one colour can', () => {
    // The text colour fails on navy; white reaches 3:1 on navy and on black.
    expect(
      pickFrameColor(
        [
          [48, 48, 48, 1],
          [22, 22, 22, 1],
        ],
        [NAVY, [0, 0, 0]]
      )
    ).toBe('white');
  });

  it('else reaches it against the fill under most of the frame', () => {
    // caNumeric_0 in the dark theme: cyan field, dark stepper on the right.
    const STEPPER = [57, 57, 57] as const;
    const behind = [...Array(9).fill(CYAN), ...Array(3).fill(STEPPER)];
    // Orange fails on cyan, the dark theme's light text too: black, on cyan.
    expect(
      pickFrameColor(
        [
          [253, 128, 8, 1],
          [244, 244, 244, 1],
        ],
        behind
      )
    ).toBe('black');
    // The light theme's dark text reaches it on cyan.
    expect(
      pickFrameColor(
        [
          [253, 128, 8, 1],
          [22, 22, 22, 1],
        ],
        behind
      )
    ).toBe(1);
  });

  it('composes a translucent colour over the fill before measuring', () => {
    // Half-transparent black on grey is a mid grey: under 3:1.
    expect(pickFrameColor([[0, 0, 0, 0.3], null], [GREY])).toBe('black');
  });
});
