// The digit wheel of a pv-spinbox with `digitStepping`: caQtDM's
// ENumeric (`per-digit`: sign, an up/down pair per digit, the point) and
// SNumeric (`selected-digit`: one row of digits, one up/down pair stepping the
// selected digit). With `writeOn: apply` (caApplyNumeric) a step
// changes a draft and only a pointer click on the apply button writes it.
// Every gesture writes nothing while the control is inert, its channel is no
// writable scalar, or its range holds no value. Values are kept in fixed point
// (an integer count of the last decimal's unit) as caQtDM keeps them, so a step
// is exact.

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { usePV } from '@slaclab/canopy-react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { useRenderProfile } from '../renderMode.js';
import type { WidgetProps } from '../types.js';
import { useGatedWrite } from '../writeGate/useGatedWrite.js';
import { useLiveDisplay } from '../record/liveRegistry.js';
import { sendsWithin, useRestoreOffer } from '../record/restoreOffer.js';
import type { RestoreSend } from '../record/restoreOffer.js';
import { QT_POINT_PX } from './gaugeParts.js';
import {
  WHITE_FACE,
  askedAlarmFrame,
  ownBorder,
  useNumberRefusal,
  writerOptions,
} from './widgetCommon.js';
import {
  disabledReason,
  hostInertReason,
  isDisabled,
  ownInertReason,
  useInert,
  useSelfDisabled,
} from '../writeGate/inert.js';
import { channelKind, readNumberText } from './numericEntry.js';

/** The most digits a wheel has (caQtDM `MAX_NUMERIC_DIGITS`). */
const MAX_DIGITS = 18;
/** caQtDM's default `maxChannelPrecision`. */
const DEFAULT_MAX_CHANNEL_PRECISION = 4;
/** The range of a channel whose display limits are (nearly) equal. */
const NO_CHANNEL_RANGE = 100000;
/** ENumeric's largest and smallest scaled digit font, in points (enumeric.cpp:46, 861). */
const MAX_FONT_PT = 80;
const MIN_FONT_PT = 5;
/** caApplyNumeric's stretch of the wheel against its APPLY button (eapplynumeric.cpp:90-91). */
const APPLY_WHEEL_STRETCH = 3;
const APPLY_BUTTON_STRETCH = 1;
/** The first tick of a held button, then the tick interval (ms). */
const HOLD_FIRST_MS = 500;
const HOLD_EVERY_MS = 200;

type DigitStepping = 'per-digit' | 'selected-digit';

/** `props.digitStepping` when it names a wheel, else undefined (the spin box). */
export function digitSteppingOf(
  props: Readonly<Record<string, unknown>>
): DigitStepping | undefined {
  const s = props.digitStepping;
  return s === 'per-digit' || s === 'selected-digit' ? s : undefined;
}

/** The digits before and after the point. */
interface WheelDigits {
  readonly int: number;
  readonly dec: number;
}

/** The channel data the sizing and the range read. */
export interface WheelChannel {
  readonly connected?: boolean;
  readonly value?: unknown;
  readonly precision?: number;
  readonly lowerLimit?: number;
  readonly upperLimit?: number;
}

const wholeAtLeast0 = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The range's limit source, before the digit capacity: with `limitsFromPV` (the
 * default) the channel's display limits when they differ by more than 0.001,
 * else ±100000; with it false `minValue`/`maxValue`, null when either is not
 * a number (nothing is written). Never swapped.
 */
export function limitSource(
  props: Readonly<Record<string, unknown>>,
  pv: WheelChannel
): { low: number; high: number } | null {
  if (props.limitsFromPV !== false) {
    const low = typeof pv.lowerLimit === 'number' ? pv.lowerLimit : 0;
    const high = typeof pv.upperLimit === 'number' ? pv.upperLimit : 0;
    if (!Number.isFinite(low) || !Number.isFinite(high) || Math.abs(high - low) <= 0.001) {
      return { low: -NO_CHANNEL_RANGE, high: NO_CHANNEL_RANGE };
    }
    return { low, high };
  }
  const { minValue: low, maxValue: high } = props;
  if (typeof low !== 'number' || typeof high !== 'number') return null;
  if (!Number.isFinite(low) || !Number.isFinite(high)) return null;
  return { low, high };
}

