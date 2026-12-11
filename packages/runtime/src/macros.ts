// Macro resolution for the Canopy screen runtime.
//
// The IR stores macro *templates* (`${NAME}`); the runtime resolves them to
// values at render/subscribe time (see @slaclab/canopy-screen-ir macros.ts:
// "NEVER stored in the IR — the IR holds templates, runtime resolves to
// values"). The canonical spelling in IR documents is `${NAME}`; the legacy
// EPICS/EDM spelling `$(NAME)` is accepted too so converter output and
// hand-authored screens agree.

import type { MacroValues, ScreenJSON } from '@slaclab/canopy-screen-ir';
import type { PropertyValue, Props } from '@slaclab/canopy-screen-ir';

// A reference is `${NAME}` (canonical) or `$(NAME)` (legacy), optionally with
// a default: `${NAME=text}` / `$(NAME=text)` stands for `text` when NAME has
// no value (Phoebus MacroHandler). Macro names are MACRO_NAME_PATTERN
// (^[A-Z][A-Z0-9_]*$); the scan is deliberately broader (\w+) so near-miss
// names still round-trip visibly instead of vanishing (`referenceAt`).
const CLOSER: Readonly<Record<string, string>> = { '(': ')', '{': '}' };

/**
 * A finder for `text`: the index of the brace that closes the one opened at
 * `open` (`(` or `{`), nested braces of either kind skipped and a backslash
 * skipping the character after it, as Phoebus `findClosingBrace` does; -1
 * when it does not close. Each opener's answer is kept, and a nested opener
 * is entered once with an explicit stack, so the finder reads `text` a
 * bounded number of times however many openers it is asked about, and
 * deep nesting takes no call stack.
 */
export function braceFinder(text: string): (open: number) => number {
  const known = new Map<number, number>();
  return (open) => {
    const answer = known.get(open);
    if (answer !== undefined) return answer;
    if (CLOSER[text[open] ?? ''] === undefined) return -1;
    // The openers being read, innermost last, and where the innermost reads on.
    const frames = [open];
    let i = open + 1;
    for (;;) {
      const frame = frames[frames.length - 1]!;
      const closer = CLOSER[text[frame]!];
      let found = -1;
      let entered = false;
      for (; i < text.length; i++) {
        const c = text[i];
        if (c === '\\') i++;
        else if (c === closer) {
          found = i;
          break;
        } else if (c === '(' || c === '{') {
          const inner = known.get(i);
          if (inner === undefined) {
            frames.push(i);
            i += 1;
            entered = true;
            break;
          }
          if (inner < 0) break;
          i = inner;
        }
      }
      if (entered) continue;
      frames.pop();
      known.set(frame, found);
      if (found < 0) {
        // An opener that does not close leaves every one around it open too.
        for (const outer of frames) known.set(outer, -1);
        return -1;
      }
      if (frames.length === 0) return found;
      i = found + 1;
    }
  };
}

/** A macro's value by name, `undefined` when it has none. */
type Lookup = (name: string) => string | undefined;

function lookupIn(macros: MacroValues): Lookup {
  return (name) => (Object.hasOwn(macros, name) ? macros[name] : undefined);
}

/** A reference's name and where its default starts (-1: it has none). */
interface Reference {
  name: string;
  fallback: number;
}

// A name's characters, read where a reference's body starts: `\w` (ASCII,
// one or more), and in a marked pass the value marks too.
const NAME_RUN = /\w*/y;
const MARKED_NAME_RUN = /[\w\uE000\uE001]*/y;

/**
 * The reference whose body runs from `start` to the closing brace at `end`:
 * the whole body when it is a name, else a name and `=` and the default; else
 * `undefined`. Only the name is read, so a body holding the rest of the text
 * costs no more than its name. With `markedNames`, the name is read without
 * the value marks in it.
 */
function referenceAt(
  text: string,
  start: number,
  end: number,
  markedNames: boolean
): Reference | undefined {
  const run = markedNames ? MARKED_NAME_RUN : NAME_RUN;
  run.lastIndex = start;
  const written = run.exec(text)?.[0] ?? '';
  const name = markedNames ? written.replace(VALUE_MARKS, '') : written;
  if (name === '') return undefined;
  const after = start + written.length;
  if (after === end) return { name, fallback: -1 };
  return text[after] === '=' ? { name, fallback: after + 1 } : undefined;
}

/**
 * `text.indexOf('$', from)` for `from` that do not go back: a search that a
 * later one starts inside is not done again.
 */
function dollarSearch(text: string): (from: number) => number {
  let searched = -1;
  let found = -1;
  return (from) => {
    if (searched < 0 || from < searched || (found >= 0 && from > found)) {
      searched = from;
      found = text.indexOf('$', from);
    }
    return found;
  };
}

