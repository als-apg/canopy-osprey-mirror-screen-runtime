// Writers inside embedded screens are rows of their own: one per screen
// instance, keyed by the runtime's own instance key (`data-instance`), with the
// channels that instance's macros give. A standalone audit of the included
// screen never covers them: its macros differ, so its channels and their
// serving differ.

import { expandScreen } from '@slaclab/canopy-screen-runtime';
import { describe, expect, it } from 'vitest';
import { hostWriterFacts, instanceWriterRows } from './inventory.mjs';

type Node = { id: string; type: string; props?: Record<string, unknown>; children?: Node[] };

const doc = (id: string, children: Node[], macros?: { name: string; default: string }[]) => ({
  schemaVersion: '1.0',
  kind: 'screen',
  id,
  metadata: { title: id, source: { type: 'caqtdm-converter' }, size: { width: 200, height: 100 } },
  macros: macros ?? [],
  root: { id: 'root', type: 'absolute-canvas', props: {}, children },
});

const embed = (id: string, file: string, macros?: Record<string, string>): Node => ({
  id,
  type: 'embedded-display',
  props: { file, ...(macros ? { macros } : {}) },
});

/** The quad: a spinbox writing `${A}:SOL`, a label reading `${A}:RB`, and a caQtDM writer
 * the runtime does not accept (an unknown widget holding `${A}:W` and reading `${A}:R`). */
const quad = doc(
  'quad',
  [
    { id: 'w-2', type: 'pv-spinbox', props: { pv: '${A}:SOL' } },
    { id: 'w-3', type: 'pv-label', props: { pv: '${A}:RB' } },
    { id: 'w-4', type: 'unknown-widget', props: { channels: ['${A}:W', '${A}:R'] } },
  ],
  [{ name: 'A', default: '${A}' }]
);

const WRITER_TYPES = new Set(['pv-spinbox']);
const isWriter = (type: string) => WRITER_TYPES.has(type);
const pageSendOf = () => null;

/** The census rows of the quad standalone (its macros unset). */
const standalone: Record<string, Record<string, unknown>> = {
  'w-2': { node: 'w-2', source: 'isWriter', writeChannels: ['${A}:SOL'] },
  'w-4': {
    node: 'w-4',
    source: 'caqtdm-class',
    caqtdmClass: 'caNumeric',
    caqtdmName: 'canumeric_1',
    caqtdmWhy: null,
    writeChannels: ['${A}:W'],
  },
};

const rowsOf = async (host: ReturnType<typeof doc>, screens: Record<string, unknown>) =>
  instanceWriterRows({
    screen: 'host',
    label: 'caqtdm',
    json: host,
    rel: 'host.screen.json',
    macros: {},
    resolveScreen: async (ref: string) => {
      if (!(ref in screens)) throw new Error(`no ${ref}`);
      return structuredClone(screens[ref]);
    },
    expandScreen,
    isWriter,
    pageSendOf,
    standaloneRow: (included: string, node: string) =>
      included === 'quad' ? (standalone[node] ?? null) : null,
    standaloneMacros: () => ({ A: '${A}' }),
  });

