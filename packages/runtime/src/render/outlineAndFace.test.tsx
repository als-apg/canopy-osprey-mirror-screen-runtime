// `outlineStyle: outset` draws the resting outline as caLineEdit draws its
// frame (calineedit.cpp:174): the top and left edges in the outline colour
// darkened, the bottom and right lightened (Qt's darker() and lighter()), per
// edge and inside the box. A colour that cannot be shaded draws `solid`.
// Every screen sets `--canopy-font-fixed`, the face `fontFace: fixed-width`
// draws in: "Lucida Sans Typewriter" then monospace on a caQtDM screen,
// monospace elsewhere.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MockPVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';
import { restingOutline } from './hover.js';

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

function doc(id: string, sourceType: string, children: WidgetNode[]): ScreenJSON {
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
      children,
    },
  };
}

function area(props: Record<string, unknown>): WidgetNode {
  return {
    id: 'area',
    type: 'rectangle',
    props: props as Record<string, PropertyValue>,
    geometry: { x: 20, y: 30, width: 200, height: 100 },
  };
}

function drawn(props: Record<string, unknown>): HTMLElement {
  const { container } = render(
    <PVServiceProvider service={service}>
      <ScreenRenderer screen={doc('s', 'caqtdm-converter', [area(props)])} />
    </PVServiceProvider>
  );
  return container.querySelector<HTMLElement>('[data-node-id="area"]')!;
}

describe('outlineStyle: outset', () => {
  it('shades a grey outline: top and left darker, bottom and right lighter', () => {
    expect(
      restingOutline({ outlineColor: '#808080', outlineWidth: 2, outlineStyle: 'outset' })
    ).toEqual({
      boxShadow: 'inset 2px 2px 0 0 rgb(64, 64, 64), inset -2px -2px 0 0 rgb(192, 192, 192)',
    });
  });

  it('lightens past full value as Qt does, by giving up saturation', () => {
    // Qt: #ff0000 darker() is #7f0000; lighter() is #ff7f7f.
    expect(restingOutline({ outlineColor: '#ff0000', outlineStyle: 'outset' })).toEqual({
      boxShadow: 'inset 2px 2px 0 0 rgb(127, 0, 0), inset -2px -2px 0 0 rgb(255, 127, 127)',
    });
  });

  it('reads rgb() and short hex colours', () => {
    expect(
      restingOutline({
        outlineColor: 'rgb(128, 128, 128)',
        outlineWidth: 1,
        outlineStyle: 'outset',
      })
    ).toEqual({
      boxShadow: 'inset 1px 1px 0 0 rgb(64, 64, 64), inset -1px -1px 0 0 rgb(192, 192, 192)',
    });
    expect(
      restingOutline({ outlineColor: '#000', outlineWidth: 1, outlineStyle: 'outset' })
    ).toEqual({
      boxShadow: 'inset 1px 1px 0 0 rgb(0, 0, 0), inset -1px -1px 0 0 rgb(0, 0, 0)',
    });
  });

  it('draws solid where the colour cannot be shaded', () => {
    expect(
      restingOutline({
        outlineColor: 'var(--cr-2, #f1c21b)',
        outlineWidth: 2,
        outlineStyle: 'outset',
      })
    ).toEqual({ outline: '2px solid var(--cr-2, #f1c21b)', outlineOffset: -2 });
  });

  it('solid, absent or unknown styles draw a solid outline inside the box edge', () => {
    const before = { outline: '2px solid #24a148', outlineOffset: -2 };
    expect(restingOutline({ outlineColor: '#24a148' })).toEqual(before);
    expect(restingOutline({ outlineColor: '#24a148', outlineStyle: 'solid' })).toEqual(before);
    expect(restingOutline({ outlineColor: '#24a148', outlineStyle: 'groove' })).toEqual(before);
  });

  it('draws nothing without a colour or with no width, whatever the style', () => {
    expect(restingOutline({ outlineStyle: 'outset' })).toBeNull();
    expect(
      restingOutline({ outlineColor: '#808080', outlineWidth: 0, outlineStyle: 'outset' })
    ).toBeNull();
  });

  it('is drawn over the widget, per edge and not as an outline', () => {
    // An inset shadow on the node itself is painted under the widget's own
    // background (a readout's white face hides it), so it is a layer drawn
    // after the widget, filling the node and taking no pointer.
    const wrapper = drawn({ outlineColor: '#808080', outlineWidth: 2, outlineStyle: 'outset' });
    expect(wrapper.style.boxShadow).toBe('');
    expect(wrapper.style.outline).toBe('');
    const layer = wrapper.querySelector<HTMLElement>(':scope > [data-outline-outset]')!;
    expect(layer).not.toBeNull();
    expect(layer.style.boxShadow).toBe(
      'inset 2px 2px 0 0 rgb(64, 64, 64), inset -2px -2px 0 0 rgb(192, 192, 192)'
    );
    expect(layer.style.position).toBe('absolute');
    expect([layer.style.top, layer.style.left, layer.style.width, layer.style.height]).toEqual([
      '0px',
      '0px',
      '100%',
      '100%',
    ]);
    expect(layer.style.pointerEvents).toBe('none');
    // It comes after the widget, so it paints over the widget's face.
    expect(wrapper.lastElementChild).toBe(layer);
  });

  it('a solid outline is a layer drawn over the widget too', () => {
    // A widget whose face fills its box (a digit wheel's buttons, a readout's
    // background) would hide an outline on the node, where Qt draws the frame
    // around the contents (a caNumeric's StyledPanel).
    const wrapper = drawn({ outlineColor: '#24a148', outlineWidth: 2 });
    expect(wrapper.style.outline).toBe('');
    const layer = wrapper.querySelector<HTMLElement>(':scope > [data-outline-resting]')!;
    expect(layer.style.outline).toBe('2px solid #24a148');
    expect(layer.style.outlineOffset).toBe('-2px');
    expect(layer.style.pointerEvents).toBe('none');
    expect(wrapper.lastElementChild).toBe(layer);
    expect(layer.dataset.outlineOutset).toBeUndefined();
  });
});

