// caQtDM's caRelatedDisplay draws its fileopen.png (carelateddisplay.cpp:30);
// CANOPY draws its own folder icon in that 16 x 13 box (ND-108),
// as its image push button draws a pixmap: 1 px in from the left, round(0.9 h)
// high, its width times 0.85, the label after it (imagepushbutton.cpp:79-88).
// A labelled one shows it with `showIcon: true` (Menu stacking, a label
// without a leading '-': carowcolmenu.cpp:282-309) and none with false.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(cleanup);

const H = 21;

function draw(source: string, props: Record<string, unknown>) {
  const screen: ScreenJSON = {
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
          id: 'rd',
          type: 'related-display-button',
          props: { file: 'other.ui', ...props },
          geometry: { x: 10, y: 10, width: 150, height: H },
        },
      ],
    },
  };
  render(
    <PVServiceProvider service={new MockPVService()}>
      <ScreenRenderer screen={screen} />
    </PVServiceProvider>
  );
  return document.querySelector<HTMLElement>('[data-node-id="rd"]')!;
}

/** Whether `img` is the related-display icon: an SVG in the 16 x 13 box. */
const isFileOpen = (img: HTMLImageElement | null) =>
  img !== null &&
  decodeURIComponent(img.getAttribute('src') ?? '').includes(
    'width="16" height="13" viewBox="0 0 16 13"'
  );

describe('a caQtDM related display', () => {
  it('with showIcon and a label draws the folder icon at the left, then the label', () => {
    const node = draw('caqtdm-converter', { label: 'Vacuum', showIcon: true });
    const img = node.querySelector('img');
    expect(isFileOpen(img)).toBe(true);
    const iconHeight = Math.round(H * 0.9);
    expect(img!.style.height).toBe(`${iconHeight}px`);
    expect(img!.style.width).toBe(`${Math.round(iconHeight * (16 / 13) * 0.85)}px`);
    expect(img!.style.marginLeft).toBe('1px');
    expect(node.textContent).toContain('Vacuum');
    // Not the generic launch glyph.
    expect(node.querySelector('svg')).toBeNull();
  });

  it('with showIcon false draws its label alone', () => {
    const node = draw('caqtdm-converter', { label: 'Vacuum', showIcon: false });
    expect(node.querySelector('img')).toBeNull();
    expect(node.querySelector('svg')).toBeNull();
    expect(node.textContent).toContain('Vacuum');
  });

  it('unlabeled draws the folder icon, as caQtDM draws its pixmap', () => {
    const node = draw('caqtdm-converter', {});
    expect(isFileOpen(node.querySelector('img'))).toBe(true);
  });

  it('a PyDM related display keeps the launch glyph', () => {
    const node = draw('ui-converter', { label: 'Vacuum', showIcon: true });
    expect(node.querySelector('img')).toBeNull();
    expect(node.querySelector('svg')).not.toBeNull();
  });
});
