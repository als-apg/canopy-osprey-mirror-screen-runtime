// The record of a tool's view on the built viewer: logging it, opening it
// again, and an agent's reads and commands. The Waveform page is a stand-in that
// speaks the record messages (fixtures/record-tool/record-tool.js says how it
// behaves), and the host's log and record routes, its page and the control target
// are mocked (recordFixture.ts). So what is checked here is the viewer's side:
// what it asks the tool, what it adds to the record, where it sends it, what it
// keeps, and what it tells the operator.

import type { APIRequestContext, FrameLocator, Page } from '@playwright/test';
import { expect, test } from './collectionsFixture';
import { PREFIX as MOUNT, TABS_KEY, seedDock, seedTabs, tileBar } from './dockHelpers';
import type { Layout } from './dockHelpers';
import { heartbeat } from './machineFrames';
import {
  checkedRecord,
  checkedToolRecord,
  exampleToolRecord,
  installRecordHost,
  openDraftMessage,
  openInHost,
  recordTool,
} from './recordFixture';
import type {
  HostedViewer,
  PostedEntry,
  RecordReply,
  RecordToolState,
  ToolRecord,
} from './recordFixture';

const SCREEN = 'drafts/e2e-panel';
const WAVEFORM = '@waveform';
/** What the mocked control target says of itself (hostFixture.ts probeHeartbeat). */
const PROBE = { label: 'Probe', binding: 'probe@1' };
const OTHER = { label: 'Other', binding: 'other@1' };
const TARGET_CHANGE = heartbeat({ backend: 'other', ...OTHER });

// --- the records the host holds -----------------------------------------------

const SOURCE = '1-entry-7';
const PRODUCTION = { label: 'Production', binding: 'prod@3' };
const EXAMPLE = exampleToolRecord();
const CHANNELS = EXAMPLE.tool.settings.pvs as string[];
/** The example's own settings as the stand-in reports them, none of them a default. */
const SETTINGS_QUERY = 'xaxis=source&delta=1';
const LIVE_QUERY = `${CHANNELS.map((pv) => `pv=${pv}`).join('&')}&${SETTINGS_QUERY}`;
const RECORDED: RecordReply = {
  source: SOURCE,
  targets: [PRODUCTION],
  sameTarget: false,
  record: EXAMPLE,
};
/** The same view without its held shot and its drawing: live, its query says all of it. */
const PLAIN: RecordReply = {
  ...RECORDED,
  source: '2-entry-7',
  record: {
    ...EXAMPLE,
    tool: { ...EXAMPLE.tool, settings: { ...EXAMPLE.tool.settings, drawings: [] } },
    curves: EXAMPLE.curves.filter(({ role }) => role !== 'held'),
  },
};
/** Where the curves of RECORDED come from, as a later record has to say. */
const PROVENANCE = {
  source: SOURCE,
  target: EXAMPLE.target,
  valueSource: EXAMPLE.valueSource,
  capturedAt: EXAMPLE.capturedAt,
};

/** The URL below the mount that a host's button opens. */
const recordUrl = (source: string, show: 'live' | 'recorded') =>
  `embed/${WAVEFORM}?_canopyRecord=${source}&_canopyShow=${show}`;

// --- the page -------------------------------------------------------------------

// The notices state times in the browser's own form.
test.use({ locale: 'en-US', timezoneId: 'UTC' });

type Root = Page | FrameLocator;

const toolFrame = (root: Root, key = WAVEFORM) => root.locator(`iframe[data-tab-key="${key}"]`);
const toolPage = (root: Root, key = WAVEFORM) => root.frameLocator(`iframe[data-tab-key="${key}"]`);
/** The toast that says `text`. */
const toast = (root: Root, text: string) => root.getByRole('status').filter({ hasText: text });
const recordBar = (root: Root) => root.getByTestId('canopy-record-bar');

/** The workspace in the host, which opens the first screen; a reload brings its own tabs back. */
async function openWorkspace(page: Page): Promise<HostedViewer> {
  const host = await openInHost(page, 'embed/');
  await expect(host.frame.getByRole('tab')).toHaveCount(1);
  return host;
}

