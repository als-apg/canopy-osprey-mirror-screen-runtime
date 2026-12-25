// Restore a screen's setpoints from a record the host holds. config.json names
// the route (`recordRestore.path`) only for a caller who may read the records;
// RestoreBar.tsx draws the bar over the screen the host reopened.
//
//   GET <path>/<source id>
//     2xx          `{source, target, screen, macros, values, truncated}`, or
//                  `{source, target?, refused: <reason>}`
//     any other    `{detail}` says why, as one sentence or as `{code, detail}`
//
// The reply only names values. What is written is decided here, by the
// controls mounted now, each asked for its restore offer:
//
//   - Nothing starts without the operator's click, and only on a drawn screen
//     that is the recorded one, with the recorded macros, on the recorded
//     target. Targets are compared by the binding without its generation; a
//     missing binding or a bare state name matches nothing.
//   - One row per channel, or per channel and recorded bit: the first control,
//     in the registry's order, that offers a write for it. A channel recorded
//     whole is asked only of controls that write it whole, one recorded by
//     bits only of controls on those bits.
//   - Everything else the reply names is listed as not restorable, with the
//     reason. So is a row whose password was not given.
//   - The writes go through the screen's write gate, behind its dialog. Just
//     before each one the page and the control are asked again, and the run
//     stops when either answer is no longer the one the operator confirmed.
//   - The gate computes a bit's word from what the channel holds. Bits of one
//     channel are sent with a pause between them, and the run stops while the
//     channel does not hold the bit sent before: the next word would undo it.

import { valueToSend } from '@slaclab/canopy-screen-widgets';
import type { LiveRegistry, WriteContent, WriteRequest } from '@slaclab/canopy-screen-widgets';
import type { CanopyScreenStatus } from '../screenStatus.js';
import type { ScreenWriteGate, WriteBackend } from '../writeGate/gate.js';

type RestoreOffer = NonNullable<ReturnType<LiveRegistry['restoreOffer']>>;
type RecordedSetpoint = Parameters<RestoreOffer>[0];
type RestoreAnswer = ReturnType<RestoreOffer>;
type RestoreRow = Extract<RestoreAnswer, { row: unknown }>['row'];

/** A record's setpoints, as the host hands them over. */
export interface RestoreReply {
  readonly source: string;
  readonly target: { readonly label: string | null; readonly binding: string | null };
  readonly screen: { readonly category: string; readonly id: string };
  readonly macros: Readonly<Record<string, string>>;
  /** By channel; `array` for an array, which has no value here, null for a value that cannot be read. */
  readonly values: ReadonlyMap<string, RecordedSetpoint | 'array' | null>;
  /** The record was cut to its size limit, so setpoints may be missing from it. */
  readonly truncated: boolean;
}

/** The reply, or one sentence saying why there is nothing to restore. */
export type RestoreAsk = { readonly reply: RestoreReply } | { readonly refused: string };

/** The page a restore runs on, as it is at the moment it is asked. */
export interface RestorePage {
  readonly status: CanopyScreenStatus;
  readonly category: string | undefined;
  readonly id: string | undefined;
  /** The macros the screen is drawn with, as its record states them. */
  readonly macros: Readonly<Record<string, string>>;
  readonly registry: LiveRegistry;
  /** Which drawing of the screen it is: another one after each reload. */
  readonly drawing: string;
  /** Null where the page writes to no machine. */
  readonly gate: ScreenWriteGate | null;
  readonly writes: WriteBackend | undefined;
}

const UNREADABLE = 'The host gave no usable answer';

/** Seconds between two writes on bits of one channel, for its new word to arrive. */
export const BIT_PAUSE_S = 1;

// ---- the reply -------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isTextOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === 'string';

function parseTarget(raw: unknown): RestoreReply['target'] | null {
  if (!isRecord(raw)) return null;
  const { label = null, binding = null } = raw;
  return isTextOrNull(label) && isTextOrNull(binding) ? { label, binding } : null;
}

