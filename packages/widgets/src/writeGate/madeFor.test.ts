import { describe, expect, it } from 'vitest';
import { KIND_CHANGED, STATE_CHANGED, writeOutdated } from './madeFor.js';

const states = (...names: string[]) => ({ kind: 'enum', states: names });
const kind = (name: string) => ({ kind: name });

describe('writeOutdated', () => {
  it.each([
    ['a number, still a number', 5, kind('scalar'), kind('scalar'), null],
    ['a number, now an array', 5, kind('scalar'), kind('waveform'), KIND_CHANGED],
    ['a number, now named states', 1, kind('scalar'), states('A', 'B'), KIND_CHANGED],
    ['a text, now named states', 'A', kind('string'), states('A', 'B'), KIND_CHANGED],
    ['an array, now a number', [1, 2], kind('waveform'), kind('scalar'), KIND_CHANGED],
    ['a channel that states no kind now', 5, kind('scalar'), undefined, KIND_CHANGED],
    ['a state, still there', 'B', states('A', 'B'), states('B', 'A'), null],
    ['a state, gone', 'B', states('A', 'B'), states('A'), STATE_CHANGED],
    ['a state padded with blanks', ' B ', states('A', ' B'), states('A', ' B'), null],
    ['an index, the same name', 1, states('A', 'B'), states('A', 'B', 'C'), null],
    ['an index past the states now', 2, states('A', 'B', 'C'), states('A', 'B'), STATE_CHANGED],
    ['an index with another name', 1, states('A', 'B'), states('B', 'A'), STATE_CHANGED],
    ['an index as text', '1', states('A', 'B'), states('B', 'A'), STATE_CHANGED],
    ['a value that named no state', 'X', states('A', 'B'), states('A'), null],
  ] as const)('%s', (_what, value, then, now, reason) => {
    expect(writeOutdated(value, then, now)).toBe(reason);
  });

  it('lets a release go to a state of another name, not to none', () => {
    expect(writeOutdated(0, states('A', 'B'), states('X', 'B'), true)).toBeNull();
    expect(writeOutdated(1, states('A', 'B'), states('A'), true)).toBe(STATE_CHANGED);
  });
});
