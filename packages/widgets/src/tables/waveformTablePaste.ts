/**
 * What a `waveform-table` writes from text: a cell's typed text and a
 * "Paste Data as CSV", as caQtDM's caWaveTable reads them (`cawavetable.cpp:330-415`, `caqtdm_lib.cpp:9800-9842,
 * 10071-10171`). Pure functions, no React: the widget decides when, these
 * decide what.
 */
import type { ElementTarget } from '../writeGate/types.js';
import { CSV_SEPARATOR, type TableDataKind, type TableFormat } from './waveformTableText.js';

/** caQtDM cuts a cell's text to `SMALL_STRING_LENGTH` (lib:10089-10090): longer text writes nothing. */
export const MAX_CELL_TEXT = 254;

/** 2^31: an integer at or past it in magnitude writes nothing. */
const INT_LIMIT = 2 ** 31;

const HEX_PREFIXED = /^0[xX][0-9a-fA-F]+$/;
const HEX_DIGITS = /^[0-9a-fA-F]+$/;
const OCTAL_DIGITS = /^[0-7]+$/;
const DECIMAL_INTEGER = /^-?[0-9]+$/;
/** A fraction or exponent `strtod` consumes whole: no blanks, no `+` lead, no hex, inf or nan. */
const DECIMAL_REAL = /^-?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][-+]?[0-9]+)?$/;

/** What the table's readback says about the element types it allows. */
interface ReadbackFacts {
  /** `valueKind` `waveform`, an array, every element a number. */
  readonly numeric: boolean;
  /** The array's length (0 when it is not one). */
  readonly length: number;
  /** An element is not an integer: the array is FLOAT/DOUBLE. */
  readonly fractional: boolean;
  /** The numbers form's `charArray: true`: the array is CHAR. */
  readonly charArray: boolean;
  /** A server error on the readback (cut at `max_array_elements`): nothing is written. */
  readonly error: boolean;
}

/** The parts of a channel's readback the write side reads. */
export interface TableReadback {
  readonly value: unknown;
  readonly valueKind?: string | null;
  readonly charArray?: boolean;
  readonly error?: string | null;
}

/** The facts of `readback` (see {@link ReadbackFacts}). */
export function readbackFacts(readback: TableReadback): ReadbackFacts {
  const value = readback.value;
  const isArray = Array.isArray(value);
  const elements: readonly unknown[] = isArray ? (value as unknown[]) : [];
  const numeric =
    readback.valueKind === 'waveform' && isArray && elements.every((e) => typeof e === 'number');
  return {
    numeric,
    length: elements.length,
    fractional: numeric && elements.some((e) => !Number.isInteger(e as number)),
    charArray: readback.charArray === true,
    error: readback.error !== undefined && readback.error !== null,
  };
}

/**
 * Whether an element write to `indices` can be sent on a readback with
 * `facts`: a numeric waveform without a server error, every index inside it.
 */
export function elementsWritable(facts: ReadbackFacts, indices: readonly number[]): boolean {
  if (!facts.numeric || facts.error || indices.length === 0) return false;
  return indices.every((i) => Number.isInteger(i) && i >= 0 && i < facts.length);
}

/**
 * The number a cell's text writes in a table of `format`, or null
 * (nothing): read in the table's base as both of caQtDM's parsers read it.
 * `fractional`: the readback holds a non-integer element, so only the
 * `strtod` path applies and fraction or exponent text is valid.
 */
export function cellValue(text: string, format: TableFormat, fractional: boolean): number | null {
  if (text.length === 0 || text.length > MAX_CELL_TEXT) return null;
  if (format === 'hex' || format === 'octal') {
    // Both parsers are `strtoul` in the table's base (lib:9814-9816, 9833-9835).
    if (format === 'hex') {
      const digits = HEX_PREFIXED.test(text) ? text.slice(2) : text;
      return HEX_DIGITS.test(digits) ? below31(parseInt(digits, 16)) : null;
    }
    return OCTAL_DIGITS.test(text) ? below31(parseInt(text, 8)) : null;
  }
  if (HEX_PREFIXED.test(text)) return below31(parseInt(text.slice(2), 16));
  if (DECIMAL_INTEGER.test(text)) {
    const value = Number(text);
    return Math.abs(value) < INT_LIMIT ? value + 0 : null;
  }
  if (fractional && DECIMAL_REAL.test(text)) {
    const value = Number(text);
    return Number.isFinite(value) ? value : null;
  }
  return null;
}

