// A host reopens a screen as a record saw it: `_canopyView` puts its tab
// containers, embedded ones included, on the pages the record names, on a
// screen page of its own and in the workspace. The hand-off is the host's
// alone, is used once, and never reaches the macros, the tab key, the saved
// layout or a copied link. Pages, renderer and widgets are the real ones.

import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { StrictMode, useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Router, createPath, parsePath, useLocation } from 'react-router-dom';
import type { Navigator, To } from 'react-router-dom';
import { LocalPVService, MockPVService } from '@slaclab/canopy-client';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import '../test/memoryStorage.js';
import type { Manifest } from '../api.js';
import { hasReservedMacro } from '../macros.js';
import { EmbedThemeContext } from '../pages/EmbedPage.js';
import { ScreenPage } from '../pages/ScreenPage.js';
import { resetScreenDocuments } from '../screenDocuments.js';
import { ServicesContext } from '../services.js';
import type { ViewerServices } from '../services.js';
import { NAVIGATE_MESSAGE } from '../workspace/host/useHostNavigation.js';
import { screenHandoffOf } from '../workspace/workspaceUrl.js';
import { WorkspacePage } from '../workspace/WorkspacePage.js';
import { ZoomProvider } from '../ZoomContext.js';
import { screenRecord } from './publish.js';
import { handoffFromSearch, withoutHandoff } from './viewState.js';

const BASE = 'http://host/lib';
/** The container of the top screen, and the one in the screen its second page embeds. */
const OUTER = '#pages';
const INNER = '/0:emb#inner';

const MANIFEST: Manifest = {
  screens: ['top', 'child', 'other'].map((id) => ({
    id,
    kind: 'ir' as const,
    title: id,
    category: 'lib',
    path: `screens/${id}.screen.json`,
  })),
};

function doc(id: string, root: object) {
  return {
    schemaVersion: '1.1',
    kind: 'screen',
    id,
    metadata: { title: id, source: { type: 'hand-authored' }, size: { width: 400, height: 300 } },
    macros: [],
    root,
  };
}

const label = (id: string, text: string) => ({
  id,
  type: 'text-label',
  props: { text },
  geometry: { x: 10, y: 40, width: 200, height: 20 },
});

const tabs = (id: string, titles: string[], children: object[]) => ({
  id,
  type: 'tabs',
  props: { tabs: titles },
  geometry: { x: 0, y: 0, width: 400, height: 300 },
  children,
});

const DOCS: Record<string, object> = {
  top: doc(
    'top',
    tabs(
      'pages',
      ['One', 'Two', 'Three'],
      [
        label('l1', 'first of $(P)'),
        {
          id: 'emb',
          type: 'embedded-display',
          props: { file: 'child.screen.json' },
          geometry: { x: 0, y: 30, width: 400, height: 270 },
        },
        label('l3', 'third'),
      ]
    )
  ),
  child: doc('child', tabs('inner', ['A', 'B'], [label('a', 'inner a'), label('b', 'inner b')])),
  other: doc('other', label('o', 'the other screen')),
};

const CHILD = DOCS.child!;

const require = createRequire(import.meta.url);
const STUB_HUB = pathToFileURL(require.resolve('../../e2e/workspaceHub.mjs')).href;
interface Hub {
  getWorkspace(): { seq: number; results: { status: string; reason?: string }[] };
  setWorkspace(args: { commands: unknown[] }): unknown;
  disconnect(stream: unknown): void;
  close(): void;
}
interface StubModule {
  WorkspaceHub: new (options: object) => Hub;
  routeWorkspace(hub: Hub, request: object): { status: number; body?: unknown; stream?: unknown };
  ADVERTISEMENT: { path: string; protocol: 1 };
}

let stub: StubModule;
let hub: Hub;
let services: ViewerServices;
let frame: HTMLIFrameElement;

beforeAll(async () => {
  registerBuiltinWidgets();
  stub = (await import(/* @vite-ignore */ STUB_HUB)) as StubModule;
});

/** The workspace route of a URL under the advertised prefix, else null. */
function workspacePath(url: string): string | null {
  const { pathname, search } = new URL(url, document.baseURI);
  const prefix = new URL(`${stub.ADVERTISEMENT.path}/`, document.baseURI).pathname;
  return pathname.startsWith(prefix) ? pathname.slice(prefix.length) + search : null;
}