/** The integer digits sized from the limit source and the value. */
function sizedIntegerDigits(props: Readonly<Record<string, unknown>>, pv: WheelChannel): number {
  const source = limitSource(props, pv);
  let m = source === null ? 0 : Math.max(Math.abs(source.low), Math.abs(source.high));
  if (typeof pv.value === 'number' && Number.isFinite(pv.value))
    m = Math.max(m, Math.abs(pv.value));
  return m > 1 ? Math.floor(Math.log10(m)) + 1 : 1;
}

/**
 * The wheel's digits: a stated `integerDigits` or `decimalDigits` is fixed; an
 * absent one is sized from the channel — the decimals are its precision held
 * within 0 to `maxChannelPrecision` (default 4), the integer digits by
 * `sizedIntegerDigits`. Then the integer digits are held within 1 to 18 and the
 * decimals within 0 to 18 minus the integer digits.
 */
export function wheelDigits(
  props: Readonly<Record<string, unknown>>,
  pv: WheelChannel
): WheelDigits {
  const statedInt = wholeAtLeast0(props.integerDigits);
  const statedDec = wholeAtLeast0(props.decimalDigits);
  const rawInt = statedInt ?? sizedIntegerDigits(props, pv);
  let rawDec = statedDec;
  if (rawDec === undefined) {
    const maxPrec = clamp(
      wholeAtLeast0(props.maxChannelPrecision) ?? DEFAULT_MAX_CHANNEL_PRECISION,
      0,
      MAX_DIGITS
    );
    const prec =
      typeof pv.precision === 'number' && Number.isFinite(pv.precision) ? pv.precision : 0;
    rawDec = clamp(Math.trunc(prec), 0, maxPrec);
  }
  const int = clamp(rawInt, 1, MAX_DIGITS);
  return { int, dec: clamp(rawDec, 0, MAX_DIGITS - int) };
}

/**
 * The wheel's range: the limit source intersected with the digit capacity
 * ±(10^int − 10^−dec). Null when there is no source. A source whose low end
 * is above its high end stays so (`low > high`): every step and typed write
 * is refused, as is a range with no room left inside the capacity.
 */
export function wheelRange(
  props: Readonly<Record<string, unknown>>,
  pv: WheelChannel,
  digits: WheelDigits
): { low: number; high: number } | null {
  const source = limitSource(props, pv);
  if (source === null) return null;
  if (source.low > source.high) return source;
  const capacity = 10 ** digits.int - 10 ** -digits.dec;
  return { low: Math.max(source.low, -capacity), high: Math.min(source.high, capacity) };
}

/**
 * The digit font of a per-digit wheel `width` × `height` px, in points, as
 * ENumeric scales it (`resizeEvent`, enumeric.cpp:856-872): at most 80, at
 * most a quarter of the height less 2, at most the width over the digits
 * plus 2 (plus 1 without decimals), at least 5. Qt's integer arithmetic.
 */
export function wheelFontPt(width: number, height: number, digits: WheelDigits): number {
  const n = digits.int + digits.dec;
  let pt = Math.min(MAX_FONT_PT, Math.trunc(height / 4) - 2);
  pt = Math.min(pt, Math.trunc(width / (n + (digits.dec > 0 ? 2 : 1))));
  return Math.max(pt, MIN_FONT_PT);
}

/** SNumeric's smallest digit font, points (snumeric.cpp:46). */
const MIN_SPIN_FONT_PT = 3;

/**
 * The digit font of a selected-digit wheel `width` × `height` px, in points,
 * as caSpinbox's SNumeric scales it (it always scales: caspinbox.cpp:43;
 * snumeric.cpp:790-800): at most 80, at most half the height plus 2, at most
 * the width over the digits plus 1, at least 3. Qt's integer arithmetic. The
 * sign is drawn at the same size.
 */
export function spinFontPt(width: number, height: number, digits: WheelDigits): number {
  const n = digits.int + digits.dec;
  let pt = Math.min(MAX_FONT_PT, Math.trunc(height / 2) + 2);
  pt = Math.min(pt, Math.trunc(width / (n + 1)));
  return Math.max(pt, MIN_SPIN_FONT_PT);
}

/** `APPLY` in em of the screen font (Liberation Sans advances A, P, P, L, Y), and a line in em. */
const APPLY_TEXT_EM = 3.3;
const LINE_EM = 1.15;
/** The border FontScalingWidget leaves on each side, px. */
const APPLY_BORDER = 2;

