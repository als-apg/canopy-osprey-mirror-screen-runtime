// Macro semantics: substitution forms, deep prop substitution, screen
// defaults ⊕ caller values, and embedded-screen macro chaining.

import { describe, expect, it } from 'vitest';
import type { ScreenJSON } from '@slaclab/canopy-screen-ir';
import {
  childMacros,
  hasMacro,
  resolveScreenMacros,
  substituteDeep,
  substituteMacros,
  substituteProps,
  topScreenMacros,
} from './macros.js';

describe('substituteMacros', () => {
  it('substitutes the canonical ${NAME} form', () => {
    expect(substituteMacros('${P}:PRESSURE', { P: 'DEMO:VAC1' })).toBe('DEMO:VAC1:PRESSURE');
  });

  it('substitutes the legacy $(NAME) form', () => {
    expect(substituteMacros('$(P):PRESSURE', { P: 'DEMO:VAC1' })).toBe('DEMO:VAC1:PRESSURE');
  });

  it('substitutes multiple and repeated macros in one string', () => {
    expect(substituteMacros('${A}/${B}/${A}', { A: 'x', B: 'y' })).toBe('x/y/x');
  });

  it('leaves unresolved macros verbatim so they stay visible', () => {
    expect(substituteMacros('${MISSING}:VAL', {})).toBe('${MISSING}:VAL');
    expect(hasMacro('${MISSING}:VAL')).toBe(true);
    expect(hasMacro('LI21:VAL')).toBe(false);
  });

  it('re-scans from the start after each replacement (Phoebus MacroHandler)', () => {
    const macros = { A: 'a', B: '$(A)b', C: '${B}c', V: '$(W)', W: 'w' };
    expect(substituteMacros('$(C)', macros)).toBe('abc');
    expect(substituteMacros('$(B)-$(A)', macros)).toBe('ab-a');
    expect(substituteMacros('$(V)', macros)).toBe('w');
    expect(substituteMacros('${A}', { A: '${B}', B: 'now' })).toBe('now');
  });

  it('resolves a name built of references, with values that arrive at run time', () => {
    expect(substituteMacros('$(P$(I))', { I: '1', P1: 'one' })).toBe('one');
    expect(substituteMacros('${P${I}}', { I: '2', P2: 'two' })).toBe('two');
    expect(substituteMacros('X:$(P$(I)):Y', { I: '1', P1: 'one' })).toBe('X:one:Y');
    // A part that has no value yet stays, the rest resolved.
    expect(substituteMacros('$(P$(I))', { I: '3' })).toBe('$(P3)');
    expect(substituteMacros('$(P$(I))', {})).toBe('$(P$(I))');
    // A value that is a piece of a reference completes it, as in Phoebus.
    expect(substituteMacros('${A}B)', { A: '$(', B: 'b' })).toBe('b');
  });

  it('keeps an escape in a value as text after the re-scan', () => {
    expect(substituteMacros('$(A)', { A: '\\$(B)', B: 'b' })).toBe('$(B)');
  });

  it('gives a reference that never resolves back as written, after 100 replacements', () => {
    expect(substituteMacros('$(A)', { A: '$(A)x' })).toBe('$(A)');
    expect(substituteMacros('<$(A)> $(B)', { A: '$(B)', B: '$(A)' })).toBe('<$(A)> $(B)');
    // 100 replacements resolve; the 101st gives the text back.
    const chain = (n: number) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`M${i}`, `$(M${i + 1})`]));
    expect(substituteMacros('$(M0)', { ...chain(99), M99: 'end' })).toBe('end');
    expect(substituteMacros('$(M0)', { ...chain(100), M100: 'end' })).toBe('$(M0)');
  });

  it('un-escapes a text that never resolves when it gives it back', () => {
    expect(substituteMacros('\\$(M) $(A)', { A: '$(A)x', M: 'm' })).toBe('$(M) $(A)');
    expect(substituteMacros('cost \\$5 $(A)', { A: '$(A)x' })).toBe('cost $5 $(A)');
  });

  it('gives a text back as written when a replacement grows it by more than 4096 characters', () => {
    // The growth is counted against the template: 4096 more characters resolve, 4097 do not.
    expect(substituteMacros('$(A)', { A: 'a'.repeat(4100) })).toBe('a'.repeat(4100));
    expect(substituteMacros('$(A)', { A: 'a'.repeat(4101) })).toBe('$(A)');
    expect(substituteMacros('\\$x $(A)', { A: 'a'.repeat(4101) })).toBe('$x $(A)');
    // A text that grows step by step stops at the step that crosses the bound.
    expect(substituteMacros('$(A)$(A)$(A)', { A: 'a'.repeat(2000) })).toBe('$(A)$(A)$(A)');
  });

  it('takes the default of ${NAME=text} / $(NAME=text) only when NAME has no value', () => {
    expect(substituteMacros('${P=DEV:1}:X', {})).toBe('DEV:1:X');
    expect(substituteMacros('$(P=DEV:1):X', {})).toBe('DEV:1:X');
    expect(substituteMacros('$(P=DEV:1):X', { P: 'DEV:2' })).toBe('DEV:2:X');
    expect(substituteMacros('$(P=DEV:1):X', { P: '' })).toBe(':X');
    expect(substituteMacros('$(VIS=)', {})).toBe('');
  });

  it('substitutes macros in a default, nested in either brace', () => {
    expect(substituteMacros('$(A=$(B):x)', { B: 'b' })).toBe('b:x');
    expect(substituteMacros('${A=$(B)}', {})).toBe('$(B)');
  });

  it('keeps a reference with an invalid name, substituting inside it', () => {
    expect(substituteMacros('$(echo ${X})', { X: '1' })).toBe('$(echo 1)');
    expect(substituteMacros('$(P', { P: '1' })).toBe('$(P');
  });

  it('keeps an escaped reference as text, without its backslash (Phoebus MacroHandler)', () => {
    expect(substituteMacros('\\$(M)', { M: 'm' })).toBe('$(M)');
    expect(substituteMacros('\\${M}', { M: 'm' })).toBe('${M}');
    expect(substituteMacros('$(M) \\$(M)', { M: 'm' })).toBe('m $(M)');
    expect(substituteMacros('pv:\\$(M)', { M: 'm' })).toBe('pv:$(M)');
    expect(substituteMacros('cost \\$5', {})).toBe('cost $5');
    // One backslash escapes; the escape removes one.
    expect(substituteMacros('\\\\$(M)', { M: 'm' })).toBe('\\$(M)');
    // In a default too.
    expect(substituteMacros('$(X=\\$(M))', { M: 'm' })).toBe('$(M)');
  });

  it('un-escapes a macro list value, which a use then expands (Phoebus Macros.expandValues)', () => {
    const handed = childMacros({ M: 'm' }, { A: '\\$(M)', B: 'x\\${M}' });
    expect(substituteMacros('${A}|${B}', handed)).toBe('m|xm');
  });

  it('reads only own macro names', () => {
    expect(substituteMacros('${constructor}', {})).toBe('${constructor}');
  });

  it('counts a reference with a default as a macro', () => {
    expect(hasMacro('${P=1}')).toBe(true);
    expect(hasMacro('$ (P)')).toBe(false);
  });
});

