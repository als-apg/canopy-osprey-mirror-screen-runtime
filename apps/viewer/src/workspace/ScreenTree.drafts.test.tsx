// The Drafts branch of the Browse tree: under Tools, one row per screen
// of the draft store under its title, each with a chip ("Draft", or the state
// the embedding host gives it), the host's detail as a second line and its
// link at the row's end. The drafts are listed nowhere else in the tree, the
// host entry that annotates them draws no section, and the heading's refresh
// reads the listing and the host's notes again.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ManifestScreen } from '../api.js';
import type { HostSectionConfig } from '../config.js';
import { resetShowSubScreensStore } from '../screenList.js';
import { DRAFT_LINK_LABEL, DRAFT_STATE, useDraftAnnotations } from './draftAnnotations.js';
import {
  BROWSE_LABEL,
  BRANCH_DRAFTS,
  DRAFTS_EMPTY,
  DRAFTS_LABEL,
  DRAFTS_REFRESH,
  ScreenTree,
} from './ScreenTree.js';
import type { ScreenTreeProps } from './ScreenTree.js';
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

function entry(category: string, id: string, title: string, kind = 'ir'): ManifestScreen {
  return { id, kind, title, category, path: `screens/${category}/${id}.screen.json` };
}

const LIBRARY = entry('library', 'sr/overview', 'SR Overview');
const BEAM = entry('drafts', 'beam-status', 'Beam status');
const ORBIT = entry('drafts', 'sr/orbit', 'Orbit');
const VACUUM = entry('drafts', 'vacuum', 'Vacuum');
const SCREENS = [LIBRARY, VACUUM, BEAM, ORBIT];

const NOTES: HostSectionConfig = {
  id: 'proposals',
  label: 'Proposals',
  url: '/host/drafts',
  annotates: 'drafts',
};
const REVIEWS: HostSectionConfig = { id: 'reviews', label: 'Reviews', url: '/host/reviews' };

const IN_REVIEW = {
  screen: 'drafts/beam-status',
  state: 'In review',
  detail: 'Panels › diagnostics',
  href: 'https://example.org/requests/41',
  hrefLabel: 'Open request !41',
  summary: 'Proposed by alice for Panels › diagnostics.',
};

/** Answers per path; a path with no answer never settles. */
let answers: Record<string, () => Promise<Response>>;
let fetchImpl: ReturnType<typeof vi.fn>;

function json(body: unknown, status = 200): () => Promise<Response> {
  return () => Promise.resolve(new Response(JSON.stringify(body), { status }));
}

const requests = (path: string) =>
  fetchImpl.mock.calls.filter(([url]) => (url as URL).pathname === path).length;

/** The tree as the page draws it: the page holds the host's notes. */
function Tree(
  props: Partial<ScreenTreeProps> & { screens?: readonly ManifestScreen[]; query?: string | null }
) {
  const { screens = SCREENS, query = null, hostSections, ...rest } = props;
  const drafts = screens
    .filter((s) => s.category === 'drafts')
    .map((s) => s.id)
    .join('\n');
  const draftAnnotations = useDraftAnnotations(hostSections, drafts);
  const tree = (
    <ScreenTree
      screens={screens}
      onOpen={() => {}}
      hostSections={hostSections}
      draftAnnotations={draftAnnotations}
      {...rest}
    />
  );
  return query === null ? (
    tree
  ) : (
    <HostCapabilitiesContext.Provider value={HOST_SHELL_CAPABILITIES}>
      <SidebarQueryContext.Provider value={query}>{tree}</SidebarQueryContext.Provider>
    </HostCapabilitiesContext.Provider>
  );
}

const section = () => document.querySelector<HTMLElement>('[data-drafts-section]')!;
const draftRow = (screenId: string) =>
  document.querySelector<HTMLElement>(`[data-draft-row="${screenId}"]`)!;
const chip = (screenId: string) => draftRow(screenId).querySelector<HTMLElement>('.draft-chip')!;
const link = (screenId: string) =>
  draftRow(screenId).querySelector<HTMLAnchorElement>('[data-draft-link]');
const labelOf = (item: Element) =>
  item.querySelector(':scope > .nav-tree__row .nav-tree__label')?.textContent ?? '';
const topLabels = () => Array.from(topItems(), labelOf);
const draftLabels = () => childItems(section()).map(labelOf);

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

