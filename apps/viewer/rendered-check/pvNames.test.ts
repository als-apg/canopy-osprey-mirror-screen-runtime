// The check's mocks refuse a channel name as the deployed server does
// (pvNames.ts). The reasons below are the deployed validator's own answers
// (canopy epics/pv_protocol.py validate_pv_name at the deployed pin, run over
// these names): the server's test cases and the caQtDM plugins' channels.

import { describe, expect, it } from 'vitest';
import { DATA_CHANNELS, SCREEN_STATES } from './channels.js';
import {
  engineRefusal,
  hareRefusal,
  isLocal,
  isRefused,
  isServed,
  putRefusal,
  refusedReason,
} from './pvNames.js';

/** [name, the deployed server's reason, or null where it accepts the name]. */
const DEPLOYED: [string, string | null][] = [
  ['SOME:PV', null],
  ['ca://SOME:PV', null],
  ['pva://SOME:PV', null],
  ['PVA://SOME:PV', null],
  ['Ca://X:Y', null],
  ['MY-DEVICE:field_1.VAL', null],
  ['X'.repeat(255), null],
  ['X'.repeat(256), 'PV name exceeds 255 characters'],
  ['pva://', 'PV name is empty after its protocol prefix'],
  ['PVA://', 'PV name is empty after its protocol prefix'],
  ['ca://', 'PV name is empty after its protocol prefix'],
  ['   pva://   ', 'PV name contains whitespace'],
  ['', 'PV name must not be empty'],
  ['   ', 'PV name must not be empty'],
  ['\t', 'PV name must not be empty'],
  ['\n', 'PV name must not be empty'],
  ['EVIL\u0000PV', 'PV name contains control characters'],
  ['bad\u001fchar', 'PV name contains whitespace'],
  ['tail\u007f', 'PV name contains control characters'],
  ['  PV:NAME  ', 'PV name contains whitespace'],
  ['PV NAME', 'PV name contains whitespace'],
  ['ca://PV:NAME ', 'PV name contains whitespace'],
  ['pva://ca://X', 'PV name contains an unexpected protocol prefix'],
  ['bsread://CHANNEL-ARRAY_1', 'PV name contains an unexpected protocol prefix'],
  ['modbus://testchannel6', 'PV name contains an unexpected protocol prefix'],
  ['demo://BIDON1', 'PV name contains an unexpected protocol prefix'],
  ['opcua://ns=2;s=x', 'PV name contains an unexpected protocol prefix'],
  ['http://host/x', 'PV name contains an unexpected protocol prefix'],
  ['https://host/x', 'PV name contains an unexpected protocol prefix'],
  ['file://tmp/x', 'PV name contains an unexpected protocol prefix'],
  ['environment://HOME', 'PV name contains an unexpected protocol prefix'],
  ['epics4://ACM:TEST:AO', 'PV name contains an unexpected protocol prefix'],
  ['loc://x?type=float', 'PV name contains an unexpected protocol prefix'],
  ['BSREAD://X', 'PV name contains an unexpected protocol prefix'],
  ['a\u00a0b', 'PV name contains whitespace'],
  ['a\u0085b', 'PV name contains whitespace'],
  ['a\ufeffb', null],
  ['PV:\u00e9', null],
];

const UNEXPECTED = 'PV name contains an unexpected protocol prefix';

describe('refusedReason', () => {
  it.each(DEPLOYED)('%j: %s', (pv, reason) => {
    expect(refusedReason(pv)).toBe(reason);
  });
});

describe('which names reach Hare', () => {
  it('keeps loc://, formula:// and calc:// names local: neither served nor refused', () => {
    for (const pv of ['loc://x?type=float', 'formula://SUB1', 'calc://c']) {
      expect(isLocal(pv), pv).toBe(true);
      expect(isServed(pv), pv).toBe(false);
      expect(isRefused(pv), pv).toBe(false);
    }
  });

  it('serves EPICS names, with or without their protocol', () => {
    for (const pv of ['ACM:TEST:AO', 'ca://ACM:TEST:AO', 'pva://enum01'])
      expect([isServed(pv), isRefused(pv)], pv).toEqual([true, false]);
  });

  it('refuses the channels of caQtDM plugins (ND-73)', () => {
    for (const pv of ['bsread://CHANNEL-ARRAY_1', 'modbus://testchannel6', 'demo://BIDON2'])
      expect([isServed(pv), isRefused(pv)], pv).toEqual([false, true]);
  });
});

describe('the refusal frames', () => {
  it('Hare: one error frame naming the dropped names of a batch, none for a clean batch', () => {
    expect(hareRefusal(['ACM:A', 'bsread://X', 'pva://B', 'modbus://m'])).toEqual({
      type: 'error',
      code: 'invalid_pv_name',
      message: 'rejected 2 invalid PV name(s)',
      pvNames: ['bsread://X', 'modbus://m'],
    });
    expect(hareRefusal(['ACM:A', 'pva://B'])).toBeNull();
  });

  it('Hare REST put: 400 invalid_pv_name with the reason', () => {
    expect(putRefusal('demo://BIDON1')).toEqual({
      status: 400,
      json: { code: 'invalid_pv_name', detail: UNEXPECTED },
    });
    expect(putRefusal('ACM:TEST:AO')).toBeNull();
  });

  it('Formula Engine: an id-less, final error for a spec binding a refused name', () => {
    expect(engineRefusal({ '0': 'ACM:A', '1': 'bsread://CHANNEL-1' })).toEqual({
      type: 'error',
      code: 'invalid_pv_name',
      message: UNEXPECTED,
      retryable: false,
    });
    // The engine reads served channels only: a soft channel binding is refused too.
    expect(engineRefusal({ a: 'loc://x' })).toMatchObject({ code: 'invalid_pv_name' });
    expect(engineRefusal({ a: 'formula:x' })).toMatchObject({
      code: 'formula_circular_reference',
    });
    expect(engineRefusal({ a: 'ACM:A', b: 'pva://B' })).toBeNull();
  });
});

describe('the served data', () => {
  it('serves no value on a name the server refuses', () => {
    const named = [
      ...Object.keys(DATA_CHANNELS),
      ...Object.values(SCREEN_STATES).flatMap((states) =>
        states.flatMap((state) => Object.keys(state.channels))
      ),
    ];
    expect(named.filter(isRefused)).toEqual([]);
  });
});
