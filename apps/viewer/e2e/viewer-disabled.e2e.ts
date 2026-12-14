// A control the viewer disables at runtime, not the screen, is treated as one
// the screen disables (read-only-look, read-only-focus): it carries the same
// read-only frame, and a press on it takes no focus, so it shows no focus
// ring and no text cursor. The viewer disables
// - a text entry or a spin box whose channel never connected (a local
//   channel nothing has written yet: caQtDM's calc-fed entries), and a spin
//   box takes no typing there, as a text entry does not;
// - a drop-down whose channel offers no states.
// A live entry beside them carries no frame.
//
// The screen replaces the e2e-panel draft in transit: no fixture file.

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

test.describe.configure({ timeout: 30_000 });
test.use({ viewport: { width: 1000, height: 700 } });

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

/** The controls the viewer disables, each on a channel of its own. */
const CASES = [
  // An undeclared local channel: never connected until written.
  { id: 'entry-never', type: 'pv-text-input', props: { pv: 'loc://entryNever' } },
  { id: 'spin-never', type: 'pv-spinbox', props: { pv: 'loc://spinNever' } },
  // A channel with a value and no enum strings: no states to offer.
  {
    id: 'menu-no-states',
    type: 'pv-enum-combobox',
    props: { pv: 'loc://menuNoStates?type=double&init=1' },
  },
];

function panel() {
  const children = [
    {
      id: 'live',
      type: 'pv-text-input',
      props: { pv: 'loc://live?type=double&init=1' },
      geometry: at(10, 10, 140, 30),
    },
    ...CASES.map(({ id, type, props }, i) => ({
      id,
      type,
      props,
      geometry: at(10, 60 + i * 50, 140, 30),
    })),
  ];
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'Viewer-disabled controls',
      source: { type: 'caqtdm-converter' },
      size: { width: 200, height: 220 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: 200, height: 220, backgroundColor: '#e0dfde' },
      geometry: at(0, 0, 200, 220),
      children,
    },
  };
}

async function open(page: Page): Promise<void> {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(PANEL);
  await expect(page.locator('[data-node-id="live"] input')).toHaveValue(/1/);
  await page.mouse.move(990, 690);
}

const node = (page: Page, id: string): Locator => page.locator(`[data-node-id="${id}"]`);

/** Whether the focus is in `el`, and whether anything in it shows a focus ring. */
async function focusIn(el: Locator): Promise<{ inside: boolean; ring: boolean }> {
  return el.evaluate((n) => {
    const active = document.activeElement;
    return {
      inside: active !== null && n.contains(active),
      ring: n.querySelector(':focus-visible') !== null,
    };
  });
}

test('a live entry carries no read-only frame', async ({ page }) => {
  await open(page);
  await expect(node(page, 'live').locator('[data-canopy-read-only]')).toHaveCount(0);
});

for (const { id } of CASES) {
  test(`${id}: the viewer disables it; it carries the read-only frame and a press takes no focus`, async ({
    page,
  }) => {
    await open(page);
    // The operator's press, where it lands: the control's centre.
    const box = (await node(page, id).boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(200);
    expect(await focusIn(node(page, id)), 'focus after a press').toEqual({
      inside: false,
      ring: false,
    });

    const frame = node(page, id).locator('[data-canopy-read-only]');
    await expect(frame).toHaveCount(1);
    expect(
      await frame.evaluate((el) => {
        const s = getComputedStyle(el);
        return `${s.borderTopWidth} ${s.borderTopStyle}`;
      })
    ).toBe('2px dotted');
  });
}

test('a spin box on a channel that never connected takes no typing, as a text entry does not', async ({
  page,
}) => {
  await open(page);
  for (const id of ['entry-never', 'spin-never']) {
    const field = node(page, id).locator('input');
    await expect(field, id).toBeDisabled();
    const before = await field.inputValue();
    await field.focus().catch(() => undefined);
    await page.keyboard.type('7');
    await page.keyboard.press('Enter');
    await expect(field, id).toHaveValue(before);
  }
});
