// When a text entry writes, over the mocked PV socket and a counted write
// route (the write trace), with the deployment's confirmWrites off so a write
// is a PUT at once.
//
// The spec's pv-text-input "Writes on Enter" (`writeOnEnter`, default true):
// - typed text and Enter write it;
// - typed text and a click elsewhere, or Tab, write nothing, and the field
//   shows the channel's value again; on a caQtDM, Phoebus or EDM screen alike,
//   with `writeOnEnter` stated or not, `revertOnBlur` stated or not;
// - `writeOnEnter: false` names no key that writes: the entry is read-only.
// A spin box's typed text is likewise written by Enter alone.
//
// The screen replaces the write-probe draft in transit: no fixture file.

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute, WRITABLE_PV } from './hostFixture';
import type { PvWrites } from './hostFixture';

test.describe.configure({ timeout: 30_000 });

const PREFIX = '/x/y';
const SCREEN = 'drafts/write-probe';

type Source = 'caqtdm-converter' | 'bob-converter' | 'edl-converter';

function screen(source: Source, type: string, props: Record<string, unknown>) {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'write-probe',
    metadata: {
      title: 'Entry writes',
      source: { type: source },
      size: { width: 400, height: 200 },
    },
    macros: [],
    root: {
      id: 'tw-root',
      type: 'absolute-canvas',
      props: { width: 400, height: 200 },
      geometry: { x: 0, y: 0, width: 400, height: 200 },
      children: [
        {
          id: 'tw-entry',
          type,
          props: { pv: WRITABLE_PV, ...props },
          geometry: { x: 10, y: 10, width: 140, height: 30 },
        },
        {
          id: 'tw-other',
          type: 'text-label',
          props: { text: 'elsewhere' },
          geometry: { x: 200, y: 120, width: 120, height: 30 },
        },
      ],
    },
  };
}

/** Hare mode with confirmWrites off, the one-entry screen, and the write trace. */
async function open(
  page: Page,
  source: Source,
  type: string,
  props: Record<string, unknown> = {}
): Promise<PvWrites> {
  await installHareMock(page);
  // Registered after the mock's: this one answers config.json.
  await page.route('**/config.json', async (route) => {
    const response = await route.fetch();
    const config = (await response.json()) as Record<string, unknown>;
    await route.fulfill({ response, json: { ...config, pvMode: 'hare', confirmWrites: false } });
  });
  await page.route(`**/${SCREEN}.screen.json`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: screen(source, type, props) });
  });
  const writes = await installPvWriteRoute(page);
  await page.goto(`${PREFIX}/embed/${SCREEN}`);
  await expect(field(page)).toHaveValue('1.00');
  return writes;
}

const field = (page: Page): Locator => page.locator('[data-node-id="tw-entry"] input');

/** Types 7 into the field, replacing what it shows. */
async function type7(page: Page): Promise<void> {
  await field(page).click();
  await field(page).fill('7');
  await expect(field(page)).toHaveValue('7');
}

/** Waits long enough for a write the field might send to reach the route. */
async function settle(page: Page): Promise<void> {
  await page.waitForTimeout(300);
}

const ENTRIES: { name: string; source: Source; props: Record<string, unknown> }[] = [
  { name: 'caQtDM, writeOnEnter unstated', source: 'caqtdm-converter', props: {} },
  { name: 'caQtDM, writeOnEnter true', source: 'caqtdm-converter', props: { writeOnEnter: true } },
  { name: 'Phoebus, revertOnBlur unstated', source: 'bob-converter', props: {} },
  { name: 'Phoebus, revertOnBlur true', source: 'bob-converter', props: { revertOnBlur: true } },
  { name: 'EDM', source: 'edl-converter', props: {} },
];

for (const { name, source, props } of ENTRIES) {
  test.describe(`text entry (${name})`, () => {
    test('a click elsewhere writes nothing and shows the channel value again', async ({ page }) => {
      const writes = await open(page, source, 'pv-text-input', props);
      await type7(page);
      await page.locator(`[data-node-id="tw-other"]`).click({ force: true });
      await expect(field(page)).not.toBeFocused();
      await settle(page);
      expect(writes.writes, 'the write trace').toEqual([]);
      await expect(field(page)).toHaveValue('1.00');
    });

    test('Tab writes nothing and shows the channel value again', async ({ page }) => {
      const writes = await open(page, source, 'pv-text-input', props);
      await type7(page);
      await field(page).press('Tab');
      await expect(field(page)).not.toBeFocused();
      await settle(page);
      expect(writes.writes, 'the write trace').toEqual([]);
      await expect(field(page)).toHaveValue('1.00');
    });

    test('Enter writes the typed value once, and leaving after it writes nothing more', async ({
      page,
    }) => {
      const writes = await open(page, source, 'pv-text-input', props);
      await type7(page);
      await field(page).press('Enter');
      await expect.poll(() => writes.count).toBe(1);
      expect(writes.writes[0]!.pv).toBe(WRITABLE_PV);
      expect(JSON.stringify(writes.writes[0]!.body)).toContain('7');
      await field(page).press('Tab');
      await settle(page);
      expect(writes.count).toBe(1);
    });
  });
}

test('writeOnEnter false: no key writes, so the entry is read-only and Enter writes nothing', async ({
  page,
}) => {
  const writes = await open(page, 'caqtdm-converter', 'pv-text-input', { writeOnEnter: false });
  await expect(field(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(field(page)).toHaveAttribute('title', /writeOnEnter/);
  await field(page).click({ force: true });
  await page.keyboard.type('7');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await settle(page);
  expect(writes.writes, 'the write trace').toEqual([]);
  await expect(field(page)).toHaveValue('1.00');
});

test('a spin box: typed text and a click elsewhere or Tab write nothing; Enter writes', async ({
  page,
}) => {
  const writes = await open(page, 'caqtdm-converter', 'pv-spinbox');
  await type7(page);
  await page.locator(`[data-node-id="tw-other"]`).click({ force: true });
  await type7(page);
  await field(page).press('Tab');
  await settle(page);
  expect(writes.writes, 'the write trace').toEqual([]);
  await expect(field(page)).toHaveValue('1.00');
  await type7(page);
  await field(page).press('Enter');
  await expect.poll(() => writes.count).toBe(1);
  expect(JSON.stringify(writes.writes[0]!.body)).toContain('7');
});
