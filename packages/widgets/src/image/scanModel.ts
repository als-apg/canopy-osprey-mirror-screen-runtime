// The held image of a `live-image` in scan mode: caQtDM's caScan2D
// (`ctl/cascan2d.cpp:593-622, 665-677, 790-808`; `caqtdm_lib.cpp:6752-6790`).
//
// Every update is applied synchronously as it arrives (a raw
// `service.subscribe` callback, never `usePV`, which coalesces), so no row is
// lost. The rules:
//   - the width, height and row index are channel values cut to integers
//     (`(int) rvalue`);
//   - a data array is placed at the row the row index names, capped at the
//     width, only while width, height and row index are known, the index is
//     in range and that row is not yet filled: a filled row is kept;
//   - `newScanChannel` going to 0 clears the data and the filled rows; a
//     repeated value is ignored and a non-zero value does nothing (caQtDM's
//     MDA reload is a named difference);
//   - the hooks record the raw element 0 of each received array.
//
// The held image is normalised and colour-mapped by `scanIndices` (core).

/** caQtDM's `(int) rvalue` of a channel value, or null when it is not a number. */
function channelInt(value: unknown): number | null {
  if (typeof value === 'boolean') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

/** The held image of a scan and the rules that fill and clear it. */
export class ScanModel {
  /** Width and height from their channels; 0 while unknown. */
  width = 0;
  height = 0;
  /** The row index (YCPT), null until known. */
  row: number | null = null;
  /** The samples, row by row, `width × height` long. */
  data: Float32Array = new Float32Array(0);
  /** Data arrays received (connected, with samples), placed or not. */
  applied = 0;
  /** The raw element 0 of the last array received, null before the first. */
  latestSeq: number | null = null;
  /** True once an image is held to draw: a row was placed. */
  shown = false;

  private filled = new Uint8Array(0);
  private seqs = new Map<number, number>();
  private newScan: number | null = null;

  /** Applies the width channel; true when the image size changed. */
  setWidth(value: unknown): boolean {
    const w = channelInt(value);
    if (w === null || w === this.width) return false;
    this.resize(Math.max(0, w), this.height);
    return true;
  }

  /** Applies the height channel; true when the image size changed. */
  setHeight(value: unknown): boolean {
    const h = channelInt(value);
    if (h === null || h === this.height) return false;
    this.resize(this.width, Math.max(0, h));
    return true;
  }

  /** Applies the row index channel (YCPT). */
  setRow(value: unknown): void {
    const r = channelInt(value);
    if (r !== null) this.row = r;
  }

  /**
   * Applies the new-scan channel (YNEWDATA, `cascan2d.cpp:607-625`): a repeat
   * is ignored, 0 clears the data and the filled rows, any other value does
   * nothing. True when the image was cleared.
   */
  setNewScan(value: unknown): boolean {
    const v = channelInt(value);
    if (v === null || v === this.newScan) return false;
    this.newScan = v;
    if (v !== 0 || !(this.width > 0) || !(this.height > 0)) return false;
    this.data.fill(0);
    this.filled.fill(0);
    this.seqs.clear();
    return true;
  }

  /**
   * Applies one data array (`newArray`, `cascan2d.cpp:790-808`), its samples
   * as the widget reads them (`frameData`). Counts it and records its raw
   * element 0; true when it was placed as a new row.
   */
  applyRow(samples: ArrayLike<number> | null): boolean {
    if (!samples || samples.length === 0) return false;
    this.applied += 1;
    const seq = Number(samples[0]);
    this.latestSeq = seq;
    const row = this.row;
    if (!(this.width > 0) || !(this.height > 0) || row === null) return false;
    if (row < 0 || row >= this.height || this.filled[row]) return false;
    const n = Math.min(samples.length, this.width);
    const start = row * this.width;
    for (let i = 0; i < n; i++) this.data[start + i] = Number(samples[i]);
    this.filled[row] = 1;
    this.seqs.set(row, seq);
    this.shown = true;
    return true;
  }

  /** How many rows are filled (`data-rows-filled`). */
  rowsFilled(): number {
    return this.seqs.size;
  }

  /** The filled rows as `index:seq` pairs, by index, comma-separated (`data-row-seqs`). */
  rowSeqs(): string {
    return [...this.seqs.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([i, s]) => `${i}:${s}`)
      .join(',');
  }

  /**
   * A new size keeps the held samples in place in the flat buffer, as
   * caQtDM's `xdata` does, and the filled rows that still fit.
   */
  private resize(width: number, height: number): void {
    const data = new Float32Array(width * height);
    data.set(this.data.subarray(0, Math.min(this.data.length, data.length)));
    const filled = new Uint8Array(height);
    filled.set(this.filled.subarray(0, Math.min(this.filled.length, height)));
    for (const i of [...this.seqs.keys()]) if (i >= height) this.seqs.delete(i);
    this.data = data;
    this.filled = filled;
    this.width = width;
    this.height = height;
  }
}
