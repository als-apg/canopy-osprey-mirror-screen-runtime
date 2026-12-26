// A formula the Formula Engine refuses for its bindings, as the deployed
// engine refuses a binding with a protocol it does not know (bsread://,
// demo://): `check_spec` raises InvalidPVName before the subscription is
// acknowledged, so the reply is the id-less error frame
//   { type: 'error', code: 'invalid_pv_name',
//     message: 'PV name contains an unexpected protocol prefix', retryable: false }
// in place of `subscribed` (canopy formula_engine/api/v1/ws.py, check_spec;
// epics/pv_protocol.py validate_pv_name; InvalidPVName's error code is
// INVALID_PV_NAME, as rendered-check/pvNames.ts states). Hare drops the same names from a
// subscribe and says so in an `invalid_pv_name` error frame; the valid names
// of the batch still subscribe (hare/services/broker.py _accept_names).
//
// The reader of such a formula draws what a plain readout of a refused
// channel draws: no value and the disconnected cue, and its hover gives the
// reason. Its `initialValue` is not shown as a live value: the refusal is
// final (not retryable), so the formula will never answer.
//
// - bsreadtest: w-007 (formula://SUB1) and w-008 (formula://SUB2), both over
//   bsread:// operands, beside the plain bsread readouts w-005 and w-009;
// - tests: w-769 (formula://divide over demo://BIDON1), beside w-768 on
//   demo://BIDON2.
//
// A failure here is a product defect to report, never an assertion to loosen.

import { expect, test } from '@playwright/test';
import type { Locator, Page, WebSocketRoute } from '@playwright/test';
import { installHareMock } from './hostFixture.js';
import type { MachineSocket } from './hostFixture.js';
import { cueOutline } from './cue.js';

test.describe.configure({ timeout: 60_000 });

const PREFIX = '/x/y/';
const FOLDER = 'caqtdm-pages';

/** A binding or channel name the deployed server refuses: a protocol it does not know. */
const REFUSED = /^(bsread|demo):\/\//;
const REASON = 'PV name contains an unexpected protocol prefix';

/** The deployed engine's reply to a subscribe whose spec it refuses (no id: never acknowledged). */
const REFUSAL = { type: 'error', code: 'invalid_pv_name', message: REASON, retryable: false };

interface Engine {
  /** Subscribes refused so far. */
  refused: number;
}

/**
 * A Formula Engine that refuses every spec with a REFUSED binding (the
 * id-less error frame, no `subscribed`) and acknowledges every other one
 * without answering it.
 */
async function installRefusingEngine(page: Page): Promise<Engine> {
  const engine: Engine = { refused: 0 };
  let next = 0;
  await page.routeWebSocket(/\/formula-engine\//, (ws) => {
    ws.onMessage((message) => {
      const msg = JSON.parse(String(message)) as {
        type?: string;
        spec?: { bindings?: Record<string, string> };
      };
      if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
      else if (msg.type === 'subscribe' && msg.spec) {
        if (Object.values(msg.spec.bindings ?? {}).some((pv) => REFUSED.test(pv))) {
          engine.refused += 1;
          ws.send(JSON.stringify(REFUSAL));
        } else ws.send(JSON.stringify({ type: 'subscribed', id: `r${(next += 1)}` }));
      }
    });
  });
  return engine;
}

/**
 * The Hare mock, with the names the server refuses taken out of each
 * subscribe and reported in the `invalid_pv_name` error frame, as the
 * deployed broker does; the rest of the batch subscribes as usual.
 */
async function installRefusingHare(page: Page): Promise<MachineSocket> {
  const route = page.routeWebSocket.bind(page);
  const tapped = (ws: WebSocketRoute): WebSocketRoute =>
    new Proxy(ws, {
      get(target, key) {
        if (key === 'onMessage')
          return (handler: (message: string | Buffer) => unknown) =>
            target.onMessage((message) => {
              let frame: { type?: string; pvNames?: string[] };
              try {
                frame = JSON.parse(String(message)) as { type?: string; pvNames?: string[] };
              } catch {
                return handler(message);
              }
              if (frame.type !== 'subscribe' || !frame.pvNames) return handler(message);
              const rejected = frame.pvNames.filter((pv) => REFUSED.test(pv));
              if (rejected.length > 0)
                target.send(
                  JSON.stringify({
                    type: 'error',
                    code: 'invalid_pv_name',
                    message: `rejected ${rejected.length} invalid PV name(s)`,
                    pvNames: rejected,
                  })
                );
              const accepted = frame.pvNames.filter((pv) => !REFUSED.test(pv));
              if (accepted.length === 0) return undefined;
              return handler(JSON.stringify({ ...frame, pvNames: accepted }));
            });
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === 'function'
          ? (value as (...args: unknown[]) => unknown).bind(target)
          : value;
      },
    });
  page.routeWebSocket = ((
    url: Parameters<Page['routeWebSocket']>[0],
    handler: (ws: WebSocketRoute) => unknown
  ) => route(url, (ws) => handler(tapped(ws)))) as Page['routeWebSocket'];
  try {
    return await installHareMock(page, { confirmWrites: false });
  } finally {
    page.routeWebSocket = route;
  }
}

