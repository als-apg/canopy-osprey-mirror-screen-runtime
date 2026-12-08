// The spinbox, scrollbar, radio group, strip chart and a tabbed group in the
// page: each sits inside the drawing, under the page head, and scales with the
// zoom as the rest of the screen does. The screen is served in place of the
// E2E panel, so the manifest and the other specs see no new file.

import { expect, test, type Page } from '@playwright/test';
import { expectPercent, expectZoomMode, zoomControl } from './dockHelpers';

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;
const W = 400;
const H = 200;

test.describe.configure({ timeout: 20_000 });
test.use({ viewport: { width: 1000, height: 700 } });

type Box = { x: number; y: number; width: number; height: number };
const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

/** Each widget and where the screen places it. */
const PLACED: { id: string; type: string; props: Record<string, unknown>; geometry: Box }[] = [
  {
    id: 'spin',
    type: 'pv-spinbox',
    props: { pv: 'loc://spin', increment: 0.5 },
    geometry: at(10, 10, 120, 28),
  },
  {
    id: 'scroll',
    type: 'pv-scrollbar',
    props: { pv: 'loc://scroll', orientation: 'horizontal' },
    geometry: at(10, 50, 120, 20),
  },
  {
    id: 'radio',
    type: 'pv-radio-group',
    props: { pv: 'loc://radio' },
    geometry: at(10, 80, 120, 50),
  },
  {
    id: 'strip',
    type: 'strip-chart',
    props: { traces: [{ pv: 'loc://strip', name: 's' }], timeRange: 60 },
    geometry: at(150, 10, 240, 100),
  },
  {
    id: 'tabs',
    type: 'tabs',
    props: { tabs: ['One', 'Two'], tabHeight: 24 },
    geometry: at(150, 120, 240, 70),
  },
];

function panel() {
  // A page and what is on it are placed in the screen's coordinates, under the headers.
  const tabPage = (id: string, text: string) => ({
    id,
    type: 'group',
    props: { layoutMode: 'absolute' },
    geometry: at(150, 144, 240, 46),
    children: [
      { id: `${id}-label`, type: 'text-label', props: { text }, geometry: at(154, 148, 100, 18) },
    ],
  });
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'E2E Panel',
      source: { type: 'hand-authored' },
      size: { width: W, height: H },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: W, height: H },
      geometry: at(0, 0, W, H),
      children: PLACED.map((node) =>
        node.id === 'tabs'
          ? {
              ...node,
              children: [tabPage('page-1', 'first page'), tabPage('page-2', 'second page')],
            }
          : node
      ),
    },
  };
}

const head = (page: Page) => page.getByTestId('page-head').locator('visible=true');
const root = (page: Page) => page.locator('.viewer-canvas [data-testid="screen-root"]');
const nodeBox = async (page: Page, id: string) =>
  (await page.locator(`[data-node-id="${id}"]`).boundingBox())!;

/** Every placed widget sits where the screen puts it, at the drawn scale, below the head. */
async function expectPlaced(page: Page): Promise<number> {
  const drawing = (await root(page).boundingBox())!;
  const scale = drawing.width / W;
  const headBottom = await head(page).evaluate((el) => el.getBoundingClientRect().bottom);
  expect(drawing.y).toBeGreaterThanOrEqual(headBottom - 0.5);
  for (const { id, geometry } of PLACED) {
    const box = await nodeBox(page, id);
    expect
      .soft(Math.abs(box.x - (drawing.x + geometry.x * scale)), `${id} x`)
      .toBeLessThanOrEqual(1);
    expect
      .soft(Math.abs(box.y - (drawing.y + geometry.y * scale)), `${id} y`)
      .toBeLessThanOrEqual(1);
    expect.soft(Math.abs(box.width - geometry.width * scale), `${id} width`).toBeLessThanOrEqual(1);
    expect
      .soft(Math.abs(box.height - geometry.height * scale), `${id} height`)
      .toBeLessThanOrEqual(1);
    expect.soft(box.y, `${id} under the head`).toBeGreaterThanOrEqual(headBottom - 0.5);
  }
  return scale;
}

test('the input widgets and a tabbed group sit under the head and scale with the zoom @embed', async ({
  page,
}) => {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(PANEL);
  await expect(root(page)).toBeVisible();
  for (const { id } of PLACED) await expect(page.locator(`[data-node-id="${id}"]`)).toBeVisible();
  await expect(page.getByText('first page', { exact: true })).toBeVisible();

  await expectZoomMode(head(page), 'Fit width', true);
  const fitted = await expectPlaced(page);
  expect(fitted).toBeGreaterThan(1.2);

  await (await zoomControl(head(page), '100%')).click();
  await expectPercent(head(page), '100%');
  expect(await expectPlaced(page)).toBeCloseTo(1, 2);

  // The second page of the tabbed group shows in the same box.
  await page.getByRole('tab', { name: 'Two' }).click();
  await expect(page.getByText('second page', { exact: true })).toBeVisible();
  await expect(page.getByText('first page', { exact: true })).toBeHidden();
  const second = (await page.getByText('second page', { exact: true }).boundingBox())!;
  const tabs = await nodeBox(page, 'tabs');
  expect(second.y).toBeGreaterThan(tabs.y);
  expect(second.y + second.height).toBeLessThanOrEqual(tabs.y + tabs.height + 0.5);
});
