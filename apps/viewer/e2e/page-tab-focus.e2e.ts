// A click on a page tab opens that tab's screen in the same workspace tab;
// the keyboard focus stays on the tab row, on the tab now open, so Tab and
// Shift+Tab go on from there.

import { expect, test, type Page } from '@playwright/test';
import { seedTabs } from './dockHelpers';

const PREFIX = '/x/y/';

const leaf = (page: Page, key: string) => page.locator(`[data-screen-key="${key}"]`);
const tabRow = (page: Page) =>
  page.getByRole('navigation', { name: 'Views of this page' }).locator('visible=true');

test('the focus stays on the page tab that was clicked', async ({ page }) => {
  await seedTabs(page, { keys: [], active: null });
  await page.goto(`${PREFIX}embed/`);
  await leaf(page, 'drafts/tabbed-a').click();
  await expect(page.getByText('Operate view')).toBeVisible();

  await tabRow(page).getByRole('button', { name: 'Channels' }).click();
  await expect(page.getByText('Channels view')).toBeVisible();
  const focused = await page.evaluate(() => ({
    text: document.activeElement?.textContent,
    current: document.activeElement?.getAttribute('aria-current'),
  }));
  expect(focused).toEqual({ text: 'Channels', current: 'page' });
});
