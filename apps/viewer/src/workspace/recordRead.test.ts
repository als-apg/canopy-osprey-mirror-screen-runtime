// The window's answer to the hub's record read: what it posts for a screen, a
// tool tab and a failed screen, with and without the picture, that the read is
// no workspace command (no seq, no state, no retry, no input guard), and that a
// hub which does not announce the capability is never answered. The stand-in
// hub of the e2e tests (e2e/workspaceHub.mjs) reads what the window sends.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToolRecord } from '@slaclab/canopy-screen-runtime';
// @ts-expect-error a plain ESM module without types
import { emptyState, routeWorkspace, WorkspaceHub } from '../../e2e/workspaceHub.mjs';
import { captureToolRecord } from '../record/toolRecord.js';
import { armAgentGuard, windowGuard } from '../writeGate/guard.js';
import {
  IMAGE_MAX_BYTES,
  RECORD_CAPABILITY,
  SCREEN_IMAGE_MS,
  answerFor,
  recordAnswer,
  recordAnswerPath,
  screenElement,
  type RecordAnswer,
  type RecordSources,
} from './recordRead.js';
import { ToolNoAnswerError, createToolFrames, toolFrames } from './toolFrames.js';
import type { WorkspaceState } from './workspaceState.js';
import {
  createWorkspaceSync,
  type EventStream,
  type SyncDocument,
  type SyncWindow,
} from './workspaceSync.js';

/** A record text that JSON.parse/stringify would not give back byte for byte. */
const RECORD =
  '{"format":"canopy-screen-record","version":1,"widgets":[{"channels":["SR:BPM:01:X"],"unit":"µm","value":5e-7}]}';

const SCREEN = 'library/area/view.screen.json';
const TOOL_TAB = '@waveform';

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 13, 10, 255]);
const PNG = new Blob([PNG_BYTES], { type: 'image/png' });

/** A picture of `size` bytes, none of which are made. */
function pictureOf(size: number): Blob {
  return Object.defineProperty(new Blob([PNG_BYTES], { type: 'image/png' }), 'size', {
    value: size,
  });
}

function state(active: string | null, kind: 'screen' | 'tool' = 'screen'): WorkspaceState {
  return {
    tabs: active === null ? [] : [{ key: active, kind, canBack: false, canForward: false }],
    active,
    layout: null,
    zoom: {},
    instances:
      active === null || kind === 'screen'
        ? {}
        : { [active]: { tool: active.slice(1), n: 1, query: '', view: null } },
    toolMru: [],
    labels: {},
  };
}

function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

async function textOf(blob: Blob): Promise<string> {
  return new TextDecoder().decode(await bytesOf(blob));
}

