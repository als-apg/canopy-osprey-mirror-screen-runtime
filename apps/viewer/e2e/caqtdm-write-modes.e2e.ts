// What the writers of the converted caQtDM `writers-write-modes` screen write, one
// test per gesture and rule, against the built viewer over the
// Hare mock (every channel writable, `confirmWrites` false unless a test says
// otherwise) and the PV write route:
//
// - the octal and hex entries: typed text read in the
//   entry's base, Enter on untouched text, the shown text, the arrow nudge,
//   Escape and focus-out, a readback that replaces a draft;
// - the digit wheels: per-digit buttons, a selected
//   digit and the arrow keys, the typed entry, the selected-digit wheel and
//   its hold, the wheel, the apply mode under both mock settings, the hidden
//   apply button;
// - the three-state toggle, the stepping slider, the
//   release-only and no-message buttons and the byte controller cells, bit 31
//   signed;
// - fail-closed per writer: shown writable first, then under an
//   `enabled` and then a `visible` rule added to the node at load and held
//   unanswered by the manual Formula Engine, by keyboard and pointer: zero
//   PUTs. Under the `visible` rule the node is drawn as an outline only
//   (ND-106), so the gestures are a click at its place and keys after it.
//   The keyboard gestures of the apply wheel and the release-only
//   button write nothing in caQtDM by design: their control states that, and no
//   negative is drawn from them.
//
// A wait for a write that must not come is a wait on the page's state (its
// frames drawn, every write it issued answered), not a time. A hold that ticks
// lasts until its ticks are written, and its first tick is timed by the page's
// own clock; only a check that nothing is written while held waits a time.
//
// The readback never follows a write here (the mock does not echo one); a test
// that needs a new readback sends a `diff` frame. The hex entry here is
// writers-write-modes' own (w-003): no other converted screen has one.
//
// A failure here is a product defect to report, never an assertion to loosen.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute, sendUpdate } from './hostFixture';
import type { MachineSocket, MockChannel, PvWrites } from './hostFixture';
import { countIssuedWrites, expectNoWrite, settle, written } from './issuedWrites';
import { installManualEngine } from './formulaEngineMock';
import { cueOutline, expectVisibilityOutline } from './cue';
import { node, press } from './screenNodes';

test.describe.configure({ timeout: 60_000 });

const PREFIX = '/x/y/';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const FOLDER = 'caqtdm-pages';
const SCREEN = 'writers-write-modes';
const SCREEN_FILE = join(HERE, 'fixtures', 'drafts', FOLDER, `${SCREEN}.screen.json`);
const SCREEN_GLOB = `**/${FOLDER}/${SCREEN}.screen.json`;

/** The pv a rule added at load reads (the engine never answers it). */
const GATE = 'FX:GATE';
const UNANSWERED = /formula service/;

/** Channel data per test: stated limits and precision where a row reads them. */
const CHANNELS: Record<string, MockChannel> = {
  'FX:ENTRY:OCT': { value: 15, precision: 0 },
  'FX:ENTRY:HEX': { value: 255, precision: 0 },
  'FX:NUM:FIXED': { value: 1, precision: 2 },
  'FX:NUM:CHANNEL': { value: 1, precision: 2 },
  'FX:NUM:USER': { value: 1, precision: 2 },
  'FX:SPIN': { value: 1, precision: 2 },
  'FX:APPLY': { value: 1, precision: 2 },
  'FX:APPLY:HIDDEN': { value: 1, precision: 2 },
  'FX:TOGGLE:BIN': { value: 0 },
  'FX:TOGGLE:53': { value: 3 },
  // A slider channel with control limits (the steps clamp to them).
  'FX:SLIDER': { value: 10, precision: 1, controlLow: -40, controlHigh: 40 },
  'FX:MSG:REL': { value: 7 },
  'FX:MSG:NONE': { value: 7 },
  'FX:MSG:MACRO': { value: 7 },
  'FX:WORD': { value: 4 },
  'FX:WORD:OVER': { value: 0 },
  [GATE]: { value: 1, writable: false },
};

// --- the screen, with a rule added at load ----------------------------------

type Rule = { node: string; target: 'enabled' | 'visible' };
type IrNode = {
  id: string;
  rules?: object[];
  children?: IrNode[];
  props?: Record<string, unknown>;
};
type Screen = { root: IrNode };

function findNode(root: IrNode, id: string): IrNode {
  if (root.id === id) return root;
  for (const child of root.children ?? []) {
    try {
      return findNode(child, id);
    } catch {
      // not in this branch
    }
  }
  throw new Error(`no node ${id} in ${SCREEN}`);
}

/** The converted screen as served: unchanged, or with a rule / props added to one node. */
function screenJson(rule?: Rule, props?: { node: string; set: Record<string, unknown> }): Screen {
  const screen = JSON.parse(readFileSync(SCREEN_FILE, 'utf8')) as Screen;
  if (rule) {
    const node = findNode(screen.root, rule.node);
    node.rules = [
      ...(node.rules ?? []),
      {
        id: 'r-e2e',
        name: 'gate',
        targetProperty: rule.target,
        pvs: [{ name: GATE, trigger: true }],
        conditions: [{ expression: '{0} == 1', value: true }],
        default: false,
      },
    ];
  }
  if (props) {
    const node = findNode(screen.root, props.node);
    node.props = { ...(node.props ?? {}), ...props.set };
  }
  return screen;
}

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
}

interface OpenOptions {
  channels?: Record<string, MockChannel>;
  confirmWrites?: boolean;
  rule?: Rule;
  props?: { node: string; set: Record<string, unknown> };
}

