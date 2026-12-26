// Embeds the viewer in a stand-in host for the host-stylesheet specs, the way
// canopy_mcp does behind an embedding host: the entry pages gain data-canopy-host on
// <html> and the marked <link>s of the shell's links.html as the last <head>
// children. The harness is request-routed (page.route), so e2e/server.mjs stays
// untouched. Call installHost before page.goto.
//
// Fixture only, a <script type="module"> after the links records in
// window.__hostSheetLoadedAtModule whether every marked sheet was usable when
// the first module ran; the sheet routes answer after ~500 ms so a tiny
// document cannot hide a missing wait.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, resolve, sep } from 'node:path';
import type { Page, Route, WebSocketRoute } from '@playwright/test';
import { buildHareFrames } from './hareFrames.js';
import type { MockChannel, MockValue } from './hareFrames.js';

const PREFIX = '/x/y';
const SHEET_DELAY_MS = 500;

const require = createRequire(import.meta.url);
const shellFixture = (file: string): string =>
  readFileSync(require.resolve(`@slaclab/canopy-shell/fixtures/host/${file}`), 'utf8');

/** 'synthetic' serves the shell's host.css; 'directories' serves dsDir and fontsDir. */
export type HostSheets = 'synthetic' | 'directories';
/** One sheet (canopy-host.css) answers 404, an empty 200, or declares contract 2. */
export type HostScenario = '404' | 'empty-200' | 'wrong-major';

export interface HostOptions {
  sheets: HostSheets;
  dsDir?: string;
  fontsDir?: string;
  scenario?: HostScenario;
  /** Run the page against installHareMock (the write-dialog and target-badge rows). */
  hare?: boolean;
}

const SCENARIO_SHEET = '/design-system/css/canopy-host.css';
const MARKER =
  '<script type="module">window.__hostSheetLoadedAtModule = ' +
  "[...document.querySelectorAll('link[data-canopy-host-sheet]')].every((l) => " +
  '{ try { return l.sheet !== null && l.sheet.cssRules.length > 0; } catch { return false; } });' +
  '</script>';

const TYPES: Record<string, string> = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.json': 'application/json',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};

const isEntryPage = (path: string): boolean =>
  path === `${PREFIX}/` || path.startsWith(`${PREFIX}/s/`) || path.startsWith(`${PREFIX}/embed/`);

/** The body a sheet URL serves, or null for a 404. `rest` is the path after the mount. */
function sheetBody(opts: HostOptions, mount: 'ds' | 'fonts', rest: string): string | Buffer | null {
  if (opts.sheets === 'synthetic') {
    if (mount === 'ds' && rest === 'css/tokens.css') return shellFixture('host.css');
    // host.css already declares every --canopy-host-* name; the other two sheets
    // only need a rule, because a sheet with none counts as failed.
    if (rest === 'fonts.css' || rest === 'css/canopy-host.css') return ':root {}\n';
    return null;
  }
  const root = mount === 'ds' ? opts.dsDir : opts.fontsDir;
  if (!root) throw new Error(`installHost: sheets 'directories' needs dsDir and fontsDir`);
  const file = resolve(root, rest);
  if (!file.startsWith(resolve(root) + sep)) return null;
  try {
    return readFileSync(file);
  } catch {
    return null;
  }
}

async function serveSheet(route: Route, opts: HostOptions, mount: 'ds' | 'fonts'): Promise<void> {
  const path = new URL(route.request().url()).pathname;
  const marker = mount === 'ds' ? '/design-system/' : '/static/fonts/';
  const rest = decodeURIComponent(path.slice(path.indexOf(marker) + marker.length));
  const type = TYPES[extname(rest)] ?? 'application/octet-stream';
  if (type === 'text/css') await new Promise((r) => setTimeout(r, SHEET_DELAY_MS));
  let body = sheetBody(opts, mount, rest);
  if (path.endsWith(SCENARIO_SHEET) && opts.scenario) {
    if (opts.scenario === '404') body = null;
    else if (opts.scenario === 'empty-200') body = '';
    else
      body = `${body ?? ''}\nhtml [data-canopy-host-root][data-canopy-host-root] { --canopy-host-contract: 2; }\n`;
  }
  if (body === null)
    await route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' });
  else await route.fulfill({ status: 200, contentType: type, body });
}

