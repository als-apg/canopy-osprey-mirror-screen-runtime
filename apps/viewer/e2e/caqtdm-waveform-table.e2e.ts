// What the converted caQtDM data widgets write, against the built
// viewer over the Hare mock (every channel writable unless a test says
// otherwise, `confirmWrites` false unless a test says otherwise) and the PV
// write route. The waveform-table cases (`test.describe('waveform table')`):
//
// - a cell edit and a CSV paste change exactly the edited elements, also when
//   the readback moves between the edit and the send;
// - with confirm on, the dialog names the element for one cell and the
//   count for a paste of more than five cells;
// - the paste rules: a header row, no separator, invalid cells;
// - a read-only table on a Channel Access channel (json.ui's filtered table,
//   tests.ui's string-format table) offers no edit or paste item and writes
//   nothing; a soft read-only table (multisoftpv.ui) offers no paste item and
//   keeps its value; each after the same gestures wrote on an editable table;
// - fail-closed under an unanswered `enabled` or `visible` rule; under
//   the `visible` rule the table is drawn as an outline only (ND-106);
// - a channel served `writable: false` shows the not-writable cue and writes nothing,
//   after the same gestures wrote on the same table served writable;
// - a cell edit on an array the server reports truncated writes nothing;
// - a table on a CHAR channel shows and writes the bytes, a
//   `pv-text-input` on the same channel shows the text, and the dialog shows
//   numbers and "of N elements";
// - a decimal table whose channel turns to a string array stops
//   offering edits and writes nothing.
//
// A wait for a write that must not come is a wait on the page's state (its
// frames drawn, every write it issued answered), not a time.
//
// Channel data is stated per test. The mock never echoes a write; a test
// that needs a new readback calls `socket.update`.
//
// A failure here is a product defect to report, never an assertion to loosen.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute } from './hostFixture';
import type { MachineSocket, MockChannel, PvWrites } from './hostFixture';
import { countIssuedWrites, expectNoWrite, frames, settle, written } from './issuedWrites';
import { checkedRecord, readRecord } from './recordFixture';
import { menuAction } from './dockHelpers';
import { installManualEngine } from './formulaEngineMock';
import { cueOutline, expectVisibilityOutline } from './cue';
import { clickTab, node } from './screenNodes';

test.describe.configure({ timeout: 60_000 });

const PREFIX = '/x/y/';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const FOLDER = 'caqtdm-pages';

/** The pv a rule added at load reads (the engine never answers it). */
const GATE = 'FX:GATE';
const UNANSWERED = /formula service/;

// --- screens -------------------------------------------------------------------

type IrNode = {
  id: string;
  type?: string;
  rules?: object[];
  children?: IrNode[];
  props?: Record<string, unknown>;
};
type Screen = { root: IrNode };

/** A screen of the folder as served: the converted fixture, or one built here. */
type ScreenSource = { id: string; json: () => Screen };

const fixture = (id: string): ScreenSource => ({
  id,
  json: () =>
    JSON.parse(
      readFileSync(join(HERE, 'fixtures', 'drafts', FOLDER, `${id}.screen.json`), 'utf8')
    ) as Screen,
});

const TESTS = fixture('tests');
const JSON_SCREEN = fixture('json');
const MULTISOFT = fixture('multisoftpv');

