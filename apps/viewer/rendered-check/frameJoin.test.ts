// The join of the exception list to the read-only frame (frameJoin.ts): a
// writer on the exception list that is drawn, does nothing at all on its
// gesture and carries no frame fails, unless a recorded fact keeps it unframed.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  auditAllowed,
  auditDenied,
  exceptionsOf,
  joinFrames,
  loadExceptions,
} from './frameJoin.js';
import type { WriterRow } from './frameJoin.js';

const row = (over: Partial<WriterRow>): WriterRow => ({
  node: 'w-1',
  write: 'put',
  wrote: false,
  puts: 0,
  putsAny: 0,
  valueChanged: false,
  screenChanged: false,
  pageChanged: false,
  screenReloaded: false,
  urlChanged: false,
  cue: { readOnlyFrame: false, lostCue: false, marks: [] },
  after: { marks: [] },
  ...over,
});
const listed = (node = 'w-1', reason = 'as caQtDM') => new Map([[node, reason]]);

describe('exceptionsOf', () => {
  it('reads each exception line of the spec by screen and node, with its reason', () => {
    const spec = [
      '- **exception (as caQtDM): tests w-487** (pv-radio-group, gesture: picked item 1 of 1). text',
      '- **exception (ND-36/ND-37): tests w-872** (pv-spinbox, gesture: x). text',
      '- **exception (ND-60): pages-guarded-sender w-004** (pv-button, gesture: y). text',
      '- **tests** (262): w-041 pv-text-input: no write, false 0 **exception ND-36/ND-37**',
    ].join('\n');
    const all = exceptionsOf(spec);
    expect([...all.get('tests')!]).toEqual([
      ['w-487', 'as caQtDM'],
      ['w-872', 'ND-36/ND-37'],
    ]);
    expect(all.get('pages-guarded-sender')?.get('w-004')).toBe('ND-60');
  });
});

