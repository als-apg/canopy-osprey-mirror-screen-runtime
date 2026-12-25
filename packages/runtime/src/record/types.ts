// The screen record, version 1: what one open screen showed at one moment.
// screen-record.schema.json beside this file is the single definition; these
// types follow it field for field. The rules a type cannot carry (no values
// on a channel that is not connected, a shape and no values on a waveform or
// image, non-finite numbers as strings) are the schema's; docs/screen-record.md
// states all of them, with the cut order.

import type { ArrayWrite } from './arrayWrite.js';

/** A number; a non-finite one is written as one of these strings. */
export type RecordNumber = number | 'NaN' | 'Infinity' | '-Infinity';

/** A single value a write sent or replaced, never an array. */
export type RecordWriteValue = number | string | boolean;

/** The backend badge at capture. */
export interface ScreenRecordTarget {
  label: string | null;
  /** The last binding the page knew, also while the link is down. */
  binding: string | null;
}

export interface ScreenRecordScreen {
  /** Non-empty; `library` or `drafts` where the agent tools serve the screens. */
  category: string;
  id: string;
  rev: string | null;
  title: string | null;
  /** The macros the screen is drawn with: given ones, and those it replaced itself. */
  macros: Record<string, string>;
  /** The screen document's own `metadata.source`, or `null`. */
  source: Record<string, unknown> | null;
}

export interface ScreenRecordView {
  /** Active page index of every mounted tab container, by widget key. */
  tabs: Record<string, number>;
}

export interface ScreenRecordRule {
  prop: string;
  /** The active arm index, or `null` when no arm applies. */
  arm: number | null;
}

export type ScreenRecordWriteKind = 'setpoint' | 'command' | null;

export type ScreenRecordValueKind = 'scalar' | 'enum' | 'string' | 'waveform' | 'image';

export type ScreenRecordSeverity = 'NO_ALARM' | 'MINOR' | 'MAJOR' | 'INVALID';

export interface ScreenRecordChannel {
  /** The node prop that names the channel. */
  prop: string;
  name: string;
  /** A `loc://` or `formula://` channel. */
  local: boolean;
  write: ScreenRecordWriteKind;
  /** The bit index when the widget writes one bit of the channel. */
  bit?: number;
  /** `false` disconnected, `null` not answered yet. */
  connected: boolean | null;
  /** `null` while no kind is known or the kind is not one the record holds. */
  kind: ScreenRecordValueKind | null;
  /** Connected scalar, enum and string channels only. */
  raw?: RecordNumber | boolean | string;
  /** The widget's formatting of the value. */
  display?: string;
  /** The first value the channel delivered while connected. */
  opened?: RecordNumber | boolean | string;
  units?: string;
  severity?: ScreenRecordSeverity;
  limits?: { low: RecordNumber; high: RecordNumber };
  /** Waveform and image channels only. */
  shape?: number[];
}

export interface ScreenRecordWidget {
  /** `<screen instance>#<nodeId>`; the top-level screen's instance is empty. */
  key: string;
  nodeId: string;
  /** The node's Screen IR type. */
  type: string;
  /** The enclosing widget's key, or `null`. */
  parent: string | null;
  screenRef?: string;
  rules?: ScreenRecordRule[];
  channels: ScreenRecordChannel[];
}

/** The write gate's outcome for one write. */
export type ScreenRecordWriteOutcome =
  | 'confirmed'
  | 'mismatch'
  | 'unconfirmed'
  | 'unknown'
  | 'refused'
  | 'target_changed'
  | 'switch_in_progress';

interface ScreenRecordWriteHead {
  /** ISO 8601 UTC. */
  at: string;
  channel: string;
  outcome: ScreenRecordWriteOutcome;
  /** `restore:<source id>` for a restored write. */
  via?: string;
}

/** A write of a single value. */
export interface ScreenRecordValueWrite extends ScreenRecordWriteHead {
  /** The value before the write; `null` when unknown or when the channel held an array. */
  old: RecordWriteValue | null;
  /** The value sent; the whole word for a bit write. */
  new: RecordWriteValue;
  array?: undefined;
}

/** A write of an array: its length and what it changed, never the array. */
export interface ScreenRecordArrayWrite extends ScreenRecordWriteHead {
  array: ArrayWrite<RecordWriteValue>;
  old?: undefined;
  new?: undefined;
}

export type ScreenRecordWrite = ScreenRecordValueWrite | ScreenRecordArrayWrite;

/** One stage of the cut order, 1 to 7. */
export type ScreenRecordCutStage = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface ScreenRecordTruncation {
  maxBytes: number;
  stages: ScreenRecordCutStage[];
  droppedWidgets: number;
  droppedWrites: number;
}

export interface ScreenRecord {
  format: 'canopy-screen-record';
  version: 1;
  origin: 'window' | 'headless';
  status: 'drawn' | 'unfinished';
  valueSource: 'live' | 'mock' | 'fixture';
  target: ScreenRecordTarget | null;
  screen: ScreenRecordScreen;
  /** ISO 8601 UTC. */
  openedAt: string;
  /** ISO 8601 UTC. */
  capturedAt: string;
  view: ScreenRecordView;
  /** The mounted nodes, in document order. */
  widgets: ScreenRecordWidget[];
  writes: ScreenRecordWrite[];
  truncated: ScreenRecordTruncation | null;
}