/** The hub's event stream to the window. */
class HubStream extends EventTarget {
  private stream: unknown = null;
  private closed = false;
  constructor(url: string) {
    super();
    queueMicrotask(() => {
      if (this.closed) return;
      this.stream = stub.routeWorkspace(hub, {
        method: 'GET',
        path: workspacePath(url),
        headers: { 'sec-fetch-site': 'same-origin' },
        sink: {
          send: ({ event, data }: { event: string; data?: unknown }) => {
            if (this.closed) return;
            this.dispatchEvent(new MessageEvent(event, { data: JSON.stringify(data ?? {}) }));
          },
          end: () => {},
        },
      }).stream;
    });
  }
  close(): void {
    this.closed = true;
    if (this.stream) hub.disconnect(this.stream);
  }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  resetScreenDocuments();
  sessionStorage.clear();
  localStorage.clear();
  hub = new stub.WorkspaceHub({ epoch: 'e1', now: () => Date.now() });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  vi.stubGlobal('EventSource', HubStream);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const id = /\/screens\/(\w+)\.screen\.json/.exec(url)?.[1];
      if (id !== undefined) return json(DOCS[id]);
      const path = workspacePath(url);
      if (path === null) return json(MANIFEST);
      const { status, body } = stub.routeWorkspace(hub, {
        method: init?.method ?? 'GET',
        path,
        headers: { 'sec-fetch-site': 'same-origin' },
        body: typeof init?.body === 'string' ? init.body : undefined,
      });
      return body === undefined ? new Response(null, { status }) : json(body, status);
    })
  );
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const pv = new MockPVService();
  pv.connect();
  const locals = new LocalPVService();
  locals.connect();
  services = { pv, formulas: null, locals, screenScope: () => ({ pv, formulas: null, locals }) };
  frame = document.createElement('iframe');
  document.body.appendChild(frame);
});

afterEach(() => {
  cleanup();
  hub.close();
  services.pv.disconnect();
  frame.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function parentIs(parent: unknown): void {
  vi.spyOn(window, 'parent', 'get').mockReturnValue(parent as Window & typeof globalThis);
}
/** The page runs in a frame whose host posts messages to it (a real window, as MessageEvent wants). */
const framed = () => parentIs(frame.contentWindow);
/** The page is loaded in a frame of a host at `origin`. */
const loadedBy = (origin: string) => parentIs({ location: { origin }, postMessage: () => {} });

function viewQuery(pages: Record<string, unknown>): string {
  return `_canopyView=${encodeURIComponent(JSON.stringify({ tabs: pages }))}`;
}

function Here() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}
const here = () => screen.getByTestId('location').textContent;

function single(query: string) {
  return render(
    <StrictMode>
      <ServicesContext.Provider value={services}>
        <MemoryRouter initialEntries={[`/s/lib/top?${query}`]}>
          <ScreenPage screensBaseUrl={BASE} chrome={false} category="lib" id="top" />
        </MemoryRouter>
      </ServicesContext.Provider>
    </StrictMode>
  );
}

/**
 * A router that shows a navigation only when the test lets it. `written` lists
 * what the page navigated to; `show` renders the last of them and none before
 * it, as React does when it renders again only after both; `link` is a
 * navigation that neither the page nor its host makes.
 */
const held: { written: string[]; show: () => void; link: (path: string) => void } = {
  written: [],
  show: () => held.link(held.written.at(-1)!),
  link: () => {},
};
const pathOf = (to: To) => (typeof to === 'string' ? to : createPath(to));
function HeldRouter({ path, children }: { path: string; children: ReactNode }) {
  const [shown, setShown] = useState({ path, key: 0 });
  const [navigator] = useState((): Navigator => {
    const go = (to: To) => void held.written.push(pathOf(to));
    return { createHref: pathOf, go: () => {}, push: go, replace: go };
  });
  useLayoutEffect(() => {
    held.link = (to) => act(() => setShown(({ key }) => ({ path: to, key: key + 1 })));
  }, []);
  return (
    <Router location={{ ...parsePath(shown.path), key: `k${shown.key}` }} navigator={navigator}>
      {children}
    </Router>
  );
}

function workspace(path: string, routed?: (children: ReactNode) => ReactNode) {
  const inRouter =
    routed ??
    ((children: ReactNode) => <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>);
  return render(
    <StrictMode>
      <ServicesContext.Provider value={services}>
        {inRouter(
          <ZoomProvider>
            <EmbedThemeContext.Provider
              value={{ mode: 'dark', id: 'dark', anchorRef: { current: null } }}
            >
              <WorkspacePage screensBaseUrl={BASE} config={{ workspace: stub.ADVERTISEMENT }} />
              <Here />
            </EmbedThemeContext.Provider>
          </ZoomProvider>
        )}
      </ServicesContext.Provider>
    </StrictMode>
  );
}

/** The host navigates the page in place. */
function navigate(path: string): void {
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: NAVIGATE_MESSAGE, url: path },
        source: frame.contentWindow,
        origin: window.location.origin,
      })
    );
  });
}

