// The words of the confirmation dialog: the built title and button word, and
// the texts of the rows.
import { describe, expect, it } from 'vitest';
import type { PVData } from '@slaclab/canopy-client';
import { summarize } from './gate.js';
import {
  ELEMENT_NOT_KNOWN,
  NOT_CONNECTED,
  NO_CHANGE,
  NO_VALUE,
  changeCount,
  dialogTitle,
  dialogVerb,
  differenceText,
  elementText,
  elementWords,
  enteredNote,
  planArgumentText,
  planTitle,
  planVerb,
  waitNote,
  isPulse,
  limitsText,
  nowText,
  writtenText,
} from './dialogWords.js';

const live = (data: Partial<PVData>): PVData => ({ connected: true, ...data }) as PVData;
const noUnit = () => '';

describe('dialogTitle and dialogVerb', () => {
  const one = [{ pv: 'DEV:PS1:Setpoint', value: 0.14 }];
  const two = [...one, { pv: 'DEV:PS1:RampRate', value: 0.5 }];
  const pulse = [
    { pv: 'DEV:CMD', value: 1 },
    { pv: 'DEV:CMD', value: 0, release: true },
  ];

  it("the screen's title and verb win over anything built", () => {
    const say = { title: 'Start the ramp?', verb: 'Start', label: 'Go', action: 'press' } as const;
    expect(dialogTitle(two, say, noUnit)).toBe('Start the ramp?');
    expect(dialogVerb(two, say)).toBe('Start');
  });

  it('a labelled press is its label as a question', () => {
    expect(dialogTitle(pulse, { label: 'Reset', action: 'press' }, noUnit)).toBe('Reset?');
    expect(dialogVerb(pulse, { label: 'Reset', action: 'press' })).toBe('Reset');
    // A label that already asks, or trails off, is not given a second mark.
    expect(dialogTitle(one, { label: 'Reset?' }, noUnit)).toBe('Reset?');
    expect(dialogTitle(one, { label: 'Reset…' }, noUnit)).toBe('Reset?');
    expect(dialogTitle(one, { label: 'Reset...' }, noUnit)).toBe('Reset?');
  });

  it('a set point names its label, else its channel, with the value and unit', () => {
    const unit = () => 'A';
    expect(dialogTitle(one, { label: 'PS1 current', action: 'set' }, unit)).toBe(
      'Set PS1 current to 0.14 A?'
    );
    expect(dialogTitle(one, { action: 'set' }, unit)).toBe('Set DEV:PS1:Setpoint to 0.14 A?');
    expect(dialogVerb(one, { label: 'PS1 current', action: 'set' })).toBe('Set');
  });

  it('an item chosen by its index is named by its text, without a unit', () => {
    const chosen = [{ pv: 'DEV:MODE', value: 3, chosen: 'On (3)' }];
    expect(dialogTitle(chosen, { action: 'set' }, () => 'A')).toBe('Set DEV:MODE to On (3)?');
  });

  it('several changes are counted; a pulse counts once', () => {
    expect(isPulse(pulse)).toBe(true);
    expect(isPulse(two)).toBe(false);
    expect(changeCount(pulse)).toBe(1);
    expect(dialogTitle(two, { label: 'Apply', action: 'apply' }, noUnit)).toBe('Apply 2 changes?');
    expect(dialogVerb(two, { label: 'Apply', action: 'apply' })).toBe('Apply 2');
    expect(dialogTitle(pulse, null, noUnit)).toBe('Write 1 to DEV:CMD?');
    expect(dialogVerb(pulse, null)).toBe('Write');
  });

  it('is never the bare question when a write is known', () => {
    for (const say of [null, {}, { action: 'press' } as const]) {
      expect(dialogTitle(one, say, noUnit)).toBe('Write 0.14 to DEV:PS1:Setpoint?');
      expect(dialogVerb(one, say)).toBe('Write');
    }
  });
});

