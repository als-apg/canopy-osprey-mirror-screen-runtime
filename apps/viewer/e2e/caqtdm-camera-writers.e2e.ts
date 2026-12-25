// The nine writers of the converted CameraExpert screen that sit under a
// frame with a `visible` rule on `${NAME}:QUERY` (an enum: the frame tests its
// state string) write only while that rule shows their frame. Built viewer,
// Hare mock (every channel writable, `confirmWrites` false), the PV write
// route, and a Formula Engine that evaluates each subscription with the
// runtime's own evaluator over the channels served now, and answers again
// when the test changes a channel:
//
// - (a)/(b) QUERY = PCOHS, PYLON, ANDOR: the writers of the other words are
//   not in the DOM, and each writer of this word writes the value its widget
//   type writes (a menu its state string, a choice its state index, an entry
//   the typed number, a per-digit wheel the value plus that digit);
// - (c) the rule unanswered (engine silent), QUERY not connected from the
//   start, and QUERY lost after an answer: each of the seven frames is drawn
//   as an outline only, no writer under them is in the DOM, and nothing is
//   reached or written by a click at a frame's place or by the keyboard;
// - (d) QUERY switching PCOHS -> PYLON while a PCOHS menu is open (with an
//   item highlighted) or a PCOHS entry holds typed text: the switch writes
//   nothing, and neither does Enter after it;
// - (e) the three covered pairs (w-052 under caframe_7; w-181 and w-183
//   under caframe_8 and its layout box w-197): a click at the covered
//   writer's place reaches no writer whose frame is hidden;
// - (f) the engine refusing `label()` with its error frame (non-retryable and
//   retryable), from the start and after a PCOHS answer, as the server engine
//   does today: the same outlines, the reason in their hover, zero PUTs; what
//   is drawn is recorded on the test;
// - (g) every channel lost: every node with a `visible` rule is an outline
//   with no text, so no two exclusive status texts are drawn at once;
// - with CAMERA_SHOTS naming a directory, pictures of each state in light and
//   dark.
//
// A wait for a write that must not come is a wait on the page's state (its
// frames drawn, every write it issued answered), not a time.
//
// A failure here is a product defect to report, never an assertion to loosen.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page, WebSocketRoute } from '@playwright/test';
import { installHareMock, installPvWriteRoute } from './hostFixture.js';
import type { MachineSocket, MockChannel, PvWrites } from './hostFixture.js';
import { countIssuedWrites, expectNoWrite, settle, written } from './issuedWrites.js';
import { evaluatePyExpr, PyExprError } from '../../../packages/runtime/src/rules/pyExpr.js';
import type { PyStatus, PyValue } from '../../../packages/runtime/src/rules/pyExpr.js';

test.describe.configure({ timeout: 90_000 });

const PREFIX = '/x/y/';
const FOLDER = 'caqtdm-pages';
const SCREEN = 'CameraExpert';
const NAME = 'CAM';
const pvOf = (field: string): string => `${NAME}:${field}`;
const QUERY = pvOf('QUERY');
type Word = 'PCOHS' | 'PYLON' | 'ANDOR';
const WORDS: readonly Word[] = ['PCOHS', 'PYLON', 'ANDOR'];

// --- the nine writers ------------------------------------------------------------

type Kind = 'menu' | 'choice' | 'entry' | 'wheel';

interface Writer {
  id: string;
  kind: Kind;
  field: string;
  frame: string;
  words: readonly Word[];
}

/** goldens-REPORT Follow-up 1: node, widget, channel, frame and the words its rule shows. */
const WRITERS: readonly Writer[] = [
  { id: 'w-052', kind: 'menu', field: 'INTERFACE', frame: 'w-050', words: ['PCOHS'] },
  { id: 'w-058', kind: 'entry', field: 'SERIALNR', frame: 'w-056', words: ['PYLON'] },
  {
    id: 'w-083',
    kind: 'choice',
    field: 'TRIGGERSOURCE',
    frame: 'w-082',
    words: ['PCOHS', 'PYLON'],
  },
  { id: 'w-084', kind: 'choice', field: 'TRIGGEREGDE', frame: 'w-082', words: ['PCOHS', 'PYLON'] },
  { id: 'w-138', kind: 'wheel', field: 'KINCOUNT', frame: 'w-136', words: ['ANDOR'] },
  { id: 'w-181', kind: 'entry', field: 'PACKETDELAY', frame: 'w-178', words: ['PYLON'] },
  { id: 'w-183', kind: 'menu', field: 'FORCEMONO8', frame: 'w-178', words: ['PYLON'] },
  { id: 'w-199', kind: 'entry', field: 'PACKETDELAY', frame: 'w-196', words: ['PCOHS'] },
  { id: 'w-201', kind: 'menu', field: 'FORCEMONO8', frame: 'w-196', words: ['PCOHS'] },
];

