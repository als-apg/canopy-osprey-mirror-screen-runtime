// The section rules with and without the compactSidebar host capability
// (under the one-row sidebar header, or standalone): the Browse tree orders
// its branches Tools, Drafts, Pinned, Recent, the ticked collections, Browse in both;
// Pinned always renders while the collections are on (empty, it holds an
// inert placeholder row); Recent starts expanded, carries no count and keeps
// Clear recent on its header menu. In compact mode Browse folds single-child
// folder chains into breadcrumb rows after the Show sub-screens filter.
// Sections derive from content and the query only, never from hover.
// A Recent row shows where its screen is, and the tabs of one page are one row.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import type { ManifestScreen } from '../api.js';
import { EMPTY_PAGE } from '../pageTabs.js';
import { resetShowSubScreensStore, setShowSubScreens } from '../screenList.js';
import { learnPage, resetPlaces } from '../screenPlaces.js';
import { memberKey } from './collections.js';
import type { Member } from './collections.js';
import { MOVE_DOWN_LABEL, MOVE_UP_LABEL } from './CollectionMenu.js';
import { resetSectionOrderStore } from './sectionOrder.js';
import {
  BRANCH_RECENT,
  BRANCH_SCREENS,
  BRANCH_TOOLS,
  BROWSE_LABEL,
  PINNED_LABEL,
  PINNED_PLACEHOLDER,
  RECENT_ALL_MARKER,
  RECENT_LABEL,
  SECTION_TYPE,
  ScreenTree,
  TOOLS_LABEL,
  collapsedStorageKey,
  memberNodeId,
} from './ScreenTree.js';
import type { BrowseCollections, ScreenTreeProps, ToolEntry } from './ScreenTree.js';
import type { Collection } from './useCollections.js';
import { EMPTY_STATE } from './useCollections.js';
import { SidebarQueryContext } from './WorkspaceSidebar.js';
import { HOST_SHELL_CAPABILITIES, HostCapabilitiesContext } from './host/hostCapabilities.js';
import { topItems } from '../test/treeDom.js';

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

function entry(category: string, id: string, title: string): ManifestScreen {
  return { id, kind: 'ir', title, category, path: `screens/${category}/${id}.screen.json` };
}

const SCREENS: ManifestScreen[] = [
  entry('library', 'sr/overview', 'SR Overview'),
  entry('library', 'bts/BTSView', 'BTS View'),
  entry('library', 'bts/embedded/_part', 'BTS Part'),
  entry('library', 'gtb/a', 'GTB A'),
  entry('library', 'gtb/b', 'GTB B'),
];

const TOOLS: ToolEntry[] = [
  { id: 'trace', label: 'Data Browser', treeLabel: 'Data Browser (Trace)' },
];

const OVERVIEW: Member = { screen: 'library/sr/overview' };
const BTS: Member = { screen: 'library/bts/BTSView' };
const GTB_A: Member = { screen: 'library/gtb/a' };

const OPS: Collection = {
  source: 'facility',
  ref: 'facility:ops',
  id: 'ops',
  name: 'Operations',
  members: [GTB_A],
  layout: null,
  default: true,
};

