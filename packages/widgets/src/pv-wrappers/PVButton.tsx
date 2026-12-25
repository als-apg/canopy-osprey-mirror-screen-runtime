// The push button: write, toggle, momentary and page-sender presses, its icon and its label.

import { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { usePV } from '@slaclab/canopy-react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { useRenderProfile } from '../renderMode.js';
import { MIN_FONT_SIZE } from '../shared/useFitText.js';
import { FramedLabel, framedInset } from '../shared/framedLabel.js';
import { useResolveAsset } from '../assets.js';
import { NOT_CONNECTED_REASON, notConnected, useGatedWrite } from '../writeGate/useGatedWrite.js';
import type { WriteWhat } from '../writeGate/useGatedWrite.js';
import {
  channelKind,
  isNumberLikeText,
  readNumberText,
  readStateText,
  takesNoValue,
} from './numericEntry.js';
import type { ChannelKind } from './numericEntry.js';
import { textFace } from '../shared/textFace.js';
import {
  disabledReason,
  hostInertReason,
  isDisabled,
  ownInertReason,
  useSelfDisabled,
} from '../writeGate/inert.js';
import {
  BIT_NOT_ON_NUMBER,
  BIT_NOT_VALID,
  BIT_VALUE_UNKNOWN,
  bitIsSet,
  bitNotValid,
  bitWord,
  unwrittenLocal,
  widgetBit,
  withBit,
} from './bits.js';
import {
  noState,
  noStateAttr,
  askedAlarmFrame,
  ownBorder,
  WHITE_FACE,
  writerOptions,
  STATE_UNKNOWN,
  useSwitchRefusal,
} from './widgetCommon.js';
import { writerKind } from '../record/writeKind.js';
import { useLiveDisplay, useLiveHidden } from '../record/liveRegistry.js';
import { useRestoreOffer } from '../record/restoreOffer.js';
import { usePageSender, senderWrites, useSenderInert, writeStoppedFor } from './pageSender.js';

// Carbon "Launch" glyph, inlined to avoid an @carbon/icons-react dependency.
function LaunchGlyph({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
      <path d="M26 28H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h10v2H6v20h20V16h2v10a2 2 0 0 1-2 2Z" />
      <path d="M20 2v2h6.586L18 12.586 19.414 14 28 5.414V12h2V2H20Z" />
    </svg>
  );
}

/**
 * The shell-command icon (ND-108): an original drawing of an exclamation mark
 * on a rounded orange badge, in the box of caQtDM's exclamation.png (15 x 20,
 * cashellcommand.cpp:30), nothing of caQtDM's artwork. The badge leaves the
 * box's edge clear and is outlined, so it reads on a light, a dark and a
 * Qt-grey face.
 */
export const EXCLAMATION_ICON =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="20" viewBox="0 0 15 20">' +
      '<rect x="1.5" y="1.5" width="12" height="17" rx="3" fill="#cc5a14" stroke="#6e2e0a"/>' +
      '<path d="M6 4.5h3l-0.6 8h-1.8z" fill="#ffffff"/>' +
      '<circle cx="7.5" cy="15.2" r="1.6" fill="#ffffff"/>' +
      '</svg>'
  );

/**
 * The related-display icon (ND-108): an original drawing of an open folder in the box
 * of caQtDM's fileopen.png (16 x 13, carelateddisplay.cpp:30), nothing of
 * caQtDM's artwork. No ground of its own, an amber folder with
 * a dark outline, so it reads on a light and on a dark face. The converter
 * ships the same SVG as related-display-icon.svg.
 */
export const FILE_OPEN_ICON =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="13" viewBox="0 0 16 13">' +
      '<path d="M1.5 11.5V2.5h4l1.5 1.5h6v7.5z" fill="#d99a2b" stroke="#6b4a12" stroke-linejoin="round"/>' +
      '<path d="M1.5 11.5L4 6.5h11l-2.5 5z" fill="#f5c650" stroke="#6b4a12" stroke-linejoin="round"/>' +
      '</svg>'
  );

