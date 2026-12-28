// The host's log route: one POST hands it a record and its picture, one GET
// names the open draft. config.json names the route (`screenLog.path`) only
// when the host has a log the caller may write to.
//
//   POST <path>   multipart: `record` (the record's JSON text), `image` (PNG),
//                 and to add to a draft `draft` (its id)
//     2xx          `{post: <object>}`: posted unchanged to the parent window,
//                  which opens the draft
//     any other    nothing was kept; `{detail}` says why, as one sentence or
//                  as `{code, detail}`, and is shown to the operator
//   GET <path>    `{draft: <id> | null}`: the caller's open draft
//
// The open draft is one answer for the page, as the route is. A head asks when
// its More menu opens (PageHead.tsx), and every POST asks again when it ends,
// so a head or host header that shows "Add to open draft" does not keep a
// draft that is gone.

import { useSyncExternalStore } from 'react';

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

// ---- the entry -------------------------------------------------------------

/** What one POST hands to the log. */
export interface LogEntry {
  /** The record's JSON text. */
  readonly record: string;
  /** The picture, a PNG. */
  readonly image: Blob;
  /** The picture's file name without its extension. */
  readonly stem: string;
  /** The draft to add to; without one the log starts a new draft. */
  readonly draft?: string;
}

/** Hand the route's `post` object to the page that frames the viewer, if any. */
function postToParent(message: Record<string, unknown>): void {
  if (window.parent === window) return;
  window.parent.postMessage(message, window.location.origin);
}

/**
 * Send `entry` to the log route at `path`. Throws an Error with the sentence
 * to show when the log did not keep it.
 */
export async function sendToLog(path: string, entry: LogEntry): Promise<void> {
  const form = new FormData();
  form.append(
    'record',
    new Blob([entry.record], { type: 'application/json' }),
    'screen-record.json'
  );
  form.append('image', entry.image, `${entry.stem}.png`);
  if (entry.draft !== undefined) form.append('draft', entry.draft);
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