export async function installHost(page: Page, opts: HostOptions): Promise<void> {
  if (opts.hare) await installHareMock(page);
  // The danger menu-item rows need a saved view; the server answers 200 on a repeat.
  const seeded = await page.request.put(`${PREFIX}/views/host-probe-view`, {
    data: { name: 'Host probe view', query: '', kind: 'trace' },
  });
  if (!seeded.ok()) throw new Error(`installHost: seeding the saved view: ${seeded.status()}`);

  const links = shellFixture('links.html').replaceAll('{prefix}', PREFIX).trim();
  await page.route(
    (url) => isEntryPage(url.pathname),
    async (route) => {
      if (route.request().resourceType() !== 'document') return route.fallback();
      const response = await route.fetch();
      const html = (await response.text())
        .replace(/<html\b([^>]*)>/i, '<html$1 data-canopy-host>')
        .replace('</head>', `${links}\n${MARKER}\n</head>`);
      await route.fulfill({ response, body: html });
    }
  );
  await page.route('**/design-system/**', (route) => serveSheet(route, opts, 'ds'));
  await page.route('**/static/fonts/**', (route) => serveSheet(route, opts, 'fonts'));
}

/**
 * PVs answered by installHareMock. PROBE:WRITE is served writable; every other
 * channel that does not state `writable` is served `writable: null` (access not
 * known, as Hare serves it), or writable when the mock is told
 * `writableByDefault`. The channel options and the frames they make live in
 * hareFrames.ts.
 */
export { WRITABLE_PV } from './hareFrames.js';
export type { MockChannel, MockValue } from './hareFrames.js';

/** The heartbeat installHareMock sends when a socket opens unless told otherwise: a legacy frame. */
export function probeHeartbeat(): object {
  return {
    type: 'heartbeat',
    timestamp: Date.now() / 1000,
    backend: 'probe',
    label: 'Probe',
    notice: null,
    binding: 'probe@1',
  };
}

/** What a socket sends on open: a frame, a builder of one, or null for nothing. */
export type OpenFrame = object | (() => object) | null;

export interface HareMockOptions {
  /** The frame each new socket gets first; defaults to probeHeartbeat. */
  onOpen?: OpenFrame;
  /** Channels that hold something other than the default, by name. */
  channels?: Readonly<Record<string, MockChannel>>;
  /**
   * Serve every channel that does not state `writable` as writable, not only
   * WRITABLE_PV. Default false: such a channel is served `writable: null`.
   */
  writableByDefault?: boolean;
  /**
   * The deployment's confirmWrites in the served config.json, on the first
   * read and on every re-read. Default true: every write asks first.
   */
  confirmWrites?: boolean;
  /** More keys of the served config.json. */
  config?: Readonly<Record<string, unknown>>;
}

/**
 * The mocked PV socket as a spec drives it. The client reconnects on its own
 * after a close, and every new socket becomes `current`.
 */
export interface MachineSocket {
  /** Sockets the page has opened so far (a reconnect opens another). */
  readonly opened: number;
  /** Sockets that have closed so far, from either side. */
  readonly closed: number;
  /** Client frames seen on every socket, counted by `type` (e.g. ping, subscribe, put). */
  readonly received: Readonly<Record<string, number>>;
  /** Client subscribe and unsubscribe frames on every socket, in order, with their PV names. */
  readonly pvFrames: readonly { type: string; pvNames: readonly string[] }[];
  /** The frame the next socket gets first; assign to change what a reopen announces. */
  onOpen: OpenFrame;
  /** Sends a frame (JSON-encoded) on the newest open socket. */
  send(frame: object): Promise<void>;
  /** Closes the newest open socket from the server side. */
  close(code?: number, reason?: string): Promise<void>;
  /** Resolves once `count` sockets have opened in total. */
  waitForOpen(count: number, timeoutMs?: number): Promise<void>;
  /**
   * Gives `pv` a new state, `channel` stated over what it held, and sends the
   * `diff` frame (buildHareFrames) to every open socket, each in its client's
   * form: a `charArray` channel also rides in `numbers` to a client that
   * subscribed it with `charArrays: "numbers"`. A later subscribe serves the
   * new state.
   */
  update(pv: string, channel?: MockChannel): Promise<void>;
}

/**
 * Puts the page in hare mode (config.json with pvMode 'hare', confirmWrites
 * true unless `opts.confirmWrites` says false) against a mocked PV socket: a heartbeat on open (by default a legacy
 * frame with a constant binding), a pong per ping, and an `initial` frame
 * (connected) per subscribe, built by buildHareFrames. A subscribe carrying
 * `charArrays: "numbers"` puts its PVs in that socket's numbers form; one
 * without it puts them back. Returns the socket handle: spec-sent frames,
 * server-side closes, and counts of opens, closes and client frames.
 */
