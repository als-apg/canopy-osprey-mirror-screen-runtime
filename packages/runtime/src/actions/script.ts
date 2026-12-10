// The `run_script` action: a script the source screen runs (a Phoebus script
// action, Jython or JavaScript, in a file or embedded in the screen).
//
// The viewer runs no scripts. A node keeps the action so it can say so: a
// node whose actions are all scripts is inert, with a hover naming them, and
// a menu lists the script unavailable (dispatch.ts `unavailableReason`).

export interface RunScriptAction {
  type: 'run_script';
  /** The script file, when the script is not embedded in the screen. */
  file?: string;
  description?: string;
}

export function isRunScriptAction(value: unknown): value is RunScriptAction {
  if (typeof value !== 'object' || value === null) return false;
  const action = value as Record<string, unknown>;
  return (
    action.type === 'run_script' &&
    (action.file === undefined || typeof action.file === 'string') &&
    (action.description === undefined || typeof action.description === 'string')
  );
}