describe('joinFrames', () => {
  it('a listed writer drawn, doing nothing, unframed fails', () => {
    expect(joinFrames([row({})], listed()).fails).toEqual(['w-1']);
  });

  it('the same writer framed passes', () => {
    const r = row({ cue: { readOnlyFrame: true, lostCue: false, marks: [] } });
    expect(joinFrames([r], listed()).fails).toEqual([]);
  });

  it('a writer not on the exception list is not joined', () => {
    expect(joinFrames([row({})], new Map()).fails).toEqual([]);
  });

  it('a gesture that changes something, a local mark included, is not "does nothing"', () => {
    for (const change of [
      { valueChanged: true },
      { screenChanged: true },
      { pageChanged: true },
      { screenReloaded: true },
      { urlChanged: '/x' },
      { putsAny: 1 },
      { wrote: true },
      { after: { marks: ['checkbox:true'] } },
    ] as Partial<WriterRow>[]) {
      expect(joinFrames([row(change)], listed()).fails).toEqual([]);
    }
  });

  it('a writer not drawn (not visible, an outline, an error, skipped) is left to its own line', () => {
    for (const gone of [
      { result: 'not visible' },
      { outline: { id: 'w-9' } },
      { error: 'Error: timeout' },
      { skipped: 'no channel: no served writable' },
    ] as Partial<WriterRow>[]) {
      expect(joinFrames([row(gone)], listed()).fails).toEqual([]);
    }
  });

  it('kept unframed from recorded facts only: lost cue, page sender, covered (a loc:// channel is none)', () => {
    const { fails, exempt } = joinFrames(
      [
        row({ node: 'w-2', cue: { readOnlyFrame: false, lostCue: true, marks: [] } }),
        row({ node: 'w-3', write: 'page-change' }),
        row({ node: 'w-4', cue: { readOnlyFrame: false, lostCue: false, marks: [], hit: false } }),
        row({ node: 'w-5', write: 'local', writeChannels: ['loc://one'] }),
      ],
      new Map([
        ['w-2', 'as caQtDM'],
        ['w-3', 'as caQtDM'],
        ['w-4', 'as caQtDM'],
        ['w-5', 'as caQtDM'],
      ])
    );
    expect(fails).toEqual(['w-5']);
    expect(exempt).toEqual([
      { node: 'w-2', why: 'lost: the lost cue alone (ND-105)' },
      { node: 'w-3', why: 'page sender: its press switches its page' },
      { node: 'w-4', why: 'covered: another node lies where its gesture presses' },
    ]);
  });

  it('an exception reason alone keeps nothing unframed: ND-69 or unseen, drawn and reachable, fails', () => {
    const r = joinFrames(
      [
        row({ node: 'w-4', cue: { readOnlyFrame: false, lostCue: false, marks: [], hit: true } }),
        row({ node: 'w-5', write: 'local', writeChannels: ['loc://one', 'TEST:PV'] }),
      ],
      new Map([
        ['w-4', 'ND-69'],
        ['w-5', 'unseen'],
      ])
    );
    expect(r.fails).toEqual(['w-4', 'w-5']);
  });

  it('a local writer acts only on a recorded local write: the value changed, or set to the value it had', () => {
    const local = (over: Partial<WriterRow>) =>
      row({ write: 'local', writeChannels: ['loc://FIGX'], ...over });
    const r = joinFrames(
      [
        // The screen changed (a pointer readout), the local value did not: no write.
        local({
          node: 'w-1',
          screenChanged: true,
          valueChanged: true,
          local: [{ channel: 'loc://FIGX', before: '0', after: '0' }],
        }),
        local({ node: 'w-2', local: [{ channel: 'loc://FIGX', before: '0', after: '12' }] }),
        // Set to the value it had: the written value and the prior one are both recorded.
        local({
          node: 'w-3',
          local: [{ channel: 'loc://FIGX', before: '0', after: '0' }],
          localSame: { written: '0', prior: '0' },
        }),
        // Nothing recorded of the local channel: no write.
        local({ node: 'w-4', type: 'live-image' }),
      ],
      new Map([
        ['w-1', 'as caQtDM'],
        ['w-2', 'as caQtDM'],
        ['w-3', 'unseen'],
        ['w-4', 'as caQtDM'],
      ])
    );
    expect(r.fails).toEqual(['w-1', 'w-4']);
    expect(r.exempt).toEqual([]);
  });

  it('a covered writer is judged by its press in its alternative state, where one was found', () => {
    const covered = { readOnlyFrame: false, lostCue: false, marks: [], hit: false };
    const r = joinFrames(
      [
        // Reached with the covering node's visible rule false, and wrote: it acts.
        row({ node: 'w-1', cue: covered, coveredRetry: { hidden: 'w-9', hit: true, wrote: true } }),
        // Reached, wrote nothing, unframed: fails.
        row({
          node: 'w-2',
          cue: covered,
          coveredRetry: { hidden: 'w-9', hit: true, wrote: false, readOnlyFrame: false },
        }),
        // No rule hides what covers it: covered in every state.
        row({ node: 'w-3', cue: covered, coveredRetry: { hidden: null } }),
        // Still covered in the alternative state.
        row({ node: 'w-4', cue: covered, coveredRetry: { hidden: 'w-9', hit: false } }),
        // Reached, wrote nothing, framed: passes.
        row({
          node: 'w-5',
          cue: covered,
          coveredRetry: { hidden: 'w-9', hit: true, wrote: false, readOnlyFrame: true },
        }),
      ],
      new Map(['w-1', 'w-2', 'w-3', 'w-4', 'w-5'].map((n) => [n, 'ND-69']))
    );
    expect(r.fails).toEqual(['w-2']);
    expect(r.exempt.map((e) => e.node)).toEqual(['w-3', 'w-4']);
  });

  it('a row with no recorded frame field counts as unframed', () => {
    expect(joinFrames([row({ cue: {} })], listed()).fails).toEqual(['w-1']);
  });

  it('a camera image that is a readout in the IR is kept unframed on that fact', () => {
    const r = joinFrames([row({ type: 'live-image', irReadout: true })], listed());
    expect(r.fails).toEqual([]);
    expect(r.exempt).toEqual([
      {
        node: 'w-1',
        why: "a readout in the IR: the source's write channels are not carried",
      },
    ]);
  });
});

