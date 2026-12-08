// How a text-showing widget formats a numeric PV value. Pure, so the rule is
// tested without rendering.
//
// PyDM semantics: the PV's precision applies unless the widget sets
// `precisionFromPV: false` and authors a `precision`. A converter that read
// an authored precision from the source display writes that flag. Phoebus
// spells "use the PV" as precision -1, which is no authored precision here
// either.

import type { PVData } from '@slaclab/canopy-client';

type PVText = Pick<PVData, 'value' | 'displayValue' | 'units' | 'precision' | 'enumChoices'>;

/** The largest digit count `Number.prototype.toFixed` accepts. */
const MAX_DECIMALS = 100;

/**
 * The decimals the widget's props ask for, or `undefined` when the PV's own
 * precision applies: `precisionFromPV` is not `false`, or the `precision` is
 * missing or not a whole number from 0 to 100.
 */
export function widgetPrecision(props: Record<string, unknown>): number | undefined {
  if (props.precisionFromPV !== false) return undefined;
  const precision = props.precision;
  return typeof precision === 'number' &&
    Number.isInteger(precision) &&
    precision >= 0 &&
    precision <= MAX_DECIMALS
    ? precision
    : undefined;
}

function enumLabel(pv: PVText): string | undefined {
  return typeof pv.value === 'number' ? pv.enumChoices?.[pv.value] : undefined;
}

/**
 * The number formats a text widget applies itself, as Phoebus's
 * FormatOptionHandler writes them (`precision` = decimals, or hex/binary
 * digits, or significant digits):
 *
 * - `decimal`: fixed decimals;
 * - `exponential`: one integer digit, `precision` decimals, `E` and the
 *   exponent (`1.23E3`, `4.5E-7`);
 * - `engineering`: the same with an exponent that is a multiple of 3
 *   (`12.3E3`); zero is written as exponential;
 * - `compact`: decimal when 0.0001 < |value| < 10000, else exponential;
 * - `significant`: `precision` significant digits;
 * - `hex` / `binary`: `0x` / `0b` and the integer part, zero-padded to
 *   `precision` digits (a negative value as its 64-bit two's complement).
 *
 * `default` (or none) and `string` leave the text to the PV, as before.
 */
const FORMATS = new Set([
  'decimal',
  'exponential',
  'engineering',
  'compact',
  'significant',
  'hex',
  'binary',
]);

/** The number format `props` ask the widget to apply, or undefined to leave it to the PV. */
export function numberFormat(props: Record<string, unknown>): string | undefined {
  const format = props.format;
  return typeof format === 'string' && FORMATS.has(format) ? format : undefined;
}

function exponential(value: number, decimals: number): string {
  return value.toExponential(decimals).replace('e+', 'E').replace('e', 'E');
}

function integerDigits(value: number, radix: 2 | 16, digits: number): string {
  const whole = BigInt.asUintN(64, BigInt(Math.trunc(value)));
  return whole.toString(radix).toUpperCase().padStart(digits, '0');
}

/** Java's `%.{digits}g`: decimal for exponents from -4 below `digits`, else `1.23e+03`. */
function significant(value: number, digits: number): string {
  if (value === 0) return value.toFixed(digits - 1);
  const [mantissa, exponent] = value.toExponential(digits - 1).split('e') as [string, string];
  const power = Number(exponent);
  if (power >= -4 && power < digits) return value.toFixed(Math.max(0, digits - 1 - power));
  const sign = power < 0 ? '-' : '+';
  return `${mantissa}e${sign}${String(Math.abs(power)).padStart(2, '0')}`;
}

/** `value` in `format` with `precision` (see {@link numberFormat}). */
export function formatNumber(value: number, format: string, precision: number): string {
  if (!Number.isFinite(value)) return String(value);
  const decimals = Math.max(0, Math.min(MAX_DECIMALS, Math.trunc(precision)));
  switch (format) {
    case 'exponential':
      return exponential(value, decimals);
    case 'engineering': {
      if (value === 0) return exponential(value, decimals);
      const power = 3 * Math.floor(Math.log10(Math.abs(value)) / 3);
      return `${(value / 10 ** power).toFixed(decimals)}E${power}`;
    }
    case 'compact': {
      const size = Math.abs(value);
      return size > 0.0001 && size < 10000 ? value.toFixed(decimals) : exponential(value, decimals);
    }
    case 'significant':
      return significant(value, Math.max(1, decimals));
    case 'hex':
      return `0x${integerDigits(value, 16, decimals)}`;
    case 'binary':
      return `0b${integerDigits(value, 2, decimals)}`;
    default:
      return value.toFixed(decimals);
  }
}

