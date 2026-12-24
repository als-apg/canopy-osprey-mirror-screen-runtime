import { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';
import {
  TextInput,
  Slider,
  Toggle,
  ProgressBar,
  Tag,
  Dropdown,
  Checkbox,
  RadioButtonGroup,
  RadioButton,
} from '@carbon/react';
import { usePV } from '@slaclab/canopy-react';
import { alarmBorderStyle, alarmContentColor } from '../alarm.js';
import { AlarmSeverity, AlarmSeverityName } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { useRenderProfile } from '../renderMode.js';
import type { RenderProfile } from '../renderMode.js';
import type { WidgetProps, WidgetType } from '../types.js';
import { writeDialogAction, writeKind } from '../record/writeKind.js';
import { MIN_FONT_SIZE, useFitText } from '../shared/useFitText.js';
import { useResolveAsset } from '../assets.js';
import { gatedWriteOptions, isLocalChannel, useGatedWrite } from '../writeGate/useGatedWrite.js';
import type { WriteWhat } from '../writeGate/useGatedWrite.js';
import {
  exactNumberText,
  hasStage,
  nudgedExactly,
  stageScope,
  stagedText as textOfStaged,
  useStaged,
} from '../staging/staging.js';
import { parseNumericEntry } from './numericEntry.js';
import { textFace } from '../shared/textFace.js';
import {
  disabledReason,
  hostInertReason,
  isDisabled,
  ownInertReason,
  useInert,
  useInertOnInner,
  useSelfDisabled,
} from '../writeGate/inert.js';
import { displayText, entryText, formatNumber, numberFormat, widgetPrecision } from './pvText.js';
import { useLiveDisplay, useLiveHidden } from '../record/liveRegistry.js';
import {
  NOT_AN_ENTRY,
  carbonSliderReaches,
  onStepGrid,
  sendsTwoStates,
  sendsWithin,
  stepsLeadTo,
  useRestoreOffer,
} from '../record/restoreOffer.js';
import type { RestoreSend } from '../record/restoreOffer.js';
import {
  BIT_NOT_VALID,
  BIT_VALUE_UNKNOWN,
  bitIsSet,
  bitNotValid,
  bitWord,
  unwrittenLocal,
  widgetBit,
  withBit,
} from './bits.js';

/**
 * A 50%-alpha glow of `color`. A literal hex keeps the absolute path: an existing hex
 * alpha is dropped before `80` is appended. A `var()` or `light-dark()` colour (a resolved
 * colour role) cannot take a hex suffix, so it is mixed with transparent instead.
 */
export function glowColor(color: string): string {
  if (/^\s*(var|light-dark)\(/i.test(color)) {
    return `color-mix(in srgb, ${color} 50%, transparent)`;
  }
  if (/^#[0-9a-f]{8}$/i.test(color)) return `${color.slice(0, 7)}80`;
  if (/^#[0-9a-f]{4}$/i.test(color)) return `${color.slice(0, 4)}80`;
  return `${color}80`;
}

/**
 * Whether a state widget shows "no state" for its own PV: a machine PV is
 * bound, it is not connected, and the widget renders live (an editor preview
 * keeps its design look). A disconnected PV's value is a placeholder (`0`),
 * never data, so state and value widgets draw nothing from it and carry
 * `data-pv-nostate="true"`. A `loc://` local never reaches a machine (the link
 * state skips it too): an undeclared local reads disconnected until it is
 * written, and its widget keeps its normal rendering.
 */
function noState(pvName: unknown, pv: { connected: boolean }, isEditing: boolean): boolean {
  if (typeof pvName !== 'string') return false;
  const name = pvName.trim();
  return name !== '' && !name.startsWith('loc://') && !pv.connected && !isEditing;
}

/** The `data-pv-nostate` attribute, present only while there is no state to show. */
function noStateAttr(nostate: boolean): { 'data-pv-nostate'?: 'true' } {
  return nostate ? { 'data-pv-nostate': 'true' } : {};
}

/** An authored colour/font prop (a non-empty string), else undefined. */
function styleProp(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

/**
 * Field paint for a text readout from its IR colours. An authored background
 * is the field, edge to edge. A readout carrying only a foreground draws on
 * the display background — the converter omits backgroundColor exactly when
 * EDM uses the display background — so no Carbon field is invented under text
 * coloured for the legacy canvas (dark text would vanish on it). Neither
 * colour → {} (the stylesheet's Carbon field, unchanged).
 */
function authoredFieldStyle(
  foreground: string | undefined,
  background: string | undefined
): CSSProperties {
  if (foreground === undefined && background === undefined) return {};
  return { backgroundColor: background ?? 'transparent', borderColor: 'transparent' };
}

interface ReadoutAlarm {
  /** Frame (border/background) overrides for the widget box. */
  frame: CSSProperties;
  /** Text colour: the authored colour, or the severity's when it repaints. */
  color: string | undefined;
  /** Show a severity pill. */
  pill: boolean;
  /** Draw no value text (EDM's disconnected box is empty). */
  blank: boolean;
}

/**
 * Alarm and connection presentation of a PV-bound readout under the render
 * profile. `edm`: alarm-sensitive content (alarmSensitiveContent, the IR's
 * `alarmSensitive`) is recoloured with the palette — the authored colour at
 * NO_ALARM, EDM colors.list semantics — and a disconnected PV is an empty box
 * outlined in the disconnected colour (x_text_dsp_obj.cc). `carbon`: severity
 * pills on any alarming value. Either way an alarm border is drawn only when
 * the widget is border-sensitive (prop, else the profile's default).
 */
function readoutAlarm(
  pv: { connected: boolean; severity: AlarmSeverity },
  props: WidgetProps,
  profile: RenderProfile,
  ownColor: string | undefined
): ReadoutAlarm {
  if (profile.disconnected === 'outline' && !pv.connected) {
    return {
      frame: {
        borderColor: profile.alarmPalette[AlarmSeverity.DISCONNECTED] ?? 'transparent',
        borderWidth: 2,
        borderStyle: 'solid',
        backgroundColor: 'transparent',
      },
      color: ownColor,
      pill: false,
      blank: true,
    };
  }
  const borderSensitive =
    typeof props.alarmSensitiveBorder === 'boolean'
      ? props.alarmSensitiveBorder
      : profile.alarmBorderDefault;
  const frame = alarmBorderStyle(pv.severity, borderSensitive, profile.alarmPalette);
  if (profile.alarmContent === 'colour') {
    const color = pv.connected
      ? alarmContentColor(
          pv.severity,
          props.alarmSensitiveContent === true,
          ownColor,
          profile.alarmPalette
        )
      : ownColor;
    return { frame, color, pill: false, blank: false };
  }
  const pill = pv.connected && pv.severity !== AlarmSeverity.NO_ALARM;
  return { frame, color: ownColor, pill, blank: false };
}

/**
 * The alarm frame of a state or control widget that asks for one
 * (`alarmSensitiveBorder: true`): the severity's colour from the profile's
 * palette while the channel is in alarm. A widget that does not ask, or sets
 * false, gets {}: it is drawn as before, whatever the profile's default.
 */
function askedAlarmFrame(
  props: WidgetProps,
  severity: AlarmSeverity,
  profile: RenderProfile
): CSSProperties {
  return alarmBorderStyle(severity, props.alarmSensitiveBorder === true, profile.alarmPalette);
}

const NO_ALARM_PRESENTATION: ReadoutAlarm = {
  frame: {},
  color: undefined,
  pill: false,
  blank: false,
};

/** PVTextDisplay — Carbon Tag/Text showing live PV value */
export function CarbonPVTextDisplay({ layout, props, isSelected }: WidgetRendererProps) {
  const pvName = props.pvName as string | undefined;
  const pv = usePV(pvName);
  const profile = useRenderProfile();

  const label = props.label as string | undefined;
  const align =
    (props.align as 'left' | 'center' | 'right' | undefined) ?? profile.readoutAlign ?? undefined;
  const staticText = props.text as string | undefined;
  const foregroundColor = styleProp(props.foregroundColor);
  const backgroundColor = styleProp(props.backgroundColor);
  const fontFamily = styleProp(props.fontFamily);
  const hasPv = pvName !== undefined && pvName !== '';
  // A channel-less PyDMLabel is a static caption: show `text`, and skip the
  // alarm border (no PV, no alarm state) so it isn't drawn as a bordered field.
  const isStatic = !hasPv && staticText !== undefined;
  const alarm = isStatic
    ? { ...NO_ALARM_PRESENTATION, color: foregroundColor }
    : readoutAlarm(pv, props, profile, foregroundColor);
  // Text on an authored/display background uses the profile's text metrics;
  // text in the Carbon field keeps a field inset.
  const onCarbonField = !isStatic && foregroundColor === undefined && backgroundColor === undefined;
  const inset = onCarbonField ? profile.fieldInset : profile.textInset;
  const value = pv.connected
    ? displayText(pv, props)
    : isStatic
      ? staticText
      : alarm.blank
        ? ''
        : '---';
  useLiveDisplay(pvName, pv.connected ? value : undefined);
  // Default ~13px matches the .carbon-pv-display__value rule (0.8125rem).
  const maxFontSize = (props.fontSize as number) ?? 13;
  const fit = (props.fitText as boolean) ?? false;
  const { ref, fontSize } = useFitText<HTMLDivElement>(
    maxFontSize,
    [label, value, layout.width, layout.height],
    undefined,
    fit
  );

  const severityTag = (() => {
    switch (pv.severity) {
      case AlarmSeverity.MINOR:
        return 'magenta' as const;
      case AlarmSeverity.MAJOR:
        return 'red' as const;
      case AlarmSeverity.INVALID:
        return 'purple' as const;
      case AlarmSeverity.DISCONNECTED:
        return 'gray' as const;
      default:
        return 'green' as const;
    }
  })();

  return (
    <div
      className={`carbon-pv-display ${isSelected ? 'carbon-pv-display--selected' : ''}`}
      style={{
        width: layout.width,
        height: layout.height,
        ...authoredFieldStyle(foregroundColor, backgroundColor),
        ...(inset !== null ? { paddingLeft: inset, paddingRight: inset } : {}),
        ...alarm.frame,
      }}
    >
      <div
        ref={ref}
        className="carbon-pv-display__content"
        style={{ fontSize, ...textFace(props) }}
      >
        {label && <span className="carbon-pv-display__label">{label}</span>}
        <span
          className={
            isStatic
              ? 'carbon-pv-display__value carbon-pv-display__value--static'
              : 'carbon-pv-display__value'
          }
          style={{
            textAlign: align,
            color: alarm.color,
            fontFamily,
            // Fitted, the value never shrinks below its text: the row then
            // overflows and the font steps down until the whole value shows,
            // and the value is never cut to an ellipsis.
            ...(fit ? { flex: '1 0 auto', textOverflow: 'clip' } : {}),
          }}
        >
          {value}
        </span>
      </div>
      {alarm.pill && (
        <Tag size="sm" type={severityTag} className="carbon-pv-display__alarm-tag">
          {AlarmSeverityName[pv.severity]}
        </Tag>
      )}
    </div>
  );
}

/**
 * The gated-write options of a widget that writes its `pvName`: what its
 * props ask, and for the confirmation dialog its label and how the run
 * writes ({@link writeKind}: a setpoint is set).
 */
function setsValue(type: WidgetType, props: WidgetProps) {
  return gatedWriteOptions(props, {
    label: props.label,
    action: writeDialogAction(writeKind(type, props, 'pvName')),
  });
}

/** `text` as a field showing `units` after its value reads it: without them. */
function withoutUnits(text: string, units: string): string {
  const typed = text.trimEnd();
  return units !== '' && typed.endsWith(units) ? typed.slice(0, -units.length).trimEnd() : text;
}

/**
 * What a text entry sends for `text`: on a `numeric` channel the number it
 * reads as, or null (nothing is sent); on any other a leading number, else
 * the text itself.
 */
function entryValue(text: string, numeric: boolean): number | string | null {
  if (numeric) {
    const parsed = parseNumericEntry(text);
    return parsed.ok ? parsed.value : null;
  }
  const number = parseFloat(text);
  return isNaN(number) ? text : number;
}

/** PVTextInput — Carbon TextInput bound to PV */
/** Why an entry whose `stage` names no scope is inert. */
const STAGE_UNUSABLE = 'this entry stages its value, and its stage names no scope';
/** The hover of an entry whose staged value disagrees with another for its channel. */
const STAGED_CONFLICT = 'another entry stages a different value for this channel';
/** Why an entry is locked while a run writes its staged value. */
const STAGED_BEING_WRITTEN = 'its staged value is being written';
/** Why an entry with a `stage` scope and no staging store is inert. */
const STAGING_UNAVAILABLE = 'this entry stages its value, and staging is not available here';
/**
 * Why an entry with `writeOnEnter: false` is inert: the spec's pv-text-input
 * "Writes on Enter", and names no other key or event that writes.
 */
const NO_WRITE_KEY = 'writes on no key: writeOnEnter is false, and the Screen IR declares no other';

/**
 * The focus props of a field the screen disables (`enabled: false`): Carbon
 * draws it read-only, and it is out of the tab order, so the keyboard does not
 * stop where nothing can be typed. A press on it is the renderer's: it gives
 * the focus to nothing (ScreenRenderer's `pressTakesNoFocus`). Its disabled
 * state and reason stay on it for assistive technology. A field that is inert
 * for another reason (the gate, staging) keeps the focus, so the keyboard
 * reaches its reason.
 */
function noFocusWhenDisabled(props: Readonly<Record<string, unknown>>): { tabIndex?: number } {
  return isDisabled(props) ? { tabIndex: -1 } : {};
}

export function CarbonPVTextInput({
  id,
  layout,
  props,
  isSelected,
  isEditing,
}: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  // The text being entered, typed or nudged with the arrow keys: Enter alone
  // writes it.
  const [draft, setDraft] = useState<string | null>(null);
  // The text the field showed when it took the focus, kept while the operator
  // is in it with no draft (as Phoebus does): a new value of the channel does
  // not replace it, so a select-all and the typing after it act on the text
  // that was selected. Enter, Escape and leaving the field let it go.
  const [held, setHeld] = useState<string | null>(null);
  // With `showUnits` the field shows the channel's units after the value; a
  // draft that still ends with them is read without them.
  const units = props.showUnits === true && pv.units ? pv.units : '';
  const draftValue = draft !== null ? withoutUnits(draft, units) : null;
  const options = setsValue('PVTextInput', props);
  const gated = useGatedWrite(pv, options);
  // An entry with a `stage` scope writes nothing itself: Enter keeps the value
  // in the screen's staging store, the field shows the value that will be
  // sent (marked) in place of the live one, and an `apply_staged` action
  // writes the scope through the gate. Where nothing provides a store the
  // entry is inert: it never falls back to writing. A local channel is not a
  // machine write and ignores `stage`.
  // So is an entry whose `stage` names no scope (empty after macro
  // substitution, not a string). While a run writes the scope, an entry
  // holding a staged value is locked: no edit, no Escape.
  const stages = pv.address !== '' && !isLocalChannel(pv.address) && hasStage(props);
  const scope = stages ? stageScope(props) : null;
  const { store: staging, staged, locked, conflict } = useStaged(scope, pv.address);
  const inert = useInert(
    disabledReason(props) ??
      (props.writeOnEnter === false ? NO_WRITE_KEY : null) ??
      ownInertReason(gated, pv.address) ??
      (stages && scope === null
        ? STAGE_UNUSABLE
        : stages && staging === null
          ? STAGING_UNAVAILABLE
          : locked
            ? STAGED_BEING_WRITTEN
            : null)
  );
  // Its channel has not connected: the field is disabled (below).
  useSelfDisabled(!pv.connected && !!props.pvName);
  // The text the channel's value is shown as: never a draft or a staged value.
  useLiveDisplay(
    props.pvName,
    pv.connected
      ? units !== ''
        ? `${entryText(pv, props)} ${units}`
        : entryText(pv, props)
      : undefined
  );
  const precision = widgetPrecision(props) ?? (pv.precision > 0 ? pv.precision : undefined);
  const stagedText = staged === undefined ? null : textOfStaged(staged, precision);
  const alarm = readoutAlarm(pv, props, profile, styleProp(props.foregroundColor));
  // IR text/field colours and font on the Carbon input itself (inline beats
  // the .cds--text-input rules); absent props keep Carbon's field.
  const fontSize = typeof props.fontSize === 'number' ? props.fontSize : undefined;
  const align = props.align as CSSProperties['textAlign'] | undefined;
  const inputStyle: CSSProperties = {
    color: alarm.color,
    textAlign: align,
    backgroundColor: alarm.blank ? 'transparent' : styleProp(props.backgroundColor),
    fontFamily: styleProp(props.fontFamily),
    fontSize,
    ...textFace(props),
    ...(profile.fieldInset !== null
      ? { paddingLeft: profile.fieldInset, paddingRight: profile.fieldInset }
      : {}),
  };

  // A numeric PV (a number that is not an enum state) takes only a number: the
  // draft is checked here, so an empty or non-numeric one never reaches the
  // write dialog, and the reason sits under the field while it is typed.
  const numeric = pv.connected && typeof pv.value === 'number' && pv.enumChoices === undefined;
  if (numeric) inputStyle.fontVariantNumeric = 'tabular-nums';
  const entry = numeric && draftValue !== null ? parseNumericEntry(draftValue) : null;
  const rejected = entry !== null && !entry.ok ? entry.message : null;

  useRestoreOffer({
    pv,
    isEditing,
    inert,
    gated,
    dialog: options.dialog,
    ...(stages
      ? {
          staging: {
            holds: () => scope !== null && staging?.get(scope, pv.address) !== undefined,
          },
        }
      : {}),
    // Only what typing the value and Enter would send, unchanged. A one-line
    // field takes no line break.
    send: (raw) => {
      const text = String(raw);
      const typed = /[\r\n]/.test(text) ? null : entryValue(withoutUnits(text, units), numeric);
      return typed === raw
        ? { value: raw }
        : { reason: 'Typed into this entry, the recorded value would be sent as another one' };
    },
  });

  const commit = useCallback(() => {
    if (draftValue === null || !pv.connected) return;
    if (inert.inert) {
      setDraft(null);
      return;
    }
    const value = entryValue(draftValue, numeric);
    if (value === null) return; // The field keeps the draft and says why.
    const entered = numeric ? draftValue : undefined;
    if (stages) {
      // Staged or nothing: an entry that stages never writes. Its password is
      // asked for before the value is staged, as it is before a write.
      if (scope !== null && staging !== null) {
        const staged = { pv: pv.address, value, entered: draftValue };
        if (gated.askPassword === null) staging.set(scope, staged);
        else
          void gated.askPassword().then((given) => {
            if (given) staging.set(scope, staged);
          });
      }
    } else if (entered === undefined) void gated.write(value);
    else void gated.write(value, { entered });
    setDraft(null);
  }, [draftValue, numeric, pv.connected, pv.address, gated, inert.inert, staging, scope, stages]);

  // Arrow up/down nudge a numeric draft by one unit of its last shown digit
  // (Shift: ten units). Only the draft changes: Enter writes it.
  const nudge = useCallback(
    (direction: 1 | -1, coarse: boolean) => {
      const heldValue =
        held !== null && units !== '' && held.endsWith(` ${units}`)
          ? held.slice(0, -units.length - 1)
          : held;
      const shown = draftValue ?? heldValue ?? stagedText ?? entryText(pv, props);
      const parsed = parseNumericEntry(shown);
      if (!parsed.ok) return;
      // A staged value too long for plain decimals is shown with an exponent:
      // it steps by the widget's or the channel's precision, and the result
      // is shown exactly, as every staged value is.
      if (draftValue === null && stagedText !== null && /e/i.test(shown)) {
        // No step that is not a sensible nudge of the value: no jump.
        const step = 10 ** -(precision ?? 0) * (coarse ? 10 : 1);
        const next = nudgedExactly(parsed.value, direction * step);
        if (next === null) return;
        const text = exactNumberText(next, precision ?? 0);
        setDraft(text);
        return;
      }
      // A value in a format with a prefix or an exponent: hex and binary step
      // by one, kept in their format; an exponent has no last shown digit to
      // step, so it takes no nudge.
      if (!/^\s*[+-]?\d*\.?\d*\s*$/.test(shown)) {
        const format = numberFormat(props);
        if (format !== 'hex' && format !== 'binary') return;
        const next = parsed.value + direction * (coarse ? 10 : 1);
        setDraft(formatNumber(next, format, precision ?? 0));
        return;
      }
      const dot = shown.indexOf('.');
      const decimals = dot === -1 ? 0 : shown.length - dot - 1;
      const step = 10 ** -decimals * (coarse ? 10 : 1);
      const text = (parsed.value + direction * step).toFixed(decimals);
      setDraft(text);
    },
    [draftValue, held, units, stagedText, precision, pv, props]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        commit();
        setHeld(null);
      }
      if (e.key === 'Escape') {
        setHeld(null);
        // Escape drops the text being entered; with none, the staged value
        // of this screen instance. Not while a run is writing it.
        if (draft === null && staging !== null && scope !== null && !inert.inert) {
          staging.drop(scope, pv.address);
        }
        setDraft(null);
      }
      if (numeric && !inert.inert && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        nudge(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey);
      }
    },
    [commit, numeric, inert.inert, nudge, draft, staging, scope, pv.address]
  );

  const className = [
    'carbon-pv-input',
    isSelected ? 'carbon-pv-input--selected' : '',
    rejected !== null ? 'carbon-pv-input--invalid' : '',
    staged !== undefined ? 'carbon-pv-input--staged' : '',
    conflict ? 'carbon-pv-input--conflict' : '',
  ]
    .filter(Boolean)
    .join(' ');

  /** What the field shows with no draft and nothing held. */
  const shownText =
    stagedText ??
    (pv.connected
      ? units !== ''
        ? `${entryText(pv, props)} ${units}`
        : entryText(pv, props)
      : alarm.blank
        ? ''
        : '---');

  return (
    <div
      className={className}
      style={{ width: layout.width, height: layout.height, ...alarm.frame }}
      data-staged={staged !== undefined ? 'true' : undefined}
      aria-busy={locked ? 'true' : undefined}
      data-staged-conflict={conflict ? 'true' : undefined}
      {...(conflict && !inert.inert ? { title: STAGED_CONFLICT } : {})}
      {...inert.hover}
    >
      <TextInput
        {...inert.attrs}
        id={`pv-input-${id}`}
        labelText={(props.label as string) ?? ''}
        hideLabel={!props.label}
        invalid={rejected !== null}
        invalidText={rejected ?? ''}
        size="sm"
        value={draft ?? held ?? shownText}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
          if (!inert.inert) setDraft(e.target.value);
        }}
        onFocus={() => {
          if (!inert.inert) setHeld(shownText);
        }}
        onBlur={() => {
          // The entry "Writes on Enter" (`writeOnEnter`, default true): leaving
          // the field, by a click elsewhere or Tab, writes or stages nothing and
          // shows the channel's value again, as caQtDM's caTextEntry and a
          // single-line Phoebus entry do.
          setHeld(null);
          setDraft(null);
        }}
        onKeyDown={handleKeyDown}
        disabled={!pv.connected && !!props.pvName}
        readOnly={isEditing || inert.inert}
        {...noFocusWhenDisabled(props)}
        style={inputStyle}
      />
      {inert.note}
    </div>
  );
}

// Carbon "Launch" glyph, inlined to avoid an @carbon/icons-react dependency.
function LaunchGlyph({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
      <path d="M26 28H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h10v2H6v20h20V16h2v10a2 2 0 0 1-2 2Z" />
      <path d="M20 2v2h6.586L18 12.586 19.414 14 28 5.414V12h2V2H20Z" />
    </svg>
  );
}

/** The space between a launcher's icon and its label, in px. */
const ICON_GAP = 4;

/** The size of the icon a launcher `height` px high draws before its label. */
function labelIconSize(height: number): number {
  return Math.max(10, Math.min(16, height - 6));
}

/**
 * The room beside the icon for a launcher's label, in px: the box less the
 * icon, the gap and a 2 px margin on each side.
 */
function labelRoom(width: number, height: number): number {
  return width - labelIconSize(height) - ICON_GAP - 4;
}

/**
 * A launcher's label beside its icon: the font steps down from `fontSize`
 * until the whole label fits the room the icon leaves, as caQtDM's push
 * buttons scale their font to their box; at the smallest font it is cut.
 */
function IconLabel({
  text,
  fontSize,
  room,
}: {
  text: string;
  fontSize: number;
  room: number;
}): React.ReactElement {
  const { ref, fontSize: fitted } = useFitText<HTMLSpanElement>(fontSize, [text, room]);
  return (
    <span
      data-launcher-label
      style={{ marginLeft: ICON_GAP, maxWidth: room, minWidth: 0, overflow: 'hidden' }}
    >
      <span ref={ref} style={{ display: 'inline-block', whiteSpace: 'nowrap', fontSize: fitted }}>
        {text}
      </span>
    </span>
  );
}

/** PVButton — push or toggle button writing to a Control PV */
export function CarbonPVButton({ layout, props, isEditing }: WidgetRendererProps) {
  const controlPV = usePV(props.controlPV as string | undefined);
  const readbackPV = usePV(props.readbackPV as string | undefined);
  const colorPV = usePV(props.colorPV as string | undefined);
  const visibilityPV = usePV(props.visibilityPV as string | undefined);
  const profile = useRenderProfile();
  // The alarm frame a button asks for follows its state channel, else its control.
  const alarmFrame = askedAlarmFrame(
    props,
    props.readbackPV ? readbackPV.severity : controlPV.severity,
    profile
  );

  const buttonType = (props.buttonType as 'push' | 'toggle') ?? 'push';
  const labelType = (props.labelType as 'literal' | 'pvState') ?? 'literal';
  // undefined (not "On"/"Off") when unauthored, so a text-less button doesn't
  // fabricate captions the source screen never had.
  const onLabel = props.onLabel as string | undefined;
  const offLabel = props.offLabel as string | undefined;
  const authoredLabel = props.label as string | undefined;
  const hasAuthoredLabel =
    (authoredLabel !== undefined && authoredLabel !== '') ||
    (onLabel !== undefined && onLabel !== '') ||
    (offLabel !== undefined && offLabel !== '');
  const invisible = props.invisible === true;
  const fontFamily =
    (props.fontFamily as string) || 'var(--canopy-font-screen, IBM Plex Sans, sans-serif)';
  const fontSize = (props.fontSize as number) ?? 13;
  const foregroundColor = (props.foregroundColor as string) ?? '#ffffff';
  const baseBg = (props.backgroundColor as string) ?? '#0f62fe';

  // A disconnected readback has no state: no state colour, image or label.
  // A control-only button (no readbackPV) keeps its normal rendering.
  const nostate = noState(props.readbackPV, readbackPV, isEditing);

  // A button on one bit (`bit`, Phoebus bool_button) shows that bit and writes
  // only it: the bit's state is fixed at the click, the rest of the word is the
  // control channel's when the write is sent.
  const bit = widgetBit(props);
  const current = bitWord(controlPV.address, controlPV.connected, controlPV.value);
  // EDM/PyDM treat the state value as an INTEGER: 0.5 is OFF (trunc -> 0).
  const isOn =
    readbackPV.connected &&
    (bit !== undefined
      ? bitIsSet(readbackPV.value, bit)
      : typeof readbackPV.value === 'number'
        ? Math.trunc(readbackPV.value) !== 0
        : Boolean(readbackPV.value));
  // Without a current word there is nothing to change one bit of.
  const bitUnknown =
    bit !== undefined && !!controlPV.address && withBit(current, bit, true) === null;

  // EDM message buttons write authored press/release values ("1", "RESET",
  // enum names) — numeric strings become numbers, anything else writes as-is.
  const writeValue = (v: unknown): number | string | undefined => {
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && v !== '') {
      return Number.isFinite(Number(v)) ? Number(v) : v;
    }
    return undefined;
  };
  // On one bit, a press or release value sets the bit (non-zero) or clears it.
  const onBit = (v: number | string | undefined): WriteWhat | undefined =>
    v === undefined || bit === undefined ? v : { index: bit, on: Number(v) !== 0 };
  const pressValue = onBit(writeValue(props.pressValue));
  const releaseValue = onBit(writeValue(props.releaseValue));
  // What a press writes: its value, else 1 (on one bit: the bit set).
  const pressed = pressValue ?? onBit(1);
  // For a confirmation dialog that builds its own title: a push button is a
  // press named by the caption pressed, a toggle sets its channel.
  const pressedCaption =
    labelType === 'pvState' || nostate
      ? authoredLabel
      : isOn
        ? (onLabel ?? authoredLabel)
        : (offLabel ?? authoredLabel);
  const controlKind = writeKind('PVButton', props, 'controlPV');
  const options = gatedWriteOptions(props, {
    label: controlKind === 'setpoint' ? authoredLabel : pressedCaption,
    action: writeDialogAction(controlKind),
  });
  const gated = useGatedWrite(controlPV, options);
  // Inert for its own control write, or for the actions its host runs on a click.
  const inert = useInert(
    disabledReason(props) ??
      ownInertReason(gated, controlPV.address) ??
      hostInertReason(props) ??
      (controlPV.address && bitNotValid(props) ? BIT_NOT_VALID : null) ??
      (bitUnknown ? BIT_VALUE_UNKNOWN : null)
  );

  // One run per click. A toggle on one bit asks for the opposite of the state
  // the bit has at the click, and keeps asking for it until the write is sent.
  const handlePress = useCallback(() => {
    if (isEditing || inert.inert || !controlPV.address) return;
    const toggled: WriteWhat =
      bit === undefined ? (isOn ? 0 : 1) : { index: bit, on: !bitIsSet(current, bit) };
    const value = buttonType === 'toggle' ? toggled : pressed;
    if (value === undefined) return;
    void gated.write(value);
  }, [isEditing, inert.inert, controlPV.address, gated, buttonType, isOn, pressed, bit, current]);

  // A momentary press: the hook pairs it with the release (see useGatedWrite.press).
  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (isEditing || inert.inert || !controlPV.address || releaseValue === undefined) return;
      if (e.button > 0) return; // primary button / touch / pen contact only
      if (pressed === undefined) return;
      // On one bit the release restores only its bit, in the word the channel
      // holds when the release is sent.
      void gated.press(pressed, releaseValue, e.pointerId);
    },
    [isEditing, inert.inert, controlPV.address, gated, pressed, releaseValue]
  );

  // State images (Phoebus bool_button on/off image): readback on -> onImage,
  // off or disconnected -> offImage. A src that fails to load falls back to
  // the label; tracking the failed src (not a flag) lets a new src retry.
  const resolveAsset = useResolveAsset();
  const imageRef = nostate
    ? undefined
    : ((isOn ? props.onImage : props.offImage) as string | undefined);
  const imageSrc = imageRef ? resolveAsset(imageRef) : undefined;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = imageSrc !== undefined && failedSrc !== imageSrc;

  // Visibility PV: hide at runtime when its value is falsy
  const hiddenByChannel =
    !isEditing &&
    !!props.visibilityPV &&
    visibilityPV.connected &&
    !(typeof visibilityPV.value === 'number'
      ? visibilityPV.value !== 0
      : Boolean(visibilityPV.value));
  // Invisible toggle: hide at runtime, dim in editor
  const hidden = hiddenByChannel || (!isEditing && invisible);
  useLiveHidden(hidden);
  // A whole-value toggle sends the opposite of its readback's state. With no
  // readback that tells one state from the other it sends the same value on
  // every press, and offers only that one.
  const tellsState =
    readbackPV.connected &&
    (Number.isFinite(readbackPV.value) || typeof readbackPV.value === 'boolean');
  const sendsToggled: RestoreSend = (raw, kind) =>
    tellsState || raw !== (isOn ? 1 : 0)
      ? sendsTwoStates(raw, kind)
      : { reason: `With no readback of its state, the button writes only ${isOn ? 0 : 1}` };
  // Only a toggle sets its channel: a push button's value is never restored.
  useRestoreOffer(
    controlKind === 'setpoint'
      ? {
          pv: controlPV,
          isEditing,
          inert,
          gated,
          dialog: options.dialog,
          bit,
          send: sendsToggled,
        }
      : null
  );
  // A state label shows the readback's value.
  useLiveDisplay(
    props.readbackPV,
    labelType === 'pvState' && readbackPV.connected ? readbackPV.displayValue : undefined
  );
  if (hidden) return null;

  // Phoebus transparent=true: no painted chrome at all. It short-circuits every
  // background source below; the keyword (not an omitted property) is needed,
  // or Chromium paints its UA ButtonFace grey.
  const transparent = props.transparent === true;

  // Background precedence: a live color PV wins; then EDM state colors
  // (onColor/offColor track the readback, the EDM toggle look); then the
  // authored static background.
  const stateBg =
    !nostate && (props.onColor || props.offColor)
      ? ((isOn ? props.onColor : props.offColor) as string | undefined)
      : undefined;
  const backgroundColor = transparent
    ? 'transparent'
    : props.colorPV && colorPV.connected && typeof colorPV.value === 'string'
      ? colorPV.value
      : (stateBg ?? baseBg);

  let label: React.ReactNode;
  // The accessible name of a button whose label is not drawn.
  let hiddenLabel: string | undefined;
  if (labelType === 'pvState') {
    // displayValue maps enum ordinals to their state strings (EDM parity).
    label = readbackPV.connected ? readbackPV.displayValue : '';
  } else if (nostate) {
    // The on/off captions are state; only a plain authored label stays.
    label = authoredLabel ?? '';
  } else if (hasAuthoredLabel) {
    label = isOn ? (onLabel ?? authoredLabel ?? '') : (offLabel ?? authoredLabel ?? '');
    // A launcher with showIcon draws its icon before the label (caQtDM's
    // Menu-stacked shell command, PyDM's buttons), the label fitted to the
    // room beside it; a box too small for any label there draws the icon
    // alone, as caQtDM draws a launcher with no label.
    if (props.showIcon === true) {
      const text = String(label);
      const room = labelRoom(layout.width, layout.height);
      const glyph = <LaunchGlyph size={labelIconSize(layout.height)} />;
      if (room < MIN_FONT_SIZE) {
        label = glyph;
        hiddenLabel = text;
      } else {
        label = (
          <>
            {glyph}
            <IconLabel text={text} fontSize={fontSize} room={room} />
          </>
        );
      }
    }
  } else {
    // Unlabeled: a small or showIcon button is a launcher/glyph → draw an icon;
    // anything else stays a blank press target rather than a fabricated caption.
    const isIconButton = props.showIcon === true || (layout.width <= 24 && layout.height <= 24);
    label = isIconButton ? (
      <LaunchGlyph size={Math.max(12, Math.min(layout.width, layout.height) - 6)} />
    ) : (
      ''
    );
  }

  // With a release value the press/release pair must straddle the hold
  // (EDM message-button semantics), so the press rides pointerdown and the
  // release follows the pointer coming up; otherwise a plain click writes the
  // press value.
  // An inert button has no press handler: a click or Enter writes nothing.
  const pressHandlers = inert.inert
    ? {}
    : releaseValue !== undefined && buttonType !== 'toggle'
      ? { onPointerDown: handlePointerDown }
      : { onClick: handlePress };

  const button = (
    <button
      {...pressHandlers}
      {...inert.attrs}
      {...noStateAttr(nostate)}
      aria-label={hiddenLabel}
      style={{
        width: layout.width,
        height: layout.height,
        backgroundColor,
        ...(transparent ? { boxShadow: 'none' } : {}),
        color: foregroundColor,
        fontFamily,
        fontSize,
        ...textFace(props),
        border: 'none',
        ...alarmFrame,
        borderRadius: 2,
        cursor: isEditing ? 'default' : inert.inert ? 'not-allowed' : 'pointer',
        opacity: invisible ? 0.35 : 1,
        padding: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {showImage ? (
        <img
          src={imageSrc}
          alt={typeof label === 'string' ? label : ''}
          onError={() => setFailedSrc(imageSrc)}
          style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
        />
      ) : (
        label
      )}
    </button>
  );
  // The description sits beside the button: inside it, it would join the name.
  return inert.inert ? (
    <>
      {button}
      {inert.note}
    </>
  ) : (
    button
  );
}

/**
 * A slider's authored colours: `backgroundColor` fills its box, and
 * `foregroundColor` its text and track (Phoebus scaled slider). Neither
 * set: {} (Carbon's own look, unchanged).
 */
function sliderColorStyle(props: WidgetProps): CSSProperties {
  const style: Record<string, string> = {};
  const fg = styleProp(props.foregroundColor);
  const bg = styleProp(props.backgroundColor);
  if (bg !== undefined) style.backgroundColor = bg;
  if (fg !== undefined) {
    style.color = fg;
    style['--cds-text-primary'] = fg;
    style['--cds-border-strong'] = fg;
  }
  return style as CSSProperties;
}

/**
 * The range a slider spans: the authored `minValue`/`maxValue` when they
 * make one, else the channel's limits when they do, else 0 to 100. A channel
 * that states no range reports 0 to 0, which spans nothing.
 */
function sliderRange(
  props: WidgetProps,
  pv: { lowerLimit?: number; upperLimit?: number }
): { min: number; max: number } {
  const lower = typeof props.minValue === 'number' ? props.minValue : pv.lowerLimit;
  const upper = typeof props.maxValue === 'number' ? props.maxValue : pv.upperLimit;
  if (typeof lower === 'number' && typeof upper === 'number' && lower < upper) {
    return { min: lower, max: upper };
  }
  const { lowerLimit, upperLimit } = pv;
  if (typeof lowerLimit === 'number' && typeof upperLimit === 'number' && lowerLimit < upperLimit) {
    return { min: lowerLimit, max: upperLimit };
  }
  return { min: 0, max: 100 };
}

/**
 * PVSlider — a slider bound to its PV: Carbon's Slider, fitted to its box;
 * with `orientation: 'vertical'` an upright slider, low at the bottom, that
 * fills its box (Carbon has none).
 */
export function CarbonPVSlider({ id, layout, props, isSelected, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const nostate = noState(props.pvName, pv, isEditing);
  const { min, max } = sliderRange(props, pv);
  const vertical = props.orientation === 'vertical';
  const value = pv.connected ? (typeof pv.value === 'number' ? pv.value : 0) : 0;
  const options = setsValue('PVSlider', props);
  const gated = useGatedWrite(pv, options);
  const inert = useInert(disabledReason(props) ?? ownInertReason(gated, pv.address));
  // The upright slider's arrow keys step by `increment` (default 1), and its
  // drag stops on whole steps from the lowest value.
  const step = typeof props.increment === 'number' && props.increment > 0 ? props.increment : 1;
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    gated,
    dialog: options.dialog,
    // Upright, an arrow key also stops on the highest value.
    send: sendsWithin(min, max, (raw) =>
      vertical
        ? raw === max || onStepGrid(raw, min, step) || stepsLeadTo(raw, value, step, min, max)
        : carbonSliderReaches(raw, min, max)
    ),
  });
  useSelfDisabled(!pv.connected && !!props.pvName);

  // The value under the user's hand while dragging or stepping; null when the
  // slider shows the PV. It is written only on drag stop or key-up, and only
  // when it differs from the PV's value.
  const [local, setLocal] = useState<number | null>(null);
  const localRef = useRef<number | null>(null);
  const setLocalValue = (v: number | null) => {
    localRef.current = v;
    setLocal(v);
  };

  const handleChange = ({ value: v }: { value: number }) => {
    if (isEditing || inert.inert) return;
    setLocalValue(v === value ? null : v);
  };

  const commit = () => {
    const v = localRef.current;
    if (isEditing || v === null) return;
    if (inert.inert) {
      setLocalValue(null);
      return;
    }
    if (v === value) {
      setLocalValue(null);
      return;
    }
    // Settled either way: a confirmed value now comes back as the PV's, and a
    // non-confirmed one steps the reset key, remounting the slider on the PV's.
    void gated.write(v).then(() => {
      if (localRef.current === v) setLocalValue(null);
    });
  };

  const handleKeyUp = (e: React.KeyboardEvent) => {
    if (e.key.startsWith('Arrow')) commit();
  };

  // On the upright slider up and right raise the value; it writes on key-up
  // like the Carbon one.
  const handleUprightKey = (e: React.KeyboardEvent) => {
    const direction =
      e.key === 'ArrowUp' || e.key === 'ArrowRight'
        ? 1
        : e.key === 'ArrowDown' || e.key === 'ArrowLeft'
          ? -1
          : 0;
    if (direction === 0) return;
    e.preventDefault();
    const from = localRef.current ?? value;
    handleChange({ value: Math.min(max, Math.max(min, from + direction * step)) });
  };

  return (
    <div
      className={`carbon-pv-slider ${isSelected ? 'carbon-pv-slider--selected' : ''}`}
      {...noStateAttr(nostate)}
      // A read-only Carbon slider drops its thumb from the tab order, so the
      // inert slider's box is the focus stop that carries the reason.
      {...inert.attrs}
      {...(inert.inert ? { tabIndex: 0 } : {})}
      style={{ width: layout.width, height: layout.height, ...sliderColorStyle(props) }}
      onKeyUp={handleKeyUp}
    >
      {inert.note}
      {nostate ? (
        // No value, so no thumb position: an empty, inert track.
        <div
          className="carbon-pv-slider__nostate"
          style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center' }}
        >
          <div
            style={{
              width: '100%',
              height: 2,
              backgroundColor: 'var(--cds-border-subtle, #8d8d8d)',
            }}
          />
        </div>
      ) : vertical && inert.inert ? (
        // Read-only upright, as Carbon's read-only slider along: the track and
        // the part filled up to the value, and no thumb. (A range input has no
        // read-only state; its thumb would stay live.)
        <div
          role="slider"
          className="carbon-pv-slider__upright carbon-pv-slider__upright--readonly"
          aria-orientation="vertical"
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-readonly="true"
          style={{ position: 'relative', width: '100%', height: '100%' }}
        >
          <div
            style={{
              position: 'absolute',
              left: '50%',
              top: 0,
              bottom: 0,
              width: 2,
              transform: 'translateX(-50%)',
              backgroundColor: 'var(--cds-border-subtle, #8d8d8d)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: '50%',
              bottom: 0,
              width: 2,
              height: `${max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) * 100 : 0}%`,
              transform: 'translateX(-50%)',
              backgroundColor: 'var(--cds-layer-selected-inverse, #161616)',
            }}
          />
        </div>
      ) : vertical ? (
        <input
          key={gated.resetKey}
          id={`pv-slider-${id}`}
          type="range"
          className="carbon-pv-slider__upright"
          min={min}
          max={max}
          step={step}
          value={local ?? value}
          aria-orientation="vertical"
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={local ?? value}
          aria-readonly={inert.inert || undefined}
          disabled={!pv.connected && !!props.pvName}
          onChange={(e) => handleChange({ value: Number(e.currentTarget.value) })}
          onKeyDown={handleUprightKey}
          onPointerUp={commit}
          style={{
            // Upright, low at the bottom.
            writingMode: 'vertical-lr',
            direction: 'rtl',
            width: '100%',
            height: '100%',
            margin: 0,
            accentColor: styleProp(props.foregroundColor),
          }}
        />
      ) : (
        <Slider
          key={gated.resetKey}
          id={`pv-slider-${id}`}
          labelText=""
          hideTextInput
          min={min}
          max={max}
          value={local ?? value}
          onChange={handleChange}
          onRelease={commit}
          disabled={!pv.connected && !!props.pvName}
          readOnly={inert.inert}
        />
      )}
    </div>
  );
}

