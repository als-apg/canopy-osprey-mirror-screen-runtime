// An agent's commands on tool records, through the whole page: the stub hub
// (e2e/workspaceHub.mjs) delivers a batch, the page opens the tab, the test
// plays the host's record route and the tool in the tab's frame, and one result
// goes back with the state after it. Also what the window refuses before it
// asks anyone for a record, the state of a tab with one, and which tool tabs
// the page lets the agent read.

import { createElement } from 'react';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import recordText from '../../../../packages/runtime/src/record/fixtures/waveform-from-record.json?raw';
import type { ViewerConfig } from '../config.js';
import { recordOpenings } from '../record/openRecord.js';
import type { FrameOpening } from '../record/openRecord.js';
import { EmbedThemeContext } from '../pages/EmbedPage.js';
import { GUARD_MS, windowGuard } from '../writeGate/guard.js';
import { ZoomProvider } from '../ZoomContext.js';
import { EMPTY_TABS, tabsReducer } from './tabs.js';
import type { TabsAction, TabsState } from './tabs.js';
import type { ToolFrames, ToolOpened } from './toolFrames.js';
import { MAX_TOOL_INSTANCES } from './tools.js';
import { applyBatch } from './workspaceApply.js';
import type { ApplyPort } from './workspaceApply.js';
import { MAX_OPEN_TABS, precheckCommand } from './workspacePrecheck.js';
import type { PrecheckContext } from './workspacePrecheck.js';
import { WorkspacePage } from './WorkspacePage.js';
import { buildState } from './workspaceState.js';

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

const STUB_HUB = pathToFileURL(
  createRequire(import.meta.url).resolve('../../e2e/workspaceHub.mjs')
).href;

interface Instance {
  query: string;
  record?: object;
}
interface Hub {
  getWorkspace(): {
    seq: number;
    results: Record<string, unknown>[];
    state: { active: string | null; tabs: { key: string }[]; instances: Record<string, Instance> };
  };
  setWorkspace(args: { commands: object[] }): { batch: { status: string } };
  startRead(): { outcome: { reason?: string } | null };
  disconnect(stream: unknown): void;
  close(): void;
}
interface StubModule {
  WorkspaceHub: new (options: { epoch: string; now: () => number }) => Hub;
  routeWorkspace(hub: Hub, request: object): { status: number; body?: unknown; stream?: unknown };
  ADVERTISEMENT: { path: string; protocol: 1 };
}

const SOURCE = '1-entry-7';
const RECORD = JSON.parse(recordText) as object;
const TOOL = { path: 'waveform/', query: 'pv=DEFAULT', records: { settingsVersions: [1] } };

let stub: StubModule;
let hub: Hub;
/** The time (ms) a batch has left when it arrives; undefined for the hub's own value. */
let left: number | undefined;
/** The host's answer for a record. */
let answer: () => Response | Promise<Response>;
let asked: string[];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const opens = () => json({ source: SOURCE, targets: [], sameTarget: true, record: RECORD });

function hubPath(url: string): string | null {
  const { pathname, search } = new URL(url, document.baseURI);
  const prefix = new URL(`${stub.ADVERTISEMENT.path}/`, document.baseURI).pathname;
  return pathname.startsWith(prefix) ? pathname.slice(prefix.length) + search : null;
}

const headers = { 'sec-fetch-site': 'same-origin' };

class HubStream {
  onerror: ((event: Event) => void) | null = null;
  private stream: unknown = null;
  private closed = false;
  private readonly listeners = new Map<string, (event: MessageEvent) => void>();
  constructor(url: string) {
    queueMicrotask(() => {
      if (this.closed) return;
      const send = ({ event, data }: { event: string; data?: unknown }) => {
        if (this.closed) return;
        const short = event === 'batch' && left !== undefined ? { deadline: left } : {};
        const sent = { ...(data ?? {}), ...short };
        this.listeners.get(event)?.({ data: JSON.stringify(sent) } as MessageEvent);
      };
      const sink = { send, end: () => this.onerror?.(new Event('error')) };
      const request = { method: 'GET', path: hubPath(url), headers, sink };
      this.stream = stub.routeWorkspace(hub, request).stream;
    });
  }
  addEventListener(type: string, listener: (event: MessageEvent) => void): void {
    this.listeners.set(type, listener);
  }
  close(): void {
    this.closed = true;
    if (this.stream) hub.disconnect(this.stream);
  }
}

