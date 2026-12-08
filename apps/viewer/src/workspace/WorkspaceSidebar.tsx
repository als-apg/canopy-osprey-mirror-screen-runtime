// The workspace's screen browser pane and the splitter beside it. Only this
// component re-renders while the splitter drags: `children` (the tree) is an
// element WorkspacePage built, so React reuses it untouched.
//
// The splitter record is per base path: a host that serves several users on
// one origin under per-user prefixes would otherwise let one user's width
// leak into another's.
//
// The header is one row in every layout: the search field, filling the
// width (a search glyph, the placeholder "Search", the platform's ⌘K / Ctrl+K
// as a key cap at its right end), then a borderless group of two icon
// buttons: the sidebar ⋯ (Show Pinned ✓ and Show Recent ✓ when collections
// are on; Show sub-screens ✓, Browse all files ✓; Quick open, and
// Collections… when collections are on) and the collapse chevron.
// The field keeps the tree search's id (TREE_SEARCH_ID), so primary+K typed
// in it still opens quick open; typing only filters: the query reaches
// ScreenTree through SidebarQueryContext, re-rendering the tree and nothing
// else. Esc in the field clears it. The four ✓ entries are screenList.ts
// stores.
//
// `header` holds the page's trigger-less Collections popover and QuickOpen,
// between the field and the ⋯, so Collections… opens the popover anchored
// here (openCollections()) and Quick open opens the palette with the ⋯ as
// the place Esc returns to. The sidebar registers itself with
// registerCollectionsSidebar(), so that entry (and the host's) expands a
// collapsed pane first.
//
// Collapse: the header's group ends in a visible chevron button
// (`aria-expanded`/`aria-controls` on the pane). A collapsed pane is replaced
// on screen by a 24 px rail holding the expand button; the separator stays
// beside it, so a drag or Enter on it still restores the pane. Focus follows
// the button that replaces the one pressed; a splitter toggle leaves it alone.

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Close,
  OverflowMenuVertical,
  Search as SearchIcon,
} from '@carbon/icons-react';
import { Menu, MenuItem, MenuItemDivider, MenuItemSelectable } from '@carbon/react';
import { EmbedThemeContext } from '../pages/EmbedPage.js';
import { formatShortcut, isMac } from '../screenActions/shortcuts.js';
import {
  setBrowseAllFiles,
  setShowPinned,
  setShowRecent,
  setShowSubScreens,
  useBrowseAllFiles,
  useShowPinned,
  useShowRecent,
  useShowSubScreens,
} from '../screenList.js';
import { storageKey } from '../storageScope.js';
import { openCollections, registerCollectionsSidebar } from './CollectionsPopover.js';
import { TREE_SEARCH_ID, openQuickOpen } from './QuickOpen.js';
import { usePaneSplitter } from './usePaneSplitter.js';
import './paneSplitter.css';
import './WorkspaceSidebar.css';

/**
 * The header's filter query, for the tree below it; null outside a sidebar,
 * where the tree keeps its own search field.
 */
export const SidebarQueryContext = createContext<string | null>(null);

/** The header field's accessible name. */
export const SIDEBAR_SEARCH_LABEL = 'Search screens & tools';
/** The header field's placeholder. */
export const SIDEBAR_SEARCH_PLACEHOLDER = 'Search';
/** The field's clear button, shown while it holds a query. */
export const SIDEBAR_SEARCH_CLEAR_LABEL = 'Clear search';
/** The sidebar ⋯ button's accessible name. */
export const SIDEBAR_MENU_LABEL = 'Screen browser options';
export const SHOW_PINNED_LABEL = 'Show Pinned';
export const SHOW_RECENT_LABEL = 'Show Recent';
export const SHOW_SUB_SCREENS_LABEL = 'Show sub-screens';
/** Shows the folder tree of every screen file at the end of Browse. */
export const BROWSE_ALL_FILES_LABEL = 'Browse all files';
export const COLLECTIONS_ENTRY_LABEL = 'Collections\u2026';
export const QUICK_OPEN_ENTRY_LABEL = 'Quick open';

