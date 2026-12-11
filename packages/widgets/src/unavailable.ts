// Why a control cannot act here, one line per cause, worded only here.
//
// A control with nothing it can do here is inert through one seam: the node
// (ScreenRenderer) or the widget's write hook (`useGatedWrite`) sets
// `aria-disabled`, takes no click, draws the not-allowed look and shows these
// lines as its hover. A click that still reaches one (a node that mixes them
// with actions that run, a menu row) shows the same line as its toast.
//
// The causes: an action the viewer never runs (a host command, a script, a
// local file), and a write password it cannot ask for or cannot check.

/** An `execute` action: the viewer runs no host command. */
export function runsCommand(command: string): string {
  const text = command.trim();
  return `Runs ${text === '' ? 'a command' : text}; not available here`;
}

/** An `open_file` action: the viewer opens no local file. */
export function opensFile(file: string): string {
  return `Opens ${file}; not available here`;
}

/** A `run_script` action: the viewer runs no script (`file` empty when it is embedded). */
export function runsScript(file: string): string {
  const text = file.trim();
  return text === ''
    ? 'Runs a script; not available here'
    : `Runs the script ${text}; not available here`;
}

/** A node whose write password is in a form this viewer cannot check. */
export const PASSWORD_UNREADABLE =
  'Asks for a password in a form this viewer cannot check; not available here';

/** A node with a write password where this view has no password prompt. */
export const PASSWORD_NO_PROMPT =
  'Asks for a password, and this view cannot ask for one; not available here';
