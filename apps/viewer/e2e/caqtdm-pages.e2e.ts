// Rendered check of the caQtDM page switches and writer limits,
// on screens converted by the converter (fixtures/drafts/caqtdm-pages/, see
// fixtures/SOURCES.md): caQtDM_Tests/tests.ui, TST-CAQTDM-MAIN.ui and the 3.4
// converter fixtures. The expected pages come from the caQtDM source, read
// before any click:
//
// - cacalc_19 -> myStackedWidget (w-897) follows (int) of loc://one, which
//   camessagebutton_7/8 (w-892/w-894) write (0/1).
// - camessagebutton_9 (w-881) -> tabWidget_2 (w-002) page 5 at press when
//   ACM:TEST:AO = 0; disabled, no switch, when it is not 0.
// - caChoice_10 (w-878) -> the clicked state index, re-clicks included.
// - caMenu_11 (w-883, no label item) -> the chosen position.
// - cacalc_51 (first) -> page 0 at open, then never.
//
// Also: switching with writes off; the write-denied fixture's menu and button
// not switching while its choice does, and its unknown-access pair switching;
// the computed-calc stack following its operand; a switched page kept across
// leaving and coming back; ranged choices, limited entries, a Channel-mode
// entry, masked menus and the mixed slider offering or accepting only what
// caQtDM allows; the double tab by row and by column.
//
// Every gesture is a real pointer or keyboard action; no synthetic click, no
// force-click. A failure here is a product defect to report, never an
// assertion to loosen.

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute } from './hostFixture';
import type { MachineSocket, MockChannel } from './hostFixture';
import { heartbeat, reachable, writes } from './machineFrames';
import { installManualEngine, NO_MANUAL } from './formulaEngineMock';
import type { ManualEngine } from './formulaEngineMock';
import { cueOutline } from './cue';
import { node, press } from './screenNodes';
import { canopyDefaultFlat, parseFlatScheme } from '@slaclab/canopy-screen-ir';

test.describe.configure({ timeout: 60_000 });

const PREFIX = '/x/y/';
const FOLDER = 'caqtdm-pages';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const DRAFTS = join(HERE, 'fixtures', 'drafts');

/** Every converted screen of the folder, as drafts manifest entries (sub-screens included). */
function folderEntries(): object[] {
  const out: object[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, e.name);
      if (e.isDirectory()) walk(path);
      else if (e.name.endsWith('.screen.json')) {
        const rel = relative(DRAFTS, path).split('\\').join('/');
        const id = rel.slice(0, -'.screen.json'.length);
        out.push({
          id,
          kind: 'ir',
          title: id,
          category: 'drafts',
          path: rel,
          schemaVersion: '1.0',
        });
      }
    }
  };
  walk(join(DRAFTS, FOLDER));
  return out;
}
const ENTRIES = folderEntries();

