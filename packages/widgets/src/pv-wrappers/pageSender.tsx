// Page senders (`selectsPage`): what an activation of a button, combobox or radio
// group selects, and how that goes with the write the widget makes or does not make.

import { useMemo } from 'react';
import type { WidgetProps } from '../types.js';
import type { GatedWriteOptions } from '../writeGate/useGatedWrite.js';
import { pageSendOf, useSelectPage } from '../shared/pageSelection.js';
import type { PageSend } from '../shared/pageSelection.js';
import { hostInertReason, isDisabled, useInert } from '../writeGate/inert.js';
import type { Inert } from '../writeGate/inert.js';

/** The part of a sender's channel that decides whether it selects. */
interface SenderChannel {
  readonly address: string;
  readonly connected: boolean;
}

/**
 * A page sender's selection at one operator activation, with the activated
 * item's index; `acts` says whether a click selects now.
 */
interface PageSender {
  (index?: number): void;
  readonly acts: boolean;
}

/**
 * A page sender (`selectsPage`): the selection one operator activation makes,
 * or null for a widget that is no sender. Call it at the act, before the
 * write path, with the activated item's index (a radio group's state, a
 * combobox's position; nothing for a button, which selects its `page`).
 *
 * It selects whatever becomes of the write (writes off, an inert gate, a
 * declined or never-answered dialog, a channel served `writable === false`):
 * every sender of every type, one rule. It selects nothing while
 * editing, when the widget is disabled (`enabled` false), or when its stated
 * channel is not connected. The page is `page` when stated, else
 * `index + offset`; with neither, nothing.
 */
export function usePageSender(
  props: WidgetProps,
  channel: SenderChannel,
  isEditing: boolean | undefined
): PageSender | null {
  const selectPage = useSelectPage();
  const send = pageSendOf(props);
  const blocked =
    isEditing === true || isDisabled(props) || (channel.address !== '' && !channel.connected);
  const key = send === null ? null : JSON.stringify(send);
  return useMemo(() => {
    if (key === null) return null;
    const { target, axis, offset, page } = JSON.parse(key) as PageSend;
    const select = (index?: number) => {
      if (blocked) return;
      const at = page ?? (index === undefined ? undefined : index + offset);
      if (at === undefined) return;
      selectPage(axis === undefined ? { target, index: at } : { target, index: at, axis });
    };
    return Object.assign(select, { acts: !blocked });
  }, [key, blocked, selectPage]);
}

/**
 * A widget's gated-write options, for a page sender with `skipsWhileOff`: with
 * writes off it switches and attempts no write, as no other writer writes then.
 */
export function senderWrites(props: WidgetProps, options: GatedWriteOptions): GatedWriteOptions {
  return pageSendOf(props) === null ? options : { ...options, skipsWhileOff: true };
}

/** What a sender says when a click switches its page and writes nothing. */
function onlySwitchesReason(reason: string): string {
  const why = reason.trim().replace(/[.!?]$/, '');
  return `${why.charAt(0).toUpperCase()}${why.slice(1)}. This control only switches the page; it writes nothing.`;
}

/**
 * A widget's inert (`useInert`) for `reason`, as a page sender has it. While
 * a click switches its page (`acts`, see {@link PageSender}) and only its own
 * write is inert (`own` is the reason shown), it is not `aria-disabled`:
 * assistive technology would announce a control that acts as disabled. Its
 * hover and description then say that it only switches the page. Otherwise
 * (a disabled sender, one that does not act, a reason of another kind) it is
 * the widget's inert as it is.
 */
export function useSenderInert(reason: string | null, acts: boolean, own: string | null): Inert {
  const inert = useInert(reason);
  if (!acts || own === null || inert.reason !== own) return inert;
  const id = inert.attrs['aria-describedby'];
  const text = onlySwitchesReason(own);
  return {
    ...inert,
    reason: text,
    attrs: { 'aria-describedby': id, title: text },
    hover: { title: text },
    note: (
      <span id={id} hidden>
        {text}
      </span>
    ),
  };
}

/**
 * The index of the listbox option an event happened on (a combobox's list),
 * or undefined: its place among the options of its list.
 */
function optionIndexOf(el: Element | null): number | undefined {
  const option = el?.closest('[role="option"]');
  if (!option?.parentElement) return undefined;
  const all = Array.from(option.parentElement.querySelectorAll(':scope > [role="option"]'));
  const at = all.indexOf(option);
  return at < 0 ? undefined : at;
}

/**
 * The option of a combobox's list an event chooses: a click on an option, or
 * Enter or Space on the field while the list is open. Undefined for any other
 * event.
 */
export function chosenOption(e: React.MouseEvent | React.KeyboardEvent): number | undefined {
  if (!('key' in e)) return optionIndexOf(e.target as Element);
  if (e.key !== 'Enter' && e.key !== ' ') return undefined;
  const field = (e.target as Element).closest('[aria-expanded="true"]');
  const active = field?.getAttribute('aria-activedescendant');
  return active ? optionIndexOf(field!.ownerDocument.getElementById(active)) : undefined;
}

/**
 * A combobox page sender's act on choosing `option`. It selects at the act,
 * before the library sees it, so re-choosing the current item selects too;
 * `positionOf` turns the option's place in the list into the position the
 * sender selects with. `writeAt` then writes the chosen option in the same
 * act: the library reports a choice only after the selection has re-rendered
 * the screen, when a switch that left the combobox's own page has already
 * unmounted it (caQtDM writes, then emits activated).
 */
export function senderChoice(
  sender: PageSender,
  option: number | undefined,
  positionOf: (option: number) => number | undefined,
  writeAt: (option: number) => void
): void {
  if (option === undefined) return;
  const at = positionOf(option);
  if (at !== undefined) sender(at);
  writeAt(option);
}

/**
 * Whether a widget's own write is stopped. A page sender that selects now
 * (`acts`) stays operable while the gate makes its write inert (it still
 * selects; with writes off its write is not attempted, see `senderWrites`), so
 * only `enabled` false or a host reason (which the gate does not know) stops
 * it. Any other widget, and a sender that selects nothing now (editing,
 * disabled, or its stated channel not connected), stops while it is inert.
 */
export function writeStoppedFor(
  sender: PageSender | null,
  inert: { inert: boolean },
  props: WidgetProps
): boolean {
  return sender === null || !sender.acts
    ? inert.inert
    : isDisabled(props) || hostInertReason(props) !== null;
}
