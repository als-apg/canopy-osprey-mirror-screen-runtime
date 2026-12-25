// What the PV wrappers share: reading authored props, the no-state mark, and the
// words of a control that writes nothing. Imports no wrapper.

import { useLayoutEffect } from 'react';
import type { CSSProperties } from 'react';
import { alarmBorderStyle } from '../alarm.js';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { RenderProfile } from '../renderMode.js';
import type { WidgetProps } from '../types.js';
import { gatedWriteOptions } from '../writeGate/useGatedWrite.js';
import { writeDialogAction, writerKind } from '../record/writeKind.js';
import type { WriterType } from '../record/writeKind.js';
import { styleProp } from '../shared/styleProp.js';
import { textFace } from '../shared/textFace.js';
import { isDisabled, useSelfDisabled } from '../writeGate/inert.js';
import {
  BIT_NOT_ON_TEXT,
  BIT_NOT_VALID,
  BIT_VALUE_UNKNOWN,
  bitNotValid,
  bitRefusal,
} from './bits.js';
import type { BitTarget } from '../writeGate/types.js';
import { channelKind, holdsNoSingleValue, kindNotStated, stateRefusal } from './numericEntry.js';

/**
 * Whether a state widget shows "no state" for its own PV: a machine PV is
 * bound, it is not connected, and the widget renders live (an editor preview
 * keeps its design look). A disconnected PV's value is a placeholder (`0`),
 * never data, so state and value widgets draw nothing from it and carry
 * `data-pv-nostate="true"`. A `loc://` local never reaches a machine (the link
 * state skips it too): an undeclared local reads disconnected until it is
 * written, and its widget keeps its normal rendering.
 */
export function noState(pvName: unknown, pv: { connected: boolean }, isEditing: boolean): boolean {
  if (typeof pvName !== 'string') return false;
  const name = pvName.trim();
  return name !== '' && !name.startsWith('loc://') && !pv.connected && !isEditing;
}

/** The `data-pv-nostate` attribute, present only while there is no state to show. */
export function noStateAttr(nostate: boolean): { 'data-pv-nostate'?: 'true' } {
  return nostate ? { 'data-pv-nostate': 'true' } : {};
}

/**
 * The alarm frame of a state or control widget that asks for one
 * (`alarmSensitiveBorder: true`): the severity's colour from the profile's
 * palette while the channel is in alarm. A widget that does not ask, or sets
 * false, gets {}, whatever the profile's default.
 */
export function askedAlarmFrame(
  props: WidgetProps,
  severity: AlarmSeverity,
  profile: RenderProfile
): CSSProperties {
  return alarmBorderStyle(severity, props.alarmSensitiveBorder === true, profile.alarmPalette);
}

/**
 * A widget's own 1 px solid border in `color`, or no border for null, for an
 * element that also takes {@link askedAlarmFrame}. Never the `border`
 * shorthand: when an alarm clears, React removes the alarm's width, style and
 * colour, and the shorthand's go with them.
 */
export function ownBorder(color: string | null): CSSProperties {
  return color === null
    ? { borderStyle: 'none' }
    : { borderWidth: 1, borderStyle: 'solid', borderColor: color };
}

/** caQtDM's AL_WHITE (alarmdefs.h:35): the face of a lost widget in the `white` look. */
export const WHITE_FACE = '#ffffff';

/**
 * The gated-write options of a widget of type `type`: what its props ask, and
 * for the confirmation dialog its label and how the run writes
 * ({@link writerKind}: a setpoint is set, a command is pressed). `label` stands in for
 * the `label` prop where the widget names the run otherwise. Every write hook
 * of a widget takes its options from here, so a widget that writes is always
 * one the screen record knows as a writer.
 */
export function writerOptions(
  type: WriterType,
  props: WidgetProps,
  label: string | undefined = props.label as string | undefined
) {
  return gatedWriteOptions(props, {
    label,
    action: writeDialogAction(writerKind(type, props)),
  });
}

/**
 * The focus props of a field the screen disables (`enabled: false`): Carbon
 * draws it read-only, and it is out of the tab order, so the keyboard does not
 * stop where nothing can be typed. A press on it is the renderer's: it gives
 * the focus to nothing (ScreenRenderer's `pressTakesNoFocus`). Its disabled
 * state and reason stay on it for assistive technology. A field that is inert
 * for another reason (the gate, staging) keeps the focus, so the keyboard
 * reaches its reason.
 */
export function noFocusWhenDisabled(props: Readonly<Record<string, unknown>>): {
  tabIndex?: number;
} {
  return isDisabled(props) ? { tabIndex: -1 } : {};
}

/**
 * The hover of a check box, a combo box or an entry with no channel: it steps
 * its own mark, shows the item chosen or the text typed, as Qt's does, and
 * writes nothing.
 */
export const NO_CHANNEL_WRITES_NOTHING = 'Writes nothing: no channel';

/** Why a control that writes one value is inert on an array (or a table, an image). */
export const NOT_ONE_VALUE = 'Writes nothing: the channel does not hold a single value';

/** Why a control is inert on a channel whose source states no kind of value. */
export const KIND_NOT_STATED = 'Writes nothing: the kind of value the channel holds is not known';

/** A control's channel, as the reasons of its kind read it. */
interface KindOf {
  readonly address: string;
  readonly connected?: boolean;
  readonly valueKind?: unknown;
  readonly enumChoices?: readonly string[];
}

