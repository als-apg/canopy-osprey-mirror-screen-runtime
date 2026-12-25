// The text readout and the text entry.

import { useState, useCallback, useContext, useId } from 'react';
import type { CSSProperties } from 'react';
import { TextInput, Tag } from '@carbon/react';
import { usePV } from '@slaclab/canopy-react';
import { alarmBorderStyle, alarmContentColor } from '../alarm.js';
import { AlarmSeverity, AlarmSeverityName } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { useRenderProfile } from '../renderMode.js';
import type { RenderProfile } from '../renderMode.js';
import type { WidgetProps } from '../types.js';
import { MIN_FONT_SIZE, useFitText } from '../shared/useFitText.js';
import { madeForOf } from '../writeGate/madeFor.js';
import { isLocalChannel, useGatedWrite } from '../writeGate/useGatedWrite.js';
import {
  exactNumberText,
  hasStage,
  nudgedExactly,
  stageScope,
  stagedText as textOfStaged,
  useStaged,
} from '../staging/staging.js';
import {
  EMPTY_STATE_MESSAGE,
  NOT_A_STATE_MESSAGE,
  noStateInBaseMessage,
  channelKind,
  entryBaseOf,
  parseBaseEntry,
  parseLimitedEntry,
  parseNumericEntry,
  readStateText,
} from './numericEntry.js';
import type { ChannelKind, EntryBase, EntryLimits } from './numericEntry.js';
import { textFace, textTurn, turnedTextBox, verticalFlex } from '../shared/textFace.js';
import { FieldMessageContext } from '../shared/fieldMessage.js';
import {
  disabledReason,
  hostInertReason,
  ownInertReason,
  useInert,
  useSelfDisabled,
} from '../writeGate/inert.js';
import {
  readoutText,
  entryText,
  formatNumber,
  numberFormat,
  widgetPrecision,
  wordText,
} from './pvText.js';
import { unwrittenLocal } from './bits.js';
import { useLiveDisplay } from '../record/liveRegistry.js';
import { useRestoreOffer } from '../record/restoreOffer.js';
import { styleProp } from '../shared/styleProp.js';
import {
  WHITE_FACE,
  writerOptions,
  noFocusWhenDisabled,
  NO_CHANNEL_WRITES_NOTHING,
  useKindRefusal,
} from './widgetCommon.js';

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
 * the widget is border-sensitive (prop, else the profile's default). A
 * screen-local channel (loc://) no widget has written has no value yet and is
 * not lost: no outline (the screen draws no lost cue for it either). Every
 * other channel can lose its source, a formula its inputs, and is then lost.
 */
function readoutAlarm(
  pv: { address: string; connected: boolean; severity: AlarmSeverity },
  props: WidgetProps,
  profile: RenderProfile,
  ownColor: string | undefined
): ReadoutAlarm {
  if (
    profile.disconnected === 'outline' &&
    !pv.connected &&
    !unwrittenLocal(pv.address, pv.connected)
  ) {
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
 * The face `fontFace: fixed-width` draws in: the screen's `--canopy-font-fixed`
 * (ScreenRenderer; caQtDM's "Lucida Sans Typewriter" on a caQtDM screen),
 * else monospace. A screen names a role, never a family.
 */
const FIXED_FONT = 'var(--canopy-font-fixed, monospace)';

/**
 * The family a readout or entry sets on its text: a stated `fontFamily`,
 * else the fixed-width face with `fontFace: fixed-width`, else none
 * (the widget's own face).
 */
function fontFamilyOf(props: WidgetProps): string | undefined {
  return styleProp(props.fontFamily) ?? (props.fontFace === 'fixed-width' ? FIXED_FONT : undefined);
}

/**
 * The fixed-width face sets no ligatures: a face that has them would draw
 * "ff" in "0xff" as one glyph, and every character keeps its own cell.
 */
function fixedLigatures(props: WidgetProps): 'none' | undefined {
  return props.fontFace === 'fixed-width' ? 'none' : undefined;
}

const NO_ALARM_PRESENTATION: ReadoutAlarm = {
  frame: {},
  color: undefined,
  pill: false,
  blank: false,
};

/** The outline width the renderer draws when a node states none (hover.tsx). */
const DEFAULT_FRAME_WIDTH = 2;

/**
 * The inset, px, of text inside the node's resting outline (`outlineColor`,
 * `outlineWidth`; drawn by the renderer just inside the box): 1 + the frame
 * width, as caLineDraw insets its text rect (calinedraw.cpp:641-652); null
 * when the node states no outline.
 */
export function textFrameInset(props: Readonly<Record<string, unknown>>): number | null {
  if (typeof props.outlineColor !== 'string' || props.outlineColor === '') return null;
  const raw = props.outlineWidth;
  const width = typeof raw === 'number' && Number.isFinite(raw) ? raw : DEFAULT_FRAME_WIDTH;
  return width > 0 ? 1 + width : null;
}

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
  const fontFamily = fontFamilyOf(props);
  const vertical = verticalFlex(props.verticalAlign);
  const turn = textTurn(props);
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
  // `disconnectedLook: 'white'` (a source look): a lost readout is white on
  // white and empty, as caLineEdit paints it (calineedit.cpp:674-676), under
  // the renderer's cue.
  const whiteOut = hasPv && !pv.connected && props.disconnectedLook === 'white';
  const value = pv.connected
    ? readoutText(pv, props)
    : isStatic
      ? staticText
      : alarm.blank || whiteOut
        ? ''
        : '---';
  useLiveDisplay(pvName, pv.connected ? value : undefined);
  // Default ~13px matches the .carbon-pv-display__value rule (0.8125rem).
  const maxFontSize = (props.fontSize as number) ?? 13;
  const fit = (props.fitText as boolean) ?? false;
  // `fitFloor` (a source look): a channel's value may shrink below the 8 px
  // floor to it; a caption keeps the 8 px floor.
  const valueFloor = hasPv && typeof props.fitFloor === 'number' ? props.fitFloor : undefined;
  const floor = valueFloor ?? MIN_FONT_SIZE;
  // `fitAxis: 'width'` (a source look): a one-line text whose start size
  // already fills the box height is refitted to the width only.
  const axis = props.fitAxis === 'width' && !value?.includes('\n') ? 'width' : 'both';
  // Such a caQtDM readout scales WidthAndHeight (fontscalingwidget.cpp:124-210):
  // it grows until its line spacing (1.2 em) fills the box height less the
  // 2 px border, then shrinks to the width. Never below the converted size.
  const startSize =
    fit && axis === 'width' && turn === null
      ? Math.max(maxFontSize, Math.floor((layout.height - 2) / 1.2))
      : maxFontSize;
  const { ref, fontSize } = useFitText<HTMLDivElement>(
    startSize,
    [label, value, layout.width, layout.height],
    floor,
    fit,
    axis,
    // A caQtDM value cut at its floor is measured by its own text width.
    typeof props.fitFloor === 'number'
  );
  // Text still too wide at its floor is cut with an ellipsis, the whole text
  // in the hover: a caption, or a value with its own floor. Any other value
  // is never cut.
  const captionCut =
    fit && (isStatic || valueFloor !== undefined) && fontSize <= floor && typeof value === 'string';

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

  const insetStyle = inset !== null ? { paddingLeft: inset, paddingRight: inset } : {};
  const frameInset = textFrameInset(props);
  // Turned text (`textDirection`) is laid out in the box on its side and
  // turned into it: the field's inset and the text's placement go with it.
  const turnedRow: CSSProperties | null =
    turn === null
      ? null
      : {
          ...turnedTextBox(turn.degrees, layout.width, layout.height),
          display: 'flex',
          alignItems: vertical ?? 'center',
          gap: 6,
          // The stylesheet's padding: a field's, or a caption's.
          padding: isStatic ? '0 2px' : '0 8px',
          ...insetStyle,
          // Inside a frame the text keeps clear of it on every side, as
          // caLineDraw insets its text rect by 1 + the frame width
          // (calinedraw.cpp:641-652).
          ...(frameInset !== null
            ? { padding: frameInset, paddingLeft: frameInset, paddingRight: frameInset }
            : {}),
        };
  const row = (
    <>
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
            fontVariantLigatures: fixedLigatures(props),
            // A string array's lines (readoutText) break where it breaks them.
            ...(value?.includes('\n') ? { whiteSpace: 'pre-line' as const } : {}),
            // `preserveSpaces`: the text's spaces as written (a QLineEdit's).
            ...(props.preserveSpaces === true ? { whiteSpace: 'pre' as const } : {}),
            // Fitted, the value never shrinks below its text: the row then
            // overflows and the font steps down until the whole value shows,
            // and the value is never cut to an ellipsis.
            ...(fit ? { flex: '1 0 auto', textOverflow: 'clip' } : {}),
            // Text still too wide at its floor (an unfilled caQtDM built-in
            // shown as written, a caQtDM value at 6 px) is cut inside its box
            // with an ellipsis, the whole text in the hover.
            ...(captionCut ? { flex: '1 1 auto', minWidth: 0, textOverflow: 'ellipsis' } : {}),
          }}
          title={captionCut ? value : undefined}
        >
          {value}
        </span>
      </div>
      {alarm.pill && (
        <Tag size="sm" type={severityTag} className="carbon-pv-display__alarm-tag">
          {AlarmSeverityName[pv.severity]}
        </Tag>
      )}
    </>
  );

  // A readout with no area (a caCalc soft variable) paints nothing: the
  // stylesheet's field padding and border would otherwise paint a sliver.
  // It still subscribes (usePV above) and keeps its value as text in a box
  // of no size, so the channel is read and the value stays inspectable.
  if (!(layout.width > 0) || !(layout.height > 0)) {
    return (
      <div
        className="carbon-pv-display--no-area"
        aria-hidden="true"
        style={{ width: 0, height: 0, overflow: 'hidden', padding: 0, border: 'none' }}
      >
        {value}
      </div>
    );
  }

  return (
    <div
      className={`carbon-pv-display ${isSelected ? 'carbon-pv-display--selected' : ''}`}
      style={{
        width: layout.width,
        height: layout.height,
        ...authoredFieldStyle(foregroundColor, backgroundColor),
        ...(turnedRow === null
          ? {
              // Inside a frame the text keeps clear of it on every side, as
              // caLineDraw insets its text rect by 1 + the frame width
              // (calinedraw.cpp:641). Stated side by side, never as `padding`:
              // an inset that changes would undo its left and right.
              ...insetStyle,
              ...(frameInset !== null
                ? {
                    paddingTop: frameInset,
                    paddingRight: frameInset,
                    paddingBottom: frameInset,
                    paddingLeft: frameInset,
                  }
                : {}),
              ...(vertical !== undefined ? { alignItems: vertical } : {}),
            }
          : { position: 'relative', padding: 0 }),
        ...alarm.frame,
        ...(whiteOut ? { backgroundColor: WHITE_FACE } : {}),
        // `cornerLook: 'square'` (a source look): caCalc and caLineEdit fill a
        // plain rectangle (cacalc.cpp:36, 50; calinedraw.cpp:631).
        ...(props.cornerLook === 'square' ? { borderRadius: 0 } : {}),
      }}
    >
      {turnedRow === null ? (
        row
      ) : (
        <div data-text-direction={turn!.direction} style={turnedRow}>
          {row}
        </div>
      )}
    </div>
  );
}

/**
 * The limits a text entry checks a number against: with `limitsFromPV: true`
 * the channel's display limits, else the stated `minValue`/`maxValue` pair,
 * which applies only when both are stated. Equal limits mean no check, as
 * does a local (`loc://`, `formula://`) channel.
 */
function textEntryLimits(
  props: WidgetProps,
  pv: { address: string; lowerLimit?: number; upperLimit?: number }
): EntryLimits | null {
  if (isLocalChannel(pv.address)) return null;
  const [min, max] =
    props.limitsFromPV === true ? [pv.lowerLimit, pv.upperLimit] : [props.minValue, props.maxValue];
  if (typeof min !== 'number' || typeof max !== 'number' || min === max) return null;
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return { min: Math.min(min, max), max: Math.max(min, max) };
}

/** `text` without the units the field shows after its value (none: ''). */
function withoutUnits(text: string, units: string): string {
  const end = text.trimEnd();
  return units !== '' && end.endsWith(units) ? end.slice(0, -units.length).trimEnd() : text;
}

/** What an entry reads its text by. */
interface EntryRules {
  readonly kind: ChannelKind | null;
  readonly base: EntryBase | undefined;
  readonly units: string;
  readonly limits: EntryLimits | null;
  readonly binary: boolean;
  readonly states: readonly string[] | undefined;
}

/**
 * What Enter on the typed text `draft` writes: the value, the text it was read
 * from, and whether that text is a number's (`entered` in the dialog); else the
 * message that says why nothing is written.
 */
function readEntry(
  draft: string,
  { kind, base, units, limits, binary, states }: EntryRules
): { value: number | string; text: string; number: boolean } | { message: string } {
  const text = withoutUnits(draft, units);
  if (base !== undefined && kind !== 'scalar') {
    // On a string channel the typed text verbatim, as a string. On an enum
    // channel (a field on any other kind is inert) nothing is written.
    return kind === 'string'
      ? { value: draft, text: draft, number: false }
      : { message: noStateInBaseMessage(base) };
  }
  if (kind === 'scalar') {
    const parsed =
      base !== undefined
        ? parseBaseEntry(text, base, limits)
        : parseLimitedEntry(text, limits, binary);
    return parsed.ok ? { value: parsed.value, text, number: true } : { message: parsed.message };
  }
  // The typed text, never a number read from its start: `12:30:00` is not 12.
  if (kind === 'string') return { value: text, text, number: false };
  // An enum channel (a field on any other kind is inert): one of its states,
  // never a number read from the text's start: `10 Hz` is not state 10.
  const state = readStateText(text, states);
  return state === null
    ? { message: text.trim() === '' ? EMPTY_STATE_MESSAGE : NOT_A_STATE_MESSAGE }
    : { value: state, text, number: false };
}

/** Why a text entry does not send a recorded value. */
const NOT_SENT_AS_IT_IS = 'Typed into this entry, the recorded value would be sent as another one';

/**
 * What typing the recorded `raw` and Enter would send, when it is that value
 * unchanged. A number is typed in the entry's base; a state as its number, or
 * as its label where a label reads as that number. A one-line field takes no
 * line break.
 */
function typedValue(
  raw: number | string,
  rules: EntryRules
): { value: number | string } | { reason: string } {
  const { base, states } = rules;
  const texts: (string | undefined)[] =
    typeof raw === 'string'
      ? [raw]
      : rules.kind === 'enum'
        ? [String(raw), states?.[raw]]
        : [base !== undefined ? wordText(raw, base) : String(raw)];
  let reason = NOT_SENT_AS_IT_IS;
  for (const text of texts) {
    if (text === undefined || /[\r\n]/.test(text)) continue;
    const read = readEntry(text, rules);
    if ('message' in read) {
      reason = read.message;
      continue;
    }
    const { value } = read;
    const names =
      rules.kind === 'enum' && typeof value === 'string' ? states?.indexOf(value) : value;
    if (names === raw) return { value };
  }
  return { reason };
}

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

/** PVTextInput — Carbon TextInput bound to PV */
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
  // Why the last Enter was refused (not a number, out of range): the field's
  // description, drawn by the screen beside it (fieldMessage.ts) until the
  // text changes, Escape, or the field is left.
  const [refusal, setRefusal] = useState<string | null>(null);
  const refusalId = useId();
  const drawMessage = useContext(FieldMessageContext);
  // With `showUnits` the field shows the channel's units after the value; a
  // draft that still ends with them is read without them.
  const units = props.showUnits === true && pv.units ? pv.units : '';
  const draftValue = draft === null ? null : withoutUnits(draft, units);
  const options = writerOptions('PVTextInput', props);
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
  const kindRefusal = useKindRefusal(pv);
  const inert = useInert(
    disabledReason(props) ??
      (props.writeOnEnter === false ? NO_WRITE_KEY : null) ??
      ownInertReason(gated, pv.address) ??
      hostInertReason(props) ??
      kindRefusal ??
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
  const precision = widgetPrecision(props) ?? (pv.precision > 0 ? pv.precision : undefined);
  const stagedText = staged === undefined ? null : textOfStaged(staged, precision);
  // An entry with no channel is not a lost one: it keeps its face, as
  // caLineEdit paints its background colour (palette Base when it states
  // none, calineedit.cpp:340-358) whatever the channel.
  const alarm = props.pvName
    ? readoutAlarm(pv, props, profile, styleProp(props.foregroundColor))
    : { ...NO_ALARM_PRESENTATION, color: styleProp(props.foregroundColor) };
  // IR text/field colours and font on the Carbon input itself (inline beats
  // the .cds--text-input rules); absent props keep Carbon's field.
  const fontSize = typeof props.fontSize === 'number' ? props.fontSize : undefined;
  const align = props.align as CSSProperties['textAlign'] | undefined;
  // `disconnectedLook: 'white'` (a source look): a lost caTextEntry is a
  // caLineEdit, white on white and empty (calineedit.cpp:674-676).
  const whiteOut = !!props.pvName && !pv.connected && props.disconnectedLook === 'white';
  const inputStyle: CSSProperties = {
    color: alarm.color,
    textAlign: align,
    backgroundColor: whiteOut
      ? WHITE_FACE
      : alarm.blank
        ? 'transparent'
        : styleProp(props.backgroundColor),
    fontFamily: fontFamilyOf(props),
    fontVariantLigatures: fixedLigatures(props),
    fontSize,
    ...textFace(props),
    ...(profile.fieldInset !== null
      ? { paddingLeft: profile.fieldInset, paddingRight: profile.fieldInset }
      : {}),
    // A caQtDM entry (runtime look `fieldFrame: 'box'`) is a caLineEdit, a
    // framed QLineEdit (catextentry.h:38): a 1 px frame on every side in place
    // of Carbon's underline.
    ...(props.fieldFrame === 'box'
      ? {
          borderStyle: 'solid',
          borderWidth: 1,
          borderColor: 'var(--cds-border-strong, #8d8d8d)',
          boxSizing: 'border-box',
        }
      : {}),
  };

  // A scalar channel takes only a number, also while its value is none (a
  // boolean): the draft is checked at Enter, so an empty or non-numeric one
  // never reaches the write dialog, and the field says why.
  // With `entryBase` (octal or hex) the entry is caQtDM's caTextEntry in that
  // base: what it reads and writes follows the channel's kind, as without.
  const base = entryBaseOf(props);
  const kind = channelKind(pv);
  const numeric = kind === 'scalar';
  // The arrow keys step a number the field shows, not a boolean or a label.
  const steps =
    numeric &&
    (base !== undefined || (typeof pv.value === 'number' && pv.enumChoices === undefined));
  if (numeric) inputStyle.fontVariantNumeric = 'tabular-nums';
  // Every numeric channel is checked against the entry's limits, integer and
  // floating-point alike; an entry outside them is neither written nor staged.
  const limits = numeric ? textEntryLimits(props, pv) : null;
  const binary = numberFormat(props) === 'binary';
  const rules: EntryRules = { kind, base, units, limits, binary, states: pv.enumChoices };
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    options,
    ...(stages
      ? {
          staging: {
            holds: () => scope !== null && staging?.get(scope, pv.address) !== undefined,
          },
        }
      : {}),
    send: (raw) => typedValue(raw, rules),
  });

  // The text shown with no draft (the readback's), and what Enter on it
  // writes with `entryBase`: on a scalar channel the shown word
  // read back as typed text is, which is the readback truncated toward zero
  // (anything else writes nothing); on a string channel the shown text.
  const readbackText = pv.connected ? entryText(pv, props) : null;
  // The text the channel's value is shown as: never a draft or a staged value.
  useLiveDisplay(
    props.pvName,
    readbackText === null ? undefined : units !== '' ? `${readbackText} ${units}` : readbackText
  );
  // With `entryBase`, a readback that changes replaces the text being
  // entered (and the text held since the focus), as caQtDM replaces the
  // typed text on every changing monitor, so Enter writes what is shown.
  // Adjusted while rendering, so the replaced draft is never drawn.
  const [lastReadback, setLastReadback] = useState(readbackText);
  if (lastReadback !== readbackText) {
    setLastReadback(readbackText);
    if (base !== undefined) {
      setDraft(null);
      setHeld(null);
      setRefusal(null);
    }
  }

  // Write `value` through the gate, or stage it: an entry with a `stage`
  // scope never writes. Its password is asked for before the value is
  // staged, as it is before a write. The draft is let go either way.
  const deliver = useCallback(
    (value: number | string, entered: string | undefined, stagedEntered: string) => {
      if (stages) {
        if (scope !== null && staging !== null) {
          const madeFor = madeForOf(pv);
          const staged = {
            pv: pv.address,
            value,
            entered: stagedEntered,
            ...(madeFor === undefined ? {} : { madeFor }),
          };
          if (gated.askPassword === null) staging.set(scope, staged);
          else
            void gated.askPassword().then((given) => {
              if (given) staging.set(scope, staged);
            });
        }
      } else if (entered === undefined) void gated.write(value);
      else void gated.write(value, { entered });
      setDraft(null);
    },
    [stages, scope, staging, gated, pv]
  );

  const commit = () => {
    if (!pv.connected) return;
    if (base !== undefined && draftValue === null && !inert.inert) {
      if (readbackText === null) return;
      if (kind === 'string') deliver(readbackText, undefined, readbackText);
      else if (kind === 'scalar') {
        const parsed = parseBaseEntry(readbackText, base, limits);
        if (!parsed.ok) {
          setRefusal(parsed.message);
          return;
        }
        if (typeof pv.value !== 'number' || parsed.value !== Math.trunc(pv.value)) return;
        deliver(parsed.value, readbackText, readbackText);
      } else setRefusal(noStateInBaseMessage(base));
      return;
    }
    if (draft === null) return;
    if (inert.inert) {
      setDraft(null);
      return;
    }
    const read = readEntry(draft, rules);
    if ('message' in read)
      setRefusal(read.message); // The field keeps the draft and says why.
    else deliver(read.value, read.number ? read.text : undefined, read.text);
  };

  // Arrow up/down nudge a numeric draft by one unit of its last shown digit
  // (Shift: ten units). Only the draft changes: Enter writes it.
  const nudge = useCallback(
    (direction: 1 | -1, coarse: boolean) => {
      // With `entryBase`: the shown 32-bit word ± 1 (Shift: ± 10),
      // held within 0 … 2^32 − 1 and never wrapping, as text in the field's
      // base. A shown text that does not read in the base takes no nudge.
      if (base !== undefined) {
        const parsed = parseBaseEntry(draftValue ?? entryText(pv, props), base, null);
        if (!parsed.ok) return;
        const word = parsed.value < 0 ? parsed.value + 2 ** 32 : parsed.value;
        const next = word + direction * (coarse ? 10 : 1);
        setDraft(wordText(Math.min(2 ** 32 - 1, Math.max(0, next)), base));
        return;
      }
      const heldValue =
        held !== null && units !== '' && held.endsWith(` ${units}`)
          ? held.slice(0, -units.length - 1)
          : held;
      const shown = draftValue ?? heldValue ?? stagedText ?? entryText(pv, props);
      const parsed = parseNumericEntry(shown, binary);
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
    [base, binary, draftValue, held, units, stagedText, precision, pv, props]
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      // With `entryBase` an auto-repeated Enter writes nothing.
      if (base === undefined || !e.repeat) commit();
      setHeld(null);
    }
    if (e.key === 'Escape') {
      setHeld(null);
      setRefusal(null);
      // Escape drops the text being entered; with none, the staged value
      // of this screen instance. Not while a run is writing it.
      if (draft === null && staging !== null && scope !== null && !inert.inert) {
        staging.drop(scope, pv.address);
      }
      setDraft(null);
    }
    if (steps && !inert.inert && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      nudge(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey);
    }
  };

  const className = [
    'carbon-pv-input',
    isSelected ? 'carbon-pv-input--selected' : '',
    refusal !== null ? 'carbon-pv-input--invalid' : '',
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
      : // No channel, or a local one with no value yet: nothing to lose, an
        // empty field (calineedit.cpp:113-115).
        alarm.blank || whiteOut || !props.pvName || unwrittenLocal(pv.address, pv.connected)
        ? ''
        : '---');
  const fieldText = draft ?? held ?? shownText;
  // `fitText`, as pv-label's readout: the font steps down from `fontSize`
  // (default the field's 13px) until the text shown or typed fits the box.
  const fit = props.fitText === true;
  const { ref: fitRef, fontSize: fittedSize } = useFitText<HTMLInputElement>(
    fontSize ?? 13,
    [fieldText, layout.width, layout.height],
    undefined,
    fit
  );
  if (fit) inputStyle.fontSize = fittedSize;

  return (
    <div
      className={className}
      style={{ width: layout.width, height: layout.height, ...alarm.frame }}
      data-staged={staged !== undefined ? 'true' : undefined}
      aria-busy={locked ? 'true' : undefined}
      data-staged-conflict={conflict ? 'true' : undefined}
      {...(conflict && !inert.inert ? { title: STAGED_CONFLICT } : {})}
      {...(!props.pvName && !inert.inert && !isEditing ? { title: NO_CHANNEL_WRITES_NOTHING } : {})}
      {...inert.hover}
    >
      <TextInput
        {...inert.attrs}
        {...(refusal === null
          ? {}
          : {
              'aria-invalid': true,
              'aria-describedby': [inert.attrs['aria-describedby'], refusalId]
                .filter(Boolean)
                .join(' '),
            })}
        id={`pv-input-${id}`}
        labelText={(props.label as string) ?? ''}
        hideLabel={!props.label}
        ref={fitRef}
        size="sm"
        value={fieldText}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
          setRefusal(null);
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
          setRefusal(null);
        }}
        onKeyDown={handleKeyDown}
        // With `entryBase`, text dropped on the field is not taken: it
        // writes nothing and the readback text stays.
        onDrop={
          base === undefined
            ? undefined
            : (e: React.DragEvent<HTMLInputElement>) => {
                e.preventDefault();
                setDraft(null);
                setHeld(null);
              }
        }
        disabled={!pv.connected && !!props.pvName}
        readOnly={isEditing || inert.inert}
        {...noFocusWhenDisabled(props)}
        style={inputStyle}
      />
      {inert.note}
      {refusal !== null && (
        <>
          <span id={refusalId} data-canopy-refusal="" hidden>
            {refusal}
          </span>
          {drawMessage?.(refusal)}
        </>
      )}
    </div>
  );
}