/**
 * `template` with each reference replaced by its value, else by its default
 * (itself substituted), else left verbatim, in one pass with no escapes: the
 * expansion of an embedded screen's file (`substituteOnce`) and of the
 * helpers that check it. Values are not re-scanned. A default is the
 * template's own text and is substituted where it stands, so nested defaults
 * take no call stack. With `markedNames`, a name is read without the value
 * marks in it (`substituteMarked`), so a name built of a value (`$(P$(I))`,
 * second pass) is the one `substituteOnce` reads.
 */
function substituteWith(template: string, lookup: Lookup, markedNames = false): string {
  if (!template.includes('$')) return template;
  const closingBrace = braceFinder(template);
  const nextDollar = dollarSearch(template);
  let out = '';
  let from = 0;
  // The closing braces of the defaults being substituted, innermost last.
  const defaults: number[] = [];
  let limit = template.length;
  let i = nextDollar(0);
  for (;;) {
    if (i < 0 || i + 1 >= limit) {
      if (defaults.length === 0) break;
      // The default ends: its text so far, then on past its closing brace.
      out += template.slice(from, limit);
      from = limit + 1;
      i = nextDollar(limit + 1);
      defaults.pop();
      limit = defaults[defaults.length - 1] ?? template.length;
      continue;
    }
    const end = closingBrace(i + 1);
    if (end < 0) {
      i = nextDollar(i + 1);
      continue;
    }
    const reference = referenceAt(template, i + 2, end, markedNames);
    if (reference === undefined) {
      // Not a reference; one may still sit inside it (Phoebus scans on).
      i = nextDollar(i + 2);
      continue;
    }
    const value = lookup(reference.name);
    if (value !== undefined) {
      out += template.slice(from, i) + value;
      from = end + 1;
    } else if (reference.fallback >= 0) {
      out += template.slice(from, i);
      from = reference.fallback;
      defaults.push(end);
      limit = end;
      i = nextDollar(reference.fallback);
      continue;
    }
    i = nextDollar(end + 1);
  }
  return from === 0 ? template : out + template.slice(from);
}

/** Whether the `$` at `i` is escaped: a backslash right before it (Phoebus `\$`). */
function isEscaped(text: string, i: number): boolean {
  return i > 0 && text[i - 1] === '\\';
}

/** Phoebus `MacroHandler.MAX_RECURSION`: replacements before a text counts as never resolving. */
const MAX_REPLACEMENTS = 100;

/**
 * How many characters longer than its template one expansion may make a
 * text. A macro list or declared defaults resolve name by name, each value
 * reading the ones before it, so values that each name the previous one
 * twice double at every step; past this bound a text counts as never
 * resolving, as a cycle does.
 */
const MAX_EXPANSION_GROWTH = 4096;

/**
 * `template` expanded as Phoebus `MacroHandler.replace` does: each reference
 * replaced by its value, else by its default, else left verbatim, and the
 * scan started again from the beginning after each replacement, so a value
 * that holds a reference (`B=$(A)b`) and a name built of references
 * (`$(P$(I))`) resolve too. A `$` with a backslash right before it starts no
 * reference, and every `\$` becomes `$` at the end, so `\$(M)` is the text
 * `$(M)`. A text that needs more than `MAX_REPLACEMENTS` replacements (a
 * cycle, `A=$(A)x`), or a replacement that makes it more than
 * `MAX_EXPANSION_GROWTH` characters longer than the template, gives the
 * template back as written, each `\$` made `$` as on any other exit. Unlike
 * Phoebus, only replacements count (a reference left unresolved does not),
 * and a `$` that opens no reference does not end the scan.
 */
function expandWith(template: string, lookup: Lookup): string {
  if (!template.includes('$')) return template;
  let text = template;
  // The text changes with each replacement; its closers are found anew.
  let closingBrace = braceFinder(text);
  let replaced = 0;
  let i = text.indexOf('$');
  while (i >= 0 && i + 1 < text.length) {
    if (isEscaped(text, i)) {
      i = text.indexOf('$', i + 1);
      continue;
    }
    const end = closingBrace(i + 1);
    if (end < 0) {
      i = text.indexOf('$', i + 1);
      continue;
    }
    const reference = referenceAt(text, i + 2, end, false);
    const value = reference && lookup(reference.name);
    if (reference === undefined || (value === undefined && reference.fallback < 0)) {
      // Not a reference, or one with no value: scan on inside it.
      i = text.indexOf('$', i + 2);
      continue;
    }
    replaced += 1;
    if (replaced > MAX_REPLACEMENTS) return template.replaceAll('\\$', '$');
    text = text.slice(0, i) + (value ?? text.slice(reference.fallback, end)) + text.slice(end + 1);
    if (text.length - template.length > MAX_EXPANSION_GROWTH) {
      return template.replaceAll('\\$', '$');
    }
    closingBrace = braceFinder(text);
    i = text.indexOf('$');
  }
  return text.replaceAll('\\$', '$');
}