const EIGHT = ['m0', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'];
const MBBO = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
/**
 * The label of tests.ui's menus w-595 and w-605 (labelDisplay): caQtDM lists the
 * channel name's first part as the first item, before the states, and keeps it
 * current (camenu.cpp:192-213, 240-244, 276-278).
 */
const LABEL = 'ACM';

/**
 * What each channel these screens read holds. `writable` is stated for every
 * one; pvMeta reports false for any channel not stated.
 */
function channels(ao: number): Record<string, MockChannel> {
  const limit: MockChannel = { value: 0, writable: true, precision: 2 };
  return {
    'ACM:TEST:MBBO': { value: 0, enumChoices: MBBO, writable: true },
    'ACM:TEST:AO': { value: ao, writable: true },
    'GM84:LIMIT1-AO': limit,
    'GM84:LIMIT2-AO': limit,
    'GM84:LIMIT3-AO': limit,
    'GM84:TEST-LT-MODE': { value: 0, enumChoices: EIGHT, writable: true },
    'GM84:OP:demoBI': { value: 0, enumChoices: EIGHT, writable: true },
    'TEST:DENIED:MENU': { value: 0, enumChoices: ['Zero', 'One', 'Two'], writable: false },
    'TEST:DENIED:BTN': { value: 0, writable: false },
    'TEST:UNKNOWN:MENU': { value: 0, enumChoices: ['Zero', 'One', 'Two'], writable: null },
    'TEST:UNKNOWN:BTN': { value: 0, writable: null },
    'TEST:PAGES:ROW': { value: 0, enumChoices: ['Top', 'Bottom'], writable: true },
    'TEST:PAGES:COLUMN': { value: 0, enumChoices: ['Left', 'Right'], writable: true },
    'TEST:GUARD:BTN': { value: 0, writable: true },
    'TEST:GUARD:BUSY': { value: 0, writable: false },
    'TEST:GUARD:A': { value: 0, writable: false },
    'TEST:CALC:A': { value: 0, writable: false },
    'TEST:WRITERS:ENTRY': { value: 1, displayLow: 0, displayHigh: 10, writable: true },
    'TEST:WRITERS:MENU': {
      value: 0,
      enumChoices: ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7'],
      writable: true,
    },
    // The PV mask: bits 0 and 2 set, so states 0 and 2 are offered.
    'TEST:WRITERS:MASK': { value: 5, writable: false },
    'TEST:WRITERS:SLIDER': { value: 0, displayLow: -100, displayHigh: 50, writable: true },
  };
}

const WRITES_OFF = heartbeat({
  backend: 'example',
  label: 'Simulator',
  binding: 'sim@3',
  reachable: reachable('yes'),
  writes: writes('off', 'writes are off for Simulator'),
});

interface Opened {
  socket: MachineSocket;
  engine: { set(pv: string, value: number): Promise<void> };
  /** The hand-driven engine, when `opts.engine` is `'manual'`. */
  manual: ManualEngine;
  puts: { count: number; writes: { pv: string; body: unknown }[] };
}

/**
 * Opens drafts/caqtdm-pages/<id> in hare mode, writes on or off. The Formula
 * Engine evaluates every rule (`engine: 'answers'`, the default), or answers
 * only when the test says (`'manual'`).
 */
async function open(
  page: Page,
  id: string,
  opts: { query?: string; writesOff?: boolean; ao?: number; engine?: 'answers' | 'manual' } = {}
): Promise<Opened> {
  screenOf.set(page, id);
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    await route.fulfill({
      response,
      json: { ...manifest, screens: [...manifest.screens, ...ENTRIES] },
    });
  });
  const table = channels(opts.ao ?? 0);
  const values = Object.fromEntries(
    Object.entries(table).flatMap(([pv, c]) => (typeof c.value === 'number' ? [[pv, c.value]] : []))
  );
  const manual = opts.engine === 'manual' ? await installManualEngine(page) : NO_MANUAL;
  const engine = opts.engine === 'manual' ? NO_ENGINE : await installFormulaEngine(page, values);
  const socket = await installHareMock(page, {
    channels: table,
    ...(opts.writesOff ? { onOpen: WRITES_OFF } : {}),
  });
  const puts = await installPvWriteRoute(page);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${id}${opts.query ?? ''}`);
  await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
  return { socket, puts, engine, manual };
}

/** The screen each page opened, so a container's pages can be read from its IR. */
const screenOf = new WeakMap<Page, string>();

type IrNode = { id: string; children?: IrNode[] };

/** The ids of the pages of container `id` on the screen `page` opened, in order. */
function pageIds(page: Page, id: string): string[] {
  const screen = screenOf.get(page);
  if (screen === undefined) throw new Error('no screen opened on this page');
  const doc = JSON.parse(readFileSync(join(DRAFTS, FOLDER, `${screen}.screen.json`), 'utf8')) as {
    root: IrNode;
  };
  const find = (n: IrNode): IrNode | undefined =>
    n.id === id ? n : (n.children ?? []).map(find).find((x) => x !== undefined);
  return (find(doc.root)?.children ?? []).map((c) => c.id);
}

/**
 * The shown page of the tab or stack container `id`: the selected header of
 * its own tab bar, or, for a stack with no headers (which draws no bar), the
 * one page of its IR that is mounted.
 */
async function shownPage(page: Page, id: string): Promise<number> {
  return node(page, id).evaluate(
    (el, ids) => {
      const pages = el.querySelector('[data-tab-pages]');
      if (pages === null) return -1;
      const tabs = [...pages.querySelectorAll(':scope > [data-tab-bar] [role="tab"]')];
      if (tabs.length > 0) return tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
      const shown = ids.map((p) => pages.querySelector(`[data-node-id="${p}"]`) !== null);
      return shown.filter(Boolean).length === 1 ? shown.indexOf(true) : -1;
    },
    pageIds(page, id)
  );
}

async function expectPage(page: Page, id: string, index: number): Promise<void> {
  await expect
    .poll(() => shownPage(page, id), { message: `${id} shows page ${index}` })
    .toBe(index);
}

/** Clicks header `index` of the tab container `id`. */
async function clickTab(page: Page, id: string, index: number): Promise<void> {
  const tab = node(page, id)
    .locator('[data-tab-pages]')
    .first()
    .locator(':scope > [data-tab-bar] [role="tab"]')
    .nth(index);
  await tab.click();
  await expectPage(page, id, index);
}

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

/** Opens the dropdown `id` and returns the texts it offers. */
async function offered(page: Page, id: string): Promise<string[]> {
  await press(page, node(page, id).getByRole('combobox'));
  const options = page.getByRole('option');
  await expect(options.first()).toBeVisible();
  return options.allInnerTexts();
}

/** Waits until the menu offers exactly `states`, which come with its channels' values; then closes it. */
async function expectOffered(page: Page, id: string, states: string[]): Promise<void> {
  await expect
    .poll(() => offered(page, id).finally(() => page.keyboard.press('Escape')))
    .toEqual(states);
}

async function choose(page: Page, id: string, text: string): Promise<void> {
  await press(page, node(page, id).getByRole('combobox'));
  // The list is drawn at the box for one frame and then moves: this click
  // waits until the option stands still.
  await page.getByRole('option', { name: text, exact: true }).click();
}

const radio = (page: Page, id: string, name: string): Locator =>
  node(page, id).getByRole('radio', { name, exact: true });

/** Every write toast on the page (the gate's refusals included). */
const toasts = (page: Page): Locator =>
  page.locator('.canopy-write-toasts .cds--toast-notification');

/** What a sender says with writes off: why it writes nothing, and that it only switches. */
const ONLY_SWITCHES =
  'Writes are off for Simulator. This control only switches the page; it writes nothing.';

/**
 * A mocked Canopy Formula Engine socket (rules and formula:// channels are
 * evaluated there, not in the page). It evaluates each subscribed spec over
 * `values` (channel -> number) with its `{token}` bindings substituted (as
 * JavaScript, after turning the rule engine's `X if (C) else (Y)` into a
 * ternary; anything else evaluates to 0), and
 * re-sends every result when `set` changes a channel.
 */
async function installFormulaEngine(
  page: Page,
  values: Record<string, number>
): Promise<{ set(pv: string, value: number): Promise<void> }> {
  type Spec = { expression?: string; bindings: Record<string, string> };
  const subs: { ws: import('@playwright/test').WebSocketRoute; id: string; spec: Spec }[] = [];
  let next = 0;
  const evaluate = (spec: Spec): number | boolean => {
    let expr = spec.expression ?? '{0}';
    for (const [token, pv] of Object.entries(spec.bindings)) {
      expr = expr.split(`{${token}}`).join(String(values[pv] ?? 0));
    }
    // The rule engine's conditions are Python-style: `X if (C) else (Y)`.
    const conditional = /^(.*) if \((.*)\) else \((.*)\)$/.exec(expr);
    if (conditional) expr = `(${conditional[2]}) ? (${conditional[1]}) : (${conditional[3]})`;
    expr = expr.replace(/\band\b/g, '&&').replace(/\bor\b/g, '||');
    try {
      return new Function(`return (${expr});`)() as number | boolean;
    } catch {
      // Syntax this mock does not speak (the screens' other calcs): 0.
      return 0;
    }
  };
  const frame = (id: string, spec: Spec) =>
    JSON.stringify({
      type: 'result',
      id,
      data: {
        kind: 'scalar',
        scalar: {
          tsNs: Date.now() * 1e6,
          value: evaluate(spec),
          severity: 'NO_ALARM',
          inputsUsed: {},
        },
      },
    });
  await page.routeWebSocket(/\/formula-engine\//, (ws) => {
    ws.onMessage((message) => {
      const msg = JSON.parse(String(message)) as { type?: string; spec?: Spec };
      if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
      else if (msg.type === 'subscribe' && msg.spec) {
        const id = `s${(next += 1)}`;
        subs.push({ ws, id, spec: msg.spec });
        ws.send(JSON.stringify({ type: 'subscribed', id }));
        ws.send(frame(id, msg.spec));
      }
    });
  });
  return {
    async set(pv, value) {
      values[pv] = value;
      for (const s of subs)
        if (Object.values(s.spec.bindings).includes(pv)) s.ws.send(frame(s.id, s.spec));
    },
  };
}

const NO_ENGINE = {
  async set(): Promise<void> {},
};

// --- tests.ui --------------------------------------------------------------

test.describe('tests.ui', () => {
  test('cacalc_51: page 0 at open, whatever activeTab says', async ({ page }) => {
    await open(page, 'tests', { writesOff: true });
    await expectPage(page, 'w-002', 0);
    await shot(page, 'tests-open');
  });

  test('writes off: choice, menu and button switch tabWidget_2 and write nothing', async ({
    page,
  }) => {
    const { puts } = await open(page, 'tests', { writesOff: true });
    // A plain writer of the same channel and value (w-557, no selectsPage):
    // inert, a press writes nothing and shows nothing. The senders match it.
    await clickTab(page, 'w-002', 2);
    await clickTab(page, 'w-516', 1);
    const plain = node(page, 'w-557').getByRole('button');
    await expect(plain).toHaveAttribute('aria-disabled', 'true');
    await press(page, plain);
    await page.waitForTimeout(300);
    await expect(toasts(page)).toHaveCount(0);

    await clickTab(page, 'w-002', 7);
    await shot(page, 'tests-signals5-senders');
    // A sender that acts on a click is not announced as disabled.
    for (const sender of [
      radio(page, 'w-878', 'three'),
      node(page, 'w-883').getByRole('combobox'),
      node(page, 'w-881').getByRole('button'),
    ]) {
      await expect(sender).not.toHaveAttribute('aria-disabled', 'true');
      await expect(sender).toHaveAccessibleDescription(ONLY_SWITCHES);
    }

    // caChoice_10 (states 0..15) offers every state the channel has.
    await expect(node(page, 'w-878').getByRole('radio')).toHaveText(MBBO);
    // caChoice_10: the clicked state index.
    await press(page, radio(page, 'w-878', 'three'));
    await expectPage(page, 'w-002', 3);
    // Back on the sender's page, a re-click of the same state selects it again.
    await clickTab(page, 'w-002', 7);
    await press(page, radio(page, 'w-878', 'three'));
    await expectPage(page, 'w-002', 3);

    // caMenu_11: the chosen position.
    await clickTab(page, 'w-002', 7);
    await choose(page, 'w-883', 'four');
    await expectPage(page, 'w-002', 4);

    // camessagebutton_9 with ACM:TEST:AO = 0: page 5 at press. Shown again,
    // it is inert until its disableChannel rule answers again.
    await clickTab(page, 'w-002', 7);
    await expect(node(page, 'w-881').getByRole('button')).toBeEnabled();
    await press(page, node(page, 'w-881').getByRole('button'));
    await expectPage(page, 'w-002', 5);
    await shot(page, 'tests-button9-page5');
    expect(puts.count).toBe(0);
    // No write was attempted: no "write state changed" toast.
    await page.waitForTimeout(300);
    await expect(toasts(page)).toHaveCount(0);
  });

  test('camessagebutton_9 with ACM:TEST:AO = 0, writes on: writes 5, then shows page 5', async ({
    page,
  }) => {
    // caQtDM writes the press message, then emits pressClicked: the switch
    // that leaves the button's own page must not lose its write.
    const { puts } = await open(page, 'tests');
    await clickTab(page, 'w-002', 7);
    // Inert until its disableChannel rule answers.
    await expect(node(page, 'w-881').getByRole('button')).toBeEnabled();
    await press(page, node(page, 'w-881').getByRole('button'));
    await expectPage(page, 'w-002', 5);
    await page.getByTestId('canopy-write-confirm').click();
    await expect.poll(() => puts.writes.map((w) => w.pv)).toEqual(['ACM:TEST:AO']);
    expect(JSON.stringify(puts.writes[0]!.body)).toContain('5');
  });

  test('writes on: caChoice_10 and caMenu_11 write the chosen state, then switch', async ({
    page,
  }) => {
    // caQtDM writes the state, then emits clicked(int) / activated(int): the
    // switch that leaves the sender's own page must not lose its write.
    const { puts } = await open(page, 'tests');
    await clickTab(page, 'w-002', 7);
    await press(page, radio(page, 'w-878', 'three'));
    await expectPage(page, 'w-002', 3);
    await page.getByTestId('canopy-write-confirm').click();
    await expect.poll(() => puts.writes.map((w) => w.pv)).toEqual(['ACM:TEST:MBBO']);
    expect(JSON.stringify(puts.writes[0]!.body)).toContain('3');

    await clickTab(page, 'w-002', 7);
    await choose(page, 'w-883', 'four');
    await expectPage(page, 'w-002', 4);
    await page.getByTestId('canopy-write-confirm').click();
    await expect
      .poll(() => puts.writes.map((w) => w.pv))
      .toEqual(['ACM:TEST:MBBO', 'ACM:TEST:MBBO']);
    // The drop-down writes the state by its string, as the channel states it.
    expect(JSON.stringify(puts.writes[1]!.body)).toContain('"four"');
  });

  test('camessagebutton_9 with ACM:TEST:AO != 0: disabled, a press switches nothing', async ({
    page,
  }) => {
    // Writes on: only the disableChannel rule can disable the button.
    const { puts } = await open(page, 'tests', { ao: 3 });
    await clickTab(page, 'w-002', 7);
    const button = node(page, 'w-881').getByRole('button');
    await expect(button).toBeDisabled();
    await press(page, button);
    expect(puts.count).toBe(0);
    await page.waitForTimeout(300);
    await expectPage(page, 'w-002', 7);
    await shot(page, 'tests-button9-disabled');
  });

  test('camessagebutton_9 with ACM:TEST:AO = 3 and no answer from its rule: inert until one says enabled', async ({
    page,
  }) => {
    // Writes on, AO = 3: caQtDM disables the button. Its disableChannel rule
    // is the only thing that can; while the rule has no current result the
    // button is inert, with the no-answer cue and hover: before the first
    // answer, with the engine silent, and after the engine is lost.
    test.setTimeout(90_000);
    const { puts, manual } = await open(page, 'tests', { ao: 3, engine: 'manual' });
    await clickTab(page, 'w-002', 7);
    const wrap = node(page, 'w-881');
    const button = wrap.getByRole('button');
    const dialog = page.getByTestId('canopy-write-confirm');
    const cue = () => cueOutline(wrap);

    /** Inert: a press switches no page, opens no dialog and writes nothing. */
    const expectInert = async (reason: string | RegExp) => {
      await expect(button).toBeDisabled();
      await expect(wrap).toHaveAttribute('title', reason);
      expect(await cue()).toContain('dashed');
      await press(page, button);
      await page.waitForTimeout(400);
      await expectPage(page, 'w-002', 7);
      await expect(dialog).toHaveCount(0);
      await expect(toasts(page)).toHaveCount(0);
      expect(puts.count).toBe(0);
    };

    // Before the first answer.
    await expectInert('waiting for an answer from the formula service');
    await shot(page, 'n1-pending');
    // The engine silent past the start window (3 s).
    await expect(wrap).toHaveAttribute('title', 'no answer from the formula service', {
      timeout: 6000,
    });
    await expectInert('no answer from the formula service');
    await shot(page, 'n1-silent');

    // The engine answers "disabled" (the default arm): inert, no cue.
    await manual.answer(-1);
    await expect.poll(cue).not.toContain('dashed');
    await expect(button).toBeDisabled();
    await shot(page, 'n1-answered-disabled');

    // The engine answers "enabled": operable. A press switches to page 5 and
    // asks to write; cancelled, nothing is written.
    await manual.answer(0);
    await expect(button).toBeEnabled();
    expect(await cue()).not.toContain('dashed');
    await shot(page, 'n1-answered-enabled');
    await press(page, button);
    await expectPage(page, 'w-002', 5);
    await expect(dialog).toBeVisible();
    await page.getByTestId('canopy-write-decline').click();
    await expect(dialog).toHaveCount(0);
    expect(puts.count).toBe(0);

    // The engine is lost: inert again, with the cue and the hover.
    await clickTab(page, 'w-002', 7);
    await manual.lose();
    await expectInert(/connection lost/i);
    await shot(page, 'n1-lost');
  });

  test('cacalc_19: the stack follows camessagebutton_7/8, and keeps its page across a leave', async ({
    page,
  }) => {
    await open(page, 'tests', { writesOff: true });
    await clickTab(page, 'w-002', 10);
    await expectPage(page, 'w-897', 0);
    await press(page, node(page, 'w-894').getByRole('button'));
    await expectPage(page, 'w-897', 1);
    await shot(page, 'tests-stack-page1');
    await clickTab(page, 'w-002', 0);
    await clickTab(page, 'w-002', 10);
    await expectPage(page, 'w-897', 1);
    await press(page, node(page, 'w-892').getByRole('button'));
    await expectPage(page, 'w-897', 0);
  });

  test('masked menus offer only the states whose mask bit is set, and write them', async ({
    page,
  }) => {
    const { puts } = await open(page, 'tests');
    await clickTab(page, 'w-002', 2);
    await clickTab(page, 'w-516', 2);
    await expectOffered(page, 'w-605', [LABEL, ...MBBO]);
    // Bit 0 off (a loc:// write: no gate), then bit 3 off.
    await press(page, node(page, 'w-610').getByRole('button'));
    await press(page, node(page, 'w-613').getByRole('button'));
    const masked = MBBO.filter((_, i) => i !== 0 && i !== 3);
    await expectOffered(page, 'w-605', [LABEL, ...masked]);
    await expectOffered(page, 'w-607', masked);
    await offered(page, 'w-607');
    await shot(page, 'tests-masked-menu');
    await page.keyboard.press('Escape');
    // An offered state is written to the menu's channel, one write per choice.
    expect(puts.count).toBe(0);
    await choose(page, 'w-605', 'five');
    await page.getByTestId('canopy-write-confirm').click();
    await expect.poll(() => puts.writes.map((w) => w.pv)).toEqual(['ACM:TEST:MBBO']);
    expect(JSON.stringify(puts.writes[0]!.body)).toContain('"five"');
    await choose(page, 'w-607', 'two');
    await page.getByTestId('canopy-write-confirm').click();
    await expect.poll(() => puts.writes.length).toBe(2);
    expect(puts.writes[1]!.pv).toBe('ACM:TEST:MBBO');
    expect(JSON.stringify(puts.writes[1]!.body)).toContain('"two"');
  });
});

/** How the open list of dropdown `id` draws each item: text, colour, opacity, disabled. */
async function listLook(page: Page, id: string) {
  await press(page, node(page, id).getByRole('combobox'));
  const options = page.getByRole('option');
  await expect(options.first()).toBeVisible();
  const look = await options.evaluateAll((els) =>
    els.map((el) => {
      const text = (el.querySelector('.cds--list-box__menu-item__option') ?? el) as HTMLElement;
      const style = getComputedStyle(text);
      return {
        text: el.textContent ?? '',
        color: style.color,
        opacity: style.opacity,
        disabled: el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('disabled'),
      };
    })
  );
  await page.keyboard.press('Escape');
  return look;
}

// The grey of an open list's items is Carbon's secondary text colour, the
// same in a masked and an unmasked menu: only the current item takes the
// screen's foreground (dropdownColorStyle sets --cds-text-primary only).
test.describe('tests.ui open menu lists', () => {
  test('a masked menu draws its offered items as an unmasked menu draws its items', async ({
    page,
  }) => {
    await open(page, 'tests');
    await clickTab(page, 'w-002', 2);
    await clickTab(page, 'w-516', 2);
    // Bits 0 and 3 off: the masked menus offer the other 8 states, w-605 after its label.
    await press(page, node(page, 'w-610').getByRole('button'));
    await press(page, node(page, 'w-613').getByRole('button'));
    await expect.poll(async () => (await listLook(page, 'w-605')).length).toBe(9);
    // Each masked menu beside the unmasked one of the same size, colours and label.
    for (const [unmasked, masked, label] of [
      ['w-595', 'w-605', [LABEL]],
      ['w-604', 'w-607', []],
    ] as const) {
      const all = await listLook(page, unmasked);
      const offeredLook = await listLook(page, masked);
      expect(all.map((o) => o.text)).toEqual([...label, ...MBBO]);
      expect(offeredLook.map((o) => o.text)).toEqual([
        ...label,
        ...MBBO.filter((_, i) => i !== 0 && i !== 3),
      ]);
      const byText = new Map(all.map((o) => [o.text, o]));
      for (const item of offeredLook) {
        const twin = byText.get(item.text)!;
        expect(item.disabled, `${masked} ${item.text} disabled`).toBe(false);
        expect(
          { color: item.color, opacity: item.opacity },
          `${masked} ${item.text} drawn as ${unmasked} draws it`
        ).toEqual({ color: twin.color, opacity: twin.opacity });
      }
    }
    // The unmasked list open, beside tests-masked-menu.png.
    await press(page, node(page, 'w-595').getByRole('combobox'));
    await expect(page.getByRole('option').first()).toBeVisible();
    await shot(page, 'tests-unmasked-menu');
    await page.keyboard.press('Escape');
  });
});

// --- TST-CAQTDM-MAIN.ui ----------------------------------------------------

/**
 * How a hover label chip draws its background: the served scheme's
 * Background role (hover.tsx LABEL_BACKGROUND, resolveRoles.ts).
 */
async function labelBackground(page: Page): Promise<string> {
  const response = await page.request.get(`${PREFIX}config.json`);
  const config = (await response.json()) as { colorScheme?: unknown };
  const parsed =
    config.colorScheme == null ? canopyDefaultFlat : parseFlatScheme(config.colorScheme);
  if ('error' in parsed) throw new Error(`served colorScheme is invalid: ${parsed.error}`);
  return `var(--cr-${parsed.roles.indexOf('Background')}, #ffffff)`;
}