describe('the rows', () => {
  it('"now" is the shown value, with the unit when the shown value lacks it', () => {
    expect(nowText(live({ value: 1.5, displayValue: '1.50 mm', units: 'mm' }))).toEqual({
      text: '1.50 mm',
      known: true,
    });
    expect(nowText(live({ value: 1.5, displayValue: '1.5', units: 'mm' })).text).toBe('1.5 mm');
    expect(nowText(live({ value: 'Off', displayValue: 'Off', units: 'mm' })).text).toBe('Off');
  });

  it('"now" says plainly when there is no value', () => {
    expect(nowText(undefined)).toEqual({ text: NOT_CONNECTED, known: false });
    expect(nowText(live({ connected: false, value: 0, displayValue: '0' }))).toEqual({
      text: NOT_CONNECTED,
      known: false,
    });
    expect(nowText(live({ value: '', displayValue: '' }))).toEqual({
      text: NO_VALUE,
      known: false,
    });
  });

  it('the written value carries the unit only for a number', () => {
    expect(writtenText({ pv: 'A', value: 2 }, 'mm')).toBe('2 mm');
    expect(writtenText({ pv: 'A', value: 2 }, '')).toBe('2');
    expect(writtenText({ pv: 'A', value: 'On' }, 'mm')).toBe('"On"');
    expect(writtenText({ pv: 'A', value: 3, chosen: 'On (3)' }, 'mm')).toBe('On (3)');
  });

  it('the typed text is noted only when it reads differently from the value', () => {
    expect(enteredNote({ pv: 'A', value: 1000, entered: '1e3' })).toBe('(entered "1e3")');
    expect(enteredNote({ pv: 'A', value: 2.5, entered: ' 2.5 ' })).toBeNull();
    expect(enteredNote({ pv: 'A', value: 2.5 })).toBeNull();
  });

  it('words a plan dialog from the plan unless the screen words it', () => {
    expect(planTitle('set_mode', null)).toBe('Queue the plan set_mode?');
    expect(planTitle('set_mode', { label: 'User mode' })).toBe('Queue the plan set_mode?');
    expect(planTitle('set_mode', { title: 'Load the user mode?' })).toBe('Load the user mode?');
    expect(planVerb(null)).toBe('Queue');
    expect(planVerb({ verb: 'Load' })).toBe('Load');
    expect(planArgumentText('user')).toBe('"user"');
    expect(planArgumentText(12)).toBe('12');
    expect(planArgumentText(['A', 2])).toBe('["A",2]');
    expect(planArgumentText(null)).toBe('null');
  });

  it('a write that waits says how long, a write that does not says nothing', () => {
    expect(waitNote({ pv: 'A', value: 1, waitBefore: 0.2 })).toBe('(after 0.2 s)');
    expect(waitNote({ pv: 'A', value: 1, waitBefore: 2 })).toBe('(after 2 s)');
    expect(waitNote({ pv: 'A', value: 1, waitBefore: 0 })).toBeNull();
    expect(waitNote({ pv: 'A', value: 1 })).toBeNull();
  });

  it('the difference is signed and free of floating-point noise', () => {
    const now = live({ value: 0.125, precision: 4 });
    expect(differenceText(now, { pv: 'A', value: 0.14 })).toBe('+0.0150');
    expect(differenceText(now, { pv: 'A', value: 0.1 })).toBe('-0.0250');
    expect(differenceText(live({ value: 0.125 }), { pv: 'A', value: 0.14 })).toBe('+0.015');
    expect(differenceText(live({ value: 3 }), { pv: 'A', value: 10 })).toBe('+7');
    expect(differenceText(live({ value: 2e-7 }), { pv: 'A', value: 1e-7 })).toBe('-0.0000001');
    expect(differenceText(now, { pv: 'A', value: 0.125 })).toBe(NO_CHANGE);
  });

  it('there is no difference where it is not a number minus a number', () => {
    expect(differenceText(undefined, { pv: 'A', value: 1 })).toBeNull();
    expect(differenceText(live({ connected: false, value: 0 }), { pv: 'A', value: 1 })).toBeNull();
    expect(differenceText(live({ value: 'Off' }), { pv: 'A', value: 1 })).toBeNull();
    expect(differenceText(live({ value: 1 }), { pv: 'A', value: 'On' })).toBeNull();
    expect(differenceText(live({ value: 1 }), { pv: 'A', value: 3, chosen: 'On' })).toBeNull();
    expect(
      differenceText(live({ value: 0, enumChoices: ['Off', 'On'] }), { pv: 'A', value: 1 })
    ).toBeNull();
  });

  it('the limits are the range and the unit', () => {
    expect(limitsText({ low: -10, high: 10 }, 'mrad')).toBe('-10 … 10 mrad');
    expect(limitsText({ low: 0, high: 5 }, '')).toBe('0 … 5');
  });
});

