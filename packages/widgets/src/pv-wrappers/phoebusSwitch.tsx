// The face of a slide button as Phoebus draws it (SlideButtonRepresentation, a
// ControlsFX ToggleSwitch styled by opibuilder.css): a rounded track filled in
// the widget's off colour while off and in its on colour (shaded from 30 %
// lighter at the top) while on, with a round light-grey thumb as tall as the
// switch at the left while off and at the right while on. The track is
// 2.83 em wide and 1.5 em tall (`.thumb-area` padding 0.75em 1.416661em) at
// JavaFX's default font, about 13.3 px: 38 by 20 pixels.

import type { InertAttrs } from '../writeGate/inert.js';

/** The switch's width and height in pixels. */
export const PHOEBUS_SWITCH_WIDTH = 38;
export const PHOEBUS_SWITCH_HEIGHT = 20;
/** ToggleSwitch's colours where the widget names none (opibuilder.css). */
export const PHOEBUS_SWITCH_OFF = '#f5f5f5';
export const PHOEBUS_SWITCH_ON = '#0b99c9';
/** Phoebus's look of a control that cannot write (`.not_enabled`). */
export const PHOEBUS_NOT_ENABLED_OPACITY = 0.4;

const THUMB_BORDER = '#a5a5a5';
const TRACK_BORDER = 'rgba(160, 160, 160, 0.35)';

export interface PhoebusSwitchProps {
  readonly id: string;
  readonly on: boolean;
  readonly onColor: string | undefined;
  readonly offColor: string | undefined;
  /** Nothing to show and nothing to switch (a channel that is not connected). */
  readonly disabled: boolean;
  /** Shown but not switchable here; a click does nothing. */
  readonly readOnly: boolean;
  readonly attrs: InertAttrs;
  readonly dimmed: boolean;
  readonly onToggle: (checked: boolean) => void;
}

export function PhoebusSwitch({
  id,
  on,
  onColor,
  offColor,
  disabled,
  readOnly,
  attrs,
  dimmed,
  onToggle,
}: PhoebusSwitchProps) {
  const color = on ? (onColor ?? PHOEBUS_SWITCH_ON) : (offColor ?? PHOEBUS_SWITCH_OFF);
  const track = on
    ? `linear-gradient(to bottom, color-mix(in srgb, ${color} 70%, white), ${color})`
    : color;
  return (
    <button
      {...attrs}
      id={id}
      type="button"
      role="switch"
      aria-checked={on}
      aria-readonly={readOnly || undefined}
      disabled={disabled}
      data-phoebus-switch="true"
      onClick={() => {
        if (!readOnly) onToggle(!on);
      }}
      style={{
        position: 'relative',
        flex: 'none',
        width: PHOEBUS_SWITCH_WIDTH,
        height: PHOEBUS_SWITCH_HEIGHT,
        padding: 0,
        border: 'none',
        background: 'none',
        cursor: readOnly || disabled ? 'not-allowed' : 'pointer',
        opacity: dimmed ? PHOEBUS_NOT_ENABLED_OPACITY : undefined,
      }}
    >
      <span
        data-switch-track="true"
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 1,
          bottom: 1,
          borderRadius: (PHOEBUS_SWITCH_HEIGHT - 2) / 2,
          boxSizing: 'border-box',
          border: `1px solid ${TRACK_BORDER}`,
          background: track,
        }}
      />
      <span
        data-switch-thumb="true"
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 0,
          left: on ? PHOEBUS_SWITCH_WIDTH - PHOEBUS_SWITCH_HEIGHT : 0,
          width: PHOEBUS_SWITCH_HEIGHT,
          height: PHOEBUS_SWITCH_HEIGHT,
          borderRadius: '50%',
          boxSizing: 'border-box',
          border: `1px solid ${THUMB_BORDER}`,
          background: 'linear-gradient(to bottom, #f8f8f8, #dedede)',
        }}
      />
    </button>
  );
}
