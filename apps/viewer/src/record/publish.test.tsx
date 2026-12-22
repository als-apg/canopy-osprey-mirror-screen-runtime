// window.__canopy.screenRecord answers for the active screen: the one screen
// of a single-screen page, the focused tile's showing tab in the workspace.
// One build gives `full` and `inline`; `origin` defaults to `window`; a tool
// tab and a failed screen answer null, a loading screen an unfinished record.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DISCONNECTED_PV, LocalPVService } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { warnOnlyActionHost } from '@slaclab/canopy-screen-runtime';
import type { ScreenRecord } from '@slaclab/canopy-screen-runtime';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import '../test/memoryStorage.js';
import type { Manifest } from '../api.js';
import { ScreenPage } from '../pages/ScreenPage.js';
import { resetScreenDocuments } from '../screenDocuments.js';
import { ServicesContext } from '../services.js';
import type { ViewerServices } from '../services.js';
import { SharedManifestContext } from '../useManifestPoll.js';
import { MountedScreen } from '../workspace/mountSet.js';
import type { RecordSource } from './publish.js';
import { provideRecord, publishScreenRecord, RECORD_MAX_BYTES, screenRecord } from './publish.js';

const BASE = 'http://host/drafts';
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

function doc(id: string, pv: string) {
  return {
    schemaVersion: '1.1',
    kind: 'screen',
    id,
    metadata: { title: id, source: { type: 'hand-authored' }, size: { width: 200, height: 50 } },
    macros: [],
    root: {
      id: 'value',
      type: 'pv-label',
      props: { pv },
      geometry: { x: 0, y: 0, width: 200, height: 20 },
    },
  };
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

/** Requests for a screen document, held back until released. */
let held: Map<string, Array<(response: Response) => void>>;
let listeners: Map<string, Set<PVListener>>;
let snapshots: Map<string, PVData>;
let services: ViewerServices;

function deliver(pvName: string, data: PVData): void {
  snapshots.set(pvName, data);
  for (const listener of [...(listeners.get(pvName) ?? [])]) listener(data);
}
const VALUE: PVData = { ...DISCONNECTED_PV, value: 7, displayValue: '7', connected: true };

beforeAll(() => registerBuiltinWidgets());

beforeEach(() => {
  delete window.__canopy;
  resetScreenDocuments();
  held = new Map();
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const id = /\/screens\/(\w+)\.screen\.json/.exec(String(input))?.[1] ?? '';
      return new Promise<Response>((release) => {
        held.set(id, [...(held.get(id) ?? []), release]);
      });
    })
  );
  listeners = new Map();
  snapshots = new Map();
  const pv: PVService = {
    subscribe(pvName, listener) {
      const set = listeners.get(pvName) ?? new Set();
      listeners.set(pvName, set);
      set.add(listener);
      return () => set.delete(listener);
    },
    put: () => {},
    getSnapshot: (pvName) => snapshots.get(pvName),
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
  delete window.__canopy;
});

function providers(children: React.ReactNode) {
  return (
    <ServicesContext.Provider value={services}>
      <SharedManifestContext.Provider value={{ base: BASE, manifest: MANIFEST }}>
        <MemoryRouter>{children}</MemoryRouter>
      </SharedManifestContext.Provider>
    </ServicesContext.Provider>
  );
}

function page(id: string) {
  return providers(
    <ScreenPage screensBaseUrl={BASE} chrome={false} category="drafts" id={id} active />
  );
}

const noop = () => {};
/** A workspace's mounted tabs, `focused` the focused tile's showing one. */
function workspace(keys: readonly string[], focused: string) {
  return providers(
    <>
      {keys.map((key) => (
        <MountedScreen
          key={key}
          screensBaseUrl={BASE}
          tab={key}
          showing
          focused={key === focused}
          onTitle={noop}
          onZoom={noop}
          onScreen={noop}
          onDrop={noop}
          hostFor={() => warnOnlyActionHost}
        />
      ))}
    </>
  );
}

