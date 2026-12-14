import { describe, expect, it } from 'vitest';
import { displayText, entryText, formatNumber, widgetPrecision } from './pvText.js';

// A connected numeric PV as the SDK delivers it: displayValue already formatted
// with the PV's own precision (here PREC 0, the case that showed 0.05 as "0").
const pv = (over: Partial<Parameters<typeof displayText>[0]> = {}) => ({
  value: 0.05,
  displayValue: '0 mrad',
  units: 'mrad',
  precision: 0,
  enumChoices: undefined,
  ...over,
});

/** A widget that authored `precision` and opted out of the PV's (PyDM's flag). */
const own = (precision: unknown) => ({ precision, precisionFromPV: false });

describe('widgetPrecision', () => {
  it('is the authored precision when precisionFromPV is false', () => {
    expect(widgetPrecision(own(3))).toBe(3);
    expect(widgetPrecision(own(0))).toBe(0);
  });

  it('is undefined unless precisionFromPV is false (the PyDM default)', () => {
    expect(widgetPrecision({ precision: 3 })).toBeUndefined();
    expect(widgetPrecision({ precision: 3, precisionFromPV: true })).toBeUndefined();
  });

  it('is undefined when no usable precision is authored', () => {
    expect(widgetPrecision({ precisionFromPV: false })).toBeUndefined();
    // Phoebus spells "use the PV" as -1.
    expect(widgetPrecision(own(-1))).toBeUndefined();
    expect(widgetPrecision(own(2.5))).toBeUndefined();
    expect(widgetPrecision(own('3'))).toBeUndefined();
    expect(widgetPrecision(own(101))).toBeUndefined();
  });
});

describe('displayText', () => {
  it('formats a number with the authored precision and the PV units', () => {
    expect(displayText(pv(), own(3))).toBe('0.050 mrad');
    expect(displayText(pv({ value: 0.2186, units: '' }), own(3))).toBe('0.219');
  });

  it('is the PV displayValue when the widget leaves the precision to the PV', () => {
    expect(displayText(pv(), {})).toBe('0 mrad');
    expect(displayText(pv(), { precision: 3 })).toBe('0 mrad');
    expect(displayText(pv(), { precision: 3, precisionFromPV: true })).toBe('0 mrad');
  });

  it('leaves an enum label and a non-number alone', () => {
    expect(
      displayText(pv({ value: 1, displayValue: 'On', enumChoices: ['Off', 'On'] }), own(2))
    ).toBe('On');
    expect(displayText(pv({ value: 'idle', displayValue: 'idle' }), own(2))).toBe('idle');
  });
});

describe('entryText', () => {
  it('formats a number with the authored precision, without units', () => {
    expect(entryText(pv(), own(3))).toBe('0.050');
  });

  it('falls back to the PV precision, then the raw value', () => {
    expect(entryText(pv({ precision: 2 }), {})).toBe('0.05');
    expect(entryText(pv({ precision: 0 }), {})).toBe('0.05');
    expect(entryText(pv({ precision: 4 }), { precision: 3 })).toBe('0.0500');
  });

  it('shows an enum label', () => {
    expect(entryText(pv({ value: 1, enumChoices: ['Off', 'On'] }), own(2))).toBe('On');
  });
});