export async function installHareMock(
  page: Page,
  opts: HareMockOptions = {}
): Promise<MachineSocket> {
  const confirmWrites = opts.confirmWrites ?? true;
  const writableByDefault = opts.writableByDefault ?? false;
  // Every fetch of config.json passes here, the viewer's re-reads included.
  await page.route('**/config.json', async (route) => {
    const response = await route.fetch();
    const config = (await response.json()) as Record<string, unknown>;
    await route.fulfill({
      response,
      json: { ...config, ...opts.config, pvMode: 'hare', confirmWrites },
    });
  });

  let current: WebSocketRoute | null = null;
  let opened = 0;
  const closedSockets = new Set<WebSocketRoute>();
  const received: Record<string, number> = {};
  const pvFrames: { type: string; pvNames: readonly string[] }[] = [];
  // `update`'s changes, over the spec's channels, which are read live: a spec
  // that assigns a channel after installing the mock is served the new state.
  const updated: Record<string, MockChannel> = {};
  const channelsNow = (): Record<string, MockChannel> => ({ ...opts.channels, ...updated });
  const openSockets = new Set<WebSocketRoute>();
  // Per socket, the PVs its client holds in the numbers form.
  const numbersForm = new Map<WebSocketRoute, Set<string>>();
  const frameFor = (ws: WebSocketRoute, type: 'initial' | 'diff', pvs: readonly string[]) =>
    JSON.stringify(
      buildHareFrames({
        type,
        pvs,
        channels: channelsNow(),
        writableByDefault,
        numbersForm: (pv) => numbersForm.get(ws)?.has(pv) ?? false,
      })
    );
  const waiters: { count: number; resolve: () => void }[] = [];

  const newest = (): WebSocketRoute => {
    if (!current) throw new Error('installHareMock: no open PV socket');
    return current;
  };

  const socket: MachineSocket = {
    get opened() {
      return opened;
    },
    get closed() {
      return closedSockets.size;
    },
    get received() {
      return received;
    },
    get pvFrames() {
      return pvFrames;
    },
    onOpen: opts.onOpen === undefined ? probeHeartbeat : opts.onOpen,
    async send(frame) {
      await newest().send(JSON.stringify(frame));
    },
    async close(code = 1000, reason = '') {
      const ws = newest();
      current = null;
      closedSockets.add(ws);
      await ws.close({ code, reason });
    },
    waitForOpen(count, timeoutMs = 10_000) {
      if (opened >= count) return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`installHareMock: ${opened} of ${count} sockets opened`)),
          timeoutMs
        );
        waiters.push({
          count,
          resolve: () => {
            clearTimeout(timer);
            resolve();
          },
        });
      });
    },
    async update(pv, channel = {}) {
      updated[pv] = { ...channelsNow()[pv], ...channel };
      await Promise.all([...openSockets].map((ws) => ws.send(frameFor(ws, 'diff', [pv]))));
    },
  };

  await page.routeWebSocket(/\/hare\//, (ws) => {
    current = ws;
    opened += 1;
    openSockets.add(ws);
    numbersForm.set(ws, new Set());
    const first = typeof socket.onOpen === 'function' ? socket.onOpen() : socket.onOpen;
    if (first) ws.send(JSON.stringify(first));
    ws.onClose(() => {
      closedSockets.add(ws);
      openSockets.delete(ws);
      if (current === ws) current = null;
    });
    ws.onMessage((message) => {
      const frame = JSON.parse(String(message)) as {
        type?: string;
        pvNames?: string[];
        charArrays?: string;
      };
      const type = frame.type ?? '';
      received[type] = (received[type] ?? 0) + 1;
      if ((type === 'subscribe' || type === 'unsubscribe') && frame.pvNames?.length)
        pvFrames.push({ type, pvNames: frame.pvNames });
      if (type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() / 1000 }));
      } else if (type === 'subscribe' && frame.pvNames?.length) {
        const pvs = frame.pvNames;
        const form = numbersForm.get(ws);
        for (const pv of pvs) {
          if (frame.charArrays === 'numbers') form?.add(pv);
          else form?.delete(pv);
        }
        ws.send(frameFor(ws, 'initial', pvs));
      } else if (type === 'unsubscribe' && frame.pvNames?.length) {
        for (const pv of frame.pvNames) numbersForm.get(ws)?.delete(pv);
      }
    });
    for (const waiter of waiters.filter((w) => opened >= w.count)) {
      waiters.splice(waiters.indexOf(waiter), 1);
      waiter.resolve();
    }
  });
  return socket;
}

/** What installPvWriteRoute saw: one entry per PV write (PUT), in order. */
export interface PvWrites {
  /** The number of PUT requests answered. */
  count: number;
  /** Each write's PV name (decoded from the path) and request body. */
  writes: { pv: string; body: unknown }[];
}

/**
 * Answers every PV write (`PUT …/hare/v1/pvs/{pv}`, the hare REST route the
 * client derives from its socket URL) with a confirmed outcome: 200 JSON whose
 * body names the PV. Other methods on that path fall through.
 * Returns a live counter; pair it with installHareMock (or installHost with
 * `hare: true`) so the write gate asks before any PUT is sent.
 */
