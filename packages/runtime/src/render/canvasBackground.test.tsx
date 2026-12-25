// The absolute-canvas root paints its backgroundColor prop. After role
// resolution that prop is a resolved CSS string, so a converted
// `Display_Background` role paints as its scheme variable and an out-of-scheme
// role as `light-dark(...)`. jsdom drops `light-dark()` from element.style, so
// the assertions record the string handed to the canvas's style setter rather
// than reading it back; the per-mode paint is covered by the e2e suite.
//
// A screen stating `colorMode: light` (every caQtDM screen) draws in the light
// mode under either viewer theme, and a caQtDM one paints Qt's light window
// colour under its nodes: at the top root, and at an embed root only where
// the embed's mode differs from its host's.

import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { canopyDefaultFlat } from '@slaclab/canopy-screen-ir';
import type { PropertyValue, ScreenJSON } from '@slaclab/canopy-screen-ir';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import { ScreenRenderer } from './ScreenRenderer.js';
import { setMode } from '../theme/modeStore.js';
import { pointerOn } from '../../test/pointer.js';

let service: MockPVService;
let restoreSetter: (() => void) | undefined;
let assigned: Array<{ style: CSSStyleDeclaration; value: string }>;

beforeAll(() => {
  registerBuiltinWidgets();
});

beforeEach(() => {
  service = new MockPVService();
  service.connect();
  assigned = [];
  const proto = CSSStyleDeclaration.prototype;
  const original = Object.getOwnPropertyDescriptor(proto, 'backgroundColor');
  if (!original?.set) throw new Error('jsdom has no backgroundColor setter on the prototype');
  Object.defineProperty(proto, 'backgroundColor', {
    ...original,
    set(this: CSSStyleDeclaration, value: string) {
      assigned.push({ style: this, value });
      original.set!.call(this, value);
    },
  });
  restoreSetter = () => Object.defineProperty(proto, 'backgroundColor', original);
});

afterEach(() => {
  cleanup();
  service.disconnect();
  restoreSetter?.();
  restoreSetter = undefined;
  setMode('light');
});

function wrap(children: ReactNode) {
  return <PVServiceProvider service={service}>{children}</PVServiceProvider>;
}

function doc(backgroundColor: PropertyValue): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'canvas-bg',
    metadata: { title: 't', source: { type: 'hand-authored' }, size: { width: 300, height: 100 } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { backgroundColor },
      geometry: { x: 0, y: 0, width: 300, height: 100 },
      children: [],
    },
  };
}

function canvas(): HTMLElement {
  const el = screen.getByTestId('screen-root').firstElementChild;
  if (!(el instanceof HTMLElement)) throw new Error('no canvas element under screen-root');
  return el;
}

/** The backgroundColor strings handed to the canvas element's style. */
function canvasBackgrounds(): string[] {
  const style = canvas().style;
  return assigned.filter((a) => a.style === style).map((a) => a.value);
}

const displayBackground = canopyDefaultFlat.roles.indexOf('Display_Background');

describe('absolute-canvas background', () => {
  it('paints a converted Display_Background role as its scheme variable', () => {
    expect(displayBackground).toBeGreaterThanOrEqual(0);
    render(
      wrap(<ScreenRenderer screen={doc({ $role: 'Display_Background', fallback: '#ffffff' })} />)
    );
    const expected = `var(--cr-${displayBackground}, #ffffff)`;
    expect(canvasBackgrounds()).toEqual([expected]);
    expect(canvas().style.backgroundColor).toBe(expected);
  });

  it('paints an out-of-scheme role as light-dark() of its fallbacks', () => {
    render(
      wrap(
        <ScreenRenderer
          screen={doc({ $role: 'site.panel', fallback: '#101010', fallbackDark: '#efefef' })}
        />
      )
    );
    expect(canvasBackgrounds()).toEqual(['light-dark(#101010, #efefef)']);
  });

  it('paints an out-of-scheme role without fallbackDark with its fallback in both modes', () => {
    render(wrap(<ScreenRenderer screen={doc({ $role: 'site.panel', fallback: '#101010' })} />));
    expect(canvasBackgrounds()).toEqual(['light-dark(#101010, #101010)']);
  });

  it('paints a literal background unchanged', () => {
    render(wrap(<ScreenRenderer screen={doc('#123456')} />));
    expect(canvasBackgrounds()).toEqual(['#123456']);
    expect(canvas().style.backgroundColor).toBe('rgb(18, 52, 86)');
  });
});

