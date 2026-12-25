// Rendered check of the caQtDM status fidelity capabilities, on
// the converter's status-fidelity screen (fixtures/drafts/caqtdm-pages/
// status-fidelity.screen.json, see fixtures/SOURCES.md) with mocked channels:
//
// - the image whose frame follows a channel (w-002, a formula over STATE and
//   OFFSET), the image cycling every 250 ms (w-003) and the one that does not
//   cycle (w-004);
// - rotation: the turned image (w-005) and rectangle (w-006), and the texts
//   written up (w-008) and down (w-009);
// - the band segments of the gauges, from the channel's alarm limits
//   (w-010, 0/0 included) and from stated limits (w-011, w-013, w-014);
// - alarm colouring (w-016 tank, w-020 meter), and white while disconnected;
// - the fill directions and modes of the tanks (w-010..w-013, w-015..w-018);
// - the meters' labelled scales (w-019..w-022);
// - the strip chart's surround (w-023);
// - the formatted texts (w-024..w-038), the fixed-width face, the outline
//   styles (w-008, w-039, w-042) and the frame widths (w-043..w-047).
//
// Colours are read from the screenshot, as drawn, wherever the area is large
// enough to sample; thin lines are read from the computed style. Every
// capability is also saved as a screenshot, in light and dark mode, in
// the test's output folder.
// A failure here is a product defect to report, never an assertion to loosen.

import { inflateSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock } from './hostFixture';
import { showHoverDetails } from './hoverDetailsFixture';
import type { MockChannel } from './hostFixture';

test.describe.configure({ timeout: 60_000 });

const PREFIX = '/x/y/';
const SCREEN = 'caqtdm-pages/status-fidelity';

type Mode = 'light' | 'dark';
const MODES: readonly Mode[] = ['light', 'dark'];

// --- images ------------------------------------------------------------------

type Rgb = readonly [number, number, number];

const RED: Rgb = [255, 0, 0];
const GREEN: Rgb = [0, 255, 0];
const BLUE: Rgb = [0, 0, 255];
const YELLOW: Rgb = [255, 255, 0];
const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];
/** The fixture's warning zone colour (#f3ba07). */
const AMBER: Rgb = [243, 186, 7];
/** The fixture's empty colour of the tanks w-015..w-018 (#b3b3b3). */
const EMPTY: Rgb = [179, 179, 179];

/** The served images' palette: frame i of a cycling image is PALETTE[i]. */
const PALETTE: readonly Rgb[] = [RED, GREEN, BLUE, YELLOW];

/**
 * A GIF of `width`×`height` over PALETTE, one frame per entry of `frames`
 * (palette indices, row by row). Each pixel is sent as a literal LZW code
 * with a clear code every two, so the code size stays at 3 bits.
 */
function gif(width: number, height: number, frames: number[][], delayCs = 10): Buffer {
  const out: number[] = [];
  const u16 = (n: number) => out.push(n & 0xff, n >> 8);
  out.push(...Buffer.from('GIF89a'));
  u16(width);
  u16(height);
  out.push(0xf1, 0, 0); // a global table of 4 colours
  for (const c of PALETTE) out.push(...c);
  out.push(0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0'), 0x03, 0x01, 0, 0, 0);
  for (const pixels of frames) {
    out.push(0x21, 0xf9, 0x04, 0x00);
    u16(delayCs);
    out.push(0, 0, 0x2c);
    u16(0);
    u16(0);
    u16(width);
    u16(height);
    out.push(0);
    const codes: number[] = [];
    pixels.forEach((p, i) => {
      if (i % 2 === 0) codes.push(4);
      codes.push(p);
    });
    codes.push(5);
    const bytes: number[] = [];
    let acc = 0;
    let n = 0;
    for (const code of codes) {
      acc |= code << n;
      n += 3;
      for (; n >= 8; n -= 8, acc >>= 8) bytes.push(acc & 0xff);
    }
    if (n > 0) bytes.push(acc & 0xff);
    out.push(2);
    for (let i = 0; i < bytes.length; i += 255) {
      const chunk = bytes.slice(i, i + 255);
      out.push(chunk.length, ...chunk);
    }
    out.push(0);
  }
  out.push(0x3b);
  return Buffer.from(out);
}

const solid = (w: number, h: number, c: number): number[] => new Array<number>(w * h).fill(c);
/** state.gif and spin.gif: four frames, red, green, blue, yellow. */
const FOUR_FRAMES = gif(
  1,
  1,
  [0, 1, 2, 3].map((c) => solid(1, 1, c))
);
/** valve.png: one frame, red over blue, so a turn shows. */
const VALVE = gif(16, 8, [[...solid(16, 4, 0), ...solid(16, 4, 2)]]);

// --- reading the screenshot --------------------------------------------------

interface Shot {
  width: number;
  height: number;
  at(x: number, y: number): Rgb;
}

/** Decodes an 8-bit, non-interlaced RGB or RGBA PNG (what Playwright writes). */
function decodePng(png: Buffer): Shot {
  let pos = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  while (pos < png.length) {
    const length = png.readUInt32BE(pos);
    const type = png.toString('ascii', pos + 4, pos + 8);
    const data = png.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[12] !== 0) throw new Error('decodePng: 8-bit, non-interlaced only');
      channels = data[9] === 6 ? 4 : data[9] === 2 ? 3 : 0;
      if (channels === 0) throw new Error(`decodePng: colour type ${data[9]}`);
    } else if (type === 'IDAT') idat.push(data);
    pos += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? pixels[y * stride + i - channels]! : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + i]! : 0;
      const c = y > 0 && i >= channels ? pixels[(y - 1) * stride + i - channels]! : 0;
      let v = line[i]!;
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      pixels[y * stride + i] = v & 0xff;
    }
  }
  return {
    width,
    height,
    at(x, y) {
      const o = Math.floor(y) * stride + Math.floor(x) * channels;
      return [pixels[o]!, pixels[o + 1]!, pixels[o + 2]!];
    },
  };
}

