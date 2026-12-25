// The `macro-chooser` widget (caQtDM's caReplaceMacro): chooses the value of
// one of the top screen's macros from a list, an enum channel's states or
// typed text, and with `reloadOnChange` reloads the screen with it.
//
// The contract (spec widget definition macro-chooser 1.0.0):
//  - The start selection is the value of `macroName` when the screen has it
//    (caller-passed or replaced), appended when the entries lack it; else the
//    blank entry, nothing appended. The start selection is never a choice and
//    never reloads.
//  - Selecting an entry replaces the macro in the top screen's
//    replaced-macro store (replacedMacros.ts) when the screen has the key or
//    `addsMissingMacro` is set, and with `reloadOnChange` reloads when its
//    index is above 0. The blank entry is no choice: it stores nothing and
//    never reloads. Without `reloadOnChange` the value waits for the next
//    reload (`reload_display`).
//  - A bound channel (`nameChannel`, `valueChannel`, `indexChannel`) acts
//    only on a change after the first value it delivers (a `loc://` init is a
//    first value). `nameChannel` sets the macro key and never reloads;
//    `valueChannel` (list) selects the value's entry, else appends it
//    (replacing its own earlier append); `indexChannel` i selects entry i.
//  - While the chooser is inert (`inertReason`: disabled, an unanswered rule,
//    or `writesBlockedReason`) a bound-channel change is ignored: not queued,
//    and the change it is measured against stays as it was.
//  - A `formula://` bound channel is refused with a console warning.
//  - A chooser whose key the screen does not have, without
//    `addsMissingMacro`, has nothing to replace: it tells its host so
//    (SelfDisabledContext), which frames it read-only with that reason. caQtDM
//    reloads the window unchanged there (replacemacro.h:150-155,
//    caqtdm_lib.cpp:1312-1351). Its bound channels still act: `nameChannel`
//    may name a key the screen has.
//
// The renderer draws it (ScreenRenderer's MountedNodeView); it writes no
// channel. Its reload goes through the node's action path as a
// `reload_display`, so it follows the same rule as a reload button.

import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { usePV } from '@slaclab/canopy-react';
import { useLiveDisplays, useSelfDisabled } from '@slaclab/canopy-screen-widgets';
import { isFormulaRef } from '../formulaRef.js';
import { ReplacedMacrosContext } from './replacedMacros.js';

type ChooserEntry = 'list' | 'channel' | 'typed';

/** The chooser's props, read from its (macro-substituted, rule-patched) node props. */
interface ChooserProps {
  macroName: string;
  entry: ChooserEntry;
  choices: string[];
  pv: string | undefined;
  reloadOnChange: boolean;
  addsMissingMacro: boolean;
  nameChannel: string | undefined;
  valueChannel: string | undefined;
  indexChannel: string | undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function readChooserProps(props: Readonly<Record<string, unknown>>): ChooserProps {
  const entry = props.entry === 'channel' || props.entry === 'typed' ? props.entry : 'list';
  const choices = Array.isArray(props.choices)
    ? (props.choices as unknown[]).map((c) => (typeof c === 'string' ? c : String(c)))
    : [];
  return {
    macroName: typeof props.macroName === 'string' ? props.macroName : '',
    entry,
    choices,
    pv: text(props.pv),
    reloadOnChange: props.reloadOnChange === true,
    addsMissingMacro: props.addsMissingMacro === true,
    nameChannel: text(props.nameChannel),
    valueChannel: text(props.valueChannel),
    indexChannel: text(props.indexChannel),
  };
}

/** Why a chooser has nothing to replace. */
function nothingToReplace(key: string): string {
  return `Nothing to replace here: the screen has no macro ${key}`;
}

const warned = new Set<string>();

function refuse(prop: string, address: string): void {
  const key = `${prop}|${address}`;
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(
    `[canopy-screen-runtime] macro-chooser: ${prop} '${address}' is a formula channel, which a chooser does not follow; ignored`
  );
}

/** A channel value as the text a chooser acts on; undefined for none (an array, a table). */
function valueText(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

/**
 * Calls `onChange` with each change of `address`'s value after the first one
 * it delivers, unless `inert.current` is true when the change arrives; a
 * change ignored so is not remembered either (not queued, no new baseline).
 * Returns the value the channel holds, undefined while it has none.
 */
function useBoundChannel(
  prop: string,
  address: string | undefined,
  inert: { readonly current: boolean },
  onChange: (value: string) => void
): string | undefined {
  const refused = isFormulaRef(address);
  useEffect(() => {
    if (refused) refuse(prop, address);
  }, [refused, prop, address]);
  const pv = usePV(refused ? undefined : address);
  const current = pv.connected ? valueText(pv.value) : undefined;
  const baseline = useRef<string | undefined>(undefined);
  const latest = useRef(onChange);
  useLayoutEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    if (current === undefined || inert.current) return;
    if (baseline.current === undefined) {
      baseline.current = current;
      return;
    }
    if (current === baseline.current) return;
    baseline.current = current;
    latest.current(current);
  }, [current, inert]);
  return current;
}

