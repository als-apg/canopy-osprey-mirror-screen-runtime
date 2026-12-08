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

describe('displayText of a numeric array', () => {
  const array = pv({ value: [0, 0, 1], displayValue: 'waveform[3]', units: '', precision: 0 });

  it('is its elements in brackets on a converted Phoebus display', () => {
    expect(displayText(array, {}, true)).toBe('[0, 0, 1]');
  });

  it('keeps the PV displayValue on any other display', () => {
    expect(displayText(array, {})).toBe('waveform[3]');
  });

  it('formats each element in the widget precision and appends the units', () => {
    const text = displayText(
      pv({ value: [0.5, 1.25], displayValue: 'x', units: 'A', precision: 1 }),
      own(2),
      true
    );
    expect(text).toBe('[0.50, 1.25] A');
  });

  it('writes at most 256 elements, then ...', () => {
    const text = displayText(
      pv({ value: new Array(300).fill(7), displayValue: 'x', units: '' }),
      {},
      true
    );
    expect(text.endsWith('7, 7, ...]')).toBe(true);
    expect(text.split(', ')).toHaveLength(257);
  });
});

describe('displayText of the Phoebus string format', () => {
  it('writes the character of a number, none for 0, and the units after it', () => {
    const at = (value: number, units = '') =>
      displayText(pv({ value, displayValue: '0.0000', units }), { format: 'string' }, true);
    expect(at(0)).toBe('');
    expect(at(65)).toBe('A');
    expect(at(321)).toBe('A');
    expect(at(0, 'mA')).toBe(' mA');
  });

  it('writes an array of numbers as the text of its bytes up to the first 0', () => {
    const text = displayText(
      pv({ value: [79, 75, 0, 88], displayValue: 'x', units: 'u' }),
      { format: 'string' },
      true
    );
    expect(text).toBe('OK');
  });

  it('leaves a string, and any other display, to the PV displayValue', () => {
    expect(
      displayText(pv({ value: 'ready', displayValue: 'ready' }), { format: 'string' }, true)
    ).toBe('ready');
    expect(displayText(pv({ value: 0, displayValue: '0.0000' }), { format: 'string' })).toBe(
      '0.0000'
    );
  });
});