function api(over: Partial<BrowseCollections> & { pinned?: Member[] } = {}): BrowseCollections {
  const { pinned = [], ...rest } = over;
  return {
    enabled: true,
    shown: [],
    state: { ...EMPTY_STATE, pinned },
    recent: [],
    pinnedKeys: new Set(pinned.map(memberKey)),
    openMember: vi.fn(),
    openAll: vi.fn(),
    pin: vi.fn(() => Promise.resolve()),
    unpin: vi.fn(() => Promise.resolve()),
    untick: vi.fn(() => Promise.resolve()),
    remove: vi.fn(() => Promise.resolve({ ok: true as const, missing: false })),
    setRecentHover: vi.fn(),
    recentClear: vi.fn(() => Promise.resolve()),
    ...rest,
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

/** The tree under the one-row sidebar header (its query arrives through context). */
function compact(props: Partial<ScreenTreeProps> = {}, query = '') {
  const view = render(element(props, query));
  return {
    ...view,
    update: (next: Partial<ScreenTreeProps>, q = query) => view.rerender(element(next, q)),
  };
}

function standalone(props: Partial<ScreenTreeProps> = {}) {
  return render(element(props, null));
}

function topLabels(): string[] {
  return Array.from(
    topItems(),
    (item) => item.querySelector(':scope > .nav-tree__row .nav-tree__label')?.textContent ?? ''
  );
}

function branchItem(id: string): HTMLElement {
  const el = document.getElementById(`screen-tree-${encodeURIComponent(id)}`);
  if (!el) throw new Error(`no treeitem ${id}`);
  return el;
}

function rowOf(item: HTMLElement): HTMLElement {
  return item.querySelector(':scope > .nav-tree__row') as HTMLElement;
}

function stored(): string[] {
  const raw = localStorage.getItem(collapsedStorageKey());
  return raw ? (JSON.parse(raw) as string[]) : [];
}

beforeEach(() => {
  localStorage.clear();
  resetShowSubScreensStore();
  resetSectionOrderStore();
});

afterEach(() => {
  cleanup();
  resetPlaces();
  localStorage.clear();
});

describe('compact sections', () => {
  it('orders Tools, Drafts, Pinned, Recent, the ticked collections and Browse', () => {
    compact({ collections: api({ pinned: [OVERVIEW], shown: [OPS], recent: [BTS] }) });
    expect(topLabels()).toEqual([
      TOOLS_LABEL,
      'Drafts',
      PINNED_LABEL,
      RECENT_LABEL,
      'Operations',
      BROWSE_LABEL,
    ]);
  });

  it('keeps an empty Pinned holding its inert placeholder row', () => {
    compact({ collections: api() });
    expect(topLabels()).toEqual([TOOLS_LABEL, 'Drafts', PINNED_LABEL, BROWSE_LABEL]);
    expect(screen.getByText(PINNED_PLACEHOLDER)).toBeTruthy();
  });

  it('pin one: Pinned holds it in place of the placeholder', () => {
    compact({ collections: api({ pinned: [OVERVIEW] }) });
    expect(topLabels()).toEqual([TOOLS_LABEL, 'Drafts', PINNED_LABEL, BROWSE_LABEL]);
    expect(screen.queryByText(PINNED_PLACEHOLDER)).toBeNull();
  });

  it('open two: Recent follows Pinned, expanded, with no count', () => {
    compact({ collections: api({ recent: [OVERVIEW, BTS] }) });
    expect(topLabels()).toEqual([TOOLS_LABEL, 'Drafts', PINNED_LABEL, RECENT_LABEL, BROWSE_LABEL]);
    const recent = branchItem(BRANCH_RECENT);
    expect(recent.getAttribute('aria-expanded')).toBe('true');
    expect(rowOf(recent).querySelector('.nav-tree__count')).toBeNull();
    expect(screen.getByRole('treeitem', { name: RECENT_LABEL })).toBe(recent);
    expect(
      document.getElementById(
        `screen-tree-${encodeURIComponent(memberNodeId('recent', memberKey(OVERVIEW)))}`
      )
    ).not.toBeNull();
  });

  it('Recent lists five rows, then "Show N more" shows the rest in place and is remembered', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ screen: `lib/r${i}` }) as Member);
    const recentRows = () =>
      Array.from(document.querySelectorAll<HTMLElement>('[data-group="recent"]')).length;
    const view = compact({ collections: api({ recent: many }) });
    expect(recentRows()).toBe(5);
    const more = screen.getByRole('treeitem', { name: 'Show 3 more' });
    expect(more.classList.contains('screen-tree__more')).toBe(true);
    fireEvent.click(rowOf(more));
    expect(recentRows()).toBe(8);
    expect(stored()).toContain(RECENT_ALL_MARKER);
    view.unmount();
    compact({ collections: api({ recent: many }) });
    expect(recentRows()).toBe(8);
    fireEvent.click(rowOf(screen.getByRole('treeitem', { name: 'Show fewer' })));
    expect(recentRows()).toBe(5);
    expect(stored()).not.toContain(RECENT_ALL_MARKER);
  });

  it('a Recent row shows where its screen is; the tabs of one page are one row', () => {
    const doc = (id: string) => `library/screens/${id}.screen.json`;
    const placed = [
      entry('library', 'gen/card/qf1', 'Quadrupole QF1'),
      entry('library', 'gen/card/qf1-channels', 'Quadrupole QF1'),
      entry('library', 'gen/card/qf1-3', 'Quadrupole QF1'),
    ];
    const page = (sector: string, first: string, current: number) => ({
      ...EMPTY_PAGE,
      path: ['Facility overview', 'Accumulator ring', sector].map((label) => ({
        label,
        path: doc(`gen/place/${label}`),
      })),
      tabs: {
        tabs: [
          { label: 'Operate', path: doc(first) },
          { label: 'Channels', path: doc(`${first}-channels`) },
        ],
        current,
      },
    });
    learnPage('library/gen/card/qf1-channels', page('AR01', 'gen/card/qf1', 1));
    learnPage('library/gen/card/qf1-3', page('AR03', 'gen/card/qf1-3', 0));
    const later: Member = { screen: 'library/gen/card/qf1-channels' };
    const first: Member = { screen: 'library/gen/card/qf1' };
    const other: Member = { screen: 'library/gen/card/qf1-3' };
    const old: Member = { screen: 'library/sr/overview' };
    const live = api({
      recent: [later, other, first, old],
      recentRemove: vi.fn(() => Promise.resolve()),
    });
    compact({ screens: [...SCREENS, ...placed], collections: live });
    const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-group="recent"]'));
    expect(rows.map((row) => row.dataset.memberKey)).toEqual(
      [first, other, old].map((member) => memberKey(member))
    );
    expect(rows.map((row) => row.querySelector('.nav-tree__label')!.textContent)).toEqual([
      'Quadrupole QF1 AR01',
      'Quadrupole QF1 AR03',
      'SR Overview',
    ]);
    expect(rows[0]!.querySelector('.nav-tree__context')!.textContent).toBe(' AR01');
    expect(rows[2]!.querySelector('.nav-tree__context')).toBeNull();
    expect(rows.map((row) => row.getAttribute('title'))).toEqual([
      'Quadrupole QF1\nFacility overview › Accumulator ring › AR01',
      'Quadrupole QF1\nFacility overview › Accumulator ring › AR03',
      'SR Overview',
    ]);
    // The row opens the first tab; its Remove takes both stored tabs.
    fireEvent.click(rowOf(rows[0]!));
    expect(live.openMember).toHaveBeenCalledWith(first, {});
    fireEvent.contextMenu(rowOf(rows[0]!));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    expect(live.recentRemove).toHaveBeenCalledTimes(2);
    expect(live.recentRemove).toHaveBeenCalledWith(later);
    expect(live.recentRemove).toHaveBeenCalledWith(first);
  });

  it('a section header with no menu of its own folds from its menu', () => {
    compact();
    const tools = () => branchItem(BRANCH_TOOLS);
    expect(tools().getAttribute('aria-expanded')).toBe('true');
    fireEvent.contextMenu(rowOf(tools()));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Collapse' }));
    expect(tools().getAttribute('aria-expanded')).toBe('false');
    fireEvent.contextMenu(rowOf(tools()));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Expand' }));
    expect(tools().getAttribute('aria-expanded')).toBe('true');
  });

  it('Clear recent sits on the Recent header menu and an emptied Recent leaves', () => {
    const live = api({ recent: [OVERVIEW, BTS] });
    const view = compact({ collections: live });
    fireEvent.contextMenu(rowOf(branchItem(BRANCH_RECENT)));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clear recent' }));
    expect(live.recentClear).toHaveBeenCalledTimes(1);
    view.update({ collections: { ...live, recent: [] } });
    expect(topLabels()).toEqual([TOOLS_LABEL, 'Drafts', PINNED_LABEL, BROWSE_LABEL]);
  });

  it('collapsing Recent is remembered across mounts; opening it forgets', () => {
    const live = api({ recent: [OVERVIEW, BTS] });
    compact({ collections: live });
    fireEvent.click(rowOf(branchItem(BRANCH_RECENT)));
    expect(branchItem(BRANCH_RECENT).getAttribute('aria-expanded')).toBe('false');
    expect(stored()).toContain(BRANCH_RECENT);
    cleanup();
    compact({ collections: live });
    expect(branchItem(BRANCH_RECENT).getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(rowOf(branchItem(BRANCH_RECENT)));
    expect(branchItem(BRANCH_RECENT).getAttribute('aria-expanded')).toBe('true');
    expect(stored()).not.toContain(BRANCH_RECENT);
  });

  it('a query opens a collapsed Recent while it lasts', () => {
    localStorage.setItem(collapsedStorageKey(), JSON.stringify([BRANCH_RECENT]));
    compact({ collections: api({ recent: [OVERVIEW] }) }, 'SR');
    expect(branchItem(BRANCH_RECENT).getAttribute('aria-expanded')).toBe('true');
  });

  it('hovering never changes the sections', () => {
    compact({ collections: api({ recent: [OVERVIEW, BTS] }) });
    const before = topLabels();
    const recent = rowOf(branchItem(BRANCH_RECENT));
    fireEvent.pointerOver(recent);
    fireEvent.pointerLeave(recent);
    expect(topLabels()).toEqual(before);
    expect(branchItem(BRANCH_RECENT).getAttribute('aria-expanded')).toBe('true');
  });

  it('without collections the compact tree shows Tools and Browse', () => {
    compact();
    expect(topLabels()).toEqual([TOOLS_LABEL, 'Drafts', BROWSE_LABEL]);
  });
});

