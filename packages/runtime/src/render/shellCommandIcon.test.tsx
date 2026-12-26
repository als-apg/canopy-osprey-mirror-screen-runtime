// caQtDM's caShellCommand draws its exclamation.png at the left, 0.9 of the
// button's height (cashellcommand.cpp:30, imagepushbutton.cpp:79-88), the
// label after it; CANOPY draws its own icon of that box there (ND-108). Other
// sources keep the launch glyph.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(cleanup);

function screenOf(source: string, props: Record<string, unknown>): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: { title: 's', source: { type: source }, size: { width: 300, height: 100 } },
    macros: [],
    root: {
      id: 'r',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 300, height: 100 },
      children: [
        {
          id: 'sh',
          type: 'shell-command-button',
          props: { command: '1 1', ...props },
          geometry: { x: 31, y: 80, width: 150, height: 21 },
        },
      ],
    },
  };
}

function draw(source: string, props: Record<string, unknown>) {
  const s = new MockPVService();
  render(
    <PVServiceProvider service={s}>
      <ScreenRenderer screen={screenOf(source, props)} />
    </PVServiceProvider>
  );
  return document.querySelector<HTMLElement>('[data-node-id="sh"]')!;
}

describe('a caQtDM shell command', () => {
  it('draws its icon at the left, 0.9 of its height', () => {
    const node = draw('caqtdm-converter', { showIcon: true });
    const img = node.querySelector('img')!;
    expect(img.getAttribute('src')).toMatch(/^data:image\/svg\+xml,/);
    expect(img.style.height).toBe(`${Math.round(21 * 0.9)}px`);
    expect(img.style.width).toBe(`${Math.round(Math.round(21 * 0.9) * (15 / 20) * 0.85)}px`);
    expect(img.style.marginLeft).toBe('1px');
    expect(node.querySelector('svg')).toBeNull();
  });

  it('draws its label after the pixmap', () => {
    const node = draw('caqtdm-converter', { showIcon: true, label: 'listing' });
    expect(node.querySelector('img')).not.toBeNull();
    expect(node.textContent).toContain('listing');
  });

  it('a labelled one without showIcon draws no pixmap', () => {
    const node = draw('caqtdm-converter', { label: 'Action' });
    expect(node.querySelector('img')).toBeNull();
  });

  it('a PyDM shell command keeps the launch glyph', () => {
    const node = draw('ui-converter', { showIcon: true });
    expect(node.querySelector('img')).toBeNull();
    expect(node.querySelector('svg')).not.toBeNull();
  });
});
