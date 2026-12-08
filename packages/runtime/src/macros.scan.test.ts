// The brace finder of the macro scan: the same closers as Phoebus
// `findClosingBrace` read one opener at a time, found in time linear in the
// text for every opener of it together.

import { describe, expect, it } from 'vitest';
import { braceFinder, hasMacro, substituteMacros, substituteOnce } from './macros.js';

const CLOSER: Readonly<Record<string, string>> = { '(': ')', '{': '}' };

/** The finder as it was: one opener, recursing into each nested one. */
function closingBraceReference(text: string, open: number): number {
  const closer = CLOSER[text[open] ?? ''];
  if (closer === undefined) return -1;
  for (let i = open + 1; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') i++;
    else if (c === closer) return i;
    else if (c === '(' || c === '{') {
      i = closingBraceReference(text, i);
      if (i < 0) return -1;
    }
  }
  return -1;
}

/** A small deterministic generator (mulberry32), so a failure names its seed. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALPHABET = ['$', '(', ')', '{', '}', '\\', 'A', '=', 'x'];

function text(next: () => number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[Math.floor(next() * ALPHABET.length)];
  return out;
}

describe('braceFinder', () => {
  it('finds the closer the one-opener scan finds, at every index of generated texts', () => {
    for (let seed = 1; seed <= 3000; seed++) {
      const next = random(seed);
      const sample = text(next, 1 + Math.floor(next() * 40));
      const find = braceFinder(sample);
      // Asked in a random order, so a remembered answer is checked as well.
      const order = [...sample].map((_, i) => i).sort(() => next() - 0.5);
      for (const open of order) {
        expect(find(open), `seed ${seed}: ${JSON.stringify(sample)} at ${open}`).toBe(
          closingBraceReference(sample, open)
        );
      }
    }
  });

  it.each([
    ['nested of both kinds', '$(a{b(c)d}e)', 1, 11],
    ['a closer of the other kind passed over', '${a)b}', 1, 5],
    ['an escaped closer', '$(a\\)b)', 1, 6],
    ['an escaped backslash before the closer', '$(a\\\\)b)', 1, 5],
    ['an unclosed inner opener', '$(a(b)', 1, -1],
    ['not an opener', '$x', 1, -1],
    ['past the end', '$(', 2, -1],
  ])('%s', (_name, sample, open, closer) => {
    expect(braceFinder(sample)(open)).toBe(closer);
    expect(closingBraceReference(sample, open)).toBe(closer);
  });

  it('reads each character of the text a bounded number of times, for any number of openers', () => {
    // The characters read for N unclosed `$(` and for 4N: linear, where the
    // one-opener scan read N²/2 of them.
    const reads = (n: number) => {
      const sample = '$('.repeat(n) + 'x';
      let count = 0;
      const counted = new Proxy(new String(sample), {
        get(target, key, receiver) {
          if (typeof key === 'string' && /^\d+$/.test(key)) count += 1;
          return Reflect.get(target, key, receiver) as unknown;
        },
      }) as unknown as string;
      const find = braceFinder(counted);
      for (let i = 0; i < sample.length; i++) find(i);
      return count;
    };
    const small = reads(500);
    const large = reads(2000);
    expect(large / small).toBeLessThan(4.5);
    expect(large).toBeLessThan(10 * 4001);
  });

  it('runs deep nesting without a call stack per level', () => {
    const deep = '$('.repeat(50_000) + ')'.repeat(50_000);
    expect(braceFinder(deep)(1)).toBe(deep.length - 1);
    expect(substituteMacros(deep, {})).toBe(deep);
  });
});

describe('the macro scan uses the finder', () => {
  // N unclosed `$(` before a reference that needs 101 replacements: each
  // pass reads the text once, so this stays well under a second; with one
  // scan per opener it took seconds.
  const unclosed = '$('.repeat(2000);
  const cycle = { A: '$(A)' };

  it('expands as before around unclosed openers, escapes and nesting', () => {
    expect(substituteMacros(`${unclosed} $(B)`, { B: 'b' })).toBe(`${unclosed} b`);
    expect(substituteMacros(`${unclosed} $(A)`, cycle)).toBe(`${unclosed} $(A)`);
    expect(substituteMacros('\\$(B) $(P$(I)) ${X={y}}', { B: 'b', I: '1', P1: 'p' })).toBe(
      '$(B) p {y}'
    );
    expect(substituteOnce(`${unclosed} $(B)`, { B: 'b' })).toBe(`${unclosed} b`);
    expect(hasMacro(`${unclosed}`)).toBe(false);
    expect(hasMacro(`${unclosed} $(B)`)).toBe(true);
  });
});