/** Where a macro value starts and ends in `substituteMarked`'s result. */
export const VALUE_START = '\uE000';
export const VALUE_END = '\uE001';
const VALUE_MARKS = /[\uE000\uE001]/g;

/** `marked` without the value marks `substituteMarked` put in. */
export function withoutMarks(marked: string): string {
  return marked.replace(VALUE_MARKS, '');
}

/**
 * `substituteOnce`, with each substituted value between `VALUE_START` and
 * `VALUE_END`, so a caller can tell the template's text from the values'. A
 * default (`${NAME=text}`) is the template's text and is not marked. Run on
 * its own result, it reads a name built of a value as `substituteOnce` does
 * and marks that name's value too.
 */
export function substituteMarked(template: string, macros: MacroValues): string {
  const lookup = lookupIn(macros);
  return substituteWith(
    template,
    (name) => {
      const value = lookup(name);
      return value === undefined ? undefined : `${VALUE_START}${value}${VALUE_END}`;
    },
    true
  );
}

/** The values `substituteOnce(template, macros)` puts in, in order. */
export function substitutedValues(template: string, macros: MacroValues): string[] {
  const lookup = lookupIn(macros);
  const values: string[] = [];
  substituteWith(template, (name) => {
    const value = lookup(name);
    if (value !== undefined) values.push(value);
    return value;
  });
  return values;
}

/**
 * `value` without its whole references to a name (`${NAME}`, `$(NAME)`, no
 * default): what is left of a value that names other macros.
 */
export function withoutReferences(value: string): string {
  return value.replace(/\$\{\w+\}|\$\(\w+\)/g, '');
}

/** `template` with each reference, default and all, replaced by `placeholder`. */
export function substitutePlaceholder(template: string, placeholder: string): string {
  return substituteWith(template, () => placeholder);
}

/**
 * Substitute `${NAME}` / `$(NAME)` occurrences in `template` using `macros`.
 * A reference with a default (`${NAME=text}`) gives `text` when NAME has no
 * value. Unresolved macros are left verbatim so a missing value is visible on
 * the screen (and in PV names) rather than silently collapsing to ''. An
 * escaped reference (`\$(NAME)`) is the text `$(NAME)`. Values are
 * re-scanned (`B=$(A)b`), and a name may be built of references
 * (`$(P$(I))`), as in Phoebus; a reference that never resolves (a cycle) is
 * given back as written. An embedded screen's file is not expanded so: see
 * `substituteOnce`.
 */
export function substituteMacros(template: string, macros: MacroValues): string {
  return expandWith(template, lookupIn(macros));
}

/**
 * `template` with each reference replaced in one pass, with no escapes: how an
 * embedded screen's file is expanded (`embedFile`), which the helpers that
 * check it (`substituteMarked`, `substitutedValues`, `substitutePlaceholder`)
 * follow step for step.
 */
export function substituteOnce(template: string, macros: MacroValues): string {
  return substituteWith(template, lookupIn(macros));
}

/** Whether `template` still contains an unresolved macro reference. */
export function hasMacro(template: string): boolean {
  return substituteWith(template, () => '') !== template;
}

/**
 * Deep macro substitution across a JSON prop value: every string anywhere in
 * the structure (including array elements and nested object values) is
 * substituted. Non-strings pass through untouched.
 */
export function substituteDeep(value: PropertyValue, macros: MacroValues): PropertyValue {
  if (typeof value === 'string') return substituteMacros(value, macros);
  if (Array.isArray(value)) {
    return value.map((v) => substituteDeep(v as PropertyValue, macros));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, PropertyValue> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = substituteDeep(v as PropertyValue, macros);
    }
    return out;
  }
  return value;
}

/**
 * Substitute macros in every string prop of a widget props bag, except the
 * values of a macro list: the node's `macros` (an embedded screen's) and the
 * `macros` of each of its `actions` (an opened screen's). A list's values may
 * name macros of the same list, so `childMacros` resolves them when the list
 * is applied, not here against the parent alone.
 */
export function substituteProps(props: Props, macros: MacroValues): Record<string, PropertyValue> {
  const out: Record<string, PropertyValue> = {};
  for (const [k, v] of Object.entries(props)) {
    if (k === 'macros' && isMacroList(v)) out[k] = v;
    else if (k === 'actions' && Array.isArray(v))
      out[k] = v.map((a) => substituteAction(a, macros));
    else out[k] = substituteDeep(v, macros);
  }
  return out;
}

