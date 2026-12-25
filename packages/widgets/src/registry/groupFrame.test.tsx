// A titled Group (a converted group-box) draws its frame and title in the
// foreground it is given; an untitled Group stays an invisible container. A
// Group with a frame shape (a converted QFrame / caFrame) draws that frame as
// Qt does from its shape and shadow; with no line width or colour, in Qt's
// default 1 px lines and palette (QtFrame.look.test.tsx covers the rest).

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

  it('a plain box is a 1 px line in the foreground', () => {
    const el = chrome(renderGroup({ frameShape: 'box' }).container)!;
    expect(edges(el)).toMatchObject({ width: '1px', style: 'solid' });
    expect(el.style.borderTopColor).toBe('currentcolor');
  });

  it("draws a frame's line width, colour and fill on the frame, not as the Group's", () => {
    const { container } = renderGroup({
      frameShape: 'box',
      frameLineWidth: 3,
      frameLineColor: '#ff0000',
      frameFill: '#3a5eab',
    });
    const el = chrome(container)!;
    expect(edges(el)).toMatchObject({ width: '3px', style: 'solid' });
    expect(el.style.borderTopColor).toBe('rgb(255, 0, 0)');
    expect((container.firstElementChild as HTMLElement).style.backgroundColor).toBe('transparent');
    const fill = container.querySelector<HTMLElement>('[data-frame-fill]')!;
    expect(fill.style.backgroundColor).toBe('rgb(58, 94, 171)');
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

  it('a sunken box is etched: a sunken edge around a raised one', () => {
    const { container } = renderGroup({ frameShape: 'box', frameShadow: 'sunken' });
    const outer = chrome(container)!;
    const inner = outer.firstElementChild as HTMLElement;
    expect(edges(outer).width).toBe('1px');
    expect(edges(inner).width).toBe('1px');
    expect(edges(inner).topLeft).toEqual(edges(outer).bottomRight);
  });

  it('draws nothing for a shape the Screen IR does not declare', () => {
    for (const frameShape of ['StyledPanel', 'WinPanel', 'h-line', 'v-line']) {
      expect(chrome(renderGroup({ frameShape, frameShadow: 'raised' }).container)).toBeNull();
      cleanup();
    }
  });

  it('a horizontal-line is a line across the middle; a sunken one two-tone', () => {
    const el = chrome(
      renderGroup({ frameShape: 'horizontal-line', frameShadow: 'sunken' }).container
    )!;
    expect(el.style.top).toBe('50%');
    expect(el.style.left).toBe('0px');
    expect(el.style.right).toBe('0px');
    expect(el.style.borderTopWidth).toBe('1px');
    expect(el.style.borderBottomWidth).toBe('1px');
    expect(el.style.borderTopColor).not.toBe(el.style.borderBottomColor);
  });

  it('a vertical-line is a line down the middle', () => {
    const el = chrome(renderGroup({ frameShape: 'vertical-line' }).container)!;
    expect(el.style.left).toBe('50%');
    expect(el.style.top).toBe('0px');
    expect(el.style.bottom).toBe('0px');
    expect(el.style.borderLeftWidth).toBe('1px');
  });

  it('keeps the children above the frame', () => {
    const { container } = renderGroup({ frameShape: 'box' });
    const group = container.firstElementChild as HTMLElement;
    expect(chrome(container)!.style.pointerEvents).toBe('none');
    expect(group.lastElementChild!.textContent).toBe('child');
  });
});

describe('Group as a scroll area', () => {
  it("draws QScrollArea's edge, a 1 px line in the shade, and no frame shape", () => {
    const { container } = renderGroup({ scrollX: 'auto', scrollY: 'scroll', frameShape: 'box' });
    const edge = container.querySelector<HTMLElement>('[data-scroll-area-frame]')!;
    expect(edge.style.borderTopWidth).toBe('1px');
    expect(edge.style.borderTopStyle).toBe('solid');
    expect(container.querySelector('[data-frame-shape]')).toBeNull();
  });

  it('a group that does not scroll draws no scroll edge', () => {
    expect(renderGroup({}).container.querySelector('[data-scroll-area-frame]')).toBeNull();
  });
});
