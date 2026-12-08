// A Phoebus text that wraps keeps the lines that fit whole; one that does not
// wrap keeps all its authored lines, clipped at the box.
import { describe, expect, it } from 'vitest';
import { phoebusTextBlock } from './phoebusText.js';

describe('phoebusTextBlock', () => {
  it('keeps both authored lines of a text that does not wrap, clipped at the box', () => {
    // Two lines of 22 px text (25.3 px each) in a box 49 px high: Phoebus shows both.
    const block = phoebusTextBlock(49, 22, false);
    expect(block.maxHeight).toBe(49);
    expect(block.whiteSpace).toBe('pre');
  });

  it('cuts a wrapping text after the last line that fits whole', () => {
    expect(phoebusTextBlock(49, 22, true).maxHeight).toBe(25.3);
  });
});
