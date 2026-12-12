// A titled Group (a converted group-box) draws its frame and title in the
// foreground it is given; an untitled Group stays an invisible container. A
// Group with a frame shape (a converted QFrame / caFrame) draws that frame as
// Qt does: its shape, shadow, line widths and colours.

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { widgetRegistry } from './WidgetRegistry.js';
import { registerBuiltinWidgets } from './registerBuiltins.js';
import type { WidgetRendererProps } from './WidgetRegistry.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(cleanup);

function renderGroup(props: WidgetRendererProps['props'], isEditing = false) {
  const def = widgetRegistry.get('Group');
  if (!def) throw new Error('Group is not registered');
  const Group = def.component;
  return render(
    <Group
      id="g"
      type="Group"
      layout={{ x: 0, y: 0, width: 200, height: 100 }}
      props={props}
      isSelected={false}
      isEditing={isEditing}
    >
      <span>child</span>
    </Group>
  );
}

describe('Group frame', () => {
  it('draws the title and the frame in the foreground colour', () => {
    const { container } = renderGroup({ label: 'LLRF 1', foregroundColor: 'var(--cr-3, #000)' });
    const title = screen.getByText('LLRF 1');
    expect(title.style.color).toBe('var(--cr-3, #000)');
    const frame = container.querySelector('fieldset') as HTMLElement;
    expect(frame).not.toBeNull();
    expect(frame.style.borderColor).toBe('var(--cr-3, #000)');
    expect(screen.getByText('child')).toBeTruthy();
  });

  it('inherits the text colour when no foreground is given', () => {
    const { container } = renderGroup({ label: 'Sub-systems' });
    const frame = container.querySelector('fieldset') as HTMLElement;
    expect(frame.style.borderColor).toBe('currentcolor');
    expect(screen.getByText('Sub-systems').style.color).toBe('');
  });

  it('draws no frame for an untitled group at runtime', () => {
    const { container } = renderGroup({});
    expect(container.querySelector('fieldset')).toBeNull();
  });
});

