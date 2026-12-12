// A caQtDM readout too narrow for its value shrinks its font until the whole
// value shows, as caLineEdit's default font scaling (WidthAndHeight) does; it
// never ends in an ellipsis. A Phoebus readout keeps its font. The screen is
// served in place of the E2E panel, so the manifest and the other specs see no
// new file.

import { expect, test, type Page } from '@playwright/test';

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;
const W = 400;
const H = 200;

test.describe.configure({ timeout: 20_000 });
test.use({ viewport: { width: 1000, height: 700 } });

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

/** MAIN's Format page: a precision-9 caLineEdit in 100x20 at the converter's 15 px. */
function panel(source: string, extra: Record<string, unknown> = {}) {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: { title: 'E2E Panel', source: { type: source }, size: { width: W, height: H } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: W, height: H },
      geometry: at(0, 0, W, H),
      children: [
        {
          id: 'readout',
          type: 'pv-label',
          props: {
            pv: 'loc://fitme(56.565676336)',
            precision: 9,
            precisionFromPV: false,
            format: 'decimal',
            fontSize: 15,
            ...extra,
          },
          geometry: at(106, 25, 100, 20),
        },
      ],
    },
  };
}

async function open(page: Page, json: unknown) {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) => route.fulfill({ json }));
  await page.goto(PANEL);
}

/** The value span: its text, whether it is cut, its font size, its ellipsis. */
function value(page: Page) {
  return page.locator('[data-node-id="readout"] .carbon-pv-display__value').evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      text: el.textContent ?? '',
      cut: el.scrollWidth > el.clientWidth + 0.5,
      fontSize: parseFloat(getComputedStyle(el.parentElement!).fontSize),
      ellipsis: style.textOverflow === 'ellipsis',
    };
  });
}

test('a caQtDM readout shrinks its font until the whole value shows @embed', async ({ page }) => {
  await open(page, panel('caqtdm-converter'));
  await expect.poll(async () => (await value(page)).text).toBe('56.565676336');
  await expect.poll(async () => (await value(page)).cut).toBe(false);
  const v = await value(page);
  expect(v.fontSize).toBeLessThan(15);
  expect(v.ellipsis).toBe(false);
});

test('a caQtDM readout the converter states unfitted keeps its font @embed', async ({ page }) => {
  // caLineEdit with fontScaleMode None: the converter can state it.
  await open(page, panel('caqtdm-converter', { fitText: false }));
  await expect.poll(async () => (await value(page)).text).toBe('56.565676336');
  expect((await value(page)).fontSize).toBe(15);
});

test('a Phoebus readout keeps its font @embed', async ({ page }) => {
  await open(page, panel('bob-converter'));
  await expect.poll(async () => (await value(page)).text).toBe('56.565676336');
  expect((await value(page)).fontSize).toBe(15);
});
