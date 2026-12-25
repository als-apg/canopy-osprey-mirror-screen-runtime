// StaticLabel (IR text-label) draws `runs` — caLabel rich text carried as
// data — in place of its plain `text`: each run with its own face, colour and
// size, a newline in a run's text breaking the line. Nothing is parsed as HTML.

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
      layout={{ x: 0, y: 0, width: 200, height: 40 }}
      props={props}
      isSelected={false}
      isEditing={false}
    />
  );
  const box = container.firstElementChild as HTMLElement;
  const text = box.querySelector('span') as HTMLElement;
  return { box, text, runs: Array.from(text.querySelectorAll('span')) as HTMLElement[] };
}

describe('StaticLabel runs', () => {
  it('draws the runs in place of text when a node carries both', () => {
    const { text, runs } = renderLabel({
      text: 'Beam on',
      runs: [{ text: 'Beam ', bold: true }, { text: 'on' }],
    });
    expect(text.textContent).toBe('Beam on');
    expect(runs).toHaveLength(2);
    expect(runs[0].textContent).toBe('Beam ');
    expect(runs[1].textContent).toBe('on');
  });

  it('draws each run with its bold, italic, underline, colour and size', () => {
    const { runs } = renderLabel({
      text: 'abc',
      fontSize: 14,
      runs: [
        { text: 'a', bold: true },
        { text: 'b', italic: true, underline: true },
        { text: 'c', color: '#ff0000', fontSize: 20 },
      ],
    });
    expect(runs[0].style.fontWeight).toBe('bold');
    expect(runs[0].style.fontStyle).toBe('');
    expect(runs[1].style.fontStyle).toBe('italic');
    expect(runs[1].style.textDecoration).toBe('underline');
    expect(runs[1].style.fontWeight).toBe('');
    expect(runs[2].style.color).toBe('rgb(255, 0, 0)');
    expect(runs[2].style.fontSize).toBe('20px');
    // A run without its own size or colour takes the label's.
    expect(runs[0].style.fontSize).toBe('');
    expect(runs[0].style.color).toBe('');
  });

  it('takes a numeric string font size and ignores an unexpanded macro', () => {
    const { runs } = renderLabel({
      text: 'ab',
      runs: [
        { text: 'a', fontSize: '18' },
        { text: 'b', fontSize: '$(SIZE)' },
      ],
    });
    expect(runs[0].style.fontSize).toBe('18px');
    expect(runs[1].style.fontSize).toBe('');
  });

  it('breaks the line where a run has a newline', () => {
    const { text } = renderLabel({
      text: 'one\ntwo',
      runs: [{ text: 'one\n' }, { text: 'two', bold: true }],
    });
    expect(text.style.whiteSpace).toBe('pre');
    expect(text.textContent).toBe('one\ntwo');
  });

  it('draws markup in a run as its characters, never as HTML', () => {
    const { text, runs } = renderLabel({
      text: '<b>x</b>',
      runs: [{ text: '<b>x</b><img src=x onerror=alert(1)>' }],
    });
    expect(text.querySelector('b')).toBeNull();
    expect(text.querySelector('img')).toBeNull();
    expect(runs[0].textContent).toBe('<b>x</b><img src=x onerror=alert(1)>');
  });

  it('skips a run that is not an object with string text', () => {
    const { text, runs } = renderLabel({
      text: 'ok',
      runs: [null, 7, { bold: true }, { text: 'ok' }],
    });
    expect(runs).toHaveLength(1);
    expect(text.textContent).toBe('ok');
  });

  it('draws the plain text without runs', () => {
    for (const runs of [undefined, 'not-an-array', []]) {
      const props: WidgetProps = { text: 'Plain\ntext' };
      if (runs !== undefined) props.runs = runs;
      const { text } = renderLabel(props);
      expect(text.textContent).toBe('Plain\ntext');
      expect(text.querySelectorAll('span')).toHaveLength(0);
      cleanup();
    }
  });
});
