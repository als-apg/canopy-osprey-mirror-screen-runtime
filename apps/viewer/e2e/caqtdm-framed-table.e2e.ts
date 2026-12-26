/**
 * A waveform table whose writes are blocked carries the read-only frame, and
 * its cell grid is laid out inside it. The frame costs the grid
 * nothing an operator reads: caWaveTable stretches its columns to its
 * viewport (cawavetable.cpp:93-95), so the last one ends at the viewport's
 * edge, framed or not, and no horizontal bar shows, and the framed table
 * shows the same rows, and a vertical bar only where the unframed one does.
 * No text is cut in its cell.
 *
 * Each caQtDM table is drawn twice from its own fixture node: as converted
 * (blocked, framed) and without its block (a reader, unframed), both on one
 * channel with data.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { installHareMock } from './hostFixture';
import type { MockChannel } from './hostFixture';
import { installManualEngine } from './formulaEngineMock';
import { tableFit } from './tableFit';

test.describe.configure({ timeout: 60_000 });

const PREFIX = '/x/y/';
const DRAFTS = join(fileURLToPath(new URL('.', import.meta.url)), 'fixtures', 'drafts');
const FOLDER = 'caqtdm-pages';
/** The screen whose document the probe replaces in transit. */
const HOST = 'json';

interface Node {
  id: string;
  type: string;
  props: Record<string, unknown>;
  geometry: { x: number; y: number; width: number; height: number };
  children?: Node[];
}

const ten = Array.from({ length: 10 }, (_, i) => (i + 1) / 100);
const words = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta'];

/** The blocked tables of the fixtures: the screen, the node, its data, and its box where not its own. */
const TABLES: {
  screen: string;
  id: string;
  value: MockChannel['value'];
  precision?: number;
  charArray?: boolean;
  height?: number;
}[] = [
  // Ten rows, half of the fifth in view.
  { screen: 'multisoftpv', id: 'w-014', value: ten },
  { screen: 'multisoftpv', id: 'w-020', value: [1, 2, 3, 4] },
  // The header and its one row fill the box to the pixel: no vertical bar.
  { screen: 'multisoftpv', id: 'w-022', value: [1, 2, 3, 4], height: 40 },
  { screen: 'tests', id: 'w-409', value: [72, 105, 0, 0, 0, 0, 0, 0, 0, 0], charArray: true },
  { screen: 'tests', id: 'w-416', value: words },
  { screen: 'tests', id: 'w-418', value: words },
  { screen: 'json', id: 'w-016', value: ten },
  // 1.50 to 10.50 in the narrowest columns, 38 px.
  { screen: 'json', id: 'w-016', value: ten.map((_, i) => i + 1.5), precision: 2 },
  { screen: 'modbus', id: 'w-010', value: Array.from({ length: 130 }, (_, i) => i) },
];
const framedId = (i: number) => `framed-${i}`;
const plainId = (i: number) => `plain-${i}`;

function read(screen: string): { root: Node; metadata: Record<string, unknown> } {
  return JSON.parse(readFileSync(join(DRAFTS, FOLDER, `${screen}.screen.json`), 'utf8')) as {
    root: Node;
    metadata: Record<string, unknown>;
  };
}

function find(root: Node, id: string): Node {
  const stack = [root];
  for (let n = stack.pop(); n !== undefined; n = stack.pop()) {
    if (n.id === id) return n;
    stack.push(...(n.children ?? []));
  }
  throw new Error(`no node ${id}`);
}