/** Bounds of the screen browser's width, in px. */
export const SIDEBAR_MIN = 180;
export const SIDEBAR_MAX = 560;
/** The stylesheet default (16rem), used when the pane cannot be measured. */
export const SIDEBAR_DEFAULT = 256;

/** At most 60 % of the window, so the content keeps room on a narrow one. */
function sidebarMax(): number {
  return Math.min(SIDEBAR_MAX, Math.floor(window.innerWidth * 0.6));
}

/** The splitter's storage key for a router basename (`/`, `/x/y`, `/x/y/`). */
export function sidebarStorageKey(basename: string): string {
  return storageKey('canopy-workspace-sidebar', basename);
}

/**
 * The header's ⋯: the sections Show Pinned ✓ and Show Recent ✓ (with collections on), the
 * Browse filters Show sub-screens ✓ and Browse all files ✓, then Quick open and Collections….
 */
function SidebarMenu({ collections }: { collections: boolean }) {
  const { anchorRef } = useContext(EmbedThemeContext);
  const showSubScreens = useShowSubScreens();
  const browseAllFiles = useBrowseAllFiles();
  const showPinned = useShowPinned();
  const showRecent = useShowRecent();
  const button = useRef<HTMLButtonElement | null>(null);
  const [place, setPlace] = useState<{ x: number; y: number; target: Element | null } | null>(null);
  const toggle = () => {
    if (place) return setPlace(null);
    const rect = button.current?.getBoundingClientRect();
    setPlace({ x: rect?.left ?? 0, y: rect?.bottom ?? 0, target: anchorRef.current });
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="workspace__sidebar-toggle workspace__sidebar-menu"
        aria-label={SIDEBAR_MENU_LABEL}
        title={SIDEBAR_MENU_LABEL}
        aria-haspopup="menu"
        aria-expanded={place !== null}
        onClick={toggle}
      >
        <OverflowMenuVertical size={16} aria-hidden="true" />
      </button>
      {place && (
        <Menu
          label={SIDEBAR_MENU_LABEL}
          mode="full"
          size="sm"
          open
          x={place.x}
          y={place.y}
          target={place.target ?? undefined}
          onClose={() => setPlace(null)}
        >
          {collections && (
            <MenuItemSelectable
              label={SHOW_PINNED_LABEL}
              selected={showPinned}
              onChange={(checked) => setShowPinned(checked)}
            />
          )}
          {collections && (
            <MenuItemSelectable
              label={SHOW_RECENT_LABEL}
              selected={showRecent}
              onChange={(checked) => setShowRecent(checked)}
            />
          )}
          {collections && <MenuItemDivider />}
          <MenuItemSelectable
            label={SHOW_SUB_SCREENS_LABEL}
            selected={showSubScreens}
            onChange={(checked) => setShowSubScreens(checked)}
          />
          <MenuItemSelectable
            label={BROWSE_ALL_FILES_LABEL}
            selected={browseAllFiles}
            onChange={(checked) => setBrowseAllFiles(checked)}
          />
          <MenuItemDivider />
          <MenuItem
            label={QUICK_OPEN_ENTRY_LABEL}
            shortcut={formatShortcut('k', isMac)}
            onClick={() => {
              setPlace(null);
              openQuickOpen(button.current);
            }}
          />
          {collections && (
            <MenuItem
              label={COLLECTIONS_ENTRY_LABEL}
              onClick={(event) => {
                setPlace(null);
                openCollections(event.nativeEvent);
              }}
            />
          )}
        </Menu>
      )}
    </>
  );
}