/** The operator adds `channel` in the tool as a live curve. */
async function addCurve(root: Root, channel: string): Promise<void> {
  await toolPage(root).getByLabel('Channel').fill(channel);
  await toolPage(root).getByRole('button', { name: 'Add curve' }).click();
  await expect(toolPage(root).getByText(`${channel}, live`)).toBeVisible();
}

interface StoredInstance {
  query: string | null;
  record?: { source: string; show: string };
  live?: boolean;
}

/** What the workspace keeps of the tool tab `key`; `page` or the frame of a host shares the storage. */
async function kept(page: Page, key = WAVEFORM): Promise<StoredInstance | undefined> {
  const text = await page.evaluate((name) => sessionStorage.getItem(name), TABS_KEY);
  const tabs = JSON.parse(text ?? '{}') as { instances?: Record<string, StoredInstance> };
  const instance = tabs.instances?.[key];
  if (instance === undefined) return undefined;
  const { query, record, live } = instance;
  return { query, ...(record && { record }), ...(live !== undefined && { live }) };
}

const requests = (tool: RecordToolState, type: string) =>
  tool.received.filter((message) => message.type === type);

/** The frame's own query and page keys, without the theme. */
function addressOf({ url }: RecordToolState): string {
  return new URL(url).search
    .slice(1)
    .split('&')
    .filter((pair) => !/^(theme|embedded|hostbar)=/.test(pair))
    .join('&');
}

/**
 * Checks that the entry holds exactly the tool's answer to its last request and
 * the viewer's own fields, and gives the record back.
 */
function expectLogged(
  entry: Pick<PostedEntry, 'record' | 'image'>,
  tool: RecordToolState,
  target: { label: string; binding: string },
  since: number
): ToolRecord {
  const record = checkedToolRecord(entry.record);
  const { part, image } = tool.answers.at(-1)!;
  const { capturedAt, ...rest } = record;
  expect(rest).toEqual({
    ...part,
    tool: { ...(part.tool as object), title: 'Waveform' },
    format: 'canopy-screen-record',
    version: 1,
    kind: 'tool',
    origin: 'window',
    valueSource: 'live',
    target,
  });
  expect(Date.parse(capturedAt)).toBeGreaterThanOrEqual(since);
  expect(Date.parse(capturedAt)).toBeLessThanOrEqual(Date.now());
  expect(entry.image, "the picture is the tool's, byte for byte").toBe(image);
  const { maxBytes } = requests(tool, 'canopy:tool-capture').at(-1)!;
  // 1 MiB for the record, less the viewer's own fields.
  expect(maxBytes).toBeLessThan(1_048_576);
  expect(maxBytes).toBeGreaterThan(1_047_000);
  return record;
}

// --- logging ---------------------------------------------------------------------

test("the host's header logs the view, and adds the next one to the open draft", async ({
  page,
}) => {
  const { log } = await installRecordHost(page);
  const host = await openInHost(page, `embed/${WAVEFORM}`);
  await addCurve(host.frame, 'E2E:WAVE:A');
  await expect(host.headerButton('Log this view')).toBeVisible();
  await expect(host.headerButton('Add to open draft'), 'no draft is open').toHaveCount(0);

  const since = Date.now();
  log.draft = 'draft-1'; // What the route names once it has taken the entry.
  await host.headerButton('Log this view').click();
  await expect(toast(host.frame, 'Draft created')).toBeVisible();
  expect(log.entries).toHaveLength(1);
  expect(log.entries[0]!.draft, 'a new draft').toBeNull();
  expect(log.entries[0]!.imageName).toMatch(/^waveform.*\.png$/);
  const tool = await recordTool(toolFrame(host.frame));
  const record = expectLogged(log.entries[0]!, tool, PROBE, since);
  expect(record.curves.map(({ channel }) => channel)).toEqual(['E2E:WAVE:A']);
  // The host opens the draft from the message the route made for it.
  expect(await host.messages()).toContainEqual(openDraftMessage(1));

  await addCurve(host.frame, 'E2E:WAVE:B');
  await host.headerButton('Add to open draft').click();
  await expect(toast(host.frame, 'Added to draft')).toBeVisible();
  expect(log.entries).toHaveLength(2);
  expect(log.entries[1]!.draft).toBe('draft-1');
  const later = await recordTool(toolFrame(host.frame));
  const added = expectLogged(log.entries[1]!, later, PROBE, since);
  expect(added.curves.map(({ channel }) => channel)).toEqual(['E2E:WAVE:A', 'E2E:WAVE:B']);
  expect(await host.messages()).toContainEqual(openDraftMessage(2));
});

