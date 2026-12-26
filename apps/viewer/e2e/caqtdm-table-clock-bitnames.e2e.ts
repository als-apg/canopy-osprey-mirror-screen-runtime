// caQtDM's caTable, caClock, caBitnames and caMimeDisplay, checked in the
// browser on converted screens (fixtures/drafts/caqtdm-pages, see
// fixtures/SOURCES.md): tables-clock-bitnames.ui (made for these classes),
// caQtDM_Tests/tests.ui and TST-CAQTDM-MAIN.ui, fed by the Hare websocket mock.
//
// - caTable draws one row per channel with its value and units, Qt's numbered
//   row and column headers, `NC` in a lost channel's value and units cells,
//   and in Alarm mode colours a numeric row by its User limits (major outside,
//   no alarm inside), an enum row by its channel severity.
// - caClock shows the page clock's time in InternalTime (local) mode and the
//   time each update arrived in ReceiveTime (receive) mode, starts green in
//   Alarm mode, takes each update's severity in receive mode, and shows the
//   disconnected cue when its `pv` is lost.
// - caBitnames labels its bits with the enum states of its names channel from
//   `shift` onward, shows bit numbers before that channel connects and keeps
//   its last labels after it is lost; only its value channel drives the cue.
// - caMimeDisplay: an http entry opens a new tab, a file entry shows the
//   viewer's named refusal, and a one-entry display opens on a click.
//
// A failure here is a product defect to report, never an assertion to loosen.

import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, sendUpdate as update } from './hostFixture';
import type { MachineSocket, MockChannel } from './hostFixture';
import { installManualEngine } from './formulaEngineMock';
import { clickTab, node, press } from './screenNodes';

test.describe.configure({ timeout: 60_000 });
// Clock times are stated in UTC, so the shown local time is known.
test.use({ timezoneId: 'UTC' });

const PREFIX = '/x/y/';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const DRAFTS = join(HERE, 'fixtures', 'drafts');
const FOLDER = 'caqtdm-pages';

// --- channel data --------------------------------------------------------------------

/** tables-clock-bitnames: the names channel's enum states, label per absolute bit. */
const BIT_NAMES = ['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6'];

/** tables-clock-bitnames' channels: bits 2 and 4 of FX:BITS set (0b10100). */
function classChannels(over: Record<string, MockChannel> = {}): Record<string, MockChannel> {
  return {
    // Outside the table's User limits [0, 10].
    'FX:TABLE:VALUE': { value: 12.5, units: 'mA', precision: 2 },
    'FX:TABLE:STATE': { value: 1, enumChoices: ['Off', 'On'], severity: 'MINOR' },
    'FX:CLOCK': { value: 1, precision: 0 },
    'FX:BITS': { value: 0b10100, precision: 0 },
    'FX:BITS:NAMES': { value: 0, enumChoices: BIT_NAMES },
    ...over,
  };
}

const MBBO = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** tests.ui's and TST-CAQTDM-MAIN's channels (DEVICE=GM84). */
const CORPUS_CHANNELS: Record<string, MockChannel> = {
  // tests.ui's table: User limits [0, 1].
  'ACM:TEST:AO': { value: 0.5, units: 'V', precision: 3 },
  'QUAD:SOL:1': { value: 3, units: 'A', precision: 1 },
  'QUAD:IST:2': { value: 0, connected: false },
  'ACM:COUNT:1': { value: 5, precision: 0 },
  'ACM:TEST:MBBO': { value: 0, enumChoices: MBBO },
  // TST-CAQTDM-MAIN's table: Channel limits, so the channel's own severity.
  'GM84:TEST-AO': { value: 3.25, units: 'mm', precision: 2, severity: 'MINOR' },
  'GM84:#VALUE': { value: 0.25, units: 'V', precision: 2, severity: 'MAJOR' },
  'GM84:#INCVAL': { value: 0.1, units: 'V', precision: 2 },
  'GM84:TEST-AO.HOPR': { value: 100, units: 'mm', precision: 1 },
};

// --- helpers ---------------------------------------------------------------------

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

const ENTRIES = folderEntries();