describe('Drafts: the branch', () => {
  it('comes first, captioned like the others with no count, and lists the drafts by title', () => {
    render(<Tree />);
    expect(topLabels()).toEqual([DRAFTS_LABEL, BROWSE_LABEL]);
    expect(section().id).toBe('screen-tree-' + encodeURIComponent(BRANCH_DRAFTS));
    expect(section().querySelector('.nav-tree__count')).toBeNull();
    expect(draftLabels()).toEqual(['Beam status', 'Orbit', 'Vacuum']);
    expect(draftRow('drafts/sr/orbit').getAttribute('data-screen-key')).toBe('drafts/sr/orbit');
  });

  it('comes first in the compact tree too', () => {
    render(<Tree query="" />);
    expect(topLabels()[0]).toBe(DRAFTS_LABEL);
  });

  it('lists no draft under Browse', () => {
    render(<Tree />);
    const all = screen.getByRole('treeitem', { name: BROWSE_LABEL });
    expect(within(all).queryByText('Beam status')).toBeNull();
    expect(within(all).queryByText('Orbit')).toBeNull();
    // Only the library's one category is left there.
    expect(childItems(all)).toHaveLength(1);
    expect(all.querySelector('[data-screen-key^="drafts/"]')).toBeNull();
    expect(document.querySelectorAll('[data-screen-key^="drafts/"]')).toHaveLength(3);
  });

  it('says so when there is no draft', () => {
    render(<Tree screens={[LIBRARY]} />);
    expect(topLabels()).toEqual([DRAFTS_LABEL, BROWSE_LABEL]);
    expect(draftLabels()).toEqual([DRAFTS_EMPTY]);
    expect(DRAFTS_EMPTY).toBe('No drafts. A screen you build appears here.');
    expect(document.querySelector('[data-draft-row]')).toBeNull();
  });

  it('is not drawn before the listing has loaded', () => {
    render(<Tree screens={[]} listing="loading" />);
    expect(document.querySelector('[data-drafts-section]')).toBeNull();
  });

  it('opens a draft like any screen row and marks the open one', () => {
    const onOpen = vi.fn();
    render(<Tree onOpen={onOpen} activeKey="drafts/vacuum" />);
    fireEvent.click(within(draftRow('drafts/beam-status')).getByText('Beam status'));
    expect(onOpen).toHaveBeenCalledWith('drafts/beam-status', 'replace');
    expect(draftRow('drafts/vacuum').getAttribute('aria-selected')).toBe('true');
    expect(draftRow('drafts/beam-status').getAttribute('aria-selected')).toBe('false');
  });

  it('marks the open page by the page, not its macros: with or without, and for every tab of it', () => {
    const marked = (id: string) => draftRow(id).getAttribute('aria-selected');
    // Opened with macros, as a caQtDM page opened with its DEVICE.
    const { rerender } = render(<Tree activeKey="drafts/vacuum?DEVICE=GM84" />);
    expect(marked('drafts/vacuum')).toBe('true');
    expect(marked('drafts/beam-status')).toBe('false');
    // Opened without: the same row.
    rerender(<Tree activeKey="drafts/vacuum" />);
    expect(marked('drafts/vacuum')).toBe('true');
    // A second tab of the page with other macros: the list names pages, not
    // tabs, so the page's one row is marked whichever of its tabs is open.
    rerender(<Tree activeKey="drafts/vacuum?DEVICE=GM85" />);
    expect(marked('drafts/vacuum')).toBe('true');
    // Another page with the same macros: that page's row, not this one.
    rerender(<Tree activeKey="drafts/beam-status?DEVICE=GM84" />);
    expect(marked('drafts/vacuum')).toBe('false');
    expect(marked('drafts/beam-status')).toBe('true');
  });

  it('is walked by the arrow keys like every branch', () => {
    render(<Tree />);
    section().focus();
    const key = (k: string) => fireEvent.keyDown(document.activeElement!, { key: k });
    key('ArrowDown');
    expect(document.activeElement).toBe(draftRow('drafts/beam-status'));
    key('ArrowDown');
    expect(document.activeElement).toBe(draftRow('drafts/sr/orbit'));
    key('ArrowLeft');
    expect(document.activeElement).toBe(section());
    key('ArrowLeft');
    expect(section().getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps the drafts a search matches and goes when none does', () => {
    answers['/host/drafts'] = json({ items: [IN_REVIEW] });
    const { rerender } = render(<Tree query="orbit" hostSections={[NOTES]} />);
    expect(draftLabels()).toEqual(['Orbit']);
    rerender(<Tree query="sr overview" hostSections={[NOTES]} />);
    expect(document.querySelector('[data-drafts-section]')).toBeNull();
    rerender(<Tree query="drafts" hostSections={[NOTES]} />);
    expect(draftLabels()).toEqual(['Beam status', 'Orbit', 'Vacuum']);
  });

  it('finds a draft by what the host says about it', async () => {
    answers['/host/drafts'] = json({ items: [IN_REVIEW] });
    render(<Tree query="diagnostics" hostSections={[NOTES]} />);
    await waitFor(() => expect(draftLabels()).toEqual(['Beam status']));
  });
});

describe('Drafts: chips and host notes', () => {
  it('shows "Draft" on every row without a host', () => {
    render(<Tree />);
    for (const id of ['drafts/beam-status', 'drafts/sr/orbit', 'drafts/vacuum']) {
      expect(chip(id).textContent).toBe(DRAFT_STATE);
      expect(chip(id).classList.contains('draft-chip--draft')).toBe(true);
      expect(draftRow(id).getAttribute('data-draft-state')).toBe('draft');
      expect(draftRow(id).querySelector('.nav-tree__detail')).toBeNull();
      expect(link(id)).toBeNull();
    }
    expect(section().getAttribute('data-drafts-annotations')).toBe('none');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('shows the host state, detail and link on the draft it names', async () => {
    answers['/host/drafts'] = json({
      items: [IN_REVIEW, { screen: 'drafts/gone', state: 'In review' }],
    });
    render(<Tree hostSections={[NOTES]} />);
    await waitFor(() => expect(chip('drafts/beam-status').textContent).toBe('In review'));
    const row = draftRow('drafts/beam-status');
    expect(row.getAttribute('data-draft-state')).toBe('annotated');
    expect(chip('drafts/beam-status').classList.contains('draft-chip--annotated')).toBe(true);
    expect(row.querySelector('.nav-tree__detail')?.textContent).toBe('→ Panels › diagnostics');
    expect(row.querySelector('.nav-tree__row--two-line')).not.toBeNull();
    const a = link('drafts/beam-status')!;
    expect(a.tagName).toBe('A');
    expect(a.getAttribute('href')).toBe('https://example.org/requests/41');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
    expect(a.getAttribute('aria-label')).toBe('Open request !41 for Beam status');
    // The chip and the detail describe the row; its name stays the title.
    expect(screen.getByRole('treeitem', { name: 'Beam status' })).toBe(row);
    const described = row.getAttribute('aria-describedby')!.split(' ');
    expect(described.map((id) => document.getElementById(id)?.textContent)).toEqual([
      'In review',
      '→ Panels › diagnostics',
    ]);
    // The other rows stay plain, and an item for no draft adds nothing.
    expect(draftLabels()).toEqual(['Beam status', 'Orbit', 'Vacuum']);
    expect(chip('drafts/vacuum').textContent).toBe(DRAFT_STATE);
    expect(chip('drafts/vacuum').classList.contains('draft-chip--inset')).toBe(true);
    expect(link('drafts/vacuum')).toBeNull();
    expect(section().getAttribute('data-drafts-annotations')).toBe('ready');
  });

  it('names the link itself when the host gives no label, and does not open the draft', async () => {
    const onOpen = vi.fn();
    answers['/host/drafts'] = json({
      items: [{ screen: 'drafts/vacuum', state: 'In review', href: 'https://example.org/r/7' }],
    });
    render(<Tree hostSections={[NOTES]} onOpen={onOpen} />);
    await waitFor(() => expect(link('drafts/vacuum')).not.toBeNull());
    const a = link('drafts/vacuum')!;
    expect(a.getAttribute('aria-label')).toBe(`${DRAFT_LINK_LABEL} for Vacuum`);
    expect(DRAFT_LINK_LABEL).toBe('Open the review request');
    a.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(a);
    expect(onOpen).not.toHaveBeenCalled();
    // One line: no detail was given.
    expect(draftRow('drafts/vacuum').querySelector('.nav-tree__row--two-line')).toBeNull();
  });

  it('leaves out a link that is not http(s)', async () => {
    answers['/host/drafts'] = json({
      items: [{ screen: 'drafts/vacuum', state: 'In review', href: 'javascript:alert(1)' }],
    });
    render(<Tree hostSections={[NOTES]} />);
    await waitFor(() => expect(chip('drafts/vacuum').textContent).toBe('In review'));
    expect(link('drafts/vacuum')).toBeNull();
  });

  it('offers the link on the row menu', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    answers['/host/drafts'] = json({ items: [IN_REVIEW] });
    render(<Tree hostSections={[NOTES]} />);
    await waitFor(() => expect(link('drafts/beam-status')).not.toBeNull());
    fireEvent.contextMenu(draftRow('drafts/beam-status').querySelector('.nav-tree__row')!);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open request !41' }));
    expect(open).toHaveBeenCalledWith(
      'https://example.org/requests/41',
      '_blank',
      expect.stringContaining('noopener')
    );
  });

  it.each([
    ['a failed request', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['an error status', json({ items: [] }, 503)],
    ['a body of another shape', json(['x'])],
  ])('%s leaves every row a plain draft and shows no error', async (_name, answer) => {
    answers['/host/drafts'] = answer;
    render(<Tree hostSections={[NOTES]} />);
    await waitFor(() => expect(section().getAttribute('data-drafts-annotations')).toBe('failed'));
    expect(draftLabels()).toEqual(['Beam status', 'Orbit', 'Vacuum']);
    for (const id of ['drafts/beam-status', 'drafts/sr/orbit', 'drafts/vacuum']) {
      expect(chip(id).textContent).toBe(DRAFT_STATE);
      expect(draftRow(id).getAttribute('data-draft-state')).toBe('draft');
    }
    expect(screen.queryByText('Could not load')).toBeNull();
  });

  it('draws no section for the entry that annotates, and honours the first one only', async () => {
    answers['/host/drafts'] = json({ items: [IN_REVIEW] });
    answers['/host/reviews'] = json({ items: [{ label: 'R' }] });
    const second: HostSectionConfig = { ...NOTES, id: 'other', label: 'Other', url: '/host/other' };
    render(<Tree hostSections={[NOTES, REVIEWS, second]} />);
    await waitFor(() => expect(chip('drafts/beam-status').textContent).toBe('In review'));
    expect(topLabels()).toEqual([DRAFTS_LABEL, 'Reviews', BROWSE_LABEL]);
    expect(document.querySelector('[data-host-section="proposals"]')).toBeNull();
    expect(document.querySelector('[data-host-section="other"]')).toBeNull();
    expect(requests('/host/other')).toBe(0);
  });
});

describe('Drafts: refresh', () => {
  it('reads the listing and the host notes again', async () => {
    const onRefreshListing = vi.fn();
    answers['/host/drafts'] = json({ items: [] });
    render(<Tree hostSections={[NOTES]} onRefreshListing={onRefreshListing} />);
    await waitFor(() => expect(section().getAttribute('data-drafts-annotations')).toBe('ready'));
    expect(requests('/host/drafts')).toBe(1);
    expect(chip('drafts/beam-status').textContent).toBe(DRAFT_STATE);

    answers['/host/drafts'] = json({ items: [IN_REVIEW] });
    expect(DRAFTS_REFRESH).toBe('Refresh Drafts');
    fireEvent.click(screen.getByRole('button', { name: DRAFTS_REFRESH }));
    expect(onRefreshListing).toHaveBeenCalledTimes(1);
    expect(requests('/host/drafts')).toBe(2);
    await waitFor(() => expect(chip('drafts/beam-status').textContent).toBe('In review'));
    // Folding is the chevron's: the button left the branch open.
    expect(section().getAttribute('aria-expanded')).toBe('true');
  });

  it('is on the heading menu too, and works without a host', () => {
    const onRefreshListing = vi.fn();
    render(<Tree onRefreshListing={onRefreshListing} />);
    fireEvent.contextMenu(section().querySelector('.nav-tree__row')!);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Refresh' }));
    expect(onRefreshListing).toHaveBeenCalledTimes(1);
  });

  it('asks the host again when the set of drafts changes and when the window is looked at', async () => {
    answers['/host/drafts'] = json({ items: [IN_REVIEW] });
    const { rerender } = render(<Tree hostSections={[NOTES]} />);
    await waitFor(() => expect(chip('drafts/beam-status').textContent).toBe('In review'));
    expect(requests('/host/drafts')).toBe(1);
    const added = entry('drafts', 'new-one', 'A new one');
    rerender(<Tree hostSections={[NOTES]} screens={[...SCREENS, added]} />);
    expect(draftLabels()).toEqual(['A new one', 'Beam status', 'Orbit', 'Vacuum']);
    await waitFor(() => expect(requests('/host/drafts')).toBe(2));
    // What was known stays on screen meanwhile.
    expect(chip('drafts/beam-status').textContent).toBe('In review');
    fireEvent(window, new Event('focus'));
    expect(requests('/host/drafts')).toBe(3);
  });
});