/** One recorded setpoint: `array` for an array the host names without a value, null when any part cannot be read. */
function parseSetpoint(raw: unknown): RecordedSetpoint | 'array' | null {
  if (!isRecord(raw)) return null;
  const { kind, raw: value, display = null, bits } = raw;
  if ((kind === 'waveform' || kind === 'image') && value === undefined) return 'array';
  if (kind !== 'scalar' && kind !== 'enum' && kind !== 'string') return null;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (!isTextOrNull(display)) return null;
  if (bits === null) return { kind, raw: value, display, bits };
  const isBit = (bit: unknown): bit is number =>
    Number.isInteger(bit) && (bit as number) >= 0 && (bit as number) <= 31;
  if (!Array.isArray(bits) || bits.length === 0 || !bits.every(isBit)) return null;
  return { kind, raw: value, display, bits: [...new Set(bits)] };
}

function parseReply(raw: Record<string, unknown>, source: string): RestoreReply | null {
  const target = parseTarget(raw.target);
  const { screen, macros, values, truncated } = raw;
  if (target === null || !isRecord(screen) || !isRecord(macros) || !isRecord(values)) return null;
  const { category, id } = screen;
  if (typeof category !== 'string' || typeof id !== 'string') return null;
  if (!Object.values(macros).every((value) => typeof value === 'string')) return null;
  if (typeof truncated !== 'boolean') return null;
  return {
    source,
    target,
    screen: { category, id },
    macros: macros as Record<string, string>,
    values: new Map(Object.entries(values).map(([name, v]) => [name, parseSetpoint(v)])),
    truncated,
  };
}

/** A target as the operator knows it. */
export function targetName(target: RestoreReply['target'] | null): string {
  return target?.label ?? target?.binding ?? 'an unknown target';
}

/** Why the host does not hand the values over. */
function refusalText(reason: string, target: RestoreReply['target'] | null): string {
  switch (reason) {
    case 'other_target':
      return `It was recorded on ${targetName(target)}, which is not the target now`;
    case 'not_live':
      return 'Its values did not come from a live target';
    case 'draft_screen':
      return `It was recorded on a draft screen${target === null ? '' : `, on ${targetName(target)}`}`;
    case 'not_found':
      return 'The record was not found';
    default:
      return `The host refused: ${reason}`;
  }
}

/** The reason of a failed request: the body's sentence, else the status. */
function failureText(response: Response, body: unknown): string {
  const raw = isRecord(body) ? body.detail : undefined;
  const detail = isRecord(raw) ? raw.detail : raw;
  if (typeof detail === 'string' && detail.trim() !== '') return detail;
  return `${response.status} ${response.statusText}`.trim();
}

/** Ask the route at `path` for the setpoints of `source`. Never rejects. */
export async function askRecord(
  path: string,
  source: string,
  signal?: AbortSignal
): Promise<RestoreAsk> {
  try {
    const url = new URL(`${path}/${encodeURIComponent(source)}`, document.baseURI).href;
    const response = await fetch(url, { cache: 'no-store', signal });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) return { refused: failureText(response, body) };
    if (!isRecord(body) || body.source !== source) return { refused: UNREADABLE };
    if ('refused' in body) {
      const { refused } = body;
      return {
        refused:
          typeof refused === 'string' ? refusalText(refused, parseTarget(body.target)) : UNREADABLE,
      };
    }
    const reply = parseReply(body, source);
    return reply === null ? { refused: UNREADABLE } : { reply };
  } catch {
    return { refused: 'The host did not answer' };
  }
}

// ---- the page --------------------------------------------------------------

/** The target a binding names; null for a bare state name or none. */
function targetOf(binding: string | null): string | null {
  return /^(.+)@[0-9]+$/s.exec(binding ?? '')?.[1] ?? null;
}

/** The page's own binding, as its write gate reads it; null while it has none. */
function bindingOf({ writes }: RestorePage): string | null {
  const beat = writes?.heartbeat();
  return beat?.seen === true && writes?.linkUp() === true ? beat.binding : null;
}

