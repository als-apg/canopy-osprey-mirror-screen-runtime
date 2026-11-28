// useWorkspaceManifest's `status`: where the listing's first load stands.
// 'loading' until an answer is adopted, 'failed' once a poll has failed with
// none adopted, and 'ready' for good from the first adopted answer on.

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../test/memoryStorage.js';
import type { Manifest } from '../api.js';
import { resetScreenDocuments } from '../screenDocuments.js';
import { treeViewStorageKey, useWorkspaceManifest } from './useWorkspaceManifest.js';

const BASE = 'http://h/drafts';
const MANIFEST: Manifest = {
  screens: [{ id: 'a', kind: 'ir', title: 'A', category: 'drafts', path: 'screens/a' }],
};

/** What the next requests are answered with. */
let answer: () => Promise<Response>;
let fetchMock: ReturnType<typeof vi.fn>;

const ok = (body: unknown = MANIFEST) =>
  Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { ETag: '"m1"' } }));
const down = () => Promise.reject(new TypeError('Failed to fetch'));

beforeEach(() => {
  resetScreenDocuments();
  answer = ok;
  fetchMock = vi.fn(() => answer());
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const flush = () => act(async () => {});
/** The eager loop polls again when the window gains focus. */
async function pollAgain(): Promise<void> {
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
  });
  await flush();
}

describe('useWorkspaceManifest status', () => {
  it('is loading until the first answer, then ready', async () => {
    let release!: (response: Response) => void;
    answer = () => new Promise<Response>((resolve) => (release = resolve));
    const hook = renderHook(() => useWorkspaceManifest(BASE));
    await flush();
    expect(hook.result.current.status).toBe('loading');
    expect(hook.result.current.listing).toBeNull();

    await act(async () => release(await ok()));
    expect(hook.result.current.status).toBe('ready');
    expect(hook.result.current.listing).toEqual(MANIFEST);
  });

  it('is ready for a library without screens', async () => {
    answer = () => ok({ screens: [] });
    const hook = renderHook(() => useWorkspaceManifest(BASE));
    await flush();
    expect(hook.result.current.status).toBe('ready');
    expect(hook.result.current.listing?.screens).toEqual([]);
  });

  it('is failed when the first load fails, and ready once a later poll answers', async () => {
    answer = down;
    const hook = renderHook(() => useWorkspaceManifest(BASE));
    await flush();
    expect(hook.result.current.status).toBe('failed');
    expect(hook.result.current.listing).toBeNull();

    // Still failing: the loop keeps trying and the status stays.
    await pollAgain();
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(hook.result.current.status).toBe('failed');

    answer = ok;
    await pollAgain();
    expect(hook.result.current.status).toBe('ready');
    expect(hook.result.current.listing).toEqual(MANIFEST);
  });

  it('is failed for a server error and for a manifest without screens[]', async () => {
    answer = () => Promise.resolve(new Response('{}', { status: 500, statusText: 'Down' }));
    const broken = renderHook(() => useWorkspaceManifest(BASE));
    await flush();
    expect(broken.result.current.status).toBe('failed');
    broken.unmount();

    resetScreenDocuments();
    answer = () => ok({});
    const malformed = renderHook(() => useWorkspaceManifest(BASE));
    await flush();
    expect(malformed.result.current.status).toBe('failed');
  });

  it('stays ready, with the same listing, when a later poll fails', async () => {
    const hook = renderHook(() => useWorkspaceManifest(BASE));
    await flush();
    const first = hook.result.current.listing;
    expect(hook.result.current.status).toBe('ready');

    answer = down;
    await pollAgain();
    expect(hook.result.current.status).toBe('ready');
    expect(hook.result.current.listing).toBe(first);
  });

  it('keeps loading, not failed, while a remembered tree view turns out not to be served', async () => {
    localStorage.setItem(treeViewStorageKey(BASE), '1');
    let release!: (response: Response) => void;
    fetchMock.mockImplementation((url: string) =>
      String(url).includes('view=tree')
        ? Promise.resolve(new Response('', { status: 404, statusText: 'Not Found' }))
        : new Promise<Response>((resolve) => (release = resolve))
    );
    const hook = renderHook(() => useWorkspaceManifest(BASE));
    await flush();
    await flush();
    expect(hook.result.current.status).toBe('loading');

    await act(async () => release(await ok()));
    expect(hook.result.current.status).toBe('ready');
  });
});