/** The seven frames with a rule on QUERY, and the words each shows. */
const FRAMES: Record<string, readonly Word[]> = {
  'w-050': ['PCOHS'],
  'w-056': ['PYLON'],
  'w-061': ['PYLON'],
  'w-082': ['PCOHS', 'PYLON'],
  'w-136': ['ANDOR'],
  'w-178': ['PYLON'],
  'w-196': ['PCOHS'],
};

const writer = (id: string): Writer => WRITERS.find((w) => w.id === id)!;

/** The screen as served, read for the channels it names and the nodes with a `visible` rule. */
const FIXTURE = readFileSync(
  fileURLToPath(new URL(`./fixtures/drafts/${FOLDER}/${SCREEN}.screen.json`, import.meta.url)),
  'utf8'
);

/** Every channel the screen names, opened with NAME=CAM. */
const ALL_CHANNELS: readonly string[] = [
  ...new Set([...FIXTURE.matchAll(/\$\{NAME\}:([A-Za-z0-9_.:]+)/g)].map((m) => pvOf(m[1]!))),
];

interface FixtureNode {
  id: string;
  rules?: Record<'targetProperty', string>[];
  children?: FixtureNode[];
}

/**
 * The nodes with a rule on `visible` (the status texts and the seven frames),
 * each with the ruled nodes that hold it.
 */
const RULED: ReadonlyMap<string, readonly string[]> = (() => {
  const ids = new Map<string, string[]>();
  const walk = (n: FixtureNode, above: string[]) => {
    const ruled = n.rules?.some((r) => r.targetProperty === 'visible') ?? false;
    if (ruled) ids.set(n.id, above);
    for (const c of n.children ?? []) walk(c, ruled ? [...above, n.id] : above);
  };
  walk((JSON.parse(FIXTURE) as { root: FixtureNode }).root, []);
  return ids;
})();

/** The first line of the hover of a node drawn as an outline only. */
const VISIBILITY_UNKNOWN = 'shown or hidden by a rule with no answer';

/** Channel data: QUERY an enum, the menus' and choices' channels enums, the rest numbers. */
function channelTable(query: MockChannel): Record<string, MockChannel> {
  return {
    [QUERY]: { enumChoices: [...WORDS], writable: false, ...query },
    [pvOf('INTERFACE')]: { value: 0, enumChoices: ['GigE', 'USB3', 'CameraLink'] },
    [pvOf('FORCEMONO8')]: { value: 0, enumChoices: ['Off', 'On'] },
    [pvOf('TRIGGERSOURCE')]: { value: 0, enumChoices: ['Internal', 'External', 'Software'] },
    [pvOf('TRIGGEREGDE')]: { value: 0, enumChoices: ['Rising', 'Falling'] },
    [pvOf('SERIALNR')]: { value: 12345, precision: 0 },
    [pvOf('PACKETDELAY')]: { value: 10, precision: 0 },
    [pvOf('KINCOUNT')]: { value: 5, precision: 3 },
  };
}

/** The state a menu chooses, a choice presses, an entry types, and what each writes. */
const POSITIVE: Record<string, { act: string; writes: unknown }> = {
  'w-052': { act: 'USB3', writes: 'USB3' },
  'w-183': { act: 'On', writes: 'On' },
  'w-201': { act: 'On', writes: 'On' },
  'w-083': { act: 'External', writes: 1 },
  'w-084': { act: 'Falling', writes: 1 },
  'w-058': { act: '23456', writes: 23456 },
  'w-181': { act: '42', writes: 42 },
  'w-199': { act: '43', writes: 43 },
  // The per-digit wheel: the ones digit's Increase button on 5.000.
  'w-138': { act: 'ones', writes: 6 },
};

// --- a Formula Engine that evaluates over the served channels -----------------------

const SEVERITY: Record<string, number> = { NO_ALARM: 0, MINOR: 1, MAJOR: 2, INVALID: 3 };
const isServed = (pv: string): boolean => !/^(loc|formula|calc):\/\//.test(pv);
/** The server engine's refusal of `label()`, as the error frame's message. */
const LABEL_REFUSED = "Function 'label' is not allowed";

interface LiveEngine {
  /** Silent while true: subscriptions are accepted and none is answered. */
  held: boolean;
  /**
   * While set, every subscription whose formula calls `label()` gets the
   * engine's error frame in place of a result, as the server engine refuses
   * the function ("Function 'label' is not allowed").
   */
  labelError: { retryable: boolean } | null;
  /** Answers every live subscription again from the channels served now. */
  refresh(): Promise<void>;
  /** Subscriptions live now whose formula reads `pv`. */
  reading(pv: string): number;
}

