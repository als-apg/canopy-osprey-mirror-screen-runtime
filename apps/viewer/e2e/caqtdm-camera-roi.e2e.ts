// The ROI drag of the converted caQtDM cameras, against the built
// viewer over the Hare mock (every channel writable unless a test says
// otherwise, `confirmWrites` false unless a test says otherwise) and the PV
// write route:
//
// - tests.ui's `cacamera` writes its all-`loc://` ROI (center-size): seen
//   through the screen's FIGX..FIGH readouts and the FIGXW calc (2 * FIGX),
//   never as a PUT (the positive control);
// - CameraExpert.ui with a `NAME` macro writes its four CURSOR channels
//   (upper-left-lower-right) in all four drag directions; with the gate not
//   asking, at least one valid intermediate PUT per moving channel and the last
//   PUT per channel the release rectangle (the SDK coalesces, so
//   intermediates are never counted exactly);
// - with the gate asking, nothing during the drag and one run on release: one
//   dialog, four PUTs on confirm, none on decline;
// - an 8-bit mono frame served on a CHAR (`charArray`) channel draws, and
//   `data-frames-drawn` steps with each new frame;
// - camera.ui's and softImage.ui's `cacamera` (point) and `cacamera_2`
//   (simple view), tests.ui's `cacamera_2` and `cacamera_3`, and both tests.ui
//   caScan2Ds write nothing. Each is first shown a drawn `live-image`, after
//   the same drag wrote on tests.ui's `cacamera`; each widget's
//   `roiWriteChannels` is read from the converted fixture and observed by
//   scheme (a `loc://` channel through the screen's readouts, a CA channel by
//   zero PUTs), next to the observation of the channels the caQtDM source
//   names for it (the soft FIGX..FIGH on camera.ui and softImage.ui,
//   `roi:x;roi:y;roi:w;roi:h` for tests.ui's `cascan2d`, tests.ui:12196-12197);
// - both writers fail closed under an unanswered `enabled` or
//   `visible` rule: under `enabled` the image area is inert with the
//   formula-service reason, under `visible` the node is an outline only
//   (ND-106); the node's no-state cue is dashed, and the drag writes nothing.
//
// Channel data is stated per test. The mock never echoes a write.
//
// A failure here is a product defect to report, never an assertion to loosen.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute } from './hostFixture';
import type { MachineSocket, MockChannel, PvWrites } from './hostFixture';
import { installManualEngine } from './formulaEngineMock';
import { cueOutline, expectVisibilityOutline } from './cue';
import { countIssuedWrites, settle } from './issuedWrites';
import { clickTab, node } from './screenNodes';

test.describe.configure({ timeout: 90_000 });

const PREFIX = '/x/y/';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const FOLDER = 'caqtdm-pages';

/** The pv a rule added at load reads (the engine never answers it). */
const GATE = 'FX:GATE';
const UNANSWERED = /formula service/;

// --- screens -------------------------------------------------------------------

type IrNode = {
  id: string;
  type?: string;
  rules?: object[];
  children?: IrNode[];
  props?: Record<string, unknown>;
};
type Screen = { root: IrNode };

/** A converted screen of the folder, with the URL query it is opened with. */
type ScreenSource = { id: string; query: string; json: () => Screen };

const fixture = (id: string, query = ''): ScreenSource => ({
  id,
  query,
  json: () =>
    JSON.parse(
      readFileSync(join(HERE, 'fixtures', 'drafts', FOLDER, `${id}.screen.json`), 'utf8')
    ) as Screen,
});

/** The macro CameraExpert.ui is opened with: its channels are `CAM:…`. */
const NAME = 'CAM';
const TESTS = fixture('tests');
const EXPERT = fixture('CameraExpert', `?NAME=${NAME}`);
const CAMERA = fixture('camera');
const SOFT_IMAGE = fixture('softImage');
const SOURCES = [TESTS, EXPERT, CAMERA, SOFT_IMAGE];

