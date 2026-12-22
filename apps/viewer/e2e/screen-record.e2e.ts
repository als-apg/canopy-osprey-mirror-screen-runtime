// window.__canopy.screenRecord on the built viewer (docs/screen-record.md).
//
// In mock mode, on a native screen (screen-builder), a converted one
// (bob-converter) and a screen with a tab container, the record the page
// publishes validates against screen-record.schema.json, and its widgets and
// channels are the nodes the page mounts and the channels their documents
// name: the same nodes in the same order, a node on a hidden tab page absent,
// the showing page of each tab container in `view.tabs`.
//
// On the hare harness the text-entry write spec uses (mocked PV socket,
// counted write route, confirmWrites off, so the screen's write gate sends a
// write at once), an operator write through a text input is in `writes`, its
// `old` equal to the widget channel's `opened` value.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute, WRITABLE_PV } from './hostFixture';

const PREFIX = '/x/y';
const HERE = dirname(fileURLToPath(import.meta.url));
const DRAFTS = join(HERE, 'fixtures', 'drafts');
const SCHEMA = join(HERE, '../../../packages/runtime/src/record/screen-record.schema.json');

// --- the schema ------------------------------------------------------------

interface Validator {
  (data: unknown): boolean;
  errors?: unknown[] | null;
}

// ajv (draft 2020-12) is reached through @slaclab/canopy-screen-ir, the
// package that depends on it, as the runtime's own schema test does.
function schemaValidator(): Validator {
  const require = createRequire(import.meta.url);
  const irSchema = require.resolve('@slaclab/canopy-screen-ir/schema.json');
  const Ajv = (
    createRequire(irSchema)('ajv/dist/2020') as {
      default: new (options: object) => { compile(schema: object): Validator };
    }
  ).default;
  const schema = JSON.parse(readFileSync(SCHEMA, 'utf8')) as object;
  return new Ajv({ allErrors: true, strict: true }).compile(schema);
}

const validate = schemaValidator();

// --- the record as the page gives it ---------------------------------------

interface RecordChannel {
  prop: string;
  name: string;
  write: string | null;
  connected: boolean | null;
  opened?: unknown;
}

interface RecordWidget {
  key: string;
  nodeId: string;
  type: string;
  parent: string | null;
  channels: RecordChannel[];
}

interface RecordWrite {
  channel: string;
  old: unknown;
  new: unknown;
  outcome: string;
}

interface ScreenRecord {
  status: string;
  valueSource: string;
  screen: { category: string; id: string; source: { type: string } };
  view: { tabs: { [key: string]: number } };
  widgets: RecordWidget[];
  writes: RecordWrite[];
  truncated: unknown;
}

/** The page's `full` record, after checking it is compact JSON the schema accepts. */
async function readRecord(page: Page): Promise<ScreenRecord> {
  const texts = await page.evaluate(() => {
    const canopy = (window as unknown as { __canopy?: { screenRecord?: () => unknown } }).__canopy;
    return canopy?.screenRecord?.() as { full: string; inline?: string } | null | undefined;
  });
  expect(texts, 'screenRecord() answers').toBeTruthy();
  const record = JSON.parse(texts!.full) as ScreenRecord;
  expect(JSON.stringify(record), 'full is compact JSON').toBe(texts!.full);
  const valid = validate(record);
  expect(valid ? [] : validate.errors, 'schema errors').toEqual([]);
  return record;
}

/** Opens a draft in the embed page and waits until its screen is drawn. */
async function openDrawn(page: Page, id: string): Promise<void> {
  await page.goto(`${PREFIX}/embed/drafts/${id}`);
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __canopy?: { screenStatus?: string } }).__canopy?.screenStatus
      )
    )
    .toBe('drawn');
}

/** The node ids the page mounts, in document order. */
function mountedIds(page: Page): Promise<(string | null)[]> {
  return page
    .locator('[data-node-id]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-node-id')));
}

interface DocNode {
  id: string;
  type: string;
  props?: { [key: string]: unknown };
  geometry?: unknown;
  children?: DocNode[];
}

/** Every node of a screen document, by id. */
function nodesById(root: DocNode): Map<string, DocNode> {
  const out = new Map<string, DocNode>();
  const walk = (node: DocNode) => {
    out.set(node.id, node);
    for (const child of node.children ?? []) walk(child);
  };
  walk(root);
  return out;
}

