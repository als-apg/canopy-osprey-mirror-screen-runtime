import { createElement } from 'react';
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { displayText, entryText, formatNumber, widgetPrecision, wordText } from './pvText.js';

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
    expect(formatNumber(123456, 'compact', 2, 'printf')).toBe('1.23e+05');
    // Formats without an exponent are the same in either form.
    expect(formatNumber(12.5, 'decimal', 2, 'printf')).toBe('12.50');
  });

  it("writes engineering as caLineEdit's toEngineeringNotation does (calineedit.cpp:447-528)", () => {
    // `precision` counts digits after the first significant one: the mantissa keeps
    // precision - (exponent - engineering exponent) decimals, at least 3 wide, after a
    // space or a minus.
    expect(formatNumber(56.5656, 'engineering', 2, 'printf')).toBe(' 56.6e+00');
    expect(formatNumber(12345.6, 'engineering', 2, 'printf')).toBe(' 12.3e+03');
    expect(formatNumber(-12345.6, 'engineering', 2, 'printf')).toBe('-12.3e+03');
    expect(formatNumber(1.5, 'engineering', 2, 'printf')).toBe(' 1.50e+00');
    expect(formatNumber(0.0123, 'engineering', 1, 'printf')).toBe('  12e-03');
    expect(formatNumber(0.5, 'engineering', 3, 'printf')).toBe(' 500.0e-03');
    expect(formatNumber(0, 'engineering', 2, 'printf')).toBe(' 0.00e+00');
    // Fewer decimals than the exponent shift leaves C's %f default of six.
    expect(formatNumber(123456, 'engineering', 1, 'printf')).toBe(' 123.456000e+03');
  });

  it('breaks an exact halfway value to the even digit in the printf form, up in the java form', () => {
    expect(formatNumber(2.5, 'decimal', 0, 'printf')).toBe('2');
    expect(formatNumber(-2.5, 'decimal', 0, 'printf')).toBe('-2');
    expect(formatNumber(0.125, 'decimal', 2, 'printf')).toBe('0.12');
    expect(formatNumber(1.25, 'exponential', 1, 'printf')).toBe('1.2e+00');
    expect(formatNumber(-1.25, 'exponential', 1, 'printf')).toBe('-1.2e+00');
    expect(formatNumber(1250, 'engineering', 1, 'printf')).toBe(' 1.2e+03');
    expect(formatNumber(2.5, 'compact', 0, 'printf')).toBe('2');
    expect(formatNumber(125000, 'compact', 1, 'printf')).toBe('1.2e+05');
    expect(formatNumber(-0.001, 'decimal', 1, 'printf')).toBe('-0.0');
    // Phoebus (java) keeps Java's half-up.
    expect(formatNumber(2.5, 'decimal', 0)).toBe('3');
    expect(formatNumber(1.25, 'exponential', 1)).toBe('1.3E0');
    expect(formatNumber(2.5, 'compact', 0)).toBe('3');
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

  it('no format, default, string and an unknown one show the value in its precision', () => {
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

// The text an entry with `entryBase` shows, caQtDM's caLineEdit
// integer form (calineedit.cpp:420-426, 559-561), and `format: octal`.
describe('entryBase display', () => {
  const octal = { entryBase: 'octal', format: 'octal' };
  const hex = { entryBase: 'hex', format: 'hex' };

  it.each([
    [15, 'O17', '0xf'],
    [0, 'O0', '0x0'],
    [255.9, 'O377', '0xff'],
    [-7, 'O37777777771', '0xfffffff9'],
    [-7.9, 'O37777777771', '0xfffffff9'],
    [-(2 ** 31), 'O20000000000', '0x80000000'],
    [2 ** 31 - 1, 'O17777777777', '0x7fffffff'],
  ])('a scalar readback %d shows %s and %s, unpadded and truncated toward zero', (value, o, h) => {
    expect(entryText(pv({ value, units: '' }), octal)).toBe(o);
    expect(entryText(pv({ value, units: '' }), hex)).toBe(h);
    expect(wordText(value, 'octal')).toBe(o);
    expect(wordText(value, 'hex')).toBe(h);
  });

  it('the base display ignores the precision', () => {
    expect(entryText(pv({ value: 255, precision: 3 }), { ...hex, precision: 8 })).toBe('0xff');
  });

  it('an enum channel shows its state label, a string channel its text', () => {
    const on = pv({ value: 1, displayValue: 'On', enumChoices: ['Off', 'On'] });
    expect(entryText(on, octal)).toBe('On');
    expect(entryText(on, hex)).toBe('On');
    const text = pv({ value: 'ADD', displayValue: 'ADD' });
    expect(entryText(text, hex)).toBe('ADD');
    expect(entryText(text, octal)).toBe('ADD');
  });

  it('format octal alone is the octal display, on entries and displays', () => {
    expect(formatNumber(-7, 'octal', 4)).toBe('O37777777771');
    expect(entryText(pv({ value: 8 }), { format: 'octal' })).toBe('O10');
    expect(displayText(pv({ value: 8, units: '' }), { format: 'octal' })).toBe('O10');
  });

  it('the shared hex format keeps its look without entryBase (other sources)', () => {
    expect(entryText(pv({ value: 255 }), { format: 'hex' })).toBe('0xFF');
    expect(entryText(pv({ value: -7 }), { format: 'hex' })).toBe('0xFFFFFFFFFFFFFFF9');
    expect(entryText(pv({ value: 255 }), { format: 'hex', entryBase: 'decimal' })).toBe('0xFF');
    expect(displayText(pv({ value: 255, units: '' }), { format: 'hex', entryBase: 'hex' })).toBe(
      '0xFF'
    );
  });
});

// `gaugeFormat` on the drawn gauges, and the other readers of a format template,
// which it does not touch. One mocked channel serves every widget.
const channel = vi.hoisted(() => ({
  current: {
    connected: true,
    value: -1234.56 as unknown,
    displayValue: '-1234.56 C',
    units: 'C',
    severity: 0,
    precision: 2,
  },
}));

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({ address: address ?? '', put: () => {}, ...channel.current }),
}));

const { CarbonPVMeter, CarbonPVTank, CarbonPVTextDisplay, CarbonPVTextInput } =
  await import('./CarbonWidgets.js');
const { WaveformTable } = await import('../tables/WaveformTable.js');

function drawn(
  C: unknown,
  type: string,
  props: Record<string, unknown>,
  size = { width: 300, height: 200 }
): HTMLElement {
  const { container } = render(
    createElement(C as React.FC<WidgetRendererProps>, {
      id: 'w',
      type: type as WidgetRendererProps['type'],
      layout: { x: 0, y: 0, ...size } as WidgetRendererProps['layout'],
      isSelected: false,
      isEditing: false,
      props: { pvName: 'DEV:X', ...props } as WidgetRendererProps['props'],
    })
  );
  return container;
}

// A tank with scaleDivisions is caLinearGauge's (LinearGauge): its labels are SVG text.
const tankLabels = (props: Record<string, unknown>) =>
  [
    ...drawn(CarbonPVTank, 'PVTank', props, { width: 80, height: 300 }).querySelectorAll(
      '.carbon-pv-tank__scale span, .carbon-pv-tank__label'
    ),
  ].map((s) => s.textContent);
const meter = (props: Record<string, unknown>) =>
  drawn(CarbonPVMeter, 'PVMeter', { scaleVisible: true, ...props }, { width: 300, height: 220 });
const meterLabels = (props: Record<string, unknown>) =>
  [...meter(props).querySelectorAll('.carbon-pv-meter__label')].map((t) => t.textContent);
const meterValue = (props: Record<string, unknown>) =>
  meter(props).querySelector('.carbon-pv-meter__value')?.textContent;

describe('gaugeFormat on pv-tank and pv-meter', () => {
  afterEach(() => {
    cleanup();
    channel.current = { ...channel.current, value: -1234.56, displayValue: '-1234.56 C' };
  });
  const range = { min: -4, max: 4, minValue: -4, maxValue: 4, scaleDivisions: 4 };

  it('prints %.1f, %e and %g as formatTemplate prints them', () => {
    for (const template of ['%.1f', '%e', '%g']) {
      const today = { ...range, formatTemplate: template };
      const gauge = { ...range, gaugeFormat: template };
      expect(tankLabels(gauge)).toEqual(tankLabels(today));
      expect(meterLabels(gauge)).toEqual(meterLabels(today));
      expect(meterValue(gauge)).toBe(meterValue(today));
    }
    expect(tankLabels({ ...range, gaugeFormat: '%.1f' })).toEqual(
      expect.arrayContaining(['-4.0', '-2.0', '0.0', '2.0', '4.0'])
    );
    expect(meterValue({ ...range, gaugeFormat: '%e' })).toBe('-1.234560e+03 C');
  });

  it("prints an eng template with the reference build's second minus on a negative", () => {
    const eng = { ...range, gaugeFormat: '%.1eng' };
    expect(tankLabels(eng)).toEqual(
      expect.arrayContaining(['--4.0e+00ng', '--2.0e+00ng', '0.0e+00ng', '2.0e+00ng', '4.0e+00ng'])
    );
    expect(meterLabels(eng)).toEqual(
      expect.arrayContaining(['--4.0e+00ng', '0.0e+00ng', '4.0e+00ng'])
    );
    expect(meterValue(eng)).toBe('--1.2e+03ng C');
  });

  it('prints a template with no conversion as its text on every label and the value', () => {
    const literal = { ...range, gaugeFormat: 'abc' };
    const tank = tankLabels(literal);
    expect(tank.length).toBeGreaterThan(0);
    expect(tank.every((t) => t === 'abc')).toBe(true);
    const labels = meterLabels(literal);
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.every((t) => t === 'abc')).toBe(true);
    expect(meterValue(literal)).toBe('abc C');
  });

  it('wins over formatTemplate when both are stated', () => {
    const both = { ...range, gaugeFormat: '%.1eng', formatTemplate: '%.3f' };
    expect(tankLabels(both)).toContain('--4.0e+00ng');
    expect(meterValue(both)).toBe('--1.2e+03ng C');
  });

  it('absent or empty, the gauges print as today', () => {
    const today = { ...range, formatTemplate: '%.3f' };
    expect(tankLabels({ ...today, gaugeFormat: '' })).toEqual(tankLabels(today));
    expect(tankLabels(today)).toContain('-4.000');
    expect(meterLabels({ ...today, gaugeFormat: '' })).toEqual(meterLabels(today));
    expect(meterValue(today)).toBe('-1234.560 C');
    expect(meterValue({ ...today, gaugeFormat: '' })).toBe('-1234.560 C');
  });
});