/** The caqtdm-pages screen as a drafts manifest entry (the folder is not in the manifest). */
async function routeManifest(page: Page, screen: string): Promise<void> {
  const id = `${FOLDER}/${screen}`;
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
}

async function open(page: Page, screen: string): Promise<Engine> {
  await routeManifest(page, screen);
  const engine = await installRefusingEngine(page);
  await installRefusingHare(page);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${screen}`);
  await expect(page.getByTestId('screen-root').first()).toBeVisible();
  return engine;
}

const node = (page: Page, id: string): Locator => page.locator(`[data-node-id="${id}"]`).first();

/** The page tabs of tabs widget `id`. */
const tabsOf = (page: Page, id: string): Locator =>
  node(page, id)
    .locator('[data-tab-pages]')
    .first()
    .locator(':scope > [data-tab-bar] [role="tab"]');

async function clickTab(page: Page, id: string, index: number): Promise<void> {
  const tab = tabsOf(page, id).nth(index);
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

/** What a readout draws: its state, text, cue and hover. */
async function drawn(page: Page, id: string) {
  const el = node(page, id);
  return {
    id,
    pvState: await el.getAttribute('data-pv-state'),
    text: (await el.innerText()).trim(),
    cue: await cueOutline(el),
    title: await el.getAttribute('title'),
    formulaProblem: await el.getAttribute('data-formula-problem'),
  };
}

/** The reader of a refused formula: no value, the disconnected cue, and the reason on hover. */
async function expectRefusedReader(page: Page, reader: string): Promise<void> {
  const r = node(page, reader);
  await expect(r, `${reader} shows the disconnected cue`).toHaveAttribute(
    'data-pv-state',
    'disconnected'
  );
  const ours = await drawn(page, reader);
  test.info().annotations.push({ type: 'drawn', description: JSON.stringify(ours) });
  expect(ours.text, `${reader} shows no value`).not.toMatch(/\d/);
  expect(ours.cue, `${reader} draws a cue`).not.toBe('');
  // The engine's code and message, as the deployed hover reads them.
  await expect(r, `${reader}'s hover gives the reason`).toHaveAttribute(
    'title',
    new RegExp(`invalid_pv_name: ${REASON}`)
  );
}

/** A plain readout of a channel Hare refused draws the same: the disconnected cue, a reason. */
async function expectRefusedReadout(page: Page, plain: string, reader: string): Promise<void> {
  const theirs = await drawn(page, plain);
  test.info().annotations.push({ type: 'drawn', description: JSON.stringify(theirs) });
  await expect(node(page, plain), `${plain} shows the disconnected cue`).toHaveAttribute(
    'data-pv-state',
    'disconnected'
  );
  expect((await drawn(page, plain)).cue, `${plain} draws the cue ${reader} draws`).toBe(
    (await drawn(page, reader)).cue
  );
}

test('bsreadtest: the readers of SUB1 and SUB2 (bsread operands, refused) show no value, the cue and the reason', async ({
  page,
}) => {
  const engine = await open(page, 'bsreadtest');
  await expect.poll(() => engine.refused, 'both formulas refused').toBeGreaterThanOrEqual(2);
  await expectRefusedReader(page, 'w-007');
  await expectRefusedReader(page, 'w-008');
  // Past the start window nothing changes: the refusal is final.
  await page.waitForTimeout(3500);
  await expectRefusedReader(page, 'w-007');
  await expectRefusedReader(page, 'w-008');
});

test('tests: the reader of divide (demo://BIDON1, refused) shows no value, the cue and the reason', async ({
  page,
}) => {
  const engine = await open(page, 'tests');
  await clickTab(page, 'w-002', 2); // controllers
  await clickTab(page, 'w-516', 7); // Plugin Tests
  await expect.poll(() => engine.refused, 'divide refused').toBeGreaterThanOrEqual(1);
  await expectRefusedReader(page, 'w-769');
});

// A plain readout of a channel Hare refused: the SDK delivers the refused
// names of the `invalid_pv_name` frame disconnected, with PVData.error, and the
// node draws the cue the reader beside it draws and gives the reason on hover.
test('bsreadtest: the plain bsread readouts beside them show the same cue', async ({ page }) => {
  await open(page, 'bsreadtest');
  await expectRefusedReader(page, 'w-007');
  await expectRefusedReadout(page, 'w-005', 'w-007');
  await expectRefusedReadout(page, 'w-009', 'w-008');
});

test('bsreadtest: the plain bsread readouts give the reason on hover', async ({ page }) => {
  await open(page, 'bsreadtest');
  await expectRefusedReader(page, 'w-007');
  for (const plain of ['w-005', 'w-009']) {
    await expect(node(page, plain), `${plain}'s hover gives the reason`).toHaveAttribute(
      'title',
      /invalid_pv_name/
    );
  }
});
