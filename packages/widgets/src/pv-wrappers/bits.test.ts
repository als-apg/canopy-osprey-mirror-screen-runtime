import { describe, expect, it } from 'vitest';
import { bitIsSet, flippedBit, widgetBit, withBit } from './bits.js';

describe('bits', () => {
  it('reads a whole bit from 0 to 31 only', () => {
    expect(widgetBit({ bit: 0 })).toBe(0);
    expect(widgetBit({ bit: 31 })).toBe(31);
    for (const bit of [undefined, -1, 32, 2.5]) expect(widgetBit({ bit })).toBeUndefined();
  });

  it('reads the digits a substituted macro leaves', () => {
    expect(widgetBit({ bit: '3' })).toBe(3);
    expect(widgetBit({ bit: ' 12 ' })).toBe(12);
    for (const bit of ['${CH}', '32', '-1', '2.5', 'x', ''])
      expect(widgetBit({ bit })).toBeUndefined();
  });

  it('reads one bit of a word', () => {
    expect(bitIsSet(0b1010, 1)).toBe(true);
    expect(bitIsSet(0b1010, 2)).toBe(false);
    expect(bitIsSet(-1, 31)).toBe(true);
    expect(bitIsSet(2.5, 1)).toBe(false);
    expect(bitIsSet(undefined, 0)).toBe(false);
  });

  it('changes only the one bit, and refuses a word it does not know', () => {
    expect(withBit(0b1010, 0, true)).toBe(0b1011);
    expect(withBit(0b1010, 3, false)).toBe(0b0010);
    expect(withBit(0b1010, 1, true)).toBe(0b1010);
    expect(flippedBit(0b1010, 2)).toBe(0b1110);
    expect(withBit(0, 31, true)).toBe(2 ** 31);
    expect(withBit(undefined, 0, true)).toBeNull();
    expect(withBit('on', 0, true)).toBeNull();
    expect(flippedBit(1.5, 0)).toBeNull();
  });
});
