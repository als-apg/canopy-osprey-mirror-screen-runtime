import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RECORD_KIND, recordsOf } from './recordKinds.mjs';

const HERE = import.meta.dirname;
/** Source with comments blanked, so prose about record names does not count. */
const code = (file: string) =>
  readFileSync(join(HERE, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

const READERS = ['viewsJoin.mjs', 'nodeCoverage.mjs', 'summary.mjs', 'run.mjs'];
/** The pieces record names are made of; a reader that tests one reads meaning into a name. */
const NAME_PARTS =
  /writers-|waterfalls?-|-pictured|-writable-|-data-|-disconnected-|-denied-|-state-|-light\b|-dark\b/;

describe('records are told apart by their kind, never by their file name', () => {
  it.each(READERS)('%s tests no record name', (file) => {
    const src = code(file);
    const hits = src.split('\n').filter((line) => NAME_PARTS.test(line));
    expect(hits).toEqual([]);
  });

  it.each(['viewsJoin.mjs', 'nodeCoverage.mjs'])(
    '%s reaches records only through recordsOf',
    (file) => {
      const src = code(file);
      expect(src).toMatch(/recordsOf\(records, RECORD_KIND\./);
      expect(src).not.toMatch(/Object\.(entries|values|keys)\(records\)/);
    }
  );

  it('summary.mjs reads views records only through recordsOf', () => {
    const src = code('summary.mjs');
    expect(src).not.toMatch(/Object\.(entries|values)\(records\)/);
  });

  it('check.rc.ts writes every record with its kind', () => {
    const src = code('check.rc.ts');
    const writes = src.match(/writeJson\([^,]+,\s*[^,]+,/g) ?? [];
    expect(writes.length).toBe(3);
    for (const w of writes) expect(w).toMatch(/RECORD_KIND\./);
    expect(src).toMatch(/JSON\.stringify\(\{ kind, \.\.\.data \}/);
  });

  it('recordsOf picks one kind and throws on a record of no known kind', () => {
    const records = {
      a: { kind: RECORD_KIND.views },
      b: { kind: RECORD_KIND.reach },
    };
    expect(recordsOf(records, RECORD_KIND.views).map(([n]) => n)).toEqual(['a']);
    expect(() => recordsOf({ ...records, c: { kind: 'views-ish' } }, RECORD_KIND.views)).toThrow(
      /record c/
    );
    expect(() => recordsOf({ d: {} }, RECORD_KIND.views)).toThrow(/record d/);
  });
});