describe('substituteDeep / substituteProps', () => {
  it('substitutes strings nested in arrays and objects', () => {
    expect(
      substituteDeep(
        { file: '${P}.json', list: ['${P}:A', 42, null], nested: { pv: '$(P):B' } },
        { P: 'DEV' }
      )
    ).toEqual({ file: 'DEV.json', list: ['DEV:A', 42, null], nested: { pv: 'DEV:B' } });
  });

  it('leaves the values of a macro list for childMacros', () => {
    const props = {
      file: '${F}.json',
      macros: { A: '${S}:X', S: 'AB01' },
      actions: [
        { type: 'open_display', file: '${F}.json', macros: { A: '${S}:X' } },
        { type: 'write_pv', pvName: '${S}:Y', value: 1 },
      ],
    };
    expect(substituteProps(props, { F: 'f', S: '' })).toEqual({
      file: 'f.json',
      macros: { A: '${S}:X', S: 'AB01' },
      actions: [
        { type: 'open_display', file: 'f.json', macros: { A: '${S}:X' } },
        { type: 'write_pv', pvName: ':Y', value: 1 },
      ],
    });
  });

  it('substitutes across ALL string props, not just pv channels', () => {
    expect(
      substituteProps(
        { pv: '${P}:RB', label: 'Device ${P}', precision: 3, alarmBorder: true },
        { P: 'DEV' }
      )
    ).toEqual({ pv: 'DEV:RB', label: 'Device DEV', precision: 3, alarmBorder: true });
  });
});

