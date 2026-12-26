// A screen's own reload (reload_display): the page re-reads the document and
// remounts it with the macros it was given plus the replaced ones, held in
// memory: the URL and the tab keep what the caller passed, the held macros go
// when the screen or the tab changes, and only this reload starts the screen
// with fresh local channels (the operator's reload keeps them).

import '../test/memoryStorage.js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { DISCONNECTED_PV, LocalPVService, MockPVService } from '@slaclab/canopy-client';
import type { PVService } from '@slaclab/canopy-client';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import { ActionHostContext, warnOnlyActionHost } from '@slaclab/canopy-screen-runtime';
import type { ActionHost, ScreenRecord } from '@slaclab/canopy-screen-runtime';
import { ScreenPage } from './ScreenPage.js';
import { ServicesContext } from '../services.js';
import type { ViewerServices } from '../services.js';
import type { ScreenTarget } from '../screenActions/types.js';
import { screenRecord, screenRecordOf } from '../record/publish.js';
import type { WriteBackend } from '../writeGate/gate.js';

function entry(id: string) {
  return {
    id,
    kind: 'ir',
    title: id,
    category: 'examples',
    path: `screens/examples/${id}.screen.json`,
    macros: [],
    tags: [],
    schemaVersion: '1.1',
  };
}

function doc(id: string) {
  return {
    schemaVersion: '1.1',
    kind: 'screen',
    id,
    metadata: { title: id, source: { type: 'hand-authored' }, size: { width: 300, height: 100 } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 300, height: 100 },
      children: [
        {
          id: 'name',
          type: 'text-label',
          props: { text: `${id} name $(NAME)` },
          geometry: { x: 0, y: 0, width: 200, height: 20 },
        },
        {
          id: 'print',
          type: 'regular-button',
          props: { label: 'Print me', actions: [{ type: 'print_display' }] },
          geometry: { x: 100, y: 30, width: 60, height: 30 },
        },
        {
          id: 'max',
          type: 'regular-button',
          props: { label: 'Max me', actions: [{ type: 'maximize_display' }] },
          geometry: { x: 160, y: 30, width: 60, height: 30 },
        },
        {
          id: 'full',
          type: 'regular-button',
          props: { label: 'Full me', actions: [{ type: 'maximize_display', fullScreen: true }] },
          geometry: { x: 220, y: 30, width: 60, height: 30 },
        },
        {
          // A chooser waiting for a reload_display: its choice is the
          // replaced value the screen's own reload takes.
          id: 'mc',
          type: 'macro-chooser',
          props: {
            macroName: 'NAME',
            entry: 'list',
            choices: ['', 'hello', 'hello again'],
            reloadOnChange: false,
            addsMissingMacro: false,
          },
          geometry: { x: 0, y: 70, width: 160, height: 24 },
        },
        {
          id: 'reload',
          type: 'regular-button',
          props: { label: 'Reload me', actions: [{ type: 'reload_display' }] },
          geometry: { x: 0, y: 30, width: 100, height: 30 },
        },
        {
          id: 'machine',
          type: 'pv-label',
          props: { pv: 'DEV:$(NAME)' },
          geometry: { x: 200, y: 0, width: 100, height: 20 },
        },
        {
          id: 'set',
          type: 'regular-button',
          props: {
            label: 'Set me',
            actions: [{ type: 'write_pv', pvName: 'DEV:SET', value: 5 }],
          },
          geometry: { x: 200, y: 70, width: 60, height: 24 },
        },
        {
          id: 'reload-set',
          type: 'regular-button',
          props: {
            label: 'Reload and set',
            actions: [
              { type: 'reload_display' },
              { type: 'write_pv', pvName: 'DEV:SET', value: 6 },
            ],
          },
          geometry: { x: 200, y: 40, width: 60, height: 24 },
        },
      ],
    },
  };
}