/** The header's search field: drives the tree filter, never opens quick open. */
function SidebarSearch({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const input = useRef<HTMLInputElement | null>(null);
  return (
    <div className="workspace__sidebar-search">
      <SearchIcon size={16} aria-hidden="true" className="workspace__sidebar-search-icon" />
      <input
        ref={input}
        id={TREE_SEARCH_ID}
        data-testid="screen-tree-search"
        className="workspace__sidebar-search-input"
        type="search"
        aria-label={SIDEBAR_SEARCH_LABEL}
        placeholder={SIDEBAR_SEARCH_PLACEHOLDER}
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || value === '') return;
          event.preventDefault();
          event.stopPropagation();
          onChange('');
        }}
      />
      {value === '' ? (
        <kbd className="workspace__sidebar-kbd" aria-hidden="true">
          {formatShortcut('k', isMac)}
        </kbd>
      ) : (
        <button
          type="button"
          className="workspace__sidebar-clear"
          aria-label={SIDEBAR_SEARCH_CLEAR_LABEL}
          title={SIDEBAR_SEARCH_CLEAR_LABEL}
          onClick={() => {
            onChange('');
            input.current?.focus();
          }}
        >
          <Close size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function WorkspaceSidebar({
  basename,
  header,
  collections = false,
  children,
}: {
  /** Router basename; scopes the persisted width (see above). */
  basename: string;
  /** The page's trigger-less popovers, kept in the header row (see above). */
  header?: ReactNode;
  /** Whether the header's ⋯ lists Collections… (config.collections is on). */
  collections?: boolean;
  children: ReactNode;
}) {
  const { paneProps, handleProps, collapsed, toggle } = usePaneSplitter({
    storageKey: sidebarStorageKey(basename),
    min: SIDEBAR_MIN,
    max: sidebarMax,
    fallbackSize: SIDEBAR_DEFAULT,
    label: 'Resize screen browser',
  });
  const paneId = useId();
  const collapseRef = useRef<HTMLButtonElement | null>(null);
  const expandRef = useRef<HTMLButtonElement | null>(null);
  // Set by a button press only, so a splitter toggle never moves focus.
  const focusNext = useRef(false);
  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    (collapsed ? expandRef : collapseRef).current?.focus();
  }, [collapsed]);
  const press = () => {
    focusNext.current = true;
    toggle();
  };
  // openCollections() (either ⋯) expands a collapsed pane first.
  const collapsedRef = useRef(collapsed);
  useEffect(() => {
    collapsedRef.current = collapsed;
  }, [collapsed]);
  const expand = useCallback(() => {
    if (collapsedRef.current) toggle();
  }, [toggle]);
  useEffect(
    () => registerCollectionsSidebar({ collapsed: () => collapsedRef.current, expand }),
    [expand]
  );
  const [query, setQuery] = useState('');
  return (
    <>
      <aside id={paneId} className="workspace__sidebar" {...paneProps}>
        <div className="workspace__sidebar-header" data-testid="workspace-sidebar-header">
          <SidebarSearch value={query} onChange={setQuery} />
          <div className="workspace__sidebar-anchor" style={{ display: 'contents' }}>
            {header}
          </div>
          <div className="workspace__sidebar-tools">
            <SidebarMenu collections={collections} />
            <button
              ref={collapseRef}
              type="button"
              className="workspace__sidebar-toggle"
              aria-label="Collapse screen browser"
              title="Collapse screen browser"
              aria-expanded={true}
              aria-controls={paneId}
              onClick={press}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
        <SidebarQueryContext.Provider value={query}>{children}</SidebarQueryContext.Provider>
      </aside>
      {collapsed && (
        <div className="workspace__sidebar-rail" data-testid="workspace-sidebar-rail">
          <button
            ref={expandRef}
            type="button"
            className="workspace__sidebar-toggle"
            aria-label="Expand screen browser"
            title="Expand screen browser"
            aria-expanded={false}
            aria-controls={paneId}
            onClick={press}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      <div {...handleProps} data-testid="workspace-splitter" />
    </>
  );
}
