// "Log this screen" and "Add to open draft": hand the picture and the record
// of a screen to the host's log. config.json names the route
// (`screenLog.path`) only when the host has a log the caller may write to;
// without it neither action exists.
//
//   POST <path>   multipart: `record` (the screen record's JSON text), `image`
//                 (PNG), and with "Add to open draft" `draft` (the draft's id)
//     2xx          `{post: <object>}`: posted unchanged to the parent window,
//                  which opens the draft
//     any other    nothing was kept; `{detail}` says why, as one sentence or
//                  as `{code, detail}`, and is shown to the operator
//   GET <path>    `{draft: <id> | null}`: the caller's open draft
//
// Picture and record are of the screen the action was pressed in, whichever
// tile has the focus. "Log this screen" always starts a new draft; "Add to
// open draft" is offered only while the route names one. The head asks when
// its More menu opens (PageHead.tsx), and each action asks again when it ends,
// so a head or host header that shows the entry does not keep a draft that is
// gone. The answer is one for the page, as the route is.

import { useSyncExternalStore } from 'react';
import { DocumentAdd, Notebook } from '@carbon/icons-react';
import type { ViewerConfig } from '../config.js';
import { screenRecordOf } from '../record/publish.js';
import { captureElementPng } from './capture.js';
import { fileStem } from './files.js';
import type { ScreenAction, ScreenActionContext } from './types.js';

export const LOG_SCREEN_ID = 'log-screen';
export const ADD_TO_DRAFT_ID = 'add-to-draft';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function routeUrl(path: string): string {
  return new URL(path, document.baseURI).href;
}

async function bodyOf(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** The reason of a refused request: the body's sentence, else the status. */
function refusal(response: Response, body: unknown): string {
  const raw = isRecord(body) ? body.detail : undefined;
  const detail = isRecord(raw) ? raw.detail : raw;
  if (typeof detail === 'string' && detail.trim() !== '') return detail;
  return `${response.status} ${response.statusText}`.trim();
}

// ---- the open draft --------------------------------------------------------

let openDraft: string | null = null;
let lastAsk = 0;
const listeners = new Set<() => void>();

function setOpenDraft(draft: string | null): void {
  if (openDraft === draft) return;
  openDraft = draft;
  for (const listener of [...listeners]) listener();
}

/** Ask the route at `path` for the open draft; no usable answer means none. */
export async function askOpenDraft(path: string): Promise<void> {
  lastAsk += 1;
  const ask = lastAsk;
  let draft: string | null = null;
  try {
    const response = await fetch(routeUrl(path), { cache: 'no-store' });
    const body = response.ok ? await bodyOf(response) : null;
    if (isRecord(body) && typeof body.draft === 'string' && body.draft !== '') draft = body.draft;
  } catch {
    // The route does not answer: no draft to add to.
  }
  // A later question has the newer answer.
  if (ask === lastAsk) setOpenDraft(draft);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The open draft the route last named, or null. */
export function useOpenDraft(): string | null {
  return useSyncExternalStore(subscribe, () => openDraft);
}

/** Test-only: forget the open draft and every pending question. */
export function resetOpenDraftForTests(): void {
  lastAsk += 1;
  setOpenDraft(null);
}

// ---- the actions -----------------------------------------------------------

/** Hand the route's `post` object to the page that frames the viewer, if any. */
function postToParent(message: Record<string, unknown>): void {
  if (window.parent === window) return;
  window.parent.postMessage(message, window.location.origin);
}

/** Send picture and record of the pressed screen, to `draft` or a new one. */
async function send(ctx: ScreenActionContext, draft: string | null): Promise<void> {
  const path = ctx.config?.screenLog?.path;
  const { screen } = ctx;
  if (path === undefined || screen.element === null) return;
  // The record first: it is read at once, the picture takes a moment.
  const record = screenRecordOf(screen);
  if (record === null) throw new Error('The screen has no record');
  const image = await captureElementPng(screen.element);
  const form = new FormData();
  form.append('record', new Blob([record], { type: 'application/json' }), 'screen-record.json');
  form.append('image', image, `${fileStem(screen.id)}.png`);
  if (draft !== null) form.append('draft', draft);
  try {
    const response = await fetch(routeUrl(path), { method: 'POST', body: form });
    const body = await bodyOf(response);
    if (!response.ok) throw new Error(refusal(response, body));
    if (!isRecord(body) || !isRecord(body.post)) {
      throw new Error('The log gave no usable answer');
    }
    postToParent(body.post);
  } finally {
    void askOpenDraft(path);
  }
}

function isAvailable(ctx: ScreenActionContext): boolean {
  return ctx.config?.screenLog !== undefined && ctx.screen.element !== null;
}

/** Start a new log draft with the screen's picture and record. */
export const logScreenAction: ScreenAction = {
  id: LOG_SCREEN_ID,
  label: 'Log this screen',
  icon: Notebook,
  isAvailable,
  run: async (ctx) => {
    await send(ctx, null);
    return { message: 'Draft created' };
  },
};

/** Add the screen's picture and record to the open draft `draft`. */
export function addToDraftAction(draft: string): ScreenAction {
  return {
    id: ADD_TO_DRAFT_ID,
    label: 'Add to open draft',
    icon: DocumentAdd,
    isAvailable,
    run: async (ctx) => {
      await send(ctx, draft);
      return { message: 'Added to draft' };
    },
  };
}

/**
 * `actions` and the log actions a head offers: none without the route, "Add
 * to open draft" only with an open draft.
 */
export function withLogActions(
  actions: readonly ScreenAction[],
  config: Readonly<Partial<ViewerConfig>> | undefined,
  draft: string | null
): readonly ScreenAction[] {
  if (config?.screenLog === undefined) return actions;
  return draft === null
    ? [...actions, logScreenAction]
    : [...actions, logScreenAction, addToDraftAction(draft)];
}
