// A tool tab opened from a record: the host's URL opens it, the viewer fetches the
// record and gives it to the tool, stores the tool's query and `live` beside the
// record, keeps or rebuilds the frame when the control target changes, and says
// above the tool what the operator has to know, or why the record is not open.
//
// Renders the real WorkspacePage; the test plays the tool in the tab's frame.

import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import recordText from '../../../../packages/runtime/src/record/fixtures/waveform-from-record.json?raw';
import { createBackendBadgeStore } from '../backendBadge.js';
import type { BackendBadgeStore } from '../backendBadge.js';
import type { ViewerConfig } from '../config.js';
import { EmbedThemeContext } from '../pages/EmbedPage.js';
import { ServicesContext } from '../services.js';
import type { ViewerServices } from '../services.js';
import { ZoomProvider } from '../ZoomContext.js';
import { NAVIGATE_MESSAGE } from '../workspace/host/useHostNavigation.js';
import { EMPTY_TABS, tabsReducer, tabsStorageKey } from '../workspace/tabs.js';
import type { TabsState } from '../workspace/tabs.js';
import { TOOL_REQUEST_TIMEOUT_MS } from '../workspace/toolFrames.js';
import { MAX_TOOL_INSTANCES } from '../workspace/tools.js';
import { WorkspacePage } from '../workspace/WorkspacePage.js';
import { hostTabOf, hostTabOutcome } from '../workspace/workspaceUrl.js';
import { recordNotice } from './RecordBar.js';
import { recordOpenings } from './openRecord.js';
import type { RecordOpening } from './openRecord.js';
import { captureToolRecord } from './toolRecord.js';

// Node 26's global localStorage is unusable without --localstorage-file and
// shadows jsdom's; an in-memory Storage stands in (as in WorkspacePage.test).
vi.hoisted(() => {
  const g = globalThis as { localStorage?: Storage };
  if (typeof g.localStorage?.getItem === 'function') return;
  const data = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
});

// Only tool tabs are open; no screen renders.
vi.mock('../pages/ScreenPage.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../pages/ScreenPage.js')>();
  return { ...actual, ScreenPage: () => createElement('div', { 'data-testid': 'screen-probe' }) };
});

const SOURCE = '1-entry-7';
const RECORD = JSON.parse(recordText) as Record<string, unknown> & {
  tool: Record<string, unknown>;
};
const PROD = { label: 'Production', binding: 'prod@3' };
const STAND = { label: 'Test stand', binding: 'test@1' };
const WAVEFORM = { path: 'waveform/', query: 'pv=DEFAULT', records: { settingsVersions: [1] } };
const CONFIG = {
  trace: { path: 'trace/', query: 'pv=DEFAULT' },
  waveform: WAVEFORM,
  recordRestore: { path: 'record-restore' },
} as Partial<ViewerConfig> as ViewerConfig;

const urlFor = (show: string, source = SOURCE, tool = 'waveform') =>
  `/embed/@${tool}?_canopyRecord=${encodeURIComponent(source)}&_canopyShow=${show}`;

/** The host's answer for the record, by source id; anything else is the manifest. */
let answer: (source: string) => Response | Promise<Response>;
let asked: string[];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const reply = (over: object = {}) => ({
  source: SOURCE,
  targets: [PROD],
  sameTarget: true,
  record: RECORD,
  ...over,
});

function setParent(value: unknown) {
  vi.spyOn(window, 'parent', 'get').mockReturnValue(value as Window & typeof globalThis);
}

beforeEach(() => {
  asked = [];
  answer = () => json(reply());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      const match = /\/record-restore\/(.*)$/.exec(String(input));
      if (!match) return json({ screens: [] });
      asked.push(match[1]!);
      return answer(decodeURIComponent(match[1]!));
    })
  );
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  setParent({ location: { origin: window.location.origin }, postMessage: vi.fn() });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  globalThis.localStorage.clear();
});

const badge = (target: { label: string; binding: string }): BackendBadgeStore =>
  createBackendBadgeStore({
    backend: { name: 'example', label: target.label, notice: null },
    binding: target.binding,
  });

function moveTo(store: BackendBadgeStore, { label, binding }: typeof PROD) {
  act(() =>
    store.setBackend({
      name: 'example',
      label,
      notice: null,
      binding,
      reachable: null,
      writes: null,
    })
  );
}

