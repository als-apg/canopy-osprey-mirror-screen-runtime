import type { CSSProperties } from 'react';
import { usePV } from '@slaclab/canopy-react';
import { AlarmSeverity, AlarmSeverityName } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { alarmFillColor, type AlarmPalette } from '../alarm.js';
import { useRenderProfile } from '../renderMode.js';
import { useLiveDisplay } from '../record/liveRegistry.js';
import { formatNumber } from '../pv-wrappers/pvText.js';
import { QtScrollViewport } from '../shared/QtScrollViewport.js';

/** Rows are 20 px high, as caQtDM sets them (`catable.cpp:56-59`). */
const PV_TABLE_ROW_HEIGHT = 20;

/** caQtDM caps a double's precision at 17 digits (`catable.cpp:186-201`). */
const MAX_PRECISION = 17;

/** Column width of a column `columnWidths` does not state. */
const DEFAULT_COLUMN_WIDTH = 100;

/** The name, value and units columns, by index. */
const COLUMNS = [0, 1, 2] as const;

/** Width of the numbered row-header column. */
const ROW_HEADER_WIDTH = 24;

const HEADER_BG = '#efefef';
const ROW_BG = '#ffffff';
const ALT_ROW_BG = '#f7f7f7';
const GRID = '#d0d0d0';

/** How a table colours its rows; `null` when it does not (no `alarmSensitive`). */
interface TableAlarmRule {
  /** User limits: major outside `[min, max]`, NO_ALARM inside. Absent → Channel limits. */
  readonly user: { readonly min: number; readonly max: number } | null;
}

/** What a channel row shows: its value text, units text and colour severity. */
interface RowView {
  readonly value: string;
  readonly units: string;
  /** The severity the value and units text is coloured by; `null` = uncoloured. */
  readonly severity: AlarmSeverity | null;
}

interface RowChannel {
  readonly connected: boolean;
  readonly value: unknown;
  readonly displayValue?: string;
  readonly units?: string;
  readonly precision?: number;
  readonly severity: AlarmSeverity;
  readonly enumChoices?: string[];
  readonly valueKind?: string;
}

/**
 * The precision a double row is written with: the User `precision` when
 * `precisionFromPV` is false, else the channel's; capped at 17
 * (`catable.cpp:186-201`). A negative result writes the value in exponential
 * form with that many digits.
 */
export function rowPrecision(
  props: Record<string, unknown>,
  channelPrecision: number | undefined
): number {
  const own = props.precision;
  const p =
    props.precisionFromPV === false && typeof own === 'number' && Number.isInteger(own)
      ? own
      : typeof channelPrecision === 'number' && Number.isFinite(channelPrecision)
        ? Math.trunc(channelPrecision)
        : 0;
  return Math.min(p, MAX_PRECISION);
}

function isTextRow(pv: RowChannel): boolean {
  return (
    pv.valueKind === 'enum' ||
    pv.valueKind === 'string' ||
    typeof pv.value === 'string' ||
    (Array.isArray(pv.enumChoices) && pv.enumChoices.length > 0)
  );
}

function textOf(pv: RowChannel): string {
  if (typeof pv.value === 'number' && Array.isArray(pv.enumChoices)) {
    const label = pv.enumChoices[pv.value];
    if (typeof label === 'string') return label;
  }
  if (typeof pv.value === 'string') return pv.value;
  return pv.displayValue ?? (pv.value == null ? '' : String(pv.value));
}

function numberOf(value: unknown): number | null {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (Array.isArray(value) && typeof value[0] === 'number') return value[0];
  return null;
}

/**
 * What one row shows. A lost channel writes `NC` in its value and units cells
 * (`caqtdm_lib.cpp:6628-6629`); in Alarm mode it reports DISCONNECTED but its
 * text keeps the table's normal colour (see `textColor`). An enum or string row
 * shows its text and, coloured, always takes the channel severity
 * (`caqtdm_lib.cpp:6611-6617`); a numeric row takes the channel severity under
 * Channel limits, or under User limits major outside them and NO_ALARM inside
 * (`catable.cpp:261-273`).
 */