function findNode(root: IrNode, id: string): IrNode | null {
  if (root.id === id) return root;
  for (const child of root.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

/** A node's props as the converted fixture holds them. */
function fixtureProps(source: ScreenSource, id: string): Record<string, unknown> {
  const n = findNode(source.json().root, id);
  if (!n) throw new Error(`${source.id}: no node ${id}`);
  return n.props ?? {};
}

/** A rule added to one node at load, held unanswered by the manual engine. */
type Rule = { node: string; target: 'enabled' | 'visible' };

function withRule(screen: Screen, rule?: Rule): Screen {
  if (!rule) return screen;
  const n = findNode(screen.root, rule.node);
  if (!n) throw new Error(`no node ${rule.node}`);
  n.rules = [
    ...(n.rules ?? []),
    {
      id: 'r-e2e',
      name: 'gate',
      targetProperty: rule.target,
      pvs: [{ name: GATE, trigger: true }],
      conditions: [{ expression: '{0} == 1', value: true }],
      default: false,
    },
  ];
  return screen;
}

/** Adds the folder's screens to the drafts manifest (the folder is not in it). */
async function routeManifest(page: Page): Promise<void> {
  const entries = SOURCES.map(({ id }) => ({
    id: `${FOLDER}/${id}`,
    kind: 'ir',
    title: `${FOLDER}/${id}`,
    category: 'drafts',
    path: `${FOLDER}/${id}.screen.json`,
    schemaVersion: '1.0',
  }));
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    await route.fulfill({
      response,
      json: { ...manifest, screens: [...manifest.screens, ...entries] },
    });
  });
}

interface Opened {
  puts: PvWrites;
  socket: MachineSocket;
}

interface OpenOptions {
  channels?: Record<string, MockChannel>;
  confirmWrites?: boolean;
  rule?: Rule;
  /** The viewer's display mode: 100% (default here) or fit width (the viewer's default). */
  zoom?: 'actual' | 'width';
}

/** The workspace's display mode record (ZoomContext, storageKey under the /x/y mount). */
const ZOOM_MODE_KEY = 'canopy-viewer:zoom-mode:/x/y';

/** Opens the viewer at 100% ("actual"): one CSS pixel per screen pixel. */
async function actualSize(page: Page): Promise<void> {
  await page.addInitScript((key) => localStorage.setItem(key, 'actual'), ZOOM_MODE_KEY);
}