describe('recordAnswer', () => {
  let current: WorkspaceState;
  let element: HTMLElement | null;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    current = state(SCREEN);
    element = document.createElement('div');
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    warn.mockRestore();
  });

  function sources(over: Partial<RecordSources> = {}) {
    return {
      getState: () => current,
      keepsRecords: (tool: string) => tool === 'waveform',
      screen: vi.fn(() => ({ full: RECORD, inline: 'cut' })),
      element: vi.fn(() => element),
      picture: vi.fn(async () => PNG),
      tool: vi.fn(async () => ({ record: RECORD, image: PNG })),
      ...over,
    };
  }

  it('gives the full text of the showing screen, as the page returned it', async () => {
    const from = sources();
    expect(await recordAnswer(from, false)).toEqual({ record: RECORD });
    expect(from.picture).not.toHaveBeenCalled();
  });

  it('gives the picture of the showing screen beside its record when asked', async () => {
    const from = sources();
    expect(await recordAnswer(from, true)).toEqual({ record: RECORD, image: PNG });
    expect(from.element).toHaveBeenCalledWith(SCREEN);
    expect(from.picture).toHaveBeenCalledWith(element);
  });

  it('gives the record, and the picture when asked, of a tool that keeps records', async () => {
    current = state(TOOL_TAB, 'tool');
    const from = sources();
    expect(await recordAnswer(from, false)).toEqual({ record: RECORD });
    expect(await recordAnswer(from, true)).toEqual({ record: RECORD, image: PNG });
    expect(from.tool).toHaveBeenCalledWith(TOOL_TAB);
    expect(from.screen).not.toHaveBeenCalled();
    expect(from.picture).not.toHaveBeenCalled();
  });

  it('rejects not_a_screen for a tool without records and for an empty window', async () => {
    const from = sources();
    for (const empty of [state('@trace', 'tool'), state(null)]) {
      current = empty;
      expect(await recordAnswer(from, true)).toEqual({ reject: 'not_a_screen' });
    }
    expect(from.screen).not.toHaveBeenCalled();
    expect(from.tool).not.toHaveBeenCalled();
  });

  it('rejects screen_failed for a screen that has no record', async () => {
    const from = sources({ screen: () => null });
    expect(await recordAnswer(from, true)).toEqual({ reject: 'screen_failed' });
    expect(from.picture).not.toHaveBeenCalled();
  });

  it('rejects capture_failed for a tool that refuses, and gives nothing for one that is silent', async () => {
    current = state(TOOL_TAB, 'tool');
    const refusing = sources({ tool: () => Promise.reject(new Error('No data yet.')) });
    expect(await recordAnswer(refusing, true)).toEqual({ reject: 'capture_failed' });
    const silent = sources({ tool: () => Promise.reject(new ToolNoAnswerError('No answer.')) });
    expect(await recordAnswer(silent, true)).toBeNull();
  });

  it('leaves out a picture above the limit, of a screen and of a tool', async () => {
    const at = pictureOf(IMAGE_MAX_BYTES);
    const above = pictureOf(IMAGE_MAX_BYTES + 1);
    expect(await recordAnswer(sources({ picture: async () => at }), true)).toHaveProperty('image');
    expect(await recordAnswer(sources({ picture: async () => above }), true)).toEqual({
      record: RECORD,
    });
    current = state(TOOL_TAB, 'tool');
    const tool = async () => ({ record: RECORD, image: above });
    expect(await recordAnswer(sources({ tool }), true)).toEqual({ record: RECORD });
  });

  it('gives the record alone when the picture fails, is late, or no screen is drawn', async () => {
    const failing = sources({ picture: () => Promise.reject(new Error('tainted')) });
    expect(await recordAnswer(failing, true)).toEqual({ record: RECORD });

    vi.useFakeTimers();
    const late = recordAnswer(sources({ picture: () => new Promise(() => undefined) }), true);
    await vi.advanceTimersByTimeAsync(SCREEN_IMAGE_MS);
    expect(await late).toEqual({ record: RECORD });

    element = null;
    expect(await recordAnswer(sources(), true)).toEqual({ record: RECORD });
  });

  it('gives no picture of a tab that left the view or drew another screen meanwhile', async () => {
    const leaving = async () => {
      current = state('library/area/other.screen.json');
      return PNG;
    };
    expect(await recordAnswer(sources({ picture: leaving }), true)).toEqual({ record: RECORD });

    current = state(SCREEN);
    const redrawing = async () => {
      element = document.createElement('div');
      return PNG;
    };
    expect(await recordAnswer(sources({ picture: redrawing }), true)).toEqual({ record: RECORD });
  });

  it('keeps to the tool tab that was on view when another tab takes its place', async () => {
    current = state(TOOL_TAB, 'tool');
    const from = sources({
      tool: vi.fn(async (key: string) => {
        current = state(SCREEN);
        return { record: `record of ${key}`, image: PNG };
      }),
    });
    expect(await recordAnswer(from, true)).toEqual({ record: `record of ${TOOL_TAB}`, image: PNG });
    expect(from.screen).not.toHaveBeenCalled();
  });

  it('gives the record of a tab on recorded data as the tool states it', async () => {
    const fixtures = '../../../../packages/runtime/src/record/fixtures/';
    const path = createRequire(import.meta.url).resolve(`${fixtures}waveform-from-record.json`);
    const example = JSON.parse(readFileSync(path, 'utf8')) as ToolRecord;
    const { tool, mode, summary, channels, curves, columns, ...rest } = example;
    const { statistics, fits, stripCharts, truncated } = rest;
    const { title, ...toolPart } = tool;
    const shown = { summary, channels, curves, columns, statistics, fits, stripCharts, truncated };
    const frames = {
      ...createToolFrames(),
      view: () => ({ tool: tool.id, title, target: rest.target, valueSource: rest.valueSource }),
      capture: async () => ({ part: { tool: toolPart, mode, ...shown }, image: PNG }),
    };
    current = state(TOOL_TAB, 'tool');
    const answer = await recordAnswer(
      sources({ tool: (key) => captureToolRecord(key, frames) }),
      true
    );
    const { record, image } = answer as { record: string; image: Blob };
    expect(JSON.parse(record)).toMatchObject({ kind: 'tool', mode: 'recorded', curves });
    expect(image).toBe(PNG);
  });

  it('puts a record in the body and a rejection in the query', () => {
    expect(answerFor({ record: RECORD })).toEqual({ body: RECORD });
    expect(answerFor({ reject: 'screen_failed' })).toEqual({ reject: 'screen_failed' });
    expect(recordAnswerPath('w 1', 'r-e1-1')).toBe('active/w%201/record?id=r-e1-1');
    expect(recordAnswerPath('w1', 'r-e1-1', 'not_a_screen')).toBe(
      'active/w1/record?id=r-e1-1&reject=not_a_screen'
    );
  });

  it('puts a record and its picture in one form, the record as JSON', async () => {
    const { body, reject } = answerFor({ record: RECORD, image: PNG });
    expect(reject).toBeUndefined();
    const form = body as FormData;
    expect([...form.keys()]).toEqual(['record', 'image']);
    expect((form.get('record') as File).type).toBe('application/json');
    expect(await textOf(form.get('record') as File)).toBe(RECORD);
    expect((form.get('image') as File).type).toBe('image/png');
  });
});