describe('compact Browse folders', () => {
  it('folds single-child folder chains into breadcrumb rows after the sub-screen filter', () => {
    compact({ collections: api() });
    const bts = document.getElementById(
      `screen-tree-${encodeURIComponent(memberNodeId('screens', memberKey(BTS)))}`
    )!;
    expect(rowOf(bts).querySelector('.nav-tree__label')?.textContent).toBe('bts › BTS View');
    expect(rowOf(bts).querySelector('.nav-tree__breadcrumb')?.textContent).toBe('bts › ');
    expect(screen.queryByRole('treeitem', { name: 'bts' })).toBeNull();
    expect(screen.getByRole('treeitem', { name: 'sr › SR Overview' })).toBeTruthy();
    // A folder with two visible children stays a folder.
    expect(screen.getByRole('treeitem', { name: 'gtb' })).toBeTruthy();
  });

  it('with sub-screens shown, bts stays a folder', () => {
    setShowSubScreens(true);
    compact({ collections: api() });
    expect(screen.getByRole('treeitem', { name: 'bts' })).toBeTruthy();
    expect(screen.getByRole('treeitem', { name: 'embedded \u203a BTS Part' })).toBeTruthy();
  });
});

describe('standard order without the capabilities', () => {
  it('keeps the same order, Recent expanded with no count, and plain folders', () => {
    standalone({ collections: api({ pinned: [OVERVIEW], shown: [OPS], recent: [BTS] }) });
    expect(topLabels()).toEqual([
      TOOLS_LABEL,
      'Drafts',
      PINNED_LABEL,
      RECENT_LABEL,
      'Operations',
      BROWSE_LABEL,
    ]);
    expect(BROWSE_LABEL).toBe('Browse');
    expect(branchItem(BRANCH_RECENT).getAttribute('aria-expanded')).toBe('true');
    expect(rowOf(branchItem(BRANCH_RECENT)).querySelector('.nav-tree__count')).toBeNull();
    expect(screen.getByRole('treeitem', { name: 'bts' })).toBeTruthy();
  });

  it('keeps the empty Pinned placeholder', () => {
    standalone({ collections: api() });
    expect(topLabels()).toEqual([TOOLS_LABEL, 'Drafts', PINNED_LABEL, BROWSE_LABEL]);
    expect(screen.getByText(PINNED_PLACEHOLDER)).toBeTruthy();
  });
});