/** A screen of two tab containers with the same pages: one on its headers alone, one on a channel too. */
function tabbedDoc() {
  const container = (id: string, x: number, extra: object) => ({
    id,
    type: 'tabs',
    props: { tabs: [`${id} 0`, `${id} 1`, `${id} 2`], activeTab: 1, ...extra },
    geometry: { x, y: 0, width: 140, height: 60 },
    children: [0, 1, 2].map((i) => ({
      id: `${id}-${i}`,
      type: 'group',
      props: {},
      geometry: { x, y: 30, width: 140, height: 30 },
      children: [],
    })),
  });
  const reload = doc('tabbed').root.children.find((node) => node.id === 'reload')!;
  const base = doc('tabbed');
  return {
    ...base,
    root: {
      ...base.root,
      children: [
        container('plain', 0, {}),
        container('followed', 150, {
          pageChannel: { channel: 'DEV:PAGE', trigger: 'rise' },
        }),
        reload,
      ],
    },
  };
}

let fetchMock: ReturnType<typeof vi.fn>;
let services: ViewerServices;
let scopes: number;

beforeAll(() => {
  registerBuiltinWidgets();
});

beforeEach(() => {
  const routes: Record<string, unknown> = {
    '/manifest.json': { screens: [entry('pv'), entry('other'), entry('tabbed')] },
    '/screens/examples/pv.screen.json': doc('pv'),
    '/screens/examples/other.screen.json': doc('other'),
    '/screens/examples/tabbed.screen.json': tabbedDoc(),
  };
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    for (const [suffix, data] of Object.entries(routes)) {
      if (url.split('?')[0]!.endsWith(suffix))
        return new Response(JSON.stringify(data), { status: 200 });
    }
    return new Response('{}', { status: 404, statusText: 'Not Found' });
  });
  vi.stubGlobal('fetch', fetchMock);
  const pv = new MockPVService();
  pv.connect();
  const locals = new LocalPVService();
  locals.connect();
  scopes = 0;
  services = {
    pv,
    formulas: null,
    locals,
    screenScope: () => {
      scopes += 1;
      return { pv, formulas: null, locals };
    },
  };
});

