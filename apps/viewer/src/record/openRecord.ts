// Opening a tool tab from a record the host holds. config.json names the route
// (`recordRestore.path`) only for a caller who may read the records.
//
//   GET <path>/<source id>
//     2xx          `{source, targets: [{label, binding}], sameTarget, record}`,
//                  or `{source, targets?, refused: <reason>}`
//     any other    `{detail}` says why, as one sentence or as `{code, detail}`
//
// The tab's frame loads with the page key `fromrecord=1`, so the tool draws
// nothing and connects to nothing until it is given the record. The record is
// fetched meanwhile, and sent (workspace/toolFrames.ts) once the frame says it
// is ready; a frame that reloaded itself says so again and gets it again.
//
// `recordOpenings` holds how the opening of each tab stands. RecordBar.tsx
// draws it above the tool. A failure keeps the tab, with its reason: one word
// of OpenFailure and one sentence for the operator.

import { TOOL_REQUEST_TIMEOUT_MS, ToolNoAnswerError, toolFrames } from '../workspace/toolFrames.js';
import type { RecordTarget, ToolFrames, ToolOpened } from '../workspace/toolFrames.js';
import { toolLabel } from '../workspace/tools.js';
import type { ShownRecord } from './viewState.js';

/** Why a record is not open. */
export type OpenFailure =
  | 'not_found'
  /** This viewer does not have the tool, or the tool keeps no records. */
  | 'tool_missing'
  /** The tool cannot read this version of its settings. */
  | 'settings_version'
  /** Any other refusal of the host or the tool. */
  | 'open_failed'
  /** The host or the tool did not answer. */
  | 'no_answer';

export interface OpenFailed {
  readonly reason: OpenFailure;
  /** One sentence for the operator. */
  readonly text: string;
}

/** A tool record, as the host hands it over. */
export interface ToolRecordReply {
  /** The control targets its data was taken on. */
  readonly targets: readonly RecordTarget[];
  /** Whether the host found all of them to be the target at the time of its answer. */
  readonly sameTarget: boolean;
  /** What the times of its curves span, in ms since 1970; null when none has data. */
  readonly span: { readonly from: number; readonly to: number } | null;
  /** The record itself, for the tool to read. */
  readonly record: object;
}

/** How the opening of a tab's record stands. */
export type RecordOpening = { readonly shown: ShownRecord } & (
  | { readonly phase: 'opening' }
  | {
      readonly phase: 'opened';
      readonly reply: ToolRecordReply;
      /** The tool said that its query alone shows the view: nothing in it is recorded. */
      readonly linkable: boolean;
    }
  | ({ readonly phase: 'failed' } & OpenFailed)
);

// ---- the reply -------------------------------------------------------------

const UNREADABLE: OpenFailed = {
  reason: 'open_failed',
  text: 'The host gave no usable answer.',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isTextOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === 'string';

/** The targets of the reply; null when one cannot be read. */
function parseTargets(raw: unknown): RecordTarget[] | null {
  if (!Array.isArray(raw)) return null;
  const targets: RecordTarget[] = [];
  for (const target of raw as unknown[]) {
    if (!isRecord(target)) return null;
    const { label, binding } = target;
    if (!isTextOrNull(label) || !isTextOrNull(binding)) return null;
    targets.push({ label, binding });
  }
  return targets;
}

/** What the curves' own times span. A reference or a trail belongs to its curve, whose time counts. */
function spanOf(curves: unknown): ToolRecordReply['span'] {
  const times = (Array.isArray(curves) ? (curves as unknown[]) : []).flatMap((curve) => {
    if (!isRecord(curve) || curve.parent !== null || !isRecord(curve.time)) return [];
    const { at, from, to } = curve.time;
    return [at, from, to].flatMap((time) => {
      const ms = typeof time === 'string' ? Date.parse(time) : NaN;
      return Number.isNaN(ms) ? [] : [ms];
    });
  });
  if (times.length === 0) return null;
  return {
    from: times.reduce((a, b) => Math.min(a, b)),
    to: times.reduce((a, b) => Math.max(a, b)),
  };
}

function parseReply(body: Record<string, unknown>, tool: string): ToolRecordReply | OpenFailed {
  const { sameTarget, record } = body;
  if (!isRecord(record)) {
    // A screen's reply holds its setpoints and no record.
    return 'screen' in body
      ? { reason: 'open_failed', text: 'It is the record of a screen, not of a tool.' }
      : UNREADABLE;
  }
  const targets = parseTargets(body.targets);
  if (targets === null || typeof sameTarget !== 'boolean') return UNREADABLE;
  const id = isRecord(record.tool) ? record.tool.id : undefined;
  if (record.kind !== 'tool' || typeof id !== 'string') return UNREADABLE;
  if (id !== tool) {
    return { reason: 'open_failed', text: `It is a record of the tool ${toolLabel(id)}.` };
  }
  return { targets, sameTarget, span: spanOf(record.curves), record };
}

/** Why the host does not hand the record over. */
function refusal(reason: unknown): OpenFailed {
  switch (reason) {
    case 'not_found':
      return { reason, text: 'The record was not found.' };
    case 'tool_missing':
      return { reason, text: 'This viewer does not have the tool, or the tool keeps no records.' };
    case 'settings_version':
      return { reason, text: 'The tool cannot read the version of its settings in this record.' };
    default:
      return typeof reason === 'string'
        ? { reason: 'open_failed', text: `The host refused: ${reason}.` }
        : UNREADABLE;
  }
}

/** The failure of a request the host did not serve: the body's sentence, else the status. */
function failure(response: Response, body: unknown): OpenFailed {
  const raw = isRecord(body) ? body.detail : undefined;
  const detail = isRecord(raw) ? raw.detail : raw;
  const said =
    typeof detail === 'string' && detail.trim() !== ''
      ? detail.trim()
      : `The host answered ${`${response.status} ${response.statusText}`.trim()}`;
  return {
    reason: response.status === 404 ? 'not_found' : 'open_failed',
    text: /[.!?]$/.test(said) ? said : `${said}.`,
  };
}

/** Ask the route at `path` for the record `source` of `tool`. Never rejects. */
export async function askToolRecord(
  path: string,
  source: string,
  tool: string,
  signal?: AbortSignal
): Promise<ToolRecordReply | OpenFailed> {
  try {
    const url = new URL(`${path}/${encodeURIComponent(source)}`, document.baseURI).href;
    const response = await fetch(url, { cache: 'no-store', signal });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) return failure(response, body);
    if (!isRecord(body) || body.source !== source) return UNREADABLE;
    return 'refused' in body ? refusal(body.refused) : parseReply(body, tool);
  } catch {
    return { reason: 'no_answer', text: 'The host did not answer.' };
  }
}

