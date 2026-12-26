import { AlarmSeverity, type PVAlarmLimits } from '@slaclab/canopy-client';
import { describe, expect, it } from 'vitest';
import { CARBON_ALARM_PALETTE, EDM_ALARM_PALETTE } from '../alarm.js';
import { resolveZones, zoneMode } from './zones.js';

const RANGE = { min: 0, max: 100 };
const COLOURS = {
  normalZoneColor: '#00ff00',
  warningZoneColor: '#f3ba07',
  alarmZoneColor: '#ff0000',
};
const LIMITS: PVAlarmLimits = { lowAlarm: 10, lowWarning: 20, highWarning: 80, highAlarm: 90 };

describe('zoneMode', () => {
  it.each([
    [undefined, 'none'],
    ['none', 'none'],
    ['bands', 'bands'],
    ['blend', 'blend'],
    ['value', 'value'],
    ['rainbow', 'none'],
    [3, 'none'],
  ])('reads zones %j as %s', (zones, mode) => {
    expect(zoneMode({ zones })).toBe(mode);
  });
});

describe('resolveZones limits', () => {
  it('takes the channel alarm limits by default', () => {
    const z = resolveZones({ zones: 'bands' }, RANGE, LIMITS);
    expect(z.limits).toEqual(LIMITS);
  });

  it('collapses a 0/0 alarm pair to the range ends, keeping the warning pair', () => {
    const z = resolveZones({ zones: 'bands', zoneLimitsFrom: 'channel' }, RANGE, {
      lowAlarm: 0,
      lowWarning: 20,
      highWarning: 80,
      highAlarm: 0,
    });
    expect(z.limits).toEqual({ lowAlarm: 0, lowWarning: 20, highWarning: 80, highAlarm: 100 });
  });

  it('collapses an equal pair even when it is not zero', () => {
    const z = resolveZones(
      { zones: 'bands' },
      { min: -5, max: 5 },
      {
        lowAlarm: 3,
        lowWarning: 3,
        highWarning: 3,
        highAlarm: 3,
      }
    );
    expect(z.limits).toEqual({ lowAlarm: -5, lowWarning: -5, highWarning: 5, highAlarm: 5 });
  });

  it('collapses only the NaN limit to its range end', () => {
    const z = resolveZones({ zones: 'bands' }, RANGE, { ...LIMITS, highAlarm: Number.NaN });
    expect(z.limits).toEqual({ lowAlarm: 10, lowWarning: 20, highWarning: 80, highAlarm: 100 });
  });

  it('collapses a missing (null) or infinite limit to its range end', () => {
    const z = resolveZones({ zones: 'bands' }, RANGE, {
      lowAlarm: null,
      lowWarning: 20,
      highWarning: Number.POSITIVE_INFINITY,
      highAlarm: 90,
    });
    expect(z.limits).toEqual({ lowAlarm: 0, lowWarning: 20, highWarning: 100, highAlarm: 90 });
  });

  it('makes the whole range normal when the channel has no alarm limits', () => {
    for (const limits of [null, undefined]) {
      const z = resolveZones({ zones: 'bands' }, RANGE, limits);
      expect(z.limits).toEqual({ lowAlarm: 0, lowWarning: 0, highWarning: 100, highAlarm: 100 });
    }
  });

  it('takes zoneLimits when stated, ignoring the channel', () => {
    const stated = { lowAlarm: 1, lowWarning: 2, highWarning: 8, highAlarm: 9 };
    const z = resolveZones(
      { zones: 'bands', zoneLimitsFrom: 'stated', zoneLimits: stated },
      { min: 0, max: 10 },
      LIMITS
    );
    expect(z.limits).toEqual(stated);
  });

  it('applies the same rules to stated limits', () => {
    const z = resolveZones(
      {
        zones: 'bands',
        zoneLimitsFrom: 'stated',
        zoneLimits: { lowAlarm: 0, highAlarm: 0, lowWarning: 2 },
      },
      { min: 0, max: 10 },
      LIMITS
    );
    expect(z.limits).toEqual({ lowAlarm: 0, lowWarning: 2, highWarning: 10, highAlarm: 10 });
  });

  it('stated with no zoneLimits makes the whole range normal', () => {
    const z = resolveZones({ zones: 'bands', zoneLimitsFrom: 'stated' }, RANGE, LIMITS);
    expect(z.limits).toEqual({ lowAlarm: 0, lowWarning: 0, highWarning: 100, highAlarm: 100 });
  });

  it('none makes the whole range normal, ignoring the channel', () => {
    const z = resolveZones({ zones: 'bands', zoneLimitsFrom: 'none' }, RANGE, LIMITS);
    expect(z.limits).toEqual({ lowAlarm: 0, lowWarning: 0, highWarning: 100, highAlarm: 100 });
    expect(z.colorFor(50)).toBe(z.colors.normal);
    expect(z.colorFor(0)).toBe(z.colors.normal);
    expect(z.colorFor(100)).toBe(z.colors.normal);
  });
});

describe('resolveZones colours', () => {
  it('takes the stated zone colours', () => {
    const z = resolveZones({ zones: 'bands', ...COLOURS }, RANGE, LIMITS);
    expect(z.colors).toEqual({ normal: '#00ff00', warning: '#f3ba07', alarm: '#ff0000' });
  });

  it('defaults to the viewer alarm palette', () => {
    const z = resolveZones({ zones: 'bands' }, RANGE, LIMITS);
    expect(z.colors).toEqual({
      normal: 'var(--pydm-alarm-none)',
      warning: CARBON_ALARM_PALETTE[AlarmSeverity.MINOR],
      alarm: CARBON_ALARM_PALETTE[AlarmSeverity.MAJOR],
    });
    const edm = resolveZones({ zones: 'bands' }, RANGE, LIMITS, EDM_ALARM_PALETTE);
    expect(edm.colors.warning).toBe('#ffff00');
    expect(edm.colors.alarm).toBe('#ff0000');
  });

  it('defaults a blank colour to the palette', () => {
    const z = resolveZones({ zones: 'bands', alarmZoneColor: '' }, RANGE, LIMITS);
    expect(z.colors.alarm).toBe(CARBON_ALARM_PALETTE[AlarmSeverity.MAJOR]);
  });
});