// Every writer row is checked, listed or not: one that does nothing needs an
// exception line, one that writes must not have one, a listed one that does
// nothing carries the cue or a recorded fact (joinFrames), an error fails any
// row, and the denied pass writes nothing at all.
describe('auditAllowed', () => {
  const problems = (rows: WriterRow[], lines: [string, string][] = []) =>
    auditAllowed(rows, new Map(lines)).map((p) => `${p.node}: ${p.problem}`);

  it('a writer that writes and is not listed passes', () => {
    expect(problems([row({ wrote: true, puts: 1, putsAny: 1 })])).toEqual([]);
  });
  it('a writer that does nothing and is not listed fails, framed or not', () => {
    expect(problems([row({ node: 'w-2', cue: { readOnlyFrame: true } })])).toEqual([
      'w-2: did nothing, and has no exception line',
    ]);
  });
  it('a writer that writes and is listed fails', () => {
    expect(
      problems([row({ node: 'w-3', wrote: true, puts: 1, putsAny: 1 })], [['w-3', 'ND-69']])
    ).toEqual(['w-3: wrote, but has an exception line']);
  });
  it('a listed writer that does nothing: framed passes, unframed without a fact fails', () => {
    expect(problems([row({ node: 'w-5', cue: { readOnlyFrame: true } })], [['w-5', 'x']])).toEqual(
      []
    );
    expect(problems([row({ node: 'w-4' })], [['w-4', 'x']])).toEqual([
      'w-4: did nothing and is unframed, with no recorded fact to keep it so',
    ]);
  });
  it('a writer that steps only its own mark writes nothing: it needs a line, and stays unframed', () => {
    const toggle = row({
      node: 'w-11',
      write: 'no-channel',
      cue: { readOnlyFrame: false, marks: ['checkbox:false:'] },
      after: { marks: ['checkbox:true:'] },
    });
    expect(problems([toggle])).toEqual(['w-11: did nothing, and has no exception line']);
    expect(problems([toggle], [['w-11', 'as caQtDM']])).toEqual([]);
  });
  it('an error fails a row; a writer not visible needs a line', () => {
    expect(problems([row({ node: 'w-6', error: 'TimeoutError: x', cue: null })])).toEqual([
      'w-6: error: TimeoutError: x',
    ]);
    expect(problems([row({ node: 'w-8', result: 'not visible', cue: null })])).toEqual([
      'w-8: did nothing, and has no exception line',
    ]);
    expect(
      problems([row({ node: 'w-8', result: 'not visible', cue: null })], [['w-8', 'x']])
    ).toEqual([]);
  });
  it('a covered writer is judged by its second press', () => {
    const cue = { readOnlyFrame: false, hit: false };
    expect(
      problems([
        row({ node: 'w-10', cue, coveredRetry: { hidden: 'w-9', hit: true, wrote: true } }),
      ])
    ).toEqual([]);
    expect(
      problems(
        [row({ node: 'w-10', cue, coveredRetry: { hidden: 'w-9', hit: true, wrote: true } })],
        [['w-10', 'ND-69']]
      )
    ).toEqual(['w-10: wrote, but has an exception line']);
  });
  it('a writer with no channel writes nothing whatever its look shows: it needs a line', () => {
    const typed = row({
      node: 'w-12',
      write: 'no-channel',
      wrote: true,
      screenChanged: true,
      valueChanged: true,
    });
    expect(problems([typed])).toEqual(['w-12: did nothing, and has no exception line']);
    // Listed, it stays unframed only where its hover says it writes nothing.
    expect(problems([typed], [['w-12', 'as caQtDM']])).toEqual([
      'w-12: did nothing and is unframed, with no recorded fact to keep it so',
    ]);
    const told = { ...typed, cue: { ...typed.cue, hover: 'Writes nothing: no channel' } };
    expect(problems([told], [['w-12', 'as caQtDM']])).toEqual([]);
    // The record keeps the fact, read from the hover (keptUnframed).
    expect(joinFrames([told], listed('w-12'))).toEqual({
      fails: [],
      exempt: [
        {
          node: 'w-12',
          why: 'no channel; the gesture changes only its own display; hover says it writes nothing',
        },
      ],
    });
    expect(joinFrames([typed], listed('w-12')).fails).toEqual(['w-12']);
    // A command with no channel (Reload) acts by its reload, not by a write.
    const reload = row({ node: 'w-13', write: 'no-channel', wrote: true, screenReloaded: true });
    expect(problems([reload])).toEqual([]);
  });
  it('a local writer acts on its recorded write', () => {
    expect(
      problems([
        row({
          write: 'local',
          writeChannels: ['loc://a'],
          local: [{ channel: 'loc://a', before: '0', after: '1' }],
        }),
      ])
    ).toEqual([]);
  });
});

