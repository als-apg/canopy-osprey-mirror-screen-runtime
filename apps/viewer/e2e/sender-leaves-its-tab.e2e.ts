// A page sender on the tab it switches away from: its own switch takes it off
// the screen, and with it the page's only subscription to its channel. Its
// write is still sent, as in caQtDM, which writes first and switches then:
// with no dialog, behind the confirmation dialog, and behind the node's
// password. A password that is not given, and a channel lost while it is asked
// for, write nothing.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute } from './hostFixture';
import { countIssuedWrites, expectNoWrite, settle, written } from './issuedWrites';
import { node, press } from './screenNodes';

const SCREEN = 'drafts/write-probe';
const PASSWORD = '1234';
const HASH = {
  algorithm: 'sha-256',
  salt: '012bc6799943663ba590f80a501991b8',
  digest: '83dec332b79b0643a902f6720757b62eea0482a9ea87a5453bb4b5389c52e0f3',
};
const STATES = ['zero', 'one', 'two'];

const SENDERS = [
  { id: 'push', type: 'pv-button', props: { label: 'push', pressValue: 5 }, writes: [5] },
  {
    id: 'hold',
    type: 'pv-button',
    props: { label: 'hold', pressValue: 1, releaseValue: 0 },
    writes: [1, 0],
  },
  { id: 'choice', type: 'pv-radio-group', props: {}, writes: [2] },
  { id: 'menu', type: 'pv-enum-combobox', props: {}, writes: ['two'] },
];
const pvOf = (id: string) => `SENDER:${id.toUpperCase()}`;

/** Two tabs: the senders on the first, each switching to the second. */
const screenOf = (extra: object) => ({
  schemaVersion: '1.0',
  kind: 'screen',
  id: 'write-probe',
  metadata: {
    title: 'Senders',
    source: { type: 'caqtdm-converter' },
    size: { width: 440, height: 320 },
  },
  macros: [],
  root: {
    id: 'root',
    type: 'absolute-canvas',
    props: { width: 440, height: 320 },
    geometry: { x: 0, y: 0, width: 440, height: 320 },
    children: [
      {
        id: 'tabs',
        type: 'tabs',
        props: { tabs: ['Senders', 'Target'], activeTab: 0, tabHeight: 30 },
        geometry: { x: 0, y: 0, width: 440, height: 320 },
        children: [
          {
            id: 'first',
            type: 'group',
            props: { layoutMode: 'absolute' },
            geometry: { x: 0, y: 30, width: 440, height: 290 },
            children: SENDERS.map((s, i) => ({
              id: s.id,
              type: s.type,
              props: {
                pv: pvOf(s.id),
                selectsPage: { target: 'tabs', page: 1 },
                ...s.props,
                ...extra,
              },
              geometry: { x: 10, y: 40 + 60 * i, width: 300, height: 40 },
            })),
          },
          {
            id: 'second',
            type: 'group',
            props: { layoutMode: 'absolute' },
            geometry: { x: 0, y: 30, width: 440, height: 290 },
            children: [
              {
                id: 'target',
                type: 'text-label',
                props: { text: 'Target page' },
                geometry: { x: 10, y: 40, width: 200, height: 30 },
              },
            ],
          },
        ],
      },
    ],
  },
});

async function open(page: Page, opts: { extra?: object; confirmWrites?: boolean }) {
  const channels = Object.fromEntries(
    SENDERS.map((s) => [
      pvOf(s.id),
      { value: 0, writable: true, ...(s.type === 'pv-button' ? {} : { enumChoices: STATES }) },
    ])
  );
  const socket = await installHareMock(page, {
    channels,
    confirmWrites: opts.confirmWrites ?? false,
  });
  await page.route(`**/${SCREEN}.screen.json`, async (route) => {
    await route.fulfill({ response: await route.fetch(), json: screenOf(opts.extra ?? {}) });
  });
  const puts = await installPvWriteRoute(page);
  countIssuedWrites(page);
  await page.goto(`/x/y/embed/${SCREEN}`);
  await expect(node(page, 'menu')).toBeVisible();
  return { socket, puts };
}

/** Operates sender `id`, and waits until its own switch has taken it off the screen. */
async function operate(page: Page, id: string): Promise<void> {
  if (id === 'choice') await press(page, node(page, id).getByRole('radio', { name: 'two' }));
  else if (id === 'menu') {
    await press(page, node(page, id).getByRole('combobox'));
    await page.getByRole('option', { name: 'two', exact: true }).click();
  } else await press(page, node(page, id).getByRole('button'));
  await expect(node(page, 'target')).toBeVisible();
  await expect(node(page, id)).toHaveCount(0);
}

async function givePassword(page: Page): Promise<void> {
  await page.getByTestId('canopy-password-input').fill(PASSWORD);
  await page.getByTestId('canopy-password-submit').click();
}

for (const { id, writes } of SENDERS) {
  test(`${id}: with no dialog the write is sent`, async ({ page }) => {
    const { puts } = await open(page, {});
    await operate(page, id);
    await expect.poll(() => written(puts, pvOf(id))).toEqual(writes);
  });

  test(`${id}: behind the confirmation dialog the write is sent`, async ({ page }) => {
    const { puts } = await open(page, { confirmWrites: true });
    await operate(page, id);
    expect(puts.count).toBe(0);
    await page.getByTestId('canopy-write-confirm').click();
    await expect.poll(() => written(puts, pvOf(id))).toEqual(writes);
  });

  test(`${id}: behind its password, then the dialog, the write is sent`, async ({ page }) => {
    const { puts, socket } = await open(page, {
      extra: { writePasswordHash: HASH },
      confirmWrites: true,
    });
    await operate(page, id);
    expect(puts.count).toBe(0);
    await givePassword(page);
    await page.getByTestId('canopy-write-confirm').click();
    await expect.poll(() => written(puts, pvOf(id))).toEqual(writes);
    await settle(page, puts);
    // Written, the channel no node shows any more is let go.
    await expect
      .poll(() =>
        socket.pvFrames.some((f) => f.type === 'unsubscribe' && f.pvNames.includes(pvOf(id)))
      )
      .toBe(true);
  });
}

test('a password not given writes nothing and lets the channel go', async ({ page }) => {
  const { puts, socket } = await open(page, { extra: { writePasswordHash: HASH } });
  await operate(page, 'push');
  const letGo = () =>
    socket.pvFrames.some((f) => f.type === 'unsubscribe' && f.pvNames.includes(pvOf('push')));
  expect(letGo(), 'kept while the password is asked for').toBe(false);
  await page.getByTestId('canopy-password-cancel').click();
  await expect.poll(letGo).toBe(true);
  await expectNoWrite(page, puts, 0, 'no password, no write');
});

test('a channel lost while the password is asked for is not written', async ({ page }) => {
  const { puts, socket } = await open(page, { extra: { writePasswordHash: HASH } });
  await operate(page, 'push');
  await socket.update(pvOf('push'), { connected: false });
  await givePassword(page);
  await expect(page.getByTestId('canopy-write-toast')).toContainText(
    'The channel is not connected; nothing written'
  );
  await expectNoWrite(page, puts, 0, 'the channel is lost');
});
