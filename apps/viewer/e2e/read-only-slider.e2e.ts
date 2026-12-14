// A slider the screen disables (`enabled: false`) shows its value and offers
// no thumb, by one rule in either orientation: Carbon's read-only slider,
// along, draws its track and the filled part up to the value and no thumb;
// an upright one does the same. Its live twin keeps a thumb in both, which
// shows the measure sees one where there is one.
//
// The screen replaces the e2e-panel draft in transit: no fixture file.

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

test.describe.configure({ timeout: 30_000 });
test.use({ viewport: { width: 1000, height: 900 } });

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

/**
 * Each slider at a quarter of its range, so a thumb would sit a quarter along
 * the track, clear of the tick Carbon draws at its middle.
 */
const SLIDERS = [
  // Plugin Tests' caslider_2: 211×53.
  { id: 'along', props: {}, geometry: (x: number) => at(x, 10, 211, 53) },
  // tests' caslider_4: vertical, 56×241.
  {
    id: 'upright',
    props: { orientation: 'vertical' },
    geometry: (x: number) => at(x, 90, 56, 241),
  },
];

function panel() {
  const children = SLIDERS.flatMap(({ id, props, geometry }) =>
    (
      [
        ['live', {}, 10],
        ['ro', { enabled: false }, 300],
      ] as const
    ).map(([twin, extra, x]) => ({
      id: `${twin}-${id}`,
      type: 'pv-slider',
      props: { pv: `loc://${id}?type=double&init=25`, min: 0, max: 100, ...props, ...extra },
      geometry: geometry(x),
    }))
  );
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'Read-only slider',
      source: { type: 'caqtdm-converter' },
      size: { width: 600, height: 350 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: 600, height: 350, backgroundColor: '#e0dfde' },
      geometry: at(0, 0, 600, 350),
      children,
    },
  };
}

async function open(page: Page): Promise<void> {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(PANEL);
  await expect(page.locator('[data-node-id="live-along"]').getByRole('slider')).toHaveAttribute(
    'aria-valuenow',
    '25'
  );
  // At rest: the pointer is on none of them.
  await page.mouse.move(990, 890);
}

/**
 * How thick the slider is drawn across its track around its value, in shot
 * pixels: from 15% to 45% of the box along the track from its low end (left,
 * or the bottom upright), 6 px clear of the box edge across it, where the
 * read-only frame lies, the most pixels
 * in one line across the track that differ from the fill (by more than 16 in a channel) at the
 * box's corner inside the frame.
 */
async function thicknessAtMiddle(page: Page, node: Locator, upright: boolean): Promise<number> {
  const shot = await node.screenshot();
  return page.evaluate(
    async ([b64, up]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const { width: w, height: h } = img;
      const d = ctx.getImageData(0, 0, w, h).data;
      const px = (x: number, y: number) => {
        const i = (y * w + x) * 4;
        return [d[i]!, d[i + 1]!, d[i + 2]!];
      };
      const fill = px(5, 5);
      const ink = (x: number, y: number) =>
        Math.max(...px(x, y).map((c, k) => Math.abs(c - fill[k]!))) > 16;
      const along = up ? h : w;
      const across = up ? w : h;
      let most = 0;
      for (let f = Math.floor(along * 0.15); f < Math.ceil(along * 0.45); f += 1) {
        const t = up ? along - 1 - f : f;
        let n = 0;
        for (let s = 6; s < across - 6; s += 1) if (up ? ink(s, t) : ink(t, s)) n += 1;
        most = Math.max(most, n);
      }
      return most;
    },
    [shot.toString('base64'), upright] as const
  );
}

for (const { id } of SLIDERS) {
  test(`a read-only slider ${id} shows its value with no thumb; its live twin has one`, async ({
    page,
  }) => {
    await open(page);
    const upright = id === 'upright';
    const live = await thicknessAtMiddle(
      page,
      page.locator(`[data-node-id="live-${id}"]`),
      upright
    );
    const ro = await thicknessAtMiddle(page, page.locator(`[data-node-id="ro-${id}"]`), upright);
    // A thumb is about 14 px across; a track and its filled part are 2 px
    // (4 px where antialiasing or a scale spreads them).
    expect(live, 'live twin: a thumb across the track').toBeGreaterThanOrEqual(10);
    expect(ro, 'read-only: the track alone').toBeLessThanOrEqual(4);
    expect(ro, 'read-only: the track is drawn').toBeGreaterThan(0);
    // The value is still stated, for assistive technology too.
    await expect(page.locator(`[data-node-id="ro-${id}"]`).getByRole('slider')).toHaveAttribute(
      'aria-valuenow',
      '25'
    );
  });
}