/**
 * The limits a spinner steps within: the channel's (`limitsFromPV` not false,
 * and the channel states a range), else the widget's `minValue`/`maxValue`;
 * either bound may be missing.
 */
function spinnerLimits(
  props: WidgetProps,
  pv: { lowerLimit?: number; upperLimit?: number }
): { min?: number; max?: number } {
  const lower = pv.lowerLimit;
  const upper = pv.upperLimit;
  if (
    props.limitsFromPV !== false &&
    typeof lower === 'number' &&
    typeof upper === 'number' &&
    lower < upper
  ) {
    return { min: lower, max: upper };
  }
  return {
    min: typeof props.minValue === 'number' ? props.minValue : undefined,
    max: typeof props.maxValue === 'number' ? props.maxValue : undefined,
  };
}

/**
 * PVSpinbox — a number field with step buttons (Phoebus spinner): it shows
 * the channel's value in its `format` and precision, a step button or an
 * arrow key writes the value ± `increment` (default 1) kept within the
 * limits, and Enter writes a typed number. It writes through the gate, asks
 * for confirmation when the node does, and renders inert while disabled. It
 * writes nothing while disconnected, and steps nothing from a value that is
 * not a finite number.
 */
export function CarbonPVSpinbox({ id, layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const nostate = noState(props.pvName, pv, isEditing);
  const options = setsValue('PVSpinbox', props);
  const gated = useGatedWrite(pv, options);
  const inert = useInert(disabledReason(props) ?? ownInertReason(gated, pv.address));
  // Its channel has not connected: disabled, as a text entry is there; it
  // takes no typing that Enter would drop.
  const off = !pv.connected && !!props.pvName;
  useSelfDisabled(off);
  const [draft, setDraft] = useState<string | null>(null);
  const increment =
    typeof props.increment === 'number' && props.increment > 0 ? props.increment : 1;
  const { min, max } = spinnerLimits(props, pv);
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    gated,
    dialog: options.dialog,
    // Any number can be typed, so its step does not matter.
    send: sendsWithin(min, max),
  });
  const current =
    pv.connected && typeof pv.value === 'number' && Number.isFinite(pv.value)
      ? pv.value
      : undefined;
  useLiveDisplay(props.pvName, current !== undefined ? entryText(pv, props) : undefined);
  const entry = draft !== null ? parseNumericEntry(draft) : null;
  const rejected = entry !== null && !entry.ok ? entry.message : null;

  const write = (value: number) => {
    if (isEditing || inert.inert || !pv.connected) return;
    const kept = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, value));
    void gated.write(kept);
  };
  const step = (direction: 1 | -1) => {
    if (current === undefined) return;
    write(current + direction * increment);
  };
  const commit = () => {
    // Disconnected, the draft stays, as a text entry's does.
    if (draft === null || !pv.connected) return;
    const parsed = parseNumericEntry(draft);
    if (!parsed.ok) return; // the field keeps the draft and says why
    write(parsed.value);
    setDraft(null);
  };

  const fg = styleProp(props.foregroundColor);
  const bg = styleProp(props.backgroundColor);
  const shown =
    draft ?? (pv.connected && current !== undefined ? entryText(pv, props) : nostate ? '' : '---');
  const buttonStyle: CSSProperties = {
    flex: '1 1 0',
    minHeight: 0,
    padding: 0,
    border: 'none',
    fontSize: 8,
    lineHeight: 1,
    cursor: inert.inert ? 'not-allowed' : 'pointer',
    backgroundColor: 'var(--cds-layer-accent, #e0e0e0)',
    color: 'var(--cds-text-primary, #161616)',
  };
  const buttons = (
    <div style={{ display: 'flex', flexDirection: 'column', width: 16, flex: '0 0 16px' }}>
      <button
        type="button"
        aria-label="Increase"
        {...inert.attrs}
        disabled={off}
        style={buttonStyle}
        onClick={() => step(1)}
      >
        ▲
      </button>
      <button
        type="button"
        aria-label="Decrease"
        {...inert.attrs}
        disabled={off}
        style={buttonStyle}
        onClick={() => step(-1)}
      >
        ▼
      </button>
    </div>
  );

  return (
    <div
      className="carbon-pv-spinbox"
      {...noStateAttr(nostate)}
      {...inert.hover}
      style={{
        width: layout.width,
        height: layout.height,
        display: 'flex',
        flexDirection: props.buttonsOnLeft === true ? 'row-reverse' : 'row',
        boxSizing: 'border-box',
        border: '1px solid var(--cds-border-subtle, #8d8d8d)',
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
    >
      <input
        id={`pv-spinbox-${id}`}
        {...inert.attrs}
        aria-invalid={rejected !== null ? 'true' : undefined}
        title={rejected ?? inert.attrs.title}
        value={shown}
        readOnly={isEditing || inert.inert}
        disabled={off}
        {...noFocusWhenDisabled(props)}
        onChange={(e) => {
          if (!inert.inert) setDraft(e.target.value);
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          else if (e.key === 'Escape') setDraft(null);
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            step(e.key === 'ArrowUp' ? 1 : -1);
          }
        }}
        style={{
          flex: '1 1 auto',
          minWidth: 0,
          border: 'none',
          padding: '0 4px',
          fontVariantNumeric: 'tabular-nums',
          fontSize: typeof props.fontSize === 'number' ? props.fontSize : undefined,
          color: fg,
          // Read-only, it drops Carbon's fill, as a Carbon read-only field does.
          backgroundColor: bg ?? (inert.inert ? 'transparent' : 'var(--cds-field, #ffffff)'),
          // No text cursor where no text can be typed.
          cursor: inert.inert ? 'default' : undefined,
          caretColor: inert.inert ? 'transparent' : undefined,
          textAlign: props.align as CSSProperties['textAlign'],
        }}
      />
      {buttons}
      {inert.note}
    </div>
  );
}

