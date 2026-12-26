// A `tabs` node that names its pages renders them one at a time under its
// headers; which page shows belongs to each rendered instance, so two embeds
// of one tabbed screen switch independently. A `tabs` node without page
// titles renders every child, as a group, as before.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  DISCONNECTED_PV,
  LocalPVService,
  MockPVService,
  RoutedPVService,
} from '@slaclab/canopy-client';
import type { PVData, PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import {
  PageSelectionContext,
  PageSelectionStore,
  pageSpecOf,
  registerBuiltinWidgets,
  useSelectPage,
  widgetRegistry,
} from '@slaclab/canopy-screen-widgets';
import type { PageAxis, PageScope } from '@slaclab/canopy-screen-widgets';
import type { ReactNode } from 'react';
import type {
  FormulaDeclaration,
  PropertyValue,
  ScreenJSON,
  WidgetNode,
} from '@slaclab/canopy-screen-ir';
import { FormulaSubscriberContext } from '../formula.js';
import { createLocalAwareFormulaSubscriber } from '../rules/localFormula.js';
import { ScreenRenderer } from './ScreenRenderer.js';

let service: MockPVService;

beforeAll(() => {
  registerBuiltinWidgets();
});

beforeEach(() => {
  service = new MockPVService();
  service.connect();
});

afterEach(() => {
  cleanup();
  service.disconnect();
});

function label(id: string, text: string, y: number): WidgetNode {
  return { id, type: 'text-label', props: { text }, geometry: { x: 15, y, width: 80, height: 20 } };
}

function page(id: string, text: string): WidgetNode {
  return {
    id,
    type: 'group',
    props: { layoutMode: 'absolute' },
    geometry: { x: 10, y: 50, width: 300, height: 170 },
    children: [label(`${id}-l`, text, 60)],
  };
}

function tabsNode(props: Record<string, PropertyValue>): WidgetNode {
  return {
    id: 'tabs',
    type: 'tabs',
    props,
    geometry: { x: 10, y: 20, width: 300, height: 200 },
    children: [page('p1', 'First page'), page('p2', 'Second page')],
  };
}

function doc(id: string, children: WidgetNode[], sourceType = 'hand-authored'): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id,
    metadata: { title: id, source: { type: sourceType }, size: { width: 400, height: 300 } },
    macros: [],
    root: {
      id: `${id}-root`,
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 300 },
      children,
    },
  };
}

describe('tab pages', () => {
  it('a tabs node without page titles renders every child and no tab', () => {
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={doc('s', [tabsNode({})])} />
      </PVServiceProvider>
    );
    expect(screen.getByText('First page')).toBeTruthy();
    expect(screen.getByText('Second page')).toBeTruthy();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('shows the active page first and switches on a header click', () => {
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc('s', [tabsNode({ tabs: ['One', 'Two'], activeTab: 1, tabHeight: 30 })])}
        />
      </PVServiceProvider>
    );
    expect(screen.queryByText('First page')).toBeNull();
    expect(screen.getByText('Second page')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Two' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'One' }));
    expect(screen.getByText('First page')).toBeTruthy();
    expect(screen.queryByText('Second page')).toBeNull();
  });

  it('two embeds of one tabbed screen switch independently', async () => {
    const child = doc('child', [tabsNode({ tabs: ['One', 'Two'] })]);
    const embed = (id: string, y: number): WidgetNode => ({
      id,
      type: 'embedded-display',
      props: { file: 'child.screen.json' },
      geometry: { x: 0, y, width: 400, height: 300 },
    });
    const resolveScreen = vi.fn().mockResolvedValue(child);
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc('top', [embed('e1', 0), embed('e2', 300)])}
          resolveScreen={resolveScreen}
        />
      </PVServiceProvider>
    );
    const [a, b] = await screen.findAllByRole('tablist');
    fireEvent.click(within(a!).getByRole('tab', { name: 'Two' }));
    expect(within(a!).getByRole('tab', { name: 'Two' }).getAttribute('aria-selected')).toBe('true');
    expect(within(b!).getByRole('tab', { name: 'One' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getAllByText('First page')).toHaveLength(1);
    expect(screen.getAllByText('Second page')).toHaveLength(1);
  });
});

