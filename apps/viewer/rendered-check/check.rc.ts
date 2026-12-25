// The rendered check: every caqtdm-pages fixture drawn in the built viewer,
// shot and measured, and every writer driven. Not part of the browser suite:
// run.mjs builds a separate dist, writes the inventory this file reads, and
// runs it with rendered-check/playwright.config.ts (its own port and output).
//
// Passes (RC_PASSES, comma-separated; all by default):
//   views      every screen x {light, dark} x {data, disconnected}, one
//              full-page shot per tab page that holds a node, measurements
//              of every visible node, and a shot of the screen canvas alone
//              per theme;
//   writers    every writer's own gesture with its channels served writable
//              and again served not writable, every rule answered true and
//              every confirm dialog accepted, PUTs counted per channel;
//   waterfalls each waterfall with a channel driven until its picture is
//              full and has scrolled;
//   docs       the docs pages run.mjs was given, in both themes.
//
// Shots go to $RC_OUT/shots, measurements to $RC_OUT/results.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import type { CDPSession, Locator, Page, WebSocketRoute } from '@playwright/test';
import { installHareMock, installPvWriteRoute } from '../e2e/hostFixture.js';
import type { MachineSocket, MockChannel, PvWrites } from '../e2e/hostFixture.js';
import { installManualEngine } from '../e2e/formulaEngineMock.js';
import type { FormulaDeclaration, Rule } from '@slaclab/canopy-screen-ir';
import {
  DATA_CHANNELS,
  ENUM_RECORDS,
  SCREEN_STATES,
  enumChannel,
  inState,
  sine,
  typedText,
} from './channels.js';
import type { ScreenState } from './channels.js';
import {
  engineRefusal,
  hareRefusal,
  isRefused,
  isServed,
  putRefusal,
  refusedReason,
} from './pvNames.js';
import { ancestorsOf, explainOutline, outlineHolding } from './outlines.js';
import { hostOnly, nodeKey, outlineAlong, rowAncestry, rowStated } from './hostOnly.js';
import {
  auditAllowed,
  auditDenied,
  joinFrames,
  loadExceptions,
  neverConnects,
  writerKey,
} from './frameJoin.js';
import type { WriterRow } from './frameJoin.js';
import type { Outline, TreeNode } from './outlines.js';
import { answer, ruleEnabled } from './ruleAnswer.js';
import type { RuleEnabled } from './ruleAnswer.js';
import { clipOf, scrollViews } from './clip.js';
import type { Box } from './clip.js';
import { RECORD_KIND } from './recordKinds.mjs';
import { senderItem, shownBlocksPress } from './pagePick.mjs';
import type { SendsTo } from './pagePick.mjs';

// --- inputs ----------------------------------------------------------------------

const OUT = process.env.RC_OUT;
if (!OUT) throw new Error('RC_OUT is not set: run the check through rendered-check/run.mjs');
const SHOTS = join(OUT, 'shots');
const RESULTS = join(OUT, 'results');
mkdirSync(SHOTS, { recursive: true });
mkdirSync(RESULTS, { recursive: true });

/**
 * Tab pages to open, in order: tabs node id, page index, and for a tabs node
 * inside an embedded screen the instance key (`data-instance`); '' when absent.
 */
type TabPath = ([string, number] | [string, number, string])[];
interface PageChannel {
  channel: string;
  trigger: 'change' | 'first' | 'rise' | 'fall';
  initialValue: number;
}
interface TabsNode {
  id: string;
  path: TabPath;
  pages: boolean[];
  pageIds: string[];
  pageChannel: PageChannel | null;
}
interface Screen {
  id: string;
  file: string;
  label: 'caqtdm' | 'construct' | 'pydm-control';
  ui: string | null;
  query: string;
  colorMode: string | null;
  nodes: number;
  tabs: TabsNode[];
  channels: string[];
  strips: number;
  stripChannels: string[];
  missingIncludes: string[];
  /** Channels behind widgets that draw only from enum strings, here and in includes. */
  enumChannels: string[];
  waterfalls: { id: string; path: TabPath; channels: string[] }[];
}
interface Writer {
  screen: string;
  label: string;
  node: string;
  /** The embed chain of the writer's screen instance (`data-instance`); '' on the screen itself. */
  instance: string;
  type: string;
  path: TabPath;
  channels: string[];
  /** The channels this writer writes (for a caQtDM-class writer, its .ui write channels by IR name). */
  writeChannels: string[];
  source: 'isWriter' | 'caqtdm-class';
  caqtdmClass?: string;
  caqtdmName?: string;
  write: 'put' | 'local' | 'macro-reload' | 'page-change' | 'no-channel';
  /** The values the row's own node states it writes on a press, under its instance's macros (inventory). */
  stated: string[];
  /** The row's node and the nodes holding it, `[instance, id]`, up through each embed to the host root (inventory). */
  ancestry: [string, string][];
  /** A page sender's target and pages (inventory, pagePick.mjs); absent or null otherwise. */
  sendsTo?: SendsTo | null;
}
interface Inventory {
  screens: Screen[];
  writers: Writer[];
}

const INVENTORY = JSON.parse(readFileSync(join(OUT, 'inventory.json'), 'utf8')) as Inventory;
const PASSES = new Set((process.env.RC_PASSES ?? 'views,writers,waterfalls,docs').split(','));
const ONLY = process.env.RC_SCREENS ? new Set(process.env.RC_SCREENS.split(',')) : null;
const SCREENS = INVENTORY.screens.filter((s) => !ONLY || ONLY.has(s.id));

/**
 * The channels every pass serves as enums (enumChannel), unless DATA_CHANNELS names them:
 * every enum record of caQtDM's test IOC the corpus names, every channel behind a widget
 * that draws only from enum strings, and every channel a choice writer (choose, pick)
 * writes. Served as the mock's number 1 they have no strings, and caChoice and caMenu draw
 * blank. A served channel may carry its protocol (tests.ui w-780 `pva://enum01`); a soft or
 * plugin one is not served.
 */
const ENUM_SERVED: readonly string[] = [
  ...new Set([
    ...Object.keys(ENUM_RECORDS),
    ...INVENTORY.screens.flatMap((s) => s.enumChannels),
    ...INVENTORY.writers
      .filter((w) => ['choose', 'pick'].includes(gestureOf(w)))
      .flatMap((w) => w.channels),
  ]),
].filter((pv) => !(pv.includes('://') && !/^(ca|pva):\/\//.test(pv)) && !DATA_CHANNELS[pv]);
const DOCS = (process.env.RC_DOCS ?? '').split(',').filter(Boolean);
const DOCS_SITE = process.env.RC_DOCS_SITE ?? '';
/**
 * The views pass's rules: `evaluated` (default) answers every rule and formula
 * from the served channels, as the Formula Engine would; `held` answers none,
 * so each shows the viewer's no-state look.
 */
const VIEW_RULES = (process.env.RC_RULES ?? 'evaluated') as 'evaluated' | 'held';
/**
 * The exception list joined to the read-only frame and audited (frameJoin.ts):
 * the list's lines, by screen. Read by the writers pass, which fails without it.
 */
const exceptionsList = (): Map<string, Map<string, string>> =>
  loadExceptions(process.env.RC_EXCEPTIONS, (path) => readFileSync(path, 'utf8'));
if (VIEW_RULES !== 'evaluated' && VIEW_RULES !== 'held')
  throw new Error(`RC_RULES must be evaluated or held, not ${String(VIEW_RULES)}`);

const HERE = fileURLToPath(new URL('.', import.meta.url));
/** The caqtdm-pages folder the server serves (run.mjs --drafts). */
const FIXTURES = join(
  process.env.RC_DRAFTS ?? join(HERE, '..', 'e2e', 'fixtures', 'drafts'),
  'caqtdm-pages'
);
const PREFIX = '/x/y/';
const FOLDER = 'caqtdm-pages';
/** The instant every picture is taken at (UTC; the config sets the timezone). */
const CLOCK = new Date('2026-12-18T12:00:00Z');
/**
 * How far the page clock runs from a screen's open to its pictures: 25 periods
 * of a 400 ms self-reading formula, 5 of a 2000 ms one, and a strip trace's
 * history. The clock is paused otherwise, so every picture of a screen shows the
 * same number of formula ticks whatever the real time taken. Kept short: the
 * clock fires each due timer as its own task (a few ms each), so the real time a
 * run takes grows with the ticks in it (tests.ui: 16 counters, 5.6 s for 30 s).
 */
const RUN_MS = 10_000;
/** Where the paused clock stands when a screen opens. */
const OPENED = CLOCK.getTime() - RUN_MS;
/**
 * The steps the clock runs in from OPENED to CLOCK; the served strip channels
 * are served again after each but the last (whole 2000 ms periods, so a tick
 * of every formula falls on a step boundary, not inside a feed).
 */
const RUN_STEPS = [4_000, 4_000, 2_000] as const;
/**
 * The runtime's start wait (formula.ts formulaStartTimeoutMs, 3 s): a rule or
 * channel shows nothing of its missing answer before it, so a widget whose
 * visibility rule has no answer draws nothing until it, then its outline. A
 * picture is taken only once the clock has run past it since the last page
 * the check opened (loadView runs RUN_MS; a tab opened later runs it again).
 */
const START_WAIT_MS = 3_000;
if (RUN_MS <= START_WAIT_MS) throw new Error('RUN_MS must pass the start wait');
/** How far each page's clock has run since its screen opened (per page: tests run in parallel). */
const clockRun = new WeakMap<Page, number>();

/** Stands the paused clock at OPENED, before a screen opens. */
async function openClock(page: Page): Promise<void> {
  await page.clock.setSystemTime(OPENED);
  clockRun.set(page, 0);
}

/** Runs the page clock `ms` forward, firing every timer due on the way, and counts it. */
async function runClock(page: Page, ms: number): Promise<void> {
  await page.clock.runFor(ms);
  clockRun.set(page, (clockRun.get(page) ?? 0) + ms);
}

const clockRunOf = (page: Page): number => clockRun.get(page) ?? 0;

/**
 * Every picture is taken with CSS animations and transitions finished (infinite
 * ones at their start): they run on the document timeline, which the paused page
 * clock does not hold, so a spinner or a fade would differ from run to run.
 */
const STILL = { animations: 'disabled' } as const;
const THEMES = ['light', 'dark'] as const;
const MODES = ['data', 'disconnected'] as const;
/**
 * The screens also shown `denied`: with data, every served channel served
 * `writable: false`, between the data and the disconnected records. A
 * control whose channel denies writes carries the read-only cue (ND-115).
 */
const DENIED_VIEWS: ReadonlySet<string> = new Set(['pages-write-denied']);
type Mode = (typeof MODES)[number] | 'denied';
type Theme = (typeof THEMES)[number];

const slug = (id: string): string => id.replace(/[/\\]/g, '__');
/** Writes record `name`, its `kind` first: readers tell records apart by it (recordKinds.mjs). */
const writeJson = (name: string, kind: string, data: object): void =>
  writeFileSync(join(RESULTS, name), `${JSON.stringify({ kind, ...data }, null, 1)}\n`);

// --- page setup --------------------------------------------------------------------

/** Adds every caqtdm-pages fixture to the drafts manifest (the folder is not in it). */
async function routeManifest(page: Page): Promise<void> {
  const entries = INVENTORY.screens.map(({ id }) => ({
    id: `${FOLDER}/${id}`,
    kind: 'ir',
    title: `${FOLDER}/${id}`,
    category: 'drafts',
    path: `${FOLDER}/${id}.screen.json`,
    schemaVersion: '1.0',
  }));
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    await route.fulfill({
      response,
      json: { ...manifest, screens: [...manifest.screens, ...entries] },
    });
  });
}

/**
 * config.json as the check serves it: hare mode, the confirm setting asked
 * for, and no colorScheme (the e2e fixture's scheme is synthetic: random
 * colours, crimson for OK). Registered after installHareMock, so it answers first.
 */
async function routeConfig(page: Page, confirmWrites: boolean): Promise<void> {
  await page.route('**/config.json', async (route) => {
    const response = await route.fetch();
    const config = (await response.json()) as Record<string, unknown>;
    delete config.colorScheme;
    await route.fulfill({ response, json: { ...config, pvMode: 'hare', confirmWrites } });
  });
}

/**
 * A Formula Engine that answers every subscription at once with arm 0: a
 * rule's result is the index of the condition that holds, and the writer pass
 * serves every `enabled` and `visible` rule with a true arm 0 (trueRules), so
 * arm 0 is "true" for each of them.
 */
async function installTrueEngine(page: Page): Promise<void> {
  let next = 0;
  await page.routeWebSocket(/\/formula-engine\//, (ws: WebSocketRoute) => {
    ws.onMessage((message) => {
      const msg = JSON.parse(String(message)) as { type?: string; spec?: unknown };
      if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
      else if (msg.type === 'subscribe' && msg.spec) {
        const id = `t${(next += 1)}`;
        ws.send(JSON.stringify({ type: 'subscribed', id }));
        ws.send(
          JSON.stringify({
            type: 'result',
            id,
            data: {
              kind: 'scalar',
              scalar: { tsNs: Date.now() * 1e6, value: 0, severity: 'NO_ALARM', inputsUsed: {} },
            },
          })
        );
      }
    });
  });
}

type IrRule = { targetProperty?: string; conditions?: { expression?: string; value?: unknown }[] };
type IrTree = { id?: string; rules?: IrRule[]; children?: IrTree[] };

/**
 * The screen with every `enabled` and `visible` rule made to answer true on
 * arm 0: its first condition keeps its expression and states `true`. Other
 * rules (colours, text) keep their arms; arm 0 picks their first. The
 * `visible` rule of a node `hidden` names answers false instead.
 */
function trueRules(tree: IrTree, hidden: ReadonlySet<string> = new Set()): void {
  for (const rule of tree.rules ?? []) {
    if (rule.targetProperty !== 'enabled' && rule.targetProperty !== 'visible') continue;
    const expression = rule.conditions?.[0]?.expression ?? 'true';
    const off = rule.targetProperty === 'visible' && tree.id !== undefined && hidden.has(tree.id);
    rule.conditions = [{ expression, value: !off }];
  }
  for (const child of tree.children ?? []) trueRules(child, hidden);
}

/**
 * The node whose `visible` rule hides what covers a writer: `over` (the node
 * where the writer's gesture presses) or the nearest node above it with a
 * `visible` rule that the writer does not sit under; null when the screen's
 * own document holds none.
 */
function coveringRule(screen: Screen, over: string, writer: string): string | null {
  const json = JSON.parse(readFileSync(join(FIXTURES, screen.file), 'utf8')) as { root: IrTree };
  const byId = new Map<string, IrTree>();
  const parent = new Map<IrTree, IrTree>();
  const walk = (n: IrTree): void => {
    if (n.id !== undefined) byId.set(n.id, n);
    for (const c of n.children ?? []) {
      parent.set(c, n);
      walk(c);
    }
  };
  walk(json.root);
  const chain = (id: string): IrTree[] => {
    const out: IrTree[] = [];
    for (let n = byId.get(id); n !== undefined; n = parent.get(n)) out.push(n);
    return out;
  };
  const mine = new Set(chain(writer));
  const hit = chain(over).find(
    (n) => !mine.has(n) && (n.rules ?? []).some((r) => r.targetProperty === 'visible')
  );
  return hit?.id ?? null;
}

