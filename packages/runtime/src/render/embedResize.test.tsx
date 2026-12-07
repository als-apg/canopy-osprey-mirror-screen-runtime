// An embedded-display's `resize` fits the embedded screen to the node's box:
// scroll, fit, stretch, size-to-content or crop. Without it the screen is drawn
// at its own size and cut at the box, as before.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON } from '@slaclab/canopy-screen-ir';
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

function wrap(children: ReactNode) {
  return <PVServiceProvider service={service}>{children}</PVServiceProvider>;
}

/** A 400 x 300 screen embedding `embedProps` in a 300 x 200 box. */
function host(embedProps: Record<string, PropertyValue>): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'host',
    metadata: {
      title: 'host',
      source: { type: 'hand-authored' },
      size: { width: 400, height: 300 },
    },
    macros: [],
    root: {
      id: 'h-root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 300 },
      children: [
        {
          id: 'h-embed',
          type: 'embedded-display',
          props: { file: 'panel.screen.json', ...embedProps },
          geometry: { x: 10, y: 10, width: 300, height: 200 },
        },
      ],
    },
  };
}

/** A 100 x 50 screen. */
const PANEL: ScreenJSON = {
  schemaVersion: '1.0',
  kind: 'screen',
  id: 'panel',
  metadata: { title: 'panel', source: { type: 'hand-authored' }, size: { width: 100, height: 50 } },
  macros: [],
  root: {
    id: 'p-root',
    type: 'text-label',
    props: { text: 'panel content' },
    geometry: { x: 0, y: 0, width: 100, height: 20 },
  },
};

async function embedded(props: Record<string, PropertyValue>): Promise<HTMLElement> {
  render(
    wrap(<ScreenRenderer screen={host(props)} resolveScreen={vi.fn().mockResolvedValue(PANEL)} />)
  );
  await screen.findByText('panel content');
  return screen.getByTestId('embedded-screen');
}

/** The element the screen is drawn in: the embed's own box, or the wrapper a mode adds. */
function content(box: HTMLElement): HTMLElement {
  return box.firstElementChild as HTMLElement;
}

describe('embedded-display resize', () => {
  it('without resize draws the screen at its own size, cut at the box, as before', async () => {
    const box = await embedded({});
    expect(box.dataset.resize).toBeUndefined();
    expect(box.style.overflow).toBe('hidden');
    expect(box.style.width).toBe('100%');
    expect(content(box).style.transform).toBe('');
    expect(content(box).style.width).toBe('100px');
  });

  it('scroll draws the screen at its own size in a box with scroll bars', async () => {
    const box = await embedded({ resize: 'scroll' });
    expect(box.style.overflow).toBe('auto');
    expect(content(box).style.width).toBe('100px');
    expect(content(box).style.height).toBe('50px');
    expect(content(box).style.transform).toBe('');
  });

  it('fit scales the screen to fit the box, its aspect kept', async () => {
    const box = await embedded({ resize: 'fit' });
    expect(box.style.overflow).toBe('hidden');
    expect(content(box).style.transform).toBe('scale(3)');
    expect(content(box).style.transformOrigin).toBe('0 0');
  });

  it('stretch scales each axis of the screen to the box', async () => {
    const box = await embedded({ resize: 'stretch' });
    expect(content(box).style.transform).toBe('scale(3, 4)');
  });

  it('size-to-content gives the node the size of the screen', async () => {
    const box = await embedded({ resize: 'size-to-content' });
    expect(box.style.width).toBe('100px');
    expect(box.style.height).toBe('50px');
    const node = box.parentElement as HTMLElement;
    expect(node.style.width).toBe('');
    expect(node.style.height).toBe('');
    expect(node.style.left).toBe('10px');
  });

  it('crop draws the screen at its own size, cut at the box', async () => {
    const box = await embedded({ resize: 'crop' });
    expect(box.style.overflow).toBe('hidden');
    expect(box.style.width).toBe('100%');
    expect(content(box).style.transform).toBe('');
  });
});
