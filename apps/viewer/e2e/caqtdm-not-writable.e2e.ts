// A channel served `writable: false` on the converted caQtDM writers, in the
// built viewer over the Hare mock and the PV write route. Each case first
// writes by the same gestures on the same node with its channel served
// `writable: true` (the named positive control), then serves that channel
// `writable: false` and reloads (the mock states `writable` only in the
// subscribe's first frame), and the same gestures write nothing:
//
// - the octal and hex entries, the digit wheels (per-digit,
//   selected-digit, apply), the toggle, the slider, the release-only message
//   button and the byte-controller cell of `writers-write-modes`: the positive control
//   asserts the last PUT on the writer's channel; served not writable the
//   writer shows the one cue (aria-disabled, the reason as hover,
//   `data-canopy-not-writable` with the not-allowed cursor), offers no input,
//   and keyboard and pointer make zero PUTs and open no dialog;
// - the page senders of `pages-write-denied`: writable, the drop-down,
//   the button and the radio group write and switch; not writable, each still
//   switches, writes nothing and keeps no cue;
// - an action-dispatch `write_pv`, and a `restore_values`, write to a
//   writable channel and make zero PUTs on one served not writable (the
//   gate's backstop refuses with a toast); a staged entry on a channel served
//   not writable offers no input, so `apply_staged` has nothing to send;
// - a granted write password covers exactly the next write; the
//   write after asks again;
// - the writers no case above drives (the
//   caApplyNumeric spin boxes of camera.ui and softImage.ui, which caQtDM's
//   default limits make writable; the five/three toggle; the page senders'
//   button and radio group): each writes by its gesture, then makes zero writes
//   served `writable: false` with the not-writable cue, under an unanswered
//   `enabled` rule and under an unanswered `visible` rule (an outline only,
//   ND-106), the positive control repeated before each. A page sender served
//   `writable: false` keeps no cue by design: it still switches its page, and
//   it writes nothing.
//
// The keyboard gestures of the apply wheel and the release-only
// message button write nothing in caQtDM by design: the positive control states
// that they write nothing, and no negative is drawn from them. A wait for a
// write that must not come is a wait on the page's state (its frames drawn,
// every write it issued answered), not a time.
//
// A failure here is a product defect to report, never an assertion to loosen.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute } from './hostFixture';
import type { MockChannel, PvWrites } from './hostFixture';
import { countIssuedWrites, expectNoWrite, settle, written } from './issuedWrites';
import { installManualEngine } from './formulaEngineMock';
import { cueOutline, expectVisibilityOutline } from './cue';
import { node, press } from './screenNodes';

test.describe.configure({ timeout: 60_000 });

const PREFIX = '/x/y/';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const FOLDER = 'caqtdm-pages';
const NOT_WRITABLE = 'The channel does not accept writes';

/** salt + "1234" (the spec's conformance example, as WriteGateView.test uses it). */
const PASSWORD = '1234';
const PASSWORD_HASH = {
  algorithm: 'sha-256',
  salt: '012bc6799943663ba590f80a501991b8',
  digest: '83dec332b79b0643a902f6720757b62eea0482a9ea87a5453bb4b5389c52e0f3',
};

// --- a caqtdm-pages screen, served with props added to one node ---------------

type IrNode = {
  id: string;
  children?: IrNode[];
  props?: Record<string, unknown>;
  rules?: object[];
};
type Screen = { root: IrNode };
type Props = { node: string; set: Record<string, unknown> };
/** A rule added to one node at load, held unanswered by the manual engine. */
type Rule = { node: string; target: 'enabled' | 'visible' };

/** The pv a rule added at load reads: served not writable, never answered. */
const GATE = 'FX:GATE';
const UNANSWERED = /formula service/;

