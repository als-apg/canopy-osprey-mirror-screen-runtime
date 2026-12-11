// The page's side of the channel index worker (channelIndexWorker.ts): one
// worker for the session, started on the first load, holding every folder's
// table. Loads answer with the usable folders and their `pages` (small: one
// row per screen); searches answer with hits whose screen this side looks up
// in the manifest. Should the worker fail, every pending ask answers empty
// (one console note) and the next ask starts a new worker.

import type { ListedScreen } from '../api.js';
import {
  CHANNEL_HITS_CAP,
  channelIndexUrl,
  libraryResolver,
  libraryScreenIds,
  type ChannelHit,
} from './channelIndex.js';
import type { ChannelIndexReply, ChannelIndexRequest, LoadedFolder } from './channelIndexWorker.js';

export type { LoadedFolder } from './channelIndexWorker.js';

/** What the client needs of a worker. */
export interface ChannelIndexWorker {
  postMessage(message: ChannelIndexRequest): void;
  onmessage: ((event: { data: ChannelIndexReply }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  terminate(): void;
}

/** Starts the worker. */
export type ChannelIndexSpawn = () => ChannelIndexWorker;

const moduleWorker: ChannelIndexSpawn = () =>
  new Worker(new URL('./channelIndex.worker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as ChannelIndexWorker;

let spawn: ChannelIndexSpawn = moduleWorker;
let worker: ChannelIndexWorker | null = null;
let nextId = 1;
const pending = new Map<number, (reply: ChannelIndexReply | null) => void>();
/** The screens last told to the worker. */
let told: readonly ListedScreen[] | null = null;

function fail(why: unknown): void {
  console.info(
    `Quick open: channel search stopped (${why instanceof Error ? why.message : String(why)})`
  );
  worker?.terminate();
  worker = null;
  told = null;
  const waiting = [...pending.values()];
  pending.clear();
  for (const answer of waiting) answer(null);
}

function current(): ChannelIndexWorker | null {
  if (worker) return worker;
  try {
    worker = spawn();
  } catch (error) {
    fail(error);
    return null;
  }
  worker.onmessage = ({ data }) => {
    const answer = pending.get(data.id);
    pending.delete(data.id);
    answer?.(data);
  };
  worker.onerror = (event) =>
    fail(event instanceof ErrorEvent ? event.message || 'worker error' : 'worker error');
  return worker;
}

function ask(request: ChannelIndexRequest & { id: number }): Promise<ChannelIndexReply | null> {
  const target = current();
  if (!target) return Promise.resolve(null);
  return new Promise((resolve) => {
    pending.set(request.id, resolve);
    target.postMessage(request);
  });
}

/** The usable folders among `folders`, each fetched once per session (channelIndex.ts). */
export async function loadChannelIndexes(
  baseUrl: string,
  folders: readonly string[]
): Promise<LoadedFolder[]> {
  const reply = await ask({
    id: nextId++,
    type: 'load',
    // Absolute: the worker resolves a relative URL against its own script.
    folders: folders.map((folder) => ({
      folder,
      url: new URL(channelIndexUrl(baseUrl, folder), document.baseURI).href,
    })),
  });
  return reply && 'loaded' in reply ? reply.loaded : [];
}

/** The channel hits of `query` over `loaded`, opening only screens of `screens`. */
export async function searchChannelIndexes(
  loaded: readonly LoadedFolder[],
  query: string,
  screens: readonly ListedScreen[],
  cap: number = CHANNEL_HITS_CAP
): Promise<ChannelHit[]> {
  const target = current();
  if (!target) return [];
  if (told !== screens) {
    target.postMessage({ type: 'screens', ids: libraryScreenIds(screens) });
    told = screens;
  }
  const reply = await ask({
    id: nextId++,
    type: 'search',
    urls: loaded.map((folder) => folder.url),
    query,
    cap,
  });
  if (!reply || !('hits' in reply)) return [];
  const resolve = libraryResolver(screens);
  return reply.hits.flatMap((hit) => {
    const screen = resolve(hit.folder, hit.screen);
    return screen ? [{ ...hit, screen }] : [];
  });
}

/**
 * Ends the worker and forgets every load; the next ask starts a new one, from
 * `using` when given (tests: an in-process worker, as jsdom has none).
 */
export function resetChannelIndex(using?: ChannelIndexSpawn): void {
  worker?.terminate();
  worker = null;
  told = null;
  pending.clear();
  if (using) spawn = using;
}
