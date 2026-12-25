/**
 * Fails when a node inside an embedded screen instance reaches a helper that
 * looks a node up by id in the host screen's own document (`statedWrites`,
 * `outlineHolding`). An instance's ids belong to the included screen, so such
 * a lookup would find the wrong node or none, and the record would be wrong
 * without a sign. Teach the helper the instance before lifting this.
 */
export function hostOnly(what: string, instance: string | undefined, node: string): void {
  if (instance)
    throw new Error(
      `${what} reads the host document only, and ${instance} ${node} is inside an embedded screen`
    );
}

/** A node's key in one screen instance, as `data-instance` and `data-node-id` give it: the id alone on the screen itself. */
export function nodeKey(instance: string, id: string): string {
  return instance ? `${instance} ${id}` : id;
}

/**
 * The outline (of a visibility rule with no answer) that holds a node inside an
 * embedded screen instance: the node itself or the nearest outlined node of
 * `ancestry` (the inventory's `[instance, id]` list, from the node up through
 * each embed to the host root), as its `nodeKey`; null when none does.
 * `outlined` holds the `nodeKey` of every outlined node, of every instance.
 */
export function outlineAlong(
  ancestry: readonly (readonly [string, string])[],
  outlined: ReadonlySet<string>
): string | null {
  for (const [instance, id] of ancestry) {
    const key = nodeKey(instance, id);
    if (outlined.has(key)) return key;
  }
  return null;
}

/** A writer row as the inventory gives it: every row, host (instance '') or instance. */
interface RowFacts {
  instance?: string;
  node: string;
  stated?: string[];
  ancestry?: [string, string][];
}

const missing = (w: RowFacts, what: string): Error =>
  new Error(`${nodeKey(w.instance ?? '', w.node)} has no ${what} in the inventory`);

/**
 * The values a writer row states it writes on a press (`pressValue`,
 * `releaseValue`), as the inventory read them from the row's own node under
 * its instance's macros. A row without them fails, so a missing field cannot
 * read as "states nothing".
 */
export function rowStated(w: RowFacts): string[] {
  if (!Array.isArray(w.stated)) throw missing(w, 'stated values');
  return w.stated;
}

/** A writer row's node and the nodes holding it, from the inventory; a row without them fails. */
export function rowAncestry(w: RowFacts): [string, string][] {
  if (!Array.isArray(w.ancestry)) throw missing(w, 'ancestry');
  return w.ancestry;
}
