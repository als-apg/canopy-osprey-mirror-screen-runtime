// What an embedded screen that cannot be drawn says in the screen: the file
// name and the reason, never the address it was fetched from; and a screen
// that embeds itself is a cycle at once, even where the host resolves refs
// itself and gives the renderer no top path (its own content is not drawn a
// second time over itself).

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';
import { fileNameOf, loadFailure } from './nodeBoxes.js';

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

function including(file: string): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'recursive_bad',
    metadata: {
      title: 'recursive_bad',
      source: { type: 'caqtdm-converter' },
      size: { width: 316, height: 156 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 316, height: 156 },
      children: [
        {
          id: 'inc',
          type: 'embedded-display',
          props: { file },
          geometry: { x: 2, y: 3, width: 316, height: 156 },
        },
        {
          id: 'label',
          type: 'text-label',
          props: { text: 'TextLabel' },
          geometry: { x: 266, y: 18, width: 47, height: 13 },
        },
      ],
    },
  };
}

describe('an embed that cannot be drawn', () => {
  it('names the file and the reason, not the fetch address', async () => {
    const resolveScreen = vi
      .fn()
      .mockRejectedValue(
        new Error(
          '404 Not Found fetching http://127.0.0.1:31188/x/y/drafts/caqtdm-pages/object_quad.screen.json'
        )
      );
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={including('drafts/caqtdm-pages/object_quad.screen.json')}
          resolveScreen={resolveScreen}
        />
      </PVServiceProvider>
    );
    const box = await screen.findByTestId('widget-error');
    expect(box.textContent).toContain('Failed to load object_quad.screen.json');
    expect(box.textContent).toContain('404 Not Found');
    expect(box.textContent).not.toContain('http');
    expect(box.textContent).not.toContain('drafts/');
    expect(box.getAttribute('title')).not.toContain('http');
  });

  it('a screen embedding itself is a cycle at the first include', async () => {
    // The host resolves the ref itself (no screenPath): the fetched document
    // is a copy of the top one.
    const top = including('recursive_bad.screen.json');
    const resolveScreen = vi.fn().mockResolvedValue(structuredClone(top));
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={top} resolveScreen={resolveScreen} />
      </PVServiceProvider>
    );
    const box = await screen.findByTestId('widget-error');
    expect(box.textContent).toContain('Embedded screen cycle');
    expect(box.textContent).toContain('recursive_bad.screen.json');
    // The top screen's label alone: no copy of it drawn over itself.
    expect(screen.getAllByText('TextLabel')).toHaveLength(1);
  });

  it('a different screen of the same id is embedded', async () => {
    const other = { ...including('x.screen.json'), root: { ...including('x').root, children: [] } };
    const resolveScreen = vi.fn().mockResolvedValue(other);
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={including('other.screen.json')} resolveScreen={resolveScreen} />
      </PVServiceProvider>
    );
    expect(await screen.findByTestId('embedded-screen')).not.toBeNull();
    expect(screen.queryByTestId('widget-error')).toBeNull();
  });
});

describe('the notice text', () => {
  it('keeps the reason and drops any address', () => {
    expect(loadFailure('404 Not Found fetching http://h:1/a/b.screen.json')).toBe('404 Not Found');
    expect(loadFailure('network error at https://h/a.json')).toBe('network error at');
    expect(loadFailure('http://h/a.json')).toBe('the file could not be loaded');
    expect(loadFailure('Unexpected token < in JSON')).toBe('Unexpected token < in JSON');
  });

  it('takes the last path segment as the file name', () => {
    expect(fileNameOf('drafts/caqtdm-pages/object_quad.screen.json')).toBe(
      'object_quad.screen.json'
    );
    expect(fileNameOf('a.screen.json?rev=3')).toBe('a.screen.json');
    expect(fileNameOf('a.screen.json')).toBe('a.screen.json');
  });
});
