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