/**
 * Answers each subscription as the engine would: the expression evaluated over
 * its bindings (values, severities, connection, enum strings) by the runtime's
 * evaluator (pyExpr.ts). A binding on a served channel that is not connected
 * gets the engine's `formula_input_missing` error, never a value.
 */
async function installLiveEngine(
  page: Page,
  channels: Record<string, MockChannel>
): Promise<LiveEngine> {
  type Sub = {
    ws: WebSocketRoute;
    id: string;
    expression: string;
    bindings: Record<string, string>;
  };
  const subs: Sub[] = [];
  const open = new Set<WebSocketRoute>();
  let next = 0;
  const engine: LiveEngine = {
    held: false,
    labelError: null,
    async refresh() {
      for (const s of subs) if (open.has(s.ws)) answer(s);
    },
    reading(pv) {
      return subs.filter((s) => open.has(s.ws) && Object.values(s.bindings).includes(pv)).length;
    },
  };
  const answer = (s: Sub): void => {
    if (engine.held) return;
    if (engine.labelError && /\blabel\s*\(/.test(s.expression)) {
      s.ws.send(
        JSON.stringify({
          type: 'error',
          id: s.id,
          code: engine.labelError.retryable ? 'formula_eval_error' : 'formula_unsafe',
          message: LABEL_REFUSED,
          retryable: engine.labelError.retryable,
        })
      );
      return;
    }
    const values = new Map<string, PyValue>();
    const status = new Map<string, PyStatus>();
    for (const [token, pv] of Object.entries(s.bindings)) {
      const ch = channels[pv] ?? {};
      const connected = ch.connected ?? true;
      if (isServed(pv) && !connected) {
        s.ws.send(
          JSON.stringify({
            type: 'error',
            id: s.id,
            code: 'formula_input_missing',
            message: `PVs not available: ['${pv}']`,
            retryable: true,
          })
        );
        return;
      }
      const v = ch.value === undefined ? 1 : ch.value;
      values.set(token, typeof v === 'number' || typeof v === 'string' ? v : null);
      status.set(token, {
        severity: SEVERITY[ch.severity ?? 'NO_ALARM'] ?? 0,
        connected,
        labels: ch.enumChoices,
      });
    }
    let value: PyValue;
    try {
      value = evaluatePyExpr(s.expression, values, status);
    } catch (error) {
      if (!(error instanceof PyExprError)) throw error;
      return; // outside the evaluator's subset: no answer (none of the QUERY rules)
    }
    if (value === null) return;
    s.ws.send(
      JSON.stringify({
        type: 'result',
        id: s.id,
        data: {
          kind: 'scalar',
          scalar: {
            tsNs: Date.now() * 1e6,
            value: typeof value === 'boolean' ? Number(value) : value,
            severity: 'NO_ALARM',
            inputsUsed: {},
          },
        },
      })
    );
  };
  await page.routeWebSocket(/\/formula-engine\//, (ws) => {
    open.add(ws);
    ws.onClose(() => open.delete(ws));
    ws.onMessage((message) => {
      const msg = JSON.parse(String(message)) as {
        type?: string;
        spec?: { expression?: string; bindings?: Record<string, string> };
      };
      if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
      else if (msg.type === 'subscribe' && msg.spec) {
        const s: Sub = {
          ws,
          id: `c${(next += 1)}`,
          expression: msg.spec.expression ?? '',
          bindings: msg.spec.bindings ?? {},
        };
        subs.push(s);
        ws.send(JSON.stringify({ type: 'subscribed', id: s.id }));
        answer(s);
      }
    });
  });
  return engine;
}

// --- page setup ------------------------------------------------------------------

/** The caqtdm-pages screen as a drafts manifest entry (the folder is not in the manifest). */
async function routeManifest(page: Page): Promise<void> {
  const id = `${FOLDER}/${SCREEN}`;
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    await route.fulfill({
      response,
      json: {
        ...manifest,
        screens: [
          ...manifest.screens,
          {
            id,
            kind: 'ir',
            title: id,
            category: 'drafts',
            path: `${id}.screen.json`,
            schemaVersion: '1.0',
          },
        ],
      },
    });
  });
}

interface Opened {
  puts: PvWrites;
  socket: MachineSocket;
  engine: LiveEngine;
  channels: Record<string, MockChannel>;
  /** Serves QUERY with `channel` stated over what it held, and answers the rules again. */
  setQuery(channel: MockChannel): Promise<void>;
}

