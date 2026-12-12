// A tab widget whose nine headers are wider than the widget: the headers that
// do not fit are reached with the bar's scroll arrows, and a page whose
// content reaches up into the bar never covers a header. The screen is served
// in place of the E2E panel, so the manifest and the other specs see no new
// file. Headers are clicked at their on-screen point, never through a locator
// click, which would scroll a hidden header into view by itself.

import { expect, test, type Page } from '@playwright/test';

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;
const W = 400;
const H = 300;
const TITLES = ['0 / a', '0 / b', '0 / c', '1 / a', '1 / b', '1 / c', '2 / a', '2 / b', '2 / c'];

test.describe.configure({ timeout: 20_000 });
test.use({ viewport: { width: 1000, height: 700 } });

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

function panel() {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'E2E Panel',
      source: { type: 'caqtdm-converter' },
      size: { width: W, height: H },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: W, height: H },
      geometry: at(0, 0, W, H),
      children: [
        {
          id: 'tabs',
          type: 'tabs',
          props: { tabs: TITLES, activeTab: 0, tabDirection: 'horizontal' },
          geometry: at(10, 10, 250, 250),
          children: TITLES.map((title, i) => ({
            id: `page-${i}`,
            type: 'qwidget-container',
            props: {},
            geometry: at(10, 40, 250, 220),
            children: [
              {
                // Reaches up into the header bar.
                id: `label-${i}`,
                type: 'text-label',
                props: { text: `Page ${title}`, backgroundColor: '#ffcc00' },
                geometry: at(10, 15, 200, 60),
              },
            ],
          })),
        },
      ],
    },
  };
}

const node = (page: Page, id: string) => page.locator(`[data-node-id="${id}"]`);

async function centre(page: Page, title: string) {
  const box = (await node(page, 'tabs').getByRole('tab', { name: title }).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, right: box.x + box.width };
}

test('every page of a tab bar wider than its widget can be reached @embed', async ({ page }) => {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(PANEL);
  const tabs = node(page, 'tabs');
  await expect(tabs.getByRole('tab', { name: '0 / a' })).toBeVisible();
  const bar = (await tabs.getByRole('tablist').boundingBox())!;

  // The last header starts out past the end of the bar.
  expect((await centre(page, '2 / c')).right).toBeGreaterThan(bar.x + bar.width);

  // The forward arrow brings it into the bar.
  const forward = tabs.getByRole('button', { name: 'Scroll tabs forward' });
  for (let i = 0; i < 10 && (await centre(page, '2 / c')).right > bar.x + bar.width + 0.5; i++) {
    await forward.click();
  }
  const last = await centre(page, '2 / c');
  expect(last.right).toBeLessThanOrEqual(bar.x + bar.width + 0.5);

  // Clicked where it is drawn, it shows its page.
  await page.mouse.click(last.x, last.y);
  await expect(tabs.getByRole('tab', { name: '2 / c' })).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.getByText('Page 2 / c')).toBeVisible();

  // The page's label reaches into the bar, but every header point is the header's.
  const hit = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x, y)?.closest('[role="tab"]')?.textContent ?? null,
    [last.x, last.y]
  );
  expect(hit).toBe('2 / c');

  // And the back arrow returns to the first.
  const back = tabs.getByRole('button', { name: 'Scroll tabs back' });
  for (let i = 0; i < 10 && (await centre(page, '0 / a')).x < bar.x; i++) await back.click();
  const first = await centre(page, '0 / a');
  await page.mouse.click(first.x, first.y);
  await expect(tabs.getByText('Page 0 / a')).toBeVisible();
});

test('the scroll arrows sit at the end of the bar and scroll by whole tabs @embed', async ({
  page,
}) => {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(PANEL);
  const tabs = node(page, 'tabs');
  await expect(tabs.getByRole('tab', { name: '0 / a' })).toBeVisible();
  const strip = (await tabs.getByRole('tablist').boundingBox())!;
  const back = (await tabs.getByRole('button', { name: 'Scroll tabs back' }).boundingBox())!;
  const forward = tabs.getByRole('button', { name: 'Scroll tabs forward' });
  const ahead = (await forward.boundingBox())!;

  // Both arrows after the headers, as a Qt tab bar puts them.
  expect(back.x).toBeGreaterThanOrEqual(strip.x + strip.width - 0.5);
  expect(ahead.x).toBeGreaterThanOrEqual(back.x + back.width - 0.5);

  // Each forward click brings the next tab to the start of the strip: the
  // first header in view is always whole.
  for (let step = 1; step <= 3; step++) {
    await forward.click();
    const title = TITLES[step];
    await expect
      .poll(async () => (await tabs.getByRole('tab', { name: title }).boundingBox())!.x)
      .toBeCloseTo(strip.x, 0);
  }
  await tabs.getByRole('button', { name: 'Scroll tabs back' }).click();
  await expect
    .poll(async () => (await tabs.getByRole('tab', { name: TITLES[2] }).boundingBox())!.x)
    .toBeCloseTo(strip.x, 0);
});

test('a header scrolled into view by selecting it leaves no header cut @embed', async ({
  page,
}) => {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(PANEL);
  const tabs = node(page, 'tabs');
  await expect(tabs.getByRole('tab', { name: '0 / a' })).toBeVisible();
  const strip = (await tabs.getByRole('tablist').boundingBox())!;

  // End selects the last tab, which the strip scrolls into view.
  await tabs.getByRole('tab', { name: '0 / a' }).focus();
  await page.keyboard.press('End');
  await expect(tabs.getByRole('tab', { name: '2 / c' })).toHaveAttribute('aria-selected', 'true');

  // No header straddles the strip's start: each is wholly scrolled off or starts in view.
  const spans = await tabs.getByRole('tab').evaluateAll((all) =>
    all.map((t) => ({
      left: t.getBoundingClientRect().left,
      right: t.getBoundingClientRect().right,
    }))
  );
  expect(spans.some(({ right }) => right <= strip.x + 0.5)).toBe(true);
  for (const { left, right } of spans) {
    expect(right <= strip.x + 0.5 || left >= strip.x - 0.5).toBe(true);
  }
});