/**
 * The APPLY text size, px, in a button `width` × `height` px: the largest
 * whose text fits both, as EPushButton's WidthAndHeight scale mode fits it
 * (fontscalingwidget.cpp `calculateFontPointSizeF`), at least ENumeric's
 * 5 pt. The text widths are Liberation Sans's, not measured.
 */
export function applyFontPx(width: number, height: number): number {
  const byWidth = (width - 2 * APPLY_BORDER) / APPLY_TEXT_EM;
  const byHeight = (height - 2 * APPLY_BORDER) / LINE_EM;
  return Math.max(MIN_FONT_PT * QT_POINT_PX, Math.min(byWidth, byHeight));
}

// ── Fixed point ─────────────────────────────────────────────────────────────

const pow10 = (n: number): bigint => 10n ** BigInt(n);

/** The largest fixed-point magnitude `digits` hold. */
const capacityOf = (d: WheelDigits): bigint => pow10(d.int + d.dec) - 1n;

/** `v` rounded to `dec` decimals, as a count of the last decimal's unit. */
function toFixedPoint(v: number, dec: number): bigint {
  const text = v.toFixed(dec);
  const negative = text.startsWith('-');
  const digits = text.replace('-', '').replace('.', '');
  const n = BigInt(digits);
  return negative ? -n : n;
}

/** The number a fixed-point count stands for, correctly rounded. */
function fromFixedPoint(data: bigint, dec: number): number {
  const negative = data < 0n;
  const text = (negative ? -data : data).toString().padStart(dec + 1, '0');
  const int = text.slice(0, text.length - dec);
  const frac = text.slice(text.length - dec);
  return Number(`${negative ? '-' : ''}${int}${dec > 0 ? `.${frac}` : ''}`);
}

/**
 * The shown value of a readback, in fixed point: rounded to the
 * decimals, then held within the capacity. Null for a readback the digits
 * cannot show (`*`): not finite, or at least 10^int in magnitude.
 */
export function shownFixed(readback: number, digits: WheelDigits): bigint | null {
  if (!Number.isFinite(readback) || Math.abs(readback) >= 10 ** digits.int) return null;
  const cap = capacityOf(digits);
  const data = toFixedPoint(readback, digits.dec);
  return data > cap ? cap : data < -cap ? -cap : data;
}

/**
 * The gate options of a wheel. In apply mode the screen asks for no
 * confirmation: a node's `confirmWrites` is not read, while a
 * deployment's own confirmation still applies at the gate.
 */
function wheelWriteOptions(props: Readonly<Record<string, unknown>>, apply: boolean) {
  const options = writerOptions('PVSpinbox', props);
  return apply && options.confirm === true ? { ...options, confirm: false } : options;
}

/** The text a typed entry takes: decimal number text only, no `0x`. */
function readDecimalText(text: string): number | null {
  return /[xX]/.test(text) ? null : readNumberText(text);
}

const hasModifier = (e: {
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}) => e.shiftKey || e.ctrlKey || e.altKey || e.metaKey;

/** What the shown digits are: a value, `*` (does not fit) or none (no readback). */
type Shown = { kind: 'value'; data: bigint } | { kind: 'star' } | { kind: 'none' };
/** A stepped value (or draft), with the readback and reset it was stepped from. */
interface Stepped {
  readonly data: bigint;
  readonly readback: unknown;
  readonly resetKey: number;
}

/** What replaces a stepped value: the readback, the connection, a reset. */
interface Now {
  readonly value: unknown;
  readonly connected: boolean;
  readonly resetKey: number;
}

/**
 * A stepped value while it still holds: until a readback update, a reconnect
 * or a write that was not confirmed (the gate's `resetKey`) replaces it.
 */
function heldStep(s: Stepped | null, now: Now): bigint | null {
  return s !== null && now.connected && s.readback === now.value && s.resetKey === now.resetKey
    ? s.data
    : null;
}

/** The readback as the digits show it. */
function readbackShown(pv: WheelChannel, digits: WheelDigits): Shown {
  if (!pv.connected || typeof pv.value !== 'number') return { kind: 'none' };
  const data = shownFixed(pv.value, digits);
  return data === null ? { kind: 'star' } : { kind: 'value', data };
}

type WheelRange = ReturnType<typeof wheelRange>;

/** The number a wheel writes for `data`; null outside its digits or its range. */
function wheelWrite(data: bigint, digits: WheelDigits, range: WheelRange): number | null {
  if (range === null || range.low > range.high) return null;
  const cap = capacityOf(digits);
  if (data > cap || data < -cap) return null;
  const value = fromFixedPoint(data, digits.dec);
  return value < range.low || value > range.high ? null : value;
}

