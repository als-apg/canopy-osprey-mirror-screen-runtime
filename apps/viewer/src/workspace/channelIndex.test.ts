// channelIndex: the folders and URLs asked for, the shape check and its caps,
// the session cache, the search's order, resolution and marks, and where
// the screens are (the optional `pages`).

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ListedScreen } from '../api.js';
import {
  CHANNEL_HITS_CAP,
  CHANNEL_INDEX_MAX_BYTES,
  CHANNEL_INDEX_MAX_CHANNELS,
  channelIndexUrl,
  channelTable,
  libraryFolders,
  libraryResolver,
  loadChannelTables,
  pageLookup,
  resetChannelTables,
  searchChannels,
} from './channelIndex.js';
import type { ChannelTable } from './channelIndex.js';

function listed(category: string, id: string, title = id, kind = 'ir'): ListedScreen {
  return { category, id, title, kind };
}

const SCREENS = [
  listed('library', 'gen/ring/qf1', 'Quadrupole QF1'),
  listed('library', 'gen/ring/rf', 'RF cavity'),
  listed('library', 'gen/ring/code', 'Code screen', 'code'),
  listed('library', 'old/a', 'Old A'),
  listed('library', 'top-level'),
  listed('drafts', 'mine/x'),
];

function table(folder: string, data: unknown): ChannelTable {
  const result = channelTable(folder, data);
  if (typeof result === 'string') throw new Error(result);
  return result;
}

afterEach(() => {
  resetChannelTables();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('libraryFolders and channelIndexUrl', () => {
  it('asks each library folder once, sorted, and none for drafts or top-level files', () => {
    expect(libraryFolders(SCREENS)).toEqual(['gen', 'old']);
  });

  it('puts the index beside the screens of its folder', () => {
    expect(channelIndexUrl('http://h/x/drafts/', 'gen')).toBe(
      'http://h/x/drafts/library/screens/gen/channel-index.json'
    );
    expect(channelIndexUrl('http://h/x/drafts', 'a b')).toBe(
      'http://h/x/drafts/library/screens/a%20b/channel-index.json'
    );
  });
});

describe('channelTable', () => {
  const ok = { version: 1, screens: ['a', 'b'], channels: { 'X:Y': [1, 0], Z: [0] } };

  it('accepts the format and keeps the index order', () => {
    const result = table('gen', ok);
    expect(result.names).toEqual(['X:Y', 'Z']);
    expect(result.text).toBe('x:y\nz');
    expect([...result.starts]).toEqual([0, 4]);
    expect(result.targets).toEqual([[1, 0], [0]]);
  });

  it.each([
    ['not an object', []],
    ['another version', { ...ok, version: 2 }],
    ['screens not a list of paths', { ...ok, screens: ['a', 3] }],
    ['an empty screen path', { ...ok, screens: [''] }],
    ['channels a list', { ...ok, channels: [] }],
    ['a channel without screens', { ...ok, channels: { A: [] } }],
    ['four screens for one channel', { ...ok, channels: { A: [0, 1, 0, 1] } }],
    ['a screen index out of range', { ...ok, channels: { A: [2] } }],
    ['a fractional index', { ...ok, channels: { A: [0.5] } }],
    ['a name with a line break', { ...ok, channels: { 'A\nB': [0] } }],
    ['pages a list', { ...ok, pages: [] }],
    ['a page of two items', { ...ok, pages: { a: [['Ring'], null] } }],
    ['a where that is no list', { ...ok, pages: { a: ['Ring', null, null] } }],
    ['an empty where label', { ...ok, pages: { a: [[''], null, null] } }],
    ['a tab that is no text', { ...ok, pages: { a: [[], 3, null] } }],
    ['an empty first tab', { ...ok, pages: { a: [[], 'Channels', ''] } }],
  ])('refuses %s', (_case, data) => {
    expect(typeof channelTable('gen', data)).toBe('string');
  });

  it('has no pages without the section, and reads each page with it', () => {
    expect(table('gen', ok).pages.size).toBe(0);
    const pages = table('gen', {
      ...ok,
      pages: {
        'card/qf1': [['Accumulator ring', 'AR01'], 'Operate', null],
        'card/qf1-channels': [['Accumulator ring', 'AR01'], 'Channels', 'card/qf1'],
        'place/ar': [[], null, null],
      },
    }).pages;
    expect([...pages]).toEqual([
      ['card/qf1', { where: ['Accumulator ring', 'AR01'], tab: 'Operate', first: null }],
      [
        'card/qf1-channels',
        { where: ['Accumulator ring', 'AR01'], tab: 'Channels', first: 'card/qf1' },
      ],
      ['place/ar', { where: [], tab: null, first: null }],
    ]);
  });

  it('refuses more channels than the cap', () => {
    const channels: Record<string, number[]> = {};
    for (let i = 0; i <= CHANNEL_INDEX_MAX_CHANNELS; i++) channels[`C${i}`] = [0];
    expect(channelTable('gen', { version: 1, screens: ['a'], channels })).toMatch(/more than/);
  });
});

describe('loadChannelTables', () => {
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
    const first = await loadChannelTables('http://h/d', ['gen', 'old']);
    const again = await loadChannelTables('http://h/d', ['gen', 'old']);
    expect(first.map((t) => t.folder)).toEqual(['gen']);
    expect(again[0]).toBe(first[0]);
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
    expect(await loadChannelTables('http://h/d', ['a', 'b', 'c'])).toEqual([]);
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
    expect(await loadChannelTables('http://h/d', ['gen', 'net'])).toEqual([]);
    down = false;
    const loaded = await loadChannelTables('http://h/d', ['gen', 'net']);
    expect(loaded.map((t) => t.folder)).toEqual(['gen', 'net']);
    expect(await loadChannelTables('http://h/d', ['gen', 'net'])).toEqual(loaded);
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
    expect(await loadChannelTables('http://h/d', ['declared', 'streamed'])).toEqual([]);
    expect(info.mock.calls.map(([note]) => String(note))).toEqual([
      expect.stringContaining('over 16777216 bytes'),
      expect.stringContaining('over 16777216 bytes'),
    ]);
  });
});

