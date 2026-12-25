// A widget the screen disables (`enabled: false`) looks read-only and keeps
// its value readable, as Carbon separates read-only from disabled:
// - a field that shows a value (text entry, spin box) is read-only: its value
//   keeps the contrast of the same field live, measured on the drawn colours
//   (the text and the field, each composed through every ancestor's opacity);
//   the field drops Carbon's fill where the node states none, takes the
//   default cursor, and takes no focus, so it shows no text cursor and no
//   focus ring;
// - a button, which Carbon gives no read-only form, keeps the disabled fade,
//   except where its source draws its own disabled look: caQtDM's message
//   button keeps its face (camessagebutton.cpp:89-91) and its text colour,
//   where Qt greys it at about 2.1:1, marked by the read-only frame (ND-105).
//
// The screen replaces the e2e-panel draft in transit: no fixture file.

import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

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

/** caQtDM's source, or one with no disabled look of its own. */
type Source = 'caqtdm-converter' | 'hand-authored';

function panel(source: Source = 'caqtdm-converter') {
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
    },
    // caMessageButton with its own style sheet frame (camessagebutton.cpp:
    // 82-87), as tests.ui's Reset (w-806) is converted.
    {
      id: 'ro-button-outset',
      type: 'pv-button',
      props: {
        pv: 'loc://button2?type=int&init=0',
        label: 'Reset',
        enabled: false,
        foregroundColor: '#000000',
        backgroundColor: '#e8e8e8',
        outlineColor: '#9b9b9b',
        outlineWidth: 3,
        outlineStyle: 'outset',
      },
      geometry: { x: 10, y: 165, width: 120, height: 30 },
    }
  );
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'Read-only contrast',
      source: { type: source },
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

async function open(page: Page, source?: Source): Promise<void> {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel(source) })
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
  await open(page, 'hand-authored');
  expect(await drawnOpacity(page.locator('[data-node-id="ro-button"] button'))).toBeCloseTo(0.4, 2);
});

test('a disabled caQtDM message button is not faded: it keeps its face and text inside the read-only frame', async ({
  page,
}) => {
  // camessagebutton.cpp:89-91: a disabled caMessageButton keeps its face; Qt
  // draws its text Qt::gray (160, 160, 164), about 2.1:1, so the text keeps
  // its colour and the read-only frame marks the button (ND-105).
  await open(page);
  const button = page.locator('[data-node-id="ro-button"] button');
  expect(await drawnOpacity(button)).toBe(1);
  await expect(page.locator('[data-node-id="ro-button"] > [data-canopy-read-only]')).toHaveCount(1);
  expect(await button.evaluate((el) => getComputedStyle(el).color)).not.toBe('rgb(160, 160, 164)');
});

/** The page's pixels in a rectangle, row by row, each [r, g, b]. */
async function pixels(
  page: Page,
  clip: { x: number; y: number; width: number; height: number }
): Promise<number[][][]> {
  const png = await page.screenshot({ clip });
  return page.evaluate(
    async ({ b64, w, h }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, w, h).data;
      return Array.from({ length: h }, (_, r) =>
        Array.from({ length: w }, (_, c) => [...d.slice((r * w + c) * 4, (r * w + c) * 4 + 3)])
      );
    },
    { b64: png.toString('base64'), w: clip.width, h: clip.height }
  );
}

test('a disabled caQtDM message button with its own frame shows the read-only frame on every side', async ({
  page,
}) => {
  // The button's own outset frame (3 px) lay on the box edge over the 2 px
  // band and hid it: the button looked live (tests w-806). The band is drawn
  // after the button's frame, over its outer 2 px (ND-105).
  await open(page);
  const box = (await page.locator('[data-node-id="ro-button-outset"]').boundingBox())!;
  // Whole pixels inside the box: on a screen drawn scaled, a rounded edge row
  // may lie partly outside it, the band's dots blended with the page.
  const x = Math.ceil(box.x);
  const y = Math.ceil(box.y);
  const w = Math.floor(box.x + box.width) - x;
  const h = Math.floor(box.y + box.height) - y;
  const px = await pixels(page, { x, y, width: w, height: h });
  // The frame is black (the text colour): the face is #e8e8e8, the button's
  // frame #9b9b9b and lighter, the page white.
  const dark = (c: number[]) => c[0]! + c[1]! + c[2]! < 150;
  const share = (line: number[][]) => line.filter(dark).length / line.length;
  const inner = (from: number, to: number) => (line: number[][]) => line.slice(from, to);
  const mid = inner(4, -4);
  const column = (c: number) => px.map((row) => row[c]!);
  // A dotted 2 px line: about half of each side's band is dark.
  for (const [side, line] of [
    ['top', mid(px[0]!)],
    ['bottom', mid(px[h - 1]!)],
    ['left', mid(column(0))],
    ['right', mid(column(w - 1))],
  ] as const) {
    expect.soft(share(line), side).toBeGreaterThan(0.3);
  }
  // The button keeps the rest of its own raised frame: its shaded bottom
  // edge (#9b9b9b) shows just inside the band, in the lowest quarter of the
  // box (the screen may be drawn scaled).
  const shade = (c: number[]) => c.every((v) => Math.abs(v - 0x9b) <= 6);
  expect(
    column(Math.round(w / 2))
      .slice(Math.floor(h * 0.75))
      .some(shade)
  ).toBe(true);
});
