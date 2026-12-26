// A disabled caMessageButton keeps its face (camessagebutton.cpp:89-91): the
// viewer does not fade it, as it fades a disabled button from any other
// source (JavaFX's look). It keeps its text colour too, where Qt draws
// Qt::gray at about 2.1:1, and carries the read-only frame instead.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DISCONNECTED_PV, MockPVService } from '@slaclab/canopy-client';
import type { PVListener, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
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

// Serves every channel lost.
const LOST: PVService = {
  isConnected: true,
  subscribe(_name: string, listener: PVListener) {
    listener({ ...DISCONNECTED_PV });
    return () => {};
  },
  put() {},
  getSnapshot: () => ({ ...DISCONNECTED_PV }),
  connect() {},
  disconnect() {},
};

function draw(
  source: string,
  type: string,
  extra: Record<string, unknown> = {},
  pv = 'loc://v',
  using: PVService = service
): HTMLElement {
  const screen: ScreenJSON = {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: { title: 't', source: { type: source }, size: { width: 300, height: 200 } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: {},
      geometry: { x: 0, y: 0, width: 300, height: 200 },
      children: [
        {
          id: 'b',
          type,
          props: { pv, label: 'Go', enabled: false, ...extra },
          geometry: { x: 10, y: 10, width: 100, height: 30 },
        } as WidgetNode,
      ],
    },
  };
  const { container } = render(
    <PVServiceProvider service={using}>
      <ScreenRenderer screen={screen} />
    </PVServiceProvider>
  );
  return container.querySelector<HTMLElement>('[data-node-id="b"]')!;
}

describe('a disabled push button', () => {
  it('from caQtDM is not faded', () => {
    expect(draw('caqtdm-converter', 'pv-button').style.opacity).toBe('1');
  });

  it.each(['bob-converter', 'ui-converter', 'edl-converter', 'hand-authored'])(
    'from %s is faded',
    (source) => {
      expect(draw(source, 'pv-button').style.opacity).toBe('0.4');
    }
  );

  it('from caQtDM carries the read-only frame, as a disabled text entry does', () => {
    const node = draw('caqtdm-converter', 'pv-button');
    expect(node.querySelector(':scope > [data-canopy-read-only]')).not.toBeNull();
    expect(node.querySelector('button')).not.toBeNull();
  });

  it.each(['bob-converter', 'hand-authored'])('from %s carries no read-only frame', (source) => {
    expect(draw(source, 'pv-button').querySelector('[data-canopy-read-only]')).toBeNull();
  });

  it('a caQtDM button of another type is faded', () => {
    expect(draw('caqtdm-converter', 'related-display-button').style.opacity).toBe('0.4');
  });
});

// caMessageButton's own frame is a style sheet border (camessagebutton.cpp:
// 82-87), drawn as the node's resting outline. On a disabled button it lay on
// the box edge over the read-only frame, so its 3 px hid the 2 px band and
// the button looked live (tests w-806, pages-guarded-sender w-002). Drawn
// inside the band instead, it left a 22 px button's label 9 px (tests w-881).
// The band lies over the button's own frame, which caQtDM leaves out of the
// label's box (epushbutton.cpp:89-98).
describe('a disabled caQtDM button with its own outset frame', () => {
  const OUTSET = { outlineColor: '#9b9b9b', outlineWidth: 3, outlineStyle: 'outset' };

  it('draws the read-only band over its own frame, on the box edge', () => {
    const node = draw('caqtdm-converter', 'pv-button', OUTSET);
    const frame = node.querySelector<HTMLElement>(':scope > [data-canopy-read-only]');
    const own = node.querySelector<HTMLElement>(':scope > [data-outline-resting]');
    expect(frame).not.toBeNull();
    expect(own).not.toBeNull();
    expect(own!.style.top).toBe('0px');
    expect(own!.style.left).toBe('0px');
    expect(own!.style.width).toBe('100%');
    expect(own!.style.height).toBe('100%');
    // The band is drawn after the button's frame, over its outer 2 px.
    expect(own!.compareDocumentPosition(frame!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The button keeps the whole box: nothing between the node and it is moved in.
    const moved: string[] = [];
    for (
      let el = node.querySelector('button')?.parentElement;
      el && el !== node;
      el = el.parentElement
    )
      if (['top', 'left'].some((k) => !['', '0px'].includes(el!.style.getPropertyValue(k))))
        moved.push(el.outerHTML.slice(0, 80));
    expect(moved).toEqual([]);
  });

  it('lost, draws the cue alone, its own frame one pixel inside it', () => {
    // A served channel that is lost: the no-state cue on the edge. A band
    // beside it, on the button's own frame, interleaved with its dashes into
    // one chequered ring (pages-guarded-sender w-002). The cue alone marks
    // the button, as it marks a lost one the screen leaves enabled; the
    // button stays inert, its own frame one pixel in (camessagebutton.cpp:
    // 144-153 keeps a lost button's border).
    const node = draw('caqtdm-converter', 'pv-button', OUTSET, 'M:LOST', LOST);
    expect(node.querySelector(':scope > [data-canopy-link-cue]')).not.toBeNull();
    expect(node.querySelector('[data-canopy-read-only]')).toBeNull();
    expect(node.getAttribute('aria-disabled')).toBe('true');
    const own = node.querySelector<HTMLElement>(':scope > [data-outline-resting]');
    expect(own).not.toBeNull();
    expect(own!.style.top).toBe('1px');
    expect(own!.style.width).toBe('calc(100% - 2px)');
  });

  it('enabled, keeps its own frame on the box edge', () => {
    const node = draw('caqtdm-converter', 'pv-button', { ...OUTSET, enabled: true });
    expect(node.querySelector('[data-canopy-read-only]')).toBeNull();
    const own = node.querySelector<HTMLElement>(':scope > [data-outline-resting]');
    expect(own!.style.top).toBe('0px');
  });
});

// caQtDM fits a button's label to the area inside its border
// (epushbutton.cpp:89-98, SE_PushButtonContents). Inside the read-only frame
// that area is smaller: the label is fitted to the area inside both frames
// (pages-guarded-sender w-002, whose 'g' the frame cut).
describe('the label of a disabled caQtDM button', () => {
  const OUTSET = { outlineColor: '#9b9b9b', outlineWidth: 3, outlineStyle: 'outset' };
  const fitted = (node: HTMLElement) => node.querySelector('button [data-framed-label]');

  it('framed, is fitted to the area inside the read-only frame and its own frame', () => {
    const node = draw('caqtdm-converter', 'pv-button', OUTSET);
    expect(fitted(node)?.textContent).toBe('Go');
  });

  it('framed with no frame of its own, is fitted to the area inside the read-only frame', () => {
    expect(fitted(draw('caqtdm-converter', 'pv-button'))?.textContent).toBe('Go');
  });

  it('enabled, keeps its label in the button', () => {
    const node = draw('caqtdm-converter', 'pv-button', { ...OUTSET, enabled: true });
    expect(fitted(node)).toBeNull();
    expect(node.querySelector('button')!.textContent).toBe('Go');
  });

  it.each(['bob-converter', 'hand-authored'])('from %s, has no fitted label', (source) => {
    expect(fitted(draw(source, 'pv-button', OUTSET))).toBeNull();
  });
});