const SIDE_BY_SIDE: Layout = {
  split: 'row',
  items: [
    { tile: 't1', tabs: [SCREEN], showing: SCREEN },
    { tile: 't2', tabs: [WAVEFORM], showing: WAVEFORM },
  ],
};

/** The screen and the tool in a tile each, the screen's focused. */
async function openTiles(page: Page): Promise<void> {
  await seedDock(page, { keys: [SCREEN, WAVEFORM], active: SCREEN }, SIDE_BY_SIDE);
  await page.goto(`${MOUNT}/embed/${SCREEN}`);
  await expect(toolPage(page).getByRole('button', { name: 'Add curve' })).toBeVisible();
}

test('a tile bar logs the view of its own tile, and adds it to the open draft', async ({
  page,
}) => {
  const { log } = await installRecordHost(page);
  await openTiles(page);
  await addCurve(page, 'E2E:WAVE:A');
  const menu = page.getByRole('menu', { name: 'Log' });
  const openMenu = () => tileBar(page, WAVEFORM).getByRole('button', { name: 'Log' }).click();

  const since = Date.now();
  await openMenu();
  await expect(menu.getByRole('menuitem')).toHaveText(['Log this view']);
  await menu.getByRole('menuitem', { name: 'Log this view' }).click();
  await expect(toast(page, 'Draft created')).toBeVisible();
  expect(log.entries).toHaveLength(1);
  expect(log.entries[0]!.draft).toBeNull();
  expectLogged(log.entries[0]!, await recordTool(toolFrame(page)), PROBE, since);

  // Another window opened a draft: the menu asks when it opens.
  log.draft = 'draft-9';
  await openMenu();
  await expect(menu.getByRole('menuitem')).toHaveText(['Log this view', 'Add to open draft']);
  await menu.getByRole('menuitem', { name: 'Add to open draft' }).click();
  await expect(toast(page, 'Added to draft')).toBeVisible();
  expect(log.entries).toHaveLength(2);
  expect(log.entries[1]!.draft).toBe('draft-9');
  expectLogged(log.entries[1]!, await recordTool(toolFrame(page)), PROBE, since);

  log.refusal = 'The entry is too large.';
  await openMenu();
  await menu.getByRole('menuitem', { name: 'Log this view' }).click();
  await expect(toast(page, 'Log this view failed: The entry is too large.')).toBeVisible();
  expect(log.entries).toHaveLength(2);
});

test('a tool without records has no log action in a tile bar', async ({ page }) => {
  await installRecordHost(page, { waveform: { records: undefined } });
  await openTiles(page);
  await expect(tileBar(page, WAVEFORM).getByRole('button', { name: 'Save view' })).toBeVisible();
  await expect(tileBar(page, WAVEFORM).getByRole('button', { name: 'Log' })).toHaveCount(0);
});

test("a tool without records has no log action in the host's header", async ({ page }) => {
  await installRecordHost(page, { waveform: { records: undefined } });
  const host = await openInHost(page, `embed/${WAVEFORM}`);
  await expect(host.headerButton('Save view')).toBeVisible();
  await expect(host.headerButton('Log this view')).toHaveCount(0);
});

// --- opening a record again --------------------------------------------------------

