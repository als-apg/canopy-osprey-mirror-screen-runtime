// What the embedding host knows about the drafts. The viewer lists every
// draft in the Drafts section of the Browse tree (ScreenTree.tsx) as a plain
// "Draft"; a host that tracks more, such as a draft waiting for a review, says
// so through one entry of config.json's `hostSections` that carries
// `annotates: 'drafts'` (config.ts). That entry draws no section. Its URL, an
// absolute path on the page's own origin like every host section's, answers
//
//   { "items": [{ "screen", "state", "detail"?, "href"?, "hrefLabel"?,
//                 "summary"? }], "draftSummary"? }
//
//   screen        required: the draft's screen id as the viewer addresses it,
//                 'drafts/<id>' ('drafts/beam-status'). An item that names no
//                 listed draft is ignored; the first item of a screen wins.
//   state         required text of 1 to 24 characters: the row's chip
//                 ("In review"). An item without one is dropped.
//   detail        optional text (1 to 200 characters): the row's second line,
//                 after an arrow ("Panels › diagnostics").
//   href          optional absolute http(s) URL, opened in a new browser tab
//                 cut off from this page; any other scheme is left out.
//   hrefLabel     optional text (1 to 60 characters) naming that link
//                 ("Open request !41"); DRAFT_LINK_LABEL without one.
//   summary       optional sentence (1 to 300 characters) for the strip above
//                 the open draft.
//   draftSummary  optional sentence (1 to 300 characters) for the strip above
//                 an open draft the host says nothing about.
//
// A body that is not an object, or whose `items` is not an array, is a failed
// load, and so is a failed request: every draft is then a plain "Draft" and
// nothing else changes. At most DRAFT_ANNOTATIONS_MAX items are kept. Every
// value is text, rendered as text.
//
// The request is the host sections' (hostSections.ts loadHostJson). It is
// sent when the hook mounts, on refresh(), whenever `drafts` (the ids of the
// listed drafts) changes, when the window takes the focus or the page comes
// back on screen, and every DRAFT_ANNOTATIONS_POLL_MS while the page is on
// screen: what the host knows changes without the viewer being told (a
// request is opened, or merged). The answer held stays on screen while a new
// one is on its way; the latest request wins.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HostSectionConfig } from '../config.js';
import { loadHostJson, safeHref } from './hostSections.js';

/** How many annotations are kept. */
export const DRAFT_ANNOTATIONS_MAX = 200;
/** The longest state, detail, link label and summary. */
export const DRAFT_STATE_MAX = 24;
export const DRAFT_DETAIL_MAX = 200;
export const DRAFT_LINK_LABEL_MAX = 60;
export const DRAFT_SUMMARY_MAX = 300;
/** How often the annotations are asked for again while the page is on screen. */
export const DRAFT_ANNOTATIONS_POLL_MS = 30_000;

/** The chip of a draft the host says nothing about. */
export const DRAFT_STATE = 'Draft';
/** The strip's sentence for such a draft, when the host supplies none. */
export const DRAFT_SUMMARY = 'Only in the draft store.';
/** The name of an annotation's link when the host gives none. */
export const DRAFT_LINK_LABEL = 'Open the review request';

/** What the host says about one draft. */
export interface DraftAnnotation {
  /** The chip's text. */
  state: string;
  detail?: string;
  /** An http(s) URL. */
  href?: string;
  hrefLabel?: string;
  summary?: string;
}

export interface DraftAnnotationsBody {
  /** By screen id ('drafts/<id>'). */
  byScreen: ReadonlyMap<string, DraftAnnotation>;
  draftSummary?: string;
}

/** Where the annotations stand: 'none' without an annotating entry. */
export type DraftAnnotationsStatus = 'none' | 'loading' | 'ready' | 'failed';

export interface DraftAnnotations {
  status: DraftAnnotationsStatus;
  /** The host's note on the draft `screen` ('drafts/<id>'), if any. */
  of: (screen: string) => DraftAnnotation | undefined;
  /** The host's sentence for a draft it has no note on. */
  draftSummary?: string;
  /** Ask the host again. */
  refresh: () => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string' || value.length > max) return undefined;
  return value.trim() === '' ? undefined : value;
}

