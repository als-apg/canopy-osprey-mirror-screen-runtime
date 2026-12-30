// The record of a tool tab in the reducer: which loads keep it, what a tab with
// a record and no query counts as, and the query with a channel added.

import { describe, expect, it } from 'vitest';
import { TRACE_QUERY_MAX_BYTES } from '../config.js';
import { memberKey } from './collections.js';
import { stripMembers } from './SaveCollection.js';
import {
  EMPTY_TABS,
  TRACE_KEY,
  instanceShowsMember,
  memberInstance,
  shownQuery,
  tabsReducer,
  withShownQueries,
} from './tabs.js';
import type { TabsAction, TabsState } from './tabs.js';
import { TOOLS, toolKey, toolSpec, withChannels } from './tools.js';

const RECORD = { source: '1-entry-7', show: 'recorded' } as const;
const DEFAULT = 'pv=DEFAULT&range=-1h';

const run = (state: TabsState, ...actions: TabsAction[]): TabsState =>
  actions.reduce(tabsReducer, state);
const opening = (tool: string) => run(EMPTY_TABS, { type: 'openRecord', tool, record: RECORD });
const opened = (tool: string, query: string) =>
  run(opening(tool), {
    type: 'recordOpened',
    key: toolKey(tool),
    record: RECORD,
    query,
    live: false,
    linkable: false,
  });

describe.each(TOOLS.map(({ id }) => id))('a %s tab with a record', (tool) => {
  const key = toolKey(tool);
  const query = 'range=-1h&snap=1';
  const tab = opened(tool, query);
  const changed = `${query}&pv=A`;

  it('keeps it in a load that changes its view, and mounts the frame again', () => {
    const next = run(tab, { type: 'load', key, query: changed, view: null, keepRecord: true });
    // The tool has yet to say whether the changed view has a live curve.
    expect(next.instances[key]).toEqual({ query: changed, view: null, record: RECORD, epoch: 2 });
  });

  it('drops it in a load of another view, by whatever road', () => {
    const plain = (state: TabsState, at = key) => {
      expect(state.instances[at]).toBeDefined();
      expect(state.instances[at]).not.toHaveProperty('record');
      expect(state.instances[at]).not.toHaveProperty('live');
    };
    plain(run(tab, { type: 'load', key, query: changed, view: null }));
    plain(run(tab, { type: 'load', key, query: changed, view: 'v' }));

    // At the cap a saved view and a member load into the tab used last.
    const full = Array.from({ length: 9 }).reduce<TabsState>(
      (state) => run(state, { type: 'newInstance', tool }),
      tab
    );
    const recent = run(full, { type: 'focus', key });
    plain(run(recent, { type: 'openView', tool, query: changed, view: 'v' }));
    const member = run(recent, { type: 'openMember', member: { tool, query: changed } });
    plain(member);
    expect(member.instances[key]).toMatchObject({ query: changed, epoch: 2 });
  });

  it('counts as blank while it has no query, not as the default', () => {
    const blank = opening(tool);
    const shows = (member: { tool: string; query?: string }) =>
      instanceShowsMember(blank, key, memberKey(member), DEFAULT);
    expect(shows({ tool })).toBe(false);
    expect(shows({ tool, query: DEFAULT })).toBe(false);
    expect(shows({ tool, query: '' })).toBe(true);
    expect(memberInstance(blank, tool, memberKey({ tool, query: DEFAULT }), DEFAULT)).toBeNull();

    // So the member with the default query opens beside it.
    const next = run(blank, {
      type: 'openMember',
      member: { tool, query: DEFAULT },
      defaultQuery: DEFAULT,
    });
    expect(next.keys).toEqual([key, toolKey(tool, 2)]);
    expect(next.instances[key]).toEqual(blank.instances[key]);
  });
});

