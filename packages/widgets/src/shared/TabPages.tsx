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
const HEADER_COLOR = '#d9d9d9';
const SELECTED_BAR = 3;

export interface TabPagesProps {
  titles: string[];
  width: number;
  height: number;
  props: Readonly<Record<string, unknown>>;
  children: ReactNode;
}

/**
 * The pages (`children`, one per title, in order) under their headers. The
 * headers take `tabHeight` (default 30) at the top, or at the left with
 * `tabDirection: 'vertical'`; the body takes the rest, in `backgroundColor`.
 * `activeTab` is the page shown first. A child list that does not match the
 * titles one to one is drawn whole, as a plain group draws it.
 */
export function TabPages({ titles, width, height, props, children }: TabPagesProps) {
  const pages = Children.toArray(children);
  const first = typeof props.activeTab === 'number' ? Math.trunc(props.activeTab) : 0;
  const [active, setActive] = useState(Math.max(0, Math.min(first, titles.length - 1)));
  const band =
    typeof props.tabHeight === 'number' ? Math.max(0, props.tabHeight) : DEFAULT_TAB_HEIGHT;
  const vertical = props.tabDirection === 'vertical';
  const fontSize = typeof props.fontSize === 'number' ? props.fontSize : undefined;
  const background =
    typeof props.backgroundColor === 'string' && props.backgroundColor !== ''
      ? props.backgroundColor
      : undefined;
  const foreground =
    typeof props.foregroundColor === 'string' && props.foregroundColor !== ''
      ? props.foregroundColor
      : undefined;
  const body: CSSProperties = vertical
    ? { left: band, top: 0, width: Math.max(0, width - band), height }
    : { left: 0, top: band, width, height: Math.max(0, height - band) };

  return (
    <div style={{ position: 'relative', width, height }} data-tab-pages="">
      <div
        aria-hidden
        style={{
          position: 'absolute',
          ...body,
          boxSizing: 'border-box',
          border: '1px solid #ffffff',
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
          gap: 2,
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
              style={{
                flex: '0 0 auto',
                ...(vertical
                  ? { width: band, writingMode: 'vertical-rl', transform: 'rotate(180deg)' }
                  : { height: band }),
                padding: vertical ? '10px 0' : '0 10px',
                border: 'none',
                margin: 0,
                fontSize,
                color: foreground ?? '#000000',
                backgroundColor: selected ? (background ?? '#ffffff') : HEADER_COLOR,
                boxShadow: selected
                  ? vertical
                    ? `inset -${SELECTED_BAR}px 0 0 #000000`
                    : `inset 0 -${SELECTED_BAR}px 0 #000000`
                  : 'none',
                whiteSpace: 'nowrap',
                cursor: 'pointer',
              }}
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