/**
 * The restore of a wheel: a number its digits show exactly, as a step or a
 * typed entry that leads there writes it. Never rounded, never clamped.
 */
function sendsShown(readback: Shown, digits: WheelDigits, range: WheelRange): RestoreSend {
  return (raw, recorded) => {
    if (range === null || range.low > range.high) {
      return { reason: 'The control has no range to write in' };
    }
    if (readback.kind !== 'value') {
      return { reason: 'The digit wheel does not show the current value, so it writes nothing' };
    }
    const data = typeof raw === 'number' ? shownFixed(raw, digits) : null;
    if (data === null || fromFixedPoint(data, digits.dec) !== raw) {
      return { reason: 'The digit wheel has too few digits for the recorded value' };
    }
    const value = wheelWrite(data, digits, range);
    return value === null ? sendsWithin(range.low, range.high)(raw, recorded) : { value };
  };
}

/** Whether two shown values are the same. */
function sameShown(a: Shown, b: Shown): boolean {
  return a.kind === b.kind && (a.kind !== 'value' || a.data === (b as typeof a).data);
}

/** A held selected-digit button and its pending tick. */
interface Hold {
  readonly direction: 1 | -1;
  timer: ReturnType<typeof setTimeout> | null;
}

function endTicks(hold: Hold | null) {
  if (hold?.timer != null) clearTimeout(hold.timer);
  if (hold) hold.timer = null;
}

/**
 * The digit wheel. Reads every gesture's "nothing is written" at the
 * gesture itself, a hold tick included: inert, the channel kind, the range and
 * the shown value.
 */
