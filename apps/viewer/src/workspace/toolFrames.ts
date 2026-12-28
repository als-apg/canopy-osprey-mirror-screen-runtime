// The open tool tabs' frames, by tab key: the requests about records the
// viewer sends to a frame, and what it knows of the view the frame shows.
//
//   frames     TraceTab registers its iframe with a function that states the
//              tab's facts (tool, title, control target, value source), says
//              when the frame's document unloads, and passes on each `live` the
//              frame reports.
//   requests   capture() posts {type: 'canopy:tool-capture', version: 1, id,
//              maxBytes}, open() posts {type: 'canopy:tool-open', version: 1,
//              id, show, source, record}, both at location.origin. The answer
//              is the frame's own message `canopy:tool-captured` {part, image}
//              or `canopy:tool-opened` {linkable, query, live} with the same
//              id, or that type with {error}. A message from another window or
//              origin, or with another id, is no answer.
//   failures   Both reject with an Error whose message is one sentence for the
//              operator. It is a ToolNoAnswerError when the tool gave no
//              answer: no such frame, nothing within TOOL_REQUEST_TIMEOUT_MS,
//              or a frame that was closed or reloaded meanwhile.
//   target     view() names the control target the frame's live curves are of:
//              the one in force when its `live` last turned true, and the
//              present one while `live` is false or was never reported. A target
//              without a binding is not held: the page had not heard of one yet.

import type { ScreenRecord } from '@slaclab/canopy-screen-runtime';
import type { BackendBadgeState } from '../backendBadge.js';

export const TOOL_CAPTURE = 'canopy:tool-capture';
export const TOOL_CAPTURED = 'canopy:tool-captured';
export const TOOL_OPEN = 'canopy:tool-open';
export const TOOL_OPENED = 'canopy:tool-opened';
export const TOOL_REQUEST_VERSION = 1;

/** How long the viewer waits for a tool's answer. */
export const TOOL_REQUEST_TIMEOUT_MS = 10_000;

/** A control target as a record states it; `null` where the page has none (mock mode). */
export type RecordTarget = ScreenRecord['target'];

/** What the viewer knows of the view in a tool tab. */
export interface ToolView {
  /** The tool's id. */
  readonly tool: string;
  /** The title of the tab. */
  readonly title: string;
  readonly target: RecordTarget;
  readonly valueSource: ScreenRecord['valueSource'];
}

/** The page's control target as a record states it: the last known binding while the link is down. */
export function backendTarget(
  badge: Pick<BackendBadgeState, 'label' | 'binding' | 'link' | 'lastBinding'> | null
): RecordTarget {
  if (badge === null) return null;
  const { label, binding, link, lastBinding } = badge;
  return { label, binding: link === 'down' ? (lastBinding ?? binding) : binding };
}

export interface ToolCaptured {
  /** The tool's fields of the record, unchecked. */
  readonly part: unknown;
  /** The picture, a PNG of the same moment. */
  readonly image: Blob;
}

export interface ToolOpenRequest {
  /** `recorded`: every curve from the record; `live`: the settings with their live curves. */
  readonly show: 'live' | 'recorded';
  /** The record's source id. */
  readonly source: string;
  readonly record: object;
}

export interface ToolOpened {
  /** Whether an ordinary frame with `query` shows the same view. */
  readonly linkable: boolean;
  /** The tool's full query after opening. */
  readonly query: string;
  /** Whether the view has any live curve. */
  readonly live: boolean;
}

/** The tool gave no answer, as opposed to one that refuses. */
export class ToolNoAnswerError extends Error {
  override name = 'ToolNoAnswerError';
}

export interface ToolFrames {
  /**
   * Registers the iframe of tab `tabId`; `view` states the tab's facts with
   * the present target. The returned function unregisters it and ends its open
   * requests.
   */
  registerFrame(tabId: string, frame: HTMLIFrameElement, view: () => ToolView): () => void;
  /** The frame's document is gone: ends its open requests and forgets its `live`. */
  unloaded(tabId: string): void;
  /** The frame reported whether its view has any live curve. */
  setLive(tabId: string, live: boolean): void;
  /** The facts of the tab's view, with the frame's target (see the header); null without a frame. */
  view(tabId: string): ToolView | null;
  /** Asks the tool for its fields of the record, at most `maxBytes` of compact JSON, and a picture. */
  capture(tabId: string, maxBytes: number): Promise<ToolCaptured>;
  /** Asks the tool to show a record; its answer's `live` counts as reported. */
  open(tabId: string, request: ToolOpenRequest): Promise<ToolOpened>;
}

