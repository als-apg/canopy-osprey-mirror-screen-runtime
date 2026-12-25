import { describe, expect, it } from 'vitest';
import { HarePVService } from '@slaclab/canopy-client';
import type { PVData, WebSocketLike } from '@slaclab/canopy-client';
import {
  EMPTY_ENTRY_MESSAGE,
  NOT_A_NUMBER_MESSAGE,
  NOT_A_WORD_MESSAGE,
  NOT_HEX_MESSAGE,
  NOT_OCTAL_MESSAGE,
  channelKind,
  entryBaseOf,
  isNumberLikeText,
  outOfRangeMessage,
  parseBaseEntry,
  parseNumericEntry,
  readIntegerText,
  readNumberText,
} from './numericEntry.js';

describe('parseNumericEntry', () => {
  it.each([
    ['0.5', 0.5],
    ['-0.3', -0.3],
    ['1e3', 1000],
    ['  12 ', 12],
    ['0x10', 16],
    ['5000', 5000],
  ])('accepts %j as %d', (text, value) => {
    expect(parseNumericEntry(text)).toEqual({ ok: true, value });
  });

  it.each(['', '   '])('refuses %j as empty', (text) => {
    expect(parseNumericEntry(text)).toEqual({
      ok: false,
      reason: 'empty',
      message: EMPTY_ENTRY_MESSAGE,
    });
  });

  it.each(['abc', '12abc', '1,5', 'Infinity', 'NaN', '--1'])(
    'refuses %j as not a number',
    (text) => {
      expect(parseNumericEntry(text)).toEqual({
        ok: false,
        reason: 'not_a_number',
        message: NOT_A_NUMBER_MESSAGE,
      });
    }
  );
});

// How an authored or typed text is read as a value, one block per reading.
describe('Write-rules term: integer text', () => {
  it.each([
    ['7', 7],
    [' -12 ', -12],
    ['+3', 3],
    ['2147483647', 2147483647],
    ['-2147483648', -2147483648],
  ])('reads %j as %d', (text, value) => {
    expect(readIntegerText(text)).toBe(value);
  });

  it.each(['', '  ', '1.0', '1e0', '0x1', '0b1', '2.5', '2147483648', '-2147483649', '1 2', '--1'])(
    'refuses %j',
    (text) => {
      expect(readIntegerText(text)).toBeNull();
    }
  );
});

describe('Write-rules term: number text', () => {
  it.each([
    ['2.5', 2.5],
    [' -0.5 ', -0.5],
    ['1.', 1],
    ['.5', 0.5],
    ['1e0', 1],
    ['1.5E-3', 0.0015],
    ['0x1f', 31],
    ['0XFF', 255],
  ])('reads %j as %d', (text, value) => {
    expect(readNumberText(text)).toBe(value);
  });

  it.each(['', '   ', '0b101', '0o17', '12abc', '1.5x', '1e999', '-0x1', '0x', 'abc', 'Infinity'])(
    'refuses %j',
    (text) => {
      expect(readNumberText(text)).toBeNull();
    }
  );
});

describe('Write-rules term: number-like text', () => {
  it.each(['', '   ', '0b101', '0o17', '12abc', '1.5x', '-1x', '+.x'])(
    '%j is number-like',
    (text) => {
      expect(isNumberLikeText(text)).toBe(true);
    }
  );

  it.each(['12', '1.5', '0x1', 'abc', 'ON', 'ADD', '-x'])('%j is not number-like', (text) => {
    expect(isNumberLikeText(text)).toBe(false);
  });
});

