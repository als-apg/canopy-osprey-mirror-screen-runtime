// caQtDM's spelling of a macro reference on screen.
//
// The caQtDM converter writes every macro reference in the IR's `${NAME}`
// spelling; one the screen leaves unfilled is shown as written, as caQtDM
// shows an unknown macro (handle_Macro_Constants, caqtdm_lib.cpp:4042-4068),
// so on a caQtDM screen it is shown as the source wrote it, `$(NAME)`. This
// is display only: channel names, files, commands and macro resolution keep
// the IR spelling.

import type { PropertyValue } from '@slaclab/canopy-screen-ir';

/** An unfilled reference left after substitution: `${NAME}`. */
const REFERENCE = /\$\{([^${}=]+)\}/g;

/** `text` with each unfilled `${NAME}` written `$(NAME)`. */
export function qtMacroSpelling(text: string): string {
  return text.includes('${') ? text.replace(REFERENCE, '$$($1)') : text;
}

/** The props whose strings are shown as text. */
const SHOWN = new Set(['text', 'label', 'labelItem', 'hoverText', 'hoverLabel', 'title']);
/** The props listing shown text, one string each. */
const SHOWN_LISTS = new Set(['names', 'labels']);
/** The props listing objects, and the key of each object's shown text. */
const SHOWN_IN_ITEMS: ReadonlyMap<string, string> = new Map([
  ['curves', 'name'],
  ['traces', 'name'],
  ['actions', 'description'],
]);

function respelled(value: PropertyValue | undefined, key: string): PropertyValue | undefined {
  if (SHOWN.has(key)) return typeof value === 'string' ? qtMacroSpelling(value) : value;
  if (!Array.isArray(value)) return value;
  if (SHOWN_LISTS.has(key)) {
    return value.map((item) => (typeof item === 'string' ? qtMacroSpelling(item) : item));
  }
  const inner = SHOWN_IN_ITEMS.get(key);
  if (inner === undefined) return value;
  return value.map((item) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return item;
    const shown = (item as Record<string, PropertyValue>)[inner];
    return typeof shown === 'string' && shown.includes('${')
      ? { ...item, [inner]: qtMacroSpelling(shown) }
      : item;
  });
}

/**
 * `props` with their shown text in caQtDM's spelling; the same object when
 * no shown text holds an unfilled reference.
 */
export function withQtMacroSpelling<T extends Record<string, PropertyValue | undefined>>(
  props: T
): T {
  let out: Record<string, PropertyValue | undefined> | undefined;
  for (const [key, value] of Object.entries(props)) {
    if (!JSON.stringify(value ?? null).includes('${')) continue;
    const next = respelled(value, key);
    if (JSON.stringify(next) === JSON.stringify(value)) continue;
    out ??= { ...props };
    out[key] = next;
  }
  return (out as T | undefined) ?? props;
}
