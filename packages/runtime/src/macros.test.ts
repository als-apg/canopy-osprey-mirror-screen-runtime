// Macro semantics: substitution forms, deep prop substitution, screen
// defaults ⊕ caller values, and embedded-screen macro chaining.

import { describe, expect, it } from 'vitest';
import type { MacroDeclaration, ScreenJSON } from '@slaclab/canopy-screen-ir';
import {
  childMacros,
  deriveMacroValue,
  hasMacro,
  hostInfoOf,
  resolveScreenMacros,
  substituteDeep,
  substituteMacros,
  substituteOnce,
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

/** A screen declaring `macros`, its source file `sourceFile` when given. */
function screenDeclaring(macros: MacroDeclaration[], sourceFile?: string): ScreenJSON {
  const screen = screenWithMacros();
  return {
    ...screen,
    metadata: {
      ...screen.metadata,
      source: sourceFile === undefined ? { type: 'caqtdm' } : { type: 'caqtdm', sourceFile },
    },
    macros,
  };
}

const OPENED = new Date(2026, 0, 5, 9, 7, 3);

describe('hostValue macros', () => {
  const builtIns: MacroDeclaration[] = [
    { name: 'UIFILENAME', hostValue: 'file-name', default: '$(UIFILENAME)' },
    { name: 'UIPATH', hostValue: 'file-path', default: '$(UIPATH)' },
    { name: 'UIFULLFILE', hostValue: 'file', default: '$(UIFULLFILE)' },
    { name: 'STARTTIME', hostValue: 'start-time', default: '' },
    { name: 'STARTDATE', hostValue: 'start-date', default: '' },
  ];

  it("fills the file macros from sourceFile and the open time in caQtDM's formats", () => {
    const screen = screenDeclaring(builtIns, 'sub/dir/tests.ui');
    expect(resolveScreenMacros(screen, {}, hostInfoOf(screen, OPENED))).toEqual({
      UIFILENAME: 'tests.ui',
      UIPATH: 'sub/dir/',
      UIFULLFILE: 'sub/dir/tests.ui',
      STARTTIME: '09:07:03',
      STARTDATE: '05.01.2026',
    });
  });

  it('gives a file at the top of the tree an empty directory', () => {
    const screen = screenDeclaring(builtIns.slice(0, 3), 'tests.ui');
    expect(resolveScreenMacros(screen, {}, hostInfoOf(screen, OPENED))).toEqual({
      UIFILENAME: 'tests.ui',
      UIPATH: '',
      UIFULLFILE: 'tests.ui',
    });
  });

  it('uses the default for a file macro when sourceFile is absent', () => {
    const screen = screenDeclaring(builtIns, undefined);
    const out = resolveScreenMacros(screen, {}, hostInfoOf(screen, OPENED));
    expect(out.UIFILENAME).toBe('$(UIFILENAME)');
    expect(out.UIPATH).toBe('$(UIPATH)');
    expect(out.STARTTIME).toBe('09:07:03');
  });

  it('ignores a value passed for a hostValue macro', () => {
    const screen = screenDeclaring(builtIns, 'tests.ui');
    const out = resolveScreenMacros(
      screen,
      { UIFILENAME: 'evil.ui', STARTTIME: 'never', OTHER: 'kept' },
      hostInfoOf(screen, OPENED)
    );
    expect(out.UIFILENAME).toBe('tests.ui');
    expect(out.STARTTIME).toBe('09:07:03');
    expect(out.OTHER).toBe('kept');
  });

  it('ignores a passed value even with nothing to fill the macro from', () => {
    const screen = screenDeclaring([{ name: 'UIFILENAME', hostValue: 'file-name', default: 'd' }]);
    expect(resolveScreenMacros(screen, { UIFILENAME: 'evil.ui' }).UIFILENAME).toBe('d');
  });

  it("fills an embed's file macros and open time from the top screen's host info", () => {
    const top = screenDeclaring([], 'top/panel.ui');
    const host = hostInfoOf(top, OPENED);
    const embed = screenDeclaring(
      [
        { name: 'UIFILENAME', hostValue: 'file-name', default: '' },
        { name: 'STARTTIME', hostValue: 'start-time', default: '' },
      ],
      'parts/embed.ui'
    );
    const topMacros = topScreenMacros(top, {}, 'WD1', host);
    expect(topMacros.UIFILENAME).toBeUndefined();
    const out = resolveScreenMacros(embed, childMacros(topMacros, {}), host);
    expect(out.UIFILENAME).toBe('panel.ui');
    expect(out.STARTTIME).toBe('09:07:03');
  });

  it('takes this screen opened now when no host info is given', () => {
    const screen = screenDeclaring(builtIns.slice(0, 1), 'a/b.ui');
    expect(resolveScreenMacros(screen).UIFILENAME).toBe('b.ui');
  });

  it('lets a default name a filled macro', () => {
    const screen = screenDeclaring(
      [
        { name: 'UIFILENAME', hostValue: 'file-name', default: '' },
        { name: 'T', default: 'in $(UIFILENAME)' },
      ],
      'x/y.ui'
    );
    expect(resolveScreenMacros(screen, {}, hostInfoOf(screen, OPENED)).T).toBe('in y.ui');
  });

  it('topScreenMacros passes the host info on', () => {
    const screen = screenDeclaring(builtIns.slice(3, 4), 'x.ui');
    const later = new Date(2026, 0, 5, 23, 59, 58);
    expect(topScreenMacros(screen, {}, 'WD2', hostInfoOf(screen, later)).STARTTIME).toBe(
      '23:59:58'
    );
  });
});

describe('deriveMacroValue', () => {
  it('replaces every non-overlapping match', () => {
    expect(deriveMacroValue('a1b22c333', '\\d+', '#')).toBe('a#b#c#');
    expect(deriveMacroValue('aaaa', 'aa', 'b')).toBe('bb');
  });

  it('reads \\N as a back-reference and everything else literally', () => {
    expect(deriveMacroValue('X:12 Y:34', '(\\w):(\\d+)', '\\2=\\1')).toBe('12=X 34=Y');
    expect(deriveMacroValue('ab', '(a)', '$1$&$$\\0\\x')).toBe('$1$&$$\\0\\xb');
  });

  it('takes two digits only when they name a group', () => {
    expect(deriveMacroValue('ab', '(a)', '\\12')).toBe('a2b');
    const eleven = '(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)(k)';
    expect(deriveMacroValue('abcdefghijk', eleven, '\\11')).toBe('k');
  });

  it('gives an empty text for a group that did not take part', () => {
    expect(deriveMacroValue('b', '(a)?b', '[\\1]')).toBe('[]');
  });

  it('is undefined when the pattern does not compile', () => {
    expect(deriveMacroValue('abc', '(', 'x')).toBeUndefined();
  });
});

describe('derivedFrom macros', () => {
  const derived = (replacement: string, defaultText?: string): MacroDeclaration => ({
    name: 'TEST__RE1',
    derivedFrom: { macro: 'TEST', pattern: '(\\d)', replacement },
    ...(defaultText === undefined ? {} : { default: defaultText }),
  });

  it("rewrites every match of the caller's value", () => {
    const screen = screenDeclaring([derived('<\\1>', 'none')]);
    expect(resolveScreenMacros(screen, { TEST: '12345' }).TEST__RE1).toBe('<1><2><3><4><5>');
  });

  it('keeps a $1 arriving from a macro value literal', () => {
    const screen = screenDeclaring([derived('${R}\\1', 'none'), { name: 'R', default: 'x' }]);
    expect(resolveScreenMacros(screen, { TEST: '12', R: '$1' }).TEST__RE1).toBe('$11$12');
  });

  it('expands the replacement with the screen macros, defaults included', () => {
    const screen = screenDeclaring([derived('${SEP}', 'none'), { name: 'SEP', default: '-' }]);
    expect(resolveScreenMacros(screen, { TEST: 'a1b' }).TEST__RE1).toBe('a-b');
  });

  it('uses the expanded default when the source macro has no value', () => {
    const screen = screenDeclaring([derived('x', 'was $(P)'), { name: 'P', default: 'p' }]);
    expect(resolveScreenMacros(screen, {}).TEST__RE1).toBe('was p');
  });

  it('uses the default when the pattern does not compile', () => {
    const screen = screenDeclaring([
      {
        name: 'D',
        default: 'fallback',
        derivedFrom: { macro: 'TEST', pattern: '([', replacement: 'x' },
      },
    ]);
    expect(resolveScreenMacros(screen, { TEST: '1' }).D).toBe('fallback');
  });

  it('computes the value even when one is passed for its own name', () => {
    const screen = screenDeclaring([derived('#', 'none')]);
    expect(resolveScreenMacros(screen, { TEST: '1a', TEST__RE1: 'passed' }).TEST__RE1).toBe('#a');
  });

  it('is left unset with no source value and no default', () => {
    const screen = screenDeclaring([derived('#')]);
    expect(Object.hasOwn(resolveScreenMacros(screen, {}), 'TEST__RE1')).toBe(false);
  });

  it('is computed by an embed from the value handed to it', () => {
    const top = screenDeclaring([], 'top.ui');
    const embed = screenDeclaring([derived('[\\1]', 'none')]);
    const topMacros = topScreenMacros(top, { TEST: '7' }, 'WD1');
    expect(resolveScreenMacros(embed, childMacros(topMacros, { TEST: '89' })).TEST__RE1).toBe(
      '[8][9]'
    );
  });

  it('leaves the $(N)=default behaviour of a plain macro unchanged', () => {
    expect(substituteMacros('$(N=fallback)', {})).toBe('fallback');
    expect(substituteMacros('$(N=fallback)', { N: 'v' })).toBe('v');
  });
});

// caQtDM macro constants. caQtDM's treatMacro (caqtdm_lib.cpp:4107-4230)
// resolves a text in passes: `$(K)` and then `$(K=...)` take K's passed value
// (handle_Macro_Scan, 4071-4099), and every `$(K=c)` left takes its own
// constant `c`, innermost first, until nothing changes
// (handle_Macro_Constants, 4042-4068, looped at 4191-4202). So a constant
// nested in another resolves, and one macro written with a different
// constant at each place shows each constant. The converter keeps these
// forms in the IR (they read macros passed at open), and declares a macro it
// has no value for with its own reference as default, which shows it as
// written. That self-reference is no value: the constants still apply.
describe('caQtDM macro constants (macrotest.ui)', () => {
  // The declarations the converter writes for macrotest.ui's TEST5 lines.
  const macrotest: ScreenJSON = {
    ...screenWithMacros(),
    macros: [
      { name: 'TEST', default: '${TEST}' },
      { name: 'TEST1', default: '${TEST1}' },
      { name: 'TEST4', default: '${TEST4}' },
      { name: 'TEST5', default: '${TEST5}' },
      // A reference ending a constant: its passed value cut at the first `=`.
      {
        name: 'TEST1__RE1',
        default: '$(TEST1)',
        derivedFrom: { macro: 'TEST1', pattern: '=[\\s\\S]*', replacement: '' },
      },
      {
        name: 'TEST4__RE1',
        default: '$(TEST4)',
        derivedFrom: { macro: 'TEST4', pattern: '=[\\s\\S]*', replacement: '' },
      },
      {
        name: 'TEST5__RE1',
        default: '$(TEST)',
        derivedFrom: { macro: 'TEST5', pattern: '\\S+', replacement: '${TEST1}' },
      },
    ],
  };
  // The macros macrotest.ui is opened with: its expected labels show them.
  const opened = { TEST: '12345', TEST1: 'abcd', TESTLEER: '' };
  const shown = (text: string, provided: Record<string, string> = opened): string =>
    substituteMacros(text, resolveScreenMacros(macrotest, provided));

  it('shows each constant of a macro written with different constants', () => {
    const text = '${TEST5=This} ${TEST5=is} ${TEST5=a} ${TEST5=macro} ${TEST5=test}';
    expect(shown(text)).toBe('This is a macro test');
    expect(shown('${TEST2=1};${TEST2=2};${TEST2=3};${TEST2=4};${TEST2=5};${TEST2=6}')).toBe(
      '1;2;3;4;5;6'
    );
  });

  it('resolves constants nested in one another', () => {
    expect(shown('$(TEST5=$(TEST4=${TEST3=chain constant test}))')).toBe('chain constant test');
    expect(shown('$(TEST5=$(TEST4=$(TEST3=${TEST1__RE1})))')).toBe('abcd');
    expect(shown('$(TEST5=->$(TEST=$(TEST3=${TEST4__RE1}))<-)')).toBe('->12345<-');
  });

  it('gives a passed macro its value, whatever constant it is written with', () => {
    expect(shown('$(TESTLEER=1$(TEST=2$(TEST3=3$(TEST4)3)2)1)')).toBe('');
    expect(shown('->${TESTLEER=not OK}$(TEST=${TEST3=Boing})${TEST4=}<-')).toBe('->12345<-');
    expect(shown(' ${TEST=Error!!}')).toBe(' 12345');
    const text = '${TEST5=This} ${TEST5=is} ${TEST5=a}';
    expect(shown(text, { ...opened, TEST5: 'X' })).toBe('X X X');
  });

  it('cuts a passed value that ends a constant at its first =, as caQtDM does', () => {
    // treatMacro splices the value in, then handle_Macro_Constants ends the
    // constant at its next `=` (caqtdm_lib.cpp:4116-4117, 4053-4056, 4185-4202).
    const text = '$(TEST5=$(TEST4=$(TEST3=${TEST1__RE1})))';
    expect(shown(text, { ...opened, TEST1: 'x=y' })).toBe('x');
    expect(shown(text, { ...opened, TEST1: 'x=y=z' })).toBe('x');
    expect(shown(text, { ...opened, TEST1: '=x' })).toBe('');
    // Nothing passed: the reference as written, as caQtDM leaves it.
    expect(shown(text, { TEST: '12345' })).toBe('$(TEST1)');
    // A passed name of the constant itself wins.
    expect(shown(text, { ...opened, TEST1: 'x=y', TEST3: 'p' })).toBe('p');
  });

  it('takes a regex macro constant when its macro is not passed', () => {
    expect(shown('${TEST5__RE1}')).toBe('12345');
  });

  it('shows a macro with no value as written, and resolves the rest of the text', () => {
    expect(shown('${TEST5}')).toBe('${TEST5}');
    expect(shown('${TEST5}-${TEST}')).toBe('${TEST5}-12345');
    expect(shown('$(TEST5)-$(TEST)')).toBe('$(TEST5)-12345');
  });

  it('reads a self-reference as no value in the one-pass expansion too', () => {
    const macros = resolveScreenMacros(macrotest, opened);
    expect(substituteOnce('${TEST5=a}/${TEST}', macros)).toBe('a/12345');
    expect(substituteOnce('$(TEST5)', macros)).toBe('$(TEST5)');
  });
});
