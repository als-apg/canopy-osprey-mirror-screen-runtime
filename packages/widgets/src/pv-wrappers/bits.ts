// One bit of a channel's integer value: the `bit` a state widget shows and,
// for a control, the only bit it changes. Pure, so reading and the
// read-modify-write are tested without rendering.
//
// A control writes one bit on a scalar channel, and on an enum channel only
// where the new number is that of one of its states ({@link bitRefusal}).
import type { BitTarget } from '../writeGate/types.js';
import type { ChannelKind } from './numericEntry.js';

/**
 * Why a control on one bit writes nothing: it has no current word to change one
 * bit of (at the click, or when the write would be sent).
 */
export const BIT_VALUE_UNKNOWN = 'The current value is not known, so one bit of it cannot be set';

/** Why a control on one bit writes nothing: its channel holds text. */
export const BIT_NOT_ON_TEXT = 'Writes nothing: the channel holds text, which has no bits';

/**
 * Why a control on one bit writes nothing: on its enum channel the number with
 * the bit changed is that of no state (or the channel lists no states).
 */
export const BIT_NOT_A_STATE =
  'With this bit changed the value is no state of the channel, so it is not written';

/** Why a control on one bit writes nothing: its `bit` is set but is not a bit. */
export const BIT_NOT_VALID = 'The bit this control sets is not a whole number from 0 to 31';

/**
 * Whether `props` set a `bit` that {@link widgetBit} cannot read: anything but
 * absent, `-1` (the whole value, as Phoebus writes it) or a bit from 0 to 31,
 * such as a macro left unset (`${CH}`). A control writes nothing then; a
 * display may show the whole value.
 */
export function bitNotValid(props: Readonly<Record<string, unknown>>): boolean {
  const raw = props.bit;
  if (raw === undefined || raw === -1) return false;
  if (typeof raw === 'string' && raw.trim() === '-1') return false;
  return widgetBit(props) === undefined;
}

/**
 * The `bit` of `props`: a whole number from 0 to 31, or the digits of one (a
 * macro the screen substitutes, such as `${CH}`, arrives as text), else
 * undefined (the whole value).
 */
export function widgetBit(props: Readonly<Record<string, unknown>>): number | undefined {
  const raw = props.bit;
  const bit = typeof raw === 'string' && /^\s*\d{1,2}\s*$/.test(raw) ? Number(raw) : raw;
  return typeof bit === 'number' && Number.isInteger(bit) && bit >= 0 && bit <= 31
    ? bit
    : undefined;
}

/**
 * Whether the channel at `address` is a screen-local one never written (a
 * disconnected `loc://`): it has no value yet and is not lost, unlike a
 * machine or `formula://` channel that is not connected. A control on one bit
 * of it reads the word 0, as Phoebus does, not unknown.
 */
export function unwrittenLocal(address: string, connected: boolean): boolean {
  return !connected && address.startsWith('loc://');
}

/**
 * The word a control on one bit changes: the channel's value while it is
 * connected, 0 for a local channel never written (`unwrittenLocal`), else
 * undefined (not known: the control writes nothing).
 */
export function bitWord(address: string, connected: boolean, value: unknown): unknown {
  if (connected) return value;
  return unwrittenLocal(address, connected) ? 0 : undefined;
}

/**
 * `value` as a 32-bit word: the whole part of a number from -2^31 (a signed
 * word) to 2^32 - 1 (an unsigned one), else null. A fractional value (an ao's
 * 48.7) is cut to its whole part, as caQtDM's `(long)` cast and Phoebus's
 * `intValue()` cut it, so a byte indicator and a control on one bit of the
 * same channel agree. `signed` says how to write a changed word back: as the
 * channel holds it.
 */
function word(value: unknown): { bits: number; signed: boolean } | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const whole = Math.trunc(value);
  if (whole < -(2 ** 31) || whole >= 2 ** 32) return null;
  return { bits: whole >>> 0, signed: whole < 0 };
}

/** `bits` as the word `w` came in: signed when it was negative. */
function written(w: { signed: boolean }, bits: number): number {
  return w.signed ? bits | 0 : bits >>> 0;
}

/** Whether `bit` of `value` is set; false for a value that is no 32-bit word. */
export function bitIsSet(value: unknown, bit: number): boolean {
  const w = word(value);
  return w !== null && ((w.bits >>> bit) & 1) === 1;
}

/**
 * `current` with `bit` set (`on`) or cleared, or null when `current` is no
 * 32-bit word. The word is written as `current` came in (signed when it was
 * negative), or with `signed` always as the signed 32-bit word: bit 31 set
 * is then a negative value (0 → -2147483648), as caQtDM's caByteController
 * writes it.
 */
export function withBit(current: unknown, bit: number, on: boolean, signed = false): number | null {
  const w = word(current);
  if (w === null) return null;
  const mask = (1 << bit) >>> 0;
  const bits = on ? w.bits | mask : w.bits & ~mask;
  return signed ? bits | 0 : written(w, bits);
}

/**
 * The write of bit `index` (set or cleared, `on`) on a channel of `kind`. On an
 * enum channel it carries how many states the channel lists; `signed` has no
 * meaning there.
 */
export function bitTarget(
  index: number,
  on: boolean,
  kind: ChannelKind | null,
  states: readonly string[] | undefined,
  signed = false
): BitTarget {
  if (kind === 'enum') return { index, on, states: states?.length ?? 0 };
  return signed ? { index, on, signed: true } : { index, on };
}

/**
 * What `target` sends when the channel holds `current`: that word with the bit
 * changed, or null (nothing is sent) when `current` is no 32-bit word, or on an
 * enum channel when the result is the number of none of its states.
 */
export function bitValue(current: unknown, target: BitTarget): number | null {
  const value = withBit(current, target.index, target.on, target.signed === true);
  if (value === null || target.states === undefined) return value;
  return value >= 0 && value < target.states ? value : null;
}

/**
 * Why `targets`, written one after the other from the word `current`, are not
 * written, or null when each of them can be. A press and its release are
 * refused together: neither is sent when either would be no state.
 */
export function bitRefusal(current: unknown, targets: readonly BitTarget[]): string | null {
  let value: unknown = current;
  if (word(value) === null) return BIT_VALUE_UNKNOWN;
  for (const target of targets) {
    value = bitValue(value, target);
    if (value === null) return BIT_NOT_A_STATE;
  }
  return null;
}
