// Where the dashed cue of a lost channel lies on caQtDM's scale widgets
// (fixtures/drafts/caqtdm-pages, every channel the screen names served
// lost). caQtDM draws no cue; CANOPY's must never strike through a
// neighbour's text, lie on a glyph, or stand so close to one that it reads
// as part of it (a dash beside "-50" reads "50"), and a node that overhangs
// its canvas keeps the cue on all four sides of what is seen (linkCue.tsx).
//
// A failure here is a product defect to report, never an assertion to loosen.

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { installHareMock } from './hostFixture';
import type { MockChannel } from './hostFixture';
import { installManualEngine } from './formulaEngineMock';
import { clickTab, node } from './screenNodes';

test.describe.configure({ timeout: 90_000 });
test.use({ timezoneId: 'UTC' });

const PREFIX = '/x/y/';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const DRAFTS = join(HERE, 'fixtures', 'drafts');
const FOLDER = 'caqtdm-pages';
const SHOTS = process.env.LOST_CUE_SHOTS;

function folderEntries(): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const e of readdirSync(join(DRAFTS, FOLDER), { withFileTypes: true })) {
    if (!e.isFile() || !e.name.endsWith('.screen.json')) continue;
    const rel = relative(DRAFTS, join(DRAFTS, FOLDER, e.name))
      .split('\\')
      .join('/');
    const id = rel.slice(0, -'.screen.json'.length);
    out.push({ id, kind: 'ir', title: id, category: 'drafts', path: rel, schemaVersion: '1.0' });
  }
  return out;
}
const ENTRIES = folderEntries();

const LOST: MockChannel = { connected: false, severity: 'INVALID' };

