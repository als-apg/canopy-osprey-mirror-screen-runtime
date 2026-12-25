/**
 * What a `waveform-table` draws, as caQtDM's caWaveTable draws it
 * (`caQtDM_QtControls/src/cawavetable.cpp`): the grid size, each cell's text,
 * the header labels and the CSV the context menu copies. Pure functions, no
 * React.
 */
import { formatNumber } from '../pv-wrappers/pvText.js';
import { rowPrecision } from './PVTable.js';

/** The table's `format` prop (caQtDM's `FormatType` less `user_defined_format`). */
export type TableFormat = 'decimal' | 'exponential' | 'compact' | 'hex' | 'octal' | 'string';

/**
 * caQtDM's element types (`DataType`): `doubles` for FLOAT/DOUBLE, `longs`
 * for SHORT/LONG, `characters` for CHAR, `strings` for STRING arrays.
 */
export type TableDataKind = 'doubles' | 'longs' | 'characters' | 'strings';

/** caQtDM's text in every cell of a table whose channel is not connected (`caqtdm_lib.cpp:6672-6676`). */
const NOT_CONNECTED_TEXT = 'NC';

/** caQtDM's text in every cell of a connected table with no data (`caqtdm_lib.cpp:6652-6656`). */
const NO_DATA_TEXT = '????';

/** caQtDM's CSV separator when `CAQTDM_CSV_SEPARATOR` is unset (ND-22). */
export const CSV_SEPARATOR = ',';

/** Every {@link TableFormat}, in the contract's order. */
export const TABLE_FORMATS: readonly TableFormat[] = [
  'decimal',
  'exponential',
  'compact',
  'hex',
  'octal',
  'string',
];

/** The `format` prop, `decimal` when absent or unknown (caQtDM's default). */
export function tableFormat(value: unknown): TableFormat {
  return TABLE_FORMATS.includes(value as TableFormat) ? (value as TableFormat) : 'decimal';
}

/** A grid: `rows` × `columns` cells. */
interface TableGrid {
  readonly rows: number;
  readonly columns: number;
}

/** A non-negative integer count from a prop; ≤ 0 or absent is 0 (caQtDM's `setNumberOf*`). */
export function countProp(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}

/**
 * caQtDM's `RedefineRowColumns`: the grid an array of `size` elements is drawn
 * in, from the authored `rows` and `columns` (0 = adapt) and the grid drawn
 * now. Both 0: one column of `size` rows. Only `columns` set: `size / columns`
 * rows, rounded. Only `rows` set: `size / rows` columns, rounded. Both set:
 * the grid drawn now.
 */
export function redefineGrid(
  rows: number,
  columns: number,
  size: number,
  current: TableGrid
): TableGrid {
  if (rows === 0 && columns === 0) return { rows: size, columns: 1 };
  if (columns > 0 && rows === 0) return { rows: Math.round(size / columns), columns };
  if (rows > 0 && columns === 0) return { rows, columns: Math.round(size / rows) };
  return current;
}

/**
 * The grid a table keeps between draws: caQtDM redefines it only when the
 * element count changes (`if(size != sizeSaved)`), and authored `rows` and
 * `columns` reset it (`setNumberOfRows`, `setNumberOfColumns`).
 */
export interface GridMemory extends TableGrid {
  /** The authored rows and columns this memory was built from. */
  readonly authored: TableGrid;
  /** The element count of the last draw; -1 before the first (`sizeSaved`). */
  readonly size: number;
}

/** The grid before any data: the authored size. */
export function initialGrid(rows: number, columns: number): GridMemory {
  return { rows, columns, authored: { rows, columns }, size: -1 };
}

/** The grid for a draw of `size` elements, given the grid kept from the last draw. */
export function nextGrid(memory: GridMemory, size: number): GridMemory {
  if (size === memory.size) return memory;
  const grid = redefineGrid(memory.authored.rows, memory.authored.columns, size, memory);
  return { rows: grid.rows, columns: grid.columns, authored: memory.authored, size };
}

/** A readback's elements: an array (or typed array) as is, a scalar as one element. */
function tableElements(value: unknown): readonly unknown[] {
  if (Array.isArray(value)) return value;
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    return Array.from(value as unknown as ArrayLike<number>);
  }
  if (value === null || value === undefined) return [];
  return [value];
}

function isNumberLike(v: unknown): boolean {
  return typeof v === 'number' || typeof v === 'boolean' || v === null;
}

