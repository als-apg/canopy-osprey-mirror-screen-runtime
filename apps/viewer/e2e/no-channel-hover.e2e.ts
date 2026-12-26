// A combo box and an entry with no channel (caQtDM's plain QComboBox, camera
// w-020; a caTextEntry with no channel, MAIN w-524) stay live, unframed: a
// choice shows the item, typing shows the text, and nothing is written. The
// hover a pointer on each shows says so, as on a check box with no channel.
//
// The screen replaces the e2e-panel draft in transit: no fixture file.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

test.use({ viewport: { width: 1000, height: 700 } });

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;
const HOVER = 'Writes nothing: no channel';

const CASES = [
  { id: 'combo', type: 'pv-enum-combobox', props: { customItems: ['Mono', 'RGB'] } },
  { id: 'entry', type: 'pv-text-input', props: { format: 'decimal' } },
];

function panel() {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'No channel',
      source: { type: 'caqtdm-converter' },
      size: { width: 300, height: 120 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: 300, height: 120, backgroundColor: '#e0dfde' },
      geometry: { x: 0, y: 0, width: 300, height: 120 },
      children: CASES.map(({ id, type, props }, i) => ({
        id,
        type,
        props,
        geometry: { x: 20, y: 20 + i * 50, width: 120, height: 26 },
      })),
    },
  };
}

async function open(page: Page): Promise<void> {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(PANEL);
  await expect(page.locator('[data-node-id="entry"] input')).toBeVisible();
}

/** The hover the pointer shows where it rests: the nearest title of the topmost element there. */
async function hoverAt(page: Page, id: string): Promise<string | null> {
  const node = page.locator(`[data-node-id="${id}"]`);
  await node.hover();
  const b = (await node.boundingBox())!;
  return page.evaluate(
    ([x, y]) =>
      document.elementFromPoint(x!, y!)?.closest('[title]')?.getAttribute('title') ?? null,
    [b.x + b.width / 2, b.y + b.height / 2]
  );
}

test('a combo box and an entry with no channel: live, unframed, the hover says they write nothing', async ({
  page,
}) => {
  const writes: string[] = [];
  page.on('websocket', (ws) =>
    ws.on('framesent', (f) => {
      if (String(f.payload).includes('"put"')) writes.push(String(f.payload));
    })
  );
  await open(page);
  for (const { id } of CASES) {
    const node = page.locator(`[data-node-id="${id}"]`);
    await expect(node.locator('[data-canopy-read-only]')).toHaveCount(0);
    expect(await hoverAt(page, id), `${id} hover`).toBe(HOVER);
  }
  // Live: a choice shows its item, typing shows its text.
  const combo = page.locator('[data-node-id="combo"]');
  await combo.locator('button').first().click();
  await page.getByRole('option', { name: 'RGB' }).click();
  await expect(combo).toContainText('RGB');
  expect(await hoverAt(page, 'combo'), 'combo hover after a choice').toBe(HOVER);
  const input = page.locator('[data-node-id="entry"] input');
  await input.fill('7');
  await input.press('Enter');
  await expect(input).toHaveValue('7');
  expect(writes).toEqual([]);
});