function rowView(
  pv: RowChannel,
  props: Record<string, unknown>,
  rule: TableAlarmRule | null
): RowView {
  if (!pv.connected) {
    return { value: 'NC', units: 'NC', severity: rule ? AlarmSeverity.DISCONNECTED : null };
  }
  const units = pv.units ?? '';
  if (isTextRow(pv)) {
    return { value: textOf(pv), units, severity: rule ? pv.severity : null };
  }
  const n = numberOf(pv.value);
  if (n === null) {
    return { value: pv.displayValue ?? '', units, severity: rule ? pv.severity : null };
  }
  const prec = rowPrecision(props, pv.precision);
  const value =
    prec < 0
      ? formatNumber(n, 'exponential', -prec, 'printf')
      : formatNumber(n, 'decimal', prec, 'printf');
  let severity: AlarmSeverity | null = null;
  if (rule) {
    severity = rule.user
      ? n < rule.user.min || n > rule.user.max
        ? AlarmSeverity.MAJOR
        : AlarmSeverity.NO_ALARM
      : pv.severity;
  }
  return { value, units, severity };
}

/** The table's colour rule: only with `alarmSensitive` (caQtDM colour mode Alarm). */
function tableAlarmRule(props: Record<string, unknown>): TableAlarmRule | null {
  if (props.alarmSensitive !== true && props.alarmSensitiveContent !== true) return null;
  const { minValue, maxValue } = props;
  const user =
    typeof minValue === 'number' && typeof maxValue === 'number'
      ? { min: minValue, max: maxValue }
      : null;
  return { user };
}

/**
 * The alarm text shades (ND-87). caQtDM's yellow, red and white
 * (`catable.cpp:221-243`) cannot be read on the white or alternate row
 * (#ff0000 is 4.0:1 on #ffffff), nor can the viewer's NO_ALARM green
 * (#24a148, 3.35:1 on #ffffff); these keep WCAG AA on both (the viewer's
 * green one step darker 5.02:1 on #ffffff, 4.68:1 on #f7f7f7; dark amber
 * 4.99:1 and 4.65:1; Carbon's red 60, 5.0:1 and 4.67:1; the viewer's INVALID
 * purple one step darker, 5.0:1 and 4.67:1).
 */
const READABLE_TEXT: Partial<Record<AlarmSeverity, string>> = {
  [AlarmSeverity.NO_ALARM]: '#198038',
  [AlarmSeverity.MINOR]: '#8e6a00',
  [AlarmSeverity.MAJOR]: '#da1e28',
  [AlarmSeverity.INVALID]: '#8a3ffc',
};

/**
 * The text colour of a coloured value or units cell. caQtDM recolours the
 * item's text and leaves the cell on the table's base or alternate-row colour
 * (`setForeground`, `catable.cpp:221-243`). Two deliberate differences: caQtDM
 * paints a lost row's `NC` white (`NOTCONNECTED` → `AL_WHITE`), which cannot
 * be read on the white row, so `NC` keeps the table's normal text colour
 * (ND-56); every alarm text takes a readable shade (ND-87).
 */
function textColor(severity: AlarmSeverity | null, palette: AlarmPalette): string | undefined {
  if (severity === null || severity === AlarmSeverity.DISCONNECTED) return undefined;
  return READABLE_TEXT[severity] ?? alarmFillColor(severity, palette);
}

const cellStyle: CSSProperties = {
  height: PV_TABLE_ROW_HEIGHT,
  padding: '0 4px',
  borderRight: `1px solid ${GRID}`,
  borderBottom: `1px solid ${GRID}`,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  boxSizing: 'border-box',
};

const headerStyle: CSSProperties = {
  ...cellStyle,
  background: HEADER_BG,
  fontWeight: 'normal',
  textAlign: 'center',
};

interface RowProps {
  readonly index: number;
  readonly channel: string;
  readonly name: string;
  readonly props: Record<string, unknown>;
  readonly rule: TableAlarmRule | null;
  readonly palette: AlarmPalette;
}