describe('formatNumber (Phoebus FormatOptionHandler)', () => {
  it('writes each format with its precision', () => {
    expect(formatNumber(1234.5678, 'decimal', 2)).toBe('1234.57');
    expect(formatNumber(1234.5678, 'exponential', 2)).toBe('1.23E3');
    expect(formatNumber(0.000045, 'exponential', 1)).toBe('4.5E-5');
    expect(formatNumber(12345.6, 'engineering', 2)).toBe('12.35E3');
    expect(formatNumber(0.0123, 'engineering', 1)).toBe('12.3E-3');
    expect(formatNumber(0, 'engineering', 2)).toBe('0.00E0');
    expect(formatNumber(12.5, 'compact', 2)).toBe('12.50');
    expect(formatNumber(123456, 'compact', 2)).toBe('1.23E5');
    expect(formatNumber(0.00001, 'compact', 2)).toBe('1.00E-5');
    expect(formatNumber(1234.5678, 'significant', 3)).toBe('1.23e+03');
    expect(formatNumber(12.345, 'significant', 3)).toBe('12.3');
    expect(formatNumber(0.00012345, 'significant', 2)).toBe('0.00012');
    expect(formatNumber(255, 'hex', 4)).toBe('0x00FF');
    expect(formatNumber(-1, 'hex', 0)).toBe('0xFFFFFFFFFFFFFFFF');
    expect(formatNumber(5, 'binary', 8)).toBe('0b00000101');
  });
});

describe('formatNumber with the printf exponent (caQtDM)', () => {
  it('writes the exponent as printf %e does: e, a sign, at least two digits', () => {
    expect(formatNumber(56.5656, 'exponential', 2, 'printf')).toBe('5.66e+01');
    expect(formatNumber(0.000045, 'exponential', 1, 'printf')).toBe('4.5e-05');
    expect(formatNumber(1.5e123, 'exponential', 1, 'printf')).toBe('1.5e+123');
    expect(formatNumber(56.5656, 'engineering', 2, 'printf')).toBe('56.57e+00');
    expect(formatNumber(12345.6, 'engineering', 2, 'printf')).toBe('12.35e+03');
    expect(formatNumber(0.0123, 'engineering', 1, 'printf')).toBe('12.3e-03');
    expect(formatNumber(0, 'engineering', 2, 'printf')).toBe('0.00e+00');
    expect(formatNumber(123456, 'compact', 2, 'printf')).toBe('1.23e+05');
    // Formats without an exponent are the same in either form.
    expect(formatNumber(12.5, 'decimal', 2, 'printf')).toBe('12.50');
  });

  it('is what exponentForm printf asks of a display and an entry', () => {
    const printf = { format: 'exponential', exponentForm: 'printf', ...own(2) };
    expect(displayText(pv({ value: 56.5656 }), printf)).toBe('5.66e+01 mrad');
    expect(entryText(pv({ value: 56.5656 }), printf)).toBe('5.66e+01');
    expect(displayText(pv({ value: 56.5656 }), { ...printf, exponentForm: 'other' })).toBe(
      '5.66E1 mrad'
    );
  });
});

describe('the format prop', () => {
  it('is applied with the PV precision when the widget states none, with units', () => {
    expect(displayText(pv({ value: 1234.5, precision: 1 }), { format: 'exponential' })).toBe(
      '1.2E3 mrad'
    );
    expect(displayText(pv({ value: 255 }), { format: 'hex', showUnits: false })).toBe('0xFF');
  });

  it('uses the widget precision when it states one', () => {
    expect(displayText(pv({ value: 1234.5 }), { format: 'decimal', ...own(3) })).toBe(
      '1234.500 mrad'
    );
    expect(entryText(pv({ value: 12345.6 }), { format: 'engineering', ...own(1) })).toBe('12.3E3');
  });

  it('no format, default and string leave the text exactly as before', () => {
    for (const props of [{}, { format: 'default' }, { format: 'string' }, { format: 'other' }]) {
      expect(displayText(pv(), props)).toBe('0 mrad');
      expect(displayText(pv(), { ...props, ...own(3) })).toBe('0.050 mrad');
      expect(entryText(pv({ precision: 2 }), props)).toBe('0.05');
    }
  });

  it('leaves an enum label and a string alone', () => {
    const on = pv({ value: 1, displayValue: 'On', enumChoices: ['Off', 'On'] });
    expect(displayText(on, { format: 'hex' })).toBe('On');
    expect(displayText(pv({ value: 'idle', displayValue: 'idle' }), { format: 'hex' })).toBe(
      'idle'
    );
  });
});
