// The window's answer to the hub's record read (capability `record`).
//
// The hub reads the operator's window by sending its stream `read_record {id}`,
// with `image: true` when it wants the picture too; workspaceSync.ts listens
// for it and posts what this module decides about the focused tile's showing
// tab:
//
//   a screen     the `full` text of window.__canopy.screenRecord() (record/
//                publish.ts), byte for byte: it is never parsed and encoded
//                again. The picture is the screen as displayed
//                (screenActions/capture.ts).
//   a tool tab   the record and the picture the tool gives of one moment
//                (record/toolRecord.ts), when its config has `records`; else
//                reject not_a_screen (also when nothing is open). A tool that
//                refuses is reject capture_failed. One that gives no answer
//                gets none here either: the hub's read ends no_answer.
//   a failure    reject screen_failed: the showing tab is a screen whose
//                record provider answers null (it failed to load, or the
//                workspace shows its missing-screen panel)
//
// on POST <ws>/active/<windowId>/record?id=<id>[&reject=<reason>]. A record
// alone is the body itself, as JSON. A record with its picture is
// multipart/form-data with the parts `record` (JSON) and `image` (PNG).
//
// The record never waits for a picture that does not come. One that fails, is
// above IMAGE_MAX_BYTES or takes a screen longer than SCREEN_IMAGE_MS, and one
// of a screen that left the view meanwhile, is left out.

import { screenRecord } from '../record/publish.js';
import type { ScreenRecordTexts } from '../record/publish.js';
import { captureToolRecord } from '../record/toolRecord.js';
import type { CapturedToolRecord } from '../record/toolRecord.js';
import { captureElementPng } from '../screenActions/capture.js';
import { ToolNoAnswerError } from './toolFrames.js';
import type { WorkspaceState } from './workspaceState.js';

/** The capability a hub's hello lists when it reads the window's record. */
export const RECORD_CAPABILITY = 'record';

/** The largest picture the hub takes: 2.5 MiB. */
export const IMAGE_MAX_BYTES = 2_621_440;

/** How long a screen's record waits for its picture; the hub's read ends after 10 s. */
export const SCREEN_IMAGE_MS = 5_000;

/** Why the window has no record to give. */
export type RecordRejection = 'not_a_screen' | 'screen_failed' | 'capture_failed';

/** The window's answer to one read: the record's text and perhaps its picture, or a rejection. */
export type RecordAnswer =
  | { readonly record: string; readonly image?: Blob }
  | { readonly reject: RecordRejection };

/** What an answer is made from. */
export interface RecordSources {
  /** The window's current state; read again after a capture. */
  readonly getState: () => WorkspaceState;
  /** Whether this deployment's `tool` keeps records. */
  readonly keepsRecords: (tool: string) => boolean;
  /** The active screen's record, asked for `full` only. */
  readonly screen: () => ScreenRecordTexts | null;
  /** The element that shows the screen of a tab as displayed, or null. */
  readonly element: (key: string) => HTMLElement | null;
  /** A PNG of that element. */
  readonly picture: (element: HTMLElement) => Promise<Blob>;
  /** The record and the picture of a tool tab. */
  readonly tool: (key: string) => Promise<CapturedToolRecord>;
}

function withImage(record: string, image: Blob | undefined): RecordAnswer {
  return image === undefined ? { record } : { record, image };
}

/** `image` when the hub takes one of its size. */
function fitting(image: Blob): Blob | undefined {
  if (image.size <= IMAGE_MAX_BYTES) return image;
  console.warn(
    `Workspace: the picture is left out of the record: ${image.size} bytes, and at most ${IMAGE_MAX_BYTES} are allowed.`
  );
  return undefined;
}

function within<T>(ms: number, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`It took longer than ${ms} ms.`)), ms);
    void work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** The picture of the screen in tab `key`, if that tab shows the same screen throughout. */
async function screenPicture(key: string, from: RecordSources): Promise<Blob | undefined> {
  const element = from.element(key);
  if (element === null) return undefined;
  try {
    const image = await within(SCREEN_IMAGE_MS, from.picture(element));
    if (from.getState().active !== key || from.element(key) !== element) return undefined;
    return fitting(image);
  } catch (e) {
    console.warn('Workspace: the picture is left out of the record.', e);
    return undefined;
  }
}

/** The answer of the tool in tab `key`; null when the tool gives none. */
async function toolAnswer(
  key: string,
  image: boolean,
  from: RecordSources
): Promise<RecordAnswer | null> {
  try {
    const captured = await from.tool(key);
    return withImage(captured.record, image ? fitting(captured.image) : undefined);
  } catch (e) {
    console.warn('Workspace: the view of the tool could not be captured.', e);
    return e instanceof ToolNoAnswerError ? null : { reject: 'capture_failed' };
  }
}

/**
 * The answer for the tab on view now, with its picture when `image` asks for
 * it; null when the tab's tool gives no answer. Both are of the tab that was
 * on view when the read came.
 */
export async function recordAnswer(
  from: RecordSources,
  image: boolean
): Promise<RecordAnswer | null> {
  const state = from.getState();
  const tab = state.tabs.find(({ key }) => key === state.active);
  if (tab === undefined) return { reject: 'not_a_screen' };
  if (tab.kind === 'tool') {
    const tool = state.instances[tab.key]?.tool;
    if (tool === undefined || !from.keepsRecords(tool)) return { reject: 'not_a_screen' };
    return toolAnswer(tab.key, image, from);
  }
  // The record first: it is read at once, the picture takes a moment.
  const texts = from.screen();
  if (texts === null) return { reject: 'screen_failed' };
  return withImage(texts.full, image ? await screenPicture(tab.key, from) : undefined);
}

/**
 * The element of the workspace that shows the screen of tab `key` as
 * displayed: the zoom box, or unzoomed the box around the screen, as
 * ScreenPage gives it to the screen's actions. Null while none is drawn.
 */
export function screenElement(key: string): HTMLElement | null {
  const panes = document.querySelectorAll<HTMLElement>('.workspace__screen[data-tab-key]');
  const pane = Array.from(panes).find((el) => el.dataset.tabKey === key);
  return pane?.querySelector<HTMLElement>('.viewer-zoom, .viewer-screen') ?? null;
}

/** The answer of this page. */
export function windowRecord(
  { getState, keepsRecords }: Pick<RecordSources, 'getState' | 'keepsRecords'>,
  image: boolean
): Promise<RecordAnswer | null> {
  const from: RecordSources = {
    getState,
    keepsRecords,
    screen: () => screenRecord(),
    element: screenElement,
    picture: (element) => captureElementPng(element),
    tool: (key) => captureToolRecord(key),
  };
  return recordAnswer(from, image);
}

/** What the answer's request carries: the body, or the rejection in the query. */
export function answerFor(answer: RecordAnswer): {
  body?: string | FormData;
  reject?: RecordRejection;
} {
  if ('reject' in answer) return { reject: answer.reject };
  if (answer.image === undefined) return { body: answer.record };
  const body = new FormData();
  // As a file, not as a text field: a form rewrites the line ends of a text field.
  body.append('record', new Blob([answer.record], { type: 'application/json' }));
  body.append('image', answer.image);
  return { body };
}

/** The record route, relative to the workspace path. */
export function recordAnswerPath(windowId: string, id: string, reject?: RecordRejection): string {
  const query = new URLSearchParams({ id });
  if (reject !== undefined) query.set('reject', reject);
  return `active/${encodeURIComponent(windowId)}/record?${query.toString()}`;
}