describe('outlineStyle: outset on a push button', () => {
  // caMessageButton: 'border-color: <bg.darker(150)>; border-width: 3px;
  // border-style: outset' (camessagebutton.cpp:82-87). Qt's qDrawEdge draws a
  // one-colour outset with the top and left edges lighter() and the bottom
  // and right in the colour: a raised button, never a sunken one.
  it.each(['pv-button', 'regular-button', 'related-display-button', 'shell-command-button'])(
    'a %s is raised: lighter above and left, the colour below and right',
    (type) => {
      // #e8e8e8.darker(150) = #9b9b9b; #9b9b9b.lighter(150) = #e8e8e8.
      expect(
        restingOutline({ outlineColor: '#9b9b9b', outlineWidth: 3, outlineStyle: 'outset' }, type)
      ).toEqual({
        boxShadow: 'inset 3px 3px 0 0 rgb(232, 232, 232), inset -3px -3px 0 0 rgb(155, 155, 155)',
      });
    }
  );

  it('the top-left edge is never darker than the bottom-right one', () => {
    const shadow = restingOutline(
      { outlineColor: '#001d55', outlineWidth: 3, outlineStyle: 'outset' },
      'pv-button'
    )!.boxShadow as string;
    const [topLeft, bottomRight] = [...shadow.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)].map((m) =>
      Math.max(Number(m[1]), Number(m[2]), Number(m[3]))
    );
    expect(topLeft).toBeGreaterThan(bottomRight!);
  });

  it('any other node keeps the caLineEdit frame', () => {
    expect(
      restingOutline(
        { outlineColor: '#808080', outlineWidth: 2, outlineStyle: 'outset' },
        'pv-label'
      )
    ).toEqual({
      boxShadow: 'inset 2px 2px 0 0 rgb(64, 64, 64), inset -2px -2px 0 0 rgb(192, 192, 192)',
    });
  });

  it('the screen draws a message button raised', () => {
    const { container } = render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc('s', 'caqtdm-converter', [
            {
              id: 'b',
              type: 'pv-button',
              props: {
                label: 'Reset',
                outlineColor: '#9b9b9b',
                outlineWidth: 3,
                outlineStyle: 'outset',
              } as Record<string, PropertyValue>,
              geometry: { x: 10, y: 10, width: 120, height: 30 },
            },
          ])}
        />
      </PVServiceProvider>
    );
    const layer = container.querySelector<HTMLElement>(
      '[data-node-id="b"] > [data-outline-outset]'
    );
    expect(layer?.style.boxShadow).toBe(
      'inset 3px 3px 0 0 rgb(232, 232, 232), inset -3px -3px 0 0 rgb(155, 155, 155)'
    );
  });
});

const LUCIDA = "'Lucida Sans Typewriter', monospace";
const fixedOf = (el: HTMLElement) => el.style.getPropertyValue('--canopy-font-fixed');

const embed: WidgetNode = {
  id: 'e',
  type: 'embedded-display',
  props: { file: 'inner.screen.json' },
  geometry: { x: 0, y: 40, width: 200, height: 100 },
};

const label = (text: string): WidgetNode => ({
  id: 'l',
  type: 'text-label',
  props: { text },
  geometry: { x: 0, y: 0, width: 100, height: 20 },
});

describe('the fixed-width face', () => {
  it('a caQtDM screen sets Lucida Sans Typewriter, then monospace', () => {
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={doc('s', 'caqtdm-converter', [label('x')])} />
      </PVServiceProvider>
    );
    expect(fixedOf(screen.getByTestId('screen-root'))).toBe(LUCIDA);
  });

  it.each(['bob-converter', 'edl-converter', 'ui-converter', 'hand-authored'])(
    'a %s screen sets monospace',
    (type) => {
      render(
        <PVServiceProvider service={service}>
          <ScreenRenderer screen={doc('s', type, [label('x')])} />
        </PVServiceProvider>
      );
      expect(fixedOf(screen.getByTestId('screen-root'))).toBe('monospace');
    }
  );

  it('the screen font itself is unchanged', () => {
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer screen={doc('s', 'hand-authored', [label('x')])} />
      </PVServiceProvider>
    );
    const root = screen.getByTestId('screen-root');
    expect(root.style.getPropertyValue('--canopy-font-screen')).toBe('');
    expect(root.style.fontFamily).toBe('');
  });

  it('an embed takes the face of its own source', async () => {
    const resolveScreen = vi.fn().mockResolvedValue(doc('inner', 'hand-authored', [label('in')]));
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc('outer', 'caqtdm-converter', [embed])}
          resolveScreen={resolveScreen}
        />
      </PVServiceProvider>
    );
    await screen.findByText('in');
    expect(fixedOf(screen.getByTestId('screen-root'))).toBe(LUCIDA);
    expect(fixedOf(screen.getByTestId('embedded-screen'))).toBe('monospace');
  });

  it('a caQtDM embed in a native screen draws in Lucida', async () => {
    const resolveScreen = vi
      .fn()
      .mockResolvedValue(doc('inner', 'caqtdm-converter', [label('in')]));
    render(
      <PVServiceProvider service={service}>
        <ScreenRenderer
          screen={doc('outer', 'hand-authored', [embed])}
          resolveScreen={resolveScreen}
        />
      </PVServiceProvider>
    );
    await screen.findByText('in');
    expect(fixedOf(screen.getByTestId('embedded-screen'))).toBe(LUCIDA);
  });
});
