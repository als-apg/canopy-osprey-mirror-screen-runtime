// The Drafts section in a browser: the draft store's screens come right under
// Tools in the tree, each with a chip; a host entry of config.json that annotates the
// drafts draws no section and turns the chip, the second line and the link of
// the drafts it names; the strip under the page head of an open draft says
// the same and stays out of a print and of the chrome-less page a screenshot is taken from. The
// config and the host's route are answered here, by the test.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { pageHead } from './dockHelpers';

const PREFIX = '/x/y/';
const NOTES_URL = '/host/drafts';
const PANEL = 'drafts/e2e-panel';
const LABEL_FIT = 'drafts/label-fit';

const tree = (page: Page) => page.locator('.screen-tree');
const branches = (page: Page) =>
  tree(page).locator(
    '[role="tree"] > [role="treeitem"][aria-level="1"] > .nav-tree__row .nav-tree__label'
  );
const section = (page: Page) => tree(page).locator('[data-drafts-section]');
const row = (page: Page, screen: string) => tree(page).locator(`[data-draft-row="${screen}"]`);
const strip = (page: Page) => page.locator('[data-draft-strip]');

/** Serve config.json with an entry that annotates the drafts, answered by `body()`. */
async function withNotes(page: Page, body: () => { status: number; json: unknown }) {
  let requests = 0;
  await page.route(`**${PREFIX}config.json`, async (route) => {
    const response = await route.fetch();
    const json = (await response.json()) as Record<string, unknown>;
    json.hostSections = [
      { id: 'proposals', label: 'Proposals', url: NOTES_URL, annotates: 'drafts' },
    ];
    await route.fulfill({ response, json });
  });
  await page.route(`**${NOTES_URL}`, async (route) => {
    requests += 1;
    const { status, json } = body();
    await route.fulfill({ status, json });
  });
  return () => requests;
}

const IN_REVIEW = {
  screen: PANEL,
  state: 'In review',
  detail: 'Panels › diagnostics',
  href: 'https://example.org/requests/41',
  hrefLabel: 'Open request !41',
  summary: 'Proposed by alice for Panels › diagnostics.',
};

