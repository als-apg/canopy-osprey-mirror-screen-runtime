// QuickOpen: the entry list (sub-screen filter, named tool members with their
// collection as meta, no collections when the feature is off), ranking by the
// shared matcher with open tabs first as "Switch to tab" and the cap of 50,
// the combobox/listbox ARIA, Enter, Shift+Enter and the open modifier by the
// row table, the post-open focus into the opened tile with the opener as
// fallback, Esc's focus return (opener, or the tree search from a tool
// frame), the visible button, the document-level primary+K binding, the
// exported openQuickOpen() action, the dock live region's text, and the
// channel group (the library's channel indexes, fetched on the first open).

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';

// Node >= 25 has no usable localStorage without --localstorage-file; the
// shell's theme store reads it at import.
vi.hoisted(() => {
  let usable = false;
  try {
    usable = typeof globalThis.localStorage?.getItem === 'function';
  } catch {
    // Treat a throwing getter as unusable.
  }
  if (usable) return;
  const store = new Map<string, string>();
  const memory = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  };
  for (const target of [globalThis, globalThis.window]) {
    if (target)
      Object.defineProperty(target, 'localStorage', { value: memory, configurable: true });
  }
});

import { resetChannelIndex } from './channelIndexClient.js';
import {
  CHANNELS_GROUP_LABEL,
  QUICK_OPEN_CAP,
  QuickOpen,
  listEntries,
  openQuickOpen,
  quickOpenEntries,
  tabEntries,
} from './QuickOpen.js';
import { tilePanelId } from './dock/useTileFocus.js';
import { dockAnnouncement } from './WorkspacePage.js';
import type { QuickOpenEntry, QuickOpenProps } from './QuickOpen.js';
import type { ManifestScreen } from '../api.js';
import type { SavedView } from './savedViews.js';
import type { Collection } from './useCollections.js';

const css = readFileSync(createRequire(import.meta.url).resolve('./QuickOpen.css'), 'utf8');

function ms(category: string, id: string, title: string, kind = 'ir'): ManifestScreen {
  return { id, title, category, kind, path: `screens/${category}/${id}.screen.json` };
}

const SCREENS: ManifestScreen[] = [
  ms('examples', 'vacuum', 'Vacuum overview'),
  ms('examples', 'bts/magnets', 'BTS magnets'),
  ms('examples', 'embedded/gauge', 'Gauge piece'),
  ms('examples', 'legacy', 'Legacy wrapper', 'wrapper'),
];

const VIEWS: SavedView[] = [
  { id: 'orbit', name: 'Orbit drift', kind: 'trace', query: 'pv=a' },
  { id: 'gone', name: 'Gone tool view', kind: 'nope', query: '' },
];

const RING: Collection = {
  source: 'facility',
  ref: 'facility:ring',
  id: 'ring',
  name: 'Storage ring',
  members: [
    { screen: 'examples/vacuum' },
    { tool: 'trace', query: 'pv=b', name: 'Beam current' },
    { tool: 'trace', query: 'pv=c' },
  ],
  layout: null,
  default: true,
};

function makeCollections(enabled = true) {
  return {
    enabled,
    collections: [RING],
    openMember: vi.fn(),
    openAll: vi.fn(),
  };
}

function setup(overrides: Partial<QuickOpenProps> = {}) {
  const props: QuickOpenProps = {
    screens: SCREENS,
    tools: ['trace'],
    views: VIEWS,
    collections: makeCollections(),
    onOpen: vi.fn(),
    onOpenTool: vi.fn(),
    onNewTool: vi.fn(),
    onOpenView: vi.fn(),
    showSubScreens: false,
    mac: true,
    ...overrides,
  };
  const utils = render(
    <>
      <input id="screen-tree-search" data-testid="tree-search" />
      <input data-testid="other-field" />
      <button type="button">elsewhere</button>
      <QuickOpen {...props} />
    </>
  );
  return { props, ...utils };
}

function trigger() {
  return screen.getByRole('button', { name: /Quick open/ });
}

function openPalette() {
  fireEvent.click(trigger());
  return screen.getByRole('combobox');
}

function options() {
  return within(screen.getByRole('listbox')).queryAllByRole('option');
}

