// A read-only control draws its 2 px dotted frame on its box's edge; one
// whose channel is lost draws the no-state cue there alone, no frame
// (ND-105, ND-115): a band beside the cue fuses with its dashes into
// one ragged ring that reads as read-only, not lost. When the channel comes
// back while the control still writes nothing, the frame returns. Frame and
// cue lie over the control's edge and lay nothing out: the field keeps its
// whole box, as caQtDM's caLineEdit keeps its geometry and scales its font
// to it (calineedit.cpp:119, 341-343), and its text starts no nearer the
// edge than the frame's inner edge, so the frame covers nothing it reads.
//
// The screen replaces the e2e-panel draft in transit: no fixture file. The
// Hare mock serves one channel connected and the other lost.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { cueLayer } from './cue';
import { installHareMock } from './hostFixture';

test.use({ viewport: { width: 1000, height: 900 } });

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;

/** caQtDM's read-only entry on the modbus screen, as the converter states it. */
const ENTRY = {
  writeOnEnter: true,
  format: 'decimal',
  foregroundColor: '#000000',
  backgroundColor: '#ffffff',
  fontSize: 16,
  fontFace: 'fixed-width',
  fitText: true,
  enabled: false,
};

function panel() {
  const node = (id: string, pv: string, y: number) => ({
    id,
    type: 'pv-text-input',
    props: { pv, ...ENTRY },
    geometry: { x: 20, y, width: 100, height: 22 },
  });
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'Read-only cue',
      source: { type: 'caqtdm-converter' },
      size: { width: 200, height: 100 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: 200, height: 100, backgroundColor: '#e0dfde' },
      geometry: { x: 0, y: 0, width: 200, height: 100 },
      children: [node('live', 'E2E:ENTRY:LIVE', 10), node('lost', 'E2E:ENTRY:LOST', 50)],
    },
  };
}

async function open(page: Page) {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  const socket = await installHareMock(page, {
    channels: {
      'E2E:ENTRY:LIVE': { value: 1, precision: 0 },
      'E2E:ENTRY:LOST': { value: 1, connected: false },
    },
  });
  await page.goto(PANEL);
  await expect(page.locator('[data-node-id="live"] input')).toHaveValue(/1/);
  return socket;
}

/**
 * The insets from the node's box of the frame's inner edge and of the
 * entry's visible field (the input's border box), in the screen's own px:
 * `[top, right, bottom, left]` each.
 */
async function insets(page: Page, id: string) {
  return page.locator(`[data-node-id="${id}"]`).evaluate((node) => {
    const el = node as HTMLElement;
    const box = el.getBoundingClientRect();
    const k = box.width / el.offsetWidth;
    const side = (r: DOMRect) =>
      [r.top - box.top, box.right - r.right, box.bottom - r.bottom, r.left - box.left].map(
        (px) => Math.round((px / k) * 100) / 100
      );
    const frame = el.querySelector<HTMLElement>(':scope > [data-canopy-read-only]')!;
    const s = getComputedStyle(frame);
    const w = (n: string) => parseFloat(s.getPropertyValue(`border-${n}-width`));
    const outer = side(frame.getBoundingClientRect());
    const input = el.querySelector('input')!;
    const field = side(input.getBoundingClientRect());
    const t = getComputedStyle(input);
    const room = (n: string) =>
      parseFloat(t.getPropertyValue(`border-${n}-width`)) +
      parseFloat(t.getPropertyValue(`padding-${n}`));
    return {
      frame: outer.map((v, i) => v + w(['top', 'right', 'bottom', 'left'][i]!)),
      field,
      // Where the text may start, left and right: the field's edge, its border and padding.
      text: [field[3]! + room('left'), field[1]! + room('right')],
    };
  });
}

test('a read-only entry keeps its box under its frame, its text clear of it; lost, the cue alone', async ({
  page,
}) => {
  const socket = await open(page);
  const lost = page.locator('[data-node-id="lost"]');
  await expect(lost).toHaveAttribute('data-pv-state', 'disconnected');
  await expect(cueLayer(lost)).toHaveCount(1);
  await expect(lost.locator(':scope > [data-canopy-read-only]')).toHaveCount(0);

  const live = await insets(page, 'live');
  expect(live.frame, 'live frame inner edge [t, r, b, l]').toEqual([2, 2, 2, 2]);
  expect(live.field, 'live field [t, r, b, l]').toEqual([0, 0, 0, 0]);
  for (const px of live.text) expect(px, `live text room ${live.text}`).toBeGreaterThanOrEqual(2);

  // The channel comes back; the entry still writes nothing: the frame
  // returns on the edge, the cue goes, the field and its text as the live one's.
  await socket.update('E2E:ENTRY:LOST', { value: 1, precision: 0, connected: true });
  await expect(lost).toHaveAttribute('data-pv-state', 'connected');
  await expect(cueLayer(lost)).toHaveCount(0);
  await expect(lost.locator(':scope > [data-canopy-read-only]')).toHaveCount(1);
  const back = await insets(page, 'lost');
  expect(back.frame, 'back frame inner edge [t, r, b, l]').toEqual([2, 2, 2, 2]);
  expect(back.field, 'back field [t, r, b, l]').toEqual([0, 0, 0, 0]);
  for (const px of back.text) expect(px, `back text room ${back.text}`).toBeGreaterThanOrEqual(2);
});
