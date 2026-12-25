// The workspace's sidebar tree: one NavTree whose top-level branches are
// section captions, by default in the order Tools, Drafts, Pinned, Recent,
// each shown collection (list order, members in array order), each host
// section and Browse. The operator rearranges them (sectionOrder.ts): a
// heading drags its section in front of another heading, or after the last
// one, with a line where it will land and no line for a drop that changes
// nothing; Move up and Move down on every heading's menu, and Alt+Up /
// Alt+Down on a focused heading, move it one place. The arrangement is kept
// per user in this browser and survives a reload.
// Each section but Drafts and Pinned is omitted when empty; their rows carry the host
// contract's `.canopy-section-heading` and are drawn as small capitals
// (ScreenTree.css), still branches for the keyboard. Under the tree a footer
// row, "All screens" with the count of the screens, opens Quick open on every
// screen.
//
//   Drafts       every screen of the `drafts` category (canopy_mcp's draft
//                store), one row per draft under its title, by title, by
//                default right under Tools, and nowhere else in the tree. A row opens the draft
//                like a member row and carries a chip: "Draft", or the state
//                the embedding host gives it (draftAnnotations.ts), with the
//                host's detail as a second line after an arrow and, on hover,
//                focus or when selected, a link to the host's page about it
//                (also on the row's menu, before Pin). The row is drawn like
//                every row of the sidebar: plain text, no icon. The caption
//                has no count, like the others, and a refresh button, which
//                reads the listing and the host's notes again (Refresh is on
//                its menu too).
//                Without a draft the branch holds DRAFTS_EMPTY. It is drawn
//                once the listing has loaded; a search keeps the drafts whose
//                title, id, state or detail match (all of them when "Drafts"
//                matches) and omits the branch when none does. Sub-screens
//                hide behind the same toggle as in the folder tree.
//   Browse       with a navigation in the manifest (navigation.ts): that tree,
//                its groups and leaves in the library's order, a leaf under
//                the label the library gives it, a group that names a screen
//                opening it from its row (its arrow only toggles). A top-level
//                entry has a disclosure chevron and one neutral icon; every
//                top-level group starts collapsed but the first two. Below
//                the top level, a group whose children are all leaves named
//                alike but for a number at the end (AR01 to AR12, Sector 1 to
//                Sector 12) shows them as a grid of numbered chips (NavTree
//                `chip`: the number shown, the full label its name and
//                tooltip); any other group is a muted caption with its
//                children as plain rows beneath; both start open. Every
//                toggle is remembered in the collapsed set, and the path to
//                the open screen is opened when that screen becomes the open
//                one. An invalid navigation is ignored with one console
//                warning; screens it names that the manifest does not list are
//                skipped and listed in one warning.
//                The folder tree of every file (the manifest grouped by
//                category and, within a category, nested by the id's `/`
//                segments; the `drafts` category is in Drafts only) is the
//                last group "All screens" while the
//                remembered "Browse all files" choice (screenList.ts, in the
//                sidebar's ⋯) is on,
//                or a search is under way; it starts collapsed. Without a
//                navigation, Browse is that folder tree itself. Sub-screens
//                hide behind the remembered toggle (screenList.ts), which
//                filters the folder tree only; non-ir entries are disabled
//                leaves; `@`-categories (internal stores) are dropped with one
//                console warning. Browse rows are plain text, with no folder
//                or file icon.
//   Tools        one entry per configured tool, in registry order, with that
//                tool's saved views beneath it, and an "Other views" group of
//                the views whose tool is not served here (unknown kinds
//                included): listed disabled ("<label> is not available here"),
//                never opened, Delete kept. A tool entry opens or focuses the
//                tool, its '+' (shown on hover or focus) — and its menu's "New
//                <label> tab" — opens a blank instance ('+' is disabled at the
//                instance cap). A saved view's menu offers Open, Open in new
//                tab, Revert to saved (when its instance has drifted from it)
//                and Delete.
//   Pinned,      collection members (useCollections.ts): a member renders
//   Recent,      plain while the manifest is pending, disabled with its reason
//   collections  when it does not resolve here. A collection row folds on a
//                click like every other heading; its menu offers Open all,
//                Untick and, on a personal one,
//                Rename (an inline field, CollectionMenu.tsx) and Delete.
//                Recent's heading menu offers Clear recent and each Recent
//                row's menu Remove (Recent is history). Recent lists its
//                first RECENT_SHOWN rows, then a muted "Show N more" row that
//                shows the rest in place (remembered in the collapsed set).
//                The tabs of one page are one Recent row, its first tab
//                (places.ts groupRecent); the row shows where its screen is
//                muted after the title, and the whole path in its tooltip;
//                its Remove takes every stored member it stands for.
//                The sidebar's menu can hide Pinned and Recent (screenList.ts
//                stores): a hidden section is not drawn at all, so it takes
//                no room and no keyboard stop; its pins and entries are kept.
//
// Editing (personal collections only; facility ones expose none of
// it): a member row has a × (and "Remove from collection" on its menu), Move
// up / Move down on its menu and Alt+Up / Alt+Down while focused, and drags
// onto another row of the same collection to take its place: the drag writes
// its own REORDER_TYPE beside the dock payload, and only that collection's
// rows accept it. Delete and remove act at once with an Undo toast; every
// gesture is one conditional PUT (or DELETE) through useCollectionEdits. The
// collection is held (holdCollection) while its rename field is open or one of
// its members is dragged, so a poll answer meanwhile changes nothing on screen.
//
// Row rules: a member row (screens and tools included) opens through
// the collections' `openMember` when the feature is on, else through
// `onOpen` / `onOpenTool`: click or Enter replaces, Shift (click or Enter) or
// "Open in new tab" appends. Pin and Unpin are on the menu of every member row
// and every screen row (Unpin also on an unresolved one); the head of a screen
// pins it too. No row carries a star. Saved views and collections have no Pin.
// Pinned always renders while the collections are on: empty, it holds the
// inert row PINNED_PLACEHOLDER (no action, not disabled). Inside the
// sidebar (WorkspaceSidebar.tsx) its header's search field and ⋯ replace the
// tree's own controls row (SidebarQueryContext).
//
// Host sections (`hostSections`, config.json): one branch per section the
// embedding host names, after the collections and before Browse,
// in the given order, captioned like the others. Its rows are what the
// section's URL answers (hostSections.ts): the note first, when one is
// given, then the items. An item with a screen opens
// it like a member row (disabled, with the reason, when the library does not
// list it and the item has no link); one with only a link opens it in a new
// browser tab; one with neither is an inert row. An item's detail is the
// muted text after its label and the second line of its tooltip. While the
// answer is on its way the branch holds "Loading", an empty list its note or
// "Nothing here", a failed load "Could not load". The heading's trailing
// button fetches the list again, as does Refresh on its menu. The branch
// folds and is remembered like the others; a search keeps the items whose
// label or detail match (all of them when the section's label matches) and
// omits a section left without one. Host items are not collection members:
// they have no Pin, are no drag source and are never `aria-selected`.
//
// Node ids are `<group>:<key>`: the group is `pinned`, `recent`, a collection
// ref, `tools` or `screens`, the key a member key (folders and views keep
// `folder:` / `view:` ids). `aria-selected` marks the active tab's occurrence
// in the group the user last activated from, if visible, else its first
// visible occurrence (browseSelection). With `onDragStart`, every openable row
// is a drag source for the dock: a member row drags its member, a view row
// `{kind: 'view', id}`; the set of member keys the tree renders goes out
// through `onRenderedKeys` (the drop trust rule).
//
// Search is the omnibox matcher (match.ts: word prefixes, case-
// insensitive) and filters rows in every branch: a member row of Pinned,
// Recent or a collection by its label, with its screen id (or tool label) as
// a keyword; a folder tree row by title, with its id as a keyword, among the
// searchable screens (match.ts: ir only, sub-screens per the toggle); a tool
// entry by its label, a saved view by its name. A collection whose name
// matches keeps all its members. A branch left without rows is omitted (the
// empty Pinned too) and every remaining branch and folder opens while the
// query lasts. With no row left anywhere the tree reads "No matches — try
// Quick open (⌘K)", whose button opens Quick open. Titles are rendered as
// text. The menu is rendered into the embed layout's root element
// (EmbedThemeContext), where a host stylesheet reaches it; outside an embed
// layout it keeps Carbon's default, document.body.
//
// With the compactSidebar host capability the folder tree folds
// single-child folder chains into breadcrumb rows (treeCompaction.ts) after
// the Show sub-screens filter.
//
// One browser key persists the collapsed branches and folders (dock
// scheme, per user); the folder tree branch's own state is never stored.

import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  Add,
  Bookmark,
  ChartLineData,
  Close,
  Compass,
  HexagonOutline,
  Launch,
  Link,
  ListTree,
  Pin,
  Renew,
  Time,
} from '@carbon/icons-react';
import { Menu, MenuItem, Modal, Search } from '@carbon/react';
import type { ListedScreen } from '../api.js';
import type { HostSectionConfig } from '../config.js';
import { LoadingBar } from '../LoadingBar.js';
import { EmbedThemeContext } from '../pages/EmbedPage.js';
import {
  browserStorage,
  isSubScreen,
  useBrowseAllFiles,
  useShowPinned,
  useShowRecent,
  useShowSubScreens,
} from '../screenList.js';
import { storageKey } from '../storageScope.js';
import { DRAFT_STATE, NO_DRAFT_ANNOTATIONS, draftLinkLabel } from './draftAnnotations.js';
import type { DraftAnnotations } from './draftAnnotations.js';
import { openHostLink, sectionsToDraw, useHostSections } from './hostSections.js';
import {
  moveSection,
  orderedSections,
  placeSection,
  setSectionOrder,
  useSectionOrder,
} from './sectionOrder.js';
import type { HostSectionItem } from './hostSections.js';
import {
  CODE_SCREEN,
  NOT_IN_LIBRARY,
  collectionSuffix,
  collectionSummary,
  memberKey,
  memberLabel,
  toolUnavailable,
} from './collections.js';
import type { Member, MemberKey } from './collections.js';
import { CollectionBadge } from './CollectionBadge.js';
import {
  CollectionRenameField,
  MOVE_DOWN_LABEL,
  MOVE_UP_LABEL,
  REMOVE_MEMBER_LABEL,
  collectionEditItems,
  isEditable,
  rawIndexOf,
  useCollectionEdits,
} from './CollectionMenu.js';
import type { BrowserDrag } from './dock/useDockBridge.js';
import { NavTree } from './NavTree.js';
import type { NavActivation, NavDropEdge, NavNode } from './NavTree.js';
import type { SavedView } from './savedViews.js';
import { instanceShowsMember, pageKey, screenMemberTabKey, tabKey } from './tabs.js';
import type { OpenMode, TabsState } from './tabs.js';
import { MAX_TOOL_INSTANCES, toolKey, toolLabel, toolOf } from './tools.js';
import { matchEntry, searchable } from './match.js';
import { parseNavigation, resolveNavigation } from './navigation.js';
import type { ResolvedEntry } from './navigation.js';
import { openQuickOpen } from './QuickOpen.js';
import { groupRecent } from './places.js';
import type { RecentRow } from './places.js';
import { placeTooltip, usePlaces } from '../screenPlaces.js';
import { SidebarQueryContext } from './WorkspaceSidebar.js';
import { useHostCapabilities } from './host/hostCapabilities.js';
import { formatShortcut } from '../screenActions/shortcuts.js';
import { compactChains } from './treeCompaction.js';
import type { Collection, CollectionsApi } from './useCollections.js';
import type { ListingStatus } from './useWorkspaceManifest.js';
import './draftChip.css';
import './ScreenTree.css';

