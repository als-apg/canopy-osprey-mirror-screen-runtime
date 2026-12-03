// The headers of the workspace's tiles.
//
// One tile shows its tabs in the strip and has no bar; standalone, a tool tab
// that is focused has its Save view at the end of the strip row, before the
// connection badge and the ☰, and the content starts right under the strip.
// Two or more tiles each have one bar (dock/TileBar):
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

import type { ScreenAction } from '../screenActions/types.js';
import type { ShortcutRelay } from '../screenActions/useScreenActions.js';
import { tileBarsShown } from './dock/TileBar.js';

/** Where the headers go for `tileCount` tiles. */
export interface BarPlacement {
  /** Every tile has its own bar (two or more tiles). */
  tileBars: boolean;
  /** The tab strip shows, as the one tile's bar. */
  strip: boolean;
  /** The focused tool's Save view sits in the strip row. */
  stripSave: boolean;
}

/**
 * The bar placement: tile bars from two tiles on (tileBarsShown), else the
 * strip; the focused tool's Save view in the strip only with chrome, one tile
 * and a header the viewer draws itself.
 */
export function barPlacement(
  tileCount: number,
  { chrome, headerOwnedByHost }: { chrome: boolean; headerOwnedByHost: boolean }
): BarPlacement {
  const tileBars = tileBarsShown(tileCount);
  return { tileBars, strip: !tileBars, stripSave: chrome && !headerOwnedByHost && !tileBars };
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

  /** Whether tab `key`'s head has handed over its runner (it is mounted). */
  has(key: string): boolean {
    return this.runners.has(key);
  }

  run(key: string, action: ScreenAction): void {
    this.runners.get(key)?.(action);
  }
}