/** Every channel the screen's nodes name, macros from `macros` filled, each served lost. */
function lostChannels(
  id: string,
  macros: Record<string, string>,
  served: MockChannel = LOST
): Record<string, MockChannel> {
  const text = readFileSync(join(DRAFTS, FOLDER, `${id}.screen.json`), 'utf8');
  const out: Record<string, MockChannel> = {};
  for (const m of text.matchAll(/"(?:pv|pvName|channel[A-Za-z]*)":\s*"([^"]+)"/g)) {
    const name = m[1]!.replace(/\$\{(\w+)\}|\$\((\w+)\)/g, (w, a?: string, b?: string) => {
      const k = (a ?? b)!;
      return macros[k] ?? w;
    });
    out[name] = served;
    out[name.replace(/^[a-z0-9]+:\/\//, '')] = served;
  }
  return out;
}

async function open(
  page: Page,
  id: string,
  macros: Record<string, string> = {},
  more: readonly string[] = [],
  served: MockChannel = LOST,
  theme: 'light' | 'dark' = 'light'
): Promise<void> {
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    await route.fulfill({
      response,
      json: { ...manifest, screens: [...manifest.screens, ...ENTRIES] },
    });
  });
  await installManualEngine(page);
  const channels = lostChannels(id, macros, served);
  for (const name of more) channels[name] = served;
  await installHareMock(page, { channels });
  await page.setViewportSize({ width: 1400, height: 1150 });
  const query = new URLSearchParams({ theme, ...macros }).toString();
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${id}?${query}`);
  await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The node's cue, as drawn (its outline on the outermost pixel). */
async function cueOf(page: Page, id: string): Promise<Rect> {
  const n = node(page, id);
  await expect(n).toHaveAttribute('data-pv-state', /disconnected|partial/);
  const cue = n.locator(':scope > [data-canopy-link-cue]');
  await expect(cue).toHaveCount(1);
  return cue.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  });
}

/** The ink of each text in `selector` under node `id`: across its advance, down its glyphs' own top to bottom. */
async function glyphsOf(
  page: Page,
  id: string,
  selector: string
): Promise<(Rect & { text: string })[]> {
  return node(page, id).evaluate((owner, sel) => {
    const out: { text: string; left: number; top: number; right: number; bottom: number }[] = [];
    for (const el of owner.querySelectorAll(sel)) {
      if (el.closest('[data-node-id]') !== owner) continue;
      const text = el.textContent ?? '';
      if (text.trim() === '') continue;
      let r: DOMRect;
      if (el instanceof SVGTextElement) {
        r = el.getBoundingClientRect();
      } else {
        const range = document.createRange();
        range.selectNodeContents(el);
        r = range.getBoundingClientRect();
      }
      if (r.width === 0) continue;
      // The glyphs' own top and bottom: the em box less the font's ascent
      // and descent beyond them, as the face reports them.
      const s = getComputedStyle(el);
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      const m = ctx.measureText(text);
      const k = r.height / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent);
      const top = r.top + Math.max(0, m.fontBoundingBoxAscent - m.actualBoundingBoxAscent) * k;
      const bottom =
        r.bottom - Math.max(0, m.fontBoundingBoxDescent - m.actualBoundingBoxDescent) * k;
      out.push({ text, left: r.left, top, right: r.right, bottom });
    }
    return out;
  }, selector);
}

/** The box of each element `selector` finds under node `id`, as drawn (no text measured). */
async function drawnOf(
  page: Page,
  id: string,
  selector: string
): Promise<(Rect & { text: string })[]> {
  return node(page, id).evaluate((owner, sel) => {
    const out: { text: string; left: number; top: number; right: number; bottom: number }[] = [];
    for (const el of owner.querySelectorAll(sel)) {
      if (el.closest('[data-node-id]') !== owner) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      out.push({
        text: `.${(el as HTMLElement).className}`,
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
      });
    }
    return out;
  }, selector);
}

/** A tank's scale labels and what it draws but them (ND-111). */
const TANK_LABELS = '.carbon-pv-tank__scale > span';
const TANK_DRAWN =
  '.carbon-pv-tank__body, .carbon-pv-tank__backbone, .carbon-pv-tank__tick, .carbon-pv-tank__medium-tick, .carbon-pv-tank__minor-tick';

/**
 * Every glyph box lies inside the cue with at least one clear pixel between
 * it and the cue's line (the line is the cue box's outermost pixel).
 */
function expectClear(cue: Rect, glyphs: readonly (Rect & { text: string })[], what: string) {
  expect(glyphs.length, `${what}: glyphs found`).toBeGreaterThan(0);
  for (const g of glyphs) {
    const gaps = {
      left: g.left - (cue.left + 1),
      top: g.top - (cue.top + 1),
      right: cue.right - 1 - g.right,
      bottom: cue.bottom - 1 - g.bottom,
    };
    for (const [side, gap] of Object.entries(gaps))
      expect(gap, `${what} '${g.text}' ${side} clear of the cue`).toBeGreaterThanOrEqual(0.99);
  }
}

async function shoot(page: Page, name: string, ids: readonly string[]): Promise<void> {
  if (!SHOTS) return;
  const boxes = await Promise.all(ids.map((id) => node(page, id).boundingBox()));
  const b = boxes.filter((x): x is NonNullable<typeof x> => x !== null);
  const x0 = Math.min(...b.map((r) => r.x)) - 8;
  const y0 = Math.min(...b.map((r) => r.y)) - 8;
  const x1 = Math.max(...b.map((r) => r.x + r.width)) + 8;
  const y1 = Math.max(...b.map((r) => r.y + r.height)) + 8;
  await page.screenshot({
    path: join(SHOTS, `${name}.png`),
    clip: { x: Math.max(0, x0), y: Math.max(0, y0), width: x1 - x0, height: y1 - y0 },
  });
}

test.describe('the lost cue never meets a glyph', () => {
  test('a circular gauge: the cue keeps clear of the caption above it (tests w-247, w-253)', async ({
    page,
  }) => {
    await open(page, 'tests');
    await clickTab(page, 'w-002', 1);
    await clickTab(page, 'w-216', 2);
    const cue = await cueOf(page, 'w-247');
    const caption = await glyphsOf(page, 'w-253', '*');
    await shoot(page, 'tests-w-247-caption', ['w-247', 'w-253']);
    expect(caption.length).toBeGreaterThan(0);
    for (const c of caption) {
      expect(
        c.bottom <= cue.top - 1 || c.top >= cue.bottom + 1,
        `caption '${c.text}' (${c.top}..${c.bottom}) apart from the cue (${cue.top}..${cue.bottom})`
      ).toBe(true);
    }
    for (const id of ['w-245', 'w-246', 'w-247']) {
      expectClear(await cueOf(page, id), await glyphsOf(page, id, 'text'), `${id} labels`);
    }
    await shoot(page, 'tests-w-245-247', ['w-245', 'w-246', 'w-247']);
  });

  test('a vertical linear gauge: the cue is clear of its right-aligned labels (tests w-232)', async ({
    page,
  }) => {
    await open(page, 'tests');
    await clickTab(page, 'w-002', 1);
    await clickTab(page, 'w-216', 1);
    for (const id of ['w-232', 'w-234', 'w-235', 'w-239']) {
      expectClear(await cueOf(page, id), await glyphsOf(page, id, 'text'), `${id} labels`);
    }
    await shoot(page, 'tests-w-232-239', ['w-232', 'w-234', 'w-235', 'w-239']);
  });

  test('a slider: the cue is clear of the end label "-50" (tests w-788)', async ({ page }) => {
    await open(page, 'tests');
    await clickTab(page, 'w-002', 2);
    await clickTab(page, 'w-516', 7);
    expectClear(
      await cueOf(page, 'w-788'),
      await glyphsOf(page, 'w-788', '.carbon-pv-slider__scale-label'),
      'w-788 labels'
    );
    await shoot(page, 'tests-w-788', ['w-788']);
  });

  // QwtThermo runs its end labels to the widget's edge (cathermo.cpp:257-293).
  for (const theme of ['light', 'dark'] as const) {
    test(`caThermo tanks: labels and pipe clear of the cue (status-fidelity w-015, w-017, w-018; ${theme})`, async ({
      page,
    }) => {
      await open(page, 'status-fidelity', { P: 'SF' }, [], LOST, theme);
      // w-015's labels do not fit beside its pipe: it draws none.
      for (const id of ['w-015', 'w-017', 'w-018']) {
        const cue = await cueOf(page, id);
        const labels = await glyphsOf(page, id, TANK_LABELS);
        if (id === 'w-015') expect(labels).toEqual([]);
        else expectClear(cue, labels, `${id} labels`);
        expectClear(cue, await drawnOf(page, id, TANK_DRAWN), `${id} drawn`);
      }
      await shoot(page, `status-fidelity-tanks-${theme}`, ['w-015', 'w-017', 'w-018']);
    });
  }

  test('caThermo tanks: labels and pipe clear of the cue (tests w-348 … w-372)', async ({
    page,
  }) => {
    await open(page, 'tests');
    await clickTab(page, 'w-002', 1);
    await clickTab(page, 'w-216', 7);
    const ids = [
      'w-348',
      'w-350',
      'w-351',
      'w-352',
      'w-353',
      'w-359',
      'w-360',
      'w-361',
      'w-362',
      'w-372',
    ];
    for (const id of ids) {
      const cue = await cueOf(page, id);
      expectClear(cue, await glyphsOf(page, id, TANK_LABELS), `${id} labels`);
      expectClear(cue, await drawnOf(page, id, TANK_DRAWN), `${id} drawn`);
    }
    await shoot(page, 'tests-tanks', ids);
  });

  test('a slider: the cue is clear of its trough (tests w-788)', async ({ page }) => {
    await open(page, 'tests');
    await clickTab(page, 'w-002', 2);
    await clickTab(page, 'w-516', 7);
    expectClear(
      await cueOf(page, 'w-788'),
      await drawnOf(page, 'w-788', '.carbon-pv-slider__trough'),
      'w-788 trough'
    );
    await shoot(page, 'tests-w-788-trough', ['w-788']);
  });

  test('gauges on status-fidelity and gauges-formats: labels clear of the cue', async ({
    page,
  }) => {
    await open(page, 'status-fidelity', { P: 'SF' });
    for (const id of ['w-010', 'w-011', 'w-013', 'w-014']) {
      expectClear(await cueOf(page, id), await glyphsOf(page, id, 'text'), `${id} labels`);
    }
    await shoot(page, 'status-fidelity-gauges', ['w-010', 'w-011', 'w-013', 'w-014']);
  });

  test('a node that overhangs its canvas keeps its cue whole (bpminclude_child1, its tank)', async ({
    page,
  }) => {
    // The include's channel is the unfilled macro as the page names it.
    await open(page, 'bpminclude_child1', {}, ['${PV1}', '$(PV1)']);
    // The tank of the included bpmsingle (its w-002, at (-1, -2) on the canvas).
    const tank = page.locator('[data-node-id="w-002"][data-pv]').first();
    await expect(tank).toHaveAttribute('data-pv-state', /disconnected|partial/);
    const cue = await tank.locator(':scope > [data-canopy-link-cue]').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });
    const canvas = await node(page, 'w-001').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });
    await shoot(page, 'bpminclude_child1-w-002', ['w-001']);
    expect(cue.left, 'left side seen').toBeGreaterThanOrEqual(canvas.left);
    expect(cue.top, 'top side seen').toBeGreaterThanOrEqual(canvas.top);
    expect(cue.right, 'right side seen').toBeLessThanOrEqual(canvas.right);
    expect(cue.bottom, 'bottom side seen').toBeLessThanOrEqual(canvas.bottom);
  });
});

test.describe("a horizontal caLinearGauge's REF", () => {
  // caQtDM draws REF at 3 pt, its baseline 5 units above the scale edge, just
  // under the labels' band (0..8 units, AlignBottom; cagauge.cpp:299-323,
  // 354-397). Ours is floored at 8 px (ND-64) and must still keep a clear
  // pixel from every label.
  test('REF keeps a clear pixel from the labels (status-fidelity w-010, w-011, w-013)', async ({
    page,
  }) => {
    await open(page, 'status-fidelity', { P: 'SF' });
    for (const id of ['w-010', 'w-011', 'w-013']) {
      const ref = await drawnOf(page, id, REF_GLYPHS);
      const labels = await glyphsOf(page, id, '.carbon-pv-tank__label');
      expect(ref, `${id} REF`).toHaveLength(1);
      const r = ref[0]!;
      for (const l of labels) {
        const apart =
          l.right + 1 <= r.left ||
          r.right + 1 <= l.left ||
          l.bottom + 1 <= r.top ||
          r.bottom + 1 <= l.top;
        expect(
          apart,
          `${id} REF (${r.left}..${r.right}, ${r.top}..${r.bottom}) apart from '${l.text}' (${l.left}..${l.right}, ${l.top}..${l.bottom})`
        ).toBe(true);
      }
    }
    await shoot(page, 'status-fidelity-ref', ['w-010', 'w-011', 'w-013']);
  });

  // caQtDM's REF stands over its marker (cagauge.cpp:316-318); ours, floored
  // at 8 px, stands beside it where it cannot: never over it.
  test('REF and its marker keep a clear pixel (status-fidelity w-010, w-011, w-013)', async ({
    page,
  }) => {
    await open(page, 'status-fidelity', { P: 'SF' });
    for (const id of ['w-010', 'w-011', 'w-013']) {
      const ref = await drawnOf(page, id, REF_GLYPHS);
      expect(ref, `${id} REF`).toHaveLength(1);
      const r = ref[0]!;
      // The marker with its 1 px stroke.
      const m = await node(page, id)
        .locator('.carbon-pv-tank__reference polygon')
        .evaluate((el) => {
          const b = el.getBoundingClientRect();
          return {
            left: b.left - 0.5,
            top: b.top - 0.5,
            right: b.right + 0.5,
            bottom: b.bottom + 0.5,
          };
        });
      const apart =
        m.right + 1 <= r.left ||
        r.right + 1 <= m.left ||
        m.bottom + 1 <= r.top ||
        r.bottom + 1 <= m.top;
      expect(
        apart,
        `${id} REF (${r.left}..${r.right}, ${r.top}..${r.bottom}) apart from its marker (${m.left}..${m.right}, ${m.top}..${m.bottom})`
      ).toBe(true);
    }
  });
});

/** REF in pixel capitals (ND-64). */
const REF_GLYPHS = '.carbon-pv-tank__reference .carbon-pv-tank__ref-glyphs';

/** sRGB relative luminance. */
function luminance([r, g, b]: readonly number[]): number {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
}

/**
 * REF's lit pixels as drawn at actual size (one screen pixel one picture
 * pixel), and the picture round them: each lit pixel's colour, the
 * background (the commonest colour round REF), and every pixel next to a
 * lit one that is not lit.
 */
async function refAtActualSize(page: Page, id: string) {
  const lit = await node(page, id)
    .locator(REF_GLYPHS)
    .evaluate((el) => {
      const m = (el as SVGGraphicsElement).getScreenCTM()!;
      return {
        scale: m.a,
        at: [...(el.getAttribute('d') ?? '').matchAll(/M(-?[\d.]+) (-?[\d.]+)h1v1h-1z/g)].map(
          (c) => [Math.round(m.e + Number(c[1])), Math.round(m.f + Number(c[2]))] as const
        ),
      };
    });
  expect(lit.scale, `${id} at actual size`).toBe(1);
  expect(lit.at.length, `${id} lit pixels`).toBeGreaterThan(0);
  const x0 = Math.min(...lit.at.map(([x]) => x)) - 3;
  const y0 = Math.min(...lit.at.map(([, y]) => y)) - 3;
  const w = Math.max(...lit.at.map(([x]) => x)) + 4 - x0;
  const h = Math.max(...lit.at.map(([, y]) => y)) + 4 - y0;
  const png = await page.screenshot({ clip: { x: x0, y: y0, width: w, height: h } });
  const data = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    return Array.from(g.getImageData(0, 0, img.width, img.height).data);
  }, png.toString('base64'));
  const at = (x: number, y: number) => {
    const i = ((y - y0) * w + (x - x0)) * 4;
    return [data[i]!, data[i + 1]!, data[i + 2]!] as const;
  };
  const counts = new Map<string, number>();
  for (let i = 0; i < data.length; i += 4) {
    const k = `${data[i]},${data[i + 1]},${data[i + 2]}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const background = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])[0]![0]
    .split(',')
    .map(Number);
  const isLit = new Set(lit.at.map(([x, y]) => `${x},${y}`));
  const ring = new Map<string, readonly number[]>();
  for (const [x, y] of lit.at)
    for (let dx = -1; dx <= 1; dx += 1)
      for (let dy = -1; dy <= 1; dy += 1)
        if (!isLit.has(`${x + dx},${y + dy}`)) ring.set(`${x + dx},${y + dy}`, at(x + dx, y + dy));
  return { lit: lit.at.map(([x, y]) => ({ x, y, rgb: at(x, y) })), background, ring };
}