// A default query of the deployment is for ordinary tabs only.
for (const query of ['', 'pv=E2E:DEFAULT&xaxis=index']) {
  test(`Show recorded opens the record, also after a reload (default query '${query}')`, async ({
    page,
  }) => {
    const { asked } = await installRecordHost(page, {
      waveform: { query },
      replies: [RECORDED],
    });
    // The host loads the viewer at the button's URL.
    const host = await openInHost(page, recordUrl(SOURCE, 'recorded'));
    const notice = /^This view shows data recorded on Production, Dec 21, 2026, 4:05:12\sPM\.$/;
    await expect(recordBar(host.frame)).toHaveText(notice);

    const tool = await recordTool(toolFrame(host.frame));
    expect(addressOf(tool), 'the page waits for the record, without a query').toBe('fromrecord=1');
    expect(requests(tool, 'canopy:tool-open')).toEqual([
      expect.objectContaining({ version: 1, show: 'recorded', source: SOURCE, record: EXAMPLE }),
    ]);
    expect(tool.curves).toEqual([
      ['Orbit X', 'recorded'],
      ['Orbit X', 'recorded'],
      ['Orbit X, held', 'recorded'],
    ]);
    const stored = {
      query: SETTINGS_QUERY,
      record: { source: SOURCE, show: 'recorded' },
      live: false,
    };
    await expect.poll(() => kept(page)).toEqual(stored);
    expect(asked).toEqual([SOURCE]);

    await page.reload();
    await expect(recordBar(host.frame)).toHaveText(notice);
    const again = await recordTool(toolFrame(host.frame));
    expect(again.id).not.toBe(tool.id);
    expect(addressOf(again)).toBe(`${SETTINGS_QUERY}&fromrecord=1`);
    expect(requests(again, 'canopy:tool-open')).toEqual([
      expect.objectContaining({ show: 'recorded', source: SOURCE, record: EXAMPLE }),
    ]);
    expect(again.curves).toEqual(tool.curves);
    expect(await kept(page)).toEqual(stored);
    await expect(toolFrame(host.frame)).toHaveCount(1);
  });
}

test('Reopen live opens the settings live beside an open tab, and names another target', async ({
  page,
}) => {
  await installRecordHost(page, { replies: [RECORDED] });
  const host = await openWorkspace(page);
  await host.navigate(recordUrl(SOURCE, 'live'));
  const notice = 'This view was recorded on Production. The target now is Probe.';
  await expect(recordBar(host.frame)).toHaveText(notice);
  await expect(host.frame.getByRole('tab')).toHaveCount(2);

  const tool = await recordTool(toolFrame(host.frame));
  expect(requests(tool, 'canopy:tool-open')).toEqual([
    expect.objectContaining({ version: 1, show: 'live', source: SOURCE, record: EXAMPLE }),
  ]);
  const curves = [...CHANNELS.map((pv) => [pv, 'live']), ['Orbit X, held', 'recorded']];
  expect(tool.curves).toEqual(curves);
  const stored = { query: LIVE_QUERY, record: { source: SOURCE, show: 'live' }, live: true };
  await expect.poll(() => kept(page)).toEqual(stored);

  await page.reload();
  await expect(recordBar(host.frame)).toHaveText(notice);
  const again = await recordTool(toolFrame(host.frame));
  expect(addressOf(again)).toBe(`${LIVE_QUERY}&fromrecord=1`);
  expect(again.curves).toEqual(curves);
  expect(await kept(page)).toEqual(stored);

  // The same button again: the tab that shows it is there already.
  await host.navigate(`embed/${SCREEN}`);
  await expect(toolFrame(host.frame)).toBeHidden();
  await host.navigate(recordUrl(SOURCE, 'live'));
  await expect(toolFrame(host.frame)).toBeVisible();
  await expect(toolFrame(host.frame)).toHaveCount(1);
  expect((await recordTool(toolFrame(host.frame))).id).toBe(again.id);
});

test('Reopen live on the recorded target has nothing to say', async ({ page }) => {
  const onProbe = {
    ...RECORDED,
    targets: [{ label: 'Probe', binding: 'probe@8' }],
    sameTarget: true,
  };
  await installRecordHost(page, { replies: [onProbe] });
  const host = await openWorkspace(page);
  await host.navigate(recordUrl(SOURCE, 'live'));
  await expect.poll(async () => (await kept(page))?.live).toBe(true);
  await expect(recordBar(host.frame)).toHaveCount(0);
});

