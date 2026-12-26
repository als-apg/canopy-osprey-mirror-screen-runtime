// The nodes of an open screen, and the two gestures most specs make on them.

import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/** The first node drawn with this id. */
export const node = (page: Page, id: string): Locator =>
  page.locator(`[data-node-id="${id}"]`).first();

/** Clicks header `index` of the tab container `id` and waits until that tab is selected. */
export async function clickTab(page: Page, id: string, index: number): Promise<void> {
  const tab = node(page, id)
    .locator('[data-tab-pages]')
    .first()
    .locator(':scope > [data-tab-bar] [role="tab"]')
    .nth(index);
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

/**
 * A real pointer click at the centre of `target`: an inert control is
 * aria-disabled, and Playwright's own click would wait for "enabled" forever.
 */
export async function press(
  page: Page,
  target: Locator,
  opts: { button?: 'left' | 'right' | 'middle' } = {}
): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, opts);
}
