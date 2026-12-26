/**
 * A control whose channel denies write access writes nothing on its gesture.
 * caQtDM draws it as a writable one and shows only its forbidden
 * cursor (catextentry.cpp:111-114, camenu.cpp:291); CANOPY also marks it as
 * one that writes nothing (ND-115): the read-only frame, aria-disabled, and
 * the reason as its hover, following the access live. A page sender of every
 * type still switches its page and writes nothing, so it stays plain and its
 * hover says it only switches. A channel whose access is not known
 * stays as it is.
 *
 * pages-write-denied holds the page senders; a probe built from tests.ui's
 * own writers (one of each kind, each on a channel of its own) holds the rest.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute } from './hostFixture';
import type { MachineSocket, MockChannel, PvWrites } from './hostFixture';
import { buildHareFrames } from './hareFrames';
import { installManualEngine } from './formulaEngineMock';
import { tableFit } from './tableFit';
import { node, press } from './screenNodes';

test.describe.configure({ timeout: 60_000 });

const PREFIX = '/x/y/';
const DRAFTS = join(fileURLToPath(new URL('.', import.meta.url)), 'fixtures', 'drafts');
const FOLDER = 'caqtdm-pages';
const NOT_WRITABLE = 'The channel does not accept writes';
const ONLY_SWITCHES = `${NOT_WRITABLE}. This control only switches the page; it writes nothing.`;
const THEMES = ['light', 'dark'] as const;

/** tests.ui's writers the probe shows, one of each kind, by node id. */
const PROBE: Record<string, string> = {
  entry: 'w-259',
  menu: 'w-482',
  'choice buttons': 'w-284',
  slider: 'w-558',
  wheel: 'w-049',
  toggle: 'w-378',
  table: 'w-407',
  button: 'w-572',
};
const probeChannel = (kind: string) => `TEST:PROBE:${kind.replace(/\W/g, '_').toUpperCase()}`;

interface Node {
  id: string;
  type: string;
  props: Record<string, unknown>;
  geometry: { x: number; y: number; width: number; height: number };
  children?: Node[];
}

/** The probe screen: each writer of PROBE in a column, on its own channel. */
function probeScreen(): object {
  const doc = JSON.parse(readFileSync(join(DRAFTS, FOLDER, 'tests.screen.json'), 'utf8')) as {
    root: Node;
  };
  const byId = new Map<string, Node>();
  const walk = (n: Node) => {
    byId.set(n.id, n);
    for (const c of n.children ?? []) walk(c);
  };
  walk(doc.root);
  let y = 10;
  let screenWidth = 0;
  const children = Object.entries(PROBE).map(([kind, id]) => {
    const n = byId.get(id)!;
    // Its own size: a node cut shorter than its widget draws over the next one.
    const { width, height } = n.geometry;
    screenWidth = Math.max(screenWidth, width + 20);
    const node = {
      ...n,
      props: { ...n.props, pv: probeChannel(kind) },
      geometry: { x: 10, y, width, height },
    };
    y += height + 12;
    return node;
  });
  const own = JSON.parse(
    readFileSync(join(DRAFTS, FOLDER, 'pages-write-denied.screen.json'), 'utf8')
  ) as { root: Node; metadata: Record<string, unknown> };
  return {
    ...own,
    metadata: { ...own.metadata, size: { width: screenWidth, height: y + 10 } },
    root: {
      ...own.root,
      geometry: { ...own.root.geometry, width: screenWidth, height: y + 10 },
      children,
    },
  };
}

function channels(writable: boolean | null): Record<string, MockChannel> {
  const states = ['Zero', 'One', 'Two'];
  const out: Record<string, MockChannel> = {
    'TEST:DENIED:MENU': { value: 0, enumChoices: states, writable: false },
    'TEST:DENIED:BTN': { value: 0, writable: false },
    'TEST:UNKNOWN:MENU': { value: 0, enumChoices: states, writable: null },
    'TEST:UNKNOWN:BTN': { value: 0, writable: null },
  };
  for (const kind of Object.keys(PROBE)) {
    out[probeChannel(kind)] =
      kind === 'table'
        ? { value: [1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5, 10.5], precision: 2, writable }
        : kind === 'menu' || kind === 'choice buttons'
          ? { value: 1, enumChoices: states, writable }
          : { value: 1, displayLow: 0, displayHigh: 10, writable };
  }
  return out;
}

