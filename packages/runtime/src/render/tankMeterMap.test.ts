// A pv-tank's caQtDM fields reach the PVTank widget through mapIRWidget: the
// channel as pvName, `alarmSensitive` under the widget's name
// `alarmSensitiveContent`, and the fill, zone and label fields as stated.

import { describe, expect, it } from 'vitest';
import { mapIRWidget } from './irMap.js';

describe('pv-tank through mapIRWidget', () => {
  it('passes the fill, zone and label fields to PVTank, with alarmSensitive aliased', () => {
    const m = mapIRWidget('pv-tank', {
      pv: 'DEV:LVL',
      alarmSensitive: true,
      fillMode: 'reference',
      reference: 12.5,
      fillReversed: true,
      zones: 'bands',
      zoneLimitsFrom: 'stated',
      zoneLimits: { lowAlarm: 1, lowWarning: 2, highWarning: 8, highAlarm: 9 },
      normalZoneColor: '#00ff00',
      format: 'exponential',
      precision: 2,
      precisionFromPV: false,
      formatTemplate: '%.1f',
      exponentForm: 'printf',
    });
    expect(m?.type).toBe('PVTank');
    expect(m?.props).toMatchObject({
      pvName: 'DEV:LVL',
      alarmSensitiveContent: true,
      fillMode: 'reference',
      reference: 12.5,
      fillReversed: true,
      zones: 'bands',
      zoneLimitsFrom: 'stated',
      zoneLimits: { lowAlarm: 1, lowWarning: 2, highWarning: 8, highAlarm: 9 },
      normalZoneColor: '#00ff00',
      format: 'exponential',
      precision: 2,
      precisionFromPV: false,
      formatTemplate: '%.1f',
      exponentForm: 'printf',
    });
  });
});

describe('pv-meter through mapIRWidget', () => {
  it('passes the dial, scale, zone, colour and value-text fields to PVMeter as stated', () => {
    const m = mapIRWidget('pv-meter', {
      pv: 'DEV:M',
      min: 0,
      max: 10,
      sweepAngle: 270,
      scaleVisible: true,
      faceColor: '#334455',
      valueColor: '#00aa00',
      alarmSensitive: true,
      zones: 'blend',
      zoneLimitsFrom: 'channel',
      warningZoneColor: '#ffff00',
      format: 'engineering',
      precision: 3,
      precisionFromPV: false,
      formatTemplate: '%.2f',
      exponentForm: 'short',
    });
    expect(m?.type).toBe('PVMeter');
    // PVMeter reads alarmSensitive under its IR name.
    expect(m?.props).toMatchObject({
      pvName: 'DEV:M',
      min: 0,
      max: 10,
      sweepAngle: 270,
      scaleVisible: true,
      faceColor: '#334455',
      valueColor: '#00aa00',
      alarmSensitive: true,
      zones: 'blend',
      zoneLimitsFrom: 'channel',
      warningZoneColor: '#ffff00',
      format: 'engineering',
      precision: 3,
      precisionFromPV: false,
      formatTemplate: '%.2f',
      exponentForm: 'short',
    });
  });
});
