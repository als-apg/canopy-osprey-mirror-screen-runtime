// A strip chart's time labels never run into one another: however long its
// time range and however narrow its plot, the labels along the time axis stand
// apart. The screen is served in place of the E2E panel, so the manifest and
// the other specs see no new file.

import { expect, test, type Page } from '@playwright/test';

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;
const W = 1000;
const H = 600;

test.describe.configure({ timeout: 30_000 });
test.use({ viewport: { width: 1400, height: 900 } });

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

function strip(id: string, timeRange: number, geometry: ReturnType<typeof at>) {
  return {
    id,
    type: 'strip-chart',
    props: {
      timeRange,
      traces: [{ pv: `loc://${id}(1)`, name: id, axis: 0, traceType: 'line', color: '#ff0000' }],
      yAxes: [{ title: '[counts]', autoscale: true, visible: true }],
      showGrid: true,
    },
    geometry,
  };
}

function panel() {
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
        // tests' caStripPlot_0: 60 s across 971 px.
        strip('wide', 60, at(10, 10, 971, 315)),
        // A narrow one over ten minutes.
        strip('narrow', 600, at(10, 340, 260, 200)),
      ],
    },
  };
}

const node = (page: Page, id: string) => page.locator(`[data-node-id="${id}"]`);

/** The boxes of the time-axis labels: the text drawn in the chart's foot. */
function timeLabels(page: Page, id: string) {
  return node(page, id).evaluate((el) => {
    const box = el.getBoundingClientRect();
    return Array.from(el.querySelectorAll('svg text'))
      .map((t) => ({ text: t.textContent ?? '', r: t.getBoundingClientRect() }))
      .filter(({ text, r }) => /\d:\d\d/.test(text) && r.top > box.bottom - 40)
      .map(({ text, r }) => ({ text, left: r.left, right: r.right }))
      .sort((a, b) => a.left - b.left);
  });
}

test('a strip chart time labels stand apart @embed', async ({ page }) => {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(PANEL);
  for (const id of ['wide', 'narrow']) {
    await expect.poll(async () => (await timeLabels(page, id)).length).toBeGreaterThan(1);
    const labels = await timeLabels(page, id);
    for (let i = 1; i < labels.length; i++) {
      expect(
        labels[i].left,
        `${id}: "${labels[i - 1].text}" runs into "${labels[i].text}"`
      ).toBeGreaterThan(labels[i - 1].right + 2);
    }
  }
});
