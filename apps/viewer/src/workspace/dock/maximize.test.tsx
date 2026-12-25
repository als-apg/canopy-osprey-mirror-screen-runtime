// A screen's maximize_display in the workspace: dockview's group maximize. Pinned here:
// while a group is maximized, the overlay marks the tabs of every other group unplaced
// (so only the maximized tile's screen shows) and places them again on restore; the
// maximized tile is reported, Esc restores, and only that tile's actions offer the
// restore control.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { DockviewMaximizedGroupChangeEvent } from 'dockview-core';
import {
  CONTENT_CONTAINER,
  applyTileRect,
  useMaximizedTile,
  type MaximizeApi,
  type TileRectApi,
} from './useTileRect.js';
import { TILE_RESTORE_TITLE, TileActions } from './TileBar.js';

afterEach(cleanup);

/** Two tiles, `a` and `b`, each with one showing tab of the same key. */
function twoTiles() {
  let maximized: string | null = null;
  const groups = new Map<string, { element: HTMLElement; activePanel: object; api: object }>();
  for (const key of ['a', 'b']) {
    const element = document.createElement('div');
    const content = document.createElement('div');
    content.className = CONTENT_CONTAINER.slice(1);
    element.appendChild(content);
    const group = {
      element,
      activePanel: {} as object,
      api: { isMaximized: () => maximized === key },
    };
    group.activePanel = { id: key, group };
    groups.set(key, group);
  }
  const api = {
    getPanel: (id: string) => groups.get(id)?.activePanel,
    hasMaximizedGroup: () => maximized !== null,
  } as unknown as TileRectApi;
  return {
    api,
    maximize: (key: string | null) => {
      maximized = key;
    },
  };
}

describe('the overlay under a maximized tile', () => {
  it('hides the tabs of the other tiles and places them again on restore', () => {
    const { api, maximize } = twoTiles();
    const a = document.createElement('div');
    const b = document.createElement('div');
    maximize('a');
    applyTileRect(api, 'a', a);
    applyTileRect(api, 'b', b);
    expect(a.dataset.placed).toBe('true');
    expect(b.dataset.placed).toBe('false');
    maximize(null);
    applyTileRect(api, 'b', b);
    expect(b.dataset.placed).toBe('true');
  });
});

function maximizeApi() {
  const listeners = new Set<(event: DockviewMaximizedGroupChangeEvent) => void>();
  const api = {
    onDidMaximizedGroupChange: (listener: (event: DockviewMaximizedGroupChangeEvent) => void) => {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
    exitMaximizedGroup: vi.fn(),
  };
  const fire = (id: string, isMaximized: boolean) =>
    act(() => {
      for (const listener of listeners)
        listener({ group: { id }, isMaximized } as unknown as DockviewMaximizedGroupChangeEvent);
    });
  return { api: api as unknown as MaximizeApi & typeof api, fire };
}

describe('useMaximizedTile', () => {
  it('reports the maximized tile and restores on Esc', () => {
    const { api, fire } = maximizeApi();
    const { result } = renderHook(() => useMaximizedTile(api));
    expect(result.current).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(api.exitMaximizedGroup).not.toHaveBeenCalled();
    fire('g1', true);
    expect(result.current).toBe('g1');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(api.exitMaximizedGroup).toHaveBeenCalledOnce();
    fire('g1', false);
    expect(result.current).toBeNull();
  });

  it('forgets the maximize when the dock is rebuilt from the holder', () => {
    const { api, fire } = maximizeApi();
    let rebuild = () => {};
    const withRebuild = {
      ...api,
      onDidLayoutFromJSON: (listener: () => void) => {
        rebuild = listener;
        return { dispose: () => {} };
      },
    } as unknown as MaximizeApi;
    const { result } = renderHook(() => useMaximizedTile(withRebuild));
    fire('g1', true);
    expect(result.current).toBe('g1');
    act(() => rebuild());
    expect(result.current).toBeNull();
  });

  it('is null without a dock', () => {
    const { result } = renderHook(() => useMaximizedTile(null));
    expect(result.current).toBeNull();
  });
});

describe('the restore control', () => {
  it('shows only with onRestore and restores on click', () => {
    const onRestore = vi.fn();
    const view = render(<TileActions tile="t1" />);
    expect(screen.queryByRole('button', { name: TILE_RESTORE_TITLE })).toBeNull();
    view.rerender(<TileActions tile="t1" onRestore={onRestore} />);
    fireEvent.click(screen.getByRole('button', { name: TILE_RESTORE_TITLE }));
    expect(onRestore).toHaveBeenCalledOnce();
  });
});
