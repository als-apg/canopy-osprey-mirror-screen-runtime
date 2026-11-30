// The `page` prop of a screen's root node: what each part (tabs, way up,
// identifier) reads as, what is ignored, where each document is, and the rows
// remembered for a screen that opens.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScreenJSON } from '@slaclab/canopy-screen-ir';
import {
  MAX_HELD_ROWS,
  MAX_PAGE_ID,
  MAX_PAGE_TABS,
  MAX_PAGE_TAB_LABEL,
  heldPage,
  holdPage,
  parsePage,
  readPage,
  resetPages,
} from './pageTabs.js';
import type { StatedPage } from './pageTabs.js';

const TABS = [
  { label: 'Operate', file: 'qf1.screen.json' },
  { label: 'Channels', file: '../channels/qf1.screen.json' },
  { label: 'About', file: './about/qf1.screen.json' },
];
const UP = { label: 'Sector 1', file: '../sector/sr01.screen.json' };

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

beforeEach(() => resetPages());
afterEach(() => vi.restoreAllMocks());

describe('parsePage', () => {
  it('reads the tabs in order and finds the screen among them', () => {
    expect(parsePage({ tab: 'Channels', tabs: TABS })).toEqual({
      tabs: { tabs: TABS, current: 1 },
      id: null,
      up: null,
      problems: [],
    });
  });

  it('reads the identifier and the way up, with tabs and without', () => {
    expect(parsePage({ id: 'SR01C:QF1', up: UP, tab: 'Operate', tabs: TABS })).toEqual({
      tabs: { tabs: TABS, current: 0 },
      id: 'SR01C:QF1',
      up: UP,
      problems: [],
    });
    expect(parsePage({ id: 'SR01C:QF1', up: UP })).toEqual({
      tabs: null,
      id: 'SR01C:QF1',
      up: UP,
      problems: [],
    });
  });

  it('is null without the prop', () => {
    expect(parsePage(undefined)).toBeNull();
    expect(parsePage(null)).toBeNull();
  });

  it('ignores keys it does not know', () => {
    expect(parsePage({ id: 'QF1', colour: 'red' })).toEqual({
      tabs: null,
      id: 'QF1',
      up: null,
      problems: [],
    });
  });

  it('refuses a value that is no object', () => {
    expect(parsePage([])).toEqual({
      tabs: null,
      id: null,
      up: null,
      problems: ['page: not an object'],
    });
  });

  it.each([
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
  ])('ignores the tabs on %s and keeps the other parts', (_what, raw, message) => {
    const parsed = parsePage({ ...raw, id: 'QF1', up: UP });
    expect(parsed?.tabs).toBeNull();
    expect(parsed?.id).toBe('QF1');
    expect(parsed?.up).toEqual(UP);
    expect(parsed?.problems).toHaveLength(1);
    expect(parsed?.problems[0]).toContain(message);
  });

  it.each([
    ['a number', 42],
    ['an empty text', ''],
    ['blanks only', '   '],
    ['a text longer than allowed', 'x'.repeat(MAX_PAGE_ID + 1)],
  ])('ignores an identifier that is %s and keeps the tabs', (_what, id) => {
    const parsed = parsePage({ id, tab: 'Operate', tabs: TABS });
    expect(parsed?.id).toBeNull();
    expect(parsed?.tabs).toEqual({ tabs: TABS, current: 0 });
    expect(parsed?.problems).toEqual([`page.id: not a text of 1 to ${MAX_PAGE_ID} characters`]);
  });

  it('takes an identifier of the longest length', () => {
    expect(parsePage({ id: 'x'.repeat(MAX_PAGE_ID) })?.id).toHaveLength(MAX_PAGE_ID);
  });

  it.each([
    ['a text', 'Sector 1', 'page.up: not an object'],
    ['a list', [UP], 'page.up: not an object'],
    ['no label', { file: UP.file }, 'page.up: label'],
    ['a label longer than allowed', { label: 'x'.repeat(41), file: UP.file }, 'page.up: label'],
    ['no file', { label: 'Sector 1' }, 'page.up: no file'],
    ['an empty file', { label: 'Sector 1', file: ' ' }, 'page.up: no file'],
  ])('ignores a way up that is %s and keeps the identifier', (_what, up, message) => {
    const parsed = parsePage({ id: 'QF1', up });
    expect(parsed?.up).toBeNull();
    expect(parsed?.id).toBe('QF1');
    expect(parsed?.problems).toHaveLength(1);
    expect(parsed?.problems[0]).toContain(message);
  });
});

