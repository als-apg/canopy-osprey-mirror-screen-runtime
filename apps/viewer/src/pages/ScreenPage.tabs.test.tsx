// ScreenPage's head: every screen has one above its content, with its title;
// a screen that states its page (tabs, way up, identifier) shows it there;
// and a screen that is opened shows the head of its page while its document
// is still on the way. Notes on the data are not drawn until the head's Notes
// button turns them on, and that choice stays from screen to screen.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocalPVService, MockPVService } from '@slaclab/canopy-client';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import '../test/memoryStorage.js';
import type { Manifest } from '../api.js';
import { resetNotes } from '../notes.js';

import { resetPages } from '../pageTabs.js';
import { resetScreenDocuments } from '../screenDocuments.js';
import { ServicesContext } from '../services.js';
import type { ViewerServices } from '../services.js';
import { SharedManifestContext } from '../useManifestPoll.js';
import { ScreenPage } from './ScreenPage.js';
import type { ScreenTarget } from '../screenActions/types.js';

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

/** A text label on the screen; `comment` is its `meta.comment`. */
function text(id: string, shown: string, comment?: string) {
  return {
    id,
    type: 'text-label',
    props: { text: shown },
    geometry: { x: 0, y: 30, width: 200, height: 20 },
    ...(comment === undefined ? {} : { meta: { comment } }),
  };
}

/**
 * A document; `tab` names its tab of TABS, `page` adds to what it states,
 * `more` are nodes after its label.
 */
