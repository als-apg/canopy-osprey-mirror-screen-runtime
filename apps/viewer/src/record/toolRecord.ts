// The record of one tool tab: what the tool states about its view, and what
// the viewer states about the tab.
//
// The tool gives its part and a picture of the same moment (workspace/
// toolFrames.ts); the viewer adds the format fields, the control target, where
// the values come from, the capture time and the tab's title. Neither repeats
// the other's. The tool fits its part to the bytes the viewer leaves it, so
// the record is never cut here: one above RECORD_MAX_BYTES is an error, and so
// is a part that does not have the fields of the format or breaks one of its
// rules (toolRecordErrors). Every error's message is one sentence for the
// operator; a ToolNoAnswerError says that the tool gave no answer at all.

import { toolRecordErrors } from '@slaclab/canopy-screen-runtime';
import type { ToolRecord, ToolRecordTool } from '@slaclab/canopy-screen-runtime';
import { ToolNoAnswerError, toolFrames } from '../workspace/toolFrames.js';
import type { RecordTarget, ToolFrames, ToolView } from '../workspace/toolFrames.js';
import { RECORD_MAX_BYTES } from './publish.js';

export interface CapturedToolRecord {
  /** The record's compact JSON text, at most RECORD_MAX_BYTES. */
  readonly record: string;
  /** The picture, a PNG. */
  readonly image: Blob;
}

type ViewerFields =
  | 'format'
  | 'version'
  | 'kind'
  | 'origin'
  | 'valueSource'
  | 'target'
  | 'capturedAt';

/** The fields of a record the tool gives. */
type ToolPart = Omit<ToolRecord, ViewerFields | 'tool'> & { tool: Omit<ToolRecordTool, 'title'> };

type Checks<T> = { readonly [K in keyof T]-?: (value: unknown) => boolean };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether `value` is an object with exactly the fields of `checks`, each passing. */
function hasFields<T>(value: unknown, checks: Checks<T>): value is T {
  if (!isObject(value)) return false;
  const names = Object.keys(checks) as (keyof T & string)[];
  return (
    Object.keys(value).length === names.length &&
    names.every((name) => Object.hasOwn(value, name) && checks[name](value[name]))
  );
}

const TOOL: Checks<ToolPart['tool']> = {
  id: (v) => typeof v === 'string',
  settingsVersion: (v) => Number.isInteger(v) && (v as number) >= 1,
  settings: isObject,
};

const PART: Checks<ToolPart> = {
  tool: (v) => hasFields(v, TOOL),
  mode: (v) => v === 'live' || v === 'paused' || v === 'recorded',
  summary: (v) => Array.isArray(v) && v.every((line) => typeof line === 'string'),
  channels: Array.isArray,
  curves: Array.isArray,
  columns: isObject,
  statistics: Array.isArray,
  fits: Array.isArray,
  stripCharts: (v) => typeof v === 'boolean',
  truncated: (v) => v === null || isObject(v),
};

const encoder = new TextEncoder();

function bytes(text: string): number {
  return encoder.encode(text).length;
}

function viewerFields(view: ToolView, at: Date): Pick<ToolRecord, ViewerFields> {
  return {
    format: 'canopy-screen-record',
    version: 1,
    kind: 'tool',
    origin: 'window',
    valueSource: view.valueSource,
    target: view.target,
    capturedAt: at.toISOString(),
  };
}

/**
 * The bytes left for the tool's part. The record is both objects joined, and
 * the title joined into `tool`: each join replaces two braces by one comma.
 */
function budget(view: ToolView, at: Date): number {
  const own = JSON.stringify(viewerFields(view, at));
  const title = JSON.stringify({ title: view.title });
  return RECORD_MAX_BYTES - (bytes(own) - 1) - (bytes(title) - 1);
}

/** The first way `record` breaks a rule of the format, or null. */
function brokenRule(record: ToolRecord): string | null {
  try {
    return toolRecordErrors(record)[0] ?? null;
  } catch {
    // It reads a record that follows the schema; this one does not.
    return 'an entry of its lists has another form';
  }
}

function sameTarget(a: RecordTarget, b: RecordTarget): boolean {
  return a?.binding === b?.binding && a?.label === b?.label;
}

/**
 * The record and the picture of what tool tab `tabId` shows now. The capture
 * time is that of the tool's answer, so no value in the record is newer.
 */
export async function captureToolRecord(
  tabId: string,
  frames: ToolFrames = toolFrames,
  now: () => Date = () => new Date()
): Promise<CapturedToolRecord> {
  const view = frames.view(tabId);
  if (view === null) throw new ToolNoAnswerError('This tool is not open any more.');
  const { part, image } = await frames.capture(tabId, budget(view, now()));

  // The answer can have waited for the tool while the page changed targets.
  const after = frames.view(tabId);
  if (after !== null && !sameTarget(after.target, view.target)) {
    throw new Error('The control target changed while the view was captured: try again.');
  }
  if (!hasFields(part, PART)) {
    throw new Error('The tool gave a record that does not have the fields of the format.');
  }
  if (part.tool.id !== view.tool) {
    throw new Error(`The tool gave a record of another tool, '${part.tool.id}'.`);
  }
  const record: ToolRecord = {
    ...viewerFields(view, now()),
    ...part,
    tool: { ...part.tool, title: view.title },
  };
  const broken = brokenRule(record);
  if (broken !== null) {
    throw new Error(`The tool gave a record that breaks a rule of the format: ${broken}.`);
  }
  const text = JSON.stringify(record);
  const size = bytes(text);
  if (size > RECORD_MAX_BYTES) {
    throw new Error(
      `The record of this view is too large: ${size} bytes, and at most ${RECORD_MAX_BYTES} are allowed.`
    );
  }
  return { record: text, image };
}