async function snap(page: Page): Promise<Shot> {
  return decodePng(await page.screenshot());
}

const near = (a: Rgb, b: Rgb, tolerance = 24): boolean =>
  a.every((v, i) => Math.abs(v - b[i]!) <= tolerance);

/** The colour drawn at fraction (fx, fy) of `target`'s box. */
async function colourIn(shot: Shot, target: Locator, fx: number, fy: number): Promise<Rgb> {
  const box = (await target.boundingBox())!;
  return shot.at(box.x + fx * box.width, box.y + fy * box.height);
}

async function expectColour(
  shot: Shot,
  target: Locator,
  fx: number,
  fy: number,
  want: Rgb,
  what: string
): Promise<void> {
  const got = await colourIn(shot, target, fx, fy);
  expect(
    near(got, want),
    `${what}: drawn rgb(${got.join(', ')}), want rgb(${want.join(', ')})`
  ).toBe(true);
}

/** Saves the area of `ids` (with a margin) as screens/<name>-<mode>.png. */
async function save(page: Page, mode: Mode, name: string, ids: readonly string[]): Promise<void> {
  const boxes = await Promise.all(ids.map((id) => node(page, id).boundingBox()));
  const x0 = Math.min(...boxes.map((b) => b!.x)) - 8;
  const y0 = Math.min(...boxes.map((b) => b!.y)) - 8;
  const x1 = Math.max(...boxes.map((b) => b!.x + b!.width)) + 8;
  const y1 = Math.max(...boxes.map((b) => b!.y + b!.height)) + 8;
  await page.screenshot({
    path: test.info().outputPath(`${name}-${mode}.png`),
    clip: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 },
  });
}

// --- the page ----------------------------------------------------------------

/** What each channel of the screen (macro P=SF) holds. */
function channels(): Record<string, MockChannel> {
  const range = { displayLow: -10, displayHigh: 10 };
  const ten = { displayLow: 0, displayHigh: 10 };
  return {
    'SF:NAME': { value: 'SF-01' },
    // Bands from the channel's alarm limits.
    'SF:LEVEL0': { value: 1, ...range, alarmLow: -8, warningLow: -4, warningHigh: 4, alarmHigh: 8 },
    'SF:LEVEL1': { value: 1, ...range },
    'SF:LEVEL2': { value: -5, ...range },
    'SF:LEVEL3': { value: 9, ...range },
    'SF:PRESS': { value: 2, ...range },
    'SF:TEMP0': { value: 3, ...ten, severity: 'MAJOR' },
    'SF:TEMP1': { value: 3, ...ten, severity: 'MAJOR' },
    'SF:TEMP2': { value: 3, ...ten },
    'SF:TEMP3': { value: 4, ...ten },
    'SF:FLOW0': { value: 0.5, displayLow: 0, displayHigh: 1, severity: 'MAJOR' },
    'SF:FLOW1': { value: 500, displayLow: 0, displayHigh: 1000, severity: 'MINOR' },
    'SF:FLOW2': { value: 0.5, displayLow: 0, displayHigh: 1 },
    'SF:FLOW3': { value: 50, displayLow: 0, displayHigh: 100 },
    'SF:CURRENT': { value: 5 },
    'SF:VALUE0': { value: 3.14159 },
    'SF:VALUE1': { value: 12345.678 },
    'SF:VALUE2': { value: 12345.678 },
    'SF:VALUE3': { value: 12345.678 },
    'SF:VALUE4': { value: 42.5 },
    'SF:VALUE5': { value: 42.7 },
    'SF:VALUE6': { value: -7 },
    'SF:VALUE7': { value: 42 },
    'SF:VALUE8': { value: 255 },
    'SF:VALUE9': { value: 8 },
    'SF:VALUE10': { value: 2.25 },
    'SF:VALUE11': { value: -0.4 },
    'SF:VALUE12': { value: 1e20 },
    'SF:POS': { value: 1.23456 },
    'SF:LOG': { value: 'ready' },
  };
}

interface Engine {
  /** Sets a channel the formulas read and re-sends every formula over it. */
  set(pv: string, value: number): Promise<void>;
}

/**
 * A mocked Formula Engine socket: each subscribed formula is evaluated over
 * `values` with its `{token}` bindings substituted, and re-sent on `set`.
 */
