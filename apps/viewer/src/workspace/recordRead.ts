// The window's answer to the hub's record read (capability `record`).
//
// The hub reads the operator's window by sending its stream `read_record {id}`;
// workspaceSync.ts listens for it and posts what this module decides:
//
//   a screen     the `full` text of window.__canopy.screenRecord() (record/
//                publish.ts) for the focused tile's showing tab, as the body,
//                byte for byte: it is never parsed and encoded again
//   a tool tab   reject not_a_screen (also when nothing is open)
//   a failure    reject screen_failed: the showing tab is a screen whose
//                record provider answers null (it failed to load, or the
//                workspace shows its missing-screen panel)
//
// on POST <ws>/active/<windowId>/record?id=<id>[&reject=<reason>].

import { screenRecord } from '../record/publish.js';
import type { ScreenRecordTexts } from '../record/publish.js';
import type { WorkspaceState } from './workspaceState.js';

/** The capability a hub's hello lists when it reads the window's record. */
export const RECORD_CAPABILITY = 'record';

/** Why the window has no record to give. */
export type RecordRejection = 'not_a_screen' | 'screen_failed';

/** The window's answer to one read: the record's text, or a rejection. */
export type RecordAnswer = { readonly record: string } | { readonly reject: RecordRejection };

/** Whether the focused tile's showing tab is a screen. */
function showsScreen(state: WorkspaceState): boolean {
  const key = state.active;
  if (key === null) return false;
  return state.tabs.find((tab) => tab.key === key)?.kind === 'screen';
}

/**
 * The answer for `state`, the window's current state, given `read`, the page's
 * record function (Contract 3's screenRecord, asked for `full` only).
 */
export function recordAnswer(
  state: WorkspaceState,
  read: () => ScreenRecordTexts | null
): RecordAnswer {
  if (!showsScreen(state)) return { reject: 'not_a_screen' };
  const texts = read();
  return texts === null ? { reject: 'screen_failed' } : { record: texts.full };
}

/** The answer of this page: its published screenRecord over `state`. */
export function windowRecord(state: WorkspaceState): RecordAnswer {
  return recordAnswer(state, () => screenRecord());
}

/** What the answer's request carries: the body text, or the rejection in the query. */
export function answerFor(answer: RecordAnswer): { body?: string; reject?: RecordRejection } {
  return 'record' in answer ? { body: answer.record } : { reject: answer.reject };
}

/** The record route, relative to the workspace path. */
export function recordAnswerPath(windowId: string, id: string, reject?: RecordRejection): string {
  const query = new URLSearchParams({ id });
  if (reject !== undefined) query.set('reject', reject);
  return `active/${encodeURIComponent(windowId)}/record?${query.toString()}`;
}