/**
 * caQtDM's element type, read from the readback. A readback with
 * `charArray: true` (the numbers form) is CHAR; a string element makes the
 * array a STRING array; otherwise CANOPY cannot see FTVL, so an array whose
 * elements are all integers on a channel of precision 0 or absent is written
 * with the integer (`longs`) forms and any other with the double forms (ND-10).
 */
export function tableDataKind(
  elements: readonly unknown[],
  channelPrecision: number | undefined,
  charArray: boolean
): TableDataKind {
  if (!elements.every(isNumberLike)) return 'strings';
  if (charArray) return 'characters';
  const precisionZero =
    channelPrecision === undefined ||
    !Number.isFinite(channelPrecision) ||
    Math.trunc(channelPrecision) === 0;
  const allIntegers = elements.every((e) => typeof e !== 'number' || Number.isInteger(e));
  return precisionZero && allIntegers ? 'longs' : 'doubles';
}

/** printf's `%x`/`%o` of a C `int` (or the low 32 bits of an `int64_t`): two's complement, unsigned. */
function low32(value: number): number {
  return Number(BigInt.asUintN(32, BigInt(Math.trunc(value))));
}

function elementNumber(element: unknown): number {
  if (typeof element === 'number') return element;
  if (typeof element === 'boolean') return element ? 1 : 0;
  return Number.NaN;
}

/** printf's text of a non-finite double: caQtDM writes NaN as `nan` (`setValue`). */
function nonFinite(value: number): string {
  if (Number.isNaN(value)) return 'nan';
  return value > 0 ? 'inf' : '-inf';
}

function integerForms(value: number, format: TableFormat): string | null {
  if (format === 'hex') return `0x${low32(value).toString(16)}`;
  if (format === 'octal') return `O${low32(value).toString(8)}`;
  return null;
}

/**
 * One element's text, as caQtDM's `setFormat` and `setValue` write it
 * (`cawavetable.cpp:640-760`):
 * - `doubles`: `decimal` and `string` `%.Nlf` (a negative precision `%.Nle`),
 *   `exponential` `%.Nle`, `compact` `%.Nlf` inside 1e-4..1e4 (and 0) else
 *   `%.Nle`, `hex` `0x%x`, `octal` `O%o` of the truncated value;
 * - `longs`: `%d` but in `hex` and `octal`;
 * - `characters`: in `string` the character (`%c`; a NUL ends the text, so it
 *   is empty), else as `longs`. caQtDM writes a signed CHAR's negative value;
 *   CANOPY shows the byte 0–255 (ND-19).
 */
export function elementText(
  element: unknown,
  kind: TableDataKind,
  format: TableFormat,
  precision: number
): string {
  if (kind === 'strings') return element === null || element === undefined ? '' : String(element);
  const value = elementNumber(element);
  if (!Number.isFinite(value)) return nonFinite(value);
  if (kind === 'characters' && format === 'string') {
    const byte = low32(value) & 0xff;
    return byte === 0 ? '' : String.fromCharCode(byte);
  }
  const integer = integerForms(value, format);
  if (integer !== null) return integer;
  if (kind === 'longs' || kind === 'characters') return String(Math.trunc(value));
  const digits = Math.abs(precision);
  switch (format) {
    case 'exponential':
      return formatNumber(value, 'exponential', digits, 'printf');
    case 'compact':
      return formatNumber(value, 'compact', digits, 'printf');
    default:
      return precision >= 0
        ? formatNumber(value, 'decimal', precision, 'printf')
        : formatNumber(value, 'exponential', digits, 'printf');
  }
}

/**
 * The state a table is drawn in: data, connected without data, not
 * connected, or no channel at all.
 */
type TableState = 'data' | 'no-data' | 'not-connected' | 'no-channel';

/** What a table draws: its grid and one text per cell, row by row. */
export interface TableView {
  readonly state: TableState;
  readonly grid: GridMemory;
  /** `rows * columns` texts; cell (row, col) is `texts[row * columns + col]`. */
  readonly texts: readonly string[];
  /** The number of cells holding an element (caQtDM's `min(size, rows * columns)`). */
  readonly filled: number;
}

/** The channel fields a table reads. */
export interface TableChannel {
  readonly connected: boolean;
  readonly value: unknown;
  readonly precision?: number;
  /** The readback is a CA CHAR array in the numbers form. */
  readonly charArray?: boolean;
  /** The table names no channel (an empty `pv`). */
  readonly absent?: boolean;
}

