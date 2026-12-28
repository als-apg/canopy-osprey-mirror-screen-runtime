// Rendered check of what a converted caQtDM screen needs from the host:
// hover text, hover displays, caReplaceMacro and the built-in and regex
// macros, on screens converted by the converter
// (fixtures/drafts/caqtdm-pages/, see fixtures/SOURCES.md):
//
// - tests.ui: hover text on the launcher's buttons and signals_1's spinboxes,
//   the Popup page's hover displays (w-207 at once, w-208 500 ms, w-209
//   2000 ms, all popup.ui), a visibility calc's rectangle (w-031), the
//   caRelatedDisplay page's replacemacro (w-641, NAME, wired to
//   loc://lineEdit / loc://lineEdit_2 / loc://canumeric_14) and
//   replacemacro_2 (w-642, NAME1, addsMissingMacro), its replaceMacro.ui
//   related display (w-639, NAME=${NAME}) and the macrotest.ui one (w-017,
//   TEST=12345), the internal Macros page (w-189, UIFILENAME).
// - replace-forms.ui: the list, channel-enum and typed forms of the chooser.
// - pydm-tooltip.ui: a PyDM toolTip.
//
// Two checks serve a screen changed in the test, never on disk: a
// replace-forms whose typed chooser does not reload, with the
// window-commands.ui Reload button added (no fixture has a chooser without
// reloadOnChange), and a popup.ui with a related-display button in it (the
// fixture popup holds only labels).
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
import type { MockChannel } from './hostFixture';
import { showHoverDetails } from './hoverDetailsFixture';
import { readRecord } from './recordFixture';
import { node, press } from './screenNodes';

test.describe.configure({ timeout: 60_000 });

// The workspace polls the manifest: a poll in flight at the end is no error.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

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

type IrNode = {
  id: string;
  type: string;
  props: Record<string, unknown>;
  geometry?: object;
  children?: IrNode[];
};
type IrScreen = { root: IrNode } & Record<string, unknown>;

function fixture(name: string): IrScreen {
  return JSON.parse(readFileSync(join(DRAFTS, FOLDER, `${name}.screen.json`), 'utf8')) as IrScreen;
}