/** The annotations a host answered with, or null for a body of another shape. */
export function parseDraftAnnotations(raw: unknown): DraftAnnotationsBody | null {
  if (!isRecord(raw) || !Array.isArray(raw.items)) return null;
  const byScreen = new Map<string, DraftAnnotation>();
  for (const entry of raw.items) {
    if (byScreen.size === DRAFT_ANNOTATIONS_MAX) break;
    if (!isRecord(entry)) continue;
    const { screen } = entry;
    const state = text(entry.state, DRAFT_STATE_MAX);
    if (typeof screen !== 'string' || screen === '' || state === undefined) continue;
    if (byScreen.has(screen)) continue;
    const annotation: DraftAnnotation = { state };
    const detail = text(entry.detail, DRAFT_DETAIL_MAX);
    if (detail !== undefined) annotation.detail = detail;
    const href = safeHref(entry.href);
    if (href !== undefined) annotation.href = href;
    const hrefLabel = text(entry.hrefLabel, DRAFT_LINK_LABEL_MAX);
    if (hrefLabel !== undefined) annotation.hrefLabel = hrefLabel;
    const summary = text(entry.summary, DRAFT_SUMMARY_MAX);
    if (summary !== undefined) annotation.summary = summary;
    byScreen.set(screen, annotation);
  }
  const body: DraftAnnotationsBody = { byScreen };
  const draftSummary = text(raw.draftSummary, DRAFT_SUMMARY_MAX);
  if (draftSummary !== undefined) body.draftSummary = draftSummary;
  return body;
}

/** The entry of `sections` that annotates the drafts: the first one, if any. */
export function draftAnnotator(
  sections: readonly HostSectionConfig[] | undefined
): HostSectionConfig | undefined {
  return sections?.find((section) => section.annotates === 'drafts');
}

/** The name of an annotation's link. */
export function draftLinkLabel(annotation: DraftAnnotation): string {
  return annotation.hrefLabel ?? DRAFT_LINK_LABEL;
}

/** The strip's sentence for a draft with this note (or none). */
export function draftSummaryOf(
  annotation: DraftAnnotation | undefined,
  draftSummary: string | undefined
): string {
  if (annotation === undefined) return draftSummary ?? DRAFT_SUMMARY;
  return annotation.summary ?? (annotation.detail ? `→ ${annotation.detail}` : '');
}

type Held =
  | { url: string; status: 'ready'; body: DraftAnnotationsBody; text: string }
  | { url: string; status: 'failed' };

/** A body as one text, to tell two answers apart. */
function textOf(body: DraftAnnotationsBody): string {
  return JSON.stringify([[...body.byScreen], body.draftSummary ?? null]);
}

function sameHeld(a: Held, b: Held): boolean {
  if (a.url !== b.url || a.status !== b.status) return false;
  return a.status !== 'ready' || b.status !== 'ready' || a.text === b.text;
}

/**
 * The host's notes on the drafts, from the annotating entry of `sections`.
 * `drafts` names the listed drafts in any stable form (their ids joined): a
 * change asks the host again.
 */
export function useDraftAnnotations(
  sections: readonly HostSectionConfig[] | undefined,
  drafts: string
): DraftAnnotations {
  const url = draftAnnotator(sections)?.url ?? null;
  const [held, setHeld] = useState<Held | null>(null);
  /** The number of the latest request: an older answer is dropped. */
  const latest = useRef(0);
  const abort = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    if (url === null) return;
    const mine = ++latest.current;
    const signal = abort.current?.signal;
    void loadHostJson(url, parseDraftAnnotations, signal).then((body) => {
      if (latest.current !== mine || signal?.aborted) return;
      const next: Held =
        body === null
          ? { url, status: 'failed' }
          : { url, status: 'ready', body, text: textOf(body) };
      // The same answer again (the slow beat) keeps what is held, and its identity.
      setHeld((prev) => (prev !== null && sameHeld(prev, next) ? prev : next));
    });
  }, [url]);

  // On mount, for another URL and whenever the set of drafts changes.
  useEffect(() => {
    const controller = new AbortController();
    abort.current = controller;
    load();
    return () => controller.abort();
  }, [load, drafts]);

  // What the host knows changes on its own: asked again when the page is
  // looked at again, and at a slow beat while it is on screen.
  useEffect(() => {
    if (url === null) return;
    const onScreen = () => document.visibilityState !== 'hidden';
    const again = () => {
      if (onScreen()) load();
    };
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    const timer = window.setInterval(again, DRAFT_ANNOTATIONS_POLL_MS);
    return () => {
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
      window.clearInterval(timer);
    };
  }, [url, load]);

  const mine = held !== null && held.url === url ? held : null;
  return useMemo((): DraftAnnotations => {
    const body = mine?.status === 'ready' ? mine.body : undefined;
    return {
      status: url === null ? 'none' : (mine?.status ?? 'loading'),
      of: (screen) => body?.byScreen.get(screen),
      draftSummary: body?.draftSummary,
      refresh: load,
    };
  }, [url, mine, load]);
}

/** No host notes: every draft is a plain draft. */
export const NO_DRAFT_ANNOTATIONS: DraftAnnotations = {
  status: 'none',
  of: () => undefined,
  refresh: () => {},
};
