// Which nodes write, and how a node the screen disables is drawn, by type and actions.

import type { MacroValues } from '@slaclab/canopy-screen-ir';
import { pageSendOf, roiWriteRule } from '@slaclab/canopy-screen-widgets';
import { readNodeActions } from '../actions/staged.js';
import type { RuntimeAction } from '../actions/staged.js';
import { isGateBypass } from '../channels.js';
import { substituteMacros } from '../macros.js';
import { pvRoleOf } from './collectPVs.js';

/**
 * Whether an action list holds a write that goes to the machine: a `write_pv`
 * to a machine channel, an `apply_staged` (staged values are machine
 * channels' only), a `restore_values` with a machine channel, or a
 * `queue_plan` (a plan moves the machine).
 */
export function hasMachineWrite(actions: readonly RuntimeAction[], macros: MacroValues): boolean {
  return actions.some(
    (a) =>
      a.type === 'apply_staged' ||
      a.type === 'queue_plan' ||
      (a.type === 'write_pv' && !isGateBypass(substituteMacros(a.pvName, macros))) ||
      (a.type === 'restore_values' &&
        a.pvs.some((pv) => !isGateBypass(substituteMacros(pv, macros))))
  );
}

/**
 * Whether an action list holds a write on any channel, a local one's
 * included: a `write_pv`, an `apply_staged`, a `restore_values` or a
 * `queue_plan`, or a `reload_display` (it restarts the screen, as a macro
 * chooser's choice does). A node's `writesBlockedReason` makes such a list
 * inert.
 */
export function hasWrite(actions: readonly RuntimeAction[]): boolean {
  return actions.some(
    (a) =>
      a.type === 'write_pv' ||
      a.type === 'apply_staged' ||
      a.type === 'restore_values' ||
      a.type === 'queue_plan' ||
      a.type === 'reload_display'
  );
}

/** The IR type the renderer draws as a macro chooser (macroChooser.tsx). */
export const MACRO_CHOOSER = 'macro-chooser';

/** The IR type of caQtDM's caWaveTable (WaveformTable.tsx), a writer when `editable`. */
export const WAVEFORM_TABLE = 'waveform-table';

/** The IR type of caQtDM's caCamera (LiveImage.tsx), a writer when its ROI writes. */
const LIVE_IMAGE = 'live-image';

/**
 * Whether a `live-image` writes its ROI: the widget's own `roiWriteRule` is not
 * `none`. A rule the widget refuses (a channel count other than the
 * type's) still counts: the image then draws inert with its reason.
 */
function writesRoi(props: Readonly<Record<string, unknown>>): boolean {
  return roiWriteRule(props).kind !== 'none';
}

/**
 * Whether a node writes: a control (its type gives its channels the
 * `control` role), a macro chooser (by its type: its enum `pv` is not a
 * control channel, but its choice reloads the screen), an `editable`
 * waveform table or a ROI-writing live image (their channels keep the
 * `readback` role), a node with a write among its actions, or a page sender.
 * Such a node is inert while its own or an ancestor's `visible` rule has no
 * answer; any other node draws as it would.
 */
export function isWriter(type: string, props: Readonly<Record<string, unknown>>): boolean {
  return (
    pvRoleOf(type) === 'control' ||
    type === MACRO_CHOOSER ||
    (type === WAVEFORM_TABLE && props.editable === true) ||
    (type === LIVE_IMAGE && writesRoi(props)) ||
    hasWrite(readNodeActions(props)) ||
    pageSendOf(props) !== null
  );
}

/**
 * The types drawn faded when the screen disables a node: the buttons, which Carbon gives
 * a disabled look and no read-only one. Every other widget shows a value or a
 * drawing and is drawn read-only at full opacity, as Carbon draws a read-only
 * field, so its value keeps its contrast; a container is not faded, and each
 * node under it is drawn by this rule.
 */
export const FADED_WHEN_DISABLED: ReadonlySet<string> = new Set([
  'pv-button',
  'regular-button',
  'related-display-button',
  'shell-command-button',
]);

/**
 * The controls a screen can disable that are drawn read-only, not faded: each
 * writes a value it also shows. Disabled, each one carries the read-only cue
 * ({@link ReadOnlyFrame}).
 */
export const READ_ONLY_CONTROLS: ReadonlySet<string> = new Set([
  'pv-text-input',
  'pv-spinbox',
  'pv-radio-group',
  'pv-slider',
  'pv-enum-combobox',
  'pv-checkbox',
  'pv-toggle',
  'pv-scrollbar',
]);
