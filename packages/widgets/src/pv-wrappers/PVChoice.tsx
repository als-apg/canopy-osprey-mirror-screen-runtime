// The choice widgets: the dropdown and the radio group, over stated items or the channel's states.

import { useState, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';
import { Dropdown, RadioButtonGroup, RadioButton } from '@carbon/react';
import { usePV } from '@slaclab/canopy-react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { useRenderProfile } from '../renderMode.js';
import type { WidgetProps } from '../types.js';
import { MIN_FONT_SIZE, useFitText } from '../shared/useFitText.js';
import { useLiveDisplay } from '../record/liveRegistry.js';
import { NOT_AN_ENTRY, useRestoreOffer } from '../record/restoreOffer.js';
import { useGatedWrite } from '../writeGate/useGatedWrite.js';
import { textFace } from '../shared/textFace.js';
import {
  disabledReason,
  hostInertReason,
  ownInertReason,
  useInertOnInner,
  useSelfDisabled,
} from '../writeGate/inert.js';
import { styleProp } from '../shared/styleProp.js';
import {
  askedAlarmFrame,
  WHITE_FACE,
  writerOptions,
  NO_CHANNEL_WRITES_NOTHING,
  useKindRefusal,
  useTitleOnInner,
} from './widgetCommon.js';
import { choiceRefusal, listsNoStates, NO_STATES_TO_CHOOSE, takesNoValue } from './numericEntry.js';
import {
  usePageSender,
  senderWrites,
  useSenderInert,
  chosenOption,
  senderChoice,
  writeStoppedFor,
} from './pageSender.js';

/** `v` when it is a whole number, else undefined. */
const whole = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) ? v : undefined;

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

/** What a combobox writes for `item`: its string, or its index and the text that names it. */
function itemWrite(item: EnumItem): { value: string | number; chosen?: string } {
  return typeof item.write === 'number'
    ? { value: item.write, chosen: item.text }
    : { value: item.write };
}

/**
 * The bits of a combobox's mask (`offeredStatesChannel`): the integer value of
 * the mask channel (caQtDM's caMenu mask). Null while the mask has no value
 * (not connected, or no number yet): then every state is offered, as without
 * a mask. The mask channel's write access plays no part.
 */
function maskBitsOf(mask: { connected: boolean; value: unknown }): number | null {
  if (!mask.connected || typeof mask.value !== 'number' || !Number.isFinite(mask.value))
    return null;
  return Math.trunc(mask.value);
}

/** Whether mask `bits` offers state `state`: bit *i* offers state *i*. */
function maskOffers(bits: number, state: number): boolean {
  return state >= 0 && state < 32 && ((bits >> state) & 1) === 1;
}

/** Why a dropdown with no stated items and no enum strings from its channel is inert. */
const NO_CHOICES = 'The channel states no choices';

const NOT_CONNECTED = 'The channel is not connected';

const NO_DATA = 'No data from the channel yet';

