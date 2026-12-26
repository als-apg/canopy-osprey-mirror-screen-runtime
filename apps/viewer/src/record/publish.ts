// window.__canopy.screenRecord — the record of the screen on screen now.
//
// A headless consumer (the agent tools' screenshot and record read) and the
// window read of the hub call it to learn what the active screen shows:
//
//   screenRecord({maxBytes?, inlineBytes?, origin?}) -> {full, inline?} | null
//
// One record is built per call (buildRecord), then cut to `maxBytes` (default
// 1048576) for `full` and, when `inlineBytes` is given, cut from that same
// build to `inlineBytes` for `inline`. Both are the record's compact JSON
// text, which nobody downstream parses and re-encodes. `origin` (default
// `window`) says who reads: a headless capture records `opened` as `raw` and
// no writes.
//
// The active screen answers (the same one that publishes screenStatus, see
// screenStatus.ts): the one screen of a single-screen page, the focused
// tile's showing tab in the workspace. Each mounted screen registers a record
// provider while it is the active one. The answer is `null` when no screen is
// active (the focused tab is a tool tab, or nothing is open) and when the
// active screen failed to load; a screen still loading answers with a record
// of status `unfinished` and no widgets. The workspace publishes the function
// when it mounts, so it is there while a tool tab has the focus; a screen
// publishes it when it becomes active.
//
// An action pressed in a screen's own head needs that screen's record, which
// is not the active one's when another tile has the focus: screenRecordOf
// finds it among the mounted screens by category, id and the macros it was
// given, which no two open screens of a page share. The macros in the record
// are the ones the screen is drawn with, which differ once it reloaded itself
// with a replaced one.

import { useLayoutEffect, useRef } from 'react';
import { buildRecord, cutRecord } from '@slaclab/canopy-screen-runtime';
import type { BuildRecordInput, ScreenRecord } from '@slaclab/canopy-screen-runtime';

/** The default limit of `full`, in bytes. */
export const RECORD_MAX_BYTES = 1048576;

export type RecordOrigin = BuildRecordInput['origin'];

export interface ScreenRecordOptions {
  /** The limit of `full`, in bytes; default RECORD_MAX_BYTES. */
  readonly maxBytes?: number;
  /** When given, `inline` is a second cut of the same build to this many bytes. */
  readonly inlineBytes?: number;
  /** Who reads the record; default `window`. */
  readonly origin?: RecordOrigin;
}

/** The record's JSON text, cut to `maxBytes`, and the inline cut when asked for. */
export interface ScreenRecordTexts {
  readonly full: string;
  readonly inline?: string;
}

/**
 * What the active screen gives for a record: the builder's input without the
 * origin and the capture time, or `null` when the screen failed to load.
 */
export type RecordSource = () => Omit<BuildRecordInput, 'origin' | 'now'> | null;

let provider: RecordSource | null = null;

/** Which open screen it is: its category, id and the macros it was given. */
interface ScreenAddress {
  readonly category: string;
  readonly id: string;
  readonly macros: Readonly<Record<string, string>>;
}

interface MountedScreen {
  readonly address: ScreenAddress;
  readonly source: RecordSource;
}

/** Every mounted screen, active or not. */
const mounted = new Set<() => MountedScreen>();

/**
 * Makes `source` the page's record provider, until the returned function is
 * called. A later registration replaces an earlier one; removing a provider
 * that was already replaced leaves the newer one in place.
 */
export function provideRecord(source: RecordSource): () => void {
  provider = source;
  return () => {
    if (provider === source) provider = null;
  };
}

function limit(value: number | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(`screenRecord: ${name} must be a positive integer`);
  }
  return value;
}

/** The active screen's record, or `null`: see the header. */
export function screenRecord(
  options: ScreenRecordOptions = {},
  now: () => Date = () => new Date()
): ScreenRecordTexts | null {
  const maxBytes = limit(options.maxBytes, 'maxBytes') ?? RECORD_MAX_BYTES;
  const inlineBytes = limit(options.inlineBytes, 'inlineBytes');
  const origin = options.origin ?? 'window';
  if (origin !== 'window' && origin !== 'headless') {
    throw new RangeError("screenRecord: origin must be 'window' or 'headless'");
  }
  const input = provider?.() ?? null;
  if (input === null) return null;
  const record: ScreenRecord = buildRecord({ ...input, origin, now: now() });
  const full = JSON.stringify(cutRecord(record, maxBytes));
  if (inlineBytes === undefined) return { full };
  return { full, inline: JSON.stringify(cutRecord(record, inlineBytes)) };
}

function sameMacros(
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>
): boolean {
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) => a[name] === b[name]);
}

/**
 * The full record (JSON text, at most RECORD_MAX_BYTES) of the mounted screen
 * `screen`, whichever screen is active; `null` when it is not mounted or
 * failed to load.
 */
export function screenRecordOf(
  screen: ScreenAddress,
  now: () => Date = () => new Date()
): string | null {
  for (const read of mounted) {
    const { address, source } = read();
    if (
      address.category !== screen.category ||
      address.id !== screen.id ||
      !sameMacros(address.macros, screen.macros)
    ) {
      continue;
    }
    const input = source();
    if (input === null) continue;
    const record = buildRecord({ ...input, origin: 'window', now: now() });
    return JSON.stringify(cutRecord(record, RECORD_MAX_BYTES));
  }
  return null;
}

/** Merge-assign `screenRecord` onto window.__canopy, beside the status fields. */
export function publishScreenRecord(): void {
  if (window.__canopy?.screenRecord === screenRecord) return;
  window.__canopy = { ...window.__canopy, screenRecord };
}

/**
 * Registers `source` as the page's record provider while `active`, and for
 * screenRecordOf under `address` while mounted. The latest `address` and
 * `source` are read at each call, so they may be new every render.
 */
export function useRecordProvider(
  active: boolean,
  address: ScreenAddress,
  source: RecordSource
): void {
  const latest = useRef<MountedScreen>({ address, source });
  useLayoutEffect(() => {
    latest.current = { address, source };
  });
  useLayoutEffect(() => {
    const own = () => latest.current;
    mounted.add(own);
    return () => {
      mounted.delete(own);
    };
  }, []);
  useLayoutEffect(() => {
    if (!active) return;
    publishScreenRecord();
    return provideRecord(() => latest.current.source());
  }, [active]);
}
