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
import { alarmBorderStyle, alarmContentColor, phoebusOwnBorder } from '../alarm.js';
import { AlarmSeverity, AlarmSeverityName } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { useRenderProfile } from '../renderMode.js';
import type { RenderProfile } from '../renderMode.js';
import type { WidgetProps } from '../types.js';
import { useFitText } from '../shared/useFitText.js';
import { useResolveAsset } from '../assets.js';
import { textWidth } from '../shared/textWidth.js';
import { faceFamily, textFaceFont, textFaceStyle } from '../shared/textFace.js';
import {
  FLEX_VERTICAL,
  phoebusLineHeight,
  phoebusTextBlock,
  verticalAlign,
} from '../shared/phoebusText.js';
import { javafxButtonFace } from '../shared/javafxColor.js';
import { gatedWriteOptions, isLocalChannel, useGatedWrite } from '../writeGate/useGatedWrite.js';
import {
  exactNumberText,
  hasStage,
  nudgedExactly,
  stageScope,
  stagedText as textOfStaged,
  useStaged,
} from '../staging/staging.js';
import { parseNumericEntry } from './numericEntry.js';
import {
  disabledReason,
  hostInertReason,
  ownInertReason,
  useInert,
  useInertOnInner,
} from '../writeGate/inert.js';
import { displayText, entryText, formatNumber, numberFormat, widgetPrecision } from './pvText.js';
import {
  BIT_NOT_VALID,
  BIT_VALUE_UNKNOWN,
  BIT_WORD_CHANGED,
  bitIsSet,
  bitNotValid,
  bitWord,
  flippedBit,
  unwrittenLocal,
  widgetBit,
  withBit,
} from './bits.js';
import {
  LED_TEXT_COLOR,
  LedLabel,
  PhoebusByteLeds,
  ledNoStateStyle,
  ledShapeStyle,
  ledTextColor,
  rgbOf,
  stateLabels,
} from './phoebusLed.js';
import { PHOEBUS_NOT_ENABLED_OPACITY, PhoebusSwitch } from './phoebusSwitch.js';
import { PhoebusSliderFace, phoebusSliderMetrics } from './phoebusSlider.js';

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
  /** The text a disconnected readout shows. */
  placeholder: string;
}

/**
 * Alarm and connection presentation of a PV-bound readout under the render
 * profile. `edm`: alarm-sensitive content (alarmSensitiveContent, the IR's
 * `alarmSensitive`) is recoloured with the palette — the authored colour at
 * NO_ALARM, EDM colors.list semantics — and a disconnected PV is an empty box
 * outlined in the disconnected colour (x_text_dsp_obj.cc); with the Phoebus
 * presentation (`disconnected: 'name'`) it shows `<NAME>` in the disconnected
 * alarm frame (TextUpdateRepresentation). `carbon`: severity pills on any
 * alarming value. Either way an alarm border is drawn only when the widget is
 * border-sensitive (prop, else the profile's default).
 */
function readoutAlarm(
  pv: { connected: boolean; severity: AlarmSeverity },
  props: WidgetProps,
  profile: RenderProfile,
  ownColor: string | undefined
): ReadoutAlarm {
  if (profile.disconnected === 'name' && !pv.connected) {
    const name = typeof props.pvName === 'string' ? props.pvName : '';
    return {
      frame: alarmBorderStyle(
        AlarmSeverity.DISCONNECTED,
        true,
        profile.alarmPalette,
        profile.alarmFrame
      ),
      color: ownColor,
      pill: false,
      blank: false,
      placeholder: `<${name}>`,
    };
  }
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
      placeholder: '',
    };
  }
  const borderSensitive =
    typeof props.alarmSensitiveBorder === 'boolean'
      ? props.alarmSensitiveBorder
      : profile.alarmBorderDefault;
  const frame = alarmBorderStyle(
    pv.severity,
    borderSensitive,
    profile.alarmPalette,
    profile.alarmFrame
  );
  if (profile.alarmContent === 'colour') {
    const color = pv.connected
      ? alarmContentColor(
          pv.severity,
          props.alarmSensitiveContent === true,
          ownColor,
          profile.alarmPalette
        )
      : ownColor;
    return { frame, color, pill: false, blank: false, placeholder: '---' };
  }
  const pill = pv.connected && pv.severity !== AlarmSeverity.NO_ALARM;
  return { frame, color: ownColor, pill, blank: false, placeholder: '---' };
}

/**
 * The alarm frame of a state or control widget that asks for one
 * (`alarmSensitiveBorder: true`): the severity's colour from the profile's
 * palette, drawn as the profile's alarm frame, while the channel is in alarm.
 * A widget that does not ask, or sets false, gets {}: it is drawn as before,
 * whatever the profile's default.
 */
function askedAlarmFrame(
  props: WidgetProps,
  severity: AlarmSeverity,
  profile: RenderProfile
): CSSProperties {
  return alarmBorderStyle(
    severity,
    props.alarmSensitiveBorder === true,
    profile.alarmPalette,
    profile.alarmFrame
  );
}

const NO_ALARM_PRESENTATION: ReadoutAlarm = {
  frame: {},
  color: undefined,
  pill: false,
  blank: false,
  placeholder: '---',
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
  // A converted Phoebus readout has no inset and no field border: its text starts at the box's edge.
  const phoebus = profile.phoebusLook;
  const inset = phoebus ? 0 : onCarbonField ? profile.fieldInset : profile.textInset;
  const value = pv.connected
    ? displayText(pv, props, phoebus)
    : isStatic
      ? staticText
      : alarm.placeholder;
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
        // Phoebus sets the lines at the top unless valign says otherwise, and
        // draws the widget's own border, which an alarm frame replaces.
        ...(phoebus
          ? {
              borderWidth: 0,
              alignItems: FLEX_VERTICAL[verticalAlign(props.valign, 'top')],
              ...phoebusOwnBorder(props),
            }
          : {}),
        ...alarm.frame,
      }}
    >
      <div ref={ref} className="carbon-pv-display__content" style={{ fontSize }}>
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
            ...textFaceStyle(props, profile.phoebusLook),
            // Phoebus clips the value at the box, wraps its words with wrapWords and
            // shows only the lines that fit.
            ...(phoebus ? phoebusTextBlock(layout.height, fontSize, props.wrapWords === true) : {}),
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
 * The gated-write options of a widget that sets its channel to a value the
 * operator chose: what its props ask, and for the confirmation dialog its
 * label and that the run sets a value.
 */