describe('screenElement', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('finds the box of the screen in the pane of the tab, zoomed or not', () => {
    const zoomed = 'library/a.screen.json?P=SR"1"';
    for (const [key, box] of [
      [SCREEN, 'viewer-screen'],
      [zoomed, 'viewer-zoom'],
      ['library/loading.screen.json', 'viewer-status'],
    ]) {
      const pane = document.createElement('div');
      pane.className = 'workspace__screen';
      pane.dataset.tabKey = key;
      pane.innerHTML = `<div class="viewer-canvas"><div class="${box}"></div></div>`;
      document.body.append(pane);
    }
    expect(screenElement(SCREEN)?.className).toBe('viewer-screen');
    expect(screenElement(zoomed)?.className).toBe('viewer-zoom');
    expect(screenElement('library/loading.screen.json')).toBeNull();
    expect(screenElement(TOOL_TAB)).toBeNull();
  });
});

// --- the read through the window sync ------------------------------------------------

class FakeStream implements EventStream {
  onerror: ((event: Event) => void) | null = null;
  closed = false;
  private listeners = new Map<string, ((event: MessageEvent) => void)[]>();
  addEventListener(type: string, listener: (event: MessageEvent) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  emit(type: string, data: unknown = {}): void {
    for (const l of this.listeners.get(type) ?? []) {
      l(new MessageEvent(type, { data: JSON.stringify(data) }));
    }
  }
  close(): void {
    this.closed = true;
  }
}

interface Call {
  method: string;
  path: string;
  body: unknown;
  headers: unknown;
}

const BASE = 'http://front.test/app/';

type Answer = (image: boolean) => RecordAnswer | null | Promise<RecordAnswer | null>;

function harness(answer: Answer | null, status = 204, tab = state(SCREEN)) {
  const calls: Call[] = [];
  const streams: FakeStream[] = [];
  const front = { up: true, status, refusesForms: 0 };
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    await Promise.resolve();
    const u = new URL(String(input));
    const path = u.pathname.replace(/^\/app\/api\/workspace\//, '') + u.search;
    calls.push({ method: init?.method ?? 'GET', path, body: init?.body, headers: init?.headers });
    if (!front.up) throw new TypeError('Failed to fetch');
    if (path.includes('/record?')) {
      const refused = front.refusesForms !== 0 && init?.body instanceof FormData;
      return new Response(null, { status: refused ? front.refusesForms : front.status });
    }
    return new Response('{}', { status: 200 });
  });
  const win = Object.assign(new EventTarget(), {
    innerWidth: 800,
    innerHeight: 600,
    top: null,
  }) as unknown as SyncWindow;
  const doc = Object.assign(new EventTarget(), {
    visibilityState: 'visible' as DocumentVisibilityState,
    defaultView: win,
    hasFocus: () => true,
  }) as unknown as SyncDocument;
  const getState = vi.fn(() => tab);
  const readRecord = vi.fn(answer ?? (() => null));
  const sync = createWorkspaceSync({
    workspace: { path: 'api/workspace', protocol: 1 } as never,
    getState,
    baseURI: BASE,
    fetch: fetch as unknown as typeof globalThis.fetch,
    openStream: () => {
      const s = new FakeStream();
      streams.push(s);
      return s;
    },
    win,
    doc,
    reread: async () => ({ status: 'advertised', workspace: { path: 'api/workspace' } }) as never,
    randomId: () => 'w1',
    keepsRecords: (tool) => tool === 'waveform',
    ...(answer !== null && { readRecord }),
  });
  const stream = () => streams[streams.length - 1]!;
  const records = () => calls.filter((c) => c.path.includes('/record?'));
  return { sync, calls, streams, stream, front, getState, readRecord, records };
}