describe('loadExceptions', () => {
  const LINE = '- **exception (as caQtDM): tests w-487** (pv-radio-group, gesture: x). text';
  const files: Record<string, string> = { '/a.md': LINE, '/empty.md': '# no lines\n' };
  const read = (p: string): string => {
    if (!(p in files)) throw new Error(`ENOENT: ${p}`);
    return files[p]!;
  };

  it('reads the lines of the list at the path', () => {
    expect(loadExceptions('/a.md', read).get('tests')?.get('w-487')).toBe('as caQtDM');
  });
  it('fails with no path: the audit never runs without its list', () => {
    expect(() => loadExceptions(undefined, read)).toThrow(/no exceptions list.*RC_EXCEPTIONS/);
    expect(() => loadExceptions('', read)).toThrow(/no exceptions list.*RC_EXCEPTIONS/);
  });
  it('fails naming the path when the list is missing, unreadable or has no line', () => {
    expect(() => loadExceptions('/gone.md', read)).toThrow(/\/gone\.md/);
    expect(() => loadExceptions('/empty.md', read)).toThrow(/\/empty\.md.*no exception line/);
  });
});

describe('exceptions.md, the default list', () => {
  const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
  const text = readFileSync(at('./exceptions.md'), 'utf8');
  const all = exceptionsOf(text);

  it('has every line of its list read, each writer once', () => {
    const lines = text.split('\n').filter((l) => l.startsWith('- '));
    const read = [...all.values()].reduce((n, screen) => n + screen.size, 0);
    expect(read).toBe(lines.length);
    expect(read).toBeGreaterThan(0);
  });

  it('names nodes of the fixture screens, each of the widget its line says', () => {
    const wrong: string[] = [];
    for (const [, screen, node, widget] of text.matchAll(
      /^- \*\*exception \([^)]*\): (\S+) (w-\d+)\*\* \(([a-z-]+), gesture: /gm
    )) {
      const json = JSON.parse(
        readFileSync(at(`../e2e/fixtures/drafts/caqtdm-pages/${screen}.screen.json`), 'utf8')
      ) as unknown;
      const typeOf = (v: unknown): string | undefined => {
        if (typeof v !== 'object' || v === null) return undefined;
        const n = v as { id?: unknown; type?: unknown };
        if (n.id === node && typeof n.type === 'string') return n.type;
        for (const child of Object.values(v)) {
          const type = typeOf(child);
          if (type) return type;
        }
        return undefined;
      };
      if (typeOf(json) !== widget) wrong.push(`${screen} ${node}: ${typeOf(json)}, not ${widget}`);
    }
    expect(wrong).toEqual([]);
  });

  it('gives as reason a named difference of the docs page, or as caQtDM', () => {
    const page = readFileSync(at('../../../docs/named-differences.md'), 'utf8');
    const reasons = new Set([...all.values()].flatMap((screen) => [...screen.values()]));
    for (const reason of reasons) {
      if (reason === 'as caQtDM') continue;
      for (const id of reason.split('/')) expect(page).toMatch(new RegExp(`\\b${id}\\b`));
    }
  });
});