function findNode(root: IrNode, id: string): IrNode | undefined {
  if (root.id === id) return root;
  for (const child of root.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return undefined;
}

function screenJson(screen: string, props?: Props, rule?: Rule): Screen {
  const file = join(HERE, 'fixtures', 'drafts', FOLDER, `${screen}.screen.json`);
  const json = JSON.parse(readFileSync(file, 'utf8')) as Screen;
  if (props) {
    const target = findNode(json.root, props.node);
    if (!target) throw new Error(`no node ${props.node} in ${screen}`);
    target.props = { ...(target.props ?? {}), ...props.set };
  }
  if (rule) {
    const target = findNode(json.root, rule.node);
    if (!target) throw new Error(`no node ${rule.node} in ${screen}`);
    target.rules = [
      ...(target.rules ?? []),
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
  return json;
}

/** The caqtdm-pages screen as a drafts manifest entry (the folder is not in the manifest). */
async function routeManifest(page: Page, screen: string): Promise<void> {
  const id = `${FOLDER}/${screen}`;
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
  /** The channels the mock serves, read live: assign, then `reload`. */
  channels: Record<string, MockChannel>;
  /**
   * Loads the screen again, with `rule` added (none: as opened); every
   * channel is subscribed anew, with its `writable`.
   */
  reload: (rule?: Rule) => Promise<void>;
}

/** Opens drafts/caqtdm-pages/<screen>, writes on, the deployment's confirm off. */
async function open(
  page: Page,
  screen: string,
  table: Record<string, MockChannel>,
  props?: Props
): Promise<Opened> {
  const channels = structuredClone(table);
  await routeManifest(page, screen);
  await installManualEngine(page);
  await installHareMock(page, { channels, confirmWrites: false });
  const puts = await installPvWriteRoute(page);
  countIssuedWrites(page);
  let json = screenJson(screen, props);
  await page.route(`**/${FOLDER}/${screen}.screen.json`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json });
  });
  await page.setViewportSize({ width: 1000, height: 700 });
  const reload = async (rule?: Rule) => {
    json = screenJson(screen, props, rule);
    await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${screen}`);
    await expect(page.getByTestId('screen-root')).toBeVisible();
  };
  await reload();
  return { puts, channels, reload };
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
const checkbox = (page: Page, id: string) => node(page, id).locator(`#pv-checkbox-${id}`);
const checkboxLabel = (page: Page, id: string) => node(page, id).locator('label').first();
const cell = (page: Page, id: string) => node(page, id).getByRole('button').first();
const confirmButton = (page: Page): Locator => page.getByTestId('canopy-write-confirm');
const toasts = (page: Page): Locator => page.getByTestId('canopy-write-toast');

/** The fail-closed state of node `id` under an unanswered rule. */
async function expectFailClosed(page: Page, id: string) {
  const wrap = node(page, id);
  await expect(wrap).toBeVisible();
  await expect(wrap).toHaveAttribute('aria-disabled', 'true');
  await expect(wrap).toHaveAttribute('title', UNANSWERED);
  expect(await cueOutline(wrap)).toContain('dashed');
}

/** Moves the pointer off every writer. */
const leave = (page: Page) => page.mouse.move(990, 690);

/** Where the slider's handle is for `value` on its -50...50 range. */
async function sliderPoint(page: Page, value: number) {
  const box = (await slider(page).boundingBox())!;
  const f = (value + 50) / 100;
  return { x: box.x + f * box.width, y: box.y + box.height / 2, box };
}

/**
 * The not-writable cue on node `id`, read from the node and everything in it: whether
 * an element carries `data-canopy-not-writable`, that element's hover and
 * aria-disabled and its computed cursor, and whether some element there is
 * aria-disabled.
 */
async function cue(page: Page, id: string) {
  return node(page, id).evaluate((root) => {
    const all = [root, ...root.querySelectorAll('*')];
    const marked = all.filter((el) => el.hasAttribute('data-canopy-not-writable'));
    const first = marked[0];
    return {
      marked: marked.length,
      title: first?.getAttribute('title') ?? null,
      cursor: first ? getComputedStyle(first).cursor : null,
      ariaDisabled: all.some((el) => el.getAttribute('aria-disabled') === 'true'),
    };
  });
}

/** The cue of a writer whose channel is served `writable: false`. */
async function expectCue(page: Page, id: string) {
  await expect
    .poll(() => cue(page, id), `${id} shows the not-writable cue`)
    .toEqual({
      marked: expect.any(Number) as number,
      title: NOT_WRITABLE,
      cursor: 'not-allowed',
      ariaDisabled: true,
    });
  expect((await cue(page, id)).marked).toBeGreaterThan(0);
}

/** No text field of node `id` takes typed text (it is read-only or disabled). */
async function expectNoTextInput(page: Page, id: string) {
  const inputs = node(page, id).locator('input:not([type="checkbox"]):not([type="radio"])');
  for (const input of await inputs.all()) await expect(input).not.toBeEditable();
}

// --- the writers of writers-write-modes ------------------------------

const CONTROLS = 'writers-write-modes';

/** Every channel stated writable: the positive control; a test turns one off. */
const CONTROL_CHANNELS: Record<string, MockChannel> = {
  'FX:ENTRY:OCT': { value: 15, precision: 0, writable: true },
  'FX:ENTRY:HEX': { value: 255, precision: 0, writable: true },
  'FX:NUM:FIXED': { value: 1, precision: 2, writable: true },
  'FX:NUM:CHANNEL': { value: 1, precision: 2, writable: true },
  'FX:NUM:USER': { value: 1, precision: 2, writable: true },
  'FX:SPIN': { value: 1, precision: 2, writable: true },
  'FX:APPLY': { value: 1, precision: 2, writable: true },
  'FX:APPLY:HIDDEN': { value: 1, precision: 2, writable: true },
  'FX:TOGGLE:BIN': { value: 0, writable: true },
  'FX:TOGGLE:53': { value: 3, writable: true },
  'FX:SLIDER': { value: 10, precision: 1, controlLow: -40, controlHigh: 40, writable: true },
  'FX:MSG:REL': { value: 7, writable: true },
  'FX:MSG:NONE': { value: 7, writable: true },
  'FX:MSG:MACRO': { value: 7, writable: true },
  'FX:WORD': { value: 4, writable: true },
  'FX:WORD:OVER': { value: 0, writable: true },
};

interface Writer {
  name: string;
  node: string;
  pv: string;
  /** A pointer gesture that writes when the writer is operable... */
  pointer: (page: Page) => Promise<void>;
  /** ...and the value it writes last. */
  pointerWrites: unknown;
  /** A keyboard gesture... */
  keyboard: (page: Page) => Promise<void>;
  /** ...and the value it writes last (null: it writes nothing even when operable). */
  keyboardWrites: unknown;
  /** Whether the writer draws a text field (it must then take no typing). */
  text?: boolean;
}

const WRITERS: Writer[] = [
  {
    name: 'octal entry (caTextEntry)',
    node: 'w-002',
    pv: 'FX:ENTRY:OCT',
    pointer: async (page) => {
      await press(page, field(page, 'w-002'));
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('O20');
      await page.keyboard.press('Enter');
    },
    pointerWrites: 16,
    keyboard: async (page) => {
      await field(page, 'w-002').focus();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('O21');
      await page.keyboard.press('Enter');
    },
    keyboardWrites: 17,
    text: true,
  },
  {
    name: 'hex entry (caTextEntry)',
    node: 'w-003',
    pv: 'FX:ENTRY:HEX',
    pointer: async (page) => {
      await press(page, field(page, 'w-003'));
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('0x10');
      await page.keyboard.press('Enter');
    },
    pointerWrites: 16,
    keyboard: async (page) => {
      await field(page, 'w-003').focus();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('0x11');
      await page.keyboard.press('Enter');
    },
    keyboardWrites: 17,
    text: true,
  },
  {
    name: 'stepping slider (caSlider)',
    node: 'w-012',
    pv: 'FX:SLIDER',
    pointer: async (page) => {
      const box = (await slider(page).boundingBox())!;
      await page.mouse.click(box.x + box.width - 4, box.y + box.height / 2);
    },
    pointerWrites: expect.any(Number),
    keyboard: async (page) => {
      const p = await sliderPoint(page, 10);
      await page.mouse.click(p.x, p.y);
      await page.keyboard.press('ArrowRight');
    },
    keyboardWrites: expect.any(Number),
  },
  {
    name: 'per-digit wheel (caNumeric)',
    node: 'w-004',
    pv: 'FX:NUM:FIXED',
    pointer: (page) => press(page, button(page, 'w-004', 'Increase digit 3')),
    pointerWrites: expect.any(Number),
    keyboard: async (page) => {
      await button(page, 'w-004', 'Increase digit 3').focus();
      await page.keyboard.press(' ');
    },
    keyboardWrites: expect.any(Number),
    text: true,
  },
  {
    name: 'selected-digit wheel (caSpinbox)',
    node: 'w-007',
    pv: 'FX:SPIN',
    pointer: async (page) => {
      await press(page, digit(page, 'w-007', 5));
      await press(page, button(page, 'w-007', 'Increase'));
    },
    pointerWrites: expect.any(Number),
    keyboard: async (page) => {
      await wheel(page, 'w-007').focus();
      for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowUp');
    },
    keyboardWrites: expect.any(Number),
    text: true,
  },
  {
    name: 'apply wheel (caApplyNumeric)',
    node: 'w-008',
    pv: 'FX:APPLY',
    pointer: async (page) => {
      await press(page, button(page, 'w-008', 'Increase digit 6'));
      await press(page, applyButton(page, 'w-008'));
    },
    pointerWrites: 2,
    keyboard: async (page) => {
      await button(page, 'w-008', 'Increase digit 6').focus();
      await page.keyboard.press(' ');
      await applyButton(page, 'w-008').focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press(' ');
    },
    keyboardWrites: null,
    text: true,
  },
  {
    name: 'toggle (caToggleButton)',
    node: 'w-010',
    pv: 'FX:TOGGLE:BIN',
    pointer: (page) => press(page, checkboxLabel(page, 'w-010')),
    pointerWrites: expect.any(Number),
    keyboard: async (page) => {
      await checkbox(page, 'w-010').focus();
      await page.keyboard.press(' ');
    },
    keyboardWrites: expect.any(Number),
  },
  {
    name: 'release-only message button (caMessageButton)',
    node: 'w-013',
    pv: 'FX:MSG:REL',
    pointer: (page) => press(page, button(page, 'w-013', 'release only')),
    pointerWrites: expect.any(Number),
    keyboard: async (page) => {
      await button(page, 'w-013', 'release only').focus();
      await page.keyboard.press(' ');
      await page.keyboard.press('Enter');
    },
    keyboardWrites: null,
  },
  {
    name: 'byte-controller cell (caByteController)',
    node: 'w-018',
    pv: 'FX:WORD',
    pointer: (page) => press(page, cell(page, 'w-018')),
    // Bit 0 flipped in the readback 4.
    pointerWrites: 5,
    keyboard: async (page) => {
      await cell(page, 'w-018').focus();
      await page.keyboard.press('Enter');
    },
    keyboardWrites: 5,
  },
];

for (const writer of WRITERS) {
  test(`the ${writer.name} writes when served writable, and on writable: false shows the cue and writes nothing`, async ({
    page,
  }) => {
    const { puts, channels, reload } = await open(page, CONTROLS, CONTROL_CHANNELS);

    // Positive control: the same node, the same gestures, served writable.
    expect((await cue(page, writer.node)).marked, 'no cue while writable').toBe(0);
    await writer.pointer(page);
    await expect.poll(() => written(puts, writer.pv).length, 'the pointer writes').toBe(1);
    expect(written(puts, writer.pv).at(-1), 'the pointer gesture writes').toEqual(
      writer.pointerWrites
    );
    await leave(page);
    await settle(page, puts);
    const byPointer = puts.count;
    await writer.keyboard(page);
    if (writer.keyboardWrites === null) {
      // Not a negative: in caQtDM this gesture cannot write.
      await expectNoWrite(page, puts, byPointer, 'this keyboard gesture never writes, by design');
    } else {
      await expect.poll(() => puts.count, 'the keyboard writes').toBeGreaterThan(byPointer);
      expect(written(puts, writer.pv).at(-1), 'the keyboard gesture writes').toEqual(
        writer.keyboardWrites
      );
    }
    await leave(page);
    await settle(page, puts);
    expect(
      puts.writes.every((w) => w.pv === writer.pv),
      'only the writer channel is written'
    ).toBe(true);

    // Served writable: false: the one cue, no input, no write.
    channels[writer.pv] = { ...channels[writer.pv]!, writable: false };
    await reload();
    const before = puts.count;
    await expectCue(page, writer.node);
    if (writer.text) await expectNoTextInput(page, writer.node);
    // A keyboard gesture that writes nothing even when operable proves nothing
    // here, so only one the positive control saw write is a negative.
    if (writer.keyboardWrites !== null) {
      await writer.keyboard(page);
      await expectNoWrite(page, puts, before, 'the keyboard writes nothing');
    }
    await writer.pointer(page);
    await expectNoWrite(page, puts, before, 'the pointer writes nothing');
    await leave(page);
    if (writer.text) await expectNoTextInput(page, writer.node);
    await expect(toasts(page), 'nothing was asked of the gate').toHaveCount(0);
  });
}

// --- the page senders --------------------------------------------------

const SENDERS = 'pages-write-denied';
const TABS = 'w-007';
const MENU = 'TEST:DENIED:MENU';
const BTN = 'TEST:DENIED:BTN';

const SENDER_CHANNELS: Record<string, MockChannel> = {
  [MENU]: { value: 0, enumChoices: ['Zero', 'One', 'Two'], writable: true },
  [BTN]: { value: 0, writable: true },
  'TEST:UNKNOWN:MENU': { value: 0, enumChoices: ['Zero', 'One', 'Two'], writable: null },
  'TEST:UNKNOWN:BTN': { value: 0, writable: null },
};

/** The selected header of the tab container `id`. */
async function shownPage(page: Page, id: string): Promise<number> {
  return node(page, id).evaluate((el) => {
    const pages = el.querySelector('[data-tab-pages]');
    if (pages === null) return -1;
    const tabs = [...pages.querySelectorAll(':scope > [data-tab-bar] [role="tab"]')];
    return tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
  });
}

async function expectPage(page: Page, index: number): Promise<void> {
  await expect.poll(() => shownPage(page, TABS), `${TABS} shows page ${index}`).toBe(index);
}

const radio = (page: Page, id: string, name: string): Locator =>
  node(page, id).getByRole('radio', { name, exact: true });

async function choose(page: Page, id: string, text: string): Promise<void> {
  await press(page, node(page, id).getByRole('combobox'));
  // The list is drawn at the box for one frame and then moves: this click
  // waits until the option stands still.
  await page.getByRole('option', { name: text, exact: true }).click();
}

test('page senders served writable write and switch; on writable: false each still switches and writes nothing', async ({
  page,
}) => {
  const { puts, channels, reload } = await open(page, SENDERS, SENDER_CHANNELS);

  // Positive control: each sender writes its state, then switches.
  await expectPage(page, 0);
  await choose(page, 'w-002', 'Two');
  await expectPage(page, 2);
  await expect.poll(() => written(puts, MENU)).toEqual(['Two']);
  await press(page, radio(page, 'w-004', 'One'));
  await expectPage(page, 1);
  await expect.poll(() => written(puts, MENU)).toEqual(['Two', 1]);
  await press(page, node(page, 'w-003').getByRole('button'));
  await expectPage(page, 2);
  await expect.poll(() => written(puts, BTN).length).toBe(1);
  expect(Number(written(puts, BTN).at(-1))).toBe(2);

  // Served writable: false.
  channels[MENU] = { ...channels[MENU]!, writable: false };
  channels[BTN] = { ...channels[BTN]!, writable: false };
  await reload();
  const before = puts.count;
  await expectPage(page, 0);

  // Each sender still switches, keeps no cue and writes nothing. The
  // drop-down keeps showing the channel's value.
  for (const id of ['w-002', 'w-003', 'w-004'])
    expect((await cue(page, id)).marked, `${id} keeps no cue`).toBe(0);
  await choose(page, 'w-002', 'Two');
  await expectPage(page, 2);
  await expectNoWrite(page, puts, before, 'the drop-down writes nothing');
  await expect(node(page, 'w-002').getByRole('combobox')).toContainText('Zero');
  await press(page, radio(page, 'w-004', 'One'));
  await expectPage(page, 1);
  await expectNoWrite(page, puts, before, 'the radio group writes nothing');
  await press(page, node(page, 'w-003').getByRole('button'));
  await expectPage(page, 2);
  await expectNoWrite(page, puts, before, 'the button writes nothing');
  await expect(toasts(page), 'nothing was refused: nothing was asked').toHaveCount(0);
});

// --- action dispatch and restore through the gate's backstop -----------

const PROBE = '/x/y';
const PROBE_SCREEN = 'drafts/write-probe';
const TARGET = 'PROBE:TARGET';
const VALUE_SET = 'e2e-writable';

function actionButton(id: string, label: string, actions: object[], y: number) {
  return {
    id,
    type: 'regular-button',
    props: { label, actions },
    geometry: { x: 10, y, width: 160, height: 30 },
  };
}

const ACTION_SCREEN = {
  schemaVersion: '1.0',
  kind: 'screen',
  id: 'write-probe',
  metadata: {
    title: 'Write actions',
    source: { type: 'hand-authored' },
    size: { width: 420, height: 200 },
  },
  macros: [],
  root: {
    id: 'wa-root',
    type: 'absolute-canvas',
    props: { width: 420, height: 200 },
    geometry: { x: 0, y: 0, width: 420, height: 200 },
    children: [
      actionButton('wa-write', 'Write', [{ type: 'write_pv', pvName: TARGET, value: 3 }], 20),
      actionButton(
        'wa-restore',
        'Restore',
        [{ type: 'restore_values', set: VALUE_SET, pvs: [TARGET] }],
        60
      ),
      {
        id: 'wa-staged',
        type: 'pv-text-input',
        props: { pv: TARGET, stage: 'set' },
        geometry: { x: 200, y: 20, width: 120, height: 30 },
      },
      actionButton('wa-apply', 'Apply', [{ type: 'apply_staged', scope: 'set' }], 100),
    ],
  },
};

/** Hare mode, confirmWrites off, the action screen, a value set holding TARGET = 7. */
async function openActions(page: Page) {
  const channels: Record<string, MockChannel> = { [TARGET]: { value: 1, writable: true } };
  await installHareMock(page, { channels, confirmWrites: false });
  // Registered after the mock's: this one answers config.json.
  await page.route('**/config.json', async (route) => {
    const response = await route.fetch();
    const config = (await response.json()) as Record<string, unknown>;
    await route.fulfill({
      response,
      json: { ...config, pvMode: 'hare', confirmWrites: false, valueSets: { path: 'value-sets' } },
    });
  });
  await page.route(`**/${PROBE_SCREEN}.screen.json`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: ACTION_SCREEN });
  });
  await page.route(new RegExp(`${PROBE}/value-sets/[^/?#]+$`), async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    await route.fulfill({
      status: 200,
      json: { id: VALUE_SET, name: VALUE_SET, values: { [TARGET]: 7 } },
    });
  });
  const puts = await installPvWriteRoute(page);
  countIssuedWrites(page);
  const reload = async () => {
    await page.goto(`${PROBE}/embed/${PROBE_SCREEN}`);
    await expect(page.getByTestId('screen-root')).toBeVisible();
  };
  await reload();
  return { puts, channels, reload };
}