describe('instanceWriterRows', () => {
  it('lists a writer once per instance, keyed by the runtime instance key, on that instance’s channels', async () => {
    const host = doc('host', [
      embed('w-10', 'quad.screen.json', { A: 'Q1' }),
      embed('w-11', 'quad.screen.json', { A: 'Q2' }),
      // The same node id on the host: the instance key tells them apart.
      { id: 'w-2', type: 'pv-label', props: { pv: 'HOST:PV' } },
    ]);
    const rows = await rowsOf(host, { 'quad.screen.json': quad });
    const spin = rows.filter((r: { node: string }) => r.node === 'w-2');

    expect(
      spin.map((r: Record<string, unknown>) => [
        r.instance,
        r.included,
        r.channels,
        r.writeChannels,
        r.write,
      ])
    ).toEqual([
      ['/0:w-10', 'quad', ['Q1:SOL'], ['Q1:SOL'], 'put'],
      ['/1:w-11', 'quad', ['Q2:SOL'], ['Q2:SOL'], 'put'],
    ]);
    expect(
      spin.every((r: Record<string, unknown>) => r.screen === 'host' && r.source === 'isWriter')
    ).toBe(true);
  });

  it('lists no node the included screen does not hold as a writer', async () => {
    const host = doc('host', [embed('w-10', 'quad.screen.json', { A: 'Q1' })]);
    const rows = await rowsOf(host, { 'quad.screen.json': quad });

    expect(rows.map((r: { node: string }) => r.node).sort()).toEqual(['w-2', 'w-4']);
  });

  it('carries a caQtDM writer drawn read-only with only its write channel, under the instance macros', async () => {
    const host = doc('host', [embed('w-10', 'quad.screen.json', { A: 'Q1' })]);
    const [row] = (await rowsOf(host, { 'quad.screen.json': quad })).filter(
      (r: { node: string }) => r.node === 'w-4'
    );

    expect(row).toMatchObject({
      instance: '/0:w-10',
      source: 'caqtdm-class',
      caqtdmClass: 'caNumeric',
      channels: ['Q1:W', 'Q1:R'],
      writeChannels: ['Q1:W'],
      write: 'put',
    });
  });

  it('keeps an unset macro as the runtime does: the instance writes the literal name', async () => {
    const host = doc('host', [embed('w-10', 'quad.screen.json', { A: '${QUAD}' })]);
    const [row] = (await rowsOf(host, { 'quad.screen.json': quad })).filter(
      (r: { node: string }) => r.node === 'w-2'
    );

    expect(row.writeChannels).toEqual(['${QUAD}:SOL']);
  });

  it('opens the host page that shows the embed, then the instance page that shows the node', async () => {
    const tabbedQuad = doc('tq', [
      {
        id: 't-1',
        type: 'tabs',
        props: {},
        children: [
          { id: 'p-0', type: 'qwidget-container', props: {}, children: [] },
          {
            id: 'p-1',
            type: 'qwidget-container',
            props: {},
            children: [{ id: 'w-2', type: 'pv-spinbox', props: { pv: '${A}:SOL' } }],
          },
        ],
      },
    ]);
    const host = doc('host', [
      {
        id: 't-9',
        type: 'tabs',
        props: {},
        children: [
          { id: 'p-a', type: 'qwidget-container', props: {}, children: [] },
          {
            id: 'p-b',
            type: 'qwidget-container',
            props: {},
            children: [embed('w-10', 'tq.screen.json', { A: 'Q1' })],
          },
        ],
      },
    ]);
    const rows = await instanceWriterRows({
      screen: 'host',
      label: 'caqtdm',
      json: host,
      rel: 'host.screen.json',
      macros: {},
      resolveScreen: async () => structuredClone(tabbedQuad),
      expandScreen,
      isWriter,
      pageSendOf,
      standaloneRow: (included: string, node: string) =>
        included === 'tq' && node === 'w-2' ? standalone['w-2'] : null,
      standaloneMacros: () => ({}),
    });

    expect(rows.map((r: Record<string, unknown>) => [r.instance, r.path])).toEqual([
      [
        '/0:w-10',
        [
          ['t-9', 1],
          ['t-1', 1, '/0:w-10'],
        ],
      ],
    ]);
  });

  it('follows an embed inside an embed with the nested key', async () => {
    const mid = doc('mid', [embed('w-5', 'quad.screen.json', { A: 'Q7' })]);
    const host = doc('host', [embed('w-10', 'mid.screen.json')]);
    const rows = await rowsOf(host, { 'mid.screen.json': mid, 'quad.screen.json': quad });

    expect(
      rows
        .filter((r: { node: string }) => r.node === 'w-2')
        .map((r: Record<string, unknown>) => [r.instance, r.channels])
    ).toEqual([['/0:w-10/0:w-5', ['Q7:SOL']]]);
  });

  it('carries the values the instance states it writes on a press, under the instance macros', async () => {
    const button = doc(
      'button',
      [
        {
          id: 'w-2',
          type: 'pv-spinbox',
          props: { pv: '${A}:CMD', pressValue: '${V}', releaseValue: 0 },
        },
        { id: 'w-3', type: 'pv-spinbox', props: { pv: '${A}:SET' } },
      ],
      [
        { name: 'A', default: '${A}' },
        { name: 'V', default: '${V}' },
      ]
    );
    const host = doc('host', [
      embed('w-10', 'button.screen.json', { A: 'Q1', V: '7' }),
      // The host's own w-2 states another value: the instance's own node must be read.
      { id: 'w-2', type: 'pv-spinbox', props: { pv: 'HOST:PV', pressValue: '99' } },
    ]);
    const rows = await rowsOf(host, { 'button.screen.json': button });

    expect(rows.map((r: Record<string, unknown>) => [r.instance, r.node, r.stated])).toEqual([
      ['/0:w-10', 'w-2', ['7', '0']],
      ['/0:w-10', 'w-3', []],
    ]);
  });

  it('lists the nodes that could hold an instance node in an outline, each in its own instance', async () => {
    const mid = doc('mid', [
      {
        id: 'g-1',
        type: 'group',
        props: {},
        children: [embed('w-5', 'quad.screen.json', { A: 'Q7' })],
      },
    ]);
    const host = doc('host', [embed('w-10', 'mid.screen.json')]);
    const rows = await rowsOf(host, { 'mid.screen.json': mid, 'quad.screen.json': quad });
    const [row] = rows.filter((r: { node: string }) => r.node === 'w-2');

    expect(row.ancestry).toEqual([
      ['/0:w-10/0:w-5', 'w-2'],
      ['/0:w-10/0:w-5', 'root'],
      ['/0:w-10', 'w-5'],
      ['/0:w-10', 'g-1'],
      ['/0:w-10', 'root'],
      ['', 'w-10'],
      ['', 'root'],
    ]);
  });

  it("reads a host row's stated values and ancestry from the host's own node, under the screen's macros", () => {
    const host = doc('host', [
      {
        id: 'g-1',
        type: 'group',
        props: {},
        children: [{ id: 'w-2', type: 'pv-spinbox', props: { pv: 'HOST:PV', pressValue: '${V}' } }],
      },
      // An embed whose own w-2 states another value: a host row never reads it.
      embed('w-10', 'button.screen.json', { V: '7' }),
    ]);

    expect(hostWriterFacts(host.root, 'w-2', { V: '99' })).toEqual({
      stated: ['99'],
      ancestry: [
        ['', 'w-2'],
        ['', 'g-1'],
        ['', 'root'],
      ],
    });
  });
});
