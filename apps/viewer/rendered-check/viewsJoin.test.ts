import { describe, expect, it } from 'vitest';
import { joinViewsWriters } from './viewsJoin.mjs';

type Node = {
  id: string;
  instance?: string;
  text?: string;
  readOnlyFrame?: boolean;
  linkCue?: boolean;
  ruleEnabled?: boolean | 'none' | 'unanswered';
  clipped?: 'full' | 'part';
};

/** A data record of the views pass, in state `state` (null: a screen without states). */
const view = (screen: string, state: string | null, nodes: Node[], mode = 'data') => ({
  screen,
  kind: 'views',
  mode,
  state: state ? { name: state, note: '' } : null,
  views: [{ view: 'all', nodes: nodes.map((n) => ({ instance: '', text: 'Go', ...n })) }],
});
/** The writers pass with every rule true: the reach audit. */
const reach = (screen: string, nodes: string[]) => ({
  kind: 'writers-reach',
  screen,
  writable: true,
  writers: nodes.map((node) => ({ screen, instance: '', node })),
});
type Press = {
  node: string;
  wrote: boolean;
  text?: string;
  frame?: boolean;
  instance?: string;
  result?: string;
  exception?: string | null;
  neverConnects?: boolean;
};
/** The writers pass as pictured: the presses of one state. */
const pressed = (screen: string, state: string | null, rows: Press[]) => ({
  kind: 'writers-pictured',
  screen,
  pass: 'as-pictured',
  state,
  writable: true,
  writers: rows.map((r) => ({
    screen,
    state,
    instance: r.instance ?? '',
    node: r.node,
    wrote: r.wrote,
    puts: r.wrote ? 1 : 0,
    exception: r.exception ?? null,
    ...(r.neverConnects ? { neverConnects: true } : {}),
    ...(r.result
      ? { result: r.result }
      : { cue: { readOnlyFrame: r.frame ?? false, text: r.text ?? 'Go' } }),
  })),
});