async function installFormulaEngine(page: Page, values: Record<string, number>): Promise<Engine> {
  type Spec = { expression?: string; bindings: Record<string, string> };
  const subs: { ws: import('@playwright/test').WebSocketRoute; id: string; spec: Spec }[] = [];
  const frame = (id: string, spec: Spec) => {
    let expr = spec.expression ?? '{0}';
    for (const [token, pv] of Object.entries(spec.bindings))
      expr = expr.split(`{${token}}`).join(`(${values[pv] ?? 0})`);
    const value = new Function(`return (${expr});`)() as number;
    return JSON.stringify({
      type: 'result',
      id,
      data: {
        kind: 'scalar',
        scalar: { tsNs: Date.now() * 1e6, value, severity: 'NO_ALARM', inputsUsed: {} },
      },
    });
  };
  await page.routeWebSocket(/\/formula-engine\//, (ws) => {
    ws.onMessage((message) => {
      const msg = JSON.parse(String(message)) as { type?: string; spec?: Spec };
      if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
      else if (msg.type === 'subscribe' && msg.spec) {
        const id = `s${subs.length + 1}`;
        subs.push({ ws, id, spec: msg.spec });
        ws.send(JSON.stringify({ type: 'subscribed', id }));
        ws.send(frame(id, msg.spec));
      }
    });
  });
  return {
    async set(pv, value) {
      values[pv] = value;
      for (const s of subs)
        if (Object.values(s.spec.bindings).includes(pv)) s.ws.send(frame(s.id, s.spec));
    },
  };
}

/**
 * Opens the status-fidelity screen in hare mode, in `mode`, with the channel
 * table changed by `change`. The frame formula reads STATE + OFFSET (1 + 0).
 */
async function open(
  page: Page,
  mode: Mode,
  change: (table: Record<string, MockChannel>) => void = () => {}
): Promise<Engine> {
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    const entry = {
      id: SCREEN,
      kind: 'ir',
      title: SCREEN,
      category: 'drafts',
      path: `${SCREEN}.screen.json`,
      schemaVersion: '1.0',
    };
    await route.fulfill({ response, json: { ...manifest, screens: [...manifest.screens, entry] } });
  });
  // The .ui's icons are not beside the fixture: served here, as GIFs.
  await page.route('**/caqtdm-pages/icons/*', (route) =>
    route.fulfill({
      contentType: 'image/gif',
      body: route.request().url().endsWith('/valve.png') ? VALVE : FOUR_FRAMES,
    })
  );
  const table = channels();
  change(table);
  const engine = await installFormulaEngine(page, { 'SF:STATE': 1, 'SF:OFFSET': 0 });
  await installHareMock(page, { channels: table });
  await page.setViewportSize({ width: 1400, height: 1100 });
  await page.goto(`${PREFIX}embed/drafts/${SCREEN}?P=SF&theme=${mode}`);
  const root = page.locator('[data-testid="screen-root"]').first();
  await expect(root).toBeVisible();
  // The viewer is in `mode`; the caQtDM screen states the light colour mode,
  // so it keeps Qt's light window colours in both viewer themes.
  await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
  await expect(root).toHaveAttribute('data-theme', 'light');
  // Every channel widget has its value; every image is drawn.
  await expect(page.locator('[data-pv-state="connecting"]')).toHaveCount(0);
  for (const id of ['w-003', 'w-004', 'w-005'])
    await expect(node(page, id).locator('img')).toHaveJSProperty('complete', true);
  return engine;
}

const node = (page: Page, id: string): Locator => page.locator(`[data-node-id="${id}"]`).first();

const fill = (page: Page, id: string): Locator => node(page, id).locator('.carbon-pv-tank__fill');
const body = (page: Page, id: string): Locator => node(page, id).locator('.carbon-pv-tank__body');
/**
 * A caLinearGauge's whole bar (a tank with `scaleDivisions`): its zone colours
 * are drawn as one rect per band and the window colour outside the filled run
 * (drawColorBar, cagauge.cpp:144-249), so a fraction is read off the bar's
 * outline rect, which spans the whole bar (cagauge.cpp:183-184).
 */
const bar = (page: Page, id: string): Locator => node(page, id).locator('.carbon-pv-tank__outline');
const face = (page: Page, id: string): Locator => node(page, id).locator('.carbon-pv-meter__face');

/** The drawn boxes of `selector` inside widget `id`, as the browser lays them out. */
async function boxesOf(page: Page, id: string, selector: string) {
  return node(page, id)
    .locator(selector)
    .evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      })
    );
}

/** Whether any two boxes overlap by more than half a pixel. */
function overlapping(boxes: { left: number; right: number; top: number; bottom: number }[]) {
  const pairs: string[] = [];
  for (const [i, a] of boxes.entries())
    for (const [j, b] of boxes.entries())
      if (
        j > i &&
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5
      )
        pairs.push(`${i}/${j}`);
  return pairs;
}

/** `shown` is every k-th of `all` from the first, for one k. */
function everyKth(shown: readonly string[], all: readonly string[]): boolean {
  const at = shown.map((t) => all.indexOf(t));
  const k = at.length > 1 ? at[1]! - at[0]! : 1;
  return at[0] === 0 && k > 0 && at.every((v, i) => v === i * k);
}

/** The colour drawn at the centre of an image node, once it is `want`. */
async function expectFrame(page: Page, id: string, want: Rgb, what: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const got = await colourIn(await snap(page), node(page, id), 0.5, 0.5);
        return near(got, want) ? 'drawn' : `rgb(${got.join(', ')})`;
      },
      { message: what }
    )
    .toBe('drawn');
}

// --- the capabilities --------------------------------------------------------

