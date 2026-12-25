// caChoice labels in the browser, with the channel served as an enum. Each
// EPushButton fits its label to its own cell and QPushButton draws it centred
// (cachoice.cpp:139-147, epushbutton.cpp:33). The label is centred in its
// button and drawn whole, never pushed out of the cell by the line box of the
// widget's stated font. It is never drawn below 11 px (8 to 9 px is too small
// to read). Above that floor it keeps the largest size that fits, as
// EPushButton does.
// Screens: tests.ui, TST-CAQTDM-MAIN.ui, and the pages-write-denied construct.

import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock } from './hostFixture';
import type { MockChannel } from './hostFixture';
import { installManualEngine } from './formulaEngineMock';

test.describe.configure({ timeout: 90_000 });

const PREFIX = '/x/y/';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const DRAFTS = join(HERE, 'fixtures', 'drafts');
const FOLDER = 'caqtdm-pages';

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

async function open(page: Page, id: string, channels: Record<string, MockChannel>, query = '') {
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    await route.fulfill({
      response,
      json: { ...manifest, screens: [...manifest.screens, ...ENTRIES] },
    });
  });
  await installManualEngine(page);
  await installHareMock(page, { channels });
  await page.setViewportSize({ width: 1400, height: 1150 });
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${id}${query}`);
  await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
}

const node = (page: Page, id: string): Locator =>
  page
    .locator(
      `[data-node-id="${id}"][data-instance=""], [data-node-id="${id}"]:not([data-instance])`
    )
    .first();

/** Page `index` of tab widget `tabs`. */
async function tab(page: Page, tabs: string, index: number) {
  await node(page, tabs)
    .locator('[data-tab-pages]')
    .first()
    .locator(':scope > [data-tab-bar] [role="tab"]')
    .nth(index)
    .click();
}

interface Drawn {
  text: string;
  px: number;
  /** The label's box lies inside its button's border box (0.5 px slack). */
  inside: boolean;
  /** Distance of the label's vertical centre from its button's, px. */
  offCentre: number;
  /** One px larger would still fit its box (and the button's height): the fit stopped short. */
  stopsShort: boolean;
}

/** Every button label of choice `id` as drawn. */
async function labels(page: Page, id: string): Promise<Drawn[]> {
  // The fit settles over a few layout passes.
  await page.waitForTimeout(500);
  return node(page, id)
    .locator('button[role="radio"]')
    .evaluateAll((buttons) =>
      buttons.map((b) => {
        const label = b.querySelector<HTMLElement>('[data-choice-label]')!;
        const r = b.getBoundingClientRect();
        const q = label.getBoundingClientRect();
        return {
          text: label.textContent ?? '',
          px: parseFloat(getComputedStyle(label).fontSize),
          inside:
            q.top >= r.top - 0.5 &&
            q.bottom <= r.bottom + 0.5 &&
            q.left >= r.left - 0.5 &&
            q.right <= r.right + 0.5,
          offCentre: Math.abs((q.top + q.bottom) / 2 - (r.top + r.bottom) / 2),
          stopsShort: (() => {
            const px = parseFloat(getComputedStyle(label).fontSize);
            if (px + 1 > Math.floor(r.height)) return false;
            const box = label.parentElement!;
            const probe = label.cloneNode(true) as HTMLElement;
            probe.style.position = 'absolute';
            probe.style.visibility = 'hidden';
            probe.style.fontSize = `${px + 1}px`;
            box.appendChild(probe);
            const fits =
              probe.scrollWidth <= box.clientWidth + 0.5 &&
              probe.scrollHeight <= box.clientHeight + 0.5;
            probe.remove();
            return fits;
          })(),
        };
      })
    );
}

function expectReadable(drawn: Drawn[], strings: string[]) {
  expect(drawn.map((d) => d.text)).toEqual(strings);
  for (const d of drawn) {
    expect(d.px, `${d.text} size`).toBeGreaterThanOrEqual(11);
    expect(d.inside, `${d.text} inside its button`).toBe(true);
    expect(d.offCentre, `${d.text} centred`).toBeLessThanOrEqual(1);
    expect(d.stopsShort, `${d.text} at the largest size that fits`).toBe(false);
  }
}

// caQtDM_Tests/mySimulation.db:369 (mbbo ACM:TEST:MBBO).
const RATES = [
  '100.00 Hz',
  '50.00 Hz',
  '33.33 Hz',
  '25.00 Hz',
  '16.66 Hz',
  '10.00 Hz',
  '8.33 Hz',
  '5.00 Hz',
  '2.50 Hz',
  '1.00 Hz',
];
// caQtDM_Tests/IOC/caQtDM_testPV.template:330 (mbbi $(LBL):TEST-LT-MODE).
const MODES = ['RESET', 'HIGH MINOR', 'GRID_SCAN', 'HELICAL_SCAN', 'LOCKED'];

test('tests.ui w-628: ten rates in a 166x166 Default caChoice, each label whole and centred', async ({
  page,
}) => {
  await open(page, 'tests', { 'ACM:TEST:MBBO': { value: 0, enumChoices: RATES } });
  await tab(page, 'w-002', 2);
  await tab(page, 'w-516', 3);
  expectReadable(await labels(page, 'w-628'), RATES);
});

test('MAIN w-570 and w-571: Default caChoices, labels whole and centred', async ({ page }) => {
  await open(
    page,
    'Display/TST-CAQTDM-MAIN',
    {
      'GM84:TEST-LT-MODE': { value: 0, enumChoices: MODES },
      'GM84:OP:demoBI': { value: 0, enumChoices: ['Off', 'On'] },
    },
    '?DEVICE=GM84'
  );
  await tab(page, 'w-002', 7);
  expectReadable(await labels(page, 'w-570'), MODES);
  expectReadable(await labels(page, 'w-571'), ['Off', 'On']);
});

test('pages-write-denied w-004: a four-state Default caChoice, labels whole and centred', async ({
  page,
}) => {
  await open(page, 'pages-write-denied', {
    'TEST:DENIED:MENU': { value: 0, enumChoices: ['Zero', 'One', 'Two', 'Three'] },
  });
  expectReadable(await labels(page, 'w-004'), ['Zero', 'One', 'Two', 'Three']);
});

test('tests.ui w-630: fixed-font labels centred, each cut at its own button, whole in the hover', async ({
  page,
}) => {
  // tests.ui caChoice_3: fontScaleMode None, 20 pt (cachoice.cpp:142-143).
  await open(page, 'tests', {
    'ACM:TEST:MBBO': { value: 0, enumChoices: RATES },
  });
  await tab(page, 'w-002', 2);
  await tab(page, 'w-516', 3);
  await page.waitForTimeout(500);
  const drawn = await node(page, 'w-630')
    .locator('button[role="radio"]')
    .evaluateAll((buttons) =>
      buttons.map((b) => {
        const label = b.querySelector<HTMLElement>('[data-choice-label]')!;
        const r = b.getBoundingClientRect();
        const q = label.getBoundingClientRect();
        return {
          text: label.textContent ?? '',
          title: label.getAttribute('title'),
          // Cut by its row, which spans the button's padding box at the sides.
          clips: (() => {
            const row = label.closest<HTMLElement>('[data-choice-row]')!;
            const q2 = row.getBoundingClientRect();
            const cs = getComputedStyle(b);
            return (
              getComputedStyle(row).overflow === 'hidden' &&
              Math.abs(q2.left - (r.left + parseFloat(cs.borderLeftWidth))) <= 0.5 &&
              Math.abs(q2.right - (r.right - parseFloat(cs.borderRightWidth))) <= 0.5
            );
          })(),
          wider: q.width > r.width,
          offCentre: Math.abs((q.left + q.right) / 2 - (r.left + r.right) / 2),
        };
      })
    );
  expect(drawn.map((d) => d.text)).toEqual(RATES);
  for (const d of drawn) {
    expect(d.wider, `${d.text} wider than its button`).toBe(true);
    expect(d.clips, `${d.text} cut at its own button`).toBe(true);
    expect(d.offCentre, `${d.text} centred`).toBeLessThanOrEqual(1);
    expect(d.title, `${d.text} hover`).toBe(d.text);
  }
});

test("CameraExpert w-133: buttons 2 px apart, labels inside caQtDM's side room", async ({
  page,
}) => {
  await open(
    page,
    'CameraExpert',
    { 'CAM:ACQMODE': { value: 0, enumChoices: ['Zero', 'One', 'Two', 'Three'] } },
    '?NAME=CAM'
  );
  await page.waitForTimeout(500);
  const drawn = await node(page, 'w-133')
    .locator('button[role="radio"]')
    .evaluateAll((buttons) =>
      buttons.map((b) => {
        const label = b.querySelector<HTMLElement>('[data-choice-label]')!;
        const r = b.getBoundingClientRect();
        const q = label.getBoundingClientRect();
        // The screen is drawn scaled: measure in the screen's own pixels.
        const s = r.width / b.offsetWidth;
        return {
          left: r.left / s,
          right: r.right / s,
          room: Math.min(q.left - r.left, r.right - q.right) / s,
          checked: b.getAttribute('aria-checked') === 'true',
        };
      })
    );
  for (let i = 1; i < drawn.length; i++)
    expect(Math.abs(drawn[i]!.left - drawn[i - 1]!.right - 2)).toBeLessThanOrEqual(0.5);
  // Static: 4 px from the edge, the checked button's 3 px border plus 1 px
  // (less the sub-pixel of a text box).
  for (const d of drawn) expect(d.room).toBeGreaterThanOrEqual(3.5);
});

// The screen at 100 %, as the rendered check draws it: sub-pixel cuts are
// measured where they are drawn.
const AT_100 = '_canopyZoom=100';

interface Row {
  text: string;
  /** The row (the button's border box) and the label's glyphs, top and bottom, in screen px. */
  rowH: number;
  glyphH: number;
  /** Glyph px lost above and below to every clip between the label and the choice. */
  cutTop: number;
  cutBottom: number;
  /** The label is the element on top at its glyphs' centre (nothing paints over it). */
  onTop: boolean;
}

/**
 * Each label of choice `id` against its row: the glyph box (the font's ink
 * extent of the text, measured on a canvas in the label's font, placed on
 * its baseline) and what remains of it inside every box between the label
 * and the radiogroup that clips its content.
 */
async function rows(page: Page, id: string): Promise<Row[]> {
  await page.waitForTimeout(500);
  return node(page, id)
    .locator('button[role="radio"]')
    .evaluateAll((buttons) =>
      buttons.map((b) => {
        const label = b.querySelector<HTMLElement>('[data-choice-label]')!;
        const group = b.closest('[role="radiogroup"]')!;
        const r = b.getBoundingClientRect();
        // The viewer's zoom (a CSS scale on an ancestor); offsetHeight is
        // rounded, so it cannot give the scale of a 12.6 px row.
        let s = 1;
        for (let e: Element | null = b; e; e = e.parentElement) {
          const t = getComputedStyle(e).transform;
          if (t !== 'none') s *= new DOMMatrix(t).a;
        }
        const range = document.createRange();
        range.selectNodeContents(label);
        const content = range.getBoundingClientRect();
        const ctx = document.createElement('canvas').getContext('2d')!;
        // The computed `font` shorthand can be empty; a canvas then keeps its
        // 10px default. Build it from the longhands.
        const f = getComputedStyle(label);
        ctx.font = `${f.fontStyle} ${f.fontWeight} ${f.fontSize} ${f.fontFamily}`;
        const m = ctx.measureText(label.textContent ?? '');
        const baseline = content.top + m.fontBoundingBoxAscent * s;
        const top = baseline - m.actualBoundingBoxAscent * s;
        const bottom = baseline + m.actualBoundingBoxDescent * s;
        let visTop = -Infinity;
        let visBottom = Infinity;
        for (let e: Element | null = label; e; e = e.parentElement) {
          const cs = getComputedStyle(e);
          if (cs.overflowY !== 'visible' || cs.clipPath !== 'none') {
            // Overflow clips at the padding box, inside the border.
            const q = e.getBoundingClientRect();
            visTop = Math.max(visTop, q.top + parseFloat(cs.borderTopWidth) * s);
            visBottom = Math.min(visBottom, q.bottom - parseFloat(cs.borderBottomWidth) * s);
          }
          if (e === group) break;
        }
        const x = (content.left + content.right) / 2;
        const atCentre = document.elementFromPoint(
          Math.min(Math.max(x, r.left + 1), r.right - 1),
          (top + bottom) / 2
        );
        return {
          text: label.textContent ?? '',
          rowH: r.height / s,
          glyphH: (bottom - top) / s,
          cutTop: Math.max(0, visTop - top) / s,
          cutBottom: Math.max(0, bottom - visBottom) / s,
          onTop: atCentre === label || label.contains(atCentre),
        };
      })
    );
}

/** Every row that can hold its label's glyph height shows the glyphs whole and on top. */
function expectWholeWhereRoom(drawn: Row[], strings: string[]) {
  expect(drawn.map((d) => d.text)).toEqual(strings);
  for (const d of drawn) {
    if (d.glyphH > d.rowH) continue;
    expect(d.cutTop, `${d.text}: glyphs cut at the top`).toBeLessThanOrEqual(0.05);
    expect(d.cutBottom, `${d.text}: glyphs cut at the bottom`).toBeLessThanOrEqual(0.05);
    expect(d.onTop, `${d.text}: painted over`).toBe(true);
  }
}

test('MAIN w-583: a Default caChoice whose 13 px rows are mostly bevel shows each label whole over the bevels', async ({
  page,
}) => {
  await open(
    page,
    'Display/TST-CAQTDM-MAIN',
    { 'GM84:TEST-LT-MODE': { value: 0, enumChoices: MODES } },
    `?DEVICE=GM84&${AT_100}`
  );
  await tab(page, 'w-002', 7);
  const drawn = await rows(page, 'w-583');
  // Every row of this choice can hold its glyphs: the check is not vacuous.
  for (const d of drawn) expect(d.glyphH, d.text).toBeLessThanOrEqual(d.rowH);
  expectWholeWhereRoom(drawn, MODES);
});

test('pages-double-row-column w-002 and w-003: labels whole over the bevels', async ({ page }) => {
  const states = ['Zero', 'One', 'Two', 'Three'];
  await open(
    page,
    'pages-double-row-column',
    {
      'TEST:PAGES:ROW': { value: 0, enumChoices: states },
      'TEST:PAGES:COLUMN': { value: 0, enumChoices: states },
    },
    `?${AT_100}`
  );
  for (const id of ['w-002', 'w-003']) {
    const drawn = await rows(page, id);
    for (const d of drawn) expect(d.glyphH, `${id} ${d.text}`).toBeLessThanOrEqual(d.rowH);
    expectWholeWhereRoom(
      drawn,
      drawn.map((d) => d.text)
    );
  }
});

test('tests.ui w-629, w-631, w-632: every row that can hold an 11 px label shows it whole', async ({
  page,
}) => {
  await open(page, 'tests', { 'ACM:TEST:MBBO': { value: 0, enumChoices: RATES } }, `?${AT_100}`);
  await tab(page, 'w-002', 2);
  await tab(page, 'w-516', 3);
  for (const id of ['w-629', 'w-631', 'w-632']) expectWholeWhereRoom(await rows(page, id), RATES);
});