function setsValue(props: WidgetProps) {
  return gatedWriteOptions(props, { label: props.label, action: 'set' });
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
 * The field of a Phoebus text entry (TextEntryRepresentation): it fills the
 * widget's box with no padding (opibuilder.css `.text_entry`), and keeps
 * Modena's text-input frame around its background: a light 1 px ring and
 * slightly rounded corners, the background inside the ring, so entries
 * stacked edge to edge stay separate fields (Phoebus: a 2 px seam between
 * two 30 px entries). Its value sits by `valign`, MIDDLE unless stated
 * (TextEntryWidget), as the input's own centring places it, pushed to the
 * top or the bottom by the room left under or over one line. Its characters
 * have no added spacing (JavaFX adds none; Carbon's field type style adds
 * 0.16 px), so as many fit as in Phoebus.
 */
function phoebusEntryStyle(height: number, fontSize: number, valign: unknown): CSSProperties {
  const vertical = verticalAlign(valign, 'middle');
  const room = Math.max(0, height - 2 * PHOEBUS_ENTRY_RING - phoebusLineHeight(fontSize));
  return {
    height,
    boxSizing: 'border-box',
    paddingLeft: 0,
    paddingRight: 0,
    paddingTop: vertical === 'bottom' ? room : 0,
    paddingBottom: vertical === 'top' ? room : 0,
    borderWidth: PHOEBUS_ENTRY_RING,
    borderStyle: 'solid',
    borderColor: 'rgba(255, 255, 255, 0.2)',
    backgroundClip: 'padding-box',
    borderRadius: 3,
    letterSpacing: 0,
  };
}

/** The width of the light ring around a Phoebus entry's field (Modena's text-input insets 0, 1). */
const PHOEBUS_ENTRY_RING = 1;

export function CarbonPVTextInput({
  id,
  layout,
  props,
  isSelected,
  isEditing,
}: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  // The text being entered, and whether any of it was typed: a draft made only
  // with the arrow keys is written by Enter alone, never by leaving the field.
  const [edit, setEdit] = useState<{ text: string; typed: boolean } | null>(null);
  const draft = edit?.text ?? null;
  // The text the field showed when it took the focus, kept while the operator
  // is in it with no draft (as Phoebus does): a new value of the channel does
  // not replace it, so a select-all and the typing after it act on the text
  // that was selected. Enter, Escape and leaving the field let it go.
  const [held, setHeld] = useState<string | null>(null);
  // With `showUnits` the field shows the channel's units after the value; a
  // draft that still ends with them is read without them.
  const units = props.showUnits === true && pv.units ? pv.units : '';
  const draftValue =
    draft !== null && units !== '' && draft.trimEnd().endsWith(units)
      ? draft.trimEnd().slice(0, -units.length).trimEnd()
      : draft;
  const gated = useGatedWrite(pv, setsValue(props));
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
      ownInertReason(gated, pv.address) ??
      (stages && scope === null
        ? STAGE_UNUSABLE
        : stages && staging === null
          ? STAGING_UNAVAILABLE
          : locked
            ? STAGED_BEING_WRITTEN
            : null)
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
    ...textFaceStyle(props, profile.phoebusLook),
    fontSize,
    ...(profile.phoebusLook
      ? phoebusEntryStyle(layout.height, fontSize ?? PHOEBUS_FONT_SIZE, props.valign)
      : profile.fieldInset !== null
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

  const commit = useCallback(() => {
    if (draftValue === null || !pv.connected) return;
    if (inert.inert) {
      setEdit(null);
      return;
    }
    let value: number | string;
    let entered: string | undefined;
    if (numeric) {
      const parsed = parseNumericEntry(draftValue);
      if (!parsed.ok) return; // The field keeps the draft and says why.
      value = parsed.value;
      entered = draftValue;
    } else {
      const numVal = parseFloat(draftValue);
      value = isNaN(numVal) ? draftValue : numVal;
    }
    if (stages) {
      // Staged or nothing: an entry that stages never writes.
      if (scope !== null) staging?.set(scope, { pv: pv.address, value, entered: draftValue });
    } else if (entered === undefined) void gated.write(value);
    else void gated.write(value, { entered });
    setEdit(null);
  }, [draftValue, numeric, pv.connected, pv.address, gated, inert.inert, staging, scope, stages]);

  const handleBlur = useCallback(() => {
    // Leaving the field with a draft it cannot write drops the draft, as Escape
    // does; so does leaving it with a draft only nudged by the arrow keys.
    // A converted entry that loses the focus puts the channel's value back
    // (`revertOnBlur`, as Phoebus does) and writes nothing.
    if (props.revertOnBlur === true || rejected !== null || edit?.typed === false) setEdit(null);
    else commit();
  }, [rejected, edit, commit, props.revertOnBlur]);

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
        setEdit((prev) => ({ text, typed: prev?.typed ?? false }));
        return;
      }
      // A value in a format with a prefix or an exponent: hex and binary step
      // by one, kept in their format; an exponent has no last shown digit to
      // step, so it takes no nudge.
      if (!/^\s*[+-]?\d*\.?\d*\s*$/.test(shown)) {
        const format = numberFormat(props);
        if (format !== 'hex' && format !== 'binary') return;
        const next = parsed.value + direction * (coarse ? 10 : 1);
        setEdit((prev) => ({
          text: formatNumber(next, format, precision ?? 0),
          typed: prev?.typed ?? false,
        }));
        return;
      }
      const dot = shown.indexOf('.');
      const decimals = dot === -1 ? 0 : shown.length - dot - 1;
      const step = 10 ** -decimals * (coarse ? 10 : 1);
      const text = (parsed.value + direction * step).toFixed(decimals);
      setEdit((prev) => ({ text, typed: prev?.typed ?? false }));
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
        if (edit === null && staging !== null && scope !== null && !inert.inert) {
          staging.drop(scope, pv.address);
        }
        setEdit(null);
      }
      if (numeric && !inert.inert && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        nudge(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey);
      }
    },
    [commit, numeric, inert.inert, nudge, edit, staging, scope, pv.address]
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
          if (!inert.inert) setEdit({ text: e.target.value, typed: true });
        }}
        onFocus={() => {
          if (!inert.inert) setHeld(shownText);
        }}
        onBlur={() => {
          setHeld(null);
          handleBlur();
        }}
        onKeyDown={handleKeyDown}
        disabled={!pv.connected && !!props.pvName}
        readOnly={isEditing || inert.inert}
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

