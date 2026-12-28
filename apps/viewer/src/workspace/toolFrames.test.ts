// toolFrames: the requests about records to a tab's frame and their answers,
// the target a frame's view is of, and what TraceTab registers. The frames are
// fakes whose postMessage is recorded; answers are synthetic MessageEvents.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { createBackendBadgeStore } from '../backendBadge.js';
import type { BackendBadgeStore } from '../backendBadge.js';
import { ServicesContext } from '../services.js';
import type { ViewerServices } from '../services.js';
import {
  TOOL_REQUEST_TIMEOUT_MS,
  ToolNoAnswerError,
  backendTarget,
  createToolFrames,
  toolFrames,
} from './toolFrames.js';
import type { ToolFrames, ToolView } from './toolFrames.js';
import { toolSpec } from './tools.js';
import { TRACE_QUERY, TraceTab } from './TraceTab.js';
import type { TraceTabProps } from './TraceTab.js';

// Node 26 defines a global `localStorage` that is undefined without
// --localstorage-file and shadows jsdom's; canopy-shell's theme store reads
// it at import. Hoisted above the imports, this puts an in-memory Storage
// in its place when the global one is unusable.
vi.hoisted(() => {
  const g = globalThis as { localStorage?: Storage };
  if (typeof g.localStorage?.getItem === 'function') return;
  const data = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
});

const ORIGIN = window.location.origin;
const PNG = new Blob(['png'], { type: 'image/png' });
const PROD = { label: 'Production', binding: 'prod@1' };
const TEST = { label: 'Test', binding: 'test@2' };
const VIEW: ToolView = { tool: 'waveform', title: 'Orbit', target: PROD, valueSource: 'live' };
const OPEN = { show: 'live', source: '1-entry-41', record: { kind: 'tool' } } as const;

type Posted = Record<string, unknown> & { id: unknown };

function fakeFrame() {
  const post = vi.fn<(message: Posted, origin: string) => void>();
  const contentWindow = { postMessage: post } as unknown as Window;
  const element = { contentWindow } as HTMLIFrameElement;
  /** The id of the frame's latest request. */
  const id = () => post.mock.calls.at(-1)?.[0].id;
  return { element, contentWindow, post, id };
}

function send(source: Window | null, data: unknown, origin = ORIGIN) {
  window.dispatchEvent(new MessageEvent('message', { data, source, origin }));
}

