// macrosFromSearch: query parameters become screen macros, except the
// viewer's reserved names (embedded, theme, mode, render, _canopy*), and only
// within the hub's macro rule (at most 16, values at most 64 printable ASCII
// characters without whitespace).

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { macrosFromSearch, refusalTitle } from './macros.js';

/** The macros of an accepted query; fails the test on a refusal. */
function accepted(query: string): Record<string, string> {
  const intake = macrosFromSearch(new URLSearchParams(query));
  if (!intake.ok) throw new Error(`refused: ${intake.refusal.detail}`);
  return intake.macros;
}

function refusal(query: string) {
  const intake = macrosFromSearch(new URLSearchParams(query));
  return intake.ok ? null : intake.refusal;
}

describe('macrosFromSearch', () => {
  it('turns every ordinary query parameter into a macro', () => {
    expect(accepted('P=IOC:1&M=motor')).toEqual({ P: 'IOC:1', M: 'motor' });
  });

  it('returns an empty object for an empty query', () => {
    expect(accepted('')).toEqual({});
  });

  it('drops the reserved embedded, theme and mode parameters', () => {
    expect(accepted('embedded=1&theme=dark&mode=edit&P=IOC:1')).toEqual({ P: 'IOC:1' });
  });

  it('drops every parameter whose name starts with _canopy', () => {
    expect(accepted('_canopy=1&_canopyRev=abc&_canopy_x=y&P=IOC:1')).toEqual({ P: 'IOC:1' });
  });

  it('matches reserved names exactly and case-sensitively', () => {
    expect(accepted('THEME=x&themes=y&Mode=z&x_canopy=w&_Canopy=v')).toEqual({
      THEME: 'x',
      themes: 'y',
      Mode: 'z',
      x_canopy: 'w',
      _Canopy: 'v',
    });
  });

  it('keeps the last value of a repeated parameter', () => {
    expect(accepted('P=a&P=b')).toEqual({ P: 'b' });
  });

  it('keeps empty values', () => {
    expect(accepted('P=')).toEqual({ P: '' });
  });

  it('drops the reserved render parameter (the render mode, not a macro)', () => {
    expect(accepted('render=carbon&P=IOC:1')).toEqual({ P: 'IOC:1' });
  });
});

describe('macrosFromSearch refuses what the hub refuses', () => {
  it('takes a value of 64 characters and refuses one of 65, naming the macro', () => {
    expect(accepted('P=' + 'a'.repeat(64))).toEqual({ P: 'a'.repeat(64) });
    expect(refusal('P=' + 'a'.repeat(65))).toEqual({
      name: 'P',
      detail: 'P: at most 64 printable characters, no spaces',
    });
  });

  it('refuses a value with a space, a control character or a character outside ASCII', () => {
    expect(refusal('P=a%20b')?.name).toBe('P');
    expect(refusal('P=a+b')?.name).toBe('P');
    expect(refusal('P=a%07')?.name).toBe('P');
    expect(refusal('P=%C3%A9')?.name).toBe('P');
  });

  it('takes 16 macros and refuses 17', () => {
    const names = (n: number) => Array.from({ length: n }, (_, i) => `M${i}=v`).join('&');
    expect(Object.keys(accepted(names(16)))).toHaveLength(16);
    expect(refusal(names(17))).toEqual({ name: null, detail: 'at most 16 macros' });
  });

  it('counts neither the reserved parameters nor a repeated name', () => {
    const query = Array.from({ length: 16 }, (_, i) => `M${i}=v`).join('&');
    expect(Object.keys(accepted(`${query}&theme=dark&render=carbon&M0=w`))).toHaveLength(16);
  });

  it('refuses an empty macro name', () => {
    expect(refusal('=1')).toEqual({ name: null, detail: 'a macro name must not be empty' });
  });

  it('refuses the whole query when one macro breaks the rule', () => {
    expect(refusal('A=ok&P=' + 'a'.repeat(65))?.name).toBe('P');
  });
});

// The hub's bounds, as the workspace fixture shared byte-for-byte with the
// CANOPY server states them: every macro-count, macro-length and
// macro-charset case accepted there is accepted here, every refused one is
// refused here.
describe('macrosFromSearch agrees with the hub on the shared macro cases', () => {
  const require = createRequire(import.meta.url);
  const path = require.resolve('../e2e/fixtures/workspace/refusals/invalid_command.json');
  interface Step {
    do?: string;
    commands?: { cmd: string; args?: { macros?: unknown } }[];
    expect?: { batch?: { status?: string } };
  }
  const fixture = JSON.parse(readFileSync(path, 'utf8')) as {
    cases: { name: string; bound?: string; steps: Step[] }[];
  };
  const cases = fixture.cases
    .filter((c) => /^macro-(count|length|charset)$/.test(c.bound ?? ''))
    .map((c) => {
      const step = c.steps.find((s) => s.do === 'set_workspace')!;
      const macros = step.commands![0]!.args!.macros as Record<string, string>;
      return { name: c.name, macros, refused: step.expect!.batch!.status === 'refused' };
    });

  it('has cases for every bound', () => {
    expect(cases.length).toBeGreaterThanOrEqual(6);
    expect(cases.some((c) => c.refused)).toBe(true);
    expect(cases.some((c) => !c.refused)).toBe(true);
  });

  it.each(cases)('$name', ({ macros, refused }) => {
    const intake = macrosFromSearch(new URLSearchParams(macros));
    expect(intake.ok).toBe(!refused);
  });
});

describe('refusalTitle', () => {
  it('names a refused value when one macro is at fault', () => {
    expect(refusalTitle({ name: 'NAME', detail: 'x' })).toBe('Macro value not accepted');
  });

  it('names the macros as a whole when no one macro is', () => {
    expect(refusalTitle({ name: null, detail: 'x' })).toBe('Macros not accepted');
  });
});
