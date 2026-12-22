// buildRecord assembles a version 1 record from the live registry, the screen
// document, the channels' data and baselines, the write log and the badge.
// Every record built here is validated against screen-record.schema.json.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen as dom } from '@testing-library/react';
import { createElement } from 'react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { LiveRegistry, registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { LiveChannel, LiveNodeEntry } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from '../render/ScreenRenderer.js';
import { buildRecord } from './buildRecord.js';
import type { BuildRecordInput, RecordBaseline, RecordChannelData } from './buildRecord.js';
import type { ScreenRecord, ScreenRecordChannel } from './types.js';

import schema from './screen-record.schema.json' with { type: 'json' };

interface Ajv2020 {
  compile(schema: object): ((data: unknown) => boolean) & { errors?: unknown[] | null };
}

// ajv is loaded through @slaclab/canopy-screen-ir, as schema.test.ts does.
async function loadAjv(): Promise<new (options: object) => Ajv2020> {
  const nodeModule = 'node:module';
  const { createRequire } = (await import(/* @vite-ignore */ nodeModule)) as {
    createRequire(from: string): { (id: string): unknown; resolve(id: string): string };
  };
  const irSchema = createRequire(import.meta.url).resolve('@slaclab/canopy-screen-ir/schema.json');
  const ajv = createRequire(irSchema)('ajv/dist/2020') as {
    default: new (options: object) => Ajv2020;
  };
  return ajv.default;
}

const Ajv = await loadAjv();
const validate = new Ajv({ allErrors: true, strict: true }).compile(schema);

function expectValid(record: ScreenRecord): void {
  const ok = validate(JSON.parse(JSON.stringify(record)));
  expect(validate.errors ?? []).toEqual([]);
  expect(ok).toBe(true);
}

// ── Inputs ───────────────────────────────────────────────────────────────────

function node(
  key: string,
  channels: LiveChannel[] = [],
  extra: Partial<LiveNodeEntry> = {}
): LiveNodeEntry {
  return {
    key,
    nodeId: key.slice(key.lastIndexOf('#') + 1),
    type: 'text-update',
    parent: null,
    rules: [],
    channels,
    visible: true,
    password: false,
    display: {},
    tab: null,
    draws: true,
    ...extra,
  };
}

function ch(name: string, write: LiveChannel['write'] = null, prop = 'pv'): LiveChannel {
  return { prop, name, write };
}

function data(
  value: RecordChannelData['value'],
  extra: Partial<RecordChannelData> = {}
): RecordChannelData {
  return {
    value,
    connected: true,
    displayValue: String(value),
    severity: 0,
    units: '',
    lowerLimit: 0,
    upperLimit: 0,
    valueKind: 'scalar',
    ...extra,
  } as RecordChannelData;
}

function leafDoc(id: string, nodes: WidgetNode[]): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id,
    metadata: {
      title: `Title ${id}`,
      source: { type: 'bob-converter', sourceFile: `${id}.bob` },
      size: { width: 400, height: 300 },
    },
    macros: [],
    root: {
      id: `${id}-root`,
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 300 },
      children: nodes,
    },
  };
}

function w(id: string, type = 'text-update', children?: WidgetNode[], props = {}): WidgetNode {
  return {
    id,
    type,
    props,
    geometry: { x: 0, y: 0, width: 50, height: 20 },
    ...(children ? { children } : {}),
  };
}

function input(over: Partial<BuildRecordInput> = {}): BuildRecordInput {
  const channels: Record<string, RecordChannelData> = {};
  const baselines: Record<string, RecordBaseline> = {};
  return {
    origin: 'window',
    screenStatus: 'drawn',
    valueSource: 'live',
    badge: { label: 'Prod', binding: 'prod', link: 'up', lastBinding: 'prod' },
    screen: {
      category: 'library',
      id: 'sr/overview',
      rev: 'abc123',
      macros: { SECTOR: '01' },
      document: leafDoc('s', [w('a'), w('b')]),
    },
    nodes: [],
    channel: (name) => channels[name],
    baseline: (name) => baselines[name],
    openedAt: '2026-12-21T10:00:00.000Z',
    writes: [],
    now: new Date('2026-12-21T10:05:00.000Z'),
    ...over,
  };
}

function only(record: ScreenRecord, key: string, name: string): ScreenRecordChannel {
  const widget = record.widgets.find((x) => x.key === key);
  expect(widget).toBeDefined();
  const channel = widget!.channels.find((c) => c.name === name);
  expect(channel).toBeDefined();
  return channel!;
}

// ── Pure builds ──────────────────────────────────────────────────────────────

