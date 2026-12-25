// What a numeric PV's text entry parses to. Pure, so the field can show the
// verdict while the operator types and refuse the same draft on Enter.

/** The reason a draft cannot be written, as the field shows it. */
export const EMPTY_ENTRY_MESSAGE = 'Enter a number';
export const NOT_A_NUMBER_MESSAGE = 'Not a number';
export const EMPTY_STATE_MESSAGE = 'Enter a state';
export const NOT_A_STATE_MESSAGE = 'Not a state of this channel';

/** Why an octal or hex entry writes nothing to a channel of named states. */
export function noStateInBaseMessage(base: EntryBase): string {
  return `No state can be entered in ${base}`;
}

export type NumericEntry =
  | { ok: true; value: number }
  | { ok: false; reason: 'empty' | 'not_a_number' | 'out_of_range'; message: string };

/** The range a limited entry must fall in, both ends included. */
export interface EntryLimits {
  min: number;
  max: number;
}

/** Why an entry outside its limits is refused, naming the limits. */
export function outOfRangeMessage(min: number, max: number): string {
  return `Out of range: ${min} to ${max}`;
}

/**
 * Parse `text` as the value of a numeric PV: surrounding whitespace is
 * ignored, and only **number text** ({@link readNumberText}) is read: a sign, a
 * fraction, an exponent (`1e3`) and a hexadecimal literal (`0x10`). Empty text
 * and any other are refused (`0b101`, `0o17`, `12abc`, `abc`, `Infinity`).
 * `binary`: the field shows its value as `0b101` (its `format`), and reads that
 * form too.
 */
export function parseNumericEntry(text: string, binary = false): NumericEntry {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: false, reason: 'empty', message: EMPTY_ENTRY_MESSAGE };
  const value = binary && BINARY_NUMBER.test(trimmed) ? Number(trimmed) : readNumberText(trimmed);
  if (value === null || !Number.isFinite(value)) {
    return { ok: false, reason: 'not_a_number', message: NOT_A_NUMBER_MESSAGE };
  }
  return { ok: true, value };
}

/**
 * Parse `text` as `parseNumericEntry` does, then refuse a number outside
 * `limits` (both ends allowed). With no limits, nothing is range-checked.
 */
export function parseLimitedEntry(
  text: string,
  limits: EntryLimits | null,
  binary = false
): NumericEntry {
  const entry = parseNumericEntry(text, binary);
  if (!entry.ok || limits === null) return entry;
  if (entry.value < limits.min || entry.value > limits.max) {
    return {
      ok: false,
      reason: 'out_of_range',
      message: outOfRangeMessage(limits.min, limits.max),
    };
  }
  return entry;
}

// ── How a text is read as a value ───────────────────────────────────────
// Implemented once, here: every writer that reads an authored or typed text
// as a value, or decides by the channel's kind, imports these.

/** The signed 32-bit range of an integer text (Qt `QString::toInt`). */
const INT32_MIN = -(2 ** 31);
const INT32_MAX = 2 ** 31 - 1;

/**
 * **integer text**: what Qt's `QString::toInt` (base 10) accepts after
 * trimming — an optional sign and decimal digits only, within the signed
 * 32-bit range. The number, or `null` when `text` is not integer text
 * (`1.0`, `1e0`, `0x1`, `2147483648`, blank).
 */