describe('readPage', () => {
  it('gives each tab and the way up the manifest path of its document', () => {
    const page = readPage(
      screen({ id: 'SR01C:QF1', up: UP, tab: 'Operate', tabs: TABS }),
      'library/screens/card/qf1.screen.json'
    );
    expect(page).toEqual({
      tabs: {
        current: 0,
        tabs: [
          { label: 'Operate', path: 'library/screens/card/qf1.screen.json' },
          { label: 'Channels', path: 'library/screens/channels/qf1.screen.json' },
          { label: 'About', path: 'library/screens/card/about/qf1.screen.json' },
        ],
      },
      id: 'SR01C:QF1',
      up: { label: 'Sector 1', path: 'library/screens/sector/sr01.screen.json' },
    });
  });

  it('reads a screen with an identifier alone', () => {
    expect(readPage(screen({ id: 'QF1' }), 'screens/qf1.screen.json')).toEqual({
      tabs: null,
      id: 'QF1',
      up: null,
    });
  });

  it('is null for a screen that states no page', () => {
    expect(readPage(screen(undefined), 'screens/qf1.screen.json')).toBeNull();
  });

  it('is null for a page with no part that shows, and says why in the console', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(readPage(screen({ tab: 'Operate' }), 'screens/qf1.screen.json')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain("screen 'qf1': page.tabs: not a list");
  });

  it('shows the parts that are right and names each wrong one in the console', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = readPage(
      screen({ id: 7, up: UP, tab: 'Operate' }),
      'screens/card/qf1.screen.json'
    );
    expect(page).toEqual({
      tabs: null,
      id: null,
      up: { label: 'Sector 1', path: 'screens/sector/sr01.screen.json' },
    });
    expect(warn.mock.calls.map(([message]) => String(message))).toEqual([
      "[canopy-viewer] screen 'qf1': page.tabs: not a list; ignored",
      `[canopy-viewer] screen 'qf1': page.id: not a text of 1 to ${MAX_PAGE_ID} characters; ignored`,
    ]);
  });
});

describe('the rows remembered for a screen that opens', () => {
  const OWN = 'screens/card/qf1.screen.json';
  const page = readPage(screen({ id: 'QF1', up: UP, tab: 'Operate', tabs: TABS }), OWN)!;

  it('answers each tab’s document with the row and that tab marked', () => {
    holdPage(BASE, OWN, page);
    expect(heldPage(BASE, 'screens/channels/qf1.screen.json')).toEqual({
      ...page,
      tabs: { tabs: page.tabs!.tabs, current: 1 },
    });
    expect(heldPage(BASE, OWN)).toBe(page);
  });

  it('keeps the identifier and the way up of a screen with no tabs', () => {
    const alone = readPage(screen({ id: 'QD1', up: UP }), 'screens/card/qd1.screen.json')!;
    holdPage(BASE, 'screens/card/qd1.screen.json', alone);
    expect(heldPage(BASE, 'screens/card/qd1.screen.json')).toBe(alone);
  });

  it('knows nothing of a document no row named, nor of another base', () => {
    holdPage(BASE, OWN, page);
    expect(heldPage(BASE, 'screens/card/qd1.screen.json')).toBeNull();
    expect(heldPage('http://other/drafts', 'screens/channels/qf1.screen.json')).toBeNull();
  });

  it('answers with the row stated last', () => {
    holdPage(BASE, OWN, page);
    const later: StatedPage = {
      ...page,
      tabs: { tabs: page.tabs!.tabs.slice(0, 2), current: 0 },
    };
    holdPage(BASE, OWN, later);
    expect(heldPage(BASE, 'screens/channels/qf1.screen.json')?.tabs?.tabs).toHaveLength(2);
  });

  it('forgets the oldest rows past its limit', () => {
    holdPage(BASE, OWN, page);
    for (let n = 0; n < MAX_HELD_ROWS; n += 2) {
      holdPage(BASE, `screens/a${n}.screen.json`, {
        id: null,
        up: null,
        tabs: {
          current: 0,
          tabs: [
            { label: 'A', path: `screens/a${n}.screen.json` },
            { label: 'B', path: `screens/b${n}.screen.json` },
          ],
        },
      });
    }
    expect(heldPage(BASE, 'screens/channels/qf1.screen.json')).toBeNull();
    expect(heldPage(BASE, `screens/b${MAX_HELD_ROWS - 2}.screen.json`)?.tabs?.current).toBe(1);
  });
});