/** A screen of `source`, stating `colorMode` when given. */
function sourced(
  source: string,
  options: {
    colorMode?: 'light';
    backgroundColor?: PropertyValue;
    children?: ScreenJSON['root']['children'];
    id?: string;
  } = {}
): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: options.id ?? 'sourced',
    metadata: {
      title: 't',
      source: { type: source },
      size: { width: 300, height: 100 },
      ...(options.colorMode ? { colorMode: options.colorMode } : {}),
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props:
        options.backgroundColor === undefined ? {} : { backgroundColor: options.backgroundColor },
      geometry: { x: 0, y: 0, width: 300, height: 100 },
      children: options.children ?? [],
    },
  };
}

const EMBED = {
  id: 'inc',
  type: 'embedded-display',
  props: { file: 'child.screen.json' },
  geometry: { x: 0, y: 0, width: 200, height: 80 },
};

function root(): HTMLElement {
  return screen.getByTestId('screen-root');
}

/** The backgroundColor strings handed to `el`'s style. */
function backgroundsOf(el: HTMLElement): string[] {
  return assigned.filter((a) => a.style === el.style).map((a) => a.value);
}

describe('a screen in the light colour mode', () => {
  it("draws a caQtDM screen light under the dark theme, on Qt's window colour", () => {
    setMode('dark');
    render(wrap(<ScreenRenderer screen={sourced('caqtdm-converter', { colorMode: 'light' })} />));
    expect(root().dataset.theme).toBe('light');
    expect(root().style.colorScheme).toBe('light');
    expect(backgroundsOf(root())).toEqual(['#efefef']);
    // Carbon's tokens resolve light around it.
    expect(root().closest('.cds--white')).not.toBeNull();
  });

  it('sets its mode once and ignores theme flips', () => {
    render(wrap(<ScreenRenderer screen={sourced('caqtdm-converter', { colorMode: 'light' })} />));
    expect(root().dataset.theme).toBe('light');
    act(() => setMode('dark'));
    expect(root().dataset.theme).toBe('light');
    expect(root().style.colorScheme).toBe('light');
    act(() => setMode('light'));
    act(() => setMode('dark'));
    expect(root().dataset.theme).toBe('light');
  });

  it('lets a stated canvas background win over the light canvas', () => {
    setMode('dark');
    render(
      wrap(
        <ScreenRenderer
          screen={sourced('caqtdm-converter', { colorMode: 'light', backgroundColor: '#123456' })}
        />
      )
    );
    // The root's light canvas lies under the stated one, which the canvas paints.
    expect(canvasBackgrounds()).toEqual(['#123456']);
    expect(canvas().style.backgroundColor).toBe('rgb(18, 52, 86)');
  });

  it('leaves a caQtDM screen without colorMode as today under the dark theme', () => {
    setMode('dark');
    render(wrap(<ScreenRenderer screen={sourced('caqtdm-converter')} />));
    expect(root().dataset.theme).toBe('dark');
    expect(root().style.colorScheme).toBe('dark');
    expect(backgroundsOf(root())).toEqual([]);
    expect(root().closest('.cds--white')).toBeNull();
    act(() => setMode('light'));
    expect(root().dataset.theme).toBe('light');
  });

  it('paints no canvas for a light screen of another source, but draws it light', () => {
    setMode('dark');
    render(wrap(<ScreenRenderer screen={sourced('hand-authored', { colorMode: 'light' })} />));
    expect(root().dataset.theme).toBe('light');
    expect(backgroundsOf(root())).toEqual([]);
  });

  it('keeps a field-less embed inside a light screen light under the dark theme, unpainted', async () => {
    setMode('dark');
    const child = sourced('caqtdm-converter', { id: 'child' });
    render(
      wrap(
        <ScreenRenderer
          screen={sourced('caqtdm-converter', { colorMode: 'light', children: [EMBED] })}
          resolveScreen={vi.fn().mockResolvedValue(child)}
        />
      )
    );
    const embed = await screen.findByTestId('embedded-screen');
    // It takes the enclosing screen's mode, not the viewer's: no scheme root
    // of its own, and transparent, as a caInclude is.
    expect(embed.dataset.theme).toBeUndefined();
    expect(embed.classList.contains('canopy-screen')).toBe(false);
    expect(backgroundsOf(embed)).toEqual([]);
    expect(embed.closest('[data-theme]')).toBe(root());
    expect(root().dataset.theme).toBe('light');
  });

  it('gives a light embed inside a screen following the viewer its own light root', async () => {
    setMode('dark');
    const child = sourced('caqtdm-converter', { id: 'child', colorMode: 'light' });
    render(
      wrap(
        <ScreenRenderer
          screen={sourced('hand-authored', { children: [EMBED] })}
          resolveScreen={vi.fn().mockResolvedValue(child)}
        />
      )
    );
    const embed = await screen.findByTestId('embedded-screen');
    expect(root().dataset.theme).toBe('dark');
    expect(embed.dataset.theme).toBe('light');
    expect(embed.classList.contains('canopy-screen')).toBe(true);
    expect(embed.dataset.scheme).toBe(canopyDefaultFlat.meta.flatHash);
    expect(embed.style.colorScheme).toBe('light');
    expect(backgroundsOf(embed)).toEqual(['#efefef']);
    expect(embed.querySelector('.cds--white')).not.toBeNull();
    act(() => setMode('light'));
    act(() => setMode('dark'));
    expect(embed.dataset.theme).toBe('light');
  });

  it('draws the hover label of a light screen light under the dark theme', () => {
    setMode('dark');
    render(
      wrap(
        <ScreenRenderer
          screen={sourced('caqtdm-converter', {
            colorMode: 'light',
            children: [
              {
                id: 'area',
                type: 'rectangle',
                props: { hoverLabel: 'Tip' },
                geometry: { x: 10, y: 10, width: 100, height: 50 },
              },
            ],
          })}
        />
      )
    );
    const wrapper = document.querySelector<HTMLElement>('[data-node-id="area"]')!;
    pointerOn(wrapper);
    const chip = screen.getByText('Tip').closest<HTMLElement>('[data-canopy-hover-label]')!;
    expect(chip.dataset.theme).toBe('light');
    act(() => setMode('light'));
    act(() => setMode('dark'));
    expect(chip.dataset.theme).toBe('light');
  });

  it("draws the hover label of a screen following the viewer in the viewer's mode", () => {
    setMode('dark');
    render(
      wrap(
        <ScreenRenderer
          screen={sourced('caqtdm-converter', {
            children: [
              {
                id: 'area',
                type: 'rectangle',
                props: { hoverLabel: 'Tip' },
                geometry: { x: 10, y: 10, width: 100, height: 50 },
              },
            ],
          })}
        />
      )
    );
    pointerOn(document.querySelector<HTMLElement>('[data-node-id="area"]')!);
    const chip = screen.getByText('Tip').closest<HTMLElement>('[data-canopy-hover-label]')!;
    expect(chip.dataset.theme).toBe('dark');
    act(() => setMode('light'));
    expect(chip.dataset.theme).toBe('light');
  });
});