/** Loads (or reloads) `source`, with `rule` added. */
async function load(page: Page, source: ScreenSource, rule?: Rule): Promise<void> {
  const glob = `**/${FOLDER}/${source.id}.screen.json*`;
  await page.unroute(glob);
  const json = withRule(source.json(), rule);
  await page.route(glob, (route) => route.fulfill({ json }));
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${source.id}${source.query}`);
  await expect(page.getByTestId('screen-root').first()).toBeVisible();
}

async function open(page: Page, source: ScreenSource, opts: OpenOptions = {}): Promise<Opened> {
  await routeManifest(page);
  if ((opts.zoom ?? 'actual') === 'actual') await actualSize(page);
  await installManualEngine(page);
  const socket = await installHareMock(page, {
    channels: { ...CHANNELS, ...(opts.channels ?? {}) },
    writableByDefault: true,
    confirmWrites: opts.confirmWrites ?? false,
  });
  const puts = await installPvWriteRoute(page);
  countIssuedWrites(page);
  // CameraExpert.ui is 1403 x 1077: its camera sits low on the screen.
  await page.setViewportSize({ width: 1600, height: 1200 });
  await load(page, source, opts.rule);
  return { puts, socket };
}

// --- channels -------------------------------------------------------------------

/** A frame of `length` samples, element 0 = `seq`, the rest a 0..255 ramp. */
const frame = (length: number, seq = 0): number[] =>
  Array.from({ length }, (_, i) => (i === 0 ? seq : i % 256));

// tests.ui's `cacamera` (w-425) is 646 x 536 with fit: its image area is
// 582 x 510, so a 97 x 85 frame is drawn at scale 6.
const TESTS_W = 97;
const TESTS_H = 85;
// CameraExpert's camera has no fit: drawn at the zoom slider's scale 1.
const EXPERT_W = 200;
const EXPERT_H = 150;
// softImage.ui: rgb1 (3 samples a pixel) and yuv422 (2) frames.
const SOFT_W = 64;
const SOFT_H = 48;
// tests.ui's caScan2Ds: 8 points a row, 6 rows.
const SCAN_W = 8;
const SCAN_H = 6;

const cam = (suffix: string) => `${NAME}:${suffix}`;
const CURSORS = [cam('CURSORX1'), cam('CURSORY1'), cam('CURSORX2'), cam('CURSORY2')] as const;

const CHANNELS: Record<string, MockChannel> = {
  [GATE]: { value: 1, writable: false },
  // tests.ui (mono) and camera.ui (rgb1, yuv422): 3 samples a pixel serve all
  // three, a mono frame reading the first width x height.
  'MTEST-CAQTDM-CAMERA:FPICTURE': { value: frame(3 * TESTS_W * TESTS_H) },
  'MTEST-CAQTDM-CAMERA:WIDTH': { value: TESTS_W },
  'MTEST-CAQTDM-CAMERA:HEIGHT': { value: TESTS_H },
  'MTEST-CAQTDM-CAMERA:CAMERA': { value: 0 },
  // CameraExpert.ui (?NAME=CAM): an 8-bit mono frame on a CHAR channel
  [cam('FPICTURE')]: { value: frame(EXPERT_W * EXPERT_H), charArray: true },
  [cam('WIDTH')]: { value: EXPERT_W },
  [cam('HEIGHT')]: { value: EXPERT_H },
  [cam('REGIONX_START')]: { value: 0 },
  [cam('REGIONX_END')]: { value: 0 },
  [cam('REGIONY_START')]: { value: 0 },
  [cam('REGIONY_END')]: { value: 0 },
  ...Object.fromEntries(CURSORS.map((pv) => [pv, { value: 0, precision: 3 }])),
  // softImage.ui
  'ACM:PICTURE': { value: frame(3 * SOFT_W * SOFT_H) },
  'ACM:PICTURE:WIDTH': { value: SOFT_W },
  'ACM:PICTURE:HEIGHT': { value: SOFT_H },
  // tests.ui's caScan2Ds: one row (CPT 0) of a fresh scan (DATA 1)
  'TEST:scan1.D01DA': { value: frame(SCAN_W, 1) },
  'TEST:scan1.D03DA': { value: frame(SCAN_W, 3) },
  'TEST:scan1.NPTS': { value: SCAN_W },
  'TEST:scan2.NPTS': { value: SCAN_H },
  'TEST:scan2.CPT': { value: 0 },
  'TEST:scan2.DATA': { value: 1 },
  // camera.ui's spin boxes, and the list tests.ui's `cascan2d` names
  'roi:x': { value: 0 },
  'roi:y': { value: 0 },
  'roi:w': { value: 0 },
  'roi:h': { value: 0 },
};

/** The ROI list caQtDM's tests.ui gives `cascan2d` (tests.ui:12196-12197). */
const SCAN_SOURCE_ROI = ['roi:x', 'roi:y', 'roi:w', 'roi:h'];

// --- helpers -------------------------------------------------------------------

const image = (page: Page, id: string): Locator =>
  node(page, id).locator('[data-widget="live-image"]');
const area = (page: Page, id: string): Locator =>
  image(page, id).locator('[data-live-image-area]').first();
const canvas = (page: Page, id: string): Locator =>
  image(page, id).locator('[data-live-image-canvas]');
const dialog = (page: Page): Locator => page.getByTestId('canopy-write-dialog');
const confirmButton = (page: Page): Locator => page.getByTestId('canopy-write-confirm');
const declineButton = (page: Page): Locator => page.getByTestId('canopy-write-decline');

/** The values written to `pv`, in order. */
const written = (puts: PvWrites, pv: string): number[] =>
  puts.writes.filter((w) => w.pv === pv).map((w) => Number((w.body as { value: unknown }).value));

/** tests.ui's caCamera page: its second top tab, then the nested tab 13. */
async function cameraTab(page: Page): Promise<void> {
  await clickTab(page, 'w-002', 1);
  await clickTab(page, 'w-216', 13);
}

/** tests.ui's caScan2D page: its second top tab, then the nested tab 14. */
async function scanTab(page: Page): Promise<void> {
  await clickTab(page, 'w-002', 1);
  await clickTab(page, 'w-216', 14);
}

/** The widget is a `live-image` with a frame drawn, not a placeholder. */
/** A pointer drag across the box of `id` from `from` to `to` (fractions of its box). */
async function dragOver(page: Page, id: string, from: [number, number], to: [number, number]) {
  const box = (await node(page, id).boundingBox())!;
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 4 });
  await page.mouse.up();
}

async function expectDrawn(page: Page, id: string): Promise<void> {
  const root = image(page, id);
  await expect(root).toBeVisible();
  await expect(root).toHaveAttribute('data-frame', 'image');
  await expect
    .poll(async () => Number(await root.getAttribute('data-frames-drawn')), `${id} draws`)
    .toBeGreaterThan(0);
  await expect(canvas(page, id)).toBeVisible();
}

type Point = { x: number; y: number };

/** A drag as drawn: its points in image pixels, press first, release last. */
interface Dragged {
  path: Point[];
  p1: Point;
  p2: Point;
}

interface DragOptions {
  /** Pointer moves between press and release (each followed by a pause). */
  steps?: number;
  /** The pause after each move, ms: above 200 lets the quiet runs fire. */
  pause?: number;
  /** Called while the button is still down, after the last move. */
  held?: () => Promise<void>;
}

/**
 * A left-button drag on widget `id`'s image from `from` to `to`, each a
 * fraction of the drawn image. The points are whole client pixels; their image
 * pixels are the pixel under the pointer: the offset into the drawn canvas
 * scaled by the frame's width over the drawn width.
 */
async function drag(
  page: Page,
  id: string,
  from: [number, number],
  to: [number, number],
  opts: DragOptions = {}
): Promise<Dragged> {
  const steps = opts.steps ?? 4;
  const pause = opts.pause ?? 260;
  const c = canvas(page, id);
  await c.scrollIntoViewIfNeeded();
  const box = (await c.boundingBox())!;
  const size = await c.evaluate((el) => ({
    w: (el as HTMLCanvasElement).width,
    h: (el as HTMLCanvasElement).height,
  }));
  const client = (f: [number, number]) => ({
    x: Math.round(box.x + f[0] * box.width),
    y: Math.round(box.y + f[1] * box.height),
  });
  const toImage = (p: Point): Point => ({
    x: ((p.x - box.x) * size.w) / box.width,
    y: ((p.y - box.y) * size.h) / box.height,
  });
  const a = client(from);
  const b = client(to);
  const path: Point[] = [toImage(a)];
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    const p = {
      x: Math.round(a.x + ((b.x - a.x) * i) / steps),
      y: Math.round(a.y + ((b.y - a.y) * i) / steps),
    };
    await page.mouse.move(p.x, p.y);
    path.push(toImage(p));
    await page.waitForTimeout(pause);
  }
  if (opts.held) await opts.held();
  await page.mouse.up();
  return { path, p1: path[0]!, p2: path.at(-1)! };
}

/** The readout of a pv-label node, as a number. */
async function readout(page: Page, id: string): Promise<number> {
  const text = (await node(page, id).innerText()).trim();
  return Number.parseFloat(text);
}

/** A screen's soft ROI readouts: FIGX, FIGY, FIGW, FIGH, by node id. */
type Readouts = readonly [string, string, string, string];
const TESTS_READOUTS: Readouts = ['w-429', 'w-430', 'w-431', 'w-432'];
/** camera.ui and softImage.ui share the layout and the node ids. */
const CAMERA_READOUTS: Readouts = ['w-010', 'w-004', 'w-008', 'w-017'];
const SOFT_ROI = ['loc://FIGX', 'loc://FIGY', 'loc://FIGW', 'loc://FIGH'];
/**
 * The readouts at 0. They are caCalc widgets, which draw the value at their own
 * precision, 2 unless the .ui sets one (cacalc.cpp:52, 71-78), not at the
 * channel's.
 */
const ZEROS = ['0.00', '0.00', '0.00', '0.00'];

/** The readouts show `values` (to their 2 decimals). */
async function expectReadouts(page: Page, ids: Readouts, values: readonly number[], why: string) {
  for (const [i, id] of ids.entries()) {
    await expect.poll(() => readout(page, id), `${why}: ${id}`).toBeCloseTo(values[i]!, 2);
  }
}

/** The readouts' text, all four. */
const readoutTexts = (page: Page, ids: Readouts) =>
  Promise.all(ids.map(async (id) => (await node(page, id).innerText()).trim()));

/** The center-size values of a drag. */
const centerSize = ({ p1, p2 }: Dragged): number[] => [
  (p1.x + p2.x) / 2,
  (p1.y + p2.y) / 2,
  Math.abs(p2.x - p1.x),
  Math.abs(p2.y - p1.y),
];

/** The upper-left-lower-right values of a drag. */
const ullr = ({ p1, p2 }: Dragged): number[] => [
  Math.min(p1.x, p2.x),
  Math.min(p1.y, p2.y),
  Math.max(p1.x, p2.x),
  Math.max(p1.y, p2.y),
];

const TESTS_CAMERA = 'w-425';
const EXPERT_CAMERA = 'w-175';

/**
 * The positive control: tests.ui open on its caCamera page, a drag on
 * `cacamera` moves FIGX..FIGH and FIGXW (2 * FIGX) away from 0.
 */
async function testsWrites(page: Page): Promise<Dragged> {
  await cameraTab(page);
  await expectDrawn(page, TESTS_CAMERA);
  expect(await readoutTexts(page, TESTS_READOUTS)).toEqual(ZEROS);
  const d = await drag(page, TESTS_CAMERA, [0.2, 0.25], [0.7, 0.8]);
  const values = centerSize(d);
  await expectReadouts(page, TESTS_READOUTS, values, 'the drag writes the soft ROI');
  await expect
    .poll(() => readout(page, 'w-433'), 'FIGXW = 2 * FIGX')
    .toBeCloseTo(2 * values[0]!, 2);
  return d;
}

// --- the writers ------------------------------------------------------------------

test.describe('ROI writers', () => {
  test('tests.ui cacamera writes its loc:// ROI, seen in the FIGX..FIGH readouts', async ({
    page,
  }) => {
    const { puts } = await open(page, TESTS);
    await testsWrites(page);
    // An all-soft ROI never asks and never PUTs (useGatedWrites).
    await settle(page, puts);
    expect(puts.count, 'a loc:// ROI is no PUT').toBe(0);
    await expect(dialog(page)).toHaveCount(0);

    // A second drag replaces the rectangle.
    const again = await drag(page, TESTS_CAMERA, [0.9, 0.1], [0.4, 0.6]);
    await expectReadouts(page, TESTS_READOUTS, centerSize(again), 'a second drag');
  });

  // On a zoomed screen (fit width, the viewer's default, here a CSS scale of
  // about 1.2) the ROI written is still the image pixel under the pointer: the
  // widget maps the pointer by the canvas's rendered size, which carries the
  // viewer's zoom. Every other test but the confirmed drag's runs at 100%.
  test('the ROI written on a zoomed screen is the image pixel under the pointer', async ({
    page,
  }) => {
    await open(page, TESTS, { zoom: 'width' });
    await cameraTab(page);
    await expectDrawn(page, TESTS_CAMERA);
    const scaled = await page
      .locator('.viewer-zoom__scaled')
      .first()
      .evaluate((e) => getComputedStyle(e).transform);
    expect(scaled, 'the screen is zoomed').not.toBe('matrix(1, 0, 0, 1, 0, 0)');
    const d = await drag(page, TESTS_CAMERA, [0.2, 0.25], [0.7, 0.8]);
    await expectReadouts(page, TESTS_READOUTS, centerSize(d), 'the pixel under the pointer');
  });

  const DIRECTIONS: { name: string; from: [number, number]; to: [number, number] }[] = [
    { name: 'right and down', from: [0.3, 0.3], to: [0.8, 0.7] },
    { name: 'left and down', from: [0.7, 0.3], to: [0.2, 0.8] },
    { name: 'right and up', from: [0.3, 0.7], to: [0.8, 0.2] },
    { name: 'left and up', from: [0.7, 0.7], to: [0.25, 0.2] },
  ];

  test('CameraExpert writes its CA ROI while dragging, in all four directions', async ({
    page,
  }) => {
    const { puts } = await open(page, EXPERT);
    await expectDrawn(page, EXPERT_CAMERA);

    for (const dir of DIRECTIONS) {
      const before = puts.writes.length;
      const d = await drag(page, EXPERT_CAMERA, dir.from, dir.to, { steps: 4, pause: 300 });
      const final = ullr(d);
      // The final run lands on every channel.
      for (const [i, pv] of CURSORS.entries()) {
        await expect
          .poll(
            () => written({ ...puts, writes: puts.writes.slice(before) }, pv).at(-1),
            `${dir.name}: ${pv}`
          )
          .toBeCloseTo(final[i]!, 2);
      }
      await settle(page, puts);
      const mine = { ...puts, writes: puts.writes.slice(before) };
      // Every value sent lies on the drag: the press corner fixed, the other
      // between the press and the release (no zero rectangle on a diagonal).
      const lo = [Math.min(d.p1.x, d.p2.x), Math.min(d.p1.y, d.p2.y), d.p1.x, d.p1.y];
      const hi = [d.p1.x, d.p1.y, Math.max(d.p1.x, d.p2.x), Math.max(d.p1.y, d.p2.y)];
      const tol = 1e-6;
      for (const [i, pv] of CURSORS.entries()) {
        const values = written(mine, pv);
        expect(values.length, `${dir.name}: ${pv} written`).toBeGreaterThan(0);
        for (const v of values) {
          expect(v, `${dir.name}: ${pv} value ${v} on the drag`).toBeGreaterThanOrEqual(
            Math.min(lo[i]!, hi[i]!) - tol
          );
          expect(v, `${dir.name}: ${pv} value ${v} on the drag`).toBeLessThanOrEqual(
            Math.max(lo[i]!, hi[i]!) + tol
          );
        }
        expect(values.at(-1)!, `${dir.name}: ${pv} last = release`).toBeCloseTo(final[i]!, 6);
      }
      // A quiet run went out before the release: the moving corner was
      // written at least once short of the release rectangle.
      const moving = CURSORS.filter(
        (_, i) => Math.abs(final[i]! - [d.p1.x, d.p1.y, d.p1.x, d.p1.y][i]!) > 1
      );
      for (const pv of moving) {
        const i = CURSORS.indexOf(pv);
        const intermediate = written(mine, pv)
          .slice(0, -1)
          .filter((v) => Math.abs(v - final[i]!) > tol);
        expect(intermediate.length, `${dir.name}: ${pv} has an intermediate PUT`).toBeGreaterThan(
          0
        );
      }
      await expect(dialog(page)).toHaveCount(0);
    }
  });

  test('with the gate asking, one run on release; confirm writes four, decline none', async ({
    page,
  }) => {
    // Under the viewer's default zoom (fit width): the values are the pixels under the pointer.
    const { puts } = await open(page, EXPERT, { confirmWrites: true, zoom: 'width' });
    await expectDrawn(page, EXPERT_CAMERA);

    const d = await drag(page, EXPERT_CAMERA, [0.2, 0.3], [0.6, 0.75], {
      held: async () => {
        // Held past several 200 ms periods: nothing is sent, nothing asks.
        await page.waitForTimeout(500);
        expect(puts.count, 'no quiet run while the gate would ask').toBe(0);
        await expect(dialog(page)).toHaveCount(0);
      },
    });
    await expect(dialog(page)).toBeVisible();
    expect(puts.count, 'nothing before the confirm').toBe(0);
    await confirmButton(page).click();
    await expect.poll(() => puts.count).toBe(4);
    const final = ullr(d);
    for (const [i, pv] of CURSORS.entries()) {
      const values = written(puts, pv);
      expect(values.length, `${pv}: one run`).toBe(1);
      expect(values[0]!, pv).toBeCloseTo(final[i]!, 6);
    }
    await settle(page, puts);
    expect(puts.count, 'one run on release').toBe(4);

    // A declined drag writes nothing on any channel.
    await drag(page, EXPERT_CAMERA, [0.7, 0.2], [0.3, 0.6]);
    await expect(dialog(page)).toBeVisible();
    await declineButton(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await settle(page, puts);
    expect(puts.count, 'declined: no PUT').toBe(4);
  });

  test('an 8-bit mono frame on a CHAR channel draws, and each new frame steps the count', async ({
    page,
  }) => {
    const { socket } = await open(page, EXPERT);
    await expectDrawn(page, EXPERT_CAMERA);
    const root = image(page, EXPERT_CAMERA);
    await expect(root).toHaveAttribute('data-drawn-seq', '0');
    const drawn = Number(await root.getAttribute('data-frames-drawn'));

    for (const [k, seq] of [17, 42, 200].entries()) {
      await socket.update(cam('FPICTURE'), {
        value: frame(EXPERT_W * EXPERT_H, seq),
        charArray: true,
      });
      await expect(root).toHaveAttribute('data-drawn-seq', String(seq));
      await expect
        .poll(async () => Number(await root.getAttribute('data-frames-drawn')))
        .toBeGreaterThanOrEqual(drawn + k + 1);
      await expect(root).toHaveAttribute('data-frame', 'image');
    }
  });
});

// --- the widgets that write nothing --------------------------------------------

/** How a negative's writes are observed: by its own list, read from the fixture. */
interface Negative {
  name: string;
  source: ScreenSource;
  node: string;
  /** Opens the page the widget is on (after load). */
  page?: (page: Page) => Promise<void>;
  /** The screen's soft FIGX..FIGH readouts, where it has them. */
  readouts?: Readouts;
  /** The channels caQtDM's source lists for this widget, when the fixture carries none. */
  sourceList?: readonly string[];
  /** Before the drag: make a scan show its row. */
  prepare?: (socket: MachineSocket) => Promise<void>;
}

/** A row pushed after the scan's width and height are known. */
const pushRows = async (socket: MachineSocket) => {
  await socket.update('TEST:scan1.D01DA', { value: frame(SCAN_W, 11) });
  await socket.update('TEST:scan1.D03DA', { value: frame(SCAN_W, 13) });
};

const NEGATIVES: Negative[] = [
  {
    name: 'camera.ui cacamera (point)',
    source: CAMERA,
    node: 'w-003',
    readouts: CAMERA_READOUTS,
    sourceList: SOFT_ROI,
  },
  {
    name: 'camera.ui cacamera_2 (simple view)',
    source: CAMERA,
    node: 'w-024',
    readouts: CAMERA_READOUTS,
    sourceList: SOFT_ROI,
  },
  {
    name: 'softImage.ui cacamera (point)',
    source: SOFT_IMAGE,
    node: 'w-003',
    readouts: CAMERA_READOUTS,
    sourceList: SOFT_ROI,
  },
  {
    name: 'softImage.ui cacamera_2 (simple view)',
    source: SOFT_IMAGE,
    node: 'w-024',
    readouts: CAMERA_READOUTS,
    sourceList: SOFT_ROI,
  },
  {
    name: 'tests.ui cacamera_2',
    source: TESTS,
    node: 'w-427',
    page: cameraTab,
    readouts: TESTS_READOUTS,
  },
  {
    name: 'tests.ui cacamera_3',
    source: TESTS,
    node: 'w-428',
    page: cameraTab,
    readouts: TESTS_READOUTS,
  },
  {
    name: 'tests.ui cascan2d_2 (simple view)',
    source: TESTS,
    node: 'w-452',
    page: scanTab,
    prepare: pushRows,
  },
  {
    name: 'tests.ui cascan2d',
    source: TESTS,
    node: 'w-453',
    page: scanTab,
    sourceList: SCAN_SOURCE_ROI,
    prepare: pushRows,
  },
];

for (const neg of NEGATIVES) {
  test(`${neg.name} writes nothing`, async ({ page }) => {
    // The fixture's own list, observed by scheme (never assumed).
    const props = fixtureProps(neg.source, neg.node);
    const listed = Array.isArray(props.roiWriteChannels)
      ? props.roiWriteChannels.filter((c): c is string => typeof c === 'string')
      : [];
    const observed = [...new Set([...listed, ...(neg.sourceList ?? [])])];
    const soft = observed.filter((c) => c.startsWith('loc://'));
    const ca = observed.filter((c) => !c.startsWith('loc://'));
    if (soft.length > 0) {
      expect(neg.readouts, `${neg.name}: a soft ROI list is read through readouts`).toBeDefined();
    }

    // Positive control: the same drag on tests.ui's cacamera writes.
    const { puts, socket } = await open(page, TESTS);
    await testsWrites(page);

    await load(page, neg.source);
    if (neg.page) await neg.page(page);
    if (neg.prepare) await neg.prepare(socket);
    await expectDrawn(page, neg.node);
    const before = puts.count;
    const texts = neg.readouts ? await readoutTexts(page, neg.readouts) : null;
    if (neg.readouts) expect(texts).toEqual(ZEROS);

    await drag(page, neg.node, [0.2, 0.25], [0.7, 0.8]);
    await settle(page, puts);

    expect(puts.count, `${neg.name}: no PUT`).toBe(before);
    for (const pv of ca) {
      expect(written(puts, pv), `${neg.name}: no PUT on ${pv}`).toEqual([]);
    }
    if (neg.readouts) {
      expect(await readoutTexts(page, neg.readouts), `${neg.name}: readouts unchanged`).toEqual(
        texts
      );
    }
    await expect(dialog(page)).toHaveCount(0);
  });
}

// --- fail closed ------------------------------------------------------------------

test.describe('the ROI writers fail closed under an unanswered enabled or visible rule', () => {
  test('tests.ui cacamera (soft ROI)', async ({ page }) => {
    const { puts } = await open(page, TESTS);
    await testsWrites(page);

    for (const target of ['enabled', 'visible'] as const) {
      await load(page, TESTS, { node: TESTS_CAMERA, target });
      await cameraTab(page);
      if (target === 'visible') {
        // Drawn as an outline only (ND-106): no image area to drag in.
        await expectVisibilityOutline(page, node(page, TESTS_CAMERA), UNANSWERED);
        await dragOver(page, TESTS_CAMERA, [0.2, 0.25], [0.7, 0.8]);
        await settle(page, puts);
        expect(await readoutTexts(page, TESTS_READOUTS), `${target}: readouts unchanged`).toEqual(
          ZEROS
        );
        expect(puts.count).toBe(0);
        continue;
      }
      await expectDrawn(page, TESTS_CAMERA);
      await expect(area(page, TESTS_CAMERA)).toHaveAttribute('aria-disabled', 'true');
      await expect(area(page, TESTS_CAMERA)).toHaveAttribute('title', UNANSWERED);
      expect(await cueOutline(node(page, TESTS_CAMERA))).toContain('dashed');
      await drag(page, TESTS_CAMERA, [0.2, 0.25], [0.7, 0.8]);
      await settle(page, puts);
      expect(await readoutTexts(page, TESTS_READOUTS), `${target}: readouts unchanged`).toEqual(
        ZEROS
      );
      expect(puts.count).toBe(0);
    }
  });

  test('CameraExpert cacamera (CA ROI)', async ({ page }) => {
    const { puts } = await open(page, EXPERT);
    await expectDrawn(page, EXPERT_CAMERA);
    await drag(page, EXPERT_CAMERA, [0.2, 0.3], [0.6, 0.7]);
    await expect.poll(() => puts.count, 'shown writable first').toBeGreaterThanOrEqual(4);
    await settle(page, puts);

    for (const target of ['enabled', 'visible'] as const) {
      await load(page, EXPERT, { node: EXPERT_CAMERA, target });
      const before = puts.count;
      if (target === 'visible') {
        // Drawn as an outline only (ND-106): no image area to drag in.
        await expectVisibilityOutline(page, node(page, EXPERT_CAMERA), UNANSWERED);
        await dragOver(page, EXPERT_CAMERA, [0.2, 0.3], [0.6, 0.7]);
        await settle(page, puts);
        expect(puts.count, `${target} rule: no PUT`).toBe(before);
        await expect(dialog(page)).toHaveCount(0);
        continue;
      }
      await expectDrawn(page, EXPERT_CAMERA);
      await expect(area(page, EXPERT_CAMERA)).toHaveAttribute('aria-disabled', 'true');
      await expect(area(page, EXPERT_CAMERA)).toHaveAttribute('title', UNANSWERED);
      expect(await cueOutline(node(page, EXPERT_CAMERA))).toContain('dashed');
      await drag(page, EXPERT_CAMERA, [0.2, 0.3], [0.6, 0.7]);
      await settle(page, puts);
      expect(puts.count, `${target} rule: no PUT`).toBe(before);
      await expect(dialog(page)).toHaveCount(0);
    }
  });
});
