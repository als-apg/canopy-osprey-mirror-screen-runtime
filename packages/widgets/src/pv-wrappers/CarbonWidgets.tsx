// The PV wrappers' entry point: the package index, the registry and the tests
// import every wrapper from here. The spinbox, scrollbar, toggle, progress bar
// and checkbox are written here; the others in modules of their own, which
// never import this file.

import { useState, useCallback, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';
import { Toggle, ProgressBar, Checkbox } from '@carbon/react';
import { usePV } from '@slaclab/canopy-react';
import { AlarmSeverity } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { useRenderProfile } from '../renderMode.js';
import type { WidgetProps } from '../types.js';
import { useGatedWrite } from '../writeGate/useGatedWrite.js';
import type { WriteWhat } from '../writeGate/useGatedWrite.js';
import {
  channelKind,
  listsNoStates,
  NO_STATES_TO_CHOOSE,
  parseNumericEntry,
  readIntegerText,
  readNumberText,
  readStateText,
} from './numericEntry.js';
import type { ChannelKind } from './numericEntry.js';
import {
  disabledReason,
  hostInertReason,
  ownInertReason,
  useInert,
  useSelfDisabled,
} from '../writeGate/inert.js';
import { entryText, numberFormat } from './pvText.js';
import { useLiveDisplay } from '../record/liveRegistry.js';
import { NOT_AN_ENTRY, sendsWithin, stepsLeadTo, useRestoreOffer } from '../record/restoreOffer.js';
import type { RestoreSend } from '../record/restoreOffer.js';
import { DigitWheel, digitSteppingOf, wheelDigits, wheelRange } from './DigitWheel.js';
import type { WheelChannel } from './DigitWheel.js';
import { bitIsSet, bitTarget, bitWord, unwrittenLocal, widgetBit } from './bits.js';
import { styleProp } from '../shared/styleProp.js';
import {
  noState,
  noStateAttr,
  askedAlarmFrame,
  ownBorder,
  writerOptions,
  noFocusWhenDisabled,
  NO_CHANNEL_WRITES_NOTHING,
  labelStyle,
  useBitRefusal,
  useSwitchRefusal,
  useNumberRefusal,
} from './widgetCommon.js';

export {
  glowColor,
  CarbonPVLed,
  CarbonPVMultiStateLed,
  brightnessOf,
  CarbonPVByteIndicator,
} from './PVIndicators.js';

export { CarbonPVDropdown, CarbonPVRadioGroup, qtActiveColor } from './PVChoice.js';

export {
  EXCLAMATION_ICON,
  FILE_OPEN_ICON,
  PRESS_WRITES_NOTHING,
  DRIVES_NOTHING,
  CarbonPVButton,
} from './PVButton.js';

export { textFrameInset, CarbonPVTextDisplay, CarbonPVTextInput } from './PVTextFields.js';

export {
  QwtSliderFace,
  sliderScaleLayout,
  sliderValueFont,
  sliderValueRect,
  CarbonPVSlider,
} from './PVSlider.js';

export { CarbonPVTank, CarbonPVThermometer } from './PVTank.js';

export { refCutStubs } from './LinearGauge.js';

export { CarbonPVMeter } from './PVMeter.js';

export {
  scaleTicks,
  divisionTicks,
  minorTicks,
  textInk,
  svgSigned,
  thermoTicks,
} from './gaugeParts.js';

export { NO_CHANNEL_WRITES_NOTHING } from './widgetCommon.js';

/**
 * The limits a spinner steps within: the channel's (`limitsFromPV` not false,
 * and the channel states a range), else the widget's `minValue`/`maxValue`;
 * either bound may be missing. With `integerDigits` stated it is the digit
 * wheel's range, whose low end may be above its high end: then nothing
 * is written.
 */
function spinnerLimits(props: WidgetProps, pv: WheelChannel): { min?: number; max?: number } {
  if (typeof props.integerDigits === 'number') {
    const range = wheelRange(props, pv, wheelDigits(props, pv));
    return range === null ? { min: Infinity, max: -Infinity } : { min: range.low, max: range.high };
  }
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
export function CarbonPVSpinbox(rendered: WidgetRendererProps) {
  // `digitStepping` draws caQtDM's digit wheel in place of the spin box.
  return digitSteppingOf(rendered.props) !== undefined ? (
    <DigitWheel {...rendered} />
  ) : (
    <PlainSpinbox {...rendered} />
  );
}

/** The spin box (no `digitStepping`). */
function PlainSpinbox({ id, layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const nostate = noState(props.pvName, pv, isEditing);
  const options = writerOptions('PVSpinbox', props);
  const gated = useGatedWrite(pv, options);
  const kindRefusal = useNumberRefusal(pv);
  const inert = useInert(
    disabledReason(props) ??
      ownInertReason(gated, pv.address) ??
      hostInertReason(props) ??
      kindRefusal
  );
  // Its channel has not connected: disabled, as a text entry is there; it
  // takes no typing that Enter would drop.
  const off = !pv.connected && !!props.pvName;
  useSelfDisabled(off);
  const [draft, setDraft] = useState<string | null>(null);
  const increment =
    typeof props.increment === 'number' && props.increment > 0 ? props.increment : 1;
  const { min, max } = spinnerLimits(props, pv);
  const current =
    pv.connected && typeof pv.value === 'number' && Number.isFinite(pv.value)
      ? pv.value
      : undefined;
  useLiveDisplay(props.pvName, current !== undefined ? entryText(pv, props) : undefined);
  const binary = numberFormat(props) === 'binary';
  const entry = draft !== null ? parseNumericEntry(draft, binary) : null;
  const rejected = entry !== null && !entry.ok ? entry.message : null;

  // `value` kept within the limits; null for a range whose low end is above
  // its high end, which refuses every write.
  const kept = (value: number): number | null =>
    min !== undefined && max !== undefined && min > max
      ? null
      : Math.min(max ?? Infinity, Math.max(min ?? -Infinity, value));
  const write = (value: number) => {
    if (isEditing || inert.inert || !pv.connected) return;
    const sent = kept(value);
    if (sent !== null) void gated.write(sent);
  };
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    options,
    send: (raw, recorded) =>
      typeof raw === 'number' && kept(raw) === null
        ? { reason: 'The control has no range to write in' }
        : // Any number can be typed, so its step does not matter.
          sendsWithin(min, max)(raw, recorded),
  });
  const step = (direction: 1 | -1) => {
    if (current === undefined) return;
    write(current + direction * increment);
  };
  const commit = () => {
    // Disconnected, the draft stays, as a text entry's does.
    if (draft === null || !pv.connected) return;
    const parsed = parseNumericEntry(draft, binary);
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
        ...ownBorder('var(--cds-border-subtle, #8d8d8d)'),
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
  const options = writerOptions('PVScrollbar', props);
  const gated = useGatedWrite(pv, options);
  const kindRefusal = useNumberRefusal(pv);
  const inert = useInert(
    disabledReason(props) ??
      ownInertReason(gated, pv.address) ??
      hostInertReason(props) ??
      kindRefusal
  );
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
  // Dragged, the thumb writes any value of the range; one that fills its track
  // does not move, and leaves the steps and the two ends.
  const drags = track > thumb && Number.isFinite(max - min);
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    options,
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

/** What a switch writes to go on or off: its one `bit` (`bitTarget`), else 1 or 0. */
function switchWrite(bit: number | undefined, on: boolean): WriteWhat {
  return bit === undefined ? (on ? 1 : 0) : bitTarget(bit, on);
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
  const options = writerOptions('PVToggle', props);
  const gated = useGatedWrite(pv, options);
  const kindRefusal = useSwitchRefusal(pv, true, bit !== undefined, isOn ? 0 : 1);
  const target = bit === undefined ? null : bitTarget(bit, !isOn);
  const bitRefused = useBitRefusal(pv, props, current, target === null ? null : [target]);
  const inert = useInert(
    disabledReason(props) ??
      ownInertReason(gated, pv.address) ??
      hostInertReason(props) ??
      kindRefusal ??
      bitRefused
  );
  const label = typeof props.label === 'string' && props.label !== '' ? props.label : undefined;

  useRestoreOffer({
    pv,
    isEditing,
    inert,
    options,
    bit,
    send: { switchTo: (on) => switchWrite(bit, on) },
  });

  const handleToggle = useCallback(
    (checked: boolean) => {
      if (isEditing || inert.inert) return;
      void gated.write(switchWrite(bit, checked));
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

/** A three-state box's state (Qt's tristate QCheckBox). */
type TriState = 'unchecked' | 'partial' | 'checked';

/** Why a three-state box writes nothing: a value the channel kind cannot take. */
const TOGGLE_VALUE_NOT_WRITTEN = 'Toggle value is not written on this channel';

/** A toggle value prop as trimmed text, `undefined` when unset. */
function toggleText(v: unknown): string | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : undefined;
  return typeof v === 'string' ? v.trim() : undefined;
}

/**
 * The value a three-state box writes for `text` (trimmed) on a channel of
 * `kind`: blank text nothing on any kind; a scalar channel integer text as
 * that number; a string channel the text, whatever it looks like; an enum
 * channel text that names one of its `states`: its label as the channel states
 * it, else its number, as a number: the write is confirmed by comparing what was
 * sent with the state's number or label. Any other text nothing.
 */
function toggleWrite(
  text: string,
  kind: ChannelKind | null,
  states: readonly string[] | undefined
): string | number | null {
  if (text === '') return null;
  if (kind === 'scalar') return readIntegerText(text);
  if (kind === 'string') return text;
  if (kind !== 'enum') return null;
  return readStateText(text, states);
}

/**
 * The restore of a three-state box: the one of its two values that puts the
 * channel at the recorded one, as a click writes it. On an enum channel the
 * recorded value is a state's number, and the box writes the state's label or
 * its number.
 */
function sendsToggleValue(
  { on, off }: { on: string; off: string },
  kind: ChannelKind | null,
  states: readonly string[] | undefined
): RestoreSend {
  return (raw) => {
    for (const text of [off, on]) {
      const value = toggleWrite(text, kind, states);
      if (value === null) continue;
      const state = kind === 'enum' ? readStateText(text, states) : value;
      const at = kind === 'enum' && typeof state === 'string' ? states?.indexOf(state) : state;
      if (at === raw) return { value };
    }
    return { reason: NOT_AN_ENTRY };
  };
}

/**
 * The box state a readback sets: on a scalar channel checked when it
 * equals the on value numerically, unchecked when it equals the off value.
 * On an enum channel an on or off value is read as the write reads it: text
 * equal to a state's label is that state, other integer text the state's
 * number. The off value is compared last, so that it wins a tie (`getStatesToggleAndLed`'s enum branch). Else partial (a string
 * channel always).
 */
function triStateOf(
  pv: { value: unknown; enumChoices?: readonly string[] },
  kind: ChannelKind | null,
  on: string,
  off: string
): TriState {
  if (kind === 'scalar') {
    const v =
      typeof pv.value === 'number'
        ? pv.value
        : typeof pv.value === 'string'
          ? readNumberText(pv.value)
          : null;
    if (v === null) return 'partial';
    if (readNumberText(on) === v) return 'checked';
    if (readNumberText(off) === v) return 'unchecked';
    return 'partial';
  }
  if (kind === 'enum') {
    const index =
      typeof pv.value === 'number'
        ? pv.value
        : typeof pv.value === 'string'
          ? (pv.enumChoices?.indexOf(pv.value) ?? -1)
          : null;
    if (index === null) return 'partial';
    const label = typeof pv.value === 'string' ? pv.value : (pv.enumChoices?.[index] ?? '');
    const names = pv.enumChoices?.map((state) => state.trim()) ?? [];
    const matches = (text: string): boolean => {
      const n = names.includes(text) ? null : readIntegerText(text);
      return n === null ? text === label.trim() : n === index;
    };
    let state: TriState = 'partial';
    if (matches(on)) state = 'checked';
    if (matches(off)) state = 'unchecked';
    return state;
  }
  return 'partial';
}

/** Qt's tristate cycle: unchecked → partial → checked → unchecked. */
const NEXT_TRI_STATE: Record<TriState, TriState> = {
  unchecked: 'partial',
  partial: 'checked',
  checked: 'unchecked',
};

/**
 * PVCheckbox — Carbon Checkbox bound to PV. Without `onValue`/`offValue` it
 * writes 1/0 (or one bit, `bit`); with both it is caQtDM's three-state
 * toggle.
 */
export function CarbonPVCheckbox({ id, layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const nostate = noState(props.pvName, pv, isEditing);
  const onText = toggleText(props.onValue);
  const offText = toggleText(props.offValue);
  const tri = useMemo(
    () => (onText !== undefined && offText !== undefined ? { on: onText, off: offText } : null),
    [onText, offText]
  );
  const kind = channelKind(pv);
  const options = writerOptions('PVCheckbox', props);
  const gated = useGatedWrite(pv, options);
  // The box state is caQtDM's own: each readback update sets it, each click
  // steps it locally. A step holds until the next update, or until a write that
  // was not confirmed (`resetKey`): the box never keeps a state nobody wrote.
  const readbackKey = `${gated.resetKey}|${String(pv.timestamp)}|${String(pv.value)}`;
  const [stepped, setStepped] = useState<{ from: string; state: TriState } | null>(null);
  // A box with no channel (caQtDM's plain QCheckBox; a caToggleButton with
  // none) steps its own mark on a click, as Qt does (QAbstractButton's
  // nextCheckState; caToggleButton is checkable and tristate,
  // catogglebutton.cpp:43-44, and its click only emits toggleButtonSignal,
  // catogglebutton.cpp:56, 70-74), and writes nothing.
  const noChannel = !props.pvName;
  const [ownMark, setOwnMark] = useState<TriState>('unchecked');
  const triState: TriState | null =
    tri === null
      ? null
      : noChannel
        ? ownMark
        : stepped !== null && stepped.from === readbackKey
          ? stepped.state
          : // Partly checked comes only from channel data (caqtdm_lib.cpp:7030-7062):
            // with no value the box stays unchecked, as Qt builds it.
            pv.connected
            ? triStateOf(pv, kind, tri.on, tri.off)
            : 'unchecked';
  // A checkbox on one bit (`bit`) shows that bit and writes only it.
  const bit = tri === null ? widgetBit(props) : undefined;
  const isChecked = noChannel
    ? ownMark !== 'unchecked'
    : pv.connected &&
      (triState !== null
        ? triState !== 'unchecked'
        : bit !== undefined
          ? bitIsSet(pv.value, bit)
          : typeof pv.value === 'number'
            ? pv.value !== 0
            : Boolean(pv.value));
  const current = bitWord(pv.address, pv.connected, pv.value);
  // On one bit, a local never written reads as 0: the control is live.
  const held = bit !== undefined && unwrittenLocal(pv.address, pv.connected);
  useSelfDisabled(!pv.connected && !held && !!props.pvName);
  // The three states refuse such a channel below.
  const kindRefusal = useSwitchRefusal(pv, tri === null, bit !== undefined, isChecked ? 0 : 1);
  const states = pv.enumChoices;
  const target = bit === undefined ? null : bitTarget(bit, !isChecked);
  const bitRefused = useBitRefusal(pv, props, current, target === null ? null : [target]);
  const valueRefused =
    tri !== null &&
    pv.connected &&
    (toggleWrite(tri.on, kind, pv.enumChoices) === null ||
      toggleWrite(tri.off, kind, pv.enumChoices) === null);
  const valueReason = !valueRefused
    ? null
    : listsNoStates(pv)
      ? NO_STATES_TO_CHOOSE
      : TOGGLE_VALUE_NOT_WRITTEN;
  useSelfDisabled(valueRefused, valueReason);
  const inert = useInert(
    disabledReason(props) ??
      ownInertReason(gated, pv.address) ??
      hostInertReason(props) ??
      kindRefusal ??
      bitRefused ??
      valueReason
  );
  useRestoreOffer({
    pv,
    isEditing,
    inert,
    options,
    bit,
    send:
      tri === null
        ? { switchTo: (on) => switchWrite(bit, on) }
        : sendsToggleValue(tri, kind, pv.enumChoices),
  });

  const handleChange = useCallback(
    (_: unknown, { checked }: { checked: boolean }) => {
      if (isEditing || inert.inert) return;
      if (noChannel) {
        setOwnMark((mark) =>
          tri !== null ? NEXT_TRI_STATE[mark] : mark === 'unchecked' ? 'checked' : 'unchecked'
        );
        return;
      }
      // A disconnected box has nothing to write to, whatever its look.
      if (nostate) return;
      if (tri !== null && triState !== null) {
        // Unchecked and partial step on and write the on value;
        // checked steps to unchecked and writes the off value.
        const next = NEXT_TRI_STATE[triState];
        const value = toggleWrite(next === 'unchecked' ? tri.off : tri.on, kind, states);
        if (value === null) return;
        setStepped({ from: readbackKey, state: next });
        void gated.write(value);
        return;
      }
      void gated.write(switchWrite(bit, checked));
    },
    [
      isEditing,
      inert.inert,
      noChannel,
      nostate,
      gated,
      bit,
      tri,
      triState,
      kind,
      states,
      readbackKey,
      setStepped,
      setOwnMark,
    ]
  );

  // disconnectedStyle (caQtDM caToggleButton, catogglebutton.cpp:90-114):
  // 'toggle' draws the box and its label white on white; 'plain' draws the
  // box as when connected, under the renderer's whole-widget cue.
  const whiteOut = nostate && props.disconnectedStyle === 'toggle';
  const plainLook = nostate && props.disconnectedStyle === 'plain';
  // A converted checkbox's label is in its foreground and font (Phoebus
  // CheckBoxWidget); a native one keeps the theme's. A check box's text is one
  // line (QCheckBox, JavaFX CheckBox), clipped by the widget's box below.
  const labelText = (
    <span
      style={{
        ...labelStyle(props),
        whiteSpace: 'nowrap',
        ...(whiteOut ? { color: 'white' } : {}),
      }}
    >
      {(props.label as string) ?? ''}
    </span>
  );
  // backgroundColor is caQtDM's palette Base: a fill under the box and its
  // text (the stylesheet background of the QCheckBox, catogglebutton.cpp:216).
  const base = whiteOut ? 'white' : styleProp(props.backgroundColor);

  return (
    <div
      {...noStateAttr(nostate)}
      {...(noChannel && !inert.inert && !isEditing ? { title: NO_CHANNEL_WRITES_NOTHING } : {})}
      {...inert.hover}
      style={{
        width: layout.width,
        height: layout.height,
        display: 'flex',
        alignItems: 'center',
        overflow: 'hidden',
        ...(base !== undefined ? { backgroundColor: base } : {}),
      }}
    >
      {nostate && !plainLook ? (
        // No state: an empty box (neither checked nor unchecked) and the label.
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span
            className="carbon-pv-checkbox__nostate"
            style={{
              width: 14,
              height: 14,
              boxSizing: 'border-box',
              // Lost, caToggleButton's style sheet whitens only its fill and
              // text (catogglebutton.cpp:96-104): the indicator is still drawn.
              // On the white face of a 'toggle' the box keeps a fixed grey
              // (3.3:1 to white in every theme); elsewhere the theme's border.
              border: whiteOut
                ? '1px dashed #8d8d8d'
                : '1px dashed var(--cds-border-subtle, #8d8d8d)',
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
          indeterminate={triState === 'partial'}
          data-check-state={triState ?? undefined}
          onChange={handleChange}
          disabled={!plainLook && !pv.connected && !held && !!props.pvName}
          readOnly={plainLook || isEditing || inert.inert}
        />
      )}
      {inert.note}
    </div>
  );
}