function findNode(n: IrNode, id: string): IrNode | undefined {
  if (n.id === id) return n;
  for (const c of n.children ?? []) {
    const hit = findNode(c, id);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

const MODES = ['zero', 'one', 'two'];

/** What each machine channel these screens read holds. */
const CHANNELS: Record<string, MockChannel> = {
  // > 1, so tests.ui's caGraphics rectangle w-031 ({0} > 1) is shown.
  'ACM:COUNT:1': { value: 5, writable: false },
  'CHOOSER:mode': { value: 0, enumChoices: MODES, writable: true },
  'XY:READBACK': { value: 3, writable: false },
  'XY:SETPOINT': { value: 4, writable: true },
};

/**
 * A mocked Formula Engine (rules over machine channels go there in hare
 * mode): each subscribed spec evaluated over CHANNELS' values with its
 * `{token}`s substituted; syntax it does not speak answers 0.
 */
async function installFormulaEngine(page: Page): Promise<void> {
  type Spec = { expression?: string; bindings: Record<string, string> };
  const evaluate = (spec: Spec): number | boolean => {
    let expr = spec.expression ?? '{0}';
    for (const [token, pv] of Object.entries(spec.bindings)) {
      const v = CHANNELS[pv]?.value;
      expr = expr.split(`{${token}}`).join(String(typeof v === 'number' ? v : 0));
    }
    const conditional = /^(.*) if \((.*)\) else \((.*)\)$/.exec(expr);
    if (conditional) expr = `(${conditional[2]}) ? (${conditional[1]}) : (${conditional[3]})`;
    expr = expr.replace(/\band\b/g, '&&').replace(/\bor\b/g, '||');
    try {
      return new Function(`return (${expr});`)() as number | boolean;
    } catch {
      return 0;
    }
  };
  let next = 0;
  await page.routeWebSocket(/\/formula-engine\//, (ws) => {
    ws.onMessage((message) => {
      const msg = JSON.parse(String(message)) as { type?: string; spec?: Spec };
      if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
      else if (msg.type === 'subscribe' && msg.spec) {
        const id = `s${(next += 1)}`;
        ws.send(JSON.stringify({ type: 'subscribed', id }));
        ws.send(
          JSON.stringify({
            type: 'result',
            id,
            data: {
              kind: 'scalar',
              scalar: {
                tsNs: Date.now() * 1e6,
                value: evaluate(msg.spec),
                severity: 'NO_ALARM',
                inputsUsed: {},
              },
            },
          })
        );
      }
    });
  });
}

interface OpenOpts {
  /** The URL's query, macros and theme, e.g. `?NAME=ok`. */
  query?: string;
  /** Start with hover details shown. */
  details?: boolean;
  /** Open the standalone screen page (`/s/`) instead of the workspace. */
  standalone?: boolean;
  /** Whether a write asks first; default true. */
  confirmWrites?: boolean;
  /** Serve these screens changed: file stem -> change. */
  patch?: Record<string, (screen: IrScreen) => void>;
}

interface Opened {
  /** How many times each screen's document was fetched (stem -> count). */
  fetches: Map<string, number>;
}

/** Opens drafts/caqtdm-pages/<id> in hare mode in the workspace. */
async function open(page: Page, id: string, opts: OpenOpts = {}): Promise<Opened> {
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    await route.fulfill({
      response,
      json: { ...manifest, screens: [...manifest.screens, ...ENTRIES] },
    });
  });
  for (const [stem, change] of Object.entries(opts.patch ?? {})) {
    await page.route(`**/${FOLDER}/${stem}.screen.json*`, async (route) => {
      const screen = fixture(stem);
      change(screen);
      await route.fulfill({ json: screen });
    });
  }
  const fetches = new Map<string, number>();
  page.on('request', (request) => {
    const m = /\/caqtdm-pages\/(.+)\.screen\.json/.exec(new URL(request.url()).pathname);
    if (m) fetches.set(m[1]!, (fetches.get(m[1]!) ?? 0) + 1);
  });
  if (opts.details) await showHoverDetails(page);
  await installFormulaEngine(page);
  await installHareMock(page, { channels: CHANNELS, confirmWrites: opts.confirmWrites });
  await installPvWriteRoute(page);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(
    `${PREFIX}${opts.standalone ? 's' : 'embed'}/drafts/${FOLDER}/${id}${opts.query ?? ''}`
  );
  await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
  await expect(page.locator('[data-pv-state="connecting"]')).toHaveCount(0);
  return { fetches };
}

const chip = (page: Page): Locator => page.locator('[data-canopy-hover-label]');
const hoverScreen = (page: Page): Locator => page.locator('[data-canopy-hover-display]');
const chooser = (page: Page, id: string): Locator =>
  node(page, id).locator('.canopy-macro-chooser');

/** Moves the pointer onto the centre of `target` (offset by dx, dy). */
async function hover(page: Page, target: Locator, dx = 0, dy = 0): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy);
}

/** Moves the pointer off every widget, to the page's bottom-right corner. */
async function leave(page: Page): Promise<void> {
  await page.mouse.move(1390, 990);
}

/** The shown page of the tab container `id` (its selected header). */
async function shownPage(page: Page, id: string): Promise<number> {
  return node(page, id).evaluate((el) => {
    const pages = el.querySelector('[data-tab-pages]');
    if (pages === null) return -1;
    const tabs = [...pages.querySelectorAll(':scope > [data-tab-bar] [role="tab"]')];
    return tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
  });
}

async function clickTab(page: Page, id: string, index: number): Promise<void> {
  await node(page, id)
    .locator('[data-tab-pages]')
    .first()
    .locator(':scope > [data-tab-bar] [role="tab"]')
    .nth(index)
    .click();
  await expect.poll(() => shownPage(page, id)).toBe(index);
}

/** tests.ui: root tabs w-002 > graphics (0) > w-004 page `sub`. */
async function graphicsPage(page: Page, sub: number): Promise<void> {
  await clickTab(page, 'w-002', 0);
  await clickTab(page, 'w-004', sub);
}

