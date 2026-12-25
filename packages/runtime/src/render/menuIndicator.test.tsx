// A Qt push button with a menu shows Qt's menu indicator (QPushButton::setMenu,
// carowcolmenu.cpp:123-130, 329-333); other sources' buttons draw none.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(cleanup);

const TWO = [
  { type: 'open_webpage', url: 'https://example.org/help.html', description: '1' },
  { type: 'open_webpage', url: 'https://example.org/more.html', description: '2' },
];

function draw(source: string, props: Record<string, unknown>) {
  const screen: ScreenJSON = {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: { title: 's', source: { type: source }, size: { width: 400, height: 200 } },
    macros: [],
    root: {
      id: 'r',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 400, height: 200 },
      children: [
        {
          id: 'help',
          type: 'regular-button',
          props: { label: 'Help', ...props },
          geometry: { x: 200, y: 160, width: 160, height: 25 },
        },
      ],
    },
  };
  render(
    <PVServiceProvider service={new MockPVService()}>
      <ScreenRenderer screen={screen} />
    </PVServiceProvider>
  );
  return document.querySelector<HTMLElement>('[data-node-id="help"]')!;
}

describe('the menu indicator', () => {
  it('a caQtDM button whose click opens a menu shows it at the bottom right', () => {
    const node = draw('caqtdm-converter', { actions: TWO, actionsAsMenu: true });
    const arrow = node.querySelector<SVGElement>('[data-menu-indicator]');
    expect(arrow).not.toBeNull();
    expect(arrow!.style.right).toBe('4px');
    expect(arrow!.style.bottom).toBe('4px');
  });

  it('a button that runs its actions at once shows none', () => {
    expect(
      draw('caqtdm-converter', { actions: TWO }).querySelector('[data-menu-indicator]')
    ).toBeNull();
  });

  it('a menu button of a non-Qt source shows none', () => {
    const node = draw('bob-converter', { actions: TWO, actionsAsMenu: true });
    expect(node.querySelector('[data-menu-indicator]')).toBeNull();
  });
});
