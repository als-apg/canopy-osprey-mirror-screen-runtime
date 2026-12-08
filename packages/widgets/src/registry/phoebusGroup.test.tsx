// A group converted from Phoebus (it states frameStyle) draws its fill, frame
// and title as GroupRepresentation does; a group without frameStyle keeps its look.

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { widgetRegistry } from './WidgetRegistry.js';
import { registerBuiltinWidgets } from './registerBuiltins.js';
import type { WidgetRendererProps } from './WidgetRegistry.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(cleanup);

function renderGroup(props: WidgetRendererProps['props']) {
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
      isEditing={false}
    >
      <span>child</span>
    </Group>
  );
}

const COLOURS = { backgroundColor: '#bcbcbc', lineColor: '#000080', foregroundColor: '#800000' };

function root(container: HTMLElement): HTMLElement {
  return container.firstElementChild as HTMLElement;
}

describe('Phoebus group', () => {
  it('draws a group box: the fill, a line half the title height in, the title on it', () => {
    const { container } = renderGroup({
      label: 'Signals',
      frameStyle: 'box',
      frameInset: 18,
      fontSize: 14,
      fontFamily: 'Liberation Sans',
      ...COLOURS,
    });
    expect(root(container).style.backgroundColor).toBe('rgb(188, 188, 188)');
    const frame = container.querySelector('[data-phoebus-frame="box"]') as HTMLElement;
    expect(frame.style.left).toBe('9px');
    expect(frame.style.top).toBe('9px');
    expect(frame.style.width).toBe('182px');
    expect(frame.style.height).toBe('82px');
    expect(frame.style.borderLeft).toBe('1px solid rgb(0, 0, 128)');
    const title = screen.getByText('Signals');
    expect(title.style.color).toBe('rgb(128, 0, 0)');
    expect(title.style.fontSize).toBe('14px');
    expect(title.style.fontFamily).toContain('Liberation Sans');
    // The title stands at the top edge, its left at the title height.
    expect(title.style.marginTop).toBe('-9px');
    const before = title.previousElementSibling as HTMLElement;
    expect(before.style.width).toBe('9px');
    expect(before.style.borderTop).toBe('1px solid rgb(0, 0, 128)');
    expect(screen.getByText('child')).toBeTruthy();
  });

  it('computes the title height from the font size when frameInset is missing', () => {
    const { container } = renderGroup({ label: 'T', frameStyle: 'box', fontSize: 10 });
    // 2 + int(1.2 * 10) = 14, so the line lies 7 px in.
    const frame = container.querySelector('[data-phoebus-frame="box"]') as HTMLElement;
    expect(frame.style.left).toBe('7px');
  });

  it('draws a title bar in the line colour with the title in it', () => {
    const { container } = renderGroup({
      label: 'LN',
      frameStyle: 'title',
      frameInset: 14,
      fontSize: 10,
      ...COLOURS,
    });
    const frame = container.querySelector('[data-phoebus-frame="title"]') as HTMLElement;
    expect(frame.style.border).toBe('1px solid rgb(0, 0, 128)');
    const bar = screen.getByText('LN').parentElement as HTMLElement;
    expect(bar.style.backgroundColor).toBe('rgb(0, 0, 128)');
    expect(bar.style.height).toBe('14px');
    expect(bar.style.width).toBe('200px');
    expect(bar.style.top).toBe('1px');
    expect(bar.style.color).toBe('rgb(128, 0, 0)');
  });

  it('draws a plain line at the edge, and nothing but the fill for none', () => {
    const line = renderGroup({ frameStyle: 'line', ...COLOURS });
    const frame = line.container.querySelector('[data-phoebus-frame="line"]') as HTMLElement;
    expect(frame.style.border).toBe('1px solid rgb(0, 0, 128)');
    cleanup();
    const none = renderGroup({ frameStyle: 'none', ...COLOURS });
    expect(none.container.querySelector('[data-phoebus-frame]')).toBeNull();
    expect(root(none.container).style.backgroundColor).toBe('rgb(188, 188, 188)');
  });

  it('leaves a transparent group unfilled', () => {
    const { container } = renderGroup({ frameStyle: 'line', lineColor: '#000000' });
    expect(root(container).style.backgroundColor).toBe('transparent');
  });

  it('keeps the look of a group without frameStyle', () => {
    const { container } = renderGroup({ label: 'Sub-systems', backgroundColor: '#bcbcbc' });
    expect(container.querySelector('fieldset')).not.toBeNull();
    expect(container.querySelector('[data-phoebus-frame]')).toBeNull();
    expect(root(container).style.backgroundColor).toBe('transparent');
  });
});
