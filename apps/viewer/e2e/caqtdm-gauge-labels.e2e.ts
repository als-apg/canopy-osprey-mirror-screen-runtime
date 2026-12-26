// Every scale label of a caQtDM tank, linear gauge, circular gauge and meter
// lies whole inside its widget's box, and no two of a widget's labels
// overlap: on gauges-value-peak, gauges-formats and status-fidelity
// (fixtures/drafts/caqtdm-pages), light and dark, fed by the Hare websocket
// mock with the rendered check's channel table. caQtDM's own drawing clips a
// label to its box (caThermo's Qwt scale, caCircularGauge's 26 x 20 unit label
// rect, cagauge.cpp:647-661); here a label is drawn whole or not at all.
//
// A failure here is a product defect to report, never an assertion to loosen.

import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { installHareMock } from './hostFixture';
import { installManualEngine } from './formulaEngineMock';
import { frames } from './issuedWrites';
import { DATA_CHANNELS } from '../rendered-check/channels.js';

test.describe.configure({ timeout: 90_000 });
test.use({ timezoneId: 'UTC' });

const PREFIX = '/x/y/';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const DRAFTS = join(HERE, 'fixtures', 'drafts');
const FOLDER = 'caqtdm-pages';

/** The caqtdm-pages screens as drafts manifest entries (the folder is not in the manifest). */
function folderEntries(): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const e of readdirSync(join(DRAFTS, FOLDER), { withFileTypes: true })) {
    if (!e.isFile() || !e.name.endsWith('.screen.json')) continue;
    const rel = relative(DRAFTS, join(DRAFTS, FOLDER, e.name))
      .split('\\')
      .join('/');
    const id = rel.slice(0, -'.screen.json'.length);
    out.push({ id, kind: 'ir', title: id, category: 'drafts', path: rel, schemaVersion: '1.0' });
  }
  return out;
}
const ENTRIES = folderEntries();

async function open(page: Page, id: string, query: string): Promise<void> {
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    await route.fulfill({
      response,
      json: { ...manifest, screens: [...manifest.screens, ...ENTRIES] },
    });
  });
  await installManualEngine(page);
  await installHareMock(page, { channels: { ...DATA_CHANNELS } });
  await page.setViewportSize({ width: 1400, height: 1150 });
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${id}${query}`);
  await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
}

const LABELS = [
  '.carbon-pv-tank__scale > span',
  '.carbon-pv-tank__label',
  '.carbon-pv-meter__label',
].join(', ');

interface Fault {
  node: string;
  label: string;
  what: string;
}

/**
 * Waits until the screen is drawn: every channel has answered and its value is
 * painted (the page's own status), in the loaded faces, which the labels are
 * measured in.
 */
async function drawn(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __canopy?: { screenStatus?: string } }).__canopy?.screenStatus
      )
    )
    .toBe('drawn');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await frames(page);
}

/** Each label that leaves its widget's box or overlaps another label of that widget. */
const faults = (page: Page): Promise<Fault[]> =>
  page.evaluate((selector) => {
    const out: { node: string; label: string; what: string }[] = [];
    const byNode = new Map<Element, Element[]>();
    for (const l of document.querySelectorAll(selector)) {
      const owner = l.closest('[data-node-id]');
      if (owner === null) continue;
      byNode.set(owner, [...(byNode.get(owner) ?? []), l]);
    }
    for (const [owner, labels] of byNode) {
      const id = owner.getAttribute('data-node-id') ?? '?';
      const box = owner.getBoundingClientRect();
      const rects = labels
        .map((l) => ({ l, r: l.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height > 0);
      for (const { l, r } of rects) {
        if (
          r.left < box.left - 0.5 ||
          r.right > box.right + 0.5 ||
          r.top < box.top - 0.5 ||
          r.bottom > box.bottom + 0.5
        ) {
          out.push({ node: id, label: l.textContent ?? '', what: 'leaves the box' });
        }
      }
      for (let i = 0; i < rects.length; i++)
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i]!.r;
          const b = rects[j]!.r;
          const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (x > 0.5 && y > 1) {
            out.push({
              node: id,
              label: `${rects[i]!.l.textContent} / ${rects[j]!.l.textContent}`,
              what: 'overlap',
            });
          }
        }
    }
    // A circular gauge's value text stays inside its value box (drawValue,
    // cagauge.cpp:664-702), measured in the face the page draws in.
    for (const v of document.querySelectorAll('.carbon-pv-meter__value')) {
      const box = v.parentElement?.querySelector('.carbon-pv-meter__value-box');
      if (box === null || box === undefined || v.tagName.toLowerCase() !== 'text') continue;
      const r = v.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      if (r.width > 0 && (r.left < b.left - 0.5 || r.right > b.right + 0.5)) {
        const id = v.closest('[data-node-id]')?.getAttribute('data-node-id') ?? '?';
        out.push({ node: id, label: v.textContent ?? '', what: 'leaves the value box' });
      }
    }
    return out;
  }, LABELS);

const SCREENS: [string, string][] = [
  ['gauges-value-peak', ''],
  ['gauges-formats', ''],
  ['status-fidelity', 'P=SF'],
];

for (const theme of ['light', 'dark'] as const) {
  for (const [id, macros] of SCREENS) {
    test(`${id} (${theme}): every gauge label whole inside its widget, none overlapping`, async ({
      page,
    }) => {
      await open(page, id, `?${macros === '' ? '' : `${macros}&`}theme=${theme}`);
      await drawn(page);
      await expect(
        page.locator('.carbon-pv-meter__label, .carbon-pv-tank__label').first()
      ).toBeVisible();
      const shots = process.env.GAUGE_LABEL_SHOTS;
      await page.screenshot({
        path:
          shots !== undefined && shots !== ''
            ? join(shots, `${id}-${theme}.png`)
            : test.info().outputPath(`${id}-${theme}.png`),
        fullPage: true,
      });
      expect(await faults(page)).toEqual([]);
    });
  }
}
