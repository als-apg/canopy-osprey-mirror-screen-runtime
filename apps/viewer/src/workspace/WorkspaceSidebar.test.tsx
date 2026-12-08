// WorkspaceSidebar + usePaneSplitter: the screen browser's splitter (the same
// grip-pill splitter idiom as the host shell). jsdom has no layout and no PointerEvent, so
// pointer events are MouseEvents of the pointer types (React keys on the
// type) and an unsized pane "measures" as the 256 px stylesheet default. The stylesheet
// (paneSplitter.css) lays the splitter over the browser's edge, taking no layout width.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ManifestScreen } from '../api.js';
import { formatShortcut } from '../screenActions/shortcuts.js';
import {
  getBrowseAllFiles,
  hidePinnedKey,
  hideRecentKey,
  resetShowSubScreensStore,
  setBrowseAllFiles,
  setShowPinned,
  setShowRecent,
  setShowSubScreens,
} from '../screenList.js';
import type { Member } from './collections.js';
import { memberKey } from './collections.js';
import { EMPTY_STATE } from './useCollections.js';
import { CollectionsPopover } from './CollectionsPopover.js';
import {
  HOST_SHELL_CAPABILITIES,
  HostCapabilitiesContext,
  STANDALONE_CAPABILITIES,
} from './host/hostCapabilities.js';
import type { CollectionsPopoverProps } from './CollectionsPopover.js';
import { QuickOpen } from './QuickOpen.js';
import { ScreenTree } from './ScreenTree.js';
import type { BrowseCollections } from './ScreenTree.js';
import { parseSplitterState } from './usePaneSplitter.js';
import {
  BROWSE_ALL_FILES_LABEL,
  SIDEBAR_DEFAULT,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  SIDEBAR_MENU_LABEL,
  SIDEBAR_SEARCH_CLEAR_LABEL,
  SIDEBAR_SEARCH_LABEL,
  SIDEBAR_SEARCH_PLACEHOLDER,
  SHOW_PINNED_LABEL,
  SHOW_RECENT_LABEL,
  SHOW_SUB_SCREENS_LABEL,
  QUICK_OPEN_ENTRY_LABEL,
  WorkspaceSidebar,
  sidebarStorageKey,
} from './WorkspaceSidebar.js';

const KEY = 'canopy-workspace-sidebar:/';

function renderSidebar(basename = '/') {
  return render(
    <div>
      <WorkspaceSidebar basename={basename}>
        <input aria-label="tree probe" />
      </WorkspaceSidebar>
    </div>
  );
}

const handle = () => screen.getByRole('separator', { name: 'Resize screen browser' });
// The aside, not handle().previousElementSibling: a collapsed pane has the rail between.
const pane = () => document.querySelector('aside.workspace__sidebar') as HTMLElement;
const stored = (key = KEY) => parseSplitterState(localStorage.getItem(key));

function pointer(type: string, clientX: number) {
  fireEvent(handle(), new MouseEvent(type, { bubbles: true, cancelable: true, clientX }));
}

function drag(from: number, to: number) {
  pointer('pointerdown', from);
  pointer('pointermove', to);
  pointer('pointerup', to);
}

/** A Storage stand-in (Node >= 25 shadows jsdom's localStorage with an unusable global). */
function memoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  window.innerWidth = 1600;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('sidebarStorageKey', () => {
  it('scopes the record to the base path, trailing slash or not', () => {
    expect(sidebarStorageKey('/')).toBe('canopy-workspace-sidebar:/');
    expect(sidebarStorageKey('')).toBe('canopy-workspace-sidebar:/');
    expect(sidebarStorageKey('/u/alice/panel/canopy/')).toBe(
      'canopy-workspace-sidebar:/u/alice/panel/canopy'
    );
    expect(sidebarStorageKey('/u/alice/panel/canopy')).toBe(
      sidebarStorageKey('/u/alice/panel/canopy/')
    );
    expect(sidebarStorageKey('/u/alice/panel/canopy')).not.toBe(
      sidebarStorageKey('/u/bob/panel/canopy')
    );
  });
});