/** Loads (or reloads) the screen, serving it with `rule` / `props` added. */
async function load(page: Page, rule?: Rule, props?: OpenOptions['props']): Promise<void> {
  await page.unroute(SCREEN_GLOB);
  const json = screenJson(rule, props);
  await page.route(SCREEN_GLOB, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json });
  });
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${SCREEN}`);
  await expect(page.getByTestId('screen-root')).toBeVisible();
}

async function open(page: Page, opts: OpenOptions = {}): Promise<Opened> {
  await routeManifest(page);
  await installManualEngine(page);
  const socket = await installHareMock(page, {
    channels: { ...CHANNELS, ...(opts.channels ?? {}) },
    writableByDefault: true,
    confirmWrites: opts.confirmWrites ?? false,
  });
  const puts = await installPvWriteRoute(page);
  countIssuedWrites(page);
  await page.setViewportSize({ width: 1000, height: 700 });
  await load(page, opts.rule, opts.props);
  return { puts, socket };
}

// --- helpers -------------------------------------------------------------------

const field = (page: Page, id: string): Locator => node(page, id).locator('input').first();
const button = (page: Page, id: string, name: string): Locator =>
  node(page, id).getByRole('button', { name, exact: true });
const digit = (page: Page, id: string, i: number): Locator =>
  node(page, id).locator(`[data-digit="${i}"]`);
const wheel = (page: Page, id: string): Locator => node(page, id).locator('.carbon-pv-digit-wheel');
const applyButton = (page: Page, id: string): Locator =>
  node(page, id).locator('.carbon-pv-digit-wheel-apply');
const slider = (page: Page): Locator => node(page, 'w-012').locator('.carbon-pv-slider__stepping');
const confirmButton = (page: Page): Locator => page.getByTestId('canopy-write-confirm');

/** A pointer click with a modifier held. */
async function pressWith(page: Page, target: Locator, modifier: 'Shift' | 'Control' | 'Alt') {
  await page.keyboard.down(modifier);
  await press(page, target);
  await page.keyboard.up(modifier);
}

interface HoldTimes {
  /** The last pointer press. */
  down: number;
  /** Each PV write issued since. */
  writes: number[];
}

/**
 * Records in the page, from its load on, when it saw the pointer go down and
 * when it issued each PV write since: both by the page's own clock (ms), so a
 * slow host moves neither against the other. Call it before `open`.
 */
async function recordHoldTimes(page: Page): Promise<() => Promise<HoldTimes>> {
  await page.addInitScript(() => {
    const times: HoldTimes = { down: NaN, writes: [] };
    Object.assign(window, { holdTimes: times });
    window.addEventListener(
      'mousedown',
      () => {
        times.down = performance.now();
        times.writes = [];
      },
      true
    );
    const send = window.fetch;
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/hare/v1/pvs/')) times.writes.push(performance.now());
      return send.call(window, input, init);
    };
  });
  return () => page.evaluate(() => (window as unknown as { holdTimes: HoldTimes }).holdTimes);
}

/** Moves the pointer off every writer. */
const leave = (page: Page) => page.mouse.move(900, 650);

/** The hare frame giving `pv` a new readback. */
const update = (
  socket: MachineSocket,
  pv: string,
  value: number | string,
  valueKind: 'scalar' | 'enum' | 'string' = 'scalar'
): Promise<void> => sendUpdate(socket, pv, value, { valueKind });

/** Types `text` into entry `id` (replacing what it shows) and presses Enter. */
async function enter(page: Page, id: string, text: string): Promise<void> {
  const input = field(page, id);
  await input.click();
  await input.fill(text);
  await input.press('Enter');
}

/** Each text in turn writes the value beside it, or nothing (null). */
async function expectEntries(
  page: Page,
  puts: PvWrites,
  id: string,
  cases: [string, unknown][]
): Promise<void> {
  for (const [text, value] of cases) {
    const before = puts.count;
    await enter(page, id, text);
    if (value === null) {
      await expectNoWrite(page, puts, before, `"${text}" writes nothing`);
    } else {
      await expect.poll(() => puts.count, `"${text}" writes once`).toBe(before + 1);
      expect(written(puts).at(-1), `"${text}"`).toBe(value);
    }
  }
}

/** Where the slider's handle is for `value` on its −50…50 range. */
async function sliderPoint(page: Page, value: number) {
  const box = (await slider(page).boundingBox())!;
  const f = (value + 50) / 100;
  return { x: box.x + f * box.width, y: box.y + box.height / 2, box };
}

/** A press (and release) on the trough, `side` of the handle at `value`. */
async function troughPress(
  page: Page,
  side: 1 | -1,
  opts: { button?: 'left' | 'right' | 'middle' } = {}
) {
  const box = (await slider(page).boundingBox())!;
  const x = side === 1 ? box.x + box.width - 4 : box.x + 4;
  await page.mouse.click(x, box.y + box.height / 2, opts);
}

/** Gives the slider keyboard focus by a click on its handle (no movement: no write). */
async function focusSlider(page: Page, value: number) {
  const p = await sliderPoint(page, value);
  await page.mouse.click(p.x, p.y);
}

// --- caTextEntry, octal and hex ------------------------------

test('octal entry writes typed text read in base 8 as a signed 32-bit word', async ({ page }) => {
  const { puts } = await open(page);
  await expect(field(page, 'w-002')).toHaveValue('O17');
  await expectEntries(page, puts, 'w-002', [
    ['O20', 16],
    ['17', 15],
    ['  17  ', 15],
    ['0', 0],
    ['17777777777', 2147483647],
    ['20000000000', -2147483648],
    ['37777777771', -7],
    // nothing is written:
    ['', null],
    ['O', null],
    [' O17', null],
    ['o17', null],
    ['-5', null],
    ['18', null],
    ['17a', null],
    ['40000000000', null],
  ]);
  expect(puts.writes.every((w) => w.pv === 'FX:ENTRY:OCT')).toBe(true);
});

test('octal entry checks the display limits with limitsFromPV', async ({ page }) => {
  const { puts } = await open(page, {
    channels: { 'FX:ENTRY:OCT': { value: 15, precision: 0, displayLow: 0, displayHigh: 100 } },
  });
  await expectEntries(page, puts, 'w-002', [
    ['144', 100],
    ['145', null],
    ['37777777771', null],
  ]);
});

test('octal entry on a string channel writes the typed text verbatim', async ({ page }) => {
  const { puts } = await open(page, {
    channels: { 'FX:ENTRY:OCT': { valueKind: 'string', value: 'abc' } },
  });
  await expect(field(page, 'w-002')).toHaveValue('abc');
  await expectEntries(page, puts, 'w-002', [
    ['O19 x', 'O19 x'],
    ['', ''],
  ]);
});

test('octal entry on an enum channel writes nothing', async ({ page }) => {
  const { puts } = await open(page, {
    channels: { 'FX:ENTRY:OCT': { value: 1, enumChoices: ['OFF', 'ON'] } },
  });
  await expectEntries(page, puts, 'w-002', [
    ['1', null],
    ['ON', null],
  ]);
});

test('octal entry, Enter on untouched text writes the shown value', async ({ page }) => {
  const { puts, socket } = await open(page);
  const input = field(page, 'w-002');
  await expect(input).toHaveValue('O17');
  await input.click();
  await input.press('Enter');
  await expect.poll(() => written(puts)).toEqual([15]);
  // The readback truncated toward zero, as the text shows it.
  await update(socket, 'FX:ENTRY:OCT', 15.9);
  await expect(input).toHaveValue('O17');
  await input.press('Enter');
  await expect.poll(() => written(puts)).toEqual([15, 15]);
  await update(socket, 'FX:ENTRY:OCT', -7);
  await expect(input).toHaveValue('O37777777771');
  await input.press('Enter');
  await expect.poll(() => written(puts)).toEqual([15, 15, -7]);
});

test('octal entry on a string channel writes the shown text; enum writes nothing', async ({
  page,
}) => {
  const { puts } = await open(page, {
    channels: {
      'FX:ENTRY:OCT': { valueKind: 'string', value: 'abc' },
      'FX:ENTRY:HEX': { value: 1, enumChoices: ['OFF', 'ON'] },
    },
  });
  await field(page, 'w-002').click();
  await field(page, 'w-002').press('Enter');
  await expect.poll(() => puts.writes).toEqual([{ pv: 'FX:ENTRY:OCT', body: expect.anything() }]);
  expect(written(puts)).toEqual(['abc']);
  await expect(field(page, 'w-003')).toHaveValue('ON');
  await field(page, 'w-003').click();
  await field(page, 'w-003').press('Enter');
  await expectNoWrite(page, puts, 1, 'an enum channel writes nothing');
});

test('hex entry writes typed text read in base 16 as a signed 32-bit word', async ({ page }) => {
  const { puts } = await open(page);
  await expect(field(page, 'w-003')).toHaveValue('0xff');
  await expectEntries(page, puts, 'w-003', [
    ['0x1F', 31],
    ['0X1f', 31],
    ['ff', 255],
    [' 10 ', 16],
    ['7fffffff', 2147483647],
    ['fffffff9', -7],
    // nothing is written:
    ['', null],
    ['0x', null],
    ['g1', null],
    ['-1', null],
    ['1g', null],
    ['100000000', null],
  ]);
  expect(puts.writes.every((w) => w.pv === 'FX:ENTRY:HEX')).toBe(true);
});

test('hex entry on a string channel writes the text; on an enum channel nothing', async ({
  page,
}) => {
  const { puts } = await open(page, {
    channels: {
      'FX:ENTRY:HEX': { valueKind: 'string', value: 'abc' },
      'FX:ENTRY:OCT': { value: 0, enumChoices: ['ADD', 'SUB'] },
    },
  });
  await expectEntries(page, puts, 'w-003', [['0xg', '0xg']]);
  // A hex-looking label is never read as a number.
  await expectEntries(page, puts, 'w-002', [
    ['ADD', null],
    ['1', null],
  ]);
});

test('hex entry, Enter on untouched text writes the shown value', async ({ page }) => {
  const { puts, socket } = await open(page);
  const input = field(page, 'w-003');
  await input.click();
  await input.press('Enter');
  await expect.poll(() => written(puts)).toEqual([255]);
  await update(socket, 'FX:ENTRY:HEX', -7.5);
  await expect(input).toHaveValue('0xfffffff9');
  await input.press('Enter');
  await expect.poll(() => written(puts)).toEqual([255, -7]);
});

test('the based entries show the readback in their base, and write nothing', async ({ page }) => {
  const { puts, socket } = await open(page);
  const oct = field(page, 'w-002');
  const hex = field(page, 'w-003');
  await expect(oct).toHaveValue('O17');
  await expect(hex).toHaveValue('0xff');
  await update(socket, 'FX:ENTRY:OCT', -7);
  await update(socket, 'FX:ENTRY:HEX', -7);
  await expect(oct).toHaveValue('O37777777771');
  await expect(hex).toHaveValue('0xfffffff9');
  await update(socket, 'FX:ENTRY:OCT', 8.9);
  await update(socket, 'FX:ENTRY:HEX', 26.2);
  await expect(oct).toHaveValue('O10');
  await expect(hex).toHaveValue('0x1a');
  await expectNoWrite(page, puts, 0, 'showing writes nothing');
  // typed fffffff9 writes −7
  await expectEntries(page, puts, 'w-003', [['fffffff9', -7]]);
});

test('an enum channel shows its label, a string channel its text', async ({ page }) => {
  const { puts } = await open(page, {
    channels: {
      'FX:ENTRY:OCT': { value: 1, enumChoices: ['OFF', 'ON'] },
      'FX:ENTRY:HEX': { valueKind: 'string', value: 'text' },
    },
  });
  await expect(field(page, 'w-002')).toHaveValue('ON');
  await expect(field(page, 'w-003')).toHaveValue('text');
  await expectNoWrite(page, puts, 0, 'showing writes nothing');
});

test('the arrow nudge writes nothing by itself; Enter writes the nudged word', async ({ page }) => {
  const { puts, socket } = await open(page);
  const hex = field(page, 'w-003');
  await hex.click();
  await hex.press('ArrowUp');
  await hex.press('ArrowUp');
  await hex.press('Shift+ArrowUp');
  await hex.press('ArrowDown');
  await expectNoWrite(page, puts, 0, 'the arrows write nothing');
  await hex.press('Enter');
  await expect.poll(() => written(puts)).toEqual([255 + 1 + 1 + 10 - 1]);

  // Clamped to 0 … 2^32 − 1, never wrapping.
  await update(socket, 'FX:ENTRY:OCT', 0);
  const oct = field(page, 'w-002');
  await expect(oct).toHaveValue('O0');
  await oct.click();
  await oct.press('ArrowDown');
  await oct.press('Shift+ArrowDown');
  await expectNoWrite(page, puts, 1, 'the arrows write nothing');
  await oct.press('Enter');
  await expect.poll(() => written(puts)).toEqual([266, 0]);
  await update(socket, 'FX:ENTRY:HEX', -1);
  await expect(hex).toHaveValue('0xffffffff');
  await hex.click();
  await hex.press('ArrowUp');
  await hex.press('Enter');
  await expect.poll(() => written(puts)).toEqual([266, 0, -1]);
});

test('on a string or enum channel the arrows change nothing', async ({ page }) => {
  const { puts } = await open(page, {
    channels: {
      'FX:ENTRY:OCT': { value: 1, enumChoices: ['OFF', 'ON'] },
      'FX:ENTRY:HEX': { valueKind: 'string', value: 'text' },
    },
  });
  for (const [id, text] of [
    ['w-002', 'ON'],
    ['w-003', 'text'],
  ] as const) {
    const input = field(page, id);
    await input.click();
    await input.press('ArrowUp');
    await input.press('ArrowDown');
    await expect(input).toHaveValue(text);
  }
  await expectNoWrite(page, puts, 0, 'the arrows write nothing');
});

test('Escape and focus-out restore the readback text and write nothing', async ({ page }) => {
  const { puts } = await open(page);
  const oct = field(page, 'w-002');
  await oct.click();
  await oct.fill('O20');
  await oct.press('Escape');
  await expect(oct).toHaveValue('O17');
  const hex = field(page, 'w-003');
  await hex.click();
  await hex.fill('1234');
  await page.mouse.click(900, 650); // focus leaves
  await expect(hex).toHaveValue('0xff');
  await expectNoWrite(page, puts, puts.count, 'nothing written by Escape or focus-out');
  expect(written(puts, 'FX:ENTRY:OCT')).toEqual([]);
  expect(written(puts, 'FX:ENTRY:HEX')).toEqual([]);
});

test('a readback that changes while a draft is typed replaces it', async ({ page }) => {
  const { puts, socket } = await open(page);
  const hex = field(page, 'w-003');
  await hex.click();
  await hex.fill('abc');
  await update(socket, 'FX:ENTRY:HEX', 16);
  await expect(hex).toHaveValue('0x10');
  await expectNoWrite(page, puts, 0, 'the readback writes nothing');
  await hex.press('Enter');
  await expect.poll(() => written(puts)).toEqual([16]);
});

// --- digit wheels -------------------------------------

test('a per-digit button writes the shown value ± that digit', async ({ page }) => {
  const { puts, socket } = await open(page);
  const id = 'w-004'; // 3 integer, 2 decimal digits
  await expect(digit(page, id, 2)).toHaveText('1');
  await press(page, button(page, id, 'Increase digit 3'));
  await expect.poll(() => written(puts, 'FX:NUM:FIXED')).toEqual([2]);
  await press(page, button(page, id, 'Decrease digit 5'));
  await expect.poll(() => written(puts, 'FX:NUM:FIXED')).toEqual([2, 1.99]);
  await press(page, button(page, id, 'Increase digit 1'));
  await expect.poll(() => written(puts, 'FX:NUM:FIXED')).toEqual([2, 1.99, 101.99]);

  // Nothing is written: a modifier click, a result outside the range or capacity.
  await pressWith(page, button(page, id, 'Increase digit 3'), 'Shift');
  await pressWith(page, button(page, id, 'Increase digit 3'), 'Control');
  await expectNoWrite(page, puts, 3, 'a click with a modifier writes nothing');
  await leave(page);
  await update(socket, 'FX:NUM:FIXED', 950);
  await expect(digit(page, id, 0)).toHaveText('9');
  await press(page, button(page, id, 'Increase digit 1'));
  await expectNoWrite(page, puts, 3, 'past the capacity writes nothing');
  await press(page, button(page, id, 'Decrease digit 1'));
  await expect.poll(() => written(puts, 'FX:NUM:FIXED')).toEqual([2, 1.99, 101.99, 850]);
});

test('a per-digit wheel on an enum or string channel writes nothing', async ({ page }) => {
  const { puts } = await open(page, {
    channels: {
      'FX:NUM:FIXED': { value: 1, enumChoices: ['OFF', 'ON'] },
      'FX:NUM:CHANNEL': { valueKind: 'string', value: '1' },
    },
  });
  await press(page, button(page, 'w-004', 'Increase digit 3'));
  await press(page, button(page, 'w-005', 'Increase digit 1'));
  await expectNoWrite(page, puts, 0, 'enum and string channels write nothing');
});

test('a selected digit steps by ArrowUp/ArrowDown key-up', async ({ page }) => {
  const { puts } = await open(page);
  const id = 'w-004';
  await press(page, digit(page, id, 2));
  await expect(digit(page, id, 2)).toHaveAttribute('data-selected', 'true');
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => written(puts)).toEqual([2]);
  await page.keyboard.press('ArrowLeft');
  await expect(digit(page, id, 1)).toHaveAttribute('data-selected', 'true');
  await page.keyboard.press('Shift+ArrowUp'); // modifiers ignored
  await expect.poll(() => written(puts)).toEqual([2, 12]);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => written(puts)).toEqual([2, 12, 11.9]);
  // A key-down alone writes nothing.
  await page.keyboard.down('ArrowDown');
  await expectNoWrite(page, puts, 3, 'key-down writes nothing');
  await page.keyboard.up('ArrowDown');
  await expect.poll(() => written(puts)).toEqual([2, 12, 11.9, 11.8]);
  // Leaving the widget clears the selection: the arrows then write nothing.
  await leave(page);
  await expect(node(page, id).locator('[data-selected="true"]')).toHaveCount(0);
  await page.keyboard.press('ArrowUp');
  await expectNoWrite(page, puts, 4, 'no digit selected writes nothing');
});

test('from no selection, ArrowRight selects the leftmost digit', async ({ page }) => {
  const { puts } = await open(page);
  const id = 'w-004';
  await wheel(page, id).focus();
  await page.keyboard.press('ArrowUp');
  await expectNoWrite(page, puts, 0, 'no digit selected writes nothing');
  await page.keyboard.press('ArrowRight');
  await expect(digit(page, id, 0)).toHaveAttribute('data-selected', 'true');
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => written(puts)).toEqual([101]);
});

test('a double-click opens the typed entry; Enter writes it at the decimals', async ({ page }) => {
  const { puts } = await open(page);
  const id = 'w-004';
  const typed = node(page, id).getByLabel('Type a value');
  await digit(page, id, 2).dblclick();
  await expect(typed).toBeVisible();
  await typed.fill('12.346');
  await typed.press('Enter');
  await expect.poll(() => written(puts)).toEqual([12.35]);

  // Nothing is written: not decimal number text, outside the range, equal, Escape.
  for (const text of ['0x10', '12abc', '', '1e9']) {
    await digit(page, id, 2).dblclick();
    await typed.fill(text);
    await typed.press('Enter');
  }
  await digit(page, id, 2).dblclick();
  await typed.fill('12.35'); // the shown (stepped) value
  await typed.press('Enter');
  await digit(page, id, 2).dblclick();
  await typed.fill('3');
  await typed.press('Escape');
  await expect(typed).toHaveCount(0);
  await expectNoWrite(page, puts, 1, 'none of these writes');
});

test('a selected-digit button writes the shown value ± the selected digit', async ({ page }) => {
  const { puts } = await open(page);
  const id = 'w-007'; // sized from the channel: 6 integer, 2 decimal digits
  await press(page, button(page, id, 'Increase'));
  await expectNoWrite(page, puts, 0, 'no digit selected writes nothing');
  await press(page, digit(page, id, 5));
  await press(page, button(page, id, 'Increase'));
  await expect.poll(() => written(puts, 'FX:SPIN')).toEqual([2]);
  await press(page, digit(page, id, 6));
  await press(page, button(page, id, 'Decrease'));
  await expect.poll(() => written(puts, 'FX:SPIN')).toEqual([2, 1.9]);
  // A release off the button writes nothing.
  const inc = (await button(page, id, 'Increase').boundingBox())!;
  await page.mouse.move(inc.x + inc.width / 2, inc.y + inc.height / 2);
  await page.mouse.down();
  await page.mouse.move(inc.x - 40, inc.y + inc.height / 2);
  await page.mouse.up();
  await expectNoWrite(page, puts, 2, 'a release off the button writes nothing');
});

test('holding a selected-digit button writes a step per tick', async ({ page }) => {
  const holdTimes = await recordHoldTimes(page);
  const { puts } = await open(page);
  const id = 'w-007';
  await press(page, digit(page, id, 5));
  const inc = (await button(page, id, 'Increase').boundingBox())!;
  await page.mouse.move(inc.x + inc.width / 2, inc.y + inc.height / 2);
  await page.mouse.down();
  await expect.poll(() => puts.count, 'ticks while held').toBeGreaterThanOrEqual(4);
  const { down, writes } = await holdTimes();
  // A timer keeps its delay to the millisecond, so 500 ms may read as 499.
  expect(writes[0]! - down, 'nothing before the first tick at 500 ms').toBeGreaterThanOrEqual(499);
  const ticks = puts.count;
  await page.mouse.up();
  await settle(page, puts);
  const values = written(puts, 'FX:SPIN') as number[];
  expect(values.length, 'the ticks and the release').toBeGreaterThan(ticks);
  expect(values).toEqual(values.map((_, i) => 2 + i));
});

test('while a write asks, a hold makes one step per press', async ({ page }) => {
  const { puts } = await open(page, { confirmWrites: true });
  const id = 'w-007';
  await press(page, digit(page, id, 5));
  const inc = (await button(page, id, 'Increase').boundingBox())!;
  await page.mouse.move(inc.x + inc.width / 2, inc.y + inc.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1200);
  await page.mouse.up();
  await expect(confirmButton(page)).toHaveCount(1);
  await confirmButton(page).click();
  await expect.poll(() => written(puts)).toEqual([2]);
  await settle(page, puts);
  await expect(confirmButton(page)).toHaveCount(0);
  expect(puts.count).toBe(1);
});

test('ArrowUp/ArrowDown key-up steps the selected digit of the selected-digit wheel', async ({
  page,
}) => {
  const { puts } = await open(page);
  const id = 'w-007';
  await press(page, digit(page, id, 5));
  await page.keyboard.down('ArrowDown');
  await expectNoWrite(page, puts, 0, 'key-down writes nothing');
  await page.keyboard.up('ArrowDown');
  await expect.poll(() => written(puts)).toEqual([0]);
  await page.keyboard.press('Control+ArrowUp');
  await expect.poll(() => written(puts)).toEqual([0, 1]);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => written(puts)).toEqual([0, 1, 11]);
});

test('a double-click on the selected-digit wheel writes nothing', async ({ page }) => {
  const { puts } = await open(page);
  const id = 'w-007';
  await digit(page, id, 5).dblclick();
  await expect(node(page, id).getByLabel('Type a value')).toHaveCount(0);
  await page.keyboard.type('5');
  await page.keyboard.press('Enter');
  await expectNoWrite(page, puts, 0, 'a double-click on the digits writes nothing');
  // A double-click on a step button is two step clicks.
  await button(page, id, 'Increase').dblclick();
  await expect.poll(() => written(puts)).toEqual([2, 3]);
});

test('the mouse wheel on a digit wheel writes nothing', async ({ page }) => {
  const { puts } = await open(page);
  for (const id of ['w-004', 'w-007', 'w-008']) {
    await press(page, digit(page, id, 2));
    await page.mouse.wheel(0, -120);
    await page.mouse.wheel(0, 120);
  }
  await expectNoWrite(page, puts, 0, 'the wheel writes nothing');
  await expect(node(page, 'w-008').locator('[data-draft="true"]')).toHaveCount(0);
});

test('in apply mode the step gestures change only the draft', async ({ page }) => {
  const { puts } = await open(page);
  const id = 'w-008'; // 6 integer, 2 decimal digits
  const apply = applyButton(page, id);
  await expect(apply).not.toHaveAttribute('data-modified', 'true');
  await press(page, button(page, id, 'Increase digit 6'));
  await expect(wheel(page, id)).toHaveAttribute('data-draft', 'true');
  await expect(apply).toHaveAttribute('data-modified', 'true');
  await expect(digit(page, id, 5)).toHaveText('2');
  // The arrow keys and Space change the draft too.
  await press(page, digit(page, id, 5));
  await page.keyboard.press('ArrowUp');
  await expect(digit(page, id, 5)).toHaveText('3');
  await button(page, id, 'Increase digit 6').focus();
  await page.keyboard.press(' ');
  await expect(digit(page, id, 5)).toHaveText('4');
  // The typed entry.
  await digit(page, id, 5).dblclick();
  await node(page, id).getByLabel('Type a value').fill('9');
  await node(page, id).getByLabel('Type a value').press('Enter');
  await expect(digit(page, id, 5)).toHaveText('9');
  // Leaving the widget keeps the draft.
  await leave(page);
  await expect(wheel(page, id)).toHaveAttribute('data-draft', 'true');
  await expect(digit(page, id, 5)).toHaveText('9');
  await expectNoWrite(page, puts, 0, 'apply mode steps write nothing');
});

test('APPLY writes the shown value once, with no dialog (confirmWrites false)', async ({
  page,
}) => {
  const { puts } = await open(page, { confirmWrites: false });
  const id = 'w-008';
  const apply = applyButton(page, id);
  // Nothing stepped: the readback.
  await press(page, apply);
  await expect.poll(() => written(puts, 'FX:APPLY')).toEqual([1]);
  await press(page, button(page, id, 'Increase digit 6'));
  await press(page, button(page, id, 'Increase digit 7'));
  await expectNoWrite(page, puts, 1, 'a step writes nothing');
  await expect(apply).toHaveAttribute('data-modified', 'true');
  // A click with a modifier writes nothing and keeps the mark.
  await pressWith(page, apply, 'Shift');
  await expectNoWrite(page, puts, 1, 'a modified click writes nothing');
  await press(page, apply);
  await expect.poll(() => written(puts, 'FX:APPLY')).toEqual([1, 2.1]);
  await expect(apply).not.toHaveAttribute('data-modified', 'true');
  await expect(confirmButton(page)).toHaveCount(0);
});

test('APPLY asks once under confirmWrites true; a step asks nothing', async ({ page }) => {
  const { puts } = await open(page, { confirmWrites: true });
  const id = 'w-008';
  await press(page, button(page, id, 'Increase digit 6'));
  await press(page, button(page, id, 'Increase digit 6'));
  await settle(page, puts);
  await expect(confirmButton(page)).toHaveCount(0);
  await press(page, applyButton(page, id));
  await expect(confirmButton(page)).toHaveCount(1);
  expect(puts.count, 'nothing sent while the dialog asks').toBe(0);
  await confirmButton(page).click();
  await expect.poll(() => written(puts)).toEqual([3]);
  await settle(page, puts);
  await expect(confirmButton(page)).toHaveCount(0);
});

test('Space on a focused digit step button writes; Enter writes nothing', async ({ page }) => {
  const { puts } = await open(page);
  const id = 'w-004';
  const inc = button(page, id, 'Increase digit 3');
  await inc.focus();
  await page.keyboard.press(' ');
  await expect.poll(() => written(puts)).toEqual([2]);
  await page.keyboard.press('Shift+ ');
  await expect.poll(() => written(puts)).toEqual([2, 3]);
  await page.keyboard.press('Enter');
  await expectNoWrite(page, puts, 2, 'Enter writes nothing');
  await button(page, id, 'Decrease digit 4').focus();
  await page.keyboard.press(' ');
  await expect.poll(() => written(puts)).toEqual([2, 3, 2.9]);
});

test('Tab arriving at the wheel restores the kept selection, writing nothing', async ({ page }) => {
  const { puts } = await open(page);
  const id = 'w-004';
  await press(page, digit(page, id, 2));
  await leave(page);
  await expect(node(page, id).locator('[data-selected="true"]')).toHaveCount(0);
  await field(page, 'w-003').focus();
  await page.keyboard.press('Tab');
  await expect(wheel(page, id)).toBeFocused();
  await expect(digit(page, id, 2)).toHaveAttribute('data-selected', 'true');
  await expectNoWrite(page, puts, 0, 'Tab writes nothing');
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => written(puts)).toEqual([2]);
});

test('the apply wheel with its button hidden draws no APPLY, is read-only and writes nothing', async ({
  page,
}) => {
  const { puts } = await open(page);
  const id = 'w-009';
  await expect(node(page, id)).toHaveAttribute('aria-disabled', 'true');
  // caQtDM hides the button (eapplynumeric.cpp:86-88): no APPLY is drawn.
  await expect(applyButton(page, id)).toHaveCount(0);
  await press(page, button(page, id, 'Increase digit 6'));
  await press(page, digit(page, id, 5));
  await page.keyboard.press('ArrowUp');
  await button(page, id, 'Increase digit 6').focus();
  await page.keyboard.press(' ');
  await expect(wheel(page, id)).not.toHaveAttribute('data-draft', 'true');
  await expectNoWrite(page, puts, 0, 'the hidden-apply wheel writes nothing');
});

test('Space or Enter on the focused APPLY button writes nothing', async ({ page }) => {
  const { puts } = await open(page);
  const id = 'w-008';
  await press(page, button(page, id, 'Increase digit 6'));
  const apply = applyButton(page, id);
  await apply.focus();
  await page.keyboard.press(' ');
  await page.keyboard.press('Enter');
  await expectNoWrite(page, puts, 0, 'Space and Enter on APPLY write nothing');
  await expect(apply).toHaveAttribute('data-modified', 'true');
  await press(page, apply);
  await expect.poll(() => written(puts)).toEqual([2]);
});

// --- caToggleButton ------------------------------------------------

const checkbox = (page: Page, id: string) => node(page, id).locator(`#pv-checkbox-${id}`);
const checkboxLabel = (page: Page, id: string) => node(page, id).locator('label').first();