interface RegisteredFrame {
  readonly frame: HTMLIFrameElement;
  readonly view: () => ToolView;
  /** Ends one open request each. */
  readonly pending: Set<() => void>;
  live: boolean;
  /** The target when `live` last turned true, if it had a binding. */
  heldTarget: RecordTarget;
}

type Message = Record<string, unknown>;

const UNREADABLE = 'The tool gave an answer that the viewer cannot read.';

function reportLive(entry: RegisteredFrame, live: boolean): void {
  if (live === entry.live) return;
  const target = live ? entry.view().target : null;
  entry.live = live;
  entry.heldTarget = target?.binding == null ? null : target;
}

export function createToolFrames(): ToolFrames {
  const frames = new Map<string, RegisteredFrame>();
  let lastId = 0;

  /** Posts one request to the frame and resolves with the fields of its answer. */
  function request(
    entry: RegisteredFrame | undefined,
    type: string,
    replyType: string,
    fields: object
  ): Promise<Message> {
    const target = entry?.frame.contentWindow;
    if (!entry || !target) {
      return Promise.reject(new ToolNoAnswerError('This tool is not open any more.'));
    }
    lastId += 1;
    const id = lastId;
    return new Promise((resolve, reject) => {
      const end = () => {
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        entry.pending.delete(close);
      };
      const close = () => {
        end();
        reject(new ToolNoAnswerError('The tool was closed or reloaded before it answered.'));
      };
      const onMessage = (event: MessageEvent) => {
        if (event.source !== target || event.origin !== window.location.origin) return;
        const data: unknown = event.data;
        if (typeof data !== 'object' || data === null) return;
        const reply = data as Message;
        if (reply.type !== replyType || reply.id !== id) return;
        end();
        if (reply.version !== TOOL_REQUEST_VERSION) reject(new Error(UNREADABLE));
        else if (!('error' in reply)) resolve(reply);
        else if (typeof reply.error === 'string' && reply.error !== '') {
          reject(new Error(reply.error));
        } else reject(new Error(UNREADABLE));
      };
      const timer = setTimeout(() => {
        end();
        reject(
          new ToolNoAnswerError(
            `The tool did not answer within ${TOOL_REQUEST_TIMEOUT_MS / 1000} seconds.`
          )
        );
      }, TOOL_REQUEST_TIMEOUT_MS);
      entry.pending.add(close);
      window.addEventListener('message', onMessage);
      target.postMessage(
        { ...fields, type, version: TOOL_REQUEST_VERSION, id },
        window.location.origin
      );
    });
  }

  function endRequests(entry: RegisteredFrame): void {
    for (const close of [...entry.pending]) close();
  }

  return {
    registerFrame(tabId, frame, view) {
      const entry: RegisteredFrame = {
        frame,
        view,
        pending: new Set(),
        live: false,
        heldTarget: null,
      };
      frames.set(tabId, entry);
      return () => {
        if (frames.get(tabId) === entry) frames.delete(tabId);
        endRequests(entry);
      };
    },
    unloaded(tabId) {
      const entry = frames.get(tabId);
      if (!entry) return;
      reportLive(entry, false);
      endRequests(entry);
    },
    setLive(tabId, live) {
      const entry = frames.get(tabId);
      if (entry) reportLive(entry, live);
    },
    view(tabId) {
      const entry = frames.get(tabId);
      if (!entry) return null;
      const present = entry.view();
      return { ...present, target: entry.heldTarget ?? present.target };
    },
    async capture(tabId, maxBytes) {
      const { part, image } = await request(frames.get(tabId), TOOL_CAPTURE, TOOL_CAPTURED, {
        maxBytes,
      });
      if (!(image instanceof Blob)) throw new Error(UNREADABLE);
      return { part, image };
    },
    async open(tabId, { show, source, record }) {
      const entry = frames.get(tabId);
      const { linkable, query, live } = await request(entry, TOOL_OPEN, TOOL_OPENED, {
        show,
        source,
        record,
      });
      if (typeof linkable !== 'boolean' || typeof query !== 'string' || typeof live !== 'boolean') {
        throw new Error(UNREADABLE);
      }
      if (entry) reportLive(entry, live);
      return { linkable, query, live };
    },
  };
}

/** The page's frames: TraceTab registers them, the record functions ask them. */
export const toolFrames: ToolFrames = createToolFrames();