const DARK = { mode: 'dark', id: 'dark', anchorRef: { current: null } } as const;

function open(
  path: string,
  {
    store = badge(PROD),
    config = CONFIG,
  }: { store?: BackendBadgeStore; config?: ViewerConfig } = {}
) {
  const services = { backend: store, valueSource: 'live' } as unknown as ViewerServices;
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ZoomProvider>
        <EmbedThemeContext.Provider value={DARK}>
          <ServicesContext.Provider value={services}>
            <WorkspacePage screensBaseUrl="https://host/screens" config={config} />
          </ServicesContext.Provider>
        </EmbedThemeContext.Provider>
      </ZoomProvider>
    </MemoryRouter>
  );
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));

function navigate(url: string) {
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: NAVIGATE_MESSAGE, url },
        source: window.parent,
        origin: window.location.origin,
      })
    );
  });
}

function frameOf(key: string): HTMLIFrameElement {
  const el = document.querySelector(`iframe[data-tab-key="${key}"]`);
  if (!(el instanceof HTMLIFrameElement)) throw new Error(`no iframe for ${key}`);
  return el;
}

interface Request {
  id: number;
  show: string;
  source: string;
  record: object;
}

/** The tool in the frame `key` has now. */
function toolIn(key = '@waveform') {
  const iframe = frameOf(key);
  const frame = iframe.contentWindow!;
  const posted = vi.spyOn(frame, 'postMessage');
  const say = (data: object) =>
    act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', { data, source: frame, origin: window.location.origin })
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  const requests = (type = 'canopy:tool-open') =>
    posted.mock.calls
      .map((call) => call[0] as { type: string })
      .filter((message) => message.type === type) as unknown as Request[];
  return {
    iframe,
    say,
    requests,
    ready: () => say({ type: 'canopy:trace-ready' }),
    report: (query: string, live?: boolean) => say({ type: 'canopy:trace-query', query, live }),
    opened: (fields: object) =>
      say({ type: 'canopy:tool-opened', version: 1, id: requests().at(-1)?.id, ...fields }),
  };
}

/** The page at `url` with the record opened by the tool, which answered `fields`. */
async function openedAt(url: string, fields: object, options: Parameters<typeof open>[1] = {}) {
  const page = open(url, options);
  await settle();
  const tool = toolIn();
  await tool.ready();
  await tool.opened(fields);
  return { page, tool };
}

interface StoredTab {
  query?: string | null;
  record?: object;
  live?: boolean;
}

const storedTabs = () =>
  JSON.parse(sessionStorage.getItem(tabsStorageKey('/'))!) as {
    keys: string[];
    active: string;
    instances: Record<string, StoredTab>;
  };
const stored = (key = '@waveform') => storedTabs().instances[key];
const bar = () => document.querySelector('[data-testid="canopy-record-bar"]')?.textContent ?? null;
const srcParams = (key = '@waveform') => new URL(frameOf(key).src).searchParams;

const RECORDED = { linkable: false, query: 'snap=1&delta=0', live: false };
const LIVE = { linkable: false, query: 'pv=A&snap=1', live: true };

