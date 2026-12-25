// What a caQtDM screen asks of its host, checked in the browser on converted
// screens (fixtures/drafts/caqtdm-pages, see fixtures/SOURCES.md):
//
// - tests.ui's window buttons: Exit closes the hosting tab, Reload resets the
//   screen (its pages, staged values and local channels; on a screen page and
//   inside a workspace tile), Print prints it, and "maximize window"
//   maximizes the tile.
// - Calc values: a caCalc's initialValue holds while no answer of any kind
//   has come, past the formula start window (softpv-initial-value), and goes
//   when the engine says its input is not available; a declared
//   local channel's initial value shows while its declaring widget is undrawn;
//   a `%P` calc lowered by the converter answers in the page (myPython3).
// - A lost calc input means "no current result": a
//   caCalc whose input drops after its first answer shows the disconnected
//   cue, not its initialValue; a frame under a visibility calc that lost an
//   input is drawn as an outline only, its buttons not drawn (ND-106), and is
//   shown again, operable, when the input returns; a button whose
//   disableChannel `enabled` rule lost an input is inert. In live
//   mode the input drop is the engine's `formula_input_missing` error frame
//   for the subscriptions reading that input (formulaEngineMock), never a 0;
//   in fixture mode the page's own evaluator sees the input disconnected.
// - The light canvas under the dark viewer theme: tests.ui's stylesheet
//   background wins over the window colour, a coloured frame behind a
//   caInclude still shows through the embed, the embed is light, a text
//   input draws light, and a Phoebus screen is unchanged.
//
// A failure here is a product defect to report, never an assertion to loosen.

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute, sendUpdate } from './hostFixture';
import type { MachineSocket, MockChannel } from './hostFixture';
import { installManualEngine } from './formulaEngineMock';
import type { ManualEngine } from './formulaEngineMock';
import {
  dockLayout,
  layoutKeys,
  overlayItem,
  seedDock,
  seedTabs,
  showingKeys,
} from './dockHelpers';
import type { Layout } from './dockHelpers';
import { cueOutline, expectVisibilityOutline } from './cue';
import { press } from './screenNodes';

test.describe.configure({ timeout: 90_000 });

const PREFIX = '/x/y/';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const DRAFTS = join(HERE, 'fixtures', 'drafts');
const FOLDER = 'caqtdm-pages';
const TESTS = `drafts/${FOLDER}/tests`;
const OTHER = 'drafts/e2e-panel';

/** The first arm of every rule here (the condition holds). */
const SAYS_FIRST = 0;
const NO_ANSWER = 'no answer from the formula service';
const INPUT_MISSING = /formula_input_missing/;

type Puts = { count: number; writes: { pv: string; body: unknown }[] };

// --- helpers -------------------------------------------------------------------

/** The caqtdm-pages screens as drafts manifest entries (the folder is not in the manifest). */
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

async function routeManifest(page: Page): Promise<void> {
  const entries = folderEntries();
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    await route.fulfill({
      response,
      json: { ...manifest, screens: [...manifest.screens, ...entries] },
    });
  });
}

const within = (page: Page, scope?: Locator): Page | Locator => scope ?? page;

const node = (page: Page, id: string, scope?: Locator): Locator =>
  within(page, scope).locator(`[data-node-id="${id}"]`).first();

/** The page tabs of tabs widget `id`. */
const tabsOf = (page: Page, id: string, scope?: Locator): Locator =>
  node(page, id, scope)
    .locator('[data-tab-pages]')
    .first()
    .locator(':scope > [data-tab-bar] [role="tab"]');