function isMacroList(value: unknown): value is Record<string, PropertyValue> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** One entry of an `actions` list substituted, its macro list left as written. */
function substituteAction(action: PropertyValue, macros: MacroValues): PropertyValue {
  if (!isMacroList(action) || !isMacroList(action.macros)) return substituteDeep(action, macros);
  const { macros: list, ...rest } = action;
  return { ...(substituteDeep(rest, macros) as Record<string, PropertyValue>), macros: list };
}

/** Upper bound on default-substitution passes in `resolveScreenMacros`. */
const MAX_DEFAULT_PASSES = 5;

/**
 * The effective macro set for a screen: the screen's declared defaults,
 * overridden by caller-provided values (viewer query params, an embedding
 * parent, tests). Callers may also pass macros the screen never declared —
 * they flow through so deep embedding chains work like EPICS macro passing.
 * Declared defaults may reference other macros and are resolved to a fixpoint.
 */
export function resolveScreenMacros(screen: ScreenJSON, provided: MacroValues = {}): MacroValues {
  const merged: Record<string, string> = {};
  // Defaults that the caller did not override; only these are substituted —
  // caller-provided values are taken verbatim.
  const defaulted: string[] = [];
  for (const decl of screen.macros) {
    if (decl.default === undefined) continue;
    merged[decl.name] = decl.default;
    if (!Object.hasOwn(provided, decl.name)) defaulted.push(decl.name);
  }
  Object.assign(merged, provided);
  // A default may reference a provided macro (`P=${HOST}`) or another default
  // declared in any order (`A=${B}`, `B=1`). Substitute repeatedly against the
  // whole effective set until nothing changes, capped at MAX_DEFAULT_PASSES.
  // Unresolved references stay verbatim, so cycles (`A=${A}`) terminate.
  for (let pass = 0; pass < MAX_DEFAULT_PASSES; pass++) {
    let changed = false;
    for (const name of defaulted) {
      const current = merged[name] ?? '';
      const next = substituteMacros(current, merged);
      if (next !== current) {
        merged[name] = next;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return merged;
}

/**
 * The macros a node's macro list hands on: an embedded screen's (`macros`
 * prop) or an opened screen's (`open_display` action), the one resolution
 * both use. The parent's effective macros, overridden by the list, whose
 * values are resolved as Phoebus does: a reference to another name of the
 * list reads the list (`{ A: "${S}:X", S: "AR01" }` gives `AR01:X`, even when
 * the parent has an `S`), a reference to the name being defined reads the
 * parent (`{ P: "${P}:SUB" }`), anything else the parent; a default
 * (`${NAME=text}`) applies when neither has a value. Resolved to a fixpoint;
 * a cycle ends with its references left verbatim. The child screen's own
 * declared defaults then fill anything still missing via
 * `resolveScreenMacros(child, thisResult)`.
 */
export function childMacros(
  parentMacros: MacroValues,
  nodeMacros: Readonly<Record<string, string>> | undefined
): MacroValues {
  const own: Record<string, string> = {};
  for (const [name, value] of Object.entries(nodeMacros ?? {})) {
    if (typeof value === 'string') own[name] = value;
  }
  const names = Object.keys(own);
  const parent = lookupIn(parentMacros);
  // A chain of n references settles in n passes; one more sees no change.
  for (let pass = 0; pass <= names.length; pass++) {
    let changed = false;
    for (const name of names) {
      const current = own[name] ?? '';
      const next = expandWith(current, (ref) =>
        ref !== name && Object.hasOwn(own, ref) ? own[ref] : parent(ref)
      );
      if (next !== current) {
        own[name] = next;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return { ...parentMacros, ...own };
}

/** The display ID built-in macro (Phoebus `$(DID)`), one per top screen. */
export const DISPLAY_ID_MACRO = 'DID';
/** The display name built-in macro (Phoebus `$(DNAME)`): the top screen's title. */
export const DISPLAY_NAME_MACRO = 'DNAME';

let displayCount = 0;

/**
 * A new display ID for the `$(DID)` macro: unique among the screens opened
 * in this page, in Phoebus's form (`WD` and hex digits).
 */
export function newDisplayId(): string {
  displayCount += 1;
  return `WD${displayCount.toString(16)}`;
}

/**
 * The effective macros of a top screen: `resolveScreenMacros`, plus the
 * built-in `DID` (the display ID) and `DNAME` (its title), over any macro of
 * the same name the screen declares or the caller gives (Phoebus reads them
 * first). Embedded screens inherit both: they name the top display.
 */
export function topScreenMacros(
  screen: ScreenJSON,
  provided: MacroValues,
  displayId: string
): MacroValues {
  return {
    ...resolveScreenMacros(screen, provided),
    [DISPLAY_ID_MACRO]: displayId,
    [DISPLAY_NAME_MACRO]: screen.metadata.title,
  };
}