describe('opening', () => {
  it.each(['recorded', 'live'] as const)(
    'the host URL opens the record %s in a new tab',
    async (show) => {
      open(urlFor(show));
      await settle();
      expect(asked).toEqual([SOURCE]);
      expect(stored()).toEqual({ query: null, record: { source: SOURCE, show } });
      // Neither the parameters nor the deployment's default query reach the frame.
      expect([...srcParams().keys()].sort()).toEqual(['embedded', 'fromrecord', 'theme']);
      expect(srcParams().get('fromrecord')).toBe('1');

      const tool = toolIn();
      expect(bar()).toBe(`Opening the record ${SOURCE}`);
      expect(tool.requests()).toEqual([]);
      await tool.ready();
      expect(tool.requests()).toEqual([
        {
          type: 'canopy:tool-open',
          version: 1,
          id: expect.any(Number) as number,
          show,
          source: SOURCE,
          record: RECORD,
        },
      ]);
      await tool.opened(LIVE);
      expect(stored()).toEqual({
        query: 'pv=A&snap=1',
        record: { source: SOURCE, show },
        live: true,
      });
      expect(frameOf('@waveform')).toBe(tool.iframe);
    }
  );

  it('a frame that is ready before the host answers gets the record afterwards', async () => {
    let send: (response: Response) => void = () => {};
    answer = () => new Promise<Response>((resolve) => (send = resolve));
    open(urlFor('live'));
    await settle();
    const tool = toolIn();
    await tool.ready();
    expect(tool.requests()).toEqual([]);
    send(json(reply()));
    await settle();
    expect(tool.requests()).toHaveLength(1);
  });

  it('a frame that reloaded itself gets the record again', async () => {
    const { tool } = await openedAt(urlFor('live'), LIVE);
    await tool.ready();
    expect(tool.requests()).toHaveLength(2);
    expect(asked).toHaveLength(1);
  });

  it('what the tool reports before it opened the record is not the view of the tab', async () => {
    open(urlFor('live'));
    await settle();
    const tool = toolIn();
    await tool.ready();
    await tool.report('', false);
    expect(stored()).toEqual({ query: null, record: { source: SOURCE, show: 'live' } });
  });

  it('later reports keep the record and store the query and live', async () => {
    const { tool } = await openedAt(urlFor('recorded'), RECORDED);
    await tool.report('pv=B&snap=1', true);
    expect(stored()).toEqual({
      query: 'pv=B&snap=1',
      record: { source: SOURCE, show: 'recorded' },
      live: true,
    });
    expect(frameOf('@waveform')).toBe(tool.iframe);
  });

  it('by host message: a new tab, and focus on the one showing the record the same way', async () => {
    open('/embed/@trace');
    await settle();
    // Two messages before a commit are one opening too.
    act(() => {
      for (let i = 0; i < 2; i += 1) {
        window.dispatchEvent(
          new MessageEvent('message', {
            data: { type: NAVIGATE_MESSAGE, url: urlFor('live') },
            source: window.parent,
            origin: window.location.origin,
          })
        );
      }
    });
    expect(storedTabs().keys).toEqual(['@trace', '@waveform']);
    navigate(urlFor('recorded'));
    expect(storedTabs().keys).toEqual(['@trace', '@waveform', '@waveform/2']);
    navigate(urlFor('live', '2-entry-7'));
    expect(storedTabs().keys).toHaveLength(4);
    navigate(urlFor('live'));
    expect(storedTabs().keys).toHaveLength(4);
    expect(storedTabs().active).toBe('@waveform');
    await settle();
  });

  it('a source id with a slash is one segment of the route', async () => {
    open(urlFor('live', '1-a/b'));
    await settle();
    expect(asked).toEqual(['1-a%2Fb']);
  });
});

describe('the parameters', () => {
  it('are ignored in a URL the host did not open', async () => {
    setParent(window);
    open(urlFor('live'));
    await settle();
    expect(asked).toEqual([]);
    expect(stored()?.record).toBeUndefined();
    expect(srcParams().has('fromrecord')).toBe(false);
  });

  it.each([
    ['an unknown show', '/embed/@waveform?_canopyRecord=1-a&_canopyShow=both'],
    ['no show', '/embed/@waveform?_canopyRecord=1-a'],
    ['no source', '/embed/@waveform?_canopyRecord=&_canopyShow=live'],
    ['a numbered instance', '/embed/@waveform/2?_canopyRecord=1-a&_canopyShow=live'],
    ['a screen', '/embed/bts/knob?_canopyRecord=1-a&_canopyShow=live'],
  ])('name no record: %s', (_, url) => {
    expect(hostTabOf(url)).toBeNull();
  });

  it('count alone, whatever else the query says', () => {
    expect(hostTabOf(`${urlFor('live', '1-a')}&pv=X`)).toEqual({
      tool: 'waveform',
      record: { source: '1-a', show: 'live' },
    });
    expect(hostTabOf('/embed/@trace?pv=X')).toEqual({ tool: 'trace', query: 'pv=X' });
  });

  it('never reach a stored query, and so no saved view, from a tool or an agent', async () => {
    const own = `_canopyRecord=${SOURCE}&_canopyShow=live&fromrecord=1`;
    const { tool } = await openedAt(urlFor('live'), { ...LIVE, query: `pv=A&${own}` });
    expect(stored()?.query).toBe('pv=A');
    await tool.report(`pv=B&${own}`, true);
    expect(stored()?.query).toBe('pv=B');
    cleanup();

    // A query that carries them, as an agent's could, opens no record.
    const tabs = tabsReducer(EMPTY_TABS, {
      type: 'newInstance',
      tool: 'waveform',
      query: `pv=A&${own}`,
    });
    expect(tabs.instances['@waveform']?.record).toBeUndefined();
    sessionStorage.setItem(
      tabsStorageKey('/'),
      JSON.stringify({ ...tabs, layout: undefined, focusedTile: undefined })
    );
    asked = [];
    open('/embed/@waveform');
    await settle();
    expect(asked).toEqual([]);
    expect([...srcParams().keys()].sort()).toEqual(['embedded', 'pv', 'theme']);
  });
});

