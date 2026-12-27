// "Log this screen" and "Add to open draft": hand the picture and the record
// of a screen to the host's log (logTransport.ts). Without `screenLog` in
// config.json neither action exists.
//
// Picture and record are of the screen the action was pressed in, whichever
// tile has the focus. "Log this screen" always starts a new draft; "Add to
// open draft" is offered only while the route names one.

import { DocumentAdd, Notebook } from '@carbon/icons-react';
import type { ViewerConfig } from '../config.js';
import { screenRecordOf } from '../record/publish.js';
import { captureElementPng } from './capture.js';
import { fileStem } from './files.js';
import { sendToLog } from './logTransport.js';
import type { ScreenAction, ScreenActionContext } from './types.js';

export { askOpenDraft, useOpenDraft } from './logTransport.js';

export const LOG_SCREEN_ID = 'log-screen';
export const ADD_TO_DRAFT_ID = 'add-to-draft';

/** Send picture and record of the pressed screen, to `draft` or a new one. */
async function send(ctx: ScreenActionContext, draft?: string): Promise<void> {
  const path = ctx.config?.screenLog?.path;
  const { screen } = ctx;
  if (path === undefined || screen.element === null) return;
  // The record first: it is read at once, the picture takes a moment.
  const record = screenRecordOf(screen);
  if (record === null) throw new Error('The screen has no record');
  const image = await captureElementPng(screen.element);
  await sendToLog(path, { record, image, stem: fileStem(screen.id), draft });
}

function isAvailable(ctx: ScreenActionContext): boolean {
  return ctx.config?.screenLog !== undefined && ctx.screen.element !== null;
}

/** Start a new log draft with the screen's picture and record. */
export const logScreenAction: ScreenAction = {
  id: LOG_SCREEN_ID,
  label: 'Log this screen',
  icon: Notebook,
  isAvailable,
  run: async (ctx) => {
    await send(ctx);
    return { message: 'Draft created' };
  },
};

/** Add the screen's picture and record to the open draft `draft`. */
export function addToDraftAction(draft: string): ScreenAction {
  return {
    id: ADD_TO_DRAFT_ID,
    label: 'Add to open draft',
    icon: DocumentAdd,
    isAvailable,
    run: async (ctx) => {
      await send(ctx, draft);
      return { message: 'Added to draft' };
    },
  };
}

/**
 * `actions` and the log actions a head offers: none without the route, "Add
 * to open draft" only with an open draft.
 */
export function withLogActions(
  actions: readonly ScreenAction[],
  config: Readonly<Partial<ViewerConfig>> | undefined,
  draft: string | null
): readonly ScreenAction[] {
  if (config?.screenLog === undefined) return actions;
  return draft === null
    ? [...actions, logScreenAction]
    : [...actions, logScreenAction, addToDraftAction(draft)];
}