afterEach(() => {
  cleanup();
  delete (HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen;
  services.pv.disconnect();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The host the page sits in. */
let outer: ActionHost;
beforeEach(() => {
  outer = { ...warnOnlyActionHost };
});

/** Choose `hello again` in the screen's chooser: the top screen's replaced value. */
function chooseHelloAgain() {
  const select = document.querySelector<HTMLSelectElement>('[data-node-id="mc"] select')!;
  fireEvent.change(select, { target: { value: '2' } });
}

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
}

interface Shown {
  id?: string;
  showing?: boolean;
  onScreen?: (target: ScreenTarget | null) => void;
}

function page({ id = 'pv', showing = true, onScreen }: Shown) {
  return (
    <ServicesContext.Provider value={services}>
      <MemoryRouter initialEntries={['/s/examples/pv?NAME=hello']}>
        <ActionHostContext.Provider value={outer}>
          <ScreenPage
            screensBaseUrl={window.location.origin}
            chrome={false}
            category="examples"
            id={id}
            macros={{ NAME: 'hello' }}
            tabKey={`examples/${id}?NAME=hello`}
            showing={showing}
            onScreen={onScreen}
          />
        </ActionHostContext.Provider>
        <Where />
      </MemoryRouter>
    </ServicesContext.Provider>
  );
}

const docFetches = (id: string) =>
  fetchMock.mock.calls.filter(([input]) => String(input).includes(`/${id}.screen.json`)).length;

describe('ScreenPage reload_display', () => {
  it('remounts with a replaced value holding a space; the URL and the tab keep the given ones', async () => {
    const targets: (ScreenTarget | null)[] = [];
    render(page({ onScreen: (t) => targets.push(t) }));
    await screen.findByText('pv name hello');
    const before = docFetches('pv');
    chooseHelloAgain();
    fireEvent.click(screen.getByRole('button', { name: 'Reload me' }));
    expect(await screen.findByText('pv name hello again')).toBeTruthy();
    expect(docFetches('pv')).toBeGreaterThan(before);
    expect(screen.getByTestId('where').textContent).toBe('/s/examples/pv?NAME=hello');
    // What the tab keeps (its entry's macros) is what the caller passed.
    expect(targets.filter((t) => t !== null).at(-1)?.macros).toEqual({ NAME: 'hello' });
  });

  it('a second reload keeps the held values and adds the new replaced ones', async () => {
    render(page({}));
    await screen.findByText('pv name hello');
    chooseHelloAgain();
    fireEvent.click(screen.getByRole('button', { name: 'Reload me' }));
    await screen.findByText('pv name hello again');
    fireEvent.click(screen.getByRole('button', { name: 'Reload me' }));
    await waitFor(() => expect(docFetches('pv')).toBeGreaterThanOrEqual(3));
    expect(await screen.findByText('pv name hello again')).toBeTruthy();
  });

  it('another screen and back drops the held values', async () => {
    const view = render(page({}));
    await screen.findByText('pv name hello');
    chooseHelloAgain();
    fireEvent.click(screen.getByRole('button', { name: 'Reload me' }));
    await screen.findByText('pv name hello again');
    view.rerender(page({ id: 'other' }));
    await screen.findByText('other name hello');
    view.rerender(page({}));
    expect(await screen.findByText('pv name hello')).toBeTruthy();
  });

  it('a tab that stops showing drops the held values', async () => {
    const view = render(page({}));
    await screen.findByText('pv name hello');
    chooseHelloAgain();
    fireEvent.click(screen.getByRole('button', { name: 'Reload me' }));
    await screen.findByText('pv name hello again');
    view.rerender(page({ showing: false }));
    view.rerender(page({ showing: true }));
    expect(await screen.findByText('pv name hello')).toBeTruthy();
  });

  it('starts with fresh local channels; the operator reload keeps them', async () => {
    let target: ScreenTarget | null = null;
    render(
      page({
        onScreen: (t) => {
          target = t;
        },
      })
    );
    await screen.findByText('pv name hello');
    await waitFor(() => expect(target).not.toBeNull());
    expect(scopes).toBe(1);
    const fetched = docFetches('pv');
    act(() => {
      (target as ScreenTarget | null)?.reload?.();
    });
    await waitFor(() => expect(docFetches('pv')).toBeGreaterThan(fetched));
    await screen.findByText('pv name hello');
    expect(scopes).toBe(1);
    chooseHelloAgain();
    fireEvent.click(screen.getByRole('button', { name: 'Reload me' }));
    await screen.findByText('pv name hello again');
    expect(scopes).toBe(2);
  });
});

describe('the pages of a tab container over a reload', () => {
  const selected = () =>
    screen
      .getAllByRole('tab')
      .filter((tab) => tab.getAttribute('aria-selected') === 'true')
      .map((tab) => tab.textContent);

  it.each(['operator', 'screen'])('start on activeTab after a reload by the %s', async (by) => {
    let target: ScreenTarget | null = null;
    render(
      page({
        id: 'tabbed',
        onScreen: (t) => {
          target = t;
        },
      })
    );
    fireEvent.click(await screen.findByRole('tab', { name: 'plain 2' }));
    fireEvent.click(screen.getByRole('tab', { name: 'followed 2' }));
    expect(selected()).toEqual(['plain 2', 'followed 2']);
    await waitFor(() => expect(target).not.toBeNull());
    if (by === 'operator') act(() => (target as ScreenTarget | null)?.reload?.());
    else fireEvent.click(screen.getByRole('button', { name: 'Reload me' }));
    await waitFor(() => expect(selected()).toEqual(['plain 1', 'followed 1']));
  });
});

describe('the screen record over a reload', () => {
  const GIVEN = { category: 'examples', id: 'pv', macros: { NAME: 'hello' } };
  let value: number;
  let submitted: number;
  let answer: () => Promise<void>;

  /** Machine channels that hold `value`, and a backend that confirms every write. */
  beforeEach(() => {
    value = 1;
    submitted = 0;
    answer = () => Promise.resolve();
    const data = () => ({
      ...DISCONNECTED_PV,
      value,
      displayValue: String(value),
      connected: true,
    });
    const machine: PVService = {
      subscribe: (_name, listener) => {
        listener(data());
        return () => {};
      },
      getSnapshot: data,
      put: () => {},
      connect: () => {},
      disconnect: () => {},
      isConnected: true,
    };
    const writes: WriteBackend = {
      heartbeat: () => ({ seen: true, binding: 'va@1' }),
      linkUp: () => true,
      submit: async () => {
        submitted += 1;
        await answer();
        return {
          outcome: 'confirmed',
          row: 'confirmed',
          code: null,
          status: null,
          detail: 'written',
          coalesced: false,
        };
      },
      onHeartbeat: () => () => {},
      confirmWrites: () => false,
      machineLabel: () => null,
      currentValue: () => value,
      writes: () => ({ writes: null, seen: false }),
    };
    const { locals } = services;
    services = {
      ...services,
      writes,
      screenScope: () => ({ pv: machine, formulas: null, locals }),
    };
  });

  const parsed = (text: string | null | undefined) => JSON.parse(text!) as ScreenRecord;
  const record = () => parsed(screenRecord()?.full);
  const opened = (r: ScreenRecord) => {
    const [channel] = r.widgets.find((w) => w.key === '#machine')!.channels;
    return [channel!.name, channel!.opened, channel!.raw];
  };
  async function write(): Promise<void> {
    const before = submitted;
    fireEvent.click(screen.getByRole('button', { name: 'Set me' }));
    await waitFor(() => expect(submitted).toBe(before + 1));
  }
  const drawn = (text: string) =>
    waitFor(() => {
      expect(screen.queryByText(text)).not.toBeNull();
      expect(record().status).toBe('drawn');
    });
  /** A clock that moves between what the test does. */
  const later = () => act(() => new Promise((resolve) => setTimeout(resolve, 5)));

  it('the operator reload keeps the macros, the opening and the writes', async () => {
    let target: ScreenTarget | null = null;
    render(
      page({
        onScreen: (t) => {
          target = t;
        },
      })
    );
    await drawn('pv name hello');
    await write();
    await waitFor(() => expect(record().writes).toHaveLength(1));
    const before = record();
    value = 2;
    const fetched = docFetches('pv');
    await later();
    act(() => (target as ScreenTarget | null)?.reload?.());
    await waitFor(() => expect(docFetches('pv')).toBeGreaterThan(fetched));
    await later();
    await drawn('pv name hello');
    const after = record();
    expect(after.screen.macros).toEqual({ NAME: 'hello' });
    expect(after.openedAt).toBe(before.openedAt);
    expect(opened(after)).toEqual(['DEV:hello', 1, 2]);
    expect(after.writes).toEqual(before.writes);
  });

  it("the screen's own reload starts a record of the screen it draws now", async () => {
    render(page({}));
    await drawn('pv name hello');
    await write();
    await waitFor(() => expect(record().writes).toHaveLength(1));
    const before = record();
    value = 2;
    await later();
    chooseHelloAgain();
    fireEvent.click(screen.getByRole('button', { name: 'Reload me' }));
    await drawn('pv name hello again');
    const after = record();
    expect(after.screen.macros).toEqual({ NAME: 'hello again' });
    expect(Date.parse(after.openedAt)).toBeGreaterThan(Date.parse(before.openedAt));
    expect(opened(after)).toEqual(['DEV:hello again', 2, 2]);
    expect(after.writes).toEqual([]);
    await write();
    await waitFor(() => expect(record().writes).toHaveLength(1));
    expect(Date.parse(record().writes[0]!.at)).toBeGreaterThanOrEqual(Date.parse(after.openedAt));
  });

  it('a write sent before the reload and answered after it is not listed', async () => {
    render(page({}));
    await drawn('pv name hello');
    let release = () => {};
    answer = () => new Promise((resolve) => (release = resolve));
    await write();
    await later();
    chooseHelloAgain();
    fireEvent.click(screen.getByRole('button', { name: 'Reload me' }));
    await drawn('pv name hello again');
    await act(async () => release());
    await later();
    expect(record().writes).toEqual([]);
  });

  it('a write sent after the reload of the same press is listed, whatever the clock says', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-21T12:00:00.000Z') });
    render(page({}));
    await drawn('pv name hello');
    await write();
    await waitFor(() => expect(record().writes).toHaveLength(1));
    const { openedAt } = record();
    // The page draws the reload a moment after the write was sent.
    answer = async () => {
      vi.setSystemTime(Date.now() + 1000);
    };
    chooseHelloAgain();
    fireEvent.click(screen.getByRole('button', { name: 'Reload and set' }));
    await drawn('pv name hello again');
    await waitFor(() => expect(submitted).toBe(2));
    expect(record().openedAt).not.toBe(openedAt);
    await waitFor(() => expect(record().writes.map((w) => w.new)).toEqual([6]));
  });

  it('a clock set back hides no write', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-21T12:00:00.000Z') });
    render(page({}));
    await drawn('pv name hello');
    vi.setSystemTime(Date.parse('2026-12-21T11:00:00.000Z'));
    await write();
    await waitFor(() => expect(record().writes).toHaveLength(1));
    // Nor does a clock set back over a reload bring back a write sent before it.
    vi.setSystemTime(Date.parse('2026-12-21T10:00:00.000Z'));
    chooseHelloAgain();
    fireEvent.click(screen.getByRole('button', { name: 'Reload me' }));
    await drawn('pv name hello again');
    expect(record().writes).toEqual([]);
    vi.setSystemTime(Date.parse('2026-12-21T09:00:00.000Z'));
    await write();
    await waitFor(() => expect(record().writes).toHaveLength(1));
    expect(record().writes[0]!.at).toBe('2026-12-21T09:00:00.000Z');
  });

  it('is found by the macros the screen was given, also after its own reload', async () => {
    render(page({}));
    await drawn('pv name hello');
    chooseHelloAgain();
    fireEvent.click(screen.getByRole('button', { name: 'Reload me' }));
    await drawn('pv name hello again');
    const found = parsed(screenRecordOf(GIVEN));
    expect({ ...found, capturedAt: '' }).toEqual({ ...record(), capturedAt: '' });
    expect(found.screen.macros).toEqual({ NAME: 'hello again' });
    expect(screenRecordOf({ ...GIVEN, macros: { NAME: 'hello again' } })).toBeNull();
  });
});

