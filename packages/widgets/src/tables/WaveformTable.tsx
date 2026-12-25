import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
} from 'react';
import { usePV, type PVHandle } from '@slaclab/canopy-react';
import { AlarmSeverity, AlarmSeverityName } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { alarmFillColor, type AlarmPalette } from '../alarm.js';
import { useRenderProfile } from '../renderMode.js';
import { useLiveDisplays } from '../record/liveRegistry.js';
import { writerOptions } from '../pv-wrappers/widgetCommon.js';
import { framedInset } from '../shared/framedLabel.js';
import { QT_SCROLL_BAR, QtScrollViewport } from '../shared/QtScrollViewport.js';
import { disabledReason, hostInertReason, ownInertReason, useInert } from '../writeGate/inert.js';
import { useGatedWrite, writesBlockedReason, type WriteWhat } from '../writeGate/useGatedWrite.js';
import {
  COPY_CSV_LABEL,
  fillTableMenuCopy,
  fillTableMenuPaste,
  isTableMenuHandle,
} from './tableMenuBridge.js';
import { cellValue, elementsWritable, pasteWrites, readbackFacts } from './waveformTablePaste.js';
import {
  countProp,
  headerText,
  initialGrid,
  tableCsv,
  tableFormat,
  tableView,
  type GridMemory,
  type TableChannel,
  type TableView,
} from './waveformTableText.js';

/** Rows are 20 px high (`verticalHeader()->setDefaultSectionSize(20)`, `cawavetable.cpp:78`). */
const ROW_HEIGHT = 20;

/**
 * What Qt keeps clear on each side of an item's text: `PM_FocusFrameHMargin`
 * (2) and one (`qcommonstyle.cpp`, `viewItemDrawText`).
 */
const TEXT_MARGIN = 3;

/** Narrowest numbered row-header column. */
const ROW_HEADER_WIDTH = 24;

/** Width of one character of header text, for a labelled row header. */
const HEADER_CHAR_WIDTH = 7;

/** caWaveTable's look as it sets it itself (`cawavetable.cpp:103-128`). */
const HEADER_BG = '#f0f0f0';
const HEADER_BORDER = '#d8d8d8';
const ROW_BG = '#ffffff';
/** `QPalette::AlternateBase` (233, 231, 227) with alternating row colours on. */
const ALT_ROW_BG = 'rgb(233, 231, 227)';
const GRID = '#d0d0d0';

/** The local scheme: the renderer's PV menu never opens on such a channel. */
const LOCAL_SCHEME = 'loc://';

/**
 * The table reads its channel in the numbers form, so a Channel Access
 * CHAR array arrives as its bytes (`charArray: true`) and the table shows them
 * as numbers or, with `format: 'string'`, as characters. Module-level, so the
 * subscription keeps one key across renders; only the table's `pv` asks for it.
 */
const NUMBERS = { charArrays: 'numbers' } as const;

/**
 * Why a table with `format: 'string'` takes no edit and no paste: it shows
 * characters, and a typed `5` would be written as the number 5.
 */
const CHARACTERS_NOT_WRITTEN = 'Writes nothing: a table of characters is read-only';

/** The cell being edited: its element, and the text it showed when the edit began. */
interface CellEdit {
  readonly index: number;
  readonly shown: string;
}

/**
 * The severity a cell's text is coloured by, with `alarmSensitive` (caQtDM's
 * colour mode Alarm, `displayText`); `null` without. `NC` and `????` carry
 * caQtDM's NOTCONNECTED status.
 */
function cellSeverity(
  view: TableView,
  channel: PVHandle,
  alarmSensitive: boolean
): AlarmSeverity | null {
  if (!alarmSensitive) return null;
  return view.state === 'data' ? channel.severity : AlarmSeverity.DISCONNECTED;
}

/**
 * caQtDM paints NOTCONNECTED text white (`AL_WHITE`), which cannot be read on
 * the white row; as caTable (`PVTable`), `NC` and `????` keep the table's
 * normal text colour. Every other severity takes the alarm colour.
 */