const actionPress = (page: Page, id: string): Locator =>
  page.locator(`[data-node-id="${id}"] button`);

/**
 * Waits until the action either asked (a restore may always ask) or wrote
 * `count` writes, and answers the dialog when it asked.
 */
async function confirmIfAsked(page: Page, puts: PvWrites, count: number) {
  const dialog = page.getByTestId('canopy-write-dialog');
  await expect
    .poll(async () => (await dialog.isVisible()) || puts.count >= count, 'asked or wrote')
    .toBe(true);
  if (await dialog.isVisible()) await confirmButton(page).click();
}

test('write_pv, restore_values and apply_staged write a writable channel, and make zero PUTs on one served writable: false', async ({
  page,
}) => {
  const { puts, channels, reload } = await openActions(page);

  // Positive control: the same actions, the same gestures, on the channel
  // served writable.
  await actionPress(page, 'wa-write').click();
  await expect.poll(() => written(puts, TARGET)).toEqual([3]);
  await actionPress(page, 'wa-restore').click();
  await confirmIfAsked(page, puts, 2);
  await expect.poll(() => written(puts, TARGET)).toEqual([3, 7]);
  await press(page, field(page, 'wa-staged'));
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('9');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-staged="true"]')).not.toHaveCount(0);
  await press(page, actionPress(page, 'wa-apply'));
  await confirmIfAsked(page, puts, 3);
  await expect
    .poll(() => written(puts, TARGET).length, 'apply_staged sends the staged entry')
    .toBe(3);
  expect(Number(written(puts, TARGET).at(-1))).toBe(9);
  await leave(page);
  await settle(page, puts);

  channels[TARGET] = { ...channels[TARGET]!, writable: false };
  await reload();
  const before = puts.count;

  // Each refusal is read from the toast that action raised.
  const shown = await toasts(page).count();
  await actionPress(page, 'wa-write').click();
  await expect(toasts(page)).toHaveCount(shown + 1);
  await expect(toasts(page).nth(shown)).toContainText(NOT_WRITABLE);
  await expectNoWrite(page, puts, before, 'write_pv on a channel served writable: false');

  await actionPress(page, 'wa-restore').click();
  await expect(toasts(page)).toHaveCount(shown + 2);
  await expect(toasts(page).nth(shown + 1)).toContainText(NOT_WRITABLE);
  await expect(page.getByTestId('canopy-write-dialog')).toHaveCount(0);
  await expectNoWrite(page, puts, before, 'restore_values on a channel served writable: false');

  // apply_staged: the staged entry offers no input, so nothing is staged to send.
  await expectCue(page, 'wa-staged');
  await expectNoTextInput(page, 'wa-staged');
  await press(page, field(page, 'wa-staged'));
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('9');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-staged="true"]')).toHaveCount(0);
  await press(page, actionPress(page, 'wa-apply'));
  await expectNoWrite(page, puts, before, 'apply_staged has nothing to send');
});

