// The channel index's worker side: fetches, parses and builds each folder's
// table (channelIndex.ts) and answers searches over them, off the page's main
// thread. channelIndex.worker.ts runs it in a module worker;
// channelIndexClient.ts is the page's side. The loading rules are in
// channelIndex.ts's header.
//
// Messages, page to worker:
//   { id, type: 'load', folders: [{ folder, url }] }
//       -> { id, loaded: [{ folder, url, pages }] }, the usable folders only
//   { type: 'screens', ids }           the library screen ids a hit may open
//   { id, type: 'search', urls, query, cap }
//       -> { id, hits: [{ folder, channel, match, screen }] }, `screen` the
//          path in the folder of the first listed screen of the channel

import {
  CHANNEL_INDEX_MAX_BYTES,
  channelTable,
  searchChannels,
  type ChannelHit,
  type ChannelTable,
  type IndexedPage,
} from './channelIndex.js';

/** A folder whose index loaded: where it is and its `pages`. */
export interface LoadedFolder {
  folder: string;
  url: string;
  pages: ReadonlyMap<string, IndexedPage>;
}

export type ChannelIndexRequest =
  | { id: number; type: 'load'; folders: readonly { folder: string; url: string }[] }
  | { type: 'screens'; ids: readonly string[] }
  | { id: number; type: 'search'; urls: readonly string[]; query: string; cap: number };

export type ChannelIndexReply =
  | { id: number; loaded: LoadedFolder[] }
  | { id: number; hits: ChannelHit<string>[] };

/** The worker's end of the channel: its global scope, or a test's in-process stand-in. */
export interface ChannelIndexPort {
  postMessage(message: ChannelIndexReply): void;
  onmessage: ((event: { data: ChannelIndexRequest }) => void) | null;
}

/** The body of `response` as text, refused past `max` bytes. */
async function boundedText(response: Response, max: number): Promise<string> {
  const declared = Number(response.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > max) throw new Error(`over ${max} bytes`);
  const body = response.body;
  if (!body) {
    const text = await response.text();
    if (text.length > max) throw new Error(`over ${max} bytes`);
    return text;
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new Error(`over ${max} bytes`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** One folder's load: its table (null when it cannot be used), and whether to keep the answer. */
interface TableLoad {
  table: ChannelTable | null;
  keep: boolean;
}

/** Fetches and checks one folder's index; null (with one note) when it cannot be used. */
async function loadTable(url: string, folder: string): Promise<TableLoad> {
  const skip = (why: string, keep = true): TableLoad => {
    console.info(`Quick open: no channel search in library folder "${folder}" (${url}: ${why})`);
    return { table: null, keep };
  };
  let response: Response;
  try {
    response = await fetch(url);
  } catch (error) {
    return skip(error instanceof Error ? error.message : String(error), false);
  }
  if (response.status === 404) return skip('no channel index');
  if (!response.ok) return skip(`${response.status} ${response.statusText}`, false);
  try {
    const table = channelTable(
      folder,
      JSON.parse(await boundedText(response, CHANNEL_INDEX_MAX_BYTES))
    );
    return typeof table === 'string' ? skip(table) : { table, keep: true };
  } catch (error) {
    return skip(error instanceof Error ? error.message : String(error));
  }
}

/** Answers `port`'s requests for the life of the worker. */
export function serveChannelIndex(port: ChannelIndexPort): void {
  /** The loads of the session, by URL: the kept answers and those on the way. */
  const loads = new Map<string, Promise<TableLoad>>();
  /** The tables loaded, by URL. */
  const tables = new Map<string, ChannelTable>();
  let listed = new Set<string>();

  const load = (url: string, folder: string): Promise<TableLoad> => {
    let pending = loads.get(url);
    if (!pending) {
      const started = loadTable(url, folder);
      pending = started;
      loads.set(url, started);
      void started.then(({ table, keep }) => {
        if (table) tables.set(url, table);
        if (!keep && loads.get(url) === started) loads.delete(url);
      });
    }
    return pending;
  };

  port.onmessage = ({ data }) => {
    if (data.type === 'screens') {
      listed = new Set(data.ids);
      return;
    }
    if (data.type === 'load') {
      const { id, folders } = data;
      void Promise.all(
        folders.map(async ({ folder, url }) => {
          const { table } = await load(url, folder);
          return table ? { folder, url, pages: table.pages } : null;
        })
      ).then((all) => {
        port.postMessage({ id, loaded: all.filter((f): f is LoadedFolder => f !== null) });
      });
      return;
    }
    const searched = data.urls
      .map((url) => tables.get(url))
      .filter((table): table is ChannelTable => table !== undefined);
    const hits = searchChannels(
      searched,
      data.query,
      (folder, path) => (listed.has(`${folder}/${path}`) ? path : undefined),
      data.cap
    );
    port.postMessage({ id: data.id, hits });
  };
}