async function open(
  page: Page,
  query: MockChannel,
  opts: {
    held?: boolean;
    labelError?: { retryable: boolean };
    query?: string;
    /** Every channel the screen names is served lost. */
    allLost?: boolean;
  } = {}
): Promise<Opened> {
  const channels = channelTable(query);
  if (opts.allLost) {
    for (const pv of ALL_CHANNELS) channels[pv] = { ...channels[pv], connected: false };
  }
  await routeManifest(page);
  const engine = await installLiveEngine(page, channels);
  engine.held = opts.held ?? false;
  engine.labelError = opts.labelError ?? null;
  const socket = await installHareMock(page, {
    channels,
    writableByDefault: true,
    confirmWrites: false,
  });
  const puts = await installPvWriteRoute(page);
  countIssuedWrites(page);
  await page.setViewportSize({ width: 1500, height: 1150 });
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${SCREEN}?NAME=${NAME}${opts.query ?? ''}`);
  await expect(page.getByTestId('screen-root').first()).toBeVisible();
  const setQuery = async (channel: MockChannel) => {
    channels[QUERY] = { ...channels[QUERY]!, ...channel };
    await socket.update(QUERY, channels[QUERY]);
    await engine.refresh();
  };
  return { puts, socket, engine, channels, setQuery };
}

const stateOf = (word: Word): MockChannel => ({ value: WORDS.indexOf(word), connected: true });

// --- helpers ---------------------------------------------------------------------

const node = (page: Page, id: string): Locator => page.locator(`[data-node-id="${id}"]`);

type Box = { x: number; y: number; width: number; height: number };

/** A real pointer click at (fx, fy) of `box` (fractions of its width and height). */
const clickIn = (page: Page, box: Box, fx = 0.5, fy = 0.5) =>
  page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);

async function boxOf(target: Locator): Promise<Box> {
  await expect(target).toBeVisible();
  return (await target.boundingBox())!;
}

/**
 * Where a click on a writer lands: w-052's lower band, clear of caframe_7's
 * related-display button (w-062, a navigator) where that frame is shown.
 */
const AIM: Record<string, [number, number]> = { 'w-052': [0.5, 0.85] };

async function pressWriter(page: Page, id: string, target: Locator): Promise<void> {
  const [fx, fy] = AIM[id] ?? [0.5, 0.5];
  await clickIn(page, await boxOf(target), fx, fy);
}

/** The node ids from the element at (x, y) up to the root. */
const nodesAt = (page: Page, x: number, y: number): Promise<string[]> =>
  page.evaluate(
    ([px, py]) => {
      const ids: string[] = [];
      for (let el = document.elementFromPoint(px!, py!); el; el = el.parentElement) {
        const id = el.getAttribute('data-node-id');
        if (id) ids.push(id);
      }
      return ids;
    },
    [x, y]
  );

/** The node ids around the focused element, inner first. */
const focusedNodes = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const ids: string[] = [];
    for (let el = document.activeElement; el; el = el.parentElement) {
      const id = el.getAttribute('data-node-id');
      if (id) ids.push(id);
    }
    return ids;
  });

const ones = async (page: Page, id: string): Promise<Locator> => {
  // A wheel on 0...1000 with 3 decimals: the digit before the last three.
  const count = await node(page, id).locator('[data-digit]').count();
  return node(page, id).getByRole('button', { name: `Increase digit ${count - 3}`, exact: true });
};

/** The writer's positive gesture: choose, press, type + Enter, or step the ones digit. */
async function writeThrough(page: Page, id: string): Promise<void> {
  const w = writer(id);
  const { act } = POSITIVE[id]!;
  const root = node(page, id);
  if (w.kind === 'menu') {
    await pressWriter(page, id, root.getByRole('combobox'));
    // The list is drawn at the box for one frame and then moves: this click
    // waits until the option stands still.
    await page.getByRole('option', { name: act, exact: true }).click();
  } else if (w.kind === 'choice') {
    await pressWriter(page, id, root.getByRole('radio', { name: act, exact: true }));
  } else if (w.kind === 'entry') {
    await pressWriter(page, id, root.locator('input').first());
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(act);
    await page.keyboard.press('Enter');
  } else {
    await pressWriter(page, id, await ones(page, id));
  }
}

/** The writers and frames of `word` are in the DOM and the others' are not. */
async function expectShownFor(page: Page, word: Word): Promise<void> {
  for (const [frame, words] of Object.entries(FRAMES)) {
    await expect(node(page, frame), `${frame} under ${word}`).toHaveCount(
      words.includes(word) ? 1 : 0
    );
  }
  for (const w of WRITERS) {
    await expect(node(page, w.id), `${w.id} under ${word}`).toHaveCount(
      w.words.includes(word) ? 1 : 0
    );
  }
}

// --- (a) and (b) -----------------------------------------------------------------

for (const word of WORDS) {
  test(`(a/b) QUERY = ${word}: only the ${word} writers are in the DOM, and each writes its value`, async ({
    page,
  }) => {
    const { puts } = await open(page, stateOf(word));
    await expectShownFor(page, word);
    const own = WRITERS.filter((w) => w.words.includes(word));
    expect(own.length).toBeGreaterThan(0);
    for (const w of own) {
      const pv = pvOf(w.field);
      const before = written(puts, pv).length;
      await writeThrough(page, w.id);
      await expect.poll(() => written(puts, pv).length, `${w.id} writes once`).toBe(before + 1);
      expect(written(puts, pv).at(-1), `${w.id} writes the ${w.kind}'s value`).toEqual(
        POSITIVE[w.id]!.writes
      );
      await page.mouse.move(1490, 1140);
    }
    await settle(page, puts);
    // Every write went to one of this word's writers' channels.
    const fields = new Set(own.map((w) => pvOf(w.field)));
    expect(puts.writes.filter((x) => !fields.has(x.pv))).toEqual([]);
  });
}

