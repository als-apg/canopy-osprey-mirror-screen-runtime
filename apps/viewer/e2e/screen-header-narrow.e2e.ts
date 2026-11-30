// The page head in a narrow pane: no control covers another or leaves the
// head's row. Back and Forward never fold and the title ellipsises. A head too
// narrow for its controls folds them in a fixed order: first the icon actions
// (Plot, Copy link, Pin) move into "More", then the path shrinks to its last
// step, then the zoom group moves into "More" too (`data-fold` 1, 2, 3). Every
// control stays reachable, as a button or as an entry of More. Probed the way
// the deploy defect was found: elementFromPoint at the centre of each control
// must hit that control.

import { expect, test, type Locator, type Page } from '@playwright/test';
import { openMore, pageHead, seedTabs, zoomControl, zoomPercent } from './dockHelpers';

const PREFIX = '/x/y/';

test.describe.configure({ timeout: 20_000 });
test.use({ viewport: { width: 1400, height: 850 } });

const leaf = (page: Page, key: string) => page.locator(`[data-screen-key="${key}"]`);
const head = (page: Page) => pageHead(page, 'drafts/label-fit');
const row = (page: Page) => head(page).locator('.page-head__row');
const screenRoot = (page: Page) =>
  page.locator('.viewer-canvas [data-testid="screen-root"]').locator('visible=true');

/** Open e2e-panel, then replace it with label-fit, so Back is enabled. */
async function openWithHistory(page: Page) {
  await seedTabs(page, { keys: [], active: null });
  await page.goto(`${PREFIX}embed/`);
  await leaf(page, 'drafts/e2e-panel').click();
  await expect(screenRoot(page)).toHaveAttribute('data-screen-id', 'e2e-panel');
  await leaf(page, 'drafts/label-fit').click();
  await expect(screenRoot(page)).toHaveAttribute('data-screen-id', 'label-fit');
  await expect(head(page).getByRole('button', { name: 'Back' })).toBeEnabled();
}

/**
 * Resize the viewport until the page head is `width` px wide (±1). The
 * sidebar does not keep a fixed width near the bottom end, so this steps.
 */
async function headWidth(page: Page, width: number) {
  for (let i = 0; i < 12; i += 1) {
    // The dock lays its tiles out a frame or two after the resize.
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    );
    const box = (await head(page).boundingBox())!;
    const diff = width - box.width;
    if (Math.abs(diff) <= 1) return;
    const viewport = page.viewportSize()!;
    await page.setViewportSize({
      width: Math.max(200, Math.round(viewport.width + diff)),
      height: viewport.height,
    });
  }
  expect(Math.abs((await head(page).boundingBox())!.width - width)).toBeLessThanOrEqual(1);
}

/** How far the head has folded (`data-fold`), once it has stopped changing. */
async function settledFold(page: Page): Promise<number> {
  const read = async () => Number(await head(page).getAttribute('data-fold'));
  for (let i = 0; i < 20; i += 1) {
    const before = await read();
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    );
    if ((await read()) === before) return before;
  }
  throw new Error('the head never stopped folding');
}

/** Whether elementFromPoint at the centre of `control` lands inside it. */
async function hitsItself(control: Locator): Promise<boolean> {
  return control.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit !== null && el.contains(hit);
  });
}

/** Every visible control of the head's row, inside the row and clear of each other. */
async function assertNoOverlap(page: Page) {
  const bar = (await row(page).boundingBox())!;
  const boxes = await row(page)
    .locator('button, [data-testid="zoom-percent"]')
    .evaluateAll((els) =>
      els
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            name: el.getAttribute('aria-label') ?? el.textContent ?? '',
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
          };
        })
        .filter((r) => r.right > r.left)
    );
  for (const b of boxes) {
    expect(b.left, `${b.name} inside the row`).toBeGreaterThanOrEqual(bar.x - 0.5);
    expect(b.right, `${b.name} inside the row`).toBeLessThanOrEqual(bar.x + bar.width + 0.5);
  }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      expect(overlap, `${a.name} and ${b.name} do not overlap`).toBeLessThanOrEqual(0.5);
    }
  }
}