async function open(
  page: Page,
  theme: string,
  probe: boolean,
  table: Record<string, MockChannel>,
  writes?: (w: PvWrites) => void
): Promise<MachineSocket> {
  const entries: object[] = [];
  for (const e of readdirSync(join(DRAFTS, FOLDER))) {
    if (!e.endsWith('.screen.json')) continue;
    const rel = relative(DRAFTS, join(DRAFTS, FOLDER, e));
    const sid = rel.slice(0, -'.screen.json'.length);
    entries.push({
      id: sid,
      kind: 'ir',
      title: sid,
      category: 'drafts',
      path: rel,
      schemaVersion: '1.0',
    });
  }
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const m = (await response.json()) as { screens: object[] };
    await route.fulfill({ response, json: { ...m, screens: [...m.screens, ...entries] } });
  });
  if (probe) {
    await page.route(`**/drafts/${FOLDER}/pages-write-denied.screen.json`, (route) =>
      route.fulfill({ json: probeScreen() })
    );
  }
  await installManualEngine(page);
  const socket = await installHareMock(page, { channels: table, confirmWrites: false });
  if (writes) writes(await installPvWriteRoute(page));
  // Tall enough that the write notices, bottom left, lie below every probe.
  await page.setViewportSize({ width: 1400, height: 1400 });
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/pages-write-denied?theme=${theme}`);
  await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
  return socket;
}

/** Tells the page the access of `pvs` changed: the server's meta for them, anew. */
async function access(
  socket: MachineSocket,
  table: Record<string, MockChannel>,
  pvs: string[],
  writable: boolean
): Promise<void> {
  for (const pv of pvs) table[pv] = { ...table[pv], writable };
  await socket.send(buildHareFrames({ type: 'initial', pvs, channels: table }));
}

const frame = (page: Page, id: string): Locator =>
  node(page, id).locator(':scope > [data-canopy-read-only]');

async function expectDenied(page: Page, id: string): Promise<void> {
  await expect(frame(page, id), `${id} framed`).toHaveCount(1);
  await expect(node(page, id)).toHaveAttribute('aria-disabled', 'true');
  await expect(node(page, id)).toHaveAttribute('title', NOT_WRITABLE);
}

async function expectPlain(page: Page, id: string): Promise<void> {
  await expect(frame(page, id), `${id} not framed`).toHaveCount(0);
  await expect(node(page, id)).not.toHaveAttribute('aria-disabled', 'true');
}

/**
 * What a widget lays out, as the node holds it: the box of the element that
 * holds the widget, and every text it draws (scale labels, fitted labels, the
 * value) with the box of its glyphs (an entry's: of its field) and its font
 * size, all relative to the node.
 */
async function layoutOf(page: Page, id: string): Promise<string[]> {
  return node(page, id).evaluate((el) => {
    const at = el.getBoundingClientRect();
    const r = (b: DOMRect) =>
      [b.x - at.x, b.y - at.y, b.width, b.height].map((v) => Math.round(v * 10) / 10).join(',');
    const held = el.firstElementChild;
    const out = [`held ${held ? r(held.getBoundingClientRect()) : 'none'}`];
    for (const e of Array.from(el.querySelectorAll('*'))) {
      const texts = Array.from(e.childNodes).filter(
        (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== ''
      );
      const value = e instanceof HTMLInputElement && e.type === 'text' ? e.value : '';
      if (texts.length === 0 && value === '') continue;
      const style = getComputedStyle(e);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      let box = e.getBoundingClientRect();
      if (texts.length > 0) {
        const range = document.createRange();
        range.setStartBefore(texts[0]!);
        range.setEndAfter(texts[texts.length - 1]!);
        box = range.getBoundingClientRect();
      }
      const text =
        texts
          .map((n) => n.textContent ?? '')
          .join('')
          .trim() || value;
      out.push(`"${text}" ${r(box)} ${style.fontSize}`);
    }
    return out;
  });
}

/** Where a table's cell grid starts inside its node (its scroll viewport), x and y. */
async function gridAt(page: Page, id: string): Promise<[number, number]> {
  return node(page, id).evaluate((el) => {
    const at = el.getBoundingClientRect();
    const vp = el.querySelector('[data-scroll-viewport]')!.getBoundingClientRect();
    return [vp.x - at.x, vp.y - at.y].map((v) => Math.round(v * 10) / 10) as [number, number];
  });
}

/** `layout`'s texts and font sizes, without where each lies. */
function textsOf(layout: readonly string[]): string[] {
  return layout.map((line) => line.replace(/ -?[\d.]+,-?[\d.]+,[\d.]+,[\d.]+ (?=[\d.]+px$)/, ' '));
}

/** Whether two layouts match, each figure within `tolerance` px, every other word equal. */
function sameLayout(a: readonly string[], b: readonly string[], tolerance: number): boolean {
  const words = (line: string) => line.split(/(-?\d+(?:\.\d+)?)/);
  return (
    a.length === b.length &&
    a.every((line, i) => {
      const x = words(line);
      const y = words(b[i]!);
      return (
        x.length === y.length &&
        x.every((w, k) =>
          k % 2 === 1 ? Math.abs(Number(w) - Number(y[k])) <= tolerance + 1e-9 : w === y[k]
        )
      );
    })
  );
}

/** Each probe writer's own gesture, as an operator makes it. */
const GESTURE: Record<string, (page: Page, n: Locator) => Promise<void>> = {
  // An entry and a table cell take the value as typed over their text; a
  // denied one is not editable and gets the keys as they come.
  entry: async (page, n) => {
    const input = n.locator('input').first();
    await press(page, input);
    if (await input.isEditable()) await input.fill('7');
    else await page.keyboard.type('7');
    await page.keyboard.press('Enter');
  },
  menu: async (page, n) => {
    await press(page, n);
    const option = page.getByRole('option').last();
    if (await option.isVisible().catch(() => false)) await option.click();
    else {
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
    }
  },
  'choice buttons': async (page, n) => press(page, n.locator('[role="radio"]').last()),
  slider: async (page, n) => {
    await press(page, n.locator('[role="slider"]').first());
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowRight');
  },
  wheel: async (page, n) => press(page, n.getByRole('button', { name: /increase/i }).last()),
  toggle: async (page, n) => press(page, n.locator('label').first()),
  table: async (page, n) => {
    // A denied cell opens no editor; its double click goes through all the same.
    await n.locator('td[data-cell="0"]').first().dblclick({ force: true });
    const editor = n.locator('input[data-cell-editor]').first();
    const opened = await editor
      .waitFor({ state: 'visible', timeout: 1000 })
      .then(() => true)
      .catch(() => false);
    if (opened && (await editor.isEditable())) await editor.fill('7');
    else await page.keyboard.type('7');
    await page.keyboard.press('Enter');
  },
  button: async (page, n) => press(page, n),
};

const writesTo = (w: PvWrites, pv: string) => w.writes.filter((x) => x.pv === pv).length;

/** The page pages-write-denied's stack (w-007) shows, by its selected tab. */
async function expectPage(page: Page, index: number): Promise<void> {
  const shown = () =>
    node(page, 'w-007').evaluate((el) => {
      const pages = el.querySelector('[data-tab-pages]');
      if (pages === null) return -1;
      const tabs = [...pages.querySelectorAll(':scope > [data-tab-bar] [role="tab"]')];
      return tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
    });
  await expect.poll(shown, `w-007 shows page ${index}`).toBe(index);
}

for (const theme of THEMES) {
  test(`every writer kind keeps its layout as access flips: same scale, same fitted text, a table's grid inside the frame (${theme})`, async ({
    page,
  }) => {
    const table = channels(true);
    const socket = await open(page, theme, true, table);
    const all = Object.keys(PROBE).map(probeChannel);
    const allowed = new Map<string, string[]>();
    for (const id of Object.values(PROBE)) allowed.set(id, await layoutOf(page, id));
    const tableGrid = await gridAt(page, PROBE.table!);
    const allowedFit = await tableFit(page, PROBE.table!);
    await access(socket, table, all, false);
    for (const id of Object.values(PROBE)) await expectDenied(page, id);
    // A table's cell grid keeps its room inside the frame: it starts
    // inside the frame, the same step across and down, and is laid out in the
    // room left: the same texts in the same size, the same rows in view, the
    // same bars, and nothing past the viewport, as its columns stretch to it
    // (cawavetable.cpp:93-95).
    const deniedGrid = await gridAt(page, PROBE.table!);
    expect(tableGrid, 'an allowed table grid fills its box').toEqual([0, 0]);
    expect(deniedGrid[0], 'a denied table grid starts inside the frame').toBeGreaterThan(0);
    expect(deniedGrid[1]).toBe(deniedGrid[0]);
    const deniedFit = await tableFit(page, PROBE.table!);
    expect(allowedFit.over, 'an allowed grid runs past nothing').toBe(0);
    expect(deniedFit.over, 'a denied grid runs past nothing').toBe(0);
    expect(deniedFit.bars, 'the same bars').toEqual(allowedFit.bars);
    expect(deniedFit.rows, 'the same rows in view').toEqual(allowedFit.rows);
    const moved: string[] = [];
    for (const [kind, id] of Object.entries(PROBE)) {
      const drawn = await layoutOf(page, id);
      const denied = kind === 'table' ? textsOf(drawn) : drawn;
      const before = kind === 'table' ? textsOf(allowed.get(id)!) : allowed.get(id)!;
      if (!sameLayout(denied, before, 0))
        moved.push(
          `${kind} ${id}\n  allowed ${before.join(' | ')}\n  denied  ${denied.join(' | ')}`
        );
    }
    expect(moved, 'what each kind lays out, allowed then denied').toEqual([]);
  });

  test(`every writer kind: its gesture writes when allowed, nothing when denied (${theme})`, async ({
    page,
  }) => {
    for (const writable of [false, true]) {
      let writes: PvWrites = { count: 0, writes: [] };
      const table = channels(writable);
      await open(page, theme, true, table, (w) => (writes = w));
      for (const [kind, id] of Object.entries(PROBE)) {
        const pv = probeChannel(kind);
        if (!writable) await expectDenied(page, id);
        await GESTURE[kind]!(page, node(page, id));
        await page.keyboard.press('Escape');
        if (writable) {
          await expect.poll(() => writesTo(writes, pv), `${kind} ${id} writes`).toBeGreaterThan(0);
        } else {
          await page.waitForTimeout(300);
          expect(writesTo(writes, pv), `${kind} ${id} writes nothing`).toBe(0);
        }
      }
      if (!writable) expect(writes.count, 'no PUT on the denied probe').toBe(0);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });

  test(`page senders on a write-denied channel always switch, and write nothing (${theme})`, async ({
    page,
  }) => {
    let writes: PvWrites = { count: 0, writes: [] };
    const table = channels(true);
    const socket = await open(page, theme, false, table, (w) => (writes = w));
    // Every page sender, of every type, switches under the denial: none is
    // framed, and the denied ones say that they only switch.
    for (const id of ['w-002', 'w-003', 'w-004', 'w-005', 'w-006']) await expectPlain(page, id);
    for (const id of ['w-002', 'w-003', 'w-004'])
      await expect(
        node(page, id).locator(`[title="${ONLY_SWITCHES}"]`),
        `${id} hover`
      ).not.toHaveCount(0);
    await expectPage(page, 0);
    // The button switches to its page.
    await press(page, node(page, 'w-003').getByRole('button'));
    await expectPage(page, 2);
    // The menu switches to the chosen position and keeps the channel's value.
    await press(page, node(page, 'w-002'));
    await page.getByRole('option', { name: 'One' }).click();
    await expectPage(page, 1);
    await expect(node(page, 'w-002')).toContainText('Zero');
    // The radio group switches to the clicked state.
    await press(page, node(page, 'w-004').locator('[role="radio"]').last());
    await expectPage(page, 2);
    // No switch carries a write.
    await page.waitForTimeout(300);
    expect(writes.count, 'no PUT from a denied page sender').toBe(0);
    // Allowed, the same press writes: the PUT log is live.
    await access(socket, table, ['TEST:DENIED:MENU', 'TEST:DENIED:BTN'], true);
    await press(page, node(page, 'w-003').getByRole('button'));
    await expect
      .poll(() => writesTo(writes, 'TEST:DENIED:BTN'), 'allowed button writes')
      .toBeGreaterThan(0);
  });

  test(`every writer kind on a write-denied channel (${theme})`, async ({ page }) => {
    const table = channels(false);
    const socket = await open(page, theme, true, table);
    for (const id of Object.values(PROBE)) await expectDenied(page, id);
    const all = Object.keys(PROBE).map(probeChannel);
    await access(socket, table, all, true);
    for (const id of Object.values(PROBE)) await expectPlain(page, id);
    await access(socket, table, all, false);
    for (const id of Object.values(PROBE)) await expectDenied(page, id);
  });
}
