// A horizontal slider as Phoebus draws a scaled slider (ScaledSliderRepresentation
// over a JavaFX Slider, SliderSkin and its NumberAxis, styled by Modena): a white
// track outlined in the foreground colour and a round thumb, both sized from the
// widget's height (ScaledSliderRepresentation.adjustSizes), at the top of the
// widget; under them, with the scale, the axis of tick marks and labels. The
// track runs from half a thumb in from each side, so the thumb sits fully
// inside the widget at either limit.

import type { ReactNode } from 'react';

/** The sizes of a Phoebus slider of `height` px, in px. */
export interface PhoebusSliderMetrics {
  /** The thumb's width and height. */
  thumb: number;
  /** The track's height. */
  track: number;
  /** The height of the lane the thumb runs in (the taller of thumb and track). */
  lane: number;
  /** The track's and the thumb's top, from the widget's top. */
  trackTop: number;
  thumbTop: number;
  /** The track's corner radius (Modena: 0.25 em). */
  radius: number;
  /** The top of the axis, from the widget's top (2 px under the track). */
  axisTop: number;
  /** The length of a major tick mark (adjustSizes) and of a minor one (Modena's slider axis). */
  majorTick: number;
  minorTick: number;
  /** The gap between a major tick mark and its label (the axis's tick label gap). */
  labelGap: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/**
 * ScaledSliderRepresentation.adjustSizes: the thumb's padding is 0.16 of the
 * height (7.6 to 20 px), the track's 0.1 (3.3 to 13 px), the major tick 0.1
 * (8 to 20 px); a region's size is twice its padding, rounded up to the pixel.
 */
export function phoebusSliderMetrics(height: number): PhoebusSliderMetrics {
  const thumb = Math.ceil(2 * clamp(height * 0.16, 7.6, 20));
  const track = Math.ceil(2 * clamp(height * 0.1, 3.3, 13));
  const lane = Math.max(thumb, track);
  const trackTop = Math.trunc((lane - track) / 2);
  return {
    thumb,
    track,
    lane,
    trackTop,
    thumbTop: Math.trunc((lane - thumb) / 2),
    radius: 3,
    axisTop: trackTop + track + 2,
    majorTick: clamp(height * 0.1, 8, 20),
    minorTick: 3,
    labelGap: 3,
  };
}

/** Modena's focus colour, the ring around a focused thumb. */
const FOCUS_RING = '#039ed3';

export interface PhoebusSliderScaleMarks {
  major: { pos: number; label: string }[];
  minor: number[];
}

export interface PhoebusSliderFaceProps {
  readonly width: number;
  readonly metrics: PhoebusSliderMetrics;
  /** Where the thumb is, 0 at the lower limit to 1 at the upper; null: no thumb (no value). */
  readonly fraction: number | null;
  /** The foreground colour: the track's outline, the thumb's and the scale's ink. */
  readonly ink: string;
  readonly focused: boolean;
  /** The scale's marks along the track, or null for no scale. */
  readonly marks: PhoebusSliderScaleMarks | null;
  readonly fontSize: number;
  readonly fontFamily: string | undefined;
  /** The input that takes the pointer and the keys, laid over the track. */
  readonly children?: ReactNode;
}

export function PhoebusSliderFace({
  width,
  metrics: m,
  fraction,
  ink,
  focused,
  marks,
  fontSize,
  fontFamily,
  children,
}: PhoebusSliderFaceProps) {
  const half = m.thumb / 2;
  const length = Math.max(0, width - m.thumb);
  const line = (x: number, top: number, height: number, key: string) => (
    <span
      key={key}
      style={{ position: 'absolute', left: half + x, top, width: 1, height, backgroundColor: ink }}
    />
  );
  return (
    <>
      <span
        aria-hidden="true"
        data-slider-track="true"
        style={{
          position: 'absolute',
          left: half - m.radius,
          width: length + 2 * m.radius,
          top: m.trackTop,
          height: m.track,
          boxSizing: 'border-box',
          border: `1px solid ${ink}`,
          borderRadius: m.radius,
          background: 'linear-gradient(to bottom, #e8e8e8, #fefefe 30%, #e5e5e5)',
        }}
      />
      {fraction !== null && (
        <span
          aria-hidden="true"
          data-slider-thumb="true"
          style={{
            position: 'absolute',
            left: fraction * length,
            top: m.thumbTop,
            width: m.thumb,
            height: m.thumb,
            boxSizing: 'border-box',
            borderRadius: '50%',
            border: `1px solid ${ink}`,
            background: 'linear-gradient(to bottom, #f8f8f8, #dcdcdc)',
            ...(focused ? { boxShadow: `0 0 0 2px ${FOCUS_RING}` } : {}),
          }}
        />
      )}
      {marks !== null && (
        <span
          aria-hidden="true"
          data-slider-scale="true"
          style={{
            position: 'absolute',
            left: 0,
            top: m.axisTop,
            width,
            color: ink,
            fontSize,
            fontFamily,
            lineHeight: 1,
          }}
        >
          {marks.minor.map((x, i) => line(x, 1, m.minorTick, `minor-${i}`))}
          {marks.major.map(({ pos, label }, i) => (
            <span key={`major-${i}`}>
              {line(pos, 0, m.majorTick, `mark-${i}`)}
              <span
                style={{
                  position: 'absolute',
                  left: half + pos,
                  top: m.majorTick + m.labelGap,
                  transform: 'translateX(-50%)',
                  whiteSpace: 'nowrap',
                }}
              >
                {label}
              </span>
            </span>
          ))}
        </span>
      )}
      {children}
    </>
  );
}