describe('ScreenPage print_display and maximize_display', () => {
  it('prints the screen', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    render(page({}));
    await screen.findByText('pv name hello');
    fireEvent.click(screen.getByRole('button', { name: 'Print me' }));
    await waitFor(() => expect(print).toHaveBeenCalledOnce());
  });

  it("maximizes the host's tile, and asks for full screen with fullScreen", async () => {
    const maximize = vi.fn();
    outer = { ...outer, maximize };
    const full = vi.fn(() => Promise.resolve());
    HTMLElement.prototype.requestFullscreen = full;
    render(page({}));
    await screen.findByText('pv name hello');
    fireEvent.click(screen.getByRole('button', { name: 'Max me' }));
    await waitFor(() => expect(maximize).toHaveBeenCalledWith(false));
    expect(full).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Full me' }));
    await waitFor(() => expect(full).toHaveBeenCalledOnce());
    expect(maximize).toHaveBeenCalledOnce();
  });

  it('without a tile, maximize asks for full screen', async () => {
    const full = vi.fn(() => Promise.resolve());
    HTMLElement.prototype.requestFullscreen = full;
    render(page({}));
    await screen.findByText('pv name hello');
    fireEvent.click(screen.getByRole('button', { name: 'Max me' }));
    await waitFor(() => expect(full).toHaveBeenCalledOnce());
  });
});