beforeAll(async () => {
  stub = (await import(/* @vite-ignore */ STUB_HUB)) as StubModule;
});

beforeEach(() => {
  left = undefined;
  asked = [];
  answer = opens;
  hub = new stub.WorkspaceHub({ epoch: 'e1', now: () => Date.now() });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('EventSource', HubStream);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      const record = /\/record-restore\/(.*)$/.exec(url);
      if (record) {
        asked.push(decodeURIComponent(record[1]!));
        return answer();
      }
      const path = hubPath(url);
      if (path === null) return json({ screens: [] });
      const { method = 'GET', body } = init ?? {};
      const result = stub.routeWorkspace(hub, { method, path, headers, body });
      const text = result.body === undefined ? null : JSON.stringify(result.body);
      return new Response(text, { status: result.status });
    })
  );
});

afterEach(() => {
  cleanup();
  hub.close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  globalThis.localStorage.clear();
});

async function openWorkspace(over: object = {}) {
  const config = {
    workspace: stub.ADVERTISEMENT,
    waveform: TOOL,
    recordRestore: { path: 'record-restore' },
    ...over,
  } as Partial<ViewerConfig> as ViewerConfig;
  const theme = { mode: 'dark', id: 'dark', anchorRef: { current: null } } as const;
  const page = createElement(WorkspacePage, { screensBaseUrl: 'https://host/screens', config });
  render(
    createElement(
      MemoryRouter,
      { initialEntries: ['/embed/'] },
      createElement(
        ZoomProvider,
        null,
        createElement(EmbedThemeContext.Provider, { value: theme }, page)
      )
    )
  );
  await waitFor(() => expect(hub.getWorkspace().seq).toBeGreaterThan(0));
}

const openTool = (show = 'live') => ({
  cmd: 'open_tool',
  args: { tool: 'waveform', record: SOURCE, show },
});
const setQuery = (query: string) => ({ cmd: 'set_query', args: { key: '@waveform', query } });

/** Sends `commands`; the function given back waits for their results. */
function send(...commands: object[]) {
  const before = hub.getWorkspace().results.length;
  expect(hub.setWorkspace({ commands }).batch.status).toBe('pending');
  return async () => {
    await waitFor(() => expect(hub.getWorkspace().results).toHaveLength(before + commands.length), {
      timeout: 4_000,
    });
    // As the window posted them, without what the hub adds.
    const HUBS = ['id', 'at', 'batch', 'cmd', 'window'];
    const results = hub.getWorkspace().results.slice(before);
    return results.map((result) =>
      Object.fromEntries(Object.entries(result).filter(([name]) => !HUBS.includes(name)))
    );
  };
}

function frameOf(key = '@waveform'): HTMLIFrameElement {
  const el = document.querySelector(`iframe[data-tab-key="${key}"]`);
  if (!(el instanceof HTMLIFrameElement)) throw new Error(`no frame for ${key}`);
  return el;
}

