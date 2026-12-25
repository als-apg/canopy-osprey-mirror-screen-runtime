// The IR node each caQtDM writing widget of a .ui became, one node per widget.
//
// The .ui names a widget; the IR keeps no name on most nodes, so a widget is
// matched by its write channels to a node of its own (a writer type, or a
// type with no reader role). A node the converter named after the widget (a
// warning that starts with `<name>:`) is taken first, then a node the
// renderer already counts as a writer, then any other. Each node is taken
// once, so two widgets on one channel are two writers: a writable table never
// covers a read-only one beside it.

/**
 * @template N
 * @param {{ name: string, writeChannels: string[] }[]} uiWriters the .ui's writing widgets, in file order
 * @param {(channels: string[]) => { node: N & { id: string, warnings?: string[] } }[]} holdersOf
 *   the nodes that name any of `channels`
 * @param {Set<string>} accepted node ids the renderer counts as writers (`isWriter`)
 * @param {(node: N) => boolean} isOwn whether a node can be the widget itself
 * @returns {{ covered: boolean, nodes: { node: N }[] }[]} per widget: whether a writer
 *   node stands for it, and the nodes that stand for it when none does
 */
export function matchUiWriters(uiWriters, holdersOf, accepted, isOwn) {
  const taken = new Set();
  return uiWriters.map((w) => {
    const holders = [...new Map(holdersOf(w.writeChannels).map((h) => [h.node.id, h])).values()];
    const own = holders.filter(({ node }) => isOwn(node));
    // Drawn as readers only: every reader stands for it, as nothing is its own.
    if (own.length === 0) return { covered: false, nodes: holders };
    const free = own.filter(({ node }) => !taken.has(node.id));
    const pick =
      free.find(({ node }) => (node.warnings ?? []).some((s) => s.startsWith(`${w.name}:`))) ??
      free.find(({ node }) => accepted.has(node.id)) ??
      free[0];
    if (pick === undefined) {
      // More widgets than nodes of their own: one the converter merged away.
      const covered = own.some(({ node }) => accepted.has(node.id));
      return { covered, nodes: covered ? [] : own };
    }
    taken.add(pick.node.id);
    return { covered: accepted.has(pick.node.id), nodes: [pick] };
  });
}
