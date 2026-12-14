// A widget the screen disables (`enabled: false`) looks read-only and keeps
// its value readable, as Carbon separates read-only from disabled:
// - a field that shows a value (text entry, spin box) is read-only: its value
//   keeps the contrast of the same field live, measured on the drawn colours
//   (the text and the field, each composed through every ancestor's opacity);
//   the field drops Carbon's fill where the node states none, takes the
//   default cursor, and takes no focus, so it shows no text cursor and no
//   focus ring;
// - a button, which Carbon gives no read-only form, keeps the disabled fade.
//
// The screen replaces the e2e-panel draft in transit: no fixture file.

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

test.describe.configure({ timeout: 30_000 });
test.use({ viewport: { width: 1000, height: 700 } });

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;

/** caNumeric_0 of the caQtDM tests screen: orange on light cyan, 2.23:1 as authored. */
const CANUMERIC_0 = { foregroundColor: '#fd8008', backgroundColor: '#aaffff' };
/** A caQtDM entry in the usual colours: black on light grey. */
const GREY = { foregroundColor: '#000000', backgroundColor: '#c8c8c8' };

type Props = Record<string, unknown>;

function node(id: string, type: string, props: Props, x: number, y: number) {
  return {
    id,
    type,
    props: { pv: `loc://${id}?type=double&init=48.7`, ...props },
    geometry: { x, y, width: 120, height: 30 },
  };
}

/** Each case twice: live at x 10, disabled at x 200. */
const CASES: { id: string; type: string; props: Props }[] = [
  { id: 'entry', type: 'pv-text-input', props: {} },
  { id: 'entry-grey', type: 'pv-text-input', props: GREY },
  { id: 'spin', type: 'pv-spinbox', props: {} },
  { id: 'spin-canumeric', type: 'pv-spinbox', props: CANUMERIC_0 },
];

function panel() {
  const children = CASES.flatMap(({ id, type, props }, i) => [
    node(`live-${id}`, type, props, 10, 10 + i * 40),
    node(`ro-${id}`, type, { ...props, enabled: false }, 200, 10 + i * 40),
  ]);
  children.push(
    {
      id: 'ro-button',
      type: 'pv-button',
      props: { pv: 'loc://button?type=int&init=0', label: 'Reset', enabled: false },
      geometry: { x: 10, y: 200, width: 120, height: 30 },
    },
    {
      id: 'away',
      type: 'pv-text-input',
      props: { pv: 'loc://away?type=double&init=1' },
      geometry: { x: 200, y: 200, width: 120, height: 30 },
    }
  );
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'Read-only contrast',
      source: { type: 'caqtdm-converter' },
      size: { width: 400, height: 240 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: 400, height: 240 },
      geometry: { x: 0, y: 0, width: 400, height: 240 },
      children,
    },
  };
}

async function open(page: Page): Promise<void> {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(PANEL);
  for (const { id } of CASES) {
    await expect(field(page, `live-${id}`)).toHaveValue(/48\.7/);
    await expect(field(page, `ro-${id}`)).toHaveValue(/48\.7/);
  }
  // Carbon fades a field's fill in once its value has come: the colours are
  // read when it has.
  await page.waitForFunction(() => document.getAnimations().length === 0);
}

const field = (page: Page, id: string): Locator => page.locator(`[data-node-id="${id}"] input`);

/**
 * The contrast of the field's text on the field as drawn: the text and the
 * field behind it, each composed with every ancestor's background and opacity
 * from the page down (WCAG 2 relative luminance).
 */
async function drawnContrast(input: Locator): Promise<number> {
  return input.evaluate((el) => {
    type RGBA = [number, number, number, number];
    const parse = (c: string): RGBA => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return [0, 0, 0, 0];
      const [r, g, b, a] = m[1]!
        .split(/[ ,/]+/)
        .filter(Boolean)
        .map(Number);
      return [r!, g!, b!, a ?? 1];
    };
    const over = (top: RGBA, under: number[]): number[] =>
      [0, 1, 2].map((i) => top[i]! * top[3] + under[i]! * (1 - top[3]));
    const mix = (a: number[], b: number[], t: number): number[] =>
      [0, 1, 2].map((i) => a[i]! * t + b[i]! * (1 - t));
    const chain: Element[] = [];
    for (let e: Element | null = el; e; e = e.parentElement) chain.unshift(e);
    const compose = (i: number, backdrop: number[], text: boolean): number[] => {
      const s = getComputedStyle(chain[i]!);
      let c = over(parse(s.backgroundColor), backdrop);
      if (i < chain.length - 1) c = compose(i + 1, c, text);
      else if (text) c = over(parse(s.color), c);
      return mix(c, backdrop, Number(s.opacity));
    };
    const white = [255, 255, 255];
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const a = lum(compose(0, white, true));
    const b = lum(compose(0, white, false));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
}

/** The product of the opacities of the element and its ancestors. */
async function drawnOpacity(locator: Locator): Promise<number> {
  return locator.evaluate((el) => {
    let o = 1;
    for (let e: Element | null = el; e; e = e.parentElement)
      o *= Number(getComputedStyle(e).opacity);
    return o;
  });
}

test('a disabled field keeps the contrast of the same field live', async ({ page }) => {
  await open(page);
  for (const { id } of CASES) {
    const live = await drawnContrast(field(page, `live-${id}`));
    const ro = await drawnContrast(field(page, `ro-${id}`));
    expect
      .soft(ro, `${id}: read-only ${ro.toFixed(2)}:1, live ${live.toFixed(2)}:1`)
      .toBeCloseTo(live, 1);
    expect.soft(await drawnOpacity(field(page, `ro-${id}`)), `${id} opacity`).toBe(1);
  }
  // caNumeric_0 as caQtDM draws it, 2.23:1, where the fade made it 1.38:1.
  expect(await drawnContrast(field(page, 'ro-spin-canumeric'))).toBeCloseTo(2.23, 1);
  // Carbon's text on its own field and page: AA for body text.
  expect(await drawnContrast(field(page, 'ro-entry'))).toBeGreaterThanOrEqual(4.5);
  expect(await drawnContrast(field(page, 'ro-spin'))).toBeGreaterThanOrEqual(4.5);
});

test('a disabled field looks read-only: no fill of its own, default cursor, no focus', async ({
  page,
}) => {
  await open(page);
  for (const id of ['ro-entry', 'ro-spin']) {
    const style = await field(page, id).evaluate((el) => {
      const s = getComputedStyle(el);
      return { background: s.backgroundColor, cursor: s.cursor };
    });
    expect.soft(style.background, `${id} background`).toBe('rgba(0, 0, 0, 0)');
    expect.soft(style.cursor, `${id} cursor`).toBe('default');
  }
  // A stated fill stays: it is the screen's colour.
  const grey = await field(page, 'ro-entry-grey').evaluate(
    (el) => getComputedStyle(el).backgroundColor
  );
  expect(grey).toBe('rgb(200, 200, 200)');

  for (const { id } of CASES) {
    const input = field(page, `ro-${id}`);
    await input.click({ force: true });
    await expect.soft(input, `${id} takes no focus on a click`).not.toBeFocused();
    expect.soft(await input.getAttribute('tabindex'), `${id} out of the tab order`).toBe('-1');
    // Still read as disabled, with its reason.
    await expect.soft(input).toHaveAttribute('aria-disabled', 'true');
  }
});

test('a disabled button keeps the disabled fade: Carbon gives a button no read-only form', async ({
  page,
}) => {
  await open(page);
  expect(await drawnOpacity(page.locator('[data-node-id="ro-button"] button'))).toBeCloseTo(0.4, 2);
});