describe('auditDenied', () => {
  it('any PUT in the denied pass fails; an error fails; a row it did not press is left', () => {
    const p = auditDenied([
      row({ node: 'w-7', putsAny: 1 }),
      row({ node: 'w-6', error: 'TimeoutError: x', cue: null }),
      row({ node: 'w-1', did: 'not operable: disabled; clicked it' }),
      row({ node: 'w-2', skipped: 'local channel: no served writable', cue: null }),
      row({ node: 'w-3', wrote: true, pageChanged: true }),
    ]).map((x) => `${x.node}: ${x.problem}`);
    expect(p).toEqual([
      'w-7: 1 PUT while its channel denies writes',
      'w-6: error: TimeoutError: x',
    ]);
  });
});

describe('writers inside an embedded screen instance', () => {
  const inst = (over: Partial<WriterRow>) => row({ instance: '/1:w-101', node: 'w-012', ...over });

  it('reads an exception line that names the instance, keyed by instance and node', () => {
    const all = exceptionsOf(
      [
        '- **exception (why): tests /0:w-100 w-012** (pv-enum-combobox). text',
        '- **exception (other): tests w-012** (pv-button). text',
      ].join('\n')
    );
    expect([...all.get('tests')!]).toEqual([
      ['/0:w-100 w-012', 'why'],
      ['w-012', 'other'],
    ]);
  });

  it('a host line does not cover the instance row of the same node id, nor the reverse', () => {
    expect(auditAllowed([inst({})], listed('w-012'))).toEqual([
      { instance: '/1:w-101', node: 'w-012', problem: 'did nothing, and has no exception line' },
    ]);
    const framed = { cue: { readOnlyFrame: true, lostCue: false, marks: [] } };
    expect(auditAllowed([inst(framed)], listed('/1:w-101 w-012'))).toEqual([]);
    expect(auditAllowed([row({ node: 'w-012' })], listed('/1:w-101 w-012'))).toEqual([
      { node: 'w-012', problem: 'did nothing, and has no exception line' },
    ]);
    expect(joinFrames([inst({})], listed('/1:w-101 w-012')).fails).toEqual(['/1:w-101 w-012']);
  });

  it('a writer whose channels never connect (an unexpanded macro) shows the lost cue and writes nothing', () => {
    const lost = { readOnlyFrame: false, lostCue: true, marks: [] };
    const never = { writeChannels: ['${QUAD}:COM:2'] };
    expect(auditAllowed([inst({ ...never, cue: lost })], new Map())).toEqual([]);
    expect(auditAllowed([inst({ ...never })], new Map())).toEqual([
      {
        instance: '/1:w-101',
        node: 'w-012',
        problem: 'its channel never connects, and it does not show the lost cue',
      },
    ]);
    expect(auditAllowed([inst({ ...never, cue: lost, wrote: true, puts: 1 })], new Map())).toEqual([
      { instance: '/1:w-101', node: 'w-012', problem: 'wrote to a channel that never connects' },
    ]);
    // A plain channel beside it: the rule does not apply.
    expect(
      auditAllowed([inst({ writeChannels: ['${QUAD}:COM:2', 'Q1:COM'], cue: lost })], new Map())
    ).toHaveLength(1);
  });

  it('the denied pass names the instance of a row that PUT', () => {
    expect(auditDenied([inst({ puts: 1 })])).toEqual([
      { instance: '/1:w-101', node: 'w-012', problem: '1 PUT while its channel denies writes' },
    ]);
  });
});