/** The channel's word on one bit's control, read when a write is sent. */
interface BitWord {
  /**
   * Takes the word now (at the click) and returns a write's check, which
   * refuses once the channel's word is no longer it (the dialog was open
   * meanwhile).
   */
  check(): () => string | null;
  /** The channel's word at the latest render. */
  now(): unknown;
}

function useBitWord(current: unknown): BitWord {
  const latest = useRef(current);
  useLayoutEffect(() => {
    latest.current = current;
  });
  return useMemo(
    () => ({
      check: () => {
        const at = latest.current;
        return () => (Object.is(latest.current, at) ? null : BIT_WORD_CHANGED);
      },
      now: () => latest.current,
    }),
    []
  );
}

/**
 * The small down arrow of a button whose click offers a menu (a JavaFX
 * MenuButton, as Phoebus draws an action button with several actions): 2/3 em
 * wide, 1/3 em tall, 2/3 em from the right edge; white on a dark face, else the
 * face darkened (Modena's mark colour).
 */
function MenuArrow({ size, face }: { size: number; face: string }) {
  const third = size / 3;
  const rgb = rgbOf(face);
  const dark = rgb !== undefined && 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2] < 0.3;
  return (
    <span
      data-menu-arrow="true"
      aria-hidden="true"
      style={{
        position: 'absolute',
        right: 2 * third,
        top: '50%',
        marginTop: -third / 2,
        width: 0,
        height: 0,
        borderLeft: `${third}px solid transparent`,
        borderRight: `${third}px solid transparent`,
        borderTop: `${third}px solid ${dark ? '#ffffff' : `color-mix(in srgb, ${face} 37%, black)`}`,
        pointerEvents: 'none',
      }}
    />
  );
}

