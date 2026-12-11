// The screen page takes its macros from the URL only within the hub's rule
// (macros.ts). A URL that breaks it shows the error panel naming the macro,
// and nothing is fetched, rendered or subscribed.

import '../test/memoryStorage.js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocalPVService, MockPVService } from '@slaclab/canopy-client';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import { ScreenPage } from './ScreenPage.js';
import { ServicesContext } from '../services.js';
import type { ViewerServices } from '../services.js';

const PATH = 'screens/examples/pv.screen.json';

const MANIFEST = {
  screens: [
    {
      id: 'pv',
      kind: 'ir',
      title: 'PV',
      category: 'examples',
      path: PATH,
      macros: [],
      tags: [],
      schemaVersion: '1.1',
    },
  ],
};

const DOC = {
  schemaVersion: '1.1',
  kind: 'screen',
  id: 'pv',
  metadata: {
    title: 'PV',
    source: { type: 'hand-authored' },
    size: { width: 200, height: 50 },
  },
  macros: [],
  root: {
    id: 'root',
    type: 'text-label',
    props: { text: 'prefix $(P)' },
    geometry: { x: 0, y: 0, width: 200, height: 20 },
  },
};

let fetchMock: ReturnType<typeof vi.fn>;
let services: ViewerServices;

beforeAll(() => {
  registerBuiltinWidgets();
});

beforeEach(() => {
  const routes: Record<string, unknown> = { '/manifest.json': MANIFEST, [`/${PATH}`]: DOC };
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
  services = { pv, formulas: null, locals, screenScope: () => ({ pv, formulas: null, locals }) };
});

afterEach(() => {
  cleanup();
  services.pv.disconnect();
  vi.unstubAllGlobals();
});

function openAt(query: string) {
  return render(
    <ServicesContext.Provider value={services}>
      <MemoryRouter initialEntries={[`/s/examples/pv?${query}`]}>
        <ScreenPage
          screensBaseUrl={window.location.origin}
          chrome={false}
          category="examples"
          id="pv"
        />
      </MemoryRouter>
    </ServicesContext.Provider>
  );
}

describe('ScreenPage holds URL macros to the hub rule', () => {
  it('renders a screen whose macro value has 64 characters', async () => {
    const value = 'a'.repeat(64);
    openAt(`P=${value}`);
    expect(await screen.findByText(`prefix ${value}`)).toBeTruthy();
  });

  it('refuses a value of 65 characters with the error panel naming the macro', async () => {
    openAt(`P=${'a'.repeat(65)}`);
    const panel = await screen.findByRole('alert');
    expect(panel.textContent).toContain('Macro value not accepted');
    expect(panel.textContent).toContain('P: at most 64 printable characters, no spaces');
    expect(screen.queryByText(/^prefix/)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a value with a space', async () => {
    openAt('P=a%20b');
    expect((await screen.findByRole('alert')).textContent).toContain('P: at most 64');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses more than 16 macros', async () => {
    openAt(Array.from({ length: 17 }, (_, i) => `M${i}=v`).join('&'));
    const panel = await screen.findByRole('alert');
    expect(panel.textContent).toContain('Macros not accepted');
    expect(panel.textContent).toContain('at most 16 macros');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
