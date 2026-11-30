// ScreenPage's page row: a screen that states its page (tabs, way up,
// identifier) gets the row above its content; one that states none gets no
// row; and a screen that is opened shows the row while its document is
// still on the way.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocalPVService, MockPVService } from '@slaclab/canopy-client';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import '../test/memoryStorage.js';
import type { Manifest } from '../api.js';
import { resetPages } from '../pageTabs.js';
import { resetScreenDocuments } from '../screenDocuments.js';
import { ServicesContext } from '../services.js';
import type { ViewerServices } from '../services.js';
import { SharedManifestContext } from '../useManifestPoll.js';
import { ScreenPage } from './ScreenPage.js';

const BASE = 'http://host/drafts';
const IDS = ['card/qf1', 'channels/qf1', 'card/plain'] as const;
type Id = (typeof IDS)[number];

const MANIFEST: Manifest = {
  screens: IDS.map((id) => ({
    id,
    kind: 'ir',
    title: id,
    category: 'drafts',
    path: `screens/${id}.screen.json`,
    rev: 'r1',
  })),
};

const TABS = [
  { label: 'Operate', file: '../card/qf1.screen.json' },
  { label: 'Channels', file: '../channels/qf1.screen.json' },
];

const UP = { label: 'Sector 1', file: '../sector/sr01.screen.json' };

/** A document; `tab` names its tab of TABS, `page` adds to what it states. */
function doc(id: Id, text: string, tab?: string, page: Record<string, unknown> = {}) {
  const stated = { ...(tab === undefined ? {} : { tab, tabs: TABS }), ...page };
  return {
    schemaVersion: '1.1',
    kind: 'screen',
    id,
    metadata: { title: id, source: { type: 'hand-authored' }, size: { width: 200, height: 50 } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: Object.keys(stated).length === 0 ? {} : { page: stated },
      geometry: { x: 0, y: 0, width: 200, height: 50 },
      children: [
        {
          id: 'label',
          type: 'text-label',
          props: { text },
          geometry: { x: 0, y: 0, width: 200, height: 20 },
        },
      ],
    },
  };
}

/** The held request for each document, released by the test. */
let requests: Map<Id, (response: Response) => void>;
let services: ViewerServices;

beforeAll(() => registerBuiltinWidgets());

beforeEach(() => {
  resetScreenDocuments();
  resetPages();
  requests = new Map();
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const url = String(input).split('?')[0]!;
      const id = IDS.find((candidate) => url.endsWith(`/screens/${candidate}.screen.json`));
      if (id === undefined) return Promise.resolve(new Response('{}', { status: 404 }));
      return new Promise<Response>((release) => requests.set(id, release));
    })
  );
  const pv = new MockPVService();
  pv.connect();
  const locals = new LocalPVService();
  locals.connect();
  services = { pv, formulas: null, locals, screenScope: () => ({ pv, formulas: null, locals }) };
});

afterEach(() => {
  cleanup();
  services.pv.disconnect();
  vi.unstubAllGlobals();
});

function page(id: Id) {
  return (
    <ServicesContext.Provider value={services}>
      <SharedManifestContext.Provider value={{ base: BASE, manifest: MANIFEST }}>
        <MemoryRouter>
          {/* Keyed as the workspace mounts a tab: another screen is another page. */}
          <ScreenPage key={id} screensBaseUrl={BASE} chrome={false} category="drafts" id={id} />
        </MemoryRouter>
      </SharedManifestContext.Provider>
    </ServicesContext.Provider>
  );
}

async function answer(id: Id, body: unknown): Promise<void> {
  await vi.waitFor(() => expect(requests.has(id)).toBe(true));
  await act(async () => requests.get(id)!(new Response(JSON.stringify(body), { status: 200 })));
}

const tabs = () => screen.queryByRole('navigation', { name: 'Views of this page' });
const row = () => screen.queryByTestId('page-tabs');
const current = () => tabs()?.querySelector('[aria-current="page"]')?.textContent;
const up = () => screen.queryByRole('button', { name: 'Up to Sector 1' });
const chip = () => screen.queryByTestId('page-id');

describe('ScreenPage page row', () => {
  it('shows the tabs a screen names, above its content, with its own marked', async () => {
    const view = render(page('card/qf1'));
    expect(row()).toBeNull();
    await answer('card/qf1', doc('card/qf1', 'controls', 'Operate'));
    expect(await screen.findByText('controls')).toBeTruthy();
    expect(current()).toBe('Operate');
    // A child of the page column, before the content it belongs to.
    const column = view.container.querySelector('.viewer-page')!;
    expect(row()!.parentElement).toBe(column);
    expect(
      row()!.compareDocumentPosition(column.querySelector('main')!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('shows no row for a screen that names no page', async () => {
    render(page('card/plain'));
    await answer('card/plain', doc('card/plain', 'alone'));
    expect(await screen.findByText('alone')).toBeTruthy();
    expect(row()).toBeNull();
  });

  it('keeps the row, with the opened tab marked, while that tab’s document loads', async () => {
    const view = render(page('card/qf1'));
    await answer('card/qf1', doc('card/qf1', 'controls', 'Operate'));
    expect(await screen.findByText('controls')).toBeTruthy();

    view.rerender(page('channels/qf1'));
    // Nothing of the new screen has arrived; the row is there already.
    expect(screen.queryByText('controls')).toBeNull();
    expect(current()).toBe('Channels');

    await answer('channels/qf1', doc('channels/qf1', 'list', 'Channels'));
    expect(await screen.findByText('list')).toBeTruthy();
    expect(current()).toBe('Channels');
  });

  it('shows no row while a screen outside the page loads', async () => {
    const view = render(page('card/qf1'));
    await answer('card/qf1', doc('card/qf1', 'controls', 'Operate'));
    expect(await screen.findByText('controls')).toBeTruthy();

    view.rerender(page('card/plain'));
    expect(row()).toBeNull();
  });

  it('shows the way up and the identifier of a screen with no tabs', async () => {
    render(page('card/plain'));
    await answer('card/plain', doc('card/plain', 'alone', undefined, { id: 'QD1', up: UP }));
    expect(await screen.findByText('alone')).toBeTruthy();
    expect(up()?.textContent).toBe('‹ Sector 1');
    expect(chip()?.textContent).toBe('QD1');
    expect(tabs()).toBeNull();
  });

  it('keeps the way up and the identifier while the next tab’s document loads', async () => {
    const view = render(page('card/qf1'));
    await answer('card/qf1', doc('card/qf1', 'controls', 'Operate', { id: 'QF1', up: UP }));
    expect(await screen.findByText('controls')).toBeTruthy();

    view.rerender(page('channels/qf1'));
    expect(screen.queryByText('controls')).toBeNull();
    expect(up()).not.toBeNull();
    expect(chip()?.textContent).toBe('QF1');
    expect(current()).toBe('Channels');
  });
});
