// Records in the browser specs: the screen record of a page
// (window.__canopy.screenRecord), read and checked against
// screen-record.schema.json; and what the record of a tool's view needs around
// the viewer: a stand-in tool page (fixtures/record-tool/), the host's log and
// record routes, and a host page (fixtures/record-host/).

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from '@playwright/test';
import type { Frame, FrameLocator, Locator, Page } from '@playwright/test';
import { toolRecordErrors } from '../../../packages/runtime/src/record/types';
import type { ToolRecord } from '../../../packages/runtime/src/record/types';
import { installHareMock } from './hostFixture';
import type { MachineSocket } from './hostFixture';

export type { ToolRecord };

const HERE = dirname(fileURLToPath(import.meta.url));
const RECORDS = join(HERE, '../../../packages/runtime/src/record');
const SCHEMA = join(RECORDS, 'screen-record.schema.json');
const EXAMPLES = join(RECORDS, 'fixtures');
const FIXTURES = join(HERE, 'fixtures');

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

export interface RecordChannel {
  prop: string;
  name: string;
  write: string | null;
  connected: boolean | null;
  display?: string;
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
  old?: unknown;
  new?: unknown;
  array?: { length: number; changed: object[]; more: number };
  outcome: string;
}

export interface ScreenRecord {
  status: string;
  valueSource: string;
  screen: {
    category: string;
    id: string;
    macros: { [name: string]: string };
    source: { type: string };
  };
  openedAt: string;
  view: { tabs: { [key: string]: number } };
  widgets: RecordWidget[];
  writes: RecordWrite[];
  truncated: unknown;
}

/**
 * The page's `full` record once its screen is drawn, after checking it is
 * compact JSON the schema accepts. A screen shows its widgets a little before
 * the page calls it drawn; until then the record is `unfinished` and lists no
 * widgets, so it is waited out here and never returned.
 */
export async function readRecord(page: Page): Promise<ScreenRecord> {
  let full = '';
  await expect
    .poll(
      async () => {
        const texts = await page.evaluate(() => {
          const canopy = (window as unknown as { __canopy?: { screenRecord?: () => unknown } })
            .__canopy;
          return canopy?.screenRecord?.() as { full: string } | null | undefined;
        });
        if (!texts) return 'no record';
        full = texts.full;
        return (JSON.parse(full) as ScreenRecord).status;
      },
      { message: 'the record is of a drawn screen' }
    )
    .toBe('drawn');
  return checkedRecord(full);
}

function checked(text: string): unknown {
  const record: unknown = JSON.parse(text);
  expect(JSON.stringify(record), 'the text is compact JSON').toBe(text);
  const valid = validate(record);
  expect(valid ? [] : validate.errors, 'schema errors').toEqual([]);
  return record;
}

/** The record in `text`, after checking it is compact JSON the schema accepts. */
export function checkedRecord(text: string): ScreenRecord {
  return checked(text) as ScreenRecord;
}

/** The record of a tool's view in `text`, after checking it like checkedRecord and by the rules beside the schema. */
export function checkedToolRecord(text: string): ToolRecord {
  const record = checked(text) as ToolRecord;
  expect(record.kind).toBe('tool');
  expect(toolRecordErrors(record), 'broken rules').toEqual([]);
  return record;
}

// --- records of a tool's view -------------------------------------------------

/** The runtime's example record of a Waveform view: live channels, a trail, a held shot, a drawing. */
export function exampleToolRecord(): ToolRecord {
  return checkedToolRecord(
    JSON.stringify(JSON.parse(readFileSync(join(EXAMPLES, 'waveform.json'), 'utf8')))
  );
}

/** What the host's record route answers for one record. */
export interface RecordReply {
  source: string;
  targets?: { label: string | null; binding: string | null }[];
  sameTarget?: boolean;
  record?: object;
  refused?: string;
}

/** One entry the viewer posted to the host's log. */
export interface PostedEntry {
  /** The record's text. */
  record: string;
  /** The picture in base64, and its file name. */
  image: string;
  imageName: string;
  /** The draft it goes to; null for a new one. */
  draft: string | null;
}

export interface RecordHostOptions {
  /** More keys of the Waveform tool's entry in config.json; `records` is there unless set undefined. */
  waveform?: { query?: string; records?: object };
  /** What the record route answers, by source id; any other id is a 404. */
  replies?: readonly RecordReply[];
}

/** The mocked host around the viewer, as a spec drives it. */
export interface RecordHost {
  socket: MachineSocket;
  log: {
    /** The caller's open draft, as the route names it. */
    draft: string | null;
    /** Why the route refuses the next entries; null to take them. */
    refusal: string | null;
    readonly entries: readonly PostedEntry[];
  };
  /** The source ids asked for so far. */
  readonly asked: readonly string[];
}

/** The object the log route gives back for entry `n`, for the viewer to post to its parent. */
export const openDraftMessage = (n: number) => ({ type: 'host-open-draft', draft: `draft-${n}` });