test('a click on the unchecked toggle writes trueValue and goes partial', async ({ page }) => {
  const { puts } = await open(page);
  await expect(checkbox(page, 'w-011')).toHaveAttribute('data-check-state', 'unchecked');
  await press(page, checkboxLabel(page, 'w-011'));
  await expect.poll(() => written(puts, 'FX:TOGGLE:53')).toEqual([5]);
  await expect(checkbox(page, 'w-011')).toHaveAttribute('data-check-state', 'partial');
  // Space on the 1/0 toggle.
  await checkbox(page, 'w-010').focus();
  await page.keyboard.press(' ');
  await expect.poll(() => written(puts, 'FX:TOGGLE:BIN')).toEqual([1]);
});

test('a click on the partial toggle writes trueValue and goes checked', async ({ page }) => {
  const { puts } = await open(page, { channels: { 'FX:TOGGLE:53': { value: 4 } } });
  await expect(checkbox(page, 'w-011')).toHaveAttribute('data-check-state', 'partial');
  await press(page, checkboxLabel(page, 'w-011'));
  await expect.poll(() => written(puts)).toEqual([5]);
  await expect(checkbox(page, 'w-011')).toHaveAttribute('data-check-state', 'checked');
  // From the stepped state, not the readback: the next click writes falseValue.
  await checkbox(page, 'w-011').focus();
  await page.keyboard.press(' ');
  await expect.poll(() => written(puts)).toEqual([5, 3]);
});