function type(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('quickOpenEntries', () => {
  it('lists collections, named tool members, tools, views and screens', () => {
    const entries = quickOpenEntries({
      screens: SCREENS,
      tools: ['trace'],
      views: VIEWS,
      collections: [RING],
      showSubScreens: false,
    });
    expect(entries.map((e) => [e.kind, e.label, e.meta])).toEqual([
      ['collection', 'Storage ring', 'Facility collection'],
      ['member', 'Beam current', 'Storage ring'],
      ['tool', 'Data Browser (Trace)', 'Tool'],
      ['view', 'Orbit drift', 'Data Browser view'],
      ['screen', 'BTS magnets', 'bts/magnets'],
      ['screen', 'Vacuum overview', 'vacuum'],
    ]);
  });

  it('shows sub-screens only with the toggle on, and never non-IR screens', () => {
    const entries = quickOpenEntries({ screens: SCREENS, tools: [], showSubScreens: true });
    expect(entries.map((e) => e.label)).toEqual(['BTS magnets', 'Gauge piece', 'Vacuum overview']);
  });

  it('leaves out collection entries without collections, and members of unserved tools', () => {
    expect(
      quickOpenEntries({
        screens: null,
        tools: [],
        collections: [RING],
        showSubScreens: false,
      }).map((e) => e.kind)
    ).toEqual(['collection']);
    expect(
      quickOpenEntries({ screens: null, tools: ['trace'], showSubScreens: false })
    ).toHaveLength(1);
  });
});

describe('ranking', () => {
  const entry = (label: string): QuickOpenEntry => ({
    id: label,
    kind: 'tool',
    tool: 'trace',
    label,
    meta: '',
  });
  const rank = (entries: QuickOpenEntry[], query: string) =>
    listEntries([], entries, query).map((e) => e.label);

  it('matches every query word as a word prefix, label matches first', () => {
    expect(rank([entry('Sorbet'), entry('Beam orbit'), entry('Orbit'), entry('x')], 'orb')).toEqual(
      ['Orbit', 'Beam orbit']
    );
    expect(rank([entry('GTLView'), entry('Vacuum')], 'gtl view')).toEqual(['GTLView']);
    expect(rank([entry('GTLView'), entry('Vacuum')], 'view')).toEqual(['GTLView']);
  });

  it('lists everything on a blank query and caps at 50', () => {
    const many = Array.from({ length: 80 }, (_, i) => entry(`Screen ${i}`));
    expect(QUICK_OPEN_CAP).toBe(50);
    expect(listEntries([], many, '')).toHaveLength(50);
    expect(listEntries([], many, '  ')).toHaveLength(50);
    expect(listEntries([], many, 'screen')).toHaveLength(50);
  });

  it('matches a screen on its id and its category/id path', () => {
    const entries = quickOpenEntries({
      screens: [...SCREENS, ms('sr', 'overview', 'Storage ring')],
      tools: [],
      showSubScreens: false,
    });
    expect(rank(entries, 'bts mag')).toEqual(['BTS magnets']);
    expect(rank(entries, 'sr overview')).toEqual(['Storage ring']);
  });

  it('lists matching open tabs first, then the other matches', () => {
    const tabs = tabEntries([
      { key: 'examples/vacuum', title: 'Vacuum overview' },
      { key: '@trace', title: 'Data Browser' },
    ]);
    const entries = quickOpenEntries({ screens: SCREENS, tools: ['trace'], showSubScreens: false });
    expect(listEntries(tabs, entries, 'vac').map((e) => [e.kind, e.label])).toEqual([
      ['tab', 'Vacuum overview'],
      ['screen', 'Vacuum overview'],
    ]);
    expect(
      listEntries(tabs, entries, '')
        .slice(0, 3)
        .map((e) => e.kind)
    ).toEqual(['tab', 'tab', 'tool']);
  });
});

describe('the dialog', () => {
  it('has a visible "Quick open (⌘K)" button and a combobox over a listbox', () => {
    setup();
    expect(trigger().textContent).toBe('Quick open (⌘K)');
    const input = openPalette();
    expect(screen.getByRole('dialog', { name: 'Quick open' })).toBeTruthy();
    expect(input.tagName).toBe('INPUT');
    expect(input.getAttribute('aria-controls')).toBe(screen.getByRole('listbox').id);
    expect(document.activeElement).toBe(input);
    const first = options()[0];
    expect(input.getAttribute('aria-activedescendant')).toBe(first.id);
    expect(first.getAttribute('aria-selected')).toBe('true');
  });

  it('labels the button Ctrl+K off macOS', () => {
    setup({ mac: false });
    expect(trigger().textContent).toBe('Quick open (Ctrl+K)');
  });

  it('moves the active option with the arrows', () => {
    setup();
    const input = openPalette();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[1].id);
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    const list = options();
    expect(input.getAttribute('aria-activedescendant')).toBe(list[list.length - 1].id);
  });

  it('filters as the user types and shows a named member with its collection', () => {
    setup();
    const input = openPalette();
    type(input, 'beam');
    const list = options();
    expect(list).toHaveLength(1);
    expect(list[0].textContent).toBe('Beam currentStorage ring');
  });

  it('omits collection entries when the feature is off', () => {
    setup({ collections: makeCollections(false) });
    openPalette();
    const kinds = options().map((o) => o.getAttribute('data-kind'));
    expect(kinds).not.toContain('collection');
    expect(kinds).not.toContain('member');
  });
});

