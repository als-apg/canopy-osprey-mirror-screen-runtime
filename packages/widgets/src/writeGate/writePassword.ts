// A node's write password: asked for before each of its writes and each of
// its actions, as Phoebus asks for a widget's password.
//
// The screen carries a salted hash of the password (`writePasswordHash`),
// never the password. The text the operator types is hashed here and compared;
// it is never sent or kept. A right password lets the write go on as any other
// write goes (the confirmation dialog, the gate, the host's approval); it
// holds for that one write or click, as in Phoebus. It is a speed bump, not
// access control: anyone who can read the source screen knows the password.
//
// The hash is computed by the pure SHA-256 below, not `crypto.subtle`, which a
// browser offers only in a secure context (HTTPS or localhost): a viewer
// served over plain http must still check. A hash that cannot be computed, or
// an algorithm this file does not know, writes nothing.

import type { WriteDialogText, WriteGateService } from './types.js';
import { PASSWORD_NO_PROMPT, PASSWORD_UNREADABLE } from '../unavailable.js';

/** The node prop that carries the password's salted hash. */
export const WRITE_PASSWORD_PROP = 'writePasswordHash';

/** A password as a salted hash (the spec's `WritePasswordHash`). */
export interface WritePasswordHash {
  readonly algorithm: string;
  readonly salt: string;
  readonly digest: string;
}

/**
 * What a node's `writePasswordHash` says: a hash this runtime can check, or
 * `'unreadable'` for one it cannot (malformed, or an algorithm it does not
 * know), which writes nothing.
 */
export type WritePassword = WritePasswordHash | 'unreadable';

/** The algorithms this runtime checks. */
const ALGORITHMS: ReadonlySet<string> = new Set(['sha-256']);

/** The node's write password, or undefined when it has none. */
export function writePasswordOf(
  props: Readonly<Record<string, unknown>>
): WritePassword | undefined {
  const value = props[WRITE_PASSWORD_PROP];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) return 'unreadable';
  const { algorithm, salt, digest } = value as Record<string, unknown>;
  if (typeof algorithm !== 'string' || !ALGORITHMS.has(algorithm)) return 'unreadable';
  if (typeof salt !== 'string' || salt === '') return 'unreadable';
  if (typeof digest !== 'string' || !/^[0-9a-f]{64}$/.test(digest)) return 'unreadable';
  return { algorithm, salt, digest };
}

/**
 * Whether `typed` is the password `hash` was made from: `'right'`, `'wrong'`,
 * or `'unchecked'` when the hash cannot be computed here (nothing is written
 * then).
 */
export function checkPassword(
  hash: WritePasswordHash,
  typed: string
): 'right' | 'wrong' | 'unchecked' {
  if (!ALGORITHMS.has(hash.algorithm)) return 'unchecked';
  let digest: string;
  try {
    digest = sha256Hex(hash.salt + typed);
  } catch {
    return 'unchecked';
  }
  return digest === hash.digest ? 'right' : 'wrong';
}

/**
 * Why a node with `password` cannot ask for it under `gate` (unavailable.ts),
 * or null when it has none or can: a hash this runtime cannot check, or a
 * view with no password prompt. Such a node is inert; it writes nothing.
 */
export function passwordUnavailable(
  gate: WriteGateService | null,
  password: WritePassword | undefined
): string | null {
  if (password === undefined) return null;
  if (password === 'unreadable') return PASSWORD_UNREADABLE;
  return gate?.askPassword === undefined ? PASSWORD_NO_PROMPT : null;
}

/**
 * Ask for the node's password before a write or a click's actions: true when
 * there is none or the operator typed it, false when nothing may run (the
 * prompt was cancelled, or the password cannot be asked for or checked here;
 * `refuse` then says why).
 */
export async function passwordGranted(
  gate: WriteGateService | null,
  password: WritePassword | undefined,
  dialog: WriteDialogText | undefined,
  refuse: (text: string) => void
): Promise<boolean> {
  if (password === undefined) return true;
  if (password === 'unreadable' || gate?.askPassword === undefined) {
    refuse(password === 'unreadable' ? PASSWORD_UNREADABLE : PASSWORD_NO_PROMPT);
    return false;
  }
  try {
    return (
      (await gate.askPassword(
        dialog === undefined ? { hash: password } : { hash: password, dialog }
      )) === true
    );
  } catch {
    return false;
  }
}

// SHA-256 (FIPS 180-4) over the UTF-8 bytes of a string.

const K = Uint32Array.of(
  0x428a2f98,
  0x71374491,
  0xb5c0fbcf,
  0xe9b5dba5,
  0x3956c25b,
  0x59f111f1,
  0x923f82a4,
  0xab1c5ed5,
  0xd807aa98,
  0x12835b01,
  0x243185be,
  0x550c7dc3,
  0x72be5d74,
  0x80deb1fe,
  0x9bdc06a7,
  0xc19bf174,
  0xe49b69c1,
  0xefbe4786,
  0x0fc19dc6,
  0x240ca1cc,
  0x2de92c6f,
  0x4a7484aa,
  0x5cb0a9dc,
  0x76f988da,
  0x983e5152,
  0xa831c66d,
  0xb00327c8,
  0xbf597fc7,
  0xc6e00bf3,
  0xd5a79147,
  0x06ca6351,
  0x14292967,
  0x27b70a85,
  0x2e1b2138,
  0x4d2c6dfc,
  0x53380d13,
  0x650a7354,
  0x766a0abb,
  0x81c2c92e,
  0x92722c85,
  0xa2bfe8a1,
  0xa81a664b,
  0xc24b8b70,
  0xc76c51a3,
  0xd192e819,
  0xd6990624,
  0xf40e3585,
  0x106aa070,
  0x19a4c116,
  0x1e376c08,
  0x2748774c,
  0x34b0bcb5,
  0x391c0cb3,
  0x4ed8aa4a,
  0x5b9cca4f,
  0x682e6ff3,
  0x748f82ee,
  0x78a5636f,
  0x84c87814,
  0x8cc70208,
  0x90befffa,
  0xa4506ceb,
  0xbef9a3f7,
  0xc67178f2
);

const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

/** The lowercase hex SHA-256 of the UTF-8 bytes of `text`. */
export function sha256Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const length = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(length);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  const bits = bytes.length * 8;
  view.setUint32(length - 8, Math.floor(bits / 0x100000000));
  view.setUint32(length - 4, bits >>> 0);
  const h = Uint32Array.of(
    0x6a09e667,
    0xbb67ae85,
    0x3c6ef372,
    0xa54ff53a,
    0x510e527f,
    0x9b05688c,
    0x1f83d9ab,
    0x5be0cd19
  );
  const w = new Uint32Array(64);
  for (let block = 0; block < length; block += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(block + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!;
      const b = w[i - 2]!;
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!];
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + s1 + ch + K[i]! + w[i]!) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0]! + a) >>> 0;
    h[1] = (h[1]! + b) >>> 0;
    h[2] = (h[2]! + c) >>> 0;
    h[3] = (h[3]! + d) >>> 0;
    h[4] = (h[4]! + e) >>> 0;
    h[5] = (h[5]! + f) >>> 0;
    h[6] = (h[6]! + g) >>> 0;
    h[7] = (h[7]! + hh) >>> 0;
  }
  return Array.from(h, (x) => x.toString(16).padStart(8, '0')).join('');
}