async function answer(id: string, response: Response): Promise<void> {
  await vi.waitFor(() => expect(held.get(id)?.length ?? 0).toBeGreaterThan(0));
  await act(async () => held.get(id)!.shift()!(response));
}
/** Long enough for the embed quiet period and the frames after it. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 200)));

/** The page's answer, read the way a headless consumer reads it. */
function read(
  options?: Parameters<NonNullable<NonNullable<Window['__canopy']>['screenRecord']>>[0]
) {
  const call = window.__canopy?.screenRecord;
  expect(call).toBeTypeOf('function');
  return call!(options);
}
function full(options?: Parameters<typeof read>[0]): ScreenRecord {
  const texts = read(options);
  expect(texts).not.toBeNull();
  return JSON.parse(texts!.full) as ScreenRecord;
}

async function drawn(id: string, pv: string): Promise<void> {
  await answer(id, json(doc(id, pv)));
  await settle();
  await act(async () => deliver(pv, VALUE));
  await vi.waitFor(() => expect(window.__canopy?.screenStatus).toBe('drawn'));
}

describe('screenRecord on a single-screen page', () => {
  it('answers an unfinished record without widgets while the screen loads', async () => {
    render(page('panel'));
    const record = full();
    expect(record.status).toBe('unfinished');
    expect(record.widgets).toEqual([]);
    expect(record.screen).toMatchObject({ category: 'drafts', id: 'panel', title: null });
  });

  it('answers for its screen once drawn', async () => {
    render(page('panel'));
    await drawn('panel', 'DEV:VALUE');
    const record = full();
    expect(record).toMatchObject({
      format: 'canopy-screen-record',
      version: 1,
      origin: 'window',
      status: 'drawn',
      valueSource: 'mock',
      target: null,
      truncated: null,
    });
    expect(record.screen).toMatchObject({ category: 'drafts', id: 'panel', rev: 'rev-panel' });
    expect(record.widgets.map((w) => w.key)).toEqual(['#value']);
    expect(record.widgets[0]!.channels[0]).toMatchObject({
      name: 'DEV:VALUE',
      connected: true,
      raw: 7,
    });
  });

  it('cuts full and inline from one build', async () => {
    render(page('panel'));
    await drawn('panel', 'DEV:VALUE');
    const whole = read()!.full;
    const inlineBytes = new TextEncoder().encode(whole).length - 1;
    const texts = read({ inlineBytes })!;
    const fullRecord = JSON.parse(texts.full) as ScreenRecord;
    const inlineRecord = JSON.parse(texts.inline!) as ScreenRecord;
    expect(fullRecord.truncated).toBeNull();
    expect(inlineRecord.truncated?.maxBytes).toBe(inlineBytes);
    expect(new TextEncoder().encode(texts.inline!).length).toBeLessThanOrEqual(inlineBytes);
    // The same build: one capture time.
    expect(inlineRecord.capturedAt).toBe(fullRecord.capturedAt);
    // No inline cut unless one is asked for.
    expect(read()).not.toHaveProperty('inline');
  });

  it('cuts full to maxBytes', async () => {
    render(page('panel'));
    await drawn('panel', 'DEV:VALUE');
    const maxBytes = new TextEncoder().encode(read()!.full).length - 1;
    expect(full({ maxBytes }).truncated?.maxBytes).toBe(maxBytes);
  });

  it('records the origin it is given', async () => {
    render(page('panel'));
    await drawn('panel', 'DEV:VALUE');
    expect(full().origin).toBe('window');
    expect(full({ origin: 'headless' }).origin).toBe('headless');
  });

  it('answers null for a screen that failed to load', async () => {
    render(page('panel'));
    await answer('panel', new Response('{}', { status: 404, statusText: 'Not Found' }));
    await vi.waitFor(() => expect(window.__canopy?.screenStatus).toBe('failed'));
    expect(read()).toBeNull();
  });

  it('answers null for a screen that crashed while rendering', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(page('panel'));
    await answer('panel', json({ ...doc('panel', 'DEV:VALUE'), root: null }));
    await vi.waitFor(() => expect(window.__canopy?.screenStatus).toBe('failed'));
    expect(read()).toBeNull();
    error.mockRestore();
  });

  it('answers null once the page is gone', async () => {
    const view = render(page('panel'));
    expect(read()).not.toBeNull();
    view.unmount();
    expect(read()).toBeNull();
  });
});

