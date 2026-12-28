// "Log this view" and "Add to open draft" on a tool tab: hand the record and
// the picture of what the tool shows (record/toolRecord.ts) to the host's log
// (logTransport.ts). They exist for a tool whose config has `records`, and only
// with `screenLog` in config.json; the second only while the route names an
// open draft.
//
// useToolLog says what a tab offers and runs it. A header draws those entries:
// the host's bar as buttons (workspace/host/headerComposer.ts), the viewer's
// own bars as a menu (LogMenu in workspace/tileHeaders.tsx). Both name the tab
// key, so a press is about the tab it was made in, whichever tile has the
// focus. One capture runs per tab; its entries are disabled until the log has
// answered.
//
// The open draft: LogMenu asks for it when it opens, as a screen's More menu
// does. The host does not say when its menu opens, so for the tab the host's
// bar shows, the page asks when the tab comes on view and when the window gets
// the focus back.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ViewerConfig } from '../config.js';
import { captureToolRecord } from '../record/toolRecord.js';
import { toolConfig, toolOf } from '../workspace/tools.js';
import { fileStem } from './files.js';
import { askOpenDraft, sendToLog, useOpenDraft } from './logTransport.js';

type Config = Readonly<Partial<ViewerConfig>>;

export const LOG_VIEW_ID = 'log-view';
export const ADD_VIEW_ID = 'add-view-to-draft';
export const LOG_VIEW_LABEL = 'Log this view';
export const ADD_VIEW_LABEL = 'Add to open draft';
export const VIEW_LOGGED = 'Draft created';
export const VIEW_ADDED = 'Added to draft';

/** One log action as a header shows it. */
export interface ToolLogEntry {
  readonly id: typeof LOG_VIEW_ID | typeof ADD_VIEW_ID;
  readonly label: string;
  /** A capture of this tab is running. */
  readonly disabled: boolean;
}

export interface ToolLog {
  /** The log actions tab `key` offers now, in order; none is an empty list. */
  entries(key: string | null): readonly ToolLogEntry[];
  /** Ask the route for the open draft. */
  askDraft(): void;
  /** Run entry `id` on tab `key`; false when the tab does not offer it now. */
  run(key: string, id: string): boolean;
}

const NONE: readonly ToolLogEntry[] = [];
const NOT_CAPTURING: ReadonlySet<string> = new Set();

/** Whether `config` lets the views of `tool` go to the log. */
export function canLogTool(config: Config | undefined, tool: string | undefined): boolean {
  if (config?.screenLog === undefined || tool === undefined) return false;
  if (toolConfig(config, tool) === undefined) return false;
  const entry = (config as Record<string, unknown>)[tool] as { records?: unknown };
  return entry.records !== undefined;
}

function entriesOf(hasDraft: boolean, disabled: boolean): readonly ToolLogEntry[] {
  const log: ToolLogEntry = { id: LOG_VIEW_ID, label: LOG_VIEW_LABEL, disabled };
  return hasDraft ? [log, { id: ADD_VIEW_ID, label: ADD_VIEW_LABEL, disabled }] : [log];
}

/**
 * The log actions of the page's tool tabs. `notify` gets each outcome as one
 * sentence. `hostKey` is the tool tab whose actions the host's bar shows, else
 * null.
 */
export function useToolLog(
  config: Config | undefined,
  notify: (message: string) => void,
  hostKey: string | null
): ToolLog {
  const path = config?.screenLog?.path;
  const draft = useOpenDraft();
  // The tabs being captured: the ref answers a second press before the render.
  const running = useRef(new Set<string>());
  const [capturing, setCapturing] = useState(NOT_CAPTURING);

  const hasDraft = draft !== null;
  const idle = useMemo(() => entriesOf(hasDraft, false), [hasDraft]);
  const busy = useMemo(() => entriesOf(hasDraft, true), [hasDraft]);
  const entries = (key: string | null) => {
    if (key === null || !canLogTool(config, toolOf(key))) return NONE;
    return capturing.has(key) ? busy : idle;
  };

  const askDraft = useCallback(() => {
    if (path !== undefined) void askOpenDraft(path);
  }, [path]);

  const inHost = canLogTool(config, toolOf(hostKey));
  useEffect(() => {
    if (!inHost) return undefined;
    askDraft();
    window.addEventListener('focus', askDraft);
    return () => window.removeEventListener('focus', askDraft);
  }, [inHost, hostKey, askDraft]);

  const run = (key: string, id: string) => {
    const tool = toolOf(key);
    const entry = entries(key).find((e) => e.id === id);
    if (path === undefined || tool === undefined || entry === undefined) return false;
    if (running.current.has(key)) return false;
    const adds = entry.id === ADD_VIEW_ID && draft !== null;
    const send = async () => {
      const { record, image } = await captureToolRecord(key);
      await sendToLog(path, { record, image, stem: fileStem(tool), ...(adds && { draft }) });
    };
    const set = (on: boolean) => {
      if (on) running.current.add(key);
      else running.current.delete(key);
      setCapturing(new Set(running.current));
    };
    set(true);
    void send()
      .then(
        () => notify(adds ? VIEW_ADDED : VIEW_LOGGED),
        (err: unknown) => {
          const reason = err instanceof Error ? err.message : String(err);
          notify(`${entry.label} failed: ${reason}`);
        }
      )
      .finally(() => set(false));
    return true;
  };

  return { entries, askDraft, run };
}
