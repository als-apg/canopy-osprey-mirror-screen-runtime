// Fitted caQtDM text in the browser: a caCalc or caLineEdit value refits to
// the width it is shown in (ESimpleLabel and caLineEdit scale WidthAndHeight,
// fontscalingwidget.cpp:124-210). A value that fits at some size is drawn
// whole; one still too wide at its floor is cut with an ellipsis, the whole
// value in the hover (ND-71); a short value grows to fill its box height
// first. Fixed nodes after tests.ui and CameraExpert.ui.

import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';

test.use({ viewport: { width: 800, height: 400 } });

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;

const CALC = {
  precision: 2,
  precisionFromPV: false,
  foregroundColor: '#000000',
  backgroundColor: '#c0c0c0',
  fontSize: 8,
  align: 'center',
  fitText: true,
};
const nodes = [
  // CameraExpert.ui caCalc 'BPP' (w-040): 3.00 in a 16x16 box.
  {
    id: 'calc-small',
    type: 'pv-label',
    props: { pv: 'loc://BPP?type=float&init=3.0', ...CALC },
    geometry: { x: 10, y: 10, width: 16, height: 16 },
  },
  // A value too wide for its box at the 6 px floor.
  {
    id: 'calc-wide',
    type: 'pv-label',
    props: { pv: 'loc://wide?type=float&init=123456.25', ...CALC },
    geometry: { x: 40, y: 10, width: 16, height: 16 },
  },
  // tests.ui calineedit_20 (w-156): '1' in a framed 100x20 caLineEdit.
  {
    id: 'line-edit',
    type: 'pv-label',
    props: {
      pv: 'loc://count?type=int&init=1',
      precision: 0,
      precisionFromPV: false,
      foregroundColor: '#000000',
      backgroundColor: '#ffffff',
      fontSize: 15,
      align: 'center',
      fitText: true,
      fontFace: 'fixed-width',
      outlineColor: '#000000',
      outlineStyle: 'outset',
      outlineWidth: 1,
    },
    geometry: { x: 10, y: 40, width: 100, height: 20 },
  },
  // A short caCalc value converted at 8 px in a 60x30 box: caQtDM draws it as
  // high as the box allows.
  {
    id: 'calc-short',
    type: 'pv-label',
    props: { pv: 'loc://short?type=float&init=5', ...CALC },
    geometry: { x: 120, y: 40, width: 60, height: 30 },
  },
  // tests.ui w-289: 'Data:12.000000' in a 98x25 caCalc, fixed-width.
  {
    id: 'calc-data',
    type: 'pv-label',
    props: {
      pv: 'loc://data?type=float&init=12',
      foregroundColor: '#000000',
      backgroundColor: '#aaffff',
      fontSize: 11,
      fitText: true,
      fontFace: 'fixed-width',
      formatTemplate: 'Data:%f',
    },
    geometry: { x: 200, y: 10, width: 98, height: 25 },
  },
  // tests.ui cacalc_75 (w-388): a vector caCalc's name, too long for 70x20 at 8 px.
  {
    id: 'calc-name',
    type: 'pv-label',
    props: {
      text: 'caCartesianPlot:curveY',
      foregroundColor: '#000000',
      backgroundColor: '#c0c0c0',
      fontSize: 8,
      align: 'center',
      fitText: true,
    },
    geometry: { x: 10, y: 70, width: 70, height: 20 },
  },
];
const screen = {
  schemaVersion: '1.0',
  kind: 'screen',
  id: 'e2e-panel',
  metadata: {
    title: 'fit',
    source: { type: 'caqtdm-converter' },
    size: { width: 300, height: 120 },
  },
  macros: [],
  root: {
    id: 'root',
    type: 'absolute-canvas',
    props: { width: 300, height: 120 },
    geometry: { x: 0, y: 0, width: 300, height: 120 },
    children: nodes,
  },
};

interface Shown {
  text: string;
  fontSize: number;
  whole: boolean;
  ellipsis: boolean;
  title: string;
}

