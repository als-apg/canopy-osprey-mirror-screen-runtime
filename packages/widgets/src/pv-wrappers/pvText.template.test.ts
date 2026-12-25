import { describe, expect, it } from 'vitest';
import {
  displayText,
  entryText,
  formatNumber,
  formatTemplate,
  gaugeDisplayText,
  gaugeFormatText,
  gaugeNumberText,
  numberText,
  parseFormatTemplate,
} from './pvText.js';

/** `value` in `template`, which must parse. */
function print(template: string, value: number): string {
  const parsed = parseFormatTemplate(template);
  if (parsed === undefined) throw new Error(`does not parse: ${template}`);
  return formatTemplate(value, parsed);
}

const pv = (over: Partial<Parameters<typeof displayText>[0]> = {}) => ({
  value: 1234.56,
  displayValue: '1234.56 C',
  units: 'C',
  precision: 2,
  enumChoices: undefined,
  ...over,
});

describe('formatTemplate integer conversions (caQtDM truncated, octal, hex)', () => {
  it('truncates toward zero', () => {
    expect(print('%lld', 3.7)).toBe('3');
    expect(print('%lld', -3.7)).toBe('-3');
    expect(print('%d', -0.5)).toBe('0');
    expect(print('%i', 42.9)).toBe('42');
  });

  it("writes caQtDM's octal and lower-case hex with their text", () => {
    expect(print('O%llo', 8)).toBe('O10');
    expect(print('O%llo', 9.9)).toBe('O11');
    expect(print('0x%llx', 255)).toBe('0xff');
    expect(print('0x%llX', 255)).toBe('0xFF');
  });

  it('writes a negative value under an unsigned conversion as its two’s complement', () => {
    expect(print('%llu', -1)).toBe('18446744073709551615');
    expect(print('%llx', -1)).toBe('ffffffffffffffff');
    expect(print('%x', -1)).toBe('ffffffff');
    expect(print('%hhu', 257)).toBe('1');
  });

  it('pads to the width, with zeros, a sign or on the left as the flags ask', () => {
    expect(print('%5d', 42)).toBe('   42');
    expect(print('%-5d|', 42)).toBe('42   |');
    expect(print('%05d', -42)).toBe('-0042');
    expect(print('%+d', 42)).toBe('+42');
    expect(print('% d', 42)).toBe(' 42');
    expect(print('%.4d', 7)).toBe('0007');
    expect(print('%#x', 255)).toBe('0xff');
    expect(print('%#o', 8)).toBe('010');
  });
});

describe('formatTemplate floating conversions', () => {
  it('writes %E as C does: upper-case E, a sign and at least two digits', () => {
    expect(print('%.3E', 1234.56)).toBe('1.235E+03');
    expect(print('%.3E', -0.0000123456)).toBe('-1.235E-05');
    expect(print('%e', 1.5)).toBe('1.500000e+00');
  });

  it('prints the text around the conversion as written', () => {
    expect(print('Temp %.1f C', 21.46)).toBe('Temp 21.5 C');
    expect(print('%.0f', 2.4)).toBe('2');
    expect(print('%f', 1)).toBe('1.000000');
    expect(print('%8.2f|', -3.14159)).toBe('   -3.14|');
  });

  it('breaks an exact halfway value to the even digit, as C does', () => {
    expect(print('%.0f', 2.5)).toBe('2');
    expect(print('%.0f', 3.5)).toBe('4');
    expect(print('%.0f', -2.5)).toBe('-2');
    expect(print('%.0f', 0.5)).toBe('0');
    expect(print('%.1f', 0.25)).toBe('0.2');
    expect(print('%.1f', 0.75)).toBe('0.8');
    expect(print('%.2f', 1.125)).toBe('1.12');
    // Not an exact tie in binary: 0.15 is 0.1499…, 2.675 is 2.67499…, 2.5000001 is above.
    expect(print('%.1f', 0.15)).toBe('0.1');
    expect(print('%.2f', 2.675)).toBe('2.67');
    expect(print('%.0f', 2.5000001)).toBe('3');
    expect(print('%g', 2.5)).toBe('2.5');
    expect(print('%.1g', 2.5)).toBe('2');
  });

  it('breaks an exact halfway mantissa to the even digit under %e, as C does', () => {
    expect(print('%.0e', 2.5)).toBe('2e+00');
    expect(print('%.0e', 3.5)).toBe('4e+00');
    expect(print('%.0e', -2.5)).toBe('-2e+00');
    expect(print('%.1e', 1.25)).toBe('1.2e+00');
    expect(print('%.1e', 1.75)).toBe('1.8e+00');
    expect(print('%.0e', 250)).toBe('2e+02');
    expect(print('%.0e', 0.25)).toBe('2e-01');
    expect(print('%.2E', 0.0625)).toBe('6.25E-02');
    expect(print('%.1E', 0.0625)).toBe('6.2E-02');
    expect(print('%.0e', 9.5)).toBe('1e+01');
    expect(print('%.1g', 2.5e7)).toBe('2e+07');
    // Not an exact tie in binary: 0.15 is 0.1499…, 1.35 is 1.3500000000000000888….
    expect(print('%.0e', 0.15)).toBe('1e-01');
    expect(print('%.1e', 1.35)).toBe('1.4e+00');
    expect(print('%.0e', 2.5000001)).toBe('3e+00');
    expect(print('%e', 1234.56)).toBe('1.234560e+03');
  });

  it('writes %g as C does: decimal or exponential, trailing zeros dropped', () => {
    expect(print('%g', 1234.5)).toBe('1234.5');
    expect(print('%g', 0.0001)).toBe('0.0001');
    expect(print('%g', 1234567)).toBe('1.23457e+06');
    expect(print('%G', 0.00001)).toBe('1E-05');
    expect(print('%.3g', 100)).toBe('100');
    expect(print('%g', 0)).toBe('0');
  });

  it('writes %% as a percent around the conversion', () => {
    expect(print('%.1f %%', 42.24)).toBe('42.2 %');
    expect(print('%%%d%%', 5)).toBe('%5%');
  });

  it('writes nan and inf as C does', () => {
    expect(print('%.2f', Number.NaN)).toBe('nan');
    expect(print('%.2f', -Infinity)).toBe('-inf');
    expect(print('%E', Infinity)).toBe('INF');
  });
});

