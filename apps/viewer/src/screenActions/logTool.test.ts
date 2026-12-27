// The log actions of a tool tab, on the whole workspace page: offered by the
// two config keys and by the open draft the route names, in the strip row, in
// each tile's bar and in the host's bar; what a press sends and for which tab;
// one capture at a time; and a failure shown. A stub answers for the tool's
// page with the waveform example record.

import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Layout } from '@slaclab/canopy-dock-engine';
import type { ToolRecord } from '@slaclab/canopy-screen-runtime';
import '../test/memoryStorage.js';
import type { ViewerConfig } from '../config.js';
import { EmbedThemeContext } from '../pages/EmbedPage.js';
import { ZoomProvider } from '../ZoomContext.js';
import { DOCK_VERSION, removeDock, writeDock } from '../workspace/dock/storage.js';
import {
  ACTION_TYPE,
  CONTRIBUTION_TYPE,
  MAX_ENTRIES,
  resetHostBridgeForTests,
} from '../workspace/host/hostBridge.js';
import type { HeaderItem } from '../workspace/host/hostBridge.js';
import { resetHostEmbeddedForTests } from '../workspace/host/hostEmbed.js';
import { tabsStorageKey } from '../workspace/tabs.js';
import { LOG_MENU_LABEL } from '../workspace/tileHeaders.js';
import { TOOL_ACTIONS } from '../workspace/toolActionsStore.js';
import { TOOL_CAPTURE, TOOL_CAPTURED } from '../workspace/toolFrames.js';
import { WorkspacePage } from '../workspace/WorkspacePage.js';
import {
  ADD_VIEW_ID,
  ADD_VIEW_LABEL as ADD,
  LOG_VIEW_ID,
  LOG_VIEW_LABEL as LOG,
} from './logTool.js';
import { resetOpenDraftForTests } from './logTransport.js';

vi.mock('../pages/ScreenPage.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../pages/ScreenPage.js')>()),
  ScreenPage: () => null,
}));

const FIRST = '@waveform';
const SECOND = '@waveform/2';
const KNOB = 'dev/knob';
const POST = { type: 'host:open', url: '/log/drafts/7' };
const ORIGIN = window.location.origin;
const RECORDS = { settingsVersions: [1] };
const CONFIG = {
  waveform: { path: 'waveform/', query: 'pv=A', records: RECORDS },
  screenLog: { path: 'screen-log' },
  views: { path: 'views' },
} as unknown as ViewerConfig;

const require = createRequire(import.meta.url);
const EXAMPLE = JSON.parse(
  readFileSync(
    require.resolve('../../../../packages/runtime/src/record/fixtures/waveform.json'),
    'utf8'
  )
) as ToolRecord;

/** The tool's fields of the example, with `line` as its summary. */
function partOf(line: string): object {
  const { tool, mode, channels, curves, columns, statistics, fits, stripCharts, truncated } =
    EXAMPLE;
  const { id, settingsVersion, settings } = tool;
  return {
    tool: { id, settingsVersion, settings },
    mode,
    summary: [line],
    channels,
    curves,
    columns,
    statistics,
    fits,
    stripCharts,
    truncated,
  };
}

const json = (body: unknown, init: ResponseInit = { status: 200 }) =>
  new Response(JSON.stringify(body), init);

