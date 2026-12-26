// A Phoebus boolean button, check box and slide button on an enum channel (a
// `bo` record). Phoebus gives each bit 0 when its file states none, and so do
// the converted widgets: they write 1 at the first state and 0 at the second.
// A number that would be no state of the channel is not written, by a control on
// the whole value (no `bit`) either.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { buildHareFrames } from './hareFrames';
import { installHareMock, installPvWriteRoute } from './hostFixture';
import { countIssuedWrites, expectNoWrite, settle, written } from './issuedWrites';
import { node } from './screenNodes';

const SCREEN = 'drafts/write-probe';
const PV = 'DEV:BO';

/** The converted widgets, as the converter writes them. */
const WIDGETS = [
  {
    id: 'button',
    type: 'pv-button',
    props: {
      pv: PV,
      readbackPV: PV,
      onLabel: 'On',
      offLabel: 'Off',
      buttonType: 'toggle',
      fontSize: 14,
      onColor: '#3cff3c',
      offColor: '#3c643c',
      alarmBorder: true,
    },
  },
  { id: 'check', type: 'pv-checkbox', props: { pv: PV, foregroundColor: '#000000', fontSize: 14 } },
  {
    id: 'slide',
    type: 'pv-toggle',
    props: {
      pv: PV,
      label: 'Label',
      onLabel: '',
      offLabel: '',
      onColor: '#00ff00',
      offColor: '#d2d2d2',
      foregroundColor: '#000000',
      fontSize: 14,
      alarmBorder: true,
    },
  },
];

const screenOf = (bit: number | null, button: object) => ({
  schemaVersion: '1.0',
  kind: 'screen',
  id: 'write-probe',
  metadata: {
    title: 'bo',
    source: { type: 'bob-converter', sourceFile: 'bo.bob' },
    size: { width: 400, height: 200 },
  },
  macros: [],
  root: {
    id: 'root',
    type: 'absolute-canvas',
    props: { width: 400, height: 200, backgroundColor: '#ffffff' },
    geometry: { x: 0, y: 0, width: 400, height: 200 },
    children: WIDGETS.map((w, i) => ({
      id: w.id,
      type: w.type,
      props: { ...w.props, ...(bit === null ? {} : { bit }), ...(w.id === 'button' ? button : {}) },
      geometry: { x: 10, y: 10 + 50 * i, width: 150, height: 30 },
    })),
  },
});

async function open(
  page: Page,
  value: number,
  bit: number | null = 0,
  { states = ['Off', 'On'], button = {} }: { states?: string[]; button?: object } = {}
) {
  const channel = { value, writable: true, enumChoices: states };
  const socket = await installHareMock(page, { channels: { [PV]: channel }, confirmWrites: false });
  await page.route(`**/${SCREEN}.screen.json`, async (route) => {
    await route.fulfill({ response: await route.fetch(), json: screenOf(bit, button) });
  });
  const puts = await installPvWriteRoute(page);
  countIssuedWrites(page);
  await page.goto(`/x/y/embed/${SCREEN}`);
  await expect(node(page, 'button')).toBeVisible();
  return { socket, puts, channel };
}

/** Operates widget `id` from the keyboard, which reaches each of the three the same way. */
const operate = (page: Page, id: string) =>
  node(page, id).locator('button, input').first().press('Space');

for (const { id } of WIDGETS) {
  test(`${id}: writes 1 at the first state and 0 at the second`, async ({ page }) => {
    const { socket, puts, channel } = await open(page, 0);
    await operate(page, id);
    await settle(page, puts);
    expect(written(puts, PV)).toEqual([1]);
    await socket.update(PV, { ...channel, value: 1 });
    await expect(node(page, 'button')).toContainText('On');
    await operate(page, id);
    await settle(page, puts);
    expect(written(puts, PV)).toEqual([1, 0]);
  });

  test(`${id}: writes nothing where the number would be no state`, async ({ page }) => {
    const { puts } = await open(page, 1, 1); // state 1 with bit 1 set is 3
    await expect(node(page, id)).toHaveAttribute('aria-disabled', 'true');
    await expect(node(page, id)).toHaveAttribute(
      'title',
      'With this bit changed the value is no state of the channel, so it is not written'
    );
    await operate(page, id);
    await expectNoWrite(page, puts, 0, 'state 3 of two');
  });
}

test('the boolean button writes from the pointer', async ({ page }) => {
  const { puts } = await open(page, 0);
  await node(page, 'button').getByRole('button').click();
  await settle(page, puts);
  expect(written(puts, PV)).toEqual([1]);
});

test('a release that became no state during the hold is not sent, and the message says so', async ({
  page,
}) => {
  const { socket, puts, channel } = await open(page, 1, 0, {
    states: ['Off', 'On', 'Fault'],
    button: { buttonType: 'push', label: 'Pulse', pressValue: 0, releaseValue: 1 },
  });
  await node(page, 'button').getByRole('button').hover();
  await page.mouse.down();
  await settle(page, puts);
  expect(written(puts, PV)).toEqual([0]);
  await socket.update(PV, { ...channel, value: 2 }); // bit 0 set again is 3, no state
  await expect(node(page, 'button')).toHaveAttribute('aria-disabled', 'true');
  await page.mouse.up();
  await expect(page.getByTestId('canopy-write-toast')).toContainText(
    'With this bit changed the value is no state of the channel, so it is not written (1 of 2 written)'
  );
  await settle(page, puts);
  expect(written(puts, PV), 'the press value stays').toEqual([0]);
});

test.describe('a momentary button on the whole value, held while its channel changes', () => {
  const WHOLE = { buttonType: 'push', labelType: 'pvState' };
  const cases = [
    { what: 'its release is a state still', states: ['Shut', 'Open', 'Bad'], release: 2, sent: 2 },
    { what: 'its release is a state no more', states: ['Off', 'On'], release: 2, sent: 1 },
    { what: 'no states are listed', states: [], release: 0, sent: 2 },
  ];
  for (const { what, states, release, sent } of cases) {
    test(`${what}: ${sent} of 2 written`, async ({ page }) => {
      const { socket, puts, channel } = await open(page, 0, null, {
        states: ['Off', 'On', 'Fault'],
        button: { ...WHOLE, pressValue: 1, releaseValue: release },
      });
      await node(page, 'button').getByRole('button').hover();
      await page.mouse.down();
      await settle(page, puts);
      expect(written(puts, PV)).toEqual([1]);
      // The states come with a channel's meta, as when its server starts again.
      const now = { ...channel, value: 1, valueKind: 'enum' as const, enumChoices: states };
      await socket.send(buildHareFrames({ type: 'initial', pvs: [PV], channels: { [PV]: now } }));
      // The button's caption is the state's name: the page has the new states.
      await expect(node(page, 'button')).toContainText(states[1] ?? '1');
      await page.mouse.up();
      await settle(page, puts);
      expect(written(puts, PV)).toEqual(sent === 2 ? [1, release] : [1]);
      if (sent === 1)
        await expect(page.getByTestId('canopy-write-toast')).toContainText('(1 of 2 written)');
    });
  }
});

for (const { id } of WIDGETS) {
  test(`${id}: writes no 1 to a channel with one state`, async ({ page }) => {
    const { puts } = await open(page, 0, null, { states: ['Off'] });
    await expect(node(page, id)).toHaveAttribute('aria-disabled', 'true');
    await expect(node(page, id)).toHaveAttribute(
      'title',
      'The value to write is not a state of the channel'
    );
    await operate(page, id);
    await expectNoWrite(page, puts, 0, 'state 1 of one');
  });
}