/** The page tab `name` of the screens drawn (not a workspace tab). */
function pageTab(name: string): HTMLElement {
  for (const container of document.querySelectorAll<HTMLElement>('[data-tab-pages]')) {
    const found = within(container).queryByRole('tab', { name, hidden: true });
    if (found) return found;
  }
  throw new Error(`no page tab ${name}`);
}
const shows = (name: string) =>
  waitFor(() => expect(pageTab(name).getAttribute('aria-selected')).toBe('true'));

const storage = () =>
  [sessionStorage, localStorage]
    .flatMap((store) =>
      Array.from({ length: store.length }, (_, i) => {
        const key = store.key(i)!;
        return `${key}=${store.getItem(key) ?? ''}`;
      })
    )
    .join('\n');

const recorded = () => {
  const texts = screenRecord();
  return JSON.parse(texts!.full) as {
    screen: { macros: Record<string, string> };
    view: { tabs: Record<string, number> };
  };
};

describe('the hand-off in a URL', () => {
  it('is the view and the source id, and nothing else', () => {
    const search = new URLSearchParams(`P=X&${viewQuery({ [OUTER]: 2 })}&_canopyRestore=entry-7`);
    const handoff = handoffFromSearch(search);
    expect([...handoff!.tabs!]).toEqual([[OUTER, 2]]);
    expect(handoff!.restore).toBe('entry-7');
    expect(
      handoffFromSearch(new URLSearchParams('P=X&_canopyZoom=fit&_canopyRestore='))
    ).toBeNull();
  });

  it.each(['', 'x', '[]', 'null', '{}', '{"tabs":[1]}', '{"tabs":null}'])(
    'ignores the unreadable view %s',
    (text) => {
      expect(handoffFromSearch(new URLSearchParams({ _canopyView: text }))).toBeNull();
    }
  );

  it('ignores a page that is no index and keeps the rest', () => {
    const search = new URLSearchParams(viewQuery({ a: 1.5, b: -1, c: '1', d: null, [OUTER]: 1 }));
    expect([...handoffFromSearch(search)!.tabs!]).toEqual([[OUTER, 1]]);
  });

  it('leaves the other parameters as they were spelled', () => {
    expect(withoutHandoff(`?P=a%2Fb&${viewQuery({})}&_canopyZoom=fit&%5FcanopyRestore=e`)).toBe(
      '?P=a%2Fb&_canopyZoom=fit'
    );
    expect(withoutHandoff('?_canopyRestore=e')).toBe('');
  });

  it('belongs to the tab of the screen the URL names, and to no tool', () => {
    const query = '_canopyRestore=entry-7';
    expect(screenHandoffOf(`/embed/lib/top?P=X&${query}`)).toMatchObject({
      key: 'lib/top?P=X',
      url: '/embed/lib/top?P=X',
    });
    expect(screenHandoffOf(`/embed/@trace?${query}`)).toBeNull();
    expect(screenHandoffOf('/embed/lib/top?P=X')).toBeNull();
  });
});

