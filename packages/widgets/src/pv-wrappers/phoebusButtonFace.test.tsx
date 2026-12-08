// A button of a converted Phoebus display is drawn as a JavaFX button shaded
// from its background colour (modena.css with -fx-base set to it): a darker
// 1 px edge, corners rounded 3 px and a light vertical gradient; a button whose
// one write cannot reach its channel is drawn not enabled. A transparent
// button and buttons of other screens keep their face.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { PhoebusAlarmContext, RenderModeContext } from '../renderMode.js';
import type { AlarmPalette } from '../alarm.js';
import { javafxButtonFace } from '../shared/javafxColor.js';
import { CarbonPVButton } from './CarbonWidgets.js';

// Only the channels listed here are connected.
const connected = vi.hoisted(() => new Set<string>());
vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: address !== undefined && connected.has(address),
    value: undefined,
    displayValue: '',
    severity: AlarmSeverity.NO_ALARM,
    precision: 0,
    put: vi.fn(),
  }),
}));

const Button = CarbonPVButton as React.FC<WidgetRendererProps>;

afterEach(() => {
  cleanup();
  connected.clear();
});

const PALETTE: AlarmPalette = {
  [AlarmSeverity.NO_ALARM]: null,
  [AlarmSeverity.MINOR]: '#ffff00',
  [AlarmSeverity.MAJOR]: '#ff0000',
  [AlarmSeverity.INVALID]: '#ff00ff',
  [AlarmSeverity.DISCONNECTED]: '#c800c8',
};

function draw(props: Record<string, unknown>, palette: AlarmPalette | null = PALETTE) {
  return render(
    <RenderModeContext.Provider value="edm">
      <PhoebusAlarmContext.Provider value={palette}>
        <Button
          id="b"
          type="PVButton"
          layout={{ x: 0, y: 0, width: 100, height: 25 }}
          props={props}
          isSelected={false}
          isEditing={false}
        />
      </PhoebusAlarmContext.Provider>
    </RenderModeContext.Provider>
  ).container.querySelector('button') as HTMLButtonElement;
}

describe('javafxButtonFace', () => {
  it('shades a light grey as modena does', () => {
    // #f0f0f0 is brighter than 85 %: derive's amount is 1.6 times, and the body's
    // ladder takes 10 % at the top. Edge derive(-23%), bottom derive(-8%).
    expect(javafxButtonFace('#f0f0f0')).toEqual({
      edge: 'rgb(185, 185, 185)',
      body: 'linear-gradient(to bottom, rgb(242, 242, 242), rgb(221, 221, 221))',
      radius: 3,
    });
  });

  it('shades a mid colour with 8 % at the top and keeps its hue', () => {
    const face = javafxButtonFace('#aec4c3')!;
    expect(face.edge).toBe('rgb(134, 151, 150)');
    expect(face.body).toBe('linear-gradient(to bottom, rgb(180, 201, 200), rgb(160, 180, 179))');
  });

  it('gives no face for a colour it cannot read', () => {
    expect(javafxButtonFace('var(--canopy-bg)')).toBeUndefined();
  });
});

describe('Phoebus button face', () => {
  it('draws the edge, the rounding and the gradient over the background colour', () => {
    const button = draw({ label: 'Open', backgroundColor: '#aec4c3' });
    // The edge takes no room from the label: an inset shadow, no border.
    expect(button.style.boxShadow).toBe('inset 0 0 0 1px rgb(134, 151, 150)');
    expect(button.style.border).not.toContain('solid');
    expect(button.style.borderRadius).toBe('3px');
    expect(button.style.backgroundImage).toContain('linear-gradient');
    expect(button.style.backgroundColor).toBe('rgb(174, 196, 195)');
  });

  it('gives the label the width less the padding snapped to whole pixels', () => {
    // 100 px at 14 px: 0.1 em is 1.4 px, snapped to 1 px a side, so 98 px for the label.
    const button = draw({ label: 'Communication', fontSize: 14, backgroundColor: '#f0f0f0' });
    const label = button.querySelector('span') as HTMLElement;
    expect(label.style.maxWidth).toBe('98px');
    expect(label.style.flexShrink).toBe('0');
  });

  it('keeps a transparent button and the buttons of other screens as they were', () => {
    const clear = draw({ label: 'Open', backgroundColor: '#aec4c3', transparent: true });
    expect(clear.style.border).not.toContain('solid');
    expect(clear.style.backgroundImage).toBe('');
    cleanup();
    const other = draw({ label: 'Open', backgroundColor: '#aec4c3' }, null);
    expect(other.style.border).not.toContain('solid');
    expect(other.style.borderRadius).toBe('2px');
    expect(other.style.backgroundImage).toBe('');
  });
});

describe('a Phoebus button not enabled', () => {
  const WRITE = [{ type: 'write_pv', pvName: 'DEV:TWEAK', value: '1' }];

  it('is drawn 40 % opaque without its edge while its one write cannot reach its channel', () => {
    const button = draw({ label: '<', backgroundColor: '#f0f0f0', actions: WRITE });
    expect(button.style.opacity).toBe('0.4');
    expect(button.style.boxShadow).toBe('');
    expect(button.style.backgroundImage).toContain('linear-gradient');
  });

  it('is drawn enabled once the channel is connected, or with other actions', () => {
    connected.add('DEV:TWEAK');
    const live = draw({ label: '<', backgroundColor: '#f0f0f0', actions: WRITE });
    expect(live.style.opacity).toBe('1');
    expect(live.style.boxShadow).toContain('inset');
    cleanup();
    connected.clear();
    const open = draw({
      label: 'More',
      backgroundColor: '#f0f0f0',
      actions: [{ type: 'open_display', file: 'demo.bob' }],
    });
    expect(open.style.opacity).toBe('1');
  });

  it('keeps the look of a button of another screen', () => {
    const other = draw({ label: '<', backgroundColor: '#f0f0f0', actions: WRITE }, null);
    expect(other.style.opacity).toBe('1');
  });

  it('has the same face when the screen disables it, but no second fade: the renderer fades the node', () => {
    connected.add('DEV:TWEAK');
    for (const actions of [WRITE, [{ type: 'open_display', file: 'demo.bob' }]]) {
      const button = draw({ label: '<', backgroundColor: '#f0f0f0', actions, enabled: false });
      expect(button.style.opacity).toBe('1');
      expect(button.style.boxShadow).toBe('');
      cleanup();
    }
  });
});
