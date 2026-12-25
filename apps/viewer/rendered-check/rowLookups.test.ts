import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// A writer row's stated press values and the outline that holds it have one
// source: the inventory, which reads them from the row's own node in its own
// screen instance (host rows: instance ''). check.rc.ts reads them off the row
// and never looks a writer up by bare node id in a screen document, where an
// embedded screen's node would find the host's node of the same id.
const SOURCE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'check.rc.ts'), 'utf8');

/** The source with its comments blanked, so a name in prose is not a call. */
const code = SOURCE.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(
  /\/\/[^\n]*/g,
  (c) => ' '.repeat(c.length)
);

const count = (re: RegExp): number => (code.match(re) ?? []).length;

describe('writer lookups in check.rc.ts', () => {
  it('has no screen lookup of the values a writer states', () => {
    expect(count(/\bstatedWrites\b/g)).toBe(0);
  });

  it('reads stated values and ancestry off the row', () => {
    expect(count(/\browStated\(w\)/g)).toBe(1);
    expect(count(/\browAncestry\(w\)/g)).toBe(1);
  });

  it('looks a node up by bare id only in outlineOnPath, for view path steps the inventory takes from the screen itself', () => {
    const calls = [...code.matchAll(/\boutlineHolding\(/g)].map((m) => m.index!);
    const start = code.indexOf('\nasync function outlineOnPath(');
    const end = code.indexOf('\n}\n', start);
    expect(calls.length).toBe(1);
    expect(calls.every((i) => i > start && i < end)).toBe(true);
    expect(code.slice(start, end)).toContain("hostOnly('outlineHolding', instance, id)");
  });
});