describe('Enter and Shift+Enter (the row table)', () => {
  function choose(label: string, shiftKey: boolean, overrides: Partial<QuickOpenProps> = {}) {
    const result = setup(overrides);
    const input = openPalette();
    type(input, label);
    fireEvent.keyDown(input, { key: 'Enter', shiftKey });
    return result.props;
  }

  it('the open modifier opens a new tab like Shift (⌘ on macOS, Ctrl elsewhere)', () => {
    let { props } = setup();
    let input = openPalette();
    type(input, 'Vacuum overview');
    fireEvent.keyDown(input, { key: 'Enter', metaKey: true });
    expect(props.collections!.openMember).toHaveBeenCalledWith(
      { screen: 'examples/vacuum' },
      { newTab: true }
    );
    cleanup();
    ({ props } = setup({ collections: undefined }));
    input = openPalette();
    type(input, 'Vacuum overview');
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(props.onOpen).toHaveBeenCalledWith('examples/vacuum', 'replace');
    cleanup();
    ({ props } = setup({ collections: undefined, mac: false }));
    input = openPalette();
    type(input, 'Vacuum overview');
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(props.onOpen).toHaveBeenCalledWith('examples/vacuum', 'append');
    cleanup();
    ({ props } = setup({ collections: undefined, mac: false }));
    input = openPalette();
    type(input, 'Vacuum overview');
    fireEvent.click(options()[0], { ctrlKey: true });
    expect(props.onOpen).toHaveBeenCalledWith('examples/vacuum', 'append');
  });

  it('opens a screen through openMember (replace / new tab)', () => {
    let props = choose('Vacuum overview', false);
    expect(props.collections!.openMember).toHaveBeenCalledWith({ screen: 'examples/vacuum' }, {});
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    props = choose('Vacuum overview', true);
    expect(props.collections!.openMember).toHaveBeenCalledWith(
      { screen: 'examples/vacuum' },
      { newTab: true }
    );
  });

  it('opens a screen through onOpen when the feature is off', () => {
    let props = choose('Vacuum overview', false, { collections: makeCollections(false) });
    expect(props.onOpen).toHaveBeenCalledWith('examples/vacuum', 'replace');
    cleanup();
    props = choose('Vacuum overview', true, { collections: undefined });
    expect(props.onOpen).toHaveBeenCalledWith('examples/vacuum', 'append');
  });

  it('opens a tool (bare member) or a new instance', () => {
    let props = choose('Data Browser', false);
    expect(props.collections!.openMember).toHaveBeenCalledWith({ tool: 'trace' }, {});
    cleanup();
    props = choose('Data Browser', true, { collections: undefined });
    expect(props.onNewTool).toHaveBeenCalledWith('trace');
    cleanup();
    props = choose('Data Browser', false, { collections: undefined });
    expect(props.onOpenTool).toHaveBeenCalledWith('trace');
  });

  it('opens a named tool member through openMember', () => {
    let props = choose('Beam current', false);
    expect(props.collections!.openMember).toHaveBeenCalledWith(RING.members[1], {});
    cleanup();
    props = choose('Beam current', true);
    expect(props.collections!.openMember).toHaveBeenCalledWith(RING.members[1], { newTab: true });
  });

  it('opens a saved view with openView / openView(newTab)', () => {
    let props = choose('Orbit drift', false);
    expect(props.onOpenView).toHaveBeenCalledWith(VIEWS[0], false);
    cleanup();
    props = choose('Orbit drift', true);
    expect(props.onOpenView).toHaveBeenCalledWith(VIEWS[0], true);
  });

  it('runs Open all for a collection either way', () => {
    let props = choose('Storage ring', false);
    expect(props.collections!.openAll).toHaveBeenCalledWith(RING);
    cleanup();
    props = choose('Storage ring', true);
    expect(props.collections!.openAll).toHaveBeenCalledWith(RING);
    expect(props.collections!.openMember).not.toHaveBeenCalled();
  });

  it('a click and a Shift+click follow the same table', () => {
    const { props } = setup();
    let input = openPalette();
    type(input, 'Orbit');
    fireEvent.click(options()[0], { shiftKey: true });
    expect(props.onOpenView).toHaveBeenCalledWith(VIEWS[0], true);
    input = openPalette();
    type(input, 'Orbit');
    fireEvent.click(options()[0]);
    expect(props.onOpenView).toHaveBeenLastCalledWith(VIEWS[0], false);
  });
});