/** Serves every caqtdm-pages fixture with trueRules applied. */
async function routeTrueRules(page: Page): Promise<void> {
  const root = FIXTURES;
  await page.route(`**/drafts/${FOLDER}/**/*.screen.json*`, async (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    const rel = path.slice(path.indexOf(`/${FOLDER}/`) + FOLDER.length + 2);
    let json: { root: IrTree };
    try {
      json = JSON.parse(readFileSync(join(root, rel), 'utf8')) as { root: IrTree };
    } catch {
      return route.fallback();
    }
    trueRules(json.root);
    await route.fulfill({ json });
  });
}

/** A formula as the engine is asked for it. */
interface WireSpec {
  expression?: string;
  bindings?: Record<string, string>;
}

/** The evaluating engine's handle: seeds and what it could not answer. */
interface EvalEngine {
  /** Answers every subscription with this spec (expression and bindings) with `value`, not its evaluation. */
  seeds: { expression: string; bindings: Record<string, string>; value: number }[];
  /** Subscriptions it could not answer since the last reset (an expression outside the evaluator's subset). */
  faults: string[];
  /** The disconnected pass: every served input is missing, named in a fixture or not. */
  lost: boolean;
}

/**
 * A Formula Engine that answers each subscription as the engine would, from
 * the channels the page is served: the expression evaluated over its bindings
 * (values, severities, connection, enum strings), the runtime's own evaluator
 * (pyExpr.ts). A binding reads its channel as a widget is served it
 * (ruleAnswer.ts): a channel no fixture names reads as the mock's default, and
 * one the mock serves not connected (or, in the disconnected pass, any served
 * one) gets the engine's `formula_input_missing` error, never a value. Values are read when
 * the page subscribes (every load subscribes afresh).
 */
async function installEvaluatingEngine(
  page: Page,
  channels: Record<string, MockChannel>
): Promise<EvalEngine> {
  const engine: EvalEngine = { seeds: [], faults: [], lost: false };
  let next = 0;
  const sameBindings = (a: Record<string, string>, b: Record<string, string>): boolean =>
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([k, v]) => b[k] === v);
  await page.routeWebSocket(/\/formula-engine\//, (ws: WebSocketRoute) => {
    ws.onMessage((message) => {
      const msg = JSON.parse(String(message)) as { type?: string; spec?: WireSpec };
      if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong' }));
        return;
      }
      if (msg.type !== 'subscribe' || !msg.spec) return;
      const id = `e${(next += 1)}`;
      ws.send(JSON.stringify({ type: 'subscribed', id }));
      const expression = msg.spec.expression ?? '';
      const bindings = msg.spec.bindings ?? {};
      const result = (value: number | string): string =>
        JSON.stringify({
          type: 'result',
          id,
          data: {
            kind: 'scalar',
            scalar: { tsNs: Date.now() * 1e6, value, severity: 'NO_ALARM', inputsUsed: {} },
          },
        });
      const seed = engine.seeds.find(
        (s) => s.expression === expression && sameBindings(s.bindings, bindings)
      );
      if (seed) {
        ws.send(result(seed.value));
        return;
      }
      // What a widget is served is what the rule reads (ruleAnswer.ts).
      const a = answer(expression, bindings, {
        channels,
        formulas: [],
        macros: {},
        lost: engine.lost,
        isServed,
      });
      if ('value' in a) ws.send(result(a.value));
      else if ('fault' in a) engine.faults.push(a.fault);
      else
        ws.send(
          JSON.stringify({
            type: 'error',
            id,
            code: 'formula_input_missing',
            message: `PVs not available: ['${a.missing}']`,
            retryable: true,
          })
        );
    });
  });
  return engine;
}

/** A frame the page sent, as a tap sees it. */
type Frame = { type?: string; pvNames?: string[]; spec?: WireSpec };

/**
 * What a tap does with each frame the page sends before the mock sees it: the
 * frame to hand the mock (changed or not), or null when the tap has answered it.
 */
type Tap = (ws: WebSocketRoute, frame: Frame) => Frame | null;

/**
 * Runs `install` (a mock's setup) with every socket the mock is handed wrapped
 * by `tap`. Nothing else of the mock changes.
 */
async function withTap<T>(page: Page, tap: Tap, install: () => Promise<T>): Promise<T> {
  const route = page.routeWebSocket.bind(page);
  const tapped = (ws: WebSocketRoute): WebSocketRoute =>
    new Proxy(ws, {
      get(target, key) {
        if (key === 'onMessage')
          return (handler: (message: string | Buffer) => unknown) =>
            target.onMessage((message) => {
              let frame: Frame;
              try {
                frame = JSON.parse(String(message)) as Frame;
              } catch {
                return handler(message); // not a JSON frame: the mock decides
              }
              const passed = tap(target, frame);
              if (passed === null) return undefined;
              return handler(passed === frame ? message : JSON.stringify(passed));
            });
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === 'function'
          ? (value as (...args: unknown[]) => unknown).bind(target)
          : value;
      },
    });
  page.routeWebSocket = ((
    url: Parameters<Page['routeWebSocket']>[0],
    handler: (ws: WebSocketRoute) => unknown
  ) => route(url, (ws) => handler(tapped(ws)))) as Page['routeWebSocket'];
  try {
    return await install();
  } finally {
    page.routeWebSocket = route;
  }
}

/** What the mocks refused, as the deployed server refuses it (pvNames.ts). */
interface Refusals {
  /** Names Hare dropped from a subscribe. */
  channels: Set<string>;
  /** Formulas the engine refused: the expression and its bindings. */
  formulas: Set<string>;
  /** Names a REST put was refused on, one entry per put. */
  puts: string[];
}

/**
 * Hare's subscribe as the deployed broker takes it: the names it refuses are
 * dropped and named in one `invalid_pv_name` frame, and the rest of the batch
 * goes to the mock. `onSubscribe` gets the names the mock will answer, before
 * it answers them, so the check can change a channel the page asks for (the
 * disconnected pass serves every one of them lost, whatever its name).
 */
const hareTap =
  (refusals: Refusals, onSubscribe?: (pvs: string[]) => void): Tap =>
  (ws, frame) => {
    if (frame.type !== 'subscribe' || !frame.pvNames?.length) return frame;
    const refusal = hareRefusal(frame.pvNames);
    if (refusal === null) {
      onSubscribe?.(frame.pvNames);
      return frame;
    }
    ws.send(JSON.stringify(refusal));
    const accepted = frame.pvNames.filter((pv) => {
      if (refusedReason(pv) === null) return true;
      refusals.channels.add(pv);
      return false;
    });
    if (accepted.length === 0) return null;
    onSubscribe?.(accepted);
    return { ...frame, pvNames: accepted };
  };

/**
 * The Formula Engine's subscribe as the deployed engine takes it: a spec that
 * binds a name the server refuses gets the id-less error frame, never
 * `subscribed`, and never reaches the mock engine.
 */
const engineTap =
  (refusals: Refusals): Tap =>
  (ws, frame) => {
    if (frame.type !== 'subscribe' || !frame.spec) return frame;
    const bindings = frame.spec.bindings ?? {};
    const refusal = engineRefusal(bindings);
    if (refusal === null) return frame;
    refusals.formulas.add(`${frame.spec.expression ?? ''} ${JSON.stringify(bindings)}`);
    ws.send(JSON.stringify(refusal));
    return null;
  };

/** Hare's REST put as the deployed server answers it: 400 for a name it refuses. Registered after installPvWriteRoute, so it answers first. */
async function routeRefusedPuts(page: Page, refusals: Refusals): Promise<void> {
  await page.route(/\/hare\/v1\/pvs\/[^?#]+/, async (route) => {
    const request = route.request();
    if (request.method() !== 'PUT') return route.fallback();
    const path = new URL(request.url()).pathname;
    const pv = decodeURIComponent(path.slice(path.lastIndexOf('/pvs/') + '/pvs/'.length));
    const refusal = putRefusal(pv);
    if (refusal === null) return route.fallback();
    refusals.puts.push(pv);
    await route.fulfill({
      status: refusal.status,
      contentType: 'application/json',
      body: JSON.stringify(refusal.json),
    });
  });
}

/**
 * What a view seeds so a page selected by a channel is the one shown: a soft
 * channel's initial value (in the served screen), a formula's answer (in the
 * engine), a served channel's value (in the mock), and a `first`-trigger
 * container's initialValue (in the served screen).
 */
interface Seeds {
  loc: Map<string, number>;
  initial: Map<string, number>;
}

const NO_SEEDS = (): Seeds => ({ loc: new Map(), initial: new Map() });

/** `url`'s `init` set to `value` (a soft channel's declaration: `loc://name?type=float&init=0`). */
function withInit(url: string, value: number): string {
  const at = url.indexOf('?');
  const params = new URLSearchParams(at < 0 ? '' : url.slice(at + 1));
  params.set('init', String(value));
  if (!params.has('type')) params.set('type', 'float');
  return `${at < 0 ? url : url.slice(0, at)}?${params.toString()}`;
}

/** The screen document with `seeds` applied (soft channel inits, page-channel initial values). */
function applySeeds(json: { root: unknown; localChannels?: string[] }, seeds: Seeds): void {
  const declared = new Set<string>();
  const visit = (value: unknown, key?: string): unknown => {
    if (typeof value === 'string') {
      for (const [name, v] of seeds.loc) {
        if (value === name || value.startsWith(`${name}?`)) {
          if (value.startsWith(`${name}?`)) declared.add(name);
          return value.startsWith(`${name}?`) ? withInit(value, v) : value;
        }
      }
      return value;
    }
    if (Array.isArray(value)) return value.map((v) => visit(v, key));
    if (value && typeof value === 'object') {
      const obj = value as Record<string, unknown>;
      if (typeof obj.id === 'string' && seeds.initial.has(obj.id)) {
        const props = obj.props as { pageChannel?: { initialValue?: number } } | undefined;
        if (props?.pageChannel) props.pageChannel.initialValue = seeds.initial.get(obj.id);
      }
      for (const [k, v] of Object.entries(obj)) obj[k] = visit(v, k);
    }
    return value;
  };
  json.root = visit(json.root);
  if (Array.isArray(json.localChannels)) json.localChannels = visit(json.localChannels) as string[];
  for (const [name, v] of seeds.loc) {
    if (declared.has(name) || (json.localChannels ?? []).some((c) => c.startsWith(`${name}?`)))
      continue;
    json.localChannels = [...(json.localChannels ?? []), withInit(name, v)];
  }
}

/** Serves every caqtdm-pages fixture with the current view's seeds (none: as it is). */
async function routeSeeds(page: Page, current: () => Seeds): Promise<void> {
  const root = FIXTURES;
  await page.route(`**/drafts/${FOLDER}/**/*.screen.json*`, async (route) => {
    const seeds = current();
    if (seeds.loc.size === 0 && seeds.initial.size === 0) return route.fallback();
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    const rel = path.slice(path.indexOf(`/${FOLDER}/`) + FOLDER.length + 2);
    let json: { root: unknown; localChannels?: string[] };
    try {
      json = JSON.parse(readFileSync(join(root, rel), 'utf8')) as typeof json;
    } catch {
      return route.fallback();
    }
    applySeeds(json, seeds);
    await route.fulfill({ json });
  });
}

interface Setup {
  channels: Record<string, MockChannel>;
  socket: MachineSocket;
  puts: PvWrites;
  /** The evaluating engine, when the rules are `evaluated`. */
  engine: EvalEngine | null;
  /** What Hare and the engine refused (names the deployed server refuses, ND-73). */
  refusals: Refusals;
}

/** Routes, mocks and clock for one page; nothing is loaded yet. */
async function setup(
  page: Page,
  opts: {
    writable: boolean;
    confirmWrites: boolean;
    rules: 'held' | 'true' | 'evaluated';
    /**
     * `paused`: the clock is installed and paused (pictures; see RUN_MS).
     * `fixed`: Date reads CLOCK, timers run in real time (the writers pass, no pictures).
     */
    clock: 'fixed' | 'paused';
    /** Called with each PV subscribe's names before the mock answers it. */
    onSubscribe?: (pvs: string[]) => void;
  }
): Promise<Setup> {
  const channels: Record<string, MockChannel> = structuredClone(DATA_CHANNELS) as Record<
    string,
    MockChannel
  >;
  for (const pv of ENUM_SERVED) channels[pv] = enumChannel(pv);
  await routeManifest(page);
  // Every engine and the Hare mock refuse the names the deployed server refuses.
  const refusals: Refusals = { channels: new Set(), formulas: new Set(), puts: [] };
  const engine = await withTap(page, engineTap(refusals), async (): Promise<EvalEngine | null> => {
    if (opts.rules === 'evaluated') return installEvaluatingEngine(page, channels);
    if (opts.rules === 'held') await installManualEngine(page);
    else await installTrueEngine(page);
    return null;
  });
  if (opts.rules === 'true') await routeTrueRules(page);
  // Not writable: every served channel the page subscribes is served
  // `writable: false`. The mock serves a channel that states nothing as
  // `writable: null` (access not known), which a control treats as writable.
  const onSubscribe = (pvs: string[]): void => {
    if (!opts.writable)
      for (const pv of pvs) if (isServed(pv)) channels[pv] = { ...channels[pv], writable: false };
    opts.onSubscribe?.(pvs);
  };
  const socket = await withTap(page, hareTap(refusals, onSubscribe), () =>
    installHareMock(page, {
      channels,
      writableByDefault: opts.writable,
      confirmWrites: opts.confirmWrites,
    })
  );
  await routeConfig(page, opts.confirmWrites);
  const puts = await installPvWriteRoute(page);
  await routeRefusedPuts(page, refusals);
  if (opts.clock === 'fixed') await page.clock.setFixedTime(CLOCK);
  else {
    await page.clock.install({ time: OPENED - 1_000 });
    await page.clock.pauseAt(OPENED);
  }
  // A gesture that opens a window: close it, the check stays on its screen.
  page.context().on('page', (other) => void other.close().catch(() => undefined));
  return { channels, socket, puts, engine, refusals };
}

/** The browser window every screen opens in; `fitWhole` grows it to hold the whole screen. */
const VIEWPORT = { width: 1400, height: 1150 };

const screenUrl = (screen: Screen, theme: Theme): string => {
  const params = new URLSearchParams(screen.query);
  params.set('theme', theme);
  // Actual size: one screen pixel is one picture pixel, so small text is judged as drawn.
  // The viewer's zoom is a transform, so the layout is the same at every zoom.
  params.set('_canopyZoom', '100');
  return `${PREFIX}embed/drafts/${FOLDER}/${screen.id}?${params.toString()}`;
};