test('a view that its query alone shows becomes an ordinary tab', async ({ page }) => {
  const { asked } = await installRecordHost(page, { replies: [PLAIN] });
  const host = await openWorkspace(page);
  await host.navigate(recordUrl(PLAIN.source, 'live'));
  await expect.poll(() => kept(page)).toEqual({ query: LIVE_QUERY });
  const tool = await recordTool(toolFrame(host.frame));
  expect(addressOf(tool), 'the frame was not loaded again').toBe('fromrecord=1');
  expect(tool.curves).toEqual(CHANNELS.map((pv) => [pv, 'live']));
  expect(asked).toEqual([PLAIN.source]);

  await page.reload();
  await expect(toolPage(host.frame).getByText(`${CHANNELS[0]}, live`)).toBeVisible();
  const again = await recordTool(toolFrame(host.frame));
  expect(addressOf(again)).toBe(LIVE_QUERY);
  expect(requests(again, 'canopy:tool-open')).toEqual([]);
  expect(asked, 'the record is not needed any more').toEqual([PLAIN.source]);
  await expect(recordBar(host.frame)).toHaveCount(0);
});

for (const { why, reply, text } of [
  {
    why: 'the host refuses it',
    reply: { source: SOURCE, refused: 'settings_version' },
    text: 'The tool cannot read the version of its settings in this record.',
  },
  { why: 'the host does not have it', reply: undefined, text: 'There is no such record.' },
  {
    why: 'the tool refuses it',
    reply: {
      ...RECORDED,
      record: { ...EXAMPLE, tool: { ...EXAMPLE.tool, settings: {} } },
    },
    text: 'The record names no channels.',
  },
]) {
  test(`the bar says why a record cannot be opened: ${why}`, async ({ page }) => {
    await installRecordHost(page, { replies: reply ? [reply] : [] });
    const host = await openInHost(page, recordUrl(SOURCE, 'recorded'));
    await expect(recordBar(host.frame)).toHaveText(
      `The record ${SOURCE} cannot be opened. ${text}`
    );
    expect((await recordTool(toolFrame(host.frame))).curves).toEqual([]);
  });
}

// --- another control target ----------------------------------------------------------

test('a change of the target rebuilds a view with live curves', async ({ page }) => {
  const { socket } = await installRecordHost(page, { replies: [RECORDED] });
  const host = await openWorkspace(page);
  await host.navigate(recordUrl(SOURCE, 'live'));
  await expect(recordBar(host.frame)).toContainText('The target now is Probe.');
  const before = await recordTool(toolFrame(host.frame));

  await socket.send(TARGET_CHANGE);
  await expect(recordBar(host.frame)).toHaveText(
    'This view was recorded on Production. The target now is Other.'
  );
  await expect.poll(async () => (await recordTool(toolFrame(host.frame))).id).not.toBe(before.id);
  await expect(toolPage(host.frame).getByText('Orbit X, held, recorded')).toBeVisible();
  const after = await recordTool(toolFrame(host.frame));
  expect(addressOf(after)).toBe(`${LIVE_QUERY}&fromrecord=1`);
  expect(requests(after, 'canopy:tool-open')).toHaveLength(1);
  expect(after.curves).toEqual(before.curves);
});

