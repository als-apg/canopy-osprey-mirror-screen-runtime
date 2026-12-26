// caSlider with a scale (pv-slider `scalePosition`), in a real browser: the
// layout that jsdom cannot check, and the audited writes on a scaled slider.
//
// The writers-write-modes slider w-012 (FX:SLIDER, increment 0.5) is served with a
// scale stated, horizontal and upright, at the geometry of the looks-slider-led-choice
// sliders, alone on the canvas (so no neighbour takes a press). QwtSlider
// lays it out (qwt_slider.cpp:743-803) with caSlider's handle, a tenth of the
// length, and border 1 (caslider.cpp:127, 756, 781). Per case, on
// looks-slider-led-choice' 0…10:
// - the slider element (where the pointer maps) runs from tick 0 to tick 10;
//   the drawn trough reaches half caSlider's handle past tick 0's end and
//   that plus 2 px past tick 10's end (the slider rect); both inside the box;
// - every major tick is labelled (only the ends beside a value text,
//   caslider.cpp:98-101), each label centred on its tick, inside the box;
// - the handle's centre is on the tick of its value at 0, 10 and 4.2;
// - no two label boxes overlap (on −50…50 an inner label that would overlap a
//   neighbour is left out, a named difference: caQtDM overprints);
// - the value text stands in caSlider's value rect (caslider.cpp:824-879),
//   the whole string inside it (fitted, a named difference: caQtDM clips),
//   painted on top, taking no press;
// - a drag to the tick of 0, 10 and 6 writes 0, 10 and 6 (Qwt's scrolledTo,
//   qwt_slider.cpp:526-541).
// On the channel's −50…50: a drag writes the value under the pointer at its
// fraction of the slider element, and a trough press steps by the
// increment.
//
// A failure here is a product defect to report, never an assertion to loosen.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute } from './hostFixture';
import type { PvWrites } from './hostFixture';
import { installManualEngine } from './formulaEngineMock';

test.describe.configure({ timeout: 60_000 });

const PREFIX = '/x/y/';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const FOLDER = 'caqtdm-pages';
const SCREEN = 'writers-write-modes';
const SCREEN_FILE = join(HERE, 'fixtures', 'drafts', FOLDER, `${SCREEN}.screen.json`);
const SCREEN_GLOB = `**/${FOLDER}/${SCREEN}.screen.json`;
const NODE = 'w-012';

type Geometry = { x: number; y: number; width: number; height: number };
type IrNode = {
  id: string;
  children?: IrNode[];
  props?: Record<string, unknown>;
  geometry?: Geometry;
};

