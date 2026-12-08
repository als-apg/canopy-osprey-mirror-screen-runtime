// TabStrip is presentational: it takes the tab list, the active key and
// callbacks as props, so these tests drive it with vi.fn() callbacks and
// assert the calls. jsdom has no scrollIntoView, so it is stubbed per test and
// restored afterwards.

import '../test/memoryStorage.js';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TabStrip } from './TabStrip.js';
import type { TabStripTab } from './TabStrip.js';

const TABS: TabStripTab[] = [
  { key: 'ops/main', title: 'Main' },
  { key: 'bts/bpm?SECTOR=3', title: 'BPM' },
  { key: '@trace', title: 'Trace' },
];

const originalScroll = Element.prototype.scrollIntoView;
let scrollSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  scrollSpy = vi.fn();
  Element.prototype.scrollIntoView = scrollSpy as unknown as Element['scrollIntoView'];
});

afterEach(() => {
  cleanup();
  Element.prototype.scrollIntoView = originalScroll;
});

/** The strip's view and content widths in layOut: three 100 px tabs after an 8 px inset. */
const STRIP_VIEW = 150;
const STRIP_CONTENT = 8 + 3 * 100 + 8;

/**
 * Lays the strip out as a browser would: three 100 px tabs from x = 8 in its content, a
 * 150 px view, its scroll position writable.
 */
function layOut(strip: HTMLElement): HTMLElement {
  let scrollLeft = 0;
  Object.defineProperty(strip, 'clientWidth', { configurable: true, value: STRIP_VIEW });
  Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: STRIP_CONTENT });
  Object.defineProperty(strip, 'scrollLeft', {
    configurable: true,
    get: () => scrollLeft,
    set: (value: number) => {
      scrollLeft = value;
    },
  });
  strip.getBoundingClientRect = () => ({ left: 0, width: STRIP_VIEW }) as DOMRect;
  strip.querySelectorAll<HTMLElement>('[role="tab"]').forEach((tab, i) => {
    tab.getBoundingClientRect = () =>
      ({ left: 8 + i * 100 - strip.scrollLeft, width: 100 }) as DOMRect;
  });
  return strip;
}

function renderStrip(activeKey: string | null = 'ops/main', tabs = TABS) {
  const onFocus = vi.fn();
  const onClose = vi.fn();
  const utils = render(
    <TabStrip tabs={tabs} activeKey={activeKey} onFocus={onFocus} onClose={onClose} />
  );
  return { ...utils, onFocus, onClose };
}

function auxClick(el: Element, button: number) {
  fireEvent(el, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button }));
}

describe('TabStrip rendering', () => {
  it('renders one tab per entry with its title, in order', () => {
    renderStrip();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Main', 'BPM', 'Trace']);
    expect(tabs.map((t) => t.getAttribute('data-tab-key'))).toEqual([
      'ops/main',
      'bts/bpm?SECTOR=3',
      '@trace',
    ]);
    expect(screen.getByRole('tablist', { name: 'Open tabs' })).toBeTruthy();
  });

  it('marks only the active tab selected', () => {
    renderStrip('bts/bpm?SECTOR=3');
    const selected = screen
      .getAllByRole('tab')
      .filter((t) => t.getAttribute('aria-selected') === 'true');
    expect(selected).toHaveLength(1);
    expect(selected[0].getAttribute('data-tab-key')).toBe('bts/bpm?SECTOR=3');
    expect(selected[0].className).toContain('tab-strip__tab--active');
  });

  it('renders an empty strip with zero tabs', () => {
    renderStrip(null, []);
    expect(screen.getByRole('tablist')).toBeTruthy();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it('renders a markup title as text', () => {
    const { container } = renderStrip('x/y', [
      { key: 'x/y', title: '<img src=x onerror=alert(1)>' },
    ]);
    expect(screen.getByRole('tab').textContent).toBe('<img src=x onerror=alert(1)>');
    expect(container.querySelector('img')).toBeNull();
  });
});

describe('TabStrip places', () => {
  it('shows a context muted after the title, in its box, and the tooltip it is given', () => {
    renderStrip('ops/main', [
      {
        key: 'gen/qf1',
        title: 'Quadrupole QF1',
        context: 'AR01',
        tooltip: 'Quadrupole QF1\nA › AR01',
      },
      {
        key: 'gen/qf1-3',
        title: 'Quadrupole QF1',
        context: 'AR03',
        tooltip: 'Quadrupole QF1\nA › AR03',
      },
      { key: 'ops/main', title: 'Main', context: null },
    ]);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.querySelector('.tab-strip__title')!.textContent)).toEqual([
      'Quadrupole QF1 AR01',
      'Quadrupole QF1 AR03',
      'Main',
    ]);
    expect(tabs[0]!.querySelector('.tab-strip__title > .tab-strip__context')!.textContent).toBe(
      ' AR01'
    );
    expect(tabs[2]!.querySelector('.tab-strip__context')).toBeNull();
    expect(tabs.map((t) => t.getAttribute('title'))).toEqual([
      'Quadrupole QF1\nA › AR01',
      'Quadrupole QF1\nA › AR03',
      'Main',
    ]);
    expect(screen.getByRole('button', { name: 'Close Quadrupole QF1 AR03' })).toBeTruthy();
  });
});

