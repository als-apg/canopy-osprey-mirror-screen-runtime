// A control the screen disables (`enabled: false`) is recognisable as
// read-only at rest, without the pointer on it, whatever fill the node
// states, and alike for every kind of control: each one here is drawn beside
// a live twin with the same props and value, and the two must not look the
// same: the read-only one differs along every side of its box, as its 2 px
// dotted frame does. It is not faded (its value keeps its contrast:
// read-only-contrast.e2e.ts) and does not take the no-state cue.
//
// The screen replaces the e2e-panel draft in transit: no fixture file.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

test.describe.configure({ timeout: 30_000 });
test.use({ viewport: { width: 1000, height: 900 } });

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;

type Props = Record<string, unknown>;

/** A caQtDM fill and text colour, stated as the converter states them. */
const STATED = { foregroundColor: '#000000', backgroundColor: '#fff8dc' };

const CASES: { id: string; type: string; props: Props; height?: number }[] = [
  { id: 'entry', type: 'pv-text-input', props: STATED },
  { id: 'entry-plain', type: 'pv-text-input', props: {} },
  { id: 'spin', type: 'pv-spinbox', props: { ...STATED, backgroundColor: '#aaaa00' } },
  {
    id: 'choice',
    type: 'pv-radio-group',
    props: { variant: 'buttons', items: ['Item 1', 'Item 2'], backgroundColor: '#a0ffff' },
  },
  { id: 'radio', type: 'pv-radio-group', props: { customItems: ['a', 'b'] }, height: 50 },
  { id: 'slider', type: 'pv-slider', props: { min: 0, max: 100 } },
  { id: 'combo', type: 'pv-enum-combobox', props: { customItems: ['a', 'b'], ...STATED } },
  { id: 'check', type: 'pv-checkbox', props: { label: 'on' } },
  { id: 'toggle', type: 'pv-toggle', props: {} },
  { id: 'scroll', type: 'pv-scrollbar', props: { min: 0, max: 100 } },
];

function panel() {
  let y = 10;
  const children = CASES.flatMap(({ id, type, props, height = 30 }) => {
    const at = y;
    y += height + 20;
    const node = (twin: string, extra: Props, x: number) => ({
      id: `${twin}-${id}`,
      type,
      props: { pv: `loc://${id}?type=double&init=1`, ...props, ...extra },
      geometry: { x, y: at, width: 140, height },
    });
    return [node('live', {}, 10), node('ro', { enabled: false }, 200)];
  });
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'Read-only look',
      source: { type: 'caqtdm-converter' },
      size: { width: 400, height: y },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      // The window colour a caQtDM screen states (Qt's default window grey).
      props: { width: 400, height: y, backgroundColor: '#e0dfde' },
      geometry: { x: 0, y: 0, width: 400, height: y },
      children,
    },
  };
}

/** How far in from the box's edge a frame cue is looked for, px. */
const BAND = 4;

/**
 * Of each side of two equally sized PNG shots, the share of its length along
 * which they differ clearly (by more than 48 in a channel) within
 * {@link BAND} px of that edge: `[top, right, bottom, left]`.
 */
async function edgeChange(page: Page, a: Buffer, b: Buffer): Promise<number[]> {
  return page.evaluate(
    async ([one, two, band]) => {
      const pixels = async (b64: string) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        return {
          w: img.width,
          h: img.height,
          d: ctx.getImageData(0, 0, img.width, img.height).data,
        };
      };
      const [p, q] = [await pixels(one as string), await pixels(two as string)];
      const { w, h } = p;
      const differs = (x: number, y: number) => {
        const i = (y * w + x) * 4;
        return (
          Math.max(
            Math.abs(p.d[i]! - q.d[i]!),
            Math.abs(p.d[i + 1]! - q.d[i + 1]!),
            Math.abs(p.d[i + 2]! - q.d[i + 2]!)
          ) > 48
        );
      };
      const n = band as number;
      const along = (len: number, at: (t: number, k: number) => boolean) => {
        let hit = 0;
        for (let t = 0; t < len; t += 1) {
          for (let k = 0; k < n; k += 1) {
            if (at(t, k)) {
              hit += 1;
              break;
            }
          }
        }
        return hit / len;
      };
      return [
        along(w, (x, k) => differs(x, k)),
        along(h, (y, k) => differs(w - 1 - k, y)),
        along(w, (x, k) => differs(x, h - 1 - k)),
        along(h, (y, k) => differs(k, y)),
      ];
    },
    [a.toString('base64'), b.toString('base64'), BAND] as const
  );
}

async function open(page: Page): Promise<void> {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(PANEL);
  await expect(page.locator('[data-node-id="ro-entry"] input')).toHaveValue(/1/);
  // At rest: the pointer is on none of them.
  await page.mouse.move(990, 890);
}

for (const { id } of CASES) {
  test(`a read-only ${id} does not look like its live twin at rest`, async ({ page }) => {
    await open(page);
    const live = page.locator(`[data-node-id="live-${id}"]`);
    const ro = page.locator(`[data-node-id="ro-${id}"]`);
    // Not by fading, and not by the no-state cue.
    await expect(ro).toHaveCSS('opacity', '1');
    await expect(ro).not.toHaveAttribute('data-pv-nostate', 'true');
    expect(await ro.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('dashed');
    // A cue along the whole box, on every side, as a frame is.
    const sides = await edgeChange(page, await live.screenshot(), await ro.screenshot());
    for (const side of sides)
      expect(side, `[top, right, bottom, left]: ${sides}`).toBeGreaterThan(0.3);
    // The cue is a 2 px dotted frame, on every side; the live twin has none.
    await expect(live.locator('[data-canopy-read-only]')).toHaveCount(0);
    const frame = await ro.locator('[data-canopy-read-only]').evaluate((el) => {
      const s = getComputedStyle(el);
      return ['top', 'right', 'bottom', 'left'].map(
        (side) =>
          `${s.getPropertyValue(`border-${side}-width`)} ${s.getPropertyValue(`border-${side}-style`)}`
      );
    });
    expect(frame).toEqual(['2px dotted', '2px dotted', '2px dotted', '2px dotted']);
    // It lies on the box's edge, so its inner edge is 2 px inside the box,
    // and no nearer the value than that. (The screen is scaled to the
    // window: client rects are brought back to the screen's own pixels.)
    const inner = await ro.locator('[data-canopy-read-only]').evaluate((el) => {
      const node = el.closest('[data-node-id]') as HTMLElement;
      const box = node.getBoundingClientRect();
      const k = box.width / node.offsetWidth;
      const f = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      const w = (side: string) => parseFloat(s.getPropertyValue(`border-${side}-width`));
      return [
        (f.top - box.top) / k + w('top'),
        (box.right - f.right) / k + w('right'),
        (box.bottom - f.bottom) / k + w('bottom'),
        (f.left - box.left) / k + w('left'),
      ].map((px) => Math.round(px * 100) / 100);
    });
    expect(inner, '[top, right, bottom, left] inset of the inner edge').toEqual([2, 2, 2, 2]);
  });
}

test('a read-only drop-down keeps the fill its node states, as a read-only entry does', async ({
  page,
}) => {
  await open(page);
  const fill = (twin: string) =>
    page
      .locator(`[data-node-id="${twin}-combo"] .cds--dropdown`)
      .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await fill('ro')).toBe('rgb(255, 248, 220)');
  expect(await fill('ro')).toBe(await fill('live'));
});
