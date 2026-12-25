// What the write log keeps of a write of an array: its length and the changed
// elements, at most 16 of them, with a count of the rest.

import { describe, expect, it } from 'vitest';
import { arrayWrite } from './arrayWrite.js';

const count = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('a write on elements', () => {
  it('lists the elements it named, with the value before and the one sent', () => {
    expect(arrayWrite([1, 2, 3], [1, 9, 3], [1])).toEqual({
      length: 3,
      changed: [{ index: 1, old: 2, new: 9 }],
      more: 0,
    });
  });

  it('lists an element whose value stayed the same, and no other', () => {
    expect(arrayWrite([1, 2, 3], [1, 2, 3], [2]).changed).toEqual([{ index: 2, old: 3, new: 3 }]);
  });

  it('lists an element named twice once, with the value sent', () => {
    expect(arrayWrite([1, 2, 3], [8, 2, 3], [0, 0])).toEqual({
      length: 3,
      changed: [{ index: 0, old: 1, new: 8 }],
      more: 0,
    });
  });

  it('lists them in index order', () => {
    expect(arrayWrite([1, 2, 3], [4, 2, 5], [2, 0]).changed.map((c) => c.index)).toEqual([0, 2]);
  });

  it('lists the first 16 and counts the rest', () => {
    const kept = arrayWrite(new Array(40).fill(-1), count(40), count(40));
    expect(kept.changed.map((c) => c.index)).toEqual(count(16));
    expect(kept.more).toBe(24);
    expect(kept.length).toBe(40);
  });
});

describe('a write of a whole array', () => {
  it('lists the elements that differ', () => {
    expect(arrayWrite([1, NaN, 3, 'a'], [1, NaN, 4, 'b'])).toEqual({
      length: 4,
      changed: [
        { index: 2, old: 3, new: 4 },
        { index: 3, old: 'a', new: 'b' },
      ],
      more: 0,
    });
  });

  it('lists none when nothing differs', () => {
    expect(arrayWrite([1, 2], [1, 2])).toEqual({ length: 2, changed: [], more: 0 });
  });

  it('lists the elements a longer array adds, their value before unknown', () => {
    expect(arrayWrite([1], [1, 2])).toEqual({
      length: 2,
      changed: [{ index: 1, old: null, new: 2 }],
      more: 0,
    });
  });

  it('says a shorter array only by its length', () => {
    expect(arrayWrite([1, 2, 3], [1])).toEqual({ length: 1, changed: [], more: 0 });
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a text', 'abc'],
    ['a number', 1],
  ])('lists every element when the channel held %s', (_what, old) => {
    const kept = arrayWrite(old, count(20));
    expect(kept.changed).toEqual(count(16).map((i) => ({ index: i, old: null, new: i })));
    expect(kept.more).toBe(4);
  });

  it('does not know the value before of an element that was no single value', () => {
    expect(arrayWrite([[1, 2]], [5]).changed).toEqual([{ index: 0, old: null, new: 5 }]);
  });
});
