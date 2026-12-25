// StaticLabel (IR text-label) `padding`: the text's inset from every edge of
// the box in authored px, as a Qt text edit's document margin (a converted
// QTextEdit or QTextBrowser carries 4). `align`, `verticalAlign` and
// `wordWrap` apply inside the inset. A macro string that expanded to a
// number is that number; absent (or not a number), the viewer places the text.

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetProps } from '../types.js';
import { widgetRegistry } from './WidgetRegistry.js';
import { registerBuiltinWidgets } from './registerBuiltins.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(cleanup);

function renderLabel(props: WidgetProps) {
  const StaticLabel = widgetRegistry.get('StaticLabel')!.component;
  const { container } = render(
    <StaticLabel
      id="t"
      type="StaticLabel"
      layout={{ x: 0, y: 0, width: 200, height: 80 }}
      props={props}
      isSelected={false}
      isEditing={false}
    />
  );
  return container.firstElementChild as HTMLElement;
}

describe("StaticLabel lineSpacing 'qt'", () => {
  // Qt lays a text's lines at the font's line spacing, ascent + descent +
  // leading (QFontMetrics::lineSpacing), which CSS calls `normal`; a line box
  // of 1 em sets 13 px lines 13 px apart, where Qt sets them about 15 px apart.
  const span = (box: HTMLElement) => box.querySelector('span') as HTMLElement;

  it('sets the lines of a multi-line text at the font line spacing', () => {
    const box = renderLabel({ text: 'one\ntwo', lineSpacing: 'qt' });
    expect(span(box).style.lineHeight).toBe('normal');
  });

  it('leaves a one-line text and a text without the look as they were', () => {
    expect(span(renderLabel({ text: 'one', lineSpacing: 'qt' })).style.lineHeight).toBe('');
    expect(span(renderLabel({ text: 'one\ntwo' })).style.lineHeight).toBe('');
  });
});

describe('StaticLabel padding', () => {
  it('insets the text by padding from every edge', () => {
    const box = renderLabel({ text: 'Notes', padding: 4 });
    expect(box.style.padding).toBe('4px');
  });

  it('keeps align and verticalAlign inside the inset', () => {
    const box = renderLabel({ text: 'Notes', padding: 4, align: 'right', verticalAlign: 'top' });
    expect(box.style.padding).toBe('4px');
    expect(box.style.justifyContent).toBe('flex-end');
    expect(box.style.alignItems).toBe('flex-start');
  });

  it('takes padding 0 as no inset at all, under any render profile', () => {
    const box = renderLabel({ text: 'Notes', padding: 0 });
    expect(box.style.paddingLeft).toBe('0px');
    expect(box.style.paddingTop).toBe('0px');
  });

  it('reads a macro that expanded to a number', () => {
    expect(renderLabel({ text: 'Notes', padding: '6' }).style.padding).toBe('6px');
  });

  it('insets turned text inside its turned box', () => {
    const box = renderLabel({ text: 'Notes', padding: 4, textDirection: 'up' });
    const turned = box.querySelector('[data-text-direction]') as HTMLElement;
    expect(turned.style.padding).toBe('4px');
  });

  it.each([[undefined], ['$(MARGIN)'], [-2]])(
    'with padding %s keeps the viewer placement',
    (padding) => {
      const placed = renderLabel({ text: 'Notes' }).style.padding;
      cleanup();
      const box = renderLabel({ text: 'Notes', ...(padding === undefined ? {} : { padding }) });
      expect(box.style.padding).toBe(placed);
    }
  );
});