function below31(value: number): number | null {
  return Number.isFinite(value) && value < INT_LIMIT ? value : null;
}

/** The element types a readback with `facts` can be: caQtDM's header rule runs under each. */
function pasteKinds(facts: ReadbackFacts): readonly TableDataKind[] {
  if (facts.charArray) return ['characters'];
  if (facts.fractional) return ['doubles'];
  return ['doubles', 'longs'];
}

const QT_SPACE = /^[\s]+|[\s]+$/g;

/** Qt's `QString::toDouble` (C locale): blanks around it ignored, inf and nan read. */
function qtToDouble(text: string): boolean {
  const t = text.replace(QT_SPACE, '');
  if (/^[-+]?(inf|nan)$/i.test(t)) return true;
  if (!/^[-+]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][-+]?[0-9]+)?$/.test(t)) return false;
  return Number.isFinite(Number(t));
}

/** Qt's `QString::toInt(&ok, 0)`: blanks ignored, sign, `0x` hex, leading `0` octal, 32-bit. */
function qtToInt(text: string): boolean {
  const t = text.replace(QT_SPACE, '');
  const m = /^([-+]?)(0[xX][0-9a-fA-F]+|0[0-7]*|[1-9][0-9]*)$/.exec(t);
  if (m === null) return false;
  const body = m[2]!;
  const magnitude = /^0[xX]/.test(body)
    ? parseInt(body.slice(2), 16)
    : body.startsWith('0')
      ? parseInt(body, 8)
      : parseInt(body, 10);
  const value = m[1] === '-' ? -magnitude : magnitude;
  return value >= -INT_LIMIT && value < INT_LIMIT;
}

/**
 * Whether caQtDM takes `first` (the first field of the first line) for a
 * header under element type `kind` (`cawavetable.cpp:343-383`).
 */
function headerUnder(kind: TableDataKind, format: TableFormat, first: string): boolean {
  let value = first;
  switch (kind) {
    case 'doubles':
      if (format !== 'octal' && format !== 'hex') return !qtToDouble(value);
      if (format === 'octal') value = value.replace(/O/g, '0');
      return !qtToInt(value);
    case 'longs':
      if (format === 'octal') value = value.replace(/O/g, '0');
      return !qtToInt(value);
    case 'characters':
      return value.length > 1;
    default:
      return false;
  }
}

/** What a paste is laid over. */
export interface PasteTarget {
  readonly format: TableFormat;
  /** The drawn grid; only its cells are filled. */
  readonly rows: number;
  readonly columns: number;
  /** caQtDM's `getHeaderCSV` of the table: `''` without column labels. */
  readonly header: string;
  readonly facts: ReadbackFacts;
}

/**
 * The element writes a "Paste Data as CSV" of `text` makes, or null
 * (nothing): caQtDM's `pasteDataCSV` split and header rule, the header
 * verdict taken under every element type the readback can be (verdicts that
 * disagree: nothing, ND-8), each cell read as a typed cell, empty,
 * invalid and out-of-range cells left as they are.
 */
export function pasteWrites(text: string, target: PasteTarget): ElementTarget[] | null {
  const { rows, columns, facts } = target;
  if (rows === 0 || columns === 0 || text.length === 0 || !facts.numeric) return null;
  let body = text;
  const lines = text.split('\n').filter((l) => l !== '');
  if (lines.length > 1) {
    let drop: boolean;
    if (target.header !== '' && target.header === lines[0]) drop = true;
    else {
      const first = lines[0]!.split(CSV_SEPARATOR).find((p) => p !== '') ?? '';
      const verdicts = pasteKinds(facts).map((k) => headerUnder(k, target.format, first));
      if (verdicts.some((v) => v !== verdicts[0])) return null;
      drop = verdicts[0]!;
    }
    if (drop) body = lines.slice(1).join('\n');
  }
  if (!body.includes(CSV_SEPARATOR)) return null;
  const fields = body.split('\n').join(CSV_SEPARATOR).split(CSV_SEPARATOR);
  const writes: ElementTarget[] = [];
  const cells = Math.min(fields.length, rows * columns);
  for (let index = 0; index < cells; index++) {
    if (index >= facts.length) break;
    const value = cellValue(fields[index]!, target.format, facts.fractional);
    if (value !== null) writes.push({ index, value });
  }
  return writes.length === 0 ? null : writes;
}