/** The log route: the draft it names, its answer to a POST, and what it got. */
let draft: string | null;
let answer: () => Response;
let lookups: number;
let posts: FormData[];
let parentPost: ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetOpenDraftForTests();
  resetHostEmbeddedForTests();
  resetHostBridgeForTests();
  removeDock('/');
  sessionStorage.clear();
  localStorage.clear();
  draft = null;
  answer = () => json({ post: POST });
  lookups = 0;
  posts = [];
  parentPost = vi.fn();
  if (typeof PointerEvent === 'undefined') {
    vi.stubGlobal('PointerEvent', class extends MouseEvent {});
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === new URL('screen-log', document.baseURI).href) {
        if (init?.method === 'POST') {
          posts.push(init.body as FormData);
          return answer();
        }
        lookups += 1;
        return json({ draft });
      }
      if (url.includes('views')) return json({ views: [] });
      const path = 'screens/knob.screen.json';
      return json({ screens: [{ id: 'knob', kind: 'ir', title: 'Knob', category: 'dev', path }] });
    })
  );
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
  resetHostEmbeddedForTests();
  resetHostBridgeForTests();
});

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** The workspace on the stored tabs, `active` focused; one tile without `layout`. */
async function open(
  keys: string[],
  active: string,
  { config = CONFIG, layout }: { config?: Partial<ViewerConfig>; layout?: Layout } = {}
): Promise<void> {
  sessionStorage.setItem(tabsStorageKey('/'), JSON.stringify({ keys, active }));
  if (layout) writeDock('/', { version: DOCK_VERSION, layout, panels: {} });
  const page = createElement(WorkspacePage, {
    screensBaseUrl: 'http://host/screens',
    config: config as ViewerConfig,
  });
  const theme = { mode: 'dark' as const, id: 'dark', anchorRef: { current: null } };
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
  const tools = keys.filter((key) => key.startsWith('@'));
  await waitFor(() => expect(document.querySelectorAll('iframe')).toHaveLength(tools.length));
  await settle();
}

const tile = (id: string, key: string): Layout => ({ tile: id, tabs: [key], showing: key });
const SIDE_BY_SIDE: Layout = { split: 'row', items: [tile('a', FIRST), tile('b', SECOND)] };

/** The page is framed by a host that draws the header. */
function inHost(): void {
  vi.spyOn(window, 'parent', 'get').mockReturnValue({
    postMessage: parentPost,
  } as unknown as Window);
  window.history.replaceState(null, '', '/?embedded=true');
}

/** The items of the host's bar. */
function hostItems(): HeaderItem[] {
  const sent = parentPost.mock.calls
    .map(([data]) => data as { type?: string; items: HeaderItem[] })
    .filter((data) => data.type === CONTRIBUTION_TYPE);
  return sent[sent.length - 1]?.items ?? [];
}
const hostButtons = () =>
  hostItems().flatMap((item) =>
    item.kind === 'button' ? [item.disabled ? `${item.label} (disabled)` : item.label] : []
  );

function message(source: Window, data: unknown): void {
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data, origin: ORIGIN, source }));
  });
}
const pressInHost = (id: string) => message(window.parent, { type: ACTION_TYPE, id });

const frameOf = (key: string) =>
  document.querySelector<HTMLIFrameElement>(
    `.canopy-dock-overlay__item[data-tab-key="${key}"] iframe`
  )!.contentWindow!;

/** Answers for the tool in tab `key`; the returned function ends a capture. */
function tool(key: string): { requests: unknown[]; reply: (fields: object) => void } {
  const frame = frameOf(key);
  const requests: { id: number }[] = [];
  vi.spyOn(frame, 'postMessage').mockImplementation(((data: { type?: string; id: number }) => {
    if (data.type === TOOL_CAPTURE) requests.push(data);
  }) as typeof frame.postMessage);
  return {
    requests,
    reply: (fields) =>
      message(frame, { type: TOOL_CAPTURED, version: 1, id: requests.at(-1)!.id, ...fields }),
  };
}
const captured = (line: string) => ({
  part: partOf(line),
  image: new Blob(['png'], { type: 'image/png' }),
});

/** The Log button of the bar whose tile shows `key`; the strip row's without a key. */
function logButton(key?: string): HTMLElement | null {
  const bar = key && document.querySelector<HTMLElement>(`[data-panel-key="${key}"]`);
  const row = key
    ? bar &&
      screen.getAllByTestId('tile-actions').find((el) => el.dataset.tile === bar.dataset.tile)
    : document.querySelector<HTMLElement>('.workspace__strip');
  if (!row) throw new Error(`no bar for ${key ?? 'the strip'}`);
  return within(row).queryByRole('button', { name: LOG_MENU_LABEL });
}