/** The image a button's `iconGlyph` look names, with its aspect; null for none. */
function glyphIconOf(props: Record<string, unknown>): { src: string; aspect: number } | null {
  if (props.iconGlyph === 'exclamation') return { src: EXCLAMATION_ICON, aspect: 15 / 20 };
  if (props.iconGlyph === 'fileopen') return { src: FILE_OPEN_ICON, aspect: 16 / 13 };
  return null;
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
 * A launcher's label beside its icon: the largest font up to `fontSize` at
 * which the whole label fits the room the icon leaves, as caQtDM's push
 * buttons scale their font once to the text and their box; at the smallest
 * font it is cut. The fit is measured against `room`, never against the
 * label's own box: that box is as wide as the text, so a fit against it
 * would shrink the font again on every resize it causes.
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
  const ref = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = (): void => {
      el.style.fontSize = `${fontSize}px`;
      const width = el.scrollWidth;
      if (width <= room + 0.5) return;
      const size = Math.max(MIN_FONT_SIZE, Math.floor((fontSize * room) / width));
      el.style.fontSize = `${size}px`;
    };
    fit();
    // A web font that loads after the first paint changes the text's width.
    let live = true;
    void document.fonts?.ready.then(() => {
      if (live) fit();
    });
    return () => {
      live = false;
    };
  }, [text, fontSize, room]);
  return (
    <span
      data-launcher-label
      style={{ marginLeft: ICON_GAP, maxWidth: room, minWidth: 0, overflow: 'hidden' }}
    >
      <span ref={ref} style={{ display: 'inline-block', whiteSpace: 'nowrap' }}>
        {text}
      </span>
    </span>
  );
}

/**
 * The value a pv-button writes for a press or release value `v` stated on the
 * node, read at the write on a channel of `kind`; null writes nothing. A value
 * empty or blank after macro expansion writes nothing. A string channel takes
 * the text verbatim; an enum channel a text equal to a state label (both
 * trimmed) as that state's own label, else integer text naming a state as that
 * number; a scalar channel number text as that number, nothing for other text; a channel
 * of any other kind (`other`: a waveform) nothing. Where no kind is stated on
 * a channel not connected (a local one nothing has written yet) number text is
 * that number, number-like text nothing and any other text the text — never the
 * `Number()` coercion of `0b101` or a blank. A label such as `ADD` is never
 * read as hexadecimal.
 */
function pressMessage(
  v: unknown,
  kind: ChannelKind | null | 'other',
  states: readonly string[] | undefined
): number | string | null {
  const text =
    typeof v === 'number'
      ? Number.isFinite(v)
        ? String(v)
        : null
      : typeof v === 'string'
        ? v
        : null;
  if (text === null || text.trim() === '') return null;
  if (kind === 'string') return text;
  if (kind === 'enum') return readStateText(text, states);
  const number = readNumberText(text);
  if (kind === 'scalar') return number;
  if (kind === 'other') return null;
  if (number !== null) return number;
  return isNumberLikeText(text) ? null : text;
}

/**
 * Why a pv-button whose press writes nothing on its channel is inert: its
 * message read by the channel's kind is no value (ND-5, message text on
 * a numeric channel), or it has neither a press nor a release value.
 */
export const PRESS_WRITES_NOTHING = 'Writes nothing: a press has no value its channel takes';

/**
 * Why a push button with no channel and no page to switch is inert: caQtDM
 * gives it only its Designer signals, which are not carried.
 */
export const DRIVES_NOTHING = 'Drives nothing here: no channel';

/**
 * A pv-button's write of one bit: set (`on`) or cleared, the word sent signed
 * with `signedWord`.
 */
