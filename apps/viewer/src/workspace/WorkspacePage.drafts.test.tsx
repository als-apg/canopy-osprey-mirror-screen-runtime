// Drafts on the workspace page: the strip under the head of an open draft, in its tile, with what the
// embedding host says about it, and the Drafts branch following the listing:
// a draft that appears is listed without a reload, and the branch's refresh
// reads the listing and the host's notes again. ScreenPage is a stand-in.

import { Fragment, createElement } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Manifest } from '../api.js';
import { EmbedThemeContext } from '../pages/EmbedPage.js';
import { resetScreenDocuments } from '../screenDocuments.js';
import { ZoomProvider } from '../ZoomContext.js';
import { resetHostBridgeForTests } from './host/hostBridge.js';
import { resetHostEmbeddedForTests } from './host/hostEmbed.js';
import { resetPageReadyForTests } from './host/pageReady.js';
import { DRAFTS_REFRESH } from './ScreenTree.js';
import { WorkspacePage } from './WorkspacePage.js';

vi.hoisted(() => {
  // Node 26's unusable global localStorage/sessionStorage shadow jsdom's.
  const memory = (): Storage => {
    const data = new Map<string, string>();
    return {
      get length() {
        return data.size;
      },
      clear: () => data.clear(),
      getItem: (key) => data.get(key) ?? null,
      key: (index) => [...data.keys()][index] ?? null,
      removeItem: (key) => void data.delete(key),
      setItem: (key, value) => void data.set(key, String(value)),
    };
  };
  const g = globalThis as { localStorage?: Storage; sessionStorage?: Storage };
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    if (typeof g[name]?.getItem === 'function') continue;
    Object.defineProperty(globalThis, name, { configurable: true, value: memory() });
  }
});

vi.mock('../pages/ScreenPage.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../pages/ScreenPage.js')>();
  // The stand-in draws what the workspace puts under the screen's head, then the screen.
  return {
    ...actual,
    ScreenPage: ({ underHead }: { underHead?: ReactNode }) =>
      createElement(
        Fragment,
        null,
        underHead,
        createElement('div', { 'data-testid': 'screen-probe' })
      ),
  };
});

const BASE = 'https://host/screens';

const entry = (category: string, id: string, title: string) => ({
  id,
  kind: 'ir',
  title,
  category,
  path: `screens/${category}/${id}.screen.json`,
});

const KNOB = entry('library', 'knob', 'Knob');
const BEAM = entry('drafts', 'beam-status', 'Beam status');
const VACUUM = entry('drafts', 'vacuum', 'Vacuum');

const CONFIG = {
  hostSections: [
    { id: 'proposals', label: 'Proposals', url: '/host/drafts', annotates: 'drafts' as const },
  ],
};

const IN_REVIEW = {
  screen: 'drafts/beam-status',
  state: 'In review',
  detail: 'Panels › diagnostics',
  href: 'https://example.org/requests/41',
  hrefLabel: 'Open request !41',
  summary: 'Proposed by alice for Panels › diagnostics.',
};

/** What the listing and the host answer now. */
let manifest: Manifest;
let notes: unknown;
let manifestRequests: number;
let noteRequests: number;

function resetPage(): void {
  resetHostEmbeddedForTests();
  resetHostBridgeForTests();
  resetPageReadyForTests();
  for (const store of [globalThis.sessionStorage, globalThis.localStorage]) store.clear();
}

beforeEach(() => {
  resetPage();
  resetScreenDocuments();
  manifest = { screens: [KNOB, BEAM, VACUUM] };
  notes = { items: [IN_REVIEW], draftSummary: 'Ask the agent to propose it.' };
  manifestRequests = 0;
  noteRequests = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith(`${BASE}/manifest.json`)) {
        manifestRequests += 1;
        return Promise.resolve(
          new Response(JSON.stringify(manifest), {
            status: 200,
            headers: { ETag: `"m${manifest.screens.length}"` },
          })
        );
      }
      if (new URL(url, window.location.href).pathname === '/host/drafts') {
        noteRequests += 1;
        return Promise.resolve(new Response(JSON.stringify(notes), { status: 200 }));
      }
      return Promise.resolve(new Response('{}', { status: 404, statusText: 'Not Found' }));
    })
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
  resetPage();
});

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function renderWorkspace(config: Parameters<typeof WorkspacePage>[0]['config'] = CONFIG) {
  render(
    <MemoryRouter initialEntries={['/embed']}>
      <ZoomProvider>
        <EmbedThemeContext.Provider
          value={{ mode: 'dark', id: 'dark', anchorRef: { current: null } }}
        >
          <WorkspacePage screensBaseUrl={BASE} config={config} />
        </EmbedThemeContext.Provider>
      </ZoomProvider>
    </MemoryRouter>
  );
  await settle();
}