async function clickTab(page: Page, id: string, index: number, scope?: Locator): Promise<void> {
  const tab = tabsOf(page, id, scope).nth(index);
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

async function expectTab(page: Page, id: string, index: number, scope?: Locator): Promise<void> {
  await expect(tabsOf(page, id, scope).nth(index)).toHaveAttribute('aria-selected', 'true');
}

/** The index of the selected page of tabs widget `id`. */
async function selectedTab(page: Page, id: string, scope?: Locator): Promise<number> {
  await expect(tabsOf(page, id, scope).first()).toBeVisible();
  return tabsOf(page, id, scope).evaluateAll((tabs) =>
    tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true')
  );
}

/** tests.ui's "monitors" page (1) of the root tabs, where the calc pages are. */
const toMonitors = (page: Page, scope?: Locator) => clickTab(page, 'w-002', 1, scope);

async function shot(page: Page, name: string) {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

/** A writer that is shown and inert: aria-disabled, the dashed cue, `reason` as its hover. */
async function expectWriterInert(wrap: Locator, reason: string | RegExp) {
  await expect(wrap).toBeVisible();
  await expect(wrap).toHaveAttribute('aria-disabled', 'true');
  await expect(wrap).toHaveAttribute('title', reason);
  expect(await cueOutline(wrap)).toContain('dashed');
}

/** A press on `control` opens no dialog and writes nothing. */
async function expectPressWritesNothing(page: Page, control: Locator, puts: Puts) {
  await press(page, control);
  await page.waitForTimeout(300);
  await expect(page.getByTestId('canopy-write-confirm')).toHaveCount(0);
  expect(puts.count).toBe(0);
}

/** The hare frame saying channel `pv` is disconnected. */
function disconnect(socket: MachineSocket, pv: string): Promise<void> {
  return socket.send({
    type: 'diff',
    data: {
      [pv]: {
        pv,
        value: 0,
        valueKind: 'scalar',
        severity: 'INVALID',
        tsNs: Date.now() * 1e6,
        connected: false,
        error: null,
      },
    },
  }) as Promise<void>;
}

/** Opens tests.ui in the workspace (mock PV mode, every formula in the page). */
async function openTests(page: Page, theme: 'light' | 'dark' = 'light'): Promise<Locator> {
  await routeManifest(page);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`${PREFIX}embed/${TESTS}?theme=${theme}`);
  const root = page.locator('[data-testid="screen-root"]').first();
  await expect(root).toBeVisible();
  return root;
}

// --- window commands -----------------------------------------------------------

/** Replaces window.print with a recorder: each call notes the elements marked for printing. */
async function stubPrint(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __printed: string[][] };
    w.__printed = [];
    window.print = () => {
      w.__printed.push(
        [...document.querySelectorAll('[data-printing="true"]')].map(
          (el) => el.getAttribute('data-testid') ?? el.getAttribute('data-tab-key') ?? el.tagName
        )
      );
    };
  });
}

const printed = (page: Page) =>
  page.evaluate(() => (window as unknown as { __printed: string[][] }).__printed);

test('tests.ui Print prints the screen once, marked while it prints', async ({ page }) => {
  await stubPrint(page);
  await openTests(page);
  await clickTab(page, 'w-002', 3);
  await press(page, node(page, 'w-832').getByRole('button', { name: 'Print' }));
  await expect.poll(() => printed(page)).toHaveLength(1);
  const [marks] = await printed(page);
  expect(marks!.length, 'an element is marked for printing during the call').toBeGreaterThan(0);
  await expect(page.locator('[data-printing="true"]')).toHaveCount(0);
});

test('tests.ui Exit closes the hosting workspace tab', async ({ page }) => {
  await seedTabs(page, { keys: [TESTS, OTHER], active: TESTS });
  await openTests(page);
  await expect
    .poll(async () => layoutKeys(await dockLayout(page)).sort())
    .toEqual([OTHER, TESTS].sort());
  await clickTab(page, 'w-002', 3);
  await press(page, node(page, 'w-825').getByRole('button', { name: 'Exit' }));
  await expect.poll(async () => layoutKeys(await dockLayout(page))).toEqual([OTHER]);
  await expect.poll(() => showingKeys(page)).toEqual([OTHER]);
});

/**
 * Changes the screen's state (the root page, a tabs page, a local channel and
 * a staged entry), presses Reload, and checks each is back to what the screen
 * declares while the URL stays.
 */