/** Why no control that writes one value writes to the channel, whatever it writes, else null. */
function notOneValue(pv: KindOf): string | null {
  return holdsNoSingleValue(pv) ? NOT_ONE_VALUE : kindNotStated(pv) ? KIND_NOT_STATED : null;
}

/** Tells the host of a control why it is inert, and returns the reason. */
function useTold(reason: string | null): string | null {
  useSelfDisabled(reason !== null, reason);
  return reason;
}

/**
 * Why a control that writes one value writes nothing to its channel, by the
 * channel's kind ({@link NOT_ONE_VALUE}, {@link KIND_NOT_STATED}), else
 * `noState`: why what it writes is no state of an enum channel (by default, that
 * the channel lists none).
 * The widget puts it in its inert reasons; its host is told too, and frames the
 * control read-only. `applies` false: the control has a rule of its own.
 */
export function useKindRefusal(
  pv: KindOf,
  applies = true,
  noState: string | null = stateRefusal([], pv)
): string | null {
  return useTold(!applies || pv.address === '' ? null : (notOneValue(pv) ?? noState));
}

/** Why a control that writes only numbers is inert on a string channel (a slider on an enum too). */
export const NOT_A_NUMBER = 'Writes nothing: the channel does not hold a number';

/** {@link useKindRefusal} for a control that writes numbers only: on every enum channel, and on text. */
export function useNumberRefusal(pv: KindOf): string | null {
  const kind = channelKind({ valueKind: pv.valueKind });
  return useTold(
    pv.address === ''
      ? null
      : (notOneValue(pv) ?? (kind === 'string' || kind === 'enum' ? NOT_A_NUMBER : null))
  );
}

/**
 * Why a control on one bit writes nothing from the word `current`, or null: its
 * `bit` is no bit, its channel holds text, no word is known, or one of the `targets` its next
 * gesture writes would be no state of an enum channel ({@link bitRefusal}).
 * `targets` null: it is on no bit. The host is told, and draws the control
 * read-only (a lost one tells it so itself), unless `tells` is false (a page
 * sender, which still switches its page).
 */
export function useBitRefusal(
  pv: {
    readonly address: string;
    readonly connected?: boolean;
    readonly valueKind?: unknown;
    readonly enumChoices?: readonly string[];
  },
  props: Readonly<Record<string, unknown>>,
  current: unknown,
  targets: readonly BitTarget[] | null,
  tells = true
): string | null {
  const reason =
    pv.address === ''
      ? null
      : bitNotValid(props)
        ? BIT_NOT_VALID
        : targets === null
          ? null
          : channelKind(pv) === 'string'
            ? BIT_NOT_ON_TEXT
            : bitRefusal(current, targets, {
                valueKind: channelKind(pv),
                states: pv.enumChoices,
              });
  const lost = reason === BIT_VALUE_UNKNOWN && pv.connected !== true;
  useSelfDisabled(tells && reason !== null && !lost, reason);
  return reason;
}

/** Why a toggle is inert while the channel that shows its state is not connected. */
export const STATE_UNKNOWN = 'The current state is not known, so it cannot be switched';

/**
 * {@link useKindRefusal} for a control that writes 1 or 0 because its screen
 * states no values, `next` at its next gesture: a string channel too, and an
 * enum channel of which `next` is no state. On one bit (`onBit`) the bit's own
 * reasons answer a string channel and an enum channel.
 */
export function useSwitchRefusal(
  pv: KindOf,
  applies: boolean,
  onBit: boolean,
  next: 0 | 1
): string | null {
  const text = channelKind({ valueKind: pv.valueKind }) === 'string';
  const whole = text ? NOT_A_NUMBER : stateRefusal([next], pv);
  return useTold(applies && pv.address !== '' ? (notOneValue(pv) ?? (onBit ? null : whole)) : null);
}

/**
 * Sets `title` on the element `selector` finds inside `ref`, for a library
 * control that keeps a title of its own there (Carbon's Dropdown field shows
 * its item as its title): the hover a pointer on it shows. The library
 * rewrites its title on a choice without a render here, so the title is set
 * again whenever it does. Null sets nothing.
 */
export function useTitleOnInner(
  ref: React.RefObject<HTMLElement | null>,
  selector: string,
  title: string | null
) {
  useLayoutEffect(() => {
    const el = ref.current?.querySelector(selector);
    if (!el || title === null) return;
    const prev = el.getAttribute('title');
    const keep = () => {
      if (el.getAttribute('title') !== title) el.setAttribute('title', title);
    };
    keep();
    const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(keep);
    observer?.observe(el, { attributes: true, attributeFilter: ['title'] });
    return () => {
      observer?.disconnect();
      if (el.getAttribute('title') !== title) return;
      if (prev === null) el.removeAttribute('title');
      else el.setAttribute('title', prev);
    };
  });
}

/** Inline colour and font of a widget's label text: only what the props set. */
export function labelStyle(props: WidgetProps): CSSProperties {
  const style: CSSProperties = { ...textFace(props) };
  const fg = styleProp(props.foregroundColor);
  if (fg !== undefined) style.color = fg;
  if (typeof props.fontSize === 'number' && props.fontSize > 0) style.fontSize = props.fontSize;
  return style;
}