test.describe('the Drafts section', () => {
  test('lists the drafts right under Tools, as plain drafts without a host', async ({ page }) => {
    await page.goto(`${PREFIX}embed/`);
    await expect(branches(page).first()).toHaveText('Tools');
    await expect(branches(page).nth(1)).toHaveText('Drafts');
    await expect(section(page)).toHaveAttribute('data-drafts-annotations', 'none');
    await expect(row(page, PANEL)).toHaveAttribute('data-draft-state', 'draft');
    await expect(row(page, PANEL).locator('.draft-chip')).toHaveText('Draft');
    await expect(row(page, PANEL).locator('[data-draft-link]')).toHaveCount(0);
    // A draft is listed once: under Drafts, not under Browse.
    await expect(tree(page).locator(`[data-screen-key="${PANEL}"]`)).toHaveCount(1);

    await row(page, PANEL).locator('.nav-tree__row').click();
    await expect(page).toHaveURL(new RegExp(`${PREFIX}embed/drafts/e2e-panel$`));
    await expect(row(page, PANEL)).toHaveAttribute('aria-selected', 'true');
    await expect(strip(page).locator('.draft-chip')).toHaveText('Draft');
    await expect(strip(page)).toContainText('Only in the draft store.');
    // The strip sits right under the screen's page head.
    const head = (await pageHead(page, PANEL).boundingBox())!;
    const box = (await strip(page).boundingBox())!;
    expect(Math.abs(box.y - (head.y + head.height))).toBeLessThanOrEqual(1);
  });

  test('shows what the host says about a draft, and refreshes on request', async ({
    page,
    context,
  }) => {
    let items: unknown[] = [IN_REVIEW, { screen: 'drafts/not-there', state: 'In review' }];
    const requests = await withNotes(page, () => ({
      status: 200,
      json: { items, draftSummary: 'Ask the agent to propose it.' },
    }));

    await page.goto(`${PREFIX}embed/${PANEL}`);
    await expect(section(page)).toHaveAttribute('data-drafts-annotations', 'ready');
    // The entry draws no section of its own.
    await expect(tree(page).locator('[data-host-section]')).toHaveCount(0);
    await expect(branches(page)).not.toContainText(['Proposals']);

    const annotated = row(page, PANEL);
    await expect(annotated).toHaveAttribute('data-draft-state', 'annotated');
    await expect(annotated.locator('.draft-chip')).toHaveText('In review');
    await expect(annotated.locator('.nav-tree__detail')).toHaveText('→ Panels › diagnostics');
    await expect(row(page, LABEL_FIT).locator('.draft-chip')).toHaveText('Draft');
    // The two-line row is exactly two rows tall.
    const one = await row(page, LABEL_FIT).locator('.nav-tree__row').boundingBox();
    const two = await annotated.locator('.nav-tree__row').boundingBox();
    expect(two!.height).toBeCloseTo(2 * one!.height, 0);

    // The strip under the open draft's head says the same.
    await expect(strip(page).locator('.draft-chip')).toHaveText('In review');
    await expect(strip(page)).toContainText('Proposed by alice for Panels › diagnostics.');
    await expect(strip(page).locator('[data-draft-link]')).toHaveText('Open request !41 ↗');

    // The row's link opens a new browser tab, cut off from this page.
    await context.route('https://example.org/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>request</title>' })
    );
    const link = annotated.locator('[data-draft-link]');
    await expect(link).toHaveAttribute('aria-label', 'Open request !41 for E2E Panel');
    await annotated.locator('.nav-tree__row').hover();
    const popup = context.waitForEvent('page');
    await link.click();
    const opened = await popup;
    await opened.waitForLoadState();
    expect(opened.url()).toBe('https://example.org/requests/41');
    expect(await opened.evaluate(() => window.opener === null)).toBe(true);
    await opened.close();
    await expect(page).toHaveURL(new RegExp(`${PREFIX}embed/drafts/e2e-panel$`));

    // Another draft: the host's sentence for one it says nothing about.
    await row(page, LABEL_FIT).locator('.nav-tree__row').click();
    await expect(strip(page).locator('.draft-chip')).toHaveText('Draft');
    await expect(strip(page)).toContainText('Ask the agent to propose it.');
    await expect(strip(page).locator('[data-draft-link]')).toHaveCount(0);

    // Refresh asks the host again.
    const before = requests();
    items = [];
    await page.getByRole('button', { name: 'Refresh Drafts' }).click();
    await expect(annotated).toHaveAttribute('data-draft-state', 'draft');
    await expect(annotated.locator('.nav-tree__detail')).toHaveCount(0);
    expect(requests()).toBeGreaterThan(before);
  });

  test('a host that cannot answer leaves every draft a plain draft', async ({ page }) => {
    await withNotes(page, () => ({ status: 500, json: {} }));
    await page.goto(`${PREFIX}embed/`);
    await expect(section(page)).toHaveAttribute('data-drafts-annotations', 'failed');
    await expect(row(page, PANEL).locator('.draft-chip')).toHaveText('Draft');
    await expect(tree(page).getByText('Could not load')).toHaveCount(0);
  });

  test('the strip stays out of a print and of the chrome-less page', async ({ page }) => {
    await withNotes(page, () => ({ status: 200, json: { items: [IN_REVIEW] } }));
    await page.goto(`${PREFIX}embed/${PANEL}`);
    await expect(strip(page)).toBeVisible();
    await expect(page.locator('[data-testid="screen-root"] [data-draft-strip]')).toHaveCount(0);
    await page.emulateMedia({ media: 'print' });
    await expect(strip(page)).toBeHidden();
    await page.emulateMedia({ media: 'screen' });

    // What the tool server's screenshot loads: no chrome, so no strip.
    await page.goto(`${PREFIX}embed/${PANEL}?_canopyChrome=0`);
    await expect(page.locator('[data-testid="screen-root"]')).toBeVisible();
    await expect(strip(page)).toHaveCount(0);
  });
});
