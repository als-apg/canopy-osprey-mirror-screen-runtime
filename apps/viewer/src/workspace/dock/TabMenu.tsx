// The menu of a tab, the same in the one-tile strip (TabStrip.tsx) and in a tile bar
// (TileBar.tsx). A right-click on a tab opens it at the pointer; Shift+F10 or the ContextMenu
// key opens it below the focused tab. Its items: what the page adds for the tab (Pin or
// Unpin, Copy link, Open beside), a divider, then the close set of the tab's row or tile:
// Close, Close others and Close to the right (each disabled when it would close nothing).
//
// One mechanism for both rows: `useTabMenu` holds the open menu and renders it with the
// workspace's menu primitive (Carbon's Menu, as the sidebar tree and the collections popover
// do) into the embed layout's root (EmbedThemeContext), read when it opens, so the host
// stylesheet reaches it; outside an embed layout it goes to document.body. Rendered there,
// it never floats inside a bar. It closes on Escape, on a press outside it and after an item
// runs; when focus would be left on nothing, it goes back to the element the menu opened
// from (the tab in the strip, the bar in a tile).

import { useContext, useState } from 'react';
import type { ReactNode } from 'react';
import { Menu, MenuItem, MenuItemDivider } from '@carbon/react';
import { EmbedThemeContext } from '../../pages/EmbedPage.js';

export const TAB_MENU_LABEL = 'Tab actions';
export const CLOSE_TAB = 'Close';
export const CLOSE_OTHERS = 'Close others';
export const CLOSE_TO_RIGHT = 'Close to the right';
export const OPEN_BESIDE = 'Open beside';

/** One item of a tab's menu. */
export interface TabMenuItem {
  label: string;
  /** Its tooltip (why it is disabled, or what it does). */
  title?: string;
  disabled?: boolean;
  run: () => void;
}

/** What the page adds to a tab's menu before its close set. */
export type TabMenuExtra = (key: string) => readonly TabMenuItem[];

/** A divider between two groups of items. */
export const DIVIDER = 'divider';
export type TabMenuEntry = TabMenuItem | typeof DIVIDER;

/** The close set of a row or a tile: its keys in order and what closes them. */
export interface TabCloseSet {
  keys: readonly string[];
  onClose: (key: string) => void;
  /** Close every tab of the row but `key`, as one group. Absent: no such entry. */
  onCloseOthers?: (key: string) => void;
  /** Close the tabs right of `key` in its row, as one group. Absent: no such entry. */
  onCloseToRight?: (key: string) => void;
}

/** The menu of tab `key`: `extra`, a divider, then the close set (see the header). */
export function tabMenuEntries(
  key: string,
  extra: readonly TabMenuItem[],
  close: TabCloseSet
): TabMenuEntry[] {
  const { keys, onClose, onCloseOthers, onCloseToRight } = close;
  const index = keys.indexOf(key);
  const entries: TabMenuEntry[] = [...extra];
  if (extra.length > 0) entries.push(DIVIDER);
  entries.push({ label: CLOSE_TAB, run: () => onClose(key) });
  if (onCloseOthers) {
    entries.push({
      label: CLOSE_OTHERS,
      disabled: keys.length <= 1,
      run: () => onCloseOthers(key),
    });
  }
  if (onCloseToRight) {
    entries.push({
      label: CLOSE_TO_RIGHT,
      disabled: index < 0 || index === keys.length - 1,
      run: () => onCloseToRight(key),
    });
  }
  return entries;
}

/** Whether a key event asks for the menu of the focused tab: Shift+F10 or the ContextMenu key. */
export function isMenuKey(event: { key: string; shiftKey: boolean }): boolean {
  return event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey);
}

interface OpenMenu {
  x: number;
  y: number;
  entries: readonly TabMenuEntry[];
  /** The embed layout's root when the menu opened; null outside one. */
  target: HTMLElement | null;
  /** Where focus goes back when the menu leaves it on nothing. */
  returnTo: HTMLElement | null;
}

export interface TabMenuControl {
  /** Opens a menu of `entries` at viewport (`x`, `y`). */
  open: (
    x: number,
    y: number,
    entries: readonly TabMenuEntry[],
    returnTo: HTMLElement | null
  ) => void;
  /** The open menu, or null; render it anywhere in the row. */
  menu: ReactNode;
}

/** One tab menu: its open state and its rendering (see the header). */
export function useTabMenu(): TabMenuControl {
  const [state, setState] = useState<OpenMenu | null>(null);
  const { anchorRef } = useContext(EmbedThemeContext);

  // The anchor is read when the menu opens, never during render.
  const open: TabMenuControl['open'] = (x, y, entries, returnTo) =>
    setState({ x, y, entries, target: anchorRef.current, returnTo });

  const close = () => {
    const returnTo = state?.returnTo ?? null;
    setState(null);
    // After the menu has gone: an Escape (or an item) leaves focus on nothing; a press on
    // something focusable outside keeps it there.
    setTimeout(() => {
      const now = document.activeElement;
      if ((now === null || now === document.body) && returnTo?.isConnected) returnTo.focus();
    }, 0);
  };

  const menu = state && (
    <Menu
      label={TAB_MENU_LABEL}
      mode="basic"
      size="sm"
      open
      x={state.x}
      y={state.y}
      target={state.target ?? undefined}
      onClose={close}
    >
      {state.entries.map((entry, index) =>
        entry === DIVIDER ? (
          <MenuItemDivider key={`divider-${index}`} />
        ) : (
          <MenuItem
            key={entry.label}
            label={entry.label}
            disabled={entry.disabled}
            {...(entry.title !== undefined ? { title: entry.title } : {})}
            onClick={() => {
              if (!entry.disabled) entry.run();
              close();
            }}
          />
        )
      )}
    </Menu>
  );
  return { open, menu };
}