test('a click on the checked toggle writes falseValue and goes unchecked', async ({ page }) => {
  const { puts } = await open(page, { channels: { 'FX:TOGGLE:53': { value: 5 } } });
  await expect(checkbox(page, 'w-011')).toHaveAttribute('data-check-state', 'checked');
  await press(page, checkboxLabel(page, 'w-011'));
  await expect.poll(() => written(puts)).toEqual([3]);
  await expect(checkbox(page, 'w-011')).toHaveAttribute('data-check-state', 'unchecked');
});

// --- caSlider --------------------------------------------------------

test('the arrow keys step the focused slider by the increment, at key-up', async ({ page }) => {
  const { puts, socket } = await open(page);
  await focusSlider(page, 10);
  await expectNoWrite(page, puts, 0, 'a click on the handle writes nothing');
  // Each written value comes back as the readback, as a channel would echo it.
  const step = async (key: string, value: number) => {
    await page.keyboard.press(key);
    await expect.poll(() => written(puts).at(-1), key).toBe(value);
    await update(socket, 'FX:SLIDER', value);
    await expect(slider(page)).toHaveAttribute('aria-valuenow', String(value));
  };
  await step('ArrowRight', 10.5);
  await step('ArrowLeft', 10);
  await step('ArrowLeft', 9.5);
  await step('Control+ArrowRight', 14.5);
  await step('Shift+ArrowRight', 15);
  expect(written(puts)).toEqual([10.5, 10, 9.5, 14.5, 15]);
  // Nothing: the perpendicular arrows, Home/End/PageUp/PageDown.
  for (const key of ['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']) {
    await page.keyboard.press(key);
  }
  await expectNoWrite(page, puts, 5, 'other keys write nothing');
  // The pointer leaving takes the focus: the arrows then write nothing.
  await leave(page);
  await page.keyboard.press('ArrowRight');
  await expectNoWrite(page, puts, 5, 'no keyboard focus writes nothing');
});

