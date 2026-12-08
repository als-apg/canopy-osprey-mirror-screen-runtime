// A label of a converted Phoebus display (the Phoebus presentation): its lines
// at the top unless valign says otherwise, wrapped at the box with wrapWords,
// only the lines that fit, and turned by its rotation.

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetProps } from '../types.js';
import { PhoebusAlarmContext, RenderModeContext } from '../renderMode.js';
import type { AlarmPalette } from '../alarm.js';
import { widgetRegistry } from './WidgetRegistry.js';
import { registerBuiltinWidgets } from './registerBuiltins.js';

beforeAll(() => registerBuiltinWidgets());
afterEach(cleanup);

const PALETTE: AlarmPalette = {
  [AlarmSeverity.NO_ALARM]: null,
  [AlarmSeverity.MINOR]: '#ff8000',
  [AlarmSeverity.MAJOR]: '#ff0000',
  [AlarmSeverity.INVALID]: '#ff00ff',
  [AlarmSeverity.DISCONNECTED]: '#c800c8',
};

function renderLabel(
  props: WidgetProps,
  width = 120,
  height = 20,
  palette: AlarmPalette | null = PALETTE
) {
  const StaticLabel = widgetRegistry.get('StaticLabel')!.component;
  const { container } = render(
    <RenderModeContext.Provider value="edm">
      <PhoebusAlarmContext.Provider value={palette}>
        <StaticLabel
          id="t"
          type="StaticLabel"
          layout={{ x: 0, y: 0, width, height }}
          props={props}
          isSelected={false}
          isEditing={false}
        />
      </PhoebusAlarmContext.Provider>
    </RenderModeContext.Provider>
  );
  const box = container.firstElementChild as HTMLElement;
  return { box, text: box.querySelector('span') as HTMLElement };
}

describe('a label of a converted Phoebus display', () => {
  it('sets its lines at the top by default and as valign states', () => {
    expect(renderLabel({ text: 'Arm', fontSize: 14 }).box.style.alignItems).toBe('flex-start');
    expect(renderLabel({ text: 'Arm', fontSize: 14, valign: 'middle' }).box.style.alignItems).toBe(
      'center'
    );
    expect(renderLabel({ text: 'Arm', fontSize: 14, valign: 'bottom' }).box.style.alignItems).toBe(
      'flex-end'
    );
  });

  it('wraps its words where the box ends and keeps only the lines that fit whole', () => {
    // 14 px Liberation Sans: 16.1 px a line; a 40 px box holds two.
    const { text } = renderLabel(
      { text: 'Filter SW4 Plug', fontSize: 14, wrapWords: true },
      60,
      40
    );
    expect(text.style.whiteSpace).toBe('pre-wrap');
    expect(text.style.lineHeight).toBe('16.1px');
    expect(text.style.maxHeight).toBe('32.2px');
    expect(text.style.overflow).toBe('hidden');
  });

  it('keeps one line per authored line without wrapWords, and at least one line', () => {
    const { text } = renderLabel({ text: 'Arm', fontSize: 14 }, 60, 10);
    expect(text.style.whiteSpace).toBe('pre');
    expect(text.style.maxHeight).toBe('16.1px');
  });

  it('has no inset', () => {
    expect(renderLabel({ text: 'Arm' }).box.style.padding).toBe('');
  });

  it('turns a quarter counter-clockwise (270 clockwise), laying its line along the box height', () => {
    // A 20 x 120 box: the text is laid out in a 120 x 20 box centred on it, then turned.
    const { text } = renderLabel({ text: 'CONTROL LOGIC', rotation: 270 }, 20, 120);
    const turned = text.parentElement as HTMLElement;
    expect(turned.style.transform).toBe('rotate(270deg)');
    expect([turned.style.width, turned.style.height]).toEqual(['120px', '20px']);
    expect([turned.style.left, turned.style.top]).toEqual(['-50px', '50px']);
  });

  it('keeps the screen look outside the Phoebus presentation', () => {
    const { box, text } = renderLabel(
      { text: 'Arm', wrapWords: true, valign: 'top' },
      120,
      20,
      null
    );
    expect(box.style.alignItems).toBe('center');
    expect(text.style.whiteSpace).toBe('pre');
  });
});