export async function installPvWriteRoute(page: Page): Promise<PvWrites> {
  const seen: PvWrites = { count: 0, writes: [] };
  await page.route(/\/hare\/v1\/pvs\/[^?#]+/, async (route) => {
    const request = route.request();
    if (request.method() !== 'PUT') return route.fallback();
    const path = new URL(request.url()).pathname;
    const pv = decodeURIComponent(path.slice(path.lastIndexOf('/pvs/') + '/pvs/'.length));
    let body: unknown;
    try {
      body = request.postDataJSON();
    } catch {
      body = request.postData();
    }
    seen.count += 1;
    seen.writes.push({ pv, body });
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ pv }),
    });
  });
  return seen;
}

/** The shell setup that clicks the tree's first row and waits for a selected one. */
const SELECT_NAV_ROW = 'select-first-nav-row';

/**
 * Runs the viewer's own form of the setups the shell's bodies no longer fit,
 * and returns the row with those setups taken out, for the shell's runner.
 *
 * `select-first-nav-row` clicks the first row of the tree. Here that is the
 * Drafts heading, and a click folds the branch that holds the probe screen's
 * row, which leaves no row selected. The viewer clicks the first screen row.
 */
export async function runViewerSetups<Row extends { setup: readonly string[] }>(
  page: Page,
  row: Row
): Promise<Row> {
  if (!row.setup.includes(SELECT_NAV_ROW)) return row;
  await page.locator('.screen-tree__leaf > .nav-tree__row').first().click();
  await page.locator('.nav-tree__row--selected').first().waitFor();
  return { ...row, setup: row.setup.filter((name) => name !== SELECT_NAV_ROW) };
}

/**
 * Sends the hare `diff` frame giving `pv` a new readback: a scalar (an array
 * value: a `waveform`), NO_ALARM, connected and without an error unless `opts`
 * says otherwise. The frame goes to the newest socket as is; for a channel
 * whose frames depend on the client's form (`charArray`) use `socket.update`.
 */
export function sendUpdate(
  socket: MachineSocket,
  pv: string,
  value: MockValue,
  opts: { valueKind?: string; severity?: string; connected?: boolean; error?: string } = {}
): Promise<void> {
  return socket.send({
    type: 'diff',
    data: {
      [pv]: {
        pv,
        value: Array.isArray(value) ? [...value] : value,
        valueKind: opts.valueKind ?? (Array.isArray(value) ? 'waveform' : 'scalar'),
        severity: opts.severity ?? 'NO_ALARM',
        tsNs: Date.now() * 1e6,
        connected: opts.connected ?? true,
        error: opts.error ?? null,
      },
    },
  });
}

/** How pushSequenceArrays numbers and paces its arrays. */
export interface SequenceArrays {
  /** Elements per array (at least 1). */
  length: number;
  /** Arrays per second. */
  rateHz: number;
  /** Arrays to send in all; unbounded (until `stop`) when not stated. */
  count?: number;
  /** The first array's sequence number; 1 when not stated. */
  first?: number;
}

/** A running pushSequenceArrays. */
export interface SequencePush {
  /** Arrays sent so far; the last one's element 0 is `first + sent - 1`. */
  readonly sent: number;
  /** Stops before the next array. */
  stop(): void;
  /** Resolves once `count` arrays are sent, or on `stop`. */
  readonly done: Promise<void>;
}

/**
 * Pushes numbered arrays to `pv` through `socket.update`, one every
 * 1000 / `rateHz` ms, the first at once: element 0 is the sequence number
 * (`first`, `first + 1`, ...), element k (k >= 1) is k. A spec reads element 0
 * of what is shown to tell which array it is and whether any was skipped.
 */
export function pushSequenceArrays(
  socket: MachineSocket,
  pv: string,
  spec: SequenceArrays
): SequencePush {
  const first = spec.first ?? 1;
  const length = Math.max(1, Math.floor(spec.length));
  let sent = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let finish!: () => void;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const stop = (): void => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
    finish();
  };
  const push = (): void => {
    if (spec.count !== undefined && sent >= spec.count) return stop();
    const value = Array.from({ length }, (_, k) => (k === 0 ? first + sent : k));
    sent += 1;
    // A socket between a close and the reconnect misses an array, as a real client would.
    void socket.update(pv, { value }).catch(() => undefined);
    if (spec.count !== undefined && sent >= spec.count) stop();
  };
  timer = setInterval(push, 1000 / spec.rateHz);
  push();
  return {
    get sent() {
      return sent;
    },
    stop,
    done,
  };
}
