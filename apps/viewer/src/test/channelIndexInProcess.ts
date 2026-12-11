// The channel index worker run in-process (jsdom has no Worker): messages are
// cloned and delivered asynchronously, as between a page and its worker.

import type { ChannelIndexSpawn, ChannelIndexWorker } from '../workspace/channelIndexClient.js';
import { serveChannelIndex, type ChannelIndexPort } from '../workspace/channelIndexWorker.js';

export const inProcessChannelIndex: ChannelIndexSpawn = () => {
  let alive = true;
  const deliver = (handler: ((event: { data: never }) => void) | null, data: unknown) => {
    const copy = structuredClone(data) as never;
    queueMicrotask(() => {
      if (alive) handler?.({ data: copy });
    });
  };
  const page: ChannelIndexWorker = {
    onmessage: null,
    onerror: null,
    postMessage: (request) => deliver(side.onmessage, request),
    terminate: () => {
      alive = false;
    },
  };
  const side: ChannelIndexPort = {
    onmessage: null,
    postMessage: (reply) => deliver(page.onmessage, reply),
  };
  serveChannelIndex(side);
  return page;
};