/** Opens a bar's log menu; its entries, a disabled one marked. */
async function openMenu(key?: string): Promise<void> {
  await act(async () => {
    fireEvent.click(logButton(key)!);
  });
  await settle();
}
const menuEntries = () =>
  within(screen.getByRole('menu', { name: LOG_MENU_LABEL }))
    .getAllByRole('menuitem')
    .map((el) =>
      el.getAttribute('aria-disabled') === 'true' ? `${el.textContent} (disabled)` : el.textContent
    );
async function choose(label: string): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: label }));
  });
}

/** jsdom's Blob has no text(). */
function text(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}
const recordOf = async (form: FormData) =>
  JSON.parse(await text(form.get('record') as File)) as ToolRecord;

const focusedKey = () =>
  document.querySelector<HTMLElement>('.canopy-dock-overlay__item[data-focused="true"]')?.dataset
    .tabKey;

describe('the strip row', () => {
  it('offers Log this view, and Add to open draft once the route names a draft', async () => {
    await open([FIRST], FIRST);
    expect(lookups).toBe(0);
    await openMenu();
    expect(lookups).toBe(1);
    expect(menuEntries()).toEqual([LOG]);
    fireEvent.click(logButton()!); // closes it
    expect(screen.queryByRole('menu', { name: LOG_MENU_LABEL })).toBeNull();

    draft = 'd1';
    await openMenu();
    expect(menuEntries()).toEqual([LOG, ADD]);
    fireEvent.click(logButton()!);

    draft = null;
    await openMenu();
    expect(menuEntries()).toEqual([LOG]);
  });

  it('renders the menu outside the row, before Save view', async () => {
    await open([FIRST], FIRST);
    await openMenu();
    const row = document.querySelector('.workspace__strip')!;
    expect(row.contains(screen.getByRole('menu', { name: LOG_MENU_LABEL }))).toBe(false);
    const names = within(row as HTMLElement)
      .getAllByRole('button')
      .map((el) => el.textContent);
    expect(names.indexOf('Save view')).toBe(names.indexOf(LOG_MENU_LABEL) + 1);
  });

  it('is there without saved views', async () => {
    await open([FIRST], FIRST, { config: { ...CONFIG, views: undefined } });
    expect(screen.queryByRole('button', { name: 'Save view' })).toBeNull();
    expect(logButton()).not.toBeNull();
  });

  it.each([
    ['a log route', { ...CONFIG, screenLog: undefined }],
    [
      'records in the config of the tool',
      { ...CONFIG, waveform: { path: 'waveform/', query: '' } },
    ],
  ])('offers nothing without %s', async (_name, config) => {
    draft = 'd1';
    await open([FIRST], FIRST, { config: config as Partial<ViewerConfig> });
    expect(screen.getByRole('button', { name: 'Save view' })).toBeTruthy();
    expect(logButton()).toBeNull();
    expect(lookups).toBe(0);
  });
});