/** What the Browse tree uses of the collections hook. */
export type BrowseCollections = Pick<
  CollectionsApi,
  | 'enabled'
  | 'shown'
  | 'state'
  | 'recent'
  | 'pinnedKeys'
  | 'openMember'
  | 'openAll'
  | 'pin'
  | 'unpin'
  | 'untick'
  | 'remove'
  | 'setRecentHover'
> &
  Partial<
    Pick<
      CollectionsApi,
      'recentRemove' | 'recentClear' | 'edit' | 'deleteCollection' | 'holdCollection'
    >
  >;

/** The dataTransfer type of a member drag that reorders its collection. */
export const REORDER_TYPE = 'application/x-canopy-collection-member';
/** The dataTransfer type of a heading drag that moves its section; the value is its id. */
export const SECTION_TYPE = 'application/x-canopy-sidebar-section';

export interface ScreenTreeProps {
  /** The manifest's screens, unfiltered; null before the first manifest. */
  screens: readonly ListedScreen[] | null;
  /**
   * Where the listing's first load stands (default 'ready'). While 'loading'
   * the tree shows the loading bar on its top edge and "Loading screens", and
   * after a failed first load an error, where the empty library's text would
   * be: no screens yet is not no screens.
   */
  listing?: ListingStatus;
  /** The manifest's `navigation`, as served (navigation.ts validates it). */
  navigation?: unknown;
  /** The configured tools, in registry order; adds the Tools branch. */
  tools?: readonly ToolEntry[];
  /** Open `key` (a screen) in the active tab ('replace') or a new one ('append'). */
  onOpen: (key: string, mode: OpenMode) => void;
  /** A tool entry was activated: focus or open the tool. */
  onOpenTool?: (tool: string) => void;
  /** '+' or "New <label> tab": a new blank instance of the tool. */
  onNewTool?: (tool: string) => void;
  /** The active tab's key, highlighted in the tree. */
  activeKey?: string | null;
  /** The tabs state: which member a tool instance shows (selection). */
  tabs?: TabsState;
  /** Saved views of every kind, listed under their tool. */
  views?: readonly SavedView[];
  /** The saved view the active tool instance was last opened with, highlighted. */
  activeViewId?: string | null;
  /** Open a saved view in its tool (in a new instance when `newTab`). */
  onOpenView?: (view: SavedView, newTab: boolean) => void;
  /** Views whose instance has drifted from them: "Revert to saved" is offered. */
  revertable?: ReadonlySet<string>;
  /** Reload a saved view into the instance showing it. */
  onRevertView?: (view: SavedView) => void;
  /** Delete a saved view (the tree asks for confirmation first). */
  onDeleteView?: (view: SavedView) => void;
  /** A screen row was pressed: the screen `key` is likely to open next. */
  onIntent?: (key: string) => void;
  /** A row's `dragstart`: write the transfer for `drag` (the dock takes the drop). */
  onDragStart?: (drag: BrowserDrag, dataTransfer: DataTransfer | null) => void;
  /** The collections hook; absent or not enabled: no Pinned, Recent, collections or Pin. */
  collections?: BrowseCollections;
  /** The member keys the tree renders, whenever that set changes (the drop ctx). */
  onRenderedKeys?: (keys: ReadonlySet<MemberKey>) => void;
  /** Shows the workspace's inline notice (an edit's outcome outside a toast region). */
  onNotice?: (text: string) => void;
  /** The embedding host's sections (config.json `hostSections`), in order. */
  hostSections?: readonly HostSectionConfig[];
  /** What the host says about the drafts (draftAnnotations.ts); none by default. */
  draftAnnotations?: DraftAnnotations;
  /** Read the listing again now (the Drafts heading's refresh). */
  onRefreshListing?: () => void;
}

/** A configured tool as the tree lists it. */
export interface ToolEntry {
  /** tools.ts id. */
  id: string;
  /** Its label (menu wording). */
  label: string;
  /** Its entry's label in the Tools branch. */
  treeLabel: string;
  /** True at MAX_TOOL_INSTANCES open instances: '+' is disabled. */
  full?: boolean;
}

/** The category of the Drafts branch: canopy_mcp's draft store. */
export const DRAFTS_CATEGORY = 'drafts';

/** The Tools branch's group of views no tool here can open. */
export const OTHER_VIEWS_LABEL = 'Other views';

/** Labels of the fixed top-level branches. */
export const DRAFTS_LABEL = 'Drafts';
/** The Drafts branch's one row when there is no draft. */
export const DRAFTS_EMPTY = 'No drafts. A screen you build appears here.';
export const DRAFTS_EMPTY_ID = 'drafts-empty';
/** The Drafts heading's refresh button. */
export const DRAFTS_REFRESH = 'Refresh Drafts';
export const PINNED_LABEL = 'Pinned';
/** The empty Pinned branch's one inert row (no member, no action). */
export const PINNED_PLACEHOLDER = 'The pin in the head of a screen keeps it here.';
export const PINNED_PLACEHOLDER_ID = 'pinned-placeholder';
export const RECENT_LABEL = 'Recent';
export const BROWSE_LABEL = 'Browse';
export const TOOLS_LABEL = 'Tools';
/** The folder tree's group in Browse, and the footer row that searches every screen. */
export const ALL_SCREENS_LABEL = 'All screens';
/** The footer row's tooltip. */
export const ALL_SCREENS_TITLE = 'Search every screen';

/** How many Recent rows show before its "Show N more" row. */
export const RECENT_SHOWN = 5;
/** Stored in the collapsed set while Recent shows all its rows. */
export const RECENT_ALL_MARKER = 'recent:all';
/** The node id of Recent's "Show N more" / "Show fewer" row. */
export const RECENT_MORE_ID = 'recent-more';

/** How many top-level navigation entries start open (their groups); the rest start collapsed. */
export const OPEN_TOP_ENTRIES = 2;

/** The longest number a chip shows (a sector's, say), in digits. */
const MAX_CHIP_DIGITS = 3;

/**
 * The numbers of a group's children when they are named alike but for a
 * number at the end (AR01 to AR12, Sector 1 to Sector 12), each without its
 * leading zeros, in order; null for any other list, one of fewer than two,
 * or one where two labels name the same number (AR1 and AR01).
 */
export function numberedLabels(labels: readonly string[]): string[] | null {
  if (labels.length < 2) return null;
  let stem: string | null = null;
  const numbers: string[] = [];
  for (const label of labels) {
    const match = /^(.*?)(\d+)$/.exec(label.trim());
    if (!match) return null;
    const number = String(Number(match[2]));
    if (number.length > MAX_CHIP_DIGITS) return null;
    if (stem === null) stem = match[1]!;
    else if (match[1] !== stem) return null;
    if (numbers.includes(number)) return null;
    numbers.push(number);
  }
  return numbers;
}

/** The filter's no-match message, before the Quick open button. */
export const NO_MATCHES_PREFIX = 'No matches \u2014 try ';
/** The tree's text while the listing's first load is under way. */
export const LOADING_SCREENS_TEXT = 'Loading screens';
/** The tree's text after the listing's first load failed (the poll keeps trying). */
export const LISTING_FAILED_TEXT = 'Could not load the screens. Trying again.';

/** The collapsed set's record name (a storageKey name). */
export const COLLAPSED_STORAGE_NAME = 'canopy-viewer:tree-collapsed';

/** The collapsed set's browser key on this page. */
export function collapsedStorageKey(basename?: string): string {
  return storageKey(COLLAPSED_STORAGE_NAME, basename);
}

/** Top-level branch ids. */
export const BRANCH_DRAFTS = 'branch:drafts';
export const BRANCH_PINNED = 'branch:pinned';
export const BRANCH_RECENT = 'branch:recent';
export const BRANCH_TOOLS = 'branch:tools';
export const BRANCH_SCREENS = 'branch:screens';
const BRANCH_HOST_PREFIX = 'branch:host:';

/** A host section's branch id. */
export function hostBranchId(sectionId: string): string {
  return BRANCH_HOST_PREFIX + sectionId;
}

/** The one row of a host section whose list is on its way, is empty, or could not be had. */
export const HOST_SECTION_LOADING = 'Loading';
export const HOST_SECTION_EMPTY = 'Nothing here';
export const HOST_SECTION_FAILED = 'Could not load';
/** A host section heading's menu entry (and, with its label, its button's name). */
export const HOST_SECTION_REFRESH = 'Refresh';
/** A host item's menu entry for its link. */
export const HOST_LINK_LABEL = 'Open link in new tab';
/** The folder tree's group under a library navigation, and its node id prefix for groups. */
export const NAV_ALL_SCREENS = 'navigation-all';
const NAV_GROUP_PREFIX = 'navigation-group:';
/** Stored in the collapsed set once the "All screens" group has been opened (it starts collapsed). */
export const NAV_ALL_EXPANDED_MARKER = 'navigation-all:expanded';
/**
 * Appended to the id of a navigation group that starts collapsed (a
 * top-level one after the first OPEN_TOP_ENTRIES), and stored in the
 * collapsed set once it has been opened.
 */