/** Opens drafts/caqtdm-pages/<id> in hare mode with `channels`. */
async function open(
  page: Page,
  id: string,
  channels: Record<string, MockChannel>,
  query = ''
): Promise<MachineSocket> {
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    await route.fulfill({
      response,
      json: { ...manifest, screens: [...manifest.screens, ...ENTRIES] },
    });
  });
  await installManualEngine(page);
  const socket = await installHareMock(page, { channels });
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${id}${query}`);
  await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
  return socket;
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

/** The hare frame saying channel `pv` is disconnected. */
const disconnect = (socket: MachineSocket, pv: string, valueKind = 'scalar') =>
  update(socket, pv, 0, { severity: 'INVALID', connected: false, valueKind });

/** WCAG 2 contrast ratio of two computed `rgb(r, g, b)` colours. */
function contrast(a: string, b: string): number {
  const lum = (css: string): number => {
    const [r, g, bl] = (css.match(/\d+/g) ?? []).map((v) => {
      const c = Number(v) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const row = (table: Locator, i: number) => table.locator(`tr[data-row="${i}"]`);
const cell = (table: Locator, i: number, name: 'name' | 'value' | 'units') =>
  row(table, i).locator(`td[data-cell="${name}"]`);

/** Row `i` shows `value` and `units`, coloured as `alarm` (undefined = uncoloured). */
async function expectRow(
  table: Locator,
  i: number,
  value: string | RegExp,
  units: string,
  alarm?: string
): Promise<void> {
  await expect(cell(table, i, 'value')).toHaveText(value);
  await expect(cell(table, i, 'units')).toHaveText(units);
  for (const c of ['value', 'units'] as const) {
    if (alarm === undefined) await expect(cell(table, i, c)).not.toHaveAttribute('data-alarm');
    else await expect(cell(table, i, c)).toHaveAttribute('data-alarm', alarm);
  }
}

const UTC = (h: number, m: number, s: number) => Date.UTC(2026, 11, 16, h, m, s);

const clockOf = (page: Page, id: string) => node(page, id).locator('[data-widget="analog-clock"]');

/** The clock shows `HH:MM:SS` (its data-time and the svg's accessible name). */
async function expectClockAt(clock: Locator, hms: string): Promise<void> {
  await expect(clock).toHaveAttribute('data-time', new RegExp(`^${hms}\\.\\d{3}$`));
  await expect(clock.locator('svg')).toHaveAttribute('aria-label', `clock ${hms}`);
}

/**
 * The rim is drawn in the NO_ALARM colour (caQtDM's green): the alarm token,
 * resolved to the screen scheme's OK colour, and not the authored baseColor.
 * (The e2e config's scheme states its own OK colour, so the test compares with
 * the token as resolved on the rim, not with a fixed green.)
 */
async function expectGreenRim(clock: Locator): Promise<void> {
  const rim = clock.locator('circle[data-part="rim"]');
  await expect(rim).toHaveAttribute('fill', 'var(--pydm-alarm-none)');
  const [fill, ok, base] = await rim.evaluate((el) => {
    const probe = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    el.parentNode!.appendChild(probe);
    probe.setAttribute('fill', '#a0a0a4');
    const baseFill = getComputedStyle(probe).fill;
    probe.remove();
    return [
      getComputedStyle(el).fill,
      getComputedStyle(el).getPropertyValue('--pydm-alarm-none').trim(),
      baseFill,
    ];
  });
  expect(ok).not.toBe('');
  expect(fill).not.toBe(base);
  const probeOk = await rim.evaluate((el, colour) => {
    const probe = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    el.parentNode!.appendChild(probe);
    probe.setAttribute('fill', colour);
    const f = getComputedStyle(probe).fill;
    probe.remove();
    return f;
  }, ok);
  expect(fill).toBe(probeOk);
}

const rimFill = (clock: Locator) => clock.locator('circle[data-part="rim"]');

// --- caTable ---------------------------------------------------------------------

test.describe('caTable', () => {
  test('tables-clock-bitnames: rows with values and units, numbered headers, User-limit colours, NC when lost', async ({
    page,
  }) => {
    const socket = await open(page, 'tables-clock-bitnames', classChannels());
    const table = node(page, 'w-003').locator('[data-widget="pv-table"] table');
    await expect(table).toBeVisible();

    // Qt's numbered headers: columns 1..3 after an empty corner, rows 1..3.
    await expect(table.locator('thead th')).toHaveText(['', '1', '2', '3']);
    await expect(table.locator('tbody th')).toHaveText(['1', '2', '3']);
    await expect(table.locator('td[data-cell="name"]')).toHaveText([
      'FX:TABLE:VALUE',
      'FX:TABLE:STATE',
      'fxsoft',
    ]);

    // 12.5 is outside the User limits [0, 10]: major.
    await expectRow(table, 0, '12.50', 'mA', 'MAJOR');
    // The enum row shows its state and takes the channel's severity.
    await expectRow(table, 1, 'On', '', 'MINOR');
    // The soft variable (init 2.5) is inside the limits, at its own precision 3.
    await expect(cell(table, 2, 'value')).toHaveText('2.500');
    await expect(cell(table, 2, 'value')).toHaveAttribute('data-alarm', 'NO_ALARM');
    await shot(page, 'catable-tables-clock-bitnames');

    // Back inside the limits: no alarm.
    await update(socket, 'FX:TABLE:VALUE', 5);
    await expectRow(table, 0, '5.00', 'mA', 'NO_ALARM');
    // At the limit itself: still inside.
    await update(socket, 'FX:TABLE:VALUE', 10);
    await expectRow(table, 0, '10.00', 'mA', 'NO_ALARM');
    // Below the low limit: major.
    await update(socket, 'FX:TABLE:VALUE', -0.5);
    await expectRow(table, 0, '-0.50', 'mA', 'MAJOR');

    // A lost channel writes NC in its value and units cells, disconnected colour.
    await disconnect(socket, 'FX:TABLE:VALUE');
    await expectRow(table, 0, 'NC', 'NC', 'DISCONNECTED');
    await disconnect(socket, 'FX:TABLE:STATE', 'enum');
    await expectRow(table, 1, 'NC', 'NC', 'DISCONNECTED');
    // The other rows still draw, and the table carries no whole-widget cue.
    await expect(cell(table, 2, 'value')).toHaveText('2.500');
    await expect(node(page, 'w-003')).not.toHaveAttribute('data-pv-state', 'disconnected');
    await shot(page, 'catable-tables-clock-bitnames-lost');

    // Reconnected, it draws its value again.
    await update(socket, 'FX:TABLE:VALUE', 7);
    await expectRow(table, 0, '7.00', 'mA', 'NO_ALARM');
  });

  test('tests.ui: four channels, User limits [0, 1], an unconnected channel shows NC', async ({
    page,
  }) => {
    await open(page, 'tests', CORPUS_CHANNELS);
    await clickTab(page, 'w-002', 1);
    await clickTab(page, 'w-216', 10);
    const table = node(page, 'w-404').locator('[data-widget="pv-table"] table');
    await expect(table).toBeVisible();
    await expect(table.locator('thead th')).toHaveText(['', '1', '2', '3']);
    await expect(table.locator('tbody th')).toHaveText(['1', '2', '3', '4']);
    await expectRow(table, 0, '0.500', 'V', 'NO_ALARM');
    await expectRow(table, 1, '3.0', 'A', 'MAJOR');
    await expectRow(table, 2, 'NC', 'NC', 'DISCONNECTED');
    await expectRow(table, 3, '5', '', 'MAJOR');
    await shot(page, 'catable-tests-ui');
  });

  test('TST-CAQTDM-MAIN: uncoloured without Alarm mode; Channel limits colour by the channel severity', async ({
    page,
  }) => {
    const socket = await open(page, 'Display/TST-CAQTDM-MAIN', CORPUS_CHANNELS, '?DEVICE=GM84');
    // The opening page (6) holds a table in Static colour mode: never coloured.
    const plain = node(page, 'w-521').locator('[data-widget="pv-table"] table');
    await expect(plain).toBeVisible();
    await expect(plain.locator('td[data-cell="name"]')).toHaveText([
      'GM84:#VALUE',
      'GM84:#INCVAL',
      'GM84:TEST-AO.HOPR',
    ]);
    await expectRow(plain, 0, '0.25', 'V');
    await expectRow(plain, 1, '0.10', 'V');
    await expectRow(plain, 2, '100.0', 'mm');
    await shot(page, 'catable-tst-main-static');

    // The Alarms page (0) holds an Alarm-mode table with Channel limits.
    await clickTab(page, 'w-002', 0);
    const table = node(page, 'w-062').locator('[data-widget="pv-table"] table');
    await expect(table).toBeVisible();
    await expect(table.locator('td[data-cell="name"]')).toHaveText(['GM84:TEST-AO']);
    await expectRow(table, 0, '3.25', 'mm', 'MINOR');
    // caQtDM colours the text and keeps the row's colour; values sit right.
    // MINOR is ND-87's dark amber, where caQtDM's yellow cannot be read on the row.
    const look = await cell(table, 0, 'value').evaluate((el) => {
      const name = el.parentElement?.querySelector('td[data-cell="name"]');
      const s = getComputedStyle(el);
      return {
        color: s.color,
        align: s.textAlign,
        rowFill: s.backgroundColor === (name ? getComputedStyle(name).backgroundColor : ''),
        row: s.backgroundColor,
      };
    });
    expect(look).toMatchObject({ color: 'rgb(142, 106, 0)', align: 'right', rowFill: true });
    expect(contrast(look.color, look.row)).toBeGreaterThanOrEqual(4.5);
    // The 120 px box is narrower than its columns: it scrolls, with a drawn
    // scroll bar, so the value can be brought into view.
    const box = node(page, 'w-062').locator('[data-widget="pv-table"] [data-scroll-viewport]');
    await expect(node(page, 'w-062').locator('[data-scroll-bar="horizontal"]')).toBeVisible();
    const sizes = await box.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(sizes.scroll).toBeGreaterThan(sizes.client);
    await box.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
    await expect(cell(table, 0, 'value')).toBeInViewport();
    await box.evaluate((el) => el.scrollTo({ left: 0 }));
    await update(socket, 'GM84:TEST-AO', 4.5, { severity: 'MAJOR' });
    await expectRow(table, 0, '4.50', 'mm', 'MAJOR');
    await disconnect(socket, 'GM84:TEST-AO');
    await expectRow(table, 0, 'NC', 'NC', 'DISCONNECTED');
    await shot(page, 'catable-tst-main');
  });
});

// --- caClock ---------------------------------------------------------------------

test.describe('caClock', () => {
  test('local mode shows the page clock and starts green in Alarm mode', async ({ page }) => {
    await page.clock.setFixedTime(UTC(3, 4, 5));
    await open(page, 'tables-clock-bitnames', classChannels());
    const clock = clockOf(page, 'w-005');
    await expectClockAt(clock, '03:04:05');
    await expectGreenRim(clock);
    // The face follows the page clock, redrawn every second.
    await page.clock.setFixedTime(UTC(9, 41, 30));
    await expectClockAt(clock, '09:41:30');
    await expectGreenRim(clock);
    await shot(page, 'caclock-local');
  });

  test('receive mode shows the update time, green at start, each update severity, cue when lost', async ({
    page,
  }) => {
    await page.clock.setFixedTime(UTC(1, 2, 3));
    const socket = await open(page, 'tables-clock-bitnames', classChannels());
    const clock = clockOf(page, 'w-004');
    // The first update arrived at 01:02:03, with no alarm: green.
    await expectClockAt(clock, '01:02:03');
    await expectGreenRim(clock);
    await expect(node(page, 'w-004')).toHaveAttribute('data-pv-state', 'connected');

    // The page clock moves on; the receive clock holds the update time
    // while the local clock beside it follows.
    await page.clock.setFixedTime(UTC(5, 6, 7));
    await expectClockAt(clockOf(page, 'w-005'), '05:06:07');
    await expectClockAt(clock, '01:02:03');

    // An update arrives: its time and severity are shown.
    await update(socket, 'FX:CLOCK', 2, { severity: 'MAJOR' });
    await expectClockAt(clock, '05:06:07');
    // The MAJOR colour: caQtDM's AL_RED (caclock.cpp:143-144, alarmdefs.h:34).
    // The table beside it draws its MAJOR text in ND-87's darker red, a shade
    // for text on the table's rows only.
    await expect
      .poll(() => rimFill(clock).evaluate((el) => getComputedStyle(el).fill))
      .toBe('rgb(255, 0, 0)');
    await shot(page, 'caclock-receive-major');
    await page.clock.setFixedTime(UTC(5, 6, 30));
    await update(socket, 'FX:CLOCK', 3, { severity: 'NO_ALARM' });
    await expectClockAt(clock, '05:06:30');
    await expectGreenRim(clock);

    // A lost pv: the whole-widget disconnected cue.
    await disconnect(socket, 'FX:CLOCK');
    await expect(node(page, 'w-004')).toHaveAttribute('data-pv-state', 'disconnected');
    // The local clock has no channel and no cue.
    await expect(node(page, 'w-005')).not.toHaveAttribute('data-pv-state', 'disconnected');
    await shot(page, 'caclock-receive-lost');
  });
});

// --- caBitnames ------------------------------------------------------------------

const labelsOf = (page: Page, id: string) => node(page, id).locator('.carbon-pv-byte__label');

test.describe('caBitnames', () => {
  test('tables-clock-bitnames: labels from shift onward, bit numbers before the names connect, last labels after loss', async ({
    page,
  }) => {
    const socket = await open(
      page,
      'tables-clock-bitnames',
      classChannels({ 'FX:BITS:NAMES': { value: 0, enumChoices: BIT_NAMES, connected: false } })
    );
    const bits = node(page, 'w-006');
    await expect(bits.locator('.carbon-pv-byte__led')).toHaveCount(8);
    // The names channel never connected: bit numbers, from shift 2.
    await expect(labelsOf(page, 'w-006')).toHaveText(['2', '3', '4', '5', '6', '7', '8', '9']);
    await expect(bits).toHaveAttribute('data-pv-state', 'connected');
    await shot(page, 'cabitnames-numbers');

    // The names connect: its states from bit 2 on, bit numbers past the last state.
    await update(socket, 'FX:BITS:NAMES', 0, { valueKind: 'enum' });
    const named = ['n2', 'n3', 'n4', 'n5', 'n6', '7', '8', '9'];
    await expect(labelsOf(page, 'w-006')).toHaveText(named);
    await shot(page, 'cabitnames-named');

    // The names lost: its last labels stay, and no cue (only the value channel drives it).
    await disconnect(socket, 'FX:BITS:NAMES', 'enum');
    await page.waitForTimeout(300);
    await expect(labelsOf(page, 'w-006')).toHaveText(named);
    await expect(bits).toHaveAttribute('data-pv-state', 'connected');

    // The value channel lost: the disconnected cue.
    await disconnect(socket, 'FX:BITS');
    await expect(bits).toHaveAttribute('data-pv-state', 'disconnected');
    await shot(page, 'cabitnames-lost');
  });

  test('tests.ui: three bits named by ACM:TEST:MBBO from bit 0', async ({ page }) => {
    const socket = await open(page, 'tests', CORPUS_CHANNELS);
    await clickTab(page, 'w-002', 1);
    await clickTab(page, 'w-216', 12);
    await expect(labelsOf(page, 'w-422')).toHaveText(['zero', 'one', 'two']);
    await expect(node(page, 'w-422')).toHaveAttribute('data-pv-state', 'connected');
    await shot(page, 'cabitnames-tests-ui');
    await disconnect(socket, 'ACM:COUNT:1');
    await expect(node(page, 'w-422')).toHaveAttribute('data-pv-state', 'disconnected');
  });
});

// --- caMimeDisplay ---------------------------------------------------------------

test.describe('caMimeDisplay', () => {
  test.beforeEach(async ({ page }) => {
    // The web entries open example.org pages; answer them locally.
    await page
      .context()
      .route('https://example.org/**', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<title>stub</title><p>stub page</p>' })
      );
  });

  test('the http entry opens a new tab', async ({ page }) => {
    await open(page, 'tables-clock-bitnames', classChannels());
    await press(page, node(page, 'w-007'));
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem')).toHaveText(['1', '2']);
    const [tab] = await Promise.all([
      page.context().waitForEvent('page'),
      menu.getByRole('menuitem', { name: '1', exact: true }).click(),
    ]);
    await expect.poll(() => tab.url()).toBe('https://example.org/help.html');
    await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
  });

  test('the file entry shows the named refusal', async ({ page }) => {
    await open(page, 'tables-clock-bitnames', classChannels());
    const refusal = 'Opens help.html; not available here';
    // The display names the refusal before any click.
    await expect(
      page
        .locator(
          `[data-node-id="w-007"][title="${refusal}"], [data-node-id="w-007"] [title="${refusal}"]`
        )
        .first()
    ).toBeAttached();
    await press(page, node(page, 'w-007'));
    // In the menu the file entry is offered refused, with the viewer's words.
    const item = page.getByRole('menu').getByRole('menuitem', { name: '2', exact: true });
    await expect(item).toHaveAttribute('aria-disabled', 'true');
    await expect(item).toHaveAttribute('title', refusal);
    await expect(
      page.getByRole('menu').getByRole('menuitem', { name: '1', exact: true })
    ).not.toHaveAttribute('aria-disabled', 'true');
    await shot(page, 'camimedisplay-file-refused');
    // A pointer press on it opens nothing.
    await press(page, item);
    await page.waitForTimeout(300);
    expect(page.context().pages()).toHaveLength(1);
    await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
  });

  test('a one-entry display opens on a click', async ({ page }) => {
    await open(page, 'tables-clock-bitnames', classChannels());
    const [tab] = await Promise.all([
      page.context().waitForEvent('page'),
      press(page, node(page, 'w-008')),
    ]);
    await expect.poll(() => tab.url()).toBe('https://example.org/');
    // No menu came up for one entry.
    await expect(page.getByRole('menu')).toHaveCount(0);
  });
});
