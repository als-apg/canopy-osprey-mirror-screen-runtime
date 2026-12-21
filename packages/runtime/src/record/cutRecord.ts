// Fits a screen record under a byte limit by the cut order of
// docs/screen-record.md: seven stages, one after another, stopping at the
// first after which the record fits. Pure: the input is never changed.

import type {
  ScreenRecord,
  ScreenRecordCutStage,
  ScreenRecordWidget,
  ScreenRecordWrite,
} from './types.js';

const encoder = new TextEncoder();

/** The size of a record: the byte length of its compact UTF-8 JSON. */
export function recordBytes(record: ScreenRecord): number {
  return encoder.encode(JSON.stringify(record)).length;
}

/** Writes stage 3 keeps. */
const KEPT_WRITES = 100;

function hasSetpoint(widget: ScreenRecordWidget): boolean {
  return widget.channels.some((c) => c.write === 'setpoint');
}

/**
 * Returns `record` when it is no larger than `maxBytes`, otherwise a cut copy
 * whose `truncated` names the limit, the stages reached and the widgets and
 * writes dropped; the marker counts toward the size.
 *
 * Stages 3 to 6 drop one item at a time and stop as soon as the record fits;
 * stage 7 checks after each of its three steps. `stages` lists every stage
 * reached, `[1, …, k]`, also one that found nothing to drop. A record whose
 * format, screen identity and timestamps alone exceed the limit comes back
 * with all seven stages applied and still larger than `maxBytes`.
 */
export function cutRecord(record: ScreenRecord, maxBytes: number): ScreenRecord {
  if (recordBytes(record) <= maxBytes) return record;

  const full: ScreenRecord = JSON.parse(JSON.stringify(record)) as ScreenRecord;
  const totalWidgets = full.widgets.length;
  const totalWrites = full.writes.length;
  const stages: ScreenRecordCutStage[] = [];
  let widgets = full.widgets;
  let writes = full.writes;
  let view = full.view;
  let screen = full.screen;

  const build = (w: ScreenRecordWidget[], r: ScreenRecordWrite[]): ScreenRecord => ({
    ...full,
    screen,
    view,
    widgets: w,
    writes: r,
    truncated: {
      maxBytes,
      stages: [...stages],
      droppedWidgets: totalWidgets - w.length,
      droppedWrites: totalWrites - r.length,
    },
  });
  const fits = (w = widgets, r = writes): boolean => recordBytes(build(w, r)) <= maxBytes;

  /**
   * The fewest drops, 0 to `most`, after which the record fits, or `most`
   * when none do. Each drop removes at least as many bytes as the counters
   * gain, so fitting is monotone in the count and a binary search finds it.
   */
  const fewestDrops = (most: number, after: (n: number) => boolean): number => {
    if (most === 0 || after(0)) return 0;
    if (!after(most)) return most;
    let lo = 0; // does not fit
    let hi = most; // fits
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (after(mid)) hi = mid;
      else lo = mid;
    }
    return hi;
  };

  // 1. Drop widgets without channels.
  stages.push(1);
  widgets = widgets.filter((w) => w.channels.length > 0);
  if (fits()) return build(widgets, writes);

  // 2. Drop units, severity and limits from every channel.
  stages.push(2);
  widgets = widgets.map((w) => ({
    ...w,
    channels: w.channels.map((c) => {
      const rest = { ...c };
      delete rest.units;
      delete rest.severity;
      delete rest.limits;
      return rest;
    }),
  }));
  if (fits()) return build(widgets, writes);

  // 3. Drop the oldest writes until 100 remain.
  stages.push(3);
  {
    const n = fewestDrops(Math.max(0, writes.length - KEPT_WRITES), (k) =>
      fits(widgets, writes.slice(k))
    );
    writes = writes.slice(n);
  }
  if (fits()) return build(widgets, writes);

  // 4. Drop widgets with no setpoint channel, from the end of the list.
  stages.push(4);
  {
    const readbacks: number[] = [];
    for (let i = widgets.length - 1; i >= 0; i--) if (!hasSetpoint(widgets[i]!)) readbacks.push(i);
    const without = (k: number): ScreenRecordWidget[] => {
      const gone = new Set(readbacks.slice(0, k));
      return widgets.filter((_, i) => !gone.has(i));
    };
    widgets = without(fewestDrops(readbacks.length, (k) => fits(without(k), writes)));
  }
  if (fits()) return build(widgets, writes);

  // 5. Drop the remaining writes, oldest first.
  stages.push(5);
  writes = writes.slice(fewestDrops(writes.length, (k) => fits(widgets, writes.slice(k))));
  if (fits()) return build(widgets, writes);

  // 6. Drop the remaining widgets, from the end of the list.
  stages.push(6);
  {
    const n = fewestDrops(widgets.length, (k) =>
      fits(widgets.slice(0, widgets.length - k), writes)
    );
    widgets = widgets.slice(0, widgets.length - n);
  }
  if (fits()) return build(widgets, writes);

  // 7. Empty view, then screen.macros, then screen.source.
  stages.push(7);
  view = { tabs: {} };
  if (fits()) return build(widgets, writes);
  screen = { ...screen, macros: {} };
  if (fits()) return build(widgets, writes);
  screen = { ...screen, source: null };
  return build(widgets, writes);
}
