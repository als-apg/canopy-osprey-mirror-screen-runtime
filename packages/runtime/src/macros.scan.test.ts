// The brace finder of the macro scan: the same closers as Phoebus
// `findClosingBrace` read one opener at a time, found in time linear in the
// text for every opener of it together.

import { describe, expect, it } from 'vitest';
import {
  braceFinder,
  hasMacro,
  substituteMacros,
  substituteMarked,
  substituteOnce,
  VALUE_END,
  VALUE_START,
} from './macros.js';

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

const ALPHABET = ['$', '(', ')', '{', '}', '\\', 'A', '=', 'x', ' ', VALUE_START, VALUE_END];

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
    const defaults = '${x='.repeat(50_000) + 'y' + '}'.repeat(50_000);
    expect(substituteOnce(defaults, {})).toBe('y');
  });
});

describe('the macro scan uses the finder', () => {
  // N unclosed `$(` before a reference that needs 101 replacements: each
  // pass reads the text once, so this stays well under a second; with one
  // scan per opener it took seconds.
  const unclosed = '$('.repeat(2000);
  const cycle = { A: '$(A)' };

  it('expands the closed references around unclosed openers, escapes and nesting', () => {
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

// The substitution as it was: the body of every reference that closes sliced
// out, and a default expanded by a call of its own.
type Lookup = (name: string) => string | undefined;
const NAME_RE = /^\w+$/;
const MARKS = /[\uE000\uE001]/g;

function onceReference(template: string, lookup: Lookup, markedNames = false): string {
  if (!template.includes('$')) return template;
  let out = '';
  let from = 0;
  let i = template.indexOf('$');
  while (i >= 0 && i + 1 < template.length) {
    const end = closingBraceReference(template, i + 1);
    if (end < 0) {
      i = template.indexOf('$', i + 1);
      continue;
    }
    const body = template.slice(i + 2, end);
    const eq = body.indexOf('=');
    const written = eq > 0 ? body.slice(0, eq) : body;
    const name = markedNames ? written.replace(MARKS, '') : written;
    if (!NAME_RE.test(name)) {
      i = template.indexOf('$', i + 2);
      continue;
    }
    const value = lookup(name);
    if (value !== undefined || eq > 0) {
      out +=
        template.slice(from, i) + (value ?? onceReference(body.slice(eq + 1), lookup, markedNames));
      from = end + 1;
    }
    i = template.indexOf('$', end + 1);
  }
  return from === 0 ? template : out + template.slice(from);
}

function expandReference(template: string, lookup: Lookup): string {
  if (!template.includes('$')) return template;
  let text = template;
  let replaced = 0;
  let i = text.indexOf('$');
  while (i >= 0 && i + 1 < text.length) {
    if (i > 0 && text[i - 1] === '\\') {
      i = text.indexOf('$', i + 1);
      continue;
    }
    const end = closingBraceReference(text, i + 1);
    if (end < 0) {
      i = text.indexOf('$', i + 1);
      continue;
    }
    const body = text.slice(i + 2, end);
    const eq = body.indexOf('=');
    const name = eq > 0 ? body.slice(0, eq) : body;
    const value = NAME_RE.test(name) ? lookup(name) : undefined;
    if (value === undefined && !(eq > 0 && NAME_RE.test(name))) {
      i = text.indexOf('$', i + 2);
      continue;
    }
    replaced += 1;
    if (replaced > 100) return template.replaceAll('\\$', '$');
    text = text.slice(0, i) + (value ?? body.slice(eq + 1)) + text.slice(end + 1);
    if (text.length - template.length > 4096) return template.replaceAll('\\$', '$');
    i = text.indexOf('$');
  }
  return text.replaceAll('\\$', '$');
}

const lookupOf =
  (macros: Record<string, string>): Lookup =>
  (name) =>
    Object.hasOwn(macros, name) ? macros[name] : undefined;
const markedLookup =
  (macros: Record<string, string>): Lookup =>
  (name) =>
    Object.hasOwn(macros, name) ? `${VALUE_START}${macros[name]}${VALUE_END}` : undefined;

describe('the macro scan gives what it gave', () => {
  it('for generated texts and values, in every pass', () => {
    for (let seed = 1; seed <= 3000; seed++) {
      const next = random(seed);
      const sample = text(next, 1 + Math.floor(next() * 40));
      const macros: Record<string, string> = {};
      for (const name of ['A', 'x', 'Ax']) {
        if (next() < 0.6) macros[name] = text(next, Math.floor(next() * 8));
      }
      const what = `seed ${seed}: ${JSON.stringify(sample)} with ${JSON.stringify(macros)}`;
      expect(substituteMacros(sample, macros), what).toBe(
        expandReference(sample, lookupOf(macros))
      );
      expect(substituteOnce(sample, macros), what).toBe(onceReference(sample, lookupOf(macros)));
      expect(hasMacro(sample), what).toBe(onceReference(sample, () => '') !== sample);
      expect(substituteMarked(sample, macros), what).toBe(
        onceReference(sample, markedLookup(macros), true)
      );
      // The marked pass run on its own result, where names hold marks.
      const marked = substituteMarked(sample, macros);
      expect(substituteMarked(marked, macros), what).toBe(
        onceReference(marked, markedLookup(macros), true)
      );
    }
  });
});

type Replacer = (this: string, search: RegExp | string, by: string) => string;

describe('a pass reads the text a bounded number of times', () => {
  // Characters the string and pattern methods the scan uses go through:
  // what `slice` returns, what `indexOf` passes over, what a pattern reads.
  function reads(run: () => void): number {
    let count = 0;
    const proto = String.prototype;
    const { slice, indexOf, includes, replace, replaceAll } = proto;
    const { exec, test } = RegExp.prototype;
    const patched = {
      slice(this: string, ...args: [number?, number?]) {
        const out = slice.apply(this, args);
        count += out.length;
        return out;
      },
      indexOf(this: string, search: string, from = 0) {
        const at = indexOf.call(this, search, from);
        count += (at < 0 ? this.length : at) - Math.max(0, from) + 1;
        return at;
      },
      includes(this: string, ...args: [string, number?]) {
        count += this.length;
        return includes.apply(this, args);
      },
      replace(this: string, search: RegExp | string, by: string) {
        count += this.length;
        return (replace as Replacer).call(this, search, by);
      },
      replaceAll(this: string, search: RegExp | string, by: string) {
        count += this.length;
        return (replaceAll as Replacer).call(this, search, by);
      },
    };
    const reading = (input: string, re: RegExp, before: number, matched: RegExpExecArray | null) =>
      re.sticky
        ? (matched?.[0].length ?? 0) + 1
        : re.global
          ? Math.max(1, re.lastIndex - before)
          : input.length;
    Object.assign(proto, patched);
    RegExp.prototype.exec = function (this: RegExp, input: string) {
      const before = this.lastIndex;
      const matched = exec.call(this, input);
      count += reading(String(input), this, before, matched);
      return matched;
    };
    RegExp.prototype.test = function (this: RegExp, input: string) {
      const before = this.lastIndex;
      const matched = exec.call(this, input);
      count += reading(String(input), this, before, matched);
      return matched !== null;
    };
    try {
      run();
    } finally {
      Object.assign(proto, { slice, indexOf, includes, replace, replaceAll });
      RegExp.prototype.exec = exec;
      RegExp.prototype.test = test;
    }
    return count;
  }

  const shapes: [string, (n: number) => string][] = [
    ['unclosed openers', (n) => '$('.repeat(n) + ' $(A)'],
    ['closed nesting', (n) => '$('.repeat(n) + ')'.repeat(n) + ' $(A)'],
    ['closed nesting of names', (n) => '$(a'.repeat(n) + ')'.repeat(n) + ' $(A)'],
    ['nested defaults', (n) => '${x='.repeat(n) + 'y' + '}'.repeat(n) + ' $(A)'],
  ];
  const passes: [string, (sample: string) => unknown][] = [
    ['substituteMacros on a cycle', (sample) => substituteMacros(sample, { A: '$(A)' })],
    ['substituteOnce', (sample) => substituteOnce(sample, { A: 'a' })],
    ['hasMacro', (sample) => hasMacro(sample)],
    ['the marked pass', (sample) => substituteMarked(substituteMarked(sample, { A: 'a' }), {})],
  ];

  for (const [shape, make] of shapes) {
    it.each(passes)(`%s, ${shape}`, (_pass, run) => {
      const small = reads(() => run(make(500)));
      const large = reads(() => run(make(2000)));
      expect(large / small).toBeLessThan(4.5);
    });
  }
});
