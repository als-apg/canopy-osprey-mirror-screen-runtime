// channelIndexClient: the worker's session cache as the page sees it, searches
// answered as channelIndex.ts's searchChannels answers them, and a failed
// worker. The worker runs in-process (test/setup.ts).

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ListedScreen } from '../api.js';
import { inProcessChannelIndex } from '../test/channelIndexInProcess.js';
import {
  CHANNEL_INDEX_MAX_BYTES,
  channelTable,
  libraryResolver,
  searchChannels,
  type ChannelTable,
} from './channelIndex.js';
import {
  loadChannelIndexes,
  resetChannelIndex,
  searchChannelIndexes,
  type ChannelIndexWorker,
} from './channelIndexClient.js';

function listed(category: string, id: string, title = id, kind = 'ir'): ListedScreen {
  return { category, id, title, kind };
}

afterEach(() => {
  resetChannelIndex(inProcessChannelIndex);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('loadChannelIndexes', () => {
  const INDEX = { version: 1, screens: ['ring/qf1'], channels: { QF1: [0] } };

  function stub(answer: (url: string) => Response) {
    const fetch = vi.fn(async (url: string) => answer(url));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  }

  it('loads each folder once per session, a missing one included, with one note for it', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const fetch = stub((url) =>
      url.includes('/gen/')
        ? new Response(JSON.stringify(INDEX))
        : new Response('not found', { status: 404 })
    );
    const first = await loadChannelIndexes('http://h/d', ['gen', 'old']);
    const again = await loadChannelIndexes('http://h/d', ['gen', 'old']);
    expect(first.map((t) => t.folder)).toEqual(['gen']);
    expect(again).toEqual(first);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0]![0]).toContain('"old"');
  });

  it('leaves out a body that is not JSON, a refused shape and a failed request', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    stub((url) => {
      if (url.includes('/a/')) return new Response('{nope');
      if (url.includes('/b/')) return new Response(JSON.stringify({ version: 1 }));
      return new Response('', { status: 500, statusText: 'Server Error' });
    });
    expect(await loadChannelIndexes('http://h/d', ['a', 'b', 'c'])).toEqual([]);
    expect(info).toHaveBeenCalledTimes(3);
  });

  it('asks again after a server error or a failed request, and keeps the answer once it loads', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    let down = true;
    const fetch = vi.fn(async (url: string) => {
      if (url.includes('/net/') && down) throw new TypeError('Failed to fetch');
      if (down) return new Response('', { status: 503, statusText: 'Unavailable' });
      return new Response(JSON.stringify(INDEX));
    });
    vi.stubGlobal('fetch', fetch);
    expect(await loadChannelIndexes('http://h/d', ['gen', 'net'])).toEqual([]);
    down = false;
    const loaded = await loadChannelIndexes('http://h/d', ['gen', 'net']);
    expect(loaded.map((t) => t.folder)).toEqual(['gen', 'net']);
    expect(await loadChannelIndexes('http://h/d', ['gen', 'net'])).toEqual(loaded);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('refuses a body over 16 MB, by its length header or as it streams', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    stub((url) => {
      if (url.includes('/declared/')) {
        return new Response('{}', {
          headers: { 'Content-Length': String(CHANNEL_INDEX_MAX_BYTES + 1) },
        });
      }
      const chunk = new Uint8Array(1024 * 1024).fill(32);
      let sent = 0;
      return new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            if (sent > CHANNEL_INDEX_MAX_BYTES) controller.close();
            else {
              sent += chunk.byteLength;
              controller.enqueue(chunk);
            }
          },
        })
      );
    });
    expect(await loadChannelIndexes('http://h/d', ['declared', 'streamed'])).toEqual([]);
    expect(info.mock.calls.map(([note]) => String(note))).toEqual([
      expect.stringContaining('over 16777216 bytes'),
      expect.stringContaining('over 16777216 bytes'),
    ]);
  });
});

describe('searchChannelIndexes', () => {
  const SCREENS = [
    listed('library', 'gen/ring/qf1', 'Quadrupole QF1'),
    listed('library', 'gen/ring/rf', 'RF cavity'),
    listed('library', 'gen/ring/code', 'Code screen', 'code'),
    listed('library', 'old/a', 'Old A'),
  ];
  const GEN = {
    version: 1,
    screens: ['ring/qf1', 'ring/gone', 'ring/rf', 'ring/code'],
    channels: {
      'AR01:QF1:Current': [0],
      'qf1:current': [1, 0],
      'QF1:CURRENT:RAW': [0],
      'QF1:Current': [2],
      'Only:Gone:qf1:current': [1],
      'Only:Code:qf1:current': [3],
    },
  };
  const OLD = { version: 1, screens: ['a'], channels: { 'qf1:current': [0] } };

  function table(folder: string, data: unknown): ChannelTable {
    const result = channelTable(folder, data);
    if (typeof result === 'string') throw new Error(result);
    return result;
  }

  it('finds what searchChannels finds over the same index, screens included', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('/gen/') ? GEN : OLD)))
    );
    const loaded = await loadChannelIndexes('http://h/d', ['gen', 'old']);
    const expected = searchChannels(
      [table('gen', GEN), table('old', OLD)],
      'QF1:current',
      libraryResolver(SCREENS)
    );
    expect(expected).toHaveLength(5);
    const hits = await searchChannelIndexes(loaded, 'QF1:current', SCREENS);
    expect(hits).toEqual(expected);
    expect(hits[0]!.screen).toBe(SCREENS[0]);
    expect(await searchChannelIndexes(loaded, 'QF1:current', SCREENS.slice(1), 2)).toEqual(
      searchChannels(
        [table('gen', GEN), table('old', OLD)],
        'QF1:current',
        libraryResolver(SCREENS.slice(1)),
        2
      )
    );
  });

  it('answers empty when the worker fails, and starts a new one on the next ask', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(GEN)))
    );
    let broken: ChannelIndexWorker | null = null;
    resetChannelIndex(() => {
      if (broken) return inProcessChannelIndex();
      broken = { onmessage: null, onerror: null, postMessage: () => {}, terminate: () => {} };
      const worker = broken;
      queueMicrotask(() => worker.onerror?.(new Event('error')));
      return worker;
    });
    expect(await loadChannelIndexes('http://h/d', ['gen'])).toEqual([]);
    expect((await loadChannelIndexes('http://h/d', ['gen'])).map((f) => f.folder)).toEqual(['gen']);
  });
});
