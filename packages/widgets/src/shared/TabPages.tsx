// A tabbed container: a group whose children are its pages, one shown at a
// time, chosen by a row (or column) of tab headers. A group renders as one
// when its props name the pages (`tabs`, the page titles in child order);
// which page shows is the state of each rendered instance, so two embeds of
// one tabbed screen switch independently.

import { Children, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';

/** The page titles of a group's `tabs` prop: a non-empty list of strings, else undefined. */
export function tabTitles(props: Readonly<Record<string, unknown>>): string[] | undefined {
  const tabs = props.tabs;
  return Array.isArray(tabs) && tabs.length > 0 && tabs.every((t) => typeof t === 'string')
    ? (tabs as string[])
    : undefined;
}

const DEFAULT_TAB_HEIGHT = 30;
const DEFAULT_TAB_SPACING = 2;
const HEADER_COLOR = '#d9d9d9';
const SELECTED_BAR = 3;
/** The edge of a tab button and of the body beside fixed-size buttons. */
const BUTTON_EDGE = '#b5b5b5';

export interface TabPagesProps {
  titles: string[];
  width: number;
  height: number;
  props: Readonly<Record<string, unknown>>;
  children: ReactNode;
}

/** A non-empty string prop, else undefined. */
function colorProp(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * The pages (`children`, one per title, in order) under their headers. The
 * headers take `tabHeight` (default 30) at the top, or at the left with
 * `tabDirection: 'vertical'`; the body takes the rest, in `backgroundColor`.
 * `activeTab` is the page shown first. A child list that does not match the
 * titles one to one is drawn whole, as a plain group draws it.
 *
 * With `tabWidth` the headers are buttons of `tabWidth` x `tabHeight`, text
 * not turned, `tabSpacing` (default 2) apart, the selected one in
 * `selectedColor`, the others in `deselectedColor` (Phoebus navigation tabs);
 * a vertical column of them is `tabWidth` wide. A button with an empty title
 * keeps its place and is not drawn.
 */
export function TabPages({ titles, width, height, props, children }: TabPagesProps) {
  const pages = Children.toArray(children);
  const first = typeof props.activeTab === 'number' ? Math.trunc(props.activeTab) : 0;
  const [active, setActive] = useState(Math.max(0, Math.min(first, titles.length - 1)));
  const tabHeight =
    typeof props.tabHeight === 'number' ? Math.max(0, props.tabHeight) : DEFAULT_TAB_HEIGHT;
  const tabWidth = typeof props.tabWidth === 'number' ? Math.max(0, props.tabWidth) : undefined;
  const buttons = tabWidth !== undefined;
  const vertical = props.tabDirection === 'vertical';
  const band = buttons && vertical ? tabWidth : tabHeight;
  const spacing = buttons
    ? typeof props.tabSpacing === 'number'
      ? Math.max(0, props.tabSpacing)
      : DEFAULT_TAB_SPACING
    : 2;
  const fontSize = typeof props.fontSize === 'number' ? props.fontSize : undefined;
  const background = colorProp(props.backgroundColor);
  const foreground = colorProp(props.foregroundColor);
  const selectedColor = colorProp(props.selectedColor);
  const deselectedColor = colorProp(props.deselectedColor);
  const body: CSSProperties = vertical
    ? { left: band, top: 0, width: Math.max(0, width - band), height }
    : { left: 0, top: band, width, height: Math.max(0, height - band) };

  const header = (title: string, selected: boolean): CSSProperties => {
    const fill = selected
      ? (selectedColor ?? background ?? '#ffffff')
      : (deselectedColor ?? HEADER_COLOR);
    if (buttons) {
      return {
        flex: '0 0 auto',
        width: tabWidth,
        height: tabHeight,
        boxSizing: 'border-box',
        padding: 0,
        margin: 0,
        border: `1px solid ${BUTTON_EDGE}`,
        borderRadius: vertical ? '3px 0 0 3px' : '3px 3px 0 0',
        fontSize,
        color: foreground ?? '#000000',
        backgroundColor: fill,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        cursor: 'pointer',
        visibility: title === '' ? 'hidden' : undefined,
      };
    }
    return {
      flex: '0 0 auto',
      ...(vertical
        ? { width: band, writingMode: 'vertical-rl', transform: 'rotate(180deg)' }
        : { height: band }),
      padding: vertical ? '10px 0' : '0 10px',
      border: 'none',
      margin: 0,
      fontSize,
      color: foreground ?? '#000000',
      backgroundColor: fill,
      boxShadow: selected
        ? vertical
          ? `inset -${SELECTED_BAR}px 0 0 #000000`
          : `inset 0 -${SELECTED_BAR}px 0 #000000`
        : 'none',
      whiteSpace: 'nowrap',
      cursor: 'pointer',
    };
  };

  return (
    <div style={{ position: 'relative', width, height }} data-tab-pages="">
      <div
        aria-hidden
        style={{
          position: 'absolute',
          ...body,
          boxSizing: 'border-box',
          border: buttons ? `1px solid ${BUTTON_EDGE}` : '1px solid #ffffff',
          borderRadius: buttons ? 2 : undefined,
          backgroundColor: background ?? 'transparent',
        }}
      />
      <div
        role="tablist"
        aria-orientation={vertical ? 'vertical' : 'horizontal'}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          display: 'flex',
          flexDirection: vertical ? 'column' : 'row',
          gap: spacing,
          ...(vertical ? { width: band, height } : { height: band, width }),
          overflow: 'hidden',
          pointerEvents: 'auto',
        }}
      >
        {titles.map((title, index) => {
          const selected = index === active;
          return (
            <button
              key={index}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActive(index)}
              style={header(title, selected)}
            >
              {title}
            </button>
          );
        })}
      </div>
      {pages.length === titles.length ? pages[active] : pages}
    </div>
  );
}
