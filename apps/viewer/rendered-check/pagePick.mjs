// The item a page sender's press picks in the writers pass: one whose page
// exists and is not the page shown, so the record says whether a press
// switches the page. An item with no page (a channel with more states than
// its target has pages) switches nothing, in CANOPY as in caQtDM (a stack
// ignores an index it has no page for).

/**
 * Where a page sender's press goes: its target, the target's pages (child
 * ids, in order), the sender's offset and its fixed page (null when the
 * picked item decides). Null for a row or column sender, or when the target
 * is not in `root`'s document.
 *
 * @param {{ id: string, children?: object[] }} root
 * @param {{ target: string, offset: number, page?: number, axis?: string }} send
 */
export function sendsToOf(root, send) {
  if (send.axis !== undefined && send.axis !== 'page') return null;
  const find = (node) => {
    if (node.id === send.target) return node;
    for (const child of node.children ?? []) {
      const hit = find(child);
      if (hit) return hit;
    }
    return null;
  };
  const target = find(root);
  if (target === null) return null;
  return {
    target: send.target,
    pages: (target.children ?? []).map((c) => c.id),
    offset: send.offset,
    page: send.page ?? null,
  };
}

/**
 * The index of the item to pick among `items`: the last one whose page
 * exists, is not `shown` and is not the item already `selected` (picking it
 * again changes nothing); null when none switches the page.
 *
 * @param {number} items
 * @param {number | null} selected
 * @param {{ pages: string[], offset: number }} sendsTo
 * @param {number} shown
 */
export function senderItem(items, selected, sendsTo, shown) {
  for (let i = items - 1; i >= 0; i -= 1) {
    const page = i + sendsTo.offset;
    if (i === selected || page === shown) continue;
    if (page >= 0 && page < sendsTo.pages.length) return i;
  }
  return null;
}

/**
 * Whether a fixed-page sender's press cannot switch the page because its
 * page is the one shown.
 *
 * @param {{ page: number | null }} sendsTo
 * @param {number} shown
 */
export function shownBlocksPress(sendsTo, shown) {
  return sendsTo.page !== null && sendsTo.page === shown;
}