/**
 * Grows the window until no box holding the screen scrolls, so a page shot holds the whole
 * screen. The viewer scrolls a screen inside its own pane, which `fullPage` does not unroll:
 * at 1400 x 1150 the lower part of a tall screen was never in a picture.
 *
 * The dock takes its size when it is created; after that it learns a new window size only
 * through a ResizeObserver that defers to `requestAnimationFrame`, which the paused page clock
 * never runs. So a window grown under an open screen leaves the dock, and the pane in it, at
 * the old size. With `reopen` the screen is opened again in the grown window (`load` opens at
 * the size `grownTo` holds), as a fresh screen opens; without it (a pass that cannot repeat its
 * steps) the window is only resized. Either way the fit counts only when the page reports the
 * size asked for and no box around the screen scrolls; otherwise `ok` is false and `why` says
 * what is left.
 */
async function fitWhole(
  page: Page,
  reopen?: () => Promise<void>
): Promise<{ ok: boolean; why: string }> {
  const rounds: FitRound[] = [];
  fitLog.set(page, rounds);
  for (let round = 0; round < 3; round += 1) {
    const at = await fitState(page);
    rounds.push(at);
    const extra = at.scrolls;
    if (extra.width <= 0 && extra.height <= 0) break;
    const now = page.viewportSize() ?? VIEWPORT;
    const size = {
      width: Math.min(now.width + Math.max(0, extra.width), 6000),
      height: Math.min(now.height + Math.max(0, extra.height), 8000),
    };
    if (reopen) {
      grownTo.set(page, size);
      await reopen();
    } else {
      await page.setViewportSize(size);
      await settle(page, 300);
    }
  }
  const last = rounds[rounds.length - 1]!;
  const final = last.scrolls.width <= 0 && last.scrolls.height <= 0 ? last : await fitState(page);
  if (final !== last) rounds.push(final);
  const why = [
    final.inner.width !== final.asked.width || final.inner.height !== final.asked.height
      ? `window ${final.inner.width} x ${final.inner.height}, asked ${final.asked.width} x ${final.asked.height}`
      : '',
    final.scrolls.width > 0 ? `a pane still scrolls ${final.scrolls.width} px across` : '',
    final.scrolls.height > 0 ? `a pane still scrolls ${final.scrolls.height} px down` : '',
  ]
    .filter(Boolean)
    .join('; ');
  return { ok: why === '', why };
}

/** The window a screen is opened in on each page, once a fit has grown it (`load`). */
const grownTo = new WeakMap<Page, { width: number; height: number }>();

/** One look at the fit: the viewport asked for, what the page reports, and every box around the screen that scrolls. */
interface FitRound {
  asked: { width: number; height: number };
  inner: { width: number; height: number };
  scrolls: { width: number; height: number };
  panes: { box: string; client: [number, number]; scroll: [number, number] }[];
  /** The dock's own size (dockview root), or null where the page has none. */
  dock: [number, number] | null;
}
/** The rounds of the last `fitWhole` on each page. */
const fitLog = new WeakMap<Page, FitRound[]>();

async function fitState(page: Page): Promise<FitRound> {
  const asked = page.viewportSize() ?? VIEWPORT;
  const at = await page.evaluate(() => {
    let width = 0;
    let height = 0;
    const panes: { box: string; client: [number, number]; scroll: [number, number] }[] = [];
    const root = document.querySelector<HTMLElement>('[data-testid="screen-root"]');
    for (let el = root?.parentElement ?? null; el; el = el.parentElement) {
      const style = getComputedStyle(el);
      const y = /(auto|scroll)/.test(style.overflowY) ? el.scrollHeight - el.clientHeight : 0;
      const x = /(auto|scroll)/.test(style.overflowX) ? el.scrollWidth - el.clientWidth : 0;
      height = Math.max(height, y);
      width = Math.max(width, x);
      if (x > 0 || y > 0) {
        const id = el.getAttribute('data-testid') ?? el.id;
        const cls = typeof el.className === 'string' ? el.className.split(/\s+/)[0] : '';
        panes.push({
          box: `${el.tagName.toLowerCase()}${id ? `#${id}` : ''}${cls ? `.${cls}` : ''}`,
          client: [el.clientWidth, el.clientHeight],
          scroll: [el.scrollWidth, el.scrollHeight],
        });
      }
    }
    const dockEl = document.querySelector<HTMLElement>('.dv-dockview');
    const dock: [number, number] | null = dockEl ? [dockEl.clientWidth, dockEl.clientHeight] : null;
    return {
      inner: { width: innerWidth, height: innerHeight },
      scrolls: { width, height },
      panes,
      dock,
    };
  });
  return { asked: { width: asked.width, height: asked.height }, ...at };
}

async function load(page: Page, screen: Screen, theme: Theme): Promise<void> {
  // Set before the screen opens: the dock takes the window's size when it is created.
  await page.setViewportSize(grownTo.get(page) ?? VIEWPORT);
  await page.goto(screenUrl(screen, theme));
  await expect(page.getByTestId('screen-root').first()).toBeVisible({ timeout: 20_000 });
  await settle(page, 800);
}

/** Lets data, rules and paint arrive: real time; the page clock does not move. */
const settle = (page: Page, ms = 300): Promise<void> => page.waitForTimeout(ms);

/** What a strip-chart screen is fed through: the mock, its channels, and the channels fed so far. */
interface StripFeed {
  socket: MachineSocket;
  channels: Record<string, MockChannel>;
  fed: Set<string>;
}

/**
 * Opens the screen for a picture, the one procedure every picture of a screen
 * follows. The clock is paused at OPENED when the page loads (so the screen's
 * formula ticks start at a known instant), `path` is opened (only the page shown
 * is mounted: a strip chart or formula on a tab page starts there), and the clock
 * then runs to CLOCK in RUN_STEPS. Each served strip channel is served again
 * after each step but the last, so every trace holds three samples and draws a
 * line over its window (with the clock held at one instant a trace's one sample
 * is a line of no length). A self-reading formula with period P shows
 * RUN_MS / P ticks. Real waits in between let data and paint arrive; they do not
 * move the page clock.
 */
async function loadView(
  page: Page,
  screen: Screen,
  theme: Theme,
  feed: StripFeed,
  path: TabPath = [],
  pageIds: Map<string, string[]> = new Map()
): Promise<void> {
  const t0 = Date.now();
  const timing: Record<string, number> = {};
  const lap = (name: string): void => {
    timing[name] = Date.now() - t0 - Object.values(timing).reduce((a, b) => a + b, 0);
  };
  await openClock(page);
  await load(page, screen, theme);
  lap('load');
  await openPath(page, path, pageIds).catch(() => false);
  lap('path');
  // An animated image starts on the page clock once decoded; decoding takes real
  // time. Waiting here starts every animation at OPENED, so its frame at CLOCK is fixed.
  await waitForImages(page);
  lap('images');
  for (const [i, ms] of RUN_STEPS.entries()) {
    await runClock(page, ms);
    lap(`run${i}`);
    if (i < RUN_STEPS.length - 1)
      for (const pv of screen.stripChannels) {
        if (isRefused(pv)) continue; // never served: Hare refused it
        feed.fed.add(pv);
        await feed.socket.update(pv, feed.channels[pv] ?? {});
      }
    await settle(page, 300);
    lap(`settle${i}`);
  }
  loadTiming.set(page, timing);
  const loads = (loadCount.get(page) ?? 0) + 1;
  loadCount.set(page, loads);
  if (CRASH_AFTER_LOADS > 0 && loads === CRASH_AFTER_LOADS)
    await (await cdpOf(page)).send('Page.crash').catch(() => undefined);
}

/** How many times loadView opened a screen on the page. */
const loadCount = new WeakMap<Page, number>();
/** A forced case: crash the page's renderer at this load (env RC_CRASH_AFTER_LOADS; 0 = never). */
const CRASH_AFTER_LOADS = Number(process.env.RC_CRASH_AFTER_LOADS ?? 0);

const cdpSessions = new WeakMap<Page, CDPSession>();
async function cdpOf(page: Page): Promise<CDPSession> {
  let session = cdpSessions.get(page);
  if (!session) {
    session = await page.context().newCDPSession(page);
    await session.send('Performance.enable');
    cdpSessions.set(page, session);
  }
  return session;
}

/**
 * The page's size after a garbage collection: JS heap in use, DOM nodes, event listeners
 * and documents. One page opens every view of a screen, so growth here across the
 * views is memory the screen keeps after it unmounts.
 */
async function pageSize(page: Page): Promise<Record<string, number> | null> {
  try {
    const session = await cdpOf(page);
    await session.send('HeapProfiler.collectGarbage');
    const { metrics } = await session.send('Performance.getMetrics');
    const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
    return {
      heapUsed: m.JSHeapUsedSize ?? -1,
      nodes: m.Nodes ?? -1,
      listeners: m.JSEventListeners ?? -1,
      documents: m.Documents ?? -1,
    };
  } catch {
    return null;
  }
}

/** Real milliseconds each phase of the page's last loadView took (results: `loadMs`). */
const loadTiming = new WeakMap<Page, Record<string, number>>();

/**
 * Waits until every image on the page has loaded or failed, no image widget
 * still carries `data-image-decoding` (the viewer decodes an animated image
 * into frames before it draws one), and the set has stopped changing, up to
 * `timeoutMs`. Returns what is still loading or decoding at the end (named by
 * node; the caller fails the screen on it) and the broken images (the viewer
 * draws its missing-file cue there).
 */
async function waitForImages(
  page: Page,
  timeoutMs = 15_000
): Promise<{ images: number; loading: string[]; broken: string[] }> {
  const deadline = Date.now() + timeoutMs;
  let previous = '';
  for (;;) {
    // decode() resolves once an image has loaded and can be painted; a broken one rejects.
    // Bounded from here: the page's own timers are paused.
    await Promise.race([
      page
        .evaluate(() =>
          Promise.all(Array.from(document.images).map((i) => i.decode().catch(() => undefined)))
        )
        .catch(() => undefined),
      page.waitForTimeout(2_000),
    ]);
    const state = await page.evaluate(() => {
      const images = Array.from(document.images).filter((i) => i.getBoundingClientRect().width > 0);
      const nodeOf = (el: Element): string =>
        el.closest<HTMLElement>('[data-node-id]')?.dataset.nodeId ?? '?';
      return [
        ...images.map((i) => ({
          node: nodeOf(i),
          src: i.currentSrc.slice(0, 100),
          loading: !i.complete,
          broken: i.complete && i.naturalWidth === 0,
        })),
        ...Array.from(document.querySelectorAll('[data-image-decoding]')).map((el) => ({
          node: nodeOf(el),
          src: 'data-image-decoding',
          loading: true,
          broken: false,
        })),
      ];
    });
    const key = JSON.stringify(state);
    const loading = state.filter((s) => s.loading).map((s) => `${s.node} ${s.src}`);
    if ((key === previous && loading.length === 0) || Date.now() > deadline)
      return {
        images: state.filter((s) => s.src !== 'data-image-decoding').length,
        loading,
        broken: state.filter((s) => s.broken).map((s) => `${s.node} ${s.src}`),
      };
    previous = key;
    await settle(page, 150);
  }
}

/** The width and height of a PNG file (its IHDR). */
function pngSize(path: string): { width: number; height: number } {
  const head = readFileSync(path).subarray(0, 24);
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

/**
 * Whether the picture at `shot` holds the whole screen: no box around the
 * screen still scrolls (the viewer's pane, which a full-page shot does not
 * unroll), and the picture reaches the screen's right and bottom edges.
 */
async function wholeIn(page: Page, shot: string): Promise<{ whole: boolean; why: string }> {
  const at = await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-testid="screen-root"]');
    if (!root) return null;
    let width = 0;
    let height = 0;
    for (let el = root.parentElement; el; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (/(auto|scroll)/.test(style.overflowY))
        height = Math.max(height, el.scrollHeight - el.clientHeight);
      if (/(auto|scroll)/.test(style.overflowX))
        width = Math.max(width, el.scrollWidth - el.clientWidth);
    }
    const r = root.getBoundingClientRect();
    return {
      scrolls: { width, height },
      right: Math.ceil(r.right + window.scrollX),
      bottom: Math.ceil(r.bottom + window.scrollY),
    };
  });
  if (!at) return { whole: false, why: 'no screen root' };
  const png = pngSize(shot);
  const why = [
    at.scrolls.width > 0 ? `a pane still scrolls ${at.scrolls.width} px across` : '',
    at.scrolls.height > 0 ? `a pane still scrolls ${at.scrolls.height} px down` : '',
    png.width + 1 < at.right ? `picture ${png.width} px wide, screen ends at ${at.right}` : '',
    png.height + 1 < at.bottom ? `picture ${png.height} px high, screen ends at ${at.bottom}` : '',
  ]
    .filter(Boolean)
    .join('; ');
  return { whole: why === '', why };
}

// --- tab pages ---------------------------------------------------------------------

/**
 * Node `id` of screen instance `instance` ('' for the screen itself): an included
 * screen mounted twice has the same node ids in both instances.
 */
const nodeAt = (page: Page, id: string, instance = ''): Locator =>
  page.locator(`[data-node-id="${id}"][data-instance="${instance}"]`).first();

/** The tab of page `index` of tabs node `id` (of `instance`), as the strip draws it. */
const tabOf = (page: Page, id: string, index: number, instance = ''): Locator =>
  nodeAt(page, id, instance)
    .locator('[data-tab-pages]')
    .first()
    .locator(':scope > [data-tab-bar] [role="tab"]')
    .nth(index);

/** Whether page node `pageId` of tabs node `id` is the page shown (only the shown page is mounted). */
/**
 * Scrolls scroll area `id` to its end as an operator does: presses on the far
 * end of the area's own scroll bars, which page one viewport each, down on the
 * vertical one, then right on the horizontal one, until it moves no further.
 * The bars are the ones the area draws (QtScrollViewport; the browser's own
 * are hidden there). Never over a control in the area (a press or a wheel
 * there could step a value). Returns the scroll reached, or why not.
 */
async function scrollToEnd(
  page: Page,
  id: string
): Promise<{ top: number; left: number } | string> {
  const area = nodeAt(page, id);
  const state = () =>
    area.evaluate((root) => {
      // The area's own viewport and bars, not those of a scroll area inside it.
      const own = (e: Element) => e.closest('[data-node-id]') === root;
      const vp = Array.from(root.querySelectorAll<HTMLElement>('[data-scroll-viewport]')).find(own);
      if (!vp) return null;
      // A point at the far end of a bar's track, kept only where the bar itself is hit there.
      const end = (axis: 'vertical' | 'horizontal') => {
        const bar = Array.from(
          root.querySelectorAll<HTMLElement>(`[data-scroll-bar="${axis}"]`)
        ).find(own);
        if (!bar) return null;
        const r = bar.getBoundingClientRect();
        const x = axis === 'vertical' ? r.x + r.width / 2 : r.right - 3;
        const y = axis === 'vertical' ? r.bottom - 3 : r.y + r.height / 2;
        const hit = document.elementFromPoint(x, y);
        return hit && bar.contains(hit) ? { x, y } : null;
      };
      return {
        top: vp.scrollTop,
        left: vp.scrollLeft,
        v: end('vertical'),
        h: end('horizontal'),
        needsV: vp.scrollHeight > vp.clientHeight,
        needsH: vp.scrollWidth > vp.clientWidth,
      };
    });
  const first = await state();
  if (first === null) return 'no scrolling viewport in the area';
  for (const bar of ['v', 'h'] as const) {
    if (!(bar === 'v' ? first.needsV : first.needsH)) continue;
    for (let i = 0; i < 60; i += 1) {
      const now = await state();
      const at = now?.[bar];
      if (!now || !at)
        return `no ${bar === 'v' ? 'vertical' : 'horizontal'} scroll bar to press on`;
      await page.mouse.click(at.x, at.y);
      await settle(page, 50);
      const after = await state();
      if (after && after.top === now.top && after.left === now.left) break;
    }
  }
  await page.mouse.move(0, 0);
  const end = await state();
  return end ? { top: end.top, left: end.left } : 'the area went away';
}

