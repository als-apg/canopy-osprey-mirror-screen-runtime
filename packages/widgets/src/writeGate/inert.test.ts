// isDisabled: which `enabled` values disable a widget. Anything that is not a
// clear "enabled" disables it, so a value nobody can read never leaves a
// control live.

import { describe, expect, it } from 'vitest';
import { DISABLED_REASON, disabledReason, isDisabled } from './inert.js';

describe('isDisabled', () => {
  it('leaves a widget without `enabled` enabled', () => {
    expect(isDisabled({})).toBe(false);
    expect(isDisabled({ enabled: undefined })).toBe(false);
  });

  it.each([true, 'true', 'TRUE', ' yes ', 'Yes', '1'])('`enabled: %j` enables', (enabled) => {
    expect(isDisabled({ enabled })).toBe(false);
    expect(disabledReason({ enabled })).toBeNull();
  });

  it.each([false, 'false', ' False ', 'no', 'NO', '0'])('`enabled: %j` disables', (enabled) => {
    expect(isDisabled({ enabled })).toBe(true);
    expect(disabledReason({ enabled })).toBe(DISABLED_REASON);
  });

  it.each(['${EN}', '$(EN)', '', 'maybe', null, 1, 0, Number.NaN, {}, []])(
    'an `enabled` that is neither a boolean nor true, yes or 1 (%j) disables',
    (enabled) => {
      expect(isDisabled({ enabled })).toBe(true);
    }
  );
});