/** The entry an index channel's value names, undefined when it names none. */
function entryAt(entries: readonly string[], value: string): string | undefined {
  const n = Number(value);
  return Number.isFinite(n) ? entries[Math.trunc(n)] : undefined;
}

/** The entries offered: the base list, then the appended one when the base lacks it. */
function entriesOf(base: readonly string[], appended: string | null): string[] {
  return appended !== null && !base.includes(appended) ? [...base, appended] : [...base];
}

const FILL: CSSProperties = {
  width: '100%',
  height: '100%',
  boxSizing: 'border-box',
  font: 'inherit',
};

/** {@link FILL} one pixel inside the no-state cue. */
const INSIDE_CUE: CSSProperties = {
  ...FILL,
  margin: 1,
  width: 'calc(100% - 2px)',
  height: 'calc(100% - 2px)',
};

/**
 * The typed chooser's field border: the 1 px line of every caQtDM entry
 * (`fieldFrame: 'box'`), one colour on all four sides, in place of the
 * browser's sunken two-tone one, whose near-black top and left sides hide the
 * dots of a read-only frame drawn over them.
 */
const FIELD_BORDER: CSSProperties = {
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: 'var(--cds-border-strong, #8d8d8d)',
};

interface MacroChooserProps {
  /** The node's id, for the control's id. */
  id: string;
  /** The node's effective props. */
  props: Readonly<Record<string, unknown>>;
  /** Why the chooser does nothing now, or null when it acts. */
  inertReason: string | null;
  /**
   * The node draws the no-state cue on its box's outer pixel: the control
   * lies one pixel inside it, as a native control's own grey border on that
   * pixel would fill the gaps of the dashes and hide the cue.
   */
  cue?: boolean;
  /** Reload the top screen with the replaced macros (a `reload_display` through the node). */
  reload: () => void;
}

