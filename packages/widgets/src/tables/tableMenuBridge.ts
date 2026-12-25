/**
 * The bridge between a `waveform-table` and the context menu that offers
 * caQtDM's "Copy Data as CSV" and "Paste Data as CSV".
 *
 * One handle per rendered table, never a registry keyed by node id: one `.ui`
 * embedded twice, or a dock tile, repeats node ids with different macros. The
 * renderer creates a handle for each table it draws, passes it to the widget
 * as the `menuHandle` prop and gives the same handle to that table's PV menu.
 * The widget fills it: `copyCsv` always, `paste` only while the table can
 * write now (`null` otherwise).
 */
export interface TableMenuHandle {
  /** The table's cells as caQtDM's `copyDataCSV` writes them; `''` when there is no data. */
  copyCsv(): string;
  /** Writes the clipboard text as caQtDM's `pasteDataCSV`; `null` while the table cannot write. */
  paste: ((text: string) => void) | null;
}

/** The menu item that copies the table (caQtDM's `COPYDATACSV`). */
export const COPY_CSV_LABEL = 'Copy Data as CSV';

/** The menu item that pastes into the table (caQtDM's `PASTEDATACSV`). */
export const PASTE_CSV_LABEL = 'Paste Data as CSV';

/** A fresh handle: nothing to copy and no paste until a table fills it. */
export function createTableMenuHandle(): TableMenuHandle {
  return { copyCsv: () => '', paste: null };
}

/** Sets what a handle's `copyCsv` returns; the widget calls it for the handle it is given. */
export function fillTableMenuCopy(handle: TableMenuHandle, copyCsv: () => string): void {
  handle.copyCsv = copyCsv;
}

/**
 * Sets a handle's `paste`: the widget's paste while the table can write now
 * (`editable`, its gate not inert), `null` otherwise.
 */
export function fillTableMenuPaste(
  handle: TableMenuHandle,
  paste: ((text: string) => void) | null
): void {
  handle.paste = paste;
}

/** Whether `value` is a handle the widget can fill (props are untyped). */
export function isTableMenuHandle(value: unknown): value is TableMenuHandle {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { copyCsv?: unknown }).copyCsv === 'function' &&
    'paste' in value
  );
}