test.describe("a caLinearGauge's REF at actual size", () => {
  // caQtDM draws REF in Qt::red after the ticks (cagauge.cpp:306-308, 323).
  // At 8 px a face's 1 px strokes fall between pixels and antialias to pink
  // (246,127,127: 2.3:1 on #efefef). Taken as the rendered check takes its
  // pictures: one screen pixel one picture pixel.
  const screens: readonly [string, Record<string, string>, readonly string[]][] = [
    ['status-fidelity', { P: 'SF' }, ['w-010', 'w-011', 'w-013']],
    ['gauges-value-peak', {}, ['w-017']],
    ['gauges-formats', {}, ['w-007', 'w-008', 'w-009']],
  ];
  for (const [screen, macros, ids] of screens)
    test(`REF reads solid red, no tick pixel next to it (${screen} ${ids.join(', ')})`, async ({
      page,
    }) => {
      await open(page, screen, { ...macros, _canopyZoom: '100' });
      for (const id of ids) {
        const { lit, background, ring } = await refAtActualSize(page, id);
        const bg = luminance(background);
        for (const p of lit) {
          const l = luminance(p.rgb);
          const contrast = (Math.max(l, bg) + 0.05) / (Math.min(l, bg) + 0.05);
          expect(
            contrast,
            `${id} REF pixel ${p.x},${p.y} (${p.rgb.join(',')}) on ${background.join(',')}`
          ).toBeGreaterThanOrEqual(3);
        }
        for (const [where, rgb] of ring)
          expect(
            Math.max(...rgb.map((c, i) => Math.abs(c - background[i]!))),
            `${id} the pixel ${where} next to REF (${rgb.join(',')}) is clear`
          ).toBeLessThanOrEqual(8);
      }
      await shoot(page, `${screen}-ref-actual-size`, ids);
    });
});