describe('resolveZones modes', () => {
  it('reports the mode', () => {
    for (const mode of ['none', 'bands', 'blend', 'value'] as const) {
      expect(resolveZones({ zones: mode }, RANGE, LIMITS).mode).toBe(mode);
    }
  });

  it('bands: five segments alarm, warning, normal, warning, alarm', () => {
    const z = resolveZones({ zones: 'bands', ...COLOURS }, RANGE, LIMITS);
    expect(z.segments).toEqual([
      { zone: 'alarm', from: 0, to: 10, color: '#ff0000' },
      { zone: 'warning', from: 10, to: 20, color: '#f3ba07' },
      { zone: 'normal', from: 20, to: 80, color: '#00ff00' },
      { zone: 'warning', from: 80, to: 90, color: '#f3ba07' },
      { zone: 'alarm', from: 90, to: 100, color: '#ff0000' },
    ]);
  });

  it('bands: collapsed zones are empty segments at the range ends', () => {
    const z = resolveZones({ zones: 'bands', ...COLOURS }, RANGE, {
      lowAlarm: 0,
      lowWarning: 0,
      highWarning: 0,
      highAlarm: 0,
    });
    expect(z.segments.map((s) => [s.from, s.to])).toEqual([
      [0, 0],
      [0, 0],
      [0, 100],
      [100, 100],
      [100, 100],
    ]);
  });

  it('bands: segments stay inside the range', () => {
    const z = resolveZones({ zones: 'bands' }, RANGE, {
      lowAlarm: -50,
      lowWarning: 20,
      highWarning: 80,
      highAlarm: 150,
    });
    expect(z.segments[0]).toMatchObject({ from: 0, to: 0 });
    expect(z.segments[4]).toMatchObject({ from: 100, to: 100 });
  });

  it('blend: gradient stops at the range ends and the segment midpoints', () => {
    const z = resolveZones({ zones: 'blend', ...COLOURS }, RANGE, LIMITS);
    expect(z.gradientStops).toEqual([
      { at: 0, offset: 0, color: '#ff0000' },
      { at: 5, offset: 0.05, color: '#ff0000' },
      { at: 15, offset: 0.15, color: '#f3ba07' },
      { at: 50, offset: 0.5, color: '#00ff00' },
      { at: 85, offset: 0.85, color: '#f3ba07' },
      { at: 95, offset: 0.95, color: '#ff0000' },
      { at: 100, offset: 1, color: '#ff0000' },
    ]);
  });

  it('blend: a side with no zones is normal to its end', () => {
    const clean = resolveZones({ zones: 'blend', ...COLOURS }, RANGE, null);
    expect(clean.gradientStops.map((s) => s.color)).toEqual(Array(7).fill('#00ff00'));
    const highOnly = resolveZones({ zones: 'blend', ...COLOURS }, RANGE, {
      lowAlarm: 10,
      lowWarning: 20,
      highWarning: null,
      highAlarm: null,
    });
    expect(highOnly.gradientStops.map((s) => s.color)).toEqual([
      '#ff0000',
      '#ff0000',
      '#f3ba07',
      '#00ff00',
      '#00ff00',
      '#00ff00',
      '#00ff00',
    ]);
  });

  it('blend: a zero-width range keeps every offset at 0', () => {
    const z = resolveZones({ zones: 'blend' }, { min: 5, max: 5 }, null);
    expect(z.gradientStops.every((s) => s.offset === 0)).toBe(true);
  });

  it('value: the colour of the zone the value is in, strict below each limit', () => {
    const z = resolveZones({ zones: 'value', ...COLOURS }, RANGE, LIMITS);
    expect(z.colorFor(5)).toBe('#ff0000');
    expect(z.colorFor(10)).toBe('#f3ba07');
    expect(z.colorFor(19.9)).toBe('#f3ba07');
    expect(z.colorFor(20)).toBe('#00ff00');
    expect(z.colorFor(79.9)).toBe('#00ff00');
    expect(z.colorFor(80)).toBe('#f3ba07');
    expect(z.colorFor(90)).toBe('#ff0000');
    expect(z.colorFor(100)).toBe('#ff0000');
    expect(z.colorFor(1000)).toBe('#ff0000');
    expect(z.colorFor(-1000)).toBe('#ff0000');
  });

  it('value: the range end with a collapsed zone takes the next zone inward', () => {
    const z = resolveZones({ zones: 'value', ...COLOURS }, RANGE, {
      lowAlarm: 0,
      lowWarning: 0,
      highWarning: 80,
      highAlarm: 0,
    });
    expect(z.colorFor(100)).toBe('#f3ba07');
    expect(z.colorFor(0)).toBe('#00ff00');
    expect(z.colorFor(-3)).toBe('#00ff00');
  });

  it('value: no colour for a value that is not a finite number', () => {
    const z = resolveZones({ zones: 'value' }, RANGE, LIMITS);
    expect(z.colorFor(Number.NaN)).toBeUndefined();
    expect(z.colorFor(null)).toBeUndefined();
    expect(z.colorFor(undefined)).toBeUndefined();
  });
});
