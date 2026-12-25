// The ROI drag of a `live-image` camera: caQtDM's caCamera writes the region
// a left-button drag draws to its four `ROI_writeChannels`
// (`caqtdm_lib.cpp:11108-11198`, `ctl/cacamera.cpp:142-143, 404-477`).
//
// CANOPY writes the four channels as one act through `useGatedWrites` only:
// one run, one confirm, nothing on any channel when the act is declined,
// refused, blocked or inert. The rules:
//   - Types: only `corners`, `upper-left-lower-right` and `center-size` write,
//     and only with exactly four named channels; `point` (two channels) and
//     any other count write nothing (the run-time backstop of the converter's
//     own rule).
//   - Simple view: the mouse is ignored, nothing is written.
//   - Values: per type, from the press point P1 and the pointer P2 in image
//     coordinates, fractional and unclamped, sent as doubles.
//   - Timing: while the gate would not ask (`willAsk()` false), at most one
//     quiet run per 200 ms while the rectangle changed, plus the final
//     rectangle on release; while it would ask, one run on release only. The
//     last-sent memory is cleared at the press, and nothing is sent before the
//     pointer has moved since the press: a press without a drag writes
//     nothing, and no run carries the press point with an earlier drag's
//     corner (caQtDM does, on its timer; ND-13).
//   - No size: an `upper-left-lower-right` drag with no width or no height is
//     no region and writes nothing, on a tick or on release. caQtDM writes
//     0, 0, 0, 0. After such an end the last region the drag wrote stands.
//   - Marker: the written ROI stays drawn as the green write marker until the
//     next drag replaces it.

import type { GatedWriteResult } from '../writeGate/useGatedWrite.js';
import type { GatedWritesValues, GatedWritesWriteOptions } from '../writeGate/useGatedWrites.js';
import { CHANNEL_NOT_NAMED_REASON } from '../writeGate/useGatedWrites.js';
import { wasSent } from '../writeGate/types.js';

/** caQtDM's `writeTimer` period (`cacamera.cpp:142-143`). */
export const ROI_WRITE_PERIOD_MS = 200;

/** caQtDM's write marker colour (`Qt::green`, `imagewidget.cpp:243`). */
export const WRITE_MARKER_COLOR = '#00ff00';

/** The ROI write types that write, each with four channels. */
export type RoiWriteType = 'corners' | 'upper-left-lower-right' | 'center-size';
/** Every {@link RoiWriteType}, in the contract's order. */
export const ROI_WRITE_TYPES: readonly RoiWriteType[] = [
  'corners',
  'upper-left-lower-right',
  'center-size',
];

/** Why a ROI whose write type and channels do not match writes nothing. */
export const ROI_CHANNELS_MISMATCH_REASON =
  'The ROI write type does not match its channels: nothing is written';

/** A point in image coordinates (pixels of the frame, fractional, unclamped). */
export interface RoiPoint {
  readonly x: number;
  readonly y: number;
}

/** The four values of a ROI write, in channel order. */
export type RoiValues = readonly [number, number, number, number];

/**
 * The values a drag from `p1` to `p2` writes for `type`; null, nothing written,
 * for an `upper-left-lower-right` region with no width or no height.
 */
export function roiValues(type: RoiWriteType, p1: RoiPoint, p2: RoiPoint): RoiValues | null {
  switch (type) {
    case 'corners':
      return [p1.x, p1.y, p2.x, p2.y];
    case 'upper-left-lower-right': {
      if (p1.x === p2.x || p1.y === p2.y) return null;
      return [
        Math.min(p1.x, p2.x),
        Math.min(p1.y, p2.y),
        Math.max(p1.x, p2.x),
        Math.max(p1.y, p2.y),
      ];
    }
    case 'center-size':
      return [(p1.x + p2.x) / 2, (p1.y + p2.y) / 2, Math.abs(p2.x - p1.x), Math.abs(p2.y - p1.y)];
  }
}

/** What a `live-image`'s ROI write props allow. */
type RoiWriteRule =
  /** No ROI write: no type, `none`, or simple view. Not a writer. */
  | { readonly kind: 'none' }
  /** A writer that writes nothing: the reason it is inert. */
  | { readonly kind: 'refused'; readonly reason: string }
  | { readonly kind: 'writes'; readonly type: RoiWriteType; readonly channels: readonly string[] };

const named = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** The ROI write rule of a `live-image`'s props. */
export function roiWriteRule(props: Readonly<Record<string, unknown>>): RoiWriteRule {
  const type = props.roiWriteType;
  if (type === undefined || type === null || type === 'none' || props.simpleView === true) {
    return { kind: 'none' };
  }
  const list: readonly unknown[] = Array.isArray(props.roiWriteChannels)
    ? props.roiWriteChannels
    : [];
  if (!ROI_WRITE_TYPES.includes(type as RoiWriteType) || list.length !== 4) {
    return { kind: 'refused', reason: ROI_CHANNELS_MISMATCH_REASON };
  }
  if (!list.every(named)) return { kind: 'refused', reason: CHANNEL_NOT_NAMED_REASON };
  return { kind: 'writes', type: type as RoiWriteType, channels: list as readonly string[] };
}