/**
 * Mocks what the viewer needs to log and reopen a tool's view: a live control
 * target (hostFixture.ts), the stand-in tool as the Waveform page, the log
 * route and the record route. Call it before the page is opened.
 */
export async function installRecordHost(
  page: Page,
  { waveform = {}, replies = [] }: RecordHostOptions = {}
): Promise<RecordHost> {
  const socket = await installHareMock(page, {
    config: {
      waveform: {
        path: 'trace/waveform.html',
        query: '',
        records: { settingsVersions: [1] },
        ...waveform,
      },
      screenLog: { path: 'screen-log' },
      recordRestore: { path: 'record-restore' },
    },
  });
  await page.route('**/trace/waveform.html?*', (route) =>
    route.fulfill({ path: join(FIXTURES, 'record-tool', 'waveform.html') })
  );
  await page.route('**/trace/assets/record-tool.js', (route) =>
    route.fulfill({ path: join(FIXTURES, 'record-tool', 'record-tool.js') })
  );

  const entries: PostedEntry[] = [];
  const log: RecordHost['log'] = { draft: null, refusal: null, entries };
  await page.route('**/screen-log', async (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: { draft: log.draft } });
    if (log.refusal !== null) {
      return route.fulfill({ status: 413, json: { detail: log.refusal } });
    }
    const form = await new Response(new Uint8Array(request.postDataBuffer()!), {
      headers: { 'content-type': (await request.headerValue('content-type'))! },
    }).formData();
    expect([...form.keys()].filter((name) => name !== 'draft')).toEqual(['record', 'image']);
    const image = form.get('image') as File;
    entries.push({
      record: await (form.get('record') as File).text(),
      image: Buffer.from(await image.arrayBuffer()).toString('base64'),
      imageName: image.name,
      draft: form.get('draft') as string | null,
    });
    return route.fulfill({ json: { post: openDraftMessage(entries.length) } });
  });

  const asked: string[] = [];
  await page.route('**/record-restore/*', (route) => {
    const source = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop()!);
    asked.push(source);
    const reply = replies.find((r) => r.source === source);
    return reply
      ? route.fulfill({ json: reply })
      : route.fulfill({ status: 404, json: { detail: 'There is no such record.' } });
  });
  return { socket, log, asked };
}

// --- the host page ----------------------------------------------------------

/** A message of the viewer to its host. */
export type HostMessage = { type?: string; [field: string]: unknown };

/** The viewer inside the stand-in host page. */
export interface HostedViewer {
  frame: FrameLocator;
  /** The button `name` of the host's header, which the viewer contributed. */
  headerButton(name: string): Locator;
  /** Every message the viewer has sent its host. */
  messages(): Promise<HostMessage[]>;
  /** The host opens `url` in the viewer, as a click on a link of its own does. */
  navigate(url: string): Promise<void>;
}

/** Opens the host page with the viewer at `path` (below the mount) and waits until it takes the host's URLs. */
export async function openInHost(page: Page, path: string): Promise<HostedViewer> {
  await page.route('**/x/y/record-host.html?*', (route) =>
    route.fulfill({ path: join(FIXTURES, 'record-host', 'host.html') })
  );
  const url = `/x/y/${path}${path.includes('?') ? '&' : '?'}embedded=true`;
  await page.goto(`/x/y/record-host.html?frame=${encodeURIComponent(url)}`);
  const messages = () =>
    page.evaluate(
      () => (window as unknown as { __host: { messages: HostMessage[] } }).__host.messages
    );
  await expect
    .poll(async () => (await messages()).map(({ type }) => type))
    .toContain('canopy-host-navigate-ready');
  return {
    frame: page.frameLocator('[data-testid="host-frame"]'),
    headerButton: (name) => page.locator('header').getByRole('button', { name, exact: true }),
    messages,
    navigate: (to) =>
      page.evaluate(
        (target) =>
          (window as unknown as { __host: { navigate(url: string): void } }).__host.navigate(
            target
          ),
        `/x/y/${to}`
      ),
  };
}

// --- the stand-in tool ------------------------------------------------------

/** What the stand-in tool says of itself (fixtures/record-tool/record-tool.js). */
export interface RecordToolState {
  /** The document's own id: a new one after each load. */
  id: string;
  /** The address it was loaded with. */
  url: string;
  received: ({ type: string } & Record<string, unknown>)[];
  answers: { part: Record<string, unknown>; image: string }[];
  query: string | null;
  curves: [string, 'live' | 'recorded'][];
}

/** The state of the tool in the frame `iframe`, once its page has run. */
export async function recordTool(iframe: Locator): Promise<RecordToolState> {
  const handle = await iframe.elementHandle();
  const frame = (await handle?.contentFrame()) as Frame | null | undefined;
  if (!frame) throw new Error('the tool has no frame');
  await frame.waitForFunction(() => '__recordTool' in window);
  return frame.evaluate(() => ({
    ...(window as unknown as { __recordTool: Omit<RecordToolState, 'url'> }).__recordTool,
    url: window.location.href,
  }));
}