/**
 * The seeding a view's opening made (seedView), kept across the openings of
 * one view; the caller restores it.
 */
interface Seeded {
  seeding: ReturnType<typeof seedView> | null;
}

/**
 * Opens view `view` of `screen`, the one way both passes open a view: the
 * screen loaded with the view's path (`load`, the pass's own: the views pass
 * runs its clock and feed, the writers pass does not); a page its tabs cannot
 * open (a stack with no tab bar, switched by a page channel) seeded with the
 * page's index (seedView, once per `seeded`) and the screen opened again; the
 * window grown until the whole view fits (fitWhole, each round opening the
 * view again the same way); then its scroll area scrolled to its end.
 */
async function openView(
  page: Page,
  screen: Screen,
  view: View,
  pageIds: Map<string, string[]>,
  how: {
    load: (path: TabPath) => Promise<void>;
    seedWith: {
      seeds: Seeds;
      engine: EvalEngine | null;
      channels: Record<string, MockChannel>;
    };
    seeded: Seeded;
  }
): Promise<{
  reached: boolean;
  scrolled: { top: number; left: number } | string | null;
  fit: { ok: boolean; why: string };
  fitMs: number;
}> {
  const { load, seedWith, seeded } = how;
  let reached = false;
  const steps = async (): Promise<void> => {
    await load(view.path);
    if (!seeded.seeding) await openPathSettled(page, view.path, pageIds);
    await settle(page, 400);
    reached = await viewReached(page, view.path, pageIds);
    if (
      !reached &&
      !seeded.seeding &&
      view.path.some(([id]) => screen.tabs.find((t) => t.id === id)?.pageChannel)
    ) {
      seeded.seeding = seedView(screen, view, seedWith.seeds, seedWith.engine, seedWith.channels);
      await load(view.path);
      await settle(page, 400);
      reached = await viewReached(page, view.path, pageIds);
    }
  };
  await steps();
  const fitStart = Date.now();
  const fit = await fitWhole(page, steps);
  const fitMs = Date.now() - fitStart;
  const scrolled = view.scroll ? await scrollToEnd(page, view.scroll) : null;
  return { reached, scrolled, fit, fitMs };
}

async function pageShown(page: Page, id: string, pageId: string, instance = ''): Promise<boolean> {
  const node = nodeAt(page, id, instance)
    .locator(`[data-node-id="${pageId}"][data-instance="${instance}"]`)
    .first();
  // count() first: evaluate on a node that is not there waits for it to appear.
  if ((await node.count()) === 0) return false;
  return node
    .evaluate((el) => el.checkVisibility({ visibilityProperty: true }), undefined, QUICK)
    .catch(() => false);
}

/** The page node ids of each tabs node of a screen, by tabs node id. */
const pageIdsOf = (screen: Screen): Map<string, string[]> =>
  new Map(screen.tabs.map((t) => [t.id, t.pageIds ?? []]));

/** Whether every page of `path` is the one shown. */
async function viewReached(
  page: Page,
  path: TabPath,
  pageIds: Map<string, string[]>
): Promise<boolean> {
  for (const [id, index, instance = ''] of path) {
    const pageId = pageIds.get(id)?.[index];
    if (pageId === undefined || !(await pageShown(page, id, pageId, instance))) return false;
  }
  return true;
}

/**
 * Selects every page of `path` in order; false when a tab cannot be clicked (no strip). A page
 * already shown (selected by its page channel, or open at start) is not clicked. `clicked.tabs`
 * counts the tabs clicked.
 */
async function openPath(
  page: Page,
  path: TabPath,
  pageIds: Map<string, string[]> = new Map(),
  clicked: { tabs: number } = { tabs: 0 }
): Promise<boolean> {
  for (const [id, index, instance = ''] of path) {
    // pageIds are the screen's own; a step inside an instance is clicked unless selected.
    const pageId = instance === '' ? pageIds.get(id)?.[index] : undefined;
    if (pageId !== undefined && (await pageShown(page, id, pageId))) continue;
    // A pageGrid with a row bar (caDoubleTabWidget, TabPages' TwoBarPages): page `index` is at row
    // index / columns, column index % columns (row-major); click its row button, then its column tab.
    // The node's own pages (its first [data-tab-pages]), never a page grid nested on one of its pages.
    const grid = nodeAt(page, id, instance).locator('[data-tab-pages]').first();
    if ((await grid.count()) > 0 && (await grid.getAttribute('data-row-bar')) !== null) {
      const columnTabs = grid.locator('[data-tab-bar="column"] [role="tab"]');
      const rowTabs = grid.locator('[data-tab-bar="row"] [role="tab"]');
      const columns = await columnTabs.count();
      if (columns === 0) return false;
      for (const tab of [
        rowTabs.nth(Math.floor(index / columns)),
        columnTabs.nth(index % columns),
      ]) {
        if ((await tab.count()) === 0 || !(await tab.isVisible())) return false;
        if ((await tab.getAttribute('aria-selected')) !== 'true') {
          await tab.click({ timeout: 3_000 });
          clicked.tabs += 1;
          await settle(page, 250);
        }
      }
      continue;
    }
    const tab = tabOf(page, id, index, instance);
    if ((await tab.count()) === 0 || !(await tab.isVisible())) return false;
    if ((await tab.getAttribute('aria-selected')) !== 'true') {
      // A tab scrolled under the strip's own scroll arrows (MAIN w-002's last tab) takes no pointer
      // click; select it as the keyboard and a script would, with the tab's own click.
      await tab
        .click({ timeout: 3_000 })
        .catch(() => tab.evaluate((el) => (el as HTMLElement).click()));
      clicked.tabs += 1;
      await settle(page, 250);
    }
  }
  return true;
}

/**
 * Opens `path` on a screen whose clock has already run. A tab clicked now
 * mounts its page now, so the clock runs past the start wait again: the page's
 * rules and channels show their settled look, never the start wait's.
 */
async function openPathSettled(
  page: Page,
  path: TabPath,
  pageIds: Map<string, string[]>
): Promise<void> {
  const clicked = { tabs: 0 };
  await openPath(page, path, pageIds, clicked).catch(() => false);
  if (clicked.tabs > 0) await runClock(page, START_WAIT_MS + 400);
}

/** Every node's ancestors in the screen's own document (not its includes). */
function ancestorsOfScreen(screen: Screen): Map<string, string[]> {
  const json = JSON.parse(readFileSync(join(FIXTURES, screen.file), 'utf8')) as {
    root: TreeNode;
  };
  return ancestorsOf(json.root);
}

/** The nodes of the screen itself (not an include) drawn as outlines of a visibility rule with no answer. */
async function outlinedIds(page: Page): Promise<Set<string>> {
  return new Set(
    await page
      .locator('[data-canopy-visible-unanswered][data-instance=""]')
      .evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.nodeId ?? ''))
  );
}

/** Every node drawn as an outline of a visibility rule with no answer, of every screen instance, by `nodeKey`. */
async function outlinedKeys(page: Page): Promise<Set<string>> {
  const pairs = await page
    .locator('[data-canopy-visible-unanswered]')
    .evaluateAll((els) =>
      els.map((el) => [
        (el as HTMLElement).dataset.instance ?? '',
        (el as HTMLElement).dataset.nodeId ?? '',
      ])
    );
  return new Set(pairs.map(([instance, id]) => nodeKey(instance!, id!)));
}

/**
 * The outline (of a visibility rule with no answer) that holds a tabs node or
 * page of `path`, so that the page is not drawn; null when none does.
 */
async function outlineOnPath(
  page: Page,
  path: TabPath,
  pageIds: Map<string, string[]>,
  ancestors: Map<string, string[]>
): Promise<string | null> {
  const outlined = await outlinedIds(page);
  if (outlined.size === 0) return null;
  for (const [id, index, instance = ''] of path) {
    hostOnly('outlineHolding', instance, id);
    for (const node of [id, pageIds.get(id)?.[index]]) {
      const holder = node === undefined ? null : outlineHolding(node, ancestors, outlined);
      if (holder !== null) return holder;
    }
  }
  return null;
}

interface View {
  name: string;
  path: TabPath;
  /** A scroll area the view scrolls to its end, after its path (`<area>end`). */
  scroll?: string;
}

/** The screen as it opens, then each tab page that holds a node. */
function viewsOf(screen: Screen): View[] {
  const views: View[] = [{ name: 'all', path: [] }];
  for (const tabs of screen.tabs) {
    tabs.pages.forEach((holds, i) => {
      if (holds) views.push({ name: `${tabs.id}p${i}`, path: [...tabs.path, [tabs.id, i]] });
    });
  }
  return views;
}

/** The views, then one per scroll area whose content reaches past its box, scrolled to its end. */
function viewsWithEnds(screen: Screen, root: IrTree): View[] {
  return [
    ...viewsOf(screen),
    ...scrollViews(root).map((s) => ({
      name: `${s.area}end`,
      path: s.path as TabPath,
      scroll: s.area,
    })),
  ];
}

/** The views a state is pictured in: a further state's named views, else every view. */
function viewsOfState(
  views: View[],
  state: ScreenState | null,
  states: readonly ScreenState[]
): View[] {
  return state && state !== states[0] && state.views
    ? views.filter((v) => state.views!.includes(v.name))
    : views;
}

// --- measurements ------------------------------------------------------------------

interface NodeMeasure {
  id: string;
  /** The node's screen instance (`data-instance`); '' for the screen's own nodes. */
  instance: string;
  widget: string | null;
  box: { x: number; y: number; width: number; height: number };
  text: string;
  placeholder: boolean;
  notWritable: boolean;
  /** The node draws the no-state cue: its `[data-canopy-link-cue]` layer. */
  linkCue: boolean;
  /** The node draws the read-only frame: its `[data-canopy-read-only]` layer (ND-105). */
  readOnlyFrame: boolean;
  /** The node's own control is disabled: its wrapper, or a control in it, says so. */
  disabled: boolean;
  /**
   * The node is the outline of a widget whose visibility rule has no answer
   * (`data-canopy-visible-unanswered`): its cue is that outline's, and its
   * children and widget are not drawn, so they are not measured.
   */
  outline: boolean;
  canvas: { width: number; height: number; painted: number; colours: number } | null;
  /**
   * How the scroll areas holding the node cut it (clip.ts): 'full', no pixel of
   * it shows (not drawn); 'part', some shows. Absent when all of it shows.
   */
  clipped?: 'full' | 'part';
  /** With `clipped` 'part', the box within the scroll areas: what is drawn of it. */
  visibleBox?: Box;
  /** The visible boxes of the scroll areas holding the node (page coordinates); read for `clipped`, then dropped. */
  clips?: Box[];
  /** The answer of the enabled rules over the node (ruleAnswer.ts); absent in an embedded instance and with held rules. */
  ruleEnabled?: RuleEnabled;
}

/** What measure() returns: every visible node, the placeholders, and the outlines of unanswered visibility rules. */
interface Measured {
  nodes: NodeMeasure[];
  placeholders: string[];
  outlines: Outline[];
}

/** Every visible node of the page: box, text, placeholder, cue, and its canvas paint. */
async function measure(page: Page): Promise<Measured> {
  const measured = await page.evaluate(() => {
    const nodes: NodeMeasure[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-node-id]'))) {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      if (
        typeof el.checkVisibility === 'function' &&
        !el.checkVisibility({ visibilityProperty: true })
      )
        continue;
      let canvas: NodeMeasure['canvas'] = null;
      const c = el.querySelector('canvas');
      if (c && c.closest('[data-node-id]') === el && c.width > 0 && c.height > 0) {
        try {
          const ctx = c.getContext('2d');
          if (ctx) {
            const data = ctx.getImageData(0, 0, c.width, c.height).data;
            const colours = new Set<number>();
            let painted = 0;
            for (let i = 0; i < data.length; i += 4) {
              if (data[i + 3]! > 0) {
                painted += 1;
                if (colours.size < 4096)
                  colours.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
              }
            }
            canvas = { width: c.width, height: c.height, painted, colours: colours.size };
          }
        } catch {
          canvas = null;
        }
      }
      const widget = el.querySelector<HTMLElement>('[data-widget]');
      nodes.push({
        id: el.dataset.nodeId ?? '',
        instance: el.dataset.instance ?? '',
        widget:
          widget && widget.closest('[data-node-id]') === el
            ? (widget.dataset.widget ?? null)
            : null,
        box: {
          x: Math.round(rect.x),
          y: Math.round(rect.y + window.scrollY),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        },
        text: (el.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
        placeholder:
          el.querySelector('[data-testid="widget-placeholder"]')?.closest('[data-node-id]') === el,
        notWritable:
          el.matches('[data-canopy-not-writable]') ||
          el.querySelector('[data-canopy-not-writable]') !== null,
        linkCue: el.querySelector(':scope > [data-canopy-link-cue]') !== null,
        readOnlyFrame: el.querySelector(':scope > [data-canopy-read-only]') !== null,
        disabled:
          el.getAttribute('aria-disabled') === 'true' ||
          Array.from(
            el.querySelectorAll<HTMLElement>(
              'button, input, select, textarea, [role="button"], [role="combobox"], [role="radio"], [role="slider"], [role="checkbox"], [role="switch"]'
            )
          ).some(
            (c) =>
              c.closest('[data-node-id]') === el &&
              ((c as HTMLButtonElement).disabled === true ||
                c.getAttribute('aria-disabled') === 'true')
          ),
        outline: el.hasAttribute('data-canopy-visible-unanswered'),
        canvas,
        // Every ancestor an operator scrolls (overflow auto or scroll), by its client box.
        clips: (() => {
          const out: { x: number; y: number; width: number; height: number }[] = [];
          for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            const s = getComputedStyle(p);
            if (!/(auto|scroll)/.test(`${s.overflowX} ${s.overflowY}`)) continue;
            const r = p.getBoundingClientRect();
            out.push({
              x: r.x + p.clientLeft,
              y: r.y + p.clientTop + window.scrollY,
              width: p.clientWidth,
              height: p.clientHeight,
            });
          }
          return out;
        })(),
      });
    }
    const placeholders = Array.from(
      document.querySelectorAll<HTMLElement>('[data-testid="widget-placeholder"]')
    )
      .filter((p) => p.getBoundingClientRect().width > 0)
      .map((p) => p.closest<HTMLElement>('[data-node-id]')?.dataset.nodeId ?? '?');
    // Every outline, drawn or under another (no visibility test: two on one box draw one).
    const outlines = Array.from(
      document.querySelectorAll<HTMLElement>('[data-canopy-visible-unanswered]')
    ).map((el) => {
      const title = el.getAttribute('title') ?? '';
      const at = title.indexOf('\n');
      return {
        id: el.dataset.nodeId ?? '',
        instance: el.dataset.instance ?? '',
        reason: at < 0 ? '' : title.slice(at + 1),
        drawnBy: el.dataset.canopyOutlineDrawnBy ?? null,
      };
    });
    return { nodes, placeholders, outlines };
  });
  for (const n of measured.nodes) {
    const cut = clipOf(n.box, n.clips ?? []);
    delete n.clips;
    if (cut.clipped === null) continue;
    n.clipped = cut.clipped;
    if (cut.visible) n.visibleBox = cut.visible;
  }
  return measured;
}

