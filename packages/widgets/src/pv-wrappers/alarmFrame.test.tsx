// A state or control widget that asks for an alarm border
// (`alarmSensitiveBorder: true`) draws one in the severity's colour while its
// channel is in alarm; one that does not ask is drawn as before.
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';

let severity: AlarmSeverity = AlarmSeverity.MAJOR;
let connected = true;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    connected: !!address && connected,
    value: 1,
    displayValue: '1',
    enumChoices: ['Off', 'On'],
    severity,
    precision: 0,
    valueKind: 'scalar',
    lowerLimit: -10,
    upperLimit: 10,
    put: vi.fn(),
  }),
}));

const W = await import('./CarbonWidgets.js');

afterEach(() => {
  cleanup();
  connected = true;
});

const base = {
  id: 'a-1',
  layout: { x: 0, y: 0, width: 40, height: 20 },
  isSelected: false,
  isEditing: false,
} as unknown as WidgetRendererProps;

function draw(C: unknown, props: Record<string, unknown>, selector: string): HTMLElement {
  const Comp = C as React.FC<WidgetRendererProps>;
  const { container } = render(<Comp {...base} props={props} />);
  const el = container.querySelector(selector) as HTMLElement;
  return el;
}

describe('PVLed alarm border', () => {
  it('without alarmSensitiveBorder it keeps its 1 px border', () => {
    const el = draw(W.CarbonPVLed, { pvName: 'X' }, '.carbon-pv-led');
    expect(el.style.borderWidth).toBe('1px');
  });

  it('asked for, it draws the border while in alarm, and none without an alarm', () => {
    severity = AlarmSeverity.MAJOR;
    const el = draw(W.CarbonPVLed, { pvName: 'X', alarmSensitiveBorder: true }, '.carbon-pv-led');
    expect(el.style.borderWidth).toBe('2px');
    expect(el.style.borderStyle).toBe('solid');
    cleanup();
    severity = AlarmSeverity.NO_ALARM;
    const quiet = draw(
      W.CarbonPVLed,
      { pvName: 'X', alarmSensitiveBorder: true },
      '.carbon-pv-led'
    );
    expect(quiet.style.borderWidth).toBe('1px');
  });
});

describe('PVDropdown alarm border', () => {
  it('without alarmSensitiveBorder it has no border in alarm', () => {
    severity = AlarmSeverity.MAJOR;
    for (const props of [{ pvName: 'X' }, { pvName: 'X', customItems: ['A', 'B'] }]) {
      const el = draw(W.CarbonPVDropdown, props, 'div');
      expect(el.style.borderStyle).toBe('');
      cleanup();
    }
  });

  it('asked for, it draws the border while in alarm', () => {
    severity = AlarmSeverity.MINOR;
    for (const props of [{ pvName: 'X' }, { pvName: 'X', customItems: ['A', 'B'] }]) {
      const el = draw(W.CarbonPVDropdown, { ...props, alarmSensitiveBorder: true }, 'div');
      expect(el.style.borderWidth).toBe('2px');
      expect(el.style.borderStyle).toBe('solid');
      cleanup();
    }
  });
});

describe('PVButton alarm border', () => {
  it('without alarmSensitiveBorder it has no border in alarm', () => {
    severity = AlarmSeverity.MAJOR;
    const el = draw(W.CarbonPVButton, { controlPV: 'X', readbackPV: 'X', label: 'B' }, 'button');
    expect(el.style.borderWidth).toBe('');
  });

  it('asked for, it draws the border while its state channel is in alarm', () => {
    severity = AlarmSeverity.MAJOR;
    const props = { controlPV: 'X', readbackPV: 'X', label: 'B', alarmSensitiveBorder: true };
    const el = draw(W.CarbonPVButton, props, 'button');
    expect(el.style.borderWidth).toBe('2px');
    expect(el.style.borderStyle).toBe('solid');
  });
});

describe('PVButton without a control channel (a button that runs actions)', () => {
  it('draws the border in the severity of its readback', () => {
    severity = AlarmSeverity.MAJOR;
    const props = { readbackPV: 'X', label: 'B', alarmSensitiveBorder: true };
    const el = draw(W.CarbonPVButton, props, 'button');
    expect(el.style.borderWidth).toBe('2px');
    expect(el.style.borderStyle).toBe('solid');
  });
});

