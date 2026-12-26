// The exception list joined to the read-only frame. A writer on the exception
// list (`--exceptions`, its `exception (...)` lines) that is drawn and does
// nothing at all on its gesture must say so: it carries the read-only frame,
// as any control that writes nothing does (ND-105). One that changes
// something (its value, a local mark, the screen, a page, a reload, any PUT)
// acts, and its exception line says how. Kept unframed only on a fact the
// writers pass records, never on a widget id or an exception reason: a lost
// one (the lost cue alone, ND-105), a page sender (its press switches its
// page) and a covered one (the hit test where its gesture presses lands on
// another node: an operator cannot reach it), unless a press in its
// alternative state (the covering node's `visible` rule false) reached it:
// then that press decides. A writer on loc:// channels only
// acts when the record shows its local write: a probe read the channel's value
// change, or the value it wrote equals the one it had (both recorded); a
// screen or value change alone (a pointer readout) is no local write.

import { hasUnexpandedMacro } from '../e2e/hareFrames.js';

/** What the writers pass records of one writer (check.rc.ts), as this join reads it. */
export interface WriterRow {
  node: string;
  /** The writer's screen instance (`data-instance`); '' or absent on the screen itself. */
  instance?: string;
  /** The writer's IR type. */
  type?: string;
  /** The write the writer makes (`put`, `local`, `page-change`, ...). */
  write?: string;
  wrote?: boolean;
  puts?: number;
  putsAny?: number;
  valueChanged?: boolean;
  screenChanged?: boolean;
  pageChanged?: boolean;
  screenReloaded?: boolean;
  urlChanged?: string | false;
  /** The channels the writer writes (the inventory's `writeChannels`). */
  writeChannels?: readonly string[];
  /** Each loc:// channel it writes, as a probe read it before and after the gesture. */
  local?: readonly { channel: string; before: string | null; after: string | null }[];
  /** A write of the value the channel already had: the value written and the prior one. */
  localSame?: { written: string; prior: string } | null;
  /**
   * A covered writer pressed once more with the `visible` rule of the node
   * `hidden` (what covers it, or above that) answering false: whether the
   * press then reached it, wrote, and found it framed. `hidden` null: no such
   * rule, it is covered in every state.
   */
  coveredRetry?: {
    hidden: string | null;
    hit?: boolean | null;
    wrote?: boolean;
    readOnlyFrame?: boolean | null;
  } | null;
  result?: string;
  outline?: unknown;
  error?: string;
  skipped?: string;
  /** What the gesture did, as the pass words it. */
  did?: string;
  /**
   * The IR node is a camera image with no write path (no `roiWriteChannels`)
   * that draws no control: a readout in the IR (inventory.mjs).
   */
  irReadout?: boolean;
  /**
   * What the writer showed before its gesture: `readOnlyFrame`, its
   * `[data-canopy-read-only]` layer; `lostCue`, its lost cue; `marks`, the
   * checked state of its boxes and radios; `hit`, whether the topmost element
   * where its gesture presses is the writer or inside it (false: covered).
   */
  cue?: {
    readOnlyFrame?: boolean;
    lostCue?: boolean;
    marks?: readonly string[];
    hit?: boolean | null;
    /** The hover a pointer where its gesture presses shows: the nearest `title`. */
    hover?: string | null;
  } | null;
  /** The same after the gesture. */
  after?: { marks?: readonly string[] } | null;
}

/**
 * A writer's key in the exception list: its node, after its instance key when
 * it lies in an embedded screen (`/1:w-101 w-012`). An included screen mounted
 * twice has the same node ids in both instances.
 */
export const writerKey = (r: { instance?: string; node: string }): string =>
  r.instance ? `${r.instance} ${r.node}` : r.node;

/**
 * The exception lines of a list, by screen, then writer key (node, or instance
 * and node: `- **exception (why): tests /0:w-100 w-012**`), with each one's reason.
 */
export function exceptionsOf(spec: string): Map<string, Map<string, string>> {
  const all = new Map<string, Map<string, string>>();
  for (const m of spec.matchAll(/^- \*\*exception \(([^)]*)\): (\S+) (?:(\/\S+) )?(w-\d+)\*\*/gm)) {
    const [, reason, screen, instance, node] = m;
    if (!all.has(screen)) all.set(screen, new Map());
    all.get(screen)!.set(writerKey({ instance, node }), reason);
  }
  return all;
}