/** `M0` is `x`, each later name two uses of the one before it: `M<k>` doubles to 2^k characters. */
function doublingList(n: number): [string, string][] {
  return Array.from({ length: n }, (_, k) => [`M${k}`, k === 0 ? 'x' : `$(M${k - 1})$(M${k - 1})`]);
}

function screenWithMacros(): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: { title: 't', source: { type: 'hand-authored' }, size: { width: 10, height: 10 } },
    macros: [
      { name: 'P', default: 'DEV:1' },
      { name: 'LABEL', default: 'Pump' },
    ],
    root: {
      id: 'w',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 10, height: 10 },
    },
  };
}

describe('resolveScreenMacros', () => {
  it('uses screen-declared defaults', () => {
    expect(resolveScreenMacros(screenWithMacros())).toEqual({ P: 'DEV:1', LABEL: 'Pump' });
  });

  it('lets caller-provided values override defaults and adds undeclared ones', () => {
    expect(resolveScreenMacros(screenWithMacros(), { P: 'DEV:9', EXTRA: 'x' })).toEqual({
      P: 'DEV:9',
      LABEL: 'Pump',
      EXTRA: 'x',
    });
  });

  function screenDeclaring(macros: ScreenJSON['macros']): ScreenJSON {
    return { ...screenWithMacros(), macros };
  }

  it('resolves a default that references a caller-provided macro', () => {
    const screen = screenDeclaring([{ name: 'P', default: '${HOST}' }]);
    expect(resolveScreenMacros(screen, { HOST: 'LFB' })).toEqual({ P: 'LFB', HOST: 'LFB' });
  });

  it('resolves a default that references a later-declared default', () => {
    const screen = screenDeclaring([
      { name: 'A', default: '${B}' },
      { name: 'B', default: '1' },
    ]);
    expect(resolveScreenMacros(screen)).toEqual({ A: '1', B: '1' });
  });

  it('resolves chains of defaults regardless of declaration order', () => {
    const screen = screenDeclaring([
      { name: 'A', default: '${B}:A' },
      { name: 'B', default: '$(C):B' },
      { name: 'C', default: '${HOST}' },
    ]);
    expect(resolveScreenMacros(screen, { HOST: 'H' })).toEqual({
      A: 'H:B:A',
      B: 'H:B',
      C: 'H',
      HOST: 'H',
    });
  });

  it('un-escapes a declared default, which a use then expands, as a list value', () => {
    const screen = screenDeclaring([{ name: 'S', default: '\\$(M)' }]);
    const macros = resolveScreenMacros(screen, { M: 'm' });
    expect(substituteMacros('${S}', macros)).toBe('m');
    // With no M, the use keeps the reference the escape left.
    expect(substituteMacros('${S}', resolveScreenMacros(screen))).toBe('$(M)');
  });

  it('stops a chain of doubling defaults at the one that grows past the bound', () => {
    const screen = screenDeclaring(
      doublingList(20).map(([name, value]) => ({ name, default: value }))
    );
    const out = resolveScreenMacros(screen);
    expect(out.M12).toBe('x'.repeat(4096));
    expect(out.M13).toBe('$(M12)$(M12)');
    expect(out.M19).toBe('$(M18)$(M18)');
  });

  it('terminates on a self-reference, leaving it verbatim', () => {
    const screen = screenDeclaring([{ name: 'A', default: '${A}' }]);
    expect(resolveScreenMacros(screen)).toEqual({ A: '${A}' });
  });

  it('terminates on a mutual cycle', () => {
    const screen = screenDeclaring([
      { name: 'A', default: '${B}x' },
      { name: 'B', default: '${A}y' },
    ]);
    const out = resolveScreenMacros(screen);
    expect(Object.keys(out).sort()).toEqual(['A', 'B']);
    expect(hasMacro(out.A ?? '')).toBe(true);
    expect(hasMacro(out.B ?? '')).toBe(true);
  });

  it('leaves unresolved references in defaults verbatim', () => {
    const screen = screenDeclaring([{ name: 'P', default: '${MISSING}:X' }]);
    expect(resolveScreenMacros(screen)).toEqual({ P: '${MISSING}:X' });
  });

  it('does not substitute inside caller-provided values', () => {
    const screen = screenDeclaring([{ name: 'B', default: 'b' }]);
    expect(resolveScreenMacros(screen, { A: '${B}' })).toEqual({ A: '${B}', B: 'b' });
  });

  it('a hardIOCs-shaped parent embedding _host with HOST=LFB yields P=LFB', () => {
    // Parent screen (hardIOCs-shaped) embeds the `_host` sub-screen with
    // macros { HOST: "LFB" }; `_host` declares P defaulting to ${HOST}.
    const parent = screenDeclaring([]);
    const host = screenDeclaring([
      { name: 'P', default: '${HOST}' },
      { name: 'HOST', default: 'UNSET' },
    ]);
    const parentMacros = resolveScreenMacros(parent);
    const hostMacros = resolveScreenMacros(host, childMacros(parentMacros, { HOST: 'LFB' }));
    expect(hostMacros.P).toBe('LFB');
    expect(hostMacros.HOST).toBe('LFB');
  });
});