describe('a tab without a record', () => {
  it('gains none from keepRecord', () => {
    const next = run(EMPTY_TABS, {
      type: 'load',
      key: TRACE_KEY,
      query: 'pv=A',
      view: null,
      keepRecord: true,
    });
    expect(next.instances[TRACE_KEY]).toEqual({ query: 'pv=A', view: null, epoch: 1 });
  });

  it('shows the default while it has no query', () => {
    const tab = run(EMPTY_TABS, { type: 'openTool', tool: 'trace' });
    const shows = (query: string) =>
      instanceShowsMember(tab, TRACE_KEY, memberKey({ tool: 'trace', query }), DEFAULT);
    expect(shows(DEFAULT)).toBe(true);
    expect(shows('')).toBe(false);
  });
});

describe('the query an instance shows', () => {
  it('is its own, else the default, which a record rules out', () => {
    expect(shownQuery(undefined, DEFAULT)).toBe(DEFAULT);
    expect(shownQuery({ query: null }, DEFAULT)).toBe(DEFAULT);
    expect(shownQuery({ query: null }, undefined)).toBe('');
    expect(shownQuery({ query: '' }, DEFAULT)).toBe('');
    expect(shownQuery({ query: null, record: RECORD }, DEFAULT)).toBe('');
    expect(shownQuery({ query: 'pv=A', record: RECORD }, DEFAULT)).toBe('pv=A');
  });

  it('is written into a copy only for a tab with a record and no query', () => {
    const plain = run(EMPTY_TABS, { type: 'openTool', tool: 'trace' });
    expect(withShownQueries(plain)).toBe(plain);
    const both = run(plain, { type: 'openRecord', tool: 'waveform', record: RECORD });
    const shown = withShownQueries(both);
    expect(shown.instances['@waveform']).toEqual({ ...both.instances['@waveform'], query: '' });
    expect(shown.instances[TRACE_KEY]).toBe(both.instances[TRACE_KEY]);
    expect(both.instances['@waveform']?.query).toBeNull();
    // So a collection saved now does not name the default for the record's tab.
    const saved = stripMembers(shown, [], [], { toolQuery: () => DEFAULT });
    expect(saved.members).toEqual([
      expect.objectContaining({ tool: 'trace', query: DEFAULT }),
      expect.objectContaining({ tool: 'waveform', query: '' }),
    ]);
    const reported = opened('waveform', 'snap=1');
    expect(withShownQueries(reported)).toBe(reported);
  });
});