test.describe("a circular gauge's needle", () => {
  // caCircularGauge paints the needle, then the value box, then the scale and
  // its labels (paintEvent, cagauge.cpp:492-509): the box's frame and every
  // label lie over the needle, never under it.
  test('lies under the value box and the start label (tests w-245, w-246 at 0)', async ({
    page,
  }) => {
    await open(page, 'tests', {}, [], { connected: true, value: 0 });
    await clickTab(page, 'w-002', 1);
    await clickTab(page, 'w-216', 2);
    for (const id of ['w-245', 'w-246']) {
      const seen = await node(page, id).evaluate((el) => {
        const top = (x: number, y: number) =>
          document.elementFromPoint(x, y)?.getAttribute('class');
        const box = el.querySelector('.carbon-pv-meter__value-box')!.getBoundingClientRect();
        const edge: string[] = [];
        for (let x = Math.ceil(box.left + 1); x < box.right - 1; x++)
          edge.push(`${top(x, box.top + 0.5)}`);
        const label = el.querySelector('.carbon-pv-meter__label')!;
        const r = label.getBoundingClientRect();
        return {
          needle: el.querySelector('.carbon-pv-meter__needle') !== null,
          edge: [...new Set(edge)],
          label: label.textContent,
          atLabel: top((r.left + r.right) / 2, (r.top + r.bottom) / 2),
        };
      });
      expect(seen.needle, `${id} draws its needle`).toBe(true);
      expect(seen.edge, `${id} value box frame on top along its edge`).toEqual([
        'carbon-pv-meter__value-box',
      ]);
      expect(seen.label).toBe('0');
      expect(seen.atLabel, `${id} start label on top`).toBe('carbon-pv-meter__label');
    }
    await shoot(page, 'tests-w-245-246-needle', ['w-245', 'w-246']);
  });
});