/** The record's widgets are the mounted nodes; their channels are the ones the nodes name. */
async function expectMatchesPage(page: Page, record: ScreenRecord, root: DocNode): Promise<void> {
  expect(
    record.widgets.map((w) => w.nodeId),
    'widgets are the mounted nodes, in order'
  ).toEqual(await mountedIds(page));
  const nodes = nodesById(root);
  const keys = new Set(record.widgets.map((w) => w.key));
  for (const [index, widget] of record.widgets.entries()) {
    const node = nodes.get(widget.nodeId);
    expect(node, `${widget.nodeId} is a node of the document`).toBeDefined();
    expect(widget.type, `${widget.nodeId} type`).toBe(node!.type);
    expect(widget.key, `${widget.nodeId} key`).toBe(`#${widget.nodeId}`);
    if (index === 0) expect(widget.parent, 'the root has no parent').toBeNull();
    else expect(keys.has(widget.parent ?? ''), `${widget.nodeId} parent is recorded`).toBe(true);
    const pv = node!.props?.['pv'];
    expect(
      widget.channels.map((c) => ({ prop: c.prop, name: c.name })),
      `${widget.nodeId} channels`
    ).toEqual(typeof pv === 'string' ? [{ prop: 'pv', name: pv }] : []);
    for (const channel of widget.channels) {
      expect(channel.connected, `${channel.name} connected`).toBe(true);
      expect(channel.opened, `${channel.name} opened`).toBeDefined();
    }
  }
}

interface ScreenDoc {
  metadata: { source: { type: string } };
  root: DocNode;
}

function fixture(id: string): ScreenDoc {
  return JSON.parse(readFileSync(join(DRAFTS, `${id}.screen.json`), 'utf8')) as ScreenDoc;
}

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

// --- mock mode: fixture screens --------------------------------------------

const FIXTURES = [
  { id: 'e2e-panel', source: 'screen-builder' },
  { id: 'converted-colours', source: 'bob-converter' },
];

for (const { id, source } of FIXTURES) {
  test(`a ${source} screen: the record is schema-valid and holds what the page mounts`, async ({
    page,
  }) => {
    const doc = fixture(id);
    expect(doc.metadata.source.type, 'the fixture is of the source named').toBe(source);
    await openDrawn(page, id);
    const record = await readRecord(page);
    expect(record.status).toBe('drawn');
    expect(record.valueSource).toBe('mock');
    expect(record.screen).toMatchObject({ category: 'drafts', id, source: { type: source } });
    expect(
      record.widgets.some((w) => w.channels.length > 0),
      'a widget holds a channel'
    ).toBe(true);
    expect(record.writes).toEqual([]);
    expect(record.truncated).toBeNull();
    await expectMatchesPage(page, record, doc.root);
  });
}

// --- mock mode: a tab container --------------------------------------------

// Served in place of a fixture draft, so the manifest sees no new file.
const TABBED = 'tabbed-b';

function tabbedScreen(): ScreenDoc {
  const tabPage = (id: string, text: string, pv: string): DocNode => ({
    id,
    type: 'group',
    props: { layoutMode: 'absolute' },
    geometry: at(10, 44, 380, 140),
    children: [
      { id: `${id}-label`, type: 'text-label', props: { text }, geometry: at(14, 48, 100, 18) },
      { id: `${id}-value`, type: 'pv-label', props: { pv }, geometry: at(14, 70, 120, 22) },
    ],
  });
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: TABBED,
    metadata: {
      title: 'Record tabs',
      source: { type: 'caqtdm-converter' },
      size: { width: 400, height: 200 },
    },
    macros: [],
    root: {
      id: 'rt-root',
      type: 'absolute-canvas',
      props: { width: 400, height: 200 },
      geometry: at(0, 0, 400, 200),
      children: [
        {
          id: 'rt-tabs',
          type: 'tabs',
          props: { tabs: ['One', 'Two'], tabHeight: 24 },
          geometry: at(10, 20, 380, 170),
          children: [
            tabPage('rt-page-1', 'first page', 'loc://rt_one?type=float&init=1.5'),
            tabPage('rt-page-2', 'second page', 'loc://rt_two?type=float&init=2.5'),
          ],
        },
      ],
    },
  } as ScreenDoc;
}