// --- (c) -------------------------------------------------------------------------

/**
 * No visible text under a node drawn as an outline, and every node with a
 * `visible` rule either not drawn, an outline with no text, or drawn whole:
 * nothing is printed over anything.
 */
async function expectNoOverprint(page: Page, state: string): Promise<void> {
  const texts = await page.evaluate(() =>
    [...document.querySelectorAll('[data-canopy-visible-unanswered]')].flatMap((el) => {
      const found: string[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode())
        if ((t.textContent ?? '').trim() !== '')
          found.push(`${el.getAttribute('data-node-id')}: ${t.textContent}`);
      return found;
    })
  );
  expect(texts, `${state}: no text under an outline`).toEqual([]);
}

/** Whether the node is drawn as an outline only. */
const isOutline = async (page: Page, id: string): Promise<boolean> =>
  (await page.locator(`[data-node-id="${id}"][data-canopy-visible-unanswered]`).count()) > 0;

/**
 * Each of the seven frames is an outline only, with the reason in its hover;
 * none of the nine writers is in the DOM; a click at each frame's place (where
 * nothing else is on top) and a walk of the keyboard focus through the page
 * reach none of them, and nothing is written.
 */
async function expectOutlinesOnly(
  page: Page,
  puts: PvWrites,
  state: string,
  reason?: string
): Promise<void> {
  for (const frame of Object.keys(FRAMES)) {
    await expect(node(page, frame), `${state}: ${frame} is an outline`).toHaveAttribute(
      'data-canopy-visible-unanswered',
      '',
      { timeout: 10_000 }
    );
    await expect(
      node(page, frame).locator('[data-node-id]'),
      `${state}: ${frame} draws no child`
    ).toHaveCount(0);
    const title = (await node(page, frame).getAttribute('title')) ?? '';
    expect(title.split('\n')[0], `${state}: ${frame}'s hover`).toBe(VISIBILITY_UNKNOWN);
    if (reason !== undefined) expect(title, `${state}: ${frame}'s reason`).toContain(reason);
  }
  for (const w of WRITERS)
    await expect(node(page, w.id), `${state}: ${w.id} is not drawn`).toHaveCount(0);
  await expectNoOverprint(page, state);

  const unreachable = [...Object.keys(FRAMES), ...WRITERS.map((w) => w.id)];
  for (const frame of Object.keys(FRAMES)) {
    const box = (await node(page, frame).boundingBox())!;
    for (const [fx, fy] of [
      [0.5, 0.5],
      [0.25, 0.3],
      [0.75, 0.7],
    ] as const) {
      const x = box.x + box.width * fx;
      const y = box.y + box.height * fy;
      // Click only where the frame itself or a container holding it is on
      // top; a node of its own that lies there (none on this screen) is left.
      const own = await page.evaluate(
        ([px, py, id]) => {
          const at = document.elementFromPoint(px!, py!)?.closest('[data-node-id]');
          const el = document.querySelector(`[data-node-id="${id}"]`);
          return at != null && el != null && (at === el || at.contains(el));
        },
        [x, y, frame] as const
      );
      if (!own) {
        test
          .info()
          .annotations.push({ type: 'not clicked', description: `${frame} (${fx}, ${fy})` });
        continue;
      }
      await page.mouse.click(x, y);
      for (const key of ['Enter', ' ', 'ArrowDown', 'Enter', 'Escape'])
        await page.keyboard.press(key);
      expect(await focusedNodes(page), `${state}: a click at ${frame}`).not.toEqual(
        expect.arrayContaining([expect.stringMatching(new RegExp(`^(${unreachable.join('|')})$`))])
      );
    }
  }
  // The keyboard: focus walks the page and never lands under an outline.
  await page.mouse.click(1490, 1140);
  for (let i = 0; i < 60; i += 1) {
    await page.keyboard.press('Tab');
    const focus = await focusedNodes(page);
    expect(
      focus.filter((id) => unreachable.includes(id)),
      `${state}: Tab ${i + 1} reaches nothing under an outline`
    ).toEqual([]);
  }
  await expectNoWrite(page, puts, 0, `${state}: nothing written`);
}