// --- views pass --------------------------------------------------------------------

/**
 * Every served channel any fixture names: the disconnected pass serves each of
 * them lost before the page opens, and every other channel the page subscribes
 * (an include's macro-built names) as it subscribes. Soft channels (loc://)
 * have no server and stay as they are.
 */
const ALL_CHANNELS = [...new Set(INVENTORY.screens.flatMap((s) => s.channels))];
const LOST: MockChannel = { connected: false, severity: 'INVALID' };

/** The screen's macros from its query (`?P=FX`), to name a formula's bindings as the page does. */
const queryMacros = (screen: Screen): Record<string, string> =>
  Object.fromEntries(new URLSearchParams(screen.query));

const expandMacros = (text: string, macros: Record<string, string>): string =>
  text.replace(/\$\(([^)]+)\)|\$\{([^}]+)\}/g, (whole, a?: string, b?: string) => {
    const name = (a ?? b)!;
    return Object.hasOwn(macros, name) ? macros[name]! : whole;
  });

/** The screen's own formula declarations (formula://<name>). */
function formulasOf(
  screen: Screen
): { name: string; expression: string; bindings: Record<string, string> }[] {
  const json = JSON.parse(readFileSync(join(FIXTURES, screen.file), 'utf8')) as {
    formulas?: { name: string; expression: string; bindings?: Record<string, string> }[];
  };
  return (json.formulas ?? []).map((f) => ({
    name: f.name,
    expression: f.expression,
    bindings: f.bindings ?? {},
  }));
}

/** The screen's own IR: per node id, the node and its ancestors (outermost first), and its formulas. */
function irOf(screen: Screen): {
  root: IrTree;
  chains: Map<string, { rules?: readonly Rule[] }[]>;
  formulas: FormulaDeclaration[];
} {
  const json = JSON.parse(readFileSync(join(FIXTURES, screen.file), 'utf8')) as {
    root: IrTree;
    formulas?: FormulaDeclaration[];
  };
  const chains = new Map<string, { rules?: readonly Rule[] }[]>();
  const walk = (n: IrTree, up: IrTree[]): void => {
    const chain = [...up, n];
    if (n.id) chains.set(n.id, chain as unknown as { rules?: readonly Rule[] }[]);
    for (const c of n.children ?? []) walk(c, chain);
  };
  walk(json.root, []);
  return { root: json.root, chains, formulas: json.formulas ?? [] };
}

/**
 * What a view seeds so that each page of its path selected by a page channel
 * is the page shown: the channel delivers the page's index (a soft channel's
 * initial value, a formula's answer, a served channel's value), and a `first`
 * container also opens there. Returns the served channels it changed, to put back.
 */
function seedView(
  screen: Screen,
  view: View,
  seeds: Seeds,
  engine: EvalEngine | null,
  channels: Record<string, MockChannel>
): { restore: () => void; seeded: string[]; unseedable: string[] } {
  const saved = new Map<string, MockChannel | undefined>();
  const seeded: string[] = [];
  const unseedable: string[] = [];
  const macros = queryMacros(screen);
  for (const [id, index] of view.path) {
    const pc = screen.tabs.find((t) => t.id === id)?.pageChannel;
    if (!pc) continue;
    const name = pc.channel.replace(/\?.*$/, '');
    if (pc.trigger === 'first') seeds.initial.set(id, index);
    if (name.startsWith('loc://')) {
      seeds.loc.set(name, index);
    } else if (name.startsWith('formula://')) {
      const decl = formulasOf(screen).find((f) => f.name === name.slice('formula://'.length));
      if (!decl || !engine) {
        unseedable.push(`${id}: ${name} (${engine ? 'no declaration' : 'rules held'})`);
        continue;
      }
      engine.seeds.push({
        expression: decl.expression,
        bindings: Object.fromEntries(
          Object.entries(decl.bindings).map(([k, v]) => [k, expandMacros(v, macros)])
        ),
        value: index,
      });
    } else {
      if (!saved.has(name)) saved.set(name, channels[name]);
      channels[name] = { ...channels[name], value: index, connected: true };
    }
    seeded.push(`${id}: ${name} = ${index}`);
  }
  return {
    seeded,
    unseedable,
    restore: () => {
      seeds.loc.clear();
      seeds.initial.clear();
      if (engine) engine.seeds.length = 0;
      for (const [pv, ch] of saved) {
        if (ch === undefined) delete channels[pv];
        else channels[pv] = ch;
      }
    },
  };
}

if (PASSES.has('views')) {
  test.describe('views', () => {
    for (const screen of SCREENS) {
      test(`${screen.label} ${screen.id}`, async ({ page }) => {
        test.setTimeout(30 * 60_000);
        // What would make a picture wrong: each one fails the test after every picture is taken.
        const problems: string[] = [];
        // A lost page fails the test at once, naming the record and view and the reason.
        let lost: string | null = null;
        let at = 'before the first record';
        page.on('crash', () => {
          lost ??= 'crash: the renderer process died (out of memory or a fault)';
          // A crashed page leaves calls on it hanging: closing it makes each one throw now.
          void page.close().catch(() => undefined);
        });
        page.on('close', () => {
          lost ??= 'close: the page was closed';
        });
        page
          .context()
          .browser()
          ?.on('disconnected', () => {
            lost ??= 'the browser disconnected';
          });
        let mode: Mode = 'data';
        const subscribed = new Set<string>();
        const seeds = NO_SEEDS();
        await routeSeeds(page, () => seeds);
        // `channels` is assigned by setup; the tap reads it only once the page subscribes.
        let channels: Record<string, MockChannel> = {};
        const { socket, engine, refusals, ...rest } = await setup(page, {
          writable: true,
          confirmWrites: true,
          rules: VIEW_RULES,
          clock: 'paused',
          onSubscribe: (pvs) => {
            for (const pv of pvs) {
              subscribed.add(pv);
              // Disconnected: every channel the page subscribes is lost, whatever its name.
              if (mode === 'disconnected' && isServed(pv))
                channels[pv] = { ...channels[pv], ...LOST };
              // Denied: every channel the page subscribes denies writes.
              if (mode === 'denied' && isServed(pv))
                channels[pv] = { ...channels[pv], writable: false };
            }
          },
        });
        channels = rest.channels;
        const feed: StripFeed = { socket, channels, fed: new Set() };
        /** Serves the fed strip channels as `channels` holds them now (the mock keeps what it was sent). */
        const refreshFed = async (): Promise<void> => {
          for (const pv of feed.fed) await socket.update(pv, channels[pv] ?? {});
        };
        if (screen.missingIncludes.length > 0)
          problems.push(`include files not in the fixtures: ${screen.missingIncludes.join(', ')}`);
        const ir = irOf(screen);
        // Each scroll area whose content reaches past its box: one more view, scrolled to its end.
        const views = viewsWithEnds(screen, ir.root);
        const pageIds = pageIdsOf(screen);
        const ancestors = ancestorsOfScreen(screen);
        /** Outlines of the data pass already reported as unexplained (one problem each, not one per view). */
        const unexplained = new Set<string>();
        const states: readonly ScreenState[] = SCREEN_STATES[screen.id] ?? [];
        if (states.length > 0 && VIEW_RULES === 'evaluated')
          Object.assign(channels, inState(channels, states[0]!.channels));

        /** One record (screen x mode x theme, or a named state): the canvas, then every view. */
        const shoot = async (theme: Theme, state: ScreenState | null): Promise<void> => {
          const tag = state && state !== states[0] ? `-state-${state.name}` : '';
          const name = `${slug(screen.id)}${tag}-${mode}-${theme}`;
          at = name;
          const record = {
            screen: screen.id,
            label: screen.label,
            ui: screen.ui,
            mode,
            theme,
            query: screen.query,
            colorMode: screen.colorMode,
            rules: VIEW_RULES,
            state: state ? { name: state.name, note: state.note } : null,
            clock: {
              opened: new Date(OPENED).toISOString(),
              runMs: RUN_STEPS,
              stripChannelsServedAgain: screen.strips > 0,
            },
            /** How far the clock had run at the canvas picture (each view records its own). */
            canvasClockRunMs: null as number | null,
            missingIncludes: screen.missingIncludes,
            views: [] as object[],
          };
          if (engine) engine.faults.length = 0;
          const before = subscribed.size;
          // Each record starts in the 1400 x 1150 window; a fit grows it for this record only.
          grownTo.delete(page);
          await loadView(page, screen, theme, feed);
          const canvasFit = await fitWhole(page, () => loadView(page, screen, theme, feed));
          if (!canvasFit.ok) problems.push(`canvas-${name}.png: not fitted (${canvasFit.why})`);
          const canvasShot = join(SHOTS, `canvas-${name}.png`);
          // The screen canvas alone, both themes (does the theme reach the caQtDM canvas?).
          const canvasImages = await waitForImages(page);
          if (canvasImages.loading.length > 0)
            problems.push(
              `canvas-${name}.png: images still loading: ${canvasImages.loading.join(', ')}`
            );
          await page
            .getByTestId('screen-root')
            .first()
            .screenshot({ path: canvasShot, ...STILL })
            .catch((error: unknown) =>
              problems.push(`${name} canvas: ${String(error).split('\n')[0]}`)
            );
          record.canvasClockRunMs = clockRunOf(page);
          // A further state is pictured in the views it names, or in every view.
          const shown = viewsOfState(views, state, states);
          for (const view of shown) {
            at = `${name} ${view.name}`;
            // The canvas is open: a view with no path starts from it, as the canvas left it.
            let canvasOpen = view.path.length === 0;
            const seeded: Seeded = { seeding: null };
            const opened = await openView(page, screen, view, pageIds, {
              load: async (path) => {
                if (canvasOpen) canvasOpen = false;
                else await loadView(page, screen, theme, feed, path, pageIds);
              },
              seedWith: { seeds, engine, channels },
              seeded,
            });
            const { reached, scrolled, fit, fitMs } = opened;
            const seeding = seeded.seeding;
            try {
              if (seeding)
                problems.push(
                  ...seeding.unseedable.map((u) => `${name} ${view.name}: cannot seed ${u}`)
                );
              const shotStart = Date.now();
              const images = await waitForImages(page);
              const imagesMs = Date.now() - shotStart;
              const shot = `${slug(screen.id)}-${view.name}${tag}-${mode}-${theme}.png`;
              const entry: Record<string, unknown> = {
                view: view.name,
                path: view.path,
                reached,
                seeded: seeding?.seeded ?? [],
                images: images.images,
                imagesBroken: images.broken,
                clockRunMs: clockRunOf(page),
                loadMs: loadTiming.get(page) ?? null,
                size: await pageSize(page),
                shotMs: { fit: fitMs, images: imagesMs },
                fit: fitLog.get(page) ?? [],
                scrolled,
              };
              if (typeof scrolled === 'string')
                problems.push(`${name} ${view.name}: cannot scroll ${view.scroll}: ${scrolled}`);
              // A page inside an outline (a visibility rule with no answer) is not drawn:
              // the outline is the view's look, and the outline check below judges it.
              const holder = reached
                ? null
                : await outlineOnPath(page, view.path, pageIds, ancestors);
              if (holder !== null) {
                entry.underOutline = holder;
                entry.shot = null;
              } else if (!reached) {
                // No picture of a view that is not on the screen: it would repeat another view's.
                problems.push(
                  `${name} ${view.name}: view not reached (${JSON.stringify(view.path)})`
                );
                entry.shot = null;
              } else if (!fit.ok) {
                // No picture of a window the page has not laid out to: it would be cut.
                problems.push(`${shot}: not fitted (${fit.why})`);
                entry.shot = null;
                entry.whole = false;
              } else {
                await page.screenshot({ path: join(SHOTS, shot), fullPage: true, ...STILL });
                const whole = await wholeIn(page, join(SHOTS, shot));
                entry.atShot = await fitState(page);
                if (!whole.whole) problems.push(`${shot}: cut (${whole.why})`);
                if (images.loading.length > 0)
                  problems.push(`${shot}: images still loading: ${images.loading.join(', ')}`);
                entry.shot = shot;
                entry.whole = whole.whole;
                entry.imagesLoading = images.loading;
              }
              const measured = await measure(page);
              // The answer of the enabled rules over each node of the screen's own (an
              // embedded instance's rules are not read here: its nodes get no answer).
              if (VIEW_RULES === 'evaluated')
                for (const n of measured.nodes)
                  if (n.instance === '' && ir.chains.has(n.id))
                    n.ruleEnabled = ruleEnabled(ir.chains.get(n.id)!, {
                      channels,
                      formulas: ir.formulas,
                      macros: queryMacros(screen),
                      lost: mode === 'disconnected',
                      isServed,
                    });
              const outlines = measured.outlines.map((o) => ({
                ...o,
                explained: explainOutline(o.reason, {
                  held: VIEW_RULES === 'held',
                  notServed: (pv) =>
                    isRefused(pv) ||
                    channels[pv]?.connected === false ||
                    (mode === 'disconnected' && isServed(pv)),
                  engineFaults: engine?.faults ?? [],
                }),
              }));
              // The data pass answers every rule: an outline there needs a reason the check knows.
              for (const o of outlines) {
                const key = `${o.instance}|${o.id}|${o.reason}`;
                if (mode !== 'data' || o.explained !== null || unexplained.has(key)) continue;
                unexplained.add(key);
                problems.push(
                  `${entry.shot ?? `${name} ${view.name}`}: outline of ${o.id}${o.instance ? ` (in ${o.instance})` : ''}, a visibility rule with no answer nothing in the check explains: ${o.reason || '(no reason)'}`
                );
              }
              record.views.push({ ...entry, ...measured, outlines });
            } finally {
              seeding?.restore();
            }
          }
          writeJson(`${name}.json`, RECORD_KIND.views, {
            ...record,
            engineFaults: engine ? [...new Set(engine.faults)] : [],
            subscribedNew: subscribed.size - before,
            // Refused as the deployed server refuses them, since the screen was first opened.
            refusedChannels: [...refusals.channels].sort(),
            refusedFormulas: [...refusals.formulas].sort(),
          });
        };

        const lostError = (error: unknown): Error =>
          lost ? new Error(`${screen.id}: the page was lost at ${at}: ${lost}`) : (error as Error);
        try {
          const modes: readonly Mode[] = DENIED_VIEWS.has(screen.id)
            ? ['data', 'denied', 'disconnected']
            : MODES;
          for (const m of modes) {
            mode = m;
            if (engine) engine.lost = mode === 'disconnected';
            if (mode === 'denied') {
              for (const pv of [...ALL_CHANNELS, ...Object.keys(DATA_CHANNELS), ...subscribed])
                if (isServed(pv)) channels[pv] = { ...channels[pv], writable: false };
              await refreshFed();
            }
            if (mode === 'disconnected') {
              for (const pv of [...ALL_CHANNELS, ...Object.keys(DATA_CHANNELS), ...subscribed])
                if (isServed(pv)) channels[pv] = { ...channels[pv], ...LOST };
              await refreshFed();
            }
            for (const theme of THEMES) await shoot(theme, states[0] ?? null);
            // Each further state of the screen, with data: its own pictures.
            if (mode === 'data' && VIEW_RULES === 'evaluated') {
              for (const state of states.slice(1)) {
                const saved = Object.fromEntries(
                  Object.keys(state.channels).map((pv) => [pv, channels[pv]])
                );
                Object.assign(channels, inState(channels, state.channels));
                await refreshFed();
                for (const theme of THEMES) await shoot(theme, state);
                for (const [pv, ch] of Object.entries(saved)) {
                  if (ch === undefined) delete channels[pv];
                  else channels[pv] = ch;
                }
                await refreshFed();
              }
            }
          }
        } catch (error) {
          throw lostError(error);
        }
        if (lost) throw lostError(null);
        // Disconnected: no channel the page subscribed may have been served connected.
        const live = [...subscribed].filter(
          (pv) => isServed(pv) && channels[pv]?.connected !== false
        );
        if (live.length > 0)
          problems.push(`served connected in the disconnected pass: ${live.join(', ')}`);
        expect(problems, `${screen.id}: pictures that cannot be trusted`).toEqual([]);
      });
    }
  });
}

