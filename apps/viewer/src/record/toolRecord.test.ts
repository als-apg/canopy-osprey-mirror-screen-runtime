// captureToolRecord: the record of a tool tab, built from the example records
// of the format. A fake tool answers the capture with the tool's fields of
// such a record; the result is held to the schema and to the byte limit.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToolRecord } from '@slaclab/canopy-screen-runtime';
import { ToolNoAnswerError, createToolFrames } from '../workspace/toolFrames.js';
import type { ToolFrames, ToolView } from '../workspace/toolFrames.js';
import { RECORD_MAX_BYTES } from './publish.js';
import { captureToolRecord } from './toolRecord.js';

const require = createRequire(import.meta.url);
const SCHEMA = require.resolve('../../../../packages/runtime/src/record/screen-record.schema.json');
const EXAMPLES = join(dirname(SCHEMA), 'fixtures');

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

interface Validator {
  (data: unknown): boolean;
  errors?: unknown[] | null;
}

// ajv (draft 2020-12) is reached through @slaclab/canopy-screen-ir, the
// package that depends on it, as the runtime's own schema test does.
function schemaValidator(): Validator {
  const irSchema = require.resolve('@slaclab/canopy-screen-ir/schema.json');
  const { default: Ajv } = createRequire(irSchema)('ajv/dist/2020') as {
    default: new (options: object) => { compile(schema: object): Validator };
  };
  return new Ajv({ allErrors: true, strict: true }).compile(readJson<object>(SCHEMA));
}

const validate = schemaValidator();

type Part = Record<string, unknown> & {
  tool: Record<string, unknown>;
  curves: Record<string, unknown>[];
  summary: string[];
};

/** A tool's answer: an example record without the viewer's own fields. */
function partOf(record: ToolRecord): Part {
  const part = structuredClone(record) as unknown as Part;
  const own = ['format', 'version', 'kind', 'origin', 'valueSource', 'target', 'capturedAt'];
  for (const field of own) delete part[field];
  delete part.tool.title;
  return part;
}

const WAVEFORM = readJson<ToolRecord>(join(EXAMPLES, 'waveform.json'));
const PNG = new Blob(['png'], { type: 'image/png' });
const ORIGIN = window.location.origin;

const bytes = (text: string) => new TextEncoder().encode(text).length;

interface Request {
  id: unknown;
  maxBytes: number;
}

