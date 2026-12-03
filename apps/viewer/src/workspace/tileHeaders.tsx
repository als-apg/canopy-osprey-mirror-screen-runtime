// The headers of the workspace's tiles.
//
// One tile shows its tabs in the strip and has no bar; standalone, a tool tab
// that is focused has its Save view in a row above the content (the
// single-tile header row). Two or more tiles each have one bar (dock/TileBar):
// the tile's tabs, the showing one marked, each with its ×, then a free end
// that drags the whole tile. The
// right header action (dock/TileBar TileActions) holds a tool's Save view (a
// tool keeps its own in-frame header). A screen's controls are in its head in
// the pane (PageHead.tsx), never in a bar.
//
// Exactly one window keydown listener runs the shortcuts (useShortcuts, bound
// by the page to the focused screen's available actions). The heads bind
// none: each gets a ShortcutRelay for its key, through which it hands over
// its runner (TileRunners), so ⌘S runs the focused tab's download with that
// head's status text.

import type { CSSProperties } from 'react';
import type { ScreenAction } from '../screenActions/types.js';
import type { ShortcutRelay } from '../screenActions/useScreenActions.js';
import { tileBarsShown } from './dock/TileBar.js';

/** The height of the header row (Carbon's 3rem header). */
export const TILE_BAR_ROW_HEIGHT = '3rem';

/** The single-tile header row of a tool: its Save view, right-aligned. */
export const SINGLE_TILE_TOOL_ROW: CSSProperties = {
  display: 'flex',
  justifyContent: 'flex-end',
  minBlockSize: TILE_BAR_ROW_HEIGHT,
};

/** Where the headers go for `tileCount` tiles. */
export interface BarPlacement {
  /** Every tile has its own bar (two or more tiles). */
  tileBars: boolean;
  /** The tab strip shows, as the one tile's bar. */
  strip: boolean;
  /** The focused tab's header sits in a row above the content. */
  headerRow: boolean;
}

/**
 * The bar placement: tile bars from two tiles on (tileBarsShown), else the
 * strip; the header row only with chrome, one tile and a header the viewer
 * draws itself.
 */
export function barPlacement(
  tileCount: number,
  { chrome, headerOwnedByHost }: { chrome: boolean; headerOwnedByHost: boolean }
): BarPlacement {
  const tileBars = tileBarsShown(tileCount);
  return { tileBars, strip: !tileBars, headerRow: chrome && !headerOwnedByHost && !tileBars };
}

/**
 * The runners the screen heads hand over, by tab key, and one stable relay
 * per key to hand them over through. The workspace's shortcut listener runs
 * the focused key's.
 */
export class TileRunners {
  private readonly runners = new Map<string, (action: ScreenAction) => void>();
  private readonly relays = new Map<string, ShortcutRelay>();

  relayFor(key: string): ShortcutRelay {
    let relay = this.relays.get(key);
    if (relay === undefined) {
      relay = {
        attach: (run) => {
          this.runners.set(key, run);
          return () => {
            if (this.runners.get(key) === run) this.runners.delete(key);
          };
        },
      };
      this.relays.set(key, relay);
    }
    return relay;
  }

  run(key: string, action: ScreenAction): void {
    this.runners.get(key)?.(action);
  }
}
