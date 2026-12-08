// A node's `rotation` turns it once: the renderer turns the node's box, unless
// its widget draws the rotation itself (a picture turns its image about its
// centre), when the two turns would add up.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ActionHostContext } from '../actions/ActionHostContext.js';
import type { ActionHost } from '../actions/ActionHostContext.js';
import { irDrawsOwnRotation } from './irMap.js';
import { ScreenRenderer } from './ScreenRenderer.js';

let service: MockPVService;

beforeAll(() => registerBuiltinWidgets());
beforeEach(() => {
  service = new MockPVService();
  service.connect();
});
afterEach(() => {
  cleanup();
  service.disconnect();
});

const host = {
  resolveManifest: vi.fn<ActionHost['resolveManifest']>(() => '/view/x'),
  navigate: vi.fn<ActionHost['navigate']>(),
  openWindow: vi.fn<ActionHost['openWindow']>(),
  close: vi.fn<ActionHost['close']>(),
  showError: vi.fn<ActionHost['showError']>(),
} satisfies ActionHost;

function renderNode(
  type: string,
  props: Record<string, unknown>,
  rootProps: Record<string, unknown> = {},
  size: { width: number; height: number } = { width: 30, height: 30 }
): HTMLElement {
  const node: WidgetNode = {
    id: 'turned',
    type,
    props: props as Record<string, PropertyValue>,
    geometry: { x: 10, y: 10, ...size },
  };
  const screen: ScreenJSON = {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'turned',
    metadata: {
      title: 'turned',
      source: { type: 'hand-authored' },
      size: { width: 100, height: 100 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: rootProps as Record<string, PropertyValue>,
      geometry: { x: 0, y: 0, width: 100, height: 100 },
      children: [node],
    },
  };
  const { container } = render(
    <PVServiceProvider service={service}>
      <ActionHostContext.Provider value={host}>
        <ScreenRenderer screen={screen} />
      </ActionHostContext.Provider>
    </PVServiceProvider>
  );
  return container.querySelector<HTMLElement>('[data-node-id="turned"]')!;
}

describe('rotation', () => {
  it('turns a picture once, about the centre of its image', () => {
    const wrapper = renderNode('image-view', { src: 'arrow.png', rotation: 30 });
    expect(wrapper.style.transform).toBe('');
    expect(wrapper.querySelector('img')?.style.transform).toBe('rotate(30deg)');
  });

  it('still turns the box of a node whose widget does not draw its rotation', () => {
    expect(irDrawsOwnRotation('rectangle')).toBe(false);
    const wrapper = renderNode('rectangle', { rotation: 40 });
    expect(wrapper.style.transform).toBe('rotate(40deg)');
  });

  it('turns a converted Phoebus label once: its text reads up its tall box', () => {
    const wrapper = renderNode(
      'text-label',
      { text: 'LOGIC', rotation: 270 },
      { phoebusAlarms: { MINOR: '#ffff00', MAJOR: '#ff0000' } },
      { width: 25, height: 122 }
    );
    expect(wrapper.style.transform).toBe('');
    // The text is laid out in a 122 x 25 box, turned about the label's centre.
    const turned = wrapper.querySelector<HTMLElement>('[style*="rotate"]')!;
    expect(turned.style.transform).toBe('rotate(270deg)');
    expect(turned.style.width).toBe('122px');
    expect(turned.style.height).toBe('25px');
  });

  it('turns the whole box of any other label once', () => {
    const wrapper = renderNode('text-label', { text: 'LOGIC', rotation: 30 });
    expect(wrapper.style.transform).toBe('');
    expect(wrapper.querySelectorAll('[style*="rotate"]')).toHaveLength(1);
    expect(wrapper.querySelector<HTMLElement>('[style*="rotate"]')!.style.transform).toBe(
      'rotate(30deg)'
    );
  });
});
