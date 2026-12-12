// An xy plot's x axis title and its legend are drawn inside its box, and the
// legend stands below the x axis and its tick labels, never across them. The
// screen is served in place of the E2E panel, so the manifest and the other
// specs see no new file.

import { expect, test, type Page } from '@playwright/test';

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;
const W = 700;
const H = 400;

test.describe.configure({ timeout: 30_000 });
test.use({ viewport: { width: 1000, height: 700 } });

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

/** tests' caCartesianPlot_0: two curves, a log y axis, the x title "[kv]". */
function panel(curves: number) {
  const curve = (i: number) => ({
    name: `ACM:TEST:DOUBLE_WAVEX / curve ${i}`,
    x_channel: `loc://x${i}`,
    y_channel: `loc://y${i}`,
    traceType: 'line',
    symbol: 'none',
    yAxisName: 'y0',
  });
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'E2E Panel',
      source: { type: 'caqtdm-converter' },
      size: { width: W, height: H },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: W, height: H },
      geometry: at(0, 0, W, H),
      children: [
        {
          id: 'plot',
          type: 'xy-plot',
          props: {
            title: 'Test Curve',
            curves: Array.from({ length: curves }, (_v, i) => curve(i + 1)),
            xAxis: { name: 'x', label: '[kv]', minRange: 0, maxRange: 10, autoRange: false },
            yAxes: [{ name: 'y0', label: 'uA', minRange: 0.01, maxRange: 10, logMode: true }],
            showLegend: true,
          },
          geometry: at(10, 10, 511, 315),
        },
      ],
    },
  };
}

const node = (page: Page, id: string) => page.locator(`[data-node-id="${id}"]`);

/** Every text the plot draws, with its box; and the plot's box. */
function texts(page: Page) {
  return node(page, 'plot').evaluate((el) => {
    const b = el.getBoundingClientRect();
    return {
      box: { left: b.left, top: b.top, right: b.right, bottom: b.bottom },
      texts: Array.from(el.querySelectorAll('svg text')).map((t) => {
        const r = t.getBoundingClientRect();
        return {
          text: t.textContent ?? '',
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
        };
      }),
    };
  });
}

for (const curves of [2, 1]) {
  test(`an xy plot with ${curves} curve(s) draws its x title and legend in its box, below the x axis @embed`, async ({
    page,
  }) => {
    await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
      route.fulfill({ json: panel(curves) })
    );
    await page.goto(PANEL);
    await expect
      .poll(async () => (await texts(page)).texts.some((t) => t.text.includes('curve 1')))
      .toBe(true);
    const { box, texts: all } = await texts(page);
    const inBox = (t: (typeof all)[number]) =>
      t.left >= box.left - 0.5 &&
      t.right <= box.right + 0.5 &&
      t.top >= box.top - 0.5 &&
      t.bottom <= box.bottom + 0.5;

    // The x title is drawn whole inside the box.
    const title = all.find((t) => t.text === '[kv]');
    expect(title, 'x title').toBeDefined();
    expect(inBox(title!), 'x title inside the box').toBe(true);

    // The x tick labels: the numbers along the foot of the plot.
    const ticks = all.filter((t) => /^\d+$/.test(t.text) && t.top > (box.top + box.bottom) / 2);
    expect(ticks.length).toBeGreaterThan(2);
    const ticksBottom = Math.max(...ticks.map((t) => t.bottom));

    // Each legend entry is whole in the box and below the tick labels and the x title.
    const entries = all.filter((t) => t.text.includes('curve'));
    expect(entries).toHaveLength(curves === 2 ? 2 : 1);
    for (const e of entries) {
      expect(inBox(e), `${e.text} inside the box`).toBe(true);
      expect(e.top, `${e.text} below the tick labels`).toBeGreaterThanOrEqual(ticksBottom);
      expect(e.top, `${e.text} below the x title`).toBeGreaterThanOrEqual(title!.bottom - 0.5);
    }
  });
}