test('a recorded view outlives a change of the target; a curve added later is of the new one', async ({
  page,
}) => {
  const { socket, log } = await installRecordHost(page, { replies: [RECORDED] });
  const host = await openWorkspace(page);
  await host.navigate(recordUrl(SOURCE, 'recorded'));
  await expect(recordBar(host.frame)).toContainText('This view shows data recorded on Production');
  await expect.poll(async () => (await kept(page))?.live).toBe(false);
  const before = await recordTool(toolFrame(host.frame));

  // An ordinary tool tab beside it is built again, so the change has arrived.
  await host.navigate(`embed/${WAVEFORM}/2`);
  const ordinary = await recordTool(toolFrame(host.frame, `${WAVEFORM}/2`));
  await socket.send(TARGET_CHANGE);
  await expect
    .poll(async () => (await recordTool(toolFrame(host.frame, `${WAVEFORM}/2`))).id)
    .not.toBe(ordinary.id);
  await host.navigate(`embed/${WAVEFORM}`);
  await expect(toolFrame(host.frame)).toBeVisible();
  const after = await recordTool(toolFrame(host.frame));
  expect(after.id, 'the frame stayed').toBe(before.id);
  expect(requests(after, 'canopy:tool-open')).toHaveLength(1);

  await addCurve(host.frame, 'E2E:WAVE:A');
  await expect
    .poll(() => kept(page))
    .toEqual({
      query: `pv=E2E:WAVE:A&${SETTINGS_QUERY}`,
      record: { source: SOURCE, show: 'recorded' },
      live: true,
    });
  const since = Date.now();
  await host.headerButton('Log this view').click();
  await expect(toast(host.frame, 'Draft created')).toBeVisible();
  const tool = await recordTool(toolFrame(host.frame));
  expect(tool.id).toBe(before.id);
  const record = expectLogged(log.entries[0]!, tool, OTHER, since);
  expect(record.mode).toBe('recorded');
  expect(record.curves.map(({ channel, recorded }) => [channel, recorded])).toEqual([
    ['E2E:WAVE:A', null],
    [CHANNELS[0], PROVENANCE],
    [CHANNELS[0], PROVENANCE],
    [CHANNELS[0], PROVENANCE],
  ]);

  // Now it has a live curve, so the next change builds it again.
  await socket.send(heartbeat());
  await expect.poll(async () => (await recordTool(toolFrame(host.frame))).id).not.toBe(before.id);
  await expect(toolPage(host.frame).getByText('E2E:WAVE:A, live')).toBeVisible();
  expect((await recordTool(toolFrame(host.frame))).curves).toEqual(tool.curves);
});

// --- the agent -----------------------------------------------------------------------

interface AgentDoc {
  activeWindow: string | null;
  connected: boolean;
  shown: boolean;
  state: {
    tabs: { key: string }[];
    active: string | null;
    instances: Record<string, { query: string; record?: object }>;
  } | null;
}

interface AgentAnswer extends AgentDoc {
  batch: { id: string | null; status: string; results: Record<string, unknown>[] };
}

interface WindowRead {
  record?: string;
  image?: string;
  reason?: string;
}

/** The agent's calls on this test's own hub (server.mjs, workspaceHub.mjs). */
class Agent {
  constructor(private readonly api: APIRequestContext) {}

  private async post<T>(route: string, data: object): Promise<T> {
    const response = await this.api.post(`${MOUNT}/${route}`, { data });
    expect(response.ok(), `POST ${route}: ${response.status()}`).toBe(true);
    return (await response.json()) as T;
  }

  async workspace(): Promise<AgentDoc> {
    return (await (await this.api.get(`${MOUNT}/__workspace`)).json()) as AgentDoc;
  }

  /** Waits until a window with `active` in front is the agent's. */
  async sees(active: string): Promise<void> {
    await expect
      .poll(async () => {
        const { connected, shown, state } = await this.workspace();
        return connected && shown && state?.active;
      })
      .toBe(active);
  }

  /** The window read: `{record, image}` or `{reason}`. */
  read(): Promise<WindowRead> {
    return this.post('__workspace-read', {});
  }

  /** Sends one command and waits for its result; the answer has the state posted with it. */
  async send(cmd: string, args: object): Promise<AgentAnswer> {
    const call = { commands: [{ cmd, args }], wait_s: 10 };
    return this.post('__workspace-enqueue', call);
  }
}

const agentTest = test.extend<{ agent: Agent }>({
  agent: async ({ collectionsApi }, provide) => {
    const reset = await collectionsApi.post(`${MOUNT}/__workspace-reset?mode=on`);
    expect(reset.ok(), `workspace reset: ${reset.status()}`).toBe(true);
    await provide(new Agent(collectionsApi));
  },
});

/** The width and height of the PNG in `base64`. */
function pngSize(base64: string): [number, number] {
  const png = Buffer.from(base64, 'base64');
  expect(png.toString('latin1', 1, 4)).toBe('PNG');
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}

