// The headers of the workspace's tiles.
//
// One tile shows its tabs in the strip and has no bar; standalone, a tool tab
// that is focused has its log menu (LogMenu) and its Save view at the end of the
// strip row, before the connection badge and the ☰, and the content starts right
// under the strip.
// Two or more tiles each have one bar (dock/TileBar):
// the tile's tabs, the showing one marked, each with its ×, then a free end
// that drags the whole tile. The
// right header action (dock/TileBar TileActions) holds the same two of a tool (a
// tool keeps its own in-frame header). A screen's controls are in its head in
// the pane (PageHead.tsx), never in a bar.
//
// Exactly one window keydown listener runs the shortcuts (useShortcuts, bound
// by the page to the focused screen's available actions). The heads bind
// none: each gets a ShortcutRelay for its key, through which it hands over
// its runner (TileRunners), so ⌘S runs the focused tab's download with that
// head's status text.

import { useContext, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Menu, MenuItem } from '@carbon/react';
import { Notebook } from '@carbon/icons-react';
import { EmbedThemeContext } from '../pages/EmbedPage.js';
import type { ToolLogEntry } from '../screenActions/logTool.js';
import type { ScreenAction } from '../screenActions/types.js';
import type { ShortcutRelay } from '../screenActions/useScreenActions.js';
import { tileBarsShown } from './dock/TileBar.js';

/** Where the headers go for `tileCount` tiles. */
export interface BarPlacement {
  /** Every tile has its own bar (two or more tiles). */
  tileBars: boolean;
  /** The tab strip shows, as the one tile's bar. */
  strip: boolean;
  /** The focused tool's log menu and Save view sit in the strip row. */
  stripTool: boolean;
}

/**
 * The bar placement: tile bars from two tiles on (tileBarsShown), else the
 * strip; the focused tool's controls in the strip only with chrome, one tile
 * and a header the viewer draws itself.
 */
export function barPlacement(
  tileCount: number,
  { chrome, headerOwnedByHost }: { chrome: boolean; headerOwnedByHost: boolean }
): BarPlacement {
  const tileBars = tileBarsShown(tileCount);
  return { tileBars, strip: !tileBars, stripTool: chrome && !headerOwnedByHost && !tileBars };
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

export const LOG_MENU_LABEL = 'Log';
export const LOG_MENU_TITLE = 'Put this view in the log';

export interface LogMenuProps {
  /** The log actions the tab offers now. */
  entries: readonly ToolLogEntry[];
  /** The menu opens: time to ask for the open draft. */
  onOpen: () => void;
  onRun: (id: ToolLogEntry['id']) => void;
  /** Only the icon, for a tile's bar, where the room is short. */
  compact: boolean;
}

/**
 * A tool tab's log actions in the viewer's own bars: one quiet button like Save
 * view's (SaveView.css), and the menu it opens. The menu renders into the embed
 * layout's root, never inside the bar, and follows `entries` while it is open,
 * so "Add to open draft" appears once the route has named a draft.
 */
export function LogMenu({ entries, onOpen, onRun, compact }: LogMenuProps) {
  const { anchorRef } = useContext(EmbedThemeContext);
  const button = useRef<HTMLButtonElement | null>(null);
  const [place, setPlace] = useState<{
    x: [number, number];
    y: [number, number];
    target: Element | null;
  } | null>(null);
  const open = () => {
    const box = button.current?.getBoundingClientRect();
    if (!box) return;
    onOpen();
    setPlace({ x: [box.left, box.right], y: [box.top, box.bottom], target: anchorRef.current });
  };
  // Focus returns to the button only when the menu leaves it on nothing: a press
  // in another tile keeps it there, or this tile would become the focused one.
  const close = () => {
    setPlace(null);
    setTimeout(() => {
      const now = document.activeElement;
      if (now === null || now === document.body) button.current?.focus();
    }, 0);
  };
  // A press on the button while the menu is open closes it by the blur before
  // the click arrives; that click must not open it again. Read at mousedown: a
  // tile's bar stops pointerdown (dock/TileBar.tsx).
  const pressedOpen = useRef(false);
  const onClick = () => {
    const wasOpen = place !== null || pressedOpen.current;
    pressedOpen.current = false;
    if (wasOpen) close();
    else open();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowDown') return;
    event.preventDefault();
    open();
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="save-view__button"
        style={{ flex: 'none' }}
        aria-label={LOG_MENU_LABEL}
        title={LOG_MENU_TITLE}
        aria-haspopup="menu"
        aria-expanded={place !== null}
        onMouseDown={() => {
          pressedOpen.current = place !== null;
        }}
        onClick={onClick}
        onKeyDown={onKeyDown}
      >
        <Notebook size={16} aria-hidden="true" />
        {!compact && <span>{LOG_MENU_LABEL}</span>}
      </button>
      {place && (
        <Menu
          label={LOG_MENU_LABEL}
          mode="basic"
          size="sm"
          open
          x={place.x}
          y={place.y}
          menuAlignment="bottom-end"
          target={place.target ?? undefined}
          onClose={close}
        >
          {entries.map(({ id, label, disabled }) => (
            <MenuItem
              key={id}
              label={label}
              disabled={disabled}
              onClick={() => {
                if (disabled) return;
                close();
                onRun(id);
              }}
            />
          ))}
        </Menu>
      )}
    </>
  );
}
