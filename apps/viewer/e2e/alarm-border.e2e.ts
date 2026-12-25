// The alarm border of the widgets that have a border of their own (the digit
// wheel, the spin box, the two lamps) or a face without one (the button), read
// from the page's computed style. While the channel is in alarm the border
// shows its severity; once the alarm clears the widget is drawn as it was
// before. The screen is served in place of the E2E panel, so the manifest and
// the other specs see no new file.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { installHareMock } from './hostFixture';
import type { MachineSocket } from './hostFixture';

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;
const PV = 'E2E:ALARM:BORDER';

/** The dark theme's subtle border. */
const SUBTLE = '1px solid rgb(57, 57, 57)';
const ALARM = {
  MINOR: '2px solid rgb(255, 255, 0)',
  MAJOR: '2px solid rgb(255, 0, 0)',
  INVALID: '2px solid rgb(255, 255, 255)',
} as const;
const LOST = '2px solid rgb(255, 255, 255)';

/**
 * Each widget: its IR node, the element that carries the border, and the
 * border it has without an alarm and while its channel is not connected.
 */
const WIDGETS = [
  {
    name: 'digit wheel',
    type: 'pv-spinbox',
    props: { digitStepping: 'per-digit', integerDigits: 3, decimalDigits: 0 },
    box: '.carbon-pv-digit-wheel',
    resting: SUBTLE,
    lost: LOST,
  },
  {
    name: 'spin box',
    type: 'pv-spinbox',
    props: {},
    box: '.carbon-pv-spinbox',
    resting: SUBTLE,
    lost: LOST,
  },
  {
    name: 'LED',
    type: 'pv-led',
    props: {},
    box: '.carbon-pv-led',
    resting: '1px solid rgba(255, 255, 255, 0.1)',
    lost: SUBTLE,
  },
  {
    name: 'multi-state LED',
    type: 'pv-multi-state-led',
    props: { lineColor: '#123456', states: [{ value: 1, label: 'On', color: '#00ff00' }] },
    box: '.carbon-pv-multi-state-led',
    resting: '1px solid rgb(18, 52, 86)',
    lost: '1px solid rgb(18, 52, 86)',
  },
  {
    name: 'button',
    type: 'pv-button',
    props: { label: 'Go', pressValue: 1 },
    box: 'button',
    resting: '0px none',
    lost: LOST,
  },
] as const;

type Widget = (typeof WIDGETS)[number];

/** A screen holding `widget` twice on one channel: with the alarm border asked for, and without. */
function panel(widget: Widget) {
  const node = (id: string, x: number, props: object) => ({
    id,
    type: widget.type,
    props: { pv: PV, ...widget.props, ...props },
    geometry: { x, y: 20, width: 90, height: 50 },
  });
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'E2E Panel',
      source: { type: 'hand-authored' },
      size: { width: 300, height: 100 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: 300, height: 100 },
      geometry: { x: 0, y: 0, width: 300, height: 100 },
      children: [node('asked', 10, { alarmBorder: true }), node('not-asked', 150, {})],
    },
  };
}

/** The computed border; a border that takes no room reads `0px none`, whatever its colour. */
const border = (page: Page, id: string, widget: Widget) =>
  page
    .locator(`[data-node-id="${id}"] ${widget.box}`)
    .first()
    .evaluate((el) => {
      const s = getComputedStyle(el);
      return s.borderTopStyle === 'none' ? '0px none' : s.border;
    });

async function open(
  page: Page,
  widget: Widget,
  channel: Parameters<MachineSocket['update']>[1]
): Promise<MachineSocket> {
  const socket = await installHareMock(page, {
    channels: { [PV]: { value: 1, ...channel } },
    writableByDefault: true,
  });
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel(widget) })
  );
  await page.goto(PANEL);
  await expect(page.locator('[data-node-id="not-asked"]')).toBeVisible();
  return socket;
}

for (const widget of WIDGETS) {
  test.describe(`${widget.name} alarm border`, () => {
    const shows = (page: Page, id: string, want: string, when: string) =>
      expect.poll(() => border(page, id, widget), { message: `${id}, ${when}` }).toBe(want);

    test('a channel that connects without an alarm leaves the border as it is without one', async ({
      page,
    }) => {
      const socket = await open(page, widget, { connected: false });
      await shows(page, 'asked', widget.lost, 'not connected');
      await socket.update(PV, { connected: true });
      await shows(page, 'asked', widget.resting, 'connected');
      await shows(page, 'not-asked', widget.resting, 'connected');
    });

    test('the border follows the severity and comes back when the alarm clears', async ({
      page,
    }) => {
      const socket = await open(page, widget, {});
      await shows(page, 'asked', widget.resting, 'at first');
      for (const severity of ['MINOR', 'MAJOR', 'INVALID'] as const) {
        await socket.update(PV, { severity });
        await shows(page, 'asked', ALARM[severity], severity);
        expect(await border(page, 'not-asked', widget)).toBe(widget.resting);
        await socket.update(PV, { severity: 'NO_ALARM' });
        await shows(page, 'asked', widget.resting, `${severity} cleared`);
      }
      await socket.update(PV, { connected: false });
      await shows(page, 'asked', widget.lost, 'connection lost');
      await socket.update(PV, { connected: true });
      await shows(page, 'asked', widget.resting, 'connected again');
    });
  });
}