function findNode(root: IrNode, id: string): IrNode | undefined {
  if (root.id === id) return root;
  for (const child of root.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return undefined;
}

type Case = {
  name: string;
  props: Record<string, unknown>;
  geometry: Geometry;
};

const CASES: Case[] = [
  {
    name: 'horizontal, leading',
    props: {
      scalePosition: 'leading',
      showValue: true,
      format: 'decimal',
      precision: 2,
      precisionFromPV: false,
    },
    geometry: { x: 10, y: 10, width: 240, height: 60 },
  },
  {
    name: 'horizontal, trailing',
    props: { scalePosition: 'trailing' },
    geometry: { x: 10, y: 10, width: 240, height: 60 },
  },
  {
    name: 'upright, leading',
    props: { orientation: 'vertical', scalePosition: 'leading' },
    geometry: { x: 10, y: 10, width: 70, height: 170 },
  },
  {
    name: 'upright, trailing',
    props: {
      orientation: 'vertical',
      scalePosition: 'trailing',
      showValue: true,
      valueColor: '#c80000',
      format: 'exponential',
      precision: 1,
      precisionFromPV: false,
    },
    geometry: { x: 10, y: 10, width: 70, height: 170 },
  },
];

async function open(page: Page, c: Case, value = 10): Promise<PvWrites> {
  const id = `${FOLDER}/${SCREEN}`;
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    await route.fulfill({
      response,
      json: {
        ...manifest,
        screens: [
          ...manifest.screens,
          {
            id,
            kind: 'ir',
            title: id,
            category: 'drafts',
            path: `${id}.screen.json`,
            schemaVersion: '1.0',
          },
        ],
      },
    });
  });
  await installManualEngine(page);
  await installHareMock(page, {
    channels: { 'FX:SLIDER': { value, precision: 1, controlLow: -40, controlHigh: 40 } },
    writableByDefault: true,
    confirmWrites: false,
  });
  const puts = await installPvWriteRoute(page);
  const screen = JSON.parse(readFileSync(SCREEN_FILE, 'utf8')) as { root: IrNode };
  const node = findNode(screen.root, NODE)!;
  node.props = { ...(node.props ?? {}), ...c.props };
  node.geometry = c.geometry;
  // The slider alone on the canvas: no neighbour takes a press.
  screen.root.children = [node];
  await page.route(SCREEN_GLOB, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: screen });
  });
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${SCREEN}`);
  await expect(page.getByTestId('screen-root')).toBeVisible();
  return puts;
}

/** looks-slider-led-choice' stated range. */
const FIELD_RANGE = { min: 0, max: 10, minSource: 'stated', maxSource: 'stated' };

/** No two label boxes overlap along the scale. */
async function expectNoOverlap(labels: Locator, vertical: boolean): Promise<void> {
  const n = await labels.count();
  const spans: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const b = (await labels.nth(i).boundingBox())!;
    spans.push(vertical ? [-(b.y + b.height), -b.y] : [b.x, b.x + b.width]);
  }
  for (let i = 1; i < n; i++) {
    expect(spans[i]![0], `label ${i} clear of label ${i - 1}`).toBeGreaterThanOrEqual(
      spans[i - 1]![1] - 0.5
    );
  }
}

const nodeOf = (page: Page): Locator => page.locator(`[data-node-id="${NODE}"]`).first();
const sliderOf = (page: Page): Locator => nodeOf(page).locator('.carbon-pv-slider__stepping');
const written = (puts: PvWrites): unknown[] =>
  puts.writes.filter((w) => w.pv === 'FX:SLIDER').map((w) => (w.body as { value: unknown }).value);

for (const c of CASES) {
  const vertical = c.props.orientation === 'vertical';

  test(`${c.name}: QwtSlider's layout on 0…10: trough, ticks, labels, handle, value`, async ({
    page,
  }) => {
    const L = vertical ? c.geometry.height : c.geometry.width;
    const A = vertical ? c.geometry.width : c.geometry.height;
    // caSlider's handle along and its half (caslider.cpp:756, 781).
    const handleLen = Math.floor(L / 10);
    const half = Math.floor(handleLen / 2);
    for (const value of [0, 10, 4.2]) {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await open(page, { ...c, props: { ...c.props, ...FIELD_RANGE } }, value);
      const root = nodeOf(page).locator('.carbon-pv-slider');
      await expect(root.locator('.carbon-pv-slider__scale')).toHaveCount(1);
      const box = (await root.boundingBox())!;
      const zoom = (vertical ? box.height : box.width) / L;
      // Authored px along, from the box's low-value end.
      const pos = (b: { x: number; y: number; width: number; height: number }) =>
        (vertical ? box.y + box.height - (b.y + b.height / 2) : b.x + b.width / 2 - box.x) / zoom;
      const tick = async (v: number) =>
        pos((await root.locator(`.carbon-pv-slider__tick[data-value="${v}"]`).boundingBox())!);
      const slider = (await sliderOf(page).boundingBox())!;
      const sLow = vertical
        ? (box.y + box.height - (slider.y + slider.height)) / zoom
        : (slider.x - box.x) / zoom;
      const sHigh = vertical
        ? (box.y + box.height - slider.y) / zoom
        : (slider.x + slider.width - box.x) / zoom;
      const t0 = await tick(0);
      const t10 = await tick(10);
      expect(t0, 'tick 0 at the slider element low end').toBeCloseTo(sLow, 0);
      expect(t10, 'tick 10 at the slider element high end').toBeCloseTo(sHigh, 0);
      // The handle centre on the tick of its value.
      const handle = pos((await root.locator('.carbon-pv-slider__handle').boundingBox())!);
      const at =
        value === 0
          ? t0
          : value === 10
            ? t10
            : (await tick(4)) + 0.1 * ((await tick(6)) - (await tick(4)));
      expect(Math.abs(handle - at), `handle centre at ${value} on the scale`).toBeLessThan(0.75);
      if (value !== 4.2) continue;

      // The drawn trough: the slider rect, half caSlider's handle past tick 0's
      // end, handle − half + 2 past tick 10's end (qwt_slider.cpp:780-803),
      // and as thick as the handle across plus its borders.
      const drawn = (await root.locator('.carbon-pv-slider__trough').boundingBox())!;
      const dLow = vertical
        ? (box.y + box.height - (drawn.y + drawn.height)) / zoom
        : (drawn.x - box.x) / zoom;
      const dHigh = vertical
        ? (box.y + box.height - drawn.y) / zoom
        : (drawn.x + drawn.width - box.x) / zoom;
      const [lowEnd, highEnd] = vertical
        ? [handleLen - half + 2, half]
        : [half, handleLen - half + 2];
      expect(t0 - dLow, 'trough past tick 0').toBeCloseTo(lowEnd, 0);
      expect(dHigh - t10, 'trough past tick 10').toBeCloseTo(highEnd, 0);
      expect(dLow, 'slider rect inside the box').toBeGreaterThanOrEqual(-0.5);
      expect(dHigh, 'slider rect inside the box').toBeLessThanOrEqual(L + 0.5);
      expect(dLow, 'slider rect stands in equally at both ends').toBeCloseTo(L - dHigh, 0);
      expect((vertical ? drawn.width : drawn.height) / zoom, 'trough across').toBeCloseTo(
        Math.floor((A * 2) / 5) - 2,
        0
      );

      // Labels: every major tick (only the ends beside a value text), each
      // centred on its tick, inside the box.
      const majors = await root
        .locator('.carbon-pv-slider__tick')
        .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-value'))));
      const labels = root.locator('.carbon-pv-slider__scale-label');
      const shown = await labels.evaluateAll((els) =>
        els.map((e) => Number(e.getAttribute('data-value')))
      );
      expect(shown, 'labelled ticks').toEqual(
        c.props.showValue === true ? [majors[0], majors[majors.length - 1]] : majors
      );
      for (let i = 0; i < shown.length; i++) {
        const b = (await labels.nth(i).boundingBox())!;
        expect(pos(b), `label ${shown[i]} centred on its tick`).toBeCloseTo(
          await tick(shown[i]!),
          0
        );
        expect(b.x, `label ${shown[i]} left`).toBeGreaterThanOrEqual(box.x - 0.5);
        expect(b.y, `label ${shown[i]} top`).toBeGreaterThanOrEqual(box.y - 0.5);
        expect(b.x + b.width, `label ${shown[i]} right`).toBeLessThanOrEqual(
          box.x + box.width + 0.5
        );
        expect(b.y + b.height, `label ${shown[i]} bottom`).toBeLessThanOrEqual(
          box.y + box.height + 0.5
        );
      }
      await expectNoOverlap(labels, vertical);
      if (c.props.showValue !== true) continue;

      // The value: caSlider's value rect, on top, taking no press.
      const text = root.locator('.carbon-pv-slider__value');
      await expect(text).toHaveCount(1);
      const v = (await text.boundingBox())!;
      const font = await labels.first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      const line = Math.floor((font * 72) / 96 + 5);
      const trough = Math.floor((A * 2) / 5) - 2;
      const rel = {
        left: (v.x - box.x) / zoom,
        top: (v.y - box.y) / zoom,
        width: v.width / zoom,
        height: v.height / zoom,
      };
      const off = dLow;
      const want = vertical
        ? c.props.scalePosition === 'trailing'
          ? {
              left: 0,
              top: Math.trunc(L / 2 - Math.floor(line / 2)),
              width: A - trough,
              height: line,
            }
          : {
              left: trough + 6,
              top: Math.trunc(L / 2 - Math.floor(line / 2)),
              width: A - trough - 6,
              height: line,
            }
        : c.props.scalePosition === 'trailing'
          ? { left: off, top: A - trough - 12 - line, width: L - 2 * off, height: line }
          : { left: off, top: trough + 12, width: L - 2 * off, height: line };
      for (const k of ['left', 'top', 'width', 'height'] as const) {
        expect(rel[k], `value rect ${k}`).toBeCloseTo(want[k], 0);
      }
      // The whole string inside its rect (fitted, never clipped: a named
      // difference, caSlider clips).
      const full = await text.evaluate((e) => {
        const r = document.createRange();
        r.selectNodeContents(e);
        const t = r.getBoundingClientRect();
        return { s: e.textContent, x: t.x, w: t.width };
      });
      expect(full.s, 'the whole value string').toBe(
        c.props.format === 'exponential' ? '4.2E0' : '4.20'
      );
      expect(await text.evaluate((e) => getComputedStyle(e).overflow), 'never clipped').toBe(
        'visible'
      );
      expect(full.x, 'value text left in its rect').toBeGreaterThanOrEqual(v.x - 0.5);
      expect(full.x + full.w, 'value text right in its rect').toBeLessThanOrEqual(
        v.x + v.width + 0.5
      );
      const hitAt = (p: number[]) =>
        page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.className ?? '', p);
      const mid = [v.x + v.width / 2, v.y + v.height / 2];
      expect(await hitAt(mid), 'the text takes no press').not.toContain('carbon-pv-slider__value');
      await text.evaluate((el) => {
        (el as HTMLElement).style.pointerEvents = 'auto';
      });
      expect(await hitAt(mid), 'the value painted on top').toContain('carbon-pv-slider__value');
    }
  });

  test(`${c.name}: on −50…50 no two labels overlap; the end labels stay, each on its tick`, async ({
    page,
  }) => {
    await open(page, c, 4.2);
    const root = nodeOf(page).locator('.carbon-pv-slider');
    const majors = await root
      .locator('.carbon-pv-slider__tick')
      .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-value'))));
    expect(majors, "Qwt's majors with the ends").toEqual([-50, -40, -20, 0, 20, 40, 50]);
    const labels = root.locator('.carbon-pv-slider__scale-label');
    const shown = await labels.evaluateAll((els) =>
      els.map((e) => Number(e.getAttribute('data-value')))
    );
    if (c.props.showValue === true) expect(shown).toEqual([-50, 50]);
    else {
      expect(shown[0], 'low end label').toBe(-50);
      expect(shown[shown.length - 1], 'high end label').toBe(50);
      expect(
        shown.every((v) => majors.includes(v)),
        'labels on major ticks'
      ).toBe(true);
    }
    for (let i = 0; i < shown.length; i++) {
      const b = (await labels.nth(i).boundingBox())!;
      const t = (await root
        .locator(`.carbon-pv-slider__tick[data-value="${shown[i]}"]`)
        .boundingBox())!;
      const along = (x: { x: number; y: number; width: number; height: number }) =>
        vertical ? x.y + x.height / 2 : x.x + x.width / 2;
      expect(Math.abs(along(b) - along(t)), `label ${shown[i]} on its tick`).toBeLessThan(1);
    }
    await expectNoOverlap(labels, vertical);
  });

  test(`${c.name}: a drag to the tick of 0, 10 and 6 writes 0, 10 and 6`, async ({ page }) => {
    for (const target of [0, 10, 6]) {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      const puts = await open(page, { ...c, props: { ...c.props, ...FIELD_RANGE } }, 4.2);
      const root = nodeOf(page).locator('.carbon-pv-slider');
      const h = (await root.locator('.carbon-pv-slider__handle').boundingBox())!;
      const t = (await root
        .locator(`.carbon-pv-slider__tick[data-value="${target}"]`)
        .boundingBox())!;
      const s = (await sliderOf(page).boundingBox())!;
      const to = vertical
        ? { x: s.x + s.width / 2, y: t.y + t.height / 2 }
        : { x: t.x + t.width / 2, y: s.y + s.height / 2 };
      await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 6 });
      await page.mouse.up();
      await expect.poll(() => written(puts).length).toBe(1);
      expect(
        Math.abs((written(puts)[0] as number) - target),
        `drag to tick ${target}`
      ).toBeLessThan(0.06);
    }
  });

  test(`${c.name}: a drag writes the value under the pointer at its fraction of the slider element`, async ({
    page,
  }) => {
    const puts = await open(page, c);
    const b = (await sliderOf(page).boundingBox())!;
    const len = vertical ? b.height : b.width;
    const point = (f: number) =>
      vertical
        ? { x: b.x + b.width / 2, y: b.y + b.height - f * b.height }
        : { x: b.x + f * b.width, y: b.y + b.height / 2 };
    const from = point(0.6); // the value 10 on −50…50
    let f = 0.803;
    const valueAt = (g: number) => -50 + g * 100;
    let to = point(f);
    to = { x: Math.round(to.x), y: Math.round(to.y) };
    f = vertical ? (b.y + b.height - to.y) / len : (to.x - b.x) / len;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => written(puts).length).toBe(1);
    expect(written(puts)[0] as number).toBeCloseTo(valueAt(f), 1);
  });

  test(`${c.name}: a trough press steps by the increment toward the pointer`, async ({ page }) => {
    const puts = await open(page, c);
    const b = (await sliderOf(page).boundingBox())!;
    const high = vertical
      ? { x: b.x + b.width / 2, y: b.y + 4 }
      : { x: b.x + b.width - 4, y: b.y + b.height / 2 };
    const low = vertical
      ? { x: b.x + b.width / 2, y: b.y + b.height - 4 }
      : { x: b.x + 4, y: b.y + b.height / 2 };
    await page.mouse.click(high.x, high.y);
    await expect.poll(() => written(puts)).toEqual([10.5]);
    await page.mouse.click(low.x, low.y);
    await expect.poll(() => written(puts)).toEqual([10.5, 10]);
  });
}
