// With the Phoebus look a line or polygon of fewer than two points draws
// nothing, as a Phoebus polyline or polygon draws none; other screens keep the
// default shape that spans the box.
import type React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { PhoebusAlarmContext, RenderModeContext } from '../renderMode.js';
import type { AlarmPalette } from '../alarm.js';
import { LineWidget } from './LineWidget.js';
import { PolygonWidget } from './PolygonWidget.js';

afterEach(cleanup);

const PALETTE: AlarmPalette = {
  [AlarmSeverity.NO_ALARM]: null,
  [AlarmSeverity.MINOR]: '#ffff00',
  [AlarmSeverity.MAJOR]: '#ff0000',
  [AlarmSeverity.INVALID]: '#ff00ff',
  [AlarmSeverity.DISCONNECTED]: '#c800c8',
};

function draw(
  Shape: React.FC<WidgetRendererProps>,
  props: Record<string, unknown>,
  palette: AlarmPalette | null
): HTMLElement {
  return render(
    <RenderModeContext.Provider value="edm">
      <PhoebusAlarmContext.Provider value={palette}>
        <Shape
          id="s"
          type="Line"
          layout={{ x: 0, y: 0, width: 100, height: 100 }}
          props={props}
          isSelected={false}
          isEditing={false}
        />
      </PhoebusAlarmContext.Provider>
    </RenderModeContext.Provider>
  ).container;
}

describe('shape without extent', () => {
  it.each([
    ['no points', {}],
    ['one point', { points: [{ x: 0, y: 0 }] }],
  ])('a Phoebus line with %s draws nothing', (_name, props) => {
    expect(draw(LineWidget, { lineColor: '#1e90ff', ...props }, PALETTE).innerHTML).toBe('');
    cleanup();
    expect(draw(PolygonWidget, { lineColor: '#1e90ff', ...props }, PALETTE).innerHTML).toBe('');
  });

  it('a Phoebus line of two points is drawn', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
    ];
    expect(
      draw(LineWidget, { points }, PALETTE).querySelector('path[fill="none"]')?.getAttribute('d')
    ).toBe('M 0 0 L 40 0');
  });

  it('keeps the spanning default on other screens', () => {
    expect(draw(LineWidget, {}, null).querySelector('path[fill="none"]')?.getAttribute('d')).toBe(
      'M 0 0 L 100 100'
    );
    cleanup();
    expect(draw(PolygonWidget, {}, null).querySelector('polygon')).not.toBeNull();
  });
});
