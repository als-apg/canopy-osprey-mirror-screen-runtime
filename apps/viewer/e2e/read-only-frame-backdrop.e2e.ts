// The frame of a read-only control is coloured against what is drawn behind
// it, not against the node's ancestors alone, and not against the value.
//
// The caQtDM tests screen's upright slider w-563 (tests > controllers >
// various) sits on a tab page whose fill, wheat, a tab container draws in a
// layer of its own beside the page, over a screen in mid blue. Measured
// against the blue, black and white both reached 3:1, and the slider's track
// (dark where it is full) tipped the choice: the frame was white on wheat,
// 1.3:1, whenever the value stood at the top of the range.
//
// Here two such sliders, one full and one at the middle, sit on the second
// page of a tab container, not shown when the screen opens. Once their page
// is shown, both frames are one colour that reaches 3:1 on the shot; when a
// rule recolours the page's fill, the frame follows.
//
// The screen replaces the e2e-panel draft in transit: no fixture file.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { frameColor, frameContrast } from './readOnlyFrame';

test.describe.configure({ timeout: 30_000 });
test.use({ viewport: { width: 1000, height: 700 } });

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;

// Geometry is the screen's, as a converted caQtDM screen gives it.
const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

/** The page's fill, as the rule sets it: wheat, or navy once `loc://bg` is 1. */
const BG = 'loc://bg?type=double&init=0';

/** w-563: upright, read-only, on -50..50; full, and at the middle. */
const SLIDERS = [
  { id: 'ro-full', init: 50, x: 40 },
  { id: 'ro-mid', init: 0, x: 160 },
];

function panel() {
  const page = (id: string, children: unknown[]) => ({
    id,
    type: 'qwidget-container',
    props: {},
    geometry: at(10, 34, 400, 300),
    children,
  });
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'Read-only frame backdrop',
      source: { type: 'caqtdm-converter' },
      size: { width: 600, height: 400 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: 600, height: 400, backgroundColor: '#3a5eab' },
      geometry: at(0, 0, 600, 400),
      children: [
        {
          id: 'pages',
          type: 'tabs',
          props: {
            tabs: ['first', 'second'],
            activeTab: 0,
            tabHeight: 24,
            tabDirection: 'horizontal',
            backgroundColor: '#f5deb3',
          },
          rules: [
            {
              id: 'r-bg',
              name: 'page-fill',
              targetProperty: 'backgroundColor',
              default: '#f5deb3',
              pvs: [{ name: 'loc://bg?type=double&init=0', trigger: true }],
              conditions: [{ expression: '{0} > 0', value: '#000078' }],
            },
          ],
          geometry: at(10, 10, 400, 324),
          children: [
            page('first-page', []),
            page(
              'second-page',
              SLIDERS.map(({ id, init, x }) => ({
                id,
                type: 'pv-slider',
                props: {
                  pv: `loc://${id}?type=double&init=${init}`,
                  min: -50,
                  max: 50,
                  orientation: 'vertical',
                  backgroundColor: '#e0dfde00',
                  enabled: false,
                },
                geometry: at(x, 54, 71, 241),
              }))
            ),
          ],
        },
        {
          id: 'bg-entry',
          type: 'pv-text-input',
          props: { pv: BG },
          geometry: at(440, 20, 120, 30),
        },
      ],
    },
  };
}

const MODES = ['light', 'dark'] as const;

async function open(page: Page, mode: (typeof MODES)[number]): Promise<void> {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(`${PANEL}?theme=${mode}`);
  await expect(page.locator('[data-testid="screen-root"]')).toHaveAttribute('data-theme', mode);
  await page.locator('[data-node-id="pages"]').getByRole('tab', { name: 'second' }).click();
  for (const { id } of SLIDERS)
    await expect(page.locator(`[data-node-id="${id}"] [data-canopy-read-only]`)).toBeVisible();
  await page.mouse.move(990, 690);
}

async function bothReach3(page: Page): Promise<void> {
  for (const { id } of SLIDERS)
    await expect
      .poll(() => frameContrast(page, id), { message: `${id}: frame contrast` })
      .toBeGreaterThanOrEqual(3);
}

for (const mode of MODES) {
  test(`a frame on a page shown later reaches 3:1 against the page's fill (${mode})`, async ({
    page,
  }) => {
    await open(page, mode);
    await bothReach3(page);
    // The value does not choose the colour: full or not, one colour.
    expect(await frameColor(page, 'ro-mid')).toBe(await frameColor(page, 'ro-full'));
  });
}

test('a frame follows a rule that recolours the fill behind it', async ({ page }) => {
  await open(page, 'light');
  await bothReach3(page);
  const before = await frameColor(page, 'ro-full');
  const entry = page.locator('[data-node-id="bg-entry"] input');
  await entry.fill('1');
  await entry.press('Enter');
  // The page's fill is navy now.
  await expect
    .poll(() =>
      page
        .locator('[data-node-id="pages"] [data-tab-pages] > div[aria-hidden]')
        .first()
        .evaluate((el) => getComputedStyle(el).backgroundColor)
    )
    .toBe('rgb(0, 0, 120)');
  await page.mouse.move(990, 690);
  await bothReach3(page);
  expect(await frameColor(page, 'ro-full')).not.toBe(before);
  expect(await frameColor(page, 'ro-mid')).toBe(await frameColor(page, 'ro-full'));
});