test('the slider shows the readback bounded to its range; a key step from it', async ({ page }) => {
  const { puts } = await open(page, {
    channels: { 'FX:SLIDER': { value: 70, controlLow: -100, controlHigh: 100 } },
  });
  await focusSlider(page, 50);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => written(puts)).toEqual([49.5]);
});

// A key press while the slider's last put is unanswered is one put of one
// step as well: with the answer to 10.5 held back and no readback yet,
// ArrowLeft puts 10. Measured against the old readback (10) it was dropped,
// leaving the channel at 10.5 under a slider that shows 10.
test('a key step while the last put is unanswered is put too', async ({ page }) => {
  const { puts } = await open(page);
  const asked: unknown[] = [];
  let release: () => void = () => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.route(/\/hare\/v1\/pvs\/[^?#]+/, async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    asked.push((route.request().postDataJSON() as { value: unknown }).value);
    await held;
    return route.fallback();
  });
  await focusSlider(page, 10);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => asked).toEqual([10.5]);
  await expect(slider(page)).toHaveAttribute('aria-valuenow', '10.5');
  await page.keyboard.press('ArrowLeft');
  await expect(slider(page)).toHaveAttribute('aria-valuenow', '10');
  // The gate sends a channel's next put once its last is answered.
  release();
  await expect.poll(() => asked).toEqual([10.5, 10]);
  await expect.poll(() => written(puts)).toEqual([10.5, 10]);
  await expect(slider(page)).toHaveAttribute('aria-valuenow', '10');
});