function probeScreen(): object {
  const children: Node[] = [];
  let y = 10;
  TABLES.forEach(({ screen, id, height: stated }, i) => {
    const n = find(read(screen).root, id);
    const { width } = n.geometry;
    const height = stated ?? n.geometry.height;
    // One served channel, in place of the node's own and of its members.
    const framed: Record<string, unknown> = { ...n.props, pv: `TEST:WF:${i}` };
    delete framed.elementChannels;
    expect(typeof framed.writesBlockedReason, `${screen} ${id} is blocked`).toBe('string');
    const plain = { ...framed };
    delete plain.writesBlockedReason;
    children.push(
      { ...n, id: framedId(i), props: framed, geometry: { x: 10, y, width, height } },
      { ...n, id: plainId(i), props: plain, geometry: { x: width + 30, y, width, height } }
    );
    y += height + 10;
  });
  const own = read(HOST);
  const size = { width: 1700, height: y };
  return {
    ...own,
    metadata: { ...own.metadata, size },
    root: { ...own.root, geometry: { x: 0, y: 0, ...size }, children },
  };
}

async function open(page: Page, theme: string): Promise<void> {
  const entries = readdirSync(join(DRAFTS, FOLDER))
    .filter((e) => e.endsWith('.screen.json'))
    .map((e) => {
      const path = relative(DRAFTS, join(DRAFTS, FOLDER, e));
      const id = path.slice(0, -'.screen.json'.length);
      return { id, kind: 'ir', title: id, category: 'drafts', path, schemaVersion: '1.0' };
    });
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const m = (await response.json()) as { screens: object[] };
    await route.fulfill({ response, json: { ...m, screens: [...m.screens, ...entries] } });
  });
  await page.route(`**/drafts/${FOLDER}/${HOST}.screen.json`, (route) =>
    route.fulfill({ json: probeScreen() })
  );
  await installManualEngine(page);
  const channels: Record<string, MockChannel> = {};
  TABLES.forEach(({ value, precision = 3, charArray }, i) => {
    channels[`TEST:WF:${i}`] = { value, precision, ...(charArray ? { charArray } : {}) };
  });
  await installHareMock(page, { channels });
  await page.setViewportSize({ width: 1800, height: 1100 });
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${HOST}?theme=${theme}`);
  await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
}

for (const theme of ['light', 'dark'] as const) {
  test(`a framed table shows what the unframed one shows, with no bar across (${theme})`, async ({
    page,
  }) => {
    await open(page, theme);
    for (const [i, { screen, id }] of TABLES.entries()) {
      const what = `${screen} ${id}`;
      for (const n of [framedId(i), plainId(i)])
        await expect(
          page.locator(`[data-node-id="${n}"] [data-widget="waveform-table"]`),
          `${what} has data`
        ).toHaveAttribute('data-state', 'data');
      const frame = (n: string) => page.locator(`[data-node-id="${n}"] > [data-canopy-read-only]`);
      await expect(frame(framedId(i)), `${what} framed`).toHaveCount(1);
      await expect(frame(plainId(i)), `${what} unframed`).toHaveCount(0);

      const plain = await tableFit(page, plainId(i));
      expect(plain.rows[0], `${what} unframed: its first row whole in view`).toBe(20);
      expect.soft(plain.over, `${what} unframed: nothing past the viewport`).toBe(0);
      expect.soft(plain.bars, `${what} unframed: no bar across`).not.toContain('horizontal');
      const framed = await tableFit(page, framedId(i));
      expect.soft(framed.over, `${what} framed: nothing past the viewport`).toBe(0);
      expect.soft(plain.gap, `${what} unframed: the last column ends at the edge`).toBe(0);
      expect.soft(framed.gap, `${what} framed: the last column ends at the edge`).toBe(0);
      expect.soft(plain.cut, `${what} unframed: no text cut`).toEqual([]);
      expect.soft(framed.cut, `${what} framed: no text cut`).toEqual([]);
      expect.soft(framed.bars, `${what}: the same bars`).toEqual(plain.bars);
      expect.soft(framed.rows, `${what}: the same rows in view`).toEqual(plain.rows);
      expect.soft(framed.inset.left, `${what}: the grid inside the frame`).toBe(2);
      expect.soft(framed.inset.top, `${what}: the grid inside the frame`).toBe(2);
      expect.soft(framed.inset.bottom, `${what}: the grid inside the frame`).toBe(2);
    }
  });
}