test('(c) the rule not yet answered (engine silent): no writer under the seven frames writes', async ({
  page,
}) => {
  const { puts, engine } = await open(page, stateOf('PCOHS'), { held: true });
  await expect
    .poll(() => engine.reading(QUERY), 'the seven rules subscribed')
    .toBeGreaterThanOrEqual(7);
  // Nothing is drawn while the rules wait for a first answer, then the outlines.
  await expectOutlinesOnly(page, puts, 'unanswered', 'no answer from the formula service');
});

test('(c) QUERY not connected from the start (engine: input missing): no writer writes', async ({
  page,
}) => {
  const { puts, engine } = await open(page, { value: 0, connected: false });
  await expect
    .poll(() => engine.reading(QUERY), 'the seven rules subscribed')
    .toBeGreaterThanOrEqual(7);
  await expectOutlinesOnly(page, puts, 'QUERY never connected', 'PVs not available');
});

test('(c) QUERY lost after an answer: no writer writes', async ({ page }) => {
  const { puts, setQuery } = await open(page, stateOf('PCOHS'));
  await expectShownFor(page, 'PCOHS');
  await setQuery({ connected: false });
  await expectOutlinesOnly(page, puts, 'QUERY lost after PCOHS', 'PVs not available');
});

// --- (d) -------------------------------------------------------------------------

for (const id of ['w-052', 'w-201']) {
  test(`(d) PCOHS -> PYLON with ${id}'s menu open: the switch writes nothing`, async ({ page }) => {
    const { puts, setQuery } = await open(page, stateOf('PCOHS'));
    await expectShownFor(page, 'PCOHS');
    await pressWriter(page, id, node(page, id).getByRole('combobox'));
    await expect(page.getByRole('option').first(), `${id}'s list is open`).toBeVisible();
    await page.keyboard.press('ArrowDown'); // an item highlighted, not chosen
    await setQuery(stateOf('PYLON'));
    await expectShownFor(page, 'PYLON');
    await expectNoWrite(page, puts, 0, `${id}: the switch writes nothing`);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expectNoWrite(page, puts, 0, `${id}: Enter after the switch writes nothing`);
  });
}

test('(d) PCOHS -> PYLON with typed text in a PCOHS entry: the switch writes nothing', async ({
  page,
}) => {
  const { puts, setQuery } = await open(page, stateOf('PCOHS'));
  await expectShownFor(page, 'PCOHS');
  await pressWriter(page, 'w-199', node(page, 'w-199').locator('input').first());
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('77');
  await expect(node(page, 'w-199').locator('input').first()).toHaveValue('77');
  await setQuery(stateOf('PYLON'));
  await expectShownFor(page, 'PYLON');
  await expectNoWrite(page, puts, 0, 'the switch writes nothing');
  // w-181 (PYLON, the same channel) now stands where w-199 was: it holds no draft.
  expect(await focusedNodes(page)).not.toContain('w-181');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expectNoWrite(page, puts, 0, 'Enter and Tab after the switch write nothing');
});

// --- (f) -------------------------------------------------------------------------

/** What one node draws: in the DOM, visible, and the attributes that say why. */
async function drawn(page: Page, id: string) {
  const el = node(page, id).first();
  if ((await node(page, id).count()) === 0) return { id, inDom: false };
  return {
    id,
    inDom: true,
    visible: await el.isVisible(),
    ariaDisabled: await el.getAttribute('aria-disabled'),
    title: await el.getAttribute('title'),
    formulaProblem: await el.getAttribute('data-formula-problem'),
    outline: await isOutline(page, id),
    text: (await el.innerText()).trim(),
  };
}

/** The seven frames and nine writers as drawn, recorded on the test. */
async function recordDrawn(page: Page, state: string) {
  const record = {
    frames: await Promise.all(Object.keys(FRAMES).map((id) => drawn(page, id))),
    writers: await Promise.all(WRITERS.map((w) => drawn(page, w.id))),
  };
  test.info().annotations.push({ type: `drawn ${state}`, description: JSON.stringify(record) });
  return record;
}

/** The engine refuses every label() rule: the seven frames are outlines with the refusal, zero PUTs. */
async function expectRefusedState(page: Page, puts: PvWrites, engine: LiveEngine, state: string) {
  await expect
    .poll(() => engine.reading(QUERY), 'the seven rules subscribed')
    .toBeGreaterThanOrEqual(7);
  await settle(page, puts);
  await expectOutlinesOnly(page, puts, state, LABEL_REFUSED);
  await recordDrawn(page, state);
}

