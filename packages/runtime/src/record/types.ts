// The record, version 1: what one open screen, or one view of a plotting tool,
// showed at one moment. screen-record.schema.json beside this file is the
// single definition; these types follow it field for field. The rules a type
// cannot carry (no values on a channel that is not connected, a shape and no
// values on a waveform or image, non-finite numbers as strings, no time on a
// curve without data) are the schema's. `toolRecordErrors` at the end checks
// the rules of a tool record that the schema cannot carry either.
// docs/screen-record.md states all of them, with the cut order.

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

/** The tool a tool record is of. */
export type ToolRecordToolId = 'waveform' | 'trace' | 'correlation';

export interface ToolRecordTool {
  id: ToolRecordToolId;
  /** The title of the tool's tab. */
  title: string;
  /** The version of `settings`, counted by the tool. */
  settingsVersion: number;
  /** The tool's whole state, in the tool's own form. */
  settings: Record<string, unknown>;
}

export type ToolRecordChannelRole = 'curve' | 'input' | 'reference' | 'axis' | 'trigger';

/** A channel in one role; a channel in two roles is listed twice. */
export interface ToolRecordChannel {
  name: string;
  role: ToolRecordChannelRole;
  /** `null` when not known. */
  connected: boolean | null;
  /** `null` when not known. */
  units: string | null;
}

/** What data covers, ISO 8601 UTC: one instant, or a period. */
export type ToolRecordTime = { at: string } | { from: string; to: string };

/** The record a curve or a reference was first logged in; copied unchanged when logged again. */
export interface ToolRecordProvenance {
  /** The source id of that record, the host's own name for it. */
  source: string;
  target: ScreenRecordTarget | null;
  valueSource: ScreenRecord['valueSource'];
  capturedAt: string;
}

/** What a curve is compared with. What does not apply is `null`. */
export interface ToolRecordReference {
  kind: 'channel' | 'rolling' | 'snapshot';
  /** The channel of a `channel` reference. */
  channel: string | null;
  /** The averaging time of a rolling mean, or of a snapshot taken from one. */
  seconds: number | null;
  /** `null` without data. */
  time: ToolRecordTime | null;
  /** The reference's full number of elements, however many are kept. */
  length: number | null;
  /** `null` for a reference measured in this view. */
  recorded: ToolRecordProvenance | null;
}

/** A gap counts as a point. A recorded curve keeps `source` and `drawn` of its first capture. */
export interface ToolRecordCounts {
  /** Points at the source; `null` when the tool does not know. */
  source: number | null;
  /** Points handed to the chart inside the shown window. */
  drawn: number;
  /** Points in this record: the length of the curve's columns. */
  kept: number;
}

/** A column id for each use; at least one of `i`, `x` and `t` is there. */
export interface ToolRecordCurveData {
  /** The array element the value was taken from. */
  i?: string;
  /** The position as drawn; left out when it is `i`. */
  x?: string;
  /** Milliseconds since 1970 UTC. */
  t?: string;
  /** The value as drawn. */
  y: string;
  /** The reference at element `i`. */
  ref?: string;
  /** The spread of the reference at element `i`. */
  sigma?: string;
  /** The edges of the curve's band; both or neither. */
  lo?: string;
  hi?: string;
}

/** `trail` is an older frame of a curve, `held` a frozen shot, `reference` a reference drawn as a line of its own. */
export type ToolRecordCurveRole = 'curve' | 'trail' | 'held' | 'reference';

export interface ToolRecordCurve {
  id: string;
  /** The plot it is drawn in, counted from 0. */
  plot: number;
  role: ToolRecordCurveRole;
  /** The curve a trail, shot or reference belongs to. Always `null` for a curve, never for a trail. */
  parent: string | null;
  /** The name the view shows. */
  label: string;
  /** `null` for a formula curve, which has `expression` and `inputs`. */
  channel: string | null;
  /** The channel a correlation curve was taken against. */
  xChannel: { name: string; units: string | null } | null;
  expression: string | null;
  /** Channels by their name in the expression. */
  inputs: Record<string, string> | null;
  units: string | null;
  /** What the data covers; `null` without data. */
  time: ToolRecordTime | null;
  /** Where the curve's archive data ends; `null` when it has none. */
  archivedUntil: string | null;
  counts: ToolRecordCounts;
  /** Whether `y` has the reference subtracted. */
  subtracted: boolean;
  reference: ToolRecordReference | null;
  /** The time offset in seconds it was drawn with, else 0; `time` and `t` are the true times. */
  shift: number;
  /** The tool's own drawing style. */
  look: Record<string, unknown>;
  /** `null` for a curve measured in this view. */
  recorded: ToolRecordProvenance | null;
  data: ToolRecordCurveData | null;
}