describe('WorkspaceSidebar splitter', () => {
  it('is a focusable vertical separator beside the pane, unsized by default', () => {
    renderSidebar();
    const h = handle();
    expect(h.getAttribute('aria-orientation')).toBe('vertical');
    expect(h.tabIndex).toBe(0);
    expect(h.getAttribute('aria-valuemin')).toBe(String(SIDEBAR_MIN));
    expect(h.getAttribute('aria-valuemax')).toBe(String(SIDEBAR_MAX));
    expect(h.getAttribute('aria-valuenow')).toBe(String(SIDEBAR_DEFAULT));
    expect(pane().tagName).toBe('ASIDE');
    expect(pane().style.flexBasis).toBe('');
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('drags the width and persists {size, collapsed} on release', () => {
    renderSidebar();
    pointer('pointerdown', 300);
    expect(pane().hasAttribute('data-splitter-dragging')).toBe(true);
    expect(handle().classList.contains('dragging')).toBe(true);
    pointer('pointermove', 400);
    // Nothing persists mid-drag.
    expect(localStorage.getItem(KEY)).toBeNull();
    pointer('pointerup', 400);
    expect(pane().style.flexBasis).toBe('356px');
    expect(pane().style.maxWidth).toBe('356px');
    expect(pane().hasAttribute('data-splitter-dragging')).toBe(false);
    expect(handle().classList.contains('dragging')).toBe(false);
    expect(handle().getAttribute('aria-valuenow')).toBe('356');
    expect(stored()).toEqual({ size: 356, collapsed: false });
  });

  it('clamps a drag to 180-560 px', () => {
    renderSidebar();
    drag(300, 1500);
    expect(pane().style.flexBasis).toBe(`${SIDEBAR_MAX}px`);
    drag(300, -900);
    expect(pane().style.flexBasis).toBe(`${SIDEBAR_MIN}px`);
    expect(stored()).toEqual({ size: SIDEBAR_MIN, collapsed: false });
  });

  it('caps the width at 60 % of a narrow window', () => {
    window.innerWidth = 500;
    renderSidebar();
    expect(handle().getAttribute('aria-valuemax')).toBe('300');
    drag(300, 900);
    expect(pane().style.flexBasis).toBe('300px');
  });

  it('a press that never moves commits nothing', () => {
    renderSidebar();
    pointer('pointerdown', 300);
    pointer('pointerup', 300);
    expect(pane().style.flexBasis).toBe('');
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('arrow keys nudge by 16 px, clamped', () => {
    renderSidebar();
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    expect(pane().style.flexBasis).toBe(`${SIDEBAR_DEFAULT + 16}px`);
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(pane().style.flexBasis).toBe(`${SIDEBAR_DEFAULT - 16}px`);
    expect(stored()).toEqual({ size: SIDEBAR_DEFAULT - 16, collapsed: false });
    for (let i = 0; i < 10; i++) fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(pane().style.flexBasis).toBe(`${SIDEBAR_MIN}px`);
    // Other keys are left alone.
    fireEvent.keyDown(handle(), { key: 'ArrowUp' });
    expect(pane().style.flexBasis).toBe(`${SIDEBAR_MIN}px`);
  });

  it('double-click collapses and restores the previous width', () => {
    renderSidebar();
    drag(300, 380);
    expect(pane().style.flexBasis).toBe('336px');

    fireEvent.doubleClick(handle());
    expect(pane().style.flexBasis).toBe('0px');
    expect(pane().hasAttribute('data-collapsed')).toBe(true);
    expect(stored()).toEqual({ size: 336, collapsed: true });

    fireEvent.doubleClick(handle());
    expect(pane().style.flexBasis).toBe('336px');
    expect(pane().hasAttribute('data-collapsed')).toBe(false);
    expect(stored()).toEqual({ size: 336, collapsed: false });
  });

  it('Enter and Space toggle the collapse too', () => {
    renderSidebar();
    fireEvent.keyDown(handle(), { key: 'Enter' });
    expect(pane().style.flexBasis).toBe('0px');
    expect(stored()).toEqual({ size: SIDEBAR_DEFAULT, collapsed: true });
    fireEvent.keyDown(handle(), { key: ' ' });
    expect(pane().style.flexBasis).toBe(`${SIDEBAR_DEFAULT}px`);
  });

  it('a drag from collapsed starts at 0 and expands', () => {
    renderSidebar();
    fireEvent.doubleClick(handle());
    drag(10, 210);
    expect(pane().style.flexBasis).toBe('200px');
    expect(stored()).toEqual({ size: 200, collapsed: false });
  });

  it('restores the stored record on mount, collapsed included', () => {
    localStorage.setItem(KEY, JSON.stringify({ size: 420, collapsed: false }));
    renderSidebar();
    expect(pane().style.flexBasis).toBe('420px');
    cleanup();

    localStorage.setItem(KEY, JSON.stringify({ size: 420, collapsed: true }));
    renderSidebar();
    expect(pane().style.flexBasis).toBe('0px');
    fireEvent.doubleClick(handle());
    expect(pane().style.flexBasis).toBe('420px');
  });

  it('clamps a stored size from outside the bounds', () => {
    localStorage.setItem(KEY, JSON.stringify({ size: 9000, collapsed: false }));
    renderSidebar();
    expect(pane().style.flexBasis).toBe(`${SIDEBAR_MAX}px`);
  });

  it('ignores an unusable stored record', () => {
    localStorage.setItem(KEY, 'not json');
    renderSidebar();
    expect(pane().style.flexBasis).toBe('');
    cleanup();
    localStorage.setItem(KEY, JSON.stringify({ size: 'wide' }));
    renderSidebar();
    expect(pane().style.flexBasis).toBe('');
  });

  it('keeps one record per base path', () => {
    const alice = sidebarStorageKey('/u/alice/panel/canopy/');
    const bob = sidebarStorageKey('/u/bob/panel/canopy/');
    localStorage.setItem(bob, JSON.stringify({ size: 500, collapsed: false }));

    renderSidebar('/u/alice/panel/canopy/');
    expect(pane().style.flexBasis).toBe('');
    drag(300, 320);
    expect(stored(alice)).toEqual({ size: SIDEBAR_DEFAULT + 20, collapsed: false });
    expect(stored(bob)).toEqual({ size: 500, collapsed: false });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('falls back to the default and still resizes when storage throws', () => {
    const getItem = vi.fn(() => {
      throw new Error('SecurityError');
    });
    const setItem = vi.fn(() => {
      throw new Error('QuotaExceededError');
    });
    vi.stubGlobal('localStorage', { ...memoryStorage(), getItem, setItem });
    renderSidebar();
    expect(getItem).toHaveBeenCalledWith(KEY);
    expect(pane().style.flexBasis).toBe('');
    drag(300, 340);
    expect(pane().style.flexBasis).toBe(`${SIDEBAR_DEFAULT + 40}px`);
    fireEvent.doubleClick(handle());
    expect(pane().style.flexBasis).toBe('0px');
    expect(setItem).toHaveBeenCalled();
  });

  it('works without any localStorage', () => {
    vi.stubGlobal('localStorage', undefined);
    renderSidebar();
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    expect(pane().style.flexBasis).toBe(`${SIDEBAR_DEFAULT + 16}px`);
  });
});

describe('WorkspaceSidebar header', () => {
  afterEach(cleanup);

  it('renders the header above the tree, inside the pane', () => {
    render(
      <WorkspaceSidebar basename="/" header={<span data-testid="page-popovers" />}>
        <input aria-label="tree probe" />
      </WorkspaceSidebar>
    );
    const header = screen.getByTestId('workspace-sidebar-header');
    const tree = screen.getByRole('textbox', { name: 'tree probe' });
    expect(header.parentElement).toBe(tree.parentElement);
    expect(header.parentElement?.tagName).toBe('ASIDE');
    expect(header.nextElementSibling).toBe(tree);
    expect(header.contains(screen.getByTestId('page-popovers'))).toBe(true);
  });

  it('holds the search field, then a group of the options menu and the collapse control', () => {
    renderSidebar();
    const header = screen.getByTestId('workspace-sidebar-header');
    const search = header.querySelector<HTMLElement>('.workspace__sidebar-search')!;
    const group = header.querySelector<HTMLElement>('.workspace__sidebar-tools')!;
    expect(search.contains(screen.getByRole('searchbox', { name: SIDEBAR_SEARCH_LABEL }))).toBe(
      true
    );
    expect(group.querySelectorAll('button')).toHaveLength(2);
    expect(within(group).getByRole('button', { name: SIDEBAR_MENU_LABEL })).toBe(
      group.firstElementChild
    );
    expect(within(group).getByRole('button', { name: 'Collapse screen browser' })).toBe(
      group.lastElementChild
    );
    expect(search.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('WorkspaceSidebar collapse control', () => {
  const collapseBtn = () => screen.getByRole('button', { name: 'Collapse screen browser' });
  const expandBtn = () => screen.getByRole('button', { name: 'Expand screen browser' });
  const rail = () => screen.getByTestId('workspace-sidebar-rail');

  it('a visible chevron in the header names the pane it controls', () => {
    render(
      <WorkspaceSidebar basename="/">
        <input aria-label="tree probe" />
      </WorkspaceSidebar>
    );
    const btn = collapseBtn();
    expect(btn.closest('[data-testid="workspace-sidebar-header"]')).not.toBeNull();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    const id = btn.getAttribute('aria-controls');
    expect(id).toBeTruthy();
    expect(document.getElementById(id!)).toBe(pane());
    expect(screen.queryByTestId('workspace-sidebar-rail')).toBeNull();
  });

  it('collapses to a rail with an expand button, and back', () => {
    renderSidebar();
    fireEvent.click(collapseBtn());
    expect(pane().hasAttribute('data-collapsed')).toBe(true);
    expect(pane().style.flexBasis).toBe('0px');
    expect(stored()).toEqual({ size: SIDEBAR_DEFAULT, collapsed: true });

    const r = rail();
    expect(r.classList.contains('workspace__sidebar-rail')).toBe(true);
    // The rail replaces the pane on screen: it sits between pane and splitter.
    expect(r.nextElementSibling).toBe(handle());
    expect(r.previousElementSibling?.tagName).toBe('ASIDE');
    const btn = expandBtn();
    expect(r.contains(btn)).toBe(true);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.getAttribute('aria-controls')).toBe(r.previousElementSibling?.id);
    // Focus follows the control that replaced the one pressed.
    expect(document.activeElement).toBe(btn);

    fireEvent.click(btn);
    expect(pane().hasAttribute('data-collapsed')).toBe(false);
    expect(pane().style.flexBasis).toBe(`${SIDEBAR_DEFAULT}px`);
    expect(screen.queryByTestId('workspace-sidebar-rail')).toBeNull();
    expect(collapseBtn().getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(collapseBtn());
  });

  it('the rail shows for a collapse from the splitter or from storage', () => {
    renderSidebar();
    fireEvent.doubleClick(handle());
    expect(expandBtn().getAttribute('aria-expanded')).toBe('false');
    // A splitter toggle leaves focus where it was.
    expect(document.activeElement).not.toBe(expandBtn());
    cleanup();

    localStorage.setItem(KEY, JSON.stringify({ size: 400, collapsed: true }));
    renderSidebar();
    expect(rail()).toBeTruthy();
    fireEvent.click(expandBtn());
    expect(pane().style.flexBasis).toBe('400px');
  });

  it('Home and End on the splitter jump to min and max', () => {
    renderSidebar();
    fireEvent.keyDown(handle(), { key: 'End' });
    expect(pane().style.flexBasis).toBe(`${SIDEBAR_MAX}px`);
    expect(handle().getAttribute('aria-valuenow')).toBe(String(SIDEBAR_MAX));
    fireEvent.keyDown(handle(), { key: 'Home' });
    expect(pane().style.flexBasis).toBe(`${SIDEBAR_MIN}px`);
    expect(stored()).toEqual({ size: SIDEBAR_MIN, collapsed: false });
  });
});

// --- the header with a tree, in both layouts -----------------------------------

function entry(category: string, id: string, title: string): ManifestScreen {
  return { id, kind: 'ir', title, category, path: `screens/${category}/${id}.screen.json` };
}

const SCREENS: ManifestScreen[] = [
  entry('transfer', 'bts/a', 'Alpha BTS'),
  entry('transfer', 'gtl/c', 'GTL Overview'),
  entry('transfer', 'bts/embedded/part', 'BTS Part'),
];

function collectionsApi(): CollectionsPopoverProps['api'] {
  return {
    enabled: true,
    collections: [],
    shown: [],
    tick: vi.fn(() => Promise.resolve()),
    untick: vi.fn(() => Promise.resolve()),
    openAll: vi.fn(),
  };
}

function renderLayout(options: { compact?: boolean; collections?: boolean } = {}) {
  const { compact = true, collections = true } = options;
  return render(
    <HostCapabilitiesContext.Provider
      value={compact ? HOST_SHELL_CAPABILITIES : STANDALONE_CAPABILITIES}
    >
      <WorkspaceSidebar
        basename="/"
        collections={collections}
        header={
          <>
            {collections && (
              <CollectionsPopover api={collectionsApi()} onSave={() => {}} trigger={false} />
            )}
            <QuickOpen screens={SCREENS} tools={[]} onOpen={() => {}} mac trigger={false} />
          </>
        }
      >
        <ScreenTree screens={SCREENS} onOpen={() => {}} />
      </WorkspaceSidebar>
    </HostCapabilitiesContext.Provider>
  );
}

const headerRow = () => screen.getByTestId('workspace-sidebar-header');
const field = () => screen.getByRole('searchbox', { name: SIDEBAR_SEARCH_LABEL });
const menuButton = () => screen.getByRole('button', { name: SIDEBAR_MENU_LABEL });
const treeText = () => document.querySelector('nav.screen-tree')?.textContent ?? '';

describe.each([
  ['in the host', true],
  ['standalone', false],
])('WorkspaceSidebar header %s', (_layout, compact) => {
  beforeEach(() => resetShowSubScreensStore());
  const renderHeader = (options: { collections?: boolean } = {}) =>
    renderLayout({ compact, ...options });

  it('is one row: search field, sidebar menu, collapse chevron, in that order', () => {
    renderHeader();
    const row = headerRow();
    const input = field();
    expect(input.getAttribute('placeholder')).toBe(SIDEBAR_SEARCH_PLACEHOLDER);
    // The tree search's id, so primary+K typed in it still reaches quick open.
    expect(input.id).toBe('screen-tree-search');
    // The platform-formatted shortcut sits inside the field.
    expect(row.querySelector('kbd')?.textContent).toBe(formatShortcut('k'));
    const parts = [
      input,
      menuButton(),
      screen.getByRole('button', { name: 'Collapse screen browser' }),
    ];
    for (const part of parts) expect(row.contains(part)).toBe(true);
    for (let i = 1; i < parts.length; i++) {
      expect(
        parts[i - 1]!.compareDocumentPosition(parts[i]!) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
    // One row: no Quick open button, no Collections trigger.
    expect(screen.queryByRole('button', { name: /Quick open/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Collections' })).toBeNull();
    // Only the header's field: the tree drops its own controls row.
    expect(document.querySelectorAll('#screen-tree-search')).toHaveLength(1);
    expect(screen.queryByRole('checkbox', { name: /Show sub-screens/ })).toBeNull();
  });

  it('typing in the field narrows the tree and never opens quick open', () => {
    renderHeader();
    expect(treeText()).toContain('Alpha BTS');
    expect(treeText()).toContain('GTL Overview');
    fireEvent.change(field(), { target: { value: 'gtl' } });
    expect(treeText()).toContain('GTL Overview');
    expect(treeText()).not.toContain('Alpha BTS');
    expect(screen.queryByRole('dialog', { name: 'Quick open' })).toBeNull();
    fireEvent.change(field(), { target: { value: '' } });
    expect(treeText()).toContain('Alpha BTS');
  });

  it('primary+K with focus in the field opens quick open', () => {
    renderHeader();
    field().focus();
    fireEvent.keyDown(field(), { key: 'k', metaKey: true });
    expect(screen.getByRole('dialog', { name: 'Quick open' })).toBeTruthy();
  });

  it('Show sub-screens in the menu toggles the store, and the store re-renders the tree', () => {
    renderHeader();
    expect(treeText()).not.toContain('BTS Part');
    fireEvent.click(menuButton());
    const menu = screen.getByRole('menu', { name: SIDEBAR_MENU_LABEL });
    const item = within(menu).getByRole('menuitemcheckbox', { name: 'Show sub-screens' });
    expect(item.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(item);
    expect(treeText()).toContain('BTS Part');
    expect(localStorage.getItem('canopy-viewer:show-sub-screens:/')).toBe('1');
    // A write from anywhere else (the host header, say) reaches the tree too.
    act(() => setShowSubScreens(false));
    expect(treeText()).not.toContain('BTS Part');
  });

  it('Collections\u2026 expands a collapsed sidebar, then opens the popover', () => {
    renderHeader();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse screen browser' }));
    expect(pane().hasAttribute('data-collapsed')).toBe(true);
    fireEvent.click(menuButton());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Collections\u2026' }));
    expect(pane().hasAttribute('data-collapsed')).toBe(false);
    expect(document.querySelector('.collections-popover__body')).not.toBeNull();
  });

  it('Browse all files in the menu toggles the remembered choice', () => {
    setBrowseAllFiles(false);
    renderHeader();
    fireEvent.click(menuButton());
    const menu = screen.getByRole('menu', { name: SIDEBAR_MENU_LABEL });
    const item = within(menu).getByRole('menuitemcheckbox', { name: BROWSE_ALL_FILES_LABEL });
    expect(item.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(item);
    expect(getBrowseAllFiles()).toBe(true);
    expect(localStorage.getItem('canopy-viewer:browse-all-files:/')).toBe('1');
    act(() => setBrowseAllFiles(false));
  });

  it('omits Collections\u2026 when collections are off', () => {
    renderHeader({ collections: false });
    fireEvent.click(menuButton());
    expect(screen.getByRole('menuitemcheckbox', { name: 'Show sub-screens' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Collections\u2026' })).toBeNull();
  });

  it('collapses to a rail holding only the expand button, and back', () => {
    renderHeader();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse screen browser' }));
    const rail = screen.getByTestId('workspace-sidebar-rail');
    expect(rail.querySelectorAll('button')).toHaveLength(1);
    expect(rail.querySelector('input')).toBeNull();
    fireEvent.click(within(rail).getByRole('button', { name: 'Expand screen browser' }));
    expect(screen.queryByTestId('workspace-sidebar-rail')).toBeNull();
    expect(field()).toBeTruthy();
  });

  it('Quick open in the menu opens the palette, and Esc returns to the menu button', () => {
    vi.useFakeTimers();
    try {
      renderHeader();
      fireEvent.click(menuButton());
      fireEvent.click(
        screen.getByRole('menuitem', { name: new RegExp(`^${QUICK_OPEN_ENTRY_LABEL}`) })
      );
      const input = screen.getByRole('combobox', { name: 'Quick open' });
      fireEvent.keyDown(input, { key: 'Escape' });
      act(() => vi.runAllTimers());
      expect(screen.queryByRole('dialog', { name: 'Quick open' })).toBeNull();
      expect(document.activeElement).toBe(menuButton());
    } finally {
      vi.useRealTimers();
    }
  });

  it('Esc in the field clears it, and so does its clear button', () => {
    renderHeader();
    fireEvent.change(field(), { target: { value: 'gtl' } });
    expect(headerRow().querySelector('kbd')).toBeNull();
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect((field() as HTMLInputElement).value).toBe('');
    expect(treeText()).toContain('Alpha BTS');
    fireEvent.change(field(), { target: { value: 'gtl' } });
    fireEvent.click(screen.getByRole('button', { name: SIDEBAR_SEARCH_CLEAR_LABEL }));
    expect((field() as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(field());
  });
});

describe('paneSplitter.css', () => {
  const css = readFileSync(
    createRequire(import.meta.url).resolve('./paneSplitter.css'),
    'utf8'
  ).replace(/\/\*[\s\S]*?\*\//g, '');
  /** The declarations of the first rule whose selector is exactly `selector`. */
  function body(selector: string): string {
    for (const rule of css.split('}')) {
      const [head, decls = ''] = rule.split('{');
      if (head!.trim() === selector) return decls;
    }
    return '';
  }
  const px = (value: string) => Number(value.replace('px', ''));

  it('takes no layout width: a 6 px hit area laid over the browser side of the line only', () => {
    const splitter = body('.pane-splitter');
    const basis = /flex\s*:\s*0 0 (\d+)px/.exec(splitter)![1]!;
    const margins = /margin-inline\s*:\s*(-\d+px) (\d+)/.exec(splitter)!;
    expect(px(basis)).toBe(6);
    expect(px(basis) + px(margins[1]!)).toBe(0);
    expect(Number(margins[2])).toBe(0);
    // Over the browser's positioned parts beside it; a resize cursor.
    expect(splitter).toMatch(/position\s*:\s*relative/);
    expect(splitter).toMatch(/z-index\s*:\s*1/);
    expect(splitter).toMatch(/cursor\s*:\s*col-resize/);
    expect(splitter).toMatch(/background\s*:\s*transparent/);
  });

  it('paints the accent 2 px over the line, and the pill, only on hover, drag and focus', () => {
    const accent = body('.pane-splitter::before');
    expect(accent).toMatch(/width\s*:\s*2px/);
    expect(accent).toMatch(/right\s*:\s*0/);
    expect(accent).toMatch(/background\s*:\s*transparent/);
    expect(
      body(
        '.pane-splitter:hover::before,\n.pane-splitter.dragging::before,\n.pane-splitter:focus-visible::before'
      )
    ).toMatch(/background\s*:\s*var\(--canopy-accent\)/);
    expect(body('.pane-splitter::after')).toMatch(/opacity\s*:\s*0/);
    expect(
      body(
        '.pane-splitter:hover::after,\n.pane-splitter.dragging::after,\n.pane-splitter:focus-visible::after'
      )
    ).toMatch(/opacity\s*:\s*1/);
  });

  it('a collapsed browser\u2019s rail draws the boundary line', () => {
    expect(body('.workspace__sidebar-rail')).toMatch(
      /border-right\s*:\s*1px solid var\(--canopy-border\)/
    );
  });
});

// --- Show Pinned / Show Recent --------------------------------------------------

describe('WorkspaceSidebar menu: Show Pinned and Show Recent', () => {
  const ALPHA: Member = { screen: 'transfer/bts/a' };
  const GTL: Member = { screen: 'transfer/gtl/c' };

  function browseApi(): BrowseCollections {
    return {
      enabled: true,
      shown: [],
      state: { ...EMPTY_STATE, pinned: [ALPHA] },
      recent: [GTL],
      pinnedKeys: new Set([memberKey(ALPHA)]),
      openMember: vi.fn(),
      openAll: vi.fn(),
      pin: vi.fn(() => Promise.resolve()),
      unpin: vi.fn(() => Promise.resolve()),
      untick: vi.fn(() => Promise.resolve()),
      remove: vi.fn(() => Promise.resolve({ ok: true as const, missing: false })),
      setRecentHover: vi.fn(),
      recentClear: vi.fn(() => Promise.resolve()),
    };
  }

  function renderSections(api: BrowseCollections = browseApi()) {
    render(
      <HostCapabilitiesContext.Provider value={HOST_SHELL_CAPABILITIES}>
        <WorkspaceSidebar basename="/" collections>
          <ScreenTree screens={SCREENS} onOpen={() => {}} collections={api} />
        </WorkspaceSidebar>
      </HostCapabilitiesContext.Provider>
    );
    return api;
  }

  /** The tree's top-level sections, by their data-branch. */
  const sections = () =>
    Array.from(
      document.querySelectorAll('[role="tree"] > [role="treeitem"][aria-level="1"]'),
      (item) => (item as HTMLElement).dataset.branch
    );
  const item = (name: string) => {
    if (!screen.queryByRole('menu', { name: SIDEBAR_MENU_LABEL })) fireEvent.click(menuButton());
    const menu = screen.getByRole('menu', { name: SIDEBAR_MENU_LABEL });
    return within(menu).getByRole('menuitemcheckbox', { name });
  };

  beforeEach(() => resetShowSubScreensStore());

  it('lists both, checked by default, before the Browse filters', () => {
    renderSections();
    const pinned = item(SHOW_PINNED_LABEL);
    const recent = item(SHOW_RECENT_LABEL);
    expect(pinned.getAttribute('aria-checked')).toBe('true');
    expect(recent.getAttribute('aria-checked')).toBe('true');
    const labels = within(screen.getByRole('menu', { name: SIDEBAR_MENU_LABEL }))
      .getAllByRole('menuitemcheckbox')
      .map((entry) => entry.textContent);
    expect(labels).toEqual([
      SHOW_PINNED_LABEL,
      SHOW_RECENT_LABEL,
      SHOW_SUB_SCREENS_LABEL,
      BROWSE_ALL_FILES_LABEL,
    ]);
    expect(sections().slice(0, 3)).toEqual(['drafts', 'pinned', 'recent']);
  });

  it('are not in the menu without collections, which have no Pinned or Recent', () => {
    renderLayout({ collections: false });
    fireEvent.click(menuButton());
    expect(screen.queryByRole('menuitemcheckbox', { name: SHOW_PINNED_LABEL })).toBeNull();
    expect(screen.queryByRole('menuitemcheckbox', { name: SHOW_RECENT_LABEL })).toBeNull();
  });

  it('unchecking Show Pinned removes Pinned and only it, and stores the choice', () => {
    renderSections();
    const before = sections();
    fireEvent.click(item(SHOW_PINNED_LABEL));
    expect(sections()).toEqual(before.filter((branch) => branch !== 'pinned'));
    expect(screen.queryByRole('treeitem', { name: 'Pinned' })).toBeNull();
    expect(localStorage.getItem(hidePinnedKey('/'))).toBe('1');
    expect(item(SHOW_PINNED_LABEL).getAttribute('aria-checked')).toBe('false');
    fireEvent.click(item(SHOW_PINNED_LABEL));
    expect(sections()).toEqual(before);
    expect(localStorage.getItem(hidePinnedKey('/'))).toBeNull();
  });

  it('unchecking Show Recent removes Recent and only it, and stores the choice', () => {
    renderSections();
    const before = sections();
    fireEvent.click(item(SHOW_RECENT_LABEL));
    expect(sections()).toEqual(before.filter((branch) => branch !== 'recent'));
    expect(screen.queryByRole('treeitem', { name: 'Recent' })).toBeNull();
    expect(localStorage.getItem(hideRecentKey('/'))).toBe('1');
    fireEvent.click(item(SHOW_RECENT_LABEL));
    expect(sections()).toEqual(before);
    expect(localStorage.getItem(hideRecentKey('/'))).toBeNull();
  });

  it('keeps the choice across a remount', () => {
    renderSections();
    fireEvent.click(item(SHOW_PINNED_LABEL));
    fireEvent.click(item(SHOW_RECENT_LABEL));
    cleanup();
    renderSections();
    expect(sections()).not.toContain('pinned');
    expect(sections()).not.toContain('recent');
    expect(item(SHOW_PINNED_LABEL).getAttribute('aria-checked')).toBe('false');
    expect(item(SHOW_RECENT_LABEL).getAttribute('aria-checked')).toBe('false');
  });

  it('still pins and opens through the collections while both are hidden', () => {
    act(() => {
      setShowPinned(false);
      setShowRecent(false);
    });
    const api = renderSections();
    const row = screen
      .getAllByRole('treeitem', { name: /GTL Overview/ })[0]!
      .querySelector('.nav-tree__row')!;
    fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pin' }));
    expect(api.pin).toHaveBeenCalledWith(GTL);
    // An open goes through openMember, which records Recent.
    fireEvent.click(row);
    expect(api.openMember).toHaveBeenCalledWith(GTL, {});
    // What was pinned and opened is drawn again once shown.
    act(() => {
      setShowPinned(true);
      setShowRecent(true);
    });
    expect(sections().slice(0, 3)).toEqual(['drafts', 'pinned', 'recent']);
    const rows = (group: string) =>
      Array.from(document.querySelectorAll(`[data-group="${group}"]`), (row) => row.textContent);
    expect(rows('pinned')).toEqual(['Alpha BTS']);
    expect(rows('recent')).toEqual(['GTL Overview']);
  });
});