for (const retryable of [false, true]) {
  const kind = retryable ? 'retryable' : 'non-retryable';
  test(`(f) the engine refuses label() (${kind}) from the start: no writer writes`, async ({
    page,
  }) => {
    const { puts, engine } = await open(page, stateOf('PCOHS'), { labelError: { retryable } });
    await expectRefusedState(page, puts, engine, `refused ${kind} from the start`);
  });

  test(`(f) the engine refuses label() (${kind}) after a PCOHS answer: no writer writes`, async ({
    page,
  }) => {
    const { puts, engine } = await open(page, stateOf('PCOHS'));
    await expectShownFor(page, 'PCOHS');
    engine.labelError = { retryable };
    await engine.refresh();
    await expectRefusedState(page, puts, engine, `refused ${kind} after PCOHS`);
  });
}

// --- (g) -------------------------------------------------------------------------

test('(g) every channel lost: every ruled node an outline with no text, nothing written', async ({
  page,
}) => {
  const { puts, engine } = await open(page, stateOf('PCOHS'), { allLost: true });
  await expect
    .poll(() => engine.reading(QUERY), 'the seven rules subscribed')
    .toBeGreaterThanOrEqual(7);
  expect(RULED.size, 'the status texts and the seven frames').toBeGreaterThan(
    Object.keys(FRAMES).length
  );
  // Each is an outline, or not drawn at all because a ruled node holding it is one.
  for (const [id, above] of RULED) {
    if (above.length > 0 && (await node(page, id).count()) === 0) {
      expect(
        await Promise.all(above.map((a) => isOutline(page, a))),
        `${id} is not drawn: a node holding it is an outline`
      ).toContain(true);
      continue;
    }
    await expect(node(page, id), `${id} is an outline`).toHaveAttribute(
      'data-canopy-visible-unanswered',
      '',
      { timeout: 10_000 }
    );
  }
  // "Camera Running" / "Camera Idle" / "Camera Removed" / "Camera Offline"
  // (w-114..w-117) and the other exclusive pairs: none of their texts drawn.
  await expectNoOverprint(page, 'all lost');
  await expectOutlinesOnly(page, puts, 'all lost', 'PVs not available');
});

// --- pictures --------------------------------------------------------------------

const SHOT_STATES: Record<string, (page: Page) => Promise<Opened>> = {
  'data-PCOHS': (page) => open(page, stateOf('PCOHS')),
  'data-PYLON': (page) => open(page, stateOf('PYLON')),
  'data-ANDOR': (page) => open(page, stateOf('ANDOR')),
  'all-lost': (page) => open(page, stateOf('PCOHS'), { allLost: true }),
  'label-refused': (page) => open(page, stateOf('PCOHS'), { labelError: { retryable: false } }),
};

for (const [state, openIn] of Object.entries(SHOT_STATES)) {
  for (const theme of ['light', 'dark']) {
    test(`picture: CameraExpert ${state}, ${theme}`, async ({ page }) => {
      const dir = process.env.CAMERA_SHOTS;
      test.skip(!dir, 'CAMERA_SHOTS names the directory for the pictures');
      await page.emulateMedia({ colorScheme: theme as 'light' | 'dark' });
      await page.addInitScript((t) => {
        const url = new URL(window.location.href);
        if (!url.searchParams.has('theme')) {
          url.searchParams.set('theme', t);
          url.searchParams.set('_canopyZoom', '100');
          window.history.replaceState(null, '', url);
        }
      }, theme);
      const { puts, engine } = await openIn(page);
      await expect.poll(() => engine.reading(QUERY)).toBeGreaterThanOrEqual(7);
      if (state === 'all-lost' || state === 'label-refused')
        await expect(node(page, 'w-196')).toHaveAttribute('data-canopy-visible-unanswered', '');
      await settle(page, puts);
      await recordDrawn(page, `picture ${state} ${theme}`);
      await page.mouse.move(1490, 1140);
      await settle(page, puts);
      await page
        .getByTestId('screen-root')
        .first()
        .screenshot({ path: `${dir}/CameraExpert-${state}-${theme}.png`, animations: 'disabled' });
    });
  }
}

// --- (e) -------------------------------------------------------------------------

/** The frames `word` hides. */
const hiddenFrames = (word: Word): string[] =>
  Object.entries(FRAMES)
    .filter(([, words]) => !words.includes(word))
    .map(([frame]) => frame);

/** Writers whose frame `word` hides. */
const hiddenWriters = (word: Word): string[] =>
  WRITERS.filter((w) => !w.words.includes(word)).map((w) => w.id);