function textColor(severity: AlarmSeverity | null, palette: AlarmPalette): string | undefined {
  if (severity === null || severity === AlarmSeverity.DISCONNECTED) return undefined;
  return alarmFillColor(severity, palette);
}

type Alignment = 'left' | 'center' | 'right';

function alignment(value: unknown): Alignment {
  return value === 'center' || value === 'right' ? value : 'left';
}

/**
 * A cell's text placement (`setupItems`): left and right are Qt's bare
 * `AlignLeft`/`AlignRight`, drawn at the top of the cell; centre is
 * `AlignCenter`, both ways.
 */
function cellAlignment(a: Alignment): CSSProperties {
  return { textAlign: a, verticalAlign: a === 'center' ? 'middle' : 'top' };
}

/**
 * The widths of `columns` columns over `room` px, as QHeaderView::Stretch
 * shares it: equal, the pixels left over one each to the first columns.
 */
function stretchedWidths(room: number, columns: number): number[] {
  if (columns <= 0) return [];
  // Narrower than a pixel a column, each keeps one and the grid scrolls.
  const width = Math.floor(room / columns);
  if (width < 1) return Array.from({ length: columns }, () => 1);
  const over = room - width * columns;
  return Array.from({ length: columns }, (_, c) => (c < over ? width + 1 : width));
}

const cellStyle: CSSProperties = {
  height: ROW_HEIGHT,
  padding: `0 ${TEXT_MARGIN}px`,
  borderRight: `1px solid ${GRID}`,
  borderBottom: `1px solid ${GRID}`,
  whiteSpace: 'pre',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  boxSizing: 'border-box',
  lineHeight: `${ROW_HEIGHT - 2}px`,
};

const headerStyle: CSSProperties = {
  ...cellStyle,
  background: HEADER_BG,
  borderRight: `1px solid ${HEADER_BORDER}`,
  borderBottom: `1px solid ${HEADER_BORDER}`,
  fontWeight: 'normal',
  textAlign: 'center',
  verticalAlign: 'middle',
};

/** Writes `text` to the clipboard, with the selection fallback where the async API is missing. */
function copyText(text: string): void {
  const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  if (clip?.writeText) {
    void clip.writeText(text).catch(() => copyBySelection(text));
    return;
  }
  copyBySelection(text);
}

function copyBySelection(text: string): void {
  if (typeof document === 'undefined') return;
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    document.execCommand('copy');
  } finally {
    area.remove();
  }
}

/** The menu a `loc://` table opens itself, at the pointer. */
interface OwnMenu {
  readonly x: number;
  readonly y: number;
}

/** The text of each channel that one cell of the table shows, by channel name. */
function cellTexts(
  channel: TableChannel,
  name: string,
  members: unknown,
  view: ReturnType<typeof tableView>
): Record<string, string> {
  const texts: Record<string, string> = {};
  if (!channel.connected) return texts;
  const names: unknown[] = Array.isArray(members)
    ? members
    : Array.isArray(channel.value)
      ? []
      : [name];
  for (const [i, member] of names.slice(0, view.filled).entries()) {
    const text = view.texts[i];
    if (typeof member === 'string' && member.trim() !== '' && text !== undefined) {
      texts[member.trim()] = text;
    }
  }
  return texts;
}

