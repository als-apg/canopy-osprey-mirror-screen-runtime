// How a text-showing widget formats a numeric PV value. Pure, so the rule is
// tested without rendering.
//
// PyDM semantics: the PV's precision applies unless the widget sets
// `precisionFromPV: false` and authors a `precision`. A converter that read
// an authored precision from the source display writes that flag. Phoebus
// spells "use the PV" as precision -1, which is no authored precision here
// either.

import type { PVData } from '@slaclab/canopy-client';
import { entryBaseOf } from './numericEntry.js';
import type { EntryBase } from './numericEntry.js';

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
 *   `precision` digits (a negative value as its 64-bit two's complement);
 * - `octal`: caQtDM's caLineEdit form, `O` and the octal digits of the
 *   32-bit word, unpadded (see {@link wordText}).
 *
 * `default` (or none) and `string` leave the text to the PV.
 */
const FORMATS = new Set([
  'decimal',
  'exponential',
  'engineering',
  'compact',
  'significant',
  'hex',
  'binary',
  'octal',
]);

/** The number format `props` ask the widget to apply, or undefined to leave it to the PV. */
export function numberFormat(props: Record<string, unknown>): string | undefined {
  const format = props.format;
  return typeof format === 'string' && FORMATS.has(format) ? format : undefined;
}

/**
 * How an exponent is written: `java` as Phoebus's FormatOptionHandler writes
 * it (`E3`, `E-5`), `printf` as caQtDM's `%e` does (`e+03`, `e-05`).
 */
export type ExponentForm = 'java' | 'printf';

/** The exponent form `props` ask for (`exponentForm: 'printf'`), else Phoebus's. */
export function exponentForm(props: Record<string, unknown>): ExponentForm {
  return props.exponentForm === 'printf' ? 'printf' : 'java';
}

function exponentText(power: number, form: ExponentForm): string {
  if (form === 'java') return `E${power}`;
  return `e${power < 0 ? '-' : '+'}${String(Math.abs(power)).padStart(2, '0')}`;
}

function exponential(value: number, decimals: number, form: ExponentForm): string {
  const [mantissa, power] = value.toExponential(decimals).split('e') as [string, string];
  return `${mantissa}${exponentText(Number(power), form)}`;
}

/**
 * `value` as caQtDM's caLineEdit shows it on an integer channel in `base`
 * (calineedit.cpp:420-426, 559-561): the value truncated toward zero
 * as its 32-bit word (a negative one as its two's complement), unpadded —
 * `O` and octal digits, or `0x` and lower-case hex digits. -7 is
 * `O37777777771` and `0xfffffff9`.
 */
export function wordText(value: number, base: EntryBase): string {
  const word = BigInt.asUintN(32, BigInt(Math.trunc(value)));
  return base === 'octal' ? `O${word.toString(8)}` : `0x${word.toString(16)}`;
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

/**
 * `value` in `format` with `precision` (see {@link numberFormat}). In the
 * `java` form an exact halfway value rounds up, as Phoebus's Java formatter
 * does (2.5 -> "3"); in the `printf` form it rounds to the even digit, as
 * caQtDM's printf does (2.5 -> "2").
 */
export function formatNumber(
  value: number,
  format: string,
  precision: number,
  form: ExponentForm = 'java'
): string {
  if (!Number.isFinite(value)) return String(value);
  const decimals = Math.max(0, Math.min(MAX_DECIMALS, Math.trunc(precision)));
  const printf = form === 'printf';
  const decimal = (v: number): string =>
    printf ? withSign(v, fixed(Math.abs(v), decimals)) : v.toFixed(decimals);
  const exp = (v: number): string =>
    printf ? withSign(v, cExponential(Math.abs(v), decimals)) : exponential(v, decimals, form);
  switch (format) {
    case 'exponential':
      return exp(value);
    case 'engineering': {
      if (printf) return caEngineering(value, precision);
      if (value === 0) return exp(value);
      const power = 3 * Math.floor(Math.log10(Math.abs(value)) / 3);
      return `${decimal(value / 10 ** power)}${exponentText(power, form)}`;
    }
    case 'compact': {
      // caQtDM (printf) writes zero as a decimal; Phoebus as exponential.
      const size = Math.abs(value);
      return (size > 0.0001 && size < 10000) || (printf && value === 0)
        ? decimal(value)
        : exp(value);
    }
    case 'significant':
      return significant(value, Math.max(1, decimals));
    case 'hex':
      return `0x${integerDigits(value, 16, decimals)}`;
    case 'binary':
      return `0b${integerDigits(value, 2, decimals)}`;
    case 'octal':
      return wordText(value, 'octal');
    default:
      return decimal(value);
  }
}

/**
 * `value` in engineering notation as caQtDM's caLineEdit writes it
 * (`toEngineeringNotation`, calineedit.cpp:447-528): a space or a minus, the
 * mantissa at least 3 wide with `precision` (0 to 15) less the exponent's
 * shift as decimals, then printf's exponent. 56.5656 at 2 is " 56.6e+00".
 * Fewer decimals than none leaves `%f`'s default of six, as C does with a
 * negative `*` precision.
 */
function caEngineering(value: number, precision: number): string {
  const digits = Math.max(0, Math.min(15, Math.trunc(precision)));
  if (value === 0) return ` ${fixed(0, digits)}e+00`;
  const size = Math.abs(value);
  const exponent = Math.floor(Math.log10(size));
  const mod = exponent % 3;
  let power = exponent >= 0 ? exponent - mod : mod === 0 ? exponent : exponent - (3 + mod);
  let mantissa = size / 10 ** power;
  if (mantissa >= 999.9999999999) {
    mantissa /= 1000;
    power += 3;
  } else if (mantissa < 1) {
    mantissa *= 1000;
    power -= 3;
  }
  const decimals = digits - (exponent - power);
  const text = fixed(mantissa, decimals < 0 ? 6 : decimals).padStart(3, ' ');
  return `${value < 0 ? '-' : ' '}${text}${exponentText(power, 'printf')}`;
}

/** `text`, the digits of |`value`|, with a minus when `value` is negative. */
function withSign(value: number, text: string): string {
  return value < 0 ? `-${text}` : text;
}

/**
 * A C printf conversion, as `formatTemplate` states it:
 * `%[-+ 0#]*[0-9]*(\.[0-9]+)?(hh|h|l|ll)?[diuoxXeEfgG]`.
 */
const CONVERSION = /%([-+ 0#]*)([0-9]*)(?:\.([0-9]+))?(hh|h|ll|l)?([diuoxXeEfgG])/y;

/** One parsed conversion of a {@link FormatTemplate}. */
interface Conversion {
  readonly flags: string;
  readonly width: number;
  readonly precision: number | undefined;
  readonly length: string | undefined;
  readonly type: string;
}

/** A parsed `formatTemplate`: the text before and after its one conversion. */
export interface FormatTemplate {
  readonly before: string;
  readonly conversion: Conversion;
  readonly after: string;
}

/**
 * `template` parsed: exactly one conversion (see {@link CONVERSION}), with
 * `%%` for a literal percent around it. Anything else — no conversion, two,
 * or a `%` that starts neither — does not parse and is `undefined`.
 */
export function parseFormatTemplate(template: unknown): FormatTemplate | undefined {
  if (typeof template !== 'string') return undefined;
  const text = ['', ''];
  let conversion: Conversion | undefined;
  let i = 0;
  while (i < template.length) {
    const char = template[i]!;
    if (char !== '%') {
      text[conversion === undefined ? 0 : 1] += char;
      i += 1;
    } else if (template[i + 1] === '%') {
      text[conversion === undefined ? 0 : 1] += '%';
      i += 2;
    } else {
      CONVERSION.lastIndex = i;
      const match = CONVERSION.exec(template);
      if (match === null || conversion !== undefined) return undefined;
      const [, flags, width, precision, length, type] = match;
      conversion = {
        flags: flags!,
        width: width ? Number(width) : 0,
        precision: precision === undefined ? undefined : Number(precision),
        length,
        type: type!,
      };
      i = CONVERSION.lastIndex;
    }
  }
  return conversion === undefined ? undefined : { before: text[0]!, conversion, after: text[1]! };
}

/** The bits of each integer length on a 64-bit Linux host (C's `int` without one). */
const LENGTH_BITS: Readonly<Record<string, number>> = { hh: 8, h: 16, l: 64, ll: 64 };

/** An integer conversion's sign (`true` when negative) and digits, without padding. */
function integerText(
  value: number,
  { flags, precision, length, type }: Conversion
): [boolean, string] {
  const bits = LENGTH_BITS[length ?? ''] ?? 32;
  const whole = BigInt(Math.trunc(value));
  const signed = type === 'd' || type === 'i';
  const n = signed ? BigInt.asIntN(bits, whole) : BigInt.asUintN(bits, whole);
  const magnitude = n < 0n ? -n : n;
  const radix = type === 'o' ? 8 : type === 'x' || type === 'X' ? 16 : 10;
  let digits = precision === 0 && magnitude === 0n ? '' : magnitude.toString(radix);
  if (precision !== undefined) digits = digits.padStart(precision, '0');
  if (flags.includes('#') && type === 'o' && !digits.startsWith('0')) digits = `0${digits}`;
  return [n < 0n, type === 'X' ? digits.toUpperCase() : digits];
}

/**
 * A non-negative `value` as C's `%f`, any size (`toFixed` turns exponential
 * from 1e21). `toFixed` breaks an exact halfway value upwards (2.5 -> "3");
 * C's printf breaks it to the even digit (2.5 -> "2"), so an exact tie is
 * resolved here. A value that only looks halfway in decimal (0.15 is
 * 0.1499... in binary) is not a tie and rounds as `toFixed` does.
 */
function fixed(value: number, decimals: number): string {
  if (value >= 1e21) {
    const whole = BigInt(value).toString();
    return decimals > 0 ? `${whole}.${'0'.repeat(decimals)}` : whole;
  }
  const text = value.toFixed(decimals);
  if (decimals >= MAX_DECIMALS) return text;
  const exact = value.toFixed(MAX_DECIMALS);
  const point = exact.indexOf('.');
  if (!/^50*$/.test(exact.slice(point + 1 + decimals))) return text;
  const down = decimals > 0 ? exact.slice(0, point + 1 + decimals) : exact.slice(0, point);
  return Number(down.at(-1)) % 2 === 0 ? down : text;
}

/**
 * The exact decimal digits of a finite, non-zero |`value`|, without trailing
 * zeros, and the power of ten of the first one: 2.5 is ["25", 0], 0.0625 is
 * ["625", -2]. A double is m * 2^e, and for e < 0 that is m * 5^-e / 10^-e,
 * so its decimal expansion is finite and this is it, digit for digit.
 */
function exactDigits(value: number): [string, number] {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, Math.abs(value));
  const bits = view.getBigUint64(0);
  const biased = Number(bits >> 52n);
  const fraction = bits & ((1n << 52n) - 1n);
  const mantissa = biased === 0 ? fraction : fraction | (1n << 52n);
  const power2 = (biased === 0 ? 1 : biased) - 1075;
  const digits =
    power2 >= 0
      ? (mantissa << BigInt(power2)).toString()
      : (mantissa * 5n ** BigInt(-power2)).toString();
  const scale = power2 >= 0 ? 0 : -power2;
  return [digits.replace(/0+$/, ''), digits.length - 1 - scale];
}

/**
 * A non-negative `value` as C's `%e`: `1.234560e+03`. `toExponential` breaks
 * an exact halfway mantissa upwards (`%.0e` of 2.5 -> "3e+00"); C's printf
 * breaks it to the even digit ("2e+00"), so an exact tie is resolved here, as
 * {@link fixed} does for `%f`.
 */
function cExponential(value: number, decimals: number): string {
  const text = exponential(value, decimals, 'printf');
  if (value === 0) return text;
  const [digits, power] = exactDigits(value);
  if (!/^50*$/.test(digits.slice(decimals + 1))) return text;
  const kept = digits.slice(0, decimals + 1);
  if (Number(kept.at(-1)) % 2 !== 0) return text;
  const mantissa = decimals > 0 ? `${kept[0]}.${kept.slice(1)}` : kept;
  return `${mantissa}${exponentText(power, 'printf')}`;
}

/** A non-negative finite `value` in a floating conversion, without sign or padding. */
function floatText(value: number, { flags, precision, type }: Conversion): string {
  const alternate = flags.includes('#');
  const decimals = Math.min(MAX_DECIMALS, precision ?? 6);
  let text: string;
  switch (type.toLowerCase()) {
    case 'e':
      text = cExponential(value, decimals);
      if (alternate && decimals === 0) text = text.replace('e', '.e');
      break;
    case 'g': {
      const digits = Math.max(1, decimals);
      const power = value === 0 ? 0 : Number(value.toExponential(digits - 1).split('e')[1]);
      text =
        power >= -4 && power < digits
          ? fixed(value, digits - 1 - power)
          : cExponential(value, digits - 1);
      const [mantissa, exponent] = text.split('e') as [string, string | undefined];
      const kept = alternate
        ? mantissa.includes('.')
          ? mantissa
          : `${mantissa}.`
        : mantissa.includes('.')
          ? mantissa.replace(/\.?0+$/, '')
          : mantissa;
      text = exponent === undefined ? kept : `${kept}e${exponent}`;
      break;
    }
    default:
      text = fixed(value, decimals);
      if (alternate && decimals === 0) text += '.';
  }
  return type === type.toUpperCase() ? text.toUpperCase() : text;
}

/**
 * `value` in a parsed `formatTemplate`, as C's printf writes it: the text
 * around the conversion as written, an integer conversion of the value
 * truncated toward zero (`%lld` of -3.7 is `-3`; `%llx`, `%llo`, `%llu` of a
 * negative one its two's complement), and a floating one as `%e`/`%f`/`%g`
 * do. NaN and infinities are `nan`, `inf`, `-inf` (upper case under E, F, G,
 * X).
 */
export function formatTemplate(value: number, template: FormatTemplate): string {
  const { conversion } = template;
  const { flags, width, precision, type } = conversion;
  const integer = 'diuoxX'.includes(type);
  const numeric = Number.isFinite(value);
  let negative = value < 0 || Object.is(value, -0);
  let body: string;
  if (!numeric) {
    body = Number.isNaN(value) ? 'nan' : 'inf';
    if ('EFGX'.includes(type)) body = body.toUpperCase();
  } else if (integer) {
    [negative, body] = integerText(value, conversion);
  } else {
    body = floatText(Math.abs(value), conversion);
  }
  const signed = !integer || type === 'd' || type === 'i' || !numeric;
  const sign = !signed
    ? ''
    : negative
      ? '-'
      : flags.includes('+')
        ? '+'
        : flags.includes(' ')
          ? ' '
          : '';
  const prefix =
    integer && flags.includes('#') && (type === 'x' || type === 'X') && /[^0]/.test(body)
      ? type === 'x'
        ? '0x'
        : '0X'
      : '';
  const pad = Math.max(0, width - sign.length - prefix.length - body.length);
  let text: string;
  if (flags.includes('-')) text = `${sign}${prefix}${body}${' '.repeat(pad)}`;
  else if (flags.includes('0') && numeric && !(integer && precision !== undefined))
    text = `${sign}${prefix}${'0'.repeat(pad)}${body}`;
  else text = `${' '.repeat(pad)}${sign}${prefix}${body}`;
  return `${template.before}${text}${template.after}`;
}

/** The precision a format uses: the widget's, else the PV's when it states one, else 0. */
function formatPrecision(props: Record<string, unknown>, pvPrecision: number | undefined): number {
  return widgetPrecision(props) ?? (pvPrecision !== undefined && pvPrecision > 0 ? pvPrecision : 0);
}

/**
 * `value` as the widget's number props write it: in `formatTemplate` when it
 * parses (see {@link formatTemplate}), else in the widget's format (see
 * {@link numberFormat}) with the widget's precision or `pvPrecision`, else
 * with the widget's precision; undefined when the widget states none of them.
 */
function formattedNumber(
  value: number,
  props: Record<string, unknown>,
  pvPrecision: number | undefined
): string | undefined {
  const template = parseFormatTemplate(props.formatTemplate);
  if (template !== undefined) return formatTemplate(value, template);
  const format = numberFormat(props);
  if (format !== undefined) {
    return formatNumber(value, format, formatPrecision(props, pvPrecision), exponentForm(props));
  }
  const decimals = widgetPrecision(props);
  return decimals === undefined ? undefined : value.toFixed(decimals);
}

/**
 * A bare number (a scale label) as the widget writes its value, without
 * units: see {@link formattedNumber}; the plain number when the widget states
 * no format.
 */
export function numberText(
  value: number,
  props: Record<string, unknown>,
  pvPrecision: number | undefined
): string {
  return formattedNumber(value, props, pvPrecision) ?? String(value);
}

/**
 * `value` in a gauge's `gaugeFormat` (caQtDM's `valueFormat` on caThermo,
 * caLinearGauge, caMeter and caCircularGauge) as caQtDM's Qt6 reference
 * build prints it: `asprintf` of the template, then `EngString`
 * (`egauge.cpp:284-300`, `cagauge.cpp:670-674`, `eng_notation.cpp:42-130`).
 * A template with one conversion prints as {@link formatTemplate} prints it;
 * one with no conversion prints its text (`%%` as `%`). A template that
 * contains `eng` is a `%<n>[.<m>]e` conversion followed by the text `ng`, and
 * on a negative value it gets a second minus in front: the Qt6 eng branch
 * writes its result to a discarded copy and keeps only the `prepend("-")`
 * (`eng_notation.cpp:91-97`), so `%.2eng` of -0.00123 is `--1.23e-03ng`.
 * Undefined when there is no template, it is empty (caQtDM prints the
 * number, as the gauge does without the field), or it has more than one
 * conversion or a `%` that starts none (no defined output in caQtDM).
 * Only `gaugeFormat` is read this way: a `formatTemplate` with no conversion
 * leaves the text to the PV, and one with `eng` gets no second minus.
 */
export function gaugeFormatText(value: number, gaugeFormat: unknown): string | undefined {
  if (typeof gaugeFormat !== 'string' || gaugeFormat === '') return undefined;
  const template = parseFormatTemplate(gaugeFormat);
  let text: string;
  if (template !== undefined) text = formatTemplate(value, template);
  else if (!gaugeFormat.replaceAll('%%', '').includes('%'))
    text = gaugeFormat.replaceAll('%%', '%');
  else return undefined;
  return gaugeFormat.includes('eng') && value < 0 ? `-${text}` : text;
}

/**
 * A gauge's bare number (a pv-tank or pv-meter scale label): in its
 * `gaugeFormat` when that prints (see {@link gaugeFormatText}), else as
 * {@link numberText} writes it.
 */
export function gaugeNumberText(
  value: number,
  props: Record<string, unknown>,
  pvPrecision: number | undefined
): string {
  return gaugeFormatText(value, props.gaugeFormat) ?? numberText(value, props, pvPrecision);
}

/** `text` and the PV's units, left out when `showUnits` is false. */
function withUnits(text: string, pv: PVText, props: Record<string, unknown>): string {
  return pv.units && props.showUnits !== false ? `${text} ${pv.units}` : text;
}

/**
 * A connected PV's text as a gauge's value text shows it (pv-meter): a number
 * in the gauge's `gaugeFormat` when that prints (see {@link gaugeFormatText}),
 * with the PV's units as {@link displayText} adds them; else as
 * {@link displayText} writes it.
 */
export function gaugeDisplayText(pv: PVText, props: Record<string, unknown>): string {
  const text =
    typeof pv.value === 'number' ? gaugeFormatText(pv.value, props.gaugeFormat) : undefined;
  if (text === undefined) return displayText(pv, props);
  return withUnits(text, pv, props);
}

/**
 * A connected PV's text as a display shows it: a number in the widget's
 * `formatTemplate` when it parses (an enum's state index, too; see
 * {@link formatTemplate}), else in the widget's format (see
 * {@link numberFormat}) or with the widget's precision, and the PV's units
 * (left out when `showUnits` is false), else the PV's own `displayValue`
 * (enum labels, strings, and every number the widget leaves to the PV).
 */
export function displayText(pv: PVText, props: Record<string, unknown>): string {
  if (typeof pv.value !== 'number') return pv.displayValue;
  // An enum shows its label, unless a `formatTemplate` writes its index.
  if (enumLabel(pv) !== undefined && parseFormatTemplate(props.formatTemplate) === undefined) {
    return pv.displayValue;
  }
  const text = formattedNumber(pv.value, props, pv.precision);
  if (text === undefined) return pv.displayValue;
  return withUnits(text, pv, props);
}

/**
 * A connected PV's text as a readout (pv-label) shows it: a scalar as
 * {@link displayText} writes it; a numeric array's first value as a scalar is
 * written (at the channel's precision when the widget leaves it), as caQtDM's
 * caLineEdit takes the numeric path with the first element
 * (caqtdm_lib.cpp:6061-6071); a string array by the widget's `arrayText`:
 * its strings one per line (`lines`, the default), as caMultiLineString joins
 * them (caqtdm_lib.cpp:6130-6134), or its first string only (`first`), as
 * caLineEdit shows it (caqtdm_lib.cpp:6005-6009); an empty array nothing.
 * The client's `waveform[n]` placeholder is never shown.
 */
export function readoutText(pv: PVText, props: Record<string, unknown>): string {
  const value: unknown = pv.value;
  if (!Array.isArray(value)) return displayText(pv, props);
  if (value.length === 0) return '';
  if (value.every((item) => typeof item === 'string'))
    return props.arrayText === 'first' ? (value[0] as string) : value.join('\n');
  const first: unknown = value[0];
  if (typeof first !== 'number') return String(first);
  const text =
    formattedNumber(first, props, pv.precision) ??
    (typeof pv.precision === 'number' && pv.precision >= 0
      ? first.toFixed(pv.precision)
      : String(first));
  return withUnits(text, pv, props);
}

/**
 * A connected PV's text as an entry field shows it, without units: an enum's
 * label, a number in the field's `entryBase` (octal or hex: its 32-bit word,
 * {@link wordText}), or in the widget's format, or with the widget's
 * precision, else with the PV's precision when it states one, else the raw
 * value.
 */
export function entryText(pv: PVText, props: Record<string, unknown>): string {
  const label = enumLabel(pv);
  if (label !== undefined) return label;
  if (typeof pv.value !== 'number') return String(pv.value);
  const base = entryBaseOf(props);
  if (base !== undefined) return wordText(pv.value, base);
  const format = numberFormat(props);
  if (format !== undefined)
    return formatNumber(
      pv.value,
      format,
      formatPrecision(props, pv.precision),
      exponentForm(props)
    );
  const decimals = widgetPrecision(props) ?? (pv.precision > 0 ? pv.precision : undefined);
  return decimals === undefined ? String(pv.value) : pv.value.toFixed(decimals);
}
