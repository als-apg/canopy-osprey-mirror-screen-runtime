// Query parameters -> screen macros. Every ?NAME=value becomes a macro except
// the viewer's own reserved parameters: `embedded`, `theme` and `mode` (read
// by the host pages, e.g. EmbedPage's ?theme=), `render` (the screen page's
// render mode, RENDER_QUERY_PARAM) and anything prefixed
// `_canopy` (reserved for future viewer use). Matching is exact and
// case-sensitive; a repeated name keeps its last value.
//
// This is the viewer's one intake for macros from a URL, and it holds them to
// the rule the CANOPY workspace hub enforces on tab keys and on the agent's
// opens (canopy_mcp/workspace.py, MAX_MACROS and MAX_MACRO_VALUE): at most 16
// macros, names not empty, each value at most 64 printable ASCII characters
// without whitespace. The workspace fixture both sides share
// (e2e/fixtures/workspace/refusals/invalid_command.json, the macro-count,
// macro-length and macro-charset cases) pins the two to the same numbers. A
// URL that breaks the rule is refused whole, naming the macro at fault.

/** The viewer-reserved query parameter selecting the render mode. */
export const RENDER_QUERY_PARAM = 'render';

/** At most this many macros in a URL. */
export const MAX_URL_MACROS = 16;
/** At most this many characters in a URL macro value. */
export const MAX_URL_MACRO_VALUE = 64;

const RESERVED = new Set(['embedded', 'theme', 'mode', RENDER_QUERY_PARAM]);
const RESERVED_PREFIX = '_canopy';
/** Printable ASCII without whitespace (0x21-0x7E). */
const MACRO_VALUE = /^[\x21-\x7e]*$/;

/** Why a URL's macros were refused; `name` is the macro at fault, null when no one macro is. */
export interface MacroRefusal {
  name: string | null;
  detail: string;
}

/** The headline a page shows for `refusal`: one macro at fault, or the query as a whole. */
export function refusalTitle(refusal: MacroRefusal): string {
  return refusal.name === null ? 'Macros not accepted' : 'Macro value not accepted';
}

export type MacroIntake =
  | { ok: true; macros: Record<string, string> }
  | { ok: false; refusal: MacroRefusal };

/**
 * True when `macros` (a workspace command's, of any shape) names one of the
 * viewer's `_canopy` parameters. A URL's are dropped, for the viewer reads
 * them itself; a command has no such parameter to set, so it is refused.
 */
export function hasReservedMacro(macros: unknown): boolean {
  return (
    typeof macros === 'object' &&
    macros !== null &&
    Object.keys(macros).some((name) => name.startsWith(RESERVED_PREFIX))
  );
}

/** True when the query parameter `name` is a macro, not one of the viewer's own. */
export function isMacroParam(name: string): boolean {
  return !RESERVED.has(name) && !name.startsWith(RESERVED_PREFIX);
}

function refused(name: string | null, detail: string): MacroIntake {
  return { ok: false, refusal: { name, detail } };
}

export function macrosFromSearch(search: URLSearchParams): MacroIntake {
  const macros: Record<string, string> = {};
  for (const [name, value] of search.entries()) {
    if (isMacroParam(name)) macros[name] = value;
  }
  const names = Object.keys(macros);
  if (names.length > MAX_URL_MACROS) return refused(null, `at most ${MAX_URL_MACROS} macros`);
  for (const name of names) {
    if (name === '') return refused(null, 'a macro name must not be empty');
    const value = macros[name]!;
    if (value.length > MAX_URL_MACRO_VALUE || !MACRO_VALUE.test(value)) {
      return refused(
        name,
        `${name}: at most ${MAX_URL_MACRO_VALUE} printable characters, no spaces`
      );
    }
  }
  return { ok: true, macros };
}