describe('a screen page of its own', () => {
  it('opens on the pages its URL names, in an embedded screen too', async () => {
    single(`P=X&${viewQuery({ [OUTER]: 1, [INNER]: 1 })}`);
    expect(await screen.findByText('inner b')).toBeTruthy();
    await shows('Two');
    await waitFor(() =>
      expect(recorded()).toMatchObject({
        screen: { macros: { P: 'X' } },
        view: { tabs: { [OUTER]: 1, [INNER]: 1 } },
      })
    );
    expect(Object.keys(recorded().screen.macros)).toEqual(['P']);
  });

  it('opens on another page at the next open', async () => {
    single(viewQuery({ [OUTER]: 1 })).unmount();
    single(viewQuery({ [OUTER]: 2 }));
    expect(await screen.findByText('third')).toBeTruthy();
  });

  it.each([
    ['a key no container has', { '#gone': 1 }],
    ['an index past the pages', { [OUTER]: 3 }],
  ])('starts as the screen says with %s', async (_, pages) => {
    single(`P=X&${viewQuery(pages)}`);
    expect(await screen.findByText('first of X')).toBeTruthy();
    await shows('One');
  });

  it('leaves a container that mounts again on the page it had', async () => {
    single(viewQuery({ [OUTER]: 1, [INNER]: 1 }));
    await screen.findByText('inner b');
    fireEvent.click(pageTab('One'));
    fireEvent.click(pageTab('Two'));
    expect(await screen.findByText('inner b')).toBeTruthy();
    // The hand-off's page was for the opening: the operator's own stays now.
    fireEvent.click(pageTab('A'));
    fireEvent.click(pageTab('One'));
    fireEvent.click(pageTab('Two'));
    expect(await screen.findByText('inner a')).toBeTruthy();
  });

  it('uses the pages once: a reload by the screen itself starts on the first ones', async () => {
    DOCS.child = doc(
      'child',
      tabs(
        'inner',
        ['A', 'B'],
        [
          label('a', 'inner a'),
          {
            id: 'again',
            type: 'regular-button',
            props: { label: 'Reload me', actions: [{ type: 'reload_display' }] },
            geometry: { x: 0, y: 60, width: 100, height: 30 },
          },
        ]
      )
    );
    try {
      single(viewQuery({ [OUTER]: 1, [INNER]: 1 }));
      const reads = () =>
        vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('/top.screen')).length;
      const again = await screen.findByRole('button', { name: 'Reload me' });
      const before = reads();
      fireEvent.click(again);
      // The document is read again too: the pages start with the one that comes.
      await waitFor(() => expect(reads()).toBeGreaterThan(before));
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(await screen.findByText(/^first of/)).toBeTruthy();
      await shows('One');
      fireEvent.click(pageTab('Two'));
      expect(await screen.findByText('inner a')).toBeTruthy();
    } finally {
      DOCS.child = CHILD;
    }
  });
});

