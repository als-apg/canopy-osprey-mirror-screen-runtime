import { describe, expect, it } from 'vitest';
import { coverNodes } from './nodeCoverage.mjs';

type Drawn = {
  id: string;
  instance?: string;
  box?: { x: number; y: number; width: number; height: number };
  clipped?: 'full' | 'part';
  outline?: boolean;
};
const BOX = { x: 0, y: 0, width: 10, height: 10 };
/** A views record: each view with its picture (shot null: no picture taken). */
const rec = (screen: string, views: { shot: string | null; nodes: Drawn[] }[], mode = 'data') => ({
  kind: 'views',
  screen,
  mode,
  views: views.map((v, i) => ({
    view: `v${i}`,
    shot: v.shot,
    nodes: v.nodes.map((n) => ({ instance: '', box: BOX, ...n })),
  })),
});
const census = (screen: string, ids: string[], instance = '') =>
  ids.map((node) => ({ screen, instance, node, type: 'pv-label' }));
/** Both parts: the same nodes drawn in a data and in a disconnected picture. */
const both = (screen: string, nodes: Drawn[]) => ({
  [`${screen}-data-light`]: rec(screen, [{ shot: 'a.png', nodes }]),
  [`${screen}-disconnected-light`]: rec(screen, [{ shot: 'b.png', nodes }], 'disconnected'),
});
const BOTH = ['data', 'disconnected'];
const whys = (c: { fails: { mode: string; node: string }[] }) =>
  c.fails.map((f) => `${f.mode} ${f.node}`);

