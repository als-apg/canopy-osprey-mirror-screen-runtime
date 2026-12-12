// valueToSend: what a write sends, given the channel's value when it is sent.
import { describe, expect, it } from 'vitest';
import { valueToSend } from './types.js';

describe('valueToSend', () => {
  it('sends a value as it is, whatever the channel holds', () => {
    expect(valueToSend({ value: 7 }, 0b0100)).toBe(7);
    expect(valueToSend({ value: 'RESET' }, undefined)).toBe('RESET');
  });

  it('sets or clears one bit of the word the channel holds now', () => {
    expect(valueToSend({ bit: { index: 0, on: true } }, 0b0110)).toBe(0b0111);
    expect(valueToSend({ bit: { index: 2, on: false } }, 0b0110)).toBe(0b0010);
  });

  it('leaves a bit already in its target state as it is (no flip back)', () => {
    expect(valueToSend({ bit: { index: 0, on: true } }, 0b0101)).toBe(0b0101);
    expect(valueToSend({ bit: { index: 2, on: false } }, 0b0011)).toBe(0b0011);
  });

  it('writes a signed word back signed, an unsigned one unsigned', () => {
    expect(valueToSend({ bit: { index: 0, on: true } }, -2)).toBe(-1);
    expect(valueToSend({ bit: { index: 31, on: false } }, -1)).toBe(2 ** 31 - 1);
    expect(valueToSend({ bit: { index: 0, on: false } }, 2 ** 32 - 1)).toBe(2 ** 32 - 2);
  });

  it('computes nothing from a value that is no 32-bit word', () => {
    for (const current of [undefined, null, 'busy', 2 ** 32, -(2 ** 31) - 1, NaN]) {
      expect(valueToSend({ bit: { index: 0, on: true } }, current)).toBeNull();
    }
  });

  it('changes one bit of the whole part of a fractional value', () => {
    expect(valueToSend({ bit: { index: 0, on: true } }, 1.5)).toBe(1);
    expect(valueToSend({ bit: { index: 1, on: true } }, 1.5)).toBe(3);
  });
});
