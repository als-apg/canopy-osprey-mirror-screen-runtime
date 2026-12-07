// ScreenPage publishes window.__canopy.screenStatus for the active screen:
// loading until the document is rendered and every channel has answered,
// drawn after that, failed when the page shows an error panel instead, and
// loading again when the page turns to another screen.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DISCONNECTED_PV, LocalPVService } from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import '../test/memoryStorage.js';
import type { Manifest } from '../api.js';
import { resetScreenDocuments } from '../screenDocuments.js';
import { ServicesContext } from '../services.js';
import type { ViewerServices } from '../services.js';
import { SharedManifestContext } from '../useManifestPoll.js';
import { ScreenPage } from './ScreenPage.js';

const BASE = 'http://host/drafts';
const MANIFEST: Manifest = {
  screens: ['panel', 'other'].map((id) => ({
    id,
    kind: 'ir' as const,
    title: id,
    category: 'drafts',
    path: `screens/${id}.screen.json`,
    rev: '1',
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
/** The PV service: silent until the test delivers a frame. */
let listeners: Map<string, Set<PVListener>>;
let services: ViewerServices;

function deliver(pvName: string, data: PVData): void {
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
  const pv: PVService = {
    subscribe(pvName, listener) {
      const set = listeners.get(pvName) ?? new Set();
      listeners.set(pvName, set);
      set.add(listener);
      return () => set.delete(listener);
    },
    put: () => {},
    getSnapshot: () => undefined,
    connect: () => {},
    disconnect: () => {},
    isConnected: true,
  };
  const locals = new LocalPVService();
  locals.connect();
  services = { pv, formulas: null, locals, screenScope: () => ({ pv, formulas: null, locals }) };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete window.__canopy;
});

function page(id: string, active = true) {
  return (
    <ServicesContext.Provider value={services}>
      <SharedManifestContext.Provider value={{ base: BASE, manifest: MANIFEST }}>
        <MemoryRouter>
          <ScreenPage
            screensBaseUrl={BASE}
            chrome={false}
            category="drafts"
            id={id}
            active={active}
          />
        </MemoryRouter>
      </SharedManifestContext.Provider>
    </ServicesContext.Provider>
  );
}

async function answer(id: string, response: Response): Promise<void> {
  await vi.waitFor(() => expect(held.get(id)?.length ?? 0).toBeGreaterThan(0));
  await act(async () => held.get(id)!.shift()!(response));
}
const status = () => window.__canopy?.screenStatus;
/** Long enough for the embed quiet period and the frames after it. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 200)));

describe('ScreenPage screen status', () => {
  it('is loading until the document is rendered and its channels have answered', async () => {
    render(page('panel'));
    expect(status()).toBe('loading');
    await answer('panel', json(doc('panel', 'DEV:VALUE')));
    await settle();
    // Rendered, but its one channel has said nothing yet.
    expect(screen.getByTestId('screen-root')).toBeTruthy();
    expect(status()).toBe('loading');
    await act(async () => deliver('DEV:VALUE', VALUE));
    await vi.waitFor(() => expect(status()).toBe('drawn'));
  });

  it('is drawn when the channel is reported disconnected', async () => {
    render(page('panel'));
    await answer('panel', json(doc('panel', 'DEV:VALUE')));
    await settle();
    expect(status()).toBe('loading');
    await act(async () => deliver('DEV:VALUE', DISCONNECTED_PV));
    await vi.waitFor(() => expect(status()).toBe('drawn'));
  });

  it('is failed when the document cannot be loaded', async () => {
    render(page('panel'));
    await answer('panel', new Response('{}', { status: 404, statusText: 'Not Found' }));
    await vi.waitFor(() => expect(status()).toBe('failed'));
    expect(screen.getByRole('alert')).toBeTruthy();
    await settle();
    expect(status()).toBe('failed');
  });

  it('is failed when the screen crashes while rendering', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(page('panel'));
    // A root that is no widget node makes the renderer throw.
    await answer('panel', json({ ...doc('panel', 'DEV:VALUE'), root: null }));
    await vi.waitFor(() => expect(status()).toBe('failed'));
    expect(screen.getByRole('alert').textContent).toContain('crashed');
    await settle();
    expect(status()).toBe('failed');
    error.mockRestore();
  });

  it('goes back to loading when the page turns to another screen', async () => {
    const view = render(page('panel'));
    await answer('panel', json(doc('panel', 'DEV:VALUE')));
    await settle();
    await act(async () => deliver('DEV:VALUE', VALUE));
    await vi.waitFor(() => expect(status()).toBe('drawn'));

    view.rerender(page('other'));
    expect(status()).toBe('loading');
    await answer('other', json(doc('other', 'DEV:OTHER')));
    await settle();
    expect(status()).toBe('loading');
    await act(async () => deliver('DEV:OTHER', VALUE));
    await vi.waitFor(() => expect(status()).toBe('drawn'));
  });

  it('publishes nothing for a screen that is not the active one', async () => {
    const view = render(page('panel', false));
    await answer('panel', json(doc('panel', 'DEV:VALUE')));
    await settle();
    await act(async () => deliver('DEV:VALUE', VALUE));
    await settle();
    expect(status()).toBeUndefined();
    // Becoming the active screen publishes the status it already has.
    view.rerender(page('panel', true));
    expect(status()).toBe('drawn');
  });
});