describe('captureToolRecord', () => {
  let frames: ToolFrames;
  let view: ToolView;
  let time: Date;
  /** What the tool does with a request; it answers with `answer`. */
  let onRequest: (request: Request) => void;
  let unregister: () => void;
  let contentWindow: Window;

  const answer = (request: Request, fields: object) =>
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'canopy:tool-captured', version: 1, id: request.id, ...fields },
        source: contentWindow,
        origin: ORIGIN,
      })
    );
  const giving = (part: unknown) => (request: Request) =>
    void answer(request, { part, image: PNG });
  const capture = () => captureToolRecord('waveform:a', frames, () => time);
  const failure = () =>
    capture().then(
      () => null,
      (error: unknown) => error
    );

  beforeEach(() => {
    frames = createToolFrames();
    view = {
      tool: 'waveform',
      title: WAVEFORM.tool.title,
      target: WAVEFORM.target,
      valueSource: WAVEFORM.valueSource,
    };
    time = new Date(WAVEFORM.capturedAt);
    onRequest = giving(partOf(WAVEFORM));
    contentWindow = {
      postMessage: (request: Request) => queueMicrotask(() => onRequest(request)),
    } as unknown as Window;
    unregister = frames.registerFrame(
      'waveform:a',
      { contentWindow } as HTMLIFrameElement,
      () => view
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(['waveform', 'trace', 'correlation', 'waveform-from-record'])(
    'gives a complete record and the picture: %s',
    async (name) => {
      const example = readJson<ToolRecord>(join(EXAMPLES, `${name}.json`));
      view = {
        tool: example.tool.id,
        title: example.tool.title,
        target: example.target,
        valueSource: example.valueSource,
      };
      time = new Date(example.capturedAt);
      onRequest = giving(partOf(example));
      const { record, image } = await capture();
      const parsed: unknown = JSON.parse(record);
      expect(parsed).toEqual(example);
      validate(parsed);
      expect(validate.errors ?? []).toEqual([]);
      expect(record).toBe(JSON.stringify(parsed));
      expect(image).toBe(PNG);
    }
  );

  it('is valid without a control target', async () => {
    view = { ...view, target: null, valueSource: 'mock' };
    const parsed = JSON.parse((await capture()).record) as ToolRecord;
    expect(validate(parsed)).toBe(true);
    expect(parsed).toMatchObject({ target: null, valueSource: 'mock' });
  });

  it("names the frame's target, not the present one", async () => {
    frames.setLive('waveform:a', true);
    const held = view.target;
    view = { ...view, target: { label: 'Test', binding: 'test' } };
    expect((JSON.parse((await capture()).record) as ToolRecord).target).toEqual(held);
  });

  it("takes the time of the tool's answer", async () => {
    onRequest = (request) => {
      time = new Date('2026-12-21T16:05:20.000Z');
      giving(partOf(WAVEFORM))(request);
    };
    const { record } = await capture();
    expect((JSON.parse(record) as ToolRecord).capturedAt).toBe('2026-12-21T16:05:20.000Z');
  });

  // Umlauts and a quote: the limit counts UTF-8 bytes of the JSON text.
  it.each([
    ['plain', 'Orbit', WAVEFORM.target],
    ['non-ASCII', 'Größe "A" – µm', { label: 'Prüfstand', binding: null }],
    ['without a target', '', null],
  ])('leaves the tool exactly the bytes that are left: %s', async (_label, title, target) => {
    view = { ...view, title, target };
    let over = 0;
    onRequest = (request) => {
      const part = partOf(WAVEFORM);
      part.summary = [''];
      part.summary = ['x'.repeat(request.maxBytes - bytes(JSON.stringify(part)) + over)];
      expect(bytes(JSON.stringify(part))).toBe(request.maxBytes + over);
      giving(part)(request);
    };
    expect(bytes((await capture()).record)).toBe(RECORD_MAX_BYTES);
    over = 1;
    expect(await failure()).toEqual(
      new Error(
        'The record of this view is too large: 1048577 bytes, and at most 1048576 are allowed.'
      )
    );
  });

  it.each<[string, (part: Part) => unknown]>([
    ['no object', () => 'part'],
    ['nothing', () => undefined],
    ['no curves', (part) => (Reflect.deleteProperty(part, 'curves'), part)],
    ['curves left undefined', (part) => ({ ...part, curves: undefined })],
    ['curves that are no list', (part) => ({ ...part, curves: {} })],
    ['a field too many', (part) => ({ ...part, target: null })],
    ['an unknown mode', (part) => ({ ...part, mode: 'frozen' })],
    ['a title in its tool', (part) => ({ ...part, tool: { ...part.tool, title: 'Mine' } })],
    ['no settings', (part) => ({ ...part, tool: { ...part.tool, settings: null } })],
    ['no settings version', (part) => ({ ...part, tool: { ...part.tool, settingsVersion: 0 } })],
  ])('refuses a part with %s', async (_label, change) => {
    onRequest = giving(change(partOf(WAVEFORM)));
    expect(await failure()).toEqual(
      new Error('The tool gave a record that does not have the fields of the format.')
    );
  });

  it('refuses a part that breaks a rule of the format, and names the rule', async () => {
    const part = partOf(WAVEFORM);
    part.curves[1].id = part.curves[0].id;
    onRequest = giving(part);
    expect(await failure()).toEqual(
      new Error(
        "The tool gave a record that breaks a rule of the format: $.curves[1].id: another curve has the id 'x'."
      )
    );
  });

  it('refuses a list entry of another form with a sentence too', async () => {
    onRequest = giving({ ...partOf(WAVEFORM), curves: [null] });
    expect(await failure()).toHaveProperty(
      'message',
      expect.stringMatching(/^The tool gave a record that breaks a rule of the format: .*\.$/)
    );
  });

  it('refuses the record of another tool', async () => {
    view = { ...view, tool: 'trace' };
    expect(await failure()).toEqual(
      new Error("The tool gave a record of another tool, 'waveform'.")
    );
  });

  it('refuses a view whose target changed before the tool answered', async () => {
    onRequest = (request) => {
      view = { ...view, target: { label: 'Test', binding: 'test' } };
      giving(partOf(WAVEFORM))(request);
    };
    expect(await failure()).toEqual(
      new Error('The control target changed while the view was captured: try again.')
    );
  });

  it("fails with the tool's own sentence", async () => {
    const error = 'The settings of this view are too large to record.';
    onRequest = (request) => void answer(request, { error });
    const reason = await failure();
    expect(reason).toEqual(new Error(error));
    expect(reason).not.toBeInstanceOf(ToolNoAnswerError);
  });

  it('has no answer from a tool that is silent, closed meanwhile, or not open', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onRequest = () => {};
    const silent = failure();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await silent).toBeInstanceOf(ToolNoAnswerError);

    const closed = failure();
    unregister();
    expect(await closed).toBeInstanceOf(ToolNoAnswerError);

    expect(await failure()).toBeInstanceOf(ToolNoAnswerError);
  });
});