describe('the workspace', () => {
  it('opens a screen on the pages the host names, in an embedded screen too', async () => {
    framed();
    workspace('/embed/');
    navigate(`/embed/lib/top?P=X&${viewQuery({ [OUTER]: 1, [INNER]: 1 })}&_canopyRestore=entry-7`);
    expect(await screen.findByText('inner b')).toBeTruthy();
    expect(here()).toBe('/embed/lib/top?P=X');
    expect(storage()).toContain('lib/top?P=X');
    expect(storage()).not.toMatch(/_canopy(View|Restore)|entry-7|#inner/);
    await waitFor(() => expect(recorded().screen.macros).toEqual({ P: 'X' }));
  });

  it.each(['', '&_canopyChrome=0'])('takes the hand-off of its first load%s', async (chrome) => {
    loadedBy(window.location.origin);
    workspace(`/embed/lib/top?P=X&${viewQuery({ [OUTER]: 2 })}&_canopyRestore=entry-7${chrome}`);
    expect(await screen.findByText('third')).toBeTruthy();
    expect(storage()).not.toMatch(/_canopy(View|Restore)|entry-7/);
    if (chrome === '') expect(here()).toBe('/embed/lib/top?P=X');
  });

  it('applies every later open to the tab that is already there', async () => {
    framed();
    workspace('/embed/lib/top?P=X');
    await screen.findByText('first of X');
    const drawn = document.querySelector('[data-tab-pages]');
    const url = `/embed/lib/top?P=X&${viewQuery({ [OUTER]: 1, [INNER]: 1 })}`;
    navigate(url);
    expect(await screen.findByText('inner b')).toBeTruthy();
    navigate(`/embed/lib/top?P=X&${viewQuery({ [OUTER]: 2 })}`);
    expect(await screen.findByText('third')).toBeTruthy();
    // The same view again, after the operator has moved on.
    fireEvent.click(pageTab('One'));
    navigate(url);
    expect(await screen.findByText('inner b')).toBeTruthy();
    expect(document.querySelector('[data-tab-pages]')).toBe(drawn);
    expect(
      document.querySelectorAll('[data-tab-key="lib/top?P=X"].workspace__screen')
    ).toHaveLength(1);
  });

  it('does not use a hand-off again in a tab closed and opened anew', async () => {
    framed();
    workspace('/embed/lib/other');
    navigate(`/embed/lib/top?P=X&${viewQuery({ [OUTER]: 2 })}`);
    await screen.findByText('third');
    await waitFor(() => expect(hub.getWorkspace().seq).toBeGreaterThan(0));
    hub.setWorkspace({ commands: [{ cmd: 'close_tab', args: { key: 'lib/top?P=X' } }] });
    await waitFor(() => expect(screen.queryByText('third')).toBeNull(), { timeout: 5_000 });
    navigate('/embed/lib/top?P=X');
    expect(await screen.findByText('first of X')).toBeTruthy();
  });

  it('opens the screen the host names while the URL of its closed tab is still shown', async () => {
    framed();
    held.written = [];
    workspace('/embed/lib/other', (children) => (
      <HeldRouter path="/embed/lib/other">{children}</HeldRouter>
    ));
    await screen.findByText('the other screen');
    navigate('/embed/lib/top?P=X');
    held.show();
    await screen.findByText('first of X');
    await waitFor(() => expect(hub.getWorkspace().seq).toBeGreaterThan(0));
    hub.setWorkspace({ commands: [{ cmd: 'close_tab', args: { key: 'lib/top?P=X' } }] });
    await waitFor(() => expect(held.written.at(-1)).toBe('/embed/lib/other'), { timeout: 5_000 });
    // The router has not shown that yet; it shows only what the host asks for now.
    expect(here()).toBe('/embed/lib/top?P=X');
    navigate('/embed/lib/top?P=X');
    held.show();
    expect(await screen.findByText('first of X')).toBeTruthy();
    expect(here()).toBe('/embed/lib/top?P=X');
    // The page keeps no write waiting: it takes a link to the same URL as one.
    held.link('/embed/lib/other');
    await waitFor(() => expect(storage()).toContain('"active":"lib/other"'));
  });

  it.each([
    ['no host framed', () => {}],
    ['a host of another origin framed', () => loadedBy('https://elsewhere.example')],
  ])('ignores the parameters in a URL %s', async (_, frameIt) => {
    frameIt();
    workspace(`/embed/lib/top?P=X&${viewQuery({ [OUTER]: 2 })}`);
    expect(await screen.findByText('first of X')).toBeTruthy();
    expect(here()).toBe('/embed/lib/top?P=X');
  });
});

describe('a workspace command', () => {
  const macros = { P: 'X', _canopyRestore: 'entry-7' };
  const member = { ref: 'lib/top', macros };
  it.each([
    ['open', { cmd: 'open', args: member }],
    ['drop', { cmd: 'drop', args: { source: { new: member }, target: { outer: 'right' } } }],
    [
      'open_set',
      { cmd: 'open_set', args: { members: [{ ref: 'lib/other' }, member], as: 'tabs' } },
    ],
  ])('%s with a _canopy macro is refused, and opens nothing', async (_, command) => {
    workspace('/embed/lib/other');
    await waitFor(() => expect(hub.getWorkspace().seq).toBeGreaterThan(0));
    hub.setWorkspace({ commands: [command] });
    await waitFor(
      () =>
        expect(hub.getWorkspace().results).toMatchObject([
          { status: 'rejected', reason: 'invalid_args' },
        ]),
      { timeout: 5_000 }
    );
    expect(storage()).not.toContain('lib/top');
  });

  it('opens the screen without one', async () => {
    workspace('/embed/lib/other');
    await waitFor(() => expect(hub.getWorkspace().seq).toBeGreaterThan(0));
    hub.setWorkspace({
      commands: [{ cmd: 'open', args: { ref: 'lib/top', macros: { P: 'X' } } }],
    });
    expect(await screen.findByText('first of X', undefined, { timeout: 5_000 })).toBeTruthy();
    expect(hasReservedMacro({ P: 'X', canopyView: 'x' })).toBe(false);
  });
});
