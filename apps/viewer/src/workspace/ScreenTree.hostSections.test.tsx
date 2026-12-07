// Host sections in the Browse tree: one branch per section the embedding host
// names (config.json `hostSections`), after the collections and before Tools,
// holding what the section's URL answers. The tree renders it as text, opens
// a screen item like a member row and a link item in a new browser tab, and a
// section that cannot be had costs the rest of the tree nothing.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import type { ManifestScreen } from '../api.js';
import type { HostSectionConfig } from '../config.js';
import { resetShowSubScreensStore } from '../screenList.js';
import { NOT_IN_LIBRARY, memberKey } from './collections.js';
import {
  ALL_SCREENS_LABEL,
  HOST_LINK_LABEL,
  HOST_SECTION_EMPTY,
  HOST_SECTION_FAILED,
  HOST_SECTION_LOADING,
  HOST_SECTION_REFRESH,
  RECENT_LABEL,
  SCREENS_LABEL,
  ScreenTree,
  collapsedStorageKey,
  hostBranchId,
} from './ScreenTree.js';
import type { BrowseCollections, ScreenTreeProps, ToolEntry } from './ScreenTree.js';
import type { Collection } from './useCollections.js';
import { EMPTY_STATE } from './useCollections.js';
import { SidebarQueryContext } from './WorkspaceSidebar.js';
import { HOST_SHELL_CAPABILITIES, HostCapabilitiesContext } from './host/hostCapabilities.js';
import { childItems, topItems } from '../test/treeDom.js';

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

const SCREENS: ManifestScreen[] = [
  {
    id: 'sr/overview',
    kind: 'ir',
    title: 'SR Overview',
    category: 'library',
    path: 'screens/library/sr/overview.screen.json',
  },
];

const TOOLS: ToolEntry[] = [
  { id: 'trace', label: 'Data Browser', treeLabel: 'Data Browser (Trace)' },
];

const OPS: Collection = {
  source: 'facility',
  ref: 'facility:ops',
  id: 'ops',
  name: 'Operations',
  members: [{ screen: 'library/sr/overview' }],
  layout: null,
  default: true,
};

const PROPOSALS: HostSectionConfig = {
  id: 'proposals',
  label: 'Proposals',
  url: '/host/proposals',
};
const REVIEWS: HostSectionConfig = { id: 'reviews', label: 'Reviews', url: '/host/reviews' };

function collectionsApi(over: Partial<BrowseCollections> = {}): BrowseCollections {
  return {
    enabled: true,
    shown: [OPS],
    state: EMPTY_STATE,
    recent: [{ screen: 'library/sr/overview' }],
    pinnedKeys: new Set<ReturnType<typeof memberKey>>(),
    openMember: vi.fn(),
    openAll: vi.fn(),
    pin: vi.fn(() => Promise.resolve()),
    unpin: vi.fn(() => Promise.resolve()),
    untick: vi.fn(() => Promise.resolve()),
    remove: vi.fn(() => Promise.resolve({ ok: true as const, missing: false })),
    setRecentHover: vi.fn(),
    ...over,
  };
}

function element(props: Partial<ScreenTreeProps>, query: string | null): ReactElement {
  const tree = <ScreenTree screens={SCREENS} tools={TOOLS} onOpen={() => {}} {...props} />;
  return query === null ? (
    tree
  ) : (
    <HostCapabilitiesContext.Provider value={HOST_SHELL_CAPABILITIES}>
      <SidebarQueryContext.Provider value={query}>{tree}</SidebarQueryContext.Provider>
    </HostCapabilitiesContext.Provider>
  );
}

function topLabels(): string[] {
  return Array.from(
    topItems(),
    (item) => item.querySelector(':scope > .nav-tree__row .nav-tree__label')?.textContent ?? ''
  );
}

function branch(id: string): HTMLElement {
  const el = document.getElementById(`screen-tree-${encodeURIComponent(hostBranchId(id))}`);
  if (!el) throw new Error(`no host section ${id}`);
  return el;
}