// --- writers pass ------------------------------------------------------------------

/** The gesture a writer takes: by IR type, or for a caQtDM writer drawn read-only by its class. */
function gestureOf(w: Writer): string {
  const byClass: Record<string, string> = {
    caTextEntry: 'text',
    caNumeric: 'wheel',
    caApplyNumeric: 'wheel',
    caSpinbox: 'wheel',
    caSlider: 'slider',
    caMenu: 'choose',
    caChoice: 'pick',
    caToggleButton: 'click',
    caMessageButton: 'click',
    caByteController: 'click',
    caWaveTable: 'cell',
    caCamera: 'drag',
  };
  const byType: Record<string, string> = {
    'pv-text-input': 'text',
    'pv-spinbox': 'wheel',
    'pv-slider': 'slider',
    'pv-scrollbar': 'slider',
    'pv-enum-combobox': 'choose',
    'macro-chooser': 'choose',
    'pv-radio-group': 'pick',
    'waveform-table': 'cell',
    'live-image': 'drag',
  };
  if (w.source === 'caqtdm-class' && w.caqtdmClass) return byClass[w.caqtdmClass] ?? 'click';
  return byType[w.type] ?? 'click';
}

const QUICK = { timeout: 1_500 };

/**
 * A pointer press at the centre of `target`, as a user makes it: no
 * actionability wait, so a writer drawn inert takes the same press as a live
 * one (and is expected to do nothing with it).
 */
async function press(page: Page, target: Locator): Promise<boolean> {
  await target.scrollIntoViewIfNeeded(QUICK).catch(() => undefined);
  const box = await target.boundingBox();
  if (!box) return false;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  return true;
}

/** Whether a click at the target's centre lands on the target, not on a widget painted above it. */
async function reachable(target: Locator): Promise<boolean> {
  await target.scrollIntoViewIfNeeded(QUICK).catch(() => undefined);
  return target
    .evaluate((node) => {
      const r = node.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return hit !== null && (hit === node || node.contains(hit));
    })
    .catch(() => false);
}

/**
 * Performs the gesture on the node; returns what it did (or why it could not).
 * `text` is what a text entry is given.
 */
async function perform(
  page: Page,
  el: Locator,
  gesture: string,
  text: string,
  moved: () => Promise<boolean> = async () => true,
  sender: { sendsTo: SendsTo; instance: string } | null = null
): Promise<string> {
  const first = async (selector: string): Promise<Locator | null> => {
    const hit = el.locator(selector).first();
    return (await hit.count()) > 0 && (await hit.isVisible()) ? hit : null;
  };
  // A page sender's press picks an item whose page exists and is not shown
  // (pagePick.mjs), so its record says whether the press switches the page.
  const shownPage = async (to: SendsTo, instance: string): Promise<number> =>
    page.evaluate(
      ({ target, pages, instance }) => {
        const scope = `[data-instance="${instance}"]`;
        const box = document.querySelector(`[data-node-id="${target}"]${scope}`);
        return pages.findIndex((id) => {
          const n = box?.querySelector<HTMLElement>(`[data-node-id="${id}"]${scope}`);
          return n != null && n.getBoundingClientRect().width > 0;
        });
      },
      { target: to.target, pages: to.pages, instance }
    );
  const typeText = async (): Promise<string> => {
    const input = await first('input:not([type="hidden"]), textarea, [contenteditable="true"]');
    if (input && (await input.isEditable().catch(() => false))) {
      await press(page, input);
      await input.fill(text, QUICK);
      await input.press('Enter');
      return `typed ${text} + Enter`;
    }
    await press(page, input ?? el);
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
    return `pressed, typed ${text} + Enter (no editable input)`;
  };
  switch (gesture) {
    case 'text':
      return typeText();
    case 'wheel': {
      // A digit wheel: its increase button, then its apply button when it has one.
      // The last one steps the smallest digit: a step that stays inside the limits.
      // A widget the screen paints above the wheel (tests.ui w-906 over w-905's right-hand arrows) takes
      // a click on a covered button, as it does in caQtDM: step with the last button a click reaches,
      // Increase first, then Decrease.
      let up = el.getByRole('button', { name: /^Increase/ }).last();
      if ((await up.count()) > 0 && !(await reachable(up))) {
        for (const name of [/^Increase/, /^Decrease/]) {
          const all = el.getByRole('button', { name });
          let found = false;
          for (let i = (await all.count()) - 1; i >= 0 && !found; i -= 1) {
            if (await reachable(all.nth(i))) {
              up = all.nth(i);
              found = true;
            }
          }
          if (found) break;
        }
      }
      if ((await up.count()) > 0) {
        // A selected-digit wheel (one Increase for all digits): select its last digit first.
        const digits = el.locator('[data-digit]');
        if ((await digits.count()) > 0 && (await up.getAttribute('aria-label')) === 'Increase')
          await press(page, digits.last());
        await press(page, up);
        const apply = await first('.carbon-pv-digit-wheel-apply');
        if (apply) await press(page, apply);
        const upName = (await up.getAttribute('aria-label')) ?? 'Increase';
        const then = apply ? ', then apply' : '';
        // A wheel at its limit (tests.ui w-872, `loc://hideit` at its maximum 1) does not
        // step up: it is pressed the other way, the direction that changes its value.
        if (/^Increase/.test(upName) && !(await moved())) {
          const all = el.getByRole('button', { name: /^Decrease/ });
          for (let i = (await all.count()) - 1; i >= 0; i -= 1) {
            if (!(await reachable(all.nth(i)))) continue;
            const down = all.nth(i);
            await press(page, down);
            if (apply) await press(page, apply);
            return `pressed ${upName}${then} (no change: at its limit), then ${(await down.getAttribute('aria-label')) ?? 'Decrease'}${then}`;
          }
        }
        return `pressed ${upName}${then}`;
      }
      return typeText();
    }
    case 'slider': {
      const handle = await first('[role="slider"], input[type="range"]');
      if (handle) {
        await handle.focus();
        // A handle that starts at its top (tests.ui w-475, `loc://mySoft1` init 50 of -50..50) steps down.
        const now = Number(await handle.getAttribute('aria-valuenow'));
        const max = Number(await handle.getAttribute('aria-valuemax'));
        if (Number.isFinite(now) && Number.isFinite(max) && now >= max) {
          await page.keyboard.press('ArrowDown');
          await page.keyboard.press('ArrowLeft');
          return 'focused the handle (at its top), ArrowDown, ArrowLeft';
        }
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('ArrowRight');
        return 'focused the handle, ArrowUp, ArrowRight';
      }
      const box = await el.boundingBox();
      if (box) await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.25);
      return 'pressed the track at 75%';
    }
    case 'choose': {
      const select = await first('select');
      // A disabled list takes no pick: it is clicked as an operator would, and
      // what that wrote is counted as for any gesture.
      if (select && (await select.isDisabled())) {
        await press(page, select);
        return 'not operable: disabled; clicked it';
      }
      if (select) {
        const count = await select.locator('option').count();
        const current = await select.evaluate((s) => (s as HTMLSelectElement).selectedIndex);
        const sent =
          sender === null
            ? null
            : senderItem(
                count,
                current,
                sender.sendsTo,
                await shownPage(sender.sendsTo, sender.instance)
              );
        if (sent !== null) {
          await select.selectOption({ index: sent }, QUICK);
          return `selected option ${sent + 1} of ${count} (a page not shown)`;
        }
        await select.selectOption({ index: current === count - 1 ? 0 : count - 1 }, QUICK);
        return 'selected another option';
      }
      const combo = el.getByRole('combobox').first();
      await press(page, (await combo.count()) > 0 ? combo : el);
      await settle(page, 200);
      const options = page.locator('[role="option"]:visible, [role="menuitemradio"]:visible');
      const n = await options.count();
      if (sender !== null) {
        let current: number | null = null;
        for (let i = 0; i < n; i += 1) {
          const o = options.nth(i);
          if (
            (await o.getAttribute('aria-selected')) === 'true' ||
            (await o.getAttribute('aria-checked')) === 'true'
          )
            current = i;
        }
        const shown = await shownPage(sender.sendsTo, sender.instance);
        const sent = senderItem(n, current, sender.sendsTo, shown);
        if (sent !== null) {
          await press(page, options.nth(sent));
          return `opened, picked option ${sent + 1} of ${n} (a page not shown)`;
        }
      }
      for (let i = n - 1; i >= 0; i -= 1) {
        const o = options.nth(i);
        if (
          (await o.getAttribute('aria-selected')) === 'true' ||
          (await o.getAttribute('aria-checked')) === 'true'
        )
          continue;
        await press(page, o);
        return `opened, picked option ${i + 1} of ${n}`;
      }
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      return n === 0 ? 'pressed, ArrowDown + Enter (no option list)' : 'every option selected';
    }
    case 'pick': {
      const items = el.locator('input[type="radio"], [role="radio"], button, [role="button"]');
      const n = await items.count();
      const isOn = async (it: Locator): Promise<boolean> =>
        (await it.getAttribute('aria-checked')) === 'true' ||
        (await it.getAttribute('aria-pressed')) === 'true' ||
        (await it.isChecked().catch(() => false));
      let sent: number | null = null;
      if (sender !== null) {
        let current: number | null = null;
        for (let i = 0; i < n; i += 1) if (await isOn(items.nth(i))) current = i;
        const shown = await shownPage(sender.sendsTo, sender.instance);
        sent = senderItem(n, current, sender.sendsTo, shown);
      }
      for (let i = n - 1; i >= 0; i -= 1) {
        if (sent !== null && i !== sent) continue;
        const it = items.nth(i);
        if (sent === null && !(await it.isVisible())) continue;
        if (await isOn(it)) continue;
        // A visually hidden radio input: press its label instead.
        const label = it
          .locator('xpath=ancestor-or-self::label | following-sibling::label')
          .first();
        await press(page, (await it.boundingBox())?.width ? it : label);
        return `picked item ${i + 1} of ${n}${sent === null ? '' : ' (a page not shown)'}`;
      }
      await press(page, el);
      return 'pressed (no unselected item)';
    }
    case 'cell': {
      const cell = el.locator('td[data-cell="0"]').first();
      if ((await cell.count()) === 0) {
        await el.dblclick({ ...QUICK, force: true });
        return 'double-clicked (no cell)';
      }
      await cell.dblclick({ ...QUICK, force: true });
      const editor = el.locator('input[data-cell-editor]').first();
      if ((await editor.count()) > 0 && (await editor.isVisible())) {
        await editor.fill('7', QUICK);
        await editor.press('Enter');
        return 'edited cell 0 to 7';
      }
      return 'double-clicked cell 0 (no editor)';
    }
    case 'drag': {
      const target = (await first('canvas')) ?? el;
      const box = await target.boundingBox();
      if (!box) return 'no box';
      await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 8 });
      await page.mouse.up();
      return 'dragged 30%..60% of the image';
    }
    default: {
      // A fixed-page sender whose page is shown: another page first, from
      // the target's own tab bar (a tab press writes nothing).
      let first_ = '';
      if (sender !== null) {
        const { sendsTo, instance } = sender;
        if (shownBlocksPress(sendsTo, await shownPage(sendsTo, instance))) {
          const tabs = page
            .locator(`[data-node-id="${sendsTo.target}"][data-instance="${instance}"]`)
            .first()
            .locator('[role="tab"]');
          const other = sendsTo.page === 0 ? 1 : 0;
          if ((await tabs.count()) > other) {
            await press(page, tabs.nth(other));
            await settle(page, 200);
            first_ = `showed page ${other + 1} first (its tab); `;
          }
        }
      }
      const button = await first(
        'button, [role="button"], input[type="checkbox"], [role="checkbox"], [role="switch"], label'
      );
      // A check box or radio is pressed where it is drawn: on its label. Carbon
      // pins its input out of the box (w-042: a 10 px label, the input's centre
      // below it), so a press there lands on nothing.
      const box =
        button !== null &&
        (await button.evaluate(
          (n) => n instanceof HTMLInputElement && (n.type === 'checkbox' || n.type === 'radio')
        ))
          ? button.locator('xpath=ancestor::label | following-sibling::label').first()
          : null;
      if (box !== null && (await box.count()) > 0 && (await box.isVisible())) {
        await press(page, box);
        return `${first_}pressed its box label`;
      }
      await press(page, button ?? el);
      return first_ + (button ? 'pressed its button' : 'pressed the node');
    }
  }
}

/** Accepts every confirm the gesture raised (the write dialog), up to three in a row. */
async function acceptConfirms(page: Page): Promise<number> {
  let accepted = 0;
  for (let i = 0; i < 3; i += 1) {
    await settle(page, 200);
    const confirm = page.getByTestId('canopy-write-confirm');
    if ((await confirm.count()) === 0 || !(await confirm.first().isVisible())) break;
    await confirm
      .first()
      .click(QUICK)
      .catch(() => undefined);
    accepted += 1;
  }
  return accepted;
}

