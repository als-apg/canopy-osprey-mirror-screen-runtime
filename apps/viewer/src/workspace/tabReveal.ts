// Revealing a tab in a sideways-scrolling row of tabs: the tile bar's tab list and the
// one-tile strip. Both keep 0.5rem of padding before the first tab and after the last, room
// for the showing tab's flares, so a tab is revealed with TAB_FLARE_PX of room on each side:
//
//   first     its room is the padding before it, so revealing it scrolls to the very start;
//   last      its room is the padding after it, so revealing it scrolls to the very end;
//   between   it scrolls the least that shows the tab and both flares, or nothing;
//   wider     a tab (with its room) wider than the view keeps its right end, where its × is,
//             in view.
//
// The offset is clamped to what the row can scroll. Only the row scrolls, never the page
// (no scrollIntoView, which also scrolls every scrollable ancestor).

/** The room kept on each side of a revealed tab: its flare, 0.5rem. */
export const TAB_FLARE_PX = 8;

/**
 * The scroll offset that shows a tab `tabLeft`..`tabLeft + tabWidth` (row content coordinates)
 * with TAB_FLARE_PX on each side, in a row `view` wide scrolled to `scrollLeft` whose content
 * is `content` wide.
 */
export function revealScrollLeft(
  scrollLeft: number,
  view: number,
  tabLeft: number,
  tabWidth: number,
  content: number
): number {
  const left = tabLeft - TAB_FLARE_PX;
  const right = tabLeft + tabWidth + TAB_FLARE_PX;
  let next = scrollLeft;
  if (right - left > view) next = right - view;
  else if (left < scrollLeft) next = left;
  else if (right > scrollLeft + view) next = right - view;
  return Math.min(Math.max(0, content - view), Math.max(0, next));
}

/** Scrolls `row` so `tab` and its flares are in view (see the header); never the page. */
export function revealTab(row: HTMLElement, tab: HTMLElement): void {
  if (row.clientWidth <= 0) return;
  const r = tab.getBoundingClientRect();
  const tabLeft = r.left - row.getBoundingClientRect().left + row.scrollLeft;
  const next = revealScrollLeft(row.scrollLeft, row.clientWidth, tabLeft, r.width, row.scrollWidth);
  if (next !== row.scrollLeft) row.scrollLeft = next;
}