/** One row, with its own channel subscription (never `usePV` in a loop). */
function PVTableRow({ index, channel, name, props, rule, palette }: RowProps) {
  const pv = usePV(channel || undefined) as unknown as RowChannel;
  const view = rowView(pv, props, rule);
  useLiveDisplay(channel, pv.connected ? view.value : undefined);
  const rowBg = index % 2 === 0 ? ROW_BG : ALT_ROW_BG;
  // Column 0 left, every other column right (`catable.cpp:215-216`).
  const coloured: CSSProperties = {
    ...cellStyle,
    background: rowBg,
    color: textColor(view.severity, palette),
    textAlign: 'right',
  };
  const alarm = view.severity === null ? undefined : AlarmSeverityName[view.severity];
  return (
    <tr data-row={index} style={{ height: PV_TABLE_ROW_HEIGHT }}>
      <th scope="row" style={headerStyle}>
        {index + 1}
      </th>
      <td data-cell="name" style={{ ...cellStyle, background: rowBg, textAlign: 'left' }}>
        {name}
      </td>
      <td data-cell="value" data-alarm={alarm} style={coloured}>
        {view.value}
      </td>
      <td data-cell="units" data-alarm={alarm} style={coloured}>
        {view.units}
      </td>
    </tr>
  );
}

function stringList(v: unknown): string[] {
  return Array.isArray(v) ? v.map((s) => (typeof s === 'string' ? s : '')) : [];
}

/**
 * caQtDM's caTable: a read-only QTableWidget with one row per channel and
 * three columns (name, value, units), Qt's numbered row and column headers
 * and alternating row colours. The name column shows `names[i]` — the
 * channel as caQtDM resolved it — or the channel as given. A double-click
 * runs nothing. The columns keep their widths: a box narrower or shorter
 * than the table scrolls, with Qt's scroll bars drawn as needed (a
 * QTableWidget's default policy), since a browser's own may be invisible.
 */
export function PVTable({ layout, props }: WidgetRendererProps) {
  const p = props as Record<string, unknown>;
  const channels = stringList(p.channels);
  const names = stringList(p.names);
  const widths = Array.isArray(p.columnWidths) ? p.columnWidths : [];
  const rule = tableAlarmRule(p);
  const { alarmPalette } = useRenderProfile();
  const width = (i: number): number => {
    const w = widths[i];
    return typeof w === 'number' && w >= 0 ? w : DEFAULT_COLUMN_WIDTH;
  };
  const tableWidth = COLUMNS.reduce((sum, c) => sum + width(c), ROW_HEADER_WIDTH);
  return (
    <div
      data-widget="pv-table"
      style={{
        position: 'relative',
        width: layout.width,
        height: layout.height,
        overflow: 'hidden',
        background: ROW_BG,
      }}
    >
      <QtScrollViewport
        inset={0}
        width={layout.width}
        height={layout.height}
        scrollX="auto"
        scrollY="auto"
      >
        <table
          style={{
            borderCollapse: 'collapse',
            tableLayout: 'fixed',
            width: tableWidth,
            minWidth: tableWidth,
            fontSize: 12,
          }}
        >
          <colgroup>
            <col style={{ width: ROW_HEADER_WIDTH }} />
            {COLUMNS.map((c) => (
              <col key={c} style={{ width: width(c) }} />
            ))}
          </colgroup>
          <thead>
            <tr style={{ height: PV_TABLE_ROW_HEIGHT }}>
              <th style={headerStyle} />
              {COLUMNS.map((c) => (
                <th key={c} scope="col" style={headerStyle}>
                  {c + 1}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {channels.map((channel, i) => (
              <PVTableRow
                key={i}
                index={i}
                channel={channel}
                name={names[i] ? names[i] : channel}
                props={p}
                rule={rule}
                palette={alarmPalette}
              />
            ))}
          </tbody>
        </table>
      </QtScrollViewport>
    </div>
  );
}