async function reloadResets(page: Page, scope?: Locator): Promise<void> {
  const url = page.url();
  // The pages the screen starts on: the root tabs' (its page channel's
  // initial value) and, under monitors, the calc pages'.
  const rootStart = await selectedTab(page, 'w-002', scope);
  expect(rootStart).not.toBe(3);
  await toMonitors(page, scope);
  const innerStart = await selectedTab(page, 'w-216', scope);
  expect(innerStart).not.toBe(15);
  await clickTab(page, 'w-216', 15, scope);
  const soft1 = node(page, 'w-456', scope).locator('input');
  const soft2 = node(page, 'w-460', scope).locator('input');
  await expect(soft1).toHaveValue(/^50(\.0*)?$/);
  await expect(soft2).toHaveValue(/^1(\.0*)?$/);
  // A local channel written (Enter writes), an entry staged (typed, not written).
  await soft1.fill('500');
  await soft1.press('Enter');
  await expect(node(page, 'w-485', scope)).toContainText('500');
  await soft2.fill('77');
  await expect(soft2).toHaveValue('77');
  await clickTab(page, 'w-002', 3, scope);
  await press(page, node(page, 'w-831', scope).getByRole('button', { name: 'Reload' }));
  // Back on the start page, every page as declared, every value its initial one.
  await expectTab(page, 'w-002', rootStart, scope);
  await toMonitors(page, scope);
  await expectTab(page, 'w-216', innerStart, scope);
  await clickTab(page, 'w-216', 15, scope);
  await expect(node(page, 'w-456', scope).locator('input')).toHaveValue(/^50(\.0*)?$/);
  await expect(node(page, 'w-460', scope).locator('input')).toHaveValue(/^1(\.0*)?$/);
  await expect(node(page, 'w-485', scope)).toContainText('50');
  await expect(node(page, 'w-485', scope)).not.toContainText('500');
  expect(page.url()).toBe(url);
}

test('tests.ui Reload resets pages, staged values and local channels on a screen page', async ({
  page,
}) => {
  await routeManifest(page);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`${PREFIX}s/${TESTS}?theme=light`);
  await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
  await reloadResets(page);
  await shot(page, 'reload-page');
});

test('tests.ui Reload resets the screen inside a workspace tile, the tile kept', async ({
  page,
}) => {
  await seedTabs(page, { keys: [TESTS, OTHER], active: TESTS });
  await openTests(page);
  const tile = overlayItem(page, TESTS);
  await reloadResets(page, tile);
  await expect
    .poll(async () => layoutKeys(await dockLayout(page)).sort())
    .toEqual([OTHER, TESTS].sort());
  await expect.poll(() => showingKeys(page)).toContain(TESTS);
});

test('tests.ui "maximize window" maximizes its tile; Restore brings the others back', async ({
  page,
}) => {
  const layout: Layout = {
    split: 'row',
    items: [
      { tile: 't1', tabs: [TESTS], showing: TESTS, size: 0.6 },
      { tile: 't2', tabs: [OTHER], showing: OTHER, size: 0.4 },
    ],
  };
  await seedDock(page, { keys: [TESTS, OTHER], active: TESTS }, layout);
  await openTests(page);
  await expect.poll(() => showingKeys(page)).toEqual([TESTS, OTHER]);
  await expect(overlayItem(page, OTHER)).toHaveAttribute('data-placed', 'true');
  const tile = overlayItem(page, TESTS);
  await clickTab(page, 'w-002', 6, tile);
  await press(page, node(page, 'w-876', tile).getByRole('button', { name: 'maximize window' }));
  const restore = page.getByRole('button', { name: 'Restore tiles (Esc)' });
  await expect(restore).toBeVisible();
  await expect(overlayItem(page, OTHER)).not.toHaveAttribute('data-placed', 'true');
  await expect(tile).toHaveAttribute('data-placed', 'true');
  await shot(page, 'maximized');
  await restore.click();
  await expect(overlayItem(page, OTHER)).toHaveAttribute('data-placed', 'true');
  await expect(restore).toHaveCount(0);
});

