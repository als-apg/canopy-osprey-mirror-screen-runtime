// A `tabs` node that names its pages renders them one at a time under its
// headers; which page shows belongs to each rendered instance, so two embeds
// of one tabbed screen switch independently. A `tabs` node without page
// titles renders every child, as a group, as before.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { ReactNode } from 'react';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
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
  it('a tabs node without page titles renders every child, as before', () => {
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
