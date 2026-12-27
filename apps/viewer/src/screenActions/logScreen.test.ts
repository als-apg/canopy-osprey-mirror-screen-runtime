// "Log this screen" and "Add to open draft": offered by the config key and by
// the open draft the route names, what each sends, the reply handed to the
// parent window, a refusal shown, and with two tiles the picture and record of
// the one pressed.

import { createElement } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DISCONNECTED_PV, LocalPVService } from '@slaclab/canopy-client';
import type { PVData, PVService } from '@slaclab/canopy-client';
import { warnOnlyActionHost } from '@slaclab/canopy-screen-runtime';
import type { ScreenRecord } from '@slaclab/canopy-screen-runtime';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import '../test/memoryStorage.js';
import type { Manifest } from '../api.js';
import { loadConfig } from '../config.js';
import type { ViewerConfig } from '../config.js';
import { PageHeadContext } from '../headControls.js';
import { MORE_LABEL } from '../PageHead.js';
import { resetScreenDocuments } from '../screenDocuments.js';
import { ServicesContext } from '../services.js';
import type { ViewerServices } from '../services.js';
import { SharedManifestContext } from '../useManifestPoll.js';
import { composeHeader } from '../workspace/host/headerComposer.js';
import type { HeaderInput } from '../workspace/host/headerComposer.js';
import { MountedScreen } from '../workspace/mountSet.js';
import { captureElementPng } from './capture.js';
import { resetOpenDraftForTests } from './logTransport.js';
import { ScreenVerbRegistry } from './useScreenActions.js';

vi.mock('./capture.js', () => ({ captureElementPng: vi.fn() }));

const BASE = 'http://host/drafts';
const PANEL = 'drafts/panel';
const OTHER = 'drafts/other';
const LOG = 'Log this screen';
const ADD = 'Add to open draft';
const KEYED = { screenLog: { path: 'screen-log' } };
const POST = { type: 'host:open', url: '/log/drafts/7', nested: { keep: [1, null] } };

const MANIFEST: Manifest = {
  screens: ['panel', 'other'].map((id) => ({
    id,
    kind: 'ir' as const,
    title: id,
    category: 'drafts',
    path: `screens/${id}.screen.json`,
    rev: `rev-${id}`,
  })),
};
const doc = (id: string) => ({
  schemaVersion: '1.1',
  kind: 'screen',
  id,
  metadata: { title: id, source: { type: 'hand-authored' }, size: { width: 200, height: 50 } },
  macros: [],
  root: {
    id: 'value',
    type: 'pv-label',
    props: { pv: `DEV:${id}` },
    layout: { position: 'absolute', x: 0, y: 0, width: 100, height: 20 },
  },
});
const json = (body: unknown, init: ResponseInit = { status: 200 }) =>
  new Response(JSON.stringify(body), init);

/** The log route: the draft it names, its answer to a POST, and what it got. */
let draft: string | null;
let answer: () => Response;
let lookups: number;
let posts: FormData[];
let postMessage: ReturnType<typeof vi.fn>;
let services: ViewerServices;
let registry: ScreenVerbRegistry;

const VALUE: PVData = { ...DISCONNECTED_PV, value: 7, displayValue: '7', connected: true };

beforeAll(() => registerBuiltinWidgets());

beforeEach(() => {
  resetScreenDocuments();
  resetOpenDraftForTests();
  draft = null;
  answer = () => json({ post: POST });
  lookups = 0;
  posts = [];
  registry = new ScreenVerbRegistry();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const id = /\/screens\/(\w+)\.screen\.json/.exec(url)?.[1];
      if (id !== undefined) return json(doc(id));
      expect(url).toBe(new URL('screen-log', document.baseURI).href);
      if (init?.method === 'POST') {
        posts.push(init.body as FormData);
        return answer();
      }
      lookups += 1;
      return json({ draft });
    })
  );
  vi.mocked(captureElementPng).mockReset();
  vi.mocked(captureElementPng).mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
  postMessage = vi.fn();
  Object.defineProperty(window, 'parent', { configurable: true, value: { postMessage } });

  const pv: PVService = {
    subscribe: (_name, listener) => {
      listener(VALUE);
      return () => {};
    },
    put: () => {},
    getSnapshot: () => VALUE,
    connect: () => {},
    disconnect: () => {},
    isConnected: true,
  };
  const locals = new LocalPVService();
  locals.connect();
  services = {
    pv,
    formulas: null,
    locals,
    valueSource: 'mock',
    screenScope: () => ({ pv, formulas: null, locals }),
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Object.defineProperty(window, 'parent', { configurable: true, value: window });
  delete window.__canopy;
});

