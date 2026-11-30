// ScreenTree with a library navigation: the Browse branch shows the
// library's groups and leaves in its order (the first two top-level entries
// and every group below the top level open, later top-level groups
// collapsed), a group of numbered leaves below the top level as chips, the
// folder tree in a last, collapsed "All screens" group while "Browse all
// files" is on or a search is under way, and an absent or invalid navigation
// leaves the tree as it is without one.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ManifestScreen } from '../api.js';
import { memberKey } from './collections.js';
import {
  ALL_SCREENS_LABEL,
  NAV_ALL_EXPANDED_MARKER,
  NAV_OPENED_SUFFIX,
  OPEN_TOP_ENTRIES,
  ScreenTree,
  collapsedStorageKey,
  numberedLabels,
} from './ScreenTree.js';
import { BROWSE_ALL_FILES_LABEL } from './WorkspaceSidebar.js';
import { getBrowseAllFiles, resetShowSubScreensStore, setBrowseAllFiles } from '../screenList.js';
import type { BrowseCollections } from './ScreenTree.js';
import { EMPTY_STATE } from './useCollections.js';
import { childItems, descendantItems } from '../test/treeDom.js';

// Same in-memory localStorage shim as ScreenTree.test.tsx.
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

function entry(category: string, id: string, title: string, kind = 'ir'): ManifestScreen {
  return { id, kind, title, category, path: `screens/${category}/${id}.screen.json` };
}

const SCREENS: ManifestScreen[] = [
  entry('plant', 'overview', 'Plant Overview'),
  entry('plant', 'pumps/p1', 'Pump One'),
  entry('plant', 'pumps/p2', 'Pump Two'),
  entry('plant', 'valves/v1', 'Valve One'),
  entry('plant', 'old/code', 'Old Code Screen', 'code'),
  entry('plant', 'tanks/t1', 'Tank Level'),
];

const NAVIGATION = [
  { screen: 'plant/overview', label: 'Start here' },
  {
    label: 'Pumping',
    screen: 'plant/overview',
    children: [{ screen: 'plant/pumps/p2' }, { screen: 'plant/pumps/p1', label: 'First pump' }],
  },
  { label: 'Valves', children: [{ screen: 'plant/valves/v1' }] },
];

const stored = (): string[] =>
  JSON.parse(globalThis.localStorage.getItem(collapsedStorageKey()) ?? '[]') as string[];

function labels(): string[] {
  return Array.from(document.querySelectorAll('[role="treeitem"]')).map(
    (item) => item.querySelector(':scope > .nav-tree__row .nav-tree__label')?.textContent ?? ''
  );
}

const item = (name: string) => screen.getByRole('treeitem', { name });
const chevron = (name: string) =>
  item(name).querySelector<HTMLElement>(
    ':scope > .nav-tree__row [data-testid="nav-tree-chevron"]'
  )!;

function collections(over: Partial<BrowseCollections> = {}): BrowseCollections {
  const pinned = over.state?.pinned ?? [];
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
    ...over,
  };
}

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  globalThis.localStorage?.removeItem(collapsedStorageKey());
  setBrowseAllFiles(false);
  resetShowSubScreensStore();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  setBrowseAllFiles(false);
  warn.mockRestore();
});

