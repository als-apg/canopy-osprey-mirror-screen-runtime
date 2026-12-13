// A press on a widget the screen disables (`enabled: false`) takes the
// keyboard away from the field used before it, over the mocked PV socket and
// a counted write route (the write trace):
// - the operator types into a writable entry, presses a read-only or disabled
//   widget, then types and presses Enter: nothing is written, to the earlier
//   field's channel or any other, and the earlier field shows its channel's
//   value again;
// - the read-only widget shows no text cursor and no focus ring.
// One case per kind of control a screen can disable.
//
// The screen replaces the write-probe draft in transit: no fixture file.

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute, WRITABLE_PV } from './hostFixture';
import type { PvWrites } from './hostFixture';

test.describe.configure({ timeout: 30_000 });

const PREFIX = '/x/y';
const SCREEN = 'drafts/write-probe';

/** The read-only widgets, each disabled by the screen, on a channel of its own. */
const CASES: { name: string; type: string; props: Record<string, unknown> }[] = [
  { name: 'text entry', type: 'pv-text-input', props: {} },
  { name: 'spin box', type: 'pv-spinbox', props: {} },
  { name: 'drop-down', type: 'pv-enum-combobox', props: { customItems: ['a', 'b'] } },
  { name: 'slider', type: 'pv-slider', props: { min: 0, max: 10 } },
  { name: 'radio group', type: 'pv-radio-group', props: { customItems: ['a', 'b'] } },
  {
    name: 'choice buttons',
    type: 'pv-radio-group',
    props: { variant: 'buttons', items: ['a', 'b'] },
  },
  {
    name: 'radio buttons',
    type: 'pv-radio-group',
    props: { variant: 'radio', items: ['a', 'b'] },
  },
  { name: 'button', type: 'pv-button', props: { label: 'Set', pressValue: 1 } },
  { name: 'byte cell', type: 'pv-button', props: { label: '', pressValue: 1, bit: 3 } },
  { name: 'check box', type: 'pv-checkbox', props: { label: 'on' } },
  { name: 'toggle', type: 'pv-toggle', props: {} },
  { name: 'scroll bar', type: 'pv-scrollbar', props: { min: 0, max: 10 } },
];

function screen(type: string, props: Record<string, unknown>) {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'write-probe',
    metadata: {
      title: 'Read-only focus',
      source: { type: 'caqtdm-converter' },
      size: { width: 400, height: 200 },
    },
    macros: [],
    root: {
      id: 'rf-root',
      type: 'absolute-canvas',
      props: { width: 400, height: 200 },
      geometry: { x: 0, y: 0, width: 400, height: 200 },
      children: [
        {
          id: 'rf-entry',
          type: 'pv-text-input',
          props: { pv: WRITABLE_PV, writeOnEnter: true },
          geometry: { x: 10, y: 10, width: 140, height: 30 },
        },
        {
          id: 'rf-ro',
          type,
          props: {
            pv: 'PROBE:READ-ONLY',
            ...props,
            enabled: false,
            hoverLabel: 'Read-only: the reason',
          },
          geometry: { x: 200, y: 10, width: 160, height: 60 },
        },
      ],
    },
  };
}

/** Hare mode with confirmWrites off, the two-widget screen, and the write trace. */
async function open(page: Page, type: string, props: Record<string, unknown>): Promise<PvWrites> {
  await installHareMock(page);
  await page.route('**/config.json', async (route) => {
    const response = await route.fetch();
    const config = (await response.json()) as Record<string, unknown>;
    await route.fulfill({ response, json: { ...config, pvMode: 'hare', confirmWrites: false } });
  });
  await page.route(`**/${SCREEN}.screen.json`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: screen(type, props) });
  });
  const writes = await installPvWriteRoute(page);
  await page.goto(`${PREFIX}/embed/${SCREEN}`);
  await expect(entry(page)).toHaveValue('1.00');
  return writes;
}

const entry = (page: Page): Locator => page.locator('[data-node-id="rf-entry"] input');
const readOnly = (page: Page): Locator => page.locator('[data-node-id="rf-ro"]');

for (const { name, type, props } of CASES) {
  test(`a press on a read-only ${name} takes the keyboard from the entry: Enter writes nothing`, async ({
    page,
  }) => {
    const writes = await open(page, type, props);
    await entry(page).click();
    await entry(page).fill('7');
    await expect(entry(page)).toBeFocused();

    // The operator's press, where it lands: the read-only widget's centre.
    const box = (await readOnly(page).boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(entry(page)).not.toBeFocused();
    await expect(entry(page)).toHaveValue('1.00');

    await page.keyboard.type('7');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    expect(writes.writes, 'the write trace').toEqual([]);
    await expect(entry(page)).toHaveValue('1.00');

    // No text cursor and no focus ring on the read-only widget.
    const focus = await readOnly(page).evaluate((el) => {
      const active = document.activeElement;
      const inside = active !== null && el.contains(active);
      return {
        textField:
          inside &&
          (active instanceof HTMLTextAreaElement ||
            (active instanceof HTMLInputElement &&
              ['text', 'number', 'search', ''].includes(active.type))),
        ring: el.querySelector(':focus-visible') !== null,
      };
    });
    expect(focus).toEqual({ textField: false, ring: false });
  });
}
