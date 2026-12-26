// StaticLabel (IR text-label) honours the IR's alignment, vertical alignment,
// word wrap, font family, weight and slant, colours and authored line breaks.

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetProps } from '../types.js';
import { RenderModeContext } from '../renderMode.js';
import type { RenderMode } from '../renderMode.js';
import { widgetRegistry } from './WidgetRegistry.js';
import { registerBuiltinWidgets } from './registerBuiltins.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(cleanup);

function renderLabel(props: WidgetProps, mode: RenderMode = 'edm') {
  const StaticLabel = widgetRegistry.get('StaticLabel')!.component;
  const { container } = render(
    <RenderModeContext.Provider value={mode}>
      <StaticLabel
        id="t"
        type="StaticLabel"
        layout={{ x: 0, y: 0, width: 120, height: 20 }}
        props={props}
        isSelected={false}
        isEditing={false}
      />
    </RenderModeContext.Provider>
  );
  const box = container.firstElementChild as HTMLElement;
  return { box, text: box.querySelector('span') as HTMLElement };
}

describe('StaticLabel', () => {
  it.each([
    ['center', 'center'],
    ['right', 'flex-end'],
  ] as const)('places align=%s text in the box (%s)', (align, justify) => {
    const { box, text } = renderLabel({ text: 'Value', align });
    expect(box.style.justifyContent).toBe(justify);
    expect(text.style.textAlign).toBe(align);
  });

  it('is left-aligned when the IR carries no align (the IR default)', () => {
    const { box, text } = renderLabel({ text: 'Value' });
    expect(box.style.justifyContent).toBe('flex-start');
    expect(text.style.textAlign).toBe('left');
  });

  it('honours fontFamily and the IR colours', () => {
    const { box, text } = renderLabel({
      text: 'Value',
      fontFamily: 'Courier',
      foregroundColor: '#2d2d2d',
      backgroundColor: '#dadada',
    });
    expect(text.style.fontFamily).toBe('Courier');
    expect(box.style.color).toBe('rgb(45, 45, 45)');
    expect(box.style.backgroundColor).toBe('rgb(218, 218, 218)');
  });

  it('draws the weight and slant the screen states', () => {
    const { text } = renderLabel({ text: 'Value', fontWeight: 'bold', fontStyle: 'italic' });
    expect(text.style.fontWeight).toBe('bold');
    expect(text.style.fontStyle).toBe('italic');
  });

  it('sets no weight or slant when the screen states none', () => {
    const { text } = renderLabel({ text: 'Value' });
    expect(text.style.fontWeight).toBe('');
    expect(text.style.fontStyle).toBe('');
  });

  it('keeps authored line breaks (EDM draws one line per newline)', () => {
    const { text } = renderLabel({ text: 'FLOW = Open-Loop\nPRESS = PID Ctrl.' });
    expect(text.style.whiteSpace).toBe('pre');
    expect(text.textContent).toBe('FLOW = Open-Loop\nPRESS = PID Ctrl.');
  });

  it.each([
    ['top', 'flex-start'],
    ['middle', 'center'],
    ['bottom', 'flex-end'],
  ] as const)('places the text block at verticalAlign=%s (%s)', (verticalAlign, items) => {
    expect(renderLabel({ text: 'Value', verticalAlign }).box.style.alignItems).toBe(items);
  });

  it('wraps its lines at the box with wordWrap, keeping authored line breaks', () => {
    const { text } = renderLabel({ text: 'Orbit feedback\nloop', wordWrap: true });
    expect(text.style.whiteSpace).toBe('pre-wrap');
    expect(text.textContent).toBe('Orbit feedback\nloop');
  });

  it('without verticalAlign and wordWrap draws the styles of middle and no wrap', () => {
    const { box, text } = renderLabel({ text: 'Value', foregroundColor: '#2d2d2d' });
    expect({ box: box.style.cssText, text: text.style.cssText }).toMatchInlineSnapshot(`
      {
        "box": "width: 120px; height: 20px; color: rgb(45, 45, 45); background-color: transparent; display: flex; align-items: center; justify-content: flex-start; padding: 0px 0px; outline: none; user-select: none; overflow: hidden; box-sizing: border-box;",
        "text": "font-size: 14px; text-align: left; white-space: pre; overflow-x: clip; overflow-y: visible; text-overflow: clip; max-width: 100%;",
      }
    `);
    cleanup();
    const stated = renderLabel({
      text: 'Value',
      foregroundColor: '#2d2d2d',
      verticalAlign: 'middle',
      wordWrap: false,
    });
    expect(stated.box.style.cssText).toBe(box.style.cssText);
    expect(stated.text.style.cssText).toBe(text.style.cssText);
  });

  it('ignores a vertical alignment outside the format', () => {
    expect(renderLabel({ text: 'Value', verticalAlign: 'baseline' }).box.style.alignItems).toBe(
      'center'
    );
  });

  it('draws text flush like EDM static text in edm mode, Carbon 4px inset in carbon', () => {
    expect(renderLabel({ text: 'Value' }, 'edm').box.style.padding).toBe('0px');
    cleanup();
    expect(renderLabel({ text: 'Value' }, 'carbon').box.style.padding).toBe('0px 4px');
  });

  it('a label with no text draws its box and prints nothing', () => {
    const { box, text } = renderLabel({ backgroundColor: '#3a5eab' });
    expect(text.textContent).toBe('');
    expect(box.style.backgroundColor).toBe('rgb(58, 94, 171)');
  });
});
