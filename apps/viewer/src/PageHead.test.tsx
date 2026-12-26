// The head of a screen: the path and title, the identifier and its model
// stamp, the tabs and the line about the thing, what a click, a click with
// Ctrl or Cmd and a middle click on a tab or a path step do through the
// action host, the Notes button, and with controls: Back and Forward, the
// zoom group, the screen actions (icon buttons and More), the pin, the
// shortcut relay and the verbs a host header reads.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ActionHostContext } from '@slaclab/canopy-screen-runtime';
import type { ActionHost } from '@slaclab/canopy-screen-runtime';
import './test/memoryStorage.js';
import { PageHeadContext } from './headControls.js';
import type { PageHeadControls, ScreenHistory, ScreenZoom } from './headControls.js';
import {
  MORE_LABEL,
  PATH_MENU_LABEL,
  PIN_LABEL,
  PageHead,
  foldFor,
  notesLabel,
  placeZoomMenu,
  zoomTitle,
} from './PageHead.js';
import type { PageHeadProps } from './PageHead.js';
import { resetNotes } from './notes.js';
import { EMPTY_PAGE } from './pageTabs.js';
import type { StatedPage } from './pageTabs.js';
import { downloadAction, exportPngAction, printAction } from './screenActions/actions.js';
import type { ScreenAction, ScreenTarget } from './screenActions/types.js';
import { ScreenVerbRegistry, actionLabel } from './screenActions/useScreenActions.js';

const PAGE: StatedPage = {
  ...EMPTY_PAGE,
  tabs: {
    current: 0,
    tabs: [
      { label: 'Operate', path: 'screens/card/qf1.screen.json' },
      { label: 'Channels', path: 'screens/channels/qf1.screen.json' },
    ],
  },
};

const UP = { label: 'Sector 1', path: 'screens/sector/sr01.screen.json' };
const PATH = [
  { label: 'Facility overview', path: 'screens/home.screen.json' },
  { label: 'Accumulator ring', path: 'screens/ring/ar.screen.json' },
  UP,
];

const TARGET: ScreenTarget = {
  category: 'drafts',
  id: 'card/qf1',
  title: 'Quadrupole QF1',
  macros: {},
  element: document.createElement('div'),
  documentUrl: 'http://host/drafts/screens/card/qf1.screen.json',
  reload: vi.fn(),
  collectPVs: () => Promise.resolve([]),
};

function host(resolve: (file: string) => string | null = (file) => `/s/drafts/${file}`) {
  return {
    resolveManifest: vi.fn((file: string) => Promise.resolve(resolve(file))),
    navigate: vi.fn<(url: string) => void>(),
    openWindow: vi.fn<(url: string) => void>(),
    close: vi.fn<() => void>(),
    showError: vi.fn<(message: string) => void>(),
  } satisfies ActionHost;
}

function head(actions: ActionHost, props: Partial<PageHeadProps> = {}) {
  return render(
    <ActionHostContext.Provider value={actions}>
      <PageHead page={PAGE} title="Quadrupole QF1" {...props} />
    </ActionHostContext.Provider>
  );
}

function zoom(over: Partial<ScreenZoom> = {}): ScreenZoom {
  return {
    scale: 1,
    fitWidth: true,
    fit: false,
    onZoomOut: vi.fn(),
    onZoomIn: vi.fn(),
    onFitWidth: vi.fn(),
    onFit: vi.fn(),
    onActualSize: vi.fn(),
    ...over,
  };
}