/**
 * Whether every channel the writer writes still holds an unexpanded macro: no
 * server answers it, so the writer is expected not connected and writing nothing.
 */
export const neverConnects = (r: WriterRow): boolean =>
  (r.writeChannels?.length ?? 0) > 0 && r.writeChannels!.every(hasUnexpandedMacro);

/**
 * The exception list at `path`, read with `read`. The writers audit never runs
 * without it: no path, a list that cannot be read, or one with no exception
 * line throws, naming the path.
 */
export function loadExceptions(
  path: string | undefined,
  read: (path: string) => string
): Map<string, Map<string, string>> {
  if (!path) throw new Error('writers pass: no exceptions list (RC_EXCEPTIONS is not set)');
  let text: string;
  try {
    text = read(path);
  } catch (error) {
    throw new Error(`writers pass: cannot read the exceptions list ${path}: ${String(error)}`, {
      cause: error,
    });
  }
  const all = exceptionsOf(text);
  if (all.size === 0)
    throw new Error(`writers pass: the exceptions list ${path} has no exception line`);
  return all;
}

/** Whether the writer was drawn and its gesture ran (else its own exception line covers it). */
function drawn(r: WriterRow): boolean {
  return (
    r.result !== 'not visible' &&
    r.outline == null &&
    r.error === undefined &&
    r.skipped === undefined &&
    r.cue != null
  );
}

/** Whether every channel the writer writes is loc://. */
function localOnly(r: WriterRow): boolean {
  const out = r.writeChannels ?? [];
  return out.length > 0 && out.every((c) => c.startsWith('loc://'));
}

/** Whether the record shows a local write: a value the probe saw change, or the same value set. */
function localWrote(r: WriterRow): boolean {
  return (r.local ?? []).some((l) => l.before !== l.after) || r.localSame != null;
}

/** Whether the gesture changed nothing at all (for a local writer: wrote nothing local). */
function didNothing(r: WriterRow): boolean {
  const local = localOnly(r);
  return (
    (local ? !localWrote(r) : r.wrote !== true) &&
    (r.puts ?? 0) === 0 &&
    (r.putsAny ?? 0) === 0 &&
    (local || r.valueChanged !== true) &&
    (local || r.screenChanged !== true) &&
    r.pageChanged !== true &&
    r.screenReloaded !== true &&
    (r.urlChanged ?? false) === false &&
    JSON.stringify(r.cue?.marks ?? []) === JSON.stringify(r.after?.marks ?? r.cue?.marks ?? [])
  );
}

/** The hover of a control with no channel, which stays live (the widgets' NO_CHANNEL_WRITES_NOTHING). */
const NO_CHANNEL_HOVER = 'Writes nothing: no channel';

/** Why a writer that does nothing is kept unframed (a recorded fact), or null. */
function keptUnframed(r: WriterRow): string | null {
  if (r.cue?.lostCue === true) return 'lost: the lost cue alone (ND-105)';
  if (r.write === 'page-change') return 'page sender: its press switches its page';
  if (r.cue?.hit === false) return 'covered: another node lies where its gesture presses';
  if (r.irReadout === true)
    return "a readout in the IR: the source's write channels are not carried";
  if (marked(r)) return 'steps its own mark: a local toggle, live';
  if (r.write === 'no-channel' && r.cue?.hover === NO_CHANNEL_HOVER)
    return 'no channel; the gesture changes only its own display; hover says it writes nothing';
  return null;
}

/** One finding of the audits below: the writer and what is wrong. */
interface Problem {
  /** The writer's instance key, when it lies in an embedded screen. */
  instance?: string;
  node: string;
  problem: string;
}

const problemOf = (r: WriterRow, problem: string): Problem =>
  r.instance ? { instance: r.instance, node: r.node, problem } : { node: r.node, problem };

/**
 * Whether the gesture wrote: a PUT on its own channels, a recorded local write, a page change, a reload.
 * A writer with no channel writes nothing: only a PUT or a reload (a command such as Reload) counts,
 * never the changed look of its own item or text.
 */
function wrote(r: WriterRow): boolean {
  if (r.write === 'no-channel') return (r.puts ?? 0) > 0 || r.screenReloaded === true;
  return (
    r.wrote === true ||
    (r.puts ?? 0) > 0 ||
    localWrote(r) ||
    r.pageChanged === true ||
    r.screenReloaded === true
  );
}

