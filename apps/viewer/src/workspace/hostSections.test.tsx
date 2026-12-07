// Host sidebar sections: what a section's URL may answer, how it is fetched,
// and the hook that keeps each section's state.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import {
  HOST_SECTION_MAX_ITEMS,
  loadHostSection,
  openHostLink,
  parseHostSectionBody,
  safeHref,
  useHostSections,
} from './hostSections.js';

function json(body: unknown, status = 200): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
}

describe('safeHref', () => {
  it.each(['https://example.org/reviews/12', 'http://example.org/a?b=c#d', 'HTTPS://EXAMPLE.ORG/'])(
    'keeps %s',
    (href) => {
      expect(safeHref(href)).toBe(href);
    }
  );

  it.each([
    'javascript:alert(1)',
    ' javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:x',
    'file:///etc/passwd',
    'blob:https://example.org/1',
    'mailto:someone@example.org',
    '//example.org/x',
    '/reviews/12',
    'reviews/12',
    '',
    7,
    null,
    undefined,
    { href: 'https://example.org' },
  ])('refuses %j', (href) => {
    expect(safeHref(href)).toBeUndefined();
  });
});

describe('parseHostSectionBody', () => {
  it('keeps the items and the note', () => {
    const body = {
      items: [
        { label: 'A', detail: 'two days ago', href: 'https://example.org/1', screen: 'library/a' },
        { label: 'B' },
      ],
      note: '2 waiting for review',
    };
    expect(parseHostSectionBody(body)).toEqual(body);
  });

  it('accepts an empty list without a note', () => {
    expect(parseHostSectionBody({ items: [] })).toEqual({ items: [] });
  });

  it.each([undefined, null, 'items', 7, [], [{ label: 'A' }], {}, { items: null }, { items: {} }])(
    'is null for %j',
    (raw) => {
      expect(parseHostSectionBody(raw)).toBeNull();
    }
  );

  it.each([
    null,
    'A',
    7,
    [],
    {},
    { label: '' },
    { label: '  ' },
    { label: 7 },
    { label: 'x'.repeat(201) },
  ])('drops the item %j and keeps the others', (item) => {
    expect(parseHostSectionBody({ items: [item, { label: 'kept' }] })).toEqual({
      items: [{ label: 'kept' }],
    });
  });

  it('leaves out a detail, link, screen or note of another shape', () => {
    const items = [
      { label: 'A', detail: 7, href: 'javascript:alert(1)', screen: 7 },
      { label: 'B', detail: 'x'.repeat(201), href: '/relative', screen: '' },
      { label: 'x'.repeat(200), detail: '' },
    ];
    expect(parseHostSectionBody({ items, note: ['no'] })).toEqual({
      items: [{ label: 'A' }, { label: 'B' }, { label: 'x'.repeat(200) }],
    });
    expect(parseHostSectionBody({ items: [], note: 'x'.repeat(201) })).toEqual({ items: [] });
  });

  it('keeps markup as the text it is', () => {
    const label = '<img src=x onerror=alert(1)>';
    expect(parseHostSectionBody({ items: [{ label }], note: '<b>1</b>' })).toEqual({
      items: [{ label }],
      note: '<b>1</b>',
    });
  });

  it('keeps the first 200 items', () => {
    const items = Array.from({ length: 250 }, (_, n) => ({ label: `item ${n}` }));
    const parsed = parseHostSectionBody({ items: [{}, ...items] });
    expect(parsed?.items).toHaveLength(HOST_SECTION_MAX_ITEMS);
    expect(parsed?.items[0]).toEqual({ label: 'item 0' });
    expect(parsed?.items.at(-1)).toEqual({ label: 'item 199' });
  });
});