describe('searchChannels', () => {
  const resolve = libraryResolver(SCREENS);
  const gen = table('gen', {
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
  });
  const old = table('old', { version: 1, screens: ['a'], channels: { 'qf1:current': [0] } });

  it('lists exact names, then prefixes, then the rest, across folders', () => {
    const hits = searchChannels([gen, old], 'QF1:current', resolve);
    expect(hits.map((hit) => [hit.folder, hit.channel, hit.screen.title])).toEqual([
      ['gen', 'qf1:current', 'Quadrupole QF1'],
      ['gen', 'QF1:Current', 'RF cavity'],
      ['old', 'qf1:current', 'Old A'],
      ['gen', 'QF1:CURRENT:RAW', 'Quadrupole QF1'],
      ['gen', 'AR01:QF1:Current', 'Quadrupole QF1'],
    ]);
    expect(hits[4]!.match).toEqual([5, 16]);
  });

  it('skips a channel whose screens are not openable here', () => {
    const names = searchChannels([gen], 'only:', resolve).map((hit) => hit.channel);
    expect(names).toEqual([]);
  });

  it('needs 3 characters and caps the hits', () => {
    expect(searchChannels([gen], ' qf ', resolve)).toEqual([]);
    const channels: Record<string, number[]> = {};
    for (let i = 0; i < 50; i++) channels[`SR${String(i).padStart(2, '0')}:BPM`] = [0];
    const many = table('gen', { version: 1, screens: ['ring/qf1'], channels });
    expect(searchChannels([many], 'bpm', resolve)).toHaveLength(CHANNEL_HITS_CAP);
    expect(searchChannels([many], 'bpm', resolve, 5).map((hit) => hit.channel)).toEqual([
      'SR00:BPM',
      'SR01:BPM',
      'SR02:BPM',
      'SR03:BPM',
      'SR04:BPM',
    ]);
  });
});

describe('pageLookup', () => {
  const PAGES = [
    listed('library', 'gen/card/qf1', 'Quadrupole QF1'),
    listed('library', 'gen/card/qf1-channels', 'Quadrupole QF1'),
    listed('library', 'gen/card/qf2-channels', 'Quadrupole QF2'),
    listed('library', 'gen/ring/rf', 'RF cavity'),
    listed('drafts', 'gen/card/qf1'),
  ];
  const tables = [
    table('gen', {
      version: 1,
      screens: ['card/qf1'],
      channels: { A: [0] },
      pages: {
        'card/qf1': [['Accumulator ring', 'AR01'], 'Operate', null],
        'card/qf1-channels': [['Accumulator ring', 'AR01'], 'Channels', 'card/qf1'],
        'card/qf2-channels': [['Accumulator ring', 'AR02'], 'Channels', 'card/qf2'],
      },
    }),
  ];
  const lookup = pageLookup(tables, libraryResolver(PAGES));

  it('says where a library screen is and names its first tab', () => {
    expect(lookup(PAGES[0]!)).toEqual({
      where: ['Accumulator ring', 'AR01'],
      tab: 'Operate',
      first: null,
    });
    expect(lookup(PAGES[1]!)).toEqual({
      where: ['Accumulator ring', 'AR01'],
      tab: 'Channels',
      first: PAGES[0],
    });
  });

  it('names no first tab the manifest does not list, and nothing for a screen not named', () => {
    expect(lookup(PAGES[2]!)?.first).toBeNull();
    expect(lookup(PAGES[3]!)).toBeUndefined();
    expect(lookup(PAGES[4]!)).toBeUndefined();
  });
});