/** What a writer shows of the not-writable cue, and its value as drawn. */
function cueOf(el: Locator) {
  return el.evaluate((root) => {
    const cue = root.matches('[data-canopy-not-writable]')
      ? (root as HTMLElement)
      : root.querySelector<HTMLElement>('[data-canopy-not-writable]');
    const target = cue ?? (root as HTMLElement);
    // A slider shows its value only as its handle's position: count its aria-valuenow as an input.
    const inputs = [
      ...Array.from(root.querySelectorAll<HTMLInputElement>('input, select, textarea')).map(
        (i) => i.value
      ),
      ...Array.from(root.querySelectorAll('[role="slider"][aria-valuenow]')).map(
        (h) => `slider:${h.getAttribute('aria-valuenow')}`
      ),
    ];
    return {
      notWritable: cue !== null,
      // The read-only frame the node draws (ND-105), apart from the gate's mark.
      readOnlyFrame: root.querySelector(':scope > [data-canopy-read-only]') !== null,
      // The lost cue the node draws: a lost control carries it alone (ND-105).
      lostCue: root.querySelector(':scope > [data-canopy-link-cue]') !== null,
      // Whether an operator can reach it: the topmost element where the
      // gesture presses (the centre of its combobox, as press() clicks it for
      // choose, else of its box) is the node or inside it (false: another
      // layer covers it; null: that point lies outside the viewport).
      hit: ((): boolean | null => {
        const b = (root.querySelector('[role="combobox"]') ?? root).getBoundingClientRect();
        const x = b.x + b.width / 2;
        const y = b.y + b.height / 2;
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null;
        const top = document.elementFromPoint(x, y);
        return top !== null && (top === root || root.contains(top));
      })(),
      // The hover a pointer at that point shows: the nearest title of the
      // topmost element there, where that is the node's, else of the node.
      hover: ((): string | null => {
        const b = (root.querySelector('[role="combobox"]') ?? root).getBoundingClientRect();
        const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        const at = top !== null && (top === root || root.contains(top)) ? top : root;
        return at.closest('[title]')?.getAttribute('title') ?? null;
      })(),
      // The node the topmost element at that point belongs to, where it is another.
      over: ((): string | null => {
        const b = (root.querySelector('[role="combobox"]') ?? root).getBoundingClientRect();
        const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        if (top === null || top === root || root.contains(top)) return null;
        return top.closest('[data-node-id]')?.getAttribute('data-node-id') ?? top.tagName;
      })(),
      // The checked state of its boxes and radios: a local mark a click steps.
      marks: Array.from(
        root.querySelectorAll<HTMLInputElement>('input[type="checkbox"], input[type="radio"]')
      ).map((i) => `${i.type}:${i.checked}:${i.getAttribute('data-check-state') ?? ''}`),
      ariaDisabled:
        target.getAttribute('aria-disabled') ??
        root.querySelector('[aria-disabled]')?.getAttribute('aria-disabled') ??
        null,
      title: target.getAttribute('title') ?? null,
      cursor: getComputedStyle(target).cursor,
      text: ((root as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 120),
      inputs,
    };
  });
}

/**
 * Which page each paged container shows: its selected tab, and the nodes
 * drawn under it (a container with no strip changes only those). A page
 * sender's write is a change here.
 */
const selectedTabs = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-tab-pages]')).map((pages) => {
      const owner = pages.closest('[data-node-id]')?.getAttribute('data-node-id') ?? '?';
      const tab = pages.querySelector(':scope > [data-tab-bar] [role="tab"][aria-selected="true"]');
      const shown = Array.from(pages.querySelectorAll<HTMLElement>('[data-node-id]'))
        .filter((n) => n.getBoundingClientRect().width > 0)
        .map((n) => n.dataset.nodeId)
        .join(',');
      return `${owner}:${tab?.textContent?.trim() ?? ''}:${shown}`;
    })
  );

/** Marks the screen root (a reload replaces it) and returns the screen's text and input values. */
const markScreen = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-testid="screen-root"]');
    if (root) root.dataset.rcMark = '1';
    const inputs = Array.from(root?.querySelectorAll<HTMLInputElement>('input, select') ?? []).map(
      (i) => i.value
    );
    return `${root?.innerText ?? ''}|${inputs.join('|')}`;
  });

const screenState = (page: Page): Promise<{ marked: boolean; text: string }> =>
  page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-testid="screen-root"]');
    const inputs = Array.from(root?.querySelectorAll<HTMLInputElement>('input, select') ?? []).map(
      (i) => i.value
    );
    return {
      marked: root?.dataset.rcMark === '1',
      text: `${root?.innerText ?? ''}|${inputs.join('|')}`,
    };
  });

/**
 * The loc:// channels a screen's writers write, each with the address the
 * screen document declares it by (`loc://name?type=..&init=..`; the bare name
 * when it declares none), so a probe reading it never declares it first.
 */
function localProbes(screen: Screen, writers: readonly Writer[]): LocalProbe[] {
  const names = [
    ...new Set(writers.flatMap((w) => w.writeChannels.filter((c) => c.startsWith('loc://')))),
  ];
  if (names.length === 0) return [];
  const text = readFileSync(join(FIXTURES, screen.file), 'utf8');
  return names.map((name, i) => {
    const quoted = JSON.stringify(`${name}?`).slice(0, -1);
    const at = text.indexOf(quoted);
    const address =
      at < 0 ? name : (JSON.parse(text.slice(at, text.indexOf('"', at + 1) + 1)) as string);
    return { id: `rc-local-${i}`, name, address };
  });
}

interface LocalProbe {
  /** The probe node's id. */
  id: string;
  /** The channel (`loc://name`). */
  name: string;
  /** The address the probe reads it by. */
  address: string;
}

/**
 * Serves the writers pass's screen document: every rule true (trueRules), the
 * `visible` rule of each node `hidden()` names false, and one label per probe
 * off the page's drawn area, where the pass reads a local channel's value
 * before and after a gesture (a local write leaves no PUT). As pictured, the
 * rules stay as they are (the engine answers them) and the view's seeds apply.
 */
async function routeWriterScreen(
  page: Page,
  screen: Screen,
  probes: readonly LocalProbe[],
  hidden: () => ReadonlySet<string>,
  asPictured: { seeds: () => Seeds } | null = null
) {
  await page.route(`**/drafts/${FOLDER}/${screen.file}*`, async (route) => {
    const json = JSON.parse(readFileSync(join(FIXTURES, screen.file), 'utf8')) as {
      root: IrTree & { children?: unknown[] };
      localChannels?: string[];
    };
    if (asPictured) applySeeds(json, asPictured.seeds());
    else trueRules(json.root, hidden());
    json.root.children = [
      ...(json.root.children ?? []),
      ...probes.map((p, i) => ({
        id: p.id,
        type: 'pv-label',
        geometry: { x: -4000, y: -4000 + 30 * i, width: 300, height: 20 },
        props: { pv: p.address },
      })),
    ];
    await route.fulfill({ json });
  });
}

/** Each probe's text (null: not drawn). */
const readProbes = (page: Page, probes: readonly LocalProbe[]): Promise<(string | null)[]> =>
  page.evaluate(
    (ids) =>
      ids.map(
        (id) => document.querySelector(`[data-node-id="${id}"]`)?.textContent?.trim() ?? null
      ),
    probes.map((p) => p.id)
  );

const WRITERS_BY_SCREEN = new Map<string, Writer[]>();
for (const w of INVENTORY.writers) {
  if (ONLY && !ONLY.has(w.screen)) continue;
  WRITERS_BY_SCREEN.set(w.screen, [...(WRITERS_BY_SCREEN.get(w.screen) ?? []), w]);
}

if (PASSES.has('writers')) {
  test.describe('writers', () => {
    for (const [screenId, writers] of WRITERS_BY_SCREEN) {
      const screen = INVENTORY.screens.find((s) => s.id === screenId)!;
      const states: readonly ScreenState[] = SCREEN_STATES[screen.id] ?? [];
      // The reach audit, every rule true: can each writer write at all (writable true,
      // then false). Then each data state as its views picture it, the rules evaluated
      // as the views evaluate them: does each writer look like what it does there.
      const variants: { writable: boolean; state?: ScreenState | null }[] = [
        { writable: true },
        { writable: false },
        ...(VIEW_RULES === 'evaluated'
          ? (states.length > 0 ? states : [null]).map((state) => ({ writable: true, state }))
          : []),
      ];
      for (const { writable, state } of variants) {
        const pictured = state !== undefined;
        const title = pictured ? `as pictured ${state?.name ?? 'data'}` : `writable ${writable}`;
        test(`${screen.label} ${screen.id} ${title}`, async ({ page }) => {
          test.setTimeout(60 * 60_000);
          // No list, no audit: the pass fails before it presses anything.
          const exceptions = exceptionsList();
          const seeds = NO_SEEDS();
          if (pictured) await routeSeeds(page, () => seeds);
          const { puts, refusals, channels, engine } = await setup(page, {
            writable,
            confirmWrites: true,
            rules: pictured ? 'evaluated' : 'true',
            clock: 'fixed',
          });
          // As pictured: the state's channels over the data, as the views pass serves them.
          if (pictured && states.length > 0) {
            Object.assign(channels, inState(channels, states[0]!.channels));
            if (state && state !== states[0])
              Object.assign(channels, inState(channels, state.channels));
          }
          // A label per loc:// channel the writers write, read around each gesture.
          const probes = writable ? localProbes(screen, writers) : [];
          let hidden: ReadonlySet<string> = new Set();
          await routeWriterScreen(
            page,
            screen,
            probes,
            () => hidden,
            pictured ? { seeds: () => seeds } : null
          );
          let dialogs = 0;
          page.on('dialog', (d) => {
            dialogs += 1;
            void d.accept().catch(() => undefined);
          });
          const rows: object[] = [];
          let loadedPath: string | null = null;
          /** As pictured: whether the view last opened reached its path. */
          let viewOpened = false;
          // Presses one writer and records what it did; as pictured, in the view `at` opens.
          const press = async (
            w: Writer,
            at: { view: View; open: () => Promise<boolean> } | null = null
          ): Promise<Record<string, unknown>> => {
            // A local writer has no served `writable`: it has no false pass (it has an exception line instead).
            if (!writable && (w.write === 'local' || w.write === 'no-channel')) {
              const why = w.write === 'local' ? 'local channel' : 'no channel';
              return { ...w, gesture: gestureOf(w), skipped: `${why}: no served writable` };
            }
            const key = at ? `view ${at.view.name}` : JSON.stringify(w.path);
            if (loadedPath !== key || !page.url().includes(`/${FOLDER}/${screen.id}`)) {
              if (at) viewOpened = await at.open();
              else await load(page, screen, 'light');
              loadedPath = key;
            }
            const row: Record<string, unknown> = { ...w, gesture: gestureOf(w) };
            if (at) Object.assign(row, { state: state?.name ?? null, view: at.view.name });
            try {
              row.reached = at ? viewOpened : await openPath(page, w.path);
              const el = nodeAt(page, w.node, w.instance ?? '');
              if ((await el.count()) === 0 || !(await el.isVisible())) {
                row.result = 'not visible';
                // Drawn as an outline only, or inside one: a visibility rule with no answer.
                row.outline = outlineAlong(rowAncestry(w), await outlinedKeys(page));
                return row;
              }
              await el.scrollIntoViewIfNeeded(QUICK).catch(() => undefined);
              const before = await cueOf(el);
              const tabsBefore = await selectedTabs(page);
              const screenBefore = await markScreen(page);
              const urlBefore = page.url();
              const putsBefore = puts.count;
              const refusedBefore = refusals.puts.length;
              const dialogsBefore = dialogs;
              const localBefore = await readProbes(page, probes);
              row.cue = before;
              // Whether the gesture so far did anything: a PUT (refused ones
              // included), a change of the writer's value or of the screen.
              const moved = async (): Promise<boolean> => {
                await settle(page, 300);
                if (puts.count > putsBefore || refusals.puts.length > refusedBefore) return true;
                const now = await cueOf(el).catch(() => null);
                if (
                  now !== null &&
                  (now.text !== before.text ||
                    JSON.stringify(now.inputs) !== JSON.stringify(before.inputs))
                )
                  return true;
                return (await screenState(page)).text !== screenBefore;
              };
              row.did = await perform(
                page,
                el,
                gestureOf(w),
                typedText(channels[w.writeChannels[0] ?? '']),
                moved,
                w.sendsTo ? { sendsTo: w.sendsTo, instance: w.instance ?? '' } : null
              );
              row.confirmsAccepted = await acceptConfirms(page);
              await settle(page, 300);
              const putsNow = puts.writes.slice(putsBefore);
              const perChannel: Record<string, number> = {};
              for (const p of putsNow) perChannel[p.pv] = (perChannel[p.pv] ?? 0) + 1;
              // PUTs on the writer's own channels; any other PUT (a neighbour, a rule) is kept apart.
              const ownPuts = putsNow.filter((p) => w.writeChannels.includes(p.pv)).length;
              row.puts = ownPuts;
              row.putsAny = putsNow.length;
              row.putsPerChannel = perChannel;
              row.putValues = putsNow.map((p) => ({ pv: p.pv, body: p.body }));
              // PUTs the server refused (400 invalid_pv_name): sent, nothing written, not in `puts`.
              row.putsRefused = refusals.puts.slice(refusedBefore);
              row.nativeDialogs = dialogs - dialogsBefore;
              row.urlChanged = page.url() !== urlBefore ? page.url() : false;
              const tabsAfter = page.url() === urlBefore ? await selectedTabs(page) : [];
              row.pageChanged = JSON.stringify(tabsAfter) !== JSON.stringify(tabsBefore);
              const after = (await el.count()) > 0 ? await cueOf(el).catch(() => null) : null;
              row.valueChanged =
                after !== null &&
                (after.text !== before.text ||
                  JSON.stringify(after.inputs) !== JSON.stringify(before.inputs));
              row.after = after;
              const screenAfter = await screenState(page);
              // A macro chooser's write reloads the screen: the marked root is gone.
              row.screenReloaded = row.urlChanged !== false || !screenAfter.marked;
              row.screenChanged = screenAfter.text !== screenBefore;
              // Its loc:// channels as the probes read them: a local write is a recorded
              // change, or the value it states it writes equal to the one the channel had.
              const localAfter = await readProbes(page, probes);
              const local = probes
                .map((p, i) => ({
                  channel: p.name,
                  before: localBefore[i]!,
                  after: localAfter[i]!,
                }))
                .filter((l) => w.writeChannels.includes(l.channel));
              row.local = local;
              const stated = rowStated(w);
              const prior = local.find((l) => l.before !== null && l.before === l.after)?.before;
              const same =
                prior === undefined || before.ariaDisabled === 'true'
                  ? undefined
                  : stated.find((v) => v === prior || (Number(v) === Number(prior) && v !== ''));
              row.localSame = same === undefined ? null : { written: same, prior: prior! };
              const localWrote = local.some((l) => l.before !== l.after) || row.localSame !== null;
              // The write as this writer makes one (the task's "what counts as a write").
              row.wrote =
                w.write === 'put'
                  ? ownPuts > 0
                  : w.write === 'local'
                    ? localWrote || putsNow.length > 0
                    : w.write === 'macro-reload'
                      ? row.screenReloaded
                      : w.write === 'page-change'
                        ? row.pageChanged || putsNow.length > 0
                        : putsNow.length > 0 || row.screenReloaded || row.screenChanged;
              await page.keyboard.press('Escape').catch(() => undefined);
              // Anything the gesture changed (a page, a macro, an open menu) is put back by a reload.
              if (row.screenReloaded || row.pageChanged || row.screenChanged || w.write !== 'put')
                loadedPath = null;
            } catch (error) {
              row.error = String(error).split('\n')[0];
              loadedPath = null;
            }
            return row;
          };
          if (!pictured) for (const w of writers) rows.push(await press(w));
          else {
            // Each view the state is pictured in, opened as the views pass opens it; each
            // writer it draws (measure(), not cut wholly by a scroll area) is pressed
            // there, once per state.
            const pageIds = pageIdsOf(screen);
            const pressed = new Set<string>();
            const keyOf = (instance: string, node: string): string => `${instance}\u0000${node}`;
            const views = viewsOfState(viewsWithEnds(screen, irOf(screen).root), state, states);
            grownTo.delete(page);
            for (const view of views) {
              const seeded: Seeded = { seeding: null };
              const open = async (): Promise<boolean> =>
                (
                  await openView(page, screen, view, pageIds, {
                    load: () => load(page, screen, 'light'),
                    seedWith: { seeds, engine, channels },
                    seeded,
                  })
                ).reached;
              try {
                viewOpened = await open();
                loadedPath = `view ${view.name}`;
                const drawn = new Set(
                  (await measure(page)).nodes
                    .filter((n) => n.clipped !== 'full')
                    .map((n) => keyOf(n.instance, n.id))
                );
                for (const w of writers) {
                  const k = keyOf(w.instance ?? '', w.node);
                  if (pressed.has(k) || !drawn.has(k)) continue;
                  pressed.add(k);
                  rows.push(await press(w, { view, open }));
                }
              } finally {
                seeded.seeding?.restore();
                loadedPath = null;
              }
            }
          }
          // A writer covered under the all-true rules (another node lies where its
          // gesture presses: `cue.over`) is pressed once more in its alternative's
          // state: the `visible` rule of what covers it (coveringRule) answers false,
          // every other rule true. Its row records that press (frameJoin reads it).
          if (writable && !pictured) {
            for (const row of rows as Record<string, unknown>[]) {
              const cue = row.cue as { hit?: boolean | null; over?: string | null } | null;
              if (cue?.hit !== false) continue;
              const over = cue.over ?? null;
              const hide = over === null ? null : coveringRule(screen, over, row.node as string);
              row.coveredRetry = { over, hidden: hide };
              if (hide === null) continue;
              hidden = new Set([hide]);
              loadedPath = null;
              const again = await press(
                writers.find(
                  (x) => x.node === row.node && (x.instance ?? '') === (row.instance ?? '')
                )!
              );
              hidden = new Set();
              loadedPath = null;
              const cueAgain = again.cue as {
                hit?: boolean | null;
                readOnlyFrame?: boolean;
              } | null;
              row.coveredRetry = {
                over,
                hidden: hide,
                result: again.result ?? null,
                error: again.error ?? null,
                hit: cueAgain?.hit ?? null,
                readOnlyFrame: cueAgain?.readOnlyFrame ?? null,
                did: again.did ?? null,
                wrote: again.wrote === true,
                puts: again.puts ?? 0,
              };
            }
          }
          // An exception-list writer that is drawn and does nothing on its
          // gesture carries the read-only frame (frameJoin.ts).
          const lines = exceptions.get(screen.id) ?? new Map<string, string>();
          // As pictured, each row carries its exception line, and whether its channels never
          // connect (frameJoin's rule): the join (viewsJoin.mjs) reads both.
          if (pictured)
            for (const row of rows as Record<string, unknown>[]) {
              row.exception =
                lines.get(writerKey(row as { instance?: string; node: string })) ?? null;
              row.neverConnects = neverConnects(row as unknown as WriterRow);
            }
          const joined = writable && !pictured ? joinFrames(rows as WriterRow[], lines) : null;
          const unframed = joined?.fails ?? [];
          // Every row against its exception line (allowed), or against no PUT at all (denied);
          // as pictured, a press that errs (the frame against the press is the join's).
          const problems: object[] = pictured
            ? (rows as Record<string, unknown>[])
                .filter((r) => r.error !== undefined)
                .map((r) => ({ instance: r.instance ?? '', node: r.node, error: r.error }))
            : writable
              ? auditAllowed(rows as WriterRow[], lines)
              : auditDenied(rows as WriterRow[]);
          const file = pictured
            ? `writers-${slug(screen.id)}-pictured${state ? `-${slug(state.name)}` : ''}.json`
            : `writers-${slug(screen.id)}-writable-${writable}.json`;
          writeJson(file, pictured ? RECORD_KIND.pictured : RECORD_KIND.reach, {
            screen: screen.id,
            label: screen.label,
            writable,
            ...(pictured ? { pass: 'as-pictured', state: state?.name ?? null } : {}),
            rules: pictured
              ? "evaluated from the state's channels, as the views evaluate them"
              : 'every rule answered true',
            confirms: 'every confirm accepted',
            writers: rows,
            unframedInert: unframed,
            keptUnframed: joined?.exempt ?? [],
            problems,
          });
          expect
            .soft(unframed, 'drawn, does nothing on its gesture, and has no read-only frame')
            .toEqual([]);
          expect
            .soft(
              problems,
              pictured
                ? 'a press that errs'
                : writable
                  ? 'a writer that does nothing without an exception line, writes with one, or errs'
                  : 'a PUT while the channel denies writes, or an error'
            )
            .toEqual([]);
        });
      }
    }
  });
}

