// A mocked Canopy Formula Engine socket that answers only when the test
// says: it accepts every subscription and stays silent until `answer`, and
// `lose` closes its sockets (the page reconnects to an engine as silent).
// `missing` and `answerThenMissing` act on the subscriptions that read one
// channel only: the engine's `formula_input_missing` error frame, as the real
// engine sends it when that input is not available (never a 0 in its place).

import type { Page, WebSocketRoute } from '@playwright/test';

export interface ManualEngine {
  /** Sends `value` as the current result of every subscription, on every socket. */
  answer(value: number): Promise<void>;
  /** Closes every open engine socket: the page loses its engine (and reconnects to a silent one). */
  lose(): Promise<void>;
  /**
   * Sends the engine's `formula_input_missing` error frame to every live
   * subscription whose formula reads `pv`; the others hear nothing. Resolves
   * to how many subscriptions it reached (0 before the page subscribes).
   */
  missing(pv: string): Promise<number>;
  /**
   * For every live subscription whose formula reads `pv`: sends `value` as its
   * result, then the `formula_input_missing` error frame (the input dropped
   * after the first answer). The others hear nothing. Resolves to how many
   * subscriptions it reached.
   */
  answerThenMissing(pv: string, value: number): Promise<number>;
}

export const NO_MANUAL: ManualEngine = {
  async answer(): Promise<void> {},
  async lose(): Promise<void> {},
  async missing(): Promise<number> {
    return 0;
  },
  async answerThenMissing(): Promise<number> {
    return 0;
  },
};

/** The engine's scalar result frame for subscription `id`. */
const resultFrame = (id: string, value: number): string =>
  JSON.stringify({
    type: 'result',
    id,
    data: {
      kind: 'scalar',
      scalar: { tsNs: Date.now() * 1e6, value, severity: 'NO_ALARM', inputsUsed: {} },
    },
  });

/** The engine's error frame for subscription `id` when input `pv` is not available. */
const missingFrame = (id: string, pv: string): string =>
  JSON.stringify({
    type: 'error',
    id,
    code: 'formula_input_missing',
    message: `PVs not available: ['${pv}']`,
    retryable: true,
  });

/**
 * A mocked Formula Engine that accepts every subscription and answers none
 * until the test says: silent, then `answer`, then `lose`.
 */
export async function installManualEngine(page: Page): Promise<ManualEngine> {
  const sockets = new Set<WebSocketRoute>();
  const subs: { ws: WebSocketRoute; id: string; reads: string[] }[] = [];
  let next = 0;
  await page.routeWebSocket(/\/formula-engine\//, (ws) => {
    sockets.add(ws);
    ws.onClose(() => sockets.delete(ws));
    ws.onMessage((message) => {
      const msg = JSON.parse(String(message)) as {
        type?: string;
        spec?: { bindings?: Record<string, string> };
      };
      if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
      else if (msg.type === 'subscribe' && msg.spec) {
        const id = `m${(next += 1)}`;
        subs.push({ ws, id, reads: Object.values(msg.spec.bindings ?? {}) });
        ws.send(JSON.stringify({ type: 'subscribed', id }));
      }
    });
  });
  const reading = (pv: string) => subs.filter((s) => sockets.has(s.ws) && s.reads.includes(pv));
  return {
    async answer(value) {
      for (const s of subs) {
        if (!sockets.has(s.ws)) continue;
        s.ws.send(resultFrame(s.id, value));
      }
    },
    async missing(pv) {
      const hit = reading(pv);
      for (const s of hit) s.ws.send(missingFrame(s.id, pv));
      return hit.length;
    },
    async answerThenMissing(pv, value) {
      const hit = reading(pv);
      for (const s of hit) {
        s.ws.send(resultFrame(s.id, value));
        s.ws.send(missingFrame(s.id, pv));
      }
      return hit.length;
    },
    async lose() {
      for (const ws of [...sockets]) await ws.close({ code: 1011, reason: 'engine lost' });
    },
  };
}