describe('PVToggle alarm border', () => {
  it('without alarmSensitiveBorder it has no border in alarm', () => {
    severity = AlarmSeverity.MAJOR;
    const el = draw(W.CarbonPVToggle, { pvName: 'X' }, 'div');
    expect(el.style.borderWidth).toBe('');
    expect(el.style.borderStyle).toBe('');
  });

  it('asked for, it draws the border while in alarm', () => {
    severity = AlarmSeverity.MAJOR;
    const el = draw(W.CarbonPVToggle, { pvName: 'X', alarmSensitiveBorder: true }, 'div');
    expect(el.style.borderWidth).toBe('2px');
    expect(el.style.borderStyle).toBe('solid');
  });
});

// The widgets with a border (or, for the button, a stated lack of one) that the
// alarm border takes the place of. Each case follows one element through the
// channel's states, since what a cleared alarm leaves behind shows only there.
describe.each([
  {
    name: 'digit wheel',
    C: W.CarbonPVSpinbox,
    props: { pvName: 'X', digitStepping: 'per-digit' },
    selector: '.carbon-pv-digit-wheel',
    resting: '1px solid var(--cds-border-subtle, #8d8d8d)',
    lost: '2px solid rgb(255, 255, 255)',
  },
  {
    name: 'spin box',
    C: W.CarbonPVSpinbox,
    props: { pvName: 'X' },
    selector: '.carbon-pv-spinbox',
    resting: '1px solid var(--cds-border-subtle, #8d8d8d)',
    lost: '2px solid rgb(255, 255, 255)',
  },
  {
    name: 'LED',
    C: W.CarbonPVLed,
    props: { pvName: 'X' },
    selector: '.carbon-pv-led',
    resting: '1px solid rgba(255, 255, 255, 0.1)',
    lost: '1px solid var(--cds-border-subtle, #8d8d8d)',
  },
  {
    name: 'multi-state LED',
    C: W.CarbonPVMultiStateLed,
    props: { pvName: 'X', lineColor: '#123456' },
    selector: '.carbon-pv-multi-state-led',
    resting: '1px solid rgb(18, 52, 86)',
    lost: '1px solid rgb(18, 52, 86)',
  },
  {
    name: 'button',
    C: W.CarbonPVButton,
    props: { controlPV: 'X', label: 'B' },
    selector: 'button',
    // jsdom reads `border-style: none` as no style at all.
    resting: '',
    lost: '2px solid rgb(255, 255, 255)',
  },
])('$name alarm border over its own border', ({ C, props, selector, resting, lost }) => {
  const ALARMS = [
    [AlarmSeverity.MINOR, '2px solid rgb(255, 255, 0)'],
    [AlarmSeverity.MAJOR, '2px solid rgb(255, 0, 0)'],
    [AlarmSeverity.INVALID, '2px solid rgb(255, 255, 255)'],
  ] as const;

  /** Draws the widget; `border` redraws it in the channel's present state and reads its border. */
  function follow(extra: Record<string, unknown>) {
    const Comp = C as React.FC<WidgetRendererProps>;
    const ui = () => <Comp {...base} props={{ ...props, ...extra }} />;
    const { container, rerender } = render(ui());
    return (next: { severity: AlarmSeverity; connected?: boolean }) => {
      severity = next.severity;
      connected = next.connected ?? true;
      rerender(ui());
      const { borderWidth, borderStyle, borderColor } = (
        container.querySelector(selector) as HTMLElement
      ).style;
      return [borderWidth, borderStyle, borderColor].join(' ').trim();
    };
  }
  const LOST = { severity: AlarmSeverity.DISCONNECTED, connected: false };
  const QUIET = { severity: AlarmSeverity.NO_ALARM };

  it('keeps its own border when the first reading has no alarm', () => {
    severity = AlarmSeverity.NO_ALARM;
    expect(follow({ alarmSensitiveBorder: true })(QUIET)).toBe(resting);
  });

  it('keeps its own border when the channel connects without an alarm', () => {
    severity = AlarmSeverity.DISCONNECTED;
    connected = false;
    const border = follow({ alarmSensitiveBorder: true });
    expect(border(LOST)).toBe(lost);
    expect(border(QUIET)).toBe(resting);
  });

  it.each(ALARMS)('severity %s shows its border, then its own again', (alarm, shown) => {
    severity = AlarmSeverity.NO_ALARM;
    const border = follow({ alarmSensitiveBorder: true });
    expect(border({ severity: alarm })).toBe(shown);
    expect(border(QUIET)).toBe(resting);
  });

  it('not asked for, no severity changes its border', () => {
    severity = AlarmSeverity.NO_ALARM;
    const border = follow({});
    for (const [alarm] of ALARMS) expect(border({ severity: alarm })).toBe(resting);
    expect(border(QUIET)).toBe(resting);
  });
});