describe('screenRecord on a workspace page', () => {
  it("answers for the focused tile's showing tab", async () => {
    const view = render(workspace(['drafts/panel', 'drafts/other'], 'drafts/other'));
    await answer('panel', json(doc('panel', 'DEV:VALUE')));
    await drawn('other', 'DEV:OTHER');
    expect(full().screen.id).toBe('other');

    view.rerender(workspace(['drafts/panel', 'drafts/other'], 'drafts/panel'));
    await act(async () => deliver('DEV:VALUE', VALUE));
    await vi.waitFor(() => expect(full().status).toBe('drawn'));
    expect(full().screen.id).toBe('panel');
    expect(full().widgets[0]!.channels[0]!.name).toBe('DEV:VALUE');
  });

  it('answers null while the focused tab is a tool tab', async () => {
    const view = render(workspace(['drafts/panel', '@trace'], 'drafts/panel'));
    await drawn('panel', 'DEV:VALUE');
    expect(read()).not.toBeNull();
    view.rerender(workspace(['drafts/panel', '@trace'], '@trace'));
    expect(read()).toBeNull();
  });
});

describe('screenRecord itself', () => {
  const NOW = new Date('2026-12-21T12:00:00.000Z');
  const source: RecordSource = () => ({
    screenStatus: 'drawn',
    valueSource: 'mock',
    badge: null,
    screen: { category: 'drafts', id: 'x', rev: null, macros: {}, document: null },
    nodes: [],
    channel: () => undefined,
    baseline: () => undefined,
    openedAt: '2026-12-21T11:00:00.000Z',
    writes: [
      {
        time: '2026-12-21T11:30:00.000Z',
        channel: 'DEV:SET',
        old: 1,
        value: 2,
        outcome: 'confirmed',
        via: null,
      },
    ],
  });

  it('answers null with no provider', () => {
    expect(screenRecord()).toBeNull();
  });

  it('builds once for both cuts', () => {
    const counted = vi.fn(source);
    const drop = provideRecord(counted);
    try {
      const texts = screenRecord({ inlineBytes: 200 }, () => NOW)!;
      expect(counted).toHaveBeenCalledTimes(1);
      const inline = JSON.parse(texts.inline!) as ScreenRecord;
      expect(inline.truncated?.maxBytes).toBe(200);
      expect((JSON.parse(texts.full) as ScreenRecord).truncated).toBeNull();
    } finally {
      drop();
    }
  });

  it('defaults to the window origin, which keeps the writes; a headless read has none', () => {
    const drop = provideRecord(source);
    try {
      const window = JSON.parse(screenRecord({}, () => NOW)!.full) as ScreenRecord;
      expect(window.origin).toBe('window');
      expect(window.writes).toHaveLength(1);
      const headless = JSON.parse(
        screenRecord({ origin: 'headless' }, () => NOW)!.full
      ) as ScreenRecord;
      expect(headless.origin).toBe('headless');
      expect(headless.writes).toEqual([]);
      expect(headless.capturedAt).toBe(NOW.toISOString());
    } finally {
      drop();
    }
  });

  it('keeps the newer provider when an older one is dropped', () => {
    const dropOld = provideRecord(() => null);
    const dropNew = provideRecord(source);
    dropOld();
    expect(screenRecord()).not.toBeNull();
    dropNew();
    expect(screenRecord()).toBeNull();
  });

  it('refuses a limit that is not a positive integer', () => {
    expect(() => screenRecord({ maxBytes: 0 })).toThrow(RangeError);
    expect(() => screenRecord({ inlineBytes: 1.5 })).toThrow(RangeError);
  });

  it('defaults full to 1 MiB and is published beside the status fields', () => {
    expect(RECORD_MAX_BYTES).toBe(1048576);
    window.__canopy = { pvStatus: 'mock' };
    publishScreenRecord();
    expect(window.__canopy).toEqual({ pvStatus: 'mock', screenRecord });
  });
});