/** Whether a number was computed from the tool's full data at its capture, or from kept points. */
export type ToolRecordBasis = 'capture' | 'kept';

export interface ToolRecordStatistic {
  /** The curve's id. */
  curve: string;
  /** Name and value as shown. */
  metric: string;
  text: string;
  value: number | null;
  basis: ToolRecordBasis;
}

export interface ToolRecordFit {
  /** The curve's id. */
  curve: string;
  /** The fit as shown. */
  text: string;
  slope: number | null;
  intercept: number | null;
  r2: number | null;
  basis: ToolRecordBasis;
}

export interface ToolRecordTruncation {
  maxBytes: number;
  droppedPoints: number;
}

export interface ToolRecord {
  format: 'canopy-screen-record';
  version: 1;
  /** A record without `kind` is a `ScreenRecord`. */
  kind: 'tool';
  origin: 'window';
  /** This and `target` describe the curves whose `recorded` is `null`. */
  valueSource: ScreenRecord['valueSource'];
  target: ScreenRecordTarget | null;
  /** ISO 8601 UTC. */
  capturedAt: string;
  tool: ToolRecordTool;
  /** `recorded` when the tab was opened to show recorded data. */
  mode: 'live' | 'paused' | 'recorded';
  /** The settings that change what is shown, in words. */
  summary: string[];
  /** Every channel the view uses. */
  channels: ToolRecordChannel[];
  curves: ToolRecordCurve[];
  /** Numbers by column id; `null` is a gap or a number that is not finite. */
  columns: Record<string, Array<number | null>>;
  statistics: ToolRecordStatistic[];
  fits: ToolRecordFit[];
  stripCharts: boolean;
  truncated: ToolRecordTruncation | null;
}

/**
 * Every way a tool record that follows the schema breaks a rule the schema
 * cannot state, as `<path>: <message>`; empty when it breaks none.
 */
export function toolRecordErrors(record: ToolRecord): string[] {
  const errors: string[] = [];
  const channels = new Set(record.channels.map((channel) => channel.name));
  const roles = new Map<string, ToolRecordCurveRole>();
  record.curves.forEach(({ id, role }, n) => {
    if (roles.has(id)) errors.push(`$.curves[${n}].id: another curve has the id '${id}'`);
    else roles.set(id, role);
  });

  record.curves.forEach((curve, n) => {
    const at = `$.curves[${n}]`;
    const { parent, counts, data } = curve;
    if (parent !== null && roles.get(parent) !== 'curve') {
      errors.push(`${at}.parent: '${parent}' is no curve of the record`);
    }

    const used: Array<[string, string | null | undefined]> = [
      ['channel', curve.channel],
      ['xChannel.name', curve.xChannel?.name],
      ['reference.channel', curve.reference?.channel],
      ...Object.entries(curve.inputs ?? {}).map(([name, channel]): [string, string] => [
        `inputs.${name}`,
        channel,
      ]),
    ];
    for (const [field, channel] of used) {
      if (typeof channel === 'string' && !channels.has(channel)) {
        errors.push(`${at}.${field}: '${channel}' is not in channels`);
      }
    }

    if (counts.kept > counts.drawn) {
      errors.push(`${at}.counts: ${counts.kept} points kept of ${counts.drawn} drawn`);
    }
    for (const [use, column] of Object.entries(data ?? {}) as Array<[string, string]>) {
      if (!Object.hasOwn(record.columns, column)) {
        errors.push(`${at}.data.${use}: there is no column '${column}'`);
      } else if (record.columns[column].length !== counts.kept) {
        errors.push(
          `${at}.data.${use}: column '${column}' has ${record.columns[column].length} numbers for ${counts.kept} points`
        );
      }
    }
  });

  for (const list of ['statistics', 'fits'] as const) {
    record[list].forEach(({ curve }, n) => {
      if (!roles.has(curve)) {
        errors.push(`$.${list}[${n}].curve: '${curve}' is no curve of the record`);
      }
    });
  }
  return errors;
}
