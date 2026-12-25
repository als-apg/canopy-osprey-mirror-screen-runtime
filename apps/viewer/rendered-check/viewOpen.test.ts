import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The views pass pictures a view and the writers pass as pictured presses in it: both
// must open it the same way (seed, fit, scroll end), or a press answers for a view the
// picture does not show. check.rc.ts opens a view in one function, openView; this reads
// the source and fails where a view is opened any other way.
const SOURCE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'check.rc.ts'), 'utf8');

/** The source with its comments blanked, so a helper named in prose is not a call. */
const code = SOURCE.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(
  /\/\/[^\n]*/g,
  (c) => ' '.repeat(c.length)
);

/** Where a top-level function starts and ends (its closing brace at column 0). */
function bodyOf(name: string): [number, number] {
  const start = code.indexOf(`\nasync function ${name}(`);
  if (start < 0) return [-1, -1];
  const end = code.indexOf('\n}\n', start);
  return [start, end < 0 ? code.length : end + 2];
}

/** Each place `call` is made, outside the definition of `call` itself. */
const callsOf = (call: string): number[] => {
  const out: number[] = [];
  for (let i = code.indexOf(`${call}(`); i >= 0; i = code.indexOf(`${call}(`, i + 1)) {
    const before = code.slice(Math.max(0, i - 15), i);
    if (/function\s+$/.test(before) || /[\w.]$/.test(before)) continue;
    out.push(i);
  }
  return out;
};

const blockOf = (title: string): [number, number] => {
  const start = code.indexOf(`test.describe('${title}'`);
  const next = code.indexOf('test.describe(', start + 1);
  return [start, next < 0 ? code.length : next];
};

describe('opening a view: one function, both passes', () => {
  const [from, to] = bodyOf('openView');
  const inside = (i: number) => i >= from && i < to;

  it('check.rc.ts has openView', () => {
    expect(from).toBeGreaterThanOrEqual(0);
  });

  it.each(['seedView', 'scrollToEnd', 'openPathSettled', 'viewReached'])(
    '%s is called only inside openView',
    (helper) => {
      const outside = callsOf(helper).filter((i) => !inside(i));
      expect(outside.map((i) => code.slice(0, i).split('\n').length)).toEqual([]);
    }
  );

  it('a fit that opens the screen again is made only in openView, and for the canvas', () => {
    const reopening = callsOf('fitWhole').filter((i) => {
      const args = code.slice(i, code.indexOf('\n', i));
      return !/^fitWhole\(page\)/.test(args) && !inside(i);
    });
    // The canvas is no view: it is fitted by reloading the bare screen.
    const lines = reopening.map((i) => code.slice(i, code.indexOf('\n', i)).trim());
    expect(lines).toEqual(['fitWhole(page, () => loadView(page, screen, theme, feed));']);
  });

  it.each(['views', 'writers'])('the %s pass opens its views with openView', (title) => {
    const [start, end] = blockOf(title);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(callsOf('openView').filter((i) => i > start && i < end).length).toBeGreaterThan(0);
  });
});
