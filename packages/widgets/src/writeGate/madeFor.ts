// What a write was made for: the kind of value its channel held at the click,
// and on a channel of named states the state its value names. A dialog, a
// password prompt or a pause may lie between the click and the send, and the
// channel may be another one by then (its server started again with another
// record). The write gate compares the two just before it sends
// (`writeOutdated`). A write on one bit or on elements is not compared: its
// value is computed from the channel at the send, by the rules of the kind the
// channel has then.
import { readStateText } from '../pv-wrappers/numericEntry.js';
import type { WriteValue } from './types.js';

/** A channel's kind of value, as its source states it, and the states it lists. */
export interface MadeFor {
  readonly kind: string;
  readonly states?: readonly string[];
}

/** Why a write is not sent: its channel holds another kind of value than at the click. */
export const KIND_CHANGED =
  'The channel holds another kind of value than when the write was asked for, so it is not sent';

/** Why a write is not sent: its value no longer names the state it named at the click. */
export const STATE_CHANGED =
  'The state this write was asked for is no longer that state of the channel, so it is not sent';

/** The kind and states of `handle`'s channel now; undefined where no kind is stated. */
export function madeForOf(handle: {
  readonly valueKind?: unknown;
  readonly enumChoices?: readonly string[];
}): MadeFor | undefined {
  if (typeof handle.valueKind !== 'string') return undefined;
  return {
    kind: handle.valueKind,
    ...(handle.enumChoices === undefined ? {} : { states: handle.enumChoices }),
  };
}

/** The name of the state `value` stands for on a channel of named states, else undefined. */
function stateNamed(value: WriteValue, { kind, states }: MadeFor): string | undefined {
  if (kind !== 'enum') return undefined;
  const read = typeof value === 'string' ? readStateText(value, states) : value;
  if (typeof read === 'string') return read;
  if (typeof read === 'object') return undefined;
  return states?.[Number(read)];
}

/**
 * Why `value`, made for the channel as it was (`then`), is not sent to it as it
 * is `now`, or null. A value that named no state then is not judged by its
 * state. A `release` ends a press that was sent, so it goes out unless the kind
 * changed, or its value named a state and is none of those listed now.
 */
export function writeOutdated(
  value: WriteValue,
  then: MadeFor,
  now: MadeFor | undefined,
  release = false
): string | null {
  if (now?.kind !== then.kind) return KIND_CHANGED;
  const named = stateNamed(value, then);
  if (named === undefined) return null;
  if (release && (now.states ?? []).length === 0) return null;
  const names = stateNamed(value, now);
  return names === undefined || (names !== named && !release) ? STATE_CHANGED : null;
}
