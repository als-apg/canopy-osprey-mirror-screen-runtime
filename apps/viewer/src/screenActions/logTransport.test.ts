// The log's transport without a screen: the parts of a POST for a new draft
// and for an added one, the reply handed to the parent window, a refusal, an
// unusable answer, no parent window, and the open draft asked for afterwards.

import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askOpenDraft, resetOpenDraftForTests, sendToLog, useOpenDraft } from './logTransport.js';

const PATH = 'screen-log';
const POST = { type: 'host:open', url: '/log/drafts/7', nested: { keep: [1, null] } };
const RECORD = '{"format":"some-record","n":1}';

const json = (body: unknown, init: ResponseInit = { status: 200 }) =>
  new Response(JSON.stringify(body), init);
const entry = (draft?: string) => ({
  record: RECORD,
  image: new Blob(['png'], { type: 'image/png' }),
  stem: 'some-view',
  draft,
});

/** The log route: the draft it names, its answer to a POST, and what it got. */
let draft: string | null;
let answer: () => Response | Promise<Response>;
let calls: string[];
let posts: FormData[];
let postMessage: ReturnType<typeof vi.fn>;

const frame = (parent: unknown) =>
  Object.defineProperty(window, 'parent', { configurable: true, value: parent });

beforeEach(() => {
  resetOpenDraftForTests();
  draft = null;
  answer = () => json({ post: POST });
  calls = [];
  posts = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe(new URL(PATH, document.baseURI).href);
      calls.push(init?.method ?? 'GET');
      if (init?.method !== 'POST') return json({ draft });
      posts.push(init.body as FormData);
      return answer();
    })
  );
  postMessage = vi.fn();
  frame({ postMessage });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  frame(window);
});

/** jsdom's Blob has no text(). */
function text(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

describe('sendToLog', () => {
  it('posts the record text and the picture, and no draft for a new one', async () => {
    await sendToLog(PATH, entry());
    expect(posts).toHaveLength(1);
    const form = posts[0]!;
    expect([...form.keys()]).toEqual(['record', 'image']);
    const record = form.get('record') as File;
    expect(record.type).toBe('application/json');
    expect(await text(record)).toBe(RECORD);
    const image = form.get('image') as File;
    expect(image.type).toBe('image/png');
    expect(image.name).toBe('some-view.png');
    expect(await text(image)).toBe('png');
    expect(postMessage.mock.calls).toEqual([[POST, window.location.origin]]);
  });

  it('names the draft to add to', async () => {
    await sendToLog(PATH, entry('d1'));
    expect([...posts[0]!.keys()]).toEqual(['record', 'image', 'draft']);
    expect(posts[0]!.get('draft')).toBe('d1');
    expect(postMessage).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a sentence', { detail: 'The draft was sent' }, 'The draft was sent'],
    [
      'a code and a sentence',
      { detail: { code: 'too_many', detail: 'The draft holds 8 records' } },
      'The draft holds 8 records',
    ],
    ['a blank sentence', { detail: ' ' }, '409 Conflict'],
    ['no reason', null, '409 Conflict'],
  ])('throws the reason of a refusal that gives %s', async (_name, body, reason) => {
    answer = () => json(body, { status: 409, statusText: 'Conflict' });
    await expect(sendToLog(PATH, entry('d1'))).rejects.toThrow(new Error(reason));
    expect(postMessage).not.toHaveBeenCalled();
  });

  it.each([
    ['is no JSON', () => new Response('<html>sign in</html>')],
    ['has no post object', () => json({ post: 'open' })],
  ])('throws when a success answer %s', async (_name, reply) => {
    answer = reply;
    await expect(sendToLog(PATH, entry())).rejects.toThrow(
      new Error('The log gave no usable answer')
    );
    expect(postMessage).not.toHaveBeenCalled();
  });

  it('succeeds without a parent page, and posts no message', async () => {
    frame(window);
    const own = vi.spyOn(window, 'postMessage').mockImplementation(() => {});
    await sendToLog(PATH, entry());
    expect(posts).toHaveLength(1);
    expect(own).not.toHaveBeenCalled();
    own.mockRestore();
  });
});

describe('the open draft', () => {
  it.each([
    ['kept', () => json({ post: POST }), true],
    ['refused', () => json({ detail: 'No' }, { status: 409 }), false],
    ['not reached', () => Promise.reject(new TypeError('Failed to fetch')), false],
  ])('is asked for again after an entry was %s', async (_name, reply, kept) => {
    const shown = renderHook(() => useOpenDraft());
    draft = 'd1';
    await act(() => askOpenDraft(PATH));
    expect(shown.result.current).toBe('d1');

    draft = 'd2';
    answer = reply;
    calls = [];
    const sent = await act(() =>
      sendToLog(PATH, entry('d1')).then(
        () => true,
        () => false
      )
    );
    expect(sent).toBe(kept);
    await waitFor(() => expect(shown.result.current).toBe('d2'));
    expect(calls).toEqual(['POST', 'GET']);
  });

  it('is what the latest question was answered', async () => {
    const shown = renderHook(() => useOpenDraft());
    const replies: ((response: Response) => void)[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((resolve) => replies.push(resolve)))
    );
    const first = askOpenDraft(PATH);
    const second = askOpenDraft(PATH);
    await act(async () => {
      replies[1]!(json({ draft: 'new' }));
      await second;
      replies[0]!(json({ draft: 'old' }));
      await first;
    });
    expect(shown.result.current).toBe('new');
  });
});