describe('the views pass against the writers pass as pictured', () => {
  it('agrees: unframed and wrote, framed and wrote nothing', () => {
    const j = joinViewsWriters({
      's-data-light': view('s', null, [
        { id: 'w-1', text: 'Go' },
        { id: 'w-2', text: 'Go', readOnlyFrame: true },
      ]),
      'writers-s-writable-true': reach('s', ['w-1', 'w-2']),
      'writers-s-pictured': pressed('s', null, [
        { node: 'w-1', wrote: true },
        { node: 'w-2', wrote: false, frame: true },
      ]),
    });
    expect(j.fails).toEqual([]);
    expect(j.pressed).toBe(2);
  });

  it('framed in a view, and its press in the same state wrote: fails, with no excuse', () => {
    const j = joinViewsWriters({
      's-data-light': view('s', null, [{ id: 'w-1', readOnlyFrame: true, ruleEnabled: false }]),
      'writers-s-writable-true': reach('s', ['w-1']),
      'writers-s-pictured': pressed('s', null, [{ node: 'w-1', wrote: true }]),
    });
    expect(j.fails).toEqual([
      expect.objectContaining({ node: 'w-1', state: null, why: expect.stringMatching(/framed/) }),
    ]);
  });

  it('unframed and its press wrote nothing: fails, unless the row has its exception line', () => {
    const recs = (exception: string | null) => ({
      's-data-light': view('s', null, [{ id: 'w-1', text: 'Go' }]),
      'writers-s-writable-true': reach('s', ['w-1']),
      'writers-s-pictured': pressed('s', null, [{ node: 'w-1', wrote: false, exception }]),
    });
    expect(joinViewsWriters(recs(null)).fails).toEqual([
      expect.objectContaining({ node: 'w-1', why: expect.stringMatching(/unframed/) }),
    ]);
    expect(joinViewsWriters(recs('6.3 a soft writer')).fails).toEqual([]);
  });

  it('a writer whose channels never connect (frameJoin): unframed, lost cue and no write is its record; a write fails', () => {
    const recs = (wrote: boolean) => ({
      's-data-light': view('s', null, [{ id: 'w-1', text: 'Go', linkCue: true }]),
      'writers-s-writable-true': reach('s', ['w-1']),
      'writers-s-pictured': pressed('s', null, [{ node: 'w-1', wrote, neverConnects: true }]),
    });
    expect(joinViewsWriters(recs(false)).fails).toEqual([]);
    expect(joinViewsWriters(recs(true)).fails).toEqual([
      expect.objectContaining({ node: 'w-1', why: expect.stringMatching(/never connect/) }),
    ]);
  });

  it('a writer whose channels never connect, pictured as a healthy control (no lost cue): fails', () => {
    const j = joinViewsWriters({
      's-data-light': view('s', null, [{ id: 'w-1', text: 'Go' }]),
      's-data-dark': view('s', null, [{ id: 'w-1', text: 'Go', linkCue: true }]),
      'writers-s-writable-true': reach('s', ['w-1']),
      'writers-s-pictured': pressed('s', null, [
        { node: 'w-1', wrote: false, neverConnects: true },
      ]),
    });
    expect(j.fails).toEqual([
      expect.objectContaining({
        node: 'w-1',
        at: 's-data-light all',
        why: 'its channels never connect, and the view does not show the lost cue',
      }),
    ]);
  });

  it('pairs by state: framed and 0 PUT at AO 0.5, unframed and a PUT at AO 0', () => {
    const j = joinViewsWriters({
      's-state-data-data-light': view('s', 'data', [
        { id: 'w-557', readOnlyFrame: true, ruleEnabled: false },
      ]),
      's-state-ao-zero-data-light': view('s', 'ao-zero', [{ id: 'w-557', ruleEnabled: true }]),
      'writers-s-writable-true': reach('s', ['w-557']),
      'writers-s-pictured-data': pressed('s', 'data', [
        { node: 'w-557', wrote: false, frame: true },
      ]),
      'writers-s-pictured-ao-zero': pressed('s', 'ao-zero', [{ node: 'w-557', wrote: true }]),
    });
    expect(j.fails).toEqual([]);
  });

  it('a press of another state never answers for this one', () => {
    const j = joinViewsWriters({
      's-state-data-data-light': view('s', 'data', [{ id: 'w-557', readOnlyFrame: true }]),
      's-state-ao-zero-data-light': view('s', 'ao-zero', [{ id: 'w-557' }]),
      'writers-s-writable-true': reach('s', ['w-557']),
      'writers-s-pictured-ao-zero': pressed('s', 'ao-zero', [{ node: 'w-557', wrote: true }]),
    });
    expect(j.fails).toEqual([
      expect.objectContaining({
        node: 'w-557',
        state: 'data',
        why: expect.stringMatching(/pictured, not pressed/),
      }),
    ]);
  });

  it('pressed and drawn in the press, but pictured in no view of its state: fails', () => {
    const j = joinViewsWriters({
      's-state-data-data-light': view('s', 'data', [{ id: 'w-1' }]),
      'writers-s-writable-true': reach('s', ['w-1']),
      'writers-s-pictured-data': pressed('s', 'data', [{ node: 'w-1', wrote: true }]),
      'writers-s-pictured-busy': pressed('s', 'busy', [{ node: 'w-1', wrote: false, frame: true }]),
    });
    expect(j.fails).toEqual([
      expect.objectContaining({
        node: 'w-1',
        state: 'busy',
        why: expect.stringMatching(/pressed, not pictured/),
      }),
    ]);
  });

  it('hidden in the press and in every view of the state: nothing to compare', () => {
    const j = joinViewsWriters({
      's-data-light': view('s', null, [{ id: 'w-0' }]),
      'writers-s-writable-true': reach('s', ['w-0', 'w-1']),
      'writers-s-pictured': pressed('s', null, [
        { node: 'w-0', wrote: true },
        { node: 'w-1', wrote: false, result: 'not visible' },
      ]),
    });
    expect(j.fails).toEqual([
      expect.objectContaining({ node: 'w-1', why: expect.stringMatching(/drawn in no data view/) }),
    ]);
    expect(j.fails.filter((f: { why: string }) => /press/.test(f.why))).toEqual([]);
  });

  it('pictured, but not drawn in its press: fails', () => {
    const j = joinViewsWriters({
      's-data-light': view('s', null, [{ id: 'w-1' }]),
      'writers-s-writable-true': reach('s', ['w-1']),
      'writers-s-pictured': pressed('s', null, [
        { node: 'w-1', wrote: false, result: 'not visible' },
      ]),
    });
    expect(j.fails).toEqual([
      expect.objectContaining({
        node: 'w-1',
        why: expect.stringMatching(/not drawn in its press/),
      }),
    ]);
  });

  it('one instance is never paired with another instance of the same node', () => {
    const j = joinViewsWriters({
      's-data-light': view('s', null, [
        { id: 'w-1', instance: '/2:w-9', readOnlyFrame: true },
        { id: 'w-1', instance: '/0:w-8' },
      ]),
      'writers-s-writable-true': {
        kind: 'writers-reach',
        screen: 's',
        writable: true,
        writers: [
          { screen: 's', instance: '/2:w-9', node: 'w-1' },
          { screen: 's', instance: '/0:w-8', node: 'w-1' },
        ],
      },
      'writers-s-pictured': pressed('s', null, [
        { node: 'w-1', instance: '/2:w-9', wrote: true },
        { node: 'w-1', instance: '/0:w-8', wrote: true },
      ]),
    });
    expect(j.fails).toEqual([expect.objectContaining({ instance: '/2:w-9', node: 'w-1' })]);
  });

  it('two views of one state that disagree on the frame fail, whatever the one press did', () => {
    const twoViews = (exception: string | null, wrote: boolean) => ({
      's-state-data-data-light': {
        kind: 'views',
        screen: 's',
        mode: 'data',
        state: { name: 'data', note: '' },
        views: [
          { view: 'all', nodes: [{ id: 'w-1', instance: '', text: 'Go', readOnlyFrame: true }] },
          { view: 'w-9end', nodes: [{ id: 'w-1', instance: '', text: 'Go' }] },
        ],
      },
      'writers-s-writable-true': reach('s', ['w-1']),
      'writers-s-pictured-data': pressed('s', 'data', [{ node: 'w-1', wrote, exception }]),
    });
    for (const [exception, wrote] of [
      ['6.3 a soft writer', false],
      [null, false],
      [null, true],
    ] as const) {
      const j = joinViewsWriters(twoViews(exception, wrote));
      expect(j.fails).toContainEqual(
        expect.objectContaining({
          node: 'w-1',
          state: 'data',
          why: expect.stringMatching(/views of one state disagree on the frame/),
        })
      );
    }
  });

  it('empty in a view, with text in its press, fails', () => {
    const j = joinViewsWriters({
      's-data-light': view('s', null, [{ id: 'w-1', text: '' }]),
      'writers-s-writable-true': reach('s', ['w-1']),
      'writers-s-pictured': pressed('s', null, [{ node: 'w-1', wrote: true, text: 'Zero One' }]),
    });
    expect(j.fails).toEqual([expect.objectContaining({ why: expect.stringMatching(/text/) })]);
  });

  it('a writer no data view draws fails, unless the list holds it with its reason', () => {
    const recs = {
      's-data-light': view('s', null, [{ id: 'w-1', text: 'Go' }]),
      'writers-s-writable-true': reach('s', ['w-1', 'w-2']),
      'writers-s-pictured': pressed('s', null, [
        { node: 'w-1', wrote: true },
        { node: 'w-2', wrote: false, result: 'not visible' },
      ]),
    };
    const bare = joinViewsWriters(recs);
    expect(bare.writers).toBe(2);
    expect(bare.undrawn).toEqual([{ screen: 's', instance: '', node: 'w-2', why: null }]);
    expect(bare.fails).toEqual([
      expect.objectContaining({
        screen: 's',
        instance: '',
        node: 'w-2',
        why: expect.stringMatching(/no data view/),
      }),
    ]);
    const listed = joinViewsWriters(recs, [
      { screen: 's', instance: '', node: 'w-2', why: 'zero size' },
    ]);
    expect(listed.fails).toEqual([]);
    expect(listed.undrawn).toEqual([{ screen: 's', instance: '', node: 'w-2', why: 'zero size' }]);
  });

  it('a listed writer that a data view draws after all fails', () => {
    const j = joinViewsWriters(
      {
        's-data-light': view('s', null, [{ id: 'w-1', text: 'Go' }]),
        'writers-s-writable-true': reach('s', ['w-1']),
        'writers-s-pictured': pressed('s', null, [{ node: 'w-1', wrote: true }]),
      },
      [{ screen: 's', instance: '', node: 'w-1', why: 'zero size' }]
    );
    expect(j.fails).toEqual([
      expect.objectContaining({
        node: 'w-1',
        why: expect.stringMatching(/listed as drawn in no view/),
      }),
    ]);
  });

  it('a node wholly cut by its scroll area draws nothing; one cut in part draws', () => {
    const j = joinViewsWriters({
      's-data-light': view('s', null, [
        { id: 'w-1', clipped: 'full' },
        { id: 'w-2', clipped: 'part' },
      ]),
      'writers-s-writable-true': reach('s', ['w-1', 'w-2']),
      'writers-s-pictured': pressed('s', null, [
        { node: 'w-1', wrote: false, result: 'not visible' },
        { node: 'w-2', wrote: true },
      ]),
    });
    expect(j.undrawn.map((u: { node: string }) => u.node)).toEqual(['w-1']);
  });

  it('reads only data views; the disconnected pictures and the writable-false pass are not its business', () => {
    const j = joinViewsWriters({
      's-disconnected-light': view('s', null, [{ id: 'w-1', readOnlyFrame: true }], 'disconnected'),
      'writers-s-writable-false': {
        kind: 'writers-reach',
        screen: 's',
        writable: false,
        writers: [{ screen: 's', node: 'w-1' }],
      },
    });
    expect(j).toEqual({ writers: 0, pressed: 0, fails: [], undrawn: [] });
  });

  it('records are told apart by their kind, not their name: a screen whose id begins "writers-" is read as views', () => {
    const j = joinViewsWriters({
      'writers-x-data-light': view('writers-x', null, [{ id: 'w-2', text: 'Go' }]),
      'writers-writers-x-writable-true': reach('writers-x', ['w-2']),
      'writers-writers-x-pictured': pressed('writers-x', null, [{ node: 'w-2', wrote: true }]),
    });
    expect(j).toMatchObject({ writers: 1, fails: [], undrawn: [] });
  });

  it('a record of no known kind throws, naming it', () => {
    expect(() =>
      joinViewsWriters({ 's-data-light': { screen: 's', mode: 'data', views: [] } })
    ).toThrow(/s-data-light/);
  });
});