/**
 * A scrollbar's range and steps: the channel's limits (`limitsFromPV` not
 * false and the channel states a range), else `minValue`/`maxValue` (0 to 100);
 * `increment` per arrow step and `barLength` per page and for the thumb. A
 * range that is not one falls back to 0 to 100, with the steps a tenth and a
 * hundredth of it when the limits came from the channel (Phoebus scrollbar).
 */
function scrollbarRange(
  props: WidgetProps,
  pv: { lowerLimit?: number; upperLimit?: number }
): { min: number; max: number; step: number; page: number } {
  const fromPV =
    props.limitsFromPV !== false &&
    typeof pv.lowerLimit === 'number' &&
    typeof pv.upperLimit === 'number';
  let min = fromPV ? pv.lowerLimit! : typeof props.minValue === 'number' ? props.minValue : 0;
  let max = fromPV ? pv.upperLimit! : typeof props.maxValue === 'number' ? props.maxValue : 100;
  let page = typeof props.barLength === 'number' && props.barLength > 0 ? props.barLength : 10;
  let step = typeof props.increment === 'number' && props.increment > 0 ? props.increment : 1;
  if (!(min < max)) {
    min = 0;
    max = 100;
    if (fromPV) {
      page = 10;
      step = 1;
    }
  }
  return { min, max, step, page };
}