describe('a write on elements of an array', () => {
  const array = (n: number) => Array.from({ length: n }, (_, i) => i * 10);
  const elements = (...indices: number[]) => ({
    pv: 'DEV:WAVE',
    elements: indices.map((index) => ({ index, value: index * 10 + 1 })),
  });

  it('one changed element: "[index] current → new" and "of N elements"', () => {
    const w = { pv: 'DEV:WAVE', element: { index: 3, value: 2.5 } };
    const words = elementWords(w, live({ value: array(8) }));
    expect(words).toEqual({ changes: ['[3] 30 → 2.5'], more: 0, of: 'of 8 elements' });
    expect(elementText(words)).toBe('[3] 30 → 2.5 of 8 elements');
  });

  it('five changed elements are all listed', () => {
    const words = elementWords(elements(0, 1, 2, 3, 4), live({ value: array(10) }));
    expect(words.changes).toEqual([
      '[0] 0 → 1',
      '[1] 10 → 11',
      '[2] 20 → 21',
      '[3] 30 → 31',
      '[4] 40 → 41',
    ]);
    expect(words.more).toBe(0);
    expect(elementText(words)).toBe(
      '[0] 0 → 1, [1] 10 → 11, [2] 20 → 21, [3] 30 → 31, [4] 40 → 41 of 10 elements'
    );
  });

  it('seven changed elements: five, then "and 2 more"', () => {
    const words = elementWords(elements(6, 0, 1, 2, 3, 4, 5), live({ value: array(100) }));
    expect(words.changes).toEqual([
      '[0] 0 → 1',
      '[1] 10 → 11',
      '[2] 20 → 21',
      '[3] 30 → 31',
      '[4] 40 → 41',
    ]);
    expect(words.more).toBe(2);
    expect(elementText(words)).toBe(
      '[0] 0 → 1, [1] 10 → 11, [2] 20 → 21, [3] 30 → 31, [4] 40 → 41 and 2 more of 100 elements'
    );
  });

  it('an element set to what it holds is no change and is not listed', () => {
    const w = {
      pv: 'DEV:WAVE',
      elements: [
        { index: 1, value: 10 },
        { index: 2, value: 5 },
      ],
    };
    expect(elementText(elementWords(w, live({ value: array(3) })))).toBe(
      '[2] 20 → 5 of 3 elements'
    );
    const same = { pv: 'DEV:WAVE', element: { index: 1, value: 10 } };
    expect(elementText(elementWords(same, live({ value: array(3) })))).toBe(
      `${NO_CHANGE} of 3 elements`
    );
  });

  it('an index asked twice is listed once, with the value set last', () => {
    const w = {
      pv: 'DEV:WAVE',
      elements: [
        { index: 2, value: 7 },
        { index: 2, value: 8 },
      ],
    };
    expect(elementWords(w, live({ value: array(3) })).changes).toEqual(['[2] 20 → 8']);
  });

  it('an unknown current says so plainly: never "undefined", never the whole array', () => {
    const w = { pv: 'DEV:WAVE', element: { index: 3, value: 2 } };
    expect(elementText(elementWords(w, undefined))).toBe(`[3] ${NOT_CONNECTED} → 2`);
    expect(elementText(elementWords(w, live({ connected: false, value: [] })))).toBe(
      `[3] ${NOT_CONNECTED} → 2`
    );
    expect(elementText(elementWords(w, live({ value: '' })))).toBe(`[3] ${NO_VALUE} → 2`);
    // A text value, or an array too short for the index: the element is not known.
    expect(elementText(elementWords(w, live({ value: 'abc', displayValue: 'abc' })))).toBe(
      `[3] ${ELEMENT_NOT_KNOWN} → 2`
    );
    expect(elementText(elementWords(w, live({ value: [1, 2] })))).toBe(
      `[3] ${ELEMENT_NOT_KNOWN} → 2 of 2 elements`
    );
    for (const data of [undefined, live({ value: 'abc' }), live({ value: [1, 2] })]) {
      const text = elementText(elementWords(w, data));
      expect(text).not.toContain('undefined');
      expect(text).not.toContain('1,2');
    }
  });

  it('the written text (title and toast) names the elements, never "undefined"', () => {
    const one = { pv: 'DEV:WAVE', element: { index: 3, value: 2 } };
    expect(writtenText(one, 'mA')).toBe('[3] → 2');
    expect(writtenText(elements(0, 1, 2, 3, 4, 5, 6), '')).toBe(
      '[0] → 1, [1] → 11, [2] → 21, [3] → 31, [4] → 41 and 2 more'
    );
  });

  it('the title asks to set the elements; the button is unchanged', () => {
    const one = [{ pv: 'DEV:WAVE', element: { index: 3, value: 2 } }];
    expect(dialogTitle(one, null, noUnit)).toBe('Set [3] of DEV:WAVE to 2?');
    expect(dialogTitle(one, { label: 'Table', action: 'set' }, noUnit)).toBe(
      'Set [3] of Table to 2?'
    );
    expect(dialogTitle([elements(0, 1, 2, 3, 4, 5, 6)], null, noUnit)).toBe(
      'Set 7 elements of DEV:WAVE?'
    );
    expect(dialogVerb(one, null)).toBe('Write');
  });

  it('"now" of an array channel is its length, never the whole array', () => {
    expect(nowText(live({ value: array(4), displayValue: '0 10 20 30' }))).toEqual({
      text: '4 elements',
      known: true,
    });
  });
});

describe('the toast of a named run stopped at a write on elements', () => {
  const stopped = {
    outcome: 'refused' as const,
    row: 'connector-refused' as const,
    code: null,
    status: null,
    detail: 'refused',
    coalesced: false,
  };

  it('heads the detail with the channel and the same element words', () => {
    const w = { pv: 'DEV:WAVE', elements: [{ index: 4, value: 9 }] };
    expect(summarize([stopped], 1, [w])?.text).toBe('DEV:WAVE [4] → 9: not sent; refused');
  });

  it('a value write keeps its channel heading only', () => {
    expect(summarize([stopped], 1, [{ pv: 'DEV:A', value: 1 }])?.text).toBe(
      'DEV:A: not sent; refused'
    );
  });
});