/** Why `reply` is not for the screen the page shows, or null. */
export function otherScreen(
  { screen, macros }: RestoreReply,
  page: Pick<RestorePage, 'category' | 'id' | 'macros'>
): string | null {
  if (screen.category !== page.category || screen.id !== page.id) {
    return `It was recorded on the screen ${screen.category}/${screen.id}`;
  }
  const names = Object.keys(macros);
  const same =
    names.length === Object.keys(page.macros).length &&
    names.every((name) => Object.hasOwn(page.macros, name) && page.macros[name] === macros[name]);
  return same ? null : 'It was recorded with other macros than this screen has';
}

/** Why nothing of `reply` may be written on the page as it is now, or null. */
function unready(reply: RestoreReply, page: RestorePage): string | null {
  const other = otherScreen(reply, page);
  if (other !== null) return other;
  if (page.status !== 'drawn') return 'The screen is not drawn yet';
  if (page.gate === null) return 'This page writes to no machine';
  const here = targetOf(bindingOf(page));
  if (here === null) return 'The target of this page is not known';
  if (here !== targetOf(reply.target.binding)) {
    return `It was recorded on ${targetName(reply.target)}, which is not the target now`;
  }
  return null;
}

// ---- the rows --------------------------------------------------------------

/** A row to write, and how to ask its control for it again. */
interface PlannedRow {
  readonly name: string;
  readonly row: RestoreRow;
  readonly again: () => RestoreAnswer;
}

interface Unwritten {
  readonly channel: string;
  readonly reason: string;
}

/** Whether a control's write is on exactly what was recorded. */
function isOn(write: WriteRequest, channel: string, bit: number | null): boolean {
  return write.pv.trim() === channel && (write.bit?.index ?? null) === bit;
}

/** The answer of the first control that offers `channel` (its `bit`, or the whole of it). */
function offerFor(
  registry: LiveRegistry,
  channel: string,
  bit: number | null,
  recorded: RecordedSetpoint
): Omit<PlannedRow, 'name'> | { readonly reason: string } {
  let refused: string | null = null;
  for (const { key, channels } of registry.entries()) {
    const writesIt = channels.some(
      (c) => c.write === 'setpoint' && c.name.trim() === channel && (c.bit ?? null) === bit
    );
    if (!writesIt) continue;
    const ask = (): RestoreAnswer => {
      const answer = registry.restoreOffer(key)?.(recorded);
      if (answer === undefined) return { reason: 'The control cannot restore a value' };
      if ('row' in answer && !isOn(answer.row.write, channel, bit)) {
        return { reason: 'The control writes something else' };
      }
      return answer;
    };
    const answer = ask();
    if ('row' in answer) return { row: answer.row, again: ask };
    refused ??= answer.reason;
  }
  return {
    reason:
      refused ??
      (bit === null
        ? 'No control on this screen sets the whole value'
        : 'No control on this screen sets this bit'),
  };
}

/** What the controls mounted now offer for the reply, and what they do not. */
function planRows(
  registry: LiveRegistry,
  values: RestoreReply['values']
): { rows: PlannedRow[]; unwritten: Unwritten[] } {
  const rows: PlannedRow[] = [];
  const unwritten: Unwritten[] = [];
  for (const [channel, recorded] of values) {
    if (recorded === null || recorded === 'array') {
      const reason =
        recorded === null ? 'The recorded value cannot be read' : 'An array is not restored';
      unwritten.push({ channel, reason });
      continue;
    }
    for (const bit of recorded.bits ?? [null]) {
      const name = bit === null ? channel : `${channel} bit ${bit}`;
      const offered = offerFor(registry, channel, bit, recorded);
      if ('reason' in offered) unwritten.push({ channel: name, reason: offered.reason });
      else rows.push({ name, ...offered });
    }
  }
  return { rows, unwritten };
}

