// A converted QScrollArea is a framed viewport onto its content widget: the
// content is cut at the viewport and scrolls under it, with the scrollbars
// its policies ask for, and never spills over the widgets around it. The
// screen is served in place of the E2E panel, so the manifest and the other
// specs see no new file.

import { expect, test, type Page } from '@playwright/test';

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;
const W = 400;
const H = 300;

test.describe.configure({ timeout: 20_000 });
test.use({ viewport: { width: 1000, height: 700 } });

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

function button(id: string, label: string, geometry: ReturnType<typeof at>) {
  return {
    id,
    type: 'regular-button',
    props: { label, actions: [{ type: 'write_pv', pvName: `loc://${id}`, value: 1 }] },
    geometry,
  };
}

function panel(policies: Record<string, string>) {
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
          // includetest's scrollArea_2: more content than viewport.
          id: 'scroll',
          type: 'scroll-area',
          props: policies,
          geometry: at(20, 20, 200, 100),
          children: [
            {
              id: 'content',
              type: 'qwidget-container',
              props: {},
              geometry: at(20, 20, 180, 300),
              children: [
                button('top', 'top', at(30, 30, 100, 30)),
                button('deep', 'deep', at(30, 250, 100, 30)),
              ],
            },
          ],
        },
        // Under the scroll area, where its content would spill.
        button('below', 'below', at(20, 140, 100, 30)),
      ],
    },
  };
}

const node = (page: Page, id: string) => page.locator(`[data-node-id="${id}"]`);

async function open(page: Page, policies: Record<string, string>) {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel(policies) })
  );
  await page.goto(PANEL);
  await expect(node(page, 'top')).toBeVisible();
}

async function nodeAt(page: Page, x: number, y: number): Promise<string | null> {
  return page.evaluate(
    ([px, py]) =>
      document.elementFromPoint(px, py)?.closest('[data-node-id]')?.getAttribute('data-node-id') ??
      null,
    [x, y]
  );
}

/**
 * The scroll area's viewport: its scroll extent and the overflow it draws.
 * Headless Chromium hides scrollbars, so the bars are read from the style.
 */
function viewport(page: Page) {
  return node(page, 'scroll').evaluate((el) => {
    const vp = el.querySelector('[data-scroll-viewport]') as HTMLElement | null;
    if (vp === null) return null;
    const style = getComputedStyle(vp);
    return {
      scrollHeight: vp.scrollHeight,
      clientHeight: vp.clientHeight,
      across: style.overflowX,
      down: style.overflowY,
    };
  });
}

test('a scroll area cuts its content, scrolls it and spills over nothing @embed', async ({
  page,
}) => {
  await open(page, { verticalPolicy: 'always-on' });
  const area = (await node(page, 'scroll').boundingBox())!;

  // Its frame: a sunken styled panel, as QScrollArea draws by default.
  await expect(node(page, 'scroll').locator('[data-frame-shape="styled-panel"]')).toHaveCount(1);

  // The content under the viewport does not reach the button below it.
  const below = (await node(page, 'below').boundingBox())!;
  expect(await nodeAt(page, below.x + 20, below.y + 15)).toBe('below');
  const deep = (await node(page, 'deep').boundingBox())!;
  expect(deep.y).toBeGreaterThan(area.y + area.height);
  expect(await nodeAt(page, deep.x + 20, deep.y + 15)).not.toBe('deep');

  // A vertical scrollbar, always on; none across.
  const vp = (await viewport(page))!;
  expect(vp.scrollHeight).toBeGreaterThan(vp.clientHeight);
  expect({ across: vp.across, down: vp.down }).toEqual({ across: 'auto', down: 'scroll' });

  // The wheel scrolls the content into the viewport.
  await page.mouse.move(area.x + 100, area.y + 50);
  await page.mouse.wheel(0, 400);
  await expect
    .poll(async () => (await node(page, 'deep').boundingBox())!.y)
    .toBeLessThan(area.y + area.height - 30);
  const shown = (await node(page, 'deep').boundingBox())!;
  expect(await nodeAt(page, shown.x + 20, shown.y + 15)).toBe('deep');
});

test('a scroll area shows the bars its policies ask for @embed', async ({ page }) => {
  await open(page, { horizontalPolicy: 'always-on', verticalPolicy: 'always-off' });
  const vp = (await viewport(page))!;
  // A bar across, none down, and the content still cut at the viewport.
  expect({ across: vp.across, down: vp.down }).toEqual({ across: 'scroll', down: 'hidden' });
  const area = (await node(page, 'scroll').boundingBox())!;
  const deep = (await node(page, 'deep').boundingBox())!;
  expect(await nodeAt(page, deep.x + 20, Math.max(deep.y + 15, area.y + area.height + 5))).not.toBe(
    'deep'
  );
});
