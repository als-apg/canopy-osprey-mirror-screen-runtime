// What the write log and the screen record keep of a write of an array
// (docs/screen-record.md): the array's length and the elements the write
// changed, never the array itself. Pure.

/** A single value of a write log. */
export type LoggedValue = number | string | boolean;

/** One changed element of an array that was written. */
interface ChangedElement<Value = LoggedValue> {
  /** Its place in the array sent, from 0. */
  readonly index: number;
  /** Its value before the write; `null` when unknown. */
  readonly old: Value | null;
  /** The value sent. */
  readonly new: Value;
}

/** A write of an array, without the array. */
export interface ArrayWrite<Value = LoggedValue> {
  /** The number of elements of the array sent. */
  readonly length: number;
  /** The first changed elements in index order, at most 16. */
  readonly changed: readonly ChangedElement<Value>[];
  /** How many changed elements `changed` leaves out. */
  readonly more: number;
}

/** The most elements one write lists. */
const LISTED_ELEMENTS = 16;

/** `value` when it is a single value, else `null`: an array or a table is not logged. */
export function singleValue(value: unknown): LoggedValue | null {
  return typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean'
    ? value
    : null;
}

/**
 * What the write of the array `sent` changed on a channel that held `old`.
 *
 * `named` are the indexes a write on elements asked for: these are its
 * changed elements, each once, also when its value stayed the same. Without `named` the whole array was written: the changed elements are
 * the ones that differ from `old`, one `old` did not have included, and every
 * one when `old` is no array.
 */
export function arrayWrite(
  old: unknown,
  sent: readonly LoggedValue[],
  named?: readonly number[]
): ArrayWrite {
  const before: readonly unknown[] = Array.isArray(old) ? old : [];
  const changed: ChangedElement[] = [];
  let more = 0;
  const add = (index: number) => {
    if (changed.length === LISTED_ELEMENTS) more += 1;
    else changed.push({ index, old: singleValue(before[index]), new: sent[index]! });
  };
  if (named !== undefined) {
    for (const index of [...new Set(named)].sort((a, b) => a - b)) add(index);
  } else {
    sent.forEach((value, index) => {
      const same = before[index] === value || (Number.isNaN(value) && Number.isNaN(before[index]));
      if (!same) add(index);
    });
  }
  return { length: sent.length, changed, more };
}
