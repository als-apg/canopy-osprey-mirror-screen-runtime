// The frame that marks a read-only control (`enabled: false`) is drawn in a
// colour that reaches 3:1 against what is behind it, measured on the shot:
// the value's colour where that does, else the scheme's text colour, else
// black or white. caNumeric_0 of the caQtDM tests screen draws its value in
// orange on light cyan, 2.23:1, where a frame in the value's colour was hard
// to see.
//
// Where no one colour reaches 3:1 against all that is behind the frame (a
// spin box's field and Carbon's stepper beside it, light in the light theme
// and dark in the dark one), the frame reaches it against the fill under most
// of it, the node's own: it is measured there, in both themes.
//
// The screen states its fill, as a converted caQtDM screen does (Qt's window
// grey). The screen replaces the e2e-panel draft in transit: no fixture file.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

test.describe.configure({ timeout: 30_000 });
test.use({ viewport: { width: 1000, height: 700 } });

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;

type Props = Record<string, unknown>;

const CASES: { id: string; type: string; props: Props; value: string }[] = [
  // A caQtDM entry in the usual colours: black on light grey, 12.6:1.
  {
    id: 'entry-grey',
    type: 'pv-text-input',
    props: { foregroundColor: '#000000', backgroundColor: '#c8c8c8' },
    value: 'rgb(0, 0, 0)',
  },
  // caNumeric_0: orange on light cyan, 2.23:1.
  {
    id: 'spin-canumeric',
    type: 'pv-spinbox',
    props: { foregroundColor: '#fd8008', backgroundColor: '#aaffff' },
    value: 'rgb(253, 128, 8)',
  },
  // Dark grey on navy, 1.3:1.
  {
    id: 'spin-navy',
    type: 'pv-spinbox',
    props: { foregroundColor: '#303030', backgroundColor: '#000080' },
    value: 'rgb(48, 48, 48)',
  },
];

function panel() {
  const children = CASES.map(({ id, type, props }, i) => ({
    id: `ro-${id}`,
    type,
    props: { pv: `loc://${id}?type=double&init=48.7`, ...props, enabled: false },
    geometry: { x: 20, y: 20 + i * 50, width: 120, height: 30 },
  }));
  const height = 20 + CASES.length * 50;
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'Read-only frame contrast',
      source: { type: 'caqtdm-converter' },
      size: { width: 200, height },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: 200, height, backgroundColor: '#e0dfde' },
      geometry: { x: 0, y: 0, width: 200, height },
      children,
    },
  };
}

const MODES = ['light', 'dark'] as const;

async function open(page: Page, mode: (typeof MODES)[number]): Promise<void> {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(`${PANEL}?theme=${mode}`);
  await expect(page.locator('[data-testid="screen-root"]')).toHaveAttribute('data-theme', mode);
  for (const { id } of CASES)
    await expect(page.locator(`[data-node-id="ro-${id}"] input`)).toHaveValue(/48\.7/);
  await page.mouse.move(990, 690);
}

/**
 * The contrast, measured on the shot, of a read-only control's frame against
 * the node's fill behind it: in the inner pixel of the frame's band, its dots and
 * the gaps between them (where the fill shows), taken as the luminance of
 * the 90th and the 10th percentile, along the middle three fifths of the left
 * side and from a fifth to three fifths of the top and the bottom (clear of a
 * stepper on the right); the least of the three (WCAG 2 contrast ratio).
 */
async function frameContrast(page: Page, id: string): Promise<number> {
  const node = page.locator(`[data-node-id="${id}"]`);
  // The screen is scaled to the window: its pixels in shot pixels.
  const k = await node.evaluate(
    (el) => el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth
  );
  const shot = await node.screenshot();
  return page.evaluate(
    async ([b64, scale]) => {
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
      const lum = (x: number, y: number) => {
        const i = (y * w + x) * 4;
        const [r, g, b] = [d[i]!, d[i + 1]!, d[i + 2]!].map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      // The inner pixel of the 2 px band, the one between the frame and the
      // value (the outer one lies on the widget's own edge, if it has one).
      const depth = Math.floor(1.5 * (scale as number));
      const ratio = (pts: [number, number][]) => {
        const ls = pts.map(([x, y]) => lum(x, y)).sort((a, b) => a - b);
        const lo = ls[Math.floor(ls.length * 0.1)]!;
        const hi = ls[Math.floor(ls.length * 0.9)]!;
        return (hi + 0.05) / (lo + 0.05);
      };
      const side = (len: number, from: number, to: number, at: (t: number) => [number, number]) => {
        const pts: [number, number][] = [];
        for (let t = Math.floor(len * from); t < Math.ceil(len * to); t += 1) pts.push(at(t));
        return ratio(pts);
      };
      return Math.min(
        side(w, 0.2, 0.6, (x) => [x, depth]),
        side(w, 0.2, 0.6, (x) => [x, h - 1 - depth]),
        side(h, 0.2, 0.8, (y) => [depth, y])
      );
    },
    [shot.toString('base64'), k] as const
  );
}

/** The colour a read-only control's frame is drawn in. */
async function frameColor(page: Page, id: string): Promise<string> {
  return page
    .locator(`[data-node-id="${id}"] [data-canopy-read-only]`)
    .evaluate((el) => getComputedStyle(el).borderTopColor);
}

for (const mode of MODES) {
  test(`a read-only frame reaches 3:1 against what is behind it (${mode})`, async ({ page }) => {
    await open(page, mode);
    // The frame settles once the field's fill has faded in.
    for (const { id } of CASES)
      await expect
        .poll(() => frameContrast(page, `ro-${id}`), { message: `${id}: frame contrast` })
        .toBeGreaterThanOrEqual(3);
    // In the value's colour where that reaches 3:1.
    await expect.poll(() => frameColor(page, 'ro-entry-grey')).toBe(CASES[0]!.value);
    // Not where it does not.
    await expect.poll(() => frameColor(page, 'ro-spin-canumeric')).not.toBe(CASES[1]!.value);
    await expect.poll(() => frameColor(page, 'ro-spin-navy')).not.toBe(CASES[2]!.value);
  });
}