/** The tool in a new frame of `key`, ready and given the record. */
async function toolIn(key = '@waveform', earlier?: HTMLIFrameElement) {
  const iframe = await waitFor(() => {
    const found = frameOf(key);
    expect(found).not.toBe(earlier);
    return found;
  });
  const source = iframe.contentWindow!;
  const posted = vi.spyOn(source, 'postMessage');
  const say = (data: object) =>
    act(async () => {
      const { origin } = window.location;
      window.dispatchEvent(new MessageEvent('message', { data, source, origin }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  const request = () =>
    posted.mock.calls
      .map(([message]) => message as { type: string; id: number })
      .filter(({ type }) => type === 'canopy:tool-open')
      .at(-1);
  await say({ type: 'canopy:trace-ready' });
  return {
    iframe,
    request,
    async opened(fields: object) {
      await waitFor(() => expect(request()).toBeDefined());
      await say({ type: 'canopy:tool-opened', version: 1, id: request()!.id, ...fields });
    },
  };
}

const instances = () => hub.getWorkspace().state.instances;
const bar = () => document.querySelector('[data-testid="canopy-record-bar"]')?.textContent;
const REPLY = { linkable: false, query: 'pv=A&delta=1&dhide=', live: true };

describe('open_tool with a record', () => {
  it.each(['live', 'recorded'])('is applied once the tool has opened it: %s', async (show) => {
    await openWorkspace();
    const results = send(openTool(show));
    const tool = await toolIn();
    await waitFor(() => expect(tool.request()).toBeDefined());
    expect(tool.request()).toMatchObject({ show, source: SOURCE, record: RECORD });
    expect(asked).toEqual([SOURCE]);
    // The query of the address: the page's own keys, and not the tool's default.
    expect(new URL(tool.iframe.src).searchParams.get('fromrecord')).toBe('1');
    expect(new URL(tool.iframe.src).searchParams.has('pv')).toBe(false);
    expect(hub.getWorkspace().results).toEqual([]);

    await tool.opened(REPLY);
    expect(await results()).toEqual([{ status: 'applied', changed: true, key: '@waveform' }]);
    expect(instances()).toEqual({
      '@waveform': {
        tool: 'waveform',
        n: 1,
        query: REPLY.query,
        view: null,
        record: { source: SOURCE, show },
      },
    });
  });

  it('keeps no record when the query alone shows the view', async () => {
    await openWorkspace();
    const results = send(openTool());
    await (await toolIn()).opened({ ...REPLY, linkable: true });
    expect(await results()).toMatchObject([{ status: 'applied' }]);
    expect(instances()['@waveform']).toEqual({
      tool: 'waveform',
      n: 1,
      query: REPLY.query,
      view: null,
    });
  });

  it("the tool's report is no change of the operator's: the next command runs", async () => {
    await openWorkspace();
    const results = send(openTool(), {
      cmd: 'open_tool',
      args: { tool: 'waveform', query: 'pv=B' },
    });
    await (await toolIn()).opened(REPLY);
    expect(await results()).toMatchObject([
      { status: 'applied', key: '@waveform' },
      { status: 'applied', key: '@waveform/2' },
    ]);
  });

  it('does not hold the input guard until the tool answers', async () => {
    await openWorkspace();
    const results = send(openTool());
    const tool = await toolIn();
    await waitFor(() => expect(windowGuard.isArmed()).toBe(false), { timeout: GUARD_MS * 3 });
    expect(hub.getWorkspace().results).toEqual([]);
    await tool.opened(REPLY);
    expect(await results()).toMatchObject([{ status: 'applied' }]);
  });

  const refused = (reason: string) => () => json({ source: SOURCE, refused: reason });
  it.each([
    ['an unknown source', refused('not_found'), { reason: 'not_found' }],
    ['a tool that keeps no records', refused('tool_missing'), { reason: 'tool_missing' }],
    ['an unsupported version', refused('settings_version'), { reason: 'settings_version' }],
    [
      'any other refusal',
      () => json({ detail: 'The records are away.' }, 502),
      { reason: 'open_failed', message: 'The records are away.' },
    ],
  ])('is rejected for %s, and later commands are skipped', async (_, says, why) => {
    answer = says;
    await openWorkspace();
    const [rejected, skipped] = await send(openTool(), setQuery('pv=A'))();
    expect(rejected).toEqual({ status: 'rejected', ...why });
    expect(skipped).toMatchObject({ status: 'skipped' });
    // The tab stays, as after the host's own button, and says why.
    expect(bar()).toContain(`The record ${SOURCE} cannot be opened.`);
    expect(instances()['@waveform']).toMatchObject({
      query: '',
      record: { source: SOURCE, show: 'live' },
    });
  });

  it('is rejected not_found in a viewer without the record route', async () => {
    await openWorkspace({ recordRestore: undefined });
    expect(await send(openTool())()).toEqual([{ status: 'rejected', reason: 'not_found' }]);
    expect(asked).toEqual([]);
  });

  it("is rejected open_failed with the tool's sentence", async () => {
    await openWorkspace();
    const results = send(openTool());
    await (await toolIn()).opened({ error: 'The settings hold an unknown axis.' });
    expect(await results()).toEqual([
      { status: 'rejected', reason: 'open_failed', message: 'The settings hold an unknown axis.' },
    ]);
  });

  it.each([
    ['the host', () => new Promise<Response>(() => {})],
    ['the tool', opens],
  ])('is rejected no_answer before the deadline when %s is silent', async (_, says) => {
    left = 1_500;
    answer = says;
    await openWorkspace();
    const results = send(openTool());
    await toolIn();
    expect(await results()).toEqual([{ status: 'rejected', reason: 'no_answer' }]);
  });

  it('asks again for a record that did not open, in the same tab', async () => {
    answer = refused('not_found');
    await openWorkspace();
    expect(await send(openTool())()).toMatchObject([{ status: 'rejected' }]);
    const failed = frameOf();

    // Still not there: the answer is of this try.
    const again = send(openTool());
    expect(await again()).toEqual([{ status: 'rejected', reason: 'not_found' }]);
    expect(asked).toHaveLength(2);

    answer = opens;
    const second = frameOf();
    expect(second).not.toBe(failed);
    const results = send(openTool());
    await (await toolIn('@waveform', second)).opened(REPLY);
    expect(await results()).toEqual([{ status: 'applied', changed: true, key: '@waveform' }]);
    expect(Object.keys(instances())).toEqual(['@waveform']);
    expect(instances()['@waveform']?.query).toBe(REPLY.query);
  });

  it('only shows the tab that has the record open', async () => {
    await openWorkspace();
    const first = send(openTool(), { cmd: 'open_tool', args: { tool: 'waveform', query: 'pv=B' } });
    const tool = await toolIn();
    await tool.opened(REPLY);
    await first();
    expect(hub.getWorkspace().state.active).toBe('@waveform/2');

    expect(await send(openTool())()).toEqual([
      { status: 'applied', changed: true, key: '@waveform' },
    ]);
    expect(hub.getWorkspace().state.active).toBe('@waveform');
    expect(await send(openTool())()).toEqual([
      { status: 'applied', changed: false, key: '@waveform' },
    ]);
    // Never loaded again, and never asked for again.
    expect(frameOf()).toBe(tool.iframe);
    expect(asked).toHaveLength(1);
  });

  it('shown the other way it is another tab', async () => {
    await openWorkspace();
    const first = send(openTool('live'));
    await (await toolIn()).opened(REPLY);
    await first();
    const second = send(openTool('recorded'));
    await (await toolIn('@waveform/2')).opened({ ...REPLY, query: 'delta=1', live: false });
    expect(await second()).toMatchObject([{ status: 'applied', key: '@waveform/2' }]);
    expect(Object.values(instances()).map(({ query }) => query)).toEqual([REPLY.query, 'delta=1']);
  });
});

describe('set_query on a tab with a record', () => {
  const NEXT = 'pv=A&pv=NEW&delta=0&dhide=';

  async function openedTab() {
    await openWorkspace();
    const results = send(openTool('recorded'));
    const tool = await toolIn();
    await tool.opened(REPLY);
    await results();
    return tool;
  }

  it('gives the tool the whole query and the record again', async () => {
    const before = await openedTab();
    const results = send(setQuery(NEXT));
    const tool = await toolIn('@waveform', before.iframe);
    const params = new URL(tool.iframe.src).searchParams;
    expect(params.getAll('pv')).toEqual(['A', 'NEW']);
    expect(params.get('delta')).toBe('0');
    expect(params.get('fromrecord')).toBe('1');
    await waitFor(() => expect(tool.request()).toBeDefined());
    expect(tool.request()).toMatchObject({ show: 'recorded', source: SOURCE, record: RECORD });

    await tool.opened({ ...REPLY, query: `${NEXT}&grid=1` });
    expect(await results()).toEqual([
      { status: 'applied', changed: true, previous_query: REPLY.query },
    ]);
    // The tool wrote its query out in full.
    expect(instances()['@waveform']).toMatchObject({
      query: `${NEXT}&grid=1`,
      record: { source: SOURCE, show: 'recorded' },
    });
  });

  it('changes nothing with the query it has', async () => {
    const { iframe } = await openedTab();
    expect(await send(setQuery(REPLY.query))()).toEqual([
      { status: 'applied', changed: false, previous_query: REPLY.query },
    ]);
    expect(frameOf()).toBe(iframe);
  });

  it('is rejected when the tool cannot open the record with it', async () => {
    const { iframe } = await openedTab();
    const results = send(setQuery(NEXT));
    await (await toolIn('@waveform', iframe)).opened({ error: 'No such axis.' });
    expect(await results()).toEqual([
      { status: 'rejected', reason: 'open_failed', message: 'No such axis.' },
    ]);
    expect(instances()['@waveform']).toMatchObject({
      query: NEXT,
      record: { source: SOURCE, show: 'recorded' },
    });

    // The same command again is another try, and no change that is already made.
    const failed = frameOf();
    const again = send(setQuery(NEXT));
    await (await toolIn('@waveform', failed)).opened({ ...REPLY, query: NEXT });
    expect(await again()).toEqual([{ status: 'applied', changed: true, previous_query: NEXT }]);
  });
});

describe("the agent's read of a tool tab", () => {
  async function readTab(tool: object) {
    await openWorkspace({ waveform: tool });
    await send({ cmd: 'open_tool', args: { tool: 'waveform' } })();
    const posted = vi.spyOn(frameOf().contentWindow!, 'postMessage');
    const captures = () =>
      posted.mock.calls
        .map(([message]) => message as { type: string; id: number })
        .filter(({ type }) => type === 'canopy:tool-capture');
    return { read: hub.startRead(), captures, source: frameOf().contentWindow! };
  }

  it('asks a tool whose config entry has records', async () => {
    const { read, captures, source } = await readTab(TOOL);
    await waitFor(() => expect(captures()).toHaveLength(1));
    expect(read.outcome).toBeNull();
    const { id } = captures()[0]!;
    const data = { type: 'canopy:tool-captured', version: 1, id, error: 'No data.' };
    const { origin } = window.location;
    window.dispatchEvent(new MessageEvent('message', { data, source, origin }));
    // The tool's own answer.
    await waitFor(() => expect(read.outcome).toEqual({ reason: 'capture_failed' }));
  });

  it('refuses a tool whose config entry has none', async () => {
    const { read, captures } = await readTab({ ...TOOL, records: undefined });
    await waitFor(() => expect(read.outcome).toEqual({ reason: 'not_a_screen' }));
    expect(captures()).toEqual([]);
  });
});

describe('a page that renders late', () => {
  it('waits for the new frame, past the failure of the old one, and for the report to commit', async () => {
    const shown = { source: SOURCE, show: 'live' } as const;
    let opened: ToolOpened | null = null;
    let tabs = tabsReducer(EMPTY_TABS, { type: 'openRecord', tool: 'waveform', record: shown });
    let queued: TabsAction[] = [];
    const mount = () => {
      const frame = recordOpenings.start('@waveform', {
        shown,
        tool: 'waveform',
        path: 'record-restore',
        frames: {
          open: async () => {
            if (opened === null) throw new Error('Not yet.');
            return opened;
          },
        } as unknown as ToolFrames,
        onOpened: (answered) =>
          queued.push({ type: 'recordOpened', key: '@waveform', record: shown, ...answered }),
      });
      frame.ready();
      return frame;
    };
    const old = mount();
    await waitFor(() => expect(recordOpenings.get('@waveform')?.phase).toBe('failed'));

    opened = REPLY;
    let fresh: FrameOpening | null = null;
    const posted: (string | null | undefined)[] = [];
    const port = {
      tabs: () => tabs,
      dispatch: (action: TabsAction) => {
        queued.push(action);
        setTimeout(() => {
          old.close();
          fresh = mount();
        }, 30);
      },
      settled: async () => {
        for (const action of queued) tabs = tabsReducer(tabs, action);
        queued = [];
      },
      precheckInputs: () => ({ screens: [], tools: ['waveform'], collections: [] }),
      seq: () => 1,
      operatorChanges: () => 0,
      setApplying: () => {},
      mounted: () => [],
      isBusy: () => false,
      arm: () => windowGuard.arm(),
      highlight: () => {},
      post: async () => posted.push(tabs.instances['@waveform']?.query),
    } as unknown as ApplyPort;
    const batch = { batch: 'b-1', window: 'w-1', commands: [{ id: 'c-1', ...openTool() }] };
    expect(await applyBatch(batch, port)).toEqual([
      { id: 'c-1', status: 'applied', changed: true, key: '@waveform' },
    ]);
    expect(posted).toEqual([REPLY.query]);
    fresh!.close();
  });
});

describe('the precheck of open_tool with a record', () => {
  const record = { source: SOURCE, show: 'live' } as const;
  const WANTED = { tool: 'waveform', record: SOURCE, show: 'live' };
  const verdict = (args: object, tabs: TabsState = EMPTY_TABS, over = {}) => {
    const ctx: PrecheckContext = {
      tabs,
      screens: [],
      tools: ['waveform'],
      collections: [],
      nowMs: 0,
      ...over,
    };
    return precheckCommand({ id: 'c-1', cmd: 'open_tool', args: { ...args } }, ctx);
  };

  it.each([
    ['with a query', { ...WANTED, query: 'pv=A' }],
    ['without show', { tool: 'waveform', record: SOURCE }],
    ['show alone', { tool: 'waveform', show: 'live' }],
    ['an unknown show', { ...WANTED, show: 'both' }],
    ['no text as record', { ...WANTED, record: 7 }],
    ['an empty record', { ...WANTED, record: '' }],
  ])('refuses %s', (_, args) => {
    expect(verdict(args)).toBe('invalid_args');
  });

  it('says tool_missing for a tool this viewer does not have', () => {
    expect(verdict(WANTED)).toBeNull();
    expect(verdict(WANTED, EMPTY_TABS, { tools: [] })).toBe('tool_missing');
    // Without a record it is the target that is unknown.
    expect(verdict({ tool: 'waveform' }, EMPTY_TABS, { tools: [] })).toBe('unknown_target');
  });

  it('keeps the limits, except for a tab that has the record', () => {
    let tabs = tabsReducer(EMPTY_TABS, { type: 'openRecord', tool: 'waveform', record });
    for (let n = 1; n < MAX_TOOL_INSTANCES; n += 1) {
      tabs = tabsReducer(tabs, { type: 'newInstance', tool: 'waveform' });
    }
    expect(verdict(WANTED, tabs)).toBeNull();
    expect(verdict({ ...WANTED, show: 'recorded' }, tabs)).toBe('instance_cap');

    tabs = EMPTY_TABS;
    for (let n = 0; n < MAX_OPEN_TABS; n += 1) {
      tabs = tabsReducer(tabs, { type: 'open', key: `library/s${n}`, mode: 'append' });
    }
    expect(verdict(WANTED, tabs)).toBe('tab_limit');
  });
});

describe('reopenRecord', () => {
  const record = { source: SOURCE, show: 'live' } as const;

  it('remounts the tab on the same query and record, and leaves other tabs alone', () => {
    let tabs = tabsReducer(EMPTY_TABS, { type: 'openRecord', tool: 'waveform', record });
    tabs = tabsReducer(tabs, { type: 'reopenRecord', key: '@waveform' });
    expect(tabs.instances['@waveform']).toEqual({ query: null, record, epoch: 2 });

    const report = { query: 'pv=A', live: true, linkable: false };
    tabs = tabsReducer(tabs, { type: 'recordOpened', key: '@waveform', record, ...report });
    tabs = tabsReducer(tabs, { type: 'reopenRecord', key: '@waveform' });
    expect(tabs.instances['@waveform']).toEqual({ query: 'pv=A', record, epoch: 3 });

    tabs = tabsReducer(tabs, { type: 'newInstance', tool: 'waveform', query: 'pv=B' });
    expect(tabsReducer(tabs, { type: 'reopenRecord', key: '@waveform/2' })).toBe(tabs);
  });
});

describe('the state document', () => {
  it('names the record of an instance, and never shows the default query beside it', () => {
    const record = { source: SOURCE, show: 'recorded' } as const;
    const tabs = tabsReducer(EMPTY_TABS, { type: 'openRecord', tool: 'waveform', record });
    const state = buildState({
      tabs,
      zoomOf: () => ({ mode: 'width', scale: 1 }),
      defaultQueryOf: () => 'pv=DEFAULT',
    });
    expect(state.instances).toEqual({
      '@waveform': { tool: 'waveform', n: 1, query: '', view: null, record },
    });
  });
});