describe('section order', () => {
  /** A transfer that keeps what a drag writes, as a browser's does. */
  function transfer() {
    const data = new Map<string, string>();
    return {
      get types() {
        return [...data.keys()];
      },
      setData: (type: string, value: string) => void data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
      dropEffect: 'none',
      effectAllowed: 'all',
    };
  }

  const heading = (label: string) =>
    rowOf(topItems().find((item) => rowOf(item).textContent?.startsWith(label))!);

  it('a heading dragged onto another puts its section in front of it, and it stays after a reload', () => {
    const c = api({ pinned: [OVERVIEW], recent: [BTS] });
    const view = standalone({ collections: c });
    const moving = transfer();
    fireEvent.dragStart(heading(BROWSE_LABEL), { dataTransfer: moving });
    expect(moving.types).toContain(SECTION_TYPE);
    expect(rowOf(branchItem(BRANCH_SCREENS)).classList.contains('nav-tree__row--dragging')).toBe(
      true
    );
    const target = heading(PINNED_LABEL);
    // Accepted: the browser is told to allow the drop, and the line shows above Pinned.
    expect(fireEvent.dragOver(target, { dataTransfer: moving })).toBe(false);
    expect(target.classList.contains('nav-tree__row--drop-before')).toBe(true);
    fireEvent.drop(target, { dataTransfer: moving });
    fireEvent.dragEnd(heading(BROWSE_LABEL));
    const moved = [TOOLS_LABEL, 'Drafts', BROWSE_LABEL, PINNED_LABEL, RECENT_LABEL];
    expect(topLabels()).toEqual(moved);
    view.unmount();
    standalone({ collections: c });
    expect(topLabels()).toEqual(moved);
  });

  it('a drop that would change nothing draws no line and moves nothing', () => {
    standalone({ collections: api() });
    const moving = transfer();
    fireEvent.dragStart(heading('Drafts'), { dataTransfer: moving });
    const next = heading(PINNED_LABEL);
    expect(fireEvent.dragOver(next, { dataTransfer: moving })).toBe(true);
    expect(next.className).not.toMatch(/drop-(before|after)/);
  });

  it('the last heading takes a drop on its lower half after it', () => {
    standalone({ collections: api() });
    const moving = transfer();
    fireEvent.dragStart(heading(TOOLS_LABEL), { dataTransfer: moving });
    const last = heading(BROWSE_LABEL);
    vi.spyOn(last, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 200, 20));
    // jsdom has no DragEvent, so the pointer's height is set on the event.
    const at = (event: Event) => {
      Object.defineProperty(event, 'clientY', { value: 115 });
      return event;
    };
    expect(fireEvent(last, at(createEvent.dragOver(last, { dataTransfer: moving })))).toBe(false);
    expect(last.classList.contains('nav-tree__row--drop-after')).toBe(true);
    fireEvent(last, at(createEvent.drop(last, { dataTransfer: moving })));
    expect(topLabels()).toEqual(['Drafts', PINNED_LABEL, BROWSE_LABEL, TOOLS_LABEL]);
  });

  it('a member drag is not a section drag', () => {
    standalone({ collections: api({ pinned: [OVERVIEW] }) });
    const plain = { types: ['application/x-canopy-dock'], dropEffect: 'none' };
    expect(fireEvent.dragOver(heading(BROWSE_LABEL), { dataTransfer: plain })).toBe(true);
  });

  it('Move up and Move down on a heading menu move its section one place', () => {
    standalone({ collections: api({ recent: [BTS] }) });
    fireEvent.contextMenu(heading(RECENT_LABEL));
    fireEvent.click(screen.getByText(MOVE_UP_LABEL));
    expect(topLabels()).toEqual([TOOLS_LABEL, 'Drafts', RECENT_LABEL, PINNED_LABEL, BROWSE_LABEL]);
    fireEvent.contextMenu(heading(TOOLS_LABEL));
    // The first section has no Move up, the last no Move down.
    expect(screen.queryByText(MOVE_UP_LABEL)).toBeNull();
    fireEvent.click(screen.getByText(MOVE_DOWN_LABEL));
    expect(topLabels()).toEqual(['Drafts', TOOLS_LABEL, RECENT_LABEL, PINNED_LABEL, BROWSE_LABEL]);
    // Recent's own entry stays on its menu.
    fireEvent.contextMenu(heading(RECENT_LABEL));
    expect(screen.getByText('Clear recent')).toBeTruthy();
  });

  it('Alt+Up and Alt+Down move the focused heading', () => {
    standalone({ collections: api() });
    fireEvent.keyDown(branchItem(BRANCH_SCREENS), { key: 'ArrowUp', altKey: true });
    expect(topLabels()).toEqual([TOOLS_LABEL, 'Drafts', BROWSE_LABEL, PINNED_LABEL]);
    fireEvent.keyDown(branchItem(BRANCH_TOOLS), { key: 'ArrowDown', altKey: true });
    expect(topLabels()).toEqual(['Drafts', TOOLS_LABEL, BROWSE_LABEL, PINNED_LABEL]);
  });

  it('a collection ticked later lands after its default neighbour', () => {
    const view = standalone({ collections: api() });
    fireEvent.keyDown(branchItem(BRANCH_TOOLS), { key: 'ArrowDown', altKey: true });
    view.unmount();
    standalone({ collections: api({ shown: [OPS] }) });
    expect(topLabels()).toEqual(['Drafts', TOOLS_LABEL, PINNED_LABEL, 'Operations', BROWSE_LABEL]);
  });
});
