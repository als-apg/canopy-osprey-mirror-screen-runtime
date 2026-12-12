// A level gauge's scale labels stay inside its box, the first and the last
// included; a caQtDM circular gauge draws its value inside the dial, clear of
// a box foot that a parent cuts. The screen is served in place of the E2E
// panel, so the manifest and the other specs see no new file.

import { expect, test, type Page } from '@playwright/test';

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;
const W = 700;
const H = 400;

test.describe.configure({ timeout: 20_000 });
test.use({ viewport: { width: 1000, height: 700 } });

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

const tank = (id: string, extra: Record<string, unknown>, geometry: ReturnType<typeof at>) => ({
  id,
  type: 'pv-tank',
  props: {
    pv: `loc://${id}(53)`,
    limitsFromPV: false,
    minValue: 20,
    maxValue: 80,
    ...extra,
  },
  geometry,
});

function panel(source: string) {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: { title: 'E2E Panel', source: { type: source }, size: { width: W, height: H } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: W, height: H },
      geometry: at(0, 0, W, H),
      children: [
        // MAIN Alarms' caThermo (136x36, 8 px) and caLinearGauge (141x86, 12 px).
        tank(
          'thermo',
          { orientation: 'horizontal', fontSize: 8, backgroundColor: '#e0e0e0' },
          at(20, 20, 136, 36)
        ),
        tank(
          'linear',
          { orientation: 'horizontal', fontSize: 12, scaleVisible: true },
          at(20, 80, 141, 86)
        ),
        tank('upright', { fontSize: 12, scaleVisible: true }, at(200, 20, 60, 150)),
        {
          // MAIN Limits' caCircularGauge: 151x131 in a frame that cuts its foot by 5 px.
          id: 'frame',
          type: 'frame',
          props: {},
          geometry: at(300, 20, 200, 146),
          children: [
            {
              id: 'meter',
              type: 'pv-meter',
              props: { pv: 'loc://meter(47.82)' },
              geometry: at(320, 40, 151, 131),
            },
          ],
        },
      ],
    },
  };
}

async function open(page: Page, source: string) {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel(source) })
  );
  await page.goto(PANEL);
}

/** The scale labels of a tank and the box they must stay in. */
function scale(page: Page, id: string) {
  return page.locator(`[data-node-id="${id}"]`).evaluate((el) => {
    const b = el.getBoundingClientRect();
    return {
      box: { left: b.left, top: b.top, right: b.right, bottom: b.bottom },
      labels: Array.from(el.querySelectorAll('.carbon-pv-tank__scale span')).map((s) => {
        const r = s.getBoundingClientRect();
        return { text: s.textContent, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      }),
    };
  });
}

test('a tank keeps every scale label inside its box @embed', async ({ page }) => {
  await open(page, 'caqtdm-converter');
  for (const id of ['thermo', 'linear', 'upright']) {
    await expect.poll(async () => (await scale(page, id)).labels.length).toBeGreaterThan(2);
    const { box, labels } = await scale(page, id);
    expect(labels.map((l) => l.text)).toContain('20');
    expect(labels.map((l) => l.text)).toContain('80');
    for (const l of labels) {
      expect(l.left, `${id} ${l.text} left`).toBeGreaterThanOrEqual(box.left - 0.5);
      expect(l.right, `${id} ${l.text} right`).toBeLessThanOrEqual(box.right + 0.5);
      expect(l.top, `${id} ${l.text} top`).toBeGreaterThanOrEqual(box.top - 0.5);
      expect(l.bottom, `${id} ${l.text} bottom`).toBeLessThanOrEqual(box.bottom + 0.5);
    }
  }
});

/** The meter's value text box, and the frame's foot that cuts it. */
function meterValue(page: Page) {
  return page.evaluate(() => {
    const frameEl = document.querySelector('[data-node-id="frame"]');
    const meter = document.querySelector('[data-node-id="meter"]');
    if (frameEl === null || meter === null) return null;
    const frame = frameEl.getBoundingClientRect();
    const text = Array.from(meter.querySelectorAll('span')).find((s) =>
      /\d\.\d\d/.test(s.textContent ?? '')
    );
    if (text === undefined) return null;
    const r = text.getBoundingClientRect();
    const pivot = meter.querySelector('circle')!.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, frameBottom: frame.bottom, pivot: pivot.bottom };
  });
}

test('a caQtDM circular gauge draws its value inside the dial, clear of a cut foot @embed', async ({
  page,
}) => {
  await open(page, 'caqtdm-converter');
  await expect.poll(async () => (await meterValue(page)) !== null).toBe(true);
  const v = (await meterValue(page))!;
  expect(v.bottom).toBeLessThanOrEqual(v.frameBottom);
  expect(v.top).toBeGreaterThanOrEqual(v.pivot);
});

test('a Phoebus meter keeps its value at the foot @embed', async ({ page }) => {
  await open(page, 'bob-converter');
  await expect.poll(async () => (await meterValue(page)) !== null).toBe(true);
  const v = (await meterValue(page))!;
  // At the box's foot, which the frame cuts.
  expect(v.bottom).toBeGreaterThan(v.frameBottom);
});
