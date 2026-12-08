// tabReveal: the scroll offset that reveals a tab with room for its flares in a sideways
// row of tabs: the first tab scrolls the row to its start, the last to its end, a middle one
// the least that shows both flares, and a tab wider than the view keeps its × in view.

import { describe, expect, it } from 'vitest';
import { TAB_FLARE_PX, revealScrollLeft } from './tabReveal.js';

// Six 100 px tabs after the row's 8 px inset and with 8 px after the last: content 616 px,
// in a 250 px view.
const VIEW = 250;
const CONTENT = 8 + 6 * 100 + 8;
const tabAt = (i: number) => 8 + i * 100;

describe('revealScrollLeft', () => {
  it('keeps 0.5rem of room for a flare on each side', () => {
    expect(TAB_FLARE_PX).toBe(8);
  });

  it('reveals the first tab at the very start, wherever the row was scrolled', () => {
    for (const from of [0, 3, 8, 120, CONTENT - VIEW]) {
      expect(revealScrollLeft(from, VIEW, tabAt(0), 100, CONTENT)).toBe(0);
    }
  });

  it('reveals the last tab at the very end', () => {
    for (const from of [0, 200, CONTENT - VIEW - 3]) {
      expect(revealScrollLeft(from, VIEW, tabAt(5), 100, CONTENT)).toBe(CONTENT - VIEW);
    }
  });

  it('scrolls the least that shows a middle tab and both its flares, else not at all', () => {
    // Tab 3 is 308..408; with its flares 300..416.
    expect(revealScrollLeft(0, VIEW, tabAt(3), 100, CONTENT)).toBe(416 - VIEW);
    expect(revealScrollLeft(350, VIEW, tabAt(3), 100, CONTENT)).toBe(300);
    // Already in view with both flares: unchanged.
    expect(revealScrollLeft(200, VIEW, tabAt(3), 100, CONTENT)).toBe(200);
    // In view but its left flare cut by 2 px: moved by those 2 px.
    expect(revealScrollLeft(302, VIEW, tabAt(3), 100, CONTENT)).toBe(300);
  });

  it('keeps the right end, where the × is, of a tab wider than the view', () => {
    // 108..208 with flares 100..216, in a 60 px view.
    expect(revealScrollLeft(0, 60, tabAt(1), 100, CONTENT)).toBe(216 - 60);
  });

  it('never scrolls past what the row can scroll, nor before its start', () => {
    expect(revealScrollLeft(0, VIEW, tabAt(0), 100, 200)).toBe(0);
    expect(revealScrollLeft(50, 300, tabAt(1), 100, 216)).toBe(0);
  });
});