describe('limits', () => {
  const at = (tabs: TabsState, tool = 'waveform') =>
    hostTabOutcome(tabs, { tool, record: { source: SOURCE, show: 'live' } }, ['waveform'], '', 0);
  const full = Array.from({ length: MAX_TOOL_INSTANCES }).reduce<TabsState>(
    (tabs) => tabsReducer(tabs, { type: 'newInstance', tool: 'waveform' }),
    EMPTY_TABS
  );

  it('a tool that is not configured and one at its cap open nothing', () => {
    expect(at(EMPTY_TABS, 'trace')).toEqual({
      notice: 'Data Browser is not configured; nothing opened',
    });
    expect(at(full)).toEqual({
      notice: `At most ${MAX_TOOL_INSTANCES} Waveform tabs; nothing opened`,
    });
  });
});

describe('the record of a tab', () => {
  const record = { source: SOURCE, show: 'recorded' } as const;
  const opened = [
    { type: 'openRecord', tool: 'waveform', record },
    { type: 'recordOpened', key: '@waveform', record, ...RECORDED },
  ] as const;
  const tabs = opened.reduce(tabsReducer, EMPTY_TABS);
  const instance = (state: TabsState) => state.instances['@waveform'];

  it('stays through a new query, a saved view of it, and a close and reopen', () => {
    const edited = (
      [
        { type: 'setQuery', key: '@waveform', query: 'pv=B' },
        { type: 'setView', key: '@waveform', view: 'v' },
        { type: 'close', key: '@waveform' },
        { type: 'reopenClosed' },
      ] as const
    ).reduce(tabsReducer, tabs);
    expect(instance(edited)).toMatchObject({ query: 'pv=B', view: 'v', record, live: false });
  });

  it('goes when another view is loaded into the tab', () => {
    const loaded = tabsReducer(tabs, { type: 'load', key: '@waveform', query: 'pv=C', view: null });
    expect(instance(loaded)).toEqual({ query: 'pv=C', view: null, epoch: 2 });
  });

  it('an ordinary tab keeps no live', () => {
    const plain = tabsReducer(EMPTY_TABS, { type: 'newInstance', tool: 'waveform' });
    expect(tabsReducer(plain, { type: 'setLive', key: '@waveform', live: true })).toBe(plain);
  });
});

describe('after a reload', () => {
  it('a linkable view is an ordinary tab, and its frame had not reloaded', async () => {
    const { page, tool } = await openedAt(urlFor('live'), {
      linkable: true,
      query: 'pv=A',
      live: true,
    });
    expect(stored()).toEqual({ query: 'pv=A' });
    expect(frameOf('@waveform')).toBe(tool.iframe);
    await tool.report('pv=A&pv=B', true);
    expect(stored()).toEqual({ query: 'pv=A&pv=B' });

    page.unmount();
    asked = [];
    open('/embed/@waveform');
    await settle();
    expect(asked).toEqual([]);
    expect(srcParams().getAll('pv')).toEqual(['A', 'B']);
    expect(srcParams().has('fromrecord')).toBe(false);
    expect(bar()).toBeNull();
  });

  it('any other view is opened again from its record and its query', async () => {
    const { page } = await openedAt(urlFor('recorded'), RECORDED);
    page.unmount();
    open('/embed/@waveform');
    await settle();
    expect(asked).toEqual([SOURCE, SOURCE]);
    expect(srcParams().get('snap')).toBe('1');
    expect(srcParams().get('fromrecord')).toBe('1');
    const tool = toolIn();
    await tool.ready();
    expect(tool.requests()).toMatchObject([{ show: 'recorded', source: SOURCE }]);
  });

  it('a query the workspace cannot keep leaves the tab on its record', async () => {
    await openedAt(urlFor('live'), { linkable: true, query: `pv=${'A'.repeat(5000)}`, live: true });
    expect(stored()).toEqual({
      query: null,
      record: { source: SOURCE, show: 'live' },
      live: true,
    });
  });
});