describe('tab pages with fixed-size buttons (tabWidth)', () => {
  it.each([
    ['lib', ['lib/a.screen.json']],
    ['https://host', []],
    ['./https:', []],
  ])('a page whose file starts with a macro (%s) loads only a plain path', async (root, refs) => {
    const resolveScreen = vi.fn((ref: string) =>
      Promise.resolve(doc(ref, [label('l', 'Display A', 0)]))
    );
    const page: WidgetNode = {
      id: 'pa',
      type: 'embedded-display',
      props: { file: '${ROOT}/a.screen.json', resize: 'scroll' },
      geometry: { x: 15, y: 50, width: 290, height: 165 },
    };
    const node: WidgetNode = { ...tabsNode({ tabs: ['One'], tabWidth: 120 }), children: [page] };
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc('s', [node])}
          macros={{ ROOT: root }}
          resolveScreen={resolveScreen}
        />
      </PVServiceProvider>
    );
    if (refs.length > 0) expect(await screen.findByText('Display A')).toBeTruthy();
    else expect(screen.getByTestId('widget-error')).toBeTruthy();
    expect(resolveScreen.mock.calls.map(([ref]) => ref)).toEqual(refs);
  });

  const buttons = {
    tabs: ['One', 'Two'],
    tabWidth: 120,
    tabHeight: 25,
    tabSpacing: 4,
    selectedColor: '#ececec',
    deselectedColor: '#c8c8c8',
  };

  it('draws each button at its size and spacing, the selected one in the selected colour', () => {
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={doc('s', [tabsNode({ ...buttons, tabDirection: 'horizontal' })])} />
      </PVServiceProvider>
    );
    const one = screen.getByRole('tab', { name: 'One' });
    const two = screen.getByRole('tab', { name: 'Two' });
    expect([one.style.width, one.style.height]).toEqual(['120px', '25px']);
    expect(one.style.transform).toBe('');
    expect(one.style.backgroundColor).toBe('rgb(236, 236, 236)');
    expect(two.style.backgroundColor).toBe('rgb(200, 200, 200)');
    expect(screen.getByRole('tablist').style.gap).toBe('4px');
    expect(screen.getByRole('tablist').style.height).toBe('25px');
  });

  it('a vertical column of buttons is as wide as a button, its text not turned', () => {
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={doc('s', [tabsNode({ ...buttons, tabDirection: 'vertical' })])} />
      </PVServiceProvider>
    );
    expect(screen.getByRole('tablist').style.width).toBe('120px');
    const one = screen.getByRole('tab', { name: 'One' });
    expect([one.style.width, one.style.height]).toEqual(['120px', '25px']);
    expect(one.style.writingMode).toBe('');
  });

  it('keeps the place of a button with no title and does not draw it', () => {
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={doc('s', [tabsNode({ ...buttons, tabs: ['', 'Two'] })])} />
      </PVServiceProvider>
    );
    const [blank] = screen.getAllByRole('tab', { hidden: true });
    expect(blank!.style.visibility).toBe('hidden');
    expect(screen.getByRole('tab', { name: 'Two' }).style.visibility).toBe('');
  });

  it('loads only the embedded screen of the tab shown, and the next one on a click', async () => {
    const leaf = (id: string, text: string): ScreenJSON => doc(id, [label(`${id}-l`, text, 0)]);
    const embed = (id: string, file: string): WidgetNode => ({
      id,
      type: 'embedded-display',
      props: { file, resize: 'scroll' },
      geometry: { x: 15, y: 50, width: 290, height: 165 },
    });
    const resolveScreen = vi.fn((ref: string) =>
      Promise.resolve(leaf(ref, ref === 'a.screen.json' ? 'Display A' : 'Display B'))
    );
    const node: WidgetNode = {
      ...tabsNode({ ...buttons, activeTab: 0 }),
      children: [embed('pa', 'a.screen.json'), embed('pb', 'b.screen.json')],
    };
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={doc('s', [node])} resolveScreen={resolveScreen} />
      </PVServiceProvider>
    );
    expect(await screen.findByText('Display A')).toBeTruthy();
    expect(resolveScreen.mock.calls.map(([ref]) => ref)).toEqual(['a.screen.json']);
    fireEvent.click(screen.getByRole('tab', { name: 'Two' }));
    expect(await screen.findByText('Display B')).toBeTruthy();
    expect(screen.queryByText('Display A')).toBeNull();
  });
});

