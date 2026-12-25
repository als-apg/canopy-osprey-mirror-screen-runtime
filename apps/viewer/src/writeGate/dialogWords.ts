// The words of the confirmation dialog, as pure functions of the run's writes,
// what the run says (`WriteDialogText`: the screen's `confirmTitle`,
// `confirmText`, `confirmVerb` and `confirmKind`, the widget's label and
// action) and the live data of the channels.
//
// The title is a question saying what happens, and the confirm button says
// the action. Both come from the screen when it gives them; otherwise they are
// built here:
//
//   what the run is                       title                           button
//   a press of a labelled control         "<label>?"                      "<label>"
//   one value set (an entry, a slider)    "Set <label or channel> to      "Set"
//                                          <value> <unit>?"
//   one staged value applied              "Set <channel> to <value>       "Set"
//                                          <unit>?"
//   several values, no labelled press     "Apply N changes?"              "Apply N"
//   one write, nothing else known         "Write <value> to <channel>?"   "Write"
//
// A press and its release on one channel (a momentary button under a dialog)
// count as one change. A label longer than VERB_LABEL_MAX is not used as the
// button's word.
//
// A write on one bit says the bit and its new state ("bit 3 → 1"; a set
// value's title "Set bit 3 of <label or channel> to 1?") and, beside it, the
// word it sends: computed from the channel's live value, so it follows the
// channel while the dialog is open (`wordNote`).
//
// A write on elements of an array (a table cell, a paste) says each element it
// changes, "[index] current → new", at most ELEMENTS_LISTED of them and then
// "and N more", and the array's length, "of N elements" (`elementWords`). An
// element whose current value is not known says why ("not connected"), never
// "undefined"; the whole array is never shown, "now" included ("20
// elements"). The title, and the toast of a run that names its stopped
// channel, list the same elements without their current values
// (`writtenText`): "[3] → 7".

import type { PVData } from '@slaclab/canopy-client';
import type {
  BitTarget,
  WriteDialogText,
  WriteRequest,
  WriteValue,
} from '@slaclab/canopy-screen-widgets';
import type { ControlLimits } from './gate.js';

/** What "now" says for a channel that has no live value. */
export const NOT_CONNECTED = 'not connected';
/** What "now" says for a connected channel that holds no value. */
export const NO_VALUE = 'no value';
/** What the difference says when the write changes nothing. */
export const NO_CHANGE = 'no change';
/** The longest widget label used as the confirm button's word. */
export const VERB_LABEL_MAX = 24;
/** How many changed elements are listed before "and N more". */
const ELEMENTS_LISTED = 5;
/** What an element's current value says when the channel holds no such number. */
export const ELEMENT_NOT_KNOWN = 'not known';
/** Beside a write on elements its channel's readback cannot carry now: it is not sent. */
export const ARRAY_NOT_KNOWN = 'array not known: not sent';

/** A value as it is written: text in quotes, anything else as it prints. */
export function formatValue(value: WriteValue): string {
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/** True for a momentary press and its release on one channel: one pulse. */
export function isPulse(writes: readonly WriteRequest[]): boolean {
  return (
    writes.length === 2 &&
    writes[0]!.release !== true &&
    writes[1]!.release === true &&
    writes[0]!.pv === writes[1]!.pv
  );
}

/** How many changes the run makes: its writes, a pulse counted once. */
export function changeCount(writes: readonly WriteRequest[]): number {
  return isPulse(writes) ? 1 : writes.length;
}

/** The unit a channel states, or '' when it states none or is not known. */
export function unitOf(data: PVData | undefined): string {
  return typeof data?.units === 'string' ? data.units.trim() : '';
}

/**
 * The value a write sends, as text: the item chosen by its index, else the
 * value, a number with the channel's `unit`.
 */
export function writtenText(w: WriteRequest, unit: string): string {
  if (w.bit !== undefined) return bitText(w.bit);
  if (w.chosen !== undefined) return w.chosen;
  const targets = elementTargets(w);
  if (targets !== null) {
    const { shown, more } = firstListed(targets.map(([i, v]) => `[${i}] → ${v}`));
    return andMore(shown, more);
  }
  if (w.value === undefined) return '';
  const value = formatValue(w.value);
  return typeof w.value === 'number' && unit !== '' ? `${value} ${unit}` : value;
}

/** One element of an array, as the write sets it. */
type ElementTarget = NonNullable<WriteRequest['element']>;

/**
 * The elements a write sets as [index, value], in index order, an index asked
 * twice once with the value asked last (as the send sets it); null for a write
 * that is not on elements.
 */
export function elementTargets(w: WriteRequest): Array<[number, number]> | null {
  const targets: readonly ElementTarget[] | undefined =
    w.element !== undefined ? [w.element] : w.elements;
  if (targets === undefined) return null;
  const byIndex = new Map<number, number>();
  for (const { index, value } of targets) byIndex.set(index, value);
  return [...byIndex].sort((a, b) => a[0] - b[0]);
}

/** The first ELEMENTS_LISTED of `items`, and how many more there are. */
function firstListed(items: readonly string[]): { shown: string[]; more: number } {
  return {
    shown: items.slice(0, ELEMENTS_LISTED),
    more: Math.max(0, items.length - ELEMENTS_LISTED),
  };
}

/** `shown` joined by commas, then "and N more" while `more` is above 0. */
function andMore(shown: readonly string[], more: number): string {
  const text = shown.join(', ');
  return more > 0 ? `${text} and ${more} more` : text;
}

/** A channel's value as an array, or null when it holds none. */
function arrayOf(data: PVData | undefined): ArrayLike<unknown> | null {
  const value: unknown = data?.connected ? data.value : undefined;
  if (Array.isArray(value)) return value;
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    return value as unknown as ArrayLike<unknown>;
  }
  return null;
}