function doc(
  id: Id,
  shown: string,
  tab?: string,
  page: Record<string, unknown> = {},
  more: unknown[] = []
) {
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
      children: [text('label', shown), ...more],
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

function page(
  id: Id,
  manifest: Manifest = MANIFEST,
  onScreen?: (target: ScreenTarget | null) => void
) {
  return (
    <ServicesContext.Provider value={services}>
      <SharedManifestContext.Provider value={{ base: BASE, manifest }}>
        <MemoryRouter>
          {/* Keyed as the workspace mounts a tab: another screen is another page. */}
          <ScreenPage
            key={id}
            screensBaseUrl={BASE}
            chrome={false}
            category="drafts"
            id={id}
            onScreen={onScreen}
          />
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
const head = () => screen.queryByTestId('page-head');
const title = () => screen.queryByTestId('page-head-title')?.textContent;
const current = () => tabs()?.querySelector('[aria-current="page"]')?.textContent;
const up = () => screen.queryByRole('button', { name: 'Sector 1' });
const chip = () => screen.queryByTestId('page-id');
const notesButton = () => screen.queryByRole('button', { name: /^Notes \(/ });

describe('ScreenPage head', () => {
  it('shows the tabs a screen names, above its content, with its own marked', async () => {
    const view = render(page('card/qf1'));
    // At once, with the title the manifest lists, before the document is here.
    expect(head()).not.toBeNull();
    expect(title()).toBe('card/qf1');
    expect(tabs()).toBeNull();
    await answer('card/qf1', doc('card/qf1', 'controls', 'Operate'));
    expect(await screen.findByText('controls')).toBeTruthy();
    expect(current()).toBe('Operate');
    // A child of the page column, before the content it belongs to.
    const column = view.container.querySelector('.viewer-page')!;
    expect(head()!.parentElement).toBe(column);
    expect(
      head()!.compareDocumentPosition(column.querySelector('main')!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('shows the title and no tabs for a screen that names no page', async () => {
    render(page('card/plain'));
    await answer('card/plain', doc('card/plain', 'alone'));
    expect(await screen.findByText('alone')).toBeTruthy();
    expect(title()).toBe('card/plain');
    expect(tabs()).toBeNull();
    expect(chip()).toBeNull();
  });

  it('keeps the tabs, with the opened tab marked, while that tab’s document loads', async () => {
    const view = render(page('card/qf1'));
    await answer('card/qf1', doc('card/qf1', 'controls', 'Operate'));
    expect(await screen.findByText('controls')).toBeTruthy();

    view.rerender(page('channels/qf1'));
    // Nothing of the new screen has arrived; the tabs are there already.
    expect(screen.queryByText('controls')).toBeNull();
    expect(current()).toBe('Channels');

    await answer('channels/qf1', doc('channels/qf1', 'list', 'Channels'));
    expect(await screen.findByText('list')).toBeTruthy();
    expect(current()).toBe('Channels');
  });

  it('shows no tabs while a screen outside the page loads', async () => {
    const view = render(page('card/qf1'));
    await answer('card/qf1', doc('card/qf1', 'controls', 'Operate'));
    expect(await screen.findByText('controls')).toBeTruthy();

    view.rerender(page('card/plain'));
    expect(tabs()).toBeNull();
    expect(title()).toBe('card/plain');
  });

  it('shows the way up and the identifier of a screen with no tabs', async () => {
    render(page('card/plain'));
    await answer('card/plain', doc('card/plain', 'alone', undefined, { id: 'QD1', up: UP }));
    expect(await screen.findByText('alone')).toBeTruthy();
    expect(up()?.textContent).toBe('Sector 1');
    expect(chip()?.textContent).toBe('QD1');
    expect(tabs()).toBeNull();
  });

  it('shows the path, the line about the thing and the model stamp a screen states', async () => {
    render(page('card/plain'));
    await answer(
      'card/plain',
      doc('card/plain', 'alone', undefined, {
        id: 'QD1',
        path: [{ label: 'Facility overview', file: '../home.screen.json' }, UP],
        about: 'powered by RACK01:PS4',
        model: '2e89c696',
      })
    );
    expect(await screen.findByText('alone')).toBeTruthy();
    const path = screen.getByRole('navigation', { name: 'Path' });
    expect([...path.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Facility overview',
      'Sector 1',
    ]);
    expect(screen.getByTestId('page-about').textContent).toBe('powered by RACK01:PS4');
    expect(chip()?.getAttribute('title')).toBe('Identifier\nmodel 2e89c696');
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

  it('keeps the tabs, the way up and the identifier when the opened tab’s document is missing', async () => {
    const view = render(page('card/qf1'));
    await answer('card/qf1', doc('card/qf1', 'controls', 'Operate', { id: 'QF1', up: UP }));
    expect(await screen.findByText('controls')).toBeTruthy();

    view.rerender(page('channels/qf1'));
    await vi.waitFor(() => expect(requests.has('channels/qf1')).toBe(true));
    await act(async () => requests.get('channels/qf1')!(new Response('{}', { status: 404 })));
    expect(await screen.findByRole('alert')).toBeTruthy();
    // The operator can still pick another tab of the page.
    expect(current()).toBe('Channels');
    expect(up()).not.toBeNull();
    expect(chip()?.textContent).toBe('QF1');
  });

  it('finds the page held for a tab under the path the manifest lists for it', async () => {
    // Channels lives outside the folder its id names.
    const moved = 'moved/qf1-channels.screen.json';
    const manifest: Manifest = {
      screens: MANIFEST.screens.map((entry) =>
        entry.id === 'channels/qf1' ? { ...entry, path: moved } : entry
      ),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input).split('?')[0]!;
        const id: Id | undefined = url.endsWith(`/${moved}`)
          ? 'channels/qf1'
          : IDS.find((candidate) => url.endsWith(`/screens/${candidate}.screen.json`));
        if (id === undefined) return Promise.resolve(new Response('{}', { status: 404 }));
        return new Promise<Response>((release) => requests.set(id, release));
      })
    );
    const tabsHere = [TABS[0], { label: 'Channels', file: `../../${moved}` }];
    const view = render(page('card/qf1', manifest));
    await answer('card/qf1', doc('card/qf1', 'controls', 'Operate', { tabs: tabsHere }));
    expect(await screen.findByText('controls')).toBeTruthy();

    view.rerender(page('channels/qf1', manifest));
    expect(screen.queryByText('controls')).toBeNull();
    expect(current()).toBe('Channels');
  });
});

describe('ScreenPage notes on the data', () => {
  beforeEach(() => resetNotes());

  const NOTES = [
    text('n1', 'meaning not stated', 'item: note'),
    text('n2', 'inferred from located_in', 'layer: over; item: note'),
    text('legend', 'ENTRY / ACTION', 'item: legend'),
    text('plain', 'a plain label', 'layer: back'),
  ];

  it('draws no note at first, and every other node, the other `item:` values included', async () => {
    render(page('card/plain'));
    await answer('card/plain', doc('card/plain', 'alone', undefined, {}, NOTES));
    expect(await screen.findByText('alone')).toBeTruthy();
    expect(screen.queryByText('meaning not stated')).toBeNull();
    expect(screen.queryByText('inferred from located_in')).toBeNull();
    expect(screen.getByText('ENTRY / ACTION')).toBeTruthy();
    expect(screen.getByText('a plain label')).toBeTruthy();
  });

  it('shows the count in the head of a screen with no page, and draws the notes when on', async () => {
    render(page('card/plain'));
    await answer('card/plain', doc('card/plain', 'alone', undefined, {}, NOTES));
    const button = await screen.findByRole('button', { name: /^Notes \(/ });
    expect(button.textContent).toBe('2');
    expect(tabs()).toBeNull();

    fireEvent.click(button);
    expect(screen.getByText('meaning not stated')).toBeTruthy();
    expect(screen.getByText('inferred from located_in')).toBeTruthy();
    expect(button.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(button);
    expect(screen.queryByText('meaning not stated')).toBeNull();
  });

  it('has no Notes button for a screen with no notes', async () => {
    render(page('card/plain'));
    await answer('card/plain', doc('card/plain', 'alone'));
    expect(await screen.findByText('alone')).toBeTruthy();
    // The count is taken after the document is here; give it its turn.
    await act(async () => {});
    expect(notesButton()).toBeNull();
  });

  it('plots no channel of a hidden note, and those of a shown one', async () => {
    let target: ScreenTarget | null = null;
    render(page('card/plain', MANIFEST, (t) => (target = t)));
    const readout = (id: string, pv: string, comment?: string) => ({
      ...text(id, ''),
      type: 'pv-label',
      props: { pv },
      ...(comment === undefined ? {} : { meta: { comment } }),
    });
    await answer(
      'card/plain',
      doc('card/plain', 'alone', undefined, {}, [
        readout('shown', 'SHOWN:PV'),
        readout('noted', 'NOTE:PV', 'item: note'),
      ])
    );
    const button = await screen.findByRole('button', { name: /^Notes \(/ });
    const plotted = async () =>
      (await target!.collectPVs!()).flatMap((group) => group.pvs.map((pv) => pv.name));
    expect(await plotted()).toEqual(['SHOWN:PV']);
    fireEvent.click(button);
    expect(await plotted()).toEqual(['SHOWN:PV', 'NOTE:PV']);
  });

  it('keeps the notes on when another tab opens', async () => {
    const view = render(page('card/qf1'));
    await answer('card/qf1', doc('card/qf1', 'controls', 'Operate', {}, NOTES));
    fireEvent.click(await screen.findByRole('button', { name: /^Notes \(/ }));
    expect(screen.getByText('meaning not stated')).toBeTruthy();

    view.rerender(page('channels/qf1'));
    await answer('channels/qf1', doc('channels/qf1', 'list', 'Channels', {}, NOTES.slice(0, 1)));
    expect(await screen.findByText('list')).toBeTruthy();
    expect(screen.getByText('meaning not stated')).toBeTruthy();
    const button = await screen.findByRole('button', { name: /^Notes \(/ });
    expect(button.textContent).toBe('1');
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });
});