describe('every node is drawn in a data picture and in a disconnected picture, or listed', () => {
  it('drawn only in a disconnected picture fails the data part', () => {
    const c = coverNodes(census('s', ['w-1']), {
      's-data-light': rec('s', [{ shot: 'a.png', nodes: [] }]),
      's-disconnected-light': rec('s', [{ shot: 'b.png', nodes: [{ id: 'w-1' }] }], 'disconnected'),
    });
    expect(whys(c)).toEqual(['data w-1']);
  });

  it('outlined only in a data picture fails the data part', () => {
    const c = coverNodes(census('s', ['w-1']), {
      's-data-light': rec('s', [{ shot: 'a.png', nodes: [{ id: 'w-1', outline: true }] }]),
      's-disconnected-light': rec('s', [{ shot: 'b.png', nodes: [{ id: 'w-1' }] }], 'disconnected'),
    });
    expect(whys(c)).toEqual(['data w-1']);
  });

  it('neither drawn nor outlined in a disconnected picture fails the disconnected part', () => {
    const c = coverNodes(census('s', ['w-1']), {
      's-data-light': rec('s', [{ shot: 'a.png', nodes: [{ id: 'w-1' }] }]),
      's-disconnected-light': rec('s', [{ shot: 'b.png', nodes: [] }], 'disconnected'),
    });
    expect(whys(c)).toEqual(['disconnected w-1']);
  });

  it('lost, a node inside an outlined ancestor counts; inside a drawn one, absent itself, it does not', () => {
    const tree = [
      { screen: 's', instance: '', node: 'w-1', type: 'frame', parent: null },
      {
        screen: 's',
        instance: '',
        node: 'w-2',
        type: 'group',
        parent: { instance: '', node: 'w-1' },
      },
      {
        screen: 's',
        instance: '',
        node: 'w-3',
        type: 'pv-label',
        parent: { instance: '', node: 'w-2' },
      },
      { screen: 's', instance: '', node: 'w-4', type: 'frame', parent: null },
      {
        screen: 's',
        instance: '',
        node: 'w-5',
        type: 'pv-label',
        parent: { instance: '', node: 'w-4' },
      },
    ];
    const c = coverNodes(tree, {
      's-data-light': rec('s', [
        { shot: 'a.png', nodes: ['w-1', 'w-2', 'w-3', 'w-4', 'w-5'].map((id) => ({ id })) },
      ]),
      's-disconnected-light': rec(
        's',
        [{ shot: 'b.png', nodes: [{ id: 'w-1', outline: true }, { id: 'w-4' }] }],
        'disconnected'
      ),
    });
    expect(whys(c)).toEqual(['disconnected w-5']);
  });

  it('an outlined ancestor does not count in a data picture', () => {
    const tree = [
      { screen: 's', instance: '', node: 'w-1', type: 'frame', parent: null },
      {
        screen: 's',
        instance: '',
        node: 'w-2',
        type: 'pv-label',
        parent: { instance: '', node: 'w-1' },
      },
    ];
    const c = coverNodes(tree, {
      's-data-light': rec('s', [{ shot: 'a.png', nodes: [{ id: 'w-1', outline: true }] }]),
      's-disconnected-light': rec(
        's',
        [{ shot: 'b.png', nodes: [{ id: 'w-1', outline: true }] }],
        'disconnected'
      ),
    });
    expect(whys(c)).toEqual(['data w-1', 'data w-2']);
  });

  it('an embedded instance: the ancestor chain runs through the host node that embeds it', () => {
    const tree = [
      { screen: 's', instance: '', node: 'w-8', type: 'frame', parent: null },
      {
        screen: 's',
        instance: '/0:w-8',
        node: 'w-1',
        type: 'group',
        parent: { instance: '', node: 'w-8' },
      },
      {
        screen: 's',
        instance: '/0:w-8',
        node: 'w-2',
        type: 'pv-label',
        parent: { instance: '/0:w-8', node: 'w-1' },
      },
    ];
    const live = [
      { id: 'w-8' },
      { id: 'w-1', instance: '/0:w-8' },
      { id: 'w-2', instance: '/0:w-8' },
    ];
    const c = coverNodes(tree, {
      's-data-light': rec('s', [{ shot: 'a.png', nodes: live }]),
      's-disconnected-light': rec(
        's',
        [{ shot: 'b.png', nodes: [{ id: 'w-8', outline: true }] }],
        'disconnected'
      ),
    });
    expect(c.fails).toEqual([]);
  });

  it('drawn in both parts, in any state: covered', () => {
    const c = coverNodes(census('s', ['w-1', 'w-2']), {
      ...both('s', [{ id: 'w-1' }]),
      's-state-x-data-light': rec('s', [{ shot: 'c.png', nodes: [{ id: 'w-2' }] }]),
      's-disconnected-dark': rec('s', [{ shot: 'd.png', nodes: [{ id: 'w-2' }] }], 'disconnected'),
    });
    expect(c.fails).toEqual([]);
    expect(c.data).toMatchObject({ nodes: 2, drawn: 2 });
    expect(c.disconnected).toMatchObject({ nodes: 2, drawn: 2 });
  });

  it('drawn only lost fails the data part; drawn only live fails the disconnected part', () => {
    const c = coverNodes(census('s', ['w-1', 'w-2']), {
      's-data-light': rec('s', [{ shot: 'a.png', nodes: [{ id: 'w-1' }] }]),
      's-disconnected-light': rec('s', [{ shot: 'b.png', nodes: [{ id: 'w-2' }] }], 'disconnected'),
    });
    expect(whys(c)).toEqual(['data w-2', 'disconnected w-1']);
    expect(c.fails[0]).toMatchObject({
      screen: 's',
      instance: '',
      why: expect.stringMatching(/no data picture/),
    });
  });

  it('a denied picture counts for neither part', () => {
    const c = coverNodes(census('s', ['w-1']), {
      ...both('s', []),
      's-denied-light': rec('s', [{ shot: 'a.png', nodes: [{ id: 'w-1' }] }], 'denied'),
    });
    expect(whys(c)).toEqual(['data w-1', 'disconnected w-1']);
  });

  it('not drawn: no picture taken, cut wholly, of no size; an outline is not drawn live, and is the lost look of a rule-hidden node', () => {
    const c = coverNodes(census('s', ['w-1', 'w-2', 'w-3', 'w-4', 'w-5']), {
      ...both('s', [
        { id: 'w-2', clipped: 'full' },
        { id: 'w-3', outline: true },
        { id: 'w-4', box: { x: 0, y: 0, width: 0, height: 15 } },
        { id: 'w-5', clipped: 'part' },
      ]),
      's-state-y-data-light': rec('s', [{ shot: null, nodes: [{ id: 'w-1' }] }]),
    });
    expect(whys(c)).toEqual([
      'data w-1',
      'data w-2',
      'data w-3',
      'data w-4',
      'disconnected w-1',
      'disconnected w-2',
      'disconnected w-4',
    ]);
  });

  it('instances by their key: one instance drawn does not cover another', () => {
    const c = coverNodes(
      [...census('s', ['w-1'], '/0:w-8'), ...census('s', ['w-1'], '/2:w-9')],
      both('s', [{ id: 'w-1', instance: '/0:w-8' }])
    );
    expect(c.fails.map((f: { instance: string }) => f.instance)).toEqual(['/2:w-9', '/2:w-9']);
  });

  it('a listed node passes in the parts it names; drawn there after all, it fails', () => {
    const recs = {
      's-data-light': rec('s', [{ shot: 'a.png', nodes: [{ id: 'w-1' }] }]),
      's-disconnected-light': rec('s', [{ shot: 'b.png', nodes: [{ id: 'w-1' }] }], 'disconnected'),
    };
    const list = (node: string, modes: string[]) => [
      { screen: 's', instance: '', node, writer: false, modes, why: 'zero size' },
    ];
    expect(coverNodes(census('s', ['w-1', 'w-2']), recs, list('w-2', BOTH)).fails).toEqual([]);
    expect(whys(coverNodes(census('s', ['w-1', 'w-2']), recs, list('w-2', ['data'])))).toEqual([
      'disconnected w-2',
    ]);
    expect(coverNodes(census('s', ['w-1']), recs, list('w-1', BOTH)).fails).toEqual([
      expect.objectContaining({
        mode: 'data',
        node: 'w-1',
        why: expect.stringMatching(/listed .* but drawn/),
      }),
      expect.objectContaining({
        mode: 'disconnected',
        node: 'w-1',
        why: expect.stringMatching(/listed .* but drawn/),
      }),
    ]);
  });

  it('a listed node the census does not hold fails', () => {
    const c = coverNodes(census('s', ['w-1']), both('s', [{ id: 'w-1' }]), [
      { screen: 's', instance: '', node: 'w-7', writer: false, modes: BOTH, why: 'gone' },
    ]);
    expect(c.fails).toEqual([
      expect.objectContaining({ node: 'w-7', why: expect.stringMatching(/not in the census/) }),
    ]);
  });

  it('the writer flag of a listed node agrees with the inventory', () => {
    const writers = [{ screen: 's', instance: '', node: 'w-1' }];
    const listed = (writer: boolean) => [
      { screen: 's', instance: '', node: 'w-1', writer, modes: BOTH, why: 'zero size' },
    ];
    expect(coverNodes(census('s', ['w-1']), both('s', []), listed(true), writers).fails).toEqual(
      []
    );
    expect(coverNodes(census('s', ['w-1']), both('s', []), listed(false), writers).fails).toEqual([
      expect.objectContaining({ why: expect.stringMatching(/writer flag/) }),
    ]);
  });

  it('every census screen is judged: one without a record of a part fails once, and the counts run over the whole census', () => {
    const c = coverNodes([...census('s', ['w-1']), ...census('t', ['w-1', 'w-2'])], {
      ...both('s', [{ id: 'w-1' }]),
      't-data-light': rec('t', [{ shot: 'c.png', nodes: [{ id: 'w-1' }, { id: 'w-2' }] }]),
      'writers-t-writable-true': {
        kind: 'writers-reach',
        screen: 't',
        writable: true,
        writers: [{ screen: 't', node: 'w-1' }],
      },
    });
    expect(c.fails).toEqual([
      {
        mode: 'disconnected',
        screen: 't',
        instance: '',
        node: null,
        why: 'no disconnected record of this screen',
      },
    ]);
    expect(c.data).toEqual({ nodes: 3, judged: 3, drawn: 3 });
    expect(c.disconnected).toEqual({ nodes: 3, judged: 1, drawn: 1 });
  });

  it('records are told apart by their kind, not their name: a screen whose id begins "writers-" is read as views', () => {
    const c = coverNodes(census('writers-x', ['w-1', 'w-2']), {
      'writers-x-data-light': rec('writers-x', [
        { shot: 'a.png', nodes: [{ id: 'w-1' }, { id: 'w-2' }] },
      ]),
      'writers-x-disconnected-light': rec(
        'writers-x',
        [{ shot: 'b.png', nodes: [{ id: 'w-1' }, { id: 'w-2' }] }],
        'disconnected'
      ),
    });
    expect(c.fails).toEqual([]);
    expect(c.data).toEqual({ nodes: 2, judged: 2, drawn: 2 });
  });

  it('the totals agree with the census: a node of a judged screen that no record measured or lists is short of it', () => {
    const c = coverNodes(census('s', ['w-1', 'w-2']), both('s', [{ id: 'w-1' }]));
    expect(c.data).toEqual({ nodes: 2, judged: 1, drawn: 1 });
    expect(c.disconnected).toEqual({ nodes: 2, judged: 1, drawn: 1 });
    expect(c.short).toEqual([
      { mode: 'data', census: 2, judged: 1, why: 'judged 1 of the census 2 nodes' },
      { mode: 'disconnected', census: 2, judged: 1, why: 'judged 1 of the census 2 nodes' },
    ]);
    const listed = coverNodes(census('s', ['w-1', 'w-2']), both('s', [{ id: 'w-1' }]), [
      { screen: 's', instance: '', node: 'w-2', writer: false, modes: BOTH, why: 'zero size' },
    ]);
    expect(listed.short).toEqual([]);
    expect(coverNodes(census('s', ['w-1']), both('s', [{ id: 'w-1' }])).short).toEqual([]);
  });

  it('a record of no known kind throws, naming it', () => {
    expect(() =>
      coverNodes(census('s', ['w-1']), { 's-data-light': { screen: 's', mode: 'data', views: [] } })
    ).toThrow(/s-data-light/);
  });
});