describe('buildRecord', () => {
  it('builds a full record that validates against the schema', () => {
    const channels: Record<string, RecordChannelData> = {
      'SR:FREQ': data(499.6, { units: 'MHz', severity: 1, lowerLimit: 0, upperLimit: 500 }),
      'SR:MODE': data(2, {
        valueKind: 'enum',
        displayValue: 'Top-off',
        enumChoices: ['a', 'b', 'Top-off'],
      }),
      'SR:NAME': data('ring', { valueKind: 'string' }),
      'SR:WAVE': data([1, 2, 3, 4], { valueKind: 'waveform' }),
      'SR:IMG': data(
        [
          [1, 2, 3],
          [4, 5, 6],
        ] as unknown as number[],
        { valueKind: 'image' }
      ),
      'loc://x': data(1),
    };
    const baselines: Record<string, RecordBaseline> = {
      'SR:FREQ': { value: 499.5 },
      'SR:MODE': { value: 1 },
      'SR:NAME': { value: 'ring' },
      'SR:WAVE': { shape: [4] },
      'loc://x': { value: 0 },
    };
    const record = buildRecord(
      input({
        nodes: [
          node('#b', [ch('SR:FREQ', 'setpoint'), ch('SR:MODE'), ch('SR:NAME'), ch('loc://x')], {
            type: 'text-input',
            rules: [{ prop: 'visible', arm: 0 }],
            display: { 'SR:FREQ': '499.60' },
          }),
          node('#a', [ch('SR:WAVE'), ch('SR:IMG')], { type: 'waveform-plot' }),
        ],
        channel: (n) => channels[n],
        baseline: (n) => baselines[n],
        writes: [
          {
            time: '2026-12-21T10:01:00.000Z',
            channel: 'SR:FREQ',
            old: 499.5,
            value: 499.6,
            outcome: 'confirmed',
            via: null,
          },
          {
            time: '2026-12-21T10:02:00.000Z',
            channel: 'SR:FREQ',
            old: undefined,
            value: 499.6,
            outcome: 'unconfirmed',
            via: 'restore:entry-9',
          },
        ],
      })
    );
    expectValid(record);
    expect(record.format).toBe('canopy-screen-record');
    expect(record.version).toBe(1);
    expect(record.truncated).toBeNull();
    expect(record.screen).toEqual({
      category: 'library',
      id: 'sr/overview',
      rev: 'abc123',
      title: 'Title s',
      macros: { SECTOR: '01' },
      source: { type: 'bob-converter', sourceFile: 's.bob' },
    });
    // Document order, not registry order.
    expect(record.widgets.map((x) => x.key)).toEqual(['#a', '#b']);
    expect(record.widgets[1]!.rules).toEqual([{ prop: 'visible', arm: 0 }]);
    expect(only(record, '#b', 'SR:FREQ')).toEqual({
      prop: 'pv',
      name: 'SR:FREQ',
      local: false,
      write: 'setpoint',
      connected: true,
      kind: 'scalar',
      raw: 499.6,
      display: '499.60',
      opened: 499.5,
      units: 'MHz',
      severity: 'MINOR',
      limits: { low: 0, high: 500 },
    });
    expect(only(record, '#b', 'SR:MODE')).toMatchObject({
      kind: 'enum',
      raw: 2,
      opened: 1,
      display: 'Top-off',
    });
    expect(only(record, '#b', 'loc://x').local).toBe(true);
    const wave = only(record, '#a', 'SR:WAVE');
    expect(wave.shape).toEqual([4]);
    expect(wave).not.toHaveProperty('raw');
    expect(only(record, '#a', 'SR:IMG').shape).toEqual([2, 3]);
    expect(record.writes).toEqual([
      {
        at: '2026-12-21T10:01:00.000Z',
        channel: 'SR:FREQ',
        old: 499.5,
        new: 499.6,
        outcome: 'confirmed',
      },
      {
        at: '2026-12-21T10:02:00.000Z',
        channel: 'SR:FREQ',
        old: null,
        new: 499.6,
        outcome: 'unconfirmed',
        via: 'restore:entry-9',
      },
    ]);
    expect(record.openedAt).toBe('2026-12-21T10:00:00.000Z');
    expect(record.capturedAt).toBe('2026-12-21T10:05:00.000Z');
  });

  it('keeps a converted value apart from its display', () => {
    const record = buildRecord(
      input({
        nodes: [node('#a', [ch('SR:FRAC')], { display: { 'SR:FRAC': '50 %' } })],
        channel: () => data(0.5, { displayValue: '0.5' }),
        baseline: () => ({ value: 0.5 }),
      })
    );
    expectValid(record);
    const c = only(record, '#a', 'SR:FRAC');
    expect(c.raw).toBe(0.5);
    expect(c.display).toBe('50 %');
    expect(c.display).not.toBe(String(c.raw));
  });

  it('records no value for a disconnected channel or one that has not answered', () => {
    const channels: Record<string, RecordChannelData> = {
      'SR:DOWN': { ...data(0), connected: false },
    };
    const record = buildRecord(
      input({
        nodes: [node('#a', [ch('SR:DOWN'), ch('SR:NEVER')])],
        channel: (n) => channels[n],
        baseline: () => ({ value: 5 }),
      })
    );
    expectValid(record);
    const down = only(record, '#a', 'SR:DOWN');
    expect(down.connected).toBe(false);
    const never = only(record, '#a', 'SR:NEVER');
    expect(never.connected).toBeNull();
    expect(never.kind).toBeNull();
    for (const c of [down, never]) {
      expect(c).not.toHaveProperty('raw');
      expect(c).not.toHaveProperty('display');
      expect(c).not.toHaveProperty('opened');
    }
  });

  it('leaves out a node its rules hide, and the nodes under it', () => {
    const record = buildRecord(
      input({
        screen: { ...input().screen, document: leafDoc('s', [w('a', 'group', [w('b')]), w('c')]) },
        nodes: [
          node('#a', [], {
            type: 'group',
            visible: false,
            draws: false,
            rules: [{ prop: 'visible', arm: 1 }],
          }),
          node('#b', [ch('SR:X')], { parent: '#a', draws: false }),
          node('#c'),
        ],
      })
    );
    expectValid(record);
    expect(record.widgets.map((x) => x.key)).toEqual(['#c']);
  });

  it('writes non-finite numbers as strings', () => {
    const values: Record<string, number> = { N: Number.NaN, P: Infinity, M: -Infinity };
    const record = buildRecord(
      input({
        nodes: [node('#a', [ch('N'), ch('P'), ch('M')])],
        channel: (n) => data(values[n]!, { lowerLimit: -Infinity, upperLimit: Number.NaN }),
        baseline: (n) => ({ value: values[n] }),
        writes: [
          {
            time: '2026-12-21T10:01:00.000Z',
            channel: 'N',
            old: Number.NaN,
            value: 1,
            outcome: 'confirmed',
          },
        ],
      })
    );
    expectValid(record);
    expect(only(record, '#a', 'N')).toMatchObject({
      raw: 'NaN',
      opened: 'NaN',
      limits: { low: '-Infinity', high: 'NaN' },
    });
    expect(only(record, '#a', 'P').raw).toBe('Infinity');
    expect(only(record, '#a', 'M').raw).toBe('-Infinity');
    expect(record.writes[0]!.old).toBe('NaN');
  });

  it('builds a headless record with opened equal to raw and no writes', () => {
    const record = buildRecord(
      input({
        origin: 'headless',
        nodes: [node('#a', [ch('SR:X'), ch('SR:S')])],
        channel: (n) => (n === 'SR:X' ? data(7.25) : data('on', { valueKind: 'string' })),
        baseline: () => ({ value: 1 }),
        writes: [
          {
            time: '2026-12-21T10:01:00.000Z',
            channel: 'SR:X',
            old: 1,
            value: 7.25,
            outcome: 'confirmed',
          },
        ],
      })
    );
    expectValid(record);
    expect(record.origin).toBe('headless');
    expect(record.writes).toEqual([]);
    for (const c of record.widgets[0]!.channels) expect(c.opened).toEqual(c.raw);
  });

  it('marks a screen still loading as unfinished, with no widgets', () => {
    const record = buildRecord(
      input({
        screenStatus: 'loading',
        screen: { ...input().screen, document: null },
        nodes: [node('#a', [ch('SR:X')], { tab: 0 })],
        channel: () => data(1),
      })
    );
    expectValid(record);
    expect(record.status).toBe('unfinished');
    expect(record.widgets).toEqual([]);
    expect(record.view).toEqual({ tabs: {} });
    expect(record.screen.title).toBeNull();
    expect(record.screen.source).toBeNull();
  });

  it('keeps the last binding while the link is down', () => {
    const record = buildRecord(
      input({ badge: { label: 'Prod', binding: null, link: 'down', lastBinding: 'prod-2' } })
    );
    expectValid(record);
    expect(record.target).toEqual({ label: 'Prod', binding: 'prod-2' });
    expect(buildRecord(input({ badge: null })).target).toBeNull();
    expect(
      buildRecord(input({ badge: { label: 'L', binding: 'b1', link: 'up', lastBinding: 'b0' } }))
        .target
    ).toEqual({ label: 'L', binding: 'b1' });
  });

  it('never carries a write password or a staged value', () => {
    const doc = leafDoc('s', [
      w('a', 'text-input', undefined, { pv: 'SR:SP', writePassword: 'hunter2-secret' }),
    ]);
    const record = buildRecord(
      input({
        screen: { ...input().screen, document: doc },
        nodes: [
          node('#a', [ch('SR:SP', 'setpoint')], {
            type: 'text-input',
            password: true,
            display: { 'SR:SP': '1.00' },
          }),
        ],
        channel: () => data(1, { displayValue: '1' }),
        baseline: () => ({ value: 1 }),
      })
    );
    expectValid(record);
    const text = JSON.stringify(record);
    expect(text).not.toContain('hunter2-secret');
    expect(text).not.toMatch(/password/i);
    expect(text).not.toMatch(/staged/i);
    // The display is the widget's formatting of the channel's value.
    expect(only(record, '#a', 'SR:SP').display).toBe('1.00');
  });

  it('lists the active page of every mounted tab container', () => {
    const record = buildRecord(
      input({
        nodes: [node('#a', [], { type: 'tabs', tab: 2 }), node('#b', [], { type: 'tabs', tab: 0 })],
      })
    );
    expectValid(record);
    expect(record.view).toEqual({ tabs: { '#a': 2, '#b': 0 } });
  });
});

