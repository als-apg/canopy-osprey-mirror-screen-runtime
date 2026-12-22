// The window's answer to the hub's record read: what it posts for a screen, a
// tool tab and a failed screen, that the read is no workspace command (no seq,
// no state, no retry, no input guard), and that a hub which does not announce
// the capability is never answered.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { armAgentGuard, windowGuard } from '../writeGate/guard.js';
import {
  RECORD_CAPABILITY,
  answerFor,
  recordAnswer,
  recordAnswerPath,
  type RecordAnswer,
} from './recordRead.js';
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

function state(active: string | null, kind: 'screen' | 'tool' = 'screen'): WorkspaceState {
  return {
    tabs: active === null ? [] : [{ key: active, kind, canBack: false, canForward: false }],
    active,
    layout: null,
    zoom: {},
    instances: {},
    toolMru: [],
    labels: {},
  };
}

describe('recordAnswer', () => {
  it('gives the full text of the showing screen, as the page returned it', () => {
    const read = vi.fn(() => ({ full: RECORD, inline: 'cut' }));
    expect(recordAnswer(state(SCREEN), read)).toEqual({ record: RECORD });
  });

  it('rejects not_a_screen for a tool tab and for an empty window, without building a record', () => {
    const read = vi.fn(() => ({ full: RECORD }));
    expect(recordAnswer(state('@trace', 'tool'), read)).toEqual({ reject: 'not_a_screen' });
    expect(recordAnswer(state(null), read)).toEqual({ reject: 'not_a_screen' });
    expect(read).not.toHaveBeenCalled();
  });

  it('rejects screen_failed for a screen that has no record', () => {
    expect(recordAnswer(state(SCREEN), () => null)).toEqual({ reject: 'screen_failed' });
  });

  it('puts a record in the body and a rejection in the query', () => {
    expect(answerFor({ record: RECORD })).toEqual({ body: RECORD });
    expect(answerFor({ reject: 'screen_failed' })).toEqual({ reject: 'screen_failed' });
    expect(recordAnswerPath('w 1', 'r-e1-1')).toBe('active/w%201/record?id=r-e1-1');
    expect(recordAnswerPath('w1', 'r-e1-1', 'not_a_screen')).toBe(
      'active/w1/record?id=r-e1-1&reject=not_a_screen'
    );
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

function harness(answer: () => RecordAnswer, status = 204) {
  const calls: Call[] = [];
  const streams: FakeStream[] = [];
  const front = { up: true, status };
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    await Promise.resolve();
    const u = new URL(String(input));
    const path = u.pathname.replace(/^\/app\/api\/workspace\//, '') + u.search;
    calls.push({ method: init?.method ?? 'GET', path, body: init?.body, headers: init?.headers });
    if (!front.up) throw new TypeError('Failed to fetch');
    if (path.includes('/record?')) return new Response(null, { status: front.status });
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
  const getState = vi.fn(() => state(SCREEN));
  const readRecord = vi.fn(answer);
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
    readRecord,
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
    answer: () => RecordAnswer,
    /** null: a hello without the key. */
    capabilities: string[] | null = [RECORD_CAPABILITY],
    status = 204
  ) {
    const h = harness(answer, status);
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