describe('Switch to tab', () => {
  const TABS = [
    { key: 'examples/vacuum', title: 'Vacuum overview' },
    { key: '@trace', title: 'Data Browser' },
  ];

  it('lists the open tabs first and focuses the chosen one', () => {
    const onFocusTab = vi.fn();
    const { props } = setup({ tabs: TABS, activeKey: '@trace', onFocusTab });
    const input = openPalette();
    expect(options()[0].textContent).toBe('Switch to tab · Vacuum overviewOpen tab');
    expect(options()[1].textContent).toBe('Switch to tab · Data BrowserOpen tab');
    type(input, 'vacuum');
    expect(options().map((o) => o.getAttribute('data-kind'))).toEqual(['tab', 'screen']);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onFocusTab).toHaveBeenCalledWith('examples/vacuum');
    expect(props.collections!.openMember).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('post-open focus', () => {
  afterEach(() => {
    for (const el of document.querySelectorAll('[id^="canopy-tile-panel-"]')) el.remove();
  });

  function tile(key: string, placed = true) {
    const root = document.createElement('div');
    root.id = tilePanelId(key);
    root.tabIndex = -1;
    if (!placed) root.dataset.placed = 'false';
    document.body.appendChild(root);
    return root;
  }

  // The same tree as setup()'s, so the rerender keeps the mounted palette.
  function renderAt(activeKey: string | null, props: QuickOpenProps) {
    return (
      <>
        <input id="screen-tree-search" data-testid="tree-search" />
        <input data-testid="other-field" />
        <button type="button">elsewhere</button>
        <QuickOpen {...props} activeKey={activeKey} />
      </>
    );
  }

  it('focuses the opened tile once the active tab changes, not the opener', () => {
    vi.useFakeTimers();
    const opened = tile('examples/vacuum');
    const { props, rerender } = setup({ activeKey: '@trace' });
    trigger().focus();
    const input = openPalette();
    type(input, 'Vacuum overview');
    fireEvent.keyDown(input, { key: 'Enter' });
    rerender(renderAt('examples/vacuum', props));
    act(() => vi.runAllTimers());
    expect(document.activeElement).toBe(opened);
  });

  it('focuses the active tile when the active tab does not change', () => {
    vi.useFakeTimers();
    const same = tile('examples/vacuum');
    setup({ activeKey: 'examples/vacuum' });
    const input = openPalette();
    type(input, 'Vacuum overview');
    fireEvent.keyDown(input, { key: 'Enter' });
    act(() => vi.runAllTimers());
    expect(document.activeElement).toBe(same);
  });

  it('focuses the tile of a switched-to tab', () => {
    vi.useFakeTimers();
    const target = tile('examples/vacuum');
    setup({
      tabs: [{ key: 'examples/vacuum', title: 'Vacuum overview' }],
      activeKey: 'examples/vacuum',
      onFocusTab: vi.fn(),
    });
    const input = openPalette();
    fireEvent.keyDown(input, { key: 'Enter' });
    act(() => vi.runAllTimers());
    expect(document.activeElement).toBe(target);
  });

  it('falls back to the opener when the opened tile is not shown', () => {
    vi.useFakeTimers();
    tile('examples/vacuum', false);
    const { props, rerender } = setup({ activeKey: '@trace' });
    trigger().focus();
    const input = openPalette();
    type(input, 'Vacuum overview');
    fireEvent.keyDown(input, { key: 'Enter' });
    rerender(renderAt('examples/vacuum', props));
    act(() => vi.runAllTimers());
    expect(document.activeElement).toBe(trigger());
  });
});

describe('the dock live region', () => {
  const titles: Record<string, string> = { '@trace': 'Data Browser', 'gtb/GTLView': 'GTLView' };
  const titleOf = (key: string) => titles[key] ?? key;
  const say = (kind: string, id: string, open: string[]) =>
    dockAnnouncement({ kind, panel: { id } }, open, titleOf);

  it('never says "<open tab> closed" across open, close and reopen', () => {
    // open GTLView: the open path re-places Data Browser
    expect(say('open', 'gtb/GTLView', ['@trace', 'gtb/GTLView'])).toBe('GTLView opened');
    expect(say('close', '@trace', ['@trace', 'gtb/GTLView'])).toBeNull();
    // close GTLView
    expect(say('close', 'gtb/GTLView', ['@trace'])).toBe('GTLView closed');
    // reopen GTLView
    expect(say('open', 'gtb/GTLView', ['@trace', 'gtb/GTLView'])).toBe('GTLView opened');
    expect(say('close', '@trace', ['@trace', 'gtb/GTLView'])).toBeNull();
  });

  it('keeps the default for other events', () => {
    expect(say('maximize', '@trace', ['@trace'])).toBeUndefined();
  });
});

describe('Esc and focus return', () => {
  it('returns focus to the opener', () => {
    vi.useFakeTimers();
    setup();
    trigger().focus();
    const input = openPalette();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => vi.runAllTimers());
    expect(document.activeElement).toBe(trigger());
  });

  it('returns focus to the tree search when the opener was a tool frame', () => {
    vi.useFakeTimers();
    setup();
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    act(() => {
      expect(openQuickOpen(frame)).toBe(true);
    });
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    act(() => vi.runAllTimers());
    expect(document.activeElement).toBe(screen.getByTestId('tree-search'));
    frame.remove();
  });

  it('openQuickOpen() is false with no palette mounted', () => {
    expect(openQuickOpen()).toBe(false);
  });
});

describe('on every screen (the sidebar\u2019s All screens)', () => {
  it('lists the screens alone, no open tab, and searches them', () => {
    setup({ tabs: [{ key: 'examples/legacy', title: 'Legacy wrapper' }] });
    act(() => {
      expect(openQuickOpen(trigger(), { scope: 'screens' })).toBe(true);
    });
    const input = screen.getByRole('combobox');
    expect(input.getAttribute('placeholder')).toBe('Search every screen');
    expect(options().map((option) => option.dataset.kind)).toEqual(['screen', 'screen']);
    type(input, 'bts');
    expect(options().map((option) => option.textContent)).toEqual(['BTS magnetsbts/magnets']);
  });

  it('lists everything again when opened the usual way', () => {
    setup({ tabs: [{ key: 'examples/legacy', title: 'Legacy wrapper' }] });
    act(() => {
      openQuickOpen(trigger(), { scope: 'screens' });
    });
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    openPalette();
    expect(options()[0]!.dataset.kind).toBe('tab');
    expect(new Set(options().map((option) => option.dataset.kind)).size).toBeGreaterThan(2);
  });
});

describe('channels', () => {
  const BASE = 'http://viewer.test/x/drafts';
  const LIBRARY: ManifestScreen[] = [
    ms('library', 'gen/ring/qf1', 'Quadrupole QF1'),
    ms('library', 'gen/ring/sector-1', 'Sector 1'),
    ms('library', 'gen/ring/rf', 'RF cavity'),
    ms('examples', 'vacuum', 'Vacuum overview'),
  ];
  const INDEX = {
    version: 1,
    screens: ['ring/qf1', 'ring/sector-1', 'ring/gone', 'ring/rf'],
    channels: {
      'AR01:QF1:Current': [0, 1],
      'AR01:QF1:Setpoint': [0],
      'qf1:cur': [2, 1],
      'QF1:Cur': [0],
      'AR01:RF:Power': [3],
      'Sector1:Temp': [1],
    },
  };

  function stubFetch(index: unknown = INDEX) {
    const fetch = vi.fn(async (url: string) =>
      url === `${BASE}/library/screens/gen/channel-index.json`
        ? new Response(JSON.stringify(index))
        : new Response('not found', { status: 404 })
    );
    vi.stubGlobal('fetch', fetch);
    return fetch;
  }

  /** Lets the index load and the channel search's task run. */
  async function settle() {
    for (let i = 0; i < 3; i++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    }
  }

  const group = () => screen.queryByRole('group', { name: CHANNELS_GROUP_LABEL });
  const hits = () => within(group()!).getAllByRole('option');

  afterEach(() => {
    resetChannelIndex();
    vi.unstubAllGlobals();
  });

  it('fetches nothing until the first open, then each folder once', async () => {
    const fetch = stubFetch();
    setup({ screens: LIBRARY, screensBaseUrl: BASE });
    expect(fetch).not.toHaveBeenCalled();
    let input = openPalette();
    await settle();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      `${BASE}/library/screens/gen/channel-index.json`,
    ]);
    fireEvent.keyDown(input, { key: 'Escape' });
    input = openPalette();
    type(input, 'qf1');
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(group()).not.toBeNull();
  });

  it('lists up to 20 channel hits under the screen hits, exact and prefix first', async () => {
    stubFetch();
    setup({ screens: LIBRARY, screensBaseUrl: BASE });
    const input = openPalette();
    await settle();
    type(input, 'QF1:cur');
    await settle();
    const all = options();
    const channels = hits();
    // The group comes after every other option.
    expect(all.slice(-channels.length)).toEqual(channels);
    expect(channels.map((option) => option.dataset.kind)).toEqual([
      'channel',
      'channel',
      'channel',
    ]);
    // Exact (case-insensitive) names first, in index order; then the rest.
    expect(
      channels.map((option) => option.querySelector('.quick-open__channel')!.textContent)
    ).toEqual(['qf1:cur', 'QF1:Cur', 'AR01:QF1:Current']);
    // "ring/gone" is not in the manifest: the next screen of the channel opens.
    expect(
      channels.map((option) => option.querySelector('.canopy-row__meta')!.textContent)
    ).toEqual(['Sector 1', 'Quadrupole QF1', 'Quadrupole QF1']);
    expect(channels[2]!.querySelector('mark')!.textContent).toBe('QF1:Cur');
    expect(channels[2]!.querySelector('.quick-open__channel')!.firstChild!.textContent).toBe(
      'AR01:'
    );
  });

  it('searches no channel under 3 characters', async () => {
    stubFetch();
    setup({ screens: LIBRARY, screensBaseUrl: BASE });
    const input = openPalette();
    await settle();
    type(input, 'qf');
    await settle();
    expect(group()).toBeNull();
    type(input, 'RF:p');
    await settle();
    expect(hits().map((option) => option.textContent)).toEqual(['AR01:RF:PowerRF cavity']);
  });

  it('Enter on a channel hit opens its screen, with the modifiers of a screen hit', async () => {
    stubFetch();
    const { props } = setup({ screens: LIBRARY, screensBaseUrl: BASE, collections: undefined });
    let input = openPalette();
    await settle();
    type(input, 'ar01:rf');
    await settle();
    expect(input.getAttribute('aria-activedescendant')).toBe(hits()[0]!.id);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(props.onOpen).toHaveBeenCalledWith('library/gen/ring/rf', 'replace');
    input = openPalette();
    type(input, 'ar01:rf');
    await settle();
    fireEvent.keyDown(input, { key: 'Enter', metaKey: true });
    expect(props.onOpen).toHaveBeenLastCalledWith('library/gen/ring/rf', 'append');
  });

  it('the arrows reach the channel hits after the other options', async () => {
    stubFetch();
    setup({ screens: LIBRARY, screensBaseUrl: BASE });
    const input = openPalette();
    await settle();
    type(input, 'sector');
    await settle();
    const before = options().length - hits().length;
    expect(before).toBeGreaterThan(0);
    for (let i = 0; i < before; i++) fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-activedescendant')).toBe(hits()[0]!.id);
    fireEvent.keyDown(input, { key: 'End' });
    expect(input.getAttribute('aria-activedescendant')).toBe(hits().at(-1)!.id);
    type(input, 'Setpoint');
    await settle();
    expect(options().map((option) => option.dataset.kind)).toEqual(['channel']);
    expect(input.getAttribute('aria-activedescendant')).toBe(hits()[0]!.id);
  });

  it('shows no channel group on every screen', async () => {
    stubFetch();
    setup({ screens: LIBRARY, screensBaseUrl: BASE });
    act(() => {
      openQuickOpen(trigger(), { scope: 'screens' });
    });
    await settle();
    type(screen.getByRole('combobox'), 'qf1:cur');
    await settle();
    expect(group()).toBeNull();
  });

  it('a folder without an index, or with a malformed one, leaves the screen hits alone', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      stubFetch({ version: 2, screens: [], channels: {} });
      setup({ screens: LIBRARY, screensBaseUrl: BASE });
      const input = openPalette();
      await settle();
      type(input, 'Quadrupole');
      await settle();
      expect(group()).toBeNull();
      expect(options().map((option) => option.dataset.kind)).toEqual(['screen']);
      expect(info).toHaveBeenCalledTimes(1);
    } finally {
      info.mockRestore();
    }
  });

  describe('where the screens are (pages)', () => {
    const PLACED: ManifestScreen[] = [
      ms('library', 'gen/card/qf1', 'Quadrupole QF1'),
      ms('library', 'gen/card/qf1-channels', 'Quadrupole QF1'),
      ms('library', 'gen/card/qf1-3', 'Quadrupole QF1'),
      ms('library', 'gen/card/qf1-3-channels', 'Quadrupole QF1'),
      ms('library', 'gen/ring/rf', 'RF cavity'),
    ];
    const PAGED = {
      version: 1,
      screens: ['card/qf1-channels', 'card/qf1-3-channels'],
      channels: { 'AR01:QF1:Current': [0], 'AR03:QF1:Current': [1] },
      pages: {
        'card/qf1': [['Accumulator ring', 'AR01'], 'Operate', null],
        'card/qf1-channels': [['Accumulator ring', 'AR01'], 'Channels', 'card/qf1'],
        'card/qf1-3': [['Accumulator ring', 'AR03'], 'Operate', null],
        'card/qf1-3-channels': [['Accumulator ring', 'AR03'], 'Channels', 'card/qf1-3'],
      },
    };
    const where = (option: HTMLElement) =>
      option.querySelector('.quick-open__where')?.textContent ?? null;

    it('lists a thing once, as its first tab, with where it is in place of its id', async () => {
      stubFetch(PAGED);
      setup({ screens: PLACED, screensBaseUrl: BASE });
      const input = openPalette();
      type(input, 'Quadrupole');
      // Before the index is in, every screen is listed, with its id.
      expect(options().map((option) => option.textContent)).toEqual([
        'Quadrupole QF1gen/card/qf1',
        'Quadrupole QF1gen/card/qf1-3',
        'Quadrupole QF1gen/card/qf1-3-channels',
        'Quadrupole QF1gen/card/qf1-channels',
      ]);
      await settle();
      const rows = options();
      expect(rows.map((option) => option.id)).toEqual([
        expect.stringContaining(encodeURIComponent('screen:library/gen/card/qf1')),
        expect.stringContaining(encodeURIComponent('screen:library/gen/card/qf1-3')),
      ]);
      expect(rows.map(where)).toEqual(['Accumulator ring › AR01', 'Accumulator ring › AR03']);
      expect(rows.map((option) => option.textContent)).toEqual([
        'Quadrupole QF1Accumulator ring › AR01',
        'Quadrupole QF1Accumulator ring › AR03',
      ]);
    });

    it('matches the labels of where a screen is: "qf1 ar03" ranks that one first', async () => {
      stubFetch(PAGED);
      const { props } = setup({ screens: PLACED, screensBaseUrl: BASE, collections: undefined });
      const input = openPalette();
      await settle();
      type(input, 'qf1 ar03');
      await settle();
      const screens = options().filter((option) => option.dataset.kind === 'screen');
      expect(screens.map(where)).toEqual(['Accumulator ring › AR03']);
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(props.onOpen).toHaveBeenCalledWith('library/gen/card/qf1-3', 'replace');
    });

    it('finds a later tab by its title and its id, as its page’s first tab', async () => {
      stubFetch(PAGED);
      const screens = PLACED.map((entry) =>
        entry.id === 'gen/card/qf1-3-channels' ? { ...entry, title: 'Magnet current list' } : entry
      );
      const { props } = setup({ screens, screensBaseUrl: BASE, collections: undefined });
      const input = openPalette();
      await settle();
      for (const query of ['Magnet current list', 'library card qf1 3 channels']) {
        type(input, query);
        await settle();
        const found = options().filter((option) => option.dataset.kind === 'screen');
        expect(found.map(where)).toEqual(['Accumulator ring › AR03']);
      }
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(props.onOpen).toHaveBeenCalledWith('library/gen/card/qf1-3', 'replace');
    });

    it('a channel hit shows where its screen is and opens the screen the index names', async () => {
      stubFetch(PAGED);
      const { props } = setup({ screens: PLACED, screensBaseUrl: BASE, collections: undefined });
      const input = openPalette();
      await settle();
      type(input, 'AR03:QF1');
      await settle();
      const [hit] = hits();
      expect(hit!.querySelector('.canopy-row__meta')!.textContent).toBe('Quadrupole QF1');
      expect(where(hit!)).toBe('Accumulator ring › AR03');
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(props.onOpen).toHaveBeenCalledWith('library/gen/card/qf1-3-channels', 'replace');
    });

    it('lists equal matches by where (numbers by value), then title, then id', async () => {
      const order = [1, 6, 7, 8, 9, 10, 2, 11, 12, 3, 4, 5];
      const sectors: ManifestScreen[] = [
        ...order.map((n) => ms('library', `gen/card/qf1-s${n}`, 'Quadrupole QF1')),
        ms('library', 'gen/card/qd1-s2', 'Quadrupole QD1'),
        ms('library', 'gen/card/qf1-b', 'Quadrupole QF1'),
        ms('library', 'gen/card/qf1-a', 'Quadrupole QF1'),
      ];
      const pages: Record<string, unknown> = {
        'card/qd1-s2': [['Accumulator ring', 'Sector 2'], null, null],
        'card/qf1-a': [[], null, null],
        'card/qf1-b': [[], null, null],
      };
      for (const n of order)
        pages[`card/qf1-s${n}`] = [['Accumulator ring', `Sector ${n}`], null, null];
      stubFetch({ version: 1, screens: ['card/qf1-s1'], channels: { X: [0] }, pages });
      setup({ screens: sectors, screensBaseUrl: BASE });
      const input = openPalette();
      await settle();
      type(input, 'qf1');
      await settle();
      const expected = [
        'gen/card/qf1-a',
        'gen/card/qf1-b',
        ...Array.from({ length: 12 }, (_, i) => `gen/card/qf1-s${i + 1}`),
      ];
      const ids = () =>
        options()
          .filter((option) => option.dataset.kind === 'screen')
          .map((option) => decodeURIComponent(option.id).replace(/^.*screen:library\//, ''));
      expect(ids()).toEqual(expected);
      // All screens lists in the same order, QD1 by its place among them.
      fireEvent.keyDown(input, { key: 'Escape' });
      act(() => {
        openQuickOpen(trigger(), { scope: 'screens' });
      });
      expect(ids()).toEqual([
        'gen/card/qf1-a',
        'gen/card/qf1-b',
        'gen/card/qf1-s1',
        'gen/card/qd1-s2',
        ...expected.slice(3),
      ]);
    });

    it('applies on every screen (All screens) too', async () => {
      stubFetch(PAGED);
      setup({ screens: PLACED, screensBaseUrl: BASE });
      act(() => {
        openQuickOpen(trigger(), { scope: 'screens' });
      });
      await settle();
      expect(options().map(where)).toEqual([
        null,
        'Accumulator ring › AR01',
        'Accumulator ring › AR03',
      ]);
    });
  });
});

