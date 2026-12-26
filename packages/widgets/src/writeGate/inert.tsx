// Write-inert rendering: a widget whose machine write is not accepted now
// renders inert, stays focusable, and shows the reason as its hover and its
// accessible description. A widget inert because its channel is served
// `writable: false` also shows the not-allowed cursor, the CANOPY form of
// caQtDM's forbidden cursor (`updateAccessCursor`).

import { createContext, useContext, useId, useLayoutEffect } from 'react';
import type { ReactNode, RefObject } from 'react';
import { NOT_WRITABLE_REASON } from './useGatedWrite.js';
import type { GatedWrite } from './useGatedWrite.js';

/**
 * The reserved prop a host sets on a widget whose click actions are
 * write-inert: the reason, as a string. The widget renders inert with it even
 * when its own channel is live (a button that carries only actions).
 */
export const WRITES_INERT_PROP = 'writesInert';

/**
 * Why a widget's own machine write is inert, or null while it is live. A
 * widget with no channel bound (address `''`) writes nothing, so it is never
 * inert on its own account.
 */
export function ownInertReason(gated: GatedWrite, address: string): string | null {
  return gated.disabled && address !== '' ? (gated.reason ?? '') : null;
}

/**
 * The node prop a screen sets to `false` to disable a widget (Phoebus
 * `enabled`, also the target of a rule): it writes nothing, runs no
 * action and renders inert: a button is drawn faded (Carbon's disabled look),
 * a field read-only at full contrast. Absent leaves the widget as it
 * is; see {@link isDisabled} for the values that enable it.
 */
export const ENABLED_PROP = 'enabled';

/**
 * The reason a disabled widget shows as its hover and description, where the
 * host gives none of its own (see {@link disabledReason}).
 */
export const DISABLED_REASON = 'Disabled on this screen';

/**
 * Whether `props` disable the widget. An absent `enabled`, `true` and the
 * texts `true`, `yes` and `1` (trimmed, either case) enable it; every other
 * value disables it: `false`, `no`, `0`, and a value that reads as neither,
 * such as a macro left unset (`${EN}`).
 */
export function isDisabled(props: Readonly<Record<string, unknown>>): boolean {
  const enabled = props[ENABLED_PROP];
  if (enabled === undefined || enabled === true) return false;
  return typeof enabled !== 'string' || !/^(true|yes|1)$/i.test(enabled.trim());
}

/**
 * Why `props` disable the widget, else null: the host's reason when it sets
 * one (the renderer gives a disabled node's own hover label), else
 * {@link DISABLED_REASON}.
 */
export function disabledReason(props: Readonly<Record<string, unknown>>): string | null {
  return isDisabled(props) ? (hostInertReason(props) ?? DISABLED_REASON) : null;
}

/** The host-set inert reason of `props`, or null. */
export function hostInertReason(props: Readonly<Record<string, unknown>>): string | null {
  const reason = props[WRITES_INERT_PROP];
  return typeof reason === 'string' ? reason : null;
}

/** The attributes of a write-inert focusable element. */
export interface InertAttrs {
  'aria-disabled'?: 'true';
  'aria-describedby'?: string;
  title?: string;
  /** Set only for {@link NOT_WRITABLE_REASON}: the not-allowed cursor. */
  [NOT_WRITABLE_ATTR]?: 'true';
}

/**
 * A write-inert widget: `aria-disabled`, the reason as hover (`title`) and as
 * the accessible description (`aria-describedby` to a hidden node, `note`).
 * It stays focusable: inert never uses the HTML `disabled` attribute. (A text
 * field the screen disables is out of the tab order, as a read-only field with
 * no text cursor; it keeps these attributes.)
 */
export interface Inert {
  inert: boolean;
  reason: string | null;
  /** For the focusable element. Empty while live. */
  attrs: InertAttrs;
  /**
   * The hover alone, for the widget's outer box (with the not-allowed cursor
   * for {@link NOT_WRITABLE_REASON}). Empty while live.
   */
  hover: { title?: string; [NOT_WRITABLE_ATTR]?: 'true' };
  /** The description node; render it outside the focusable element. */
  note: ReactNode;
}

