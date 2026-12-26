// The e2e Hare mock against canopy's recorded frames.
//
// e2e/fixtures/hare-char-arrays.json is a byte copy of the SDK's
// test-vectors/hare-char-arrays.json, recorded from canopy's server: a
// default client and a numbers-form client (`charArrays: "numbers"`) on two
// CHAR arrays and a numeric waveform. buildHareFrames, which the e2e socket
// mock serves, must build exactly those frames from the channels they show.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { buildHareFrames } from '../e2e/hareFrames.js';
import type { HareFrameRequest, MockChannel } from '../e2e/hareFrames.js';

interface Vectors {
  maxArrayElements: number;
  defaultClient: Record<'initial' | 'diff' | 'secondDiff', unknown>;
  numbersClient: Record<'initial' | 'diff' | 'downgradeInitial' | 'downgradeDiff', unknown>;
}

const require = createRequire(import.meta.url);
const VECTORS = JSON.parse(
  readFileSync(require.resolve('../e2e/fixtures/hare-char-arrays.json'), 'utf8')
) as Vectors;

const PVS = ['CHAR:TEXT', 'CHAR:LONG', 'WAVE:NUM'] as const;
const bytes = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** What the server holds at the first subscribe. */
const FIRST: Record<string, MockChannel> = {
  // "hi", a NUL, "xy": the text form stops at the NUL, the numbers form does not.
  'CHAR:TEXT': { charArray: true, value: [104, 105, 0, 120, 121, 0, 0, 0], precision: 0 },
  // Nine bytes on a server serving eight: the numbers form is cut and says so;
  // the text form is the text up to the NUL.
  'CHAR:LONG': {
    charArray: true,
    value: [65, 66, 67, 0, 200, 255, 70, 71, 72],
    precision: 0,
    severity: 'MINOR',
    alarmStatus: 4,
  },
  'WAVE:NUM': { value: [1.5, 2.5, 3.5], precision: 0 },
};

/** What it holds after the first update. */
const SECOND: Record<string, MockChannel> = {
  'CHAR:TEXT': { charArray: true, value: [111, 107, 0, 33, 0, 0, 0, 0], precision: 0 },
  'CHAR:LONG': {
    charArray: true,
    value: bytes('ZYXWVUTSR'),
    precision: 0,
    severity: 'MAJOR',
    alarmStatus: 3,
  },
  'WAVE:NUM': { value: [4, 5, 6], precision: 0 },
};

/** The last update: one PV, "a". */
const THIRD: Record<string, MockChannel> = {
  'CHAR:TEXT': { charArray: true, value: [97, 0, 0, 0, 0, 0, 0, 0], precision: 0 },
};

const TS = [1700000000000000000, 1700000001500000000, 1700000002000000000];
const DIFF_TIMESTAMP = 1700000100.0;

function frames(req: Partial<HareFrameRequest> & Pick<HareFrameRequest, 'type'>) {
  return buildHareFrames({
    pvs: PVS,
    writableByDefault: true,
    maxArrayElements: VECTORS.maxArrayElements,
    timestamp: DIFF_TIMESTAMP,
    ...req,
  });
}

const numbers = () => true;
const text = () => false;

describe('buildHareFrames reproduces canopy recorded CHAR-array frames', () => {
  it('the default client: initial, diff, second diff (no numbers key)', () => {
    expect(frames({ type: 'initial', channels: FIRST, tsNs: TS[0] })).toStrictEqual(
      VECTORS.defaultClient.initial
    );
    expect(frames({ type: 'diff', channels: SECOND, tsNs: TS[1] })).toStrictEqual(
      VECTORS.defaultClient.diff
    );
    expect(
      frames({ type: 'diff', pvs: ['CHAR:TEXT'], channels: THIRD, tsNs: TS[2] })
    ).toStrictEqual(VECTORS.defaultClient.secondDiff);
  });

  it('the numbers client: numbers[pv] for the CHAR arrays only, cut at maxArrayElements', () => {
    expect(
      frames({ type: 'initial', channels: FIRST, tsNs: TS[0], numbersForm: numbers })
    ).toStrictEqual(VECTORS.numbersClient.initial);
    expect(
      frames({ type: 'diff', channels: SECOND, tsNs: TS[1], numbersForm: numbers })
    ).toStrictEqual(VECTORS.numbersClient.diff);
  });

  it('the numbers client subscribing again without the option: text form only', () => {
    expect(
      frames({ type: 'initial', channels: SECOND, tsNs: TS[1], numbersForm: text })
    ).toStrictEqual(VECTORS.numbersClient.downgradeInitial);
    expect(
      frames({
        type: 'diff',
        pvs: ['CHAR:TEXT'],
        channels: THIRD,
        tsNs: TS[2],
        numbersForm: text,
      })
    ).toStrictEqual(VECTORS.numbersClient.downgradeDiff);
  });

  it('a CHAR array that is not connected: null, no mark, no numbers form', () => {
    const lost = { 'CHAR:TEXT': { ...FIRST['CHAR:TEXT'], connected: false } };
    const frame = frames({
      type: 'diff',
      pvs: ['CHAR:TEXT'],
      channels: lost,
      numbersForm: numbers,
    }) as { data: Record<string, object> };
    expect(frame.data['CHAR:TEXT']).toMatchObject({ value: null, connected: false });
    expect(frame.data['CHAR:TEXT']).not.toHaveProperty('charArray');
    expect(frame).not.toHaveProperty('numbers');
  });
});