/**
 * The workspace's tiles with their heads. Each has the focus once, as a press
 * in it gives it in the workspace; it ends on the first key.
 */
async function tiles(keys: readonly string[], config: Partial<ViewerConfig> = KEYED) {
  const controls = () => ({ config, relay: null, verbs: registry });
  const noop = () => {};
  const page = (focused: string) => {
    const sections = keys.map((key) =>
      createElement(
        'section',
        { key, 'data-testid': key },
        createElement(MountedScreen, {
          screensBaseUrl: BASE,
          tab: key,
          showing: true,
          focused: key === focused,
          onTitle: noop,
          onZoom: noop,
          onScreen: noop,
          onDrop: noop,
          hostFor: () => warnOnlyActionHost,
        })
      )
    );
    return [
      (children: ReactNode) => createElement(MemoryRouter, null, children),
      (children: ReactNode) =>
        createElement(PageHeadContext.Provider, { value: controls }, children),
      (children: ReactNode) =>
        createElement(
          SharedManifestContext.Provider,
          { value: { base: BASE, manifest: MANIFEST } },
          children
        ),
      (children: ReactNode) =>
        createElement(ServicesContext.Provider, { value: services }, children),
    ].reduce<ReactNode>((inner, wrap) => wrap(inner), sections);
  };
  const order = [...keys].reverse();
  const view = render(page(order[0]!));
  for (const key of order) {
    view.rerender(page(key));
    await waitFor(() => {
      const verbs = registry.get(key)?.view.verbs ?? [];
      expect(verbs.find((verb) => verb.id === 'export-png')?.available).toBe(true);
      expect(window.__canopy?.screenStatus).toBe('drawn');
    });
  }
}

const tile = (key: string) => within(screen.getByTestId(key));

async function openMore(key: string): Promise<string[]> {
  await act(async () => {
    fireEvent.click(tile(key).getByRole('button', { name: MORE_LABEL }));
  });
  return within(screen.getByRole('menu', { name: MORE_LABEL }))
    .getAllByRole('menuitem')
    .map((item) => item.textContent ?? '');
}

async function press(key: string, label: string): Promise<void> {
  await openMore(key);
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: label }));
  });
}

const status = (key: string) => tile(key).getByTestId('screen-action-status');

/** jsdom's Blob has no text(). */
function text(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

/** The labels of the host header's buttons for the one tile `key`. */
function hostButtons(key: string): string[] {
  const input: HeaderInput = {
    activeTab: { kind: 'screen', title: 'panel', id: 'panel' },
    screenView: registry.get(key)!.view,
    toolActions: null,
    savedViewsEnabled: false,
    collectionsEnabled: false,
    dockAvailable: false,
    resetDisabled: false,
    multiTile: false,
    health: 'ok' as HeaderInput['health'],
    showSubScreens: false,
    showHoverDetails: false,
  };
  return composeHeader(input).flatMap((item) => (item.kind === 'button' ? [item.label] : []));
}

describe('the config key', () => {
  it('is read from config.json, and only with a path', async () => {
    const load = (screenLog: unknown) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => json({ pvMode: 'mock', screenLog }))
      );
      return loadConfig('http://host/x/');
    };
    expect((await load({ path: 'screen-log', other: 1 })).screenLog).toEqual({
      path: 'screen-log',
    });
    expect(await load({ path: '' })).not.toHaveProperty('screenLog');
    expect(await load('screen-log')).not.toHaveProperty('screenLog');
  });
});

describe('what is offered', () => {
  it('is nothing without the key, and the route is not asked', async () => {
    draft = 'd1';
    await tiles([PANEL], {});
    const labels = await openMore(PANEL);
    expect(labels).not.toContain(LOG);
    expect(labels).not.toContain(ADD);
    expect(hostButtons(PANEL)).not.toContain(LOG);
    expect(lookups).toBe(0);
  });

  it('is Log this screen with the key, beside Export PNG, and no draft entry without a draft', async () => {
    await tiles([PANEL]);
    expect(lookups).toBe(0);
    const labels = await openMore(PANEL);
    expect(lookups).toBe(1);
    const at = labels.findIndex((label) => label.startsWith('Export PNG'));
    expect(labels[at + 1]).toBe(LOG);
    expect(labels).not.toContain(ADD);
    expect(hostButtons(PANEL)).toContain(LOG);
    expect(hostButtons(PANEL)).not.toContain(ADD);
  });

  it('follows the draft each lookup names', async () => {
    draft = 'd1';
    await tiles([PANEL]);
    await openMore(PANEL);
    await screen.findByRole('menuitem', { name: ADD });
    const buttons = hostButtons(PANEL);
    expect(buttons.slice(buttons.indexOf('Export PNG') + 1, buttons.indexOf('Print'))).toEqual([
      LOG,
      ADD,
    ]);

    draft = null;
    fireEvent.click(tile(PANEL).getByRole('button', { name: MORE_LABEL })); // closes it
    await openMore(PANEL);
    await waitFor(() => expect(screen.queryByRole('menuitem', { name: ADD })).toBeNull());
    expect(hostButtons(PANEL)).not.toContain(ADD);
  });
});