/** PVButton — push or toggle button writing to a Control PV */
export function CarbonPVButton({ layout, props, isEditing }: WidgetRendererProps) {
  const controlPV = usePV(props.controlPV as string | undefined);
  const readbackPV = usePV(props.readbackPV as string | undefined);
  const colorPV = usePV(props.colorPV as string | undefined);
  const visibilityPV = usePV(props.visibilityPV as string | undefined);
  const profile = useRenderProfile();
  // A Phoebus action button whose one action writes a PV is drawn not enabled
  // while it cannot write (ActionButtonRepresentation: enabled &= pv_writable).
  // The viewer knows the channel's connection, not its write access, and takes
  // the action's channel for the widget's pv_name, which the IR does not carry.
  const writeAction =
    profile.phoebusLook && Array.isArray(props.actions) && props.actions.length === 1
      ? (props.actions[0] as { type?: unknown; pvName?: unknown } | null)
      : null;
  const writeTargetName =
    writeAction?.type === 'write_pv' && typeof writeAction.pvName === 'string'
      ? writeAction.pvName
      : undefined;
  const writeTarget = usePV(writeTargetName);
  // A button the screen disables has the same face, but the renderer fades
  // its node, or the group that disables it, once: it is not faded again here.
  const screenDisabled = disabledReason(props) !== null;
  const notEnabled =
    profile.phoebusLook &&
    (screenDisabled || (writeTargetName !== undefined && !writeTarget.connected));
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
  // With `labelsFromPV` the state channel's two enum labels are the off and on
  // labels, as a Phoebus bool_button takes them.
  const fromPV =
    props.labelsFromPV === true && readbackPV.enumChoices?.length === 2
      ? readbackPV.enumChoices
      : undefined;
  const onLabel = fromPV ? fromPV[1] : (props.onLabel as string | undefined);
  const offLabel = fromPV ? fromPV[0] : (props.offLabel as string | undefined);
  const authoredLabel = props.label as string | undefined;
  const hasAuthoredLabel =
    (authoredLabel !== undefined && authoredLabel !== '') ||
    (onLabel !== undefined && onLabel !== '') ||
    (offLabel !== undefined && offLabel !== '');
  const invisible = props.invisible === true;
  const phoebus = profile.phoebusLook;
  const fontFamily = faceFamily(props, phoebus) ?? 'IBM Plex Sans, sans-serif';
  const fontSize = (props.fontSize as number) ?? 13;
  const foregroundColor = (props.foregroundColor as string) ?? '#ffffff';
  const baseBg = (props.backgroundColor as string) ?? '#0f62fe';

  // A disconnected readback has no state: no state colour, image or label.
  // A control-only button (no readbackPV) keeps its normal rendering.
  const nostate = noState(props.readbackPV, readbackPV, isEditing);

  // A button on one bit (`bit`, Phoebus bool_button) shows that bit and writes
  // only it: the control channel's current word with the bit changed.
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
  const onBit = (v: number | string | undefined): number | string | undefined =>
    v === undefined || bit === undefined
      ? v
      : (withBit(current, bit, Number(v) !== 0) ?? undefined);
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
  const gated = useGatedWrite(
    controlPV,
    gatedWriteOptions(
      props,
      buttonType === 'toggle'
        ? { label: authoredLabel, action: 'set' }
        : { label: pressedCaption, action: 'press' }
    )
  );
  // Inert for its own control write, or for the actions its host runs on a click.
  const inert = useInert(
    disabledReason(props) ??
      ownInertReason(gated, controlPV.address) ??
      hostInertReason(props) ??
      (controlPV.address && bitNotValid(props) ? BIT_NOT_VALID : null) ??
      (bitUnknown ? BIT_VALUE_UNKNOWN : null)
  );

  // A value on one bit is computed from the word at the click; it is sent only
  // while the channel still holds that word.
  const word = useBitWord(current);
  const bitCheck = useCallback(
    () => (bit === undefined ? {} : { check: word.check() }),
    [bit, word]
  );

  // One run per click.
  const handlePress = useCallback(() => {
    if (isEditing || inert.inert || !controlPV.address) return;
    const toggled = bit === undefined ? (isOn ? 0 : 1) : (flippedBit(current, bit) ?? undefined);
    const value = buttonType === 'toggle' ? toggled : pressed;
    if (value === undefined) return;
    void gated.write(value, bitCheck());
  }, [
    isEditing,
    inert.inert,
    controlPV.address,
    gated,
    buttonType,
    isOn,
    pressed,
    bit,
    current,
    bitCheck,
  ]);

  // A momentary press: the hook pairs it with the release (see useGatedWrite.press).
  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (isEditing || inert.inert || !controlPV.address || releaseValue === undefined) return;
      if (e.button > 0) return; // primary button / touch / pen contact only
      if (pressed === undefined) return;
      // On one bit the release restores only its bit, in the word the channel
      // holds when the release is sent; while that is not known, in the word
      // the press wrote.
      const releaseOn = Number(writeValue(props.releaseValue)) !== 0;
      const releaseAt =
        bit === undefined
          ? undefined
          : () =>
              withBit(word.now(), bit, releaseOn) ??
              withBit(pressed, bit, releaseOn) ??
              releaseValue;
      void gated.press(pressed, releaseValue, e.pointerId, {
        ...bitCheck(),
        ...(releaseAt === undefined ? {} : { releaseAt }),
      });
    },
    [
      isEditing,
      inert.inert,
      controlPV.address,
      gated,
      pressed,
      releaseValue,
      bitCheck,
      bit,
      word,
      props.releaseValue,
    ]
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
  if (!isEditing && props.visibilityPV && visibilityPV.connected) {
    const visible =
      typeof visibilityPV.value === 'number'
        ? visibilityPV.value !== 0
        : Boolean(visibilityPV.value);
    if (!visible) return null;
  }
  // Invisible toggle: hide at runtime, dim in editor
  if (!isEditing && invisible) return null;

  // Phoebus transparent=true: no painted chrome at all. It short-circuits every
  // background source below; the keyword (not an omitted property) is needed,
  // or Chromium paints its UA ButtonFace grey.
  const transparent = props.transparent === true;

  // Background precedence: a live color PV wins; then EDM state colors
  // (onColor/offColor track the readback, the EDM toggle look); then the
  // authored static background. With `showLed` (a Phoebus bool_button) the
  // state colours fill a small LED beside the label and the face keeps its own.
  const showLed = props.showLed === true;
  const stateBg =
    !showLed && !nostate && (props.onColor || props.offColor)
      ? ((isOn ? props.onColor : props.offColor) as string | undefined)
      : undefined;
  const backgroundColor = transparent
    ? 'transparent'
    : props.colorPV && colorPV.connected && typeof colorPV.value === 'string'
      ? colorPV.value
      : (stateBg ?? baseBg);

  let label: React.ReactNode;
  if (labelType === 'pvState') {
    // displayValue maps enum ordinals to their state strings (EDM parity).
    label = readbackPV.connected ? readbackPV.displayValue : '';
  } else if (nostate) {
    // The on/off captions are state; only a plain authored label stays.
    label = authoredLabel ?? '';
  } else if (hasAuthoredLabel) {
    label = isOn ? (onLabel ?? authoredLabel ?? '') : (offLabel ?? authoredLabel ?? '');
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

  // The LED's diameter is about half the button's smaller side (Phoebus: a
  // radius of a 3.7th of it); it sits 4 px left of the label.
  const ledSize = (2 * Math.min(layout.width, layout.height)) / 3.7;
  const ledColor =
    styleProp(isOn ? props.onColor : props.offColor) ?? (isOn ? '#3cff3c' : '#3c643c');
  const led =
    showLed && !showImage ? (
      <span
        data-button-led="true"
        style={{
          flex: 'none',
          ...(nostate
            ? ledNoStateStyle(ledSize, ledSize, false)
            : ledShapeStyle(ledSize, ledSize, false, ledColor, undefined)),
        }}
      />
    ) : null;

  // A click that offers a menu of the actions (`actionsAsMenu`, two or more)
  // shows a small down arrow at the right, as a Phoebus action button with
  // several actions does. Phoebus hides it where the label and the arrow do not
  // fit: where the label followed by "__VV_" (standing for the gap and the
  // arrow), at the button's font, is at least as wide as the button. The arrow
  // lies over the button: the label keeps its place either way.
  const arrowText = `${typeof label === 'string' ? label : ''}__VV_`;
  const arrowFont = textFaceFont(props, fontSize, fontFamily);
  const menuArrow =
    !transparent &&
    props.actionsAsMenu === true &&
    Array.isArray(props.actions) &&
    props.actions.length >= 2 &&
    (textWidth(arrowText, arrowFont) ?? Infinity) < layout.width;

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

  // A Phoebus button is a JavaFX button shaded from its background colour: a
  // darker 1 px edge, corners rounded 3 px and a light vertical gradient. The
  // edge is a background layer in JavaFX and takes no room from the label: it
  // is drawn as an inset shadow, not a border. A button not enabled has
  // csstudio.css's not_enabled look: 40 % opaque, every background layer at
  // inset 0, so the body covers the edge.
  const face = phoebus && !transparent ? javafxButtonFace(backgroundColor) : undefined;
  // JavaFX snaps the 0.1 em padding to whole pixels (Region's snapped insets),
  // so a 14 px label gets the button's width less 2 px: the label may reach into
  // the CSS padding by that rounding.
  const labelWidth = layout.width - 2 * Math.round(fontSize / 10);

  const button = (
    <button
      {...pressHandlers}
      {...inert.attrs}
      {...noStateAttr(nostate)}
      style={{
        width: layout.width,
        height: layout.height,
        backgroundColor,
        ...(transparent ? { boxShadow: 'none' } : {}),
        color: foregroundColor,
        fontFamily,
        ...textFaceStyle(props, profile.phoebusLook),
        fontSize,
        border: 'none',
        ...(face && !notEnabled ? { boxShadow: `inset 0 0 0 1px ${face.edge}` } : {}),
        ...(face ? { backgroundImage: face.body } : {}),
        ...alarmFrame,
        borderRadius: face ? face.radius : 2,
        cursor: isEditing ? 'default' : inert.inert ? 'not-allowed' : 'pointer',
        opacity: invisible ? 0.35 : notEnabled && !screenDisabled ? 0.4 : 1,
        // Phoebus's action_button style: 0.1 em left and right of the label.
        padding: phoebus ? `0 ${fontSize / 10}px` : 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        ...(led ? { gap: 4 } : {}),
        ...(menuArrow ? { position: 'relative' } : {}),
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
        <>
          {led}
          {phoebus && typeof label === 'string' && label !== '' ? (
            // A Phoebus button wraps its label at the button and keeps the lines that fit, centred.
            <span
              style={{
                ...phoebusTextBlock(layout.height, fontSize, true),
                textAlign: 'center',
                ...(led ? {} : { flexShrink: 0, maxWidth: labelWidth }),
              }}
            >
              {label}
            </span>
          ) : (
            label
          )}
        </>
      )}
      {menuArrow && <MenuArrow size={fontSize} face={backgroundColor} />}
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

/** The major tick spacing a Phoebus scaled slider aims at, in px (`major_tick_step_hint`). */
const SLIDER_TICK_HINT_PX = 40;

/** The length of a Phoebus slider's major tick mark and of its minor ones, in px. */
const SLIDER_MAJOR_TICK_PX = 5;
const SLIDER_MINOR_TICK_PX = 3;

/** Why a converted Phoebus slider whose limits are no range cannot be moved. */
const UNRANGED_REASON =
  "the channel's limits are not a range, so the slider shows 0 to 100 and cannot be moved";

/**
 * ScaledSliderRepresentation.selectNiceStep: 10, 5, 2 or 1 times a power of ten,
 * favouring the larger (a step of 6.1 turns into 10).
 */
function sliderNiceStep(distance: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(distance));
  const step = distance / magnitude;
  const nice = step >= 6 ? 10 : step >= 3 ? 5 : step >= 1.2 ? 2 : 1;
  return nice * magnitude;
}

/** A scale value as the Phoebus scale format `#.##` writes it. */
function scaleText(value: number): string {
  return String(Number(value.toFixed(2)));
}

/**
 * The scale of a horizontal Phoebus slider over `min` to `max` along `width` px,
 * at `fontSize` (ScaledSliderRepresentation and the JavaFX slider it draws): the
 * major tick unit is the nice step nearest `major_tick_step_hint` (40 px) of the
 * range over `span` px (the widget's width; the axis may be shorter); labels sit
 * at the lower limit and every unit after it, and at the upper limit, a label
 * that would overlap the one before it left out (the upper limit's always kept);
 * nine minor ticks at most between two major ones, one per unit of the default
 * increment of 1. Positions are px from the left edge, as the JavaFX axis
 * places them (the value times the axis's scale, width / range); a major tick
 * past the axis's end, rounded up, is not drawn (Axis.updateTickMark), so a
 * limit whose position comes out a hair past the end loses its tick and label.
 */
export function sliderScaleMarks(
  min: number,
  max: number,
  width: number,
  fontSize = 14,
  span = width
): { major: { pos: number; label: string }[]; minor: number[] } {
  if (!(max > min) || !(width > 0)) return { major: [], minor: [] };
  const scale = width / (max - min);
  const pos = (v: number) => (v - min) * scale;
  const unit = sliderNiceStep((SLIDER_TICK_HINT_PX / span) * (max - min));
  const values: number[] = [];
  for (let k = 0; min + k * unit < max - unit * 1e-9; k++)
    values.push(Number((min + k * unit).toPrecision(12)));
  values.push(max);
  const half = (text: string) => (text.length * 0.556 * fontSize) / 2;
  const major: { pos: number; label: string }[] = [];
  for (const v of values) {
    const tick = { pos: pos(v), label: scaleText(v) };
    const last = major[major.length - 1];
    if (last !== undefined && last.pos + half(last.label) > tick.pos - half(tick.label)) {
      if (v !== max) continue;
      major.pop();
    }
    major.push(tick);
  }
  const count = Math.min(Math.round(unit) - 1, 9);
  const minor: number[] = [];
  if (count > 0) {
    for (const v of values.slice(0, -1)) {
      for (let i = 1; i <= count; i++) {
        const m = v + (unit * i) / (count + 1);
        if (m < max) minor.push(pos(m));
      }
    }
  }
  return { major: major.filter((tick) => tick.pos <= Math.ceil(width)), minor };
}

/** The scale under a Phoebus slider: tick marks and their labels, in the slider's foreground. */
function SliderScale({
  min,
  max,
  width,
  fontSize,
  color,
}: {
  min: number;
  max: number;
  width: number;
  fontSize: number;
  color: string | undefined;
}) {
  const { major, minor } = sliderScaleMarks(min, max, width, fontSize);
  const ink = color ?? 'currentColor';
  const mark = (x: number, length: number, key: string) => (
    <span
      key={key}
      style={{
        position: 'absolute',
        left: x,
        top: 0,
        width: 1,
        height: length,
        backgroundColor: ink,
      }}
    />
  );
  return (
    <div
      aria-hidden
      data-slider-scale="true"
      style={{
        position: 'relative',
        width,
        height: sliderScaleHeight(fontSize),
        color: ink,
        fontSize,
        lineHeight: 1,
      }}
    >
      {minor.map((x, i) => mark(x, SLIDER_MINOR_TICK_PX, `minor-${i}`))}
      {major.map(({ pos, label }, i) => (
        <span key={`major-${i}`}>
          {mark(pos, SLIDER_MAJOR_TICK_PX, `mark-${i}`)}
          <span
            style={{
              position: 'absolute',
              left: pos,
              top: SLIDER_MAJOR_TICK_PX + 1,
              transform: 'translateX(-50%)',
              whiteSpace: 'nowrap',
            }}
          >
            {label}
          </span>
        </span>
      ))}
    </div>
  );
}

/** The px a slider's scale takes under its track: the major tick, a gap and one line of labels. */
function sliderScaleHeight(fontSize: number): number {
  return SLIDER_MAJOR_TICK_PX + 1 + Math.ceil(fontSize * 1.15);
}

/**
 * PVSlider — Carbon Slider bound to PV. A converted Phoebus slider with `showScale`
 * draws its scale of round values under the track (horizontal only), and with the
 * Phoebus look limits that are no range show 0 to 100, as Phoebus does, and the
 * slider cannot be moved, as it could not move over them before. Under the
 * Phoebus look a horizontal slider is drawn as Phoebus draws it (PhoebusSliderFace);
 * the Carbon slider lies unseen over its track and takes the pointer and the keys.
 */
export function CarbonPVSlider({ id, layout, props, isSelected, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const nostate = noState(props.pvName, pv, isEditing);
  const rawMin = (props.minValue as number) ?? pv.lowerLimit ?? 0;
  const rawMax = (props.maxValue as number) ?? pv.upperLimit ?? 100;
  const unranged = profile.phoebusLook && !(rawMax > rawMin);
  const min = unranged ? 0 : rawMin;
  const max = unranged ? 100 : rawMax;
  const fontSize = typeof props.fontSize === 'number' ? props.fontSize : 14;
  const scale = props.showScale === true && props.orientation !== 'vertical';
  const trackHeight = scale ? Math.max(0, layout.height - sliderScaleHeight(fontSize)) : undefined;
  const value = pv.connected ? (typeof pv.value === 'number' ? pv.value : 0) : 0;
  const gated = useGatedWrite(pv, setsValue(props));
  const inert = useInert(
    disabledReason(props) ??
      ownInertReason(gated, pv.address) ??
      (unranged ? UNRANGED_REASON : null)
  );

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

  const slider = (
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
      // The scale below carries the limits, so Carbon's own end labels are left out.
      {...(scale ? { formatLabel: () => '' } : {})}
    />
  );
  const [focused, setFocused] = useState(false);

  if (profile.phoebusLook && props.orientation !== 'vertical') {
    const metrics = phoebusSliderMetrics(layout.height);
    const length = Math.max(0, layout.width - metrics.thumb);
    const fraction = Math.min(Math.max(((local ?? value) - min) / (max - min), 0), 1);
    const ink = styleProp(props.foregroundColor) ?? '#000000';
    // Phoebus dims a slider that cannot write (`.not_enabled`): no channel. A
    // slider the screen disables is not dimmed here: the renderer fades its
    // node, or the group that disables it, once.
    const dimmed = !pv.connected && !!props.pvName && disabledReason(props) === null;
    return (
      <div
        className={`carbon-pv-slider ${isSelected ? 'carbon-pv-slider--selected' : ''}`}
        {...noStateAttr(nostate)}
        {...inert.attrs}
        {...(inert.inert ? { tabIndex: 0 } : {})}
        style={{
          position: 'relative',
          display: 'block',
          padding: 0,
          width: layout.width,
          height: layout.height,
          color: ink,
          // A transparent slider (a scaled slider's default) is not filled.
          backgroundColor:
            props.transparent === true ? undefined : styleProp(props.backgroundColor),
          ...askedAlarmFrame(props, pv.severity, profile),
        }}
        onKeyUp={handleKeyUp}
      >
        {inert.note}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            ...(dimmed ? { opacity: PHOEBUS_NOT_ENABLED_OPACITY } : {}),
          }}
        >
          <PhoebusSliderFace
            width={layout.width}
            metrics={metrics}
            fraction={nostate ? null : Number.isNaN(fraction) ? 0 : fraction}
            ink={ink}
            focused={focused}
            marks={
              scale && !nostate ? sliderScaleMarks(min, max, length, fontSize, layout.width) : null
            }
            fontSize={fontSize}
            fontFamily={faceFamily(props, true)}
          >
            {!nostate && (
              <div
                className="carbon-pv-slider__input"
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                style={{
                  position: 'absolute',
                  left: metrics.thumb / 2,
                  top: 0,
                  width: length,
                  height: metrics.lane,
                  opacity: 0,
                }}
              >
                {slider}
              </div>
            )}
          </PhoebusSliderFace>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`carbon-pv-slider ${isSelected ? 'carbon-pv-slider--selected' : ''}`}
      {...noStateAttr(nostate)}
      // A read-only Carbon slider drops its thumb from the tab order, so the
      // inert slider's box is the focus stop that carries the reason.
      {...inert.attrs}
      {...(inert.inert ? { tabIndex: 0 } : {})}
      style={{
        width: layout.width,
        height: layout.height,
        ...sliderColorStyle(props),
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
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
      ) : trackHeight === undefined ? (
        slider
      ) : (
        // With a scale the track takes the height above it.
        <div style={{ height: trackHeight }}>{slider}</div>
      )}
      {scale && !nostate && (
        <SliderScale
          min={min}
          max={max}
          width={layout.width}
          fontSize={fontSize}
          color={styleProp(props.foregroundColor)}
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
  const gated = useGatedWrite(pv, setsValue(props));
  const inert = useInert(disabledReason(props) ?? ownInertReason(gated, pv.address));
  const [draft, setDraft] = useState<string | null>(null);
  const increment =
    typeof props.increment === 'number' && props.increment > 0 ? props.increment : 1;
  const { min, max } = spinnerLimits(props, pv);
  const current =
    pv.connected && typeof pv.value === 'number' && Number.isFinite(pv.value)
      ? pv.value
      : undefined;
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
        style={buttonStyle}
        onClick={() => step(1)}
      >
        ▲
      </button>
      <button
        type="button"
        aria-label="Decrease"
        {...inert.attrs}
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
          backgroundColor: bg ?? 'var(--cds-field, #ffffff)',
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
  const gated = useGatedWrite(pv, setsValue(props));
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
 * `foregroundColor` and `fontSize`. Under the Phoebus look it is drawn as a
 * Phoebus slide button: the switch in its off and on colours, the label after it.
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
  const word = useBitWord(current);
  const gated = useGatedWrite(pv, setsValue(props));
  const inert = useInert(
    disabledReason(props) ??
      ownInertReason(gated, pv.address) ??
      (pv.address && bitNotValid(props) ? BIT_NOT_VALID : null) ??
      (bit !== undefined && !!pv.address && withBit(current, bit, true) === null
        ? BIT_VALUE_UNKNOWN
        : null)
  );
  const label = typeof props.label === 'string' && props.label !== '' ? props.label : undefined;
  const phoebus = profile.phoebusLook;
  const disconnected = !pv.connected && !held && !!props.pvName;
  // Phoebus dims a slide button that cannot write (`.not_enabled`): no channel.
  // A switch the screen disables is not dimmed here: the renderer fades its
  // node, or the group that disables it, once.
  const dimmed = phoebus && disconnected && disabledReason(props) === null;

  const handleToggle = useCallback(
    (checked: boolean) => {
      if (isEditing || inert.inert) return;
      const value = bit === undefined ? (checked ? 1 : 0) : withBit(current, bit, checked);
      if (value !== null) void gated.write(value, bit === undefined ? {} : { check: word.check() });
    },
    [isEditing, inert.inert, gated, bit, current, word]
  );

  const labelNode = label !== undefined && (
    <span
      className="carbon-pv-toggle__label"
      style={{
        // Phoebus: HBox(6, switch, label).
        ...(phoebus ? { marginLeft: 6 } : { marginRight: 6 }),
        whiteSpace: 'nowrap',
        color: styleProp(props.foregroundColor),
        fontSize: typeof props.fontSize === 'number' ? props.fontSize : undefined,
        ...(phoebus ? textFaceStyle(props, true) : {}),
        ...(dimmed ? { opacity: PHOEBUS_NOT_ENABLED_OPACITY } : {}),
      }}
    >
      {label}
    </span>
  );

  return (
    <div
      style={{
        width: layout.width,
        height: layout.height,
        display: 'flex',
        alignItems: 'center',
        boxSizing: 'border-box',
        ...(phoebus ? {} : toggleColorStyle(props)),
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
      {...inert.hover}
    >
      {!phoebus && labelNode}
      {phoebus ? (
        <PhoebusSwitch
          id={`pv-toggle-${id}`}
          on={isOn}
          onColor={styleProp(props.onColor)}
          offColor={styleProp(props.offColor)}
          disabled={disconnected}
          readOnly={inert.inert}
          attrs={inert.attrs}
          dimmed={dimmed}
          onToggle={handleToggle}
        />
      ) : (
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
          disabled={disconnected}
          readOnly={inert.inert}
        />
      )}
      {phoebus && labelNode}
      {inert.note}
    </div>
  );
}

/** PVProgressBar — Carbon ProgressBar bound to PV */
export function CarbonPVProgressBar({ layout, props, isSelected, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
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
      style={{
        width: layout.width,
        height: layout.height,
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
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
        padding: 2,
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

  // An LED with `square` (true or false, as a converted Phoebus LED has) fills
  // its box as Phoebus draws it: an ellipse or a rectangle, flat, outlined in
  // `lineColor`, with its state's label inside.
  if (typeof props.square === 'boolean') {
    const square = props.square;
    if (nostate) {
      return (
        <div
          className="carbon-pv-led"
          data-pv-nostate="true"
          style={ledNoStateStyle(layout.width, layout.height, square)}
        />
      );
    }
    const [offLabel, onLabel] = stateLabels(props, pv.enumChoices);
    const label = (isOn ? onLabel : offLabel) ?? '';
    return (
      <div
        className="carbon-pv-led"
        data-led-shape={square ? 'square' : 'round'}
        style={{
          ...ledShapeStyle(layout.width, layout.height, square, color, styleProp(props.lineColor)),
          ...askedAlarmFrame(props, pv.severity, profile),
        }}
      >
        {label !== '' && (
          <LedLabel
            text={label}
            color={ledTextColor(styleProp(props.foregroundColor) ?? LED_TEXT_COLOR, color)}
            fontSize={typeof props.fontSize === 'number' ? props.fontSize : undefined}
          />
        )}
      </div>
    );
  }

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

  // With `square` set (true or false, as a converted Phoebus LED has) the face
  // is drawn as Phoebus draws it: outlined inside its edge, the label wrapped at
  // words and turned black or white where it is about as bright as the fill.
  if (typeof props.square === 'boolean') {
    return (
      <div
        className="carbon-pv-multi-state-led"
        data-led-shape={props.square ? 'square' : 'round'}
        style={{
          ...ledShapeStyle(
            layout.width,
            layout.height,
            props.square,
            color,
            styleProp(props.lineColor)
          ),
          ...askedAlarmFrame(props, frameSeverity, profile),
        }}
      >
        {label !== '' && (
          <LedLabel
            text={label}
            color={ledTextColor(styleProp(props.foregroundColor) ?? LED_TEXT_COLOR, color)}
            fontSize={typeof props.fontSize === 'number' ? props.fontSize : undefined}
          />
        )}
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

/** A dropdown over the items the screen states. */
function StatedDropdown({ id, layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const items = props.customItems as string[];
  const gated = useGatedWrite(pv, setsValue(props));
  const inert = useInert(disabledReason(props) ?? ownInertReason(gated, pv.address));
  // Carbon's Dropdown keeps its own description and title on its field button.
  const boxRef = useRef<HTMLDivElement | null>(null);
  useInertOnInner(boxRef, 'button', inert);

  return (
    <div
      ref={boxRef}
      style={{
        width: layout.width,
        height: layout.height,
        ...dropdownColorStyle(props),
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
      {...inert.hover}
    >
      <Dropdown
        key={gated.resetKey}
        id={`pv-dropdown-${id}`}
        titleText=""
        label={pv.connected ? String(pv.value) : 'Select...'}
        items={items}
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
  const gated = useGatedWrite(pv, setsValue(props));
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
  const boxRef = useRef<HTMLDivElement | null>(null);
  useInertOnInner(boxRef, 'button', inert);

  // The item of the live value: by index, or by its string.
  const selected =
    (pv.connected &&
      items.find((item) =>
        typeof pv.value === 'number' ? item.index === pv.value : item.write === pv.value
      )) ||
    null;

  return (
    <div
      ref={boxRef}
      style={{
        width: layout.width,
        height: layout.height,
        ...dropdownColorStyle(props),
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
      {...inert.hover}
    >
      <Dropdown
        id={`pv-dropdown-${id}`}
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

  const gated = useGatedWrite(pv, setsValue(props));
  const inert = useInert(disabledReason(props) ?? ownInertReason(gated, pv.address));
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
  const profile = useRenderProfile();
  const items = phoebusItems(props, pv.enumChoices);
  const vertical = props.orientation === 'vertical';
  const buttons = props.variant === 'buttons';
  const gated = useGatedWrite(pv, setsValue(props));
  const inert = useInert(disabledReason(props) ?? ownInertReason(gated, pv.address));
  const off = !pv.connected && !!props.pvName;

  let selected = -1;
  if (pv.connected) {
    if (typeof pv.value === 'number') selected = Math.trunc(pv.value);
    else if (pv.value !== undefined && pv.value !== null)
      selected = items.indexOf(String(pv.value));
  }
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
    color: fg,
    ...askedAlarmFrame(props, pv.severity, profile),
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
  const profile = useRenderProfile();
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
  const word = useBitWord(current);
  const gated = useGatedWrite(pv, setsValue(props));
  const inert = useInert(
    disabledReason(props) ??
      ownInertReason(gated, pv.address) ??
      (pv.address && bitNotValid(props) ? BIT_NOT_VALID : null) ??
      (bit !== undefined && !!pv.address && withBit(current, bit, true) === null
        ? BIT_VALUE_UNKNOWN
        : null)
  );

  const handleChange = useCallback(
    (_: unknown, { checked }: { checked: boolean }) => {
      if (isEditing || inert.inert) return;
      const value = bit === undefined ? (checked ? 1 : 0) : withBit(current, bit, checked);
      if (value !== null) void gated.write(value, bit === undefined ? {} : { check: word.check() });
    },
    [isEditing, inert.inert, gated, bit, current, word]
  );

  return (
    <div
      {...noStateAttr(nostate)}
      {...inert.hover}
      style={{
        width: layout.width,
        height: layout.height,
        display: 'flex',
        alignItems: 'center',
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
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
          {(props.label as string) ?? ''}
        </span>
      ) : (
        // Carbon puts `title` on the label, which draws the box: the hover.
        <Checkbox
          {...inert.attrs}
          id={`pv-checkbox-${id}`}
          labelText={(props.label as string) ?? ''}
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

/** PVByteIndicator — a row of LED dots, one per bit of the PV value */
export function CarbonPVByteIndicator({ layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const nostate = noState(props.pvName, pv, isEditing);
  const value = pv.connected && typeof pv.value === 'number' ? pv.value : 0;
  const numBits = Math.max(1, (props.numBits as number) ?? 8);
  const startBit = (props.startBit as number) ?? 0;
  const bigEndian = (props.bigEndian as boolean) ?? false;
  const onColor = (props.onColor as string) ?? '#24a148';
  const offColor = (props.offColor as string) ?? '#525252';

  // Each cell is a square sized to the row height; lay them out left→right.
  const size = Math.min(layout.height, layout.width / numBits);

  const bits = Array.from({ length: numBits }, (_, i) => {
    // Bit 0 is the LSB. bigEndian renders the high bit first (leftmost).
    const bitIndex = bigEndian ? numBits - 1 - i : i;
    return (value >> (startBit + bitIndex)) & 1;
  });

  // With `square` set (true or false, as a converted Phoebus byte monitor has)
  // the LEDs are laid out as Phoebus lays them out, in a row or, with
  // `orientation: 'vertical'`, a column, each with its label (`labels[k]`
  // names bit startBit + k).
  if (typeof props.square === 'boolean') {
    const labels = Array.isArray(props.labels) ? (props.labels as unknown[]) : [];
    const shown = bits.map((_, i) => labels[bigEndian ? numBits - 1 - i : i]);
    return (
      <div
        className="carbon-pv-byte"
        {...noStateAttr(nostate)}
        style={{ position: 'relative', width: layout.width, height: layout.height }}
      >
        <PhoebusByteLeds
          width={layout.width}
          height={layout.height}
          count={numBits}
          colors={nostate ? undefined : bits.map((on) => (on ? onColor : offColor))}
          square={props.square}
          horizontal={props.orientation !== 'vertical'}
          labels={shown.map((l) => (typeof l === 'string' ? l : ''))}
          foreground={styleProp(props.foregroundColor) ?? LED_TEXT_COLOR}
          fontSize={typeof props.fontSize === 'number' ? props.fontSize : undefined}
        />
      </div>
    );
  }

  return (
    <div
      className="carbon-pv-byte"
      {...noStateAttr(nostate)}
      style={{
        width: layout.width,
        height: layout.height,
        display: 'flex',
        gap: 2,
        alignItems: 'center',
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
    >
      {bits.map((on, i) => {
        if (nostate) {
          // No state: unfilled rings, never the off colour.
          return (
            <div
              key={i}
              style={{
                width: size,
                height: size,
                borderRadius: '50%',
                backgroundColor: 'transparent',
                border: '1px solid var(--cds-border-subtle, #8d8d8d)',
                boxSizing: 'border-box',
                flex: '0 0 auto',
              }}
            />
          );
        }
        const color = on ? onColor : offColor;
        return (
          <div
            key={i}
            style={{
              width: size,
              height: size,
              borderRadius: '50%',
              backgroundColor: color,
              boxShadow: on
                ? `0 0 ${size / 3}px ${glowColor(color)}, inset 0 -1px 2px rgba(0,0,0,0.3)`
                : 'inset 0 1px 2px rgba(0,0,0,0.4)',
              border: '1px solid rgba(255,255,255,0.1)',
              flex: '0 0 auto',
            }}
          />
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
  const label = props.label as string | undefined;
  const profile = useRenderProfile();
  const alarmBorder = alarmBorderStyle(
    pv.severity,
    (props.alarmSensitiveBorder as boolean) ?? profile.alarmBorderDefault,
    profile.alarmPalette,
    profile.alarmFrame
  );
  return (
    <div
      {...noStateAttr(nostate)}
      style={{ width: w, height: h, position: 'relative', ...alarmBorder }}
    >
      <svg width={w} height={h} aria-label={label ?? 'meter'}>
        <path
          d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
          fill="none"
          stroke="var(--cds-border-subtle, #8d8d8d)"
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
              stroke="var(--cds-border-subtle, #8d8d8d)"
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
            stroke={pv.connected ? 'var(--cds-support-success, #24a148)' : '#8d8d8d'}
            strokeWidth={2}
          />
        )}
        <circle cx={cx} cy={cy} r={3} fill="var(--cds-text-primary, #161616)" />
      </svg>
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          width: '100%',
          textAlign: 'center',
          fontSize: Math.max(9, Math.min(12, h * 0.14)),
          lineHeight: 1.1,
        }}
      >
        {showValue && !nostate && <span>{pv.connected ? displayText(pv, props) : '---'}</span>}
        {label && <div>{label}</div>}
      </div>
    </div>
  );
}
