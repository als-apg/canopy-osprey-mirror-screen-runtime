// The stand-in for a widget the viewer cannot draw is read on any canvas: it
// brings its own ground and text, not a grey that sinks into the screen.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON } from '@slaclab/canopy-screen-ir';
import { PLACEHOLDER_GROUND, PLACEHOLDER_TEXT } from './nodeBoxes.js';
import { ScreenRenderer } from './ScreenRenderer.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(cleanup);

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lum = (h: string) =>
  hex(h)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i]!, 0);
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};
const fallback = (v: string) => /(#[0-9a-f]{6})\)+$/i.exec(v)![1]!;

describe('the unknown-widget placeholder', () => {
  it('draws its text on its own ground', () => {
    const doc: ScreenJSON = {
      schemaVersion: '1.0',
      kind: 'screen',
      id: 'p',
      metadata: {
        title: 'p',
        source: { type: 'caqtdm-converter' },
        size: { width: 200, height: 60 },
      },
      macros: [],
      root: {
        id: 'r',
        type: 'absolute-canvas',
        props: { backgroundColor: '#a0a0a4' },
        geometry: { x: 0, y: 0, width: 200, height: 60 },
        children: [
          {
            id: 'calc',
            type: 'caCalc' as never,
            props: {},
            geometry: { x: 10, y: 10, width: 100, height: 20 },
          },
        ],
      },
    };
    const s = new MockPVService();
    render(
      <PVServiceProvider service={s}>
        <ScreenRenderer screen={doc} />
      </PVServiceProvider>
    );
    const box = screen.getByTestId('widget-placeholder');
    expect(box.style.background).toContain('#ffffff');
    expect(box.style.color).toContain('#525252');
  });

  it('reads at 4.5:1 or more without a host theme', () => {
    expect(
      contrast(fallback(PLACEHOLDER_TEXT), fallback(PLACEHOLDER_GROUND))
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('reads at 4.5:1 or more in the dark Carbon theme', () => {
    // g100: text-secondary #c6c6c6 on layer-01 #262626.
    expect(contrast('#c6c6c6', '#262626')).toBeGreaterThanOrEqual(4.5);
  });
});

// A caCalc caQtDM computes but the converter does not carry is drawn as
// caCalc's own label box with no text: black on Qt::lightGray, the colours its
// constructor sets (cacalc.cpp:32-50), and the reason in the hover. It stays a
// placeholder for the record (data-testid="widget-placeholder").
describe('a caCalc that is not converted', () => {
  function draw(source: string, originalClass: string): HTMLElement {
    const doc: ScreenJSON = {
      schemaVersion: '1.0',
      kind: 'screen',
      id: 'p',
      metadata: {
        title: 'p',
        source: { type: source as never },
        size: { width: 200, height: 60 },
      },
      macros: [],
      root: {
        id: 'r',
        type: 'absolute-canvas',
        props: { backgroundColor: '#a0a0a4' },
        geometry: { x: 0, y: 0, width: 200, height: 60 },
        children: [
          {
            id: 'calc',
            type: 'unknown-widget',
            props: {
              originalClass,
              hoverLabel: "Not converted: caCalc 'tab': its calc cannot be carried",
              hoverLabelAlways: true,
            },
            geometry: { x: 10, y: 10, width: 51, height: 21 },
          },
        ],
      },
    };
    render(
      <PVServiceProvider service={new MockPVService()}>
        <ScreenRenderer screen={doc} />
      </PVServiceProvider>
    );
    return screen.getByTestId('widget-placeholder');
  }

  it('from caQtDM is the empty light-grey label box, the reason in the hover', () => {
    const box = draw('caqtdm-converter', 'caCalc');
    expect(box.textContent).toBe('');
    expect(box.style.backgroundColor).toBe('rgb(192, 192, 192)');
    expect(box.style.borderStyle).toBe('');
    expect(box.title).toBe("Not converted: caCalc 'tab': its calc cannot be carried");
  });

  it('from caQtDM, of another class, is the named stand-in', () => {
    expect(draw('caqtdm-converter', 'caQuestion').textContent).toContain('caQuestion');
  });

  it('from another source is the named stand-in', () => {
    expect(draw('ui-converter', 'caCalc').textContent).toContain('caCalc');
  });
});