/** Whether two boxes share any area. */
function overlaps(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

test('MAIN catextentry_24/25/26: 1e9 is refused, 5 is written', async ({ page }) => {
  const { puts } = await open(page, 'Display/TST-CAQTDM-MAIN', { query: '?DEVICE=GM84' });
  await clickTab(page, 'w-002', 1);
  const message = page.locator('[data-canopy-field-message]');
  for (const [id, pv] of [
    ['w-172', 'GM84:LIMIT1-AO'],
    ['w-175', 'GM84:LIMIT2-AO'],
    ['w-178', 'GM84:LIMIT3-AO'],
  ] as const) {
    const input = node(page, id).locator('input');
    await input.fill('1e9');
    await input.press('Enter');
    await expect(message).toHaveText(/^Out of range/);
    await expect(input).toHaveAccessibleDescription(/^Out of range/);
    expect(puts.count).toBe(puts.writes.filter((w) => w.pv !== pv).length);
    // Drawn as a hover label, where there is free space: over none of the
    // 20 px entries' "Limit Properties" buttons nor any other control, in the
    // label's colour roles, never the entry's own fill.
    const m = (await message.boundingBox())!;
    for (const control of await page
      .locator('[data-node-id] :is(button, input, [role="combobox"], [role="radio"])')
      .all()) {
      const c = await control.boundingBox();
      if (c === null || c.width === 0) continue;
      expect(overlaps(m, c), `${id}: the message over ${await control.innerText()}`).toBe(false);
    }
    const chip = await message.evaluate((el) => (el as HTMLElement).style.background);
    expect(chip).toBe(await labelBackground(page));
    if (id === 'w-172') await shot(page, 'main-entry-refused');
    // It goes when the text changes, and when the field is left.
    await input.press('Backspace');
    await expect(message).toHaveCount(0);
    await input.press('Enter');
    await expect(message).toHaveCount(1);
    await input.press('Tab');
    await expect(message).toHaveCount(0);
    await input.fill('5');
    await input.press('Enter');
    await page.getByTestId('canopy-write-confirm').click();
    await expect.poll(() => puts.writes.filter((w) => w.pv === pv).length).toBe(1);
    expect(JSON.stringify(puts.writes.find((w) => w.pv === pv)!.body)).toContain('5');
  }
});

test('MAIN ranged choices offer only their state range', async ({ page }) => {
  await open(page, 'Display/TST-CAQTDM-MAIN', { query: '?DEVICE=GM84', writesOff: true });
  await clickTab(page, 'w-002', 7);
  // w-570: states 0..4 of an eight-state channel; w-571: states 0..1.
  await expect(node(page, 'w-570').getByRole('radio')).toHaveText(EIGHT.slice(0, 5));
  await expect(node(page, 'w-571').getByRole('radio')).toHaveText(EIGHT.slice(0, 2));
  await shot(page, 'main-ranged-choices');
});

// --- 3.4 converter fixtures -----------------------------------------------

test('write-denied: every page sender switches, the denied ones and the unknown pair alike', async ({
  page,
}) => {
  await open(page, 'pages-write-denied', { writesOff: true });
  await expectPage(page, 'w-007', 0);
  // A denied page sender still switches: the menu, the button, the choice.
  await choose(page, 'w-002', 'Two');
  await expectPage(page, 'w-007', 2);
  await clickTab(page, 'w-007', 0);
  await press(page, node(page, 'w-003').getByRole('button'));
  await expectPage(page, 'w-007', 2);
  await press(page, radio(page, 'w-004', 'One'));
  await expectPage(page, 'w-007', 1);
  await choose(page, 'w-005', 'Two');
  await expectPage(page, 'w-007', 2);
  await clickTab(page, 'w-007', 0);
  await press(page, node(page, 'w-006').getByRole('button'));
  await expectPage(page, 'w-007', 2);
  // With writes off nothing tried to write: no toast.
  await page.waitForTimeout(300);
  await expect(toasts(page)).toHaveCount(0);
  await shot(page, 'pages-write-denied');
});

test('computed calc: the formula page channel switches its stack when the operand changes', async ({
  page,
}) => {
  const { socket, engine } = await open(page, 'pages-calc-stack');
  await expectPage(page, 'w-003', 0);
  await expect(node(page, 'w-002')).toContainText('0');
  // The operand changes: the PV socket says so, and the (mocked) formula
  // engine evaluates f-001 = A over it.
  await engine.set('TEST:CALC:A', 1);
  await socket.send({
    type: 'diff',
    data: {
      'TEST:CALC:A': {
        pv: 'TEST:CALC:A',
        value: 1,
        valueKind: 'scalar',
        severity: 'NO_ALARM',
        tsNs: Date.now() * 1e6,
        connected: true,
        error: null,
      },
    },
  });
  await expectPage(page, 'w-003', 1);
  await expect(node(page, 'w-003')).toContainText('Stack page 1');
  await shot(page, 'pages-calc-stack');
});

test('double tab: by row and by column', async ({ page }) => {
  await open(page, 'pages-double-row-column', { writesOff: true });
  await press(page, radio(page, 'w-002', 'Bottom'));
  await expectPage(page, 'w-004', 2);
  await press(page, radio(page, 'w-003', 'Right'));
  await expectPage(page, 'w-004', 3);
  await press(page, radio(page, 'w-002', 'Top'));
  await expectPage(page, 'w-004', 1);
  await shot(page, 'pages-double-row-column');
});

test('guarded sender: the writable button and the computed one switch', async ({ page }) => {
  await open(page, 'pages-guarded-sender', { writesOff: true });
  // w-002 is inert until its enabled rule answers.
  await expect(node(page, 'w-002').getByRole('button')).toBeEnabled();
  await press(page, node(page, 'w-002').getByRole('button'));
  await expectPage(page, 'w-005', 1);
  await press(page, node(page, 'w-004').getByRole('button'));
  await expectPage(page, 'w-005', 0);
  await shot(page, 'pages-guarded-sender');
});

test('Channel-mode entry: accepts only inside the channel limits', async ({ page }) => {
  const { puts } = await open(page, 'writers-entry-channel');
  const input = node(page, 'w-002').locator('input');
  await input.fill('20');
  await input.press('Enter');
  await expect(node(page, 'w-002')).toContainText('Out of range: 0 to 10');
  await shot(page, 'writers-entry-channel-refused');
  expect(puts.count).toBe(0);
  await input.fill('5');
  await input.press('Enter');
  await page.getByTestId('canopy-write-confirm').click();
  await expect.poll(() => puts.count).toBe(1);
  expect(puts.writes[0].pv).toBe('TEST:WRITERS:ENTRY');
});

test('PV-masked menu: offers only the states of the mask bits', async ({ page }) => {
  await open(page, 'writers-menu-mask');
  await expectOffered(page, 'w-002', ['s0', 's2']);
  await offered(page, 'w-002');
  await shot(page, 'writers-menu-mask');
});

test('mixed slider: stated low, channel high', async ({ page }) => {
  await open(page, 'writers-slider-mixed');
  const slider = node(page, 'w-002').getByRole('slider').first();
  await expect(slider).toHaveAttribute('aria-valuemin', '-10');
  await expect(slider).toHaveAttribute('aria-valuemax', '50');
  await shot(page, 'writers-slider-mixed');
});