// ---- the openings ----------------------------------------------------------

export interface OpeningRequest {
  readonly shown: ShownRecord;
  /** The id of the tab's tool. */
  readonly tool: string;
  /** The route that hands the record over; undefined where this viewer has none. */
  readonly path: string | undefined;
  /** Called with the tool's answer each time it opened the record. */
  readonly onOpened: (opened: ToolOpened) => void;
  /** Where the tab's frame is registered (default: the page's frames). */
  readonly frames?: ToolFrames;
}

/** The opening of one mounted frame. */
export interface FrameOpening {
  /** The frame's document can take the record. */
  ready(): void;
  /** The frame is gone. */
  close(): void;
}

export interface RecordOpenings {
  /** Fetches the record of tab `tabId` and gives it to the tab's frame when that is ready. */
  start(tabId: string, request: OpeningRequest): FrameOpening;
  /** How the opening of tab `tabId` stands; null for a tab whose frame has no record. */
  get(tabId: string): RecordOpening | null;
  /** Calls `listener` after every change; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

export function createRecordOpenings(): RecordOpenings {
  const openings = new Map<string, { opening: RecordOpening }>();
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of [...listeners]) listener();
  };

  return {
    start(tabId, { shown, tool, path, onOpened, frames = toolFrames }) {
      const entry: { opening: RecordOpening } = { opening: { shown, phase: 'opening' } };
      openings.set(tabId, entry);
      const set = (opening: RecordOpening) => {
        entry.opening = opening;
        changed();
      };
      const request = new AbortController();
      const asked: Promise<ToolRecordReply | OpenFailed> =
        path === undefined
          ? Promise.resolve({
              reason: 'not_found',
              text: 'This viewer has no access to the records.',
            })
          : askToolRecord(path, shown.source, tool, request.signal);
      let isReady = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      // Each document of the frame is a turn; an answer to an earlier one is void.
      let turn = 0;

      const open = async () => {
        turn += 1;
        const mine = turn;
        const over = () => mine !== turn;
        clearTimeout(timer);
        if (entry.opening.phase !== 'opening') set({ shown, phase: 'opening' });
        const reply = await asked;
        if (over()) return;
        if ('reason' in reply) {
          set({ shown, phase: 'failed', ...reply });
          return;
        }
        const failed = (error: unknown) =>
          set({
            shown,
            phase: 'failed',
            reason: error instanceof ToolNoAnswerError ? 'no_answer' : 'open_failed',
            text: error instanceof Error ? error.message : String(error),
          });
        if (!isReady) {
          timer = setTimeout(
            () =>
              failed(
                new ToolNoAnswerError(
                  `The tool was not ready within ${TOOL_REQUEST_TIMEOUT_MS / 1000} seconds.`
                )
              ),
            TOOL_REQUEST_TIMEOUT_MS
          );
          return;
        }
        try {
          const opened = await frames.open(tabId, { ...shown, record: reply.record });
          if (over()) return;
          set({ shown, phase: 'opened', reply, linkable: opened.linkable });
          onOpened(opened);
        } catch (error) {
          if (!over()) failed(error);
        }
      };

      changed();
      void open();
      return {
        ready() {
          isReady = true;
          void open();
        },
        close() {
          turn = Infinity;
          clearTimeout(timer);
          request.abort();
          if (openings.get(tabId) === entry) openings.delete(tabId);
          changed();
        },
      };
    },
    get: (tabId) => openings.get(tabId)?.opening ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** The page's openings: TraceTab starts them, RecordBar draws them. */
export const recordOpenings: RecordOpenings = createRecordOpenings();