test.describe('page head in a narrow pane', () => {
  test('a 375 px head keeps Back, Forward, zoom, Print and Copy link each reachable @embed', async ({
    page,
  }) => {
    await openWithHistory(page);
    await headWidth(page, 375);
    const bar = head(page);
    // Too narrow for the icon actions: they are entries of More now.
    expect(await settledFold(page)).toBeGreaterThanOrEqual(1);

    for (const name of ['Back', 'Forward']) {
      const button = bar.getByRole('button', { name });
      await expect(button).toBeVisible();
      expect(await hitsItself(button), `${name} hit at its centre`).toBe(true);
    }
    const more = bar.getByRole('button', { name: 'More', exact: true });
    await expect(more).toBeVisible();
    expect(await hitsItself(more), 'More hit at its centre').toBe(true);
    await expect(bar.locator('[data-screen-action]')).toHaveCount(0);
    await assertNoOverlap(page);

    // Print and Copy link are entries of the menu, which escapes the pane.
    const menu = await openMore(bar);
    for (const entry of [
      menu.getByRole('menuitem', { name: 'Copy link', exact: true }),
      menu.getByRole('menuitem', { name: /^Print / }),
    ]) {
      await expect(entry).toBeVisible();
      expect(await hitsItself(entry)).toBe(true);
    }
    const box = (await menu.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();

    // The zoom: a button of the head, or an entry of More once the head folds it there.
    const zoomIn = await zoomControl(bar, 'Zoom in');
    await expect(zoomIn).toBeVisible();
    expect(await hitsItself(zoomIn), 'Zoom in hit at its centre').toBe(true);
    const before = await zoomPercent(bar);
    await zoomIn.click();
    await expect.poll(() => zoomPercent(bar)).not.toBe(before);

    // Back in the head still navigates back.
    await bar.getByRole('button', { name: 'Back' }).click();
    await expect(screenRoot(page)).toHaveAttribute('data-screen-id', 'e2e-panel');
  });

  test('no control overlaps another or leaves the row at any width @embed', async ({ page }) => {
    await openWithHistory(page);
    for (const width of [320, 375, 475, 560, 680, 800, 1000]) {
      await headWidth(page, width);
      await settledFold(page);
      await assertNoOverlap(page);
      for (const name of ['Back', 'Forward']) {
        expect(
          await hitsItself(head(page).getByRole('button', { name })),
          `${name} @${width}`
        ).toBe(true);
      }
      expect(
        await hitsItself(head(page).getByRole('button', { name: 'More', exact: true })),
        `More @${width}`
      ).toBe(true);
    }
    // Wide again, every control is back in the head: nothing is folded.
    expect(await settledFold(page)).toBe(0);
    await expect(head(page).getByRole('group', { name: 'Zoom' })).toBeVisible();
    await expect(head(page).locator('[data-screen-action="copy-link"]')).toBeVisible();
  });

  test('the controls fold into More in order: icons, then zoom @embed', async ({ page }) => {
    await openWithHistory(page);
    const bar = head(page);
    const folds: number[] = [];
    for (const width of [1000, 800, 680, 560, 475, 375, 320]) {
      await headWidth(page, width);
      const fold = await settledFold(page);
      folds.push(fold);
      // Back and Forward never fold, and More is always there.
      await expect(bar.getByRole('button', { name: 'Back' })).toBeVisible();
      await expect(bar.getByRole('button', { name: 'Forward' })).toBeVisible();
      await expect(bar.getByRole('button', { name: 'More', exact: true })).toBeVisible();
      // The icon actions are buttons of the head until fold 1, entries of More after.
      await expect(bar.locator('[data-screen-action]')).toHaveCount(fold === 0 ? 2 : 0);
      // The zoom group is in the head until fold 3, entries of More after.
      await expect(bar.getByRole('group', { name: 'Zoom' })).toHaveCount(fold < 3 ? 1 : 0);
      await expect(bar.getByRole('button', { name: 'Zoom out' })).toHaveCount(fold < 3 ? 1 : 0);
    }
    // A narrower head never unfolds a control a wider one had folded, and the
    // widest shows everything while the narrowest has folded it all.
    expect(folds).toEqual([...folds].sort((a, b) => a - b));
    expect(folds[0]).toBe(0);
    expect(folds[folds.length - 1]).toBe(3);

    // Folded, the zoom is reachable in the menu: "Zoom out · N%", "Zoom in · N%", Fit width, Fit page, 100%.
    const menu = await openMore(bar);
    await expect(menu.getByRole('menuitem', { name: /^Zoom out · \d+%$/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /^Zoom in · \d+%$/ })).toBeVisible();
    for (const name of ['Fit width', 'Fit page', '100%']) {
      await expect(menu.getByRole('menuitemcheckbox', { name, exact: true })).toBeVisible();
    }
  });
});