/**
 * PVScrollbar — a scrollbar that writes its channel (Phoebus scrollbar): the
 * thumb sits at the value within the range and is `barLength` long; the
 * arrows and the arrow keys write the value plus or minus `increment`, a
 * press on the track and PageUp/PageDown a `barLength` page, and a drag the
 * value where it is let go, if the pointer moved. The minimum is at the left
 * or the top, as in Phoebus, and every key moves the thumb the way its arrow
 * points. Nothing is written while the value is not known. Writes go through
 * the gate; it is inert while disabled or while writes are not accepted.
 */
export function CarbonPVScrollbar({ layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const nostate = noState(props.pvName, pv, isEditing);
  const options = setsValue('PVScrollbar', props);
  const gated = useGatedWrite(pv, options);
  const inert = useInert(disabledReason(props) ?? ownInertReason(gated, pv.address));
  const { min, max, step, page } = scrollbarRange(props, pv);
  const vertical = props.orientation === 'vertical';
  const current =
    pv.connected && typeof pv.value === 'number' && Number.isFinite(pv.value)
      ? pv.value
      : undefined;
  // The value under the pointer while the thumb is dragged; null otherwise.
  const [dragged, setDragged] = useState<number | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const grab = useRef<{ offset: number; from: number } | null>(null);

  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const write = (v: number) => {
    if (isEditing || inert.inert) return;
    void gated.write(clamp(v));
  };
  const stepBy = (delta: number) => {
    if (current !== undefined) write(current + delta);
  };

  const cross = vertical ? layout.width : layout.height;
  const length = vertical ? layout.height : layout.width;
  const track = Math.max(0, length - 2 * cross);
  const thumb = Math.min(track, Math.max(Math.min(cross, track), (track * page) / (max - min)));
  const shown = dragged ?? (current === undefined ? undefined : clamp(current));
  // A thumb with room to move is dragged to any value of the range. One that
  // fills its track leaves only the steps and the two ends they stop at.
  const drags = track > thumb && Number.isFinite(max - min);
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    gated,
    dialog: options.dialog,
    send:
      current === undefined
        ? () => ({ reason: 'The current value is not known, so the control writes nothing' })
        : sendsWithin(
            min,
            max,
            (raw) =>
              drags ||
              raw === min ||
              raw === max ||
              stepsLeadTo(raw, current, step, min, max) ||
              stepsLeadTo(raw, min, step, min, max)
          ),
  });
  const at = shown === undefined ? 0 : ((shown - min) / (max - min)) * (track - thumb);

  // In layout pixels: inside a scaled embed the track is drawn at another size.
  const along = (e: React.PointerEvent) => {
    const box = trackRef.current!.getBoundingClientRect();
    const drawn = vertical ? box.height : box.width;
    const pos = vertical ? e.clientY - box.top : e.clientX - box.left;
    return drawn > 0 ? (pos * track) / drawn : pos;
  };
  const valueAt = (pos: number) =>
    track > thumb ? clamp(min + (pos / (track - thumb)) * (max - min)) : min;

  const onTrackDown = (e: React.PointerEvent) => {
    if (isEditing || inert.inert || current === undefined) return;
    const pos = along(e);
    if (pos >= at && pos <= at + thumb) {
      // A thumb that fills the track has nowhere to go.
      if (track <= thumb) return;
      grab.current = { offset: pos - at, from: pos };
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDragged(clamp(current));
    } else {
      stepBy(pos < at ? -page : page);
    }
  };
  const onTrackMove = (e: React.PointerEvent) => {
    if (grab.current) setDragged(valueAt(along(e) - grab.current.offset));
  };
  const onTrackUp = (e: React.PointerEvent) => {
    if (!grab.current) return;
    const pos = along(e);
    const { offset, from } = grab.current;
    grab.current = null;
    setDragged(null);
    if (pos === from) return;
    const v = valueAt(pos - offset);
    if (v !== current) write(v);
  };

  const arrow = (label: string, glyph: string, delta: number) => (
    <button
      type="button"
      aria-label={label}
      {...inert.attrs}
      onClick={() => {
        if (!nostate) stepBy(delta);
      }}
      style={{
        width: cross,
        height: cross,
        flex: `0 0 ${cross}px`,
        padding: 0,
        border: 'none',
        fontSize: Math.max(6, Math.round(cross * 0.45)),
        lineHeight: 1,
        cursor: inert.inert ? 'not-allowed' : 'pointer',
        backgroundColor: 'var(--cds-layer-accent, #e0e0e0)',
        color: 'var(--cds-text-primary, #161616)',
      }}
    >
      {glyph}
    </button>
  );

  return (
    <div
      className="carbon-pv-scrollbar"
      role="scrollbar"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={shown}
      tabIndex={0}
      {...noStateAttr(nostate)}
      {...inert.hover}
      {...inert.attrs}
      onKeyDown={(e) => {
        // Towards the maximum: right or up, but down on a vertical bar,
        // whose maximum is at the bottom.
        const more = vertical ? ['ArrowDown'] : ['ArrowRight', 'ArrowUp'];
        const less = vertical ? ['ArrowUp'] : ['ArrowLeft', 'ArrowDown'];
        const delta = more.includes(e.key)
          ? step
          : less.includes(e.key)
            ? -step
            : e.key === (vertical ? 'PageDown' : 'PageUp')
              ? page
              : e.key === (vertical ? 'PageUp' : 'PageDown')
                ? -page
                : undefined;
        if (delta === undefined) return;
        stepBy(delta);
        e.preventDefault();
      }}
      style={{
        width: layout.width,
        height: layout.height,
        display: 'flex',
        flexDirection: vertical ? 'column' : 'row',
        boxSizing: 'border-box',
        backgroundColor: 'var(--cds-layer, #f4f4f4)',
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
    >
      {arrow('Decrease', vertical ? '▲' : '◀', -step)}
      <div
        ref={trackRef}
        className="carbon-pv-scrollbar__track"
        onPointerDown={onTrackDown}
        onPointerMove={onTrackMove}
        onPointerUp={onTrackUp}
        style={{ position: 'relative', flex: '1 1 auto', minWidth: 0, minHeight: 0 }}
      >
        {shown !== undefined && !nostate && (
          <div
            className="carbon-pv-scrollbar__thumb"
            style={{
              position: 'absolute',
              backgroundColor: 'var(--cds-border-strong, #8d8d8d)',
              borderRadius: 2,
              ...(vertical
                ? { left: 2, right: 2, top: at, height: thumb }
                : { top: 2, bottom: 2, left: at, width: thumb }),
            }}
          />
        )}
      </div>
      {arrow('Increase', vertical ? '▼' : '▶', step)}
      {inert.note}
    </div>
  );
}

/**
 * A toggle's authored switch colours: `onColor` fills the switch while on,
 * `offColor` while off (the Carbon variables the switch is painted with).
 */
function toggleColorStyle(props: WidgetProps): Record<string, string> {
  const style: Record<string, string> = {};
  const on = styleProp(props.onColor);
  const off = styleProp(props.offColor);
  if (on !== undefined) style['--cds-support-success'] = on;
  if (off !== undefined) style['--cds-toggle-off'] = off;
  return style;
}

/**
 * PVToggle — Carbon Toggle bound to PV. On one bit (`bit`) it shows that bit
 * and writes only it; a `label` is shown before the switch in
 * `foregroundColor` and `fontSize`.
 */
export function CarbonPVToggle({ id, layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const bit = widgetBit(props);
  const isOn =
    pv.connected &&
    (bit !== undefined
      ? bitIsSet(pv.value, bit)
      : typeof pv.value === 'number'
        ? pv.value !== 0
        : Boolean(pv.value));
  const current = bitWord(pv.address, pv.connected, pv.value);
  // On one bit, a local never written reads as 0: the control is live.
  const held = bit !== undefined && unwrittenLocal(pv.address, pv.connected);
  useSelfDisabled(!pv.connected && !held && !!props.pvName);
  const options = setsValue('PVToggle', props);
  const gated = useGatedWrite(pv, options);
  const inert = useInert(
    disabledReason(props) ??
      ownInertReason(gated, pv.address) ??
      (pv.address && bitNotValid(props) ? BIT_NOT_VALID : null) ??
      (bit !== undefined && !!pv.address && withBit(current, bit, true) === null
        ? BIT_VALUE_UNKNOWN
        : null)
  );
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    gated,
    dialog: options.dialog,
    bit,
    send: sendsTwoStates,
  });
  const label = typeof props.label === 'string' && props.label !== '' ? props.label : undefined;

  const handleToggle = useCallback(
    (checked: boolean) => {
      if (isEditing || inert.inert) return;
      void gated.write(bit === undefined ? (checked ? 1 : 0) : { index: bit, on: checked });
    },
    [isEditing, inert.inert, gated, bit]
  );

  return (
    <div
      style={{
        width: layout.width,
        height: layout.height,
        display: 'flex',
        alignItems: 'center',
        boxSizing: 'border-box',
        ...toggleColorStyle(props),
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
      {...inert.hover}
    >
      {label !== undefined && (
        <span
          className="carbon-pv-toggle__label"
          style={{
            marginRight: 6,
            whiteSpace: 'nowrap',
            color: styleProp(props.foregroundColor),
            fontSize: typeof props.fontSize === 'number' ? props.fontSize : undefined,
          }}
        >
          {label}
        </span>
      )}
      <Toggle
        {...inert.attrs}
        id={`pv-toggle-${id}`}
        labelText=""
        hideLabel
        size="sm"
        toggled={isOn}
        onToggle={handleToggle}
        labelA={(props.offLabel as string) ?? 'Off'}
        labelB={(props.onLabel as string) ?? 'On'}
        disabled={!pv.connected && !held && !!props.pvName}
        readOnly={inert.inert}
      />
      {inert.note}
    </div>
  );
}

/** PVProgressBar — Carbon ProgressBar bound to PV */
export function CarbonPVProgressBar({ layout, props, isSelected, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  // Disconnected: no value, so no fill at all (never a bar at `0`).
  const nostate = noState(props.pvName, pv, isEditing);
  const min = (props.minValue as number) ?? 0;
  const max = (props.maxValue as number) ?? 100;
  const value = pv.connected ? (typeof pv.value === 'number' ? pv.value : 0) : 0;
  const percent = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));

  const status = (() => {
    if (!pv.connected) return 'error' as const;
    if (pv.severity === AlarmSeverity.MAJOR) return 'error' as const;
    return 'active' as const;
  })();

  // Carbon's ProgressBar is horizontal-only; draw a custom bottom-up fill for vertical.
  const orientation = (props.orientation as 'horizontal' | 'vertical' | undefined) ?? 'horizontal';
  if (orientation === 'vertical') {
    const fillColor =
      status === 'error'
        ? 'var(--cds-support-error, #da1e28)'
        : 'var(--cds-support-success, #0f62fe)';
    return (
      <div
        className={`carbon-pv-progress carbon-pv-progress--vertical ${isSelected ? 'carbon-pv-progress--selected' : ''}`}
        {...noStateAttr(nostate)}
        style={{
          width: layout.width,
          height: layout.height,
          display: 'flex',
          alignItems: 'flex-end',
          backgroundColor: 'var(--cds-layer-accent, #393939)',
          border: '1px solid var(--cds-border-subtle, #393939)',
          borderRadius: 2,
          overflow: 'hidden',
          boxSizing: 'border-box',
        }}
      >
        {!nostate && (
          <div
            style={{
              width: '100%',
              height: `${percent}%`,
              backgroundColor: fillColor,
              transition: 'height 0.15s',
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div
      className={`carbon-pv-progress ${isSelected ? 'carbon-pv-progress--selected' : ''}`}
      {...noStateAttr(nostate)}
      style={{ width: layout.width, height: layout.height }}
    >
      {nostate ? (
        // An empty track: Carbon's error status would paint a full red bar.
        <div
          className="carbon-pv-progress__nostate"
          style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center' }}
        >
          <div
            style={{
              width: '100%',
              height: 8,
              backgroundColor: 'var(--cds-layer-accent, #393939)',
            }}
          />
        </div>
      ) : (
        <ProgressBar
          label={(props.label as string) ?? ''}
          hideLabel={!props.label}
          value={percent}
          status={status}
          size="small"
        />
      )}
    </div>
  );
}

/**
 * The range a level indicator spans: the channel's limits (`limitsFromPV`
 * not false and the channel states a range), else `minValue`/`maxValue` (0 to
 * 100); a range that is not one is 0 to 100.
 */
function levelRange(
  props: WidgetProps,
  pv: { lowerLimit?: number; upperLimit?: number }
): { min: number; max: number } {
  const lower = pv.lowerLimit;
  const upper = pv.upperLimit;
  if (
    props.limitsFromPV !== false &&
    typeof lower === 'number' &&
    typeof upper === 'number' &&
    lower < upper
  ) {
    return { min: lower, max: upper };
  }
  const min = typeof props.minValue === 'number' ? props.minValue : 0;
  const max = typeof props.maxValue === 'number' ? props.maxValue : 100;
  return min < max ? { min, max } : { min: 0, max: 100 };
}

/** Where `value` sits in the range, 0 to 1 (`logScale`: on a log scale). */
function levelFraction(value: number, min: number, max: number, log: boolean): number {
  const f =
    log && min > 0 && value > 0
      ? (Math.log10(value) - Math.log10(min)) / (Math.log10(max) - Math.log10(min))
      : (value - min) / (max - min);
  return Math.min(1, Math.max(0, f));
}

/** About five round tick values from `min` to `max`, both ends included when round. */
export function scaleTicks(min: number, max: number): number[] {
  const raw = (max - min) / 5;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let t = Math.ceil(min / step) * step; t <= max + step * 1e-9; t += step) {
    ticks.push(Number(t.toPrecision(12)));
  }
  return ticks;
}

/**
 * PVTank — a tank filled to the channel's value within its range (Phoebus
 * tank): `fillColor` up to the level, `emptyColor` above it, on
 * `backgroundColor`, with a scale of round values in `foregroundColor` beside
 * it (`scaleVisible` not false; `oppositeScaleVisible` on the other side too).
 * Horizontal (`orientation`) it fills from the left. Without a state it shows
 * no level.
 */
export function CarbonPVTank({ layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const nostate = noState(props.pvName, pv, isEditing);
  const { min, max } = levelRange(props, pv);
  const horizontal = props.orientation === 'horizontal';
  const log = props.logScale === true;
  const value = pv.connected && typeof pv.value === 'number' ? pv.value : undefined;
  const fraction = value === undefined ? undefined : levelFraction(value, min, max, log);
  const fontSize = typeof props.fontSize === 'number' ? props.fontSize : 11;
  const fg = styleProp(props.foregroundColor) ?? 'var(--cds-text-primary, #161616)';
  const ticks = scaleTicks(min, max);
  // The bar is inset so the labels at its ends stay in the box, as Qt's
  // QwtThermo and Phoebus's tank keep them: across, by half the wider end
  // label (about 0.6 em a character); down, by half a line.
  const scaled = props.scaleVisible !== false || props.oppositeScaleVisible === true;
  const ends = ticks.length === 0 ? [] : [ticks[0]!, ticks[ticks.length - 1]!];
  const endInset = !scaled
    ? 0
    : horizontal
      ? Math.ceil(Math.max(0, ...ends.map((t) => String(t).length)) * fontSize * 0.3)
      : Math.ceil(fontSize / 2);
  const scale = (side: 'start' | 'end') => (
    <div
      className="carbon-pv-tank__scale"
      style={{
        position: 'relative',
        flex: horizontal ? `0 0 ${fontSize + 6}px` : `0 0 ${fontSize * 3}px`,
        color: fg,
        fontSize,
        lineHeight: 1,
      }}
    >
      {ticks.map((t) => {
        const at = `${levelFraction(t, min, max, log) * 100}%`;
        return (
          <span
            key={t}
            style={{
              position: 'absolute',
              whiteSpace: 'nowrap',
              ...(horizontal
                ? {
                    left: at,
                    transform: 'translateX(-50%)',
                    [side === 'start' ? 'bottom' : 'top']: 2,
                  }
                : {
                    bottom: at,
                    transform: 'translateY(50%)',
                    [side === 'start' ? 'right' : 'left']: 3,
                  }),
            }}
          >
            {t}
          </span>
        );
      })}
    </div>
  );

  return (
    <div
      className="carbon-pv-tank"
      {...noStateAttr(nostate)}
      style={{
        width: layout.width,
        height: layout.height,
        display: 'flex',
        flexDirection: horizontal ? 'column' : 'row',
        boxSizing: 'border-box',
        padding: horizontal ? `2px ${Math.max(2, endInset)}px` : `${Math.max(2, endInset)}px 2px`,
        backgroundColor: styleProp(props.backgroundColor) ?? 'transparent',
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
    >
      {props.scaleVisible !== false && scale('start')}
      <div
        className="carbon-pv-tank__body"
        style={{
          position: 'relative',
          flex: '1 1 auto',
          minWidth: 0,
          minHeight: 0,
          overflow: 'hidden',
          borderRadius: 4,
          backgroundColor: styleProp(props.emptyColor) ?? '#c0c0c0',
        }}
      >
        {fraction !== undefined && !nostate && (
          <div
            className="carbon-pv-tank__fill"
            style={{
              position: 'absolute',
              left: 0,
              bottom: 0,
              backgroundColor: styleProp(props.fillColor) ?? '#0000ff',
              ...(horizontal
                ? { top: 0, width: `${fraction * 100}%` }
                : { right: 0, height: `${fraction * 100}%` }),
            }}
          />
        )}
      </div>
      {props.oppositeScaleVisible === true && scale('end')}
    </div>
  );
}

/**
 * PVThermometer — a tube over a bulb, filled in `fillColor` from the bulb up
 * to the channel's value within its range (the channel's limits when it
 * states them and `limitsFromPV` is not false, else `minValue`/`maxValue`).
 * Without a state the tube is empty.
 */
export function CarbonPVThermometer({ layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const nostate = noState(props.pvName, pv, isEditing);
  const { min, max } = levelRange(props, pv);
  const value = pv.connected && typeof pv.value === 'number' ? pv.value : undefined;
  const fraction =
    value === undefined || nostate ? undefined : levelFraction(value, min, max, false);
  const fill = styleProp(props.fillColor) ?? '#3cff3c';
  const bulb = Math.min(layout.width, layout.height / 3);
  const tube = bulb / 2;
  const edge = '1px solid var(--cds-border-strong, #8d8d8d)';

  return (
    <div
      className="carbon-pv-thermometer"
      {...noStateAttr(nostate)}
      style={{
        width: layout.width,
        height: layout.height,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        boxSizing: 'border-box',
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
    >
      <div
        className="carbon-pv-thermometer__tube"
        style={{
          position: 'relative',
          flex: '1 1 auto',
          width: tube,
          marginBottom: -tube / 2,
          border: edge,
          borderBottom: 'none',
          borderRadius: `${tube / 2}px ${tube / 2}px 0 0`,
          overflow: 'hidden',
          boxSizing: 'border-box',
          backgroundColor: 'var(--cds-layer, #f4f4f4)',
        }}
      >
        {fraction !== undefined && (
          <div
            className="carbon-pv-thermometer__fill"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: `${fraction * 100}%`,
              backgroundColor: fill,
            }}
          />
        )}
      </div>
      <div
        style={{
          flex: `0 0 ${bulb}px`,
          width: bulb,
          borderRadius: '50%',
          border: edge,
          boxSizing: 'border-box',
          backgroundColor: fraction !== undefined ? fill : 'transparent',
        }}
      />
    </div>
  );
}

/** PVLed — Custom LED indicator (no Carbon equivalent) */
export function CarbonPVLed({ layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const nostate = noState(props.pvName, pv, isEditing);
  // An LED on one bit (`bit`) shows that bit; without one, the whole value.
  const bit = widgetBit(props);
  const isOn =
    pv.connected &&
    (bit !== undefined
      ? bitIsSet(pv.value, bit)
      : typeof pv.value === 'number'
        ? pv.value !== 0
        : Boolean(pv.value));
  const onColor = (props.onColor as string) ?? '#24a148';
  const offColor = (props.offColor as string) ?? '#525252';
  const color = isOn ? onColor : offColor;
  const size = Math.min(layout.width, layout.height);

  if (nostate) {
    // No state: an unfilled ring, never the off colour.
    return (
      <div
        className="carbon-pv-led"
        data-pv-nostate="true"
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          backgroundColor: 'transparent',
          border: '1px solid var(--cds-border-subtle, #8d8d8d)',
          boxSizing: 'border-box',
        }}
      />
    );
  }

  return (
    <div
      className="carbon-pv-led"
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        backgroundColor: color,
        boxShadow: isOn
          ? `0 0 ${size / 2}px ${glowColor(color)}, inset 0 -2px 4px rgba(0,0,0,0.3)`
          : 'inset 0 2px 4px rgba(0,0,0,0.4)',
        transition: 'background-color 0.2s, box-shadow 0.2s',
        border: `1px solid rgba(255,255,255,0.1)`,
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
    >
      {/* Highlight reflection */}
      <div
        style={{
          width: size * 0.35,
          height: size * 0.35,
          borderRadius: '50%',
          background: `radial-gradient(circle, rgba(255,255,255,${isOn ? 0.4 : 0.15}) 0%, transparent 70%)`,
          position: 'relative',
          top: size * 0.12,
          left: size * 0.15,
        }}
      />
    </div>
  );
}

/** One state of a multi-state LED: the value it shows for, its label and colour. */
interface LedState {
  value: number;
  label: string;
  color: string | undefined;
}

/** The `states` prop's well-formed entries, in order. */
function ledStates(v: unknown): LedState[] {
  if (!Array.isArray(v)) return [];
  const out: LedState[] = [];
  for (const item of v) {
    if (item === null || typeof item !== 'object') continue;
    const { value, label, color } = item as Record<string, unknown>;
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    out.push({ value, label: typeof label === 'string' ? label : '', color: styleProp(color) });
  }
  return out;
}

/**
 * A channel value as the whole number a multi-state LED compares with its
 * states: a number's integer part, a boolean as 0/1, an enum string as its
 * index (else the number it spells); anything else has none.
 */
function stateNumber(value: unknown, choices: readonly string[] | undefined): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.trunc(value) : undefined;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string') {
    const index = choices?.indexOf(value) ?? -1;
    if (index >= 0) return index;
    const n = value.trim() === '' ? NaN : Number(value);
    return Number.isFinite(n) ? Math.trunc(n) : undefined;
  }
  return undefined;
}

/**
 * Reports one channel's alarm severity up by index: 0 to 3 while it has a
 * value, 4 (no value, Phoebus's UNDEFINED) without one. Renders nothing; a
 * component per channel keeps the hook count constant.
 */
function SeverityReporter({
  index,
  channel,
  onSeverity,
}: {
  index: number;
  channel: string;
  onSeverity: (index: number, severity: number) => void;
}): null {
  const pv = usePV(channel);
  const severity = pv.connected ? Math.min(3, Math.max(0, pv.severity)) : 4;
  useEffect(() => onSeverity(index, severity), [index, severity, onSeverity]);
  return null;
}

/** The `severity_channels` prop: the non-empty channel names, in order. */
function severityChannels(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((c): c is string => typeof c === 'string' && c !== '') : [];
}

/** Phoebus's fallback colour (the INVALID alarm colour) and label. */
const LED_FALLBACK_COLOR = '#ff00ff';
const LED_FALLBACK_LABEL = 'Err';

/**
 * PVMultiStateLed — an LED with one colour and label per value: the state
 * whose `value` equals the channel's whole value, else `fallbackColor` and
 * `fallbackLabel`. It fills its box as an ellipse (`square`: a rectangle),
 * outlined in `lineColor`, with the label centred in `foregroundColor`.
 */
export function CarbonPVMultiStateLed({ layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  // With `severity_channels` the LED's value is the highest alarm severity
  // of those channels (Phoebus's highestSeverity formula), not a PV's value.
  const channels = severityChannels(props.severity_channels);
  const [severities, setSeverities] = useState<Record<number, number>>({});
  const onSeverity = useCallback(
    (index: number, severity: number) =>
      setSeverities((prev) => (prev[index] === severity ? prev : { ...prev, [index]: severity })),
    []
  );
  const reported = channels.map((_c, i) => severities[i]);
  const highest = reported.every((v) => v !== undefined)
    ? Math.max(...(reported as number[]))
    : undefined;
  const nostate =
    channels.length > 0
      ? !isEditing && (highest === undefined || reported.every((v) => v === 4))
      : noState(props.pvName, pv, isEditing);
  const states = ledStates(props.states);
  const number = channels.length > 0 ? highest : stateNumber(pv.value, pv.enumChoices);
  const state = isEditing
    ? states[0]
    : number === undefined
      ? undefined
      : states.find((s) => s.value === number);
  const color = state
    ? (state.color ?? LED_FALLBACK_COLOR)
    : (styleProp(props.fallbackColor) ?? LED_FALLBACK_COLOR);
  const label = state
    ? state.label
    : typeof props.fallbackLabel === 'string'
      ? props.fallbackLabel
      : LED_FALLBACK_LABEL;
  const shape: CSSProperties = {
    width: layout.width,
    height: layout.height,
    borderRadius: props.square === true ? 0 : '50%',
    boxSizing: 'border-box',
  };

  const reporters = channels.map((channel, i) => (
    <SeverityReporter key={i} index={i} channel={channel} onSeverity={onSeverity} />
  ));
  // The frame follows the channels' highest severity, else the PV's.
  const frameSeverity =
    channels.length > 0 ? (Math.min(3, highest ?? 0) as AlarmSeverity) : pv.severity;

  if (nostate) {
    // No state: an unfilled outline, never a state's colour.
    return (
      <div
        className="carbon-pv-multi-state-led"
        data-pv-nostate="true"
        style={{
          ...shape,
          backgroundColor: 'transparent',
          border: '1px solid var(--cds-border-subtle, #8d8d8d)',
        }}
      >
        {reporters}
      </div>
    );
  }

  return (
    <div
      className="carbon-pv-multi-state-led"
      style={{
        ...shape,
        backgroundColor: color,
        border: `1px solid ${styleProp(props.lineColor) ?? 'rgba(50, 50, 50, 0.7)'}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        color: styleProp(props.foregroundColor) ?? '#000000',
        fontSize: typeof props.fontSize === 'number' ? props.fontSize : undefined,
        whiteSpace: 'nowrap',
        ...askedAlarmFrame(props, frameSeverity, profile),
      }}
    >
      {label}
      {reporters}
    </div>
  );
}

/** One item of a dropdown whose list comes from the channel. */
interface EnumItem {
  /** What the list shows. */
  text: string;
  /** What is written: the string, or the index when the channel has the string twice. */
  write: string | number;
  index: number;
}

/**
 * The items a channel's enum strings give: empty strings are not offered,
 * and a string the channel has more than once is shown with its index and
 * written as that index (the string alone would not say which one).
 */
function enumItems(choices: readonly string[] | undefined): EnumItem[] {
  const all = choices ?? [];
  return all.flatMap((text, index) => {
    if (text === '') return [];
    const twice = all.indexOf(text) !== all.lastIndexOf(text);
    return [{ text: twice ? `${text} (${index})` : text, write: twice ? index : text, index }];
  });
}

/** Why a dropdown with no stated items and no enum strings from its channel is inert. */
const NO_CHOICES = 'The channel states no choices';
const NOT_CONNECTED = 'The channel is not connected';
const NO_DATA = 'No data from the channel yet';

/**
 * PVDropdown — Carbon Dropdown bound to PV. With items stated by the screen
 * (`customItems`) it offers those and writes the one chosen. With none
 * stated it offers the channel's own enum strings, shows the live value, and
 * writes the string chosen; a channel that states no strings leaves it with
 * nothing to offer, and it is inert. It never offers a made-up item.
 */
export function CarbonPVDropdown(rendererProps: WidgetRendererProps) {
  const stated = rendererProps.props.customItems as string[] | undefined;
  return stated !== undefined && stated.length > 0 ? (
    <StatedDropdown {...rendererProps} />
  ) : (
    <EnumDropdown {...rendererProps} />
  );
}

/**
 * A dropdown's authored colours as the Carbon variables its field and list
 * read: `backgroundColor` the field, `foregroundColor` the text and arrow.
 * Neither set: {} (Carbon's own field, unchanged).
 */
function dropdownColorStyle(props: WidgetProps): CSSProperties {
  const style: Record<string, string> = {};
  const fg = styleProp(props.foregroundColor);
  const bg = styleProp(props.backgroundColor);
  if (bg !== undefined) {
    style['--cds-field'] = bg;
    style['--cds-field-hover'] = bg;
    style['--cds-layer'] = bg;
  }
  if (fg !== undefined) {
    style['--cds-text-primary'] = fg;
    style['--cds-icon-primary'] = fg;
    style.color = fg;
  }
  return style as CSSProperties;
}

/**
 * Marks a dropdown whose node states its fill: read-only, it keeps that fill,
 * the screen's colour, where Carbon's read-only field drops its own (as a
 * read-only text entry does).
 */
function statedFillAttr(props: WidgetProps): { 'data-stated-fill'?: '' } {
  return styleProp(props.backgroundColor) !== undefined ? { 'data-stated-fill': '' } : {};
}

/**
 * A dropdown's box: the authored size, and the font its field and list draw
 * in (`fontSize`, else Phoebus's 14 px; `fontFamily`, weight and slant when
 * stated). The
 * `carbon-pv-dropdown` class fits Carbon's field to this box.
 */
function dropdownBoxStyle(
  props: WidgetProps,
  layout: WidgetRendererProps['layout']
): CSSProperties {
  return {
    width: layout.width,
    height: layout.height,
    fontSize: typeof props.fontSize === 'number' ? props.fontSize : PHOEBUS_FONT_SIZE,
    fontFamily: styleProp(props.fontFamily),
    ...textFace(props),
  };
}

/** A dropdown over the items the screen states. */
function StatedDropdown({ id, layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const items = props.customItems as string[];
  // With no channel there is no value to show: the field opens on its first
  // item, as a Qt combo box shows its current one (index 0 by default).
  const channelless = typeof props.pvName !== 'string' || props.pvName === '';
  const current = channelless ? items[0] : undefined;
  useLiveDisplay(props.pvName, pv.connected ? String(pv.value) : undefined);
  const options = setsValue('PVDropdown', props);
  const gated = useGatedWrite(pv, options);
  const inert = useInert(disabledReason(props) ?? ownInertReason(gated, pv.address));
  // It sends an item's text and shows the channel's value as it is: a number
  // is one of its items only as that text, and an enum's index names no item.
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    gated,
    dialog: options.dialog,
    send: (raw, kind) => {
      const text = String(raw);
      return kind !== 'enum' && pv.enumChoices === undefined && text !== '' && items.includes(text)
        ? { value: text }
        : { reason: NOT_AN_ENTRY };
    },
  });
  useSelfDisabled(!pv.connected && !!props.pvName);
  // Carbon's Dropdown keeps its own description and title on its field button.
  const boxRef = useRef<HTMLDivElement | null>(null);
  useInertOnInner(boxRef, 'button', inert);

  return (
    <div
      ref={boxRef}
      className="carbon-pv-dropdown"
      style={{
        ...dropdownBoxStyle(props, layout),
        ...dropdownColorStyle(props),
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
      {...statedFillAttr(props)}
      {...inert.hover}
    >
      <Dropdown
        key={gated.resetKey}
        id={`pv-dropdown-${id}`}
        // The list floats free of the boxes around it, as a Qt popup does: a
        // container that clips its children never cuts it.
        autoAlign
        titleText=""
        label={pv.connected ? String(pv.value) : 'Select...'}
        items={items}
        initialSelectedItem={current}
        itemToString={(item: string) => item}
        size="sm"
        disabled={!pv.connected && !!props.pvName}
        readOnly={inert.inert}
        onChange={({ selectedItem }: { selectedItem: string | null }) => {
          if (!isEditing && !inert.inert && selectedItem) void gated.write(selectedItem);
        }}
      />
      {inert.note}
    </div>
  );
}

/** A dropdown over its channel's enum strings; it shows the live value, never a choice not yet written. */
function EnumDropdown({ id, layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  // One list while the strings stay the same: every sample brings a new
  // array, and an open list must not be rebuilt under the operator.
  const strings = JSON.stringify(pv.enumChoices ?? []);
  const items = useMemo(() => enumItems(JSON.parse(strings) as string[]), [strings]);
  const options = setsValue('PVDropdown', props);
  const gated = useGatedWrite(pv, options);
  // Nothing to offer: the reason is the cause, not always the channel's list.
  const nothing = !pv.connected
    ? NOT_CONNECTED
    : pv.value === undefined || pv.value === null
      ? NO_DATA
      : NO_CHOICES;
  const inert = useInert(
    disabledReason(props) ??
      ownInertReason(gated, pv.address) ??
      (items.length === 0 ? nothing : null)
  );
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    gated,
    dialog: options.dialog,
    nameOf: (index) => items.find((item) => item.index === index)?.text,
    send: (raw) => {
      const item = items.find((i) => (typeof raw === 'number' ? i.index : i.write) === raw);
      if (item === undefined) return { reason: NOT_AN_ENTRY };
      return typeof item.write === 'number'
        ? { value: item.write, chosen: item.text }
        : { value: item.write };
    },
  });
  const boxRef = useRef<HTMLDivElement | null>(null);
  useInertOnInner(boxRef, 'button', inert);
  // Not connected, or nothing to offer: disabled, as the screen disables a control.
  useSelfDisabled((!pv.connected && !!props.pvName) || items.length === 0);

  // The item of the live value: by index, or by its string.
  const selected =
    (pv.connected &&
      items.find((item) =>
        typeof pv.value === 'number' ? item.index === pv.value : item.write === pv.value
      )) ||
    null;
  useLiveDisplay(
    props.pvName,
    pv.connected ? (selected !== null ? selected.text : String(pv.value)) : undefined
  );

  return (
    <div
      ref={boxRef}
      className="carbon-pv-dropdown"
      style={{
        ...dropdownBoxStyle(props, layout),
        ...dropdownColorStyle(props),
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
      {...statedFillAttr(props)}
      {...inert.hover}
    >
      <Dropdown
        id={`pv-dropdown-${id}`}
        // The list floats free of the boxes around it, as a Qt popup does: a
        // container that clips its children never cuts it.
        autoAlign
        titleText=""
        label={pv.connected ? String(pv.value) : 'Select...'}
        items={items}
        selectedItem={selected}
        itemToString={(item: EnumItem | null) => item?.text ?? ''}
        size="sm"
        disabled={!pv.connected && !!props.pvName}
        readOnly={inert.inert}
        onChange={({ selectedItem }: { selectedItem: EnumItem | null }) => {
          if (isEditing || inert.inert || !selectedItem) return;
          // An index alone would not say which item it is.
          void gated.write(
            selectedItem.write,
            typeof selectedItem.write === 'number' ? { chosen: selectedItem.text } : undefined
          );
        }}
      />
      {inert.note}
    </div>
  );
}

/**
 * PVRadioGroup — one choice among the channel's values. With `variant` it is
 * drawn as Phoebus draws its choice and radio widgets (see
 * {@link PhoebusChoices}); without, as a Carbon radio group.
 */
export function CarbonPVRadioGroup(rendererProps: WidgetRendererProps) {
  const variant = rendererProps.props.variant;
  return variant === 'buttons' || variant === 'radio' ? (
    <PhoebusChoices {...rendererProps} />
  ) : (
    <CarbonRadioGroup {...rendererProps} />
  );
}

/** Carbon RadioButtonGroup bound to a PV, writing the selected ordinal (PyDMEnumButton) */
function CarbonRadioGroup({ id, layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const items = (props.customItems as string[] | undefined) ??
    (props.items as string[] | undefined) ??
    pv.enumChoices ?? ['Option 1', 'Option 2'];

  const orientation = (props.orientation as 'horizontal' | 'vertical' | undefined) ?? 'vertical';

  // Fit-to-geometry: EDM radio boxes are far smaller than Carbon's native
  // control sizing, so measure the rendered group and scale it down into the
  // authored rect rather than clipping options away (losing options is
  // missing-info; small-but-complete matches the EDM look).
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const itemsKey = items.join('|');
  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const naturalWidth = el.scrollWidth;
    const naturalHeight = el.scrollHeight;
    if (!naturalWidth || !naturalHeight) return; // jsdom / not laid out yet
    const fit = Math.min(1, layout.width / naturalWidth, layout.height / naturalHeight);
    setScale(fit < 0.999 ? fit : 1);
  }, [layout.width, layout.height, orientation, itemsKey]);

  // The live value may be the enum ordinal (number) or label (string); -1 = none.
  let selectedIndex = -1;
  if (pv.connected) {
    if (typeof pv.value === 'number') {
      selectedIndex = pv.value;
    } else if (typeof pv.value === 'string') {
      selectedIndex = items.indexOf(pv.value);
    }
  }
  useLiveDisplay(
    props.pvName,
    pv.connected ? (items[selectedIndex] ?? String(pv.value)) : undefined
  );

  const options = setsValue('PVRadioGroup', props);
  const gated = useGatedWrite(pv, options);
  const inert = useInert(disabledReason(props) ?? ownInertReason(gated, pv.address));
  // It sends an index, never a text.
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    gated,
    dialog: options.dialog,
    nameOf: (index) => items[index],
    send: (raw) =>
      typeof raw === 'number' && items[raw] !== undefined
        ? { value: raw }
        : { reason: NOT_AN_ENTRY },
  });
  useSelfDisabled(!pv.connected && !!props.pvName);
  const handleChange = useCallback(
    (selection: string | number | undefined) => {
      if (isEditing || inert.inert || typeof selection !== 'number') return;
      void gated.write(selection);
    },
    [isEditing, inert.inert, gated]
  );

  // Captions and rings take the authored foreground (the runtime's default is
  // the theme's Text role); unset, Carbon keeps its own colours.
  const fg = props.foregroundColor as string | undefined;
  const fgStyle: React.CSSProperties =
    fg !== undefined && fg !== ''
      ? ({ color: fg, '--cds-icon-primary': fg } as React.CSSProperties)
      : {};

  // An authored background fills the group's box (Phoebus choice buttons).
  const background = styleProp(props.backgroundColor);
  return (
    <div
      style={{
        width: layout.width,
        height: layout.height,
        overflow: 'hidden',
        ...fgStyle,
        ...(background !== undefined ? { backgroundColor: background } : {}),
      }}
      {...inert.hover}
    >
      {inert.note}
      <div
        ref={innerRef}
        style={{
          display: 'inline-block',
          transform: scale < 1 ? `scale(${scale})` : undefined,
          transformOrigin: 'top left',
        }}
      >
        <RadioButtonGroup
          key={gated.resetKey}
          name={`pv-radio-${id}`}
          orientation={orientation}
          valueSelected={selectedIndex >= 0 ? selectedIndex : undefined}
          onChange={handleChange}
          disabled={!pv.connected && !!props.pvName}
          readOnly={isEditing || inert.inert}
        >
          {items.map((item, index) => (
            <RadioButton
              {...inert.attrs}
              key={`${id}-${index}`}
              id={`pv-radio-${id}-${index}`}
              labelText={item}
              value={index}
            />
          ))}
        </RadioButtonGroup>
      </div>
    </div>
  );
}

/** The items a Phoebus choice or radio widget has when it states none: `Item 1`, `Item 2`. */
const PHOEBUS_DEFAULT_ITEMS: readonly string[] = ['Item 1', 'Item 2'];
/** Phoebus's default `selected_color` of a choice: grey 200. */
const PHOEBUS_SELECTED_COLOR = '#c8c8c8';
/** Phoebus's `Button_Background`, the face of a choice button that states none. */
const PHOEBUS_BUTTON_BACKGROUND = '#d2d2d2';
/** Phoebus's default font size, for a widget that states none. */
const PHOEBUS_FONT_SIZE = 14;

/**
 * The items of a Phoebus choice or radio: the channel's enum labels unless
 * `itemsFromPV` is false, else the screen's `items`, else Phoebus's default
 * pair (what Phoebus shows for a channel that is not an enum).
 */
function phoebusItems(
  props: WidgetProps,
  enumChoices: readonly string[] | undefined
): readonly string[] {
  if (props.itemsFromPV !== false && enumChoices !== undefined) return enumChoices;
  const items = props.items;
  return Array.isArray(items) && items.every((item) => typeof item === 'string')
    ? (items as string[])
    : PHOEBUS_DEFAULT_ITEMS;
}

/**
 * A Phoebus choice (`variant: 'buttons'`) or radio (`variant: 'radio'`).
 *
 * A choice is a row (or, `orientation: 'vertical'`, a column) of toggle
 * buttons that share the box 1 px apart; the selected one has
 * `selectedColor`, the others `backgroundColor` (ChoiceButtonRepresentation).
 * A radio is a row or column of radio buttons 5 px apart at the widget's
 * font size, wrapped to the next column (row) where the box ends and never
 * scaled down: a list larger than its box overflows it (RadioRepresentation's
 * TilePane). Both are horizontal unless the screen says otherwise.
 *
 * The selected item is the channel's value as an index, or the item with its
 * text. A click writes the item's index to a number or enum channel, its text
 * to any other; the selection shown follows the channel, not the click.
 */
function PhoebusChoices({ id, layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const items = phoebusItems(props, pv.enumChoices);
  const vertical = props.orientation === 'vertical';
  const buttons = props.variant === 'buttons';
  const options = setsValue('PVRadioGroup', props);
  const gated = useGatedWrite(pv, options);
  const inert = useInert(disabledReason(props) ?? ownInertReason(gated, pv.address));
  // An index to a channel that holds a number, a text to one that holds a text.
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    gated,
    dialog: options.dialog,
    nameOf: (index) => items[index],
    send: (raw) =>
      (typeof raw === 'number' ? items[raw] !== undefined : items.includes(raw))
        ? { value: raw }
        : { reason: NOT_AN_ENTRY },
  });
  const off = !pv.connected && !!props.pvName;
  useSelfDisabled(off);

  let selected = -1;
  if (pv.connected) {
    if (typeof pv.value === 'number') selected = Math.trunc(pv.value);
    else if (pv.value !== undefined && pv.value !== null)
      selected = items.indexOf(String(pv.value));
  }
  useLiveDisplay(props.pvName, pv.connected ? (items[selected] ?? String(pv.value)) : undefined);
  const choose = (index: number) => {
    if (isEditing || inert.inert || off || index === selected) return;
    void gated.write(typeof pv.value === 'number' ? index : items[index]);
  };

  const fg = styleProp(props.foregroundColor);
  const fontSize = typeof props.fontSize === 'number' ? props.fontSize : PHOEBUS_FONT_SIZE;
  const fontFamily = styleProp(props.fontFamily);
  const cursor = isEditing || inert.inert || off ? 'default' : 'pointer';
  const box: CSSProperties = {
    width: layout.width,
    height: layout.height,
    display: 'flex',
    flexDirection: vertical ? 'column' : 'row',
    boxSizing: 'border-box',
    fontSize,
    fontFamily,
    ...textFace(props),
    color: fg,
  };

  if (buttons) {
    const face = styleProp(props.backgroundColor) ?? PHOEBUS_BUTTON_BACKGROUND;
    const chosen = styleProp(props.selectedColor) ?? PHOEBUS_SELECTED_COLOR;
    return (
      <div
        role="radiogroup"
        aria-orientation={vertical ? 'vertical' : 'horizontal'}
        style={{ ...box, gap: 1, overflow: 'hidden' }}
        {...inert.hover}
      >
        {inert.note}
        {items.map((item, index) => (
          <button
            {...inert.attrs}
            key={`${id}-${index}`}
            type="button"
            role="radio"
            aria-checked={index === selected}
            onClick={() => choose(index)}
            style={{
              flex: '1 1 0',
              minWidth: 0,
              minHeight: 0,
              margin: 0,
              padding: '0 2px',
              boxSizing: 'border-box',
              border: '1px solid #8c8c8c',
              borderRadius: 3,
              backgroundColor: index === selected ? chosen : face,
              color: fg ?? '#000000',
              font: 'inherit',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'clip',
              cursor,
              opacity: off ? 0.6 : undefined,
            }}
          >
            {item}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      style={{
        ...box,
        flexWrap: 'wrap',
        alignContent: 'flex-start',
        alignItems: 'flex-start',
        gap: 5,
        overflow: 'visible',
      }}
      {...inert.hover}
    >
      {inert.note}
      {items.map((item, index) => (
        <label
          key={`${id}-${index}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.25em',
            lineHeight: 1,
            whiteSpace: 'nowrap',
            cursor,
          }}
        >
          <input
            {...inert.attrs}
            type="radio"
            name={`pv-radio-${id}`}
            checked={index === selected}
            disabled={off}
            onChange={() => choose(index)}
            style={{ margin: 0, width: '1em', height: '1em', accentColor: fg }}
          />
          {item}
        </label>
      ))}
    </div>
  );
}

/** PVCheckbox — Carbon Checkbox bound to PV (writes 1/0) */
export function CarbonPVCheckbox({ id, layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const nostate = noState(props.pvName, pv, isEditing);
  // A checkbox on one bit (`bit`) shows that bit and writes only it.
  const bit = widgetBit(props);
  const isChecked =
    pv.connected &&
    (bit !== undefined
      ? bitIsSet(pv.value, bit)
      : typeof pv.value === 'number'
        ? pv.value !== 0
        : Boolean(pv.value));
  const current = bitWord(pv.address, pv.connected, pv.value);
  // On one bit, a local never written reads as 0: the control is live.
  const held = bit !== undefined && unwrittenLocal(pv.address, pv.connected);
  useSelfDisabled(!pv.connected && !held && !!props.pvName);
  const options = setsValue('PVCheckbox', props);
  const gated = useGatedWrite(pv, options);
  const inert = useInert(
    disabledReason(props) ??
      ownInertReason(gated, pv.address) ??
      (pv.address && bitNotValid(props) ? BIT_NOT_VALID : null) ??
      (bit !== undefined && !!pv.address && withBit(current, bit, true) === null
        ? BIT_VALUE_UNKNOWN
        : null)
  );
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    gated,
    dialog: options.dialog,
    bit,
    send: sendsTwoStates,
  });

  const handleChange = useCallback(
    (_: unknown, { checked }: { checked: boolean }) => {
      if (isEditing || inert.inert) return;
      void gated.write(bit === undefined ? (checked ? 1 : 0) : { index: bit, on: checked });
    },
    [isEditing, inert.inert, gated, bit]
  );

  // A converted checkbox's label is in its foreground and font (Phoebus
  // CheckBoxWidget); a native one keeps the theme's.
  const labelText = <span style={labelStyle(props)}>{(props.label as string) ?? ''}</span>;

  return (
    <div
      {...noStateAttr(nostate)}
      {...inert.hover}
      style={{ width: layout.width, height: layout.height, display: 'flex', alignItems: 'center' }}
    >
      {nostate ? (
        // No state: an empty box (neither checked nor unchecked) and the label.
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span
            className="carbon-pv-checkbox__nostate"
            style={{
              width: 14,
              height: 14,
              boxSizing: 'border-box',
              border: '1px dashed var(--cds-border-subtle, #8d8d8d)',
            }}
          />
          {labelText}
        </span>
      ) : (
        // Carbon puts `title` on the label, which draws the box: the hover.
        <Checkbox
          {...inert.attrs}
          id={`pv-checkbox-${id}`}
          labelText={labelText}
          checked={isChecked}
          onChange={handleChange}
          disabled={!pv.connected && !held && !!props.pvName}
          readOnly={isEditing || inert.inert}
        />
      )}
      {inert.note}
    </div>
  );
}

/** Inline colour and font of a widget's label text: only what the props set. */
function labelStyle(props: WidgetProps): CSSProperties {
  const style: CSSProperties = { ...textFace(props) };
  const fg = colorOf(props.foregroundColor);
  if (fg !== undefined) style.color = fg;
  if (typeof props.fontSize === 'number' && props.fontSize > 0) style.fontSize = props.fontSize;
  return style;
}

/** A colour prop as a CSS string, `undefined` when unset. */
function colorOf(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * Phoebus's weighed brightness of a colour (`org.phoebus.ui.javafx.Brightness`), channels
 * 0..1; `undefined` for a colour that is not a literal hex or `rgb()`.
 */
export function brightnessOf(color: string): number | undefined {
  let rgb: number[] | undefined;
  const hex = /^#([0-9a-f]{3,8})$/i.exec(color.trim());
  if (hex) {
    const h = hex[1];
    if (h.length === 3 || h.length === 4) rgb = [0, 1, 2].map((i) => parseInt(h[i] + h[i], 16));
    else if (h.length === 6 || h.length === 8)
      rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else {
    const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(color.trim());
    if (fn) rgb = [fn[1], fn[2], fn[3]].map(Number);
  }
  if (!rgb) return undefined;
  return (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 255;
}

/** Brightness differences below this are similar; an LED above BRIGHT is bright. */
const BRIGHTNESS_SIMILAR = 350;
const BRIGHTNESS_BRIGHT = 410;

/**
 * The colour of a label drawn over a square LED: its own, unless LED and text have a
 * similar brightness, then black on a bright LED and white on a dark one.
 */
function labelOnLed(text: string | undefined, led: string): string | undefined {
  const ledBrightness = brightnessOf(led);
  const textBrightness = brightnessOf(text ?? '#000000');
  if (ledBrightness === undefined || textBrightness === undefined) return text;
  if (Math.abs(textBrightness - ledBrightness) >= BRIGHTNESS_SIMILAR) return text;
  return ledBrightness > BRIGHTNESS_BRIGHT ? '#000000' : '#ffffff';
}

const px = (n: number) => `${n}px`;
/** Space between a round LED and its label. */
const LABEL_GAP = 4;

/**
 * PVByteIndicator — one LED per bit of the PV value, laid out as Phoebus's ByteMonitor:
 * `numBits` equal cells along a row (or a column when `orientation` is vertical), the
 * start bit first unless `bigEndian`. A square LED fills its cell; a round one is a
 * circle at the cell's top-left corner, as wide as the cell in a row and as tall in a
 * column. `labels[k]` names the bit at `startBit + k`: centred over a square LED, or
 * 4 px beside a round one (below it, reading upward, in a row; right of it in a column).
 */
export function CarbonPVByteIndicator({ layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const nostate = noState(props.pvName, pv, isEditing);
  const value = pv.connected && typeof pv.value === 'number' ? pv.value : 0;
  const numBits = Math.max(1, (props.numBits as number) ?? 8);
  const startBit = (props.startBit as number) ?? 0;
  const bigEndian = (props.bigEndian as boolean) ?? false;
  const onColor = (props.onColor as string) ?? '#24a148';
  const offColor = (props.offColor as string) ?? '#525252';
  const square = props.square === true;
  const horizontal = props.orientation !== 'vertical';
  const labels = Array.isArray(props.labels) ? (props.labels as unknown[]) : [];
  const textColor = colorOf(props.foregroundColor);
  const font = labelStyle(props);

  const ledW = horizontal ? layout.width / numBits : layout.width;
  const ledH = horizontal ? layout.height : layout.height / numBits;
  // Never larger than its cell (Phoebus lets a too-wide circle spill out of a row).
  const diameter = Math.min(ledW, ledH);

  const leds = Array.from({ length: numBits }, (_, i) => {
    // Bit 0 is the LSB. bigEndian renders the high bit first (left or top).
    const index = bigEndian ? numBits - 1 - i : i;
    const on = bitIsSet(value, startBit + index);
    const x = horizontal ? i * ledW : 0;
    const y = horizontal ? 0 : i * ledH;
    const label = labels[index];
    return { i, index, on, x, y, label: typeof label === 'string' ? label : undefined };
  });

  return (
    <div
      className="carbon-pv-byte"
      {...noStateAttr(nostate)}
      style={{ position: 'relative', width: layout.width, height: layout.height }}
    >
      {leds.map(({ i, on, x, y }) => {
        const w = square ? ledW : diameter;
        const h = square ? ledH : diameter;
        const shape = {
          position: 'absolute' as const,
          left: px(x),
          top: px(y),
          width: px(w),
          height: px(h),
          borderRadius: square ? '0px' : '50%',
          boxSizing: 'border-box' as const,
        };
        if (nostate) {
          // No state: unfilled outlines, never the off colour.
          return (
            <div
              key={i}
              className="carbon-pv-byte__led"
              style={{
                ...shape,
                backgroundColor: 'transparent',
                border: '1px solid var(--cds-border-subtle, #8d8d8d)',
              }}
            />
          );
        }
        const color = on ? onColor : offColor;
        return (
          <div
            key={i}
            className="carbon-pv-byte__led"
            style={{
              ...shape,
              backgroundColor: color,
              boxShadow: on
                ? `0 0 ${Math.min(w, h) / 3}px ${glowColor(color)}, inset 0 -1px 2px rgba(0,0,0,0.3)`
                : 'inset 0 1px 2px rgba(0,0,0,0.4)',
              border: '1px solid rgba(255,255,255,0.1)',
            }}
          />
        );
      })}
      {leds.map(({ i, on, x, y, label }) => {
        if (label === undefined) return null;
        // Box before rotation: a turned label's width runs up the LED from (left, top).
        let left = x;
        let top = y;
        let width: number;
        let height: number;
        let align: 'left' | 'center' | 'right';
        if (square) {
          [width, height, align] = horizontal ? [ledH, ledW, 'center'] : [ledW, ledH, 'center'];
          if (horizontal) top = y + ledH;
        } else if (horizontal) {
          [width, height, align] = [ledH - diameter - LABEL_GAP, ledW, 'right'];
          top = y + ledH;
        } else {
          [width, height, align] = [ledW - diameter - LABEL_GAP, ledH, 'left'];
          left = x + diameter + LABEL_GAP;
        }
        if (width <= 0 || height <= 0) return null;
        const color =
          square && !nostate ? labelOnLed(textColor, on ? onColor : offColor) : textColor;
        return (
          <span
            key={`label-${i}`}
            className="carbon-pv-byte__label"
            style={{
              ...font,
              position: 'absolute',
              left: px(left),
              top: px(top),
              width: px(width),
              height: px(height),
              lineHeight: px(height),
              textAlign: align,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              pointerEvents: 'none',
              ...(color !== undefined ? { color } : {}),
              ...(horizontal ? { transform: 'rotate(-90deg)', transformOrigin: '0px 0px' } : {}),
            }}
          >
            {label}
          </span>
        );
      })}
    </div>
  );
}

/** PVMeter — semicircular needle gauge (EDM activeMeterClass parity). */
export function CarbonPVMeter({ layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  // Disconnected: no value, so no needle and no number.
  const nostate = noState(props.pvName, pv, isEditing);
  const min = typeof props.min === 'number' ? props.min : pv.lowerLimit || 0;
  const max = typeof props.max === 'number' ? props.max : pv.upperLimit || 1;
  const span = max - min || 1;
  const raw = typeof pv.value === 'number' ? pv.value : min;
  const frac = Math.min(1, Math.max(0, (raw - min) / span));
  // Needle sweeps 180deg across the top half: fraction 0 -> left, 1 -> right.
  const angle = Math.PI * (1 - frac);
  const w = layout.width;
  const h = layout.height;
  const cx = w / 2;
  const cy = h * 0.72;
  const r = Math.min(w / 2, cy) - 6;
  const nx = cx + r * 0.9 * Math.cos(angle);
  const ny = cy - r * 0.9 * Math.sin(angle);
  const showValue = (props.showValue as boolean) ?? true;
  useLiveDisplay(props.pvName, showValue && pv.connected ? displayText(pv, props) : undefined);
  const label = props.label as string | undefined;
  // A converted meter carries Phoebus's colours: scale and text in the
  // foreground, its own needle and knob, on its background.
  const fg = colorOf(props.foregroundColor);
  const scale = fg ?? 'var(--cds-border-subtle, #8d8d8d)';
  const needle = colorOf(props.needleColor);
  const knob = colorOf(props.knobColor) ?? 'var(--cds-text-primary, #161616)';
  const background = colorOf(props.backgroundColor);
  const profile = useRenderProfile();
  const alarmBorder = alarmBorderStyle(
    pv.severity,
    (props.alarmSensitiveBorder as boolean) ?? profile.alarmBorderDefault,
    profile.alarmPalette
  );
  return (
    <div
      {...noStateAttr(nostate)}
      style={{
        width: w,
        height: h,
        position: 'relative',
        ...(background !== undefined ? { backgroundColor: background } : {}),
        ...alarmBorder,
      }}
    >
      <svg width={w} height={h} aria-label={label ?? 'meter'}>
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke={scale}
          strokeWidth={2}
        />
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const a = Math.PI * (1 - t);
          return (
            <line
              key={t}
              x1={cx + (r - 5) * Math.cos(a)}
              y1={cy - (r - 5) * Math.sin(a)}
              x2={cx + r * Math.cos(a)}
              y2={cy - r * Math.sin(a)}
              stroke={scale}
              strokeWidth={1}
            />
          );
        })}
        {!nostate && (
          <line
            className="carbon-pv-meter__needle"
            x1={cx}
            y1={cy}
            x2={nx}
            y2={ny}
            stroke={pv.connected ? (needle ?? 'var(--cds-support-success, #24a148)') : '#8d8d8d'}
            strokeWidth={2}
          />
        )}
        <circle cx={cx} cy={cy} r={3} fill={knob} />
      </svg>
      <div
        style={{
          position: 'absolute',
          // `valuePlacement: 'dial'`: under the pivot, inside the dial, as
          // caQtDM's circular gauge draws it; else at the box's foot (EDM).
          ...(props.valuePlacement === 'dial' ? { top: cy + 5 } : { bottom: 0 }),
          width: '100%',
          textAlign: 'center',
          fontSize: Math.max(9, Math.min(12, h * 0.14)),
          lineHeight: 1.1,
          ...labelStyle(props),
        }}
      >
        {showValue && !nostate && <span>{pv.connected ? displayText(pv, props) : '---'}</span>}
        {label && <div>{label}</div>}
      </div>
    </div>
  );
}
