// caDoubleTabWidget: a paged container with a column bar and a row bar.

import { Children, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { useLiveTab } from '../record/liveRegistry.js';
import { openPosition, selectedPosition } from './pageSelection.js';
import type { PageAxis, PageSpec } from './pageSelection.js';
import { styleProp } from './styleProp.js';
import { useStoredPosition, DEFAULT_TAB_HEIGHT, SELECTED_BAR } from './tabPageParts.js';
import type { TabPagesProps } from './tabPageParts.js';

/** caDoubleTabWidget's row buttons (cadoubletabwidget.cpp setFont): a rounded grey gradient. */
const ROW_BUTTON_EDGE = '#8f8f91';

const ROW_BUTTON_FILL = 'linear-gradient(to bottom, #f6f7fa, #dadbde)';

/** A checked row button, and the column tabs (`QTabBar::tab`), are magenta in caQtDM. */
const DOUBLE_TAB_MAGENTA = 'rgb(255, 0, 255)';

/** Qt's top-level layout margin and spacing (`QStyle::PM_Layout*`): 9 and 6 px. */
export const DOUBLE_TAB_MARGIN = 9;

export const DOUBLE_TAB_SPACING = 6;

/** The page index line under the body (`tableIndex`, a QLineEdit at the default font). */
export const DOUBLE_TAB_INDEX_HEIGHT = 22;

/** A page that brings no style sheet of its own is filled rgb(255, 255, 200) (cadoubletabwidget.cpp:231-232). */
const DOUBLE_TAB_PAGE_FILL = '#ffffc8';

/**
 * The text of caDoubleTabWidget's index line (`setCurrentIndex`, `setRow`,
 * `setCol`): `Page_<row>_<column>` while a page stands at the selected row and
 * column, else `empty`.
 */
export function doubleTabIndexText(
  position: { row: number; column: number },
  pages: number,
  columns: number
): string {
  const { row, column } = position;
  const exists = row >= 0 && column >= 0 && column < columns && row * columns + column < pages;
  return exists ? `Page_${row}_${column}` : 'empty';
}

/**
 * A `pageGrid` container with `rowBar`: caDoubleTabWidget's two bars in place
 * of the merged one (cadoubletabwidget.cpp:59-62). A horizontal bar across the
 * top, one tab per column, selects the column; a vertical column of buttons at
 * the left, one per row and stacked from the top, selects the row; the body
 * takes the rest. Column tab c is titled by the page at (0, c) and row button
 * r by `pageGrid.rowTitles[r]`, else by the page at (r, 0). A click sets that
 * coordinate and keeps the other,
 * as a selection with `axis` `column` or `row` does: the page at (row, column)
 * shows when there is one, else the page shown stays as it was, while the
 * clicked tab is marked selected all the same (as caQtDM's bars mark it).
 *
 * The tabs of the column bar share its width (`setExpanding(true)`); the row
 * buttons are as wide as their longest title, and as high as the column bar.
 *
 * As caQtDM's grid layout lays them out: 9 px margins and 6 px spacing; the
 * body a plain 1 px panel (QStackedWidget, QFrame::Panel) filled with the
 * page colour; under it the index line (`tableIndex`), which shows
 * `Page_<row>_<column>` or `empty`. Under the widget's style sheet every
 * column tab is magenta (`QTabBar::tab`, no `:selected` rule), as is the
 * checked row button; the other row buttons are a grey gradient with their
 * text at the left. The selected column keeps a black underline.
 */
export function TwoBarPages({
  titles,
  width,
  height,
  props,
  children,
  nodeId,
  spec,
}: TabPagesProps & { spec: PageSpec & { columns: number } }) {
  const pages = Children.toArray(children);
  const [own, setOwn] = useState(() => openPosition(spec));
  const stored = useStoredPosition(nodeId);
  const position = stored?.position ?? own;
  // The page shown, for the screen's live registry: none while the children
  // are drawn whole.
  useLiveTab(pages.length === titles.length ? position.shown : null);
  const select =
    stored?.select ??
    ((index: number, axis: PageAxis) => setOwn((at) => selectedPosition(at, spec, index, axis)));

  const { columns } = spec;
  const rows = Math.ceil(titles.length / columns);
  const columnTitles = Array.from({ length: columns }, (_, c) => titles[c] ?? '');
  // `pageGrid.rowTitles` names the row buttons apart from the pages
  // (caDoubleTabWidget's itemsVertical); a row it does not name takes page (r, 0).
  const grid = props.pageGrid;
  const named =
    typeof grid === 'object' &&
    grid !== null &&
    Array.isArray((grid as Record<string, unknown>).rowTitles)
      ? ((grid as Record<string, unknown>).rowTitles as unknown[])
      : [];
  const rowTitles = Array.from({ length: rows }, (_, r) => {
    const title = named[r];
    return typeof title === 'string' ? title : (titles[r * columns] ?? '');
  });
  const band =
    typeof props.tabHeight === 'number' ? Math.max(0, props.tabHeight) : DEFAULT_TAB_HEIGHT;
  const fontSize = typeof props.fontSize === 'number' ? props.fontSize : undefined;
  const background = styleProp(props.backgroundColor);
  const foreground = styleProp(props.foregroundColor) ?? '#000000';
  const selectedColor = styleProp(props.selectedColor);
  const deselectedColor = styleProp(props.deselectedColor);

  const columnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (axis: 'row' | 'column', index: number) => {
    const last = (axis === 'row' ? rows : columns) - 1;
    const next = Math.max(0, Math.min(index, last));
    select(next, axis);
    (axis === 'row' ? rowRefs : columnRefs).current[next]?.focus({ preventScroll: true });
  };
  const onKeys = (event: KeyboardEvent<HTMLDivElement>, axis: 'row' | 'column') => {
    const at = axis === 'row' ? position.row : position.column;
    const back = axis === 'row' ? 'ArrowUp' : 'ArrowLeft';
    const forward = axis === 'row' ? 'ArrowDown' : 'ArrowRight';
    if (event.key === back) move(axis, at - 1);
    else if (event.key === forward) move(axis, at + 1);
    else if (event.key === 'Home') move(axis, 0);
    else if (event.key === 'End') move(axis, (axis === 'row' ? rows : columns) - 1);
    else return;
    event.preventDefault();
  };

  const columnTab = (selected: boolean): CSSProperties => ({
    flex: '1 1 0',
    minWidth: 0,
    height: band,
    padding: '0 2px',
    border: 'none',
    margin: 0,
    fontSize,
    color: foreground,
    backgroundColor: selected
      ? (selectedColor ?? DOUBLE_TAB_MAGENTA)
      : (deselectedColor ?? DOUBLE_TAB_MAGENTA),
    boxShadow: selected ? `inset 0 -${SELECTED_BAR}px 0 #000000` : 'none',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    cursor: 'pointer',
  });
  // caQtDM's look (`rowButtonLook: 'qt'`): the style sheet's `text-align:
  // left; padding-left: <itemsVerticalPadding>` (cadoubletabwidget.cpp:415),
  // the padding 0 when the property is not set (:393), which the converter
  // does not carry. Other sources centre the title, as a push button does.
  const qtRowButtons = props.rowButtonLook === 'qt';
  const rowButton = (selected: boolean): CSSProperties => ({
    flex: '0 0 auto',
    height: band,
    boxSizing: 'border-box',
    padding: 0,
    margin: 0,
    border: `2px solid ${ROW_BUTTON_EDGE}`,
    borderRadius: 6,
    fontSize,
    color: foreground,
    background: selected ? (selectedColor ?? DOUBLE_TAB_MAGENTA) : ROW_BUTTON_FILL,
    textAlign: qtRowButtons ? 'left' : 'center',
    // A QPushButton draws its text as given (cadoubletabwidget.cpp:294): the
    // spaces of a title such as "  0  " stay, and it never wraps.
    whiteSpace: 'pre',
    cursor: 'pointer',
  });

  return (
    <div style={{ position: 'relative', width, height }} data-tab-pages="" data-row-bar="">
      {/* The grid of caQtDM's layout: column bar at (0, 1), row buttons at
          (1, 0), body at (1, 1). It sets no stacking order of its own, so the
          pages (after it) cover the body and the bars (z-index 1) cover them. */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width,
          height,
          boxSizing: 'border-box',
          padding: DOUBLE_TAB_MARGIN,
          display: 'grid',
          gridTemplateColumns: 'max-content minmax(0, 1fr)',
          gridTemplateRows: `${band}px minmax(0, 1fr) ${DOUBLE_TAB_INDEX_HEIGHT}px`,
          columnGap: DOUBLE_TAB_SPACING,
          rowGap: DOUBLE_TAB_SPACING,
          pointerEvents: 'none',
        }}
      >
        <div
          role="tablist"
          aria-orientation="horizontal"
          aria-label="Columns"
          data-tab-bar="column"
          onKeyDown={(event) => onKeys(event, 'column')}
          style={{
            gridColumn: 2,
            gridRow: 1,
            position: 'relative',
            zIndex: 1,
            display: 'flex',
            flexDirection: 'row',
            gap: 0,
            minWidth: 0,
            overflow: 'hidden',
            pointerEvents: 'auto',
          }}
        >
          {columnTitles.map((title, c) => {
            const selected = c === position.column;
            return (
              <button
                key={c}
                ref={(el) => {
                  columnRefs.current[c] = el;
                }}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => select(c, 'column')}
                style={columnTab(selected)}
              >
                {title}
              </button>
            );
          })}
        </div>
        <div
          role="tablist"
          aria-orientation="vertical"
          aria-label="Rows"
          data-tab-bar="row"
          onKeyDown={(event) => onKeys(event, 'row')}
          style={{
            gridColumn: 1,
            gridRow: 2,
            position: 'relative',
            zIndex: 1,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            overflow: 'hidden',
            pointerEvents: 'auto',
          }}
        >
          {rowTitles.map((title, r) => {
            const selected = r === position.row;
            return (
              <button
                key={r}
                ref={(el) => {
                  rowRefs.current[r] = el;
                }}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => select(r, 'row')}
                style={rowButton(selected)}
              >
                {title}
              </button>
            );
          })}
        </div>
        <div
          aria-hidden
          data-tab-body=""
          style={{
            gridColumn: 2,
            gridRow: 2,
            position: 'relative',
            boxSizing: 'border-box',
            // QStackedWidget with QFrame::Panel, Plain: one line in the
            // window text colour round the page.
            border: '1px solid #000000',
            backgroundColor: background ?? DOUBLE_TAB_PAGE_FILL,
          }}
        />
        <div
          data-tab-index=""
          style={{
            gridColumn: 2,
            gridRow: 3,
            boxSizing: 'border-box',
            minWidth: 0,
            display: 'flex',
            alignItems: 'center',
            padding: '0 3px',
            border: '1px solid #a0a0a0',
            borderRadius: 2,
            backgroundColor: '#ffffff',
            color: '#000000',
            fontSize,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
          }}
        >
          {doubleTabIndexText(position, titles.length, columns)}
        </div>
      </div>
      {pages.length === titles.length ? pages[position.shown] : pages}
    </div>
  );
}