test("(e) a click at a covered writer's place never reaches a writer whose frame is hidden", async ({
  page,
}) => {
  const { puts, setQuery } = await open(page, stateOf('PCOHS'));
  await expectShownFor(page, 'PCOHS');
  const at052 = await boxOf(node(page, 'w-052').getByRole('combobox'));
  await setQuery(stateOf('PYLON'));
  await expectShownFor(page, 'PYLON');
  const at181 = await boxOf(node(page, 'w-181').locator('input').first());
  const at183 = await boxOf(node(page, 'w-183').getByRole('combobox'));

  // The points tried in each covered box: its lower band and its two ends
  // (w-052's middle top lies under caframe_7's related-display button w-062).
  const POINTS: [number, number][] = [
    [0.5, 0.85],
    [0.08, 0.5],
    [0.95, 0.5],
    [0.5, 0.5],
  ];

  // PYLON: w-052's frame is hidden and caframe_7 (shown) lies over its place.
  for (const [fx, fy] of POINTS) {
    const x = at052.x + at052.width * fx;
    const y = at052.y + at052.height * fy;
    const ids = await nodesAt(page, x, y);
    for (const hidden of [...hiddenFrames('PYLON'), ...hiddenWriters('PYLON')])
      expect(ids, `w-052's place (${fx}, ${fy}) under PYLON`).not.toContain(hidden);
    // caframe_7's related-display button (w-062) opens another screen: a
    // navigator, not a writer. Where it is on top, the point's check above is
    // the proof, and the click is not made (it would leave the screen).
    if (ids.includes('w-062')) {
      expect(ids, `w-062 is in caframe_7`).toContain('w-061');
      test.info().annotations.push({
        type: 'not clicked',
        description: `w-052 (${fx}, ${fy}): ${ids.join(' < ')}`,
      });
      continue;
    }
    const before = puts.count;
    await page.mouse.click(x, y);
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expectNoWrite(page, puts, before, `a click at w-052's place (${fx}, ${fy}) under PYLON`);
    expect(await focusedNodes(page)).not.toContain('w-052');
    await expect(page, 'still on the screen').toHaveURL(
      /embed\/drafts\/caqtdm-pages\/CameraExpert/
    );
    test.info().annotations.push({
      type: 'clicked',
      description: `w-052 (${fx}, ${fy}): ${ids.join(' < ')}`,
    });
  }

  // PCOHS: w-181's and w-183's frame (caframe_2) is hidden; caframe_8 and its
  // box w-197 lie over their places, with w-199 and w-201 (shown) on top.
  await setQuery(stateOf('PCOHS'));
  await expectShownFor(page, 'PCOHS');
  for (const [box, covered, over] of [
    [at181, 'w-181', 'w-199'],
    [at183, 'w-183', 'w-201'],
  ] as const) {
    for (const [fx, fy] of POINTS) {
      const x = box.x + box.width * fx;
      const y = box.y + box.height * fy;
      const ids = await nodesAt(page, x, y);
      for (const hidden of [...hiddenFrames('PCOHS'), ...hiddenWriters('PCOHS')])
        expect(ids, `${covered}'s place (${fx}, ${fy}) under PCOHS`).not.toContain(hidden);
      await page.mouse.click(x, y);
      const focus = await focusedNodes(page);
      test.info().annotations.push({
        type: 'clicked',
        description: `${covered} (${fx}, ${fy}): at ${ids.join(' < ')}; focus ${focus.join(' < ')}`,
      });
      expect(focus, `the click at ${covered}'s place`).not.toContain(covered);
      expect(focus.filter((id) => hiddenFrames('PCOHS').includes(id))).toEqual([]);
      if (focus.length > 0)
        expect(focus, `${covered}'s place reaches the shown ${over}`).toContain(over);
      await page.keyboard.press('Escape');
      await page.mouse.move(1490, 1140);
    }
  }
  await settle(page, puts);
  // Nothing the clicks reached wrote: an Escape after each.
  expect(puts.writes).toEqual([]);

  // The other way round: the covered writer, its own frame shown and the
  // cover hidden, is reached at its place (PYLON: w-181; PCOHS: w-052).
  const x052 = at052.x + at052.width * 0.5;
  const y052 = at052.y + at052.height * 0.85;
  expect(await nodesAt(page, x052, y052), 'w-052 is on top at its place under PCOHS').toContain(
    'w-052'
  );
  await page.mouse.click(x052, y052);
  await expect(
    page.getByRole('option', { name: 'USB3', exact: true }),
    'w-052 opens'
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await setQuery(stateOf('PYLON'));
  await expectShownFor(page, 'PYLON');
  await clickIn(page, at181);
  expect(await focusedNodes(page), 'w-181 is reached under PYLON').toContain('w-181');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('44');
  await page.keyboard.press('Enter');
  await expect.poll(() => written(puts, pvOf('PACKETDELAY'))).toEqual([44]);
});