describe('TabStrip interaction', () => {
  it('focuses a tab on click', () => {
    const { onFocus, onClose } = renderStrip();
    fireEvent.click(screen.getByText('BPM'));
    expect(onFocus).toHaveBeenCalledWith('bts/bpm?SECTOR=3');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes a tab from its close button without focusing it', () => {
    const { onFocus, onClose } = renderStrip();
    fireEvent.click(screen.getByRole('button', { name: 'Close Trace' }));
    expect(onClose).toHaveBeenCalledWith('@trace');
    expect(onFocus).not.toHaveBeenCalled();
  });

  it('closes a tab on middle-click', () => {
    const { onFocus, onClose } = renderStrip();
    auxClick(screen.getAllByRole('tab')[1], 1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith('bts/bpm?SECTOR=3');
    expect(onFocus).not.toHaveBeenCalled();
  });

  it('ignores right-button auxclick', () => {
    const { onClose } = renderStrip();
    auxClick(screen.getAllByRole('tab')[1], 2);
    expect(onClose).not.toHaveBeenCalled();
  });
});

function tabOf(key: string): HTMLElement {
  return screen.getAllByRole('tab').find((t) => t.getAttribute('data-tab-key') === key)!;
}

function tabStops(): string[] {
  return screen
    .getAllByRole('tab')
    .filter((t) => t.tabIndex === 0)
    .map((t) => t.getAttribute('data-tab-key')!);
}

describe('TabStrip keyboard (APG tablist)', () => {
  it('is one tab stop: the active tab, else the first', () => {
    renderStrip('bts/bpm?SECTOR=3');
    expect(tabStops()).toEqual(['bts/bpm?SECTOR=3']);
    cleanup();
    renderStrip(null);
    expect(tabStops()).toEqual(['ops/main']);
  });

  it('ArrowRight / ArrowLeft move focus and the tab stop without activating, wrapping', () => {
    const { onFocus } = renderStrip('ops/main');
    act(() => tabOf('ops/main').focus());
    fireEvent.keyDown(tabOf('ops/main'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tabOf('bts/bpm?SECTOR=3'));
    expect(tabStops()).toEqual(['bts/bpm?SECTOR=3']);
    fireEvent.keyDown(tabOf('bts/bpm?SECTOR=3'), { key: 'ArrowRight' });
    fireEvent.keyDown(tabOf('@trace'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tabOf('ops/main'));
    fireEvent.keyDown(tabOf('ops/main'), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(tabOf('@trace'));
    expect(onFocus).not.toHaveBeenCalled();
  });

  it('Home and End jump to the ends', () => {
    renderStrip('bts/bpm?SECTOR=3');
    fireEvent.keyDown(tabOf('bts/bpm?SECTOR=3'), { key: 'End' });
    expect(document.activeElement).toBe(tabOf('@trace'));
    fireEvent.keyDown(tabOf('@trace'), { key: 'Home' });
    expect(document.activeElement).toBe(tabOf('ops/main'));
  });

  it('Enter and Space activate the focused tab', () => {
    const { onFocus } = renderStrip('ops/main');
    fireEvent.keyDown(tabOf('ops/main'), { key: 'ArrowRight' });
    fireEvent.keyDown(tabOf('bts/bpm?SECTOR=3'), { key: 'Enter' });
    expect(onFocus).toHaveBeenCalledExactlyOnceWith('bts/bpm?SECTOR=3');
    fireEvent.keyDown(tabOf('@trace'), { key: ' ' });
    expect(onFocus).toHaveBeenLastCalledWith('@trace');
  });

  it('Delete closes the focused tab and focus moves to its right neighbour', () => {
    const { onClose, onFocus, rerender } = renderStrip('ops/main');
    act(() => tabOf('bts/bpm?SECTOR=3').focus());
    fireEvent.keyDown(tabOf('bts/bpm?SECTOR=3'), { key: 'Delete' });
    expect(onClose).toHaveBeenCalledExactlyOnceWith('bts/bpm?SECTOR=3');
    rerender(
      <TabStrip
        tabs={TABS.filter((t) => t.key !== 'bts/bpm?SECTOR=3')}
        activeKey="ops/main"
        onFocus={onFocus}
        onClose={onClose}
      />
    );
    expect(document.activeElement).toBe(tabOf('@trace'));
    expect(tabStops()).toEqual(['@trace']);
    expect(onFocus).not.toHaveBeenCalled();
  });

  it('Backspace on the last tab moves focus to its left neighbour', () => {
    const { onClose, onFocus, rerender } = renderStrip('ops/main');
    act(() => tabOf('@trace').focus());
    fireEvent.keyDown(tabOf('@trace'), { key: 'Backspace' });
    expect(onClose).toHaveBeenCalledExactlyOnceWith('@trace');
    rerender(
      <TabStrip tabs={TABS.slice(0, 2)} activeKey="ops/main" onFocus={onFocus} onClose={onClose} />
    );
    expect(document.activeElement).toBe(tabOf('bts/bpm?SECTOR=3'));
  });

  it("the focusable tab's close button is reachable; Enter on it does not activate", () => {
    const { onClose, onFocus } = renderStrip('ops/main');
    const closeMain = screen.getByRole('button', { name: 'Close Main' });
    const closeBpm = screen.getByRole('button', { name: 'Close BPM' });
    expect(closeMain.tabIndex).toBe(0);
    expect(closeBpm.tabIndex).toBe(-1);
    fireEvent.keyDown(tabOf('ops/main'), { key: 'ArrowRight' });
    expect(closeBpm.tabIndex).toBe(0);
    expect(closeMain.tabIndex).toBe(-1);
    fireEvent.keyDown(closeBpm, { key: 'Enter' });
    fireEvent.keyDown(closeBpm, { key: 'Delete' });
    expect(onFocus).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closing a tab from its focused close button moves focus to the neighbour', () => {
    const { onClose, onFocus, rerender } = renderStrip('ops/main');
    const closeMain = screen.getByRole('button', { name: 'Close Main' });
    act(() => closeMain.focus());
    fireEvent.click(closeMain);
    expect(onClose).toHaveBeenCalledExactlyOnceWith('ops/main');
    rerender(
      <TabStrip
        tabs={TABS.slice(1)}
        activeKey="bts/bpm?SECTOR=3"
        onFocus={onFocus}
        onClose={onClose}
      />
    );
    expect(document.activeElement).toBe(tabOf('bts/bpm?SECTOR=3'));
  });

  it('a tab that gets focus is scrolled into view, the strip alone', () => {
    renderStrip('ops/main');
    const strip = layOut(screen.getByRole('tablist'));
    fireEvent.keyDown(tabOf('ops/main'), { key: 'End' });
    expect(document.activeElement?.getAttribute('data-tab-key')).toBe('@trace');
    // The last tab: the strip's very end, its right flare's room in view.
    expect(strip.scrollLeft).toBe(STRIP_CONTENT - STRIP_VIEW);
    fireEvent.keyDown(tabOf('@trace'), { key: 'Home' });
    expect(strip.scrollLeft).toBe(0);
    expect(scrollSpy).not.toHaveBeenCalled();
  });
});

describe('TabStrip overflow fades', () => {
  function geometry(el: HTMLElement, scrollWidth: number, clientWidth: number, scrollLeft: number) {
    Object.defineProperty(el, 'scrollWidth', { value: scrollWidth, configurable: true });
    Object.defineProperty(el, 'clientWidth', { value: clientWidth, configurable: true });
    Object.defineProperty(el, 'scrollLeft', {
      value: scrollLeft,
      configurable: true,
      writable: true,
    });
    fireEvent.scroll(el);
  }

  it('fades the edge that hides tabs, following the scroll position', () => {
    renderStrip();
    const strip = screen.getByRole('tablist');
    geometry(strip, 600, 200, 0);
    expect(strip.className).toContain('tab-strip--fade-end');
    expect(strip.className).not.toContain('tab-strip--fade-start');
    geometry(strip, 600, 200, 200);
    expect(strip.className).toContain('tab-strip--fade-start');
    expect(strip.className).toContain('tab-strip--fade-end');
    geometry(strip, 600, 200, 400);
    expect(strip.className).toContain('tab-strip--fade-start');
    expect(strip.className).not.toContain('tab-strip--fade-end');
  });

  it('shows no fade when every tab fits', () => {
    renderStrip();
    const strip = screen.getByRole('tablist');
    geometry(strip, 200, 200, 0);
    expect(strip.className).not.toMatch(/tab-strip--fade/);
  });
});

describe('TabStrip scrolling', () => {
  it('scrolls the active tab into view with its flares, never the page', () => {
    const { rerender, onFocus, onClose } = renderStrip('ops/main');
    const strip = layOut(screen.getByRole('tablist'));
    const show = (key: string) =>
      rerender(<TabStrip tabs={TABS} activeKey={key} onFocus={onFocus} onClose={onClose} />);
    show('@trace');
    expect(strip.scrollLeft).toBe(STRIP_CONTENT - STRIP_VIEW);
    // The middle tab, 108..208, with 8 px each side: its right flare ends at 216.
    strip.scrollLeft = 0;
    show('bts/bpm?SECTOR=3');
    expect(strip.scrollLeft).toBe(216 - STRIP_VIEW);
    // The first tab: back to the very start, the inset before it in view.
    show('ops/main');
    expect(strip.scrollLeft).toBe(0);
    expect(scrollSpy).not.toHaveBeenCalled();
  });
});

describe('TabStrip wheel', () => {
  it('a vertical wheel over an overflowing strip scrolls it sideways', () => {
    renderStrip();
    const list = screen.getByRole('tablist');
    Object.defineProperty(list, 'clientWidth', { configurable: true, value: 100 });
    Object.defineProperty(list, 'scrollWidth', { configurable: true, value: 300 });
    const wheel = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true });
    list.dispatchEvent(wheel);
    expect(list.scrollLeft).toBe(40);
    expect(wheel.defaultPrevented).toBe(true);
    // Nothing to scroll: the page keeps the wheel.
    Object.defineProperty(list, 'scrollWidth', { configurable: true, value: 100 });
    const free = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true });
    list.dispatchEvent(free);
    expect(free.defaultPrevented).toBe(false);
  });
});