function history(back: boolean, forward: boolean): ScreenHistory {
  return {
    back: { enabled: back, onClick: vi.fn() },
    forward: { enabled: forward, onClick: vi.fn() },
  };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const middleClick = () => new MouseEvent('auxclick', { bubbles: true, button: 1 });

afterEach(() => cleanup());

describe('the tabs', () => {
  it('lists the tabs in order and marks the open screen’s', () => {
    head(host());
    const nav = screen.getByRole('navigation', { name: 'Views of this page' });
    expect([...nav.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Operate',
      'Channels',
    ]);
    expect(button('Operate').getAttribute('aria-current')).toBe('page');
    expect(button('Channels').getAttribute('aria-current')).toBeNull();
  });

  it('opens a tab in place of the open screen', async () => {
    const actions = host();
    head(actions);
    fireEvent.click(button('Channels'));
    await vi.waitFor(() => expect(actions.navigate).toHaveBeenCalledTimes(1));
    expect(actions.resolveManifest).toHaveBeenCalledWith('screens/channels/qf1.screen.json');
    expect(actions.navigate).toHaveBeenCalledWith('/s/drafts/screens/channels/qf1.screen.json');
    expect(actions.openWindow).not.toHaveBeenCalled();
  });

  // The test platform is not macOS: Ctrl is the modifier, Cmd is not
  // (openModifier, tested for both platforms in NavTree.test.tsx).
  it('opens a tab beside the open screen with Ctrl held, and in place with Cmd', async () => {
    const actions = host();
    head(actions);
    fireEvent.click(button('Channels'), { ctrlKey: true });
    await vi.waitFor(() => expect(actions.openWindow).toHaveBeenCalledTimes(1));
    expect(actions.openWindow).toHaveBeenCalledWith('/s/drafts/screens/channels/qf1.screen.json');
    expect(actions.navigate).not.toHaveBeenCalled();
    fireEvent.click(button('Channels'), { metaKey: true });
    await vi.waitFor(() => expect(actions.navigate).toHaveBeenCalledTimes(1));
    expect(actions.openWindow).toHaveBeenCalledTimes(1);
  });

  it('opens a tab beside the open screen on a middle click', async () => {
    const actions = host();
    head(actions);
    fireEvent(button('Channels'), middleClick());
    await vi.waitFor(() => expect(actions.openWindow).toHaveBeenCalledTimes(1));
    expect(actions.navigate).not.toHaveBeenCalled();
  });

  it('keeps the focus on the tab row when the screen it opens has a head of its own', async () => {
    const actions = host();
    const opened = { ...PAGE, tabs: { ...PAGE.tabs!, current: 1 } };
    const view = head(actions);
    // The workspace mounts another page, and its head, for the screen opened.
    actions.navigate.mockImplementation(() =>
      view.rerender(
        <ActionHostContext.Provider value={actions}>
          <PageHead key="opened" page={opened} title="Quadrupole QF1" />
        </ActionHostContext.Provider>
      )
    );
    button('Channels').focus();
    fireEvent.click(button('Channels'));
    await vi.waitFor(() => expect(actions.navigate).toHaveBeenCalledTimes(1));
    expect(button('Channels').getAttribute('aria-current')).toBe('page');
    expect(document.activeElement).toBe(button('Channels'));

    // Only the screen a tab click opened takes the focus.
    cleanup();
    head(host(), { page: opened });
    expect(document.activeElement).toBe(document.body);
  });

  it('does nothing on a click on the open screen’s own tab', async () => {
    const actions = host();
    head(actions);
    fireEvent.click(button('Operate'));
    await Promise.resolve();
    expect(actions.resolveManifest).not.toHaveBeenCalled();
    expect(actions.navigate).not.toHaveBeenCalled();
  });

  it('says so when a tab’s screen does not exist', async () => {
    const actions = host(() => null);
    head(actions);
    fireEvent.click(button('Channels'));
    await vi.waitFor(() => expect(actions.showError).toHaveBeenCalledTimes(1));
    expect(actions.showError).toHaveBeenCalledWith(
      'No screen for screens/channels/qf1.screen.json'
    );
  });

  it('has a second row only for tabs or a line about the thing', () => {
    const { container } = head(host(), { page: { ...EMPTY_PAGE, id: 'QF1' } });
    expect(container.querySelector('.page-head__sub')).toBeNull();
    cleanup();
    head(host(), { page: { ...EMPTY_PAGE, about: 'powered by RACK01:PS4' } });
    const about = screen.getByTestId('page-about');
    expect(about.textContent).toBe('powered by RACK01:PS4');
    expect(about.getAttribute('title')).toBe('powered by RACK01:PS4');
    expect(screen.queryByRole('navigation', { name: 'Views of this page' })).toBeNull();
  });
});

describe('the path and the title', () => {
  const path = () => screen.getByRole('navigation', { name: 'Path' });

  it('lists the pages above, the top first, and ends in the title', () => {
    head(host(), { page: { ...PAGE, path: PATH, up: UP } });
    const steps = [...path().querySelectorAll('button')].map((b) => b.textContent);
    expect(steps).toEqual(['Facility overview', 'Accumulator ring', 'Sector 1']);
    const title = screen.getByTestId('page-head-title');
    expect(title.tagName).toBe('H1');
    expect(title.textContent).toBe('Quadrupole QF1');
    expect(path().lastElementChild).toBe(title);
  });

  it('shows two steps that name the same file, each once, and follows a changed path', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const same = [
      { label: 'Ring', path: 'screens/ring/ar.screen.json' },
      { label: 'Ring again', path: 'screens/ring/ar.screen.json' },
    ];
    const view = head(host(), { page: { ...PAGE, path: same } });
    const steps = () => [...path().querySelectorAll('button')].map((b) => b.textContent);
    expect(steps()).toEqual(['Ring', 'Ring again']);
    view.rerender(
      <ActionHostContext.Provider value={host()}>
        <PageHead page={{ ...PAGE, path: [same[1]!, PATH[0]!] }} title="Quadrupole QF1" />
      </ActionHostContext.Provider>
    );
    expect(steps()).toEqual(['Ring again', 'Facility overview']);
    expect(errors.mock.calls.filter((call) => String(call[0]).includes('same key'))).toEqual([]);
    errors.mockRestore();
  });

  it('shows the way up as the path when no path is stated, and nothing with neither', () => {
    head(host(), { page: { ...PAGE, up: UP } });
    expect([...path().querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Sector 1']);
    cleanup();
    head(host());
    expect(path().querySelectorAll('button')).toHaveLength(0);
    expect(screen.getByTestId('page-head-title').textContent).toBe('Quadrupole QF1');
  });

  it('opens a step in place, and beside it with Ctrl or a middle click', async () => {
    const actions = host();
    head(actions, { page: { ...PAGE, path: PATH } });
    fireEvent.click(button('Accumulator ring'));
    await vi.waitFor(() => expect(actions.navigate).toHaveBeenCalledTimes(1));
    expect(actions.navigate).toHaveBeenCalledWith('/s/drafts/screens/ring/ar.screen.json');
    fireEvent.click(button('Facility overview'), { ctrlKey: true });
    fireEvent(button('Sector 1'), middleClick());
    await vi.waitFor(() => expect(actions.openWindow).toHaveBeenCalledTimes(2));
    expect(actions.navigate).toHaveBeenCalledTimes(1);
  });

  it('opens only the last of two steps clicked in place while the first is looked up', async () => {
    const actions = host();
    const lookups = new Map<string, (url: string) => void>();
    actions.resolveManifest.mockImplementation(
      (file: string) => new Promise((resolve) => lookups.set(file, resolve))
    );
    head(actions, { page: { ...PAGE, path: PATH } });
    fireEvent.click(button('Facility overview'));
    fireEvent.click(button('Accumulator ring'));
    // A step opened beside is not cancelled by a later click.
    fireEvent.click(button('Sector 1'), { ctrlKey: true });
    await act(async () => lookups.get(PATH[1]!.path)!('/s/ring'));
    await act(async () => lookups.get(PATH[2]!.path)!('/s/sector'));
    await act(async () => lookups.get(PATH[0]!.path)!('/s/home'));
    expect(actions.navigate.mock.calls).toEqual([['/s/ring']]);
    expect(actions.openWindow.mock.calls).toEqual([['/s/sector']]);
  });

  it('names the screen’s detail in the title’s tooltip', () => {
    head(host(), { detail: 'drafts/card/qf1?SECTOR=1' });
    expect(screen.getByTestId('page-head-title').getAttribute('title')).toBe(
      'Quadrupole QF1\ndrafts/card/qf1?SECTOR=1'
    );
  });

  it('offers no path menu while the row has room', () => {
    head(host(), { page: { ...PAGE, path: PATH } });
    expect(screen.queryByRole('button', { name: PATH_MENU_LABEL })).toBeNull();
  });
});

describe('the identifier', () => {
  it('shows the identifier after the title, named as one', () => {
    head(host(), { page: { ...PAGE, id: 'SR01C:QF1' } });
    const chip = screen.getByTestId('page-id');
    expect(chip.textContent).toBe('SR01C:QF1');
    expect(chip.getAttribute('title')).toBe('Identifier');
    const title = screen.getByTestId('page-head-title');
    expect(title.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('names the model stamp in its tooltip', () => {
    head(host(), { page: { ...PAGE, id: 'QF1', model: '2e89c696' } });
    expect(screen.getByTestId('page-id').getAttribute('title')).toBe('Identifier\nmodel 2e89c696');
  });

  it('is not there when the screen states none; the model stamp goes to the title', () => {
    head(host(), { page: { ...PAGE, model: '2e89c696' } });
    expect(screen.queryByTestId('page-id')).toBeNull();
    expect(screen.getByTestId('page-head-title').getAttribute('title')).toBe(
      'Quadrupole QF1\nmodel 2e89c696'
    );
  });
});

describe('the Notes button', () => {
  beforeEach(() => resetNotes());
  const notes = () => screen.queryByRole('button', { name: /^Notes \(/ });

  it('shows the count beside the icon, no word, named by what it does, off at first', () => {
    head(host(), { page: { ...PAGE, id: 'QF1' }, notes: 7 });
    expect(notes()?.textContent).toBe('7');
    expect(notes()?.querySelector('svg')).not.toBeNull();
    expect(notes()?.getAttribute('aria-label')).toBe('Notes (7): show or hide');
    expect(notes()?.getAttribute('title')).toBe(notesLabel(7));
    expect(notes()?.getAttribute('aria-pressed')).toBe('false');
    // At the right, after the identifier.
    const chip = screen.getByTestId('page-id');
    expect(chip.compareDocumentPosition(notes()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('turns the notes on and off', () => {
    head(host(), { notes: 2 });
    fireEvent.click(notes()!);
    expect(notes()?.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(notes()!);
    expect(notes()?.getAttribute('aria-pressed')).toBe('false');
  });

  it('is not there when the screen has no notes', () => {
    head(host(), { notes: 0 });
    expect(notes()).toBeNull();
  });
});

describe('the zoom chip', () => {
  const chip = () => screen.getByRole('button', { name: /^Zoom: / });
  const menu = () => screen.queryByRole('menu', { name: 'Zoom' });
  const radio = (name: string) => screen.getByRole('menuitemradio', { name });

  it('shows the scale and names the state in its tooltip', () => {
    head(host(), { zoom: zoom({ scale: 0.65, fitWidth: false }) });
    expect(chip().textContent).toBe('65%');
    expect(chip().getAttribute('title')).toBe('Zoom: 65%');
    expect(zoomTitle({ scale: 0.4, fitWidth: true, fit: false })).toBe('Zoom: fit to width');
    expect(zoomTitle({ scale: 0.4, fitWidth: false, fit: true })).toBe('Zoom: fit page');
    expect(zoomTitle({ scale: 1, fitWidth: false, fit: false })).toBe('Zoom: 100%');
    // No zoom button in the row itself.
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
  });

  it('steps without closing its menu, several times', () => {
    const z = zoom({ scale: 0.75, fitWidth: false });
    head(host(), { zoom: z });
    fireEvent.click(chip());
    expect(chip().getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Zoom out' }));
    expect(z.onZoomIn).toHaveBeenCalledTimes(2);
    expect(z.onZoomOut).toHaveBeenCalledTimes(1);
    expect(menu()).not.toBeNull();
    expect(menu()!.textContent).toContain('75%');
  });

  it('checks the display mode in effect, none while a manual zoom stands', () => {
    head(host(), { zoom: zoom() });
    fireEvent.click(chip());
    expect(radio('Fit width').getAttribute('aria-checked')).toBe('true');
    expect(radio('Fit page').getAttribute('aria-checked')).toBe('false');
    expect(radio('100%').getAttribute('aria-checked')).toBe('false');
    cleanup();
    head(host(), { zoom: zoom({ fitWidth: false, scale: 1 }) });
    fireEvent.click(chip());
    expect(radio('100%').getAttribute('aria-checked')).toBe('true');
    cleanup();
    head(host(), { zoom: zoom({ fitWidth: false, scale: 0.65 }) });
    fireEvent.click(chip());
    for (const name of ['Fit width', 'Fit page', '100%']) {
      expect(radio(name).getAttribute('aria-checked')).toBe('false');
    }
  });

  it('picks a display mode, closes and gives the focus back to the chip', () => {
    const z = zoom({ fitWidth: false, scale: 0.65 });
    head(host(), { zoom: z });
    fireEvent.click(chip());
    fireEvent.click(radio('Fit page'));
    expect(z.onFit).toHaveBeenCalledTimes(1);
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(chip());
  });

  it('moves with the arrows, acts on Enter, and closes on Escape', () => {
    const z = zoom({ fitWidth: false, scale: 0.65 });
    head(host(), { zoom: z });
    fireEvent.click(chip());
    const out = screen.getByRole('menuitem', { name: 'Zoom out' });
    expect(document.activeElement).toBe(out);
    fireEvent.keyDown(out, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Zoom in' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(out);
    fireEvent.keyDown(out, { key: 'End' });
    expect(document.activeElement).toBe(radio('100%'));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(chip());
  });

  it('closes on a press outside it', () => {
    head(host(), { zoom: zoom() });
    fireEvent.click(chip());
    fireEvent.pointerDown(document.body);
    expect(menu()).toBeNull();
  });
});

describe('the zoom menu’s layer', () => {
  const chip = () => screen.getByRole('button', { name: /^Zoom: / });
  const box = (left: number, top: number, width: number, height: number) =>
    ({
      left,
      top,
      right: left + width,
      bottom: top + height,
      width,
      height,
      x: left,
      y: top,
    }) as DOMRect;

  it('is rendered outside the head, fixed where the chip’s box puts it', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(144);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(127);
    head(host(), { zoom: zoom() });
    vi.spyOn(chip(), 'getBoundingClientRect').mockReturnValue(box(600, 40, 50, 24));
    fireEvent.click(chip());
    const menu = screen.getByRole('menu', { name: 'Zoom' });
    expect(menu.closest('.page-head')).toBeNull();
    expect(screen.getByTestId('page-head').contains(menu)).toBe(false);
    // Below the chip, its right edge on the chip's: 650 − 144.
    expect(menu.style.left).toBe('506px');
    expect(menu.style.top).toBe('68px');
    vi.restoreAllMocks();
  });

  it('stays inside the window for a chip at its right edge', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(144);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(127);
    head(host(), { zoom: zoom() });
    vi.spyOn(chip(), 'getBoundingClientRect').mockReturnValue(box(innerWidth - 20, 40, 60, 24));
    fireEvent.click(chip());
    const menu = screen.getByRole('menu', { name: 'Zoom' });
    const left = parseFloat(menu.style.left);
    expect(left + 144).toBeLessThanOrEqual(innerWidth);
    expect(left).toBeGreaterThanOrEqual(0);
    vi.restoreAllMocks();
  });

  it('places below, shifts within the width, and goes above when there is no room below', () => {
    const view = { width: 800, height: 600 };
    const size = { width: 144, height: 127 };
    const at = (left: number, top: number) => ({ left, top, right: left + 50, bottom: top + 24 });
    expect(placeZoomMenu(at(400, 40), size, view)).toEqual({ left: 306, top: 68 });
    expect(placeZoomMenu(at(780, 40), size, view)).toEqual({ left: 648, top: 68 });
    expect(placeZoomMenu(at(0, 40), size, view)).toEqual({ left: 8, top: 68 });
    expect(placeZoomMenu(at(400, 560), size, view)).toEqual({ left: 306, top: 429 });
  });

  it('follows the chip on a scroll and closes when the chip leaves the window', () => {
    head(host(), { zoom: zoom() });
    const rect = vi.spyOn(chip(), 'getBoundingClientRect').mockReturnValue(box(300, 40, 50, 24));
    fireEvent.click(chip());
    rect.mockReturnValue(box(300, 20, 50, 24));
    fireEvent.scroll(window);
    expect(screen.getByRole('menu', { name: 'Zoom' }).style.top).toBe('48px');
    rect.mockReturnValue(box(300, -200, 50, 24));
    fireEvent.scroll(window);
    expect(screen.queryByRole('menu', { name: 'Zoom' })).toBeNull();
    vi.restoreAllMocks();
  });
});

describe('folding a narrow row', () => {
  const w = { fixed: 300, path: 200, pathShort: 80, zoom: 60, pin: 30 };

  it('shortens the path first, then folds the zoom chip, then Pin', () => {
    expect(foldFor(590, w)).toBe(0);
    expect(foldFor(589, w)).toBe(1);
    expect(foldFor(470, w)).toBe(1);
    expect(foldFor(469, w)).toBe(2);
    expect(foldFor(410, w)).toBe(2);
    expect(foldFor(409, w)).toBe(3);
  });

  // jsdom lays nothing out: each part gets a width by its class, and a
  // ResizeObserver reports every element once when it is observed, as a
  // browser's does.
  const PART_PX: Record<string, number> = {
    'page-head__steps': 200,
    'page-head__zoom': 60,
    'page-head__pin': 30,
    'page-head__notes': 50,
  };
  const ROW_PX = 230;

  function laidOut() {
    const offset = vi
      .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains('page-head__row')) return ROW_PX;
        if (this.matches('.page-head__step:last-of-type')) return 40;
        const part = Object.keys(PART_PX).find((name) => this.classList.contains(name));
        return part === undefined ? 0 : PART_PX[part]!;
      });
    const client = vi
      .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.classList.contains('page-head__row') ? ROW_PX : 0;
      });
    class Observer {
      private readonly report: () => void;
      constructor(report: () => void) {
        this.report = report;
      }
      observe() {
        queueMicrotask(() => this.report());
      }
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', Observer);
    return () => {
      offset.mockRestore();
      client.mockRestore();
      vi.unstubAllGlobals();
    };
  }

  it('folds further when a part appears while it is folded', async () => {
    const restore = laidOut();
    try {
      const props = (notes: number): PageHeadProps => ({
        page: { ...PAGE, path: PATH },
        title: 'Quadrupole QF1',
        zoom: zoom(),
        controls: { relay: null, pin: { pinned: false, toggle: vi.fn() } },
        notes,
      });
      const view = render(
        <ActionHostContext.Provider value={host()}>
          <PageHead {...props(0)} />
        </ActionHostContext.Provider>
      );
      const fold = () => screen.getByTestId('page-head').getAttribute('data-fold');
      // 96 (the title) + 80 (the short path) + 30 (Pin) fit 230; the zoom chip does not.
      await act(async () => {});
      expect(fold()).toBe('2');

      // The Notes button (50) leaves no room for Pin.
      view.rerender(
        <ActionHostContext.Provider value={host()}>
          <PageHead {...props(3)} />
        </ActionHostContext.Provider>
      );
      await act(async () => {});
      await act(async () => {});
      expect(fold()).toBe('3');
    } finally {
      restore();
    }
  });
});

describe('with controls', () => {
  function withControls(controls: Partial<PageHeadControls>, props: Partial<PageHeadProps> = {}) {
    const source = vi.fn(() => ({ relay: { attach: () => () => {} }, ...controls }));
    const view = render(
      <ActionHostContext.Provider value={host()}>
        <PageHeadContext.Provider value={source}>
          <PageHead
            page={PAGE}
            title="Quadrupole QF1"
            tabKey="drafts/card/qf1"
            screen={TARGET}
            link="http://host/embed/drafts/card/qf1"
            {...props}
          />
        </PageHeadContext.Provider>
      </ActionHostContext.Provider>
    );
    return { view, source };
  }

  it('takes its tab’s controls from the context', () => {
    const { source } = withControls({});
    expect(source).toHaveBeenCalledWith('drafts/card/qf1');
  });

  it('shows Back and Forward, disabled when their stack is empty', () => {
    const steps = history(true, false);
    withControls({ history: steps });
    expect(button('Back').hasAttribute('disabled')).toBe(false);
    expect(button('Forward').hasAttribute('disabled')).toBe(true);
    fireEvent.click(button('Back'));
    expect(steps.back.onClick).toHaveBeenCalledTimes(1);
  });

  it('names the tab a step switches to', () => {
    withControls({
      history: {
        back: { enabled: true, switchTo: 'Sector 1', onClick: vi.fn() },
        forward: { enabled: false, onClick: vi.fn() },
      },
    });
    expect(button('Back').getAttribute('title')).toBe('Switch to Sector 1');
  });

  it('holds Plot in Data Browser and Copy link first in More, with their icons, not in the row', async () => {
    withControls({});
    expect(document.querySelector('.page-head__row [data-screen-action]')).toBeNull();
    fireEvent.click(button(MORE_LABEL));
    let menu = screen.getByRole('menu', { name: MORE_LABEL });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent)
    ).toEqual([
      'Copy link',
      'Reload screen',
      actionLabel(downloadAction),
      actionLabel(exportPngAction),
      actionLabel(printAction),
    ]);
    expect(
      within(menu).getByRole('menuitem', { name: 'Copy link' }).querySelector('svg')
    ).not.toBeNull();
    cleanup();
    const plot = vi.fn();
    withControls({ plotInDataBrowser: plot });
    expect(button(MORE_LABEL).getAttribute('title')).toBe(
      'More: Plot in Data Browser, Copy link, Reload screen, Download screen, Export PNG, Print'
    );
    fireEvent.click(button(MORE_LABEL));
    menu = screen.getByRole('menu', { name: MORE_LABEL });
    expect(within(menu).getAllByRole('menuitem')[0]!.textContent).toBe('Plot in Data Browser');
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Plot in Data Browser' }));
    await vi.waitFor(() => expect(plot).toHaveBeenCalledWith(TARGET));
  });

  it('runs Reload from More', () => {
    withControls({});
    fireEvent.click(button(MORE_LABEL));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reload screen' }));
    return vi.waitFor(() => expect(TARGET.reload).toHaveBeenCalled());
  });

  it('keeps the place of More while the screen loads, and no button in it', () => {
    const slot = () => document.querySelector('.page-head__row [data-part="more-slot"]');
    withControls({}, { screen: null });
    expect(screen.queryByRole('button', { name: MORE_LABEL })).toBeNull();
    expect(slot()).not.toBeNull();
    expect(slot()!.getAttribute('aria-hidden')).toBe('true');
    cleanup();
    withControls({});
    expect(button(MORE_LABEL)).toBeTruthy();
    expect(slot()).toBeNull();
  });

  it('pins and unpins the screen', () => {
    const toggle = vi.fn();
    withControls({ pin: { pinned: false, toggle } });
    expect(button(PIN_LABEL).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(button(PIN_LABEL));
    expect(toggle).toHaveBeenCalledTimes(1);
    cleanup();
    withControls({ pin: { pinned: true, toggle } });
    expect(button(PIN_LABEL).getAttribute('aria-pressed')).toBe('true');
  });

  it('shows no pin without collections', () => {
    withControls({});
    expect(screen.queryByRole('button', { name: PIN_LABEL })).toBeNull();
  });

  it('hands its runner to the relay, and the relay runs its actions', async () => {
    let attached: ((action: ScreenAction) => void) | null = null;
    const relay = {
      attach: (run: (action: ScreenAction) => void) => {
        attached = run;
        return () => {};
      },
    };
    withControls({ relay });
    expect(attached).not.toBeNull();
    const ran = vi.fn(async () => ({ message: 'Done' }));
    await act(async () => attached?.({ ...printAction, run: ran }));
    expect(ran).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('screen-action-status').textContent).toBe('Done');
  });

  it('publishes its verbs under its tab key, and withdraws them when it goes', () => {
    const verbs = new ScreenVerbRegistry();
    const { view } = withControls({ verbs });
    const published = verbs.get('drafts/card/qf1');
    expect(published?.view.verbs.find((verb) => verb.id === 'copy-link')?.available).toBe(true);
    view.unmount();
    expect(verbs.get('drafts/card/qf1')).toBeUndefined();
  });

  it('binds the shortcuts itself without a relay', async () => {
    const ran = vi.fn();
    const own: PageHeadControls = { relay: null };
    render(
      <ActionHostContext.Provider value={host()}>
        <PageHead
          page={PAGE}
          title="Quadrupole QF1"
          screen={{ ...TARGET, reload: ran }}
          controls={own}
        />
      </ActionHostContext.Provider>
    );
    // Reload has no shortcut; Print (⌘P) does, and runs window.print.
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await act(async () => {
      fireEvent.keyDown(window, { key: 'p', ctrlKey: true });
    });
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });
});

describe('without controls', () => {
  it('shows no history, no actions and no More', () => {
    head(host(), { screen: TARGET, zoom: zoom() });
    expect(screen.queryByRole('group', { name: 'History' })).toBeNull();
    expect(screen.queryByRole('button', { name: PIN_LABEL })).toBeNull();
    expect(screen.queryByRole('button', { name: MORE_LABEL })).toBeNull();
    expect(document.querySelector('[data-part="more-slot"]')).toBeNull();
  });
});
