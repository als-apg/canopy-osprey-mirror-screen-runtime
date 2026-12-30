// The roads by which the viewer itself changes a tool tab, on a tab opened from
// a record: a channel plotted from a screen is added and the record stays;
// another view drops it. And what a tab with a record and no query counts as
// where the deployment has a default query.
//
// Renders the real WorkspacePage; a probe stands in for the screen.

import { createElement, useContext, useEffect, useMemo } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ActionHostContext } from '@slaclab/canopy-screen-runtime';
import type { ViewerConfig } from '../config.js';
import { EmbedThemeContext } from '../pages/EmbedPage.js';
import { ZoomProvider } from '../ZoomContext.js';
import { tabsStorageKey } from './tabs.js';
import { MAX_TOOL_INSTANCES, toolKey } from './tools.js';
import { WorkspacePage } from './WorkspacePage.js';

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

/** What the page hands to the workspace hub's state report. */
const sync = vi.hoisted(() => ({ state: null as (() => unknown) | null }));

vi.mock('./useWorkspaceSync.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./useWorkspaceSync.js')>();
  return {
    ...actual,
    useWorkspaceSync: (...args: Parameters<typeof actual.useWorkspaceSync>) => {
      sync.state = args[0].getState;
      return actual.useWorkspaceSync(...args);
    },
  };
});

const PICKED_X = 'NEW:X';
const NEW = 'NEW:PV';

vi.mock('../pages/ScreenPage.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../pages/ScreenPage.js')>();
  const { ProbeHead } = await import('../test/headProbe.js');
  function ScreenProbe({
    tabKey,
    onScreen,
  }: {
    tabKey?: string;
    onScreen?: (screen: unknown) => void;
  }) {
    const host = useContext(ActionHostContext);
    const target = useMemo(
      () => ({
        category: 'bts',
        id: 'knob',
        title: 'Knob',
        macros: {},
        element: null,
        documentUrl: '',
        collectPVs: async () => [
          {
            key: '',
            title: 'Knob',
            detail: '',
            depth: 0,
            pvs: [{ name: NEW, role: 'readback' as const }],
          },
        ],
      }),
      []
    );
    useEffect(() => onScreen?.(target), [onScreen, target]);
    const button = (name: string, onClick: () => void) =>
      createElement('button', { type: 'button', onClick }, name);
    return createElement(
      'div',
      null,
      createElement(ProbeHead, { tabKey, title: 'Knob', screen: target } as never),
      button('plot', () => host.plotPVs?.([NEW])),
      button('plot many', () => host.plotPVs?.(Array.from({ length: 12 }, (_, i) => `M${i}`))),
      button('add', () => host.addToPlot?.(NEW)),
      button('use as X', () => host.correlation?.pickX(PICKED_X)),
      button('add as Y', () => host.correlation?.plotY(NEW))
    );
  }
  return { ...actual, ScreenPage: ScreenProbe };
});

const SCREEN = 'bts/knob';
const MANIFEST = {
  screens: [
    {
      id: 'knob',
      kind: 'ir',
      title: 'Knob',
      category: 'bts',
      path: 'screens/bts/knob.screen.json',
    },
  ],
};
const DEFAULTS: Record<string, string> = {
  trace: 'pv=DEFAULT&range=-9h',
  correlation: 'x=DEFAULT&y=DEFAULT:Y',
  waveform: 'pv=DEFAULT',
};
const records = { settingsVersions: [1] };
const CONFIG = {
  trace: { path: 'trace/', query: DEFAULTS.trace, records },
  correlation: { path: 'correlation/', query: DEFAULTS.correlation, records },
  waveform: { path: 'waveform/', query: DEFAULTS.waveform, records },
  views: { path: 'views' },
  recordRestore: { path: 'record-restore' },
} as Partial<ViewerConfig> as ViewerConfig;
const RECORD = { source: '1-entry-7', show: 'recorded' } as const;

let views: { id: string; name: string; kind: string; query: string }[];

beforeEach(() => {
  views = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.includes('/record-restore/')) return new Response('{}', { status: 404 });
      return new Response(JSON.stringify(url.includes('/views') ? { views } : MANIFEST));
    })
  );
  // Carbon's Modal observes its body; jsdom has no ResizeObserver.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  globalThis.localStorage.clear();
});

interface Instance {
  query: string | null;
  record?: object;
  live?: boolean;
  view?: string | null;
}

const storedTabs = () =>
  JSON.parse(sessionStorage.getItem(tabsStorageKey('/'))!) as {
    keys: string[];
    active: string;
    instances: Record<string, Instance>;
  };
const stored = (key: string) => storedTabs().instances[key];