function rowOf(item: HTMLElement): HTMLElement {
  return item.querySelector(':scope > .nav-tree__row') as HTMLElement;
}

/** The labels of the rows under a host section. */
function rows(id: string): string[] {
  return childItems(branch(id)).map(
    (item) => item.querySelector('.nav-tree__label')?.textContent ?? ''
  );
}

function row(id: string, label: string): HTMLElement {
  const found = childItems(branch(id)).find(
    (item) => item.querySelector('.nav-tree__label')?.textContent === label
  );
  if (!found) throw new Error(`no row ${label}`);
  return found;
}

/** Answers per path; a path with no answer never settles. */
let answers: Record<string, () => Promise<Response>>;
let fetchImpl: ReturnType<typeof vi.fn>;

function json(body: unknown, status = 200): () => Promise<Response> {
  return () => Promise.resolve(new Response(JSON.stringify(body), { status }));
}

beforeEach(() => {
  localStorage.clear();
  resetShowSubScreensStore();
  answers = {};
  fetchImpl = vi.fn((url: URL) => answers[url.pathname]?.() ?? new Promise<Response>(() => {}));
  vi.stubGlobal('fetch', fetchImpl);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('host sections: placement', () => {
  it('without sections the tree is as it was and nothing is fetched', () => {
    render(element({}, null));
    expect(topLabels()).toEqual(['Drafts', 'Tools', ALL_SCREENS_LABEL]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('standard order: after the collections, before Tools, in the given order', () => {
    render(element({ collections: collectionsApi(), hostSections: [PROPOSALS, REVIEWS] }, null));
    expect(topLabels()).toEqual([
      'Drafts',
      'Pinned',
      RECENT_LABEL,
      'Operations',
      'Proposals',
      'Reviews',
      'Tools',
      ALL_SCREENS_LABEL,
    ]);
  });

  it('compact order: after the collections, before Tools; Recent stays last', () => {
    render(element({ collections: collectionsApi(), hostSections: [REVIEWS, PROPOSALS] }, ''));
    expect(topLabels()).toEqual([
      'Drafts',
      'Operations',
      'Reviews',
      'Proposals',
      'Tools',
      SCREENS_LABEL,
      RECENT_LABEL,
    ]);
  });

  it('is a section heading like its neighbours, named by its label', () => {
    render(element({ hostSections: [PROPOSALS] }, null));
    const item = branch('proposals');
    expect(item.getAttribute('role')).toBe('treeitem');
    expect(item.getAttribute('aria-level')).toBe('1');
    expect(item.getAttribute('aria-expanded')).toBe('true');
    expect(item.dataset.branch).toBe('host');
    expect(item.dataset.hostSection).toBe('proposals');
    expect(rowOf(item).className).toBe(rowOf(topItems()[1]!).className);
    expect(screen.getByRole('treeitem', { name: 'Proposals' })).toBe(item);
  });
});

describe('host sections: states', () => {
  it('loading, then the note and the items', async () => {
    let answer: (response: Response) => void = () => {};
    answers['/host/proposals'] = () => new Promise((resolve) => (answer = resolve));
    render(element({ hostSections: [PROPOSALS] }, null));
    expect(rows('proposals')).toEqual([HOST_SECTION_LOADING]);
    expect(branch('proposals').dataset.hostState).toBe('loading');
    answer(
      new Response(
        JSON.stringify({ items: [{ label: 'A' }, { label: 'B' }], note: '2 waiting for review' })
      )
    );
    await waitFor(() => expect(rows('proposals')).toEqual(['2 waiting for review', 'A', 'B']));
    expect(branch('proposals').dataset.hostState).toBe('ready');
  });

  it('an empty list shows its note', async () => {
    answers['/host/proposals'] = json({ items: [], note: 'Nothing waiting for review' });
    render(element({ hostSections: [PROPOSALS] }, null));
    await waitFor(() => expect(rows('proposals')).toEqual(['Nothing waiting for review']));
  });

  it('an empty list without a note reads "Nothing here"', async () => {
    answers['/host/proposals'] = json({ items: [] });
    render(element({ hostSections: [PROPOSALS] }, null));
    await waitFor(() => expect(rows('proposals')).toEqual([HOST_SECTION_EMPTY]));
    expect(HOST_SECTION_EMPTY).toBe('Nothing here');
  });

  it.each([
    ['a failed request', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['an error status', json({ items: [] }, 503)],
    ['a body of another shape', json(['A'])],
    ['a body that is not JSON', () => Promise.resolve(new Response('<html>Sign in</html>'))],
  ])('%s reads "Could not load" and leaves the rest of the tree alone', async (_name, answer) => {
    answers['/host/proposals'] = answer;
    answers['/host/reviews'] = json({ items: [{ label: 'R' }] });
    render(element({ hostSections: [PROPOSALS, REVIEWS] }, null));
    await waitFor(() => expect(rows('proposals')).toEqual([HOST_SECTION_FAILED]));
    expect(HOST_SECTION_FAILED).toBe('Could not load');
    await waitFor(() => expect(rows('reviews')).toEqual(['R']));
    expect(topLabels()).toEqual(['Drafts', 'Proposals', 'Reviews', 'Tools', ALL_SCREENS_LABEL]);
    expect(screen.getByRole('treeitem', { name: 'SR Overview' })).toBeTruthy();
    expect(
      rowOf(branch('proposals')).querySelector(`[aria-label="${HOST_SECTION_REFRESH} Proposals"]`)
    ).not.toBeNull();
  });
});

describe('host sections: refresh', () => {
  it('the heading button fetches the section again', async () => {
    answers['/host/proposals'] = () => Promise.reject(new TypeError('Failed to fetch'));
    render(element({ hostSections: [PROPOSALS] }, null));
    await waitFor(() => expect(rows('proposals')).toEqual([HOST_SECTION_FAILED]));
    answers['/host/proposals'] = json({ items: [{ label: 'A' }] });
    fireEvent.click(screen.getByRole('button', { name: `${HOST_SECTION_REFRESH} Proposals` }));
    expect(rows('proposals')).toEqual([HOST_SECTION_LOADING]);
    await waitFor(() => expect(rows('proposals')).toEqual(['A']));
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    // The button does not fold the section.
    expect(branch('proposals').getAttribute('aria-expanded')).toBe('true');
  });

  it('Refresh is on the heading menu, for the keyboard', async () => {
    answers['/host/proposals'] = json({ items: [] });
    render(element({ hostSections: [PROPOSALS] }, null));
    await waitFor(() => expect(rows('proposals')).toEqual([HOST_SECTION_EMPTY]));
    answers['/host/proposals'] = json({ items: [{ label: 'A' }] });
    fireEvent.keyDown(branch('proposals'), { key: 'F10', shiftKey: true });
    expect(screen.getByText('Collapse')).toBeTruthy();
    fireEvent.click(screen.getByText(HOST_SECTION_REFRESH));
    await waitFor(() => expect(rows('proposals')).toEqual(['A']));
  });
});

describe('host sections: items', () => {
  const MARKUP = '<img src=x onerror="window.__hostSectionXss = 1"><b>bold</b>';

  it('renders every value as text, never as markup', async () => {
    answers['/host/proposals'] = json({
      items: [{ label: MARKUP, detail: '<i>detail</i>' }],
      note: '<script>window.__hostSectionXss = 1</script>',
    });
    render(element({ hostSections: [PROPOSALS] }, null));
    await waitFor(() => expect(rows('proposals')).toHaveLength(2));
    expect(rows('proposals')).toEqual(['<script>window.__hostSectionXss = 1</script>', MARKUP]);
    const tree = document.querySelector('.screen-tree')!;
    expect(tree.querySelector('img, b, i, script')).toBeNull();
    expect(row('proposals', MARKUP).querySelector('.screen-tree__host-detail')?.textContent).toBe(
      '<i>detail</i>'
    );
    expect((window as { __hostSectionXss?: number }).__hostSectionXss).toBeUndefined();
  });

  it('a plain item does nothing; its detail is beside the label and in the tooltip', async () => {
    answers['/host/proposals'] = json({ items: [{ label: 'A', detail: 'two days ago' }] });
    const onOpen = vi.fn();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(element({ hostSections: [PROPOSALS], onOpen }, null));
    await waitFor(() => expect(rows('proposals')).toEqual(['A']));
    const item = row('proposals', 'A');
    expect(item.querySelector('.screen-tree__host-detail')?.textContent).toBe('two days ago');
    expect(item.getAttribute('title')).toBe('A\ntwo days ago');
    expect(item.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(rowOf(item));
    fireEvent.keyDown(item, { key: 'Enter' });
    fireEvent.contextMenu(rowOf(item));
    expect(onOpen).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(document.querySelector('.cds--menu')).toBeNull();
  });

  it('a link item opens in a new tab cut off from the page, by click, Enter and menu', async () => {
    answers['/host/proposals'] = json({
      items: [{ label: 'A', href: 'https://example.org/reviews/12' }],
    });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(element({ hostSections: [PROPOSALS] }, null));
    await waitFor(() => expect(rows('proposals')).toEqual(['A']));
    const item = row('proposals', 'A');
    fireEvent.click(rowOf(item));
    fireEvent.keyDown(item, { key: 'Enter' });
    fireEvent.contextMenu(rowOf(item));
    fireEvent.click(screen.getByText(HOST_LINK_LABEL));
    expect(open.mock.calls).toEqual(
      Array(3).fill(['https://example.org/reviews/12', '_blank', 'noopener,noreferrer'])
    );
  });

  it.each(['javascript:alert(1)', 'data:text/html,x', '/reviews/12', 'file:///etc/passwd'])(
    'a link of the scheme of %s is not a link',
    async (href) => {
      answers['/host/proposals'] = json({ items: [{ label: 'A', href }] });
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      render(element({ hostSections: [PROPOSALS] }, null));
      await waitFor(() => expect(rows('proposals')).toEqual(['A']));
      const item = row('proposals', 'A');
      fireEvent.click(rowOf(item));
      fireEvent.keyDown(item, { key: 'Enter' });
      fireEvent.contextMenu(rowOf(item));
      expect(open).not.toHaveBeenCalled();
      expect(document.querySelector('.cds--menu')).toBeNull();
      expect(document.querySelector('.screen-tree a')).toBeNull();
    }
  );

  it('a screen item opens as a tab, like a row of the tree', async () => {
    answers['/host/proposals'] = json({ items: [{ label: 'A', screen: 'library/sr/overview' }] });
    const onOpen = vi.fn();
    const onIntent = vi.fn();
    render(element({ hostSections: [PROPOSALS], onOpen, onIntent }, null));
    await waitFor(() => expect(rows('proposals')).toEqual(['A']));
    const item = row('proposals', 'A');
    fireEvent.mouseDown(rowOf(item));
    expect(onIntent).toHaveBeenCalledWith('library/sr/overview');
    fireEvent.click(rowOf(item));
    expect(onOpen).toHaveBeenLastCalledWith('library/sr/overview', 'replace');
    fireEvent.keyDown(item, { key: 'Enter', shiftKey: true });
    expect(onOpen).toHaveBeenLastCalledWith('library/sr/overview', 'append');
    fireEvent.contextMenu(rowOf(item));
    fireEvent.click(screen.getByText('Open in new tab'));
    expect(onOpen).toHaveBeenCalledTimes(3);
  });

  it('with collections on, a screen item opens through them', async () => {
    answers['/host/proposals'] = json({ items: [{ label: 'A', screen: 'library/sr/overview' }] });
    const collections = collectionsApi();
    render(element({ hostSections: [PROPOSALS], collections }, null));
    await waitFor(() => expect(rows('proposals')).toEqual(['A']));
    fireEvent.click(rowOf(row('proposals', 'A')));
    expect(collections.openMember).toHaveBeenCalledWith({ screen: 'library/sr/overview' }, {});
  });

  it('a screen the library does not list is disabled with the reason', async () => {
    answers['/host/proposals'] = json({ items: [{ label: 'A', screen: 'library/absent' }] });
    const onOpen = vi.fn();
    render(element({ hostSections: [PROPOSALS], onOpen }, null));
    await waitFor(() => expect(rows('proposals')).toEqual(['A']));
    const item = row('proposals', 'A');
    expect(item.getAttribute('aria-disabled')).toBe('true');
    expect(item.getAttribute('title')).toBe(`A: ${NOT_IN_LIBRARY}`);
    fireEvent.click(rowOf(item));
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('a screen the library does not list falls back to the item link', async () => {
    answers['/host/proposals'] = json({
      items: [{ label: 'A', screen: 'library/absent', href: 'https://example.org/1' }],
    });
    const onOpen = vi.fn();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(element({ hostSections: [PROPOSALS], onOpen }, null));
    await waitFor(() => expect(rows('proposals')).toEqual(['A']));
    fireEvent.click(rowOf(row('proposals', 'A')));
    expect(onOpen).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith('https://example.org/1', '_blank', 'noopener,noreferrer');
  });
});

describe('host sections: keyboard, fold and search', () => {
  beforeEach(() => {
    answers['/host/proposals'] = json({
      items: [{ label: 'Vacuum overview', detail: 'ring' }, { label: 'RF panel' }],
      note: '2 waiting for review',
    });
  });

  it('arrow keys walk from the heading into its rows', async () => {
    render(element({ hostSections: [PROPOSALS] }, null));
    await waitFor(() => expect(rows('proposals')).toHaveLength(3));
    const heading = branch('proposals');
    heading.focus();
    fireEvent.keyDown(heading, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row('proposals', '2 waiting for review'));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row('proposals', 'Vacuum overview'));
  });

  it('folds like its neighbours and stays folded', async () => {
    const view = render(element({ hostSections: [PROPOSALS] }, null));
    await waitFor(() => expect(rows('proposals')).toHaveLength(3));
    fireEvent.click(rowOf(branch('proposals')));
    expect(branch('proposals').getAttribute('aria-expanded')).toBe('false');
    expect(rows('proposals')).toEqual([]);
    expect(JSON.parse(localStorage.getItem(collapsedStorageKey())!)).toEqual([
      hostBranchId('proposals'),
    ]);
    view.unmount();
    render(element({ hostSections: [PROPOSALS] }, null));
    expect(branch('proposals').getAttribute('aria-expanded')).toBe('false');
  });

  it('a search keeps the matching items, by label or detail', async () => {
    const view = render(element({ hostSections: [PROPOSALS] }, ''));
    await waitFor(() => expect(rows('proposals')).toHaveLength(3));
    view.rerender(element({ hostSections: [PROPOSALS] }, 'rf'));
    expect(rows('proposals')).toEqual(['2 waiting for review', 'RF panel']);
    view.rerender(element({ hostSections: [PROPOSALS] }, 'ring'));
    expect(rows('proposals')).toEqual(['2 waiting for review', 'Vacuum overview']);
  });

  it('a search that matches the section label keeps every item', async () => {
    const view = render(element({ hostSections: [PROPOSALS] }, ''));
    await waitFor(() => expect(rows('proposals')).toHaveLength(3));
    view.rerender(element({ hostSections: [PROPOSALS] }, 'propos'));
    expect(rows('proposals')).toEqual(['2 waiting for review', 'Vacuum overview', 'RF panel']);
  });

  it('a search that matches nothing in it omits the section', async () => {
    const view = render(element({ hostSections: [PROPOSALS] }, ''));
    await waitFor(() => expect(rows('proposals')).toHaveLength(3));
    view.rerender(element({ hostSections: [PROPOSALS] }, 'overview'));
    expect(topLabels()).toEqual(['Proposals', SCREENS_LABEL]);
    view.rerender(element({ hostSections: [PROPOSALS] }, 'sr over'));
    expect(topLabels()).toEqual([SCREENS_LABEL]);
  });
});