// ── Built from a rendered screen ─────────────────────────────────────────────

describe('buildRecord over a rendered screen', () => {
  let service: MockPVService;

  beforeAll(() => {
    registerBuiltinWidgets();
  });

  beforeEach(() => {
    service = new MockPVService();
    service.connect();
  });

  afterEach(() => {
    cleanup();
    service.disconnect();
  });

  function show(
    doc: ScreenJSON,
    registry: LiveRegistry,
    resolveScreen?: (f: string) => Promise<ScreenJSON>
  ) {
    render(
      createElement(PVServiceProvider, {
        service,
        children: createElement(ScreenRenderer, {
          screen: doc,
          liveRegistry: registry,
          resolveScreen,
        }),
      })
    );
  }

  function built(registry: LiveRegistry, doc: ScreenJSON, embeds?: BuildRecordInput['embeds']) {
    return buildRecord(
      input({
        screen: { ...input().screen, document: doc },
        nodes: registry.entries(),
        embeds,
        channel: (n) => service.getSnapshot(n),
      })
    );
  }

  const page = (id: string, text: string): WidgetNode => ({
    ...w(id, 'group', [{ ...w(`${id}-l`, 'text-label'), props: { text } }], {
      layoutMode: 'absolute',
    }),
  });

  it('leaves out the nodes of a tab page that is not showing', () => {
    const doc = leafDoc('s', [
      {
        ...w('tabs', 'tabs', [page('p1', 'First page'), page('p2', 'Second page')], {
          tabs: ['One', 'Two'],
          activeTab: 1,
          tabHeight: 30,
        }),
      },
    ]);
    const registry = new LiveRegistry();
    show(doc, registry);
    expect(dom.getByText('Second page')).toBeTruthy();
    const record = built(registry, doc);
    expectValid(record);
    const keys = record.widgets.map((x) => x.key);
    expect(keys).toContain('#p2-l');
    expect(keys).not.toContain('#p1');
    expect(keys).not.toContain('#p1-l');
    expect(record.view.tabs['#tabs']).toBe(1);
  });

  it('gives an embedded screen the same widget keys on two loads', async () => {
    const child = leafDoc('leaf', [
      w('x', 'text-label', undefined, { text: 'in leaf' }),
      w('y', 'text-label', undefined, { text: 'second' }),
    ]);
    const host = leafDoc('host', [
      w('emb', 'embedded-display', undefined, { file: 'leaf.screen.json' }),
    ]);
    const embeds = { '#emb': { screenRef: 'leaf.screen.json', document: child } };

    const load = async () => {
      const registry = new LiveRegistry();
      const resolveScreen = vi.fn().mockResolvedValue(child);
      show(host, registry, resolveScreen);
      await dom.findByText('second');
      await act(async () => {});
      const record = built(registry, host, embeds);
      cleanup();
      return record;
    };

    const first = await load();
    const second = await load();
    expectValid(first);
    const keys = first.widgets.map((x) => x.key);
    expect(second.widgets.map((x) => x.key)).toEqual(keys);
    const embedded = first.widgets.filter((x) => x.key.startsWith('/'));
    expect(embedded.map((x) => x.nodeId)).toEqual(['leaf-root', 'x', 'y']);
    expect(embedded[0]!.parent).toBe('#emb');
    expect(first.widgets.find((x) => x.key === '#emb')!.screenRef).toBe('leaf.screen.json');
  });
});
