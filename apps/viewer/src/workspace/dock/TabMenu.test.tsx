// The menu of a tab, shared by the one-tile strip and the tile bars: its entries (what the
// page adds, a divider, the close set with its disabled cases), the keys that open it, and
// its one rendering (Escape closes it and gives focus back to where it opened from).

import '../../test/memoryStorage.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import {
  CLOSE_OTHERS,
  CLOSE_TAB,
  CLOSE_TO_RIGHT,
  DIVIDER,
  isMenuKey,
  tabMenuEntries,
  useTabMenu,
} from './TabMenu.js';
import type { TabMenuEntry } from './TabMenu.js';

afterEach(cleanup);

const labels = (entries: readonly TabMenuEntry[]) =>
  entries.map((e) => (e === DIVIDER ? '—' : `${e.label}${e.disabled ? ' (off)' : ''}`));

describe('tabMenuEntries', () => {
  const extra = [{ label: 'Copy link', run: vi.fn() }];
  const close = {
    keys: ['a', 'b', 'c'],
    onClose: vi.fn(),
    onCloseOthers: vi.fn(),
    onCloseToRight: vi.fn(),
  };

  it('lists what the page adds, a divider, then the close set', () => {
    expect(labels(tabMenuEntries('b', extra, close))).toEqual([
      'Copy link',
      '—',
      CLOSE_TAB,
      CLOSE_OTHERS,
      CLOSE_TO_RIGHT,
    ]);
  });

  it('disables what would close nothing', () => {
    expect(labels(tabMenuEntries('c', [], close))).toEqual([
      CLOSE_TAB,
      CLOSE_OTHERS,
      `${CLOSE_TO_RIGHT} (off)`,
    ]);
    expect(labels(tabMenuEntries('a', [], { ...close, keys: ['a'] }))).toEqual([
      CLOSE_TAB,
      `${CLOSE_OTHERS} (off)`,
      `${CLOSE_TO_RIGHT} (off)`,
    ]);
  });

  it('runs each close on the tab it was opened for', () => {
    const entries = tabMenuEntries('b', [], close).filter((e) => e !== DIVIDER);
    for (const entry of entries) entry.run();
    expect(close.onClose).toHaveBeenCalledWith('b');
    expect(close.onCloseOthers).toHaveBeenCalledWith('b');
    expect(close.onCloseToRight).toHaveBeenCalledWith('b');
  });

  it('leaves out a close the row does not offer', () => {
    expect(labels(tabMenuEntries('a', [], { keys: ['a'], onClose: vi.fn() }))).toEqual([CLOSE_TAB]);
  });
});

describe('isMenuKey', () => {
  it('is Shift+F10 or the ContextMenu key', () => {
    expect(isMenuKey({ key: 'F10', shiftKey: true })).toBe(true);
    expect(isMenuKey({ key: 'ContextMenu', shiftKey: false })).toBe(true);
    expect(isMenuKey({ key: 'F10', shiftKey: false })).toBe(false);
    expect(isMenuKey({ key: 'Enter', shiftKey: true })).toBe(false);
  });
});

describe('useTabMenu', () => {
  function Harness({ run }: { run: () => void }) {
    const menu = useTabMenu();
    const opener = useRef<HTMLButtonElement>(null);
    return (
      <>
        <button
          ref={opener}
          type="button"
          onClick={() =>
            menu.open(
              10,
              20,
              [{ label: 'Act', run }, DIVIDER, { label: 'Off', disabled: true, run }],
              opener.current
            )
          }
        >
          opener
        </button>
        {menu.menu}
      </>
    );
  }

  it('renders the entries and runs an item once, then closes', async () => {
    const run = vi.fn();
    render(<Harness run={run} />);
    fireEvent.click(screen.getByRole('button', { name: 'opener' }));
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['Act', 'Off']);
    expect(items[1]!.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getAllByRole('separator')).toHaveLength(1);
    fireEvent.click(items[0]!);
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0);
  });

  it('Escape closes it and gives focus back to where it opened from', async () => {
    vi.useFakeTimers();
    try {
      render(<Harness run={vi.fn()} />);
      const opener = screen.getByRole('button', { name: 'opener' });
      fireEvent.click(opener);
      const item = screen.getAllByRole('menuitem')[0]!;
      item.focus();
      fireEvent.keyDown(item, { key: 'Escape' });
      expect(screen.queryAllByRole('menuitem')).toHaveLength(0);
      (document.activeElement as HTMLElement | null)?.blur();
      act(() => {
        vi.runAllTimers();
      });
      expect(document.activeElement).toBe(opener);
    } finally {
      vi.useRealTimers();
    }
  });
});