/** The precision a format uses: the widget's, else the PV's. */
function formatPrecision(pv: PVText, props: Record<string, unknown>): number {
  return widgetPrecision(props) ?? (pv.precision > 0 ? pv.precision : 0);
}

/** The most elements of an array Phoebus writes before `...` (`max_array_formatting`). */
const PHOEBUS_ARRAY_LIMIT = 256;

/**
 * A number of an array as a Phoebus display writes it: in the widget's format
 * or precision, else the PV's precision when it states one, else as it is.
 */
function arrayElementText(value: number, pv: PVText, props: Record<string, unknown>): string {
  const format = numberFormat(props);
  if (format !== undefined) return formatNumber(value, format, formatPrecision(pv, props));
  const decimals = widgetPrecision(props) ?? (pv.precision > 0 ? pv.precision : undefined);
  return decimals === undefined ? String(value) : value.toFixed(decimals);
}

/** The low byte of a number, as Java's `Number.byteValue` keeps it (0 to 255). */
function lowByte(value: number): number {
  const whole = Number.isFinite(value) ? Math.trunc(value) : 0;
  return ((whole % 256) + 256) % 256;
}

/**
 * Phoebus's STRING format (FormatOptionHandler): a number is the character of
 * its low byte (none for 0, the replacement character for a byte that is no
 * character alone); an array of numbers is the UTF-8 text of its bytes up to
 * the first 0.
 */
function phoebusStringText(value: number | number[]): string {
  if (typeof value === 'number') {
    const byte = lowByte(value);
    return byte === 0 ? '' : byte < 128 ? String.fromCharCode(byte) : '\uFFFD';
  }
  const bytes: number[] = [];
  for (const v of value) {
    const byte = lowByte(v);
    if (byte === 0) break;
    bytes.push(byte);
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/**
 * The text of a number or number array as a Phoebus display writes it, or
 * undefined to leave the value to {@link displayText}'s own rules: the STRING
 * format's characters (with the units after a number), and an array's
 * elements in brackets (at most 256, then `...`) with the units after them.
 */
function phoebusText(pv: PVText, props: Record<string, unknown>): string | undefined {
  const units = pv.units && props.showUnits !== false ? ` ${pv.units}` : '';
  const value = pv.value;
  const numbers = Array.isArray(value) && value.every((v) => typeof v === 'number');
  if (props.format === 'string') {
    if (typeof value === 'number' && enumLabel(pv) === undefined) {
      return `${phoebusStringText(value)}${units}`;
    }
    return numbers ? phoebusStringText(value as number[]) : undefined;
  }
  if (!numbers) return undefined;
  const all = value as number[];
  const shown = all.slice(0, PHOEBUS_ARRAY_LIMIT).map((v) => arrayElementText(v, pv, props));
  if (all.length > PHOEBUS_ARRAY_LIMIT) shown.push('...');
  return `[${shown.join(', ')}]${units}`;
}

/**
 * A connected PV's text as a display shows it: a number in the widget's
 * format (see {@link numberFormat}) or with the widget's precision, and the
 * PV's units (left out when `showUnits` is false), else the PV's own
 * `displayValue` (enum labels, strings, and every number the widget leaves
 * to the PV). With `phoebus` (a converted Phoebus display) an array of
 * numbers and the STRING format are written as Phoebus writes them.
 */
export function displayText(pv: PVText, props: Record<string, unknown>, phoebus = false): string {
  if (phoebus) {
    const text = phoebusText(pv, props);
    if (text !== undefined) return text;
  }
  const format = numberFormat(props);
  const decimals = widgetPrecision(props);
  if (
    (format === undefined && decimals === undefined) ||
    typeof pv.value !== 'number' ||
    enumLabel(pv) !== undefined
  ) {
    return pv.displayValue;
  }
  const text =
    format === undefined
      ? pv.value.toFixed(decimals)
      : formatNumber(pv.value, format, formatPrecision(pv, props));
  return pv.units && props.showUnits !== false ? `${text} ${pv.units}` : text;
}

/**
 * A connected PV's text as an entry field shows it, without units: an enum's
 * label, a number in the widget's format, or with the widget's precision,
 * else with the PV's precision when it states one, else the raw value.
 */
export function entryText(pv: PVText, props: Record<string, unknown>): string {
  const label = enumLabel(pv);
  if (label !== undefined) return label;
  if (typeof pv.value !== 'number') return String(pv.value);
  const format = numberFormat(props);
  if (format !== undefined) return formatNumber(pv.value, format, formatPrecision(pv, props));
  const decimals = widgetPrecision(props) ?? (pv.precision > 0 ? pv.precision : undefined);
  return decimals === undefined ? String(pv.value) : pv.value.toFixed(decimals);
}