// --- calc values ---------------------------------------------------------------

/** Opens a caqtdm-pages screen in live (hare) mode over a manual Formula Engine. */
async function openLive(
  page: Page,
  id: string,
  channels: Record<string, MockChannel>,
  query = ''
): Promise<{ manual: ManualEngine; socket: MachineSocket; puts: Puts }> {
  await routeManifest(page);
  const manual = await installManualEngine(page);
  const socket = await installHareMock(page, { channels });
  const puts = await installPvWriteRoute(page);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${id}${query}`);
  await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
  return { manual, socket, puts };
}

/** Opens a caqtdm-pages screen in fixture mode over `pvs` (every formula in the page). */
async function openFixture(page: Page, id: string, pvs: object, query = ''): Promise<Puts> {
  await routeManifest(page);
  await page.route('**/__fixture/lost.json', (route) =>
    route.fulfill({ json: { timestamp: 1700000000, pvs } })
  );
  const puts = await installPvWriteRoute(page);
  await page.setViewportSize({ width: 1400, height: 1000 });
  const sep = query === '' ? '?' : '&';
  await page.goto(
    `${PREFIX}embed/drafts/${FOLDER}/${id}${query}${sep}_canopyPv=fixture&_canopyFixture=lost`
  );
  await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
  return puts;
}

const NEVER = 'CANOPY:TEST:NEVER_CONNECTS';

test('a caCalc with initialValue 5 keeps it past the start window until the engine says its input is missing', async ({
  page,
}) => {
  const { manual } = await openLive(page, 'softpv-initial-value', {});
  const seeded = node(page, 'w-002');
  await expect(seeded).toHaveText('5.0');
  // No answer of any kind yet: the seed holds past the start window.
  await page.waitForTimeout(3500); // past formulaStartTimeoutMs (3000 ms)
  await expect(seeded).toHaveText('5.0');
  await expect(seeded).not.toHaveAttribute('data-pv-state', 'disconnected');
  await expect(seeded).not.toHaveAttribute('title', NO_ANSWER);
  await shot(page, 'initial-value-kept');
  // The engine says the input is not available, before any result: the calc
  // has no current result, so its seed is not shown as a live value (spec
  // README "initialValue"). caQtDM keeps showing a soft channel's initial
  // value here; this viewer does not, so that an operator never takes it for a live one.
  await expect.poll(() => manual.missing(NEVER)).toBeGreaterThan(0);
  await expect(seeded).toHaveAttribute('data-pv-state', 'disconnected');
  await expect(seeded).not.toHaveText('5.0');
  await shot(page, 'initial-value-gone');
});

test('a caCalc whose input drops after its first answer shows the disconnected cue, not its seed', async ({
  page,
}) => {
  const { manual } = await openLive(page, 'softpv-initial-value', {});
  const seeded = node(page, 'w-002');
  await expect(seeded).toHaveText('5.0');
  await expect.poll(() => manual.answerThenMissing(NEVER, 7)).toBeGreaterThan(0);
  await expect(seeded).toHaveAttribute('data-pv-state', 'disconnected');
  await expect(seeded).not.toHaveText('5.0');
  await shot(page, 'calc-input-lost');
});

/** The right edge of a strip trace in `color` (its 1 px paths along the plot); null when none is drawn. */
async function traceRight(strip: Locator, color: string): Promise<number | null> {
  const rights = await strip
    .locator(`svg path[stroke="${color}"]:not([transform])`)
    .evaluateAll((els) =>
      els
        .map((e) => e.getBoundingClientRect())
        .filter((b) => b.width > 0 && b.height < 3)
        .map((b) => b.right)
    );
  return rights.length === 0 ? null : Math.max(...rights);
}

test('a formula whose input is missing before its first answer: its readers show the cue and its strip trace stops, never the seed', async ({
  page,
}) => {
  // bsreadtest: SUB1 = CHANNEL-2 - CHANNEL-1 and SUB2 = CHANNEL-3 - CHANNEL-2,
  // both seeded with 0, read by the labels w-007, w-008 and the strip w-006.
  const { manual } = await openLive(page, 'bsreadtest', {});
  const strip = node(page, 'w-006');
  await strip.scrollIntoViewIfNeeded();
  // CHANNEL-2 is an input of both: the engine says it is not available.
  await expect.poll(() => manual.missing('bsread://CHANNEL-2')).toBe(2);
  for (const id of ['w-007', 'w-008']) {
    const label = node(page, id);
    await expect(label).toHaveAttribute('data-pv-state', 'disconnected');
    expect(await cueOutline(label)).toMatch(/dashed/);
    await expect(label).not.toHaveText(/0\.00/);
  }
  await expect(strip).toHaveAttribute('data-pv-state', 'disconnected');
  // The strip takes no more samples: a trace drawn before the error (the
  // seed's first instant) only moves left with the time axis, it does not
  // reach the present (timeRange 30 s: some 10 px in 2 s here).
  const before = await traceRight(strip, '#ffffff');
  await page.waitForTimeout(2000);
  const after = await traceRight(strip, '#ffffff');
  if (before !== null && after !== null) expect(after).toBeLessThan(before - 3);
  await shot(page, 'formula-input-missing-readers');
});

test('a table cell of a formula whose input is missing shows nan, not the seed', async ({
  page,
}) => {
  // multisoftpv w-014: a caWaveTable over the members of vec_Calc1; member 5 is
  // calcarray5 = ACM:COUNT:1 * 0.06, seeded with 0. A lost member's cell reads
  // nan (memberLinkState), the table keeps the others.
  const { manual } = await openLive(page, 'multisoftpv', { 'ACM:COUNT:1': { connected: false } });
  const cell = node(page, 'w-014').locator('td[data-cell="5"]');
  await expect(cell).toHaveText(/0\.000/);
  await expect.poll(() => manual.missing('ACM:COUNT:1')).toBeGreaterThan(0);
  await expect(cell).toHaveText(/nan/);
});

test('a declared local channel shows its initial value while its declaring widget is undrawn', async ({
  page,
}) => {
  await openTests(page);
  // monitors > caStripPlot: a spinbox on loc://mySoft1, which only the caCalc page's
  // label (w-463) declares with init 50.
  await toMonitors(page);
  await clickTab(page, 'w-216', 9);
  await expect(node(page, 'w-463')).toHaveCount(0);
  // w-401 is a three-digit wheel: its sign and digit cells read the value,
  // its leading zero blank (enumeric.cpp:578-582).
  const wheel = node(page, 'w-401').locator('[data-sign], [data-digit]');
  await expect.poll(async () => (await wheel.allTextContents()).join('')).toBe('+50');
});

test('a lowered %P calc (myPython3) answers in mock mode', async ({ page }) => {
  // The same screen, its ROI inputs declared at 3.7 and -4.2 instead of 0, so
  // the answer (int() truncating toward 0: sqrt(3² + 4²) = 5) is not the seed.
  await page.route(`**/${FOLDER}/tests.screen.json`, async (route) => {
    const response = await route.fetch();
    const text = (await response.text())
      .split('loc://FIGW?type=float&init=0.0')
      .join('loc://FIGW?type=float&init=3.7')
      .split('loc://FIGH?type=float&init=0.0')
      .join('loc://FIGH?type=float&init=-4.2');
    await route.fulfill({ response, body: text });
  });
  await openTests(page);
  await toMonitors(page);
  await clickTab(page, 'w-216', 13);
  for (const id of ['w-442', 'w-443'])
    await expect(node(page, id), `${id} answers`).toHaveText(/^5(\.0*)?$/);
  await expect(node(page, 'w-442')).not.toHaveAttribute('title', INPUT_MISSING);
});

// --- lost inputs on rules ------------------------------------------------------

test('a disableChannel `enabled` rule that lost its input leaves the button inert (live)', async ({
  page,
}) => {
  const { manual, puts } = await openLive(page, 'pages-guarded-sender', {
    'TEST:GUARD:BTN': { value: 0, writable: true },
    'TEST:GUARD:BUSY': { value: 0, writable: false },
    'TEST:GUARD:A': { value: 1, writable: false },
  });
  const wrap = node(page, 'w-002');
  const button = wrap.getByRole('button');
  await manual.answer(SAYS_FIRST);
  await expect(wrap).not.toHaveAttribute('aria-disabled', 'true');
  await expect
    .poll(() => manual.answerThenMissing('TEST:GUARD:BUSY', SAYS_FIRST))
    .toBeGreaterThan(0);
  await expectWriterInert(wrap, INPUT_MISSING);
  await expectPressWritesNothing(page, button, puts);
  // The calc beside it, its input dropped after an answer: the disconnected cue.
  await expect.poll(() => manual.answerThenMissing('TEST:GUARD:A', 7)).toBeGreaterThan(0);
  await expect(node(page, 'w-003')).toHaveAttribute('data-pv-state', 'disconnected');
  await shot(page, 'enabled-input-lost');
});

test('a button whose disable channel never answers or is lost stays inert when its own channel updates (ND-118, live)', async ({
  page,
}) => {
  const GUARD = 'TEST:GUARD:BUSY';
  const { manual, socket, puts } = await openLive(page, 'pages-guarded-sender', {
    'TEST:GUARD:BTN': { value: 0, writable: true },
    [GUARD]: { value: 0, connected: false },
  });
  const wrap = node(page, 'w-002');
  const button = wrap.getByRole('button');
  const dialog = page.getByTestId('canopy-write-confirm');
  const expectInertWithCue = async () => {
    await expectWriterInert(wrap, INPUT_MISSING);
    // The 1 px cue of a lost channel, not the two-tone outline of ND-106.
    const cue = await cueOutline(wrap);
    expect(cue).toContain('1px');
    expect(cue).not.toContain('gradient');
    await expectPressWritesNothing(page, button, puts);
  };

  // Never answered; then the button's own channel updates.
  await expect.poll(() => manual.missing(GUARD)).toBeGreaterThan(0);
  await expectInertWithCue();
  await sendUpdate(socket, 'TEST:GUARD:BTN', 2);
  await expectInertWithCue();

  // Answered "enabled": the same press asks to write.
  await manual.answer(SAYS_FIRST);
  await expect(wrap).not.toHaveAttribute('aria-disabled', 'true');
  await press(page, button);
  await expect(dialog).toBeVisible();
  await page.getByTestId('canopy-write-decline').click();
  await expect(dialog).toHaveCount(0);

  // Lost after that answer; then the button's own channel updates.
  await expect.poll(() => manual.answerThenMissing(GUARD, SAYS_FIRST)).toBeGreaterThan(0);
  await expectInertWithCue();
  await sendUpdate(socket, 'TEST:GUARD:BTN', 3);
  await expectInertWithCue();
  await shot(page, 'enabled-input-lost-own-update');
});

test('a disableChannel `enabled` rule whose input is disconnected leaves the button inert (fixture)', async ({
  page,
}) => {
  const puts = await openFixture(page, 'pages-guarded-sender', {
    'TEST:GUARD:BTN': 0,
    'TEST:GUARD:BUSY': { value: 0, connected: false },
    'TEST:GUARD:A': 1,
  });
  const wrap = node(page, 'w-002');
  await expectWriterInert(wrap, NO_ANSWER);
  await expectPressWritesNothing(page, wrap.getByRole('button'), puts);
});

// TST-CAQTDM-MAIN's Visibility page: a group whose `visible` rule (a visibility
// calc over ${DEVICE}:#VISIBILITY) sits above an embed holding a button, beside
// a frame with the same rule over a text label. Found by IR shape, not id.
const MAIN = 'Display/TST-CAQTDM-MAIN';
const VISIBILITY = 'GM84:#VISIBILITY';

type IrNode = {
  id: string;
  type: string;
  props?: { tabs?: string[] };
  rules?: { targetProperty: string }[];
  children?: IrNode[];
};
const hasVisibleRule = (n: IrNode) => (n.rules ?? []).some((r) => r.targetProperty === 'visible');
const nodes = (root: IrNode): IrNode[] => [root, ...(root.children ?? []).flatMap(nodes)];

function mainTargets() {
  const doc = JSON.parse(readFileSync(join(DRAFTS, FOLDER, `${MAIN}.screen.json`), 'utf8')) as {
    root: IrNode;
  };
  const tabs = nodes(doc.root).find(
    (n) => n.type === 'tabs' && (n.props?.tabs ?? []).includes('Visibility')
  )!;
  const visibilityPage = tabs.props!.tabs!.indexOf('Visibility');
  const inPage = nodes(tabs.children![visibilityPage]!);
  const group = inPage.find(
    (n) => hasVisibleRule(n) && (n.children ?? []).some((c) => c.type === 'embedded-display')
  )!;
  const parent = inPage.find((n) => (n.children ?? []).some((c) => c.id === group.id))!;
  const grand = inPage.find((n) => (n.children ?? []).some((c) => c.id === parent.id))!;
  const labelHolder = nodes(grand).find(
    (n) => hasVisibleRule(n) && (n.children ?? []).some((c) => c.type === 'text-label')
  )!;
  return { tabsId: tabs.id, visibilityPage, groupId: group.id, holderId: labelHolder.id };
}

async function toVisibilityPage(page: Page) {
  const t = mainTargets();
  await clickTab(page, t.tabsId, t.visibilityPage);
  const group = node(page, t.groupId);
  const embed = group.locator('[data-testid="embedded-screen"]');
  return {
    group,
    button: embed.getByRole('button'),
    // The button's node: the innermost one around it (the button sits in the
    // node's content layer, not directly in it).
    wrap: embed.locator('[data-node-id]', { has: page.getByRole('button') }).last(),
    holder: node(page, t.holderId),
  };
}

/** `wrap` is drawn, operable and uncued, and a press on `button` asks to write; declined, nothing is written. */
async function expectWriterLive(page: Page, wrap: Locator, button: Locator, puts: Puts) {
  await expect(wrap).toBeVisible();
  await expect(wrap).not.toHaveAttribute('aria-disabled', 'true');
  await expect(button).toBeEnabled();
  await expect.poll(() => cueOutline(wrap)).not.toContain('dashed');
  await press(page, button);
  await expect(page.getByTestId('canopy-write-confirm')).toBeVisible();
  await page.getByTestId('canopy-write-decline').click();
  await expect(page.getByTestId('canopy-write-confirm')).toHaveCount(0);
  expect(puts.count).toBe(0);
}

test('a visibility calc that lost an input: the frame an outline, its buttons not drawn, back when the input returns (live)', async ({
  page,
}) => {
  const { manual, socket, puts } = await openLive(
    page,
    MAIN,
    { [VISIBILITY]: { value: 0, writable: true }, 'GM84:TEST-AO': { value: 0, writable: true } },
    '?DEVICE=GM84'
  );
  const { group, button, wrap, holder } = await toVisibilityPage(page);
  // Answered: the group and its embed's button drawn and operable.
  await manual.answer(SAYS_FIRST);
  await expectWriterLive(page, wrap, button, puts);
  await expect(holder).toBeVisible();
  await expect(holder).not.toHaveAttribute('data-canopy-visible-unanswered', /.*/);
  // The input drops: Hare says the channel is gone, the engine that it is missing.
  await disconnect(socket, VISIBILITY);
  await expect.poll(() => manual.answerThenMissing(VISIBILITY, SAYS_FIRST)).toBeGreaterThan(0);
  // The group and the read-only frame under the same calc: outlines only.
  await expectVisibilityOutline(page, group, INPUT_MISSING);
  await expectVisibilityOutline(page, holder, INPUT_MISSING);
  await expect(button).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(page.getByTestId('canopy-write-confirm')).toHaveCount(0);
  expect(puts.count).toBe(0);
  await shot(page, 'visibility-input-lost');
  // The input returns and the rule answers: the group and its live button are back.
  await socket.update(VISIBILITY, { value: 0, writable: true, connected: true });
  await manual.answer(SAYS_FIRST);
  await expect(group).not.toHaveAttribute('data-canopy-visible-unanswered', /.*/);
  await expectWriterLive(page, wrap, button, puts);
  await expect(holder).not.toHaveAttribute('data-canopy-visible-unanswered', /.*/);
});

test('a visibility calc whose input is disconnected: the frame an outline, its buttons not drawn (fixture)', async ({
  page,
}) => {
  const puts = await openFixture(
    page,
    MAIN,
    { [VISIBILITY]: { value: 0, connected: false }, 'GM84:TEST-AO': 0 },
    '?DEVICE=GM84'
  );
  const { group, button, holder } = await toVisibilityPage(page);
  await expectVisibilityOutline(page, group, NO_ANSWER);
  await expectVisibilityOutline(page, holder, NO_ANSWER);
  await expect(button).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(page.getByTestId('canopy-write-confirm')).toHaveCount(0);
  expect(puts.count).toBe(0);
});

// --- the light canvas under the dark theme ------------------------------------

test('dark theme: tests.ui keeps its stylesheet background, its embed and frames light', async ({
  page,
}) => {
  const root = await openTests(page, 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(root).toHaveAttribute('data-theme', 'light');
  // The stylesheet's background wins over the window colour.
  await expect(node(page, 'w-001')).toHaveCSS('background-color', 'rgb(58, 94, 171)');
  // A text input draws its stated light field.
  await toMonitors(page);
  await clickTab(page, 'w-216', 15);
  const field = node(page, 'w-456').locator('input');
  await expect(field).toHaveCSS('background-color', 'rgb(255, 248, 220)');
  await expect(field).toHaveCSS('color', 'rgb(127, 0, 63)');
  // graphics > caIncludeNested: the wheat frame behind the caInclude shows through it.
  await clickTab(page, 'w-002', 0);
  await clickTab(page, 'w-004', 6);
  const embed = node(page, 'w-125').locator('[data-testid="embedded-screen"]').first();
  await expect(embed).toBeVisible();
  await expect(embed).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  // The embed is light: it is no scheme root of its own, so the light screen's mode holds.
  expect(await embed.evaluate((el) => el.closest('[data-theme]')?.getAttribute('data-theme'))).toBe(
    'light'
  );
  // The frame paints its wheat; neither the embed nor the included screen's
  // root paints over it (testA states no window colour), so it shows wherever
  // testA draws nothing.
  expect(
    await node(page, 'w-124').evaluate((el) =>
      [...el.querySelectorAll('*')].some(
        (k) => getComputedStyle(k).backgroundColor === 'rgb(245, 222, 179)'
      )
    ),
    'the frame paints its wheat'
  ).toBe(true);
  await expect(embed.locator('[data-node-id]').first()).toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)'
  );
  await shot(page, 'tests-dark-include');
});

test('dark theme: a Phoebus screen is unchanged', async ({ page }) => {
  await installManualEngine(page);
  await installHareMock(page, {
    channels: {
      'PHB:PUMP:ARMED': { value: 1, writable: false },
      'PHB:PUMP:LOCAL': { value: 1, writable: false },
      'PHB:PUMP:START': { value: 0, writable: true },
      'PHB:PUMP:SPEED': { value: 12, writable: true },
    },
  });
  await page.setViewportSize({ width: 900, height: 500 });
  await page.goto(`${PREFIX}s/drafts/phoebus-visible-rule?theme=dark`);
  const root = page.locator('.viewer-canvas [data-testid="screen-root"]');
  await expect(root).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(root).not.toHaveCSS('background-color', 'rgb(239, 239, 239)');
});