for (const mode of MODES) {
  test.describe(`${mode} mode`, () => {
    test('the frame follows its channel; past the last frame it holds; below 0 it is invalid', async ({
      page,
    }) => {
      const engine = await open(page, mode);
      const image = node(page, 'w-002');
      await expectFrame(page, 'w-002', GREEN, 'STATE 1 + OFFSET 0 shows frame 1');
      await save(page, mode, 'frame-channel', ['w-002', 'w-003', 'w-004']);
      await engine.set('SF:STATE', 3);
      await expectFrame(page, 'w-002', YELLOW, 'STATE 3 shows frame 3');
      await engine.set('SF:OFFSET', -3);
      await expectFrame(page, 'w-002', RED, 'STATE 3 + OFFSET -3 shows frame 0');
      await engine.set('SF:STATE', 5);
      await expectFrame(page, 'w-002', BLUE, 'index 2 shows frame 2');
      // Index 7, past the last frame (3): the frame shown before stays.
      await engine.set('SF:OFFSET', 2);
      await expect(image.locator('img')).toHaveCount(1);
      await expectFrame(page, 'w-002', BLUE, 'index 7 keeps frame 2');
      // A negative index: drawn as invalid, black, no image.
      await engine.set('SF:OFFSET', -6);
      await expect(image.locator('[data-image-invalid]')).toHaveCount(1);
      await expect(image.locator('img')).toHaveCount(0);
      await expectFrame(page, 'w-002', BLACK, 'index -1 is invalid');
    });

    test('a cycle advances one frame per period; a period of 0 never moves', async ({ page }) => {
      await open(page, mode);
      // Every frame change of w-003 and w-004, timed in the page, over 12 periods.
      const changes = await page.evaluate(async () => {
        const watch = (id: string) => {
          const times: { t: number; src: string }[] = [];
          const host = document.querySelector(`[data-node-id="${id}"]`)!;
          const first = host.querySelector('img')?.getAttribute('src') ?? '';
          const observer = new MutationObserver(() => {
            const src = host.querySelector('img')?.getAttribute('src') ?? '';
            if (src !== (times.at(-1)?.src ?? first)) times.push({ t: performance.now(), src });
          });
          observer.observe(host, { subtree: true, childList: true, attributes: true });
          return { times, observer };
        };
        const cycling = watch('w-003');
        const still = watch('w-004');
        await new Promise((resolve) => setTimeout(resolve, 3000));
        cycling.observer.disconnect();
        still.observer.disconnect();
        return { cycling: cycling.times, still: still.times };
      });
      expect(changes.still, 'w-004 (period 0) never changes frame').toEqual([]);
      const ticks = changes.cycling;
      expect(ticks.length, 'w-003 changed frame at least 11 times in 3 s').toBeGreaterThanOrEqual(
        11
      );
      // Ten periods, from the first change to the eleventh: within 10% of 2500 ms.
      const ten = ticks[10]!.t - ticks[0]!.t;
      expect(ten, `ten periods took ${ten.toFixed(0)} ms`).toBeGreaterThan(2250);
      expect(ten, `ten periods took ${ten.toFixed(0)} ms`).toBeLessThan(2750);
      // The frames come in order and wrap: four distinct frames, period 4.
      const srcs = ticks.map((c) => c.src);
      expect(new Set(srcs.slice(0, 4)).size).toBe(4);
      for (let i = 4; i < srcs.length; i++) expect(srcs[i], `change ${i}`).toBe(srcs[i - 4]);
      // As drawn: the still image shows frame 0, the cycling one each frame in turn.
      await expectFrame(page, 'w-004', RED, 'w-004 shows frame 0');
      const seen: string[] = [];
      for (let i = 0; i < 12 && seen.length < 4; i++) {
        const got = await colourIn(await snap(page), node(page, 'w-003'), 0.5, 0.5);
        const index = PALETTE.findIndex((c) => near(got, c));
        if (index >= 0 && !seen.includes(String(index))) seen.push(String(index));
        await page.waitForTimeout(90);
      }
      expect(seen.length, `w-003 drew frames ${seen.join(', ')}`).toBeGreaterThanOrEqual(3);
      await save(page, mode, 'frame-cycle', ['w-002', 'w-003', 'w-004']);
    });

    test('rotation: the image and the rectangle are turned; texts run up and down', async ({
      page,
    }) => {
      await open(page, mode);
      const shot = await snap(page);
      // Unturned, each fills its box; turned, a corner of the box is left bare.
      const corners = [
        [0.04, 0.04],
        [0.96, 0.04],
        [0.04, 0.96],
        [0.96, 0.96],
      ] as const;
      const bare = async (id: string, colours: readonly Rgb[]) => {
        const drawn = await Promise.all(
          corners.map(([x, y]) => colourIn(shot, node(page, id), x, y))
        );
        return drawn.filter((c) => !colours.some((k) => near(c, k))).length;
      };
      await expect(node(page, 'w-005').locator('img')).toHaveCSS('transform', /matrix/);
      expect(await bare('w-005', [RED, BLUE]), 'w-005 (30°) leaves a corner bare').toBeGreaterThan(
        0
      );
      await expectColour(shot, node(page, 'w-006'), 0.5, 0.5, [0, 128, 255], 'w-006 centre');
      expect(await bare('w-006', [[0, 128, 255]]), 'w-006 (45°) leaves its corners bare').toBe(4);
      expect(
        await node(page, 'w-005').locator('img').getAttribute('style'),
        'w-005 turned 30°'
      ).toContain('rotate(30deg)');
      expect(
        await node(page, 'w-006').locator('rect').getAttribute('transform'),
        'w-006 turned 45°'
      ).toContain('rotate(45)');
      // The texts run along the tall box: up (read bottom to top) and down.
      for (const [id, direction, angle] of [
        ['w-008', 'up', 'rotate(270deg)'],
        ['w-009', 'down', 'rotate(90deg)'],
      ] as const) {
        const text = node(page, id).locator(`[data-text-direction="${direction}"]`);
        await expect(text).toHaveAttribute('style', new RegExp(angle.replace(/[()]/g, '\\$&')));
        const box = (await text.locator('span').first().boundingBox())!;
        expect(box.height, `${id} runs ${direction}: taller than wide`).toBeGreaterThan(box.width);
      }
      await expect(node(page, 'w-008')).toHaveText('Up');
      // caLabelVertical centres its text along the box, in black when the .ui names no colour.
      const up = node(page, 'w-008').locator('[data-text-direction="up"] span').first();
      const upBox = (await up.boundingBox())!;
      const labelBox = (await node(page, 'w-008').boundingBox())!;
      expect(
        Math.abs(upBox.y + upBox.height / 2 - (labelBox.y + labelBox.height / 2)),
        'w-008 centred along its box'
      ).toBeLessThan(2);
      await expect(up).toHaveCSS('color', 'rgb(0, 0, 0)');
      await expect(node(page, 'w-009')).toHaveText('SF-01');
      await save(page, mode, 'rotation', ['w-005', 'w-006', 'w-007', 'w-008', 'w-009']);
    });

    test('band segments from channel limits and from stated limits', async ({ page }) => {
      await open(page, mode);
      const shot = await snap(page);
      // w-010: bands from the channel's -8/-4/4/8 over -10..10, filled whole.
      for (const [fx, want, zone] of [
        [0.05, RED, 'low alarm'],
        [0.2, AMBER, 'low warning'],
        [0.4, GREEN, 'normal'],
        [0.8, AMBER, 'high warning'],
        [0.95, RED, 'high alarm'],
      ] as const)
        await expectColour(shot, bar(page, 'w-010'), fx, 0.5, want, `w-010 ${zone}`);
      // w-013: the stated -8/-4/4/8, drawn from the reference 2 to the value 9.
      for (const [fx, want, zone] of [
        [0.65, GREEN, 'normal'],
        [0.8, AMBER, 'high warning'],
        [0.925, RED, 'high alarm'],
      ] as const)
        await expectColour(shot, bar(page, 'w-013'), fx, 0.5, want, `w-013 ${zone}`);
      // w-011: blended from the stated limits; the normal zone's middle is pure green.
      await expectColour(shot, bar(page, 'w-011'), 0.5, 0.5, GREEN, 'w-011 blend at 0');
      await expectColour(shot, bar(page, 'w-011'), 0.02, 0.5, RED, 'w-011 blend at the minimum');
      // w-014: the meter's stated zones run in its arc.
      await expect(node(page, 'w-014').locator('.carbon-pv-meter__zone').first()).toBeAttached();
      // Both gauges draw their scale labels black (a fixed pen), the circular one on the
      // window-coloured face.
      for (const label of await node(page, 'w-014').locator('.carbon-pv-meter__label').all())
        await expect(label).toHaveAttribute('fill', '#000000');
      await expect(face(page, 'w-014')).toHaveAttribute('fill', '#efefef');
      // caLinearGauge's labels are drawn with the black pen (cagauge.cpp:343, 398).
      await expect(node(page, 'w-010').locator('.carbon-pv-tank__label').first()).toHaveAttribute(
        'fill',
        '#000000'
      );
      await save(page, mode, 'bands', ['w-010', 'w-011', 'w-012', 'w-013', 'w-014']);
    });

    test('band segments from channel limits of 0/0 collapse to the normal zone', async ({
      page,
    }) => {
      await open(page, mode, (t) => {
        Object.assign(t['SF:LEVEL0']!, {
          alarmLow: 0,
          warningLow: 0,
          warningHigh: 0,
          alarmHigh: 0,
        });
      });
      const shot = await snap(page);
      for (const fx of [0.03, 0.2, 0.5, 0.8, 0.97])
        await expectColour(shot, fill(page, 'w-010'), fx, 0.5, GREEN, `w-010 0/0 at ${fx}`);
      await save(page, mode, 'bands-zero-limits', ['w-010', 'w-011', 'w-012', 'w-013']);
    });

    test('alarm colouring follows the severity; a plain fill does not', async ({ page }) => {
      await open(page, mode);
      const shot = await snap(page);
      // w-016: alarm sensitive, MAJOR: the marker is red. w-015: not alarm
      // sensitive, MAJOR too: the fill keeps its own black. (Their drawn bars
      // are checked in 'the vertical tanks draw their bar beside the scale'.)
      await expect(fill(page, 'w-016')).toHaveCSS('background-color', 'rgb(255, 0, 0)');
      await expect(fill(page, 'w-015')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
      // w-019 is not alarm sensitive, MAJOR too: its surround keeps its own green.
      await expectColour(shot, node(page, 'w-019'), 0.03, 0.5, [0, 44, 0], 'w-019 surround');
      // w-020: alarm sensitive, MINOR: the face is yellow, the surround darker.
      await expect(face(page, 'w-020')).toHaveCSS('fill', 'rgb(255, 255, 0)');
      await save(page, mode, 'alarm-colours', ['w-015', 'w-016', 'w-019', 'w-020']);
    });

    test('alarm colouring is white while disconnected', async ({ page }) => {
      await open(page, mode, (t) => {
        t['SF:TEMP1']!.connected = false;
        t['SF:FLOW1']!.connected = false;
      });
      await expect(node(page, 'w-016')).toHaveAttribute('data-pv-state', 'disconnected');
      await expect(node(page, 'w-020')).toHaveAttribute('data-pv-state', 'disconnected');
      await expect(face(page, 'w-020')).toHaveCSS('fill', 'rgb(255, 255, 255)');
      await expect(fill(page, 'w-016')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await save(page, mode, 'alarm-disconnected', ['w-015', 'w-016', 'w-019', 'w-020']);
    });

    test('fill directions and modes', async ({ page }) => {
      await open(page, mode);
      const shot = await snap(page);
      const not = async (id: string, fx: number, fy: number, what: string) => {
        const got = await colourIn(shot, bar(page, id), fx, fy);
        expect(
          [RED, AMBER, GREEN].some((c) => near(got, c)),
          `${what}: rgb(${got.join(', ')}) is unfilled`
        ).toBe(false);
      };
      // w-011 minimum: from the left end to the value 1 (55%).
      // w-010..w-013 are caLinearGauges, drawn on their bar (see `bar`).
      await expectColour(shot, bar(page, 'w-011'), 0.2, 0.5, AMBER, 'w-011 filled at 20%');
      await not('w-011', 0.65, 0.5, 'w-011 at 65%');
      // w-012 zero: from 0 (50%) down to the value -5 (25%), in the value's zone.
      await expectColour(shot, bar(page, 'w-012'), 0.37, 0.5, GREEN, 'w-012 filled at 37%');
      await not('w-012', 0.15, 0.5, 'w-012 at 15%');
      await not('w-012', 0.65, 0.5, 'w-012 at 65%');
      // w-013 reference 2 (60%) to 9 (95%).
      await not('w-013', 0.5, 0.5, 'w-013 below the reference');
      await not('w-013', 0.98, 0.5, 'w-013 past the value');
      // w-015 vertical, from the bottom; w-016 a marker, reversed (drawn bars:
      // 'the vertical tanks draw their bar beside the scale').
      await expect(fill(page, 'w-015')).toHaveAttribute('style', /bottom: 0px; height: 30%/);
      await expect(fill(page, 'w-016')).toHaveAttribute(
        'style',
        /top: calc\(30% - 2px\); height: 4px/
      );
      // w-017 centre, reversed: from the middle to 3 of 0..10 counted from the right (70%).
      await expectColour(shot, body(page, 'w-017'), 0.6, 0.5, BLACK, 'w-017 between 50% and 70%');
      await expectColour(shot, body(page, 'w-017'), 0.4, 0.5, EMPTY, 'w-017 left of the middle');
      await expectColour(shot, body(page, 'w-017'), 0.8, 0.5, EMPTY, 'w-017 past the value');
      // w-018 horizontal, from the left: 4 of 0..10.
      await expectColour(shot, body(page, 'w-018'), 0.3, 0.5, BLACK, 'w-018 filled at 30%');
      await expectColour(shot, body(page, 'w-018'), 0.6, 0.5, EMPTY, 'w-018 past the value');
      await save(page, mode, 'fill-modes', [
        'w-010',
        'w-011',
        'w-012',
        'w-013',
        'w-015',
        'w-016',
        'w-017',
        'w-018',
      ]);
    });

    test("a meter's labelled scale", async ({ page }) => {
      await open(page, mode);
      const labels = (id: string) =>
        node(page, id).locator('.carbon-pv-meter__label').allTextContents();
      // caQtDM's dials tick in ten equal steps; where all eleven labels would
      // collide, every k-th is drawn, and no two drawn labels overlap.
      const tenths = (f: (i: number) => string) => Array.from({ length: 11 }, (_, i) => f(i));
      for (const [id, all] of [
        ['w-019', tenths((i) => (i === 0 ? '0.000e+00' : i === 10 ? '1.000e+00' : `${i}.000e-01`))],
        ['w-020', tenths((i) => `${i * 100}.000`)],
        ['w-022', tenths((i) => `${i * 10}`)],
        [
          'w-014',
          tenths((i) =>
            i === 5
              ? '0.000e+00'
              : `${i < 5 ? '-' : ''}${i === 0 || i === 10 ? '1.000e+01' : `${Math.abs(i - 5) * 2}.000e+00`}`
          ),
        ],
      ] as const) {
        await expect(node(page, id).locator('.carbon-pv-meter__tick'), `${id} ticks`).toHaveCount(
          11
        );
        const shown = await labels(id);
        expect(shown.length, `${id} labels`).toBeGreaterThan(1);
        expect(everyKth(shown, all), `${id} labels every k-th tick: ${shown.join(' ')}`).toBe(true);
        expect(
          overlapping(await boxesOf(page, id, '.carbon-pv-meter__label')),
          `${id} labels overlap`
        ).toEqual([]);
      }
      // The horizontal tank's exponent labels do not overlap either.
      for (const id of ['w-015', 'w-016', 'w-017', 'w-018'])
        expect(
          overlapping(await boxesOf(page, id, '.carbon-pv-tank__scale span')),
          `${id} labels overlap`
        ).toEqual([]);
      expect(await labels('w-021'), 'w-021 scale off').toEqual([]);
      await expect(node(page, 'w-021').locator('.carbon-pv-meter__tick')).toHaveCount(0);
      expect(await labels('w-022'), 'w-022 %d').toEqual(['0', '20', '40', '60', '80', '100']);
      // The labels are drawn in the meter's foreground colour.
      await expect(node(page, 'w-019').locator('.carbon-pv-meter__label').first()).toHaveAttribute(
        'fill',
        '#ffff00'
      );
      // Every drawn label lies inside its widget's box, none cut at the edge.
      for (const [id, selector] of [
        ['w-014', '.carbon-pv-meter__label'],
        ['w-017', '.carbon-pv-tank__scale span'],
        ['w-019', '.carbon-pv-meter__label'],
        ['w-020', '.carbon-pv-meter__label'],
      ] as const) {
        const box = (await node(page, id).boundingBox())!;
        const boxes = await boxesOf(page, id, selector);
        expect(boxes.length, `${id} labels`).toBeGreaterThan(0);
        const outside = boxes
          .map((b, i) => ({ ...b, i }))
          .filter(
            (b) =>
              b.left < box.x - 0.5 ||
              b.top < box.y - 0.5 ||
              b.right > box.x + box.width + 0.5 ||
              b.bottom > box.y + box.height + 0.5
          )
          .map((b) => `${b.i}`);
        expect(outside, `${id} labels outside its box`).toEqual([]);
      }
      await save(page, mode, 'meter-scale', ['w-014', 'w-017', 'w-019', 'w-020', 'w-021', 'w-022']);
    });

    if (mode === 'dark')
      test('the caQtDM window colour, its black labels and its hover stay light', async ({
        page,
      }) => {
        await showHoverDetails(page);
        await open(page, mode);
        const root = page.locator('[data-testid="screen-root"]').first();
        await expect(root).toHaveCSS('background-color', 'rgb(239, 239, 239)');
        const shot = await snap(page);
        await expectColour(shot, root, 0.99, 0.99, [239, 239, 239], 'the window colour');
        // The default-black labels stay black on it.
        for (const [id, text] of [
          ['w-008', 'Up'],
          ['w-042', 'Bordered'],
        ] as const)
          await expect(node(page, id).getByText(text)).toHaveCSS('color', 'rgb(0, 0, 0)');
        // The hover chip of a caQtDM widget draws in the screen's light mode.
        await node(page, 'w-009').hover();
        const chip = page.locator('[data-canopy-hover-label]').first();
        await expect(chip).toBeVisible();
        await expect(chip).toHaveAttribute('data-theme', 'light');
        // It takes the light scheme's Background, not the dark one the viewer uses.
        const config = (await (await page.request.get(`${PREFIX}config.json`)).json()) as {
          colorScheme: { roles: string[]; light: string[] };
        };
        const hex = config.colorScheme.light[config.colorScheme.roles.indexOf('Background')]!;
        const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
        await expect(chip).toHaveCSS('background-color', `rgb(${n(1)}, ${n(3)}, ${n(5)})`);
        await save(page, mode, 'canvas', ['w-008', 'w-009', 'w-014', 'w-042']);
      });

    test('the strip chart draws its surround around the plot area', async ({ page }) => {
      await open(page, mode);
      const strip = node(page, 'w-023');
      await expect(strip.locator('svg').first()).toBeVisible();
      const shot = await snap(page);
      await expectColour(shot, strip, 0.01, 0.02, [0, 0, 80], 'surround, top left');
      await expectColour(shot, strip, 0.99, 0.5, [0, 0, 80], 'surround, right of the plot');
      await expectColour(shot, strip, 0.6, 0.3, WHITE, 'plot area');
      await save(page, mode, 'strip-surround', ['w-023']);
    });

    test('formatted texts in the fixed-width face', async ({ page }) => {
      await open(page, mode);
      for (const [id, text] of [
        ['w-024', '3.14'], // decimal, precision 2
        ['w-025', '1.23e+04'], // exponential
        ['w-026', '12.3e+03'], // engineering (exact text below)
        ['w-027', '1.23e+04'], // compact, past 1e4
        ['w-028', '42.50'], // string format over a number
        ['w-029', '42'], // %lld
        ['w-030', '-7'], // %lld, negative
        ['w-031', '42'], // %llu
        ['w-032', '0xff'], // 0x%llx
        ['w-033', 'O10'], // O%llo
        ['w-034', '2'], // %.0f
        ['w-035', '-0'], // %.0f of -0.4, as C prints it
        ['w-036', '100000000000000000000'], // %.0f of 1e20, never exponential
        ['w-037', 'pos 1.235 mm'], // text around the conversion
        ['w-038', '1.23E+00'], // %.2E
        ['w-039', '1.23'],
        ['w-040', '1.23'],
        ['w-041', 'ready'],
      ] as const)
        await expect(node(page, id), id).toHaveText(text);
      // Engineering as caLineEdit writes it: a leading space, kept on screen.
      const engineering = node(page, 'w-026').locator('.carbon-pv-display__value');
      expect(await engineering.textContent()).toBe(' 12.3e+03');
      await expect(engineering).toHaveCSS('white-space', 'pre');
      // The fixed-width face: every readout is monospaced, the plain label is not.
      const widths = (locator: Locator) =>
        locator.evaluate((el) => {
          const ctx = document.createElement('canvas').getContext('2d')!;
          const style = getComputedStyle(el);
          ctx.font = `${style.fontSize} ${style.fontFamily}`;
          return [ctx.measureText('iiiiii').width, ctx.measureText('MMMMMM').width];
        });
      for (const id of ['w-009', 'w-024', 'w-029', 'w-037', 'w-041']) {
        const [narrow, wide] = await widths(node(page, id).locator('.carbon-pv-display__value'));
        expect(narrow, `${id} is fixed width`).toBeCloseTo(wide!, 1);
      }
      const [narrow, wide] = await widths(
        node(page, 'w-042').locator('span:not([data-outline-resting])')
      );
      expect(narrow, 'w-042 (no face) is proportional').toBeLessThan(wide! * 0.8);
      // w-041 sits at the top of its box.
      const box = (await node(page, 'w-041').boundingBox())!;
      const text = (await node(page, 'w-041').locator('.carbon-pv-display__value').boundingBox())!;
      expect(text.y - box.y, 'w-041 aligned to the top').toBeLessThan(box.height / 4);
      await save(page, mode, 'formatted-texts', ['w-024', 'w-036', 'w-037', 'w-041']);
    });

    test('%.0f of a halfway value rounds to even, as C prints it', async ({ page }) => {
      // caQtDM's sprintf breaks an exact halfway value to the even digit.
      await open(page, mode, (t) => {
        t['SF:VALUE10']!.value = 2.5;
      });
      await expect(node(page, 'w-034')).toHaveText('2', { timeout: 3000 });
    });

    test('the vertical tanks draw their bar beside the scale', async ({ page }) => {
      // caThermo draws its pipe beside the scale, two fifths of the box less
      // 4 px across (8 px at 30 px), however wide the scale labels are.
      await open(page, mode);
      for (const id of ['w-015', 'w-016'])
        expect((await body(page, id).boundingBox())?.width ?? 0, `${id} bar width`).toBeGreaterThan(
          4
        );
      const shot = await snap(page);
      // w-015 vertical: 3 of 0..10 from the bottom, in its own black (MAJOR, not alarm sensitive).
      await expectColour(shot, body(page, 'w-015'), 0.5, 0.85, BLACK, 'w-015 bottom 30%');
      await expectColour(shot, body(page, 'w-015'), 0.5, 0.5, EMPTY, 'w-015 above the value');
      // w-016 marker, reversed, alarm sensitive, MAJOR: a red mark 30% from the top.
      await expectColour(shot, body(page, 'w-016'), 0.5, 0.3, RED, 'w-016 MAJOR marker');
      await expectColour(shot, body(page, 'w-016'), 0.5, 0.6, EMPTY, 'w-016 below the mark');
    });

    test('an outset outline is drawn around the readout', async ({ page }) => {
      // w-039's outset outline is a layer over the readout, so its white
      // face does not hide it.
      await open(page, mode);
      const shot = await snap(page);
      await expectColour(shot, node(page, 'w-039'), 0.5, 0.03, [127, 0, 0], 'w-039 top edge');
      await expectColour(
        shot,
        node(page, 'w-039'),
        0.5,
        0.97,
        [255, 127, 127],
        'w-039 bottom edge'
      );
    });

    test('outline styles and frame widths', async ({ page }) => {
      await open(page, mode);
      // Solid outlines: w-008 black 1 px, w-042 blue 2 px.
      // A layer drawn over the widget, so the widget's own face never hides it.
      const resting = (id: string) => node(page, id).locator(':scope > [data-outline-resting]');
      await expect(resting('w-008')).toHaveCSS('outline', 'rgb(0, 0, 0) solid 1px');
      await expect(resting('w-042')).toHaveCSS('outline', 'rgb(0, 0, 255) solid 2px');
      const shot = await snap(page);
      await expectColour(shot, node(page, 'w-042'), 0.5, 0.03, BLUE, 'w-042 top edge');
      // w-039 outset, red, 2 px: dark above and left, light below and right.
      await expect(node(page, 'w-039').locator(':scope > [data-outline-outset]')).toHaveCSS(
        'box-shadow',
        'rgb(127, 0, 0) 2px 2px 0px 0px inset, rgb(255, 127, 127) -2px -2px 0px 0px inset'
      );
      // Frame widths: what each frame shape draws for its lineWidth and midLineWidth.
      const width = (id: string) =>
        node(page, id)
          .locator('[data-frame-shape]')
          .evaluate((el) => {
            let total = 0;
            for (let e: Element | null = el; e; e = e.firstElementChild) {
              const s = getComputedStyle(e);
              total += parseFloat(s.borderTopWidth) + parseFloat(s.paddingTop);
            }
            return total;
          });
      expect(await width('w-043'), 'w-043 panel, lineWidth 3').toBe(3);
      expect(await width('w-044'), 'w-044 styled panel: the style draws 1 px').toBe(1);
      expect(await width('w-045'), 'w-045 win panel: always 2 px').toBe(2);
      expect(await width('w-046'), 'w-046 box: 2 + mid 2 + 2').toBe(6);
      await expect(node(page, 'w-047').locator('[data-frame-shape]')).toHaveCSS('height', '2px');
      await expectColour(shot, node(page, 'w-043'), 0.5, 0.5, [200, 200, 255], 'w-043 fill');
      await save(page, mode, 'outlines', ['w-008', 'w-039', 'w-040', 'w-042']);
      await save(page, mode, 'frames', ['w-043', 'w-044', 'w-045', 'w-046', 'w-047']);
      await save(page, mode, 'screen', ['w-001']);
    });
  });
}