/** The value of node `id` as drawn: its text, size, whether all of it shows, its cut mark and hover. */
async function shown(value: Locator): Promise<Shown> {
  return value.evaluate((el) => {
    const row = el.parentElement as HTMLElement;
    const style = getComputedStyle(el);
    return {
      text: el.textContent ?? '',
      fontSize: parseFloat(getComputedStyle(row).fontSize),
      whole:
        el.scrollWidth <= el.clientWidth + 0.5 &&
        el.getBoundingClientRect().right <= row.getBoundingClientRect().right + 0.5,
      // An ellipsis is drawn where the text is cut along its line (overflow-x hidden or
      // clip: Chromium draws the same ellipsis for both).
      ellipsis: style.textOverflow === 'ellipsis' && ['hidden', 'clip'].includes(style.overflowX),
      title: el.getAttribute('title') ?? '',
    };
  });
}

test.describe('fitted caQtDM text', () => {
  test.beforeEach(async ({ page }) => {
    await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
      route.fulfill({ json: screen })
    );
    await page.goto(PANEL);
    await expect(page.locator('[data-node-id="calc-small"]')).toContainText('3.00');
    await expect(page.locator('[data-node-id="calc-wide"]')).toContainText('123456.25');
  });

  const value = (page: import('@playwright/test').Page, id: string) =>
    page.locator(`[data-node-id="${id}"] .carbon-pv-display__value`);

  test('a value that fits at a smaller size is drawn whole', async ({ page }) => {
    // Let every layout pass settle: the fit refits on each box change.
    await page.waitForTimeout(300);
    const s = await shown(value(page, 'calc-small'));
    expect(s.text).toBe('3.00');
    expect(s.whole, `3.00 at ${s.fontSize}px`).toBe(true);
  });

  test('a value too wide at its floor is cut with an ellipsis, whole in the hover', async ({
    page,
  }) => {
    await page.waitForTimeout(300);
    const s = await shown(value(page, 'calc-wide'));
    expect(s.fontSize).toBe(6);
    expect(s.ellipsis).toBe(true);
    expect(s.title).toBe('123456.25');
  });

  test('a caption too wide at its floor is cut with an ellipsis, whole in the hover', async ({
    page,
  }) => {
    await page.waitForTimeout(300);
    const s = await shown(value(page, 'calc-name'));
    expect(s.fontSize).toBe(8);
    expect(s.ellipsis).toBe(true);
    expect(s.title).toBe('caCartesianPlot:curveY');
  });

  test('a short value in a framed caLineEdit keeps the size that fills its height', async ({
    page,
  }) => {
    await page.waitForTimeout(300);
    const s = await shown(value(page, 'line-edit'));
    expect(s.text).toBe('1');
    expect(s.fontSize).toBe(15);
  });

  test('a value shrunk to the width keeps the largest size that fits', async ({ page }) => {
    // caQtDM steps the font down only while the text is wider than the box
    // (fontscalingwidget.cpp:178-179, 222): one pixel more would not fit.
    await expect(page.locator('[data-node-id="calc-data"]')).toContainText('Data:12.000000');
    await page.waitForTimeout(300);
    const v = value(page, 'calc-data');
    const s = await shown(v);
    expect(s.whole).toBe(true);
    // Drawn one pixel larger, the row's text is wider than its box.
    const fits = await v.evaluate((el, size) => {
      const row = el.parentElement as HTMLElement;
      const box = row.parentElement as HTMLElement;
      const bs = getComputedStyle(box);
      const room =
        box.clientWidth - (parseFloat(bs.paddingLeft) || 0) - (parseFloat(bs.paddingRight) || 0);
      const was = row.style.fontSize;
      row.style.fontSize = `${size}px`;
      const wide = Math.max(row.scrollWidth, el.scrollWidth);
      row.style.fontSize = was;
      return wide <= room + 0.5;
    }, s.fontSize + 1);
    expect(fits, `${s.fontSize + 1} px would fit too`).toBe(false);
  });

  test('a short value grows to its box height, then fits the width', async ({ page }) => {
    await expect(page.locator('[data-node-id="calc-short"]')).toContainText('5.00');
    await page.waitForTimeout(300);
    const s = await shown(value(page, 'calc-short'));
    // (30 - 2) / 1.2 = 23 px at most; '5.00' fits 60 px well above 15 px.
    expect(s.fontSize).toBeGreaterThan(15);
    expect(s.fontSize).toBeLessThanOrEqual(23);
    expect(s.whole).toBe(true);
  });
});
