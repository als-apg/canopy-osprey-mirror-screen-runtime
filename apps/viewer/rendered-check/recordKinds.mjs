// What a record of the rendered check is. check.rc.ts writes `kind` on every record
// where it makes it, and every reader classifies records by that field alone. A
// record's file name carries no meaning: a screen id can read like any name (the
// construct screens `writers-*` give views records named `writers-...`).

/** The kinds of record, by what each holds. */
export const RECORD_KIND = Object.freeze({
  /** One screen in one mode and theme (or state): its canvas and every view. */
  views: 'views',
  /** The writers pass with every rule answered true, writable true or false. */
  reach: 'writers-reach',
  /** The writers pass in one state, its rules evaluated as the views evaluate them. */
  pictured: 'writers-pictured',
  /** The waterfall plots of one screen and theme. */
  waterfall: 'waterfall',
});

const KNOWN = new Set(Object.values(RECORD_KIND));

/**
 * The records of kind `kind`, as [name, record] pairs. A record of no known kind
 * throws, naming it: a reader never guesses what a record is.
 *
 * @param {Record<string, any>} records every record of a run, by file name
 * @param {string} kind one of RECORD_KIND
 * @returns {[string, any][]}
 */
export function recordsOf(records, kind) {
  const out = [];
  for (const [name, r] of Object.entries(records)) {
    if (!KNOWN.has(r?.kind))
      throw new Error(`record ${name} says no known kind (kind ${JSON.stringify(r?.kind)})`);
    if (r.kind === kind) out.push([name, r]);
  }
  return out;
}