describe('TabStrip.css and the strip row', () => {
  const require = createRequire(import.meta.url);
  const read = (file: string) =>
    readFileSync(require.resolve(file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const strip = read('./TabStrip.css');
  const row = read('./workspace.css');
  /** The declarations of the first rule whose selector is exactly `selector` in `css`. */
  function body(css: string, selector: string): string {
    for (const rule of css.split('}')) {
      const [head, decls = ''] = rule.split('{');
      if (head!.trim() === selector) return decls;
    }
    return '';
  }

  it('the row is bar-h with its line, the tabs on its bottom edge', () => {
    for (const [css, selector] of [
      [strip, '.tab-strip'],
      [row, '.workspace__strip'],
    ] as const) {
      expect(body(css, selector)).toMatch(/--canopy-tab-row-h\s*:\s*var\(--canopy-bar-h\)/);
      expect(body(css, selector)).toMatch(/block-size\s*:\s*var\(--canopy-tab-row-h\)/);
    }
    // One line along the whole row, under the tabs, the Save view, the badge and the ☰: the
    // row draws it, the strip draws none of its own.
    const line = /box-shadow\s*:\s*inset 0 -1px 0 var\(--canopy-border\)/;
    expect(body(row, '.workspace__strip')).toMatch(/background\s*:\s*var\(--canopy-bg-panel\)/);
    expect(body(row, '.workspace__strip')).toMatch(line);
    expect(body(strip, '.tab-strip')).toMatch(/background\s*:\s*transparent/);
    expect(body(strip, '.tab-strip')).not.toMatch(/box-shadow|border-bottom/);
    expect(strip).not.toMatch(/border-left\s*:/);
    // The items after the tabs sit centred on the tabs' band; 0.5rem free at the row's end.
    expect(body(row, '.workspace__strip > :not(.tab-strip)')).toMatch(/margin-top\s*:\s*0\.25rem/);
    expect(body(row, '.workspace__strip')).toMatch(/padding-inline-end\s*:\s*0\.5rem/);
    expect(body(strip, '.tab-strip')).toMatch(/align-items\s*:\s*flex-end/);
    expect(body(strip, '.tab-strip')).toMatch(/scrollbar-width\s*:\s*none/);
    expect(body(strip, '.tab-strip__tab')).toMatch(/block-size\s*:\s*var\(--canopy-tab-h\)/);
    expect(body(strip, '.tab-strip__tab')).toMatch(/padding\s*:\s*0 0\.375rem 0 0\.75rem/);
  });

  it('every tab is drawn alike: the strip keeps 0.5rem before the first tab for its flare', () => {
    expect(body(strip, '.tab-strip')).toMatch(/padding\s*:\s*0 0\.5rem;/);
    expect(strip).not.toMatch(/:first-child/);
  });

  it('the title has its own unitless line height, so no descender is cut', () => {
    const title = body(strip, '.tab-strip__title');
    expect(title).toMatch(/line-height\s*:\s*1\.4;/);
    expect(title).toMatch(/overflow\s*:\s*hidden/);
    expect(title).not.toMatch(/(^|[^-])height\s*:/);
    expect(body(strip, '.tab-strip__tab')).toMatch(/block-size\s*:\s*var\(--canopy-tab-h\)/);
    expect(body(strip, '.tab-strip__tab')).toMatch(/align-items\s*:\s*center/);
  });

  it('has no accent: the showing tab is the page\u2019s colour, joined to it by its flares', () => {
    expect(strip).not.toMatch(/--canopy-accent/);
    const active = body(strip, '.tab-strip__tab--active');
    expect(active).toMatch(/background\s*:\s*var\(--canopy-bg-base\)/);
    expect(active).toMatch(/font-weight\s*:\s*600/);
    expect(active).not.toMatch(/border-top/);
    for (const side of ['before', 'after']) {
      expect(body(strip, `.tab-strip__tab--active::${side}`)).toMatch(
        /radial-gradient\([\s\S]*var\(--canopy-border\)[\s\S]*var\(--canopy-bg-base\)/
      );
    }
  });

  it('the \u00d7 keeps its room when hidden; the \u2630 has no border of its own', () => {
    expect(body(strip, '.tab-strip__close')).toMatch(/visibility\s*:\s*hidden/);
    expect(body(strip, '.tab-strip__close')).toMatch(/border-radius\s*:\s*50%/);
    expect(strip).toMatch(/@media \(hover: none\)/);
    expect(strip).not.toMatch(/\.workspace__strip > \.canopy-window-menu/);
    expect(body(strip, '.canopy-window-menu')).toMatch(/align-self\s*:\s*center/);
  });
});
