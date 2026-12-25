// A page sender's press in the writers pass picks an item that has a page and
// is not the page shown, so its record says whether a press switches the page
// (pages-write-denied w-002/w-004: four states served, three pages; the press
// that picked state 4 had no page to switch to and recorded nothing).
import { describe, expect, it } from 'vitest';
import { senderItem, sendsToOf, shownBlocksPress } from './pagePick.mjs';

const STACK = {
  id: 'w-001',
  type: 'absolute-canvas',
  children: [
    { id: 'w-002', type: 'pv-enum-combobox', props: { selectsPage: { target: 'w-007' } } },
    {
      id: 'w-007',
      type: 'tabs',
      children: [
        { id: 'w-008', type: 'qwidget-container' },
        { id: 'w-010', type: 'qwidget-container' },
        { id: 'w-012', type: 'qwidget-container' },
      ],
    },
  ],
};

describe('sendsToOf', () => {
  it('names the target and its pages, in order', () => {
    expect(sendsToOf(STACK, { target: 'w-007', offset: 0 })).toEqual({
      target: 'w-007',
      pages: ['w-008', 'w-010', 'w-012'],
      offset: 0,
      page: null,
    });
    expect(sendsToOf(STACK, { target: 'w-007', offset: 0, page: 2 })?.page).toBe(2);
  });

  it('is null for a row or column sender, or a target not in the document', () => {
    expect(sendsToOf(STACK, { target: 'w-007', offset: 0, axis: 'row' })).toBeNull();
    expect(sendsToOf(STACK, { target: 'w-099', offset: 0 })).toBeNull();
  });
});

describe('senderItem', () => {
  const to = { target: 'w-007', pages: ['a', 'b', 'c'], offset: 0, page: null };

  it('never picks an item with no page (four states, three pages)', () => {
    expect(senderItem(4, 0, to, 0)).toBe(2);
  });

  it('skips the page shown and the item already selected', () => {
    expect(senderItem(4, 0, to, 2)).toBe(1);
    expect(senderItem(3, 1, to, 2)).toBe(0);
    expect(senderItem(3, 1, to, 0)).toBe(2);
  });

  it('follows the offset', () => {
    expect(senderItem(4, null, { ...to, offset: 1 }, 2)).toBe(0);
  });

  it('is null when no item switches the page', () => {
    expect(senderItem(1, null, to, 1)).toBe(0);
    expect(senderItem(1, 0, to, 1)).toBeNull();
    expect(senderItem(1, 0, to, 0)).toBeNull();
    expect(senderItem(0, null, to, 0)).toBeNull();
  });
});

describe('shownBlocksPress', () => {
  it('a fixed-page sender whose page is shown cannot switch it', () => {
    const fixed = { target: 'w-007', pages: ['a', 'b', 'c'], offset: 0, page: 2 };
    expect(shownBlocksPress(fixed, 2)).toBe(true);
    expect(shownBlocksPress(fixed, 0)).toBe(false);
    expect(shownBlocksPress({ ...fixed, page: null }, 2)).toBe(false);
  });
});