export function MacroChooser({ id, props, inertReason, reload, cue = false }: MacroChooserProps) {
  const fill = cue ? INSIDE_CUE : FILL;
  const store = useContext(ReplacedMacrosContext);
  const p = readChooserProps(props);
  const enumPv = usePV(p.entry === 'channel' ? p.pv : undefined);
  const base: readonly string[] =
    p.entry === 'channel' ? (enumPv.connected ? (enumPv.enumChoices ?? []) : []) : p.choices;

  // The start selection: the value the screen has for macroName, else blank.
  const [start] = useState(() =>
    store !== null && store.has(p.macroName) ? (store.valueOf(p.macroName) ?? '') : ''
  );
  const [key, setKey] = useState(p.macroName);
  const [selected, setSelected] = useState(start);
  const [appended, setAppended] = useState<string | null>(start === '' ? null : start);
  const [draft, setDraft] = useState(start);
  const entries = entriesOf(base, appended);

  // Nothing to replace: the choice would store nothing (see `choose`). The
  // host frames the chooser and hands this reason back as `inertReason`.
  const own =
    store === null || key === '' || (!store.has(key) && !p.addsMissingMacro)
      ? nothingToReplace(key)
      : null;
  useSelfDisabled(own !== null, own);

  // The bound channels stay live under the chooser's own reason, so a
  // `nameChannel` can name a key the screen has.
  const blocked = inertReason !== null && inertReason !== own;
  const inert = useRef(blocked);
  useLayoutEffect(() => {
    inert.current = blocked;
  }, [blocked]);

  // Read by the bound channels' handlers, which run after the render.
  const now = useRef({ key, entries, p, store, reload });
  useLayoutEffect(() => {
    now.current = { key, entries, p, store, reload };
  });

  /** Select `value` (entry `index`): replace the macro and, when asked, reload. */
  const choose = useCallback((value: string, index: number) => {
    setSelected(value);
    const { key: name, p: chooser, store: replaced, reload: reloadScreen } = now.current;
    if (index === 0 && value === '') return;
    if (replaced === null || name === '') return;
    if (!replaced.has(name) && !chooser.addsMissingMacro) return;
    replaced.set(name, value);
    if (chooser.reloadOnChange && index > 0) reloadScreen();
  }, []);

  useBoundChannel('nameChannel', p.nameChannel, inert, (value) => setKey(value));
  const value = useBoundChannel(
    'valueChannel',
    p.entry === 'list' ? p.valueChannel : undefined,
    inert,
    (value) => {
      const choices = now.current.p.choices;
      const at = choices.indexOf(value);
      if (at >= 0) {
        choose(value, at);
        return;
      }
      setAppended(value);
      choose(value, choices.length);
    }
  );
  const entryIndex = useBoundChannel('indexChannel', p.indexChannel, inert, (value) => {
    const entry = entryAt(now.current.entries, value);
    if (entry !== undefined) choose(entry, Math.trunc(Number(value)));
  });

  // The record's text of each channel: the entry the box shows when that is
  // the channel's value or the entry it names, else empty. The name channel
  // and the channel whose states are the entries are never drawn, and the
  // typed form shows its own text only.
  const shown = p.entry !== 'typed' && entries.includes(selected) ? selected : '';
  const texts: Record<string, string> = {};
  const report = (channel: string | undefined, text: string) => {
    if (channel !== undefined) texts[channel.trim()] ||= text;
  };
  report(p.valueChannel, value === shown ? shown : '');
  report(
    p.indexChannel,
    entryIndex !== undefined && entryAt(entries, entryIndex) === shown ? shown : ''
  );
  report(p.nameChannel, '');
  report(p.pv, '');
  useLiveDisplays(texts);

  // Inert, it keeps its full colours: the host frames a chooser that writes
  // nothing and the lost cue marks a lost one (ND-115), never the browser's
  // faded disabled look as well. It stays focusable, says why, and a press
  // or a key changes nothing.
  const disabled = inertReason !== null;
  const title = inertReason ?? undefined;
  const inertAttrs = disabled ? { 'aria-disabled': true as const } : {};

  if (p.entry === 'typed') {
    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key !== 'Enter' || disabled) return;
      choose(draft, draft === '' ? 0 : 1);
    };
    return (
      <input
        id={`${id}-macro`}
        type="text"
        className="canopy-macro-chooser"
        data-macro-chooser="typed"
        aria-label={key === '' ? 'Macro value' : `Value of ${key}`}
        value={draft}
        readOnly={disabled}
        {...inertAttrs}
        title={title}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        style={{ ...fill, ...FIELD_BORDER }}
      />
    );
  }

  const index = entries.indexOf(selected);
  return (
    <select
      id={`${id}-macro`}
      className="canopy-macro-chooser"
      data-macro-chooser={p.entry}
      aria-label={key === '' ? 'Macro value' : `Value of ${key}`}
      value={index < 0 ? '' : String(index)}
      {...inertAttrs}
      title={title}
      // A press opens no list; a key moves no choice (Tab still leaves).
      onMouseDown={disabled ? (e) => e.preventDefault() : undefined}
      onKeyDown={disabled ? (e) => e.key !== 'Tab' && e.preventDefault() : undefined}
      onChange={(e) => {
        if (disabled) return;
        const i = Number(e.target.value);
        if (Number.isInteger(i) && i >= 0 && i < entries.length) choose(entries[i]!, i);
      }}
      style={fill}
    >
      {index < 0 && <option value="" />}
      {entries.map((entry, i) => (
        <option key={i} value={String(i)}>
          {entry}
        </option>
      ))}
    </select>
  );
}
