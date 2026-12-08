// A ScreenPage gives each screen it opens its own display ID ($(DID)): a new
// screen shown in the same page (a page tab, a link followed in place on /s/)
// is another open screen and gets a new one; new macros for the same screen
// keep it. The notes count expands the screen with the same display ID, so an
// embed named by $(DID) is counted as drawn.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { resetNotes } from '../notes.js';
import { MemoryRouter } from 'react-router-dom';
import { LocalPVService, MockPVService } from '@slaclab/canopy-client';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { Manifest } from '../api.js';
import { resetScreenDocuments } from '../screenDocuments.js';
import { ServicesContext } from '../services.js';
import type { ViewerServices } from '../services.js';
import { ScreenPage } from './ScreenPage.js';

// Node >= 25 ships an experimental global `localStorage` that is undefined
// unless --localstorage-file is given, and it shadows jsdom's; install an
// in-memory one before canopy-shell reads it at import time.
vi.hoisted(() => {
  let usable = false;
  try {
    usable = typeof globalThis.localStorage?.getItem === 'function';
  } catch {
    // Reading the Node global can throw; treat that as unusable.
  }
  if (usable) return;
  const store = new Map<string, string>();
  const memory = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  };
  for (const target of [globalThis, globalThis.window]) {
    if (target)
      Object.defineProperty(target, 'localStorage', { configurable: true, value: memory });
  }
});

const BASE = 'http://host/drafts';

const MANIFEST: Manifest = {
  screens: ['one', 'two', 'host'].map((id) => ({
    id,
    kind: 'ir',
    title: id,
    category: 'drafts',
    path: `screens/${id}.screen.json`,
    rev: 'r1',
  })),
};

function doc(id: string) {
  return {
    schemaVersion: '1.1',
    kind: 'screen',
    id,
    metadata: {
      title: id,
      source: { type: 'hand-authored' },
      size: { width: 200, height: 50 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'text-label',
      props: { text: `${id} $(DID) $(M)` },
      geometry: { x: 0, y: 0, width: 200, height: 20 },
    },
  };
}

/** A screen that embeds the part named by its display ID. */
function host() {
  return {
    ...doc('host'),
    root: {
      id: 'root',
      type: 'embedded-display',
      props: { file: 'parts/$(DID).screen.json' },
      geometry: { x: 0, y: 0, width: 200, height: 50 },
    },
  };
}

/** The part: a label and a note on it. */
function part(did: string) {
  const label = (id: string, text: string, comment?: string) => ({
    id,
    type: 'text-label',
    props: { text },
    geometry: { x: 0, y: 0, width: 200, height: 20 },
    ...(comment === undefined ? {} : { meta: { comment } }),
  });
  return {
    ...doc(`part-${did}`),
    root: {
      id: 'root',
      type: 'group',
      props: {},
      geometry: { x: 0, y: 0, width: 200, height: 50 },
      children: [label('shown', `part ${did}`), label('note', 'a note', 'item: note')],
    },
  };
}

/** The display IDs whose part was fetched. */
let partsFetched: string[];

let services: ViewerServices;

beforeAll(() => {
  registerBuiltinWidgets();
});

beforeEach(() => {
  resetScreenDocuments();
  resetNotes();
  partsFetched = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input).slice(BASE.length + 1);
      if (path === 'manifest.json') return new Response(JSON.stringify(MANIFEST), { status: 200 });
      const did = /\/parts\/(\w+)\.screen\.json$/.exec(path)?.[1];
      if (did !== undefined) {
        partsFetched.push(did);
        return new Response(JSON.stringify(part(did)), { status: 200 });
      }
      if (path === 'screens/host.screen.json')
        return new Response(JSON.stringify(host()), { status: 200 });
      const id = /^screens\/(\w+)\.screen\.json$/.exec(path)?.[1];
      if (id === undefined) return new Response('{}', { status: 404, statusText: 'Not Found' });
      return new Response(JSON.stringify(doc(id)), { status: 200 });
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

function page(id: string, macros: Record<string, string>) {
  return (
    <ServicesContext.Provider value={services}>
      <MemoryRouter>
        <ScreenPage
          screensBaseUrl={BASE}
          chrome={false}
          category="drafts"
          id={id}
          macros={macros}
        />
      </MemoryRouter>
    </ServicesContext.Provider>
  );
}

/** The display ID the screen `id` shows with macro M = `m`. */
async function shownDid(id: string, m: string): Promise<string> {
  const text = (await screen.findByText(new RegExp(`^${id} \\S+ ${m}$`))).textContent ?? '';
  return text.split(' ')[1]!;
}

describe('ScreenPage display ID', () => {
  it('a new screen in the same page gets a new display ID; new macros keep it', async () => {
    const view = render(page('one', { M: 'a' }));
    const first = await shownDid('one', 'a');
    expect(first).toMatch(/^WD/);

    view.rerender(page('one', { M: 'b' }));
    expect(await shownDid('one', 'b')).toBe(first);

    view.rerender(page('two', { M: 'b' }));
    const second = await shownDid('two', 'b');
    expect(second).not.toBe(first);

    view.rerender(page('one', { M: 'b' }));
    const third = await shownDid('one', 'b');
    expect(third).not.toBe(first);
    expect(third).not.toBe(second);
  });

  it('counts the notes of an embed named by the display ID the screen draws it with', async () => {
    render(page('host', {}));
    const button = await screen.findByRole('button', { name: /^Notes \(/ });
    expect(button.textContent).toBe('1');
    const drawn = (await screen.findByText(/^part \S+$/)).textContent!.split(' ')[1]!;
    expect(drawn).toMatch(/^WD/);
    expect(new Set(partsFetched)).toEqual(new Set([drawn]));
  });
});