describe('a channel added to a reported query', () => {
  const trace = toolSpec('trace')!;
  const correlation = toolSpec('correlation')!;
  const pvs = (n: number) => Array.from({ length: n }, (_, i) => `P${i}`);

  it('leaves every other key as it was, byte for byte', () => {
    const query =
      'pv=SR%3AA&range=custom&from=2026-12-01T00:00:00Z&snap=1&delta=0&plots=%5B%5D&keep=ann';
    expect(withChannels(trace, query, ['SR:B', 'C&D', 'SR:B'])).toBe(`${query}&pv=SR:B&pv=C%26D`);
    expect(withChannels(toolSpec('waveform')!, 'snap=1', ['W'])).toBe('snap=1&pv=W');
    // Without any live channel the settings stay too.
    expect(withChannels(trace, 'range=-6h&grid=1', ['A'])).toBe('range=-6h&grid=1&pv=A');
    expect(withChannels(trace, '', ['A'])).toBe('pv=A');
  });

  it('is not added twice', () => {
    expect(withChannels(trace, 'pv=SR%3AA&snap=1', ['SR:A'])).toBe('pv=SR%3AA&snap=1');
  });

  // As Trace writes it, its structure characters readable.
  const plots = (second: string) =>
    `plots={%22v%22:1,%22plots%22:[{%22range%22:%22-6h%22,%22pvs%22:[${second}],` +
    `%22plot%22:{%22title%22:%22Two%22}},{%22pvs%22:[%22C%22]}],` +
    `%22formulas%22:[{%22plot%22:1,%22expression%22:%22{a}*1.5%22,%22inputs%22:{%22a%22:%22SR:A%22}}]}`;
  const view = (second: string, active: number | string) =>
    `pv=A&range=-1h&plot={%22v%22:1}&${plots(second)}&view=grid&active=${active}&dhide=`;

  it('goes on the plot in front, and leaves everything else as it was, byte for byte', () => {
    const query = view('%22SR:A%22', 1);
    expect(withChannels(trace, query, ['SR:B', 'C&D', 'SR:A', 'SR:B'])).toBe(
      view('%22SR:A%22,%22SR:B%22,%22C%26D%22', 1)
    );
    // The channel of another plot is added too.
    expect(withChannels(trace, query, ['A'])).toBe(view('%22SR:A%22,%22A%22', 1));
    expect(withChannels(trace, view('', 1), ['SR:B'])).toBe(view('%22SR:B%22', 1));
    expect(withChannels(trace, query, ['SR:A'])).toBe(query);
  });

  it.each([0, 3, '', 'x'])('goes on the first plot when that is in front: active=%s', (active) => {
    const query = view('%22SR:A%22', active);
    expect(withChannels(trace, query, ['SR:A'])).toBe(`${query}&pv=SR:A`);
  });

  it('is plotted against the X, which replaces another one in its place', () => {
    expect(withChannels(correlation, 'x=X&fit=1', ['B'], 'X')).toBe('x=X&fit=1&y=B');
    expect(withChannels(correlation, 'n=5&x=OLD&y=A&fit=1', ['B'], 'S:X')).toBe(
      'n=5&x=S:X&y=A&fit=1&y=B'
    );
    expect(withChannels(correlation, 'y=A&fit=1', ['B'], 'X')).toBe('x=X&y=A&fit=1&y=B');
  });

  it('finds no room over the cap of the tool or the size limit', () => {
    const at = (n: number) =>
      pvs(n)
        .map((pv) => `pv=${pv}`)
        .join('&');
    expect(withChannels(trace, at(11), ['NEW'])).toBe(`${at(11)}&pv=NEW`);
    expect(withChannels(trace, at(11), ['NEW', 'NEWER'])).toBeNull();
    expect(withChannels(trace, at(12), ['P3'])).toBe(at(12));
    const long = `snap=1&ann=${'n'.repeat(TRACE_QUERY_MAX_BYTES - 16)}`;
    expect(withChannels(trace, long, ['A'])).toBe(`${long}&pv=A`);
    expect(withChannels(trace, long, ['AB'])).toBeNull();
    const onSecond = `active=1&plots={%22v%22:1,%22plots%22:[{}]}&ann=${'n'.repeat(TRACE_QUERY_MAX_BYTES - 60)}`;
    expect(withChannels(trace, onSecond, ['A'])).toBeNull();
  });

  it('finds no room where the query leaves its channels to the record', () => {
    expect(withChannels(trace, 'range=-1h&keep=m,pv', ['A'])).toBeNull();
    expect(withChannels(trace, 'pv=A&active=1&keep=plots', ['B'])).toBeNull();
    // What is left to the record is not the plot in front.
    expect(withChannels(trace, 'pv=A&active=0&keep=plots', ['B'])).toBe(
      'pv=A&active=0&keep=plots&pv=B'
    );
    const second = 'plots={%22v%22:1,%22plots%22:[{%22pvs%22:[%22B%22]}]}&active=1&keep=pv';
    expect(withChannels(trace, second, ['C'])).toBe(
      'plots={%22v%22:1,%22plots%22:[{%22pvs%22:[%22B%22,%22C%22]}]}&active=1&keep=pv'
    );
    expect(withChannels(correlation, 'fit=1&keep=x', ['A'], 'X')).toBeNull();
    expect(withChannels(correlation, 'x=X&keep=y', ['A'], 'X')).toBeNull();
  });
});