// --- a granted password covers exactly the next write ----------------

test('a granted write password covers exactly the next write; the write after asks again', async ({
  page,
}) => {
  const pv = 'FX:WORD';
  const { puts } = await open(page, CONTROLS, CONTROL_CHANNELS, {
    node: 'w-018',
    set: { writePasswordHash: PASSWORD_HASH },
  });
  const prompt = page.getByTestId('canopy-password-dialog');

  // The first press asks; the right password writes once.
  await press(page, cell(page, 'w-018'));
  await expect(prompt).toBeVisible();
  expect(puts.count, 'nothing is written before the password').toBe(0);
  await page.getByTestId('canopy-password-input').fill(PASSWORD);
  await page.getByTestId('canopy-password-submit').click();
  await expect(prompt).toHaveCount(0);
  await expect.poll(() => written(puts, pv)).toEqual([5]);

  // The next press asks again: the grant covered one write.
  await leave(page);
  await press(page, cell(page, 'w-018'));
  await expect(prompt).toBeVisible();
  await settle(page, puts);
  expect(puts.count, 'the second press writes nothing before its password').toBe(1);
  await page.getByTestId('canopy-password-cancel').click();
  await expect(prompt).toHaveCount(0);
  await expectNoWrite(page, puts, 1, 'a cancelled password writes nothing');

  // And granted again, it writes once more.
  await press(page, cell(page, 'w-018'));
  await expect(prompt).toBeVisible();
  await page.getByTestId('canopy-password-input').fill(PASSWORD);
  await page.getByTestId('canopy-password-submit').click();
  await expect.poll(() => puts.count).toBe(2);
  expect(puts.writes.every((w) => w.pv === pv)).toBe(true);
});