describe('childMacros', () => {
  it('resolves the node macro values against the parent, then overrides', () => {
    const parent = { PREFIX: 'DEMO:VAC1', COMMON: 'c' };
    expect(childMacros(parent, { MOTOR: '${PREFIX}:M1', COMMON: 'child' })).toEqual({
      PREFIX: 'DEMO:VAC1',
      COMMON: 'child',
      MOTOR: 'DEMO:VAC1:M1',
    });
  });

  it('passes parent macros through when the node adds none', () => {
    expect(childMacros({ A: '1' }, undefined)).toEqual({ A: '1' });
  });

  it('resolves a value that names a later macro of the list before the parent', () => {
    const parent = { SECTOR: '', RACK: 'R9' };
    const list = { GC: '${SECTOR}:GC1', PC: '$(SECTOR)S:PC1', SPARE: '${RACK}:X', SECTOR: 'AB01' };
    expect(childMacros(parent, list)).toEqual({
      SECTOR: 'AB01',
      RACK: 'R9',
      GC: 'AB01:GC1',
      PC: 'AB01S:PC1',
      SPARE: 'R9:X',
    });
  });

  it('resolves chains in the list in any order', () => {
    expect(childMacros({}, { A: '${B}a', B: '${C}b', C: 'c' })).toEqual({
      A: 'cba',
      B: 'cb',
      C: 'c',
    });
  });

  it('reads the parent for the name being defined', () => {
    expect(childMacros({ P: 'DEV' }, { P: '${P}:SUB' })).toEqual({ P: 'DEV:SUB' });
    expect(childMacros({}, { VIS: '$(VIS=false)' })).toEqual({ VIS: 'false' });
    expect(childMacros({ VIS: 'true' }, { VIS: '$(VIS=false)' })).toEqual({ VIS: 'true' });
  });

  it('stops a doubling list at the name that grows past the bound', () => {
    const out = childMacros({}, Object.fromEntries(doublingList(20)));
    expect(out.M12).toBe('x'.repeat(4096));
    expect(out.M13).toBe('$(M12)$(M12)');
    expect(out.M19).toBe('$(M18)$(M18)');
    // What a use of a stopped name gives is bounded the same way.
    expect(substituteMacros('$(M13)', out)).toBe('$(M13)');
  });

  it('ends on a cycle in the list', () => {
    const out = childMacros({}, { A: '${B}x', B: '${A}y' });
    expect(hasMacro(out.A ?? '')).toBe(true);
    expect(hasMacro(out.B ?? '')).toBe(true);
  });
});

describe('topScreenMacros', () => {
  it('adds DID and DNAME over the declared and given macros', () => {
    const screen = {
      ...screenWithMacros(),
      macros: [
        { name: 'P', default: 'DEV:1' },
        { name: 'DID', default: '' },
      ],
    };
    expect(topScreenMacros(screen, { DNAME: 'x' }, 'WD7')).toEqual({
      P: 'DEV:1',
      DID: 'WD7',
      DNAME: 't',
    });
  });
});
