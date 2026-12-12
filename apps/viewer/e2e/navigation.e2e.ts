// A library's own navigation in the sidebar. The fixture library's manifest
// has none (the folder tree, as ever); these specs serve it with
// fixtures/navigation/navigation.json as its `navigation`.

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { seedTabs, sidebarOption } from './dockHelpers';

const PREFIX = '/x/y/';
const NAVIGATION = fileURLToPath(new URL('./fixtures/navigation/navigation.json', import.meta.url));

test.use({ viewport: { width: 1200, height: 800 } });

const tree = (page: Page) => page.getByRole('navigation', { name: 'Screens' });
const item = (page: Page, name: string) => tree(page).getByRole('treeitem', { name, exact: true });
const row = (page: Page, name: string) => item(page, name).locator('> .nav-tree__row');
/** The row named `name` after the row named `parent` (the tree is a flat list of rows). */
const itemAfter = (page: Page, parent: string, name: string) =>
  item(page, parent)
    .locator('~ [role="treeitem"]')
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();
const screenRoot = (page: Page) =>
  page.locator('.viewer-canvas [data-testid="screen-root"]').locator('visible=true');
/** The labels of Browse's rows, in order (up to the next top-level branch). */
const screenRows = (page: Page) =>
  tree(page)
    .locator('[data-branch="screens"]')
    .evaluate((branch) => {
      const labels: string[] = [];
      for (let el = branch.nextElementSibling; el; el = el.nextElementSibling) {
        if (el.hasAttribute('data-branch')) break;
        const label = el.querySelector(':scope > .nav-tree__row .nav-tree__label');
        if (label) labels.push(label.textContent ?? '');
      }
      return labels;
    });

/** Serve the manifest with `navigation` (the fixture file unless given). */
async function withNavigation(page: Page, navigation?: unknown) {
  const value = navigation ?? JSON.parse(await readFile(NAVIGATION, 'utf8'));
  await page.route(`**${PREFIX}drafts/manifest.json`, async (route) => {
    const response = await route.fetch();
    if (response.status() !== 200) return route.fulfill({ response });
    const manifest = (await response.json()) as Record<string, unknown>;
    await route.fulfill({ response, json: { ...manifest, navigation: value } });
  });
}

async function openWorkspace(page: Page) {
  await seedTabs(page, { keys: [], active: null });
  await page.goto(`${PREFIX}embed/`);
  await expect(tree(page).locator('[data-branch="screens"]')).toBeVisible();
}