function frameOf(key: string): HTMLIFrameElement {
  const el = document.querySelector(`iframe[data-tab-key="${key}"]`);
  if (!(el instanceof HTMLIFrameElement)) throw new Error(`no iframe for ${key}`);
  return el;
}
const params = (key: string) => new URL(frameOf(key).src).searchParams;
const PAGE_KEYS = ['theme', 'embedded', 'fromrecord'];
/** The query in the address of the frame of `key`, without the page's own keys. */
const framed = (key: string) =>
  [...params(key)].filter(([name]) => !PAGE_KEYS.includes(name)).map((pair) => pair.join('='));

/** The page with the screen in front and the tool tabs `instances` behind it, the first used last. */
async function openWith(instances: Record<string, Instance>) {
  const keys = Object.keys(instances);
  sessionStorage.setItem(
    tabsStorageKey('/'),
    JSON.stringify({ keys: [SCREEN, ...keys], active: SCREEN, instances, toolMru: keys })
  );
  render(
    <MemoryRouter initialEntries={[`/embed/${SCREEN}`]}>
      <ZoomProvider>
        <EmbedThemeContext.Provider
          value={{ mode: 'dark', id: 'dark', anchorRef: { current: null } }}
        >
          <WorkspacePage screensBaseUrl="https://host/screens" config={CONFIG} />
        </EmbedThemeContext.Provider>
      </ZoomProvider>
    </MemoryRouter>
  );
  await screen.findByRole('button', { name: 'plot' });
}

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const plotY = () => {
  press('use as X');
  press('add as Y');
};

const recorded = (query: string | null): Instance => ({
  query,
  record: RECORD,
  ...(query !== null && { live: false }),
});

/** Each road that plots a channel from a screen, with a full reported query and what it becomes. */
const ROADS = [
  ['Plot history', 'trace', () => press('plot'), 'range=-6h&grid=0', `&pv=${NEW}`],
  ['Add to history plot', 'trace', () => press('add'), 'pv=A&range=-6h&grid=0', `&pv=${NEW}`],
  ['Correlation', 'correlation', plotY, `x=${PICKED_X}&y=A&fit=0`, `&y=${NEW}`],
] as const;

describe.each(ROADS)('%s', (_, tool, act_, query, added) => {
  const key = toolKey(tool);

  it('adds the channel to the view of a tab with a record, which stays', async () => {
    await openWith({ [key]: recorded(query) });
    const before = frameOf(key);
    act_();
    // The tool has yet to say whether the view has a live curve now.
    expect(stored(key)).toEqual({ query: query + added, record: RECORD });
    expect(storedTabs().active).toBe(key);
    expect(frameOf(key)).not.toBe(before);
    expect(params(key).get('fromrecord')).toBe('1');
    expect(framed(key).join('&')).toBe(query + added);

    // Again: it is there already, so the frame stays.
    fireEvent.click(screen.getByRole('tab', { name: /Knob/ }));
    const after = frameOf(key);
    act_();
    expect(storedTabs().active).toBe(key);
    expect(frameOf(key)).toBe(after);
    expect(stored(key)?.query).toBe(query + added);
  });

  it('gives the channel a tab of its own while the tool has not reported', async () => {
    await openWith({ [key]: recorded(null) });
    const before = frameOf(key);
    act_();
    expect(stored(key)).toEqual(recorded(null));
    expect(frameOf(key)).toBe(before);
    const own = tool === 'trace' ? `pv=${NEW}&range=-1h` : `x=${PICKED_X}&y=${NEW}`;
    expect(stored(toolKey(tool, 2))?.query).toBe(own);
    expect(params(toolKey(tool, 2)).has('fromrecord')).toBe(false);
  });

  it('changes nothing and says so when there is no room', async () => {
    const pvKey = tool === 'trace' ? 'pv' : 'y';
    const full = `x=${PICKED_X}&${Array.from({ length: 12 }, (__, i) => `${pvKey}=P${i}`).join('&')}&range=-1h`;
    await openWith({ [key]: recorded(full) });
    const before = frameOf(key);
    act_();
    expect(await screen.findByText(new RegExp(`no room for ${NEW}.*nothing added`))).toBeTruthy();
    expect(stored(key)).toEqual(recorded(full));
    expect(frameOf(key)).toBe(before);
  });
});

describe('a channel plotted on a tab without a record', () => {
  it.each([
    ['plot', 'trace', () => press('plot'), 'pv=A&range=-6h&grid=0', `pv=${NEW}&range=-6h`],
    ['add', 'trace', () => press('add'), 'pv=A&range=-6h', `pv=A&range=-6h&pv=${NEW}`],
    ['Y, same X', 'correlation', plotY, `x=${PICKED_X}&y=A`, `x=${PICKED_X}&y=A&y=${NEW}`],
    ['Y, other X', 'correlation', plotY, 'x=OLD&y=A&fit=0', `x=${PICKED_X}&y=${NEW}`],
  ])('is plotted as before: %s', async (_, tool, road, query, after) => {
    const key = toolKey(tool);
    await openWith({ [key]: { query } });
    road();
    expect(stored(key)).toEqual({ query: after });
    expect(params(key).has('fromrecord')).toBe(false);
  });

  it('starts from the default query when the tab has none', async () => {
    await openWith({ '@trace': { query: null } });
    press('add');
    expect(stored('@trace')?.query).toBe(`${DEFAULTS.trace}&pv=${NEW}`);
  });
});