/** Whether a control still offers the write the operator confirmed. */
function sameRow(a: RestoreRow, b: RestoreRow): boolean {
  return (
    a.write.pv === b.write.pv &&
    a.write.value === b.write.value &&
    a.write.bit?.index === b.write.bit?.index &&
    a.write.bit?.on === b.write.bit?.on &&
    a.write.bit?.signed === b.write.bit?.signed &&
    a.write.bit?.states === b.write.bit?.states &&
    a.write.chosen === b.write.chosen &&
    (a.askPassword === null) === (b.askPassword === null)
  );
}

/** Whether `word` holds the state a write on one bit asks for. */
function holdsBit(write: WriteContent, word: unknown): boolean {
  return typeof word === 'number' && valueToSend(write, word) === Math.trunc(word);
}

// ---- the run ---------------------------------------------------------------

/**
 * Restore the setpoints of `reply` on the page `read` answers for: call it
 * only from the operator's click. Asks the passwords, then runs the write
 * gate, whose dialog and toasts say what became of the writes. Resolves to
 * why it did not get to the gate, or null when it did.
 */
export async function restoreSetpoints(
  reply: RestoreReply,
  read: () => RestorePage
): Promise<string | null> {
  const page = read();
  const refused = unready(reply, page);
  if (refused !== null) return refused;
  const { registry, writes, drawing } = page;
  const gate = page.gate!;
  const binding = bindingOf(page);
  /** Why the page is no longer the one of the click, or null. */
  const moved = (): string | null => {
    const now = read();
    if (now.registry !== registry || now.gate !== gate || now.drawing !== drawing) {
      return 'The screen changed';
    }
    return (
      unready(reply, now) ?? (bindingOf(now) === binding ? null : 'The target changed since then')
    );
  };

  const { rows: offered, unwritten } = planRows(registry, reply.values);
  const rows: PlannedRow[] = [];
  for (const planned of offered) {
    // The prompt before it is closed by a reload too: no other one is opened.
    const since = moved();
    if (since !== null) return since;
    const { askPassword } = planned.row;
    const granted = askPassword === null || (await askPassword().catch(() => false));
    if (granted) rows.push(planned);
    else unwritten.push({ channel: planned.name, reason: 'Its password was not given' });
  }
  // Asking for passwords takes as long as the operator does.
  const since = moved();
  if (since !== null) return since;

  const isEarlierBit = (at: number) => (other: PlannedRow, i: number) =>
    i < at &&
    other.row.write.bit !== undefined &&
    rows[at]!.row.write.bit !== undefined &&
    other.row.write.pv === rows[at]!.row.write.pv;
  const sentBefore = gate.writeLog().length;
  const check = (_: WriteRequest, at: number): string | null => {
    const gone = moved();
    if (gone !== null) return gone;
    const { row, again } = rows[at]!;
    const answer = again();
    if ('reason' in answer) return answer.reason;
    if (!sameRow(answer.row, row)) return 'The control would send another value now';
    const last = gate
      .writeLog()
      .slice(sentBefore)
      .findLast(({ channel }) => channel === row.write.pv);
    if (last !== undefined) {
      const now = writes?.currentValue?.(row.write.pv);
      const undone = rows
        .filter(isEarlierBit(at))
        .some(({ row: { write } }) => holdsBit(write, last.value) && !holdsBit(write, now));
      if (undone) return 'The channel does not show the bit written before it';
    }
    return null;
  };

  await gate.run(
    rows.map(({ row: { write } }, at) =>
      rows.some(isEarlierBit(at)) ? { ...write, waitBefore: BIT_PAUSE_S } : write
    ),
    {
      confirm: true,
      nameStopped: true,
      stopUnlessConfirmed: true,
      select: {
        notRestorable: unwritten,
        ...(reply.truncated
          ? { notice: 'The record was cut to its size limit: setpoints may be missing from it' }
          : {}),
      },
      dialog: {
        action: 'apply',
        text: `Values recorded in ${reply.source} on ${targetName(reply.target)}`,
      },
      check,
      via: `restore:${reply.source}`,
    }
  );
  return null;
}
