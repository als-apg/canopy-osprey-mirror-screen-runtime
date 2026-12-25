// Which IR node each caQtDM writing widget of a .ui became (uiWriterNodes.mjs):
// a widget is matched to one node of its own on its channel, so two widgets on
// one channel are two writers, never one covering the other.

import { describe, expect, it } from 'vitest';
import { matchUiWriters } from './uiWriterNodes.mjs';

type N = { id: string; type: string; warnings?: string[] };
const at = (node: N) => ({ node, path: [] as unknown[] });
const isOwn = (node: N) => node.type !== 'pv-label';

function match(
  ui: { name: string; writeChannels: string[] }[],
  nodes: { node: N; channels: string[] }[],
  accepted: string[]
) {
  const holdersOf = (chs: string[]) =>
    nodes.filter((n) => n.channels.some((c) => chs.includes(c))).map((n) => at(n.node));
  return matchUiWriters(ui, holdersOf, new Set(accepted), isOwn).map(
    (m: { covered: boolean; nodes: { node: N }[] }) => ({
      covered: m.covered,
      nodes: m.nodes.map((h) => h.node.id),
    })
  );
}

describe('matchUiWriters', () => {
  it('two tables on one channel: the writable one does not cover the read-only one (tests w-415, w-409)', () => {
    const out = match(
      [
        { name: 'cawavetable_3', writeChannels: ['CHAR_WAVE'] },
        { name: 'cawavetable_5', writeChannels: ['CHAR_WAVE'] },
      ],
      [
        {
          node: {
            id: 'w-409',
            type: 'waveform-table',
            warnings: ['cawavetable_3: made read-only'],
          },
          channels: ['CHAR_WAVE'],
        },
        { node: { id: 'w-415', type: 'waveform-table' }, channels: ['CHAR_WAVE'] },
      ],
      ['w-415']
    );
    expect(out).toEqual([
      { covered: false, nodes: ['w-409'] },
      { covered: true, nodes: ['w-415'] },
    ]);
  });

  it('two read-only tables on one channel are one row each, a label beside them none (tests w-416, w-418, w-345)', () => {
    const out = match(
      [
        { name: 'cawavetable_6', writeChannels: ['S'] },
        { name: 'cawavetable_7', writeChannels: ['S'] },
      ],
      [
        { node: { id: 'w-345', type: 'pv-label' }, channels: ['S'] },
        { node: { id: 'w-416', type: 'waveform-table' }, channels: ['S'] },
        { node: { id: 'w-418', type: 'waveform-table' }, channels: ['S'] },
      ],
      []
    );
    expect(out).toEqual([
      { covered: false, nodes: ['w-416'] },
      { covered: false, nodes: ['w-418'] },
    ]);
  });

  it('a writer drawn as labels only keeps every label (no node of its own to pick)', () => {
    const out = match(
      [{ name: 'catextentry_1', writeChannels: ['A'] }],
      [
        { node: { id: 'w-1', type: 'pv-label' }, channels: ['A'] },
        { node: { id: 'w-2', type: 'pv-label' }, channels: ['A'] },
      ],
      []
    );
    expect(out).toEqual([{ covered: false, nodes: ['w-1', 'w-2'] }]);
  });

  it('more .ui writers than nodes of their own: the extra one is covered when a writer holds the channel', () => {
    const out = match(
      [
        { name: 'a', writeChannels: ['X'] },
        { name: 'b', writeChannels: ['X'] },
      ],
      [{ node: { id: 'w-9', type: 'pv-text-input' }, channels: ['X'] }],
      ['w-9']
    );
    expect(out).toEqual([
      { covered: true, nodes: ['w-9'] },
      { covered: true, nodes: [] },
    ]);
  });
});