// --- waterfalls pass ---------------------------------------------------------------

interface WaterfallProps {
  rows?: number;
  updateMode?: string;
  periodMs?: number;
  intensityMax?: number;
}

if (PASSES.has('waterfalls')) {
  test.describe('waterfalls', () => {
    for (const screen of SCREENS.filter((s) => s.waterfalls.length > 0)) {
      const fixture = JSON.parse(readFileSync(join(FIXTURES, screen.file), 'utf8')) as {
        root: { id: string; props?: WaterfallProps; children?: unknown[] };
      };
      const propsOf = (id: string): WaterfallProps => {
        const stack = [fixture.root] as {
          id: string;
          props?: WaterfallProps;
          children?: unknown[];
        }[];
        while (stack.length) {
          const n = stack.pop()!;
          if (n.id === id) return n.props ?? {};
          stack.push(...((n.children ?? []) as typeof stack));
        }
        return {};
      };
      for (const theme of THEMES) {
        test(`${screen.id} ${theme}`, async ({ page }) => {
          test.setTimeout(20 * 60_000);
          const { socket } = await setup(page, {
            writable: true,
            confirmWrites: true,
            rules: 'held',
            clock: 'paused',
          });
          const record: object[] = [];
          // One tab path per group of waterfalls (tests.ui's are on one page).
          const groups = new Map<string, typeof screen.waterfalls>();
          for (const wf of screen.waterfalls) {
            const key = JSON.stringify(wf.path);
            groups.set(key, [...(groups.get(key) ?? []), wf]);
          }
          for (const [key, group] of groups) {
            await openClock(page);
            await page.goto(screenUrl(screen, theme));
            await expect(page.getByTestId('screen-root').first()).toBeVisible();
            await waitForImages(page);
            await runClock(page, 2_000);
            const path = JSON.parse(key) as TabPath;
            for (const [id, index] of path) {
              await tabOf(page, id, index).click({ timeout: 5_000 });
              await runClock(page, 400);
            }
            const driven = group.filter((wf) => wf.channels.length > 0);
            const settings = driven.map((wf) => ({ wf, p: propsOf(wf.id) }));
            const rows = Math.max(200, ...settings.map(({ p }) => p.rows ?? 200));
            const period = Math.max(
              20,
              ...settings
                .filter(({ p }) => p.updateMode !== 'monitor')
                .map(({ p }) => p.periodMs ?? 200)
            );
            // Enough updates to fill every row once and scroll half again.
            const steps = Math.ceil(rows * 1.5);
            const channels = new Map<string, number>();
            for (const { wf, p } of settings)
              for (const ch of wf.channels)
                channels.set(ch, Math.max(channels.get(ch) ?? 0, p.intensityMax ?? 1000));
            for (let k = 0; k < steps; k += 1) {
              for (const [ch, max] of channels) {
                const served = DATA_CHANNELS[ch]?.value;
                // A moving pattern, so the scroll shows; a scalar channel (w-512) sweeps 0..max.
                const value = Array.isArray(served)
                  ? sine(served.length, max, k / 60)
                  : Math.round((max / 2) * (1 + Math.sin((2 * Math.PI * k) / 90)) * 100) / 100;
                await socket.update(ch, { value }).catch(() => undefined);
              }
              await runClock(page, period);
            }
            await runClock(page, 400);
            const name = `${slug(screen.id)}-waterfall-${group.map((g) => g.id).join('_')}-${theme}.png`;
            // The feed cannot be repeated here, so the window is only resized; under the paused
            // clock the dock does not follow, and a waterfall screen that needs a larger window fails.
            const fit = await fitWhole(page);
            expect(fit.why, `${name}: not fitted`).toBe('');
            const images = await waitForImages(page);
            expect(images.loading, `${name}: images still loading`).toEqual([]);
            await page.screenshot({ path: join(SHOTS, name), fullPage: true, ...STILL });
            const measured = await measure(page);
            for (const wf of group) {
              const el = nodeAt(page, wf.id);
              if ((await el.count()) > 0)
                await el
                  .screenshot({
                    path: join(SHOTS, `zoom-${slug(screen.id)}-${wf.id}-${theme}.png`),
                    ...STILL,
                  })
                  .catch(() => undefined);
              record.push({
                waterfall: wf.id,
                channels: wf.channels,
                props: propsOf(wf.id),
                steps: wf.channels.length > 0 ? steps : 0,
                periodMs: period,
                shot: name,
                clockRunMs: clockRunOf(page),
                measure: measured.nodes.find((n) => n.id === wf.id) ?? null,
              });
            }
          }
          writeJson(`waterfalls-${slug(screen.id)}-${theme}.json`, RECORD_KIND.waterfall, {
            screen: screen.id,
            theme,
            waterfalls: record,
          });
        });
      }
    }
  });
}

// --- docs pass ---------------------------------------------------------------------

/** The pinned copies the docs pages are answered from (each family has a README.md and its OFL.txt). */
const DOCS_PINS = join(HERE, 'docs-pins');
const GSTATIC = 'https://fonts.gstatic.com/s';
/** A stand-in for the lightbox script: the pages call it, no picture shows its overlay. */
const LIGHTBOX_STUB =
  'window.GLightbox = function () { return { setElements() {}, destroy() {}, reload() {}, on() {} }; };';
interface DocsReply {
  status?: number;
  contentType: string;
  file?: string;
  body?: string;
}
/**
 * Every request a docs page makes to the network, answered with a fixed reply. Google Fonts
 * serves more than one build of the same faces (the CSS sometimes names `/l/font?kit=` files),
 * which redraws every glyph of the page; the pinned CSS and faces make the pictures independent
 * of that, and of the repository facts and lightbox the theme fetches.
 */
const DOCS_REPLIES: Record<string, DocsReply> = {
  'https://fonts.googleapis.com/css?family=Inter:300,300i,400,400i,500,500i,700,700i%7CJetBrains+Mono:400,400i,700,700i&display=fallback':
    { contentType: 'text/css; charset=utf-8', file: 'fonts.css' },
  [`${GSTATIC}/inter/v21/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7.woff2`]: {
    contentType: 'font/woff2',
    file: 'inter/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7.woff2',
  },
  [`${GSTATIC}/inter/v21/UcC53FwrK3iLTcvneQg7Ca725JhhKnNqk6L5UUM.woff2`]: {
    contentType: 'font/woff2',
    file: 'inter/UcC53FwrK3iLTcvneQg7Ca725JhhKnNqk6L5UUM.woff2',
  },
  [`${GSTATIC}/jetbrainsmono/v24/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxDcwg.woff2`]:
    {
      contentType: 'font/woff2',
      file: 'jetbrainsmono/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxDcwg.woff2',
    },
  [`${GSTATIC}/jetbrainsmono/v24/tDbp2o-flEEny0FZhsfKu5WU4xD-IQ-PuZJJXxfpAO-LfjGbsVNLG7DGdF6OZ1PswAMg.woff2`]:
    {
      contentType: 'font/woff2',
      file: 'jetbrainsmono/tDbp2o-flEEny0FZhsfKu5WU4xD-IQ-PuZJJXxfpAO-LfjGbsVNLG7DGdF6OZ1PswAMg.woff2',
    },
  'https://unpkg.com/glightbox@3/dist/css/glightbox.min.css': { contentType: 'text/css', body: '' },
  'https://unpkg.com/glightbox@3/dist/js/glightbox.min.js': {
    contentType: 'application/javascript',
    body: LIGHTBOX_STUB,
  },
  'https://api.github.com/repos/slaclab/canopy-screen-runtime': {
    contentType: 'application/json',
    body: '{"stargazers_count":0,"forks_count":0}',
  },
  'https://api.github.com/repos/slaclab/canopy-screen-runtime/releases/latest': {
    status: 404,
    contentType: 'application/json',
    body: '{"message":"Not Found"}',
  },
};

/**
 * Answers every network request of a docs page from DOCS_REPLIES and aborts any other,
 * collecting its URL: a theme upgrade that asks for a new font or host fails the test
 * instead of bringing the network back into the picture.
 */
async function pinDocsRequests(page: Page): Promise<string[]> {
  const unpinned: string[] = [];
  await page.route(/^https?:\/\//, async (route) => {
    const url = route.request().url();
    const reply = DOCS_REPLIES[url];
    if (!reply) {
      unpinned.push(url);
      await route.abort();
      return;
    }
    await route.fulfill({
      status: reply.status ?? 200,
      contentType: reply.contentType,
      headers: { 'access-control-allow-origin': '*' },
      body: reply.file ? readFileSync(join(DOCS_PINS, reply.file)) : (reply.body ?? ''),
    });
  });
  return unpinned;
}

if (PASSES.has('docs') && DOCS.length > 0 && DOCS_SITE) {
  test.describe('docs', () => {
    for (const doc of DOCS) {
      const pageName = doc.replace(/\.md$/, '');
      const file = join(DOCS_SITE, pageName === 'index' ? '' : pageName, 'index.html');
      for (const theme of THEMES) {
        test(`${doc} ${theme}`, async ({ page }) => {
          const unpinned = await pinDocsRequests(page);
          await page.emulateMedia({ colorScheme: theme });
          await page.goto(pathToFileURL(file).href);
          await settle(page, 500);
          const images = await waitForImages(page);
          expect(images.loading, `${doc} ${theme}: images still loading`).toEqual([]);
          await page.evaluate(() => document.fonts.ready);
          expect(unpinned, `${doc} ${theme}: requests not pinned in docs-pins`).toEqual([]);
          await page.screenshot({
            path: join(SHOTS, `docs-${slug(pageName)}-${theme}.png`),
            fullPage: true,
            ...STILL,
          });
          expect(unpinned, `${doc} ${theme}: requests not pinned in docs-pins`).toEqual([]);
        });
      }
    }
  });
}
