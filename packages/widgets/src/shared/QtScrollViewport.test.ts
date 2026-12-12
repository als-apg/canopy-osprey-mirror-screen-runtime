import { describe, expect, it } from 'vitest';
import { barsShown, QT_SCROLL_BAR, thumbOf } from './QtScrollViewport.js';

describe('barsShown', () => {
  const room = { width: 200, height: 100 };
  it('shows an always-on bar whatever the content, and never an always-off one', () => {
    const small = { width: 10, height: 10 };
    expect(barsShown({ x: 'scroll', y: 'scroll' }, room, small)).toEqual({
      across: true,
      down: true,
    });
    expect(barsShown({ x: 'hidden', y: 'hidden' }, room, { width: 900, height: 900 })).toEqual({
      across: false,
      down: false,
    });
  });

  it('shows an as-needed bar only when the content overflows the room the other bar leaves', () => {
    expect(barsShown({ x: 'auto', y: 'auto' }, room, { width: 180, height: 300 })).toEqual({
      across: false,
      down: true,
    });
    // 190 fits in 200, not in the 200 - 15 the vertical bar leaves.
    expect(barsShown({ x: 'auto', y: 'auto' }, room, { width: 190, height: 300 })).toEqual({
      across: true,
      down: true,
    });
    // A bar across takes room down: 90 no longer fits in 100 - 15.
    expect(barsShown({ x: 'scroll', y: 'auto' }, room, { width: 10, height: 90 })).toEqual({
      across: true,
      down: true,
    });
    expect(QT_SCROLL_BAR).toBe(15);
  });
});

describe('thumbOf', () => {
  it('fills the track when there is nothing to scroll', () => {
    expect(thumbOf(100, 100, 100, 0)).toEqual({ start: 0, length: 100 });
  });
  it('is as long as the viewport is a share of the content, and moves with the offset', () => {
    expect(thumbOf(100, 100, 400, 0)).toEqual({ start: 0, length: 25 });
    expect(thumbOf(100, 100, 400, 300)).toEqual({ start: 75, length: 25 });
    expect(thumbOf(100, 100, 400, 150).start).toBeCloseTo(37.5);
  });
  it('is never shorter than can be grabbed', () => {
    expect(thumbOf(100, 10, 10_000, 0).length).toBe(16);
  });
});
