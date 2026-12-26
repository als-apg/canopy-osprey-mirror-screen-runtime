// A caQtDM push button's own frame is a style sheet border whose width the
// converter states as `outlineWidth`: 1 px for Qt's Fusion frame, 2 px for a
// caRowColMenu Row/Column button or a Menu of several entries
// (carowcolmenu.cpp:320-333, 381-390), 3 px for a Menu of one entry, a
// caScriptButton with colours or a caMessageButton outside Default
// (carowcolmenu.cpp:146-148, 366-367; cascriptbutton.cpp:83-97;
// camessagebutton.cpp:82-87). Every layer that draws or makes room for that
// frame takes the stated width: the resting outline, the hover outline, the
// frame the read-only band lies over, and the label fitted inside the wider
// of the two.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';
import { pointerOn } from '../../test/pointer.js';

const WIDTHS = [1, 2, 3] as const;
const HEIGHT = 30;
// The read-only band (readOnlyFrame.tsx BAND) a disabled caQtDM button is drawn inside.
const BAND = 2;
const START_FONT = 24;

// jsdom lays nothing out: a label's box is modelled as 0.55 em a character
// wide and 1.15 em high, as in framedLabel.test.tsx.
const px = (el: HTMLElement) => parseFloat(el.style.fontSize) || 0;
const saved = {
  scrollWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth'),
  offsetHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight'),
};

let service: MockPVService;

beforeAll(() => {
  registerBuiltinWidgets();
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return (this.textContent ?? '').length * 0.55 * px(this);
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return 1.15 * px(this);
    },
  });
});
afterAll(() => {
  for (const [key, d] of Object.entries(saved)) {
    if (d) Object.defineProperty(HTMLElement.prototype, key, d);
  }
});
beforeEach(() => {
  service = new MockPVService();
  service.connect();
});
afterEach(() => {
  cleanup();
  service.disconnect();
});

const outset = (width: number) => ({
  outlineColor: '#6b6b6d',
  outlineWidth: width,
  outlineStyle: 'outset',
});

function draw(node: Omit<WidgetNode, 'id' | 'geometry'>): HTMLElement {
  const screen: ScreenJSON = {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: {
      title: 't',
      source: { type: 'caqtdm-converter' },
      size: { width: 300, height: 200 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 300, height: 200 },
      children: [
        { id: 'b', geometry: { x: 10, y: 10, width: 120, height: HEIGHT }, ...node } as WidgetNode,
      ],
    },
  };
  const { container } = render(
    <PVServiceProvider service={service}>
      <ScreenRenderer screen={screen} />
    </PVServiceProvider>
  );
  return container.querySelector<HTMLElement>('[data-node-id="b"]')!;
}

// A related-display button: clickable, so it shows the hover outline.
const related = (width: number) =>
  draw({
    type: 'related-display-button',
    props: {
      label: 'Open',
      actions: [{ type: 'open_display', file: 'next.screen.json', target: 'window' }],
      ...outset(width),
    },
  } as Omit<WidgetNode, 'id' | 'geometry'>);

// A disabled message button: framed read-only, its own frame inside.
const disabled = (width: number) =>
  draw({
    type: 'pv-button',
    props: { pv: 'loc://v', label: 'Go', enabled: false, fontSize: START_FONT, ...outset(width) },
  } as Omit<WidgetNode, 'id' | 'geometry'>);

describe.each(WIDTHS)('a caQtDM button with its own %i px frame', (width) => {
  it('draws its resting outline at that width', () => {
    const own = related(width).querySelector<HTMLElement>(':scope > [data-outline-resting]')!;
    expect(own.style.boxShadow).toContain(`inset ${width}px ${width}px 0`);
    expect(own.style.boxShadow).toContain(`inset -${width}px -${width}px 0`);
  });

  it('while hovered, draws an outline that covers its frame whole', () => {
    const node = related(width);
    pointerOn(node);
    const layer = node.querySelector<HTMLElement>('[data-canopy-hover]')!;
    const covers = Math.max(2, width);
    expect(layer.style.outline).toContain(`${covers}px solid`);
    expect(layer.style.outlineOffset).toBe(`-${covers}px`);
  });

  it('disabled, draws its frame at that width on the box edge, under the read-only band', () => {
    // Inside the band, a 22 px button's label fell to 9 px (tests w-881). The
    // band lies over the button's own border, which caQtDM leaves out of the
    // label's box (epushbutton.cpp:89-98, camessagebutton.cpp:82-87).
    const node = disabled(width);
    const frame = node.querySelector<HTMLElement>(':scope > [data-canopy-read-only]')!;
    expect(frame).not.toBeNull();
    const own = node.querySelector<HTMLElement>(':scope > [data-outline-resting]')!;
    expect(own.style.top).toBe('0px');
    expect(own.style.width).toBe('100%');
    expect(own.style.boxShadow).toContain(`inset ${width}px ${width}px 0`);
    // Drawn after the button's frame, the band lies over it.
    expect(own.compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('disabled, fits its label inside the wider of the read-only band and that frame', () => {
    const label = disabled(width).querySelector<HTMLElement>('button [data-framed-label]')!;
    const room = HEIGHT - 2 * Math.max(BAND, width);
    // The largest size up to the start font whose line box fits the room.
    let expected = START_FONT;
    while (1.15 * expected > room + 0.5) expected -= 1;
    expect(px(label)).toBe(expected);
  });
});