/**
 * What a write on elements changes, against the channel's live value: up to
 * ELEMENTS_LISTED changes "[index] current → new" (an element set to the
 * number it holds is no change and is not listed), how many more there are,
 * and the array's length, "of N elements" (null while the channel holds no
 * array).
 */
interface ElementWords {
  changes: string[];
  more: number;
  of: string | null;
}

export function elementWords(w: WriteRequest, data: PVData | undefined): ElementWords {
  const targets = elementTargets(w) ?? [];
  const array = arrayOf(data);
  const now = nowText(data);
  const changes: string[] = [];
  for (const [index, value] of targets) {
    const held = array !== null && index >= 0 && index < array.length ? array[index] : undefined;
    if (typeof held === 'number' && held === value) continue;
    const current =
      typeof held === 'number' ? String(held) : now.known ? ELEMENT_NOT_KNOWN : now.text;
    changes.push(`[${index}] ${current} → ${value}`);
  }
  const of = array === null ? null : `of ${array.length} elements`;
  if (changes.length === 0) return { changes: [NO_CHANGE], more: 0, of };
  const { shown, more } = firstListed(changes);
  return { changes: shown, more, of };
}

/** The changes of `elementWords`, and "and N more" (without the array's length). */
export function elementChangesText(words: ElementWords): string {
  return andMore(words.changes, words.more);
}

/** All of `elementWords` as one line: the changes, "and N more", "of N elements". */
export function elementText(words: ElementWords): string {
  const changes = elementChangesText(words);
  return words.of === null ? changes : `${changes} ${words.of}`;
}

/** A write on one bit: the bit and the state it is set to, "bit 3 → 1". */
export function bitText(bit: BitTarget): string {
  return `bit ${bit.index} → ${bit.on ? 1 : 0}`;
}

/**
 * Beside a write on one bit: the word it sends if it is sent now (`sends`, the
 * gate's computation over the channel's live value), or that it is not sent:
 * the channel holds no word to change, or (`noState`) the word is no state of
 * its enum channel.
 */
export function wordNote(sends: WriteValue | null, noState: boolean): string {
  if (sends !== null) return `word ${formatValue(sends)}`;
  return noState ? WORD_NO_STATE : WORD_NOT_KNOWN;
}

/** What `wordNote` says on an enum channel while the word is no state. */
const WORD_NO_STATE = 'no state of the channel: not sent';

/** What `wordNote` says while the channel holds no word. */
export const WORD_NOT_KNOWN = 'word not known: not sent';

/** The text a value was typed as, when it reads differently from the value. */
export function enteredNote(w: WriteRequest): string | null {
  if (w.chosen !== undefined || w.value === undefined) return null;
  const entered = w.entered?.trim();
  if (entered === undefined || entered === formatValue(w.value)) return null;
  return `(entered ${JSON.stringify(entered)})`;
}

/** The title of a dialog that asks about a plan: the screen's, else one naming the plan. */
export function planTitle(plan: string, say: WriteDialogText | null): string {
  return say?.title ?? `Queue the plan ${plan}?`;
}

/** The word on the confirm button of a plan's dialog: the screen's, else "Queue". */
export function planVerb(say: WriteDialogText | null): string {
  return say?.verb ?? 'Queue';
}

/** A plan argument as the dialog shows it: text in quotes, anything else as JSON. */
export function planArgumentText(value: unknown): string {
  return JSON.stringify(value) ?? String(value);
}

/** The pause a run states before a write, for the dialog; null for a write sent at once. */
export function waitNote(w: WriteRequest): string | null {
  if (w.waitBefore === undefined || !(w.waitBefore > 0)) return null;
  return `(after ${formatValue(w.waitBefore)} s)`;
}