function bitWrite(index: number, on: boolean, signedWord: boolean): WriteWhat {
  return { index, on, ...(signedWord ? { signed: true } : {}) };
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
  const kind = channelKind(controlPV);
  // An enum or a string channel holds no word of bits.
  const bitOnText =
    bit !== undefined && !!controlPV.address && (kind === 'enum' || kind === 'string');
  // `signedWord` (caByteController's mapped bit 31): the word is sent signed.
  const signedWord = props.signedWord === true;

  // A press or release value stated on the node is read at the write;
  // on one bit it sets the bit (a non-zero number) or clears it.
  //
  // The kind the channel states, read connected or not: the release of a press
  // is written also when the channel is lost during the hold.
  const statedKind = channelKind({ valueKind: controlPV.valueKind });
  // An array, or a connected channel that states no kind, takes nothing: no
  // message, and not the 1 or 0 of a toggle or of a press that states no value.
  const noValueTaken = takesNoValue(controlPV);
  // Nor does a string channel take that 1 or 0: it is no text of the screen.
  const noSwitchTaken = noValueTaken || (bit === undefined && statedKind === 'string');
  const message = (v: unknown): WriteWhat | undefined => {
    if (noValueTaken) return undefined;
    const value = pressMessage(
      v,
      statedKind ?? (controlPV.valueKind === undefined ? null : 'other'),
      controlPV.enumChoices
    );
    if (value === null) return undefined;
    if (bit === undefined) return value;
    return typeof value === 'number' ? bitWrite(bit, value !== 0, signedWord) : undefined;
  };
  const pressValue = message(props.pressValue);
  const releaseValue = message(props.releaseValue);
  // `writesOnPress: false`: a press writes nothing and only arms the release,
  // which writes the release value.
  const writesOnPress = props.writesOnPress !== false;
  // What a press writes: its value; a stated value that reads nothing writes
  // nothing; unstated, 1 (on one bit: the bit set), and nothing on a string channel.
  const pressStated = props.pressValue !== undefined && props.pressValue !== null;
  const pressed = useMemo(
    (): WriteWhat | undefined =>
      !writesOnPress
        ? undefined
        : pressStated
          ? pressValue
          : noSwitchTaken
            ? undefined
            : bit === undefined
              ? 1
              : bitWrite(bit, true, signedWord),
    [writesOnPress, pressStated, pressValue, bit, signedWord, noSwitchTaken]
  );
  // For a confirmation dialog that builds its own title: a push button is a
  // press named by the caption pressed, a toggle sets its channel.
  const pressedCaption =
    labelType === 'pvState' || nostate
      ? authoredLabel
      : isOn
        ? (onLabel ?? authoredLabel)
        : (offLabel ?? authoredLabel);
  const setsControl = writerKind('PVButton', props) === 'setpoint';
  const options = senderWrites(
    props,
    writerOptions('PVButton', props, setsControl ? authoredLabel : pressedCaption)
  );
  const gated = useGatedWrite(controlPV, options);
  // A page sender selects its `page` at the press, before the write path.
  // It stays operable while its own write is inert (with writes off it
  // attempts none; a blocked node's goes to be refused); only `enabled`
  // false, a host reason, or what makes a write impossible to state (an
  // invalid or unknown bit), stops its write.
  const sender = usePageSender(props, controlPV, isEditing);
  // A push button whose press does nothing tells its host it disables itself
  // and why: the host makes it inert with that reason and draws it as a
  // control the screen disables (ND-105). Its press writes nothing on its
  // channel by its own values (message text on a numeric channel, ND-5,
  // where caQtDM writes the text's integer reading; neither a press nor a
  // release value), or it has no channel at all (a caQtDM button
  // that drives only Designer signals). A page sender still switches its page.
  const pushes = sender === null && buttonType !== 'toggle' && !isEditing;
  const drivesNothing = pushes && !controlPV.address;
  const kindRefusal = useSwitchRefusal(
    controlPV,
    sender === null && buttonType === 'toggle',
    bit !== undefined
  );
  const writesNothing =
    pushes &&
    !!controlPV.address &&
    (writesOnPress ? pressed === undefined : releaseValue === undefined);
  // Inert for its own control write, or for the actions its host runs on a click.
  const own = ownInertReason(gated, controlPV.address);
  // On a channel that is not connected the button is inert, a page sender too:
  // it switches no page there.
  const lost = !isEditing && notConnected(controlPV);
  useSelfDisabled(lost);
  // A toggle writes the opposite of the state its readback shows: nothing while
  // that is not known. On one bit the state is the control channel's own; a
  // local readback nothing has written shows off. A page sender still switches.
  const stateUnknown =
    buttonType === 'toggle' &&
    bit === undefined &&
    !isEditing &&
    !lost &&
    !!controlPV.address &&
    readbackPV.address !== '' &&
    !readbackPV.connected &&
    !unwrittenLocal(readbackPV.address, readbackPV.connected);
  useSelfDisabled(stateUnknown && sender === null, STATE_UNKNOWN);
  const unknown = stateUnknown ? STATE_UNKNOWN : null;
  const inert = useSenderInert(
    disabledReason(props) ??
      own ??
      hostInertReason(props) ??
      (controlPV.address && bitNotValid(props) ? BIT_NOT_VALID : null) ??
      kindRefusal ??
      (bitOnText ? BIT_NOT_ON_NUMBER : null) ??
      (bitUnknown ? BIT_VALUE_UNKNOWN : null) ??
      (lost ? NOT_CONNECTED_REASON : unknown),
    sender?.acts === true,
    own ?? unknown
  );
  useSelfDisabled(
    writesNothing || drivesNothing,
    drivesNothing ? DRIVES_NOTHING : PRESS_WRITES_NOTHING
  );

  const writeStopped =
    sender === null
      ? inert.inert
      : isDisabled(props) ||
        hostInertReason(props) !== null ||
        (!!controlPV.address && bitNotValid(props)) ||
        bitOnText ||
        bitUnknown ||
        stateUnknown;

  // A press with a release value writes at pointerdown; any other writes at
  // the click, and so does a toggle, which has no press and no release. A sender
  // selects in the same handler as its write, just before it: a selection at
  // pointerdown could switch the button's own page away before the click that
  // writes arrives (caQtDM writes, then switches).
  const writesAtPointerDown = releaseValue !== undefined && buttonType !== 'toggle';

  // What a toggle writes to go on or off: nothing where its press writes
  // nothing, or on a channel that takes no 1 or 0.
  const switchTo = useCallback(
    (on: boolean): WriteWhat | undefined =>
      !writesOnPress || noSwitchTaken
        ? undefined
        : bit !== undefined
          ? bitWrite(bit, on, signedWord)
          : on
            ? 1
            : 0,
    [writesOnPress, noSwitchTaken, bit, signedWord]
  );
  // A whole-value toggle sends the opposite of its readback's state. With no
  // readback that tells one state from the other it sends the same value on
  // every press, and offers only that one.
  const tellsState =
    readbackPV.connected &&
    (Number.isFinite(readbackPV.value) || typeof readbackPV.value === 'boolean');
  // Only a toggle sets its channel: a push button's value is never restored.
  useRestoreOffer(
    setsControl
      ? {
          pv: controlPV,
          isEditing,
          inert,
          options,
          bit,
          send: {
            switchTo: (on) =>
              bit === undefined && !tellsState && on === isOn
                ? {
                    reason: `With no readback of its state, the button writes only ${isOn ? 0 : 1}`,
                  }
                : switchTo(on),
          },
        }
      : null
  );

  // One run per click. A toggle on one bit asks for the opposite of the state
  // the bit has at the click, and keeps asking for it until the write is sent.
  // A sender's click selects unless its pointer press already did.
  const handlePress = useCallback(
    (e?: React.MouseEvent) => {
      const pointerPressed = e !== undefined && e.detail !== 0;
      if (sender !== null && !(writesAtPointerDown && pointerPressed)) sender();
      if (isEditing || writeStopped || !controlPV.address) return;
      // A press with a release value rides pointerdown (handlePointerDown).
      if (writesAtPointerDown) return;
      // A press that writes nothing: not from a click, nor from a key.
      if (!writesOnPress) return;
      const value =
        buttonType === 'toggle'
          ? switchTo(bit !== undefined ? !bitIsSet(current, bit) : !isOn)
          : pressed;
      if (value === undefined) return;
      void gated.write(value);
    },
    [
      sender,
      writesAtPointerDown,
      isEditing,
      writeStopped,
      controlPV.address,
      gated,
      buttonType,
      isOn,
      switchTo,
      pressed,
      writesOnPress,
      bit,
      current,
    ]
  );

  // A release-only press: the primary press arms the release for its pointer;
  // the release ending that press, wherever the pointer is, writes the release
  // value as read then. Inert at the press arms nothing; inert at the release
  // writes nothing; a cancelled pointer writes nothing.
  const releaseNow = useRef<{
    stopped: boolean;
    value: WriteWhat | undefined;
    gated: typeof gated;
  }>({ stopped: true, value: undefined, gated });
  useLayoutEffect(() => {
    releaseNow.current = {
      stopped: isEditing || writeStopped || !controlPV.address,
      value: releaseValue,
      gated,
    };
  });
  const disarm = useRef<(() => void) | null>(null);
  useEffect(() => () => disarm.current?.(), []);
  const armRelease = useCallback((pointerId: number | undefined) => {
    if (disarm.current !== null) return; // one armed press at a time
    const onEnd = (e: Event) => {
      const id = (e as PointerEvent).pointerId;
      if (pointerId !== undefined && id !== undefined && id !== pointerId) return;
      disarm.current?.();
      const now = releaseNow.current;
      if (e.type === 'pointerup' && !now.stopped && now.value !== undefined) {
        void now.gated.write(now.value);
      }
    };
    disarm.current = () => {
      disarm.current = null;
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  }, []);

  // A momentary press: the hook pairs it with the release (see useGatedWrite.press).
  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.button > 0) return; // primary button / touch / pen contact only
      if (!writesAtPointerDown) return;
      sender?.();
      if (isEditing || writeStopped || !controlPV.address) return;
      if (!writesOnPress) {
        armRelease(e.pointerId);
        return;
      }
      if (pressed === undefined) return;
      // On one bit the release restores only its bit, in the word the channel
      // holds when the release is sent.
      void gated.press(pressed, releaseValue, e.pointerId);
    },
    [
      sender,
      writesAtPointerDown,
      isEditing,
      writeStopped,
      controlPV.address,
      gated,
      pressed,
      releaseValue,
      writesOnPress,
      armRelease,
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
  // A regular-button's icon (caQtDM's caMimeDisplay document icon) is not
  // state: a disconnected readback keeps it. One that fails to load is dropped.
  const iconRef = typeof props.icon === 'string' && props.icon !== '' ? props.icon : undefined;
  // A caQtDM shell command's or related display's icon is the glyph its
  // `iconGlyph` source look names, drawn as any image icon is.
  const glyphIcon = iconRef === undefined && props.showIcon === true ? glyphIconOf(props) : null;
  const iconSrc = iconRef ? resolveAsset(iconRef) : (glyphIcon?.src ?? undefined);
  const [failedIcon, setFailedIcon] = useState<string | null>(null);
  // The icon's width over its height, read when it loads; until then the
  // runtime's document icon's (512 x 380), or the glyph's own.
  const [loadedAspect, setIconAspect] = useState<number | null>(null);
  const iconAspect = loadedAspect ?? glyphIcon?.aspect ?? 512 / 380;
  const showIconImage = !showImage && iconSrc !== undefined && failedIcon !== iconSrc;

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
  // A state label shows the readback's value; so does a caption that differs
  // between on and off, where no state image stands in its place.
  const onCaption = onLabel ?? authoredLabel ?? '';
  const offCaption = offLabel ?? authoredLabel ?? '';
  const captioned = onCaption !== offCaption && !showImage;
  useLiveDisplay(
    props.readbackPV,
    !readbackPV.connected
      ? undefined
      : labelType === 'pvState'
        ? readbackPV.displayValue
        : captioned
          ? isOn
            ? onCaption
            : offCaption
          : undefined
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
  // A state-coloured button with no state and no authored background (a
  // caByteController bit cell on a lost word) is drawn as a lost caBitnames
  // cell: no fill, a subtle outline, so no bit reads as set.
  const lostStateCell =
    nostate && !!(props.onColor || props.offColor) && props.backgroundColor === undefined;
  const backgroundColor = transparent
    ? 'transparent'
    : props.colorPV && colorPV.connected && typeof colorPV.value === 'string'
      ? colorPV.value
      : lostStateCell
        ? 'transparent'
        : (stateBg ?? baseBg);

  let label: React.ReactNode;
  // The accessible name of a button whose label is not drawn.
  let hiddenLabel: string | undefined;
  // The label's text, for a button that draws an icon before it.
  let labelText = '';
  if (labelType === 'pvState') {
    // displayValue maps enum ordinals to their state strings (EDM parity).
    label = readbackPV.connected ? readbackPV.displayValue : '';
    labelText = String(label);
  } else if (nostate) {
    // The on/off captions are state; only a plain authored label stays.
    label = authoredLabel ?? '';
    labelText = String(label);
  } else if (hasAuthoredLabel) {
    label = isOn ? (onLabel ?? authoredLabel ?? '') : (offLabel ?? authoredLabel ?? '');
    // A launcher with showIcon draws its icon before the label (caQtDM's
    // Menu-stacked shell command, PyDM's buttons), the label fitted to the
    // room beside it; a box too small for any label there draws the icon
    // alone, as caQtDM draws a launcher with no label.
    labelText = String(label);
    if (props.showIcon === true && !showIconImage) {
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
  // An icon is drawn as caQtDM's image push button draws it: 1 px in from the
  // left edge, round(0.9 h) high and its aspect width times 0.85, the label
  // after it in the room left; with no label, or no room for one, the icon
  // alone.
  if (showIconImage) {
    const iconHeight = Math.round(layout.height * 0.9);
    const iconWidth = Math.round(iconHeight * iconAspect * 0.85);
    const icon = (
      <img
        src={iconSrc}
        alt=""
        onError={() => setFailedIcon(iconSrc ?? null)}
        onLoad={(e) => {
          const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
          if (w > 0 && h > 0) setIconAspect(w / h);
        }}
        style={{
          width: iconWidth,
          height: iconHeight,
          marginLeft: 1,
          flex: 'none',
          objectFit: 'fill',
          display: 'block',
        }}
      />
    );
    const room = layout.width - 1 - iconWidth - ICON_GAP - 2;
    if (labelText === '' || room < MIN_FONT_SIZE) {
      label = icon;
      hiddenLabel = labelText || undefined;
    } else {
      label = (
        <>
          {icon}
          <span style={{ flex: '1 1 0', minWidth: 0, display: 'flex', justifyContent: 'center' }}>
            <IconLabel text={labelText} fontSize={fontSize} room={room} />
          </span>
        </>
      );
    }
  }

  // A button the renderer frames read-only fits its label to the area inside
  // the read-only frame and its own frame, as caQtDM fits a button's text to
  // the area inside its border (epushbutton.cpp:89-98).
  const labelInset = framedInset(props);
  if (labelInset !== null && typeof label === 'string' && label !== '' && !showImage) {
    label = (
      <FramedLabel
        text={label}
        fontSize={fontSize}
        width={Math.max(0, layout.width - 2 * labelInset)}
        height={Math.max(0, layout.height - 2 * labelInset)}
      />
    );
  }

  // With a release value the press/release pair must straddle the hold
  // (EDM message-button semantics), so the press rides pointerdown and the
  // release follows the pointer coming up; otherwise a plain click writes the
  // press value.
  // An inert button has no press handler: a click or Enter writes nothing.
  // A page sender keeps both while it is not disabled: it selects at the
  // press (pointerdown, or a key's click) and its write goes to the gate.
  const pressHandlers =
    sender !== null
      ? isDisabled(props)
        ? {}
        : { onPointerDown: handlePointerDown, onClick: handlePress }
      : inert.inert
        ? {}
        : writesAtPointerDown
          ? { onPointerDown: handlePointerDown }
          : { onClick: handlePress };

  // caQtDM's caMessageButton looks (source looks) on a button that states its
  // colours, a Static colour mode (in Default caQtDM keeps the native button,
  // camessagebutton.cpp:69-76). `disconnectedLook: 'white'`: a lost button is
  // white on white, its frame kept (camessagebutton.cpp:144-147); a
  // state-coloured cell keeps its own lost look. `disabledLook: 'qt'`: a
  // disabled button keeps its face and its text colour, and the renderer
  // frames it read-only. Qt greys the text (camessagebutton.cpp:89-91), about
  // 2.1:1 on caQtDM's grey faces, and the converter disables a button caQtDM
  // keeps enabled when its write cannot be carried (ND-60): a named
  // difference, ND-105.
  const statedFace =
    props.backgroundColor !== undefined && !transparent && !(props.onColor || props.offColor);
  const lostFace =
    statedFace &&
    props.disconnectedLook === 'white' &&
    !isEditing &&
    !!props.controlPV &&
    !controlPV.connected;
  const button = (
    <button
      {...pressHandlers}
      {...inert.attrs}
      {...noStateAttr(nostate)}
      aria-label={hiddenLabel}
      style={{
        width: layout.width,
        height: layout.height,
        backgroundColor: lostFace ? WHITE_FACE : backgroundColor,
        ...(transparent ? { boxShadow: 'none' } : {}),
        color: lostFace ? WHITE_FACE : foregroundColor,
        fontFamily,
        fontSize,
        ...textFace(props),
        ...ownBorder(lostStateCell ? 'var(--cds-border-subtle, #8d8d8d)' : null),
        ...alarmFrame,
        borderRadius: 2,
        cursor: isEditing
          ? 'default'
          : writeStoppedFor(sender, inert, props)
            ? 'not-allowed'
            : 'pointer',
        opacity: invisible ? 0.35 : 1,
        padding: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: showIconImage ? 'flex-start' : 'center',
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