describe('a no-conversion and an eng formatTemplate on pv-label, a text input and a table', () => {
  afterEach(() => {
    cleanup();
    channel.current = { ...channel.current, value: -1234.56, displayValue: '-1234.56 C' };
  });

  it('pv-label prints them as today, gaugeFormat beside them or not', () => {
    const label = (props: Record<string, unknown>) =>
      drawn(CarbonPVTextDisplay, 'PVTextDisplay', props).textContent;
    expect(label({ formatTemplate: 'abc' })).toContain('-1234.56 C');
    expect(label({ formatTemplate: 'abc' })).not.toContain('abc');
    expect(label({ formatTemplate: '%.2eng' })).toContain('-1.23e+03ng C');
    expect(label({ formatTemplate: '%.2eng' })).not.toContain('--');
    expect(label({ formatTemplate: '%.2eng', gaugeFormat: 'abc' })).toBe(
      label({ formatTemplate: '%.2eng' })
    );
  });

  it('a text input prints them as today', () => {
    const field = (props: Record<string, unknown>) =>
      drawn(CarbonPVTextInput, 'PVTextInput', props).querySelector('input')!.value;
    expect(field({ formatTemplate: 'abc' })).toBe('-1234.56');
    expect(field({ formatTemplate: '%.2eng' })).toBe('-1234.56');
    expect(field({ formatTemplate: '%.2eng', gaugeFormat: '%.2eng' })).toBe('-1234.56');
  });

  it('a table prints them as today', () => {
    channel.current = { ...channel.current, value: [-1234.56, 0.5], displayValue: '' };
    const cells = (props: Record<string, unknown>) =>
      [...drawn(WaveformTable, 'waveform-table', props).querySelectorAll('td[data-cell]')].map(
        (c) => c.textContent
      );
    const today = cells({});
    expect(today.length).toBeGreaterThan(0);
    expect(cells({ formatTemplate: 'abc' })).toEqual(today);
    expect(cells({ formatTemplate: '%.2eng' })).toEqual(today);
    expect(cells({ formatTemplate: '%.2eng', gaugeFormat: 'abc' })).toEqual(today);
  });
});
