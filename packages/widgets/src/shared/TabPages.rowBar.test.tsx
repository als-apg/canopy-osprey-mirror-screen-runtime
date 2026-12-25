// A `pageGrid` container with `rowBar` draws caQtDM's caDoubleTabWidget's two
// bars (cadoubletabwidget.cpp:59-62): a column bar across the top and a row bar
// at the left, each click setting its coordinate and keeping the other. The
// page store works as with one bar; without `rowBar` the merged bar stays.

import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { TabPages } from './TabPages.js';
import {
  PageSelectionContext,
  PageSelectionStore,
  openPosition,
  pageSpecOf,
  rowBarOf,
  selectedPosition,
} from './pageSelection.js';
import type { PageScope } from './pageSelection.js';

afterEach(cleanup);

// Three columns, five pages: row 0 = a b c, row 1 = d e (no page at (1, 2)).
const TITLES = ['a', 'b', 'c', 'd', 'e'];
const props = (extra: Record<string, unknown> = {}) => ({
  tabs: TITLES,
  pageGrid: { columns: 3, rowBar: true },
  ...extra,
});

function pagesOf(titles: string[]) {
  return titles.map((t) => <span key={t}>page {t}</span>);
}

function draw(p: Record<string, unknown>, scope: PageScope | null = null) {
  return render(
    <PageSelectionContext.Provider value={scope}>
      <TabPages titles={TITLES} width={300} height={200} props={p} nodeId="w">
        {pagesOf(TITLES)}
      </TabPages>
    </PageSelectionContext.Provider>
  );
}

const columnBar = () => screen.getByRole('tablist', { name: 'Columns' });
const rowBar = () => screen.getByRole('tablist', { name: 'Rows' });
const tabs = (bar: HTMLElement) => within(bar).getAllByRole('tab');
const selectedTitle = (bar: HTMLElement) =>
  tabs(bar).find((t) => t.getAttribute('aria-selected') === 'true')?.textContent;
const shownPage = () => screen.getByText(/^page /).textContent;

describe('rowBarOf', () => {
  it('is true only for rowBar true on a valid grid', () => {
    expect(rowBarOf(props())).toBe(true);
    expect(rowBarOf({ pageGrid: { columns: 3 } })).toBe(false);
    expect(rowBarOf({ pageGrid: { columns: 3, rowBar: false } })).toBe(false);
    expect(rowBarOf({ pageGrid: { columns: 0, rowBar: true } })).toBe(false);
    expect(rowBarOf({ rowBar: true })).toBe(false);
  });
});

describe('page positions', () => {
  const spec = pageSpecOf({ ...props(), activeTab: 4 })!;

  it('opens at activeTab with its coordinates', () => {
    expect(openPosition(spec)).toEqual({ shown: 4, row: 1, column: 1 });
  });

  it('a row or column naming no page is stored and keeps the page shown', () => {
    const at = selectedPosition(openPosition(spec), spec, 2, 'column');
    expect(at).toEqual({ shown: 4, row: 1, column: 2 });
    expect(selectedPosition(at, spec, 0, 'row')).toEqual({ shown: 2, row: 0, column: 2 });
  });

  it('the store reads the position and notifies when only the coordinates move', () => {
    const store = new PageSelectionStore();
    let calls = 0;
    store.subscribe(() => (calls += 1));
    store.select('', 't', 'w', spec, 2, 'column');
    expect(store.position('', 't', 'w', spec)).toEqual({ shown: 4, row: 1, column: 2 });
    expect(store.shown('', 't', 'w', spec)).toBe(4);
    expect(calls).toBe(1);
    store.select('', 't', 'w', spec, 2, 'column');
    expect(calls).toBe(1);
  });
});

describe('TabPages with pageGrid.rowBar', () => {
  it('draws one column tab per column and one row tab per row, titled from row 0 and column 0', () => {
    draw(props());
    expect(tabs(columnBar()).map((t) => t.textContent)).toEqual(['a', 'b', 'c']);
    expect(tabs(rowBar()).map((t) => t.textContent)).toEqual(['a', 'd']);
    expect(screen.getByText('page a')).toBeTruthy();
    expect(document.querySelectorAll('[data-tab-bar=""]')).toHaveLength(0);
  });

  it('opens at activeTab with its row and column selected', () => {
    draw(props({ activeTab: 4 }));
    expect(shownPage()).toBe('page e');
    expect(selectedTitle(columnBar())).toBe('b');
    expect(selectedTitle(rowBar())).toBe('d');
  });

  it('on its own state, a click sets that coordinate and keeps the other', () => {
    draw(props());
    fireEvent.click(within(rowBar()).getByText('d'));
    expect(shownPage()).toBe('page d');
    fireEvent.click(within(columnBar()).getByText('b'));
    expect(shownPage()).toBe('page e');
    // (1, 2) names no page: the page stays, the clicked column is selected.
    fireEvent.click(within(columnBar()).getByText('c'));
    expect(shownPage()).toBe('page e');
    expect(selectedTitle(columnBar())).toBe('c');
    expect(selectedTitle(rowBar())).toBe('d');
    // Back to row 0 keeps column 2: page c.
    fireEvent.click(within(rowBar()).getByText('a'));
    expect(shownPage()).toBe('page c');
  });

  it('the arrow keys move along each bar', () => {
    draw(props());
    fireEvent.keyDown(columnBar(), { key: 'ArrowRight' });
    expect(shownPage()).toBe('page b');
    fireEvent.keyDown(rowBar(), { key: 'ArrowDown' });
    expect(shownPage()).toBe('page e');
    fireEvent.keyDown(rowBar(), { key: 'ArrowDown' });
    expect(selectedTitle(rowBar())).toBe('d');
  });

  it('through the store, clicks select by row and column and follow other senders', () => {
    const p = props();
    const spec = pageSpecOf(p)!;
    const store = new PageSelectionStore();
    const scope: PageScope = { store, instanceKey: '', token: 't', specs: new Map([['w', spec]]) };
    draw(p, scope);
    fireEvent.click(within(columnBar()).getByText('c'));
    fireEvent.click(within(rowBar()).getByText('d'));
    // (1, 2) names no page: page c stays, both coordinates are stored.
    expect(store.position('', 't', 'w', spec)).toEqual({ shown: 2, row: 1, column: 2 });
    expect(shownPage()).toBe('page c');
    expect(selectedTitle(rowBar())).toBe('d');
    // A sender's page selection moves both bars.
    act(() => store.select('', 't', 'w', spec, 1, 'page'));
    expect(shownPage()).toBe('page b');
    expect(selectedTitle(columnBar())).toBe('b');
    expect(selectedTitle(rowBar())).toBe('a');
  });

  it('without rowBar, a grid draws the one merged bar', () => {
    draw({ tabs: TITLES, pageGrid: { columns: 3 } });
    expect(screen.queryByRole('tablist', { name: 'Rows' })).toBeNull();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(TITLES);
    expect(document.querySelectorAll('[data-tab-bar=""]')).toHaveLength(1);
  });
});