/**
 * What a channel holds now, as text; `known` is false when it has no live
 * value, and the text then says so plainly.
 */
export function nowText(data: PVData | undefined): { text: string; known: boolean } {
  if (!data?.connected) return { text: NOT_CONNECTED, known: false };
  const array = arrayOf(data);
  if (array !== null) return { text: `${array.length} elements`, known: true };
  const unit = unitOf(data);
  if (typeof data.displayValue === 'string' && data.displayValue !== '') {
    const shown = data.displayValue;
    const bare = typeof data.value === 'number' && unit !== '' && !shown.endsWith(unit);
    return { text: bare ? `${shown} ${unit}` : shown, known: true };
  }
  if (data.value === undefined || data.value === null || data.value === '') {
    return { text: NO_VALUE, known: false };
  }
  return { text: String(data.value), known: true };
}

/** The decimals a number prints with. */
function decimals(n: number): number {
  const text = String(n);
  const exponent = /e-(\d+)$/.exec(text);
  const fraction = /\.(\d+)/.exec(text);
  return (fraction ? fraction[1]!.length : 0) + (exponent ? Number(exponent[1]) : 0);
}

/**
 * How far a numeric write moves the channel from its live value, signed
 * ("+0.0150"), or null where that is not a number minus a number: text, an
 * item chosen by index, an enum channel, no live value.
 */
export function differenceText(data: PVData | undefined, w: WriteRequest): string | null {
  if (w.chosen !== undefined || typeof w.value !== 'number') return null;
  if (!data?.connected || typeof data.value !== 'number' || data.enumChoices !== undefined) {
    return null;
  }
  const difference = w.value - data.value;
  if (!Number.isFinite(difference)) return null;
  const stated = Number.isInteger(data.precision) && data.precision > 0 ? data.precision : 0;
  const places = Math.min(12, Math.max(stated, decimals(w.value), decimals(data.value)));
  const text = difference.toFixed(places);
  if (Number(text) === 0) return NO_CHANGE;
  return difference > 0 ? `+${text}` : text;
}

/** The limits row: "<low> … <high> <unit>". */
export function limitsText(limits: ControlLimits, unit: string): string {
  const range = `${limits.low} … ${limits.high}`;
  return unit === '' ? range : `${range} ${unit}`;
}

/** A label as a question. */
function question(label: string): string {
  const bare = label.replace(/[\s.:…]+$/u, '');
  if (bare === '') return `${label}?`;
  return bare.endsWith('?') ? bare : `${bare}?`;
}

/** Whether the run is the press of a labelled control. */
function labelledPress(say: WriteDialogText | null): say is WriteDialogText & { label: string } {
  return say?.label !== undefined && say.action !== 'set' && say.action !== 'apply';
}

/**
 * The dialog's title: the screen's, else a question built from the run (see
 * the table above). `unit` gives the unit of a channel ('' for none).
 */
export function dialogTitle(
  writes: readonly WriteRequest[],
  say: WriteDialogText | null,
  unit: (pv: string) => string
): string {
  if (say?.title !== undefined) return say.title;
  if (labelledPress(say)) return question(say.label);
  const n = changeCount(writes);
  if (n === 0) return 'Write?';
  if (n !== 1) return `Apply ${n} changes?`;
  const w = writes[0]!;
  const targets = elementTargets(w);
  if (targets !== null) {
    const of = say?.action === 'set' ? (say.label ?? w.pv) : w.pv;
    if (targets.length !== 1) return `Set ${targets.length} elements of ${of}?`;
    return `Set [${targets[0]![0]}] of ${of} to ${targets[0]![1]}?`;
  }
  if (w.bit !== undefined) {
    const of = say?.action === 'set' ? (say.label ?? w.pv) : w.pv;
    return `Set bit ${w.bit.index} of ${of} to ${w.bit.on ? 1 : 0}?`;
  }
  const value = writtenText(w, unit(w.pv));
  if (say?.action === 'set') return `Set ${say.label ?? w.pv} to ${value}?`;
  if (say?.action === 'apply') return `Set ${w.pv} to ${value}?`;
  return `Write ${value} to ${w.pv}?`;
}

/** The word on the confirm button: the screen's, else built from the run. */
export function dialogVerb(writes: readonly WriteRequest[], say: WriteDialogText | null): string {
  if (say?.verb !== undefined) return say.verb;
  if (labelledPress(say) && say.label.length <= VERB_LABEL_MAX) return say.label;
  const n = changeCount(writes);
  if (n > 1) return `Apply ${n}`;
  return say?.action === 'set' || say?.action === 'apply' ? 'Set' : 'Write';
}