agentTest('the window read of a screen gives its record and picture', async ({ page, agent }) => {
  await installRecordHost(page);
  await page.goto(`${MOUNT}/embed/${SCREEN}`);
  await agent.sees(SCREEN);
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __canopy?: { screenStatus?: string } }).__canopy?.screenStatus
      )
    )
    .toBe('drawn');
  const { record, image, reason } = await agent.read();
  expect(reason).toBeUndefined();
  const { screen, widgets } = checkedRecord(record!);
  expect(`${screen.category}/${screen.id}`).toBe(SCREEN);
  expect(widgets.length).toBeGreaterThan(0);
  const [width, height] = pngSize(image!);
  expect(width).toBeGreaterThan(100);
  expect(height).toBeGreaterThan(100);
});

agentTest('the window read of a tool tab gives its record and picture', async ({ page, agent }) => {
  await installRecordHost(page);
  await page.goto(`${MOUNT}/embed/${WAVEFORM}`);
  await addCurve(page, 'E2E:WAVE:A');
  await agent.sees(WAVEFORM);
  const since = Date.now();
  const { record, image, reason } = await agent.read();
  expect(reason).toBeUndefined();
  const tool = await recordTool(toolFrame(page));
  const { curves } = expectLogged({ record: record!, image: image! }, tool, PROBE, since);
  expect(curves.map(({ channel }) => channel)).toEqual(['E2E:WAVE:A']);
});

agentTest('the window read of a tool without records is refused', async ({ page, agent }) => {
  await installRecordHost(page, { waveform: { records: undefined } });
  await page.goto(`${MOUNT}/embed/${WAVEFORM}`);
  await agent.sees(WAVEFORM);
  expect(await agent.read()).toEqual({ reason: 'not_a_screen' });
});

agentTest(
  'a command opens a record, and set_query adds a live curve to it',
  async ({ page, agent }) => {
    await installRecordHost(page, { replies: [RECORDED] });
    await seedTabs(page, { keys: [SCREEN], active: SCREEN });
    await page.goto(`${MOUNT}/embed/${SCREEN}`);
    await agent.sees(SCREEN);

    const shown = { source: SOURCE, show: 'recorded' };
    const opened = await agent.send('open_tool', {
      tool: 'waveform',
      record: SOURCE,
      show: 'recorded',
    });
    expect(opened.batch).toMatchObject({
      status: 'done',
      results: [{ status: 'applied', changed: true, key: WAVEFORM }],
    });
    expect(opened.state?.active).toBe(WAVEFORM);
    expect(opened.state?.instances[WAVEFORM]).toMatchObject({
      query: SETTINGS_QUERY,
      record: shown,
    });
    const recorded = (await recordTool(toolFrame(page))).curves;
    expect(recorded).toHaveLength(3);
    expect(recorded.every(([, kind]) => kind === 'recorded')).toBe(true);

    const query = `pv=E2E:WAVE:A&${SETTINGS_QUERY}`;
    const added = await agent.send('set_query', { key: WAVEFORM, query });
    expect(added.batch).toMatchObject({
      status: 'done',
      results: [{ status: 'applied', changed: true, previous_query: SETTINGS_QUERY }],
    });
    expect(added.state?.instances[WAVEFORM]).toMatchObject({ query, record: shown });
    const tool = await recordTool(toolFrame(page));
    expect(addressOf(tool)).toBe(`${query}&fromrecord=1`);
    expect(tool.curves).toEqual([['E2E:WAVE:A', 'live'], ...recorded]);
    expect(await kept(page)).toEqual({ query, record: shown, live: true });
  }
);

agentTest('a command says why a record does not open', async ({ page, agent }) => {
  await installRecordHost(page);
  await page.goto(`${MOUNT}/embed/${SCREEN}`);
  await agent.sees(SCREEN);
  const args = { tool: 'waveform', record: SOURCE, show: 'live' };
  const { batch } = await agent.send('open_tool', args);
  expect(batch.results).toEqual([
    expect.objectContaining({ status: 'rejected', reason: 'not_found' }),
  ]);
});