describe('Group with a Qt frame shape', () => {
  /** The frame's outer edge, or null when it draws none. */
  const chrome = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('[data-frame-shape]');
  const edges = (el: HTMLElement) => ({
    width: el.style.borderTopWidth,
    style: el.style.borderTopStyle,
    topLeft: [el.style.borderTopColor, el.style.borderLeftColor],
    bottomRight: [el.style.borderBottomColor, el.style.borderRightColor],
  });

  it('draws nothing without a shape, or with no-frame', () => {
    expect(chrome(renderGroup({}).container)).toBeNull();
    cleanup();
    expect(chrome(renderGroup({ frameShape: 'no-frame' }).container)).toBeNull();
  });

  it('a plain box is a line of lineWidth in the foreground, default 1 px', () => {
    let el = chrome(renderGroup({ frameShape: 'box' }).container)!;
    expect(edges(el)).toMatchObject({ width: '1px', style: 'solid' });
    expect(el.style.borderTopColor).toBe('currentcolor');
    cleanup();
    el = chrome(
      renderGroup({ frameShape: 'box', frameLineWidth: 3, frameColor: '#ff0000' }).container
    )!;
    expect(edges(el)).toMatchObject({ width: '3px', style: 'solid' });
    expect(el.style.borderTopColor).toBe('rgb(255, 0, 0)');
  });

  it('a raised panel is light above and left, dark below and right; sunken the reverse', () => {
    const raised = edges(
      chrome(renderGroup({ frameShape: 'panel', frameShadow: 'raised' }).container)!
    );
    expect(raised.width).toBe('1px');
    expect(raised.topLeft[0]).toBe(raised.topLeft[1]);
    expect(raised.bottomRight[0]).toBe(raised.bottomRight[1]);
    expect(raised.topLeft[0]).not.toBe(raised.bottomRight[0]);
    cleanup();
    const sunken = edges(
      chrome(renderGroup({ frameShape: 'panel', frameShadow: 'sunken' }).container)!
    );
    expect(sunken.topLeft).toEqual(raised.bottomRight);
    expect(sunken.bottomRight).toEqual(raised.topLeft);
  });

  it('shades a raised or sunken edge from its colour, as a Qt palette built from it does', () => {
    // includetest's caInclude box: Qt::gray (160,160,164) lit to lighter(150)
    // and shaded to darker(200).
    const box = edges(
      chrome(
        renderGroup({
          frameShape: 'box',
          frameShadow: 'raised',
          frameLineWidth: 5,
          frameColor: '#a0a0a4',
        }).container
      )!
    );
    expect(box.topLeft[0]).toBe('rgb(240, 240, 246)');
    expect(box.bottomRight[0]).toBe('rgb(80, 80, 82)');
    cleanup();
    // tests' purple caFrame (background #a000a4) is purple-shaded, not grey.
    const purple = edges(
      chrome(
        renderGroup({ frameShape: 'panel', frameShadow: 'sunken', frameColor: '#a000a4' }).container
      )!
    );
    expect(purple.topLeft[0]).toBe('rgb(80, 0, 82)');
    expect(purple.bottomRight[0]).toBe('rgb(240, 0, 246)');
    cleanup();
    // A light colour lit past white loses saturation, as QColor::lighter does.
    const light = edges(
      chrome(
        renderGroup({ frameShape: 'panel', frameShadow: 'raised', frameColor: '#e0e0e0' }).container
      )!
    );
    expect(light.topLeft[0]).toBe('rgb(255, 255, 255)');
    expect(light.bottomRight[0]).toBe('rgb(112, 112, 112)');
  });

  it('a sunken box is etched: a sunken edge around a raised one, midLineWidth apart', () => {
    const { container } = renderGroup({
      frameShape: 'box',
      frameShadow: 'sunken',
      frameLineWidth: 2,
      frameMidLineWidth: 1,
    });
    const outer = chrome(container)!;
    const inner = outer.firstElementChild as HTMLElement;
    expect(edges(outer).width).toBe('2px');
    expect(outer.style.padding).toBe('1px');
    expect(edges(inner).width).toBe('2px');
    expect(edges(inner).topLeft).toEqual(edges(outer).bottomRight);
  });

  it('a styled panel draws a 1 px edge, raised or sunken alike', () => {
    for (const frameShadow of ['raised', 'sunken']) {
      const el = chrome(renderGroup({ frameShape: 'styled-panel', frameShadow }).container)!;
      expect(edges(el)).toMatchObject({ width: '1px', style: 'solid' });
      cleanup();
    }
  });

  it('an h-line is a line across the middle; a sunken one two-tone', () => {
    const el = chrome(renderGroup({ frameShape: 'h-line', frameShadow: 'sunken' }).container)!;
    expect(el.style.top).toBe('50%');
    expect(el.style.left).toBe('0px');
    expect(el.style.right).toBe('0px');
    expect(el.style.borderTopWidth).toBe('1px');
    expect(el.style.borderBottomWidth).toBe('1px');
    expect(el.style.borderTopColor).not.toBe(el.style.borderBottomColor);
  });

  it('a v-line is a line down the middle', () => {
    const el = chrome(renderGroup({ frameShape: 'v-line', frameLineWidth: 2 }).container)!;
    expect(el.style.left).toBe('50%');
    expect(el.style.top).toBe('0px');
    expect(el.style.bottom).toBe('0px');
    expect(el.style.borderLeftWidth).toBe('2px');
  });

  it('fills the frame with its background and keeps the children above the frame', () => {
    const { container } = renderGroup({ frameShape: 'box', frameFill: '#3a5eab' });
    const group = container.firstElementChild as HTMLElement;
    expect(group.style.backgroundColor).toBe('rgb(58, 94, 171)');
    expect(chrome(container)!.style.pointerEvents).toBe('none');
    expect(group.lastElementChild!.textContent).toBe('child');
  });
});
