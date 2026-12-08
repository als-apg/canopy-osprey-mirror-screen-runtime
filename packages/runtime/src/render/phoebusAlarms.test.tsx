// A screen that states `phoebusAlarms` on its root node draws Phoebus's alarm
// border in the colours it states, under the `edm` render mode; a screen
// without it, an embedded screen without it, and the `carbon` mode keep their
// own frame.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { PVData, PVService } from '@slaclab/canopy-client';
import { PVServiceProvider } from '@slaclab/canopy-react';
import { AlarmSeverity, registerBuiltinWidgets } from '@slaclab/canopy-screen-widgets';
import { canopyDefaultFlat } from '@slaclab/canopy-screen-ir';
import type { PropertyValue, ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';
import { ScreenRenderer } from './ScreenRenderer.js';
import { phoebusAlarmPalette } from './phoebusAlarms.js';

/** Every PV connected, MAJOR. */
class MajorPVService implements PVService {
  readonly isConnected = true;
  private readonly data: PVData = {
    value: 1,
    displayValue: '1.00',
    severity: 2,
    connected: true,
    timestamp: 0,
    precision: 2,
    units: '',
    lowerLimit: 0,
    upperLimit: 10,
  };
  subscribe(_name: string, listener: (d: PVData) => void) {
    listener(this.data);
    return () => {};
  }
  getSnapshot() {
    return this.data;
  }
  put() {}
  connect() {}
  disconnect() {}
}

beforeAll(() => {
  registerBuiltinWidgets();
});

afterEach(cleanup);

function wrap(children: ReactNode) {
  return <PVServiceProvider service={new MajorPVService()}>{children}</PVServiceProvider>;
}

const COLOURS: Record<string, PropertyValue> = {
  MINOR: '#ffff00',
  MAJOR: '#ff0000',
  INVALID: '#ff00ff',
  DISCONNECTED: '#c800c8c8',
};

function screenWith(children: WidgetNode[], rootProps: Record<string, PropertyValue>): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 's',
    metadata: { title: 't', source: { type: 'bob-converter' }, size: { width: 300, height: 100 } },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: rootProps,
      geometry: { x: 0, y: 0, width: 300, height: 100 },
      children,
    },
  };
}

const READOUT: WidgetNode = {
  id: 'w-1',
  type: 'pv-label',
  props: { pv: 'DEV:PV1', alarmBorder: true },
  geometry: { x: 0, y: 0, width: 80, height: 20 },
};

const box = () => document.querySelector('.carbon-pv-display') as HTMLElement;

describe('phoebusAlarms on the root node', () => {
  it('draws the MAJOR border as a 3 px double outline in the stated colour', () => {
    render(wrap(<ScreenRenderer screen={screenWith([READOUT], { phoebusAlarms: COLOURS })} />));
    expect(box().style.outlineStyle).toBe('double');
    expect(box().style.outlineWidth).toBe('3px');
    expect(box().style.outlineColor).toBe('rgb(255, 0, 0)');
    expect(box().style.borderStyle).toBe('');
  });

  it('without it, the screen keeps the solid 2 px border', () => {
    render(wrap(<ScreenRenderer screen={screenWith([READOUT], {})} />));
    expect(box().style.borderStyle).toBe('solid');
    expect(box().style.borderWidth).toBe('2px');
    expect(box().style.outlineStyle).toBe('');
  });

  it("the 'carbon' mode keeps its own frame", () => {
    render(
      wrap(
        <ScreenRenderer
          screen={screenWith([READOUT], { phoebusAlarms: COLOURS })}
          renderMode="carbon"
        />
      )
    );
    expect(box().style.outlineStyle).toBe('');
    expect(box().style.borderStyle).toBe('solid');
  });

  it('an embedded screen without it keeps its own frame', async () => {
    const host = screenWith(
      [
        {
          id: 'embed',
          type: 'embedded-display',
          props: { file: 'child.screen.json' },
          geometry: { x: 0, y: 0, width: 200, height: 50 },
        },
      ],
      { phoebusAlarms: COLOURS }
    );
    const resolveScreen = vi.fn().mockResolvedValue(screenWith([READOUT], {}));
    render(wrap(<ScreenRenderer screen={host} resolveScreen={resolveScreen} />));
    await screen.findByTestId('embedded-screen');
    await vi.waitFor(() => expect(box()).toBeTruthy());
    expect(box().style.borderStyle).toBe('solid');
    expect(box().style.outlineStyle).toBe('');
  });
});

describe('phoebusAlarmPalette', () => {
  it('resolves roles and fills a left-out severity with the Phoebus colour', () => {
    const palette = phoebusAlarmPalette(
      { MAJOR: { $role: 'NO_SUCH_ROLE', fallback: '#123456' } },
      canopyDefaultFlat
    );
    expect(palette?.[AlarmSeverity.MAJOR]).toBe('light-dark(#123456, #123456)');
    expect(palette?.[AlarmSeverity.MINOR]).toBe('#ff8000');
    expect(palette?.[AlarmSeverity.NO_ALARM]).toBeNull();
  });

  it('is null for a value that is not a colour map', () => {
    expect(phoebusAlarmPalette(undefined, canopyDefaultFlat)).toBeNull();
    expect(phoebusAlarmPalette('#ff0000', canopyDefaultFlat)).toBeNull();
    expect(phoebusAlarmPalette(['#ff0000'], canopyDefaultFlat)).toBeNull();
  });
});