describe('what is sent', () => {
  it('Log this view posts the record and the picture of the tab, without a draft', async () => {
    draft = 'd1';
    await open([FIRST], FIRST);
    const waveform = tool(FIRST);
    await openMenu();
    await choose(LOG);
    expect(posts).toHaveLength(0);
    waveform.reply(captured('of the first'));
    await screen.findByText('Draft created');
    expect([...posts[0]!.keys()]).toEqual(['record', 'image']);
    const image = posts[0]!.get('image') as File;
    expect(image.name).toBe('waveform.png');
    expect(await text(image)).toBe('png');
    const record = await recordOf(posts[0]!);
    expect(record).toMatchObject({ kind: 'tool', origin: 'window', summary: ['of the first'] });
    expect(record.tool.id).toBe('waveform');
  });

  it('Add to open draft names the draft', async () => {
    draft = 'd1';
    await open([FIRST], FIRST);
    const waveform = tool(FIRST);
    await openMenu();
    await choose(ADD);
    waveform.reply(captured('added'));
    await screen.findByText('Added to draft');
    expect([...posts[0]!.keys()]).toEqual(['record', 'image', 'draft']);
    expect(posts[0]!.get('draft')).toBe('d1');
  });

  it('is disabled while a capture runs, and offered again after it', async () => {
    draft = 'd1';
    await open([FIRST], FIRST);
    const waveform = tool(FIRST);
    await openMenu();
    await choose(LOG);
    await openMenu();
    expect(menuEntries()).toEqual([`${LOG} (disabled)`, `${ADD} (disabled)`]);
    await choose(LOG);
    await choose(ADD);
    expect(waveform.requests).toHaveLength(1);
    waveform.reply(captured('once'));
    await waitFor(() => expect(menuEntries()).toEqual([LOG, ADD]));
    expect(posts).toHaveLength(1);
  });

  it('shows why the tool refused, and posts nothing', async () => {
    await open([FIRST], FIRST);
    const waveform = tool(FIRST);
    await openMenu();
    await choose(LOG);
    waveform.reply({ error: 'The plot is empty.' });
    await screen.findByText(`${LOG} failed: The plot is empty.`);
    expect(posts).toHaveLength(0);
    await openMenu();
    expect(menuEntries()).toEqual([LOG]);
  });

  it('shows why the log refused, and drops a draft that is gone', async () => {
    draft = 'd1';
    answer = () => json({ detail: 'The draft was sent' }, { status: 409 });
    await open([FIRST], FIRST);
    const waveform = tool(FIRST);
    await openMenu();
    draft = null;
    await choose(ADD);
    waveform.reply(captured('late'));
    await screen.findByText(`${ADD} failed: The draft was sent`);
    await openMenu();
    expect(menuEntries()).toEqual([LOG]);
  });
});

describe('the bar of each tile', () => {
  it('acts on the tab it was pressed in, also after the focus moved', async () => {
    await open([FIRST, SECOND], SECOND, { layout: SIDE_BY_SIDE });
    await waitFor(() => expect(focusedKey()).toBe(SECOND));
    const [first, second] = [tool(FIRST), tool(SECOND)];
    expect(logButton(SECOND)).not.toBeNull();
    await openMenu(FIRST);
    expect(focusedKey()).toBe(SECOND); // A bare click event moves no focus.
    await choose(LOG);
    expect(first.requests).toHaveLength(1);
    expect(second.requests).toHaveLength(0);

    // The other tile is not capturing.
    await openMenu(SECOND);
    expect(menuEntries()).toEqual([LOG]);
    await choose(LOG);
    second.reply(captured('of the second'));
    first.reply(captured('of the first'));
    await waitFor(() => expect(posts).toHaveLength(2));
    const lines = await Promise.all(posts.map(async (form) => (await recordOf(form)).summary[0]));
    expect(lines).toEqual(['of the second', 'of the first']);
  });

  it('has the draft entry only with a draft, and a screen tile has no log menu', async () => {
    draft = 'd1';
    const layout: Layout = { split: 'row', items: [tile('a', KNOB), tile('b', FIRST)] };
    await open([KNOB, FIRST], KNOB, { layout });
    expect(logButton(KNOB)).toBeNull();
    await openMenu(FIRST);
    expect(menuEntries()).toEqual([LOG, ADD]);
  });

  it('closes on a second press', async () => {
    await open([FIRST, SECOND], SECOND, { layout: SIDE_BY_SIDE });
    const button = logButton(FIRST)!;
    const press = async () => {
      fireEvent.pointerDown(button);
      fireEvent.mouseDown(button);
      act(() => button.focus()); // which takes the focus out of an open menu
      fireEvent.click(button);
      await settle();
    };
    await press();
    expect(menuEntries()).toEqual([LOG]);
    await press();
    expect(screen.queryByRole('menu', { name: LOG_MENU_LABEL })).toBeNull();
  });

  it('is in the tiles, not in the host bar, when a host draws the header', async () => {
    inHost();
    draft = 'd1';
    await open([FIRST, SECOND], SECOND, { layout: SIDE_BY_SIDE });
    expect(hostButtons()).not.toContain(LOG);
    expect(lookups).toBe(0);
    await openMenu(FIRST);
    expect(menuEntries()).toEqual([LOG, ADD]);
  });
});