/**
 * The attribute that draws an element, and everything in it, with the
 * not-allowed cursor: the cue of a channel served `writable: false`. An
 * attribute, not an inline style, so it never replaces a widget's own style.
 */
export const NOT_WRITABLE_ATTR = 'data-canopy-not-writable';

/** The one rule that gives {@link NOT_WRITABLE_ATTR} its cursor, over a widget's own. */
export const NOT_WRITABLE_CURSOR_RULE = `[${NOT_WRITABLE_ATTR}], [${NOT_WRITABLE_ATTR}] * { cursor: not-allowed !important; }`;

/** Adds {@link NOT_WRITABLE_CURSOR_RULE} to the document once. */
function ensureNotWritableCursor(): void {
  if (typeof document === 'undefined') return;
  if (document.querySelector(`style[${NOT_WRITABLE_ATTR}-rule]`) !== null) return;
  const style = document.createElement('style');
  style.setAttribute(`${NOT_WRITABLE_ATTR}-rule`, '');
  style.textContent = NOT_WRITABLE_CURSOR_RULE;
  document.head.appendChild(style);
}

export function useInert(reason: string | null): Inert {
  const id = useId();
  const notWritable = reason === NOT_WRITABLE_REASON;
  useLayoutEffect(() => {
    if (notWritable) ensureNotWritableCursor();
  }, [notWritable]);
  if (reason === null) {
    return { inert: false, reason: null, attrs: {}, hover: {}, note: null };
  }
  const cue = notWritable ? { [NOT_WRITABLE_ATTR]: 'true' as const } : {};
  return {
    inert: true,
    reason,
    attrs: { 'aria-disabled': 'true', 'aria-describedby': id, title: reason, ...cue },
    hover: { title: reason, ...cue },
    note: (
      <span id={id} hidden>
        {reason}
      </span>
    ),
  };
}

/**
 * Applies `inert`'s attributes to the element `selector` finds inside `ref`,
 * for a library control that does not pass them to its focusable element. A
 * value the library rewrote since is left as the library set it.
 */
export function useInertOnInner(
  ref: RefObject<HTMLElement | null>,
  selector: string,
  inert: Inert
) {
  useLayoutEffect(() => {
    const el = ref.current?.querySelector(selector);
    if (!el || !inert.inert) return;
    const applied = Object.entries(inert.attrs) as [string, string][];
    const before = applied.map(([name]) => [name, el.getAttribute(name)] as const);
    for (const [name, value] of applied) el.setAttribute(name, value);
    return () => {
      for (const [i, [name, prev]] of before.entries()) {
        if (el.getAttribute(name) !== applied[i]![1]) continue;
        if (prev === null) el.removeAttribute(name);
        else el.setAttribute(name, prev);
      }
    };
  });
}

/**
 * Where a widget tells its host that it disables itself, whatever its node
 * says: its channel has not connected (a local channel nothing has written
 * yet), or it has nothing to offer (a drop-down with no states), or a press
 * on it does nothing (`reason`: why). The host treats such a control as one
 * its screen disables: a press on it takes no focus, and it carries the
 * read-only cue. With a reason the host makes the node inert with it, as it
 * does a disabled node with its own, and hands it back to the widget as its
 * host reason; the widget draws nothing of its own for it. Null where no
 * host listens.
 *
 * A widget may report from several places (its own state, its gated write,
 * its page sender), each under its own `key`: the widget disables itself
 * while any of them does.
 */
export const SelfDisabledContext = createContext<
  ((key: string, disabled: boolean, reason: string | null) => void) | null
>(null);

/**
 * Tells the host, through {@link SelfDisabledContext}, whether the widget
 * disables itself, and why when a press on it does nothing.
 */
export function useSelfDisabled(disabled: boolean, reason: string | null = null): void {
  const report = useContext(SelfDisabledContext);
  const key = useId();
  const why = disabled ? reason : null;
  useLayoutEffect(() => {
    if (!report) return;
    report(key, disabled, why);
    return () => report(key, false, null);
  }, [report, key, disabled, why]);
}