// --- the other writers: not writable, `enabled`, `visible` --------------

/** caQtDM's default limits make these spin boxes writable. */
const ROI_CHANNELS: Record<string, MockChannel> = {
  'roi:x': { value: 0, precision: 0, writable: true },
  'roi:y': { value: 0, precision: 0, writable: true },
  [GATE]: { value: 1, writable: false },
};

interface Changed {
  name: string;
  screen: string;
  node: string;
  pv: string;
  channels: Record<string, MockChannel>;
  /** The pointer gesture that writes when the writer is operable... */
  gesture: (page: Page) => Promise<void>;
  /** ...and the value it writes. */
  writes: (value: unknown) => boolean;
  /**
   * A page sender that still selects on a channel served `writable: false`
   * (caQtDM's caChoice switches without write access) keeps no cue: it
   * stays operable, and this checks it switched while writing nothing.
   */
  stillActs?: (page: Page) => Promise<void>;
}

/** caApplyNumeric (6 integer digits, apply mode): step the units digit, then APPLY. */
const applyOne = (id: string) => async (page: Page) => {
  await press(page, button(page, id, 'Increase digit 6'));
  await press(page, applyButton(page, id));
};

const CHANGED: Changed[] = [
  ...(['camera', 'softImage'] as const).flatMap((screen) => [
    {
      name: `${screen} roi:x apply spin box (caApplyNumeric)`,
      screen,
      node: 'w-029',
      pv: 'roi:x',
      channels: ROI_CHANNELS,
      gesture: applyOne('w-029'),
      writes: (v: unknown) => Number(v) === 1,
    },
    {
      name: `${screen} roi:y apply spin box (caApplyNumeric)`,
      screen,
      node: 'w-030',
      pv: 'roi:y',
      channels: ROI_CHANNELS,
      gesture: applyOne('w-030'),
      writes: (v: unknown) => Number(v) === 1,
    },
  ]),
  {
    name: 'writers-write-modes five/three toggle (caToggleButton)',
    screen: CONTROLS,
    node: 'w-011',
    pv: 'FX:TOGGLE:53',
    channels: {
      ...CONTROL_CHANNELS,
      'FX:TOGGLE:53': { value: 0, writable: true },
      [GATE]: { value: 1, writable: false },
    },
    gesture: (page) => press(page, checkboxLabel(page, 'w-011')),
    writes: (v) => Number(v) === 5,
  },
  {
    name: 'pages-write-denied page button (caMessageButton)',
    screen: SENDERS,
    node: 'w-003',
    pv: BTN,
    channels: { ...SENDER_CHANNELS, [GATE]: { value: 1, writable: false } },
    gesture: (page) => press(page, node(page, 'w-003').getByRole('button')),
    writes: (v) => Number(v) === 2,
    stillActs: (page) => expectPage(page, 2),
  },
  {
    name: 'pages-write-denied radio group (caChoice)',
    screen: SENDERS,
    node: 'w-004',
    pv: MENU,
    channels: { ...SENDER_CHANNELS, [GATE]: { value: 1, writable: false } },
    gesture: (page) => press(page, radio(page, 'w-004', 'One')),
    writes: (v) => Number(v) === 1,
    stillActs: (page) => expectPage(page, 1),
  },
];