/**
 * What is seen of node `id`: its box cut by every ancestor up to the screen's
 * root that does not let its content overflow (a fixed clip, a scroll area's
 * viewport).
 */
async function seenOf(page: Page, id: string): Promise<Rect> {
  return node(page, id).evaluate((el) => {
    const r = el.getBoundingClientRect();
    let { left, top, right, bottom } = r;
    for (let up = el.parentElement; up !== null; up = up.parentElement) {
      const s = getComputedStyle(up);
      const a = up.getBoundingClientRect();
      // The screen may be scaled: client sizes are in its own pixels.
      const kx = up.offsetWidth > 0 ? a.width / up.offsetWidth : 1;
      const ky = up.offsetHeight > 0 ? a.height / up.offsetHeight : 1;
      if (s.overflowX !== 'visible') {
        left = Math.max(left, a.left + up.clientLeft * kx);
        right = Math.min(right, a.left + (up.clientLeft + up.clientWidth) * kx);
      }
      if (s.overflowY !== 'visible') {
        top = Math.max(top, a.top + up.clientTop * ky);
        bottom = Math.min(bottom, a.top + (up.clientTop + up.clientHeight) * ky);
      }
      if (up.matches('[data-testid="screen-root"]')) break;
    }
    return { left, top, right, bottom };
  });
}

