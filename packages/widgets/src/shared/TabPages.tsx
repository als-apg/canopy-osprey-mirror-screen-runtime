// A tabbed container: a group whose children are its pages, one shown at a
// time, chosen by a row (or column) of tab headers. A group renders as one
// when its props name the pages (`tabs`, the page titles in child order);
// which page shows is the state of each rendered instance, so two embeds of
// one tabbed screen switch independently. The page shown is reported to the
// screen's live registry, which may also ask for one (TabView below): the page
// a reopened screen showed.

import {
  Children,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { LiveNodeContext, useLiveTab } from '../record/liveRegistry.js';
import type { LiveRegistry } from '../record/liveRegistry.js';

/** The page titles of a group's `tabs` prop: a non-empty list of strings, else undefined. */
export function tabTitles(props: Readonly<Record<string, unknown>>): string[] | undefined {
  const tabs = props.tabs;
  return Array.isArray(tabs) && tabs.length > 0 && tabs.every((t) => typeof t === 'string')
    ? (tabs as string[])
    : undefined;
}

/**
 * The pages a host asks for, by the container's widget key: optional on its
 * live registry, as `tabView`. A container takes its page once, when it mounts
 * or when a new one is asked for.
 */
interface TabView {
  peek(key: string): number | undefined;
  take(key: string): number | undefined;
  /** Calls `listener` whenever pages are asked for; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
}

/**
 * Which of `count` pages shows, and the setter: first the page the host asks
 * for, else `first`; later, each page it asks for while mounted. An index with
 * no page is ignored.
 */
function useActivePage(count: number, first: number) {
  const node = useContext(LiveNodeContext);
  const view = (node?.registry as (LiveRegistry & { tabView?: TabView }) | undefined)?.tabView;
  const key = node?.key;
  const [active, setActive] = useState(() => {
    const asked = view && key !== undefined ? view.peek(key) : undefined;
    return asked !== undefined && asked >= 0 && asked < count
      ? asked
      : Math.max(0, Math.min(first, count - 1));
  });
  useLayoutEffect(() => {
    if (view === undefined || key === undefined) return;
    const apply = () => {
      const asked = view.take(key);
      if (asked !== undefined && asked >= 0 && asked < count) setActive(asked);
    };
    apply();
    return view.subscribe(apply);
  }, [view, key, count]);
  return [active, setActive] as const;
}

const DEFAULT_TAB_HEIGHT = 30;
const DEFAULT_TAB_SPACING = 2;
const HEADER_COLOR = '#d9d9d9';
const SELECTED_BAR = 3;
/** The edge of a tab button and of the body beside fixed-size buttons. */
const BUTTON_EDGE = '#b5b5b5';
/** The size of each of the two scroll arrows of a bar whose headers overflow it. */
const ARROW = 16;

/**
 * Whether the headers run past the bar (`el`'s content longer than its box
 * along the bar), measured again whenever the bar or the titles change size.
 */
function useOverflow(el: HTMLElement | null, vertical: boolean, titles: string[]): boolean {
  const [overflow, setOverflow] = useState(false);
  const key = titles.join('\u0000');
  useLayoutEffect(() => {
    if (el === null) return;
    const measure = () =>
      setOverflow(
        vertical ? el.scrollHeight > el.clientHeight + 1 : el.scrollWidth > el.clientWidth + 1
      );
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    for (const child of Array.from(el.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [el, vertical, key]);
  return overflow;
}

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
 * `activeTab` is the page shown first, unless the host asks for another. A
 * child list that does not match the titles one to one is drawn whole, as a
 * plain group draws it.
 *
 * The pages are placed by their own geometry (a converter puts each at the
 * body); the header bar is drawn above them, so a page never covers it.
 * Headers longer than the bar scroll, as a Qt tab bar does: two arrows at its
 * end scroll it a whole tab at a time, the wheel or a swipe scrolls it, the
 * arrow keys (and Home, End) move to the next tab, and the selected header is
 * scrolled into view.
 *
 * With `tabWidth` the headers are buttons of `tabWidth` x `tabHeight`, text
 * not turned, `tabSpacing` (default 2) apart, the selected one in
 * `selectedColor`, the others in `deselectedColor` (Phoebus navigation tabs);
 * a vertical column of them is `tabWidth` wide. A button with an empty title
 * keeps its place and is not drawn. A bar 0 px across (`tabHeight: 0`, or a
 * column of 0 px buttons: a Qt stacked widget) is not drawn at all.
 */
export function TabPages({ titles, width, height, props, children }: TabPagesProps) {
  const pages = Children.toArray(children);
  const first = typeof props.activeTab === 'number' ? Math.trunc(props.activeTab) : 0;
  const [active, setActive] = useActivePage(titles.length, first);
  // The page shown, for the screen's live registry: none while the children
  // are drawn whole.
  useLiveTab(pages.length === titles.length ? active : null);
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

  // The strip in state (to measure it once it is drawn) and in a ref (to scroll it).
  const [strip, setStrip] = useState<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const setStripEl = useCallback((el: HTMLDivElement | null) => {
    stripRef.current = el;
    setStrip(el);
  }, []);
  const overflow = useOverflow(strip, vertical, titles);
  const headers = useRef<(HTMLButtonElement | null)[]>([]);

  // Room after the last header, as a Qt tab bar leaves it: enough that the
  // strip can scroll to the start of the header that shows the last one
  // whole, so the strip always starts at a header and none is cut there.
  const tailRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const tail = tailRef.current;
    if (strip === null || tail === null) return;
    const all = headers.current.filter((h): h is HTMLButtonElement => h !== null);
    const last = all[all.length - 1];
    if (last === undefined) return;
    const startOf = (h: HTMLElement) =>
      vertical ? h.offsetTop - strip.offsetTop : h.offsetLeft - strip.offsetLeft;
    const end = startOf(last) + (vertical ? last.offsetHeight : last.offsetWidth);
    const view = vertical ? strip.clientHeight : strip.clientWidth;
    const from = all.map(startOf).find((start) => start >= end - view - 0.5) ?? end - view;
    tail.style.flexBasis = `${Math.max(0, Math.ceil(from + view - end))}px`;
  }, [strip, overflow, vertical, titles, width, height]);

  // The selected header in view: scroll the strip just enough to show it,
  // to a header's start, so the first header in view is never cut.
  useEffect(() => {
    const strip = stripRef.current;
    const header = headers.current[active];
    if (strip === null || !header) return;
    const startOf = (h: HTMLElement) =>
      vertical ? h.offsetTop - strip.offsetTop : h.offsetLeft - strip.offsetLeft;
    const start = startOf(header);
    const length = vertical ? header.offsetHeight : header.offsetWidth;
    const view = vertical ? strip.clientHeight : strip.clientWidth;
    const at = vertical ? strip.scrollTop : strip.scrollLeft;
    let to: number | undefined;
    if (start < at) to = start;
    else if (start + length > at + view) {
      const least = start + length - view;
      to = headers.current
        .filter((h): h is HTMLButtonElement => h !== null)
        .map(startOf)
        .find((s) => s >= least - 0.5);
      to ??= least;
    }
    if (to === undefined) return;
    if (vertical) strip.scrollTop = to;
    else strip.scrollLeft = to;
  }, [active, vertical, overflow]);

  /**
   * Scroll the strip back (-1) or forward (+1) by one whole tab, as a Qt tab
   * bar does: the previous or next header starts the strip, so the first
   * header in view is never cut.
   */
  const scrollBy = useCallback(
    (direction: -1 | 1) => {
      const strip = stripRef.current;
      if (strip === null) return;
      const at = vertical ? strip.scrollTop : strip.scrollLeft;
      const starts = headers.current
        .filter((h): h is HTMLButtonElement => h !== null)
        .map((h) => (vertical ? h.offsetTop - strip.offsetTop : h.offsetLeft - strip.offsetLeft));
      const target =
        direction > 0
          ? starts.find((start) => start > at + 0.5)
          : starts.filter((start) => start < at - 0.5).pop();
      if (target === undefined) return;
      if (vertical) strip.scrollTop = target;
      else strip.scrollLeft = target;
    },
    [vertical]
  );

  const select = (index: number) => {
    const next = Math.max(0, Math.min(index, titles.length - 1));
    setActive(next);
    // The strip scrolls the header into view itself, to a whole header.
    headers.current[next]?.focus({ preventScroll: true });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const back = vertical ? 'ArrowUp' : 'ArrowLeft';
    const forward = vertical ? 'ArrowDown' : 'ArrowRight';
    if (event.key === back) select(active - 1);
    else if (event.key === forward) select(active + 1);
    else if (event.key === 'Home') select(0);
    else if (event.key === 'End') select(titles.length - 1);
    else return;
    event.preventDefault();
  };

  const arrow = (direction: -1 | 1): CSSProperties => ({
    flex: '0 0 auto',
    ...(vertical ? { width: band, height: ARROW } : { width: ARROW, height: band }),
    padding: 0,
    margin: 0,
    border: `1px solid ${BUTTON_EDGE}`,
    backgroundColor: HEADER_COLOR,
    color: '#000000',
    fontSize: 10,
    lineHeight: 1,
    cursor: 'pointer',
    transform: vertical ? 'rotate(90deg)' : undefined,
    // Both after the headers, back then forward, as on a Qt tab bar.
    order: direction > 0 ? 2 : 1,
  });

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
          // A stack with no header band (a Qt stacked widget) has no edge.
          border: buttons ? `1px solid ${BUTTON_EDGE}` : band > 0 ? '1px solid #ffffff' : 'none',
          borderRadius: buttons ? 2 : undefined,
          backgroundColor: background ?? 'transparent',
        }}
      />
      {pages.length === titles.length ? pages[active] : pages}
      {/* A bar with no extent (a Qt stacked widget) is not drawn: it takes no
          focus and no keys, and its pages switch only as the screen says. */}
      {band > 0 && (
        <div
          data-tab-bar=""
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            // Above the pages: page content never covers the headers.
            zIndex: 1,
            display: 'flex',
            flexDirection: vertical ? 'column' : 'row',
            ...(vertical ? { width: band, height } : { height: band, width }),
            pointerEvents: 'auto',
          }}
        >
          <div
            ref={setStripEl}
            role="tablist"
            aria-orientation={vertical ? 'vertical' : 'horizontal'}
            onKeyDown={onKeyDown}
            className="canopy-tab-strip"
            style={{
              flex: '1 1 auto',
              ...(vertical ? { width: band } : { height: band }),
              minWidth: 0,
              minHeight: 0,
              display: 'flex',
              flexDirection: vertical ? 'column' : 'row',
              gap: spacing,
              // Scrolls along the bar, with no scrollbar of its own.
              ...(vertical
                ? { overflowX: 'hidden', overflowY: 'auto' }
                : { overflowX: 'auto', overflowY: 'hidden' }),
              scrollbarWidth: 'none',
            }}
          >
            {titles.map((title, index) => {
              const selected = index === active;
              return (
                <button
                  key={index}
                  ref={(el) => {
                    headers.current[index] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActive(index)}
                  style={header(title, selected)}
                >
                  {title}
                </button>
              );
            })}
            {overflow && <div ref={tailRef} aria-hidden style={{ flex: '0 0 0px' }} />}
          </div>
          {overflow && (
            <>
              <button
                type="button"
                aria-label="Scroll tabs back"
                onClick={() => scrollBy(-1)}
                style={arrow(-1)}
              >
                {'\u25C0'}
              </button>
              <button
                type="button"
                aria-label="Scroll tabs forward"
                onClick={() => scrollBy(1)}
                style={arrow(1)}
              >
                {'\u25B6'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
