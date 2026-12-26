// Drawing at most once per animation frame, always the latest value: a fast
// channel never builds a queue of frames to draw.

/** Schedules a callback for the next animation frame; returns a handle for `cancel`. */
export type RequestFrame = (callback: (time: number) => void) => number;
/** Cancels a callback scheduled by a {@link RequestFrame}. */
export type CancelFrame = (handle: number) => void;

/** A latest-wins drawing scheduler. */
export interface LatestFrame<T> {
  /** Offers a value; the next animation frame draws the latest value offered. */
  push(value: T): void;
  /** True while a value waits for its animation frame. */
  readonly pending: boolean;
  /** Drops the waiting value and its animation frame; later pushes schedule again. */
  cancel(): void;
}

/**
 * Calls `draw` on the next animation frame with the latest value pushed
 * before it. Pushes between two frames replace each other (latest wins); one
 * animation frame is requested at a time, never queued. `request` and
 * `cancelFrame` default to the browser's and are injectable for tests.
 */
export function latestFrame<T>(
  draw: (value: T) => void,
  request: RequestFrame = (cb) => requestAnimationFrame(cb),
  cancelFrame: CancelFrame = (h) => cancelAnimationFrame(h)
): LatestFrame<T> {
  let handle: number | null = null;
  let latest: { value: T } | null = null;
  const run = () => {
    handle = null;
    const next = latest;
    latest = null;
    if (next) draw(next.value);
  };
  return {
    push(value: T) {
      latest = { value };
      if (handle === null) handle = request(run);
    },
    get pending() {
      return latest !== null;
    },
    cancel() {
      if (handle !== null) cancelFrame(handle);
      handle = null;
      latest = null;
    },
  };
}