describe('a template that does not parse', () => {
  it('is undefined: none, two, or a stray conversion', () => {
    for (const bad of ['', 'Temp', '%%', '%d %d', '%s', '%.f', '%5', 'a % b', '%lld%', 42]) {
      expect(parseFormatTemplate(bad)).toBeUndefined();
    }
  });

  it('is ignored by a display, which keeps its format', () => {
    const props = { formatTemplate: '%s', format: 'decimal', precision: 1, precisionFromPV: false };
    expect(displayText(pv(), props)).toBe('1234.6 C');
  });
});

describe('displayText with a formatTemplate', () => {
  it('overrides format and precision', () => {
    const props = {
      formatTemplate: '%.3E',
      format: 'decimal',
      precision: 1,
      precisionFromPV: false,
      showUnits: false,
    };
    expect(displayText(pv(), props)).toBe('1.235E+03');
  });

  it('keeps the units rule', () => {
    expect(displayText(pv(), { formatTemplate: '%.1f' })).toBe('1234.6 C');
    expect(displayText(pv(), { formatTemplate: 'Temp %.1f C', showUnits: false })).toBe(
      'Temp 1234.6 C'
    );
  });

  it('formats an enum channel’s state index', () => {
    const state = pv({
      value: 2,
      displayValue: 'High',
      units: '',
      enumChoices: ['Off', 'Low', 'High'],
    });
    expect(displayText(state, { formatTemplate: 'state %lld' })).toBe('state 2');
  });

  it('prints a non-numeric value as its text, as calineedit does', () => {
    const text = pv({ value: 'idle' as unknown as number, displayValue: 'idle', units: '' });
    expect(displayText(text, { formatTemplate: '%.2f' })).toBe('idle');
  });
});

describe('exponentForm printf (caQtDM)', () => {
  it('writes zero as a decimal under compact', () => {
    expect(formatNumber(0, 'compact', 2, 'printf')).toBe('0.00');
    expect(formatNumber(0, 'compact', 2, 'java')).toBe('0.00E0');
    expect(formatNumber(0.00001, 'compact', 2, 'printf')).toBe('1.00e-05');
    expect(formatNumber(12.3456, 'compact', 2, 'printf')).toBe('12.35');
  });

  it('writes exponential with the printf exponent', () => {
    expect(formatNumber(-56.5656, 'exponential', 2, 'printf')).toBe('-5.66e+01');
  });
});