type Case = 'writable: false' | 'enabled' | 'visible';
const CASES: Case[] = ['writable: false', 'enabled', 'visible'];

for (const writer of CHANGED) {
  test(`the ${writer.name} writes, then makes zero writes served writable: false, under an unanswered enabled rule and under an unanswered visible rule`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { puts, channels, reload } = await open(page, writer.screen, writer.channels);
    const served = { ...channels[writer.pv]! };

    for (const kase of CASES) {
      // Positive control: the same node, the same gesture, operable.
      channels[writer.pv] = { ...served, writable: true };
      await reload();
      const control = written(puts, writer.pv).length;
      expect((await cue(page, writer.node)).marked, 'no cue while writable').toBe(0);
      await writer.gesture(page);
      await expect
        .poll(() => written(puts, writer.pv).length, `${kase}: the control writes`)
        .toBe(control + 1);
      expect(writer.writes(written(puts, writer.pv).at(-1)), `${kase}: the control's value`).toBe(
        true
      );
      await leave(page);
      await settle(page, puts);

      // The case: the same gesture writes nothing.
      if (kase === 'writable: false') {
        channels[writer.pv] = { ...served, writable: false };
        await reload();
        if (writer.stillActs) {
          const before = puts.count;
          await writer.gesture(page);
          await writer.stillActs(page);
          await expectNoWrite(page, puts, before, `${kase}: the sender selects and writes nothing`);
          await leave(page);
          continue;
        }
        await expectCue(page, writer.node);
      } else if (kase === 'visible') {
        // Drawn as an outline only (ND-106): no control in it to reach, and a
        // click at its place with the keys after it writes nothing.
        await reload({ node: writer.node, target: kase });
        const before = puts.count;
        await expectVisibilityOutline(page, node(page, writer.node), UNANSWERED);
        await expectNoWrite(page, puts, before, `${kase}: nothing under the outline writes`);
        await leave(page);
        continue;
      } else {
        await reload({ node: writer.node, target: kase });
        await expectFailClosed(page, writer.node);
      }
      const before = puts.count;
      await writer.gesture(page);
      await expectNoWrite(page, puts, before, `${kase}: the gesture writes nothing`);
      await leave(page);
    }
    expect(
      puts.writes.every((w) => w.pv === writer.pv),
      'only the writer channel is written'
    ).toBe(true);
  });
}