describe('what is sent', () => {
  it('Log this screen posts the picture and the record, without a draft', async () => {
    draft = 'd1';
    await tiles([PANEL]);
    await press(PANEL, LOG);
    await waitFor(() => expect(status(PANEL).textContent).toBe('Draft created'));
    expect(posts).toHaveLength(1);
    const form = posts[0]!;
    expect([...form.keys()].sort()).toEqual(['image', 'record']);
    const image = form.get('image') as File;
    expect(image.type).toBe('image/png');
    expect(await text(image)).toBe('png');
    const part = form.get('record') as File;
    expect(part.type).toBe('application/json');
    const record = JSON.parse(await text(part)) as ScreenRecord;
    expect(record).toMatchObject({ format: 'canopy-screen-record', origin: 'window' });
    expect(record.screen.id).toBe('panel');
    expect(record.widgets[0]!.channels[0]).toMatchObject({ name: 'DEV:panel', raw: 7 });
  });

  it('Add to open draft posts both with the draft id', async () => {
    draft = 'd1';
    await tiles([PANEL]);
    await openMore(PANEL);
    fireEvent.click(await screen.findByRole('menuitem', { name: ADD }));
    await waitFor(() => expect(status(PANEL).textContent).toBe('Added to draft'));
    expect([...posts[0]!.keys()].sort()).toEqual(['draft', 'image', 'record']);
    expect(posts[0]!.get('draft')).toBe('d1');
  });

  it("is the pressed tile's picture and record, not the focused tile's", async () => {
    await tiles([PANEL, OTHER]);
    await press(OTHER, LOG);
    await waitFor(() => expect(status(OTHER).textContent).toBe('Draft created'));
    const record = JSON.parse(await text(posts[0]!.get('record') as File)) as ScreenRecord;
    expect(record.screen.id).toBe('other');
    expect(record.widgets[0]!.channels[0]!.name).toBe('DEV:other');
    const element = vi.mocked(captureElementPng).mock.calls[0]![0];
    expect(screen.getByTestId(OTHER).contains(element)).toBe(true);
    // The page's own answer stays the focused tile's.
    const page = JSON.parse(window.__canopy!.screenRecord!()!.full) as ScreenRecord;
    expect(page.screen.id).toBe('panel');
  });
});

describe('the answer', () => {
  it("hands the reply's post object to the parent window unchanged", async () => {
    await tiles([PANEL]);
    await press(PANEL, LOG);
    await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));
    expect(postMessage).toHaveBeenCalledWith(POST, window.location.origin);
  });

  it.each([
    ['a sentence', { detail: 'The draft was sent' }, 'The draft was sent'],
    [
      'a code and a sentence',
      { detail: { code: 'too_many', detail: 'The draft holds 8 screens' } },
      'The draft holds 8 screens',
    ],
    ['no reason', null, '409 Conflict'],
  ])('shows a refusal that gives %s, and posts nothing', async (_name, body, reason) => {
    draft = 'd1';
    answer = () => json(body, { status: 409, statusText: 'Conflict' });
    await tiles([PANEL]);
    await openMore(PANEL);
    const add = await screen.findByRole('menuitem', { name: ADD });
    draft = null; // The draft is gone by now.
    fireEvent.click(add);
    await waitFor(() => expect(status(PANEL).textContent).toBe(`${ADD} failed: ${reason}`));
    expect(postMessage).not.toHaveBeenCalled();
    // And the entry goes with the draft.
    await waitFor(() => expect(hostButtons(PANEL)).not.toContain(ADD));
  });

  it('does not take an answer without a post object for a success', async () => {
    answer = () => new Response('<html>sign in</html>', { status: 200 });
    await tiles([PANEL]);
    await press(PANEL, LOG);
    await waitFor(() => expect(status(PANEL).textContent).toContain(`${LOG} failed: `));
    expect(postMessage).not.toHaveBeenCalled();
  });
});