/**
 * The view of one draw. Not connected: `NC` in every cell of the grid drawn
 * now; connected without data: `????` (`caqtdm_lib.cpp:6650-6677`).
 * caQtDM sizes that list as `max(1, rows) * columns` of the current grid and
 * then redefines the grid as for data of that length. A table with no
 * channel keeps its cells empty: caQtDM monitors no empty channel
 * (`caqtdm_lib.cpp:3615-3640`), so nothing ever writes `NC` into them.
 */
export function tableView(
  channel: TableChannel,
  props: Record<string, unknown>,
  memory: GridMemory
): TableView {
  const elements = channel.connected ? tableElements(channel.value) : [];
  if (channel.absent === true || !channel.connected || elements.length === 0) {
    const state: TableState =
      channel.absent === true ? 'no-channel' : channel.connected ? 'no-data' : 'not-connected';
    const text =
      state === 'no-channel' ? '' : state === 'no-data' ? NO_DATA_TEXT : NOT_CONNECTED_TEXT;
    const size = Math.max(1, memory.rows) * memory.columns;
    const grid = nextGrid(memory, size);
    const cells = grid.rows * grid.columns;
    const filled = Math.min(size, cells);
    const texts = Array.from({ length: cells }, (_, i) => (i < filled ? text : ''));
    return { state, grid, texts, filled };
  }
  const grid = nextGrid(memory, elements.length);
  const cells = grid.rows * grid.columns;
  const filled = Math.min(elements.length, cells);
  const read = tableDataKind(elements, channel.precision, channel.charArray === true);
  // A vector caCalc's array (a table composing `elementChannels`) is caDOUBLE in caQtDM
  // (UpdateSoftPV, mutexKnobData.cpp:323-332), so its cells are doubles whatever its values.
  const kind = read !== 'strings' && Array.isArray(props.elementChannels) ? 'doubles' : read;
  const format = tableFormat(props.format);
  // A double element's precision: caWaveTable's `setActualPrecision` is caTable's.
  const precision = rowPrecision(props, channel.precision);
  const texts = Array.from({ length: cells }, (_, i) =>
    i < filled ? elementText(elements[i], kind, format, precision) : ''
  );
  return { state: 'data', grid, texts, filled };
}

function labelList(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.map((s) => (typeof s === 'string' ? s : '')) : [];
}

/**
 * A header's text (`caWaveTableModel::headerData`): the label for that row or
 * column, with `%1` replaced by its number; its number (counted from 1, Qt's
 * default offset) when it has no label.
 */
export function headerText(labels: unknown, index: number): string {
  const label = labelList(labels)[index];
  const number = String(index + 1);
  if (!label) return number;
  return label.includes('%1') ? label.split('%1').join(number) : label;
}

/**
 * caQtDM's `getHeaderCSV`: with column labels, each quoted (a missing
 * leading or trailing `"` added), joined by the separator, padded with empty
 * fields up to `min(columns, filled)`; `''` without labels.
 */
function headerCsv(columnLabels: unknown, columns: number, filled: number): string {
  const labels = labelList(columnLabels);
  if (labels.length === 0) return '';
  const quoted = labels.map((l) => {
    let v = l.startsWith('"') ? l : `"${l}`;
    if (!l.endsWith('"')) v = `${v}"`;
    return v;
  });
  const missing = Math.min(columns, filled) - labels.length;
  return quoted.join(CSV_SEPARATOR) + (missing > 0 ? CSV_SEPARATOR.repeat(missing) : '');
}

/**
 * "Copy Data as CSV" (caQtDM's `copyDataCSV`, `cawavetable.cpp:269-319`):
 * the filled cells row by row, cells joined by the separator, rows by a
 * newline (a row without filled cells is empty), the trailing newline
 * dropped; the header line first when the table has column labels. `''` when
 * the table holds no data. It writes nothing to the channel.
 */
export function tableCsv(view: TableView, columnLabels: unknown): string {
  const { rows, columns } = view.grid;
  if (view.state !== 'data' || rows === 0 || columns === 0 || view.filled === 0) return '';
  let text = '';
  for (let r = 0; r < rows; r++) {
    const row: string[] = [];
    for (let c = 0; c < columns; c++) {
      const i = r * columns + c;
      if (i >= view.filled) break;
      row.push(view.texts[i]);
    }
    text += `${row.join(CSV_SEPARATOR)}\n`;
  }
  text = text.slice(0, -1);
  const header = headerCsv(columnLabels, columns, view.filled);
  return header ? `${header}\n${text}` : text;
}