async function settle(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

describe('the window answers a read_record event', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Start, claim, and open a stream whose hello lists `capabilities`. */
  async function activeWindow(
    /** null: the page's own answer, over `tab`. */
    answer: Answer | null,
    /** null: a hello without the key. */
    capabilities: string[] | null = [RECORD_CAPABILITY],
    status = 204,
    tab = state(SCREEN)
  ) {
    const h = harness(answer, status, tab);
    h.sync.start();
    await settle();
    const hello: Record<string, unknown> = { epoch: 'e1', activeWindow: 'w1', seq: 1 };
    if (capabilities !== null) hello.capabilities = capabilities;
    h.stream().emit('hello', hello);
    await settle();
    expect(h.sync.isActive()).toBe(true);
    return h;
  }

  it('posts the record text of a screen under the request id, byte for byte', async () => {
    const h = await activeWindow(() => ({ record: RECORD }));
    h.stream().emit('read_record', { id: 'r-e1-1' });
    await settle();
    expect(h.records()).toEqual([
      {
        method: 'POST',
        path: 'active/w1/record?id=r-e1-1',
        body: RECORD,
        headers: { 'Content-Type': 'application/json' },
      },
    ]);
  });

  it('asks for the picture only when the event says image: true', async () => {
    const h = await activeWindow(() => ({ record: RECORD }));
    for (const image of [undefined, false, 'yes', 1, true]) {
      h.stream().emit('read_record', { id: 'r-e1-1', image });
    }
    await settle();
    expect(h.readRecord.mock.calls).toEqual([[false], [false], [false], [false], [true]]);
  });

  it('asks the frame of a tool tab only when the tool keeps records', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const postMessage = vi.fn((request: { id: number }) => {
      const data = { type: 'canopy:tool-captured', version: 1, id: request.id, error: 'No data.' };
      const { origin } = window.location;
      window.dispatchEvent(new MessageEvent('message', { data, source: contentWindow, origin }));
    });
    const contentWindow = { postMessage } as unknown as Window;
    for (const [tool, reason, asked] of [
      ['waveform', 'capture_failed', 1],
      ['trace', 'not_a_screen', 0],
    ] as const) {
      postMessage.mockClear();
      const key = `@${tool}`;
      const unregister = toolFrames.registerFrame(
        key,
        { contentWindow } as HTMLIFrameElement,
        () => ({ tool, title: tool, target: null, valueSource: 'mock' })
      );
      const h = await activeWindow(null, [RECORD_CAPABILITY], 204, state(key, 'tool'));
      h.stream().emit('read_record', { id: 'r-e1-1', image: true });
      await settle();
      expect(h.records()).toMatchObject([{ path: `active/w1/record?id=r-e1-1&reject=${reason}` }]);
      expect(postMessage).toHaveBeenCalledTimes(asked);
      h.sync.stop();
      unregister();
    }
    warn.mockRestore();
  });

  it('posts record and picture as one form, whose type fetch sets', async () => {
    const h = await activeWindow(() => ({ record: RECORD, image: PNG }));
    h.stream().emit('read_record', { id: 'r-e1-1', image: true });
    await settle();
    expect(h.records()).toHaveLength(1);
    const [call] = h.records();
    expect(call).toMatchObject({ method: 'POST', path: 'active/w1/record?id=r-e1-1' });
    expect(call!.headers).toBeUndefined();
    expect([...(call!.body as FormData).keys()]).toEqual(['record', 'image']);
  });

  it('sends the record alone, once, after the form was refused', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const status of [413, 422]) {
      const h = await activeWindow(() => ({ record: RECORD, image: PNG }));
      h.front.refusesForms = status;
      h.stream().emit('read_record', { id: 'r-e1-1', image: true });
      await settle(120_000);
      expect(h.records()).toHaveLength(2);
      expect(h.records()[0]!.body).toBeInstanceOf(FormData);
      expect(h.records()[1]).toEqual({
        method: 'POST',
        path: 'active/w1/record?id=r-e1-1',
        body: RECORD,
        headers: { 'Content-Type': 'application/json' },
      });
      h.sync.stop();
    }
    warn.mockRestore();
  });

  it('sends nothing more when the read itself is over, and never repeats a record', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const status of [404, 409, 503]) {
      const h = await activeWindow(() => ({ record: RECORD, image: PNG }));
      h.front.refusesForms = status;
      h.stream().emit('read_record', { id: 'r-e1-1', image: true });
      await settle(120_000);
      expect(h.records(), `${status}`).toHaveLength(1);
      h.sync.stop();
    }
    const alone = await activeWindow(() => ({ record: RECORD }), [RECORD_CAPABILITY], 413);
    alone.stream().emit('read_record', { id: 'r-e1-1', image: true });
    await settle(120_000);
    expect(alone.records()).toHaveLength(1);
    warn.mockRestore();
  });

  it('sends nothing without an answer, and nothing after the stream of the read ended', async () => {
    const silent = await activeWindow(() => null);
    silent.stream().emit('read_record', { id: 'r-e1-1', image: true });
    await settle(1_000);
    expect(silent.records()).toEqual([]);
    silent.sync.stop();

    let captured!: (answer: RecordAnswer) => void;
    const h = await activeWindow(() => new Promise((resolve) => (captured = resolve)));
    h.stream().emit('read_record', { id: 'r-e1-1', image: true });
    await settle();
    h.stream().onerror?.(new Event('error'));
    await settle();
    captured({ record: RECORD, image: PNG });
    await settle(1_000);
    expect(h.records()).toEqual([]);
  });

  it('answers a tool tab not_a_screen and a failed screen screen_failed, without a body', async () => {
    const tool = await activeWindow(() => ({ reject: 'not_a_screen' }));
    tool.stream().emit('read_record', { id: 'r-e1-1' });
    await settle();
    expect(tool.records()).toMatchObject([
      { path: 'active/w1/record?id=r-e1-1&reject=not_a_screen', body: undefined },
    ]);
    tool.sync.stop();

    const failed = await activeWindow(() => ({ reject: 'screen_failed' }));
    failed.stream().emit('read_record', { id: 'r-e1-2' });
    await settle();
    expect(failed.records()).toMatchObject([
      { path: 'active/w1/record?id=r-e1-2&reject=screen_failed', body: undefined },
    ]);
  });

  it('answers screen_failed when the record cannot be built', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const h = await activeWindow(() => {
      throw new Error('boom');
    });
    h.stream().emit('read_record', { id: 'r-e1-1' });
    await settle();
    expect(h.records()).toMatchObject([
      { path: 'active/w1/record?id=r-e1-1&reject=screen_failed' },
    ]);
    warn.mockRestore();
  });

  it('changes nothing else: no report, no seq, no state read', async () => {
    const h = await activeWindow(() => ({ record: RECORD }));
    const seq = h.sync.seq();
    const before = h.calls.length;
    const stateReads = h.getState.mock.calls.length;
    h.stream().emit('read_record', { id: 'r-e1-1' });
    await settle(1_000);
    expect(h.calls.slice(before).map((c) => c.path)).toEqual(['active/w1/record?id=r-e1-1']);
    expect(h.sync.seq()).toBe(seq);
    expect(h.getState.mock.calls.length).toBe(stateReads);
    expect(h.sync.isActive()).toBe(true);
  });

  it('does not arm the input guard: a write started right after a read is not refused', async () => {
    const h = await activeWindow(() => ({ record: RECORD }));
    expect(windowGuard.isArmed()).toBe(false);
    h.stream().emit('read_record', { id: 'r-e1-1' });
    expect(windowGuard.isArmed()).toBe(false);
    await settle();
    expect(h.records()).toHaveLength(1);
    expect(windowGuard.isArmed()).toBe(false);
    // The guard a workspace change arms, for contrast: that one refuses.
    const arm = armAgentGuard();
    expect(windowGuard.isArmed()).toBe(true);
    arm.drop();
    expect(windowGuard.isArmed()).toBe(false);
  });

  it('sends the answer once, outside the backoff: a failed post is not retried', async () => {
    const h = await activeWindow(() => ({ record: RECORD }));
    h.front.up = false;
    h.stream().emit('read_record', { id: 'r-e1-1' });
    await settle();
    h.front.up = true;
    const after = h.calls.length;
    await settle(120_000);
    expect(h.records()).toHaveLength(1);
    expect(h.calls.slice(after)).toEqual([]);
  });

  it('does not retry a 5xx answer either, and logs a refusal without leaving the slot', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const busy = await activeWindow(() => ({ record: RECORD }), [RECORD_CAPABILITY], 503);
    busy.stream().emit('read_record', { id: 'r-e1-1' });
    await settle(120_000);
    expect(busy.records()).toHaveLength(1);
    busy.sync.stop();

    const late = await activeWindow(() => ({ record: RECORD }), [RECORD_CAPABILITY], 409);
    late.stream().emit('read_record', { id: 'r-e1-1' });
    await settle();
    expect(late.sync.isActive()).toBe(true);
    expect(late.stream().closed).toBe(false);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('never answers a hub whose hello does not announce the capability', async () => {
    for (const capabilities of [null, [], ['manifest-events']]) {
      const h = await activeWindow(() => ({ record: RECORD }), capabilities);
      h.stream().emit('read_record', { id: 'r-e1-1' });
      await settle(1_000);
      expect(h.records(), JSON.stringify(capabilities)).toEqual([]);
      expect(h.readRecord).not.toHaveBeenCalled();
      h.sync.stop();
    }
  });

  it('ignores a read on a replaced stream, and a read without an id', async () => {
    const h = await activeWindow(() => ({ record: RECORD }));
    const old = h.stream();
    old.emit('read_record', {});
    old.emit('read_record', { id: 7 });
    await settle();
    expect(h.records()).toEqual([]);
    // The hub ends the stream; the window re-claims and opens a new one.
    old.onerror?.(new Event('error'));
    await settle();
    expect(h.streams.length).toBe(2);
    old.emit('read_record', { id: 'r-e1-1' });
    await settle();
    expect(h.records()).toEqual([]);
  });

  it('asks the capability of each stream anew', async () => {
    const h = await activeWindow(() => ({ record: RECORD }));
    h.stream().onerror?.(new Event('error'));
    await settle();
    h.stream().emit('hello', { epoch: 'e2', activeWindow: 'w1', seq: 2 });
    h.stream().emit('read_record', { id: 'r-e2-1' });
    await settle();
    expect(h.records()).toEqual([]);
  });
});

