// caQtDM's caDoubleTabWidget look (cadoubletabwidget.cpp): its grid layout's
// margins and spacing, the page body as a plain panel filled with the page
// colour, the index line under it, and the colours its style sheet gives the
// two bars.

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import {
  DOUBLE_TAB_INDEX_HEIGHT,
  DOUBLE_TAB_MARGIN,
  DOUBLE_TAB_SPACING,
  TabPages,
  doubleTabIndexText,
} from './TabPages.js';

afterEach(cleanup);

const TITLES = ['a', 'b', 'c', 'd', 'e'];
const MAGENTA = 'rgb(255, 0, 255)';

function draw(extra: Record<string, unknown> = {}) {
  return render(
    <TabPages
      titles={TITLES}
      width={250}
      height={250}
      props={{ tabs: TITLES, pageGrid: { columns: 3, rowBar: true }, ...extra }}
      nodeId="w"
    >
      {TITLES.map((t) => (
        <span key={t}>page {t}</span>
      ))}
    </TabPages>
  );
}

const columnBar = () => screen.getByRole('tablist', { name: 'Columns' });
const rowBar = () => screen.getByRole('tablist', { name: 'Rows' });
const body = () => document.querySelector<HTMLElement>('[data-tab-body]')!;
const index = () => document.querySelector<HTMLElement>('[data-tab-index]')!;

describe('caDoubleTabWidget colours', () => {
  it('every column tab is magenta, the selected one too', () => {
    draw();
    for (const tab of within(columnBar()).getAllByRole('tab')) {
      expect(tab.style.backgroundColor).toBe(MAGENTA);
    }
  });

  it('the checked row button is magenta, the others the grey gradient', () => {
    draw();
    const [checked, other] = within(rowBar()).getAllByRole('tab');
    expect(checked!.style.background).toContain('255, 0, 255');
    expect(other!.style.background).toContain('linear-gradient');
  });

  // The style sheet sets `text-align: left; padding-left: <itemsVerticalPadding>`
  // on every row button (cadoubletabwidget.cpp:415), the padding 0 when the
  // property is not set (:393); the converter carries no itemsVerticalPadding.
  it("caQtDM's look: row button text at the left, no padding", () => {
    draw({ rowButtonLook: 'qt' });
    for (const button of within(rowBar()).getAllByRole('tab')) {
      expect(button.style.textAlign).toBe('left');
      expect(button.style.paddingLeft).toBe('0px');
    }
  });

  it('without the look: row button text centred', () => {
    draw();
    for (const button of within(rowBar()).getAllByRole('tab')) {
      expect(button.style.textAlign).toBe('center');
    }
  });

  it('the column tabs abut', () => {
    draw();
    expect(['0', '0px']).toContain(columnBar().style.gap);
  });
});

describe('caDoubleTabWidget layout', () => {
  it('lays out in Qt margins and spacing with a row for the index line', () => {
    draw();
    const grid = body().parentElement!;
    expect(grid.style.padding).toBe(`${DOUBLE_TAB_MARGIN}px`);
    expect(grid.style.rowGap).toBe(`${DOUBLE_TAB_SPACING}px`);
    expect(grid.style.columnGap).toBe(`${DOUBLE_TAB_SPACING}px`);
    expect(grid.style.gridTemplateRows).toBe(`30px minmax(0, 1fr) ${DOUBLE_TAB_INDEX_HEIGHT}px`);
  });

  it('fills the body with the page colour inside a plain black line', () => {
    draw();
    expect(body().style.backgroundColor).toBe('rgb(255, 255, 200)');
    expect(body().style.border).toBe('1px solid rgb(0, 0, 0)');
  });

  it('the index line names the page shown, and empty where none stands', () => {
    draw();
    expect(index().textContent).toBe('Page_0_0');
    fireEvent.click(within(rowBar()).getByText('d'));
    fireEvent.click(within(columnBar()).getByText('b'));
    expect(index().textContent).toBe('Page_1_1');
    fireEvent.click(within(columnBar()).getByText('c'));
    expect(index().textContent).toBe('empty');
  });

  it('index text', () => {
    expect(doubleTabIndexText({ row: 0, column: 2 }, 5, 3)).toBe('Page_0_2');
    expect(doubleTabIndexText({ row: 1, column: 2 }, 5, 3)).toBe('empty');
    expect(doubleTabIndexText({ row: 0, column: 3 }, 5, 3)).toBe('empty');
  });
});

// `pageGrid.rowTitles`: caDoubleTabWidget names its row buttons apart from its
// column tabs (itemsVertical, cadoubletabwidget.cpp), so row 0 need not carry
// page (0, 0)'s title.
describe('caDoubleTabWidget row titles', () => {
  const rowTexts = () =>
    within(rowBar())
      .getAllByRole('tab')
      .map((t) => t.textContent);
  const columnTexts = () =>
    within(columnBar())
      .getAllByRole('tab')
      .map((t) => t.textContent);

  it('titles row button r by rowTitles[r]', () => {
    draw({ pageGrid: { columns: 3, rowBar: true, rowTitles: ['first', 'second'] } });
    expect(rowTexts()).toEqual(['first', 'second']);
    // The column bar keeps the pages' titles.
    expect(columnTexts()).toEqual(['a', 'b', 'c']);
  });

  it('a row past the end of rowTitles takes the title of page (r, 0)', () => {
    draw({ pageGrid: { columns: 3, rowBar: true, rowTitles: ['first'] } });
    expect(rowTexts()).toEqual(['first', 'd']);
  });

  it('absent: page (r, 0) titles each row', () => {
    draw();
    expect(rowTexts()).toEqual(['a', 'd']);
  });

  it('a row button chosen by its title still selects its row', () => {
    draw({ pageGrid: { columns: 3, rowBar: true, rowTitles: ['first', 'second'] } });
    fireEvent.click(within(rowBar()).getByText('second'));
    expect(index().textContent).toBe('Page_1_0');
  });

  // A QPushButton draws its text as given (cadoubletabwidget.cpp:294), so the
  // spaces of an itemsVertical entry such as "  0  " indent the title.
  it('keeps the spaces of a row title', () => {
    draw({
      rowButtonLook: 'qt',
      pageGrid: { columns: 3, rowBar: true, rowTitles: ['  0  ', '1'] },
    });
    const [first] = within(rowBar()).getAllByRole('tab');
    expect(first!.textContent).toBe('  0  ');
    expect(first!.style.whiteSpace).toBe('pre');
  });
});
