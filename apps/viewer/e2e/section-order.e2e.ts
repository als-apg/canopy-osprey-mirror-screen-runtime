// The sidebar's section order in a browser: Tools first by default, a heading
// dragged in front of another moves its section with a line where it lands,
// the order survives a reload, and Move down on a heading's menu moves it
// one place (src/workspace/sectionOrder.ts).

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { seedTabs } from './dockHelpers';

const PREFIX = '/x/y/';
// Scoped to the mount path (src/storageScope.ts).
const SECTION_ORDER = 'canopy-viewer:section-order:/x/y';

const tree = (page: Page) => page.getByRole('navigation', { name: 'Screens' });
const heading = (page: Page, kind: string) =>
  tree(page).locator(`li[data-branch="${kind}"] > .nav-tree__row`);

/** The top-level branch labels, in order. */
const branches = (page: Page) =>
  tree(page).locator(
    '[role="tree"] > [role="treeitem"][aria-level="1"] > .nav-tree__row .nav-tree__label'
  );

test.describe('section order', () => {
  test('a dragged heading moves its section and the order survives a reload', async ({ page }) => {
    await seedTabs(page, { keys: [], active: null });
    await page.goto(`${PREFIX}embed/`);
    await expect(branches(page)).toHaveText(['Tools', 'Drafts', 'Browse']);

    // Folded, every heading is in view.
    for (const kind of ['tools', 'drafts', 'screens']) {
      await heading(page, kind).click();
      await expect(heading(page, kind).locator('..')).toHaveAttribute('aria-expanded', 'false');
    }

    // Browse dragged onto the top half of Tools lands in front of it.
    const target = heading(page, 'tools');
    await heading(page, 'screens').hover();
    await page.mouse.down();
    const box = (await target.boundingBox())!;
    await page.mouse.move(box.x + 24, box.y + box.height * 0.3, { steps: 8 });
    await expect(target).toHaveClass(/nav-tree__row--drop-before/);
    await page.mouse.up();
    await expect(branches(page)).toHaveText(['Browse', 'Tools', 'Drafts']);
    await expect(target).not.toHaveClass(/nav-tree__row--drop-/);
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), SECTION_ORDER))
      .toBe(JSON.stringify(['branch:screens', 'branch:tools', 'branch:drafts']));

    await page.reload();
    await expect(branches(page)).toHaveText(['Browse', 'Tools', 'Drafts']);

    // The keyboard's route: Move down on the heading's menu.
    await heading(page, 'screens').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Move down', exact: true }).click();
    await expect(branches(page)).toHaveText(['Tools', 'Browse', 'Drafts']);
  });
});