test('a trough press steps the base by the increment toward the pointer', async ({ page }) => {
  const { puts, socket } = await open(page);
  await troughPress(page, 1);
  await expect.poll(() => written(puts)).toEqual([10.5]);
  await troughPress(page, -1);
  await expect.poll(() => written(puts)).toEqual([10.5, 10]);
  await troughPress(page, -1);
  await expect.poll(() => written(puts)).toEqual([10.5, 10, 9.5]);
  // Clamped to the control high.
  await update(socket, 'FX:SLIDER', 39.8);
  await expect(slider(page)).toHaveAttribute('aria-valuenow', '39.8');
  await troughPress(page, 1);
  await expect.poll(() => written(puts)).toEqual([10.5, 10, 9.5, 40]);
  // Nothing: a secondary or middle button.
  await troughPress(page, -1, { button: 'right' });
  await troughPress(page, -1, { button: 'middle' });
  await expectNoWrite(page, puts, 4, 'other buttons write nothing');
});

test('with no control limits a trough press writes nothing', async ({ page }) => {
  const { puts } = await open(page, { channels: { 'FX:SLIDER': { value: 10 } } });
  await troughPress(page, 1);
  await troughPress(page, -1);
  await page.mouse.move(...(await sliderPoint(page, 10).then((p) => [p.x, p.y] as const)));
  await page.mouse.wheel(0, -100);
  await expectNoWrite(page, puts, 0, 'no control limits writes nothing');
});

test('equal control limits (0/0) write nothing; an enum channel writes nothing', async ({
  page,
}) => {
  const { puts } = await open(page, {
    channels: { 'FX:SLIDER': { value: 10, controlLow: 0, controlHigh: 0 } },
  });
  await troughPress(page, 1);
  await expectNoWrite(page, puts, 0, 'DRVH = DRVL writes nothing');
});