// The gauges' `gaugeFormat`, printed as caQtDM's Qt6 build prints `valueFormat`.
describe('gaugeFormatText (caQtDM valueFormat on pv-tank and pv-meter)', () => {
  it("prints an eng template as the Qt6 build does: %e then 'ng', a second minus on a negative", () => {
    expect(gaugeFormatText(12345.6, '%.2eng')).toBe('1.23e+04ng');
    expect(gaugeFormatText(-0.00123, '%.2eng')).toBe('--1.23e-03ng');
    expect(gaugeFormatText(0, '%.2eng')).toBe('0.00e+00ng');
    expect(gaugeFormatText(12345.6, '%6.1eng')).toBe('1.2e+04ng');
    expect(gaugeFormatText(-0.00123, '%6.1eng')).toBe('--1.2e-03ng');
    expect(gaugeFormatText(0, '%6.1eng')).toBe('0.0e+00ng');
  });

  it('pads an eng template to its width before the second minus', () => {
    expect(gaugeFormatText(5, '%10.1eng')).toBe('   5.0e+00ng');
    expect(gaugeFormatText(-5, '%10.1eng')).toBe('-  -5.0e+00ng');
  });

  it('gives a negative zero no second minus (caQtDM tests d != 0)', () => {
    expect(gaugeFormatText(-0, '%.2eng')).toBe('-0.00e+00ng');
  });

  it('prints a template with no conversion as its text, %% as %', () => {
    expect(gaugeFormatText(12345.6, 'abc')).toBe('abc');
    expect(gaugeFormatText(-3, 'abc')).toBe('abc');
    expect(gaugeFormatText(0, 'abc')).toBe('abc');
    expect(gaugeFormatText(7, '50%% open')).toBe('50% open');
  });

  it('prints every other one-conversion template exactly as formatTemplate does', () => {
    for (const template of ['%.1f', '%e', '%g', '%.3e', '%8.2f', '%+.2g', 'T=%.1f K']) {
      for (const value of [0, 1, -1, 0.5, 12345.6, -0.00123, 1e-7, 2.5e9]) {
        expect(gaugeFormatText(value, template)).toBe(print(template, value));
      }
    }
  });

  it('is undefined for no template, an empty one, two conversions or a stray %', () => {
    expect(gaugeFormatText(1, undefined)).toBeUndefined();
    expect(gaugeFormatText(1, 3)).toBeUndefined();
    expect(gaugeFormatText(1, '')).toBeUndefined();
    expect(gaugeFormatText(1, '%.1f %.2f')).toBeUndefined();
    expect(gaugeFormatText(1, '%q')).toBeUndefined();
  });

  it('gaugeNumberText takes gaugeFormat when it prints, else numberText', () => {
    const props = { formatTemplate: '%.3f', precision: 1 };
    expect(gaugeNumberText(-2, { ...props, gaugeFormat: '%.1eng' }, 0)).toBe('--2.0e+00ng');
    expect(gaugeNumberText(-2, { ...props, gaugeFormat: 'abc' }, 0)).toBe('abc');
    expect(gaugeNumberText(-2, props, 0)).toBe(numberText(-2, props, 0));
    expect(gaugeNumberText(-2, { ...props, gaugeFormat: '' }, 0)).toBe(numberText(-2, props, 0));
    expect(gaugeNumberText(-2, { ...props, gaugeFormat: '%d%d' }, 0)).toBe('-2.000');
  });

  it('gaugeDisplayText writes the gauge format with the units, else displayText', () => {
    expect(gaugeDisplayText(pv(), { gaugeFormat: '%.2eng' })).toBe('1.23e+03ng C');
    expect(gaugeDisplayText(pv({ value: -1234.56 }), { gaugeFormat: '%.2eng' })).toBe(
      '--1.23e+03ng C'
    );
    expect(gaugeDisplayText(pv(), { gaugeFormat: 'abc', showUnits: false })).toBe('abc');
    expect(gaugeDisplayText(pv(), { formatTemplate: '%.1f' })).toBe(
      displayText(pv(), { formatTemplate: '%.1f' })
    );
    expect(
      gaugeDisplayText(pv({ value: 'text', displayValue: 'text' }), { gaugeFormat: 'abc' })
    ).toBe('text');
  });
});

// The shared reader is unchanged: `formatTemplate`, and every reader of it,
// prints a no-conversion and an eng template as before gaugeFormat existed,
// and ignores a `gaugeFormat` beside it.
describe('formatTemplate readers ignore gaugeFormat and keep their reading', () => {
  it('parseFormatTemplate still rejects a template with no conversion', () => {
    expect(parseFormatTemplate('abc')).toBeUndefined();
    expect(parseFormatTemplate('50%% open')).toBeUndefined();
  });

  it('parseFormatTemplate still reads eng as %e then the text ng', () => {
    expect(parseFormatTemplate('%.2eng')).toEqual({
      before: '',
      conversion: { flags: '', width: 0, precision: 2, length: undefined, type: 'e' },
      after: 'ng',
    });
  });

  it('a display (pv-label) prints them as today, with one minus', () => {
    expect(displayText(pv(), { formatTemplate: 'abc' })).toBe('1234.56 C');
    expect(displayText(pv(), { formatTemplate: '%.2eng' })).toBe('1.23e+03ng C');
    expect(displayText(pv({ value: -1234.56 }), { formatTemplate: '%.2eng' })).toBe(
      '-1.23e+03ng C'
    );
    expect(
      displayText(pv({ value: -1234.56 }), { formatTemplate: '%.2eng', gaugeFormat: 'x' })
    ).toBe('-1.23e+03ng C');
  });

  it('a text input prints them as today', () => {
    for (const formatTemplate of ['abc', '%.2eng']) {
      expect(entryText(pv({ value: -1234.56 }), { formatTemplate })).toBe('-1234.56');
      expect(entryText(pv({ value: -1234.56 }), { formatTemplate, gaugeFormat: '%.2eng' })).toBe(
        '-1234.56'
      );
    }
  });

  it('numberText prints them as today', () => {
    expect(numberText(-2, { formatTemplate: 'abc' }, 0)).toBe('-2');
    expect(numberText(-2, { formatTemplate: '%.1eng', gaugeFormat: 'abc' }, 0)).toBe('-2.0e+00ng');
  });
});
