import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { summarize } from './summary.mjs';

const BOX = { x: 0, y: 0, width: 10, height: 10 };
/** A views record of one screen in one mode, its one view drawing `ids`. */
const views = (screen: string, mode: string, ids: string[]) => ({
  kind: 'views',
  screen,
  mode,
  theme: 'light',
  state: null,
  views: [
    {
      view: 'all',
      shot: `${screen}-${mode}.png`,
      nodes: ids.map((id) => ({ id, instance: '', box: BOX })),
    },
  ],
});
const INVENTORY = {
  screens: [
    { id: 's', label: 'S', ui: null, query: '' },
    { id: 't', label: 'T', ui: null, query: '' },
  ],
  nodes: [
    { screen: 's', instance: '', node: 'w-1', type: 'pv-label', parent: null },
    { screen: 't', instance: '', node: 'w-1', type: 'pv-label', parent: null },
  ],
  writers: [],
  unmounted: [
    { screen: 's', instance: '', node: 'w-9' },
    { screen: 't', instance: '', node: 'w-8' },
  ],
  converter: {},
  readOnlyCaqtdmWriters: [],
};

let out = '';
let lines: string[] = [];
/** A run's folder holding these records, as run.mjs leaves it after Playwright. */
const folder = (records: Record<string, object>) => {
  out = mkdtempSync(join(tmpdir(), 'rc-summary-'));
  mkdirSync(join(out, 'results'));
  for (const [name, r] of Object.entries(records))
    writeFileSync(join(out, 'results', `${name}.json`), JSON.stringify(r));
  return out;
};
const ALL = {
  's-data-light': views('s', 'data', ['w-1']),
  's-disconnected-light': views('s', 'disconnected', ['w-1']),
  't-data-light': views('t', 'data', ['w-1']),
  't-disconnected-light': views('t', 'disconnected', ['w-1']),
};
const resultsOf = () => JSON.parse(readFileSync(join(out, 'results.json'), 'utf8'));

beforeEach(() => {
  lines = [];
  const keep = (...a: unknown[]) => void lines.push(a.join(' '));
  vi.spyOn(console, 'log').mockImplementation(keep);
  vi.spyOn(console, 'error').mockImplementation(keep);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(out, { recursive: true, force: true });
});

describe('the summary step, from a run folder to results.json and the exit code', () => {
  it('every screen: writes results.json, prints the census line and the unmounted line, exits 0', () => {
    const code = summarize(folder(ALL), { inventory: INVENTORY, status: 0 });
    expect(code).toBe(0);
    const r = resultsOf();
    expect(r.nodeCoverage.data).toEqual({ nodes: 2, judged: 2, drawn: 2 });
    expect(r.nodeCoverage.disconnected).toEqual({ nodes: 2, judged: 2, drawn: 2 });
    expect(r.nodeCoverage.short).toEqual([]);
    expect(r.nodeCoverage.unmounted.map((u: { screen: string }) => u.screen)).toEqual(['s', 't']);
    expect(Object.keys(r.records)).toHaveLength(4);
    expect(lines).toContain(
      'node coverage: census 2 nodes; data judged 2, drawn 2; disconnected judged 2, drawn 2; 0 listed, 0 fails'
    );
    expect(lines).toContain(
      'node coverage: 2 nodes never mounted (visible false in the IR), outside the census: s 1, t 1'
    );
  });

  it('--screens: the census and the unmounted line hold only the screens given', () => {
    const { 's-data-light': d, 's-disconnected-light': l } = ALL;
    const code = summarize(folder({ 's-data-light': d, 's-disconnected-light': l }), {
      inventory: INVENTORY,
      status: 0,
      screens: 's',
    });
    expect(code).toBe(0);
    const r = resultsOf();
    expect(r.nodeCoverage.data).toEqual({ nodes: 1, judged: 1, drawn: 1 });
    expect(r.nodeCoverage.unmounted).toEqual([{ screen: 's', instance: '', node: 'w-9' }]);
    expect(lines).toContain(
      'node coverage: 1 nodes never mounted (visible false in the IR), outside the census: s 1'
    );
  });

  it('a screen without its disconnected record fails the run; Playwright failing wins', () => {
    const rest: Record<string, object> = { ...ALL };
    delete rest['t-disconnected-light'];
    expect(summarize(folder(rest), { inventory: INVENTORY, status: 0 })).toBe(1);
    expect(lines).toContain(
      'node coverage (disconnected): t: no disconnected record of this screen'
    );
    expect(lines).toContain(
      'node coverage (disconnected): the totals disagree: judged 1 of the census 2 nodes'
    );
    rmSync(out, { recursive: true, force: true });
    expect(summarize(folder(ALL), { inventory: INVENTORY, status: 3 })).toBe(3);
  });
});