describe('primary+K', () => {
  it('opens the palette from the document', () => {
    setup();
    const event = new KeyboardEvent('keydown', {
      key: 'k',
      code: 'KeyK',
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      screen.getByRole('button', { name: 'elsewhere' }).dispatchEvent(event);
    });
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(event.defaultPrevented).toBe(true);
  });

  it('opens from the tree search but not from another editable field', () => {
    setup();
    fireEvent.keyDown(screen.getByTestId('other-field'), { key: 'k', code: 'KeyK', metaKey: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.keyDown(screen.getByTestId('tree-search'), { key: 'k', code: 'KeyK', metaKey: true });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('ignores Ctrl+K on macOS and Shift or Alt combos', () => {
    setup();
    const body = document.body;
    fireEvent.keyDown(body, { key: 'k', code: 'KeyK', ctrlKey: true });
    fireEvent.keyDown(body, { key: 'K', code: 'KeyK', metaKey: true, shiftKey: true });
    fireEvent.keyDown(body, { key: 'k', code: 'KeyK', metaKey: true, altKey: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.keyDown(body, { key: 'k', code: 'KeyK', metaKey: true });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('uses Ctrl off macOS', () => {
    setup({ mac: false });
    fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK', ctrlKey: true });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('stylesheet', () => {
  it('takes font sizes from the contract type scale only', () => {
    const sizes = [...css.matchAll(/font-size\s*:\s*([^;]+);/g)].map((m) => m[1].trim());
    expect(sizes.length).toBeGreaterThan(0);
    for (const size of sizes) expect(size).toMatch(/^var\(--canopy-text-(md|sm)\)$/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).toContain('.quick-open__option--active');
  });
});
