// The replaced-macro store: what a top screen's macro choosers replaced, and
// which keys the screen "has" (caller-passed or replaced, never a default).
import { describe, expect, it } from 'vitest';
import { ReplacedMacroStore } from './replacedMacros.js';

describe('ReplacedMacroStore', () => {
  it('starts with nothing replaced', () => {
    const store = new ReplacedMacroStore({ NAME: 'hello' });
    expect(store.get()).toEqual({});
  });

  it('has a key the caller passed, an empty one included', () => {
    const store = new ReplacedMacroStore({ NAME: 'hello', EMPTY: '' });
    expect(store.has('NAME')).toBe(true);
    expect(store.has('EMPTY')).toBe(true);
    expect(store.valueOf('NAME')).toBe('hello');
    expect(store.valueOf('EMPTY')).toBe('');
  });

  it('does not have a key nobody passed or replaced', () => {
    const store = new ReplacedMacroStore({});
    expect(store.has('DEV')).toBe(false);
    expect(store.valueOf('DEV')).toBeUndefined();
    // Object prototype names are not keys.
    expect(store.has('toString')).toBe(false);
  });

  it('a replaced value is held, read before the passed one, and counts as had', () => {
    const store = new ReplacedMacroStore({ NAME: 'hello' });
    store.set('NAME', 'hello again');
    store.set('DEV', 'X');
    expect(store.get()).toEqual({ NAME: 'hello again', DEV: 'X' });
    expect(store.valueOf('NAME')).toBe('hello again');
    expect(store.has('DEV')).toBe(true);
  });

  it('get() returns a copy', () => {
    const store = new ReplacedMacroStore({});
    store.set('A', '1');
    const copy: Record<string, string> = store.get();
    copy.A = 'changed';
    expect(store.get()).toEqual({ A: '1' });
  });

  it('keeps its own copy of the passed macros', () => {
    const passed: Record<string, string> = { A: '1' };
    const store = new ReplacedMacroStore(passed);
    passed.B = '2';
    expect(store.has('B')).toBe(false);
  });
});