/** Scrolls the viewport of scroll area `id` to its end on both axes, as a press on its bars does. */
async function scrollAreaToEnd(page: Page, id: string): Promise<void> {
  const moved = await node(page, id).evaluate((root) => {
    const vp = Array.from(root.querySelectorAll<HTMLElement>('[data-scroll-viewport]')).find(
      (e) => e.closest('[data-node-id]') === root
    );
    if (!vp) return false;
    const was = [vp.scrollLeft, vp.scrollTop];
    vp.scrollTo(vp.scrollWidth, vp.scrollHeight);
    return vp.scrollLeft !== was[0] || vp.scrollTop !== was[1];
  });
  expect(moved, `${id} scrolls`).toBe(true);
  // The scroll event, then a frame to draw it.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
}

test.describe('the lost cue follows what a scroll area shows of its control', () => {
  // caQtDM clips a child at its scroll area's viewport; the cue lies on the
  // edge of what is seen of the control, before and after any scroll.
  for (const [tab, area, id] of [
    [0, 'w-530', 'w-533'],
    [2, 'w-598', 'w-602'],
  ] as const) {
    test(`a control cut by the viewport's edge: the cue on what is seen, scrolled or not (tests ${area} ${id})`, async ({
      page,
    }) => {
      await open(page, 'tests');
      await clickTab(page, 'w-002', 2);
      await clickTab(page, 'w-516', tab);
      const near = (cue: Rect, seen: Rect, when: string) => {
        for (const side of ['left', 'top', 'right', 'bottom'] as const)
          expect(Math.abs(cue[side] - seen[side]), `${id} ${when}: ${side}`).toBeLessThanOrEqual(
            0.75
          );
      };
      near(await cueOf(page, id), await seenOf(page, id), 'before the scroll');
      await scrollAreaToEnd(page, area);
      const seen = await seenOf(page, id);
      expect(seen.bottom - seen.top, `${id} seen after the scroll`).toBeGreaterThan(2);
      near(await cueOf(page, id), seen, 'scrolled to the end');
      await shoot(page, `tests-${id}-scrolled`, [area]);
    });
  }
});