/**
 * caQtDM's caWaveTable, read side: the elements of `pv` in a grid, element i in
 * the cell at `row * columns + col`, with Qt's numbered (or labelled) headers
 * and alternating row colours. The columns share the box's width equally, as
 * caWaveTable's header does (`QHeaderView::Stretch`, `cawavetable.cpp:95`), so
 * they never overflow it across; `columnWidth` (caWaveTable's `columnSize`, the
 * header's default section size, `cawavetable.cpp:621-627`) does not change the
 * drawn width. A grid taller than its box scrolls down, the columns making room
 * for Qt's vertical bar; a one-row table in a short box (header and row, 40 px)
 * shows no bar, as caQtDM's does. Under the read-only frame the grid is laid
 * out in the room inside it: the columns share that width, and the header row
 * gives up the height the frame takes, so the rows show, and scroll, as
 * unframed.
 *
 * It fills the `menuHandle` it is given with `copyCsv` (the renderer
 * joins it to the PV menu). A `loc://` table, whose PV menu never opens,
 * offers "Copy Data as CSV" in its own context menu.
 *
 * Write side, through `useGatedWrite` only: with `editable: true`, a double-click opens the cell
 * for its text, and Enter (or leaving the cell) writes the element it reads
 * (`{ element }`); the handle's `paste` writes a CSV as one `{ elements }`.
 * Writes are sent one at a time: an edit made while the previous write is
 * unsettled waits for it, and its array is built from the readback when it is
 * sent. Without `editable`, or while the inert chain (`disabledReason ??
 * ownInertReason ?? hostInertReason`) gives a reason, it offers no edit and no
 * paste; a writer (`editable`, or a converter guard's `writesBlockedReason`)
 * then shows the reason, unfaded.
 */