test('a screen with a tab container: only the showing page is recorded, and view names it', async ({
  page,
}) => {
  const doc = tabbedScreen();
  await page.route(`**${PREFIX}/drafts/${TABBED}.screen.json`, (route) =>
    route.fulfill({ json: doc })
  );
  await openDrawn(page, TABBED);
  await expect(page.getByText('first page', { exact: true })).toBeVisible();

  const first = await readRecord(page);
  await expectMatchesPage(page, first, doc.root);
  const firstIds = first.widgets.map((w) => w.nodeId);
  expect(firstIds).toContain('rt-page-1-value');
  expect(firstIds, 'the hidden page is not recorded').not.toContain('rt-page-2-value');
  expect(first.view.tabs).toEqual({ '#rt-tabs': 0 });

  await page.getByRole('tab', { name: 'Two' }).click();
  await expect(page.getByText('second page', { exact: true })).toBeVisible();
  await expect(page.getByText('first page', { exact: true })).toBeHidden();

  const second = await readRecord(page);
  await expectMatchesPage(page, second, doc.root);
  const secondIds = second.widgets.map((w) => w.nodeId);
  expect(secondIds).toContain('rt-page-2-value');
  expect(secondIds, 'the hidden page is not recorded').not.toContain('rt-page-1-value');
  expect(second.view.tabs).toEqual({ '#rt-tabs': 1 });
});

// --- hare mode: an operator write ------------------------------------------

// The text-entry write spec's draft, replaced in transit: no fixture file.
const WRITE_PROBE = 'write-probe';

function writeProbeScreen(): object {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: WRITE_PROBE,
    metadata: {
      title: 'Record writes',
      source: { type: 'caqtdm-converter' },
      size: { width: 400, height: 200 },
    },
    macros: [],
    root: {
      id: 'rw-root',
      type: 'absolute-canvas',
      props: { width: 400, height: 200 },
      geometry: at(0, 0, 400, 200),
      children: [
        {
          id: 'rw-entry',
          type: 'pv-text-input',
          props: { pv: WRITABLE_PV },
          geometry: at(10, 10, 140, 30),
        },
      ],
    },
  };
}

test('an operator write through a text input is in writes, old equal to the opened value', async ({
  page,
}) => {
  await installHareMock(page);
  // Registered after the mock's: this one answers config.json.
  await page.route('**/config.json', async (route) => {
    const response = await route.fetch();
    const config = (await response.json()) as { [key: string]: unknown };
    await route.fulfill({ response, json: { ...config, pvMode: 'hare', confirmWrites: false } });
  });
  await page.route(`**/drafts/${WRITE_PROBE}.screen.json`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: writeProbeScreen() });
  });
  const sent = await installPvWriteRoute(page);
  await page.goto(`${PREFIX}/embed/drafts/${WRITE_PROBE}`);
  const field = page.locator('[data-node-id="rw-entry"] input');
  await expect(field).toHaveValue('1.00');

  // The field shows the value a little before the page's screen status says
  // drawn; the record lists widgets only from then on.
  const entryChannel = (record: ScreenRecord) =>
    record.widgets
      .find((w) => w.nodeId === 'rw-entry')
      ?.channels.find((c) => c.name === WRITABLE_PV);
  await expect
    .poll(async () => entryChannel(await readRecord(page))?.opened, {
      message: 'the entry records its channel with an opened value',
    })
    .toBeDefined();
  const before = await readRecord(page);
  expect(before.status).toBe('drawn');
  expect(before.valueSource).toBe('live');
  expect(before.writes).toEqual([]);
  const channel = entryChannel(before);
  expect(channel!.write).toBe('setpoint');
  expect(channel!.opened, 'the opened value').toBe(1);

  await field.click();
  await field.fill('7');
  await field.press('Enter');
  await expect.poll(() => sent.count).toBe(1);

  await expect
    .poll(async () => (await readRecord(page)).writes.length, { message: 'the write is logged' })
    .toBe(1);
  const after = await readRecord(page);
  const write = after.writes[0]!;
  expect(write.channel).toBe(WRITABLE_PV);
  expect(write.old, 'old is the opened value').toEqual(channel!.opened);
  expect(Number(write.new), 'new is the value sent').toBe(7);
  expect(entryChannel(after)?.opened, 'the baseline outlives the write').toEqual(channel!.opened);
});
