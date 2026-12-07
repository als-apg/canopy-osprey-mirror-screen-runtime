// Host sidebar sections in a browser: config.json names a section and a URL
// on the page's own origin, outside the viewer's prefix; the tree fetches it
// with the page's credentials and draws the list between the collections and
// Tools. The config and the host's route are answered here, by the test.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const PREFIX = '/x/y/';
const SECTION_URL = '/host/sections/proposals';

const tree = (page: Page) => page.locator('.screen-tree');
const branches = (page: Page) =>
  tree(page).locator(
    '[role="tree"] > [role="treeitem"][aria-level="1"] > .nav-tree__row .nav-tree__label'
  );
const section = (page: Page) => tree(page).locator('[data-host-section="proposals"]');
const rows = (page: Page) => tree(page).locator('[data-group="branch:host:proposals"]');

/** Serve config.json with one host section, and that section's list from `body()`. */
async function withSection(page: Page, body: () => { status: number; json: unknown }) {
  const requests: { accept: string | null; cookie: string | null }[] = [];
  await page.route(`**${PREFIX}config.json`, async (route) => {
    const response = await route.fetch();
    const json = (await response.json()) as Record<string, unknown>;
    json.hostSections = [{ id: 'proposals', label: 'Proposals', url: SECTION_URL }];
    await route.fulfill({ response, json });
  });
  await page.route(`**${SECTION_URL}`, async (route) => {
    const headers = await route.request().allHeaders();
    requests.push({ accept: headers.accept ?? null, cookie: headers.cookie ?? null });
    const { status, json } = body();
    await route.fulfill({ status, json });
  });
  return requests;
}

test.describe('host sidebar sections', () => {
  test('lists what the host answers, before Tools, and refreshes on request @trace', async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'host-session', value: 'abc', url: baseURL! }]);
    let items = [
      { label: 'E2E panel', detail: 'proposed today', screen: 'drafts/e2e-panel' },
      { label: '<b>Not markup</b>', href: 'https://example.org/reviews/12' },
      { label: 'Plain text' },
    ];
    const requests = await withSection(page, () => ({
      status: 200,
      json: { items, note: `${items.length} waiting for review` },
    }));

    await page.goto(`${PREFIX}embed/`);
    await expect(branches(page)).toHaveText(['Drafts', 'Proposals', 'Tools', 'All screens']);
    await expect(section(page)).toHaveAttribute('data-host-state', 'ready');
    await expect(tree(page).getByRole('treeitem', { name: '3 waiting for review' })).toBeVisible();
    await expect(rows(page).locator('.nav-tree__label')).toHaveText([
      'E2E panel',
      '<b>Not markup</b>',
      'Plain text',
    ]);
    await expect(tree(page).locator('b')).toHaveCount(0);
    expect(requests).toEqual([{ accept: 'application/json', cookie: 'host-session=abc' }]);

    // A screen item opens as a tab.
    await rows(page).first().locator('.nav-tree__row').click();
    await expect(page).toHaveURL(new RegExp(`${PREFIX}embed/drafts/e2e-panel$`));

    // A link item opens a new browser tab, cut off from this page.
    await context.route('https://example.org/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>review</title>' })
    );
    const popup = context.waitForEvent('page');
    await rows(page).nth(1).locator('.nav-tree__row').click();
    const opened = await popup;
    await opened.waitForLoadState();
    expect(opened.url()).toBe('https://example.org/reviews/12');
    expect(await opened.evaluate(() => window.opener === null)).toBe(true);
    expect(await opened.evaluate(() => document.referrer)).toBe('');
    await opened.close();

    // Refresh fetches the list again.
    items = [{ label: 'Only one left' }];
    await section(page).getByRole('button', { name: 'Refresh Proposals' }).click();
    await expect(rows(page).locator('.nav-tree__label')).toHaveText(['Only one left']);
    await expect(tree(page).getByRole('treeitem', { name: '1 waiting for review' })).toBeVisible();
    expect(requests).toHaveLength(2);
  });

  test('a host that cannot answer costs the rest of the tree nothing', async ({ page }) => {
    let status = 500;
    await withSection(page, () => ({ status, json: { items: [] } }));
    await page.goto(`${PREFIX}embed/drafts/e2e-panel`);
    await expect(section(page)).toHaveAttribute('data-host-state', 'failed');
    await expect(tree(page).getByRole('treeitem', { name: 'Could not load' })).toBeVisible();
    await expect(branches(page)).toContainText(['Proposals', 'All screens']);
    await expect(tree(page).locator('[data-screen-key="drafts/e2e-panel"]').first()).toBeVisible();

    status = 200;
    await section(page).getByRole('button', { name: 'Refresh Proposals' }).click();
    await expect(tree(page).getByRole('treeitem', { name: 'Nothing here' })).toBeVisible();
  });
});
