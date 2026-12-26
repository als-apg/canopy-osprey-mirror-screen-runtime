import { describe, expect, it } from 'vitest';
import { bitIsSet, bitNotValid, bitValue, widgetBit, withBit } from './bits.js';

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
    expect(bitIsSet(2.5, 1)).toBe(true);
    expect(bitIsSet(undefined, 0)).toBe(false);
  });

  it('changes only the one bit, and refuses a word it does not know', () => {
    expect(withBit(0b1010, 0, true)).toBe(0b1011);
    expect(withBit(0b1010, 3, false)).toBe(0b0010);
    expect(withBit(0b1010, 1, true)).toBe(0b1010);
    expect(withBit(0, 31, true)).toBe(2 ** 31);
    expect(withBit(undefined, 0, true)).toBeNull();
    expect(withBit('on', 0, true)).toBeNull();
  });

  it('reads and changes the bits of the whole part of a fractional value, as caQtDM and Phoebus do', () => {
    // An ao's 48.7 holds bits 4 and 5 (48); a byte indicator and a bit control agree on it.
    expect(bitIsSet(48.7, 4)).toBe(true);
    expect(bitIsSet(48.7, 5)).toBe(true);
    expect(bitIsSet(48.7, 0)).toBe(false);
    expect(withBit(48.7, 0, true)).toBe(49);
    expect(withBit(-2.5, 0, false)).toBe(-2);
  });

  it('keeps a signed word signed when it changes one bit', () => {
    expect(withBit(-2, 0, true)).toBe(-1);
    expect(withBit(-1, 31, false)).toBe(2 ** 31 - 1);
    expect(withBit(-(2 ** 31), 0, true)).toBe(-(2 ** 31) + 1);
    expect(withBit(2 ** 32 - 1, 0, false)).toBe(2 ** 32 - 2);
  });

  it('on an enum channel sends the number of a state only', () => {
    const channel = { valueKind: 'enum', states: ['A', 'B', 'C'] };
    const set = (index: number, on = true) => ({ index, on });
    expect(bitValue(0, set(1), channel)).toBe(2);
    expect(bitValue(1, set(1), channel)).toBeNull();
    expect(bitValue(2, set(1, false), channel)).toBe(0);
    expect(bitValue(-1, set(0), channel)).toBeNull();
    expect(bitValue(0, set(0), { valueKind: 'enum', states: null })).toBeNull();
    // Numbers are not judged by states.
    expect(bitValue(-1, set(0), { valueKind: 'scalar', states: null })).toBe(-1);
    expect(bitValue(1, set(1), { valueKind: 'scalar', states: ['A'] })).toBe(3);
  });

  it('refuses a word whose whole part is not from -2^31 to 2^32 - 1', () => {
    for (const value of [
      2 ** 32,
      -(2 ** 31) - 1,
      2 ** 53,
      Number.MAX_SAFE_INTEGER + 1,
      Infinity,
      NaN,
    ])
      expect(withBit(value, 0, true)).toBeNull();
    expect(bitIsSet(2 ** 32 + 1, 0)).toBe(false);
  });

  it('tells a bit that is set but not valid from one that is not set', () => {
    for (const bit of [undefined, -1, '-1', ' -1 ', 0, 31, '7'])
      expect(bitNotValid({ bit })).toBe(false);
    for (const bit of ['${CH}', '$(CH)', '', 'x', '2.5', 32, '32', -2, 2.5, null, true])
      expect(bitNotValid({ bit })).toBe(true);
  });
});