describe('a tab bar longer than its widget', () => {
  const nine = ['0 / a', '0 / b', '0 / c', '1 / a', '1 / b', '1 / c', '2 / a', '2 / b', '2 / c'];
  function nineTabs(): WidgetNode {
    return {
      id: 'tabs',
      type: 'tabs',
      props: { tabs: nine, activeTab: 0 },
      geometry: { x: 10, y: 20, width: 250, height: 200 },
      children: nine.map((title, i) => page(`p${i}`, `Page ${title}`)),
    };
  }

  /** jsdom lays nothing out: give every tab strip a content length and a box. */
  function stripSize(scroll: number, client: number) {
    const restore = [
      vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
        this: HTMLElement
      ) {
        return this.getAttribute('role') === 'tablist' ? scroll : 0;
      }),
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
        this: HTMLElement
      ) {
        return this.getAttribute('role') === 'tablist' ? client : 0;
      }),
    ];
    return () => restore.forEach((spy) => spy.mockRestore());
  }

  function show() {
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={doc('s', [nineTabs()])} />
      </PVServiceProvider>
    );
  }

  it('draws its headers above the pages, so a page never covers them', () => {
    show();
    const bar = screen.getByRole('tablist').parentElement!;
    expect(bar.style.zIndex).toBe('1');
    // Drawn after the page, so above it whatever the page's own stacking.
    const pageText = screen.getByText('Page 0 / a');
    expect(pageText.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('gets two scroll arrows when its headers run past it', () => {
    const restore = stripSize(435, 218);
    try {
      show();
      expect(screen.getByRole('button', { name: 'Scroll tabs back' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Scroll tabs forward' })).toBeTruthy();
    } finally {
      restore();
    }
  });

  it('gets no arrows when its headers fit', () => {
    const restore = stripSize(200, 250);
    try {
      show();
      expect(screen.queryByRole('button', { name: /Scroll tabs/ })).toBeNull();
    } finally {
      restore();
    }
  });

  it('the arrow keys, Home and End reach every page', () => {
    show();
    const tabs = screen.getByRole('tablist');
    fireEvent.keyDown(tabs, { key: 'End' });
    expect(screen.getByRole('tab', { name: '2 / c' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Page 2 / c')).toBeTruthy();
    fireEvent.keyDown(tabs, { key: 'ArrowLeft' });
    expect(screen.getByText('Page 2 / b')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: '2 / b' }));
    fireEvent.keyDown(tabs, { key: 'Home' });
    expect(screen.getByText('Page 0 / a')).toBeTruthy();
    fireEvent.keyDown(tabs, { key: 'ArrowRight' });
    expect(screen.getByText('Page 0 / b')).toBeTruthy();
  });
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <PVServiceProvider service={service}>{children}</PVServiceProvider>
);

describe('the selected header', () => {
  const navy = (sourceType: string) =>
    doc(
      'sel',
      [tabsNode({ tabs: ['graphics', 'monitors'], backgroundColor: '#000078' })],
      sourceType
    );
  const selected = () => screen.getByRole('tab', { selected: true });

  it('is drawn light on a Qt screen, not in the page background (dark text stays readable)', () => {
    for (const source of ['caqtdm-converter', 'ui-converter']) {
      render(<ScreenRenderer screen={navy(source)} />, { wrapper });
      expect(selected().style.backgroundColor).toBe('rgb(255, 255, 255)');
      cleanup();
    }
  });

  it('takes the page background on a Phoebus screen, merging with the body', () => {
    render(<ScreenRenderer screen={navy('bob-converter')} />, { wrapper });
    expect(selected().style.backgroundColor).toBe('rgb(0, 0, 120)');
  });

  it('takes a stated selected colour on any screen', () => {
    render(
      <ScreenRenderer
        screen={doc(
          'sel',
          [tabsNode({ tabs: ['a', 'b'], backgroundColor: '#000078', selectedColor: '#fafafa' })],
          'caqtdm-converter'
        )}
      />,
      { wrapper }
    );
    expect(selected().style.backgroundColor).toBe('rgb(250, 250, 250)');
  });
});

describe('a stack of pages with no headers (tabHeight 0)', () => {
  it('draws no edge around its body, as a Qt stacked widget draws none', () => {
    const { container } = render(
      <ScreenRenderer
        screen={doc('stack', [tabsNode({ tabs: ['', ''], tabHeight: 0 })], 'caqtdm-converter')}
      />,
      { wrapper }
    );
    const body = container.querySelector('[data-tab-pages] > [aria-hidden]') as HTMLElement;
    expect(body.style.borderStyle === '' || body.style.borderStyle === 'none').toBe(true);
  });

  // caQtDM's launcher stack (tests > launcher): its 0 px bar was a Tab stop
  // with no visible focus, and ArrowRight switched to a page caQtDM shows
  // only on a signal.
  for (const [what, props] of [
    ['a 0 px row of headers', { tabs: ['', ''], tabHeight: 0 }],
    [
      'a 0 px column of buttons',
      { tabs: ['', ''], tabWidth: 0, tabHeight: 25, tabDirection: 'vertical' },
    ],
  ] as const) {
    it(`takes no focus and no keys: ${what}`, () => {
      const { container } = render(
        <ScreenRenderer screen={doc('stack', [tabsNode(props)], 'caqtdm-converter')} />,
        { wrapper }
      );
      const stack = container.querySelector('[data-tab-pages]') as HTMLElement;
      const focusable = Array.from(stack.querySelectorAll<HTMLElement>('button, [tabindex]'));
      expect(focusable.filter((e) => e.tabIndex >= 0)).toEqual([]);
      expect(stack.querySelector('[role="tablist"], [role="tab"]')).toBeNull();
      for (const key of ['ArrowRight', 'ArrowDown', 'End'])
        for (const e of [stack, ...Array.from(stack.querySelectorAll('*'))])
          fireEvent.keyDown(e, { key });
      expect(screen.getByText('First page')).toBeTruthy();
      expect(screen.queryByText('Second page')).toBeNull();
    });
  }

  it('a tab widget with headers keeps the edge around its body', () => {
    const { container } = render(
      <ScreenRenderer screen={doc('tabbed', [tabsNode({ tabs: ['a', 'b'] })])} />,
      { wrapper }
    );
    const body = container.querySelector('[data-tab-pages] > [aria-hidden]') as HTMLElement;
    expect(body.style.border).toBe('1px solid rgb(255, 255, 255)');
  });
});

// ── Page selection (pageChannel, pageGrid, the per-instance store) ──────────

/** A PV service whose deliveries the test makes: a placeholder on subscribe, then `push`. */
class ScriptedPV implements PVService {
  readonly listeners = new Map<string, Set<PVListener>>();
  readonly isConnected = true;
  subscribe(name: string, listener: PVListener): () => void {
    const set = this.listeners.get(name) ?? new Set<PVListener>();
    set.add(listener);
    this.listeners.set(name, set);
    listener({ ...DISCONNECTED_PV });
    return () => set.delete(listener);
  }
  push(name: string, value: number, connected = true): void {
    act(() => {
      for (const listener of [...(this.listeners.get(name) ?? [])]) {
        listener({ ...DISCONNECTED_PV, value, connected, displayValue: String(value) });
      }
    });
  }
  put(): void {}
  getSnapshot(): PVData | undefined {
    return undefined;
  }
  connect(): void {}
  disconnect(): void {}
}

function pages(id: string, count: number, props: Record<string, PropertyValue>): WidgetNode {
  return {
    id,
    type: 'tabs',
    props: { tabs: Array.from({ length: count }, (_, i) => `${id} ${i}`), ...props },
    geometry: { x: 10, y: 20, width: 300, height: 200 },
    children: Array.from({ length: count }, (_, i) => page(`${id}-p${i}`, `${id} page ${i}`)),
  };
}

/** The page of container `id` that shows (by its page label), or null when none does. */
function shown(id: string, within: HTMLElement = document.body): number | null {
  const found = Array.from(within.querySelectorAll('span'))
    .map((el) => el.textContent ?? '')
    .map((text) => new RegExp(`^${id} page (\\d+)$`).exec(text))
    .filter((m): m is RegExpExecArray => m !== null);
  return found.length === 1 ? Number(found[0]![1]) : found.length === 0 ? null : -1;
}

function clickTab(id: string, index: number) {
  fireEvent.click(screen.getByRole('tab', { name: `${id} ${index}`, hidden: true }));
}

const channel = (
  name: string,
  trigger: string,
  extra: Record<string, PropertyValue> = {}
): Record<string, PropertyValue> => ({ pageChannel: { channel: name, trigger, ...extra } });

describe('a page channel', () => {
  let pv: ScriptedPV;
  beforeEach(() => {
    pv = new ScriptedPV();
  });
  const show = (nodes: WidgetNode[], extra: Partial<Parameters<typeof ScreenRenderer>[0]> = {}) =>
    render(
      <PVServiceProvider service={pv}>
        <ScreenRenderer screen={doc('s', nodes)} {...extra} />
      </PVServiceProvider>
    );

  it('change and first select page 0 at open with no stated initialValue', () => {
    show([
      pages('c', 3, { activeTab: 2, ...channel('X:C', 'change') }),
      pages('f', 3, { activeTab: 2, ...channel('X:F', 'first') }),
    ]);
    expect(shown('c')).toBe(0);
    expect(shown('f')).toBe(0);
  });

  it('change selects page trunc(value) when it differs from the last value', () => {
    show([pages('c', 3, channel('X:C', 'change'))]);
    pv.push('X:C', 2.7);
    expect(shown('c')).toBe(2);
    pv.push('X:C', -0.5); // trunc toward zero: page 0
    expect(shown('c')).toBe(0);
  });

  it('ignores a value with no such page (out of range)', () => {
    show([pages('c', 2, { activeTab: 1, ...channel('X:C', 'change', { initialValue: 0 }) })]);
    expect(shown('c')).toBe(0);
    pv.push('X:C', 5);
    expect(shown('c')).toBe(0);
    pv.push('X:C', -1);
    expect(shown('c')).toBe(0);
    pv.push('X:C', 1);
    expect(shown('c')).toBe(1);
  });

  it('first never selects again after the open', () => {
    show([pages('f', 3, channel('X:F', 'first', { initialValue: 1 }))]);
    expect(shown('f')).toBe(1);
    pv.push('X:F', 2);
    pv.push('X:F', 0);
    expect(shown('f')).toBe(1);
  });

  it('rise from initialValue 0 selects on a 0 to 1 edge', () => {
    show([pages('r', 3, { activeTab: 2, ...channel('X:R', 'rise') })]);
    expect(shown('r')).toBe(2);
    pv.push('X:R', 1);
    expect(shown('r')).toBe(1);
  });

  // rise and fall: the previous value at open is the initialValue (caQtDM's
  // setInitialValue writes thisValue, cacalc.h:115-116; the open's
  // setValue(getInitialValue()), caqtdm_lib.cpp:1624-1626, then tests the
  // edge against that same value, cacalc.cpp:110-121), so nothing is selected
  // at open: the container opens on activeTab.
  it('a rise with initialValue 1 selects nothing at open, nor on a first sample of 1', () => {
    show([pages('r', 3, { activeTab: 2, ...channel('X:R', 'rise', { initialValue: 1 }) })]);
    expect(shown('r')).toBe(2);
    pv.push('X:R', 1);
    expect(shown('r')).toBe(2);
    pv.push('X:R', 0);
    pv.push('X:R', 1);
    expect(shown('r')).toBe(1);
  });

  it('a rise with an explicit initialValue 0: a first sample of 1 is the edge, page 1', () => {
    show([pages('r', 3, { activeTab: 2, ...channel('X:R', 'rise', { initialValue: 0 }) })]);
    expect(shown('r')).toBe(2);
    pv.push('X:R', 1);
    expect(shown('r')).toBe(1);
  });

  it('the initialValue is rounded half away from zero: 0.5 counts as 1', () => {
    show([pages('r', 3, { activeTab: 2, ...channel('X:R', 'rise', { initialValue: 0.5 }) })]);
    pv.push('X:R', 1);
    expect(shown('r')).toBe(2);
    show([pages('f', 3, { activeTab: 2, ...channel('X:F', 'fall', { initialValue: 0.5 }) })]);
    pv.push('X:F', 0);
    expect(shown('f')).toBe(0);
  });

  it('a fall never selects at open; with initialValue 1 a first value of 0 switches', () => {
    show([pages('f', 3, { activeTab: 2, ...channel('X:F', 'fall', { initialValue: 1 }) })]);
    expect(shown('f')).toBe(2);
    pv.push('X:F', 0);
    expect(shown('f')).toBe(0);
  });

  it('the placeholder before the first delivery selects nothing', () => {
    // ScriptedPV delivers a disconnected placeholder (value 0) on subscribe.
    show([pages('c', 3, channel('X:C', 'change', { initialValue: 2 }))]);
    expect(pv.listeners.get('X:C')?.size).toBe(1);
    expect(shown('c')).toBe(2);
  });

  it('change: an operator click, then a value with the same page, does not switch', () => {
    show([pages('c', 3, channel('X:C', 'change'))]);
    pv.push('X:C', 1);
    expect(shown('c')).toBe(1);
    clickTab('c', 0);
    expect(shown('c')).toBe(0);
    pv.push('X:C', 1.5);
    expect(shown('c')).toBe(0);
  });

  it('change 1, 99 (no page), 1 selects page 1 again', () => {
    show([pages('c', 3, channel('X:C', 'change'))]);
    pv.push('X:C', 1);
    clickTab('c', 0);
    pv.push('X:C', 99);
    expect(shown('c')).toBe(0);
    pv.push('X:C', 1);
    expect(shown('c')).toBe(1);
  });

  it('change at lastInt 3, then a disconnect, does not switch', () => {
    show([pages('c', 4, channel('X:C', 'change'))]);
    pv.push('X:C', 3);
    clickTab('c', 1);
    pv.push('X:C', 0, false);
    expect(shown('c')).toBe(1);
  });

  it('fall from 1, then a disconnect, does not switch', () => {
    show([pages('f', 3, { activeTab: 2, ...channel('X:F', 'fall') })]);
    pv.push('X:F', 1);
    pv.push('X:F', 0, false);
    expect(shown('f')).toBe(2);
  });

  it('a reconnect to the last connected value is no rise', () => {
    show([pages('r', 3, channel('X:R', 'rise'))]);
    pv.push('X:R', 1);
    expect(shown('r')).toBe(1);
    clickTab('r', 0);
    pv.push('X:R', 0, false);
    pv.push('X:R', 1);
    expect(shown('r')).toBe(0);
  });

  it('selects a row or a column of a page grid by its axis', () => {
    show([
      pages('g', 4, {
        pageGrid: { columns: 2 },
        ...channel('X:ROW', 'change', { axis: 'row' }),
      }),
      pages('h', 4, {
        pageGrid: { columns: 2 },
        ...channel('X:COL', 'change', { axis: 'column' }),
      }),
    ]);
    pv.push('X:ROW', 1);
    expect(shown('g')).toBe(2);
    pv.push('X:COL', 1);
    expect(shown('h')).toBe(1);
  });

  it('a merged-bar click on page 3 of a 2x2 grid, then a row-0 selection, shows page 1', () => {
    show([
      pages('g', 4, {
        pageGrid: { columns: 2 },
        ...channel('X:ROW', 'change', { axis: 'row', initialValue: 1 }),
      }),
    ]);
    clickTab('g', 3);
    expect(shown('g')).toBe(3);
    pv.push('X:ROW', 0);
    expect(shown('g')).toBe(1);
  });

  it('a selection made while the container is unmounted on an inactive page is kept', () => {
    const inner = pages('in', 3, { tabHeight: 0, ...channel('X:IN', 'change') });
    const outer: WidgetNode = {
      ...pages('out', 2, {}),
      children: [
        page('out-p0', 'out page 0'),
        { ...page('out-p1', 'out page 1'), children: [inner] },
      ],
    };
    show([outer]);
    expect(shown('in')).toBeNull();
    pv.push('X:IN', 2);
    clickTab('out', 1);
    expect(shown('in')).toBe(2);
  });

  it('first does not fire again when its container is mounted again', () => {
    const inner = pages('in', 3, channel('X:IN', 'first', { initialValue: 1 }));
    const outer: WidgetNode = {
      ...pages('out', 2, {}),
      children: [
        { ...page('out-p0', 'out page 0'), children: [inner] },
        page('out-p1', 'out page 1'),
      ],
    };
    show([outer]);
    expect(shown('in')).toBe(1);
    clickTab('in', 0);
    clickTab('out', 1);
    clickTab('out', 0);
    expect(shown('in')).toBe(0);
  });

  it('first inside an embed on an inactive tab fires once, not again on remount', async () => {
    // A fresh copy of the child on every load, as a resolver without a cache gives.
    const child = () =>
      doc('child', [pages('in', 3, channel('X:IN', 'first', { initialValue: 2 }))]);
    const resolveScreen = vi.fn(async () => child());
    const holder: WidgetNode = {
      id: 'emb',
      type: 'embedded-display',
      props: { file: 'child.screen.json' },
      geometry: { x: 10, y: 50, width: 300, height: 170 },
    };
    const outer: WidgetNode = {
      ...pages('out', 2, {}),
      children: [page('out-p0', 'out page 0'), holder],
    };
    show([outer], { resolveScreen });
    clickTab('out', 1);
    await waitFor(() => expect(shown('in')).toBe(2));
    clickTab('in', 0);
    clickTab('out', 0);
    clickTab('out', 1);
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'in 0' })).not.toBeNull());
    expect(shown('in')).toBe(0);
    expect(resolveScreen).toHaveBeenCalledTimes(2);
  });

  it('two embeds of one screen select independently', async () => {
    const child = doc('child', [pages('in', 3, channel('${P}:PAGE', 'change'))]);
    const holder = (id: string, p: string, y: number): WidgetNode => ({
      id,
      type: 'embedded-display',
      props: { file: 'child.screen.json', macros: { P: p } },
      geometry: { x: 0, y, width: 400, height: 300 },
    });
    render(
      <PVServiceProvider service={pv}>
        <ScreenRenderer
          screen={doc('top', [holder('e1', 'A', 0), holder('e2', 'B', 300)])}
          resolveScreen={async () => child}
        />
      </PVServiceProvider>
    );
    const embeds = await screen.findAllByTestId('embedded-screen');
    await waitFor(() => expect(pv.listeners.get('B:PAGE')?.size).toBe(1));
    pv.push('A:PAGE', 2);
    expect(shown('in', embeds[0]!)).toBe(2);
    expect(shown('in', embeds[1]!)).toBe(0);
    pv.push('B:PAGE', 1);
    expect(shown('in', embeds[0]!)).toBe(2);
    expect(shown('in', embeds[1]!)).toBe(1);
  });

  it('a top-level macro change resets the instance pages', () => {
    const top = doc('s', [pages('c', 3, channel('${D}:PAGE', 'change'))]);
    const view = render(
      <PVServiceProvider service={pv}>
        <ScreenRenderer screen={top} macros={{ D: 'A' }} />
      </PVServiceProvider>
    );
    pv.push('A:PAGE', 2);
    expect(shown('c')).toBe(2);
    view.rerender(
      <PVServiceProvider service={pv}>
        <ScreenRenderer screen={top} macros={{ D: 'B' }} />
      </PVServiceProvider>
    );
    expect(shown('c')).toBe(0);
    view.rerender(
      <PVServiceProvider service={pv}>
        <ScreenRenderer screen={top} macros={{ D: 'A' }} />
      </PVServiceProvider>
    );
    expect(shown('c')).toBe(0);
  });

  it('draws no disconnected cue for the page channel, which the node still names', () => {
    const { container } = show([pages('c', 2, channel('X:C', 'change'))]);
    const node = container.querySelector('[data-node-id="c"]') as HTMLElement | null;
    const wrapper = node ?? (container.querySelector('[data-pv="X:C"]') as HTMLElement);
    expect(wrapper.getAttribute('data-pv')).toBe('X:C');
    expect(wrapper.hasAttribute('data-pv-state')).toBe(false);
  });
});

describe('a page grid selected through the store', () => {
  const store = () => new PageSelectionStore();

  /** A grid of `count` pages in `columns` columns, in a scope as a screen instance gives it. */
  function grid(count: number, columns: number) {
    const s = store();
    const props = {
      tabs: Array.from({ length: count }, (_, i) => `g ${i}`),
      pageGrid: { columns },
    };
    const spec = pageSpecOf(props)!;
    const scope: PageScope = {
      store: s,
      instanceKey: '',
      token: 't',
      specs: new Map([['g', spec]]),
    };
    let select: ReturnType<typeof useSelectPage> = () => {};
    function Sender() {
      select = useSelectPage();
      return null;
    }
    const Group = widgetRegistry.get('Group')!.component;
    render(
      <PageSelectionContext.Provider value={scope}>
        <Sender />
        <Group
          id="g"
          type="Group"
          layout={{ x: 0, y: 0, width: 300, height: 200 } as never}
          props={props as never}
          isSelected={false}
          isEditing={false}
        >
          {Array.from({ length: count }, (_, i) => (
            <span key={i}>{`g page ${i}`}</span>
          ))}
        </Group>
      </PageSelectionContext.Provider>
    );
    return (index: number, axis: PageAxis) => act(() => select({ target: 'g', index, axis }));
  }

  it('a row into an empty cell keeps the page shown; a column that completes a page shows it', () => {
    const select = grid(3, 2);
    clickTab('g', 1); // (0, 1)
    select(1, 'row'); // (1, 1): no page 3
    expect(shown('g')).toBe(1);
    select(0, 'column'); // (1, 0): page 2
    expect(shown('g')).toBe(2);
  });

  it('a whole-page selection with no such page is ignored', () => {
    const select = grid(4, 2);
    select(7, 'page');
    expect(shown('g')).toBe(0);
    select(3, 'page');
    expect(shown('g')).toBe(3);
  });
});

describe('with no page scope', () => {
  it('a tabs Group keeps its own page, and a sender selects nothing', () => {
    let select: ReturnType<typeof useSelectPage> | undefined;
    function Sender() {
      select = useSelectPage();
      return null;
    }
    const Group = widgetRegistry.get('Group')!.component;
    render(
      <>
        <Sender />
        <Group
          id="g"
          type="Group"
          layout={{ x: 0, y: 0, width: 300, height: 200 } as never}
          props={{ tabs: ['g 0', 'g 1'], pageGrid: { columns: 2 } } as never}
          isSelected={false}
          isEditing={false}
        >
          <span>g page 0</span>
          <span>g page 1</span>
        </Group>
      </>
    );
    expect(shown('g')).toBe(0);
    act(() => select!({ target: 'g', index: 1 }));
    expect(shown('g')).toBe(0);
    clickTab('g', 1);
    expect(shown('g')).toBe(1);
  });
});

describe('a container only its own headers switch', () => {
  const nested = (sourceType: string) =>
    doc(
      's',
      [
        {
          ...pages('out', 2, {}),
          children: [
            {
              ...page('out-p0', 'out page 0'),
              children: [pages('in', 3, { activeTab: 1 })],
            },
            page('out-p1', 'out page 1'),
          ],
        },
      ],
      sourceType
    );
  const show = (top: ScreenJSON, extra: Partial<Parameters<typeof ScreenRenderer>[0]> = {}) => (
    <PVServiceProvider service={service}>
      <ScreenRenderer screen={top} {...extra} />
    </PVServiceProvider>
  );

  it.each(['bob-converter', 'caqtdm-converter', 'hand-authored'])(
    'keeps its page while it is hidden on another tab (%s)',
    (sourceType) => {
      render(show(nested(sourceType)));
      expect(shown('in')).toBe(1);
      clickTab('in', 2);
      expect(shown('in')).toBe(2);
      clickTab('out', 1);
      expect(shown('in')).toBeNull();
      clickTab('out', 0);
      expect(shown('in')).toBe(2);
    }
  );

  it('keeps its page inside an embedded screen that is hidden', async () => {
    const child = doc('child', [pages('in', 3, { activeTab: 1 })]);
    const embed: WidgetNode = {
      id: 'emb',
      type: 'embedded-display',
      props: { file: 'child.screen.json' },
      geometry: { x: 10, y: 50, width: 300, height: 170 },
    };
    const top = doc('top', [
      {
        ...pages('out', 2, {}),
        children: [{ ...page('out-p0', 'out page 0'), children: [embed] }, page('out-p1', 'x')],
      },
    ]);
    render(show(top, { resolveScreen: async () => structuredClone(child) }));
    await waitFor(() => expect(shown('in')).toBe(1));
    clickTab('in', 2);
    clickTab('out', 1);
    clickTab('out', 0);
    await waitFor(() => expect(shown('in')).toBe(2));
  });

  it('starts on activeTab again in a new document, and with other macros', () => {
    const top = nested('hand-authored');
    const view = render(show(top));
    clickTab('in', 2);
    view.rerender(show(top, { macros: { D: 'B' } }));
    expect(shown('in')).toBe(1);
    clickTab('in', 2);
    view.rerender(show(structuredClone(top), { macros: { D: 'B' } }));
    expect(shown('in')).toBe(1);
  });
});

describe('a page channel through the screen services', () => {
  /** loc:// channels in a LocalPVService, formulas over them evaluated locally. */
  function services() {
    const locals = new LocalPVService();
    locals.connect();
    const routed = new RoutedPVService({ 'loc://': locals }, new ScriptedPV());
    const subscriber = createLocalAwareFormulaSubscriber(locals, null);
    return { locals, routed, subscriber };
  }
  const FORMULA = {
    name: 'pg',
    kind: 'scalar',
    expression: 'A + 0',
    bindings: { A: 'loc://op?type=int&init=0' },
  } as FormulaDeclaration;
  const withFormula = (screenDoc: ScreenJSON): ScreenJSON => ({
    ...screenDoc,
    formulas: [FORMULA],
  });

  it('a formula:// page channel declared in screen.formulas switches when its loc:// operand changes', () => {
    const { locals, routed, subscriber } = services();
    render(
      <PVServiceProvider service={routed}>
        <FormulaSubscriberContext.Provider value={subscriber}>
          <ScreenRenderer
            screen={withFormula(doc('s', [pages('c', 3, channel('formula://pg', 'change'))]))}
          />
        </FormulaSubscriberContext.Provider>
      </PVServiceProvider>
    );
    expect(shown('c')).toBe(0);
    act(() => locals.put('loc://op', 2));
    expect(shown('c')).toBe(2);
  });

  it('a formula:// page channel inside an embed switches when its loc:// operand changes', async () => {
    const { locals, routed, subscriber } = services();
    const child = withFormula(doc('child', [pages('c', 3, channel('formula://pg', 'change'))]));
    render(
      <PVServiceProvider service={routed}>
        <FormulaSubscriberContext.Provider value={subscriber}>
          <ScreenRenderer
            screen={doc('top', [
              {
                id: 'emb',
                type: 'embedded-display',
                props: { file: 'child.screen.json' },
                geometry: { x: 0, y: 0, width: 400, height: 300 },
              },
            ])}
            resolveScreen={async () => child}
          />
        </FormulaSubscriberContext.Provider>
      </PVServiceProvider>
    );
    await waitFor(() => expect(shown('c')).toBe(0));
    act(() => locals.put('loc://op', 1));
    expect(shown('c')).toBe(1);
  });

  it('a stack with no bar, nested on an inactive tab, switches by a loc:// page channel', () => {
    const { locals, routed } = services();
    const stack = pages('st', 3, {
      tabs: ['', '', ''],
      tabHeight: 0,
      ...channel('loc://pg', 'change'),
    });
    const outer: WidgetNode = {
      ...pages('out', 2, {}),
      children: [
        page('out-p0', 'out page 0'),
        { ...page('out-p1', 'out page 1'), children: [stack] },
      ],
    };
    render(
      <PVServiceProvider service={routed}>
        <ScreenRenderer screen={doc('s', [outer], 'caqtdm-converter')} />
      </PVServiceProvider>
    );
    act(() => locals.put('loc://pg', 2));
    clickTab('out', 1);
    expect(shown('st')).toBe(2);
    act(() => locals.put('loc://pg', 1));
    expect(shown('st')).toBe(1);
  });

  it('an embed retargeted away and back starts its pages afresh', async () => {
    const pv = new ScriptedPV();
    const childA = doc('a', [pages('in', 3, channel('X:IN', 'change'))]);
    const childB = doc('b', [label('b-l', 'Screen B', 0)]);
    const top = (file: string) =>
      doc('top', [
        {
          id: 'emb',
          type: 'embedded-display',
          props: { file },
          geometry: { x: 0, y: 0, width: 400, height: 300 },
        },
      ]);
    const resolveScreen = async (ref: string) => (ref.startsWith('b') ? childB : childA);
    const view = render(
      <PVServiceProvider service={pv}>
        <ScreenRenderer screen={top('a.screen.json')} resolveScreen={resolveScreen} />
      </PVServiceProvider>
    );
    const again = (file: string) =>
      view.rerender(
        <PVServiceProvider service={pv}>
          <ScreenRenderer screen={top(file)} resolveScreen={resolveScreen} />
        </PVServiceProvider>
      );
    await waitFor(() => expect(shown('in')).toBe(0));
    pv.push('X:IN', 2);
    expect(shown('in')).toBe(2);
    // A new top document naming the same file keeps the embed's pages.
    again('a.screen.json');
    await waitFor(() => expect(shown('in')).toBe(2));
    again('b.screen.json');
    await screen.findByText('Screen B');
    again('a.screen.json');
    await waitFor(() => expect(shown('in')).toBe(0));
  });
});
