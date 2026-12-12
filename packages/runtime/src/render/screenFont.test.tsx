// A converted Phoebus, EDM, caQtDM or Qt Designer screen draws its text in
// the render profile's screen font; a native screen keeps the house font, and an embed draws in the
// font of its own source, whatever embeds it.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { RENDER_PROFILES, registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';

const SCREEN_FONT = RENDER_PROFILES.edm.screenFont!;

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

function wrap(children: ReactNode) {
  return <PVServiceProvider service={service}>{children}</PVServiceProvider>;
}

function doc(id: string, sourceType: string, child: WidgetNode): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id,
    metadata: { title: id, source: { type: sourceType }, size: { width: 300, height: 200 } },
    macros: [],
    root: {
      id: `${id}-root`,
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 300, height: 200 },
      children: [child],
    },
  };
}

const label = (text: string): WidgetNode => ({
  id: 'l',
  type: 'text-label',
  props: { text },
  geometry: { x: 0, y: 0, width: 100, height: 20 },
});

const embed: WidgetNode = {
  id: 'e',
  type: 'embedded-display',
  props: { file: 'inner.screen.json' },
  geometry: { x: 0, y: 40, width: 200, height: 100 },
};

function fontOf(el: HTMLElement) {
  return { var: el.style.getPropertyValue('--canopy-font-screen'), family: el.style.fontFamily };
}

describe('screen font', () => {
  it.each(['bob-converter', 'edl-converter', 'caqtdm-converter', 'ui-converter'])(
    'a %s screen draws in the screen font',
    (type) => {
      render(wrap(<ScreenRenderer screen={doc('s', type, label('x'))} />));
      expect(fontOf(screen.getByTestId('screen-root'))).toEqual({
        var: SCREEN_FONT,
        family: SCREEN_FONT,
      });
    }
  );

  it.each(['hand-authored', 'screen-builder'])(
    'a %s screen sets no font: it draws as before',
    (type) => {
      render(wrap(<ScreenRenderer screen={doc('s', type, label('x'))} />));
      expect(fontOf(screen.getByTestId('screen-root'))).toEqual({ var: '', family: '' });
    }
  );

  it('carbon mode keeps the house font on a converted screen', () => {
    render(
      wrap(<ScreenRenderer screen={doc('s', 'bob-converter', label('x'))} renderMode="carbon" />)
    );
    expect(fontOf(screen.getByTestId('screen-root'))).toEqual({ var: '', family: '' });
  });

  it('a native screen embedded in a converted one returns to the house font', async () => {
    const resolveScreen = vi.fn().mockResolvedValue(doc('inner', 'hand-authored', label('in')));
    render(
      wrap(
        <ScreenRenderer
          screen={doc('outer', 'bob-converter', embed)}
          resolveScreen={resolveScreen}
        />
      )
    );
    await screen.findByText('in');
    expect(fontOf(screen.getByTestId('embedded-screen'))).toEqual({
      var: 'initial',
      family: 'var(--canopy-font-ui)',
    });
  });

  it('a converted screen embedded in a native one draws in the screen font', async () => {
    const resolveScreen = vi.fn().mockResolvedValue(doc('inner', 'edl-converter', label('in')));
    render(
      wrap(
        <ScreenRenderer
          screen={doc('outer', 'hand-authored', embed)}
          resolveScreen={resolveScreen}
        />
      )
    );
    await screen.findByText('in');
    expect(fontOf(screen.getByTestId('embedded-screen'))).toEqual({
      var: SCREEN_FONT,
      family: SCREEN_FONT,
    });
  });

  it('an embed in the font of its host sets nothing of its own', async () => {
    const resolveScreen = vi.fn().mockResolvedValue(doc('inner', 'bob-converter', label('in')));
    render(
      wrap(
        <ScreenRenderer
          screen={doc('outer', 'bob-converter', embed)}
          resolveScreen={resolveScreen}
        />
      )
    );
    await screen.findByText('in');
    expect(fontOf(screen.getByTestId('embedded-screen'))).toEqual({ var: '', family: '' });
  });
});
