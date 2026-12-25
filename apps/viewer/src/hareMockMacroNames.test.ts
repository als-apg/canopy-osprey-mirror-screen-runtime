// The e2e mock serves a channel whose name still holds an unexpanded macro
// (${X} or $(X)) as never connecting: caQtDM monitors such a literal name
// (caqtdm_lib.cpp:4667-4671) and no IOC answers it.
import { describe, expect, it } from 'vitest';
import { buildHareFrames, hasUnexpandedMacro } from '../e2e/hareFrames.js';

const data = (pvs: string[], channels = {}) =>
  buildHareFrames({ type: 'initial', pvs, channels, tsNs: 0 }).data as Record<
    string,
    { connected: boolean }
  >;

describe('mock: unexpanded macro names never connect', () => {
  it('recognises both macro forms and nothing else', () => {
    expect(hasUnexpandedMacro('${QUAD}:COM:2')).toBe(true);
    expect(hasUnexpandedMacro('$(QUAD):SOL:1')).toBe(true);
    expect(hasUnexpandedMacro('QUAD1:COM:2')).toBe(false);
    expect(hasUnexpandedMacro('A$B:C')).toBe(false);
  });
  it('serves a macro name not connected, a plain name connected', () => {
    const d = data(['${QUAD}:COM:2', '$(QUAD):SOL:1', 'QUAD1:COM:2']);
    expect(d['${QUAD}:COM:2'].connected).toBe(false);
    expect(d['$(QUAD):SOL:1'].connected).toBe(false);
    expect(d['QUAD1:COM:2'].connected).toBe(true);
  });
  it('keeps a stated channel option and still never connects unless the spec says so', () => {
    const d = data(['${A}:X', '${A}:Y'], { '${A}:X': { value: 3 }, '${A}:Y': { connected: true } });
    expect(d['${A}:X'].connected).toBe(false);
    expect(d['${A}:Y'].connected).toBe(true);
  });
});
