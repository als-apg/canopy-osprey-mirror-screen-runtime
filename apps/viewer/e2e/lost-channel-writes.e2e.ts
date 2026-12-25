// A button whose channel is lost sends nothing, in the built viewer over the
// Hare mock: a press, a press with its release, a toggle, and a `write_pv` on a
// channel no widget shows. Each writes first by the same gesture on the same
// node (the positive control). Then its channel is lost, the button is pressed,
// and the channel comes back within the five seconds a client would hold a
// write for: no write is ever issued. The one write a lost channel still gets
// is the release of a press that was sent.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute } from './hostFixture';
import { countIssuedWrites, expectNoWrite, settle, written } from './issuedWrites';
import { node, press } from './screenNodes';

const PROBE = '/x/y';
const SCREEN = 'drafts/write-probe';
const LOST = 'The channel is not connected';

const BUTTONS = [
  { id: 'action', pv: 'LOST:ACTION', writes: [3] },
  { id: 'push', pv: 'LOST:PUSH', writes: [2], props: { pressValue: '2' } },
  { id: 'hold', pv: 'LOST:HOLD', writes: [1, 0], props: { pressValue: '1', releaseValue: '0' } },
  { id: 'toggle', pv: 'LOST:TOGGLE', writes: [1], props: { buttonType: 'toggle' } },
];

const screenOf = (source: string) => ({
  schemaVersion: '1.0',
  kind: 'screen',
  id: 'write-probe',
  metadata: { title: 'Lost', source: { type: source }, size: { width: 420, height: 200 } },
  macros: [],
  root: {
    id: 'root',
    type: 'absolute-canvas',
    props: { width: 420, height: 200 },
    geometry: { x: 0, y: 0, width: 420, height: 200 },
    children: BUTTONS.map((b, i) => ({
      id: b.id,
      type: b.props === undefined ? 'regular-button' : 'pv-button',
      props:
        b.props === undefined
          ? { text: b.id, actions: [{ type: 'write_pv', pvName: b.pv, value: 3 }] }
          : { pv: b.pv, label: b.id, ...b.props },
      geometry: { x: 10, y: 10 + 40 * i, width: 160, height: 30 },
    })),
  },
});

async function open(page: Page, source: string) {
  const channels = Object.fromEntries(BUTTONS.map((b) => [b.pv, { value: 0, writable: true }]));
  const socket = await installHareMock(page, { channels, confirmWrites: false });
  await page.route(`**/${SCREEN}.screen.json`, async (route) => {
    await route.fulfill({ response: await route.fetch(), json: screenOf(source) });
  });
  const puts = await installPvWriteRoute(page);
  countIssuedWrites(page);
  await page.goto(`${PROBE}/embed/${SCREEN}`);
  for (const b of BUTTONS) await expect(node(page, b.id).getByRole('button')).toBeVisible();
  return { socket, puts };
}

const button = (page: Page, id: string) => node(page, id).getByRole('button');

for (const source of ['caqtdm-converter', 'bob-converter', 'hand-authored']) {
  test(`buttons of a ${source} screen send nothing while their channel is lost, nor when it is back`, async ({
    page,
  }) => {
    const { socket, puts } = await open(page, source);
    for (const b of BUTTONS) {
      await press(page, button(page, b.id));
      await expect.poll(() => written(puts, b.pv), `${b.id} writes`).toEqual(b.writes);
    }
    await settle(page, puts);
    const before = puts.count;

    const lostAt = Date.now();
    for (const b of BUTTONS) await socket.update(b.pv, { connected: false });
    for (const b of BUTTONS.filter((x) => x.props !== undefined))
      await expect(button(page, b.id)).toHaveAttribute('aria-disabled', 'true');
    for (const b of BUTTONS) await press(page, button(page, b.id));
    // The writes above may still show theirs: only the refusal is counted.
    const refusals = page.getByTestId('canopy-write-toast').filter({ hasText: LOST });
    await expect(refusals, 'the refused write_pv says why').toHaveCount(1);
    for (const b of BUTTONS) await socket.update(b.pv, { connected: true });
    for (const b of BUTTONS.filter((x) => x.props !== undefined))
      await expect(button(page, b.id)).not.toHaveAttribute('aria-disabled', 'true');
    expect(Date.now() - lostAt, 'back within five seconds').toBeLessThan(5000);
    await expectNoWrite(page, puts, before, 'no press on a lost channel is sent');

    // Back, the same buttons write again.
    for (const b of BUTTONS) await press(page, button(page, b.id));
    await expect.poll(() => puts.count).toBe(2 * before);
  });
}

test('a channel lost while its button is held still gets the release of the press sent', async ({
  page,
}) => {
  const { socket, puts } = await open(page, 'caqtdm-converter');
  const box = (await button(page, 'hold').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(() => written(puts, 'LOST:HOLD')).toEqual([1]);
  await settle(page, puts);
  await socket.update('LOST:HOLD', { connected: false });
  await expect(button(page, 'hold')).toHaveAttribute('aria-disabled', 'true');
  await page.mouse.up();
  await expect.poll(() => written(puts, 'LOST:HOLD')).toEqual([1, 0]);
  await settle(page, puts);
  expect(puts.count).toBe(2);
});