/** tests.ui: root tabs w-002 > controllers (2) > w-516 caRelatedDisplay (4). */
async function relatedPage(page: Page): Promise<void> {
  await clickTab(page, 'w-002', 2);
  await clickTab(page, 'w-516', 4);
}

/**
 * relatedPage once the reload whose request was seen is drawn. The tabs start
 * over twice: with the new macros at once, and when the document arrives. The
 * loading bar runs until then.
 */
async function relatedPageAfterReload(page: Page): Promise<void> {
  await expect(page.locator('.viewer-page__loading')).toHaveCount(0);
  await relatedPage(page);
}

/** Waits a settle window, then says how often `stem` was fetched. */
async function fetchedAfterSettle(page: Page, opened: Opened, stem: string): Promise<number> {
  await page.waitForTimeout(1500);
  return opened.fetches.get(stem) ?? 0;
}

/** Types `text` into the text entry of node `id` and commits it with Enter. */
async function typeInto(page: Page, id: string, text: string): Promise<void> {
  const input = node(page, id).locator('input').first();
  await press(page, input);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

/**
 * Types `text` into the digit wheel of node `id`: a real double-click on a digit cell opens
 * its typed entry, and Enter commits it.
 */
async function typeIntoWheel(page: Page, id: string, text: string): Promise<void> {
  const cell = node(page, id).locator('[data-digit]').first();
  await cell.scrollIntoViewIfNeeded();
  const box = (await cell.boundingBox())!;
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(node(page, id).getByRole('textbox', { name: 'Type a value' })).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

// --- hover text ---------------------------------------------------------------

test.describe('hover text', () => {
  test('a channel-showing widget names its channel while hover details show', async ({ page }) => {
    await open(page, 'replace-forms', { details: true });
    await hover(page, node(page, 'w-005'));
    await expect(chip(page)).toHaveText('loc://indexNumeric');
  });

  test('without hover details a channel-only widget shows no chip', async ({ page }) => {
    await open(page, 'replace-forms');
    await hover(page, node(page, 'w-005'));
    await page.waitForTimeout(500);
    await expect(chip(page)).toHaveCount(0);
  });

  test('"name" then the tip while hover details show', async ({ page }) => {
    await open(page, 'tests', { details: true });
    await clickTab(page, 'w-002', 3);
    await hover(page, node(page, 'w-826'));
    await expect(chip(page)).toHaveText('loc://myDouble3: automatically incremented by clock');
  });

  test('the tip alone with hover details off', async ({ page }) => {
    await open(page, 'tests');
    await clickTab(page, 'w-002', 10);
    await hover(page, node(page, 'w-894'));
    await expect(chip(page)).toHaveText('will show second tab of stacked widget');
  });

  test('a PyDM toolTip shows with its macro expanded', async ({ page }) => {
    await open(page, 'pydm-tooltip', { query: '?PREFIX=XY' });
    await hover(page, node(page, 'w-002'));
    await expect(chip(page)).toHaveText('Readback of XY');
  });

  test("a visibility calc's widget names the calc's channels", async ({ page }) => {
    await open(page, 'tests', { details: true });
    await graphicsPage(page, 1);
    const rect = node(page, 'w-031');
    await expect(rect).toBeVisible();
    await hover(page, rect);
    await expect(chip(page)).toContainText('ACM:COUNT:1');
  });
});

// --- hover displays ------------------------------------------------------------

test.describe('hover displays (tests.ui Popup page)', () => {
  test('without a delay it opens at once, follows the pointer, closes on leave', async ({
    page,
  }) => {
    await open(page, 'tests');
    await graphicsPage(page, 12);
    await hover(page, node(page, 'w-207'), -20, -10);
    await expect(hoverScreen(page)).toHaveCount(1, { timeout: 400 });
    // popup.ui with DEVICE=ACM:COUNT:1: its first label reads that channel.
    await expect(hoverScreen(page).locator('[data-node-id="w-002"]')).toContainText('5');
    const before = (await hoverScreen(page).boundingBox())!;
    await hover(page, node(page, 'w-207'), 20, 10);
    await expect
      .poll(async () => {
        const after = (await hoverScreen(page).boundingBox())!;
        return [after.x - before.x, after.y - before.y];
      })
      .toEqual([40, 20]);
    await leave(page);
    await expect(hoverScreen(page)).toHaveCount(0);
  });

  test('the screen record holds the open display and is valid', async ({ page }) => {
    await open(page, 'tests');
    await graphicsPage(page, 12);
    const inDisplay = async () => {
      const { widgets } = await readRecord(page);
      expect(
        widgets.map((w) => w.key),
        'the record lists the node the display belongs to'
      ).toContain('#w-207');
      return widgets.filter((w) => w.key.startsWith('/hover:w-207#'));
    };
    expect(await inDisplay()).toEqual([]);
    await hover(page, node(page, 'w-207'));
    await expect(hoverScreen(page).locator('[data-node-id="w-002"]')).toContainText('5');
    const label = (await inDisplay()).find((w) => w.nodeId === 'w-002');
    expect(label?.channels.map((c) => c.name)).toContain('ACM:COUNT:1');
    await leave(page);
    await expect(hoverScreen(page)).toHaveCount(0);
    expect(await inDisplay()).toEqual([]);
  });

  test('with a delay it opens only after the delay, and leaving first opens nothing', async ({
    page,
  }) => {
    await open(page, 'tests');
    await graphicsPage(page, 12);
    await hover(page, node(page, 'w-209'));
    await page.waitForTimeout(1200);
    await expect(hoverScreen(page)).toHaveCount(0);
    await expect(hoverScreen(page)).toHaveCount(1, { timeout: 2500 });
    await leave(page);
    await expect(hoverScreen(page)).toHaveCount(0);

    // Off again before the 2000 ms pass: nothing opens.
    await hover(page, node(page, 'w-209'));
    await page.waitForTimeout(800);
    await leave(page);
    await page.waitForTimeout(2000);
    await expect(hoverScreen(page)).toHaveCount(0);
  });

  test('under the dark theme it draws #efefef, and a button in it does nothing', async ({
    page,
  }) => {
    const button = findNode(fixture('window-commands').root, 'w-005')!;
    const opened = await open(page, 'tests', {
      query: '?theme=dark',
      patch: {
        // popup.ui with a related-display button over its whole canvas.
        popup: (screen) => {
          screen.root.children!.push({
            ...button,
            id: 'w-900',
            type: 'related-display-button',
            props: {
              label: 'Open',
              file: 'replaceMacro.screen.json',
              actions: [
                { type: 'open_display', file: 'replaceMacro.screen.json', target: 'window' },
              ],
            },
            geometry: { x: 0, y: 0, width: 191, height: 75 },
          } as IrNode);
        },
      },
    });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await graphicsPage(page, 12);
    const url = page.url();
    await hover(page, node(page, 'w-207'));
    const root = hoverScreen(page).locator('[data-testid="hover-display-screen"]');
    await expect(root).toHaveCSS('background-color', 'rgb(239, 239, 239)');
    await expect(root).toHaveAttribute('data-theme', 'light');
    // The button is drawn in it, but nothing under the pointer is ever it:
    // the display takes no pointer input.
    const inside = root.locator('[data-node-id="w-900"]');
    await expect(inside).toBeVisible();
    const box = (await inside.boundingBox())!;
    const hit = await page.evaluate(
      ([x, y]) =>
        document.elementFromPoint(x!, y!)?.closest('[data-canopy-hover-display]') !== null,
      [box.x + box.width / 2, box.y + box.height / 2]
    );
    expect(hit).toBe(false);
    // The hit test above is the load-bearing proof. The press below is a
    // corroborating check only: a press there reaches the page under it, never
    // the button, so nothing opens.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(800);
    expect(page.context().pages()).toHaveLength(1);
    expect(page.url()).toBe(url);
    expect(opened.fetches.get('replaceMacro') ?? 0).toBe(0);
  });
});

// --- caReplaceMacro -------------------------------------------------------------

test.describe('caReplaceMacro on tests.ui', () => {
  test('replacemacro: choosing `hello again` reloads once, back at the start page, URL unchanged', async ({
    page,
  }) => {
    const opened = await open(page, 'tests', { query: '?NAME=ok' });
    expect(await fetchedAfterSettle(page, opened, 'tests')).toBe(1);
    const startPage = await shownPage(page, 'w-002');
    await relatedPage(page);
    expect(startPage).not.toBe(2);
    await expect(node(page, 'w-640')).toHaveText('ok');
    await expect(chooser(page, 'w-641')).toHaveValue(/\d/);
    const url = page.url();

    await chooser(page, 'w-641').selectOption({ label: 'hello again' });
    await expect.poll(() => opened.fetches.get('tests')).toBe(2);
    await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
    // A reload starts the screen over: the root tabs are back at their start page.
    await expect.poll(() => shownPage(page, 'w-002')).toBe(startPage);
    expect(await fetchedAfterSettle(page, opened, 'tests')).toBe(2);
    expect(page.url()).toBe(url);
    await relatedPage(page);
    await expect(node(page, 'w-640')).toHaveText('hello again');
    await expect(chooser(page, 'w-641').locator('option:checked')).toHaveText('hello again');

    // A browser refresh drops the replaced value.
    await page.reload();
    await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
    await relatedPage(page);
    await expect(node(page, 'w-640')).toHaveText('ok');
  });

  test('the related display sees the replaced value `hello`', async ({ page }) => {
    const opened = await open(page, 'tests', { query: '?NAME=ok' });
    await relatedPage(page);
    await chooser(page, 'w-641').selectOption({ label: 'hello' });
    await expect.poll(() => opened.fetches.get('tests')).toBe(2);
    await relatedPageAfterReload(page);
    await expect(node(page, 'w-640')).toHaveText('hello');
    await press(page, node(page, 'w-639'));
    const shown = page.locator('[data-screen-id="replaceMacro"]').last();
    await expect(shown.locator('[data-node-id="w-002"]')).toHaveText('hello');
    await expect.poll(() => opened.fetches.get('replaceMacro') ?? 0).toBeGreaterThan(0);
  });

  test('a related display opened with `hello again` shows the URL intake refusal', async ({
    page,
  }) => {
    // On a screen page the display opens in a window, whose page refuses the macros.
    const opened = await open(page, 'tests', { query: '?NAME=ok', standalone: true });
    await relatedPage(page);
    await chooser(page, 'w-641').selectOption({ label: 'hello again' });
    await expect.poll(() => opened.fetches.get('tests')).toBe(2);
    await relatedPageAfterReload(page);
    await expect(node(page, 'w-640')).toHaveText('hello again');
    const [popup] = await Promise.all([
      page.context().waitForEvent('page'),
      press(page, node(page, 'w-639')),
    ]);
    await expect(popup.getByText('Macro value not accepted')).toBeVisible();
    await expect(popup.getByText(/NAME: at most 64 printable characters, no spaces/)).toBeVisible();
    // The refused page never draws the screen.
    await expect(popup.locator('[data-screen-id="replaceMacro"]')).toHaveCount(0);
  });

  // The workspace (/embed/) surfaces the same refusal as the standalone page,
  // and opens no tab for the refused display.
  test('in the workspace, a related display with `hello again` shows the URL intake refusal', async ({
    page,
  }) => {
    const opened = await open(page, 'tests', { query: '?NAME=ok' });
    await relatedPage(page);
    await chooser(page, 'w-641').selectOption({ label: 'hello again' });
    await expect.poll(() => opened.fetches.get('tests')).toBe(2);
    await relatedPageAfterReload(page);
    await press(page, node(page, 'w-639'));
    await expect(page.getByText('Macro value not accepted')).toBeVisible({ timeout: 3000 });
    await expect(page.getByText(/NAME: at most 64 printable characters, no spaces/)).toBeVisible();
    // No tab opens for the refused display.
    await expect(page.locator('[data-screen-id="replaceMacro"]')).toHaveCount(0);
  });

  test('the wired name line edit renames the key without a reload', async ({ page }) => {
    const opened = await open(page, 'tests', { query: '?NAME=ok' });
    await relatedPage(page);
    await expect(chooser(page, 'w-641')).toHaveAttribute('aria-label', 'Value of NAME');
    // The name edit (loc://lineEdit) sets the key to OTHER and never reloads.
    await typeInto(page, 'w-644', 'OTHER');
    await expect(chooser(page, 'w-641')).toHaveAttribute('aria-label', 'Value of OTHER');
    expect(await fetchedAfterSettle(page, opened, 'tests')).toBe(1);
    // OTHER was not passed and w-641 does not add it: nothing to replace, so
    // it is framed and offers no choice (caQtDM reloads the window unchanged,
    // replacemacro.h:150-155, caqtdm_lib.cpp:1312-1351). NAME keeps `ok`.
    await expect(chooser(page, 'w-641')).toBeDisabled();
    await expect(node(page, 'w-641')).toHaveAttribute(
      'title',
      'Nothing to replace here: the screen has no macro OTHER'
    );
    expect(await fetchedAfterSettle(page, opened, 'tests')).toBe(1);
    await expect(node(page, 'w-640')).toHaveText('ok');
  });

  test('the wired value line edit chooses and reloads', async ({ page }) => {
    const opened = await open(page, 'tests', { query: '?NAME=ok' });
    await relatedPage(page);
    // The value edit (loc://lineEdit_2) chooses `hello` and reloads.
    await typeInto(page, 'w-645', 'hello');
    await expect.poll(() => opened.fetches.get('tests')).toBe(2);
    await relatedPageAfterReload(page);
    await expect(node(page, 'w-640')).toHaveText('hello');
  });

  test('a value set through the wired index channel chooses that entry', async ({ page }) => {
    const opened = await open(page, 'tests', { query: '?NAME=ok' });
    await relatedPage(page);
    // loc://canumeric_14 (w-643) = 1 selects choices[1], `hello`.
    await typeIntoWheel(page, 'w-643', '1');
    await expect.poll(() => opened.fetches.get('tests')).toBe(2);
    await relatedPageAfterReload(page);
    await expect(node(page, 'w-640')).toHaveText('hello');
  });

  test('replacemacro_2 adds NAME1, which the caller did not pass; replacemacro does not add NAME', async ({
    page,
  }) => {
    const opened = await open(page, 'tests');
    await relatedPage(page);
    // NAME was not passed and w-641 does not add a missing macro: framed,
    // no choice, no reload.
    await expect(chooser(page, 'w-641')).toBeDisabled();
    await expect(node(page, 'w-641').locator(':scope > [data-canopy-read-only]')).toHaveCount(1);
    expect(await fetchedAfterSettle(page, opened, 'tests')).toBe(1);
    // NAME1 was not passed either, but w-642 adds it.
    await chooser(page, 'w-642').selectOption({ label: 'test2' });
    await expect.poll(() => opened.fetches.get('tests')).toBe(2);
    await relatedPageAfterReload(page);
    await expect(chooser(page, 'w-642').locator('option:checked')).toHaveText('test2');
    await expect(node(page, 'w-640')).toHaveText('$(NAME)');
  });

  test('the screen with the wired empty line edits starts without reloading', async ({ page }) => {
    const opened = await open(page, 'tests');
    await relatedPage(page);
    expect(await fetchedAfterSettle(page, opened, 'tests')).toBe(1);
    await expect(chooser(page, 'w-641').locator('option:checked')).toHaveText('');
  });
});

test.describe('caReplaceMacro forms (replace-forms.ui)', () => {
  test('list: the value channel (init `hello again`) is no choice; a typed value is', async ({
    page,
  }) => {
    const opened = await open(page, 'replace-forms', { query: '?NAME=ok' });
    expect(await fetchedAfterSettle(page, opened, 'replace-forms')).toBe(1);
    await expect(chooser(page, 'w-002').locator('option:checked')).toHaveText('ok');
    await typeInto(page, 'w-006', 'hello once more');
    await expect.poll(() => opened.fetches.get('replace-forms')).toBe(2);
    await expect(chooser(page, 'w-002').locator('option:checked')).toHaveText('hello once more');
  });

  test('list: the screen record says what the box shows of the value channel', async ({ page }) => {
    const opened = await open(page, 'replace-forms');
    const shown = async () => {
      const widget = (await readRecord(page)).widgets.find((w) => w.key === '#w-002');
      return widget?.channels.find((c) => c.prop === 'valueChannel')?.display;
    };
    await expect(chooser(page, 'w-002').locator('option:checked')).toHaveText('');
    await expect.poll(shown).toBe('');
    await typeInto(page, 'w-006', 'hello once more');
    // The screen has no NAME, so nothing reloads; the box follows the channel.
    await expect(chooser(page, 'w-002').locator('option:checked')).toHaveText('hello once more');
    await expect.poll(shown).toBe('hello once more');
    expect(opened.fetches.get('replace-forms')).toBe(1);
  });

  test('list: after a reload with a replaced macro the screen record starts anew', async ({
    page,
  }) => {
    await open(page, 'replace-forms', {
      query: '?NAME=ok',
      patch: {
        'replace-forms': (screen) => {
          const entry = (id: string, pv: string, y: number): IrNode => ({
            id,
            type: 'pv-text-input',
            props: { pv },
            geometry: { x: 10, y, width: 100, height: 25 },
          });
          screen.root.children!.push(
            entry('e2e-named', 'NAMED:$(NAME)', 200),
            entry('e2e-set', 'XY:SETPOINT', 230)
          );
        },
      },
    });
    const names = async () => {
      const { widgets } = await readRecord(page);
      return widgets.find((w) => w.key === '#e2e-named')?.channels.map((c) => c.name);
    };
    const write = async (text: string) => {
      await typeInto(page, 'e2e-set', text);
      await page.getByTestId('canopy-write-confirm').click();
      await expect.poll(async () => (await readRecord(page)).writes.length).toBe(1);
    };
    await write('7');
    const before = await readRecord(page);
    expect(before.screen.macros).toEqual({ NAME: 'ok' });
    expect(await names()).toEqual(['NAMED:ok']);

    await chooser(page, 'w-002').selectOption({ label: 'hello' });
    await expect.poll(names).toEqual(['NAMED:hello']);
    const after = await readRecord(page);
    expect(after.screen.macros).toEqual({ NAME: 'hello' });
    expect(Date.parse(after.openedAt)).toBeGreaterThan(Date.parse(before.openedAt));
    expect(after.writes).toEqual([]);
    expect(new URL(page.url()).searchParams.get('NAME'), 'the address keeps its macro').toBe('ok');

    await write('8');
    expect((await readRecord(page)).writes.map((w) => Number(w.new))).toEqual([8]);
  });

  test('a button that reloads the screen and then writes: the record lists that write', async ({
    page,
  }) => {
    const button = (id: string, y: number, actions: object[]): IrNode => ({
      id,
      type: 'regular-button',
      props: { label: id, actions },
      geometry: { x: 10, y, width: 120, height: 25 },
    });
    const write = (value: number) => ({ type: 'write_pv', pvName: 'XY:SETPOINT', value });
    await open(page, 'replace-forms', {
      confirmWrites: false,
      patch: {
        'replace-forms': (screen) => {
          screen.root.children!.push(
            button('e2e-write', 200, [write(7)]),
            button('e2e-reload-write', 230, [{ type: 'reload_display' }, write(8)])
          );
        },
      },
    });
    const written = async () => (await readRecord(page)).writes.map((w) => Number(w.new));
    const { openedAt } = await readRecord(page);
    await press(page, node(page, 'e2e-write'));
    await expect.poll(written).toEqual([7]);
    await press(page, node(page, 'e2e-reload-write'));
    await expect.poll(async () => (await readRecord(page)).openedAt).not.toBe(openedAt);
    await expect.poll(written).toEqual([8]);
  });

  test('channel-enum: an enum state chosen reloads with its name', async ({ page }) => {
    const opened = await open(page, 'replace-forms');
    const select = chooser(page, 'w-003');
    await expect(select.locator('option')).toHaveText(['', ...MODES]);
    await select.selectOption({ label: 'two' });
    await expect.poll(() => opened.fetches.get('replace-forms')).toBe(2);
    await expect(chooser(page, 'w-003').locator('option:checked')).toHaveText('two');
  });

  test('channel-enum: enum state 0 is stored without a reload', async ({ page }) => {
    // The chooser contract reloads only for an entry index above 0; enum
    // state 0 is entry 0. The stored value shows at the next reload. Not
    // confirmed against caQtDM's replacemacro.cpp.
    const opened = await open(page, 'replace-forms', {
      patch: {
        'replace-forms': (screen) => {
          screen.root.children!.push(reloadButton());
        },
      },
    });
    await chooser(page, 'w-003').selectOption({ label: 'zero' });
    expect(await fetchedAfterSettle(page, opened, 'replace-forms')).toBe(1);
    await press(page, node(page, 'w-900'));
    await expect.poll(() => opened.fetches.get('replace-forms')).toBe(2);
    await expect(chooser(page, 'w-003').locator('option:checked')).toHaveText('zero');
  });

  test('typed: Enter reloads with the typed value', async ({ page }) => {
    const opened = await open(page, 'replace-forms', { query: '?DEV=a1' });
    await expect(chooser(page, 'w-004')).toHaveValue('a1');
    await press(page, chooser(page, 'w-004'));
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('b2');
    expect(await fetchedAfterSettle(page, opened, 'replace-forms')).toBe(1);
    await page.keyboard.press('Enter');
    await expect.poll(() => opened.fetches.get('replace-forms')).toBe(2);
    await expect(chooser(page, 'w-004')).toHaveValue('b2');
  });

  test('without reloadOnChange the choice waits; a Reload button carries it', async ({ page }) => {
    const opened = await open(page, 'replace-forms', {
      query: '?DEV=a1',
      patch: {
        'replace-forms': (screen) => {
          findNode(screen.root, 'w-004')!.props.reloadOnChange = false;
          screen.root.children!.push(reloadButton());
        },
      },
    });
    await press(page, chooser(page, 'w-004'));
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('c3');
    await page.keyboard.press('Enter');
    expect(await fetchedAfterSettle(page, opened, 'replace-forms')).toBe(1);
    await press(page, node(page, 'w-900'));
    await expect.poll(() => opened.fetches.get('replace-forms')).toBe(2);
    await expect(chooser(page, 'w-004')).toHaveValue('c3');
  });
});

/** window-commands.ui's Reload button, placed in replace-forms' free corner. */
function reloadButton(): IrNode {
  const button = findNode(fixture('window-commands').root, 'w-005')!;
  return { ...button, id: 'w-900', geometry: { x: 10, y: 160, width: 84, height: 26 } } as IrNode;
}

// --- built-in and regex macros ---------------------------------------------------

test.describe('built-in and regex macros', () => {
  test('tests.ui: UIFILENAME is the screen file name', async ({ page }) => {
    await open(page, 'tests');
    await graphicsPage(page, 11);
    await expect(node(page, 'w-189')).toHaveText('tests.ui');
  });

  test('macrotest.ui, opened from tests.ui with TEST=12345: its regex macros', async ({ page }) => {
    await open(page, 'tests');
    await graphicsPage(page, 0);
    await press(page, node(page, 'w-017'));
    const screen = page.locator('[data-screen-id="macrotest"]').last();
    await expect(screen).toBeVisible();
    // Each computed label (left) against the text the author wrote beside it (right).
    for (const [computed, expected] of [
      ['w-021', 'A45'], // ([1,2]+)([3]) -> A
      ['w-054', 'A1245'], // ([1,2]+)([3]) -> A\1
      ['w-014', 'A345'], // ([1,2]+)([3]) -> A\2
    ] as const) {
      await expect(screen.locator(`[data-node-id="${computed}"]`)).toHaveText(expected);
    }
  });
});