function findNode(root: IrNode, id: string): IrNode | null {
  if (root.id === id) return root;
  for (const child of root.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

/** A rule added to one node at load, held unanswered by the manual engine. */
type Rule = { node: string; target: 'enabled' | 'visible' };

function withRule(screen: Screen, rule?: Rule): Screen {
  if (!rule) return screen;
  const n = findNode(screen.root, rule.node);
  if (!n) throw new Error(`no node ${rule.node}`);
  n.rules = [
    ...(n.rules ?? []),
    {
      id: 'r-e2e',
      name: 'gate',
      targetProperty: rule.target,
      pvs: [{ name: GATE, trigger: true }],
      conditions: [{ expression: '{0} == 1', value: true }],
      default: false,
    },
  ];
  return screen;
}

const SOURCES = [TESTS, JSON_SCREEN, MULTISOFT];

/** Adds the folder's screens to the drafts manifest (the folder is not in it). */
async function routeManifest(page: Page, extra: ScreenSource[]): Promise<void> {
  const entries = [...SOURCES, ...extra].map(({ id }) => ({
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

interface Opened {
  puts: PvWrites;
  socket: MachineSocket;
}

interface OpenOptions {
  channels?: Record<string, MockChannel>;
  confirmWrites?: boolean;
  config?: Readonly<Record<string, unknown>>;
  rule?: Rule;
  /** Screens built here, served next to the fixtures. */
  extra?: ScreenSource[];
}

/** Loads (or reloads) `source`, with `rule` added. */
async function load(page: Page, source: ScreenSource, rule?: Rule): Promise<void> {
  const glob = `**/${FOLDER}/${source.id}.screen.json`;
  await page.unroute(glob);
  const json = withRule(source.json(), rule);
  await page.route(glob, (route) => route.fulfill({ json }));
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${source.id}`);
  await expect(page.getByTestId('screen-root').first()).toBeVisible();
}

async function open(page: Page, source: ScreenSource, opts: OpenOptions = {}): Promise<Opened> {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await routeManifest(page, opts.extra ?? []);
  await installManualEngine(page);
  const socket = await installHareMock(page, {
    channels: { ...CHANNELS, ...(opts.channels ?? {}) },
    writableByDefault: true,
    confirmWrites: opts.confirmWrites ?? false,
    config: opts.config,
  });
  const puts = await installPvWriteRoute(page);
  countIssuedWrites(page);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await load(page, source, opts.rule);
  return { puts, socket };
}

// --- helpers -------------------------------------------------------------------

const table = (page: Page, id: string): Locator =>
  node(page, id).locator('[data-widget="waveform-table"]');
const cell = (page: Page, id: string, i: number): Locator =>
  table(page, id).locator(`td[data-cell="${i}"]`);
const editor = (page: Page, id: string): Locator =>
  table(page, id).locator('input[data-cell-editor]');
const pvMenu = (page: Page): Locator => page.getByTestId('canopy-pv-menu');
const dialog = (page: Page): Locator => page.getByTestId('canopy-write-dialog');
const confirmButton = (page: Page): Locator => page.getByTestId('canopy-write-confirm');

const COPY = 'Copy Data as CSV';
const PASTE = 'Paste Data as CSV';

const lastWritten = (puts: PvWrites): unknown => written(puts).at(-1);

/** tests.ui's waveform-table page: its second top tab, then the nested tab 11. */
async function tablesTab(page: Page): Promise<void> {
  await clickTab(page, 'w-002', 1);
  await clickTab(page, 'w-216', 11);
}

/** Double-clicks cell `i`, types `text` and presses Enter. */
async function editCell(page: Page, id: string, i: number, text: string): Promise<void> {
  await cell(page, id, i).dblclick();
  const input = editor(page, id);
  await expect(input).toBeVisible();
  await input.fill(text);
  await input.press('Enter');
}

/** A double-click on cell `i` opens no editor. */
async function expectNoEditor(page: Page, id: string, i: number): Promise<void> {
  await cell(page, id, i).dblclick({ force: true });
  await frames(page);
  await expect(editor(page, id)).toHaveCount(0);
}

const setClipboard = (page: Page, text: string) =>
  page.evaluate((t) => navigator.clipboard.writeText(t), text);

/** Opens the PV menu on table `id` with a real right-click. */
async function rightClick(page: Page, id: string): Promise<void> {
  const target = table(page, id);
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
}

/** "Paste Data as CSV" of `text` on table `id`. */
async function paste(page: Page, id: string, text: string): Promise<void> {
  await setClipboard(page, text);
  await rightClick(page, id);
  await pvMenu(page).getByRole('menuitem', { name: PASTE }).click();
}

/**
 * The paste gesture on a table that must not take one: the menu offers Copy
 * and no Paste item; Ctrl/Cmd+V on the focused table does nothing either.
 */
async function expectNoPaste(page: Page, id: string, menu: Locator, text: string): Promise<void> {
  await setClipboard(page, text);
  await rightClick(page, id);
  await expect(menu.getByRole('menuitem', { name: COPY })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: PASTE })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await table(page, id).focus();
  await page.keyboard.press('ControlOrMeta+v');
}

// --- channels -------------------------------------------------------------------

const DOUBLE = 'ACM:TEST:DOUBLE_WAVE';
const LONG = 'ACM:TEST:LONG_WAVE';
const CHAR = 'ACM:TEST:CHAR_WAVE';

/** Ten fractional elements: fraction text is valid in a cell. */
const DOUBLES = [1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5, 10.5];
/** "Hi", NUL-padded to ten bytes. */
const BYTES = [72, 105, 0, 0, 0, 0, 0, 0, 0, 0];

const CHANNELS: Record<string, MockChannel> = {
  [DOUBLE]: { value: DOUBLES, precision: 2 },
  [LONG]: { value: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], precision: 0 },
  [CHAR]: { value: BYTES, charArray: true },
  [GATE]: { value: 1, writable: false },
};

/** `base` with the elements of `set` replaced. */
function replaced(base: readonly number[], set: Record<number, number>): number[] {
  return base.map((v, i) => (i in set ? set[i]! : v));
}

// tests.ui's tables (tab 11 of w-216): w-407 DOUBLE_WAVE decimal editable,
// w-408 LONG_WAVE hex editable, w-409 CHAR_WAVE string format (read-only),
// w-415 CHAR_WAVE decimal editable.
const EDITABLE = 'w-407';

test.describe('waveform table', () => {
  test('a cell edit and a CSV paste change exactly the edited elements', async ({ page }) => {
    const { puts } = await open(page, TESTS);
    await tablesTab(page);
    await expect(table(page, EDITABLE)).toHaveAttribute('data-editable', 'true');
    await expect(cell(page, EDITABLE, 2)).toHaveText('3.50');

    await editCell(page, EDITABLE, 2, '9.25');
    await expect.poll(() => puts.count).toBe(1);
    expect(puts.writes[0]!.pv).toBe(DOUBLE);
    expect(lastWritten(puts)).toEqual(replaced(DOUBLES, { 2: 9.25 }));

    // An empty field leaves its element as it is.
    await paste(page, EDITABLE, '11,,13');
    await expect.poll(() => puts.count).toBe(2);
    expect(lastWritten(puts)).toEqual(replaced(DOUBLES, { 0: 11, 2: 13 }));
    // The screen record names the elements each write changed, never the array.
    // It logs a write once the write is answered, a little after it was sent.
    await expect.poll(async () => (await readRecord(page)).writes.length).toBe(2);
    const recorded = (await readRecord(page)).writes;
    expect(recorded.map((w) => [w.channel, w.array?.length, w.array?.more])).toEqual([
      [DOUBLE, DOUBLES.length, 0],
      [DOUBLE, DOUBLES.length, 0],
    ]);
    expect(recorded[0]!.array!.changed).toEqual([{ index: 2, old: DOUBLES[2], new: 9.25 }]);
    expect(recorded[1]!.array!.changed).toContainEqual({ index: 0, old: DOUBLES[0], new: 11 });
    expect(recorded[0]).not.toHaveProperty('new');
  });

  test("a cell edit is in the record that Log this screen puts in the host's log", async ({
    page,
  }) => {
    // The browser does not hand a file part of a request to the test: keep it in the page.
    await page.addInitScript(() => {
      const send = window.fetch.bind(window);
      window.fetch = (input, init) => {
        if (init?.body instanceof FormData) {
          (window as unknown as { __logged: FormData }).__logged = init.body;
        }
        return send(input, init);
      };
    });
    const posts: string[] = [];
    await page.route('**/screen-log', (route) => {
      if (route.request().method() !== 'POST') return route.fulfill({ json: { draft: null } });
      posts.push(route.request().url());
      return route.fulfill({ json: { post: {} } });
    });
    const { puts } = await open(page, TESTS, { config: { screenLog: { path: 'screen-log' } } });
    await tablesTab(page);
    await editCell(page, EDITABLE, 2, '9.25');
    await expect.poll(async () => (await readRecord(page)).writes.length).toBe(1);

    const head = page.locator('.page-head').first();
    await (await menuAction(head, 'Log this screen')).click();
    await expect(head.getByTestId('screen-action-status')).toHaveText('Draft created');
    expect(posts).toHaveLength(1);
    const { text, image } = await page.evaluate(async () => {
      const form = (window as unknown as { __logged: FormData }).__logged;
      return {
        text: await (form.get('record') as File).text(),
        image: (form.get('image') as File).size,
      };
    });
    expect(image, 'the picture').toBeGreaterThan(1000);
    const record = checkedRecord(text);
    expect(record.status).toBe('drawn');
    expect(record.widgets.map((w) => w.key)).toContain(`#${EDITABLE}`);
    expect(record.writes.map((w) => [w.channel, w.array])).toEqual([
      [
        DOUBLE,
        {
          length: DOUBLES.length,
          changed: [{ index: 2, old: DOUBLES[2], new: 9.25 }],
          more: 0,
        },
      ],
    ]);
    expect(puts.count, 'logging writes nothing').toBe(1);
  });

  test('the readback moved between the edit and the send: only the edited elements change', async ({
    page,
  }) => {
    const { puts, socket } = await open(page, TESTS, { confirmWrites: true });
    await tablesTab(page);

    // A cell edit held in the dialog; the readback moves; the send builds on it.
    await editCell(page, EDITABLE, 2, '9');
    await expect(dialog(page)).toBeVisible();
    const moved = DOUBLES.map((v) => v + 100);
    await socket.update(DOUBLE, { value: moved });
    await expect(cell(page, EDITABLE, 0)).toHaveText('101.50');
    await confirmButton(page).click();
    await expect.poll(() => puts.count).toBe(1);
    expect(lastWritten(puts)).toEqual(replaced(moved, { 2: 9 }));

    // The same for a paste.
    await paste(page, EDITABLE, '7,8');
    await expect(dialog(page)).toBeVisible();
    const again = DOUBLES.map((v) => v + 200);
    await socket.update(DOUBLE, { value: again });
    await expect(cell(page, EDITABLE, 0)).toHaveText('201.50');
    await confirmButton(page).click();
    await expect.poll(() => puts.count).toBe(2);
    expect(lastWritten(puts)).toEqual(replaced(again, { 0: 7, 1: 8 }));
  });

  test('with confirm on, the dialog names one cell, and counts the cells of a paste of more than 5 cells', async ({
    page,
  }) => {
    const { puts } = await open(page, TESTS, { confirmWrites: true });
    await tablesTab(page);

    await editCell(page, EDITABLE, 2, '9');
    await expect(dialog(page)).toBeVisible();
    await expect(page.getByTestId('canopy-write-title')).toHaveText(`Set [2] of ${DOUBLE} to 9?`);
    await expect(page.getByTestId('canopy-write-value')).toHaveText('[2] 3.5 → 9');
    await expect(page.getByTestId('canopy-write-elements')).toHaveText('of 10 elements');
    expect(puts.count, 'nothing is sent before the confirm').toBe(0);
    await confirmButton(page).click();
    await expect.poll(() => puts.count).toBe(1);

    await paste(page, EDITABLE, '11,12,13,14,15,16,17');
    await expect(dialog(page)).toBeVisible();
    await expect(page.getByTestId('canopy-write-title')).toHaveText(`Set 7 elements of ${DOUBLE}?`);
    await expect(page.getByTestId('canopy-write-value')).toHaveText(
      '[0] 1.5 → 11, [1] 2.5 → 12, [2] 3.5 → 13, [3] 4.5 → 14, [4] 5.5 → 15 and 2 more'
    );
    await expect(page.getByTestId('canopy-write-elements')).toHaveText('of 10 elements');
    await confirmButton(page).click();
    await expect.poll(() => puts.count).toBe(2);
    expect(lastWritten(puts)).toEqual(
      replaced(DOUBLES, { 0: 11, 1: 12, 2: 13, 3: 14, 4: 15, 5: 16, 6: 17 })
    );
  });

  test('a header row is dropped, text with no separator writes nothing, invalid cells stay', async ({
    page,
  }) => {
    const { puts } = await open(page, TESTS);
    await tablesTab(page);

    // A first line whose first field is not a number is a header.
    await paste(page, EDITABLE, 'x,y,z\n7,8,9');
    await expect.poll(() => puts.count).toBe(1);
    expect(lastWritten(puts)).toEqual(replaced(DOUBLES, { 0: 7, 1: 8, 2: 9 }));

    // No separator: nothing.
    await paste(page, EDITABLE, '7');
    await expectNoWrite(page, puts, 1, 'text with no separator writes nothing');

    // An invalid cell leaves its element as it is.
    await paste(page, EDITABLE, '7,abc,9');
    await expect.poll(() => puts.count).toBe(2);
    expect(lastWritten(puts)).toEqual(replaced(DOUBLES, { 0: 7, 2: 9 }));
  });

  test('a read-only table on a CA channel offers no edit or paste and writes nothing', async ({
    page,
  }) => {
    const { puts } = await open(page, TESTS);
    await tablesTab(page);

    // Positive control: the same gestures write on the editable table.
    await editCell(page, EDITABLE, 1, '4');
    await expect.poll(() => puts.count).toBe(1);
    await paste(page, EDITABLE, '5,6');
    await expect.poll(() => puts.count).toBe(2);

    // tests.ui's string-format table on CHAR_WAVE.
    await expect(table(page, 'w-409')).not.toHaveAttribute('data-editable', 'true');
    await expectNoEditor(page, 'w-409', 0);
    await expectNoPaste(page, 'w-409', pvMenu(page), '1,2');
    await expectNoWrite(page, puts, 2, 'the string-format table writes nothing');

    // json.ui's table, whose channel carries a JSON filter.
    await load(page, JSON_SCREEN);
    await expect(cell(page, 'w-016', 0)).toHaveText(/1\.5/);
    await expect(table(page, 'w-016')).not.toHaveAttribute('data-editable', 'true');
    await expectNoEditor(page, 'w-016', 0);
    await expectNoPaste(page, 'w-016', pvMenu(page), '1,2');
    await expectNoWrite(page, puts, 2, 'the filtered table writes nothing');
  });

  test('a soft read-only table offers no edit or paste and keeps its value', async ({ page }) => {
    const { puts } = await open(page, TESTS);
    await tablesTab(page);

    // Positive control.
    await editCell(page, EDITABLE, 1, '4');
    await expect.poll(() => puts.count).toBe(1);
    await paste(page, EDITABLE, '5,6');
    await expect.poll(() => puts.count).toBe(2);

    await load(page, MULTISOFT);
    const soft = 'w-022';
    await expect(table(page, soft)).toHaveAttribute('data-state', 'data');
    const before = await table(page, soft).locator('td[data-cell]').allTextContents();
    await expect(table(page, soft)).not.toHaveAttribute('data-editable', 'true');
    await expectNoEditor(page, soft, 0);
    // A loc:// table opens its own menu: Copy only.
    await expectNoPaste(page, soft, page.locator('[data-table-menu]'), '1,2,3,4');
    await expectNoWrite(page, puts, 2, 'the soft table writes nothing');
    expect(await table(page, soft).locator('td[data-cell]').allTextContents()).toEqual(before);
  });

  test('the editable table fails closed under an unanswered enabled or visible rule', async ({
    page,
  }) => {
    const { puts } = await open(page, TESTS);
    await tablesTab(page);

    // Shown writable first.
    await editCell(page, EDITABLE, 0, '3');
    await expect.poll(() => puts.count).toBe(1);
    await paste(page, EDITABLE, '5,6');
    await expect.poll(() => puts.count).toBe(2);

    for (const target of ['enabled', 'visible'] as const) {
      await load(page, TESTS, { node: EDITABLE, target });
      await tablesTab(page);
      const before = puts.count;
      if (target === 'visible') {
        // Drawn as an outline only (ND-106): no cell to edit or paste into.
        await expectVisibilityOutline(page, node(page, EDITABLE), UNANSWERED);
        await expectNoWrite(page, puts, before, 'visible rule: nothing writes');
        continue;
      }
      const root = table(page, EDITABLE);
      await expect(root).toBeVisible();
      await expect(root).toHaveAttribute('aria-disabled', 'true');
      await expect(root).toHaveAttribute('title', UNANSWERED);
      await expect(root).not.toHaveAttribute('data-editable', 'true');
      expect(await cueOutline(node(page, EDITABLE))).toContain('dashed');
      await expectNoEditor(page, EDITABLE, 0);
      await expectNoPaste(page, EDITABLE, pvMenu(page), '1,2');
      await expectNoWrite(page, puts, before, `${target} rule: the table writes nothing`);
    }
  });

  test('a table on a channel served writable: false shows the cue and writes nothing', async ({
    page,
  }) => {
    const { puts, socket } = await open(page, TESTS);
    await tablesTab(page);

    // Positive control: the same table, the same gestures, served writable.
    const root = table(page, EDITABLE);
    await expect(root).toHaveAttribute('data-editable', 'true');
    await expect(root).not.toHaveAttribute('data-canopy-not-writable', /.*/);
    await editCell(page, EDITABLE, 0, '3');
    await expect.poll(() => puts.count, 'the cell edit writes').toBe(1);
    expect(puts.writes[0]!.pv).toBe(DOUBLE);
    expect(lastWritten(puts)).toEqual(replaced(DOUBLES, { 0: 3 }));
    await paste(page, EDITABLE, '5,6');
    await expect.poll(() => puts.count, 'the paste writes').toBe(2);
    expect(puts.writes[1]!.pv).toBe(DOUBLE);
    await settle(page, puts);

    // Served writable: false (the mock states it in the subscribe's first frame).
    await socket.update(DOUBLE, { value: DOUBLES, precision: 2, writable: false });
    await load(page, TESTS);
    await tablesTab(page);
    await expect(root).toHaveAttribute('aria-disabled', 'true');
    await expect(root).toHaveAttribute('title', 'The channel does not accept writes');
    await expect(root).toHaveAttribute('data-canopy-not-writable', /.*/);
    await expect(root).not.toHaveAttribute('data-editable', 'true');
    await expectNoEditor(page, EDITABLE, 0);
    await expectNoPaste(page, EDITABLE, pvMenu(page), '5,6');
    await expectNoWrite(page, puts, 2, 'a channel served writable: false takes no write');
  });

  test('a cell edit on an array the server reports truncated writes nothing', async ({ page }) => {
    const { puts, socket } = await open(page, TESTS);
    await tablesTab(page);

    // The same edit on the error-free array writes.
    await editCell(page, EDITABLE, 0, '3');
    await expect.poll(() => puts.count).toBe(1);

    // Ten elements drawn (a shorter array rounds the table to no row), twenty held.
    const truncated = DOUBLES.map((v) => v + 10);
    await socket.update(DOUBLE, {
      value: truncated,
      error: 'array truncated to 10 of 20 elements',
    });
    await expect(cell(page, EDITABLE, 0)).toHaveText('11.50');
    await editCell(page, EDITABLE, 0, '3');
    await expectNoWrite(page, puts, 1, 'a truncated array takes no element write');
    await paste(page, EDITABLE, '5,6');
    await expectNoWrite(page, puts, 1, 'a truncated array takes no paste');
  });

  test('a table on a CHAR channel shows and writes the bytes', async ({ page }) => {
    const { puts } = await open(page, TESTS);
    await tablesTab(page);

    const bytes = 'w-415';
    await expect(cell(page, bytes, 0)).toHaveText('72');
    await expect(cell(page, bytes, 1)).toHaveText('105');
    await editCell(page, bytes, 1, '106');
    await expect.poll(() => puts.count).toBe(1);
    expect(puts.writes[0]!.pv).toBe(CHAR);
    expect(lastWritten(puts)).toEqual(replaced(BYTES, { 1: 106 }));
  });

  test('a text input on the same CHAR channel shows its text; the dialog shows numbers', async ({
    page,
  }) => {
    const { puts } = await open(page, CHAR_SCREEN, {
      confirmWrites: true,
      extra: [CHAR_SCREEN],
    });

    await expect(node(page, 'c-text').locator('input')).toHaveValue('Hi');
    await expect(cell(page, 'c-table', 0)).toHaveText('72');
    await expect(cell(page, 'c-table', 1)).toHaveText('105');

    await editCell(page, 'c-table', 1, '106');
    await expect(dialog(page)).toBeVisible();
    await expect(page.getByTestId('canopy-write-value')).toHaveText('[1] 105 → 106');
    await expect(page.getByTestId('canopy-write-elements')).toHaveText('of 10 elements');
    await confirmButton(page).click();
    await expect.poll(() => puts.count).toBe(1);
    expect(lastWritten(puts)).toEqual(replaced(BYTES, { 1: 106 }));
  });

  test('a decimal table edits a numeric array and offers nothing on a string array', async ({
    page,
  }) => {
    const { puts, socket } = await open(page, TESTS);
    await tablesTab(page);

    // Positive control: numeric.
    await editCell(page, EDITABLE, 0, '3');
    await expect.poll(() => puts.count).toBe(1);

    // Ten strings, so the table still draws its row of cells.
    await socket.update(DOUBLE, { value: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'] });
    await expect(table(page, EDITABLE)).not.toHaveAttribute('data-editable', 'true');
    await expectNoEditor(page, EDITABLE, 0);
    await expectNoPaste(page, EDITABLE, pvMenu(page), '1,2');
    await expectNoWrite(page, puts, 1, 'a string array takes no element write');
  });
});

/**
 * A pv-text-input and a waveform table on one CHAR channel: no converted
 * screen holds such a text input, so the screen is built here.
 */
const CHAR_SCREEN: ScreenSource = {
  id: 'char-channel',
  json: () => ({
    schemaVersion: '1.0',
    kind: 'screen',
    id: `${FOLDER}/char-channel`,
    metadata: {
      title: 'CHAR channel',
      source: { type: 'hand-authored' },
      size: { width: 900, height: 200 },
    },
    macros: [],
    root: {
      id: 'c-root',
      type: 'absolute-canvas',
      props: { width: 900, height: 200 },
      geometry: { x: 0, y: 0, width: 900, height: 200 },
      children: [
        {
          id: 'c-text',
          type: 'pv-text-input',
          props: { pv: CHAR },
          geometry: { x: 10, y: 10, width: 200, height: 30 },
        },
        {
          id: 'c-table',
          type: 'waveform-table',
          props: { pv: CHAR, rows: 0, columns: 10, columnWidth: 80, editable: true },
          geometry: { x: 10, y: 60, width: 826, height: 70 },
        },
      ],
    },
  }),
} as ScreenSource;