export function DigitWheel({ id, layout, props, isEditing }: WidgetRendererProps) {
  const stepping = digitSteppingOf(props) ?? 'per-digit';
  const apply = props.writeOn === 'apply';
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const options = wheelWriteOptions(props, apply);
  const gated = useGatedWrite(pv, options);
  const kindRefusal = useNumberRefusal(pv);
  const inert = useInert(
    disabledReason(props) ??
      ownInertReason(gated, pv.address) ??
      hostInertReason(props) ??
      kindRefusal
  );
  const off = !pv.connected && !!props.pvName;
  useSelfDisabled(off);

  // The digits are sized at connect, reconnect and each change of
  // the limits or precision, from that event's values — not at every value.
  const sizeKey = JSON.stringify([
    pv.connected,
    pv.lowerLimit,
    pv.upperLimit,
    pv.precision,
    props.integerDigits,
    props.decimalDigits,
    props.maxChannelPrecision,
    props.limitsFromPV,
    props.minValue,
    props.maxValue,
  ]);
  const [sized, setSized] = useState(() => ({ key: sizeKey, digits: wheelDigits(props, pv) }));
  const digits = sized.key === sizeKey ? sized.digits : wheelDigits(props, pv);
  if (sized.key !== sizeKey) setSized({ key: sizeKey, digits });
  const count = digits.int + digits.dec;
  const range = wheelRange(props, pv, digits);

  // A value stepped (in apply mode, the draft), held until a readback update,
  // a reconnect or a write that was not confirmed replaces it. A ref too, so
  // hold ticks accumulate between renders.
  const [stepped, setSteppedState] = useState<Stepped | null>(null);
  const steppedRef = useRef<Stepped | null>(null);
  const [selected, setSelectedState] = useState<number | null>(null);
  const selectedRef = useRef<number | null>(null);
  const kept = useRef<number | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  // The apply button's modified mark — set by a draft, kept over a
  // readback update, cleared by every APPLY click.
  const [modified, setModified] = useState(false);

  const now: Now = { value: pv.value, connected: pv.connected, resetKey: gated.resetKey };
  const heldData = heldStep(stepped, now);
  const readback: Shown = readbackShown(pv, digits);
  // With an apply button too: a confirmed restore is written at once.
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    gated,
    dialog: options.dialog,
    send: sendsShown(readback, digits, range),
  });
  // The digits of the channel's value: never a step not yet read back.
  useLiveDisplay(
    props.pvName,
    readback.kind === 'none'
      ? undefined
      : readback.kind === 'star'
        ? '*'
        : fromFixedPoint(readback.data, digits.dec).toFixed(digits.dec)
  );
  // A caQtDM wheel (runtime look `disconnectedLook: 'white'`) that loses its
  // channel keeps its digits and goes white on white (setConnectedColors(false):
  // canumeric.cpp:108-118, caspinbox.cpp:110-120, caapplynumeric.cpp:139-149).
  const whiteOut = off && props.disconnectedLook === 'white';
  const [lastShown, setLastShown] = useState<Shown>(readback);
  if (readback.kind !== 'none' && !sameShown(readback, lastShown)) setLastShown(readback);
  const shown: Shown =
    heldData !== null
      ? { kind: 'value', data: heldData }
      : whiteOut && readback.kind === 'none'
        ? lastShown
        : readback;
  // A selection past the end of a shrunk wheel is void.
  const selectedNow = selected !== null && selected < count ? selected : null;

  // Everything a gesture reads, current at the gesture (hold ticks included).
  const current = { now, readback, digits, range, inert: inert.inert, pv, isEditing, apply, gated };
  const latest = useRef(current);
  useLayoutEffect(() => {
    latest.current = current;
  });

  const setStepped = (data: bigint | null) => {
    const s = latest.current;
    const next = data === null ? null : { data, readback: s.now.value, resetKey: s.now.resetKey };
    steppedRef.current = next;
    setSteppedState(next);
  };
  const setSelected = (v: number | null) => {
    selectedRef.current = v;
    setSelectedState(v);
  };
  const selection = (): number | null => {
    const sel = selectedRef.current;
    const { digits: d } = latest.current;
    return sel !== null && sel < d.int + d.dec ? sel : null;
  };
  const shownNow = (): Shown => {
    const s = latest.current;
    const data = heldStep(steppedRef.current, s.now);
    return data !== null ? { kind: 'value', data } : s.readback;
  };

  /** Write (or in apply mode, draft) `next` when every row's condition holds. */
  const attempt = (next: bigint): boolean => {
    const s = latest.current;
    if (s.isEditing || s.inert || channelKind(s.pv) !== 'scalar') return false;
    const value = wheelWrite(next, s.digits, s.range);
    if (value === null) return false;
    setStepped(next);
    if (s.apply) setModified(true);
    else void s.gated.write(value);
    return true;
  };

  /** The shown value ± digit `index`'s unit. */
  const stepDigit = (index: number, direction: 1 | -1): boolean => {
    const { digits: d } = latest.current;
    if (index < 0 || index >= d.int + d.dec) return false;
    const base = shownNow();
    if (base.kind !== 'value') return false;
    return attempt(base.data + BigInt(direction) * pow10(d.int + d.dec - index - 1));
  };

  // ── A held selected-digit button ────────────────────────────────────
  const hold = useRef<Hold | null>(null);
  const stopTicks = () => endTicks(hold.current);
  useEffect(() => {
    // A release anywhere ends the ticks; the click (over the button) follows.
    const up = () => {
      endTicks(hold.current);
      setTimeout(() => {
        if (hold.current && hold.current.timer === null) hold.current = null;
      }, 0);
    };
    window.addEventListener('mouseup', up);
    return () => {
      window.removeEventListener('mouseup', up);
      endTicks(hold.current);
    };
  }, []);

  const selectedButtonDown = (e: MouseEvent, direction: 1 | -1) => {
    if (e.button !== 0 || hasModifier(e)) return;
    stopTicks();
    const pressed: Hold = { direction, timer: null };
    hold.current = pressed;
    // While a write asks, a press makes one step only (its release).
    if (latest.current.gated.willAsk()) return;
    const tick = () => {
      if (hold.current !== pressed) return;
      const sel = selection(); // read again at each tick
      if (sel !== null) stepDigit(sel, direction);
      if (latest.current.gated.willAsk()) {
        pressed.timer = null;
        return;
      }
      pressed.timer = setTimeout(tick, HOLD_EVERY_MS);
    };
    pressed.timer = setTimeout(tick, HOLD_FIRST_MS);
  };
  const selectedButtonClick = (e: MouseEvent, direction: 1 | -1) => {
    const pressed = hold.current;
    stopTicks();
    hold.current = null;
    // A click with no press of ours on this button (the keyboard) writes nothing.
    if (!pressed || pressed.direction !== direction) return;
    if (e.button !== 0 || hasModifier(e)) return;
    const sel = selection();
    if (sel !== null) stepDigit(sel, direction);
  };

  // ── Selection and the keyboard ─────────────────────────
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.preventDefault();
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (typing !== null) return;
    const sel = selection();
    const n = latest.current.digits.int + latest.current.digits.dec;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      setSelected(sel === null ? 0 : clamp(sel + (e.key === 'ArrowLeft' ? -1 : 1), 0, n - 1));
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      if (sel !== null) stepDigit(sel, e.key === 'ArrowUp' ? 1 : -1);
    } else if (e.key === 'Tab') {
      if (sel === null && kept.current !== null && kept.current < n) setSelected(kept.current);
    }
  };
  /** A mouse press (any button) on a digit selects it. */
  const onMouseDown = (e: MouseEvent) => {
    const cell = (e.target as Element).closest('[data-digit]');
    if (cell) setSelected(Number(cell.getAttribute('data-digit')));
  };
  const onMouseLeave = () => {
    stopTicks();
    hold.current = null;
    const sel = selection();
    if (sel !== null) kept.current = sel;
    setSelected(null);
    // Apply mode keeps its draft; a stepping wheel shows the readback.
    if (!apply) setStepped(null);
  };

  // ── The apply button ─────────────────────────────────────────────────────
  // Only a pointer press of ours makes a click count: a click from Space or
  // Enter writes nothing.
  const applyPressed = useRef(false);
  const applyDown = (e: MouseEvent) => {
    applyPressed.current = e.button === 0 && !hasModifier(e);
  };
  const applyClick = (e: MouseEvent) => {
    const pressed = applyPressed.current;
    applyPressed.current = false;
    if (!pressed || e.button !== 0 || hasModifier(e)) return;
    const s = latest.current;
    if (s.inert) return;
    setModified(false); // every APPLY click, written or not
    if (s.isEditing || !s.now.connected || channelKind(s.pv) !== 'scalar') return;
    if (s.range === null || s.range.low > s.range.high) return;
    const value = shownNow();
    if (value.kind !== 'value') return; // `*`, or no readback
    void s.gated.write(fromFixedPoint(value.data, s.digits.dec));
  };

  // ── The per-digit typed entry ───────────────────────────────────────
  const onDoubleClick = (e: MouseEvent) => {
    if (stepping !== 'per-digit') return; // SNumeric has no typed entry
    if ((e.target as Element).closest('button')) return; // two step clicks
    if (isEditing || inert.inert || shownNow().kind !== 'value') return;
    setTyping('');
  };
  const commitTyped = (text: string) => {
    setTyping(null);
    const value = readDecimalText(text);
    if (value === null) return;
    const base = shownNow();
    if (base.kind !== 'value') return;
    const { digits: d } = latest.current;
    if (!Number.isFinite(value) || Math.abs(value) >= 10 ** MAX_DIGITS) return;
    const next = toFixedPoint(value, d.dec);
    if (next === base.data) return;
    attempt(next);
  };

  // ── Drawing ───────────────────────────────────────────────────────────────
  const cellText = (i: number): string => {
    if (shown.kind === 'star') return '*';
    if (shown.kind === 'none') return '';
    const abs = (shown.data < 0n ? -shown.data : shown.data).toString().padStart(count, '0');
    const cells = abs.slice(abs.length - count);
    // The leading zeros of the integer part are blank; the last integer
    // digit always stays (enumeric.cpp:578-582, snumeric.cpp:562-566).
    if (i < digits.int - 1 && /^0+$/.test(cells.slice(0, i + 1))) return '';
    return cells[i] ?? '';
  };
  const sign = shown.kind === 'value' && shown.data < 0n ? '-' : '+';
  const fontSize = typeof props.fontSize === 'number' ? props.fontSize : undefined;
  const perDigit = stepping === 'per-digit';
  // ENumeric scales its digit font to its own box, which in apply mode is the
  // wheel's 3/4 share of the widget (eapplynumeric.cpp:90-91).
  const wheelWidth = apply
    ? (layout.width * APPLY_WHEEL_STRETCH) / (APPLY_WHEEL_STRETCH + APPLY_BUTTON_STRETCH)
    : layout.width;
  const digitFontSize = perDigit
    ? wheelFontPt(wheelWidth, layout.height, digits) * QT_POINT_PX
    : spinFontPt(layout.width, layout.height, digits) * QT_POINT_PX;
  const textStyle: CSSProperties = {
    fontVariantNumeric: 'tabular-nums',
    fontSize: digitFontSize,
    lineHeight: perDigit ? 1 : undefined,
    fontWeight: props.fontWeight === 'bold' ? 'bold' : undefined,
    fontStyle: props.fontStyle === 'italic' ? 'italic' : undefined,
    color: whiteOut
      ? WHITE_FACE
      : typeof props.foregroundColor === 'string'
        ? props.foregroundColor
        : undefined,
  };
  const cellStyle = (i: number): CSSProperties => ({
    ...textStyle,
    flex: '1 1 0',
    minWidth: 0,
    overflow: 'hidden',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    userSelect: 'none',
    outline: selectedNow === i ? '1px solid var(--cds-focus, #0f62fe)' : undefined,
  });
  const buttonStyle: CSSProperties = {
    flex: '0 0 auto',
    height: '30%',
    padding: 0,
    border: 'none',
    fontSize: 8,
    lineHeight: 1,
    cursor: inert.inert ? 'not-allowed' : 'pointer',
    // caNumeric's and caSpinbox's unscoped sheet whitens the arrows too
    // (canumeric.cpp:96-99, caspinbox.cpp:98-101); caApplyNumeric's is scoped
    // to QFrame and leaves its push buttons as they were (caapplynumeric.cpp:123).
    ...(whiteOut && !apply
      ? { backgroundColor: WHITE_FACE, color: WHITE_FACE }
      : {
          backgroundColor: 'var(--cds-layer-accent, #e0e0e0)',
          color: 'var(--cds-text-primary, #161616)',
        }),
  };
  // A per-digit wheel is ENumeric's grid (enumeric.cpp:182-247): the sign in
  // column 1, each digit's ▲, digit and ▼ in one column, the point in the
  // column after the integer digits, all on the middle of three equal rows.
  const columnOf = (i: number): number => (i < digits.int ? i + 2 : i + 3);
  const pointColumn = digits.int + 2;
  const at = (column: number, row: number): CSSProperties =>
    perDigit ? { gridColumn: String(column), gridRow: String(row) } : {};
  const digitCell = (i: number) => (
    <span
      key={`d${i}`}
      data-digit={i}
      data-selected={selectedNow === i ? 'true' : undefined}
      style={{ ...cellStyle(i), ...at(columnOf(i), 2) }}
    >
      {cellText(i)}
    </span>
  );
  // Without a readback the sign, the digits and the point are all blank.
  const point = (
    <span
      key="point"
      data-point=""
      style={{
        ...textStyle,
        flex: '0 0 auto',
        alignSelf: 'center',
        textAlign: 'center',
        ...at(pointColumn, 2),
      }}
    >
      {digits.dec > 0 && shown.kind !== 'none' ? '.' : ''}
    </span>
  );
  const signCell = (
    <span
      key="sign"
      data-sign=""
      style={{
        ...textStyle,
        flex: '0 0 auto',
        alignSelf: 'center',
        textAlign: 'center',
        overflow: 'hidden',
        ...at(1, 2),
      }}
    >
      {shown.kind === 'none' ? '' : sign}
    </span>
  );
  const noKeyActivation = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') e.preventDefault();
  };

  /** A per-digit wheel's button stepping digit `i` up or down. */
  const digitButton = (i: number, direction: 1 | -1) => (
    <button
      type="button"
      aria-label={`${direction === 1 ? 'Increase' : 'Decrease'} digit ${i + 1}`}
      {...inert.attrs}
      disabled={off}
      style={{
        ...buttonStyle,
        height: undefined,
        minWidth: 0,
        overflow: 'hidden',
        ...at(columnOf(i), direction === 1 ? 1 : 3),
      }}
      onKeyDown={noKeyActivation}
      onKeyUp={(e) => {
        if (e.key === ' ') stepDigit(i, direction);
      }}
      onClick={(e) => {
        if (e.button === 0 && !hasModifier(e)) stepDigit(i, direction);
      }}
    >
      {direction === 1 ? '▲' : '▼'}
    </button>
  );

  const cells: ReactNode[] = [signCell];
  for (let i = 0; i < count; i++) {
    if (i === digits.int) cells.push(point);
    if (perDigit) {
      cells.push(
        <Fragment key={`c${i}`}>
          {digitButton(i, 1)}
          {digitCell(i)}
          {digitButton(i, -1)}
        </Fragment>
      );
    } else {
      cells.push(digitCell(i));
    }
  }
  if (count === digits.int) cells.push(point);

  // ENumeric's column stretches: sign 3, each digit 10, the point 1 (kept,
  // empty, without decimals: enumeric.cpp:244-247). A QGridLayout never
  // shrinks a column below its label's text, so neither does this one.
  const columns = [
    'minmax(min-content, 3fr)',
    ...Array.from({ length: digits.int }, () => 'minmax(min-content, 10fr)'),
    'minmax(min-content, 1fr)',
    ...Array.from({ length: digits.dec }, () => 'minmax(min-content, 10fr)'),
  ].join(' ');
  const body = perDigit ? (
    <div
      data-digit-grid=""
      style={{
        flex: apply ? `${APPLY_WHEEL_STRETCH} 1 0px` : '1 1 0px',
        minWidth: 0,
        display: 'grid',
        gridTemplateColumns: columns,
        gridTemplateRows: 'repeat(3, minmax(0, 1fr))',
        alignItems: 'stretch',
        justifyItems: 'stretch',
      }}
    >
      {cells}
    </div>
  ) : (
    cells
  );

  const selectedButtons =
    stepping === 'selected-digit' ? (
      <div style={{ display: 'flex', flexDirection: 'column', width: 16, flex: '0 0 16px' }}>
        {([1, -1] as const).map((direction) => (
          <button
            key={direction}
            type="button"
            tabIndex={-1}
            aria-label={direction === 1 ? 'Increase' : 'Decrease'}
            {...inert.attrs}
            disabled={off}
            style={{ ...buttonStyle, flex: '1 1 0', height: undefined }}
            onKeyDown={noKeyActivation}
            onMouseDown={(e) => selectedButtonDown(e, direction)}
            onClick={(e) => selectedButtonClick(e, direction)}
          >
            {direction === 1 ? '▲' : '▼'}
          </button>
        ))}
      </div>
    ) : null;

  const applyButton = apply ? (
    <button
      type="button"
      className="carbon-pv-digit-wheel-apply"
      data-modified={modified ? 'true' : undefined}
      {...inert.attrs}
      disabled={off}
      style={{
        ...buttonStyle,
        height: undefined,
        flex: perDigit ? `${APPLY_BUTTON_STRETCH} 1 0px` : '0 0 auto',
        minWidth: 0,
        overflow: 'hidden',
        padding: perDigit ? 0 : '0 4px',
        fontSize: perDigit
          ? applyFontPx(layout.width - wheelWidth, layout.height)
          : (fontSize ?? 12),
        // The modified mark shows while the widget is enabled.
        color: modified && !inert.inert ? 'var(--cds-text-error, #da1e28)' : buttonStyle.color,
      }}
      onKeyDown={noKeyActivation}
      onMouseDown={applyDown}
      onClick={applyClick}
    >
      APPLY
    </button>
  ) : null;

  return (
    <div
      id={`pv-spinbox-${id}`}
      className="carbon-pv-digit-wheel"
      role="group"
      aria-label={typeof props.label === 'string' ? props.label : 'Digit wheel'}
      data-stepping={stepping}
      data-draft={apply && heldData !== null ? 'true' : undefined}
      tabIndex={isDisabled(props as WidgetProps) ? -1 : 0}
      {...inert.attrs}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onMouseDown={onMouseDown}
      onMouseLeave={onMouseLeave}
      onDoubleClick={onDoubleClick}
      style={{
        width: layout.width,
        height: layout.height,
        position: 'relative',
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'stretch',
        boxSizing: 'border-box',
        ...ownBorder('var(--cds-border-subtle, #8d8d8d)'),
        backgroundColor: whiteOut
          ? WHITE_FACE
          : typeof props.backgroundColor === 'string'
            ? props.backgroundColor
            : 'var(--cds-field, #ffffff)',
        ...askedAlarmFrame(props, pv.severity ?? AlarmSeverity.NO_ALARM, profile),
      }}
    >
      {body}
      {selectedButtons}
      {applyButton}
      {typing !== null ? (
        <input
          aria-label="Type a value"
          autoFocus
          maxLength={count + 2}
          value={typing}
          style={{ ...textStyle, position: 'absolute', inset: 0, boxSizing: 'border-box' }}
          onChange={(e) => setTyping(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') commitTyped(typing);
            else if (e.key === 'Escape') setTyping(null);
          }}
          onKeyUp={(e) => e.stopPropagation()}
          onBlur={() => setTyping(null)}
        />
      ) : null}
      {inert.note}
    </div>
  );
}