describe('loadHostSection', () => {
  let fetchImpl: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchImpl = vi.fn();
    vi.stubGlobal('fetch', fetchImpl);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('sends a credentialed, uncached GET for JSON to the path on this origin', async () => {
    fetchImpl.mockResolvedValue(json({ items: [{ label: 'A' }] }));
    const signal = new AbortController().signal;
    expect(await loadHostSection('/panel/proposals/list?open=1', signal)).toEqual({
      items: [{ label: 'A' }],
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe(`${window.location.origin}/panel/proposals/list?open=1`);
    expect(init).toEqual({
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal,
    });
  });

  it.each(['https://elsewhere.example/list', '//elsewhere.example/list', '/\\elsewhere.example/x'])(
    'never requests %s',
    async (url) => {
      expect(await loadHostSection(url)).toBeNull();
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['an error status', () => Promise.resolve(json({ items: [] }, 500))],
    ['a sign-in page', () => Promise.resolve(json('<!doctype html><title>Sign in</title>'))],
    ['a body of another shape', () => Promise.resolve(json({ rows: [] }))],
    ['a network failure', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('is null for %s', async (_name, answer) => {
    fetchImpl.mockImplementation(answer);
    expect(await loadHostSection('/host/list')).toBeNull();
  });
});

describe('openHostLink', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens a new tab that cannot reach this page', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    openHostLink('https://example.org/reviews/12');
    expect(open).toHaveBeenCalledWith(
      'https://example.org/reviews/12',
      '_blank',
      'noopener,noreferrer'
    );
  });
});

describe('useHostSections', () => {
  const SECTIONS = [
    { id: 'proposals', label: 'Proposals', url: '/host/proposals' },
    { id: 'reviews', label: 'Reviews', url: '/host/reviews' },
  ];
  let fetchImpl: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchImpl = vi.fn();
    vi.stubGlobal('fetch', fetchImpl);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('makes no request without sections', () => {
    renderHook(() => useHostSections([]));
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('loads every section once on mount, each on its own', async () => {
    fetchImpl.mockImplementation((url: URL) =>
      Promise.resolve(
        url.pathname === '/host/proposals' ? json({ items: [{ label: 'A' }] }) : json('nope', 502)
      )
    );
    const { result, rerender } = renderHook(({ sections }) => useHostSections(sections), {
      initialProps: { sections: SECTIONS },
    });
    expect(result.current.stateOf('proposals')).toEqual({ status: 'loading' });
    await waitFor(() =>
      expect(result.current.stateOf('proposals')).toEqual({
        status: 'ready',
        items: [{ label: 'A' }],
      })
    );
    await waitFor(() => expect(result.current.stateOf('reviews')).toEqual({ status: 'failed' }));
    // The same sections in a new array are not fetched again.
    rerender({ sections: SECTIONS.map((section) => ({ ...section })) });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('refresh fetches one section again and shows it loading meanwhile', async () => {
    fetchImpl.mockImplementation(() => Promise.resolve(json({ items: [] })));
    const { result } = renderHook(() => useHostSections(SECTIONS));
    await waitFor(() => expect(result.current.stateOf('reviews').status).toBe('ready'));
    await waitFor(() => expect(result.current.stateOf('proposals').status).toBe('ready'));

    let answer: (response: Response) => void = () => {};
    fetchImpl.mockImplementation(() => new Promise<Response>((resolve) => (answer = resolve)));
    act(() => result.current.refresh('proposals'));
    expect(result.current.stateOf('proposals')).toEqual({ status: 'loading' });
    expect(result.current.stateOf('reviews').status).toBe('ready');
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect((fetchImpl.mock.calls[2] as [URL])[0].pathname).toBe('/host/proposals');

    await act(async () => answer(json({ items: [{ label: 'new' }], note: '1 waiting' })));
    expect(result.current.stateOf('proposals')).toEqual({
      status: 'ready',
      items: [{ label: 'new' }],
      note: '1 waiting',
    });
  });

  it('a failed section recovers on refresh', async () => {
    fetchImpl.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { result } = renderHook(() => useHostSections(SECTIONS.slice(0, 1)));
    await waitFor(() => expect(result.current.stateOf('proposals')).toEqual({ status: 'failed' }));
    fetchImpl.mockResolvedValue(json({ items: [] }));
    act(() => result.current.refresh('proposals'));
    await waitFor(() =>
      expect(result.current.stateOf('proposals')).toEqual({ status: 'ready', items: [] })
    );
  });

  it('the latest request of a section wins', async () => {
    const answers: ((response: Response) => void)[] = [];
    fetchImpl.mockImplementation(
      () => new Promise<Response>((resolve) => void answers.push(resolve))
    );
    const { result } = renderHook(() => useHostSections(SECTIONS.slice(0, 1)));
    act(() => result.current.refresh('proposals'));
    expect(answers).toHaveLength(2);
    await act(async () => answers[1]!(json({ items: [{ label: 'second' }] })));
    await act(async () => answers[0]!(json({ items: [{ label: 'first' }] })));
    expect(result.current.stateOf('proposals')).toEqual({
      status: 'ready',
      items: [{ label: 'second' }],
    });
  });

  it('aborts its requests when it unmounts', () => {
    fetchImpl.mockImplementation(() => new Promise<Response>(() => {}));
    const { unmount } = renderHook(() => useHostSections(SECTIONS.slice(0, 1)));
    const { signal } = (fetchImpl.mock.calls[0] as [URL, RequestInit])[1];
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
  });
});