describe('a change of the control target', () => {
  it('rebuilds a view with live curves from its record and its query', async () => {
    const store = badge(PROD);
    const { tool } = await openedAt(urlFor('live'), LIVE, { store });
    moveTo(store, STAND);
    await settle();
    expect(frameOf('@waveform')).not.toBe(tool.iframe);
    expect(srcParams().get('pv')).toBe('A');
    const next = toolIn();
    await next.ready();
    expect(next.requests()).toMatchObject([{ show: 'live', source: SOURCE }]);
  });

  it('leaves a view without live curves as it is, until one is added', async () => {
    const store = badge(PROD);
    const { tool } = await openedAt(urlFor('recorded'), RECORDED, { store });
    moveTo(store, STAND);
    await settle();
    expect(frameOf('@waveform')).toBe(tool.iframe);

    // A live curve added now is of the new target, and is logged with it.
    await tool.report('pv=B&snap=1', true);
    expect(frameOf('@waveform')).toBe(tool.iframe);
    const captured = captureToolRecord('@waveform');
    const { format, version, kind, origin, valueSource, target, capturedAt, ...part } = RECORD;
    void [format, version, kind, origin, valueSource, target, capturedAt];
    const { title, ...own } = part.tool;
    void title;
    await tool.say({
      type: 'canopy:tool-captured',
      version: 1,
      id: tool.requests('canopy:tool-capture')[0]!.id,
      part: { ...part, tool: own },
      image: new Blob(['png'], { type: 'image/png' }),
    });
    const record = JSON.parse((await captured).record) as { target: unknown };
    expect(record.target).toEqual(STAND);

    // From then on it follows the target.
    moveTo(store, PROD);
    await settle();
    expect(frameOf('@waveform')).not.toBe(tool.iframe);
  });
});

describe('the notice above the tool', () => {
  const TIME = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
  // The times of the fixture's two curves; its older references do not count.
  const at = TIME.formatRange(
    Date.parse('2026-12-20T11:20:05.100Z'),
    Date.parse('2026-12-21T17:02:29.900Z')
  );

  it('recorded: names the time and the target, also when it is the present one', async () => {
    await openedAt(urlFor('recorded'), RECORDED);
    expect(bar()).toBe(`This view shows data recorded on Production, ${at}.`);
  });

  it('recorded: names each of two targets', async () => {
    answer = () => json(reply({ targets: [PROD, STAND], sameTarget: false }));
    await openedAt(urlFor('recorded'), RECORDED);
    expect(bar()).toBe(`This view shows data recorded on Production and Test stand, ${at}.`);
  });

  it('live: says nothing on the recorded target, in any generation of its binding', async () => {
    await openedAt(urlFor('live'), LIVE, {
      store: badge({ label: 'Production', binding: 'prod@8' }),
    });
    expect(bar()).toBeNull();
  });

  it('live: names the recorded target when another is present, also on a linkable view', async () => {
    answer = () => json(reply({ sameTarget: false }));
    await openedAt(urlFor('live'), { ...LIVE, linkable: true }, { store: badge(STAND) });
    expect(bar()).toBe('This view was recorded on Production. The target now is Test stand.');
  });

  it('live: names both of two recorded targets when one differs', async () => {
    answer = () => json(reply({ targets: [PROD, STAND], sameTarget: false }));
    await openedAt(urlFor('live'), LIVE, { store: badge(STAND) });
    expect(bar()).toBe(
      'This view was recorded on Production and Test stand. The target now is Test stand.'
    );
  });

  it("live: takes the host's word while the page does not know its target", () => {
    const opening = (sameTarget: boolean): RecordOpening => ({
      shown: { source: SOURCE, show: 'live' },
      phase: 'opened',
      linkable: false,
      reply: { targets: [PROD], sameTarget, span: null, record: {} },
    });
    expect(recordNotice(opening(true), null)).toBeNull();
    expect(recordNotice(opening(false), { label: null, binding: null })).toBe(
      'This view was recorded on Production.'
    );
  });
});