const MASKED_ALL = 'Its mask channel offers none of the states';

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
 * Neither set: {} (Carbon's own field, unchanged). `lostWhite`: the field and
 * its text white, a lost caMenu (see {@link lostWhiteMenu}).
 */
function dropdownColorStyle(props: WidgetProps, lostWhite = false): CSSProperties {
  const style: Record<string, string> = {};
  const fg = lostWhite ? WHITE_FACE : styleProp(props.foregroundColor);
  const bg = lostWhite ? WHITE_FACE : styleProp(props.backgroundColor);
  // A disabled Carbon field draws its text in --cds-text-disabled.
  if (lostWhite) style['--cds-text-disabled'] = WHITE_FACE;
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
  // `arrowLook: 'qt'` (a source look): a QComboBox's arrow is drawn in the
  // button text colour whatever the channel state, where Carbon greys the
  // chevron of a read-only or disabled field ($icon-disabled).
  if (props.arrowLook === 'qt' && !lostWhite) {
    style['--cds-icon-disabled'] = fg ?? 'var(--cds-icon-primary)';
  }
  return style as CSSProperties;
}

/**
 * Whether a dropdown is a lost caQtDM caMenu (source look `disconnectedLook:
 * 'white'`): white on white, its label item too, in every colour mode.
 * caQtDM calls SetColorsNotConnected on a lost menu (caqtdm_lib.cpp:5701-5703,
 * 209-211), whose NOTCONNECTED colours are bg = fg = AL_WHITE
 * (camenu.cpp:157-161).
 */
function lostWhiteMenu(
  props: WidgetProps,
  pv: { connected: boolean },
  isEditing: boolean | undefined
): boolean {
  return (
    props.disconnectedLook === 'white' &&
    !isEditing &&
    typeof props.pvName === 'string' &&
    props.pvName !== '' &&
    !pv.connected
  );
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

/**
 * A combobox's `labelItem` (caQtDM's caMenu with labelDisplay): a fixed first
 * item the field always shows (camenu.cpp:205-214, 241-243, 277-279). Choosing
 * it writes nothing and selects no page; choosing any other item writes and
 * selects as without it, and the field shows it again (caqtdm_lib.cpp:
 * 7262-7278). Undefined when the node states none; '' is an item shown blank.
 */
function labelItemOf(props: WidgetProps): string | undefined {
  return typeof props.labelItem === 'string' ? props.labelItem : undefined;
}

/**
 * The place among a list's items of the option at `option` of a list that
 * starts with a label item (`labeled`): undefined for the label item itself,
 * which stands for no item.
 */
function itemAt(option: number, labeled: boolean): number | undefined {
  if (!labeled) return option;
  return option === 0 ? undefined : option - 1;
}

/** A stated-items dropdown's label item, kept apart from any item with the same text. */
interface LabelEntry {
  labelItem: string;
}

/** A dropdown over the items the screen states. */
function StatedDropdown({ id, layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const items = props.customItems as string[];
  const labelText = labelItemOf(props);
  const labelEntry = useMemo<LabelEntry | null>(
    () => (labelText === undefined ? null : { labelItem: labelText }),
    [labelText]
  );
  const listed: Array<string | LabelEntry> = labelEntry === null ? items : [labelEntry, ...items];
  // With no channel there is no value to show: the field opens on its first
  // item, as a Qt combo box shows its current one (index 0 by default).
  const channelless = typeof props.pvName !== 'string' || props.pvName === '';
  const current = channelless ? items[0] : undefined;
  // With a label item the field never shows the channel's value: the text for it is empty.
  useLiveDisplay(
    props.pvName,
    !pv.connected ? undefined : labelEntry === null ? String(pv.value) : ''
  );
  const options = senderWrites(props, writerOptions('PVDropdown', props));
  const gated = useGatedWrite(pv, options);
  const sender = usePageSender(props, pv, isEditing);
  const own = ownInertReason(gated, pv.address);
  const refusal = useKindRefusal(pv, sender === null, choiceRefusal(items, pv));
  const inert = useSenderInert(
    disabledReason(props) ?? own ?? hostInertReason(props) ?? refusal,
    sender?.acts === true,
    own
  );
  const writeStopped = writeStoppedFor(sender, inert, props);
  // A page sender stays operable: its write alone is not made.
  const write = (item: string) => {
    if (!takesNoValue(pv)) void gated.write(item);
  };
  // It writes an item's text, never a number: so a channel's recorded number
  // is one of its items only as that text, and an enum's index names no item.
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    options,
    send: (raw, recorded) => {
      const item = String(raw);
      return recorded !== 'enum' &&
        pv.enumChoices === undefined &&
        item !== '' &&
        items.includes(item)
        ? { value: item }
        : { reason: NOT_AN_ENTRY };
    },
  });
  useSelfDisabled(!pv.connected && !!props.pvName);
  // The item the field shows (Carbon keeps it), and the one a sender's act
  // wrote ahead of Carbon's report of the same choice.
  const shown = useRef<string | undefined>(current);
  const senderWrote = useRef<string | null>(null);
  const writeAt = (option: number) => {
    const at = itemAt(option, labelEntry !== null);
    const item = at === undefined ? undefined : items[at];
    // With a label item the field never shows the current item: any item writes.
    const current = labelEntry === null && item === shown.current;
    if (isEditing || writeStopped || item === undefined || current) return;
    shown.current = item;
    senderWrote.current = item;
    write(item);
  };
  // Carbon's Dropdown keeps its own description and title on its field button.
  const boxRef = useRef<HTMLDivElement | null>(null);
  useInertOnInner(boxRef, 'button', inert);
  // With no channel a choice writes nothing: the hover says so, on the field
  // (where Carbon keeps the item as its title) and around it.
  const noChannelHover =
    channelless && sender === null && !inert.inert && !isEditing ? NO_CHANNEL_WRITES_NOTHING : null;
  useTitleOnInner(boxRef, 'button', noChannelHover);
  // A page sender's position is the chosen item's place; the label item has none.
  const positionOf = (option: number) => itemAt(option, labelEntry !== null);

  return (
    <div
      ref={boxRef}
      className="carbon-pv-dropdown"
      style={{
        ...dropdownBoxStyle(props, layout),
        ...dropdownColorStyle(props, lostWhiteMenu(props, pv, isEditing)),
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
      {...statedFillAttr(props)}
      {...(noChannelHover === null ? {} : { title: noChannelHover })}
      {...inert.hover}
      {...(sender === null
        ? {}
        : {
            onClickCapture: (e: React.MouseEvent) =>
              senderChoice(sender, chosenOption(e), positionOf, writeAt),
            onKeyDownCapture: (e: React.KeyboardEvent) =>
              senderChoice(sender, chosenOption(e), positionOf, writeAt),
          })}
    >
      <Dropdown
        key={gated.resetKey}
        id={`pv-dropdown-${id}`}
        // The list floats free of the boxes around it, as a Qt popup does: a
        // container that clips its children never cuts it.
        autoAlign
        titleText=""
        // A channel that has no value shows an empty field: a prompt would
        // read as an idle control waiting for a choice, not a lost one.
        label={pv.connected && labelEntry === null ? String(pv.value) : ''}
        items={listed}
        // A label item is always the field's text: the selection stays on it.
        {...(labelEntry === null ? { initialSelectedItem: current } : { selectedItem: labelEntry })}
        itemToString={(item: string | LabelEntry | null) =>
          typeof item === 'string' ? item : (item?.labelItem ?? '')
        }
        size="sm"
        disabled={!pv.connected && !!props.pvName}
        readOnly={writeStopped}
        onChange={({ selectedItem: chosen }: { selectedItem: string | LabelEntry | null }) => {
          // The label item writes nothing.
          if (chosen !== null && typeof chosen !== 'string') return;
          const selectedItem = chosen;
          if (selectedItem !== null && selectedItem === senderWrote.current) {
            senderWrote.current = null;
            return;
          }
          if (selectedItem) shown.current = selectedItem;
          if (!isEditing && !writeStopped && selectedItem) write(selectedItem);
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
  // A mask channel offers only the states whose bit is set; until it has a
  // value every state is offered. Its value is part of the list's key.
  const maskChannel =
    typeof props.offeredStatesChannel === 'string' && props.offeredStatesChannel !== ''
      ? props.offeredStatesChannel
      : undefined;
  const mask = usePV(maskChannel);
  const bits = maskChannel === undefined ? null : maskBitsOf(mask);
  const items = useMemo(() => {
    const all = enumItems(JSON.parse(strings) as string[]);
    return bits === null ? all : all.filter((item) => maskOffers(bits, item.index));
  }, [strings, bits]);
  const offers = bits === null ? null : (state: number) => maskOffers(bits, state);
  const labelText = labelItemOf(props);
  const labelEntry = useMemo<EnumItem | null>(
    () => (labelText === undefined ? null : { text: labelText, write: '', index: -1 }),
    [labelText]
  );
  const listed = labelEntry === null ? items : [labelEntry, ...items];
  const options = senderWrites(props, writerOptions('PVDropdown', props));
  const gated = useGatedWrite(pv, options);
  const hasStates = (pv.enumChoices ?? []).some((text) => text !== '');
  // Nothing to offer: the reason is the cause, not always the channel's list.
  const nothing = !pv.connected
    ? NOT_CONNECTED
    : pv.value === undefined || pv.value === null
      ? NO_DATA
      : offers !== null && hasStates
        ? MASKED_ALL
        : listsNoStates(pv)
          ? NO_STATES_TO_CHOOSE
          : NO_CHOICES;
  // A page sender's position is the number of offered states before the chosen one:
  // empty-labelled states count, masked-out ones do not.
  const sender = usePageSender(props, pv, isEditing);
  const own = ownInertReason(gated, pv.address);
  const refusal = useKindRefusal(pv, sender === null && (items.length > 0 || listsNoStates(pv)));
  const inert = useSenderInert(
    disabledReason(props) ??
      own ??
      hostInertReason(props) ??
      (items.length === 0 ? nothing : refusal),
    sender?.acts === true,
    items.length === 0 ? null : own
  );
  const positionOf = (option: number): number | undefined => {
    const at = itemAt(option, labelEntry !== null);
    const state = at === undefined ? undefined : items[at]?.index;
    if (state === undefined || offers === null) return state;
    let before = 0;
    for (let s = 0; s < state; s++) if (offers(s)) before++;
    return before;
  };
  const writeStopped = writeStoppedFor(sender, inert, props) || items.length === 0;
  // A page sender stays operable: its write alone is not made.
  const writeItem = (item: EnumItem) => {
    if (takesNoValue(pv)) return;
    const { value, chosen } = itemWrite(item);
    void gated.write(value, chosen === undefined ? undefined : { chosen });
  };
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    options,
    nameOf: (index) => items.find((item) => item.index === index)?.text,
    send: (raw) => {
      const item = items.find((i) => (typeof raw === 'number' ? i.index : i.write) === raw);
      return item === undefined ? { reason: NOT_AN_ENTRY } : itemWrite(item);
    },
  });
  // The item a sender's act wrote ahead of Carbon's report of the same choice.
  const senderWrote = useRef<number | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  useInertOnInner(boxRef, 'button', inert);
  // Not connected, or nothing to offer: disabled, as the screen disables a control.
  useSelfDisabled((!pv.connected && !!props.pvName) || (items.length === 0 && refusal === null));

  // The item of the live value: by index, or by its string.
  const selected =
    (pv.connected &&
      items.find((item) =>
        typeof pv.value === 'number' ? item.index === pv.value : item.write === pv.value
      )) ||
    null;
  // A current state the mask leaves out shows blank, as caQtDM's menu does.
  const currentState =
    typeof pv.value === 'number'
      ? pv.value
      : typeof pv.value === 'string'
        ? (pv.enumChoices ?? []).indexOf(pv.value)
        : -1;
  const maskedOut = offers !== null && currentState >= 0 && !offers(currentState);
  // With a label item, or a state masked out, the field does not show the
  // value: the text for it is empty.
  useLiveDisplay(
    props.pvName,
    !pv.connected
      ? undefined
      : labelEntry !== null || maskedOut
        ? ''
        : (selected?.text ?? String(pv.value))
  );
  // A sender writes its choice in the act that selects (see comboSenderHandlers);
  // re-choosing the current item writes nothing, as Carbon reports no change.
  // With a label item the field never shows the current state: any state writes.
  const writeAt = (option: number) => {
    const at = itemAt(option, labelEntry !== null);
    const item = at === undefined ? undefined : items[at];
    const current = labelEntry === null && item === selected;
    if (isEditing || writeStopped || item === undefined || current) return;
    senderWrote.current = item.index;
    writeItem(item);
  };

  return (
    <div
      ref={boxRef}
      className="carbon-pv-dropdown"
      style={{
        ...dropdownBoxStyle(props, layout),
        ...dropdownColorStyle(props, lostWhiteMenu(props, pv, isEditing)),
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
      {...statedFillAttr(props)}
      {...inert.hover}
      {...(sender === null
        ? {}
        : {
            onClickCapture: (e: React.MouseEvent) =>
              senderChoice(sender, chosenOption(e), positionOf, writeAt),
            onKeyDownCapture: (e: React.KeyboardEvent) =>
              senderChoice(sender, chosenOption(e), positionOf, writeAt),
          })}
    >
      <Dropdown
        id={`pv-dropdown-${id}`}
        // The list floats free of the boxes around it, as a Qt popup does: a
        // container that clips its children never cuts it.
        autoAlign
        titleText=""
        label={labelEntry !== null || maskedOut || !pv.connected ? '' : String(pv.value)}
        items={listed}
        // A label item is always the field's text, whatever the channel's state.
        selectedItem={labelEntry ?? selected}
        itemToString={(item: EnumItem | null) => item?.text ?? ''}
        size="sm"
        disabled={!pv.connected && !!props.pvName}
        readOnly={writeStopped}
        onChange={({ selectedItem }: { selectedItem: EnumItem | null }) => {
          // The label item writes nothing.
          if (labelEntry !== null && selectedItem === labelEntry) return;
          if (selectedItem !== null && selectedItem.index === senderWrote.current) {
            senderWrote.current = null;
            return;
          }
          if (isEditing || writeStopped || !selectedItem) return;
          // An index alone would not say which item it is.
          writeItem(selectedItem);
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

/** One item a radio group offers: its text and the channel state it stands for. */
interface StateItem {
  text: string;
  state: number;
}

/**
 * The items a radio group offers: states `firstState`..`lastState` of its
 * choices (caQtDM's caRadioButton and caChoice), each keeping its state
 * index. A field that is absent (or not a whole number) leaves that end at
 * the first or last choice; a `lastState` past the last choice stops there.
 */
function rangedItems(props: WidgetProps, items: readonly string[]): StateItem[] {
  const first = Math.max(0, whole(props.firstState) ?? 0);
  const last = Math.min(items.length - 1, whole(props.lastState) ?? items.length - 1);
  const offered: StateItem[] = [];
  for (let state = first; state <= last; state++) offered.push({ text: items[state]!, state });
  return offered;
}

/**
 * A radio group's items in the order they are drawn: as offered, or last
 * first with `itemsReversed` (caChoice's RowInverse, cachoice.cpp:168-172).
 * Only the order changes: each item keeps its state, so what it writes and
 * the page it selects stay the same.
 */
function laidOut(props: WidgetProps, offered: StateItem[]): StateItem[] {
  return props.itemsReversed === true ? [...offered].reverse() : offered;
}

/** Carbon RadioButtonGroup bound to a PV, writing the selected ordinal (PyDMEnumButton) */
function CarbonRadioGroup({ id, layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const items = (props.customItems as string[] | undefined) ??
    (props.items as string[] | undefined) ??
    pv.enumChoices ?? ['Option 1', 'Option 2'];
  const offered = laidOut(props, rangedItems(props, items));

  const orientation = (props.orientation as 'horizontal' | 'vertical' | undefined) ?? 'vertical';

  // Fit-to-geometry: EDM radio boxes are far smaller than Carbon's native
  // control sizing, so measure the rendered group and scale it down into the
  // authored rect rather than clipping options away (losing options is
  // missing-info; small-but-complete matches the EDM look).
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const itemsKey = offered.map((item) => item.text).join('|');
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
  // A state the group does not offer matches no button, so none is checked.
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
    pv.connected ? choiceText(items, offered, selectedIndex) : undefined
  );

  const options = senderWrites(props, writerOptions('PVRadioGroup', props));
  const gated = useGatedWrite(pv, options);
  // A page sender selects the clicked state at the click (a re-chosen one
  // too), whatever its channel's write access; its write goes to the gate
  // (none with writes off).
  const sender = usePageSender(props, pv, isEditing);
  const own = ownInertReason(gated, pv.address);
  // An array, or a channel of no stated kind, takes no choice. A page sender
  // still switches its page there.
  const kindRefusal = useKindRefusal(
    pv,
    sender === null,
    choiceRefusal(
      offered.map(({ state }) => state),
      pv
    )
  );
  const inert = useSenderInert(
    disabledReason(props) ?? own ?? hostInertReason(props) ?? kindRefusal,
    sender?.acts === true,
    own
  );
  const writeStopped = writeStoppedFor(sender, inert, props);
  const noValueTaken = takesNoValue(pv);
  useSelfDisabled(!pv.connected && !!props.pvName);
  // It sends the index of a state it offers, never a text.
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    options,
    nameOf: (index) => (offersState(offered, index) ? items[index] : undefined),
    send: (raw) =>
      typeof raw === 'number' && offersState(offered, raw)
        ? { value: raw }
        : { reason: NOT_AN_ENTRY },
  });
  const handleChange = useCallback(
    (selection: string | number | undefined) => {
      if (isEditing || writeStopped || noValueTaken || typeof selection !== 'number') return;
      void gated.write(selection);
    },
    [isEditing, writeStopped, noValueTaken, gated]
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
          readOnly={isEditing || writeStopped}
        >
          {offered.map(({ text, state }) => (
            <RadioButton
              {...inert.attrs}
              {...(sender === null ? {} : { onClick: () => sender(state) })}
              key={`${id}-${state}`}
              id={`pv-radio-${id}-${state}`}
              labelText={text}
              value={state}
            />
          ))}
        </RadioButtonGroup>
      </div>
    </div>
  );
}

/** Whether a button group offers state `state`. */
function offersState(offered: readonly { readonly state: number }[], state: number): boolean {
  return offered.some((item) => item.state === state);
}

/**
 * The text a button group shows for its channel's value: the checked button's.
 * Empty for a value that is none of the states it offers: no button is
 * checked, and nothing shows it.
 */
function choiceText(
  items: readonly string[],
  offered: readonly { readonly state: number }[],
  selected: number
): string {
  return offersState(offered, selected) ? (items[selected] ?? '') : '';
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
    : props.choiceLook === 'qt'
      ? QT_CHOICE_ITEMS
      : PHOEBUS_DEFAULT_ITEMS;
}

/**
 * caChoice's items with no enum labels: one blank button (it starts with one
 * empty label and fills the list only from enum data, cachoice.cpp:56-64, 88).
 */
const QT_CHOICE_ITEMS: readonly string[] = [''];

/**
 * The smallest a fitted choice label is drawn, in px: 8 to 9 px is too small
 * to read on a control-room display.
 */
const CHOICE_LABEL_FLOOR_PX = 11;

/**
 * caChoice's `activColor` of a Static background `color` (a #rrggbb): the
 * HSV value raised by a tenth, at most 255, hue and saturation kept
 * (cachoice.cpp:257). With hue and saturation fixed every channel scales
 * with the value; `color` itself when it is not a #rrggbb or is black.
 */
export function qtActiveColor(color: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return color;
  const rgb = [0, 2, 4].map((i) => parseInt(m[1]!.slice(i, i + 2), 16));
  const value = Math.max(...rgb);
  if (value === 0) return color;
  const raised = Math.min(Math.trunc(value * 1.1), 255);
  return `#${rgb
    .map((c) =>
      Math.round((c * raised) / value)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;
}

/**
 * The hover of a label cut in its box: the whole label, then the reason the
 * control is inert when there is one ("<label> — <reason>").
 */
function cutLabelHover(text: string, reason: string | null): string {
  return reason ? `${text} — ${reason}` : text;
}

/**
 * A choice button's label. Each caQtDM EPushButton draws its own label
 * (cachoice.cpp:136-146): with `fit` it scales its font to its own button
 * (epushbutton.cpp:33, 52-64), the font stepping down from `fontSize` until
 * the label fits and back up to the largest size that fits, never below
 * `floor` (caChoice's look: {@link CHOICE_LABEL_FLOOR_PX}); without (the
 * source's fixed font, cachoice.cpp:142-143) it keeps the widget's size. A
 * label that changes (a channel's enum labels) is fitted again.
 *
 * The label lies in a box over the button's padding box, `inset` px in from
 * its sides (caQtDM's side room), centred both ways as QPushButton draws its
 * text, on a line box of its own size: the line box of the widget's stated
 * font cannot push it out of the cell. The box is what the label is fitted
 * to; what clips it is its row: the button's border box, `edge` px (the top
 * and bottom border) out from the padding box, and the padding box at the
 * sides. A label taller than its box (an 11 px label in a row that is mostly
 * bevel) is drawn whole over the button's own border wherever the row holds
 * it, never over a neighbouring button. caQtDM clips the label to the
 * contents rect inside border and padding (qcommonstyle.cpp:1290-1291,
 * qstylesheetstyle.cpp:6100-6103, qpainter.cpp:7295-7299). A fitted label
 * still too wide at `floor` is cut with an ellipsis; an unfitted one is cut
 * at its button's edges on both sides. A cut label has
 * {@link cutLabelHover} as its hover, with `reason` (null while `lost`, whose
 * hover is its own).
 */
function ChoiceLabel({
  text,
  fontSize,
  floor,
  fit,
  inset,
  edge,
  reason,
  lost,
}: {
  text: string;
  fontSize: number;
  floor: number;
  fit: boolean;
  inset: number;
  edge: number;
  reason: string | null;
  lost: boolean;
}): React.ReactElement {
  // `fontSize` is where the fit starts: the widget's size, or (caChoice's
  // look) the button's height, so the font grows to the button as well.
  const { ref, fontSize: fitted } = useFitText<HTMLSpanElement>(
    Math.max(fontSize, floor),
    [text, inset],
    floor,
    fit
  );
  const atFloor = fit && fitted <= floor;
  const [cut, setCut] = useState(false);
  const measureCut = useCallback(() => {
    const el = ref.current;
    const box = el?.parentElement;
    const row = box?.parentElement;
    if (!el || !box || !row) return;
    const over = el.scrollWidth > box.clientWidth + 0.5 || el.scrollHeight > row.clientHeight + 0.5;
    setCut((prev) => (prev === over ? prev : over));
  }, [ref]);
  useLayoutEffect(() => {
    measureCut();
    const el = ref.current;
    if (!el?.parentElement || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measureCut());
    ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [measureCut, ref, text, fitted, inset]);
  return (
    <span
      data-choice-row
      style={{
        position: 'absolute',
        top: -edge,
        bottom: -edge,
        left: 0,
        right: 0,
        overflow: 'hidden',
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: edge,
          bottom: edge,
          left: inset,
          right: inset,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <span
          ref={ref}
          data-choice-label
          title={cut && !lost ? cutLabelHover(text, reason) : undefined}
          style={{
            whiteSpace: 'nowrap',
            lineHeight: 1,
            ...(fit ? { fontSize: fitted } : { flexShrink: 0 }),
            // Cut at the sides only: what lies below the line box (an
            // underscore) is clipped by the row, not by the label.
            ...(atFloor ? { minWidth: 0, overflowX: 'clip', textOverflow: 'ellipsis' } : {}),
          }}
        >
          {text}
        </span>
      </span>
    </span>
  );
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
 * With `firstState`/`lastState` only those states are offered (see
 * {@link rangedItems}); an item keeps its state index, and a value outside
 * the range selects none.
 */
function PhoebusChoices({ id, layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const items = phoebusItems(props, pv.enumChoices);
  const offered = laidOut(props, rangedItems(props, items));
  // An index to a channel that holds a number, a text to one that holds a text.
  const written = (index: number) => (typeof pv.value === 'number' ? index : items[index]!);
  const vertical = props.orientation === 'vertical';
  const buttons = props.variant === 'buttons';
  const options = senderWrites(props, writerOptions('PVRadioGroup', props));
  const gated = useGatedWrite(pv, options);
  // A page sender selects the clicked item at the click (a re-chosen one
  // too), whatever its channel's write access; its write goes to the gate
  // (none with writes off).
  const sender = usePageSender(props, pv, isEditing);
  const own = ownInertReason(gated, pv.address);
  // An array, or a channel of no stated kind, takes no choice. A page sender
  // still switches its page there.
  const kindRefusal = useKindRefusal(
    pv,
    sender === null,
    choiceRefusal(
      offered.map(({ state }) => written(state)),
      pv
    )
  );
  const inert = useSenderInert(
    disabledReason(props) ?? own ?? hostInertReason(props) ?? kindRefusal,
    sender?.acts === true,
    own
  );
  const off = !pv.connected && !!props.pvName;
  // caChoice fills its buttons from an enum channel only (cachoice.cpp:56-64,
  // 88): on a channel with no states its one blank button offers nothing to
  // choose, and a press writes nothing here. caQtDM writes there
  // (caqtdm_lib.cpp:7226-7249, epicsSubs.c:1039-1083): the blank label to a
  // string or character channel, 0 to a numeric one, and the number its button
  // shows to an enum channel that names no states. A page sender still switches
  // its page.
  const noStates = !off && !!props.pvName && items === QT_CHOICE_ITEMS && sender === null;
  useSelfDisabled(off || noStates, noStates ? NO_STATES_TO_CHOOSE : null);

  let selected = -1;
  if (pv.connected) {
    if (typeof pv.value === 'number') selected = Math.trunc(pv.value);
    else if (pv.value !== undefined && pv.value !== null)
      selected = items.indexOf(String(pv.value));
  }
  useLiveDisplay(props.pvName, pv.connected ? choiceText(items, offered, selected) : undefined);
  const writeStopped = writeStoppedFor(sender, inert, props);
  const choose = (index: number) => {
    if (isEditing || writeStopped || off || noStates || index === selected) return;
    if (takesNoValue(pv)) return;
    void gated.write(written(index));
  };
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    options,
    nameOf: (index) => (offersState(offered, index) ? items[index] : undefined),
    send: (raw) => {
      const index = offered.find(({ state }) => written(state) === raw)?.state;
      return noStates || index === undefined ? { reason: NOT_AN_ENTRY } : { value: written(index) };
    },
  });

  const fg = styleProp(props.foregroundColor);
  const fontSize = typeof props.fontSize === 'number' ? props.fontSize : PHOEBUS_FONT_SIZE;
  const fontFamily = styleProp(props.fontFamily);
  const cursor = isEditing || writeStopped || off ? 'default' : 'pointer';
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
    const fit = props.fitText === true;
    const face = styleProp(props.backgroundColor) ?? PHOEBUS_BUTTON_BACKGROUND;
    // caChoice's look (`choiceLook: 'qt'`, a source look). In a Static colour
    // mode (the node states its background) the selected button is bordered
    // 1/3/1/3 px in the border colour and the others not (cachoice.cpp:153-166),
    // on activColor; lost, the buttons are white on white (cachoice.cpp:374-378).
    const qt = props.choiceLook === 'qt';
    // The converter states the border colour only outside Default, where the
    // sheet uses it (cachoice.cpp:231-247, 276-285); its Default node states
    // the palette's Button as the background, so that cannot tell the mode.
    const qtStatic = qt && styleProp(props.buttonBorderColor) !== undefined;
    // Default: every button `border: 3px outset; border-radius: 2px; padding:
    // 3px`, the checked one inset (cachoice.cpp:231-246). The sheet states no
    // colour, so the border brush is unset black (qstylesheetstyle.cpp:1151,
    // 1169): outset paints top/left in its lighter() (black) and bottom/right
    // not at all, inset the other way (qcssutil.cpp:195-199). The face is not
    // filled (no background role for a sheet-bordered QPushButton,
    // qstylesheetstyle_default.cpp:277-299, qstylesheetstyle.cpp:1368-1371).
    const qtDefault = qt && !qtStatic;
    const chosen =
      styleProp(props.selectedColor) ?? (qtStatic ? qtActiveColor(face) : PHOEBUS_SELECTED_COLOR);
    const borderColor = styleProp(props.buttonBorderColor) ?? '#8c8c8c';
    const lostWhite = qtStatic && off;
    // Each caChoice button refits its font to its own size, growing too
    // (cachoice.cpp:139-147): the fit starts from the button's height.
    const buttonHeight = vertical ? layout.height / Math.max(1, offered.length) : layout.height;
    const fitStart = qt ? Math.max(fontSize, Math.floor(buttonHeight)) : fontSize;
    return (
      <div
        role="radiogroup"
        aria-orientation={vertical ? 'vertical' : 'horizontal'}
        // caQtDM's grid stands its buttons 2 px apart (cachoice.cpp:71).
        style={{ ...box, gap: qt ? 2 : 1, overflow: 'hidden' }}
        {...inert.hover}
      >
        {inert.note}
        {offered.map(({ text, state: index }) => (
          <button
            {...inert.attrs}
            key={`${id}-${index}`}
            type="button"
            role="radio"
            aria-checked={index === selected}
            onClick={() => {
              sender?.(index);
              choose(index);
            }}
            style={{
              flex: '1 1 0',
              minWidth: 0,
              minHeight: 0,
              margin: 0,
              padding: '0 2px',
              boxSizing: 'border-box',
              // caChoice's label lies in a box over the button (ChoiceLabel).
              ...(fit || qt ? { position: 'relative' as const } : {}),
              ...(qtStatic
                ? {
                    borderStyle: 'solid',
                    borderColor,
                    borderWidth: index === selected ? '1px 3px' : 0,
                  }
                : qtDefault
                  ? {
                      borderStyle: 'solid',
                      borderWidth: 3,
                      borderColor:
                        index === selected
                          ? 'transparent #000000 #000000 transparent'
                          : '#000000 transparent transparent #000000',
                      padding: 3,
                    }
                  : { border: `1px solid ${borderColor}` }),
              borderRadius: qtDefault ? 2 : 3,
              backgroundColor: qtDefault
                ? 'transparent'
                : lostWhite
                  ? WHITE_FACE
                  : index === selected
                    ? chosen
                    : face,
              color: lostWhite ? WHITE_FACE : (fg ?? '#000000'),
              font: 'inherit',
              whiteSpace: 'nowrap',
              // A caChoice label is clipped by its row (ChoiceLabel), not by
              // the padding box: it may lie over the button's own border.
              overflow: fit || qt ? 'visible' : 'hidden',
              textOverflow: 'clip',
              cursor,
              opacity: off && !lostWhite ? 0.6 : undefined,
            }}
          >
            {fit || qt ? (
              <ChoiceLabel
                text={text}
                fontSize={fitStart}
                floor={qt ? CHOICE_LABEL_FLOOR_PX : MIN_FONT_SIZE}
                fit={fit}
                // caQtDM's side room, from the button's edge: Static and
                // Alarm 4 px, the unchecked button's padding and the checked
                // one's 3 px border plus 1 px (cachoice.cpp:153-166); Default
                // its 3 px padding inside the 3 px border (cachoice.cpp:231-232);
                // Phoebus the button's 2 px padding.
                inset={qtStatic ? (index === selected ? 1 : 4) : qtDefault ? 3 : 2}
                // The top and bottom border: Static's checked 1 px, Default's
                // 3 px bevel, Phoebus 1 px.
                edge={qtStatic ? (index === selected ? 1 : 0) : qtDefault ? 3 : 1}
                reason={inert.reason}
                lost={off}
              />
            ) : (
              text
            )}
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
      {offered.map(({ text, state: index }) => (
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
            onClick={() => sender?.(index)}
            onChange={() => choose(index)}
            style={{ margin: 0, width: '1em', height: '1em', accentColor: fg }}
          />
          {text}
        </label>
      ))}
    </div>
  );
}