describe('ScreenTree with a library navigation', () => {
  it("shows the library's tree in its order, its third top-level group collapsed, and no folder tree", () => {
    render(<ScreenTree screens={SCREENS} navigation={NAVIGATION} onOpen={() => {}} />);
    expect(OPEN_TOP_ENTRIES).toBe(2);
    expect(labels()).toEqual([
      'Browse',
      'Start here',
      'Pumping',
      'Pump Two',
      'First pump',
      'Valves',
    ]);
    expect(item('Valves').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('treeitem', { name: ALL_SCREENS_LABEL })).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('gives each top-level entry the top class and one icon, and no icon below', () => {
    render(<ScreenTree screens={SCREENS} navigation={NAVIGATION} onOpen={() => {}} />);
    for (const name of ['Start here', 'Pumping', 'Valves']) {
      expect(item(name).classList.contains('screen-tree__top'), name).toBe(true);
      expect(
        item(name).querySelectorAll(':scope > .nav-tree__row .nav-tree__icon svg')
      ).toHaveLength(1);
    }
    for (const name of ['Pump Two', 'First pump']) {
      expect(item(name).classList.contains('screen-tree__top'), name).toBe(false);
      expect(item(name).querySelector('.nav-tree__icon'), name).toBeNull();
    }
  });

  it('with Browse all files on, All screens closes Browse, collapsed, holding the folder tree unchanged, and remembers being opened', () => {
    setBrowseAllFiles(true);
    const first = render(
      <ScreenTree screens={SCREENS} navigation={NAVIGATION} onOpen={() => {}} />
    );
    expect(labels().at(-1)).toBe(ALL_SCREENS_LABEL);
    expect(item('All screens').getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(item('All screens').querySelector(':scope > .nav-tree__row')!);
    const all = item('All screens');
    expect(all.getAttribute('aria-expanded')).toBe('true');
    expect(
      descendantItems(all).map(
        (row) => row.querySelector(':scope > .nav-tree__row .nav-tree__label')?.textContent
      )
    ).toEqual([
      'plant',
      'old',
      'Old Code Screen',
      'pumps',
      'Pump One',
      'Pump Two',
      'tanks',
      'Tank Level',
      'valves',
      'Valve One',
      'Plant Overview',
    ]);
    expect(stored()).toContain(NAV_ALL_EXPANDED_MARKER);
    first.unmount();
    render(<ScreenTree screens={SCREENS} navigation={NAVIGATION} onOpen={() => {}} />);
    expect(item('All screens').getAttribute('aria-expanded')).toBe('true');
  });

  it('the Browse all files checkbox adds and removes All screens, and is remembered', () => {
    render(<ScreenTree screens={SCREENS} navigation={NAVIGATION} onOpen={() => {}} />);
    const box = screen.getByRole('checkbox', { name: BROWSE_ALL_FILES_LABEL });
    expect(BROWSE_ALL_FILES_LABEL).toBe('Browse all files');
    expect((box as HTMLInputElement).checked).toBe(false);
    fireEvent.click(box);
    expect(getBrowseAllFiles()).toBe(true);
    expect((box as HTMLInputElement).checked).toBe(true);
    expect(labels().at(-1)).toBe(ALL_SCREENS_LABEL);
    expect(item('All screens').getAttribute('aria-level')).toBe('2');
    fireEvent.click(box);
    expect(getBrowseAllFiles()).toBe(false);
    expect(screen.queryByRole('treeitem', { name: ALL_SCREENS_LABEL })).toBeNull();
  });

  it('offers no Browse all files checkbox without a usable navigation', () => {
    render(<ScreenTree screens={SCREENS} onOpen={() => {}} />);
    expect(screen.queryByRole('checkbox', { name: BROWSE_ALL_FILES_LABEL })).toBeNull();
    cleanup();
    render(<ScreenTree screens={SCREENS} navigation={[]} onOpen={() => {}} />);
    expect(screen.queryByRole('checkbox', { name: BROWSE_ALL_FILES_LABEL })).toBeNull();
  });

  it('a leaf opens its screen; a group that names a screen opens it from its row and expands from its chevron', () => {
    const onOpen = vi.fn();
    render(<ScreenTree screens={SCREENS} navigation={NAVIGATION} onOpen={onOpen} />);
    fireEvent.click(screen.getByText('First pump'));
    expect(onOpen).toHaveBeenLastCalledWith('plant/pumps/p1', 'replace');

    fireEvent.click(screen.getByText('Pumping'));
    expect(onOpen).toHaveBeenLastCalledWith('plant/overview', 'replace');
    expect(item('Pumping').getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(chevron('Pumping'));
    expect(item('Pumping').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('First pump')).toBeNull();
    expect(onOpen).toHaveBeenCalledTimes(2);

    // A group without a screen toggles from its row and opens nothing.
    fireEvent.click(screen.getByText('Valves'));
    expect(item('Valves').getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByText('Valves'));
    expect(item('Valves').getAttribute('aria-expanded')).toBe('false');
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('keeps the menu, Pin and the drag on a navigation leaf, and no star', () => {
    const onOpen = vi.fn();
    const onDragStart = vi.fn();
    const api = collections();
    render(
      <ScreenTree
        screens={SCREENS}
        navigation={NAVIGATION}
        onOpen={onOpen}
        onDragStart={onDragStart}
        collections={api}
      />
    );
    fireEvent.contextMenu(screen.getByText('First pump'));
    fireEvent.click(screen.getByText('Open in new tab'));
    expect(api.openMember).toHaveBeenCalledWith({ screen: 'plant/pumps/p1' }, { newTab: true });
    fireEvent.contextMenu(screen.getByText('First pump'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pin' }));
    expect(api.pin).toHaveBeenCalledWith({ screen: 'plant/pumps/p1' });
    expect(item('First pump').querySelector('.nav-tree__action--hover')).toBeNull();
    const row = item('First pump').querySelector<HTMLElement>(':scope > .nav-tree__row')!;
    fireEvent.dragStart(row, { dataTransfer: { setData: () => {}, effectAllowed: 'none' } });
    expect(onDragStart).toHaveBeenCalledWith({ screen: 'plant/pumps/p1' }, expect.anything());
  });

  it('marks the active screen in the navigation, opening its collapsed top-level group', () => {
    render(
      <ScreenTree
        screens={SCREENS}
        navigation={NAVIGATION}
        activeKey="plant/valves/v1"
        onOpen={() => {}}
      />
    );
    expect(item('Valves').getAttribute('aria-expanded')).toBe('true');
    expect(item('Valve One').getAttribute('aria-selected')).toBe('true');
    expect(stored().filter((id) => id.endsWith(NAV_OPENED_SUFFIX))).toHaveLength(1);
  });

  it('search finds a screen by label, title or id, and every screen under All screens', () => {
    render(<ScreenTree screens={SCREENS} navigation={NAVIGATION} onOpen={() => {}} />);
    const box = screen.getByRole('searchbox');
    // By the library's label and by the screen's own title: the leaf, and the folder row.
    fireEvent.change(box, { target: { value: 'first' } });
    expect(labels()).toEqual(['Browse', 'Pumping', 'First pump']);
    fireEvent.change(box, { target: { value: 'pump one' } });
    expect(labels()).toEqual([
      'Browse',
      'Pumping',
      'First pump',
      'All screens',
      'plant',
      'pumps',
      'Pump One',
    ]);
    // A screen the navigation does not name is still found.
    fireEvent.change(box, { target: { value: 'tank' } });
    expect(labels()).toEqual(['Browse', 'All screens', 'plant', 'tanks', 'Tank Level']);
  });

  it('skips screens that are not listed and names them in one warning', () => {
    const navigation = [
      { screen: 'plant/gone' },
      { label: 'Group', children: [{ screen: 'plant/pumps/p1' }, { screen: 'plant/also-gone' }] },
    ];
    const { rerender } = render(
      <ScreenTree screens={SCREENS} navigation={navigation} onOpen={() => {}} />
    );
    expect(labels()).toEqual(['Browse', 'Group', 'Pump One']);
    rerender(<ScreenTree screens={[...SCREENS]} navigation={navigation} onOpen={() => {}} />);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('plant/gone, plant/also-gone');
  });

  it('shows the same row twice when the library names a screen twice', () => {
    const navigation = [
      { label: 'A', children: [{ screen: 'plant/pumps/p1' }] },
      { label: 'B', children: [{ screen: 'plant/pumps/p1' }] },
    ];
    render(<ScreenTree screens={SCREENS} navigation={navigation} onOpen={() => {}} />);
    expect(childItems(item('A')).map((row) => row.textContent)).toEqual(['Pump One']);
    expect(childItems(item('B')).map((row) => row.textContent)).toEqual(['Pump One']);
  });
});

const DEEP_SCREENS: ManifestScreen[] = [
  ...SCREENS,
  entry('plant', 'unit-4-1', 'Unit 4-1'),
  entry('plant', 'zone/ab04c-xy1', 'Sensor Row'),
];

const DEEP = [
  { screen: 'plant/overview', label: 'Start here' },
  {
    label: 'Pumping',
    screen: 'plant/overview',
    children: [
      { screen: 'plant/pumps/p2' },
      {
        label: 'Spares',
        screen: 'plant/tanks/t1',
        children: [
          { screen: 'plant/pumps/p1', label: 'First pump' },
          { label: 'Cold store', children: [{ screen: 'plant/valves/v1' }] },
        ],
      },
    ],
  },
  { label: 'Valves', children: [{ screen: 'plant/valves/v1', label: 'Main valve' }] },
];

const INITIAL = [
  'Browse',
  'Start here',
  'Pumping',
  'Pump Two',
  'Spares',
  'First pump',
  'Cold store',
  'Valve One',
  'Valves',
];

describe('ScreenTree navigation: what is open', () => {
  it('opens the first two top-level entries and every group below the top level', () => {
    render(<ScreenTree screens={DEEP_SCREENS} navigation={DEEP} onOpen={() => {}} />);
    expect(labels()).toEqual(INITIAL);
    expect(item('Pumping').getAttribute('aria-expanded')).toBe('true');
    expect(item('Spares').getAttribute('aria-expanded')).toBe('true');
    expect(item('Cold store').getAttribute('aria-expanded')).toBe('true');
    expect(item('Valves').getAttribute('aria-expanded')).toBe('false');
    expect(stored()).toEqual([]);
  });

  it('starts every top-level group after the first two collapsed', () => {
    const navigation = ['A', 'B', 'C', 'D'].map((label, i) => ({
      label,
      children: [
        { screen: ['plant/overview', 'plant/pumps/p1', 'plant/pumps/p2', 'plant/valves/v1'][i] },
      ],
    }));
    render(<ScreenTree screens={SCREENS} navigation={navigation} onOpen={() => {}} />);
    expect(['A', 'B', 'C', 'D'].map((name) => item(name).getAttribute('aria-expanded'))).toEqual([
      'true',
      'true',
      'false',
      'false',
    ]);
  });

  it('remembers what was opened and collapsed across a remount', () => {
    const first = render(<ScreenTree screens={DEEP_SCREENS} navigation={DEEP} onOpen={() => {}} />);
    fireEvent.click(chevron('Spares'));
    fireEvent.click(screen.getByText('Valves'));
    const after = ['Browse', 'Start here', 'Pumping', 'Pump Two', 'Spares', 'Valves', 'Main valve'];
    expect(labels()).toEqual(after);
    // The collapsed inner group is stored by its id, the opened top-level one with the suffix.
    expect(stored()).toHaveLength(2);
    expect(stored().filter((id) => id.endsWith(NAV_OPENED_SUFFIX))).toHaveLength(1);
    first.unmount();
    render(<ScreenTree screens={DEEP_SCREENS} navigation={DEEP} onOpen={() => {}} />);
    expect(labels()).toEqual(after);
    // Back to how they started, nothing is stored.
    fireEvent.click(chevron('Spares'));
    fireEvent.click(screen.getByText('Valves'));
    expect(labels()).toEqual(INITIAL);
    expect(stored()).toEqual([]);
  });

  it('opens the path to the open screen and marks it; the path can be collapsed again', () => {
    const view = render(
      <ScreenTree
        screens={DEEP_SCREENS}
        navigation={DEEP}
        activeKey="plant/pumps/p1"
        onOpen={() => {}}
      />
    );
    expect(item('Spares').getAttribute('aria-expanded')).toBe('true');
    expect(item('First pump').getAttribute('aria-selected')).toBe('true');
    fireEvent.click(chevron('Spares'));
    // A new manifest of the same screens does not open it again.
    view.rerender(
      <ScreenTree
        screens={[...DEEP_SCREENS]}
        navigation={DEEP}
        activeKey="plant/pumps/p1"
        onOpen={() => {}}
      />
    );
    expect(item('Spares').getAttribute('aria-expanded')).toBe('false');
    // Another screen becomes the open one: its path opens, through a collapsed top group too.
    fireEvent.click(chevron('Pumping'));
    view.rerender(
      <ScreenTree
        screens={DEEP_SCREENS}
        navigation={DEEP}
        activeKey="plant/pumps/p2"
        onOpen={() => {}}
      />
    );
    expect(item('Pump Two').getAttribute('aria-selected')).toBe('true');
  });

  it('leaves the tree alone when the open screen already shows somewhere', () => {
    // Valve One shows under Cold store; its entry under the collapsed Valves stays hidden.
    render(
      <ScreenTree
        screens={DEEP_SCREENS}
        navigation={DEEP}
        activeKey="plant/valves/v1"
        onOpen={() => {}}
      />
    );
    expect(labels()).toEqual(INITIAL);
    expect(item('Valve One').getAttribute('aria-selected')).toBe('true');
    expect(stored()).toEqual([]);
  });

  it('a group that names a screen opens it and itself from its name; its arrow only toggles', () => {
    const onOpen = vi.fn();
    render(<ScreenTree screens={DEEP_SCREENS} navigation={DEEP} onOpen={onOpen} />);
    fireEvent.click(chevron('Spares'));
    expect(item('Spares').getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(chevron('Spares'));
    expect(item('Spares').getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(chevron('Spares'));
    expect(item('Spares').getAttribute('aria-expanded')).toBe('false');
    expect(onOpen).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Spares'));
    expect(onOpen).toHaveBeenLastCalledWith('plant/tanks/t1', 'replace');
    expect(item('Spares').getAttribute('aria-expanded')).toBe('true');
    // The name opens, it never collapses.
    fireEvent.click(screen.getByText('Spares'));
    expect(item('Spares').getAttribute('aria-expanded')).toBe('true');
    expect(onOpen).toHaveBeenCalledTimes(2);
  });
});

describe('numberedLabels', () => {
  it('reads the numbers of labels named alike, without leading zeros', () => {
    const arcs = Array.from({ length: 12 }, (_, i) => `AR${String(i + 1).padStart(2, '0')}`);
    expect(numberedLabels(arcs)).toEqual(Array.from({ length: 12 }, (_, i) => String(i + 1)));
    expect(numberedLabels(['Sector 1', 'Sector 2', 'Sector 3'])).toEqual(['1', '2', '3']);
  });

  it('is null for mixed stems, an unnumbered label, fewer than two, or a 4-digit number', () => {
    expect(numberedLabels(['AR01', 'BR02'])).toBeNull();
    expect(numberedLabels(['Sector 1', 'Sector'])).toBeNull();
    expect(numberedLabels(['Overview', 'Sector 2'])).toBeNull();
    expect(numberedLabels(['AR01'])).toBeNull();
    expect(numberedLabels([])).toBeNull();
    expect(numberedLabels(['Run 1000', 'Run 1001'])).toBeNull();
  });
});

describe('ScreenTree navigation groups below the top level', () => {
  const RING: ManifestScreen[] = [
    ...['AR01', 'AR02', 'AR03', 'AR12'].map((title) => entry('ring', title.toLowerCase(), title)),
    entry('ring', 'injector', 'Injector'),
    entry('ring', 'extraction', 'Extraction'),
  ];
  const RING_NAVIGATION = [
    {
      label: 'Ring',
      children: [
        {
          label: 'Arcs',
          children: ['ar01', 'ar02', 'ar03', 'ar12'].map((id) => ({ screen: `ring/${id}` })),
        },
        {
          label: 'Transfer',
          children: [{ screen: 'ring/injector' }, { screen: 'ring/extraction' }],
        },
      ],
    },
  ];

  it('shows numbered leaves as chips, named and titled by their full label', () => {
    render(
      <ScreenTree
        screens={RING}
        navigation={RING_NAVIGATION}
        activeKey="ring/ar03"
        onOpen={() => {}}
      />
    );
    const chips = Array.from(document.querySelectorAll<HTMLElement>('.nav-tree__item--chip'));
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual([
      'AR01',
      'AR02',
      'AR03',
      'AR12',
    ]);
    expect(
      chips.map(
        (chip) => chip.querySelector(':scope > .nav-tree__row .nav-tree__label')?.textContent
      )
    ).toEqual(['1', '2', '3', '12']);
    for (const chip of chips) {
      expect(chip.getAttribute('role')).toBe('treeitem');
      expect(chip.getAttribute('title')).toBe(chip.getAttribute('aria-label'));
      expect(chip.classList.contains('screen-tree__chip')).toBe(true);
      expect(chip.querySelector('.nav-tree__icon')).toBeNull();
    }
    expect(item('AR03').getAttribute('aria-selected')).toBe('true');
    expect(item('AR01').getAttribute('aria-selected')).toBe('false');
    expect(childItems(item('Arcs'))).toEqual(chips);
  });

  it("opens a chip's screen on click", () => {
    const onOpen = vi.fn();
    render(<ScreenTree screens={RING} navigation={RING_NAVIGATION} onOpen={onOpen} />);
    fireEvent.click(item('AR12').querySelector(':scope > .nav-tree__row')!);
    expect(onOpen).toHaveBeenLastCalledWith('ring/ar12', 'replace');
  });

  it('shows any other group as an open caption with plain rows, no icon on either', () => {
    render(<ScreenTree screens={RING} navigation={RING_NAVIGATION} onOpen={() => {}} />);
    for (const name of ['Arcs', 'Transfer']) {
      expect(item(name).classList.contains('screen-tree__caption'), name).toBe(true);
      expect(item(name).classList.contains('screen-tree__top'), name).toBe(false);
      expect(item(name).getAttribute('aria-expanded'), name).toBe('true');
      expect(item(name).querySelector(':scope > .nav-tree__row .nav-tree__icon'), name).toBeNull();
    }
    for (const name of ['Injector', 'Extraction']) {
      const row = item(name);
      expect(row.classList.contains('nav-tree__item--chip'), name).toBe(false);
      expect(row.classList.contains('screen-tree__chip'), name).toBe(false);
      expect(row.querySelector('.nav-tree__icon'), name).toBeNull();
    }
    expect(childItems(item('Transfer')).map((row) => row.textContent)).toEqual([
      'Injector',
      'Extraction',
    ]);
  });

  it('keeps a top-level group of numbered leaves as plain rows', () => {
    const navigation = [
      { label: 'Arcs', children: ['ar01', 'ar02'].map((id) => ({ screen: `ring/${id}` })) },
    ];
    render(<ScreenTree screens={RING} navigation={navigation} onOpen={() => {}} />);
    expect(document.querySelector('.nav-tree__item--chip')).toBeNull();
    expect(childItems(item('Arcs')).map((row) => row.textContent)).toEqual(['AR01', 'AR02']);
  });
});

describe('ScreenTree navigation: a top-level group after the first two', () => {
  it('starts collapsed, remembers being opened across a remount, and forgets on collapse', () => {
    const first = render(
      <ScreenTree screens={SCREENS} navigation={NAVIGATION} onOpen={() => {}} />
    );
    expect(item('Valves').getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(chevron('Valves'));
    expect(item('Valves').getAttribute('aria-expanded')).toBe('true');
    const opened = stored();
    expect(opened).toHaveLength(1);
    expect(opened[0]!.endsWith(NAV_OPENED_SUFFIX)).toBe(true);
    first.unmount();
    render(<ScreenTree screens={SCREENS} navigation={NAVIGATION} onOpen={() => {}} />);
    expect(item('Valves').getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(chevron('Valves'));
    expect(item('Valves').getAttribute('aria-expanded')).toBe('false');
    expect(stored()).toEqual([]);
  });
});

describe('ScreenTree filter: separators', () => {
  const found = (query: string): string[] => {
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: query } });
    return labels().filter((label) => label === 'Unit 4-1' || label === 'Sensor Row');
  };

  it.each(['unit-4-1', 'UNIT_4_1', 'Unit.4.1', 'unit 4 1', 'unit/4:1', 'Unit_4'])(
    'finds a screen by its id typed as %s, without a navigation',
    (query) => {
      render(<ScreenTree screens={DEEP_SCREENS} onOpen={() => {}} />);
      expect(found(query)).toEqual(['Unit 4-1']);
    }
  );

  it.each(['AB04C:XY1', 'ab04c_xy1', 'AB04C-XY1', 'zone/ab04c-xy1', 'XY1'])(
    'finds a screen by its id typed as %s',
    (query) => {
      render(<ScreenTree screens={DEEP_SCREENS} onOpen={() => {}} />);
      expect(found(query)).toEqual(['Sensor Row']);
    }
  );

  it('folds the title and a navigation label the same way', () => {
    const navigation = [
      { screen: 'plant/zone/ab04c-xy1', label: 'Row_7:North' },
      { label: 'Units', children: [{ screen: 'plant/unit-4-1' }] },
    ];
    render(<ScreenTree screens={DEEP_SCREENS} navigation={navigation} onOpen={() => {}} />);
    const box = screen.getByRole('searchbox');
    fireEvent.change(box, { target: { value: 'row-7 north' } });
    expect(labels()).toEqual(['Browse', 'Row_7:North']);
    fireEvent.change(box, { target: { value: 'UNIT_4_1' } });
    expect(labels()).toEqual(['Browse', 'Units', 'Unit 4-1', 'All screens', 'plant', 'Unit 4-1']);
  });

  it('still matches from the start of a part only, and nothing on separators alone', () => {
    render(<ScreenTree screens={DEEP_SCREENS} onOpen={() => {}} />);
    expect(found('nit_4_1')).toEqual([]);
    expect(found('4c_xy1')).toEqual([]);
    expect(found('_:_')).toEqual([]);
  });
});

describe('ScreenTree without a usable navigation', () => {
  const plain = () => {
    const { unmount } = render(<ScreenTree screens={SCREENS} onOpen={() => {}} />);
    const out = labels();
    unmount();
    return out;
  };

  it('an invalid navigation leaves the folder tree and warns once', () => {
    const expected = plain();
    expect(expected[0]).toBe('Browse');
    const invalid = [{ label: 'No children, no screen' }];
    const { rerender } = render(
      <ScreenTree screens={SCREENS} navigation={invalid} onOpen={() => {}} />
    );
    expect(labels()).toEqual(expected);
    rerender(<ScreenTree screens={[...SCREENS]} navigation={invalid} onOpen={() => {}} />);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('navigation[0]: neither a screen nor a group');
  });

  it.each([
    ['an empty navigation', []],
    ['a navigation naming no listed screen', [{ screen: 'plant/gone' }]],
    ['no navigation', undefined],
    ['a null navigation', null],
  ])('%s leaves the folder tree', (_name, navigation) => {
    const expected = plain();
    render(<ScreenTree screens={SCREENS} navigation={navigation} onOpen={() => {}} />);
    expect(labels()).toEqual(expected);
  });
});