/** Whether the gesture stepped a mark of the writer's own (a box, a radio): no write. */
function marked(r: WriterRow): boolean {
  return (
    JSON.stringify(r.cue?.marks ?? []) !== JSON.stringify(r.after?.marks ?? r.cue?.marks ?? [])
  );
}

/**
 * Every writer row of one screen's `writable: true` pass against its
 * exception lines. A row that wrote (wrote) must have no line; one that did
 * not (a mark of its own stepped is no write; or not drawn) must have one,
 * and if drawn, carry the read-only frame or a recorded fact that keeps it
 * unframed (keptUnframed). A covered writer whose second press reached it is
 * judged by that press. An error fails any row.
 */
export function auditAllowed(
  rows: readonly WriterRow[],
  exceptions: ReadonlyMap<string, string>
): Problem[] {
  const out: Problem[] = [];
  for (const r of rows) {
    if (r.skipped !== undefined) continue;
    if (r.error !== undefined) {
      out.push(problemOf(r, `error: ${r.error}`));
      continue;
    }
    const listed = exceptions.has(writerKey(r));
    const retry = r.cue?.hit === false && r.coveredRetry?.hit === true ? r.coveredRetry : null;
    const isDrawn = r.result !== 'not visible' && r.outline == null && r.cue != null;
    const acts = retry ? retry.wrote === true : isDrawn && wrote(r);
    if (neverConnects(r)) {
      // Its channels never connect: the expected record is "not connected, no write".
      if (acts) out.push(problemOf(r, 'wrote to a channel that never connects'));
      else if (r.cue?.lostCue !== true)
        out.push(problemOf(r, 'its channel never connects, and it does not show the lost cue'));
      continue;
    }
    if (acts && listed) {
      out.push(problemOf(r, 'wrote, but has an exception line'));
      continue;
    }
    if (acts) continue;
    if (!listed) {
      out.push(problemOf(r, 'did nothing, and has no exception line'));
      continue;
    }
    if (!isDrawn) continue;
    const framed = retry ? retry.readOnlyFrame === true : r.cue?.readOnlyFrame === true;
    if (framed) continue;
    if (!retry && keptUnframed(r) !== null) continue;
    out.push(problemOf(r, 'did nothing and is unframed, with no recorded fact to keep it so'));
  }
  return out;
}

/** The `writable: false` pass: any PUT, or an error, fails a row. */
export function auditDenied(rows: readonly WriterRow[]): Problem[] {
  const out: Problem[] = [];
  for (const r of rows) {
    if (r.skipped !== undefined) continue;
    if (r.error !== undefined) {
      out.push(problemOf(r, `error: ${r.error}`));
      continue;
    }
    const puts = Math.max(r.puts ?? 0, r.putsAny ?? 0);
    if (puts > 0) out.push(problemOf(r, `${puts} PUT while its channel denies writes`));
  }
  return out;
}

/**
 * The writers of `rows` (one screen, `writable: true`) on its exception list
 * that are drawn and do nothing on their gesture: `fails`, those with no
 * read-only frame; `exempt`, those kept unframed, each with why.
 */
export function joinFrames(
  rows: readonly WriterRow[],
  exceptions: ReadonlyMap<string, string>
): { fails: string[]; exempt: { node: string; why: string }[] } {
  const fails: string[] = [];
  const exempt: { node: string; why: string }[] = [];
  for (const r of rows) {
    const reason = exceptions.get(writerKey(r));
    // A writer with no channel did nothing unless it wrote: its own display may change.
    const nothing = r.write === 'no-channel' ? !wrote(r) : didNothing(r);
    if (reason === undefined || !drawn(r) || !nothing) continue;
    const retry = r.coveredRetry;
    if (r.cue?.hit === false && retry?.hit === true) {
      // Covered, then pressed where it is reachable: judged by that press.
      if (retry.wrote !== true && retry.readOnlyFrame !== true) fails.push(writerKey(r));
      continue;
    }
    if (r.cue?.readOnlyFrame === true) continue;
    const why = keptUnframed(r);
    if (why === null) fails.push(writerKey(r));
    else exempt.push({ node: writerKey(r), why });
  }
  return { fails, exempt };
}