/**
 * The ROI write rule of a `live-image` as it is drawn: in scan mode (while
 * `rowChannel` is set) the image has no ROI and writes nothing.
 */
export function drawnRoiRule(props: Readonly<Record<string, unknown>>): RoiWriteRule {
  return named(props.rowChannel) ? { kind: 'none' } : roiWriteRule(props);
}

/** Whether a final run wrote its values (nothing declined, refused, skipped or stopped). */
export function wroteAll(result: GatedWriteResult): boolean {
  if (result === 'passthrough') return true;
  if (result === 'skipped' || result === 'declined' || result.length === 0) return false;
  return result.every(wasSent);
}

/** What a drag needs from its widget, read at each gesture. */
export interface RoiDragHost {
  /** The write type while the ROI writes now, else null (not a writer, inert). */
  writeType(): RoiWriteType | null;
  /** Whether a run now would open a dialog (`GatedWrites.willAsk`). */
  willAsk(): boolean;
  write(values: GatedWritesValues, options?: GatedWritesWriteOptions): Promise<GatedWriteResult>;
  /** The write marker to draw, in image coordinates, or null for none. */
  showMarker(values: RoiValues | null, type: RoiWriteType | null): void;
}

const same = (a: RoiValues | null, b: RoiValues) => a !== null && a.every((v, i) => v === b[i]);

/**
 * One ROI drag at a time: `press` at pointer-down, `move` per pointer move,
 * `release` at pointer-up, `cancel` when the pointer is lost. The timer runs
 * from the press to the release, as caQtDM's `writeTimer`.
 */
export class RoiDrag {
  private p1: RoiPoint | null = null;
  private p2: RoiPoint | null = null;
  private type: RoiWriteType | null = null;
  private moved = false;
  private lastSent: RoiValues | null = null;
  /** The last region of this drag that was written during it, once its run is answered. */
  private written: Promise<RoiValues | null> = Promise.resolve(null);
  private timer: ReturnType<typeof setInterval> | null = null;

  private readonly host: RoiDragHost;
  private readonly period: number;

  constructor(host: RoiDragHost, period = ROI_WRITE_PERIOD_MS) {
    this.host = host;
    this.period = period;
  }

  /** Whether a drag is in progress. */
  get active(): boolean {
    return this.p1 !== null;
  }

  /** The pointer went down at `p`: a drag starts when the ROI writes now. */
  press(p: RoiPoint): void {
    this.stop();
    const type = this.host.writeType();
    if (type === null) return;
    this.p1 = p;
    this.p2 = p;
    this.type = type;
    this.moved = false;
    this.lastSent = null;
    this.written = Promise.resolve(null);
    this.timer = setInterval(() => this.tick(), this.period);
  }

  move(p: RoiPoint): void {
    if (this.p1 === null || this.type === null) return;
    this.p2 = p;
    if (p.x !== this.p1.x || p.y !== this.p1.y) this.moved = true;
    if (this.moved) this.host.showMarker(this.values(), this.type);
  }

  /**
   * The pointer went up: the final rectangle, once, when the pointer moved. A
   * drag that ends with no region writes none: the last one it wrote stands.
   */
  release(): void {
    const type = this.type;
    const moved = this.moved;
    const values = this.values();
    this.stop();
    if (!moved || type === null) return;
    if (this.host.writeType() !== type) {
      this.host.showMarker(null, null);
      return;
    }
    if (values === null) {
      void this.written.then((last) => {
        if (!this.active) this.host.showMarker(last, last === null ? null : type);
      });
      return;
    }
    void this.host.write(values).then((result) => {
      if (!wroteAll(result) && !this.active) this.host.showMarker(null, null);
    });
  }

  /** The pointer was lost: the drag ends without its final run. */
  cancel(): void {
    this.stop();
  }

  /** Stops the timer and forgets the drag. */
  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.p1 = null;
    this.p2 = null;
    this.type = null;
    this.moved = false;
  }

  private values(): RoiValues | null {
    if (this.p1 === null || this.p2 === null || this.type === null) return null;
    return roiValues(this.type, this.p1, this.p2);
  }

  private tick(): void {
    if (!this.moved || this.type === null) return;
    if (this.host.writeType() !== this.type || this.host.willAsk()) return;
    const values = this.values();
    if (values === null || same(this.lastSent, values)) return;
    this.lastSent = values;
    const run = this.host.write(values, { quiet: true });
    const before = this.written;
    this.written = run.then((result) => (wroteAll(result) ? values : before));
  }
}