it.each([
  ['Plot history', 'plot'],
  ['Add to history plot', 'add'],
])('%s adds the channel to the plot in front', async (_, button) => {
  const query = (second: string) =>
    `pv=A&range=-1h&plots={%22v%22:1,%22plots%22:[{%22range%22:%22-6h%22,%22pvs%22:[${second}]}]}&view=tabs&active=1`;
  await openWith({ '@trace': recorded(query('%22B%22')) });
  press(button);
  const after = query(`%22B%22,%22${NEW}%22`);
  expect(stored('@trace')).toEqual({ query: after, record: RECORD });
  expect(framed('@trace').join('&')).toBe(decodeURIComponent(after));
});

it('plots a Y against another X beside the recorded data', async () => {
  await openWith({ '@correlation': recorded('x=OLD&fit=0') });
  plotY();
  expect(stored('@correlation')).toMatchObject({
    query: `x=${PICKED_X}&fit=0&y=${NEW}`,
    record: RECORD,
  });
});

it('adds all channels of a device or none', async () => {
  await openWith({ '@trace': recorded('pv=A&range=-1h') });
  press('plot many');
  expect(await screen.findByText(/no room for 12 PVs \(at most 12\); nothing added/)).toBeTruthy();
  expect(stored('@trace')).toEqual(recorded('pv=A&range=-1h'));
});

describe('another view', () => {
  it('the plot dialog replaces what the tab shows, its record too', async () => {
    await openWith({ '@trace': recorded('pv=A&range=-6h&grid=0') });
    fireEvent.click(await screen.findByRole('button', { name: 'More' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Plot in Data Browser' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Plot 1 PV' }));
    await waitFor(() => expect(storedTabs().active).toBe('@trace'));
    expect(stored('@trace')).toEqual({ query: `pv=${NEW}&range=-6h` });
    expect(params('@trace').has('fromrecord')).toBe(false);
  });

  it.each(['trace', 'correlation', 'waveform'])(
    'a saved view loaded into a %s tab drops its record',
    async (tool) => {
      const query = `${tool === 'correlation' ? 'x=X&y' : 'pv'}=SAVED`;
      views = [{ id: 'mine', name: 'My view', kind: tool, query }];
      const key = toolKey(tool);
      const others = Array.from({ length: MAX_TOOL_INSTANCES - 1 }, (_, i) => [
        toolKey(tool, i + 2),
        { query: 'pv=O' },
      ]);
      await openWith({ [key]: recorded('pv=A&snap=1'), ...Object.fromEntries(others) });
      fireEvent.click(
        await within(screen.getByRole('navigation', { name: 'Screens' })).findByText('My view')
      );
      expect(stored(key)).toEqual({ query, view: 'mine' });
      expect(params(key).has('fromrecord')).toBe(false);
    }
  );

  it('a view another tool frame asks for at the cap drops it too', async () => {
    const others = Array.from({ length: MAX_TOOL_INSTANCES - 1 }, (_, i) => [
      toolKey('waveform', i + 2),
      { query: 'pv=O' },
    ]);
    await openWith({ '@waveform': recorded('snap=1'), ...Object.fromEntries(others) });
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'canopy:trace-open', tool: 'waveform', query: 'pv=B' },
          origin: window.location.origin,
          source: frameOf('@waveform/2').contentWindow,
        })
      );
    });
    expect(stored('@waveform')).toEqual({ query: 'pv=B' });
  });
});

describe.each(['trace', 'correlation', 'waveform'])(
  'a %s tab with a record and no query',
  (tool) => {
    const key = toolKey(tool);

    it('loads its frame without the default query', async () => {
      await openWith({ [key]: recorded(null), [toolKey(tool, 2)]: { query: null } });
      expect([...params(key).keys()].sort()).toEqual(['embedded', 'fromrecord', 'theme']);
      expect(params(key).get('fromrecord')).toBe('1');
      expect(framed(toolKey(tool, 2)).join('&')).toBe(DEFAULTS[tool]);
    });

    it('is blank in the state document', async () => {
      await openWith({ [key]: recorded(null), [toolKey(tool, 2)]: { query: null } });
      const { instances } = sync.state!() as { instances: Record<string, { query: string }> };
      expect(instances[key]?.query).toBe('');
      expect(instances[toolKey(tool, 2)]?.query).toBe(DEFAULTS[tool]);
      expect(stored(key)?.query).toBeNull();
    });
  }
);