export function readIntegerText(text: string): number | null {
  const trimmed = text.trim();
  if (!/^[+-]?\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= INT32_MIN && value <= INT32_MAX ? value : null;
}

/** `strtod`'s decimal syntax: sign, digits, optional point and fraction, optional exponent. */
const DECIMAL_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
/** `0x`/`0X` followed by hex digits only. */
const HEX_NUMBER = /^0[xX][0-9a-fA-F]+$/;
/** The text of the `binary` format: `0b` followed by binary digits only. */
const BINARY_NUMBER = /^0[bB][01]+$/;

/**
 * **number text**: after trimming, the whole text is a finite decimal number
 * in `strtod` syntax (sign, digits, optional point and fraction, optional
 * exponent) or `0x`/`0X` followed by hex digits only. The number, or `null`
 * (`0b101`, `12abc`, `1e999`, `-0x1`, blank).
 */
export function readNumberText(text: string): number | null {
  const trimmed = text.trim();
  if (!DECIMAL_NUMBER.test(trimmed) && !HEX_NUMBER.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/**
 * **number-like text**: blank-only text, or a text that is not number text
 * but starts (after an optional sign) with a digit or a decimal point —
 * `0b101`, `0o17`, `12abc`, `1.5x`. It is never coerced to a number: where a
 * writer reads a text as a value, number-like text writes nothing.
 */
export function isNumberLikeText(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === '') return true;
  if (readNumberText(trimmed) !== null) return false;
  return /^[+-]?[\d.]/.test(trimmed);
}

/** The channel kinds a writer may write: scalar, string, enum. */
export type ChannelKind = 'scalar' | 'string' | 'enum';

/**
 * **channel kind**: the wire's `valueKind` in the widget's PV data — a
 * scalar, a string or an enum channel (its state labels in `enumChoices`).
 * Any other kind (`waveform`, `table`, …), no kind known, or a channel that
 * is not connected is `null`: every writer writes nothing there.
 */
export function channelKind(pv: {
  readonly connected?: boolean;
  readonly valueKind?: unknown;
}): ChannelKind | null {
  if (pv.connected === false) return null;
  const kind = pv.valueKind;
  return kind === 'scalar' || kind === 'string' || kind === 'enum' ? kind : null;
}

/**
 * The state `text` names on an enum channel with the labels `states`, as the
 * value to write: text equal to a state's label (both trimmed) is that label
 * exactly as the channel states it, blanks included, as the control system
 * compares it; else integer text from 0 to the number of states − 1 is that
 * number. `null` for blank text and any other: it names no state, and nothing
 * is written.
 */
export function readStateText(
  text: string,
  states: readonly string[] | undefined
): number | string | null {
  const label = text.trim();
  if (label === '' || states === undefined) return null;
  const named = states.includes(text) ? text : states.find((state) => state.trim() === label);
  if (named !== undefined) return named;
  const index = readIntegerText(label);
  return index !== null && index >= 0 && index < states.length ? index : null;
}

/**
 * Whether the channel states a kind of value that is not one value: an array,
 * a table, an image. False where no kind is stated, which is not known to be
 * one. Read whether the channel is connected or not, as the kind stays stated.
 */
export function holdsNoSingleValue(pv: { readonly valueKind?: unknown }): boolean {
  const kind = pv.valueKind;
  return kind !== undefined && kind !== null && channelKind({ valueKind: kind }) === null;
}

/**
 * Whether the channel is connected and its source states no kind of value: what
 * a write would do there is not known. A local channel states its kind once it
 * holds a value, and one never written reads as not connected.
 */
export function kindNotStated(pv: {
  readonly connected?: boolean;
  readonly valueKind?: unknown;
}): boolean {
  return pv.connected === true && (pv.valueKind === undefined || pv.valueKind === null);
}

/** Why nothing is written to an enum channel that lists no states ({@link listsNoStates}). */
export const NO_STATES_TO_CHOOSE = 'The channel has no states to choose';

/**
 * Whether the channel is an enum channel that lists no states: a record with
 * state values and no state names, or one whose states could not be read. No
 * number or text is known to be a state of it, so no whole value is written.
 */
export function listsNoStates(pv: {
  readonly connected?: boolean;
  readonly valueKind?: unknown;
  readonly enumChoices?: readonly string[] | null;
}): boolean {
  return channelKind(pv) === 'enum' && (pv.enumChoices ?? []).length === 0;
}

/** Why a value is not written to an enum channel that lists states: it is none of them. */
export const NOT_A_STATE = 'The value to write is not a state of the channel';

/** Whether `value` is one of `states`: the number of one, or a text that names one. */
function isState(value: unknown, states: readonly string[]): boolean {
  if (typeof value === 'string') return readStateText(value, states) !== null;
  if (typeof value === 'boolean') return Number(value) < states.length;
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < states.length
  );
}

/**
 * Why `values`, whole values of one gesture (a press with its release), are
 * not written to the channel as it is now, or null: on an enum channel each
 * must be a state it lists. `endsPress`: it is the release of a press already
 * sent, which is written also where none are listed, so that the press value
 * does not stay. Every write is judged by this, in the control and
 * again by the write gate just before it sends; a write on one bit by
 * `bitRefusal`.
 */
export function stateRefusal(
  values: readonly unknown[],
  pv: {
    readonly connected?: boolean;
    readonly valueKind?: unknown;
    readonly enumChoices?: readonly string[] | null;
  },
  endsPress = false
): string | null {
  if (channelKind(pv) !== 'enum') return null;
  if (listsNoStates(pv)) return endsPress ? null : NO_STATES_TO_CHOOSE;
  return values.every((value) => isState(value, pv.enumChoices ?? [])) ? null : NOT_A_STATE;
}

/** {@link stateRefusal} of a control that offers `values` to choose from: when it can write none. */
export function choiceRefusal(
  values: readonly unknown[],
  pv: Parameters<typeof stateRefusal>[1]
): string | null {
  const some = values.length === 0 || values.some((value) => stateRefusal([value], pv) === null);
  return some ? stateRefusal([], pv) : stateRefusal(values, pv);
}

/**
 * Whether no control that writes one value writes to the channel, by its kind.
 * On one bit (`onBit`) the bit's own rules answer an enum channel.
 */
export function takesNoValue(
  pv: {
    readonly connected?: boolean;
    readonly valueKind?: unknown;
    readonly enumChoices?: readonly string[];
  },
  onBit = false
): boolean {
  return holdsNoSingleValue(pv) || kindNotStated(pv) || (!onBit && listsNoStates(pv));
}

// ── Entries in a base ─────────────────────────────────

/** The base a pv-text-input reads typed text in, besides decimal. */
export type EntryBase = 'octal' | 'hex';

/**
 * The base `props.entryBase` states, `octal` or `hex`; `undefined` for
 * `decimal`, absent or anything else, which keep the entry as without it.
 */
export function entryBaseOf(props: Readonly<Record<string, unknown>>): EntryBase | undefined {
  const base = props.entryBase;
  return base === 'octal' || base === 'hex' ? base : undefined;
}

export const NOT_OCTAL_MESSAGE = 'Not an octal number';
export const NOT_HEX_MESSAGE = 'Not a hexadecimal number';
export const NOT_A_WORD_MESSAGE = 'Out of range: more than 32 bits';

/**
 * An `O` stripped only as the very first character, followed by at
 * least one octal digit; else blanks before plain octal digits. Trailing
 * blanks are ignored either way.
 */
const OCTAL_ENTRY = /^(?:O([0-7]+)|\s*([0-7]+))\s*$/;
/** An optional `0x`/`0X`, then hex digits of either case; blanks around it are ignored. */
const HEX_ENTRY = /^\s*(?:0[xX])?([0-9a-fA-F]+)\s*$/;

const WORD = 2n ** 32n;
const SIGN_BIT = 2n ** 31n;

/**
 * `text` as an entry in `base` reads it on a scalar channel: an
 * unsigned u in that base, written as the signed 32-bit word — u below 2^31
 * is u, u from 2^31 to below 2^32 is u − 2^32. Refused: empty text, a sign,
 * any character the base does not take (`O` only as the very first
 * character, `0x` only for hex), u of 2^32 or more, and a word outside
 * `limits` (both ends allowed). A trailing shown unit is the caller's to
 * strip, as it is for {@link parseLimitedEntry}.
 */
export function parseBaseEntry(
  text: string,
  base: EntryBase,
  limits: EntryLimits | null
): NumericEntry {
  if (text.trim() === '') return { ok: false, reason: 'empty', message: EMPTY_ENTRY_MESSAGE };
  const match = (base === 'octal' ? OCTAL_ENTRY : HEX_ENTRY).exec(text);
  const digits = match?.[1] ?? match?.[2];
  if (digits === undefined) {
    return {
      ok: false,
      reason: 'not_a_number',
      message: base === 'octal' ? NOT_OCTAL_MESSAGE : NOT_HEX_MESSAGE,
    };
  }
  const u = BigInt(`${base === 'octal' ? '0o' : '0x'}${digits}`);
  if (u >= WORD) return { ok: false, reason: 'out_of_range', message: NOT_A_WORD_MESSAGE };
  const value = Number(u >= SIGN_BIT ? u - WORD : u);
  if (limits !== null && (value < limits.min || value > limits.max)) {
    return {
      ok: false,
      reason: 'out_of_range',
      message: outOfRangeMessage(limits.min, limits.max),
    };
  }
  return { ok: true, value };
}