test('holding a trough press repeats the step every 200 ms', async ({ page }) => {
  const { puts } = await open(page);
  const box = (await slider(page).boundingBox())!;
  await page.mouse.move(box.x + box.width - 4, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(() => puts.count, 'the press and ticks while held').toBeGreaterThanOrEqual(4);
  await page.mouse.up();
  await settle(page, puts);
  const values = written(puts) as number[];
  expect(values).toEqual(values.map((_, i) => 10.5 + 0.5 * i));
  const after = puts.count;
  await expectNoWrite(page, puts, after, 'release ends the repeat');
});

test('the mouse wheel steps the base by the increment, one write per event', async ({ page }) => {
  const { puts } = await open(page);
  const p = await sliderPoint(page, 10);
  await page.mouse.move(p.box.x + 10, p.y);
  await page.mouse.wheel(0, -100);
  await expect.poll(() => written(puts)).toEqual([10.5]);
  await page.mouse.wheel(0, -100);
  await expect.poll(() => written(puts)).toEqual([10.5, 11]);
  await page.mouse.wheel(0, 100);
  await expect.poll(() => written(puts)).toEqual([10.5, 11, 10.5]);
  await page.mouse.wheel(30, 0); // no vertical delta
  await expectNoWrite(page, puts, 3, 'a zero delta writes nothing');
});

test('dragging the handle writes the value under the pointer once, at release', async ({
  page,
}) => {
  const { puts } = await open(page);
  const from = await sliderPoint(page, 10);
  // A whole-pixel target (the pointer's position is a whole pixel), off the 0.5 grid.
  const box = from.box;
  let x = Math.round(box.x + 0.803 * box.width);
  const valueAt = (px: number) => -50 + ((px - box.x) / box.width) * 100;
  if (Number.isInteger(valueAt(x) * 2)) x += 1;
  const to = { x, y: from.y };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await expectNoWrite(page, puts, 0, 'nothing is written during the drag');
  await page.mouse.up();
  await expect.poll(() => puts.count).toBe(1);
  const value = written(puts)[0] as number;
  // The value under the pointer, not snapped to the 0.5 increment.
  expect(value).toBeCloseTo(valueAt(x), 2);
  expect(Number.isInteger(value * 2)).toBe(false);
});

// --- caMessageButton -------------------------------------

test('a press on a release-only message button writes nothing', async ({ page }) => {
  const { puts } = await open(page);
  const b = button(page, 'w-013', 'release only');
  const box = (await b.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expectNoWrite(page, puts, 0, 'the press writes nothing');
  await page.mouse.up();
  await expect.poll(() => written(puts)).toEqual([0]);
});

test('the release ending that press writes the release message, wherever the pointer is', async ({
  page,
}) => {
  const { puts } = await open(page);
  const b = button(page, 'w-013', 'release only');
  await press(page, b);
  await expect.poll(() => puts.writes).toEqual([{ pv: 'FX:MSG:REL', body: expect.anything() }]);
  expect(written(puts)).toEqual([0]);
  const box = (await b.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(900, 650, { steps: 3 });
  await page.mouse.up();
  await expect.poll(() => written(puts)).toEqual([0, 0]);
  // The macro-empty press message: release-only, its release message 1.
  await press(page, button(page, 'w-016', 'macro empty'));
  await expect.poll(() => puts.writes.at(-1)?.pv).toBe('FX:MSG:MACRO');
  expect(written(puts)).toEqual([0, 0, 1]);
  // A release with no press armed on this button writes nothing.
  const other = (await button(page, 'w-014', 'no message').boundingBox())!;
  await page.mouse.move(other.x + 5, other.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
  await page.mouse.up();
  await expectNoWrite(page, puts, 3, 'no press armed here writes nothing');
});

test('a message button with no messages writes nothing', async ({ page }) => {
  const { puts } = await open(page);
  const b = button(page, 'w-014', 'no message');
  // It is inert (aria-disabled, framed read-only, ND-105): the pointer
  // gestures go to its box, as on any disabled button.
  await expect(b).toHaveAttribute('aria-disabled', 'true');
  await press(page, b);
  const box = (await b.boundingBox())!;
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expectNoWrite(page, puts, 0, 'press and release write nothing');
});

test('Space, Enter on a release-only or no-message button write nothing', async ({ page }) => {
  const { puts } = await open(page);
  for (const [id, name] of [
    ['w-013', 'release only'],
    ['w-014', 'no message'],
    ['w-016', 'macro empty'],
  ] as const) {
    await button(page, id, name).focus();
    await page.keyboard.press(' ');
    await page.keyboard.press('Enter');
  }
  await expectNoWrite(page, puts, 0, 'the keyboard writes nothing');
});

test('a message text is read by the channel kind', async ({ page }) => {
  const { puts } = await open(page, {
    channels: {
      'FX:MSG:REL': { valueKind: 'string', value: 'x' },
      'FX:MSG:MACRO': { value: 0, enumChoices: ['ZERO', 'ONE'] },
    },
  });
  // A string channel: the text verbatim, as a string.
  await press(page, button(page, 'w-013', 'release only'));
  await expect.poll(() => written(puts, 'FX:MSG:REL')).toEqual(['0']);
  // An enum channel: integer text naming a state, as that number.
  await press(page, button(page, 'w-016', 'macro empty'));
  await expect.poll(() => written(puts, 'FX:MSG:MACRO')).toEqual([1]);
});

test('number-like or blank message text writes nothing on a scalar channel', async ({ page }) => {
  const { puts } = await open(page, {
    props: { node: 'w-013', set: { releaseValue: '0b101' } },
  });
  await press(page, button(page, 'w-013', 'release only'));
  await expectNoWrite(page, puts, 0, 'number-like text writes nothing');
  await load(page, undefined, { node: 'w-013', set: { releaseValue: '  ' } });
  await press(page, button(page, 'w-013', 'release only'));
  await expectNoWrite(page, puts, 0, 'blank text writes nothing');
  await load(page, undefined, { node: 'w-013', set: { releaseValue: ' 2.5 ' } });
  await press(page, button(page, 'w-013', 'release only'));
  await expect.poll(() => written(puts)).toEqual([2.5]);
});

test('a double-click on a release-only button writes the release message twice', async ({
  page,
}) => {
  const { puts } = await open(page);
  await button(page, 'w-013', 'release only').dblclick();
  await expect.poll(() => written(puts)).toEqual([0, 0]);
  await settle(page, puts);
  expect(puts.count).toBe(2);
});

// --- caByteController -------------------------------------------------

const cell = (page: Page, id: string) => node(page, id).getByRole('button').first();

test('a byte-controller cell flips its bit in the last readback word', async ({ page }) => {
  const { puts, socket } = await open(page);
  await press(page, cell(page, 'w-018')); // bit 0
  await expect.poll(() => written(puts)).toEqual([5]);
  await press(page, cell(page, 'w-020')); // bit 2 (readback 4: clears it)
  await expect.poll(() => written(puts)).toEqual([5, 0]);
  await update(socket, 'FX:WORD', -8);
  await press(page, cell(page, 'w-018'));
  await expect.poll(() => written(puts)).toEqual([5, 0, -7]);
  expect(puts.writes.every((w) => w.pv === 'FX:WORD')).toBe(true);
});

test('a byte-controller cell on an enum channel writes only the number of a state', async ({
  page,
}) => {
  const { puts } = await open(page, {
    channels: { 'FX:WORD': { value: 0, enumChoices: ['A', 'B'] } },
  });
  await press(page, cell(page, 'w-020')); // bit 2: 4 is no state
  await expectNoWrite(page, puts, 0, 'a number that is no state is not written');
  await press(page, cell(page, 'w-018')); // bit 0: state 1
  await expect.poll(() => written(puts, 'FX:WORD')).toEqual([1]);
});

test('a byte-controller cell on a string channel writes nothing', async ({ page }) => {
  const { puts } = await open(page, {
    channels: { 'FX:WORD:OVER': { valueKind: 'string', value: '0' } },
  });
  await press(page, cell(page, 'w-051'));
  await expectNoWrite(page, puts, 0, 'a string channel writes nothing');
});

test('the bit-31 cell sets bit 31 as a negative 32-bit word', async ({ page }) => {
  const { puts, socket } = await open(page, { channels: { 'FX:WORD': { value: 5 } } });
  await press(page, cell(page, 'w-049'));
  await expect.poll(() => written(puts)).toEqual([-2147483643]);
  await update(socket, 'FX:WORD:OVER', 0);
  await press(page, cell(page, 'w-054'));
  await expect.poll(() => written(puts)).toEqual([-2147483643, -2147483648]);
});

test('the bit-31 cell clears bit 31 of a negative word', async ({ page }) => {
  const { puts } = await open(page, {
    channels: { 'FX:WORD': { value: -2147483643 }, 'FX:WORD:OVER': { value: -2147483648 } },
  });
  await press(page, cell(page, 'w-049'));
  await expect.poll(() => written(puts, 'FX:WORD')).toEqual([5]);
  await press(page, cell(page, 'w-054'));
  await expect.poll(() => written(puts, 'FX:WORD:OVER')).toEqual([0]);
});

test('Enter and Space on a byte-controller cell write one click value', async ({ page }) => {
  const { puts } = await open(page);
  await cell(page, 'w-018').focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => written(puts)).toEqual([5]);
  await cell(page, 'w-049').focus();
  await page.keyboard.press(' ');
  await expect.poll(() => written(puts)).toEqual([5, -2147483644]);
});

// --- every writer fails closed ----------------------------------------------

interface Writer {
  name: string;
  node: string;
  /** A pointer gesture that writes when the writer is operable. */
  pointer: (page: Page) => Promise<void>;
  /** A keyboard gesture (null where the writer has no keyboard write). */
  keyboard: (page: Page) => Promise<void>;
  /** Whether the keyboard gesture writes when operable. */
  keyboardWrites: boolean;
}

const WRITERS: Writer[] = [
  {
    name: 'octal entry',
    node: 'w-002',
    pointer: async (page) => {
      await press(page, field(page, 'w-002'));
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('O20');
      await page.keyboard.press('Enter');
    },
    keyboard: async (page) => {
      await field(page, 'w-002').focus();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('O21');
      await page.keyboard.press('Enter');
    },
    keyboardWrites: true,
  },
  {
    name: 'hex entry',
    node: 'w-003',
    pointer: async (page) => {
      await press(page, field(page, 'w-003'));
      await page.keyboard.press('Enter');
    },
    keyboard: async (page) => {
      await field(page, 'w-003').focus();
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Enter');
    },
    keyboardWrites: true,
  },
  {
    name: 'per-digit wheel',
    node: 'w-004',
    pointer: (page) => press(page, button(page, 'w-004', 'Increase digit 3')),
    keyboard: async (page) => {
      await button(page, 'w-004', 'Increase digit 3').focus();
      await page.keyboard.press(' ');
      await wheel(page, 'w-004').focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowDown');
    },
    keyboardWrites: true,
  },
  {
    name: 'selected-digit wheel',
    node: 'w-007',
    pointer: async (page) => {
      await press(page, digit(page, 'w-007', 5));
      await press(page, button(page, 'w-007', 'Increase'));
    },
    keyboard: async (page) => {
      await wheel(page, 'w-007').focus();
      for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowUp');
    },
    keyboardWrites: true,
  },
  {
    name: 'apply wheel',
    node: 'w-008',
    pointer: async (page) => {
      await press(page, button(page, 'w-008', 'Increase digit 6'));
      await press(page, applyButton(page, 'w-008'));
    },
    keyboard: async (page) => {
      await button(page, 'w-008', 'Increase digit 6').focus();
      await page.keyboard.press(' ');
      await applyButton(page, 'w-008').focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press(' ');
    },
    keyboardWrites: false,
  },
  {
    name: 'toggle',
    node: 'w-010',
    pointer: (page) => press(page, checkboxLabel(page, 'w-010')),
    keyboard: async (page) => {
      await checkbox(page, 'w-010').focus();
      await page.keyboard.press(' ');
    },
    keyboardWrites: true,
  },
  {
    name: 'slider',
    node: 'w-012',
    pointer: async (page) => {
      await troughPress(page, 1);
      const p = await sliderPoint(page, 10);
      await page.mouse.move(p.box.x + 10, p.y);
      await page.mouse.wheel(0, -100);
    },
    keyboard: async (page) => {
      await focusSlider(page, 10);
      await page.keyboard.press('ArrowRight');
    },
    keyboardWrites: true,
  },
  {
    name: 'release-only message button',
    node: 'w-013',
    pointer: (page) => press(page, button(page, 'w-013', 'release only')),
    keyboard: async (page) => {
      await button(page, 'w-013', 'release only').focus();
      await page.keyboard.press(' ');
      await page.keyboard.press('Enter');
    },
    keyboardWrites: false,
  },
  {
    name: 'byte-controller cell',
    node: 'w-018',
    pointer: (page) => press(page, cell(page, 'w-018')),
    keyboard: async (page) => {
      await cell(page, 'w-018').focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press(' ');
    },
    keyboardWrites: true,
  },
];

for (const writer of WRITERS) {
  test(`the ${writer.name} fails closed under an unanswered enabled or visible rule`, async ({
    page,
  }) => {
    const { puts } = await open(page);
    const wrap = node(page, writer.node);

    // Shown writable first: each gesture writes.
    await expect(wrap).not.toHaveAttribute('aria-disabled', 'true');
    await writer.pointer(page);
    await expect.poll(() => puts.count, 'the pointer gesture writes').toBeGreaterThan(0);
    await leave(page);
    await settle(page, puts);
    const byPointer = puts.count;
    await writer.keyboard(page);
    if (writer.keyboardWrites) {
      await expect.poll(() => puts.count, 'the keyboard gesture writes').toBeGreaterThan(byPointer);
    } else {
      // Not a negative: in caQtDM this gesture cannot write.
      await expectNoWrite(page, puts, byPointer, 'this keyboard gesture never writes, by design');
    }
    await leave(page);
    await settle(page, puts);

    for (const target of ['enabled', 'visible'] as const) {
      await load(page, { node: writer.node, target });
      const before = puts.count;
      if (target === 'visible') {
        // Drawn as an outline only (ND-106): no control in it to reach, and a
        // click at its place with the keys after it writes nothing.
        await expectVisibilityOutline(page, wrap, UNANSWERED);
        await expectNoWrite(page, puts, before, 'visible rule: nothing writes');
        await leave(page);
        continue;
      }
      await expect(wrap).toBeVisible();
      await expect(wrap).toHaveAttribute('aria-disabled', 'true');
      await expect(wrap).toHaveAttribute('title', UNANSWERED);
      expect(await cueOutline(wrap)).toContain('dashed');
      // Only a keyboard gesture the control saw write is a negative.
      if (writer.keyboardWrites) {
        await writer.keyboard(page);
        await expectNoWrite(page, puts, before, `${target} rule: the keyboard writes nothing`);
      }
      await writer.pointer(page);
      await expectNoWrite(page, puts, before, `${target} rule: the pointer writes nothing`);
      await leave(page);
    }
  });
}