describe('the bar the host draws', () => {
  it('has the two as buttons, the second only with a draft', async () => {
    inHost();
    await open([FIRST], FIRST);
    expect(lookups).toBe(1);
    expect(hostButtons().slice(0, 1)).toEqual([LOG]);
    expect(hostButtons()).not.toContain(ADD);
    expect(logButton()).toBeNull();

    draft = 'd1';
    fireEvent.focus(window);
    await waitFor(() => expect(hostButtons().slice(0, 2)).toEqual([LOG, ADD]));
    draft = null;
    fireEvent.focus(window);
    await waitFor(() => expect(hostButtons()).not.toContain(ADD));
  });

  it('keeps both beside a tool that reports more actions than the menu holds', async () => {
    inHost();
    draft = 'd1';
    await open([FIRST], FIRST);
    const actions = Array.from({ length: 20 }, (_, i) => ({
      id: `a${i}`,
      label: `Action ${i}`,
      kind: 'button',
    }));
    message(frameOf(FIRST), { type: TOOL_ACTIONS, version: 1, actions });
    await waitFor(() => {
      const more = hostItems().find((item) => item.kind === 'menu');
      expect(more?.kind === 'menu' && more.items).toHaveLength(MAX_ENTRIES);
    });
    expect(hostButtons().slice(0, 2)).toEqual([LOG, ADD]);
  });

  it('runs a press on the tab on view, disabled while the capture runs', async () => {
    inHost();
    draft = 'd1';
    await open([FIRST, SECOND], SECOND);
    const second = tool(SECOND);
    pressInHost(ADD_VIEW_ID);
    pressInHost(LOG_VIEW_ID);
    expect(second.requests).toHaveLength(1);
    await waitFor(() =>
      expect(hostButtons().slice(0, 2)).toEqual([`${LOG} (disabled)`, `${ADD} (disabled)`])
    );
    second.reply(captured('from the host'));
    await screen.findByText('Added to draft');
    expect((await recordOf(posts[0]!)).summary).toEqual(['from the host']);
    expect(posts[0]!.get('draft')).toBe('d1');
    expect(parentPost).toHaveBeenCalledWith(POST, ORIGIN);
    await waitFor(() => expect(hostButtons().slice(0, 2)).toEqual([LOG, ADD]));
  });

  it('refuses a press on an entry that is gone', async () => {
    inHost();
    await open([FIRST], FIRST);
    const waveform = tool(FIRST);
    pressInHost(ADD_VIEW_ID);
    await screen.findByText(`${ADD} is unavailable`);
    expect(waveform.requests).toHaveLength(0);
  });

  it('follows the tab on view: a screen has neither', async () => {
    inHost();
    draft = 'd1';
    await open([KNOB, FIRST], KNOB);
    expect(hostButtons()).not.toContain(LOG);
    expect(lookups).toBe(0);
    fireEvent.click(screen.getByRole('tab', { name: /Waveform/ }));
    await waitFor(() => expect(hostButtons().slice(0, 2)).toEqual([LOG, ADD]));
    expect(lookups).toBe(1);
  });

  it('has neither, and asks for no draft, without records', async () => {
    inHost();
    draft = 'd1';
    const config = { ...CONFIG, waveform: { path: 'waveform/', query: '' } };
    await open([FIRST], FIRST, { config: config as unknown as Partial<ViewerConfig> });
    expect(hostButtons()).not.toContain(LOG);
    expect(hostButtons()).not.toContain(ADD);
    expect(lookups).toBe(0);
  });
});