describe('a record that cannot be opened', () => {
  const said = (text: string) => `The record ${SOURCE} cannot be opened. ${text}`;
  const screenReply = {
    source: SOURCE,
    target: PROD,
    screen: { category: 'a', id: 'b' },
    macros: {},
    values: {},
    truncated: false,
  };

  it.each<[string, () => Response, string, string]>([
    [
      'not_found',
      () => json({ source: SOURCE, refused: 'not_found' }),
      'not_found',
      'The record was not found.',
    ],
    [
      'tool_missing',
      () => json({ source: SOURCE, targets: [PROD], refused: 'tool_missing' }),
      'tool_missing',
      'This viewer does not have the tool, or the tool keeps no records.',
    ],
    [
      'settings_version',
      () => json({ source: SOURCE, targets: [PROD], refused: 'settings_version' }),
      'settings_version',
      'The tool cannot read the version of its settings in this record.',
    ],
    [
      'another reason',
      () => json({ source: SOURCE, refused: 'moon_phase' }),
      'open_failed',
      'The host refused: moon_phase.',
    ],
    [
      'a failed request with a sentence',
      () => json({ detail: { code: 'x', detail: 'The logbook is away' } }, 502),
      'open_failed',
      'The logbook is away.',
    ],
    [
      'a missing route',
      () => new Response('', { status: 404, statusText: 'Not Found' }),
      'not_found',
      'The host answered 404 Not Found.',
    ],
    [
      'no answer',
      () => {
        throw new TypeError('Failed to fetch');
      },
      'no_answer',
      'The host did not answer.',
    ],
    [
      'an answer for another source',
      () => json(reply({ source: '9-x' })),
      'open_failed',
      'The host gave no usable answer.',
    ],
    [
      'an answer without targets',
      () => json(reply({ targets: undefined })),
      'open_failed',
      'The host gave no usable answer.',
    ],
    [
      'the record of a screen',
      () => json(screenReply),
      'open_failed',
      'It is the record of a screen, not of a tool.',
    ],
    [
      'a record of another tool',
      () => json(reply({ record: { ...RECORD, tool: { ...RECORD.tool, id: 'trace' } } })),
      'open_failed',
      'It is a record of the tool Data Browser.',
    ],
  ])('%s', async (_, refuse, reason, text) => {
    answer = refuse;
    open(urlFor('live'));
    await settle();
    expect(bar()).toBe(said(text));
    expect(recordOpenings.get('@waveform')).toMatchObject({ phase: 'failed', reason });
    const tool = toolIn();
    await tool.ready();
    expect(tool.requests()).toEqual([]);
    expect(bar()).toBe(said(text));
    // The tab keeps its record: a reload tries again.
    expect(stored()).toEqual({ query: null, record: { source: SOURCE, show: 'live' } });
  });

  it('a viewer without the route', async () => {
    open(urlFor('live'), { config: { ...CONFIG, recordRestore: undefined } });
    await settle();
    expect(asked).toEqual([]);
    expect(bar()).toBe(said('This viewer has no access to the records.'));
  });

  it("the tool's own error", async () => {
    await openedAt(urlFor('live'), { error: 'The settings hold an unknown axis.' });
    expect(bar()).toBe(said('The settings hold an unknown axis.'));
    expect(recordOpenings.get('@waveform')).toMatchObject({ reason: 'open_failed' });
    expect(stored()?.record).toEqual({ source: SOURCE, show: 'live' });
  });

  it('a tool that never becomes ready, and one that is ready but does not answer', async () => {
    vi.useFakeTimers();
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    open(urlFor('live'));
    await pass(0);
    await pass(TOOL_REQUEST_TIMEOUT_MS);
    expect(bar()).toBe(said('The tool was not ready within 10 seconds.'));

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'canopy:trace-ready' },
          source: frameOf('@waveform').contentWindow,
          origin: window.location.origin,
        })
      );
    });
    expect(bar()).toBe(`Opening the record ${SOURCE}`);
    await pass(TOOL_REQUEST_TIMEOUT_MS);
    expect(bar()).toBe(said('The tool did not answer within 10 seconds.'));
    expect(recordOpenings.get('@waveform')).toMatchObject({ reason: 'no_answer' });
  });

  it('a closed tab leaves nothing behind', async () => {
    const { page } = await openedAt(urlFor('live'), LIVE);
    page.unmount();
    expect(recordOpenings.get('@waveform')).toBeNull();
  });
});