// --- what the stand-in hub makes of the answer -------------------------------------------

describe('the stand-in hub takes a record with its picture', () => {
  const BOUNDARY = 'canopy-form';
  const FORM = { 'Content-Type': `multipart/form-data; boundary=${BOUNDARY}` };

  /** `form` as a browser sends it. */
  async function encoded(form: FormData): Promise<Uint8Array> {
    const chunks: (Uint8Array | string)[] = [];
    for (const [name, value] of form.entries()) {
      const file = value as File;
      chunks.push(
        `--${BOUNDARY}\r\nContent-Disposition: form-data; name="${name}"; filename="${file.name}"\r\n` +
          `Content-Type: ${file.type}\r\n\r\n`,
        await bytesOf(file),
        '\r\n'
      );
    }
    chunks.push(`--${BOUNDARY}--\r\n`);
    return bytesOf(new Blob(chunks as BlobPart[]));
  }

  function asked() {
    const hub = new WorkspaceHub({ epoch: 'e1', now: () => 0 });
    hub.claim({ windowId: 'w1', seq: 1, shown: true, state: emptyState() });
    const events: { event: string; data: unknown }[] = [];
    hub.connect('w1', { send: (e: never) => events.push(e), end: () => undefined });
    const read = hub.startRead() as { id: string; outcome: unknown };
    const post = (body: string | Uint8Array, headers: Record<string, string>) =>
      routeWorkspace(hub, {
        method: 'POST',
        path: recordAnswerPath('w1', read.id),
        headers,
        body,
      }) as { status: number; body?: { code: string } };
    return { events, read, post };
  }

  const form = (record: string, image: Blob = PNG) =>
    encoded(answerFor({ record, image }).body as FormData);

  it('asks for the picture and gives both on, the record byte for byte', async () => {
    const { events, read, post } = asked();
    expect(events.at(-1)).toEqual({ event: 'read_record', data: { id: read.id, image: true } });
    const record = `${RECORD}\r\n--${BOUNDARY.slice(0, 5)}\n`;
    expect(post(await form(record), FORM).status).toBe(204);
    expect(read.outcome).toEqual({ record, image: btoa(String.fromCharCode(...PNG_BYTES)) });
  });

  it('refuses a part above its limit and keeps the read open for the record alone', async () => {
    const { read, post } = asked();
    const big = new Uint8Array(IMAGE_MAX_BYTES + 1);
    big.set(PNG_BYTES);
    expect(post(await form(RECORD, new Blob([big])), FORM)).toMatchObject({
      status: 413,
      body: { code: 'too_large' },
    });
    expect(post(await form('x'.repeat(1_048_577)), FORM).status).toBe(413);
    expect(read.outcome).toBeNull();
    expect(post(RECORD, { 'Content-Type': 'application/json' }).status).toBe(204);
    expect(read.outcome).toEqual({ record: RECORD });
  });

  it('takes both parts at their limits', async () => {
    const { read, post } = asked();
    const big = new Uint8Array(IMAGE_MAX_BYTES);
    big.set(PNG_BYTES);
    expect(post(await form('x'.repeat(1_048_576), new Blob([big])), FORM).status).toBe(204);
    expect(read.outcome).not.toBeNull();
  });

  it('refuses a form that is not one record and one PNG', async () => {
    const { read, post } = asked();
    const only = new FormData();
    only.append('record', new Blob([RECORD]));
    for (const body of [
      await encoded(only),
      await form(RECORD, new Blob(['GIF89a'])),
      await form(''),
      new TextEncoder().encode(RECORD),
    ]) {
      expect(post(body, FORM)).toMatchObject({ status: 422, body: { code: 'invalid_answer' } });
    }
    expect(read.outcome).toBeNull();
  });
});