const draftRow = (id: string) => document.querySelector<HTMLElement>(`[data-draft-row="${id}"]`);
const strip = () => document.querySelector<HTMLElement>('[data-draft-strip]');
async function open(id: string): Promise<void> {
  fireEvent.click(draftRow(id)!.querySelector('.nav-tree__label')!);
  await settle();
}

describe('WorkspacePage drafts', () => {
  it('shows the strip above an open draft with what the host says about it', async () => {
    await renderWorkspace();
    await open('drafts/beam-status');
    expect(strip()!.getAttribute('data-draft-strip')).toBe('drafts/beam-status');
    expect(strip()!.querySelector('.draft-chip')?.textContent).toBe('In review');
    expect(strip()!.textContent).toContain('Proposed by alice for Panels › diagnostics.');
    const link = strip()!.querySelector<HTMLAnchorElement>('[data-draft-link]')!;
    expect(link.textContent).toBe('Open request !41 ↗');
    expect(link.getAttribute('href')).toBe('https://example.org/requests/41');
    // The strip lies in the draft's own tile, handed to the screen's page to draw
    // under its head, above the screen and not in it.
    const tile = strip()!.closest('[data-tab-key="drafts/beam-status"]')!;
    expect(tile.querySelector('[data-testid="screen-probe"]')).not.toBeNull();
    expect(strip()!.querySelector('[data-testid="screen-probe"]')).toBeNull();
  });

  it('uses the host sentence for a draft it says nothing about, and the default without a host', async () => {
    await renderWorkspace();
    await open('drafts/vacuum');
    expect(strip()!.querySelector('.draft-chip')?.textContent).toBe('Draft');
    expect(strip()!.textContent).toContain('Ask the agent to propose it.');
    expect(strip()!.querySelector('[data-draft-link]')).toBeNull();
    cleanup();
    resetPage();
    const asked = noteRequests;
    await renderWorkspace({});
    await open('drafts/vacuum');
    expect(strip()!.textContent).toContain('Only in the draft store.');
    expect(noteRequests).toBe(asked);
  });

  it('shows no strip above a library screen', async () => {
    await renderWorkspace();
    fireEvent.click(screen.getByText('Knob'));
    await settle();
    expect(document.querySelector('[data-testid="screen-probe"]')).not.toBeNull();
    expect(strip()).toBeNull();
  });

  it('lists a draft that appears in the listing without a reload, and asks the host about it', async () => {
    await renderWorkspace();
    expect(draftRow('drafts/new-one')).toBeNull();
    const asked = noteRequests;
    manifest = { screens: [KNOB, BEAM, VACUUM, entry('drafts', 'new-one', 'A new one')] };
    // The listing is read again when the window is looked at (and on its poll and push).
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await settle();
    expect(draftRow('drafts/new-one')).not.toBeNull();
    expect(noteRequests).toBeGreaterThan(asked);
  });

  it('reads the listing and the host notes again on Refresh Drafts', async () => {
    await renderWorkspace();
    const listed = manifestRequests;
    const asked = noteRequests;
    manifest = { screens: [KNOB, BEAM] };
    notes = { items: [] };
    fireEvent.click(screen.getByRole('button', { name: DRAFTS_REFRESH }));
    await settle();
    expect(manifestRequests).toBe(listed + 1);
    expect(noteRequests).toBeGreaterThan(asked);
    expect(draftRow('drafts/vacuum')).toBeNull();
    expect(draftRow('drafts/beam-status')!.getAttribute('data-draft-state')).toBe('draft');
  });
});
