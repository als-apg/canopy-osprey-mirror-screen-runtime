// A `tabs` node that names its pages renders them one at a time under its
// headers; which page shows belongs to each rendered instance, so two embeds
// of one tabbed screen switch independently. A `tabs` node without page
// titles renders every child, as a group, as before.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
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

function doc(id: string, children: WidgetNode[]): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id,
    metadata: { title: id, source: { type: 'hand-authored' }, size: { width: 400, height: 300 } },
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
