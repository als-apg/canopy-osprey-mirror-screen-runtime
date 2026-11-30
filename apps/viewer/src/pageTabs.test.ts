// The `page` prop of a screen's root node: what is a page, what is refused,
// where each tab's document is, and the rows remembered for a tab that opens.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScreenJSON } from '@slaclab/canopy-screen-ir';
import {
  MAX_HELD_ROWS,
  MAX_PAGE_TABS,
  MAX_PAGE_TAB_LABEL,
  heldPageTabs,
  holdPageTabs,
  parsePage,
  readPageTabs,
  resetPageTabs,
} from './pageTabs.js';

const TABS = [
  { label: 'Operate', file: 'qf1.screen.json' },
  { label: 'Channels', file: '../channels/qf1.screen.json' },
  { label: 'About', file: './about/qf1.screen.json' },
];

function screen(page: unknown): ScreenJSON {
  return {
    schemaVersion: '1.1',
    kind: 'screen',
    id: 'qf1',
    metadata: { title: 'QF1', source: { type: 'hand-authored' }, size: { width: 10, height: 10 } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: page === undefined ? {} : { page },
      geometry: { x: 0, y: 0, width: 10, height: 10 },
    },
  } as unknown as ScreenJSON;
}

const BASE = 'http://host/drafts';

beforeEach(() => resetPageTabs());
afterEach(() => vi.restoreAllMocks());

describe('parsePage', () => {
  it('reads the tabs in order and finds the screen among them', () => {
    expect(parsePage({ tab: 'Channels', tabs: TABS })).toEqual({ tabs: TABS, current: 1 });
  });

  it('is null without the prop', () => {
    expect(parsePage(undefined)).toBeNull();
    expect(parsePage(null)).toBeNull();
  });

  it.each([
    ['a list in place of the object', [], 'page: not an object'],
    ['no list of tabs', { tab: 'Operate' }, 'page.tabs: not a list'],
    ['one tab alone', { tab: 'Operate', tabs: TABS.slice(0, 1) }, 'at least two tabs'],
    [
      'more tabs than a row holds',
      {
        tab: 't0',
        tabs: Array.from({ length: MAX_PAGE_TABS + 1 }, (_, n) => ({ label: `t${n}`, file: 'f' })),
      },
      `more than ${MAX_PAGE_TABS} tabs`,
    ],
    ['a tab that is no object', { tab: 'Operate', tabs: [TABS[0], 'x'] }, 'page.tabs[1]: not an'],
    ['a tab without a label', { tab: 'Operate', tabs: [TABS[0], { file: 'f' }] }, 'page.tabs[1]'],
    [
      'a label longer than the row allows',
      { tab: 'Operate', tabs: [TABS[0], { label: 'x'.repeat(MAX_PAGE_TAB_LABEL + 1), file: 'f' }] },
      'page.tabs[1]: label',
    ],
    [
      'a label stated twice',
      { tab: 'Operate', tabs: [TABS[0], { label: 'Operate', file: 'other' }] },
      'stated twice',
    ],
    ['a tab without a file', { tab: 'Operate', tabs: [TABS[0], { label: 'B' }] }, 'no file'],
    ['a tab of its own that is not listed', { tab: 'Health', tabs: TABS }, 'page.tab: names no'],
    ['no tab of its own', { tabs: TABS }, 'page.tab: names no'],
  ])('refuses %s', (_what, raw, message) => {
    const parsed = parsePage(raw);
    if (parsed === null || !('error' in parsed)) throw new Error('the value was not refused');
    expect(parsed.error).toContain(message);
  });
});

describe('readPageTabs', () => {
  it('gives each tab the manifest path of its document, from where the screen is', () => {
    const page = readPageTabs(
      screen({ tab: 'Operate', tabs: TABS }),
      'library/screens/card/qf1.screen.json'
    );
    expect(page).toEqual({
      current: 0,
      tabs: [
        { label: 'Operate', path: 'library/screens/card/qf1.screen.json' },
        { label: 'Channels', path: 'library/screens/channels/qf1.screen.json' },
        { label: 'About', path: 'library/screens/card/about/qf1.screen.json' },
      ],
    });
  });

  it('is null for a screen that states no page', () => {
    expect(readPageTabs(screen(undefined), 'screens/qf1.screen.json')).toBeNull();
  });

  it('shows a wrongly stated page as no page and says why in the console', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(readPageTabs(screen({ tab: 'Operate' }), 'screens/qf1.screen.json')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain("screen 'qf1': page.tabs: not a list");
  });
});

describe('the rows remembered for a tab that opens', () => {
  const page = readPageTabs(
    screen({ tab: 'Operate', tabs: TABS }),
    'screens/card/qf1.screen.json'
  )!;

  it('answers each tab’s document with the row and that tab marked', () => {
    holdPageTabs(BASE, page);
    expect(heldPageTabs(BASE, 'screens/channels/qf1.screen.json')).toEqual({
      tabs: page.tabs,
      current: 1,
    });
    expect(heldPageTabs(BASE, 'screens/card/qf1.screen.json')).toBe(page);
  });

  it('knows nothing of a document no row named, nor of another base', () => {
    holdPageTabs(BASE, page);
    expect(heldPageTabs(BASE, 'screens/card/qd1.screen.json')).toBeNull();
    expect(heldPageTabs('http://other/drafts', 'screens/channels/qf1.screen.json')).toBeNull();
  });

  it('answers with the row stated last', () => {
    holdPageTabs(BASE, page);
    const later = { tabs: [...page.tabs.slice(0, 2)], current: 0 };
    holdPageTabs(BASE, later);
    expect(heldPageTabs(BASE, 'screens/channels/qf1.screen.json')?.tabs).toHaveLength(2);
  });

  it('forgets the oldest rows past its limit', () => {
    holdPageTabs(BASE, page);
    for (let n = 0; n < MAX_HELD_ROWS; n += 2) {
      holdPageTabs(BASE, {
        current: 0,
        tabs: [
          { label: 'A', path: `screens/a${n}.screen.json` },
          { label: 'B', path: `screens/b${n}.screen.json` },
        ],
      });
    }
    expect(heldPageTabs(BASE, 'screens/channels/qf1.screen.json')).toBeNull();
    expect(heldPageTabs(BASE, `screens/b${MAX_HELD_ROWS - 2}.screen.json`)?.current).toBe(1);
  });
});