/** A socket the test drives: it opens, and frames are handed to it as JSON. */
function fakeSocket(): { socket: WebSocketLike; frame: (frame: unknown) => void } {
  const socket: WebSocketLike = {
    readyState: 0,
    send: () => {},
    close: () => {},
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  return {
    socket,
    frame: (frame) => socket.onmessage?.({ data: JSON.stringify(frame) }),
  };
}

function meta(pv: string, valueKind: string, enumChoices: string[] | null = null) {
  return {
    pv,
    valueKind,
    units: null,
    precision: null,
    description: null,
    enumChoices,
    displayLow: null,
    displayHigh: null,
    controlLow: null,
    controlHigh: null,
    warningLow: null,
    warningHigh: null,
    alarmLow: null,
    alarmHigh: null,
    writable: true,
  };
}

function dto(pv: string, value: unknown, valueKind: string) {
  return { pv, value, valueKind, severity: 'NO_ALARM', tsNs: 0, connected: true, error: null };
}

describe('Write-rules term: channel kind', () => {
  it.each([
    [{ connected: true, valueKind: 'scalar' }, 'scalar'],
    [{ connected: true, valueKind: 'string' }, 'string'],
    [{ connected: true, valueKind: 'enum' }, 'enum'],
    [{ connected: true, valueKind: 'waveform' }, null],
    [{ connected: true, valueKind: 'table' }, null],
    [{ connected: true, valueKind: 'image' }, null],
    [{ connected: true }, null],
    [{ connected: false, valueKind: 'scalar' }, null],
  ])('%j is %s', (pv, kind) => {
    expect(channelKind(pv)).toBe(kind);
  });

  it("the PV data carries the wire's valueKind, enumChoices for an enum, and no kind before one is known", () => {
    const { socket, frame } = fakeSocket();
    const service = new HarePVService({
      url: 'ws://hare.test/ws',
      apiKey: 'k',
      webSocketFactory: () => socket,
      fetchFn: (() => Promise.reject(new Error('no fetch'))) as never,
    });
    const seen = new Map<string, PVData>();
    for (const pv of ['S:SCALAR', 'S:STRING', 'S:ENUM', 'S:WAVE']) {
      service.subscribe(pv, (data) => seen.set(pv, data));
    }
    service.connect();
    socket.onopen?.();
    frame({
      type: 'initial',
      meta: {
        'S:SCALAR': meta('S:SCALAR', 'scalar'),
        'S:STRING': meta('S:STRING', 'string'),
        'S:ENUM': meta('S:ENUM', 'enum', ['OFF', 'ON']),
        'S:WAVE': meta('S:WAVE', 'waveform'),
      },
      data: {
        'S:SCALAR': dto('S:SCALAR', 1.5, 'scalar'),
        'S:STRING': dto('S:STRING', 'idle', 'string'),
        'S:ENUM': dto('S:ENUM', 1, 'enum'),
        'S:WAVE': dto('S:WAVE', [1, 2], 'waveform'),
      },
    });
    expect(seen.get('S:SCALAR')?.valueKind).toBe('scalar');
    expect(seen.get('S:STRING')?.valueKind).toBe('string');
    expect(seen.get('S:ENUM')?.valueKind).toBe('enum');
    expect(seen.get('S:ENUM')?.enumChoices).toEqual(['OFF', 'ON']);
    expect(channelKind(seen.get('S:SCALAR')!)).toBe('scalar');
    expect(channelKind(seen.get('S:STRING')!)).toBe('string');
    expect(channelKind(seen.get('S:ENUM')!)).toBe('enum');
    expect(channelKind(seen.get('S:WAVE')!)).toBeNull();

    // A PV subscribed while the link is down has no kind known: absent.
    socket.onclose?.();
    let late: PVData | undefined;
    service.subscribe('S:LATE', (data) => (late = data));
    expect(late).toBeDefined();
    expect('valueKind' in late!).toBe(false);
    expect(channelKind(late!)).toBeNull();
    service.disconnect();
  });
});

describe('entryBaseOf', () => {
  it.each([
    [{ entryBase: 'octal' }, 'octal'],
    [{ entryBase: 'hex' }, 'hex'],
    [{ entryBase: 'decimal' }, undefined],
    [{}, undefined],
    [{ entryBase: 'HEX' }, undefined],
  ])('%j is %s', (props, base) => {
    expect(entryBaseOf(props)).toBe(base);
  });
});

const octalRefused = { ok: false, reason: 'not_a_number', message: NOT_OCTAL_MESSAGE };
const hexRefused = { ok: false, reason: 'not_a_number', message: NOT_HEX_MESSAGE };
const empty = { ok: false, reason: 'empty', message: EMPTY_ENTRY_MESSAGE };
const notAWord = { ok: false, reason: 'out_of_range', message: NOT_A_WORD_MESSAGE };

describe('parseBaseEntry octal', () => {
  it.each([
    ['17', 15],
    ['O17', 15],
    ['  17', 15],
    ['17  ', 15],
    ['O17 ', 15],
    ['0', 0],
    ['O0', 0],
    ['17777777777', 2 ** 31 - 1],
    ['20000000000', -(2 ** 31)],
    ['37777777771', -7],
    ['O37777777777', -1],
  ])('reads %j as %d', (text, value) => {
    expect(parseBaseEntry(text, 'octal', null)).toEqual({ ok: true, value });
  });

  it.each(['', '   '])('refuses %j as empty', (text) => {
    expect(parseBaseEntry(text, 'octal', null)).toEqual(empty);
  });

  it.each(['O', ' O17', 'o17', 'O 17', '-1', '+1', '18', '17a', '1 7', '0x17', '1.0'])(
    'refuses %j as not octal',
    (text) => {
      expect(parseBaseEntry(text, 'octal', null)).toEqual(octalRefused);
    }
  );

  it('refuses u of 2^32 or more', () => {
    expect(parseBaseEntry('40000000000', 'octal', null)).toEqual(notAWord);
    expect(parseBaseEntry('777777777777777', 'octal', null)).toEqual(notAWord);
  });

  it('refuses a written word outside the limits, both ends allowed', () => {
    const limits = { min: -1, max: 10 };
    expect(parseBaseEntry('12', 'octal', limits)).toEqual({ ok: true, value: 10 });
    expect(parseBaseEntry('37777777777', 'octal', limits)).toEqual({ ok: true, value: -1 });
    expect(parseBaseEntry('13', 'octal', limits)).toEqual({
      ok: false,
      reason: 'out_of_range',
      message: outOfRangeMessage(-1, 10),
    });
    expect(parseBaseEntry('37777777776', 'octal', limits).ok).toBe(false);
  });
});

describe('parseBaseEntry hex', () => {
  it.each([
    ['1f', 31],
    ['1F', 31],
    ['0x1f', 31],
    ['0X1F', 31],
    ['  ff  ', 255],
    ['7fffffff', 2 ** 31 - 1],
    ['80000000', -(2 ** 31)],
    ['fffffff9', -7],
    ['0xFFFFFFFF', -1],
  ])('reads %j as %d', (text, value) => {
    expect(parseBaseEntry(text, 'hex', null)).toEqual({ ok: true, value });
  });

  it.each(['', '  '])('refuses %j as empty', (text) => {
    expect(parseBaseEntry(text, 'hex', null)).toEqual(empty);
  });

  it.each(['0x', 'g1', '-1', '+1', '1g', 'x1', '0x-1', 'O17', '1 f'])(
    'refuses %j as not hex',
    (text) => {
      expect(parseBaseEntry(text, 'hex', null)).toEqual(hexRefused);
    }
  );

  it('refuses u of 2^32 or more', () => {
    expect(parseBaseEntry('100000000', 'hex', null)).toEqual(notAWord);
  });

  it('refuses a written word outside the limits', () => {
    expect(parseBaseEntry('b', 'hex', { min: 0, max: 10 }).ok).toBe(false);
    expect(parseBaseEntry('a', 'hex', { min: 0, max: 10 })).toEqual({ ok: true, value: 10 });
  });
});
