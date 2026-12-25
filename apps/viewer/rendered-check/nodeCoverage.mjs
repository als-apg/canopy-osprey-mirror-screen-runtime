import { RECORD_KIND, recordsOf } from './recordKinds.mjs';

/** The two parts of the gate: a node drawn live, and a node drawn lost. */
export const COVER_MODES = ['data', 'disconnected'];

/**
 * Every node of every census screen is drawn in at least one data picture and in
 * at least one disconnected picture of the run.
 *
 * The census is every node of a screen as the runtime mounts it, embedded
 * instances included, each by its key (screen, instance, node). A node is drawn in
 * a part when a views record of that mode (any state) measured it in a view that
 * took its picture, with a box of some size, and not cut wholly by its scroll area.
 * In a data picture an outline is not drawn (its input was not served). In a
 * disconnected picture the outline is the lost look of a node whose visible rule
 * lost its channel (ND-106): a node counts there when it is drawn, or when it or
 * any ancestor (`parent`, through the host node that embeds an instance) is shown
 * as the outline; an ancestor merely drawn does not count for a child that is not. Denied pictures count for neither part. A node drawn in no
 * picture of a part fails there unless `listed` holds it for that part (`modes`)
 * with its reason; a listed node drawn in a part it is listed for fails, and so
 * does a listed node the census does not hold. A listed node's `writer` flag must
 * say what the inventory says. Every census screen is judged in both parts: one
 * with no views record of a mode fails there once, with its own line, and its
 * nodes count as not drawn, so the counts run over the whole census. Records are
 * told apart by their `kind` (recordKinds.mjs), never by file name.
 *
 * @param {readonly { screen: string, instance: string, node: string, type?: string, parent?: { instance: string, node: string } | null }[]} census
 * @param {Record<string, any>} records every record of a run, by file name
 * @param {readonly { screen: string, instance: string, node: string, writer: boolean, modes: readonly string[], why: string }[]} [listed]
 *   the nodes drawn in no picture of a part, each with its parts and reason (undrawnNodes.mjs)
 * @param {readonly { screen: string, instance?: string, node: string }[]} [writers] the inventory's writers
 * @returns {{ data: { nodes: number, judged: number, drawn: number }, disconnected: { nodes: number, judged: number, drawn: number }, listed: object[], fails: object[], short: object[] }}
 *   `short` holds each part whose judged nodes differ from the census: the check that does
 *   not depend on knowing how a node could go unjudged. A node is judged in a part when a
 *   record of that part measured it in some view, showed it, or the list holds it there.
 */
export function coverNodes(census, records, listed = [], writers = []) {
  const keyOf = (screen, instance, node) => `${screen}\u0000${instance ?? ''}\u0000${node}`;
  const judged = Object.fromEntries(COVER_MODES.map((m) => [m, new Set()]));
  const drawn = Object.fromEntries(COVER_MODES.map((m) => [m, new Set()]));
  // The nodes shown lost as their outline: each stands for itself and all it holds.
  const outlined = new Set();
  // The nodes a record of each part measured in some view, picture or not.
  const measured = Object.fromEntries(COVER_MODES.map((m) => [m, new Set()]));
  for (const [, r] of recordsOf(records, RECORD_KIND.views)) {
    if (!Array.isArray(r.views) || !judged[r.mode]) continue;
    judged[r.mode].add(r.screen);
    for (const v of r.views) {
      for (const n of v.nodes ?? []) measured[r.mode].add(keyOf(r.screen, n.instance, n.id));
      if (typeof v.shot !== 'string') continue;
      for (const n of v.nodes ?? []) {
        if (n.clipped === 'full') continue;
        if (!(n.box?.width > 0 && n.box?.height > 0)) continue;
        if (n.outline !== true) drawn[r.mode].add(keyOf(r.screen, n.instance, n.id));
        else if (r.mode === 'disconnected') outlined.add(keyOf(r.screen, n.instance, n.id));
      }
    }
  }
  const censusScreens = new Set(census.map((c) => c.screen));
  const writerKeys = new Set(writers.map((w) => keyOf(w.screen, w.instance, w.node)));
  const listedBy = new Map(listed.map((l) => [keyOf(l.screen, l.instance, l.node), l]));
  const inCensus = new Set(census.map((c) => keyOf(c.screen, c.instance, c.node)));
  const parentOf = new Map(
    census.map((c) => [
      keyOf(c.screen, c.instance, c.node),
      c.parent ? keyOf(c.screen, c.parent.instance, c.parent.node) : null,
    ])
  );
  /** Lost, a node is shown when it or any ancestor is drawn as its outline. */
  const shownLost = (key) => {
    for (let k = key; k; k = parentOf.get(k) ?? null) if (outlined.has(k)) return true;
    return false;
  };
  const fails = [];
  const used = new Set();
  const parts = {};
  const short = [];
  for (const mode of COVER_MODES) {
    let judgedNodes = 0;
    let covered = 0;
    for (const screen of censusScreens)
      if (!judged[mode].has(screen))
        fails.push({
          mode,
          screen,
          instance: '',
          node: null,
          why: `no ${mode} record of this screen`,
        });
    for (const c of census) {
      if (!judged[mode].has(c.screen)) continue;
      const key = keyOf(c.screen, c.instance, c.node);
      const shown = drawn[mode].has(key) || (mode === 'disconnected' && shownLost(key));
      if (shown || measured[mode].has(key) || listedBy.get(key)?.modes?.includes(mode) === true)
        judgedNodes += 1;
      const base = { mode, screen: c.screen, instance: c.instance ?? '', node: c.node };
      const list = listedBy.get(key);
      const excused = list?.modes?.includes(mode) === true;
      if (shown) {
        covered += 1;
        if (excused)
          fails.push({
            ...base,
            why: `listed as drawn in no ${mode} picture (${list.why}), but drawn`,
          });
        continue;
      }
      if (excused) used.add(list);
      else
        fails.push({
          ...base,
          type: c.type ?? null,
          why: `drawn in no ${mode} picture, and not listed`,
        });
    }
    parts[mode] = { nodes: census.length, judged: judgedNodes, drawn: covered };
    if (judgedNodes !== census.length)
      short.push({
        mode,
        census: census.length,
        judged: judgedNodes,
        why: `judged ${judgedNodes} of the census ${census.length} nodes`,
      });
  }
  for (const [key, l] of listedBy) {
    if (!censusScreens.has(l.screen)) continue;
    const base = { mode: null, screen: l.screen, instance: l.instance ?? '', node: l.node };
    if (!inCensus.has(key)) fails.push({ ...base, why: 'listed, not in the census' });
    else if (l.writer !== writerKeys.has(key))
      fails.push({
        ...base,
        why: `listed with writer flag ${l.writer}, the inventory says ${writerKeys.has(key)}`,
      });
  }
  return { ...parts, listed: [...used], fails, short };
}