test.describe('library navigation', () => {
  test("the Browse branch shows the library's tree, collapsed past the first two entries @embed", async ({
    page,
  }) => {
    const warnings: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'warning') warnings.push(message.text());
    });
    await withNavigation(page);
    await openWorkspace(page);
    await expect(item(page, 'Browse')).toBeVisible();
    // Tools follow Browse.
    const branches = await tree(page)
      .locator('[data-branch]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-branch')));
    expect(branches.indexOf('screens')).toBeGreaterThanOrEqual(0);
    expect(branches.indexOf('tools')).toBeGreaterThan(branches.indexOf('screens'));
    // The third top-level entry (Operations) starts collapsed; the folder tree is not there.
    expect(await screenRows(page)).toEqual([
      'Start here',
      'Lines',
      'Beta C',
      'First of line A',
      'Operations',
    ]);
    await expect(item(page, 'Lines')).toHaveAttribute('aria-expanded', 'true');
    await expect(item(page, 'Operations')).toHaveAttribute('aria-expanded', 'false');
    await expect(item(page, 'All screens')).toHaveCount(0);
    // Below the top level a group starts open.
    await row(page, 'Operations').getByTestId('nav-tree-chevron').click();
    await expect(item(page, 'Checks')).toHaveAttribute('aria-expanded', 'true');
    expect(await screenRows(page)).toEqual([
      'Start here',
      'Lines',
      'Beta C',
      'First of line A',
      'Operations',
      'Ops Panel',
      'Checks',
      'Label Fit',
    ]);
    // The id the library names without listing it: skipped, in one warning.
    const named = () =>
      warnings.filter((text) => text.includes('drafts/not-in-this-library')).length;
    await expect.poll(named).toBeGreaterThan(0);
    await page.waitForTimeout(2_500); // no second warning two manifest polls later
    expect(named()).toBe(1);
  });

  test('a leaf opens its screen; a group opens its own from the row and expands from the chevron @embed', async ({
    page,
  }) => {
    await withNavigation(page);
    await openWorkspace(page);
    await row(page, 'First of line A').click();
    await expect(page).toHaveURL(new RegExp(`${PREFIX}embed/lines/line-a/a$`));
    await expect(item(page, 'First of line A')).toHaveAttribute('aria-selected', 'true');

    await row(page, 'Lines').click();
    await expect(screenRoot(page)).toHaveAttribute('data-screen-id', 'wide-panel');
    await expect(item(page, 'Lines')).toHaveAttribute('aria-expanded', 'true');
    await row(page, 'Lines').getByTestId('nav-tree-chevron').click();
    await expect(item(page, 'Lines')).toHaveAttribute('aria-expanded', 'false');
    await expect(item(page, 'Beta C')).toHaveCount(0);
    await expect(screenRoot(page)).toHaveAttribute('data-screen-id', 'wide-panel');
  });

  test('opens the path to the open screen; what is opened and collapsed survives a reload @embed', async ({
    page,
  }) => {
    await withNavigation(page);
    await seedTabs(page, { keys: [], active: null });
    // The open screen sits under a top-level group that starts collapsed: its path is opened.
    // It is a draft, so the row that is marked is its row under Drafts, the first that shows it.
    await page.goto(`${PREFIX}embed/drafts/label-fit`);
    await expect(item(page, 'Operations')).toHaveAttribute('aria-expanded', 'true');
    await expect(item(page, 'Checks')).toHaveAttribute('aria-expanded', 'true');
    await expect(itemAfter(page, 'Checks', 'Label Fit')).toBeVisible();
    await expect(tree(page).locator('[data-draft-row="drafts/label-fit"]')).toHaveAttribute(
      'aria-selected',
      'true'
    );

    await row(page, 'Lines').getByTestId('nav-tree-chevron').click();
    await expect(item(page, 'Lines')).toHaveAttribute('aria-expanded', 'false');
    await page.reload();
    await expect(item(page, 'Checks')).toHaveAttribute('aria-expanded', 'true');
    await expect(item(page, 'Lines')).toHaveAttribute('aria-expanded', 'false');
    // The path stays the operator's to collapse; a load opens it again.
    await row(page, 'Checks').click();
    await expect(item(page, 'Checks')).toHaveAttribute('aria-expanded', 'false');
    await page.reload();
    await expect(item(page, 'Checks')).toHaveAttribute('aria-expanded', 'true');
  });

  test('the filter finds a name typed with other separators @embed', async ({ page }) => {
    await withNavigation(page);
    await openWorkspace(page);
    const box = page.getByRole('searchbox', { name: 'Search screens' });
    for (const query of ['line_a/a', 'LINE.A:A', 'first_of-line']) {
      await box.fill(query);
      expect(await screenRows(page), query).toContain('First of line A');
    }
    await box.fill('ine_a');
    // No hit leaves Browse out of the tree altogether.
    await expect(tree(page).getByText('First of line A', { exact: true })).toHaveCount(0);
  });

  test('Browse all files appends the folder tree as All screens; search finds a screen the navigation leaves out @embed', async ({
    page,
  }) => {
    await withNavigation(page);
    await openWorkspace(page);
    await expect(item(page, 'Alpha B')).toHaveCount(0);
    await expect(item(page, 'All screens')).toHaveCount(0);

    // A search appends the folder tree, opened, for as long as it lasts.
    const box = page.getByRole('searchbox', { name: 'Search screens' });
    await box.fill('alpha b');
    expect(await screenRows(page)).toEqual(['All screens', 'lines', 'line-a', 'Alpha B']);
    await row(page, 'Alpha B').click();
    await expect(screenRoot(page)).toHaveAttribute('data-screen-id', 'line-a/b');
    await box.fill('');
    await expect(item(page, 'All screens')).toHaveCount(0);

    // The remembered "Browse all files" choice appends it as the last group, collapsed.
    await (await sidebarOption(page, 'Browse all files')).click();
    await page.keyboard.press('Escape');
    await expect(item(page, 'All screens')).toHaveAttribute('aria-expanded', 'false');
    expect((await screenRows(page)).at(-1)).toBe('All screens');
    await row(page, 'All screens').click();
    await expect(item(page, 'All screens')).toHaveAttribute('aria-expanded', 'true');
    for (const name of ['lines', 'ops']) {
      await expect(itemAfter(page, 'All screens', name)).toBeVisible();
    }
    // The drafts have their own branch, not a place here.
    await expect(itemAfter(page, 'All screens', 'Macro Panel')).toHaveCount(0);
    // Both the choice and the opening are remembered across a reload.
    await page.reload();
    await expect(item(page, 'All screens')).toHaveAttribute('aria-expanded', 'true');
    await row(page, 'All screens').click();
    await expect(item(page, 'All screens')).toHaveAttribute('aria-expanded', 'false');
  });

  test('the footer row lists every screen in Quick open @embed', async ({ page }) => {
    await withNavigation(page);
    await openWorkspace(page);
    const all = tree(page).locator('.screen-tree__all');
    await expect(all).toContainText('All screens');
    await all.click();
    const dialog = page.getByRole('dialog', { name: 'Quick open' });
    await expect(dialog.getByRole('combobox')).toHaveAttribute(
      'placeholder',
      'Search every screen'
    );
    await expect(dialog.getByRole('option').first()).toBeVisible();
  });

  test('a navigation leaf keeps its menu: Open in new tab @embed', async ({ page }) => {
    await withNavigation(page);
    await openWorkspace(page);
    await row(page, 'Start here').click();
    await expect(screenRoot(page)).toHaveAttribute('data-screen-id', 'e2e-panel');
    // Operations is the third top-level entry: it starts collapsed.
    await row(page, 'Operations').getByTestId('nav-tree-chevron').click();
    await row(page, 'Ops Panel').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Open in new tab' }).click();
    await expect(page.locator('[role="tab"][data-tab-key="ops/ops-panel"]')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.locator('[role="tab"][data-tab-key="drafts/e2e-panel"]')).toHaveCount(1);
  });

  test('every level of a deep navigation is indented past its parent @embed', async ({ page }) => {
    await withNavigation(page, [
      {
        label: 'Depth 2',
        children: [
          {
            label: 'Depth 3',
            children: [
              {
                label: 'Depth 4',
                children: [
                  {
                    label: 'Depth 5',
                    children: [{ screen: 'drafts/e2e-panel', label: 'Depth 6' }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ]);
    await openWorkspace(page);
    const lefts: number[] = [];
    for (let level = 2; level <= 6; level += 1) {
      const label = row(page, `Depth ${level}`).locator('.nav-tree__label');
      await expect(label).toBeVisible();
      await expect(item(page, `Depth ${level}`)).toHaveAttribute('aria-level', String(level));
      lefts.push((await label.boundingBox())!.x);
    }
    // From the third level on, each level's text starts right of its parent's
    // (a top-level row's text sits behind its icon, its children's under it).
    for (let i = 2; i < lefts.length; i += 1) {
      expect(lefts[i] - lefts[i - 1], `level ${i + 2} past level ${i + 1}`).toBeGreaterThan(4);
    }
  });

  test('an invalid navigation leaves the folder tree, with one warning @embed', async ({
    page,
  }) => {
    const warnings: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'warning') warnings.push(message.text());
    });
    await withNavigation(page, [{ label: 'Neither a screen nor a group' }]);
    await openWorkspace(page);
    // Without a navigation, Browse is the folder tree itself: no "All screens" group.
    await expect(item(page, 'Browse')).toHaveAttribute('aria-expanded', 'true');
    await expect(item(page, 'All screens')).toHaveCount(0);
    expect((await screenRows(page)).slice(0, 2)).toEqual(['lines', 'line-a']);
    const invalid = () => warnings.filter((text) => text.includes("library's navigation")).length;
    await expect.poll(invalid).toBeGreaterThan(0);
    await page.waitForTimeout(2_500); // no second warning two manifest polls later
    expect(invalid()).toBe(1);
  });
});
