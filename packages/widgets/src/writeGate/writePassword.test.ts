// The write password: the hash the screen carries, how typed text is checked
// against it (without crypto.subtle), and what passwordGranted asks of a gate.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WriteGateService } from './types.js';
import { PASSWORD_NO_PROMPT, PASSWORD_UNREADABLE } from '../unavailable.js';
import {
  checkPassword,
  passwordGranted,
  passwordUnavailable,
  sha256Hex,
  writePasswordOf,
} from './writePassword.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The spec's conformance example: salt + "1234". */
const EXAMPLE = {
  algorithm: 'sha-256',
  salt: '012bc6799943663ba590f80a501991b8',
  digest: '83dec332b79b0643a902f6720757b62eea0482a9ea87a5453bb4b5389c52e0f3',
};

describe('sha256Hex', () => {
  it.each([
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    [
      'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    ],
  ])('hashes %j as FIPS 180-4 says', (text, digest) => {
    expect(sha256Hex(text)).toBe(digest);
  });

  it.each([
    [55, '9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318'],
    [56, 'b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a'],
    [63, '7d3e74a05d7db15bce4ad9ec0658ea98e3f06eeecf16b4c6fff2da457ddc2f34'],
    [64, 'ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb'],
    [65, '635361c48bb9eab14198e76ea8ab7f1a41685d6ad62aa9146d301d4f17eb0ae0'],
    [119, '31eba51c313a5c08226adf18d4a359cfdfd8d2e816b13f4af952f7ea6584dcfb'],
    [120, '2f3d335432c70b580af0e8e1b3674a7c020d683aa5f73aaaedfdc55af904c21c'],
  ])('hashes %i bytes, around a block boundary', (n, digest) => {
    expect(sha256Hex('a'.repeat(n))).toBe(digest);
  });

  it('hashes the UTF-8 bytes of the text', () => {
    expect(sha256Hex('p\u00e4\u00df\u2713 \u03a0')).toBe(
      '3765cb81f19e33e18cc71a22864300f2ebc693e5a3c96a71aa8d311451103d76'
    );
  });
});

describe('checkPassword', () => {
  it('accepts the password the hash was made from, and nothing else', () => {
    expect(checkPassword(EXAMPLE, '1234')).toBe('right');
    expect(checkPassword(EXAMPLE, '12345')).toBe('wrong');
    expect(checkPassword(EXAMPLE, '')).toBe('wrong');
  });

  it('checks where crypto.subtle is missing (a page served over plain http)', () => {
    vi.stubGlobal('crypto', {});
    expect(checkPassword(EXAMPLE, '1234')).toBe('right');
  });

  it('says unchecked, never right, when the text cannot be hashed', () => {
    vi.stubGlobal('TextEncoder', undefined);
    expect(checkPassword(EXAMPLE, '1234')).toBe('unchecked');
  });

  it('says unchecked for an algorithm it does not know', () => {
    expect(checkPassword({ ...EXAMPLE, algorithm: 'argon2id' }, '1234')).toBe('unchecked');
  });
});

describe('writePasswordOf', () => {
  it('reads a well-formed hash, and nothing from a node without one', () => {
    expect(writePasswordOf({ writePasswordHash: EXAMPLE })).toEqual(EXAMPLE);
    expect(writePasswordOf({})).toBeUndefined();
  });

  it.each([
    ['a string', '1234'],
    ['no salt', { algorithm: 'sha-256', digest: EXAMPLE.digest }],
    ['an unknown algorithm', { ...EXAMPLE, algorithm: 'md5' }],
    ['a short digest', { ...EXAMPLE, digest: 'abc' }],
    ['an upper-case digest', { ...EXAMPLE, digest: EXAMPLE.digest.toUpperCase() }],
  ])('reads %s as unreadable, so nothing is written', (_what, value) => {
    expect(writePasswordOf({ writePasswordHash: value })).toBe('unreadable');
  });
});

describe('passwordGranted', () => {
  const gate = (answer: boolean | 'reject'): WriteGateService & { asked: unknown[] } => {
    const asked: unknown[] = [];
    return {
      asked,
      confirmWrites: () => false,
      run: async () => [],
      askPassword: async (request) => {
        asked.push(request);
        if (answer === 'reject') throw new Error('boom');
        return answer;
      },
    };
  };

  it('grants a node without a password without asking', async () => {
    const g = gate(false);
    expect(await passwordGranted(g, undefined, undefined, () => {})).toBe(true);
    expect(g.asked).toEqual([]);
  });

  it("asks the gate with the node's hash and dialog text, and follows the answer", async () => {
    const yes = gate(true);
    const said = { label: 'Reboot' };
    expect(await passwordGranted(yes, EXAMPLE, said, () => {})).toBe(true);
    expect(yes.asked).toEqual([{ hash: EXAMPLE, dialog: said }]);
    expect(await passwordGranted(gate(false), EXAMPLE, undefined, () => {})).toBe(false);
    expect(await passwordGranted(gate('reject'), EXAMPLE, undefined, () => {})).toBe(false);
  });

  it('refuses, and says why, with no gate or a gate that cannot ask', async () => {
    const refused: string[] = [];
    expect(await passwordGranted(null, EXAMPLE, undefined, (t) => refused.push(t))).toBe(false);
    const mute: WriteGateService = { confirmWrites: () => false, run: async () => [] };
    expect(await passwordGranted(mute, EXAMPLE, undefined, (t) => refused.push(t))).toBe(false);
    expect(refused).toEqual([PASSWORD_NO_PROMPT, PASSWORD_NO_PROMPT]);
  });

  it('refuses an unreadable password without asking', async () => {
    const g = gate(true);
    const refused: string[] = [];
    expect(await passwordGranted(g, 'unreadable', undefined, (t) => refused.push(t))).toBe(false);
    expect(g.asked).toEqual([]);
    expect(refused).toEqual([PASSWORD_UNREADABLE]);
  });
});

describe('passwordUnavailable', () => {
  it('names why a node cannot ask, in the words passwordGranted refuses with', async () => {
    const asking: WriteGateService = {
      confirmWrites: () => false,
      run: async () => 'declined',
      askPassword: async () => true,
    };
    const bare: WriteGateService = { confirmWrites: () => false, run: async () => 'declined' };
    expect(passwordUnavailable(asking, undefined)).toBeNull();
    expect(passwordUnavailable(null, undefined)).toBeNull();
    expect(passwordUnavailable(asking, EXAMPLE)).toBeNull();
    expect(passwordUnavailable(asking, 'unreadable')).toBe(PASSWORD_UNREADABLE);
    expect(passwordUnavailable(bare, EXAMPLE)).toBe(PASSWORD_NO_PROMPT);
    expect(passwordUnavailable(null, EXAMPLE)).toBe(PASSWORD_NO_PROMPT);
    for (const [gate, password] of [
      [bare, EXAMPLE],
      [asking, 'unreadable'],
    ] as const) {
      const refused: string[] = [];
      await passwordGranted(gate, password, undefined, (t) => void refused.push(t));
      expect(refused).toEqual([passwordUnavailable(gate, password)]);
    }
  });
});