/** How a promise stands after the microtasks: 'open', or what it settled with. */
async function settled(promise: Promise<unknown>): Promise<unknown> {
  const outcome = promise.catch((e: unknown) => e);
  await vi.advanceTimersByTimeAsync(0);
  return Promise.race([outcome, Promise.resolve('open')]);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('toolFrames requests', () => {
  let frames: ToolFrames;
  let frame: ReturnType<typeof fakeFrame>;
  let unregister: () => void;

  beforeEach(() => {
    frames = createToolFrames();
    frame = fakeFrame();
    unregister = frames.registerFrame('waveform:a', frame.element, () => VIEW);
  });

  const captured = (over: object = {}) => ({
    type: 'canopy:tool-captured',
    version: 1,
    id: frame.id(),
    part: { mode: 'live' },
    image: PNG,
    ...over,
  });

  it('asks the frame of the tab for a capture, and gives its part and picture', async () => {
    const other = fakeFrame();
    frames.registerFrame('waveform:b', other.element, () => VIEW);
    const answer = frames.capture('waveform:a', 5000);
    expect(frame.post).toHaveBeenCalledExactlyOnceWith(
      { type: 'canopy:tool-capture', version: 1, id: expect.anything() as unknown, maxBytes: 5000 },
      ORIGIN
    );
    expect(other.post).not.toHaveBeenCalled();
    send(frame.contentWindow, captured());
    await expect(answer).resolves.toEqual({ part: { mode: 'live' }, image: PNG });
  });

  it('asks the frame to open a record, and gives what the tool says of the view', async () => {
    const answer = frames.open('waveform:a', OPEN);
    expect(frame.post).toHaveBeenCalledExactlyOnceWith(
      { type: 'canopy:tool-open', version: 1, id: expect.anything() as unknown, ...OPEN },
      ORIGIN
    );
    const said = { linkable: false, query: 'pv=A&delta=1', live: true };
    send(frame.contentWindow, {
      type: 'canopy:tool-opened',
      version: 1,
      id: frame.id(),
      ...said,
    });
    await expect(answer).resolves.toEqual(said);
  });

  it('matches answers to requests by id, in any order', async () => {
    const first = frames.capture('waveform:a', 1);
    const firstId = frame.id();
    const second = frames.capture('waveform:a', 2);
    const secondId = frame.id();
    expect(secondId).not.toEqual(firstId);
    send(frame.contentWindow, captured({ id: secondId, part: 'second' }));
    send(frame.contentWindow, captured({ id: firstId, part: 'first' }));
    await expect(first).resolves.toMatchObject({ part: 'first' });
    await expect(second).resolves.toMatchObject({ part: 'second' });
  });

  it("gives the tool's error as its sentence", async () => {
    const answer = frames.capture('waveform:a', 1);
    const error = 'The settings alone are too large.';
    send(frame.contentWindow, {
      type: 'canopy:tool-captured',
      version: 1,
      id: frame.id(),
      error,
    });
    const reason = await settled(answer);
    expect(reason).toEqual(new Error(error));
    expect(reason).not.toBeInstanceOf(ToolNoAnswerError);
  });

  it('gives up after 10 seconds', async () => {
    const answer = frames.capture('waveform:a', 1);
    const reason = answer.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(TOOL_REQUEST_TIMEOUT_MS - 1);
    await expect(settled(answer)).resolves.toBe('open');
    await vi.advanceTimersByTimeAsync(1);
    await expect(reason).resolves.toBeInstanceOf(ToolNoAnswerError);
    await expect(reason).resolves.toHaveProperty(
      'message',
      'The tool did not answer within 10 seconds.'
    );
    expect(TOOL_REQUEST_TIMEOUT_MS).toBe(10_000);
  });

  it('takes no answer from another frame, window, origin, type or id', async () => {
    const other = fakeFrame();
    frames.registerFrame('waveform:b', other.element, () => VIEW);
    const answer = frames.capture('waveform:a', 1);
    send(other.contentWindow, captured());
    send(window, captured());
    send(null, captured());
    send(frame.contentWindow, captured(), 'https://evil.example');
    send(frame.contentWindow, captured({ type: 'canopy:tool-opened' }));
    send(frame.contentWindow, captured({ id: 'other' }));
    send(frame.contentWindow, 'canopy:tool-captured');
    send(frame.contentWindow, null);
    await expect(settled(answer)).resolves.toBe('open');
    send(frame.contentWindow, captured());
    await expect(answer).resolves.toMatchObject({ image: PNG });
  });

  it.each([
    ['another version', { version: 2 }],
    ['no picture', { image: undefined }],
    ['a picture that is no blob', { image: 'data:image/png;base64,' }],
    ['an error that is no sentence', { error: 42 }],
    ['an empty error', { error: '' }],
  ])('refuses a capture with %s', async (_label, over) => {
    const answer = frames.capture('waveform:a', 1);
    send(frame.contentWindow, captured(over));
    const reason = await settled(answer);
    expect(reason).toEqual(new Error('The tool gave an answer that the viewer cannot read.'));
    expect(reason).not.toBeInstanceOf(ToolNoAnswerError);
  });

  it.each(['linkable', 'query', 'live'])('refuses an opened answer without %s', async (field) => {
    const answer = frames.open('waveform:a', OPEN);
    const reply = { type: 'canopy:tool-opened', version: 1, linkable: true, query: '', live: true };
    send(frame.contentWindow, { ...reply, id: frame.id(), [field]: undefined });
    await expect(settled(answer)).resolves.toEqual(
      new Error('The tool gave an answer that the viewer cannot read.')
    );
  });

  it.each([
    ['closes', () => unregister()],
    ['unloads its document', () => frames.unloaded('waveform:a')],
  ])('ends an open request when the frame %s', async (_label, leave) => {
    const answer = frames.capture('waveform:a', 1);
    leave();
    const reason = await settled(answer);
    expect(reason).toBeInstanceOf(ToolNoAnswerError);
    expect(reason).toHaveProperty('message', 'The tool was closed or reloaded before it answered.');
  });

  it('leaves no listener and no timer behind, however a request ends', async () => {
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');
    const [answered, refused, silent] = [1, 2, 3].map((n) => {
      const outcome = frames.capture('waveform:a', n).catch((e: unknown) => e);
      return { outcome, id: frame.id() };
    });
    send(frame.contentWindow, captured({ id: answered.id }));
    send(frame.contentWindow, captured({ id: refused.id, error: 'No.' }));
    await vi.advanceTimersByTimeAsync(TOOL_REQUEST_TIMEOUT_MS);
    const closed = frames.capture('waveform:a', 4).catch((e: unknown) => e);
    unregister();
    await Promise.all([answered.outcome, refused.outcome, silent.outcome, closed]);
    const listeners = (calls: unknown[][]) =>
      calls.filter(([type]) => type === 'message').map(([, listener]) => listener);
    expect(listeners(added.mock.calls)).toHaveLength(4);
    expect(new Set(listeners(removed.mock.calls))).toEqual(new Set(listeners(added.mock.calls)));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives no answer for a tab without a frame', async () => {
    unregister();
    expect(frames.view('waveform:a')).toBeNull();
    await expect(frames.capture('waveform:a', 1)).rejects.toBeInstanceOf(ToolNoAnswerError);
    await expect(frames.open('waveform:a', OPEN)).rejects.toBeInstanceOf(ToolNoAnswerError);
    expect(() => {
      frames.unloaded('waveform:a');
      frames.setLive('waveform:a', true);
    }).not.toThrow();
  });

  it('keeps a newer frame of the tab when the older one unregisters', async () => {
    const newer = fakeFrame();
    frames.registerFrame('waveform:a', newer.element, () => ({ ...VIEW, title: 'New' }));
    unregister();
    expect(frames.view('waveform:a')?.title).toBe('New');
    const answer = settled(frames.capture('waveform:a', 1));
    expect(newer.post).toHaveBeenCalledOnce();
    await expect(answer).resolves.toBe('open');
  });
});

describe("the target of a frame's view", () => {
  let frames: ToolFrames;
  let frame: ReturnType<typeof fakeFrame>;
  let present: ToolView['target'];
  const target = () => frames.view('t')?.target;

  beforeEach(() => {
    frames = createToolFrames();
    frame = fakeFrame();
    present = PROD;
    frames.registerFrame('t', frame.element, () => ({ ...VIEW, target: present }));
  });

  it('is the present one while live was never reported', () => {
    expect(target()).toEqual(PROD);
    present = TEST;
    expect(target()).toEqual(TEST);
  });

  it('is the one in force when live last turned true', () => {
    frames.setLive('t', false);
    present = TEST;
    expect(target()).toEqual(TEST);
    frames.setLive('t', true);
    present = PROD;
    // Said again, it did not turn.
    frames.setLive('t', true);
    expect(target()).toEqual(TEST);
    frames.setLive('t', false);
    expect(target()).toEqual(PROD);
    frames.setLive('t', true);
    present = TEST;
    expect(target()).toEqual(PROD);
  });

  it("follows the opened answer's live", async () => {
    const answer = frames.open('t', OPEN);
    send(frame.contentWindow, {
      type: 'canopy:tool-opened',
      version: 1,
      id: frame.id(),
      linkable: false,
      query: '',
      live: true,
    });
    await answer;
    present = TEST;
    expect(target()).toEqual(PROD);
  });

  it('is forgotten with the document of the frame', () => {
    frames.setLive('t', true);
    present = TEST;
    frames.unloaded('t');
    expect(target()).toEqual(TEST);
  });

  it.each([
    ['none', null],
    ['one without a binding', { label: 'Production', binding: null }],
  ])('is not held at %s: the page had not heard of one yet', (_label, unknown) => {
    present = unknown;
    frames.setLive('t', true);
    expect(target()).toEqual(unknown);
    present = PROD;
    expect(target()).toEqual(PROD);
  });
});

describe('backendTarget', () => {
  it.each([
    ['no badge', null, null],
    [
      'a link that is up',
      { label: 'Production', binding: 'prod@1', link: 'up', lastBinding: 'prod@1' },
      PROD,
    ],
    [
      'a link that is down',
      { label: 'Production', binding: null, link: 'down', lastBinding: 'prod@1' },
      PROD,
    ],
    [
      'a target that is being changed',
      { label: null, binding: null, link: 'up', lastBinding: 'prod@1' },
      { label: null, binding: null },
    ],
  ] as const)('reads %s', (_label, badge, expected) => {
    expect(backendTarget(badge)).toEqual(expected);
  });
});

describe('TraceTab and its frame', () => {
  function renderTab(over: Partial<TraceTabProps> = {}, backend?: BackendBadgeStore) {
    const frames = createToolFrames();
    const props: TraceTabProps = {
      tool: toolSpec('waveform'),
      tabKey: 'waveform:a',
      mode: 'light',
      showing: true,
      path: 'trace/waveform.html',
      query: '',
      onQuery: vi.fn(),
      frames,
      ...over,
    };
    const services = backend && ({ backend, valueSource: 'live' } as unknown as ViewerServices);
    const element = (next: Partial<TraceTabProps> = {}) =>
      createElement(
        ServicesContext.Provider,
        { value: services ?? null },
        createElement(TraceTab, { ...props, ...next })
      );
    const utils = render(element());
    const iframe = utils.container.querySelector('iframe')!;
    const contentWindow = iframe.contentWindow!;
    const post = vi.spyOn(contentWindow, 'postMessage');
    const report = (fields: object) =>
      act(() => send(contentWindow, { type: TRACE_QUERY, ...fields }));
    return {
      ...utils,
      rerender: (next: Partial<TraceTabProps>) => utils.rerender(element(next)),
      props,
      frames,
      contentWindow,
      post,
      report,
    };
  }

  function backendOn(binding: string | null, label: string | null = 'Production') {
    const store = createBackendBadgeStore();
    const change = (nextBinding: string | null, nextLabel: string | null) =>
      act(() =>
        store.setBackend({
          name: null,
          label: nextLabel,
          notice: null,
          binding: nextBinding,
        } as Parameters<BackendBadgeStore['setBackend']>[0])
      );
    change(binding, label);
    return { store, change };
  }

  it('registers the tab with its tool, title, target and value source', () => {
    const { store } = backendOn('prod@1');
    const { frames, rerender } = renderTab({ title: 'Orbit' }, store);
    expect(frames.view('waveform:a')).toEqual(VIEW);
    rerender({ title: 'Orbit 2' });
    expect(frames.view('waveform:a')?.title).toBe('Orbit 2');
  });

  it("is titled by the tool's label without a title", () => {
    expect(renderTab().frames.view('waveform:a')?.title).toBe('Waveform');
  });

  it('is a view of mock values without services', () => {
    expect(renderTab().frames.view('waveform:a')).toMatchObject({
      target: null,
      valueSource: 'mock',
    });
  });

  it("registers in the page's frames by default", () => {
    const { unmount } = renderTab({ frames: undefined });
    expect(toolFrames.view('waveform:a')).not.toBeNull();
    unmount();
    expect(toolFrames.view('waveform:a')).toBeNull();
  });

  it('knows the first target of a page that had none when the tab opened', () => {
    const { store, change } = backendOn(null, null);
    const { frames } = renderTab({}, store);
    change('prod@1', 'Production');
    expect(frames.view('waveform:a')?.target).toEqual(PROD);
  });

  it('holds the target from the report in which live turns true', () => {
    const { store, change } = backendOn('prod@1');
    const { frames, report, props } = renderTab({}, store);
    report({ query: 'pv=A', live: false });
    change('test@2', 'Test');
    report({ query: 'pv=B', live: true });
    change('prod@3', 'Production');
    expect(frames.view('waveform:a')?.target).toEqual(TEST);
    expect(props.onQuery).toHaveBeenLastCalledWith('pv=B');
  });

  it('reads live beside a query it does not accept, and nothing else as live', () => {
    const { store, change } = backendOn('prod@1');
    const { frames, report, props } = renderTab({}, store);
    report({ query: 'pv=A', live: 'yes' });
    change('test@2', 'Test');
    expect(frames.view('waveform:a')?.target).toEqual(TEST);
    report({ query: 'A'.repeat(5000), live: true });
    change('prod@3', 'Production');
    expect(frames.view('waveform:a')?.target).toEqual(TEST);
    expect(props.onQuery).toHaveBeenCalledExactlyOnceWith('pv=A');
  });

  it('asks the frame it hosts', async () => {
    const { frames, contentWindow, post } = renderTab();
    const answer = frames.capture('waveform:a', 100);
    const request = post.mock.calls.at(-1)?.[0] as Posted;
    expect(request).toMatchObject({ type: 'canopy:tool-capture', maxBytes: 100 });
    send(contentWindow, {
      type: 'canopy:tool-captured',
      version: 1,
      id: request.id,
      part: {},
      image: PNG,
    });
    await expect(answer).resolves.toEqual({ part: {}, image: PNG });
  });

  it.each(['unmount', 'pagehide'] as const)('ends an open request on %s', async (how) => {
    const { frames, contentWindow, unmount } = renderTab();
    const answer = frames.capture('waveform:a', 100);
    const reason = answer.catch((e: unknown) => e);
    if (how === 'unmount') unmount();
    else contentWindow.dispatchEvent(new Event('pagehide'));
    await expect(reason).resolves.toBeInstanceOf(ToolNoAnswerError);
  });
});
