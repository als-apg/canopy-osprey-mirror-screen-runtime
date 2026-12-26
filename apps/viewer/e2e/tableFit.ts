// A waveform table's cell grid as a browser test reads it: how it fits its
// scroll viewport, the bars drawn, and how much of each row is seen.

import type { Page } from '@playwright/test';

export interface TableFit {
  /** The grid's width past the viewport's: more than 0 and it scrolls across. */
  over: number;
  /** From the last column's right edge to the viewport's, in screen px. */
  gap: number;
  /** The scroll bars drawn. */
  bars: string[];
  /** How much of each body row the viewport shows, in screen px. */
  rows: number[];
  /** The texts, headers' included, wider than their cell's room: drawn cut, with an ellipsis. */
  cut: string[];
  /** Where the viewport lies in the node, from each side, in screen px. */
  inset: { left: number; top: number; right: number; bottom: number };
}

/** How the grid of the table under node `id` lies in it. */
export async function tableFit(page: Page, id: string): Promise<TableFit> {
  return page
    .locator(`[data-node-id="${id}"]`)
    .first()
    .evaluate((el) => {
      // The screen may be scaled to the window: a client pixel in screen px.
      const at = el.getBoundingClientRect();
      const k = (el as HTMLElement).offsetWidth / at.width;
      const round = (v: number) => Math.round(v * k * 10) / 10 + 0;
      const vp = el.querySelector<HTMLElement>('[data-scroll-viewport]')!;
      const v = vp.getBoundingClientRect();
      const bars = [...el.querySelectorAll('[data-scroll-bar]')].map(
        (b) => b.getAttribute('data-scroll-bar')!
      );
      const rows = [...vp.querySelectorAll('tr[data-row]')].map((row) => {
        const r = row.getBoundingClientRect();
        return round(Math.max(0, Math.min(r.bottom, v.bottom) - Math.max(r.top, v.top)));
      });
      // scrollWidth is whole px, and a text a fraction too wide is cut as well.
      const cut = [...vp.querySelectorAll<HTMLElement>('td, th')].filter((cell) => {
        const text = document.createRange();
        text.selectNodeContents(cell);
        const s = getComputedStyle(cell);
        const room = cell.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
        const wide = text.getBoundingClientRect().width * k;
        return cell.scrollWidth > cell.clientWidth || wide > room + 0.05;
      });
      const last = [...vp.querySelectorAll('th[data-col-header]')].at(-1)!;
      return {
        over: vp.scrollWidth - vp.clientWidth,
        gap: round(v.right - last.getBoundingClientRect().right),
        bars: bars.sort(),
        rows,
        cut: cut.map((cell) => cell.textContent ?? ''),
        inset: {
          left: round(v.left - at.left),
          top: round(v.top - at.top),
          right: round(at.right - v.right),
          bottom: round(at.bottom - v.bottom),
        },
      };
    });
}