export function WaveformTable({ layout, props }: WidgetRendererProps) {
  const p = props as Record<string, unknown>;
  const channelName = typeof p.pv === 'string' ? p.pv : '';
  const pv = usePV(channelName || undefined, NUMBERS);
  const { alarmPalette } = useRenderProfile();

  const authoredRows = countProp(p.rows);
  const authoredColumns = countProp(p.columns);
  const [memory, setMemory] = useState<GridMemory>(() =>
    initialGrid(authoredRows, authoredColumns)
  );
  const base =
    memory.authored.rows === authoredRows && memory.authored.columns === authoredColumns
      ? memory
      : initialGrid(authoredRows, authoredColumns);
  const channel: TableChannel = {
    connected: pv.connected === true,
    value: pv.value,
    precision: pv.precision,
    charArray: pv.charArray === true,
    absent: channelName.trim() === '',
  };
  const view = tableView(channel, p, base);
  // caQtDM keeps the grid between draws (`sizeSaved`); adjusting state while
  // rendering settles in one more render, as the grid reaches a fixed point.
  if (view.grid !== memory) setMemory(view.grid);

  // The cell text of a channel that is one value: a member of a composed
  // table, or the table's own channel when it holds no array.
  useLiveDisplays(cellTexts(channel, channelName, p.elementChannels, view));

  const csv = tableCsv(view, p.columnLabels);
  const latestCsv = useRef(csv);
  useEffect(() => {
    latestCsv.current = csv;
  }, [csv]);
  const handle = isTableMenuHandle(p.menuHandle) ? p.menuHandle : null;
  useEffect(() => {
    if (!handle) return undefined;
    fillTableMenuCopy(handle, () => latestCsv.current);
    return () => fillTableMenuCopy(handle, () => '');
  }, [handle]);

  // The write side.
  const gated = useGatedWrite(pv, writerOptions('WaveformTable', p));
  const format = tableFormat(p.format);
  const inertReason =
    disabledReason(p) ??
    ownInertReason(gated, pv.address) ??
    hostInertReason(p) ??
    (p.editable === true && format === 'string' ? CHARACTERS_NOT_WRITTEN : null);
  const writer = p.editable === true || writesBlockedReason(p) !== null;
  const inert = useInert(writer ? inertReason : null);
  const facts = readbackFacts(pv);
  // Only a numeric waveform is ever editable.
  const writableNow =
    p.editable === true && inertReason === null && channel.connected && facts.numeric;

  // What the gestures read when they act, and the write queue.
  const now = useRef({ writableNow, facts, view, format, header: '', gated, p });
  const header = Array.isArray(p.columnLabels) && csv !== '' ? csv.split('\n', 1)[0]! : '';
  useLayoutEffect(() => {
    now.current = { writableNow, facts, view, format, header, gated, p };
  });
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /**
   * Sends `what` after every earlier write of this table settled, unless the
   * readback then cannot carry a write on `indices` or the table turned inert.
   */
  const send = useCallback((what: WriteWhat, indices: readonly number[]) => {
    const next = queue.current.then(async () => {
      const at = now.current;
      if (!mounted.current || !at.writableNow || !elementsWritable(at.facts, indices)) return;
      await at.gated.write(what);
    });
    queue.current = next.catch(() => undefined);
  }, []);

  const [edit, setEdit] = useState<CellEdit | null>(null);
  const [draft, setDraft] = useState('');
  // The edit still open: Enter, Escape and leaving the cell each end it once.
  const openEdit = useRef<CellEdit | null>(null);
  const editing = edit !== null && writableNow ? edit : null;

  /** Commits `text` typed into the cell of `cellEdit`. */
  const commit = useCallback(
    (cellEdit: CellEdit, text: string) => {
      if (openEdit.current !== cellEdit) return;
      openEdit.current = null;
      setEdit(null);
      const at = now.current;
      if (text === cellEdit.shown || !at.writableNow) return;
      const value = cellValue(text, at.format, at.facts.fractional);
      if (value === null || !elementsWritable(at.facts, [cellEdit.index])) return;
      send({ element: { index: cellEdit.index, value } }, [cellEdit.index]);
    },
    [send]
  );

  const openCell = (index: number) => {
    if (!writableNow || index >= view.filled) return;
    const shown = view.texts[index] ?? '';
    const cellEdit = { index, shown };
    openEdit.current = cellEdit;
    setEdit(cellEdit);
    setDraft(shown);
  };

  /** "Paste Data as CSV": the clipboard text as one `{ elements }` write. */
  const paste = useCallback(
    (text: string) => {
      const at = now.current;
      if (!at.writableNow) return;
      const writes = pasteWrites(text, {
        format: at.format,
        rows: at.view.grid.rows,
        columns: at.view.grid.columns,
        header: at.header,
        facts: at.facts,
      });
      if (writes === null) return;
      send(
        { elements: writes },
        writes.map((w) => w.index)
      );
    },
    [send]
  );
  useEffect(() => {
    if (!handle) return undefined;
    fillTableMenuPaste(handle, writableNow ? paste : null);
    return () => fillTableMenuPaste(handle, null);
  }, [handle, writableNow, paste]);

  const [menu, setMenu] = useState<OwnMenu | null>(null);
  const ownMenu = channelName.startsWith(LOCAL_SCHEME);
  useEffect(() => {
    if (!menu) return undefined;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);
  const onContextMenu = ownMenu
    ? (e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setMenu({ x: e.clientX, y: e.clientY });
      }
    : undefined;

  const { rows, columns } = view.grid;
  const align = cellAlignment(alignment(p.alignment));
  const severity = cellSeverity(view, pv, p.alarmSensitive === true);
  const color = textColor(severity, alarmPalette);
  const alarm = severity === null ? undefined : AlarmSeverityName[severity];

  const rowHeaders = Array.from({ length: rows }, (_, r) => headerText(p.rowLabels, r));
  const longest = rowHeaders.reduce((n, t) => Math.max(n, t.length), 0);
  const rowHeaderWidth = Math.max(ROW_HEADER_WIDTH, 8 + HEADER_CHAR_WIDTH * longest);
  // Under the read-only frame the cell grid keeps its room inside the frame:
  // no row or bar is drawn under it. What the frame takes of the height, top
  // and bottom, comes off the header row.
  const inset = framedInset(p) ?? 0;
  const headerHeight = Math.max(0, ROW_HEIGHT - 2 * inset);
  const tallerThanBox = headerHeight + rows * ROW_HEIGHT > layout.height - 2 * inset;
  // Stretch: the columns fill the viewport, whatever `columnWidth` says.
  const room = layout.width - 2 * inset - rowHeaderWidth - (tallerThanBox ? QT_SCROLL_BAR : 0);
  const columnWidths = stretchedWidths(room, columns);
  const tableWidth = columnWidths.reduce((sum, w) => sum + w, rowHeaderWidth);

  const columnHeaderStyle: CSSProperties = {
    ...headerStyle,
    height: headerHeight,
    lineHeight: `${Math.max(0, headerHeight - 2)}px`,
  };

  const onEditorKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (!editing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) commit(editing, draft);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      openEdit.current = null;
      setEdit(null);
    }
  };

  return (
    <>
      <div
        data-widget="waveform-table"
        data-state={view.state}
        data-editable={writableNow ? 'true' : undefined}
        tabIndex={writer ? 0 : undefined}
        {...inert.attrs}
        onContextMenu={onContextMenu}
        style={{
          position: 'relative',
          width: layout.width,
          height: layout.height,
          overflow: 'hidden',
          background: ROW_BG,
        }}
      >
        <QtScrollViewport
          inset={inset}
          width={layout.width}
          height={layout.height}
          scrollX="auto"
          scrollY="auto"
        >
          <table
            style={{
              // Separate borders at no spacing: each cell draws its own right
              // and bottom line inside its box. Collapsed borders would put
              // half the outer line outside the table, a pixel past a
              // viewport-wide table: the horizontal bar would show, and in a
              // short box bring the vertical one and cover the row.
              borderCollapse: 'separate',
              borderSpacing: 0,
              tableLayout: 'fixed',
              width: tableWidth,
              minWidth: tableWidth,
              fontSize: 12,
            }}
          >
            <colgroup>
              <col style={{ width: rowHeaderWidth }} />
              {columnWidths.map((width, c) => (
                <col key={c} style={{ width }} />
              ))}
            </colgroup>
            <thead>
              <tr style={{ height: headerHeight }}>
                <th style={columnHeaderStyle} />
                {Array.from({ length: columns }, (_, c) => (
                  <th key={c} scope="col" data-col-header={c} style={columnHeaderStyle}>
                    {headerText(p.columnLabels, c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rowHeaders.map((label, r) => (
                <tr key={r} data-row={r} style={{ height: ROW_HEIGHT }}>
                  <th scope="row" data-row-header={r} style={headerStyle}>
                    {label}
                  </th>
                  {Array.from({ length: columns }, (_, c) => {
                    const i = r * columns + c;
                    const filled = i < view.filled;
                    const open = editing?.index === i;
                    return (
                      <td
                        key={c}
                        data-cell={i}
                        data-alarm={filled ? alarm : undefined}
                        onDoubleClick={() => openCell(i)}
                        style={{
                          ...cellStyle,
                          ...align,
                          background: r % 2 === 0 ? ROW_BG : ALT_ROW_BG,
                          color: filled ? color : undefined,
                        }}
                      >
                        {open ? (
                          <input
                            data-cell-editor={i}
                            autoFocus
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={onEditorKey}
                            onBlur={() => {
                              if (editing) commit(editing, draft);
                            }}
                            style={{
                              width: '100%',
                              height: ROW_HEIGHT - 2,
                              boxSizing: 'border-box',
                              border: 'none',
                              padding: 0,
                              font: 'inherit',
                              textAlign: align.textAlign,
                            }}
                          />
                        ) : (
                          view.texts[i]
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </QtScrollViewport>
        {menu && (
          <div
            role="menu"
            data-table-menu=""
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              left: menu.x,
              top: menu.y,
              zIndex: 1000,
              background: '#ffffff',
              border: '1px solid #a0a0a0',
              boxShadow: '2px 2px 4px rgba(0, 0, 0, 0.3)',
              padding: '2px 0',
              fontSize: 12,
              minWidth: 140,
            }}
          >
            <div
              role="menuitem"
              tabIndex={-1}
              style={{ padding: '3px 16px', cursor: 'default', whiteSpace: 'nowrap' }}
              onClick={() => {
                setMenu(null);
                if (csv) copyText(csv);
              }}
            >
              {COPY_CSV_LABEL}
            </div>
          </div>
        )}
      </div>
      {inert.note}
    </>
  );
}