export const NAV_OPENED_SUFFIX = ':expanded';

/** The node id of a navigation entry: a leaf's, or a group's (with or without a screen). */
function navigationNodeId(entry: ResolvedEntry): string {
  const prefix = entry.children ? NAV_GROUP_PREFIX : `${GROUP_NAVIGATION}:`;
  return entry.screen
    ? `${prefix}${entry.path}:${entry.screen.category}/${entry.screen.id}`
    : NAV_GROUP_PREFIX + entry.path;
}

/**
 * The groups to open so the screen `key` shows in the navigation: the
 * ancestors of its first entry, top down. Empty when it has no entry, or one
 * of its entries already shows (`isOpen` says whether a group is open).
 */
function navigationPathTo(
  entries: readonly ResolvedEntry[],
  key: string,
  isOpen: (id: string) => boolean
): string[] {
  let first: string[] | null = null;
  let shown = false;
  const page = pageKey(key);
  const walk = (list: readonly ResolvedEntry[], above: string[], visible: boolean): void => {
    for (const entry of list) {
      if (shown) return;
      if (entry.screen && tabKey(entry.screen.category, entry.screen.id) === page) {
        if (visible) shown = true;
        else first ??= above;
      }
      if (entry.children) {
        const id = navigationNodeId(entry);
        walk(entry.children, [...above, id], visible && isOpen(id));
      }
    }
  };
  walk(entries, [], true);
  return shown ? [] : (first ?? []);
}
const COLLECTION_PREFIX = 'collection:';

/** Member groups (the `<group>` of a member node id). */
export const GROUP_DRAFTS = 'drafts';
export const GROUP_PINNED = 'pinned';
export const GROUP_RECENT = 'recent';
export const GROUP_TOOLS = 'tools';
export const GROUP_SCREENS = 'screens';
export const GROUP_NAVIGATION = 'navigation';

/** The node id of `member` in `group`. */
export function memberNodeId(group: string, key: MemberKey | string): string {
  return `${group}:${key}`;
}

/** A collection's branch id. */
export function collectionNodeId(ref: string): string {
  return COLLECTION_PREFIX + ref;
}

interface Leaf {
  key: string;
  /** '<category>/<id>'. */
  screen: string;
  title: string;
  disabled: boolean;
}

interface Folder {
  name: string;
  folders: Map<string, Folder>;
  leaves: Leaf[];
}

function emptyFolder(name: string): Folder {
  return { name, folders: new Map(), leaves: [] };
}

/** The folder `name` in `folders`, created (empty) when absent. */
function folderIn(folders: Map<string, Folder>, name: string): Folder {
  let folder = folders.get(name);
  if (!folder) {
    folder = emptyFolder(name);
    folders.set(name, folder);
  }
  return folder;
}

