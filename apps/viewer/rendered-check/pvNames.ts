// The channel names the deployed server refuses, and the frames it refuses them
// with, so the check's mocks answer a name the way the deployed services do.
//
// One rule decides, the server's `validate_pv_name` (canopy
// src/canopy/epics/pv_protocol.py): empty, over-long, whitespace, control
// characters, nothing after a ca:// or pva:// prefix, or "://" left after that
// prefix (a caQtDM plugin's channel: bsread://, modbus://, demo://, opcua://,
// http(s)://, file, environment://). Three boundaries apply it:
//
// - Hare's subscribe drops the refused names from the batch and says so in one
//   frame; the rest of the batch subscribes (hare/services/broker.py
//   _accept_names);
// - Hare's REST put answers 400 (hare/api/v1/pvs.py put_pv, broker.put);
// - the Formula Engine's subscribe refuses a spec with a refused binding before
//   it acknowledges it: an error frame with no id, never `subscribed`
//   (formula_engine/api/v1/ws.py check_spec, formula_service._validate_bindings).
//
// The code is `invalid_pv_name` at all three (InvalidPVName's error code), as
// the deployed pin answers them. A name the page keeps local (loc://) or
// resolves itself (formula://, calc://) never reaches Hare and is not judged here.

/** The server's longest PV name (MAX_PV_NAME_LEN). */
const MAX_PV_NAME_LEN = 255;

/** The characters Python's str.isspace() counts (JS \s lacks \x1c-\x1f and \x85, and adds \ufeff). */
// eslint-disable-next-line no-control-regex -- \x1c-\x1f are whitespace to Python
const SPACE = /[\t\n\v\f\r\x1c-\x1f \x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/u;
/** All of it whitespace, the empty name too (Python: not name.strip()). */
const ALL_SPACE = new RegExp(`^${SPACE.source}*$`, 'u');
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x1f\x7f]/u;

/** The address without a ca:// or pva:// prefix (matched in any case), as the server strips it. */
function stripProtocolPrefix(pv: string): string {
  for (const prefix of ['pva://', 'ca://'])
    if (pv.slice(0, prefix.length).toLowerCase() === prefix) return pv.slice(prefix.length);
  return pv;
}

/**
 * Why the deployed server refuses `pv` as a PV name (InvalidPVName's detail),
 * or null when it accepts it. The checks run in the server's order, so the
 * reason is the one the server gives.
 */
export function refusedReason(pv: string): string | null {
  if (ALL_SPACE.test(pv)) return 'PV name must not be empty';
  if ([...pv].length > MAX_PV_NAME_LEN) return `PV name exceeds ${MAX_PV_NAME_LEN} characters`;
  if (SPACE.test(pv)) return 'PV name contains whitespace';
  if (CONTROL.test(pv)) return 'PV name contains control characters';
  const stripped = stripProtocolPrefix(pv);
  if (ALL_SPACE.test(stripped)) return 'PV name is empty after its protocol prefix';
  if (stripped.includes('://')) return 'PV name contains an unexpected protocol prefix';
  return null;
}

/** A name the page resolves itself and never sends to Hare: a soft (loc://), formula or calc channel. */
export const isLocal = (pv: string): boolean => /^(loc|formula|calc):\/\//.test(pv);

/** A name the page sends to Hare and Hare refuses (a caQtDM plugin's channel, say). */
export const isRefused = (pv: string): boolean => !isLocal(pv) && refusedReason(pv) !== null;

/** A served channel: one the page sends to Hare and Hare accepts. */
export const isServed = (pv: string): boolean => !isLocal(pv) && refusedReason(pv) === null;

/** The error code of all three refusals (ErrorCode.INVALID_PV_NAME). */
const REFUSED_CODE = 'invalid_pv_name';

/** Hare's frame for the names a subscribe dropped (null: it dropped none). Hare judges every name it is sent. */
export function hareRefusal(pvNames: readonly string[]): object | null {
  const rejected = pvNames.filter((pv) => refusedReason(pv) !== null);
  if (rejected.length === 0) return null;
  return {
    type: 'error',
    code: REFUSED_CODE,
    message: `rejected ${rejected.length} invalid PV name(s)`,
    pvNames: rejected,
  };
}

/** Hare's REST answer to a put on `pv` (null: the put is accepted). */
export function putRefusal(pv: string): { status: number; json: object } | null {
  const reason = refusedReason(pv);
  return reason === null ? null : { status: 400, json: { code: REFUSED_CODE, detail: reason } };
}

/**
 * The Formula Engine's frame for a subscribe whose spec binds a name it
 * refuses (null: the spec's bindings pass). Every binding is judged, a loc://
 * one too: the engine reads only served channels. The first refused binding,
 * in the spec's order, gives the reason; the frame has no id. A formula: or
 * fox: binding is refused first, as formula-of-formula composition.
 */
export function engineRefusal(bindings: Readonly<Record<string, string>>): object | null {
  const frame = (code: string, message: string): object => ({
    type: 'error',
    code,
    message,
    retryable: false,
  });
  for (const [token, pv] of Object.entries(bindings)) {
    if (pv.startsWith('formula:'))
      return frame(
        'formula_circular_reference',
        `Binding '${token}' references a derived formula '${pv}'; formula-of-formula composition is not supported`
      );
    if (pv.startsWith('fox:'))
      return frame(
        'formula_circular_reference',
        `Binding '${token}' uses the retired 'fox:' prefix in '${pv}'; formula references now use 'formula:', and formula-of-formula composition is not supported`
      );
    const reason = refusedReason(pv);
    if (reason !== null) return frame(REFUSED_CODE, reason);
  }
  return null;
}