/** `text` in lower case, every run of non-alphanumerics (`_ : - . /`, spaces) as one space. */
export function foldSeparators(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * True when `q` is blank or matches `label` (or a keyword): by match.ts, as
 * typed or with its separators folded, or as a run of the folded label or
 * keyword that starts one of its parts, so a name typed with other separators
 * than it is written with (`unit_4_1` for `unit-4-1`) still finds it.
 */
function hit(q: string, label: string, keywords?: readonly string[]): boolean {
  if (q === '' || matchEntry(q, { label, keywords }) !== null) return true;
  const folded = foldSeparators(q);
  if (folded === '') return false;
  if (folded !== q && matchEntry(folded, { label, keywords }) !== null) return true;
  // From the start of a separator-delimited part, as match.ts matches prefixes.
  return [label, ...(keywords ?? [])].some((text) =>
    ` ${foldSeparators(text)}`.includes(` ${folded}`)
  );
}

/** A member's filter keywords: its screen id (without the category) or tool label. */
function memberKeywords(member: Member): string[] {
  if ('tool' in member) return [toolLabel(member.tool), memberLabel(member)];
  const slash = member.screen.indexOf('/');
  return [slash < 0 ? member.screen : member.screen.slice(slash + 1)];
}

/** The root folder: one folder per category. The drafts have a branch of their own. */
function buildTree(screens: readonly ListedScreen[]): Folder {
  const root = emptyFolder('');
  for (const entry of screens) {
    if (entry.category === DRAFTS_CATEGORY) continue;
    let folder = folderIn(root.folders, entry.category);
    for (const segment of entry.id.split('/').slice(0, -1)) {
      folder = folderIn(folder.folders, segment);
    }
    folder.leaves.push({
      key: tabKey(entry.category, entry.id),
      screen: `${entry.category}/${entry.id}`,
      title: entry.title,
      disabled: entry.kind !== 'ir',
    });
  }
  return root;
}

// Natural order: the numbers in names compare as numbers (Sector 2 before
// Sector 10), and case and accents do not decide.
const nameOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const byName = (a: string, b: string) => nameOrder.compare(a, b);

// --- remembered expansion (browser key, guarded) ---

export function readCollapsed(basename?: string): Set<string> {
  try {
    const raw = browserStorage()?.getItem(collapsedStorageKey(basename));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeCollapsed(collapsed: ReadonlySet<string>): void {
  try {
    browserStorage()?.setItem(collapsedStorageKey(), JSON.stringify([...collapsed].sort()));
  } catch {
    // Not remembered; the in-memory state still applies.
  }
}

// --- member status ---

/** How a member row renders: plain (pending), openable, or disabled with a reason. */
export type MemberStatus =
  | { status: 'pending' }
  | { status: 'ok'; title?: string }
  | { status: 'unresolved'; reason: string };

/** A member's row status against the manifest (null: pending) and the served tools. */
export function memberStatus(
  member: Member,
  screens: readonly ListedScreen[] | null,
  tools: readonly string[]
): MemberStatus {
  if ('tool' in member) {
    return tools.includes(member.tool)
      ? { status: 'ok' }
      : { status: 'unresolved', reason: toolUnavailable(member.tool) };
  }
  if (screens === null) return { status: 'pending' };
  const slash = member.screen.indexOf('/');
  const category = slash < 0 ? '' : member.screen.slice(0, slash);
  const id = slash < 0 ? '' : member.screen.slice(slash + 1);
  const entry =
    category === '' || category.startsWith('@')
      ? undefined
      : screens.find((s) => s.category === category && s.id === id);
  if (!entry) return { status: 'unresolved', reason: NOT_IN_LIBRARY };
  if (entry.kind !== 'ir') return { status: 'unresolved', reason: CODE_SCREEN };
  return { status: 'ok', title: entry.title };
}

// --- selection ---

/** Where a node sits: its member group (member and view rows) and member. */
export interface NodeMeta {
  group: string;
  member?: Member;
}

/**
 * The aria-selected rule: among `candidates` (the nodes showing the active
 * tab), the visible one in `lastGroup` if any, else the first visible one in
 * tree order, else null. A node is visible when every ancestor is expanded.
 */
export function browseSelection(
  nodes: readonly NavNode[],
  expanded: ReadonlySet<string>,
  candidates: ReadonlySet<string>,
  groupOf: (id: string) => string | undefined,
  lastGroup: string | null
): string | null {
  const visible: string[] = [];
  const walk = (list: readonly NavNode[]) => {
    for (const node of list) {
      if (candidates.has(node.id)) visible.push(node.id);
      if (node.children?.length && expanded.has(node.id)) walk(node.children);
    }
  };
  walk(nodes);
  if (lastGroup !== null) {
    const inGroup = visible.find((id) => groupOf(id) === lastGroup);
    if (inGroup !== undefined) return inGroup;
  }
  return visible[0] ?? null;
}

/** Every member key under `nodes` (the rendered set), from the node metadata. */
function renderedKeysOf(meta: ReadonlyMap<string, NodeMeta>): Set<MemberKey> {
  const keys = new Set<MemberKey>();
  for (const { member } of meta.values()) {
    if (member) keys.add(memberKey(member));
  }
  return keys;
}

interface MenuItemSpec {
  label: string;
  kind?: 'danger';
  run: () => void;
}

interface MenuState {
  x: number;
  y: number;
  items: MenuItemSpec[];
  /** The embed layout's root when the menu opened; null outside one. */
  target: HTMLElement | null;
}

const FOLDER_PREFIX = 'folder:';
const VIEW_PREFIX = 'view:';
const OTHER_NODE = 'tools:other';

const NO_TOOLS: readonly ToolEntry[] = [];
const NO_HOST_SECTIONS: readonly HostSectionConfig[] = [];
const NO_REVERTS: ReadonlySet<string> = new Set();
const NO_KEYS: ReadonlySet<MemberKey> = new Set();
const BRANCH_ROW = 'canopy-section-heading screen-tree__branch-row';

interface CollectionNodeHandlers {
  openAll: (collection: Collection) => void;
  untick: (ref: string) => void;
  /** Opens the inline rename field (personal, editable only). */
  rename?: (collection: Collection) => void;
  /** Deletes a personal collection at once (Undo in the toast). */
  remove?: (collection: Collection) => void;
}

/**
 * A shown collection's branch (its members beneath) and its menu items; the
 * caller wires the menu. The row has no activation of its own, so a click
 * folds it: opening every member is a deliberate act, and lives in the menu.
 */
function collectionNode(
  collection: Collection,
  on: CollectionNodeHandlers,
  among?: readonly Collection[]
): { node: NavNode; items: () => MenuItemSpec[] } {
  const { ref } = collection;
  // `among` is the shown list, so two that read the same gain their id.
  const now = new Date();
  const summary = collectionSummary(collection, now, among);
  return {
    node: {
      id: collectionNodeId(ref),
      label: collection.name,
      icon: <CollectionBadge source={collection.source} />,
      // The name ellipsises alone; "· N · <when>" sits beside it as secondary
      // text and the tooltip carries the full summary and description.
      marker: (
        <span
          className="screen-tree__collection-suffix"
          style={{
            color: 'var(--canopy-text-secondary)',
            fontWeight: 'normal',
            whiteSpace: 'nowrap',
            paddingInlineStart: '0.25rem',
          }}
        >
          {`\u00b7 ${collectionSuffix(collection, now, among)}`}
        </span>
      ),
      title: collection.description ? `${summary}\n${collection.description}` : summary,
      className:
        'screen-tree__branch screen-tree__heading screen-tree__collection' +
        (collection.source === 'personal' ? ' screen-tree__collection--personal' : ''),
      rowClassName: BRANCH_ROW,
      data: { 'data-branch': 'collection', 'data-collection-ref': ref },
    },
    items: () => [
      { label: 'Open all', run: () => on.openAll(collection) },
      { label: 'Untick', run: () => on.untick(ref) },
      ...(on.rename && on.remove
        ? collectionEditItems(collection, { rename: on.rename, delete: on.remove })
        : []),
    ],
  };
}

export function ScreenTree({
  screens: manifest,
  listing = 'ready',
  navigation,
  tools = NO_TOOLS,
  onOpen,
  onOpenTool,
  onNewTool,
  activeKey = null,
  tabs,
  views = [],
  activeViewId = null,
  onOpenView,
  revertable = NO_REVERTS,
  onRevertView,
  onDeleteView,
  onIntent,
  onDragStart,
  collections,
  onRenderedKeys,
  onNotice,
  hostSections: allHostSections = NO_HOST_SECTIONS,
  draftAnnotations = NO_DRAFT_ANNOTATIONS,
  onRefreshListing,
}: ScreenTreeProps) {
  // Inside the sidebar, its header owns the search field (its query arrives
  // through context) and its ⋯ owns Show sub-screens; this tree then drops
  // its controls row. Folding folder chains is a host capability.
  const headerQuery = useContext(SidebarQueryContext);
  const inHeader = headerQuery !== null;
  const { compactSidebar: compact } = useHostCapabilities();
  const browseAllFiles = useBrowseAllFiles();
  const [ownQuery, setQuery] = useState('');
  const query = headerQuery ?? ownQuery;
  const showSubScreens = useShowSubScreens();
  const showPinned = useShowPinned();
  const showRecent = useShowRecent();
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => readCollapsed());
  const [confirmDelete, setConfirmDelete] = useState<SavedView | null>(null);
  /** The collection whose rename field is open, as it was when it opened. */
  const [renaming, setRenaming] = useState<Collection | null>(null);
  /** The member drag that may reorder its collection: its ref and member index. */
  const reorderDrag = useRef<{ ref: string; index: number } | null>(null);
  /** The section whose heading is being dragged (sectionOrder.ts), or null. */
  const sectionDrag = useRef<string | null>(null);
  const sectionOrder = useSectionOrder();
  /** All screens' manual state for this session; null = the default (expanded). */
  const [screensOpen, setScreensOpen] = useState<boolean | null>(null);
  /** The member group the user last activated a row from. */
  const [lastGroup, setLastGroup] = useState<string | null>(null);
  const warned = useRef(new Set<string>());
  /** The open screen whose navigation path was last opened. */
  const revealed = useRef<string | null>(null);
  const inRecent = useRef(false);
  // Recent's rows follow the places the loaded screens state.
  const places = usePlaces();
  const { anchorRef } = useContext(EmbedThemeContext);

  // An entry that annotates the drafts is no section of its own.
  const hostSections = useMemo(() => sectionsToDraw(allHostSections), [allHostSections]);
  const host = useHostSections(hostSections);
  const live = collections?.enabled ? collections : undefined;
  const edits = useCollectionEdits(live, onNotice);
  const canEdit = (collection: Collection) =>
    !!live?.edit && !!live.deleteCollection && isEditable(collection);

  /** The rename field opens on the heading, its collection held until it closes. */
  const startRename = (collection: Collection) => {
    live?.holdCollection?.(collection.ref);
    setRenaming(collection);
  };

  /** Commits (a new name) or cancels (null) the open rename; focus returns to the heading. */
  const finishRename = (collection: Collection, name: string | null) => {
    setRenaming(null);
    live?.holdCollection?.(null);
    if (name !== null) void edits.rename(collection, name);
    document
      .getElementById(`screen-tree-${encodeURIComponent(collectionNodeId(collection.ref))}`)
      ?.focus();
  };
  const shown = live?.shown ?? [];
  const pinnedKeys = live?.pinnedKeys ?? NO_KEYS;
  const toolIds = useMemo(() => tools.map((tool) => tool.id), [tools]);

  // Called from the rows' context-menu handlers only: the anchor is read when
  // the menu opens, never during render.
  const openMenu = (x: number, y: number, items: MenuItemSpec[]) =>
    setMenu({ x, y, items, target: anchorRef.current });

  const setExpanded = (id: string, expanded: boolean) => {
    if (id === BRANCH_SCREENS) {
      setScreensOpen(expanded);
      return;
    }
    // A navigation's "All screens" and its top-level groups after the first
    // ones are collapsed by default, so the stored fact is the opening.
    const opened =
      id === NAV_ALL_SCREENS
        ? NAV_ALL_EXPANDED_MARKER
        : navigationClosed.has(id)
          ? id + NAV_OPENED_SUFFIX
          : null;
    if (opened !== null) {
      setCollapsed((prev) => {
        if (prev.has(opened) === expanded) return prev;
        const next = new Set(prev);
        if (expanded) next.add(opened);
        else next.delete(opened);
        writeCollapsed(next);
        return next;
      });
      return;
    }
    setCollapsed((prev) => {
      if (prev.has(id) !== expanded) return prev;
      const next = new Set(prev);
      if (expanded) next.delete(id);
      else next.add(id);
      writeCollapsed(next);
      return next;
    });
  };

  const [listed, dropped] = useMemo(() => {
    const internal = new Set<string>();
    const kept = (manifest ?? []).filter((entry) => {
      if (!entry.category.startsWith('@')) return true;
      internal.add(entry.category);
      return false;
    });
    return [kept, [...internal].sort()] as const;
  }, [manifest]);

  // One warning per dropped category for the life of the tree, although the
  // manifest is re-fetched every second.
  useEffect(() => {
    const fresh = dropped.filter((category) => !warned.current.has(category));
    if (fresh.length === 0) return;
    for (const category of fresh) warned.current.add(category);
    console.warn(`ScreenTree: dropping internal categories ${fresh.join(', ')}`);
  }, [dropped]);

  // The library's navigation, against the listed screens. Each distinct fault
  // warns once for the life of the tree, like the dropped categories.
  const parsedNavigation = useMemo(() => parseNavigation(navigation), [navigation]);
  const navigationError =
    parsedNavigation !== null && 'error' in parsedNavigation ? parsedNavigation.error : null;
  const resolved = useMemo(
    () =>
      manifest !== null && parsedNavigation !== null && 'entries' in parsedNavigation
        ? resolveNavigation(parsedNavigation.entries, listed)
        : null,
    [manifest, parsedNavigation, listed]
  );
  const missingScreens = resolved === null ? '' : resolved.missing.join(', ');
  useEffect(() => {
    const faults = [
      navigationError !== null
        ? `ScreenTree: ignoring the library's navigation (${navigationError})`
        : null,
      missingScreens !== ''
        ? `ScreenTree: the library's navigation names screens that are not listed: ${missingScreens}`
        : null,
    ];
    for (const fault of faults) {
      if (fault === null || warned.current.has(fault)) continue;
      warned.current.add(fault);
      console.warn(fault);
    }
  }, [navigationError, missingScreens]);
  /** The branch shows the library's tree, with the folders in its last group. */
  const navigated = resolved !== null && resolved.entries.length > 0;
  // A top-level group after the first OPEN_TOP_ENTRIES entries starts
  // collapsed (stored, with NAV_OPENED_SUFFIX, when opened); every other
  // group starts open (stored when collapsed).
  // A handful of top-level entries: cheap enough for every render.
  const navigationClosed = new Set(
    (resolved?.entries ?? [])
      .filter((entry, index) => entry.children && index >= OPEN_TOP_ENTRIES)
      .map(navigationNodeId)
  );
  const navigationOpen = (id: string): boolean =>
    navigationClosed.has(id) ? collapsed.has(id + NAV_OPENED_SUFFIX) : !collapsed.has(id);
  // The path to the open screen is opened once for each screen that becomes
  // the open one (also on load), and stays the operator's to collapse again.
  useEffect(() => {
    if (activeKey === null || resolved === null || revealed.current === activeKey) return;
    revealed.current = activeKey;
    setCollapsed((prev) => {
      const path = navigationPathTo(resolved.entries, activeKey, (id) =>
        navigationClosed.has(id) ? prev.has(id + NAV_OPENED_SUFFIX) : !prev.has(id)
      );
      if (path.length === 0) return prev;
      const next = new Set(prev);
      for (const id of path) {
        if (navigationClosed.has(id)) next.add(id + NAV_OPENED_SUFFIX);
        else next.delete(id);
      }
      writeCollapsed(next);
      return next;
    });
    // navigationClosed follows `resolved`, a new set on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, resolved]);

  const q = query.trim();
  const root = useMemo(
    () =>
      buildTree(
        listed.filter((entry) =>
          q === ''
            ? showSubScreens || !isSubScreen(entry.id)
            : searchable(entry, { showSubScreens }) && hit(q, entry.title, [entry.id])
        )
      ),
    [listed, showSubScreens, q]
  );

  // --- shared row pieces ---

  const meta = new Map<string, NodeMeta>();

  const pinItems = (member: Member, pinned: boolean): MenuItemSpec[] =>
    live
      ? [
          pinned
            ? { label: 'Unpin', run: () => void live.unpin(member) }
            : { label: 'Pin', run: () => void live.pin(member) },
        ]
      : [];

  /** Opens a member row by the row rules. */
  const openRow = (group: string, member: Member, newTab: boolean) => {
    setLastGroup(group);
    if (live) {
      live.openMember(member, newTab ? { newTab: true } : {});
      return;
    }
    if ('screen' in member) {
      const key = screenMemberTabKey(member);
      if (key !== null) onOpen(key, newTab ? 'append' : 'replace');
    } else if (newTab) {
      onNewTool?.(member.tool);
    } else {
      onOpenTool?.(member.tool);
    }
  };

  /** A member row's label: its name, else the screen's title, else memberLabel. */
  const labelOf = (member: Member, status: MemberStatus): string =>
    member.name ??
    ('screen' in member && status.status === 'ok' && status.title
      ? status.title
      : memberLabel(member));

  /** Whether the filter keeps a member row (always, without a query). */
  const memberHit = (member: Member): boolean =>
    q === '' ||
    hit(q, labelOf(member, memberStatus(member, manifest, toolIds)), memberKeywords(member));

  /**
   * A member row of Pinned, Recent or a collection (`edit`: a personal one's,
   * editable; `recent`: a Recent row, with its place and the members it
   * stands for).
   */
  const memberNode = (
    group: string,
    member: Member,
    edit?: { collection: Collection; index: number },
    recent?: RecentRow
  ): NavNode => {
    const key = memberKey(member);
    const id = memberNodeId(group, key);
    meta.set(id, { group, member });
    const status = memberStatus(member, manifest, toolIds);
    const disabled = status.status === 'unresolved';
    const pinned = pinnedKeys.has(key);
    const label = labelOf(member, status);
    const isTool = 'tool' in member;
    const editing = edit ? editNode(edit.collection, edit.index, label) : undefined;
    const intentKey = disabled || isTool ? null : screenMemberTabKey(member);
    const dockDrag =
      disabled || !onDragStart
        ? undefined
        : (transfer: DataTransfer | null) => onDragStart(member, transfer);
    return {
      id,
      label,
      icon: isTool ? (
        <ChartLineData size={16} />
      ) : group === GROUP_PINNED ? (
        <Pin size={16} />
      ) : group === GROUP_RECENT ? (
        <Time size={16} />
      ) : undefined,
      disabled,
      title: disabled ? `${label}: ${status.reason}` : placeTooltip(label, recent?.place),
      ...(recent?.context ? { context: recent.context } : {}),
      className:
        'screen-tree__leaf screen-tree__member' +
        (isTool && member.tool === 'trace' ? ' screen-tree__trace' : '') +
        (disabled ? ' screen-tree__leaf--disabled' : '') +
        (pinned ? ' screen-tree__member--pinned' : ''),
      data: { 'data-member-key': key, 'data-group': group },
      onIntent: intentKey === null || !onIntent ? undefined : () => onIntent(intentKey),
      onActivate: disabled ? undefined : ({ newTab }) => openRow(group, member, newTab),
      onMenu: (x, y) =>
        openMenu(x, y, [
          ...(disabled
            ? []
            : [{ label: 'Open in new tab', run: () => openRow(group, member, true) }]),
          ...(disabled && !pinned ? [] : pinItems(member, pinned)),
          ...(group === GROUP_RECENT && live?.recentRemove
            ? [
                {
                  label: 'Remove',
                  run: () => {
                    for (const stored of recent?.members ?? [member]) {
                      void live.recentRemove?.(stored);
                    }
                  },
                },
              ]
            : []),
          ...(editing?.items ?? []),
        ]),
      ...(editing
        ? {
            removeAction: editing.removeAction,
            onMove: editing.onMove,
            dropZone: editing.dropZone,
            onDragEnd: editing.onDragEnd,
          }
        : {}),
      onDragStart: editing ? editing.dragStart(dockDrag) : dockDrag,
    };
  };

  /** The edit affordances of member `index` (shown as `label`) of a personal collection. */
  const editNode = (collection: Collection, index: number, label: string) => {
    const { ref } = collection;
    const last = collection.members.length - 1;
    const move = (delta: -1 | 1) => void edits.move(collection, index, index + delta);
    const removeMember = () => void edits.removeMember(collection, index, label);
    return {
      items: [
        ...(index > 0 ? [{ label: MOVE_UP_LABEL, run: () => move(-1) }] : []),
        ...(index < last ? [{ label: MOVE_DOWN_LABEL, run: () => move(1) }] : []),
        { label: REMOVE_MEMBER_LABEL, kind: 'danger' as const, run: removeMember },
      ],
      removeAction: {
        label: REMOVE_MEMBER_LABEL,
        icon: <Close size={16} />,
        onClick: removeMember,
      },
      onMove: (delta: -1 | 1) => {
        if (index + delta >= 0 && index + delta <= last) move(delta);
      },
      /** Writes the reorder payload beside the dock's and holds the collection. */
      dragStart:
        (dock: ((transfer: DataTransfer | null) => void) | undefined) =>
        (transfer: DataTransfer | null) => {
          dock?.(transfer);
          try {
            transfer?.setData(
              REORDER_TYPE,
              JSON.stringify({ ref, index: rawIndexOf(collection, index) })
            );
          } catch {
            // A transfer that refuses the type: the in-memory drag still reorders.
          }
          reorderDrag.current = { ref, index };
          live?.holdCollection?.(ref);
        },
      onDragEnd: () => {
        if (reorderDrag.current === null) return;
        reorderDrag.current = null;
        live?.holdCollection?.(null);
      },
      dropZone: {
        accepts: (transfer: DataTransfer | null) => {
          const drag = reorderDrag.current;
          if (drag === null || drag.ref !== ref || drag.index === index) return false;
          return transfer === null || Array.from(transfer.types ?? []).includes(REORDER_TYPE);
        },
        onDrop: () => {
          const drag = reorderDrag.current;
          reorderDrag.current = null;
          live?.holdCollection?.(null);
          if (drag !== null && drag.ref === ref) void edits.move(collection, drag.index, index);
        },
      },
    };
  };

  // --- All screens ---

  // The folder tree and the library's navigation are built once per manifest
  // (and per filter, fold state and pin set), not per render: a library has
  // thousands of rows, each with its own icon and handlers, and sorting them
  // is the tree's largest cost. The handlers read the latest render's
  // callbacks through `rows`, so they never go stale while the nodes stay the
  // same objects; what a row shows is all in the memo's dependencies.
  const rows = useRef({ openRow, openMenu, setExpanded, live, onDragStart, onIntent });
  useLayoutEffect(() => {
    rows.current = { openRow, openMenu, setExpanded, live, onDragStart, onIntent };
  });
  const hasLive = live !== undefined;
  const canDrag = onDragStart !== undefined;
  const hasIntent = onIntent !== undefined;
  const {
    screenNodes,
    navigationNodes,
    draftNodes,
    meta: screenMeta,
    byPage: screenByPage,
    keysId: screenKeysId,
    fileKeysId,
  } = useMemo(() => {
    const meta = new Map<string, NodeMeta>();
    /** The rows that show a screen, by its page (pageKey of the tab it opens), in build order. */
    const byPage = new Map<string, string[]>();
    const keys = new Set<MemberKey>();
    /** The folder tree's own keys: rendered only while its rows are in the tree. */
    const fileKeys = new Set<MemberKey>();
    // A screen's row: in the folder tree, in the library's navigation (with
    // `place.id`; a top-level entry has the neutral icon) or in Drafts
    // (`place.group`, whose `menu` items come before Pin).
    const leafNode = (
      leaf: Leaf,
      place?: { id?: string; label?: string; top?: boolean; group?: string; menu?: MenuItemSpec[] }
    ): NavNode => {
      const group = place?.group ?? (place?.id !== undefined ? GROUP_NAVIGATION : GROUP_SCREENS);
      const member: Member = { screen: leaf.screen };
      const key = memberKey(member);
      const id = place?.id ?? memberNodeId(group, key);
      if (!leaf.disabled) {
        meta.set(id, { group, member });
        (place ? keys : fileKeys).add(key);
        const opens = screenMemberTabKey(member);
        if (opens !== null) {
          const page = pageKey(opens);
          byPage.set(page, [...(byPage.get(page) ?? []), id]);
        }
      }
      const pinned = pinnedKeys.has(key);
      const pinItem = (): MenuItemSpec[] =>
        hasLive
          ? [
              pinned
                ? { label: 'Unpin', run: () => void rows.current.live?.unpin(member) }
                : { label: 'Pin', run: () => void rows.current.live?.pin(member) },
            ]
          : [];
      return {
        id,
        label: place?.label ?? leaf.title,
        icon: place?.top ? <Compass size={16} /> : undefined,
        disabled: leaf.disabled,
        title: leaf.disabled ? 'code screen — not yet viewable' : leaf.title,
        className:
          'screen-tree__leaf' +
          (place?.top ? ' screen-tree__top' : '') +
          (leaf.disabled ? ' screen-tree__leaf--disabled' : '') +
          (pinned ? ' screen-tree__member--pinned' : ''),
        data: leaf.disabled
          ? undefined
          : { 'data-screen-key': leaf.key, 'data-member-key': key, 'data-group': group },
        onIntent: leaf.disabled || !hasIntent ? undefined : () => rows.current.onIntent?.(leaf.key),
        onActivate: leaf.disabled
          ? undefined
          : ({ newTab }: NavActivation) => rows.current.openRow(group, member, newTab),
        onMenu: leaf.disabled
          ? undefined
          : (x, y) =>
              rows.current.openMenu(x, y, [
                { label: 'Open in new tab', run: () => rows.current.openRow(group, member, true) },
                ...(place?.menu ?? []),
                ...pinItem(),
              ]),
        onDragStart:
          leaf.disabled || !canDrag
            ? undefined
            : (transfer) => rows.current.onDragStart?.(member, transfer),
      };
    };

    // The library's navigation: in the library's order, never sorted. While
    // searching, a leaf shows when its label, title or id matches, and a group
    // when anything in it does. Built before the folders, so a screen listed
    // in both has its navigation row first.
    const walk = (entries: readonly ResolvedEntry[], top: boolean): NavNode[] =>
      entries.flatMap((entry): NavNode[] => {
        const { screen } = entry;
        const id = navigationNodeId(entry);
        const own = screen
          ? leafNode(
              {
                key: tabKey(screen.category, screen.id),
                screen: `${screen.category}/${screen.id}`,
                title: screen.title,
                disabled: screen.kind !== 'ir',
              },
              { id, label: entry.label, top }
            )
          : undefined;
        const matches = screen
          ? hit(q, entry.label, [screen.id, screen.title])
          : hit(q, entry.label);
        if (entry.children === undefined) return own && matches ? [own] : [];
        // Below the top level, leaves named alike but for their numbers are chips.
        const numbers =
          !top && entry.children.every((child) => child.children === undefined)
            ? numberedLabels(entry.children.map((child) => child.label))
            : null;
        const chipOf = new Map(
          numbers === null ? [] : entry.children.map((child, i) => [child.label, numbers[i]!])
        );
        const kids = walk(entry.children, false).map((kid) => {
          const chip = chipOf.get(kid.label);
          return chip === undefined
            ? kid
            : {
                ...kid,
                chip,
                title: kid.disabled ? kid.title : kid.label,
                className: `${kid.className ?? ''} screen-tree__chip`,
              };
        });
        if (kids.length === 0 && (q !== '' ? !(own && matches) : own === undefined)) return [];
        // A group that names a screen: its row opens the screen and the group.
        const activate = own?.onActivate;
        return [
          {
            ...own,
            onActivate: activate
              ? (modifiers: NavActivation) => {
                  activate(modifiers);
                  rows.current.setExpanded(id, true);
                }
              : undefined,
            id,
            label: entry.label,
            icon: top ? <HexagonOutline size={16} /> : undefined,
            className:
              'screen-tree__folder screen-tree__navigation-group' +
              (top ? ' screen-tree__top' : ' screen-tree__caption'),
            children: kids.length > 0 ? kids : undefined,
          },
        ];
      });
    // `rows` is read only by the handlers the rows carry, when one runs.
    // eslint-disable-next-line react-hooks/refs -- never read during render
    const navigationNodes = resolved !== null ? walk(resolved.entries, true) : [];

    // The drafts: one row each, by title. Sub-screens hide behind the toggle;
    // a search keeps a draft whose title, id, state or detail matches, and
    // every one when it matches the branch's own label.
    const wholeDrafts = hit(q, DRAFTS_LABEL);
    const drafts = listed
      .filter((entry) => entry.category === DRAFTS_CATEGORY)
      .filter((entry) => showSubScreens || !isSubScreen(entry.id))
      .map((entry) => {
        const screen = `${entry.category}/${entry.id}`;
        return { entry, screen, note: draftAnnotations.of(screen) };
      })
      .filter(
        ({ entry, note }) =>
          wholeDrafts ||
          hit(q, entry.title, [
            entry.id,
            note?.state ?? DRAFT_STATE,
            ...(note?.detail ? [note.detail] : []),
          ])
      )
      .sort((a, b) => byName(a.entry.title, b.entry.title));
    // A row without a link keeps the link's place free, so the chips line up.
    const anyLink = drafts.some(({ note }) => note?.href !== undefined);
    // eslint-disable-next-line react-hooks/refs -- never read during render
    const draftNodes = drafts.map(({ entry, screen, note }): NavNode => {
      const disabled = entry.kind !== 'ir';
      const href = note?.href;
      const linkLabel = note && href !== undefined ? draftLinkLabel(note) : undefined;
      const detail = note?.detail === undefined ? undefined : `\u2192 ${note.detail}`;
      const key = tabKey(entry.category, entry.id);
      const base = leafNode(
        { key, screen, title: entry.title, disabled },
        {
          group: GROUP_DRAFTS,
          menu:
            href !== undefined && linkLabel !== undefined
              ? [{ label: linkLabel, run: () => openHostLink(href) }]
              : [],
        }
      );
      return {
        ...base,
        title: disabled ? base.title : [entry.title, detail].filter(Boolean).join('\n'),
        className: `${base.className} screen-tree__draft`,
        data: {
          ...base.data,
          'data-draft-row': screen,
          'data-draft-state': note ? 'annotated' : 'draft',
        },
        badge: {
          text: note?.state ?? DRAFT_STATE,
          className:
            `draft-chip draft-chip--${note ? 'annotated' : 'draft'}` +
            (anyLink && href === undefined ? ' draft-chip--inset' : ''),
        },
        detail,
        link:
          href !== undefined && linkLabel !== undefined
            ? {
                label: `${linkLabel} for ${entry.title}`,
                icon: <Launch size={16} />,
                href,
                className: 'screen-tree__draft-link',
                data: { 'data-draft-link': screen },
              }
            : undefined,
      };
    });

    const children = (folder: Folder, path: string): NavNode[] => [
      ...[...folder.folders.values()]
        .sort((a, b) => byName(a.name, b.name))
        .map((child): NavNode => {
          const here = `${path}/${child.name}`;
          return {
            id: FOLDER_PREFIX + here,
            label: child.name,
            className: 'screen-tree__folder',
            children: children(child, here),
          };
        }),
      ...[...folder.leaves].sort((a, b) => byName(a.title, b.title)).map((leaf) => leafNode(leaf)),
    ];
    // Compact (compactSidebar): single-child folder chains fold into breadcrumb
    // rows; `root` is already filtered by Show sub-screens and the query.
    const top = children(root, '');
    return {
      screenNodes: compact ? compactChains(top) : top,
      navigationNodes,
      draftNodes,
      meta,
      byPage,
      keysId: [...keys].sort().join('\n'),
      fileKeysId: [...fileKeys].sort().join('\n'),
    };
  }, [
    root,
    resolved,
    compact,
    q,
    pinnedKeys,
    hasLive,
    canDrag,
    hasIntent,
    listed,
    showSubScreens,
    draftAnnotations,
  ]);

  // --- Tools ---

  const viewMatches = (view: SavedView) => hit(q, view.name);
  const otherViews = views.filter((view) => !toolIds.includes(view.kind));

  const deleteItem = (view: SavedView) =>
    onDeleteView
      ? [{ label: 'Delete view…', kind: 'danger' as const, run: () => setConfirmDelete(view) }]
      : [];

  const viewNode = (view: SavedView): NavNode => {
    const id = VIEW_PREFIX + view.id;
    meta.set(id, { group: GROUP_TOOLS });
    return {
      id,
      label: view.name,
      icon: <Bookmark size={16} />,
      title: `${view.name} (saved view)`,
      className: 'screen-tree__view',
      data: { 'data-view-id': view.id, 'data-view-kind': view.kind },
      onActivate: onOpenView
        ? ({ newTab }) => {
            setLastGroup(GROUP_TOOLS);
            onOpenView(view, newTab);
          }
        : undefined,
      onDragStart:
        onOpenView && onDragStart
          ? (transfer) => onDragStart({ kind: 'view', id: view.id }, transfer)
          : undefined,
      onMenu: (x, y) =>
        openMenu(x, y, [
          ...(onOpenView
            ? [
                { label: 'Open', run: () => onOpenView(view, false) },
                { label: 'Open in new tab', run: () => onOpenView(view, true) },
              ]
            : []),
          ...(onRevertView && revertable.has(view.id)
            ? [{ label: 'Revert to saved', run: () => onRevertView(view) }]
            : []),
          ...deleteItem(view),
        ]),
    };
  };

  const toolNodes: NavNode[] = [];
  for (const tool of tools) {
    const shownViews = views.filter((view) => view.kind === tool.id && viewMatches(view));
    if (!hit(q, tool.treeLabel, [tool.label]) && shownViews.length === 0) continue;
    const newTab = `New ${tool.label} tab`;
    const member: Member = { tool: tool.id };
    const key = memberKey(member);
    const id = memberNodeId(GROUP_TOOLS, key);
    meta.set(id, { group: GROUP_TOOLS, member });
    const pinned = pinnedKeys.has(key);
    const action = onNewTool
      ? {
          label: newTab,
          title: tool.full ? `At most ${MAX_TOOL_INSTANCES} ${tool.label} tabs` : newTab,
          icon: <Add size={16} />,
          disabled: tool.full,
          onClick: () => onNewTool(tool.id),
        }
      : undefined;
    const menuItems = (): MenuItemSpec[] => [
      ...(onNewTool && !tool.full ? [{ label: newTab, run: () => onNewTool(tool.id) }] : []),
      ...pinItems(member, pinned),
    ];
    toolNodes.push({
      id,
      label: tool.treeLabel,
      icon: <ChartLineData size={16} />,
      className:
        'screen-tree__leaf screen-tree__tool' +
        (tool.id === 'trace' ? ' screen-tree__trace' : '') +
        (pinned ? ' screen-tree__member--pinned' : ''),
      data: {
        'data-screen-key': toolKey(tool.id),
        'data-tool': tool.id,
        'data-member-key': key,
        'data-group': GROUP_TOOLS,
      },
      onActivate:
        onOpenTool || live
          ? ({ newTab }) => openRow(GROUP_TOOLS, member, newTab && (!!live || !!onNewTool))
          : undefined,
      onDragStart:
        (onOpenTool || live) && onDragStart
          ? (transfer) => onDragStart(member, transfer)
          : undefined,
      onMenu: onNewTool || live ? (x, y) => openMenu(x, y, menuItems()) : undefined,
      action,
      children: shownViews.map(viewNode),
    });
  }
  const shownOther = otherViews.filter(viewMatches);
  if (shownOther.length > 0) {
    toolNodes.push({
      id: OTHER_NODE,
      label: OTHER_VIEWS_LABEL,
      className: 'screen-tree__folder',
      children: shownOther.map((view): NavNode => {
        meta.set(VIEW_PREFIX + view.id, { group: GROUP_TOOLS });
        return {
          id: VIEW_PREFIX + view.id,
          label: view.name,
          icon: <Bookmark size={16} />,
          disabled: true,
          title: `${toolLabel(view.kind)} is not available here`,
          className: 'screen-tree__view screen-tree__view--unavailable',
          data: { 'data-view-id': view.id, 'data-view-kind': view.kind },
          onMenu:
            onDeleteView === undefined ? undefined : (x, y) => openMenu(x, y, deleteItem(view)),
        };
      }),
    });
  }

  // Recent lists its first RECENT_SHOWN rows, then one row that shows the
  // rest in place (and, once open, one that hides them again); the choice is
  // kept in the collapsed set. A search lists every row that matches.
  const recentAll = collapsed.has(RECENT_ALL_MARKER);
  const recentRows = (rows: NavNode[]): NavNode[] => {
    const more = rows.length - RECENT_SHOWN;
    if (q !== '' || more <= 0) return rows;
    const toggle = (all: boolean): NavNode => ({
      id: RECENT_MORE_ID,
      label: all ? 'Show fewer' : `Show ${more} more`,
      className: 'screen-tree__more',
      onActivate: () =>
        setCollapsed((prev) => {
          const next = new Set(prev);
          if (all) next.delete(RECENT_ALL_MARKER);
          else next.add(RECENT_ALL_MARKER);
          writeCollapsed(next);
          return next;
        }),
    });
    return recentAll ? [...rows, toggle(true)] : [...rows.slice(0, RECENT_SHOWN), toggle(false)];
  };

  // --- selection branches (rows filtered while searching) ---

  const selectionNodes: NavNode[] = [];
  /** A heading's own menu entries, per branch that has some: its menu is built below. */
  const headingItems = new Map<string, () => MenuItemSpec[]>();
  if (live) {
    // Pinned and Recent draw only while the sidebar's menu shows them; a
    // hidden one keeps its pins and entries.
    const pinnedMembers = showPinned ? live.state.pinned.filter(memberHit) : [];
    const recentMembers = showRecent
      ? groupRecent(live.recent, places).filter((row) => memberHit(row.member))
      : [];
    // Pinned always renders unless a query leaves it empty; empty, it holds
    // one inert placeholder leaf (a NavTree node is a branch only with
    // children).
    if (showPinned && (pinnedMembers.length > 0 || q === '')) {
      selectionNodes.push({
        id: BRANCH_PINNED,
        label: PINNED_LABEL,
        className: 'screen-tree__branch screen-tree__heading',
        rowClassName: BRANCH_ROW,
        data: { 'data-branch': 'pinned' },
        children:
          pinnedMembers.length > 0
            ? pinnedMembers.map((m) => memberNode(GROUP_PINNED, m))
            : [
                {
                  id: PINNED_PLACEHOLDER_ID,
                  label: PINNED_PLACEHOLDER,
                  className: 'screen-tree__placeholder',
                },
              ],
      });
    }
    if (recentMembers.length > 0) {
      // openMenu reads the embed anchor only from the context-menu event.
      selectionNodes.push({
        id: BRANCH_RECENT,
        label: RECENT_LABEL,
        className: 'screen-tree__branch screen-tree__heading',
        rowClassName: BRANCH_ROW,
        data: { 'data-branch': 'recent' },
        children: recentRows(
          recentMembers.map((row) => memberNode(GROUP_RECENT, row.member, undefined, row))
        ),
      });
      if (live.recentClear) {
        const clear = live.recentClear;
        headingItems.set(BRANCH_RECENT, () => [{ label: 'Clear recent', run: () => void clear() }]);
      }
    }
    for (const collection of shown) {
      // A collection whose name matches keeps every member.
      const members = hit(q, collection.name)
        ? collection.members
        : collection.members.filter(memberHit);
      if (members.length === 0) continue;
      const editable = canEdit(collection);
      const { node, items } = collectionNode(
        collection,
        {
          openAll: live.openAll,
          untick: (ref) => void live.untick(ref),
          ...(editable
            ? { rename: startRename, remove: (c: Collection) => void edits.remove(c) }
            : {}),
        },
        shown
      );
      const group = node.id.slice(COLLECTION_PREFIX.length);
      const open = renaming !== null && renaming.ref === collection.ref ? renaming : null;
      selectionNodes.push({
        ...node,
        ...(open
          ? {
              editor: (
                <CollectionRenameField
                  name={open.name}
                  onCommit={(name) => finishRename(open, name)}
                  onCancel={() => finishRename(open, null)}
                />
              ),
            }
          : {}),
        children: members.map((m) =>
          memberNode(
            group,
            m,
            editable ? { collection, index: collection.members.indexOf(m) } : undefined
          )
        ),
      });
      headingItems.set(node.id, items);
    }
  }

  // --- Drafts ---

  /** What Refresh does, per branch that has one: the heading's menu is built below. */
  const branchRefresh = new Map<string, () => void>();
  // Its rows are built with All screens' (the memo above). Like every branch,
  // one a search leaves without rows is omitted; without a query it is always
  // there once the listing has loaded, and says so when there is no draft.
  let draftsNode: NavNode | undefined;
  const draftCount = draftNodes.length;
  if (listing === 'ready' && (draftCount > 0 || q === '')) {
    const refresh = () => {
      onRefreshListing?.();
      draftAnnotations.refresh();
    };
    branchRefresh.set(BRANCH_DRAFTS, refresh);
    draftsNode = {
      id: BRANCH_DRAFTS,
      label: DRAFTS_LABEL,
      className: 'screen-tree__branch screen-tree__heading screen-tree__drafts',
      rowClassName: BRANCH_ROW,
      data: {
        'data-branch': 'drafts',
        'data-drafts-section': '',
        'data-drafts-annotations': draftAnnotations.status,
      },
      action: { label: DRAFTS_REFRESH, icon: <Renew size={16} />, onClick: refresh },
      children:
        draftCount > 0
          ? draftNodes
          : [
              {
                id: DRAFTS_EMPTY_ID,
                label: DRAFTS_EMPTY,
                title: DRAFTS_EMPTY,
                className: 'screen-tree__placeholder screen-tree__drafts-empty',
              },
            ],
    };
  }

  // --- host sections ---

  /** A host item's row: its screen opens like a member row, else its link, else nothing. */
  const hostItemNode = (group: string, id: string, item: HostSectionItem): NavNode => {
    const member: Member | undefined =
      item.screen === undefined ? undefined : { screen: item.screen };
    const status = member && memberStatus(member, manifest, toolIds);
    const unresolved = status?.status === 'unresolved' ? status.reason : undefined;
    const screen = member !== undefined && unresolved === undefined ? member : undefined;
    const { href } = item;
    const intentKey = screen && 'screen' in screen ? screenMemberTabKey(screen) : null;
    const menuItems: MenuItemSpec[] = [
      ...(screen
        ? [
            { label: 'Open', run: () => openRow(group, screen, false) },
            { label: 'Open in new tab', run: () => openRow(group, screen, true) },
          ]
        : []),
      ...(href !== undefined ? [{ label: HOST_LINK_LABEL, run: () => openHostLink(href) }] : []),
    ];
    const disabled = unresolved !== undefined && href === undefined;
    const name = disabled ? `${item.label}: ${unresolved}` : item.label;
    return {
      id,
      label: item.label,
      // A screen item is a plain row, as a member row is; a row that opens a
      // link carries the link icon.
      icon: href !== undefined && screen === undefined ? <Link size={16} /> : undefined,
      disabled,
      title: item.detail === undefined ? name : `${name}\n${item.detail}`,
      className:
        'screen-tree__leaf screen-tree__host-item' +
        (disabled ? ' screen-tree__leaf--disabled' : ''),
      data: { 'data-group': group },
      marker:
        item.detail === undefined ? undefined : (
          <span className="screen-tree__host-detail">{item.detail}</span>
        ),
      onIntent: intentKey === null || !onIntent ? undefined : () => onIntent(intentKey),
      onActivate: screen
        ? ({ newTab }) => openRow(group, screen, newTab)
        : href !== undefined
          ? () => openHostLink(href)
          : undefined,
      onMenu: menuItems.length > 0 ? (x, y) => openMenu(x, y, menuItems) : undefined,
    };
  };

  const hostNodes: NavNode[] = [];
  for (const section of hostSections) {
    const state = host.stateOf(section.id);
    const branchId = hostBranchId(section.id);
    const all = state.status === 'ready' ? state.items : [];
    const whole = hit(q, section.label);
    const items = all
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => whole || hit(q, item.label, item.detail ? [item.detail] : undefined));
    // Like every branch: one a search leaves without rows is omitted.
    if (!whole && items.length === 0) continue;
    const quiet = (key: string, label: string): NavNode => ({
      id: `${branchId}:${key}`,
      label,
      className: 'screen-tree__placeholder screen-tree__host-status',
    });
    const children: NavNode[] =
      state.status === 'loading'
        ? [quiet('status', HOST_SECTION_LOADING)]
        : state.status === 'failed'
          ? [quiet('status', HOST_SECTION_FAILED)]
          : [
              ...(state.note !== undefined
                ? [quiet('note', state.note)]
                : all.length === 0
                  ? [quiet('status', HOST_SECTION_EMPTY)]
                  : []),
              ...items.map(({ item, index }) =>
                hostItemNode(branchId, `${branchId}:item:${index}`, item)
              ),
            ];
    const refresh = () => host.refresh(section.id);
    branchRefresh.set(branchId, refresh);
    hostNodes.push({
      id: branchId,
      label: section.label,
      className: 'screen-tree__branch screen-tree__heading screen-tree__host',
      rowClassName: BRANCH_ROW,
      data: {
        'data-branch': 'host',
        'data-host-section': section.id,
        'data-host-state': state.status,
      },
      action: {
        label: `${HOST_SECTION_REFRESH} ${section.label}`,
        icon: <Renew size={16} />,
        onClick: refresh,
      },
      children,
    });
  }

  // By default Tools, Drafts, Pinned, Recent, the collections, the host
  // sections and Browse; the operator's arrangement over it (sectionOrder.ts).
  const defaultNodes: NavNode[] = [
    ...(draftsNode ? [draftsNode] : []),
    ...selectionNodes,
    ...hostNodes,
  ];

  // With a navigation: its tree, then the folders in one last group while
  // "Browse all files" is on or a search is under way.
  const allOpen = q !== '' || collapsed.has(NAV_ALL_EXPANDED_MARKER);
  const allFiles = browseAllFiles || q !== '';
  const screensChildren: NavNode[] = !navigated
    ? screenNodes
    : [
        ...navigationNodes,
        ...(allFiles && screenNodes.length > 0
          ? [
              {
                id: NAV_ALL_SCREENS,
                label: ALL_SCREENS_LABEL,
                className: 'screen-tree__folder screen-tree__navigation-all',
                children: screenNodes,
              },
            ]
          : []),
      ];
  if (screensChildren.length > 0) {
    defaultNodes.push({
      id: BRANCH_SCREENS,
      label: BROWSE_LABEL,
      className: 'screen-tree__branch screen-tree__heading screen-tree__screens',
      rowClassName: BRANCH_ROW,
      data: { 'data-branch': 'screens' },
      children: screensChildren,
    });
  }
  if (toolNodes.length > 0) {
    defaultNodes.unshift({
      id: BRANCH_TOOLS,
      label: TOOLS_LABEL,
      className: 'screen-tree__branch screen-tree__heading',
      rowClassName: BRANCH_ROW,
      data: { 'data-branch': 'tools' },
      children: toolNodes,
    });
  }
  const nodeById = new Map(defaultNodes.map((node) => [node.id, node]));
  const shownIds = orderedSections(
    defaultNodes.map((node) => node.id),
    sectionOrder
  );
  const nodes: NavNode[] = shownIds.map((id) => nodeById.get(id)!);

  const screensExpanded = q !== '' || (screensOpen ?? true);
  const expandedIds = new Set<string>();
  const walkExpanded = (list: readonly NavNode[]) => {
    for (const node of list) {
      if (!node.children?.length) continue;
      const open =
        node.id === BRANCH_SCREENS
          ? screensExpanded
          : node.id === NAV_ALL_SCREENS
            ? allOpen
            : q !== '' ||
              (node.id.startsWith(NAV_GROUP_PREFIX)
                ? navigationOpen(node.id)
                : !collapsed.has(node.id));
      if (open) expandedIds.add(node.id);
      walkExpanded(node.children);
    }
  };
  walkExpanded(nodes);

  // Every section header answers a right-click: one with entries of its own
  // (Recent, a collection) offers those, any other (Tools, Browse) the fold
  // its chevron does, Drafts and a host section their Refresh first. Each
  // then offers Move up and Move down, and its heading drags its section in
  // front of another heading, or after the last one (sectionOrder.ts).
  const sectionAt = (id: string) => shownIds.indexOf(id);
  const sectionEdge = (id: string, lowerHalf: boolean): NavDropEdge | null => {
    const dragged = sectionDrag.current;
    if (dragged === null || dragged === id) return null;
    const last = sectionAt(id) === shownIds.length - 1;
    const edge: NavDropEdge = last && lowerHalf ? 'after' : 'before';
    // A drop that leaves the order as it is draws no line.
    const next = shownIds[sectionAt(dragged) + 1] ?? null;
    if (edge === 'before' ? next === id : next === null) return null;
    return edge;
  };
  const moveSectionBy = (id: string, delta: -1 | 1) =>
    setSectionOrder(moveSection(sectionOrder, shownIds, id, delta));
  const sections = nodes.map((node): NavNode => {
    const at = sectionAt(node.id);
    const own = headingItems.get(node.id);
    const open = expandedIds.has(node.id);
    const refresh = branchRefresh.get(node.id);
    const moves: MenuItemSpec[] = [
      ...(at > 0 ? [{ label: MOVE_UP_LABEL, run: () => moveSectionBy(node.id, -1) }] : []),
      ...(at < shownIds.length - 1
        ? [{ label: MOVE_DOWN_LABEL, run: () => moveSectionBy(node.id, 1) }]
        : []),
    ];
    const items = (): MenuItemSpec[] => [
      ...(own
        ? own()
        : [
            ...(refresh ? [{ label: HOST_SECTION_REFRESH, run: refresh }] : []),
            { label: open ? 'Collapse' : 'Expand', run: () => setExpanded(node.id, !open) },
          ]),
      ...moves,
    ];
    return {
      ...node,
      onMenu: (x, y) => openMenu(x, y, items()),
      onMove: (delta) => moveSectionBy(node.id, delta),
      onDragStart: (transfer) => {
        try {
          if (transfer) {
            transfer.effectAllowed = 'move';
            transfer.setData(SECTION_TYPE, node.id);
          }
        } catch {
          // A transfer that refuses the type: the in-memory drag still moves.
        }
        sectionDrag.current = node.id;
      },
      onDragEnd: () => {
        sectionDrag.current = null;
      },
      dropZone: {
        accepts: (transfer) =>
          sectionDrag.current !== null &&
          (transfer === null || Array.from(transfer.types ?? []).includes(SECTION_TYPE)),
        edge: (_transfer, lowerHalf) => sectionEdge(node.id, lowerHalf),
        onDrop: (_transfer, edge) => {
          const dragged = sectionDrag.current;
          sectionDrag.current = null;
          if (dragged === null || edge === undefined) return;
          const beforeId = edge === 'before' ? node.id : null;
          setSectionOrder(placeSection(sectionOrder, shownIds, dragged, beforeId));
        },
      },
    };
  });

  // --- aria-selected ---

  // A screen row is a candidate by its page, never by the full tab key: a
  // page opened with macros is still the page the list names.
  const candidates = new Set<string>();
  const activeTool = toolOf(activeKey);
  const activePage = activeKey === null ? null : pageKey(activeKey);
  let viewSelected: string | null = null;
  if (activeKey !== null) {
    for (const [id, { member }] of meta) {
      if (!member) continue;
      if (activeTool !== undefined) {
        if (!('tool' in member) || member.tool !== activeTool) continue;
        const toolRow = id === memberNodeId(GROUP_TOOLS, memberKey({ tool: activeTool }));
        if (toolRow || (tabs && instanceShowsMember(tabs, activeKey, memberKey(member)))) {
          candidates.add(id);
        }
      } else if ('screen' in member) {
        const opens = screenMemberTabKey(member);
        if (opens !== null && pageKey(opens) === activePage) candidates.add(id);
      }
    }
    // The navigation and All screens rows are looked up, not walked: there are thousands.
    if (activeTool === undefined) {
      for (const id of screenByPage.get(activePage!) ?? []) candidates.add(id);
    }
    if (activeTool !== undefined && activeViewId !== null) {
      const viewId = VIEW_PREFIX + activeViewId;
      const owner = toolNodes.find((n) => n.id === memberNodeId(GROUP_TOOLS, `tool:${activeTool}`));
      if (owner?.children?.some((n) => n.id === viewId) && expandedIds.has(owner.id)) {
        if (expandedIds.has(BRANCH_TOOLS)) viewSelected = viewId;
      }
    }
  }
  const selectedId =
    viewSelected ??
    browseSelection(
      nodes,
      expandedIds,
      candidates,
      (id) => (meta.get(id) ?? screenMeta.get(id))?.group,
      lastGroup
    );

  // --- rendered member keys (drop trust) ---

  // The folder tree's rows are in the tree without a navigation, else while
  // its group is.
  const filesShown = !navigated || allFiles;
  // `meta` holds every row but the navigation's and All screens', whose keys
  // the memo above sorted once.
  const renderedId = [...renderedKeysOf(meta)].sort().join('\n');
  const renderedKeys = useMemo(
    () =>
      new Set(
        [renderedId, screenKeysId, filesShown ? fileKeysId : ''].flatMap((id) =>
          id === '' ? [] : (id.split('\n') as MemberKey[])
        )
      ),
    [renderedId, screenKeysId, filesShown, fileKeysId]
  );
  // Reported when the set's content changes, not on every render.
  useEffect(() => onRenderedKeys?.(renderedKeys), [renderedKeys, onRenderedKeys]);

  // --- Recent hover (its re-sort waits until the pointer leaves) ---

  const setRecentHover = (inside: boolean) => {
    if (inRecent.current === inside) return;
    inRecent.current = inside;
    live?.setRecentHover(inside);
  };
  const onPointerOver = (event: ReactPointerEvent) => {
    const target = event.target as Element | null;
    // The tree is a flat list: a Recent row is not inside the branch's own row.
    setRecentHover(!!target?.closest?.(`[data-branch="recent"], [data-group="${GROUP_RECENT}"]`));
  };

  // Without a query: no screen at all, draft or not. With one: no row left in any branch.
  const empty = q === '' ? screenNodes.length === 0 && draftCount === 0 : nodes.length === 0;
  // The footer's count: every screen Quick open lists.
  const allCount = useMemo(
    () => listed.filter((entry) => searchable(entry, { showSubScreens })).length,
    [listed, showSubScreens]
  );
  const quickOpenLabel = `Quick open (${formatShortcut('k')})`;

  return (
    <nav className="screen-tree" aria-label="Screens">
      {!inHeader && (
        <div className="screen-tree__controls">
          <Search
            id="screen-tree-search"
            data-testid="screen-tree-search"
            size="sm"
            labelText="Search screens"
            placeholder="Filter by title or id"
            value={query}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
          />
        </div>
      )}
      {listing === 'loading' && (
        // Outside the scrolling body, so the bar stays on its top edge.
        <div className="screen-tree__loading-edge">
          <LoadingBar />
        </div>
      )}
      <div
        className="screen-tree__body"
        onPointerOver={live ? onPointerOver : undefined}
        onPointerLeave={live ? () => setRecentHover(false) : undefined}
      >
        {nodes.length > 0 && (
          <NavTree
            label="Browse"
            nodes={sections}
            expanded={expandedIds}
            onExpandedChange={setExpanded}
            selectedId={selectedId}
            idPrefix="screen-tree-"
          />
        )}
        {listing === 'loading' && (
          <p className="screen-tree__empty" role="status">
            {LOADING_SCREENS_TEXT}
          </p>
        )}
        {listing === 'failed' && (
          <p className="screen-tree__empty" role="alert">
            {LISTING_FAILED_TEXT}
          </p>
        )}
        {listing === 'ready' && empty && (
          <p className="screen-tree__empty">
            {q === '' ? (
              'No screens to show.'
            ) : (
              <>
                {NO_MATCHES_PREFIX}
                <button
                  type="button"
                  className="screen-tree__empty-action"
                  onClick={(event) => openQuickOpen(event.currentTarget)}
                >
                  {quickOpenLabel}
                </button>
              </>
            )}
          </p>
        )}
      </div>
      {allCount > 0 && (
        <div className="screen-tree__footer">
          <button
            type="button"
            className="canopy-row screen-tree__all"
            title={ALL_SCREENS_TITLE}
            onClick={(event) => openQuickOpen(event.currentTarget, { scope: 'screens' })}
          >
            <span className="canopy-row__icon" aria-hidden="true">
              <ListTree size={16} />
            </span>
            <span className="canopy-row__label">{ALL_SCREENS_LABEL}</span>
            <span className="canopy-row__meta">{allCount.toLocaleString('en')}</span>
          </button>
        </div>
      )}
      {menu && menu.items.length > 0 && (
        <Menu
          label="Tree actions"
          mode="basic"
          size="sm"
          open
          x={menu.x}
          y={menu.y}
          target={menu.target ?? undefined}
          onClose={() => setMenu(null)}
        >
          {menu.items.map((item) => (
            <MenuItem
              key={item.label}
              label={item.label}
              kind={item.kind ?? 'default'}
              onClick={() => {
                item.run();
                setMenu(null);
              }}
            />
          ))}
        </Menu>
      )}
      {confirmDelete && onDeleteView && (
        <DeleteViewDialog
          view={confirmDelete}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            onDeleteView(confirmDelete);
            setConfirmDelete(null);
          }}
        />
      )}
    </nav>
  );
}

function DeleteViewDialog({
  view,
  onCancel,
  onConfirm,
}: {
  view: SavedView;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open
      danger
      size="xs"
      modalHeading={`Delete “${view.name}”?`}
      primaryButtonText="Delete"
      secondaryButtonText="Cancel"
      onRequestClose={onCancel}
      onRequestSubmit={onConfirm}
    >
      <p>The saved view is removed for everyone who uses this viewer.</p>
    </Modal>
  );
}
