// LEDs drawn as Phoebus draws them (BaseLEDRepresentation, ByteMonitorRepresentation,
// BoolButtonRepresentation): an ellipse filling its box, or a rectangle with `square`,
// filled flat in the state colour and outlined just inside its edge. A label over an
// LED is centred in the widget's text colour, which turns black or white where it is
// about as bright as the fill (org.phoebus.ui.javafx.Brightness).

import { Fragment } from 'react';
import type { CSSProperties } from 'react';

/** The width of Phoebus's LED outline (`.led`), drawn inside the shape. */
export const LED_LINE_WIDTH = 2.345;
/** Phoebus's LED outline colour where the widget names none. */
export const LED_LINE_COLOR = 'rgba(50, 50, 50, 0.7)';
/** The outline of an LED with no state: unfilled, never a state's colour. */
export const LED_NO_STATE_BORDER = '1px solid var(--cds-border-subtle, #8d8d8d)';
/** The text colour Phoebus gives an LED label where the widget names none (Text). */
export const LED_TEXT_COLOR = '#000000';

const BRIGHT_THRESHOLD = 410;
const SIMILARITY_THRESHOLD = 350;

/**
 * A literal colour's red, green and blue, each 0 to 1: `#rgb`, `#rgba`, `#rrggbb`,
 * `#rrggbbaa`, `rgb()` or `rgba()`. Anything else (a colour role's `var()`) has none.
 */
export function rgbOf(color: string): [number, number, number] | undefined {
  const c = color.trim();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(c);
  if (hex) {
    const d = hex[1]!;
    const long = d.length <= 4 ? [...d].map((x) => x + x).join('') : d;
    return [0, 2, 4].map((i) => parseInt(long.slice(i, i + 2), 16) / 255) as [
      number,
      number,
      number,
    ];
  }
  const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(c);
  if (fn)
    return [fn[1], fn[2], fn[3]].map((x) => Math.min(255, Number(x)) / 255) as [
      number,
      number,
      number,
    ];
  return undefined;
}

/** Phoebus's weighed brightness of a colour (0 to 1000), or undefined for a non-literal one. */
function brightness(color: string): number | undefined {
  const rgb = rgbOf(color);
  return rgb && rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114;
}

/**
 * The colour of a label on an LED filled with `fill`: `text`, unless the two are
 * about as bright; then black on a bright LED and white on a dark one.
 */
export function ledTextColor(text: string, fill: string): string {
  const t = brightness(text);
  const f = brightness(fill);
  if (t === undefined || f === undefined || Math.abs(t - f) >= SIMILARITY_THRESHOLD) return text;
  return f > BRIGHT_THRESHOLD ? '#000000' : '#ffffff';
}

/** The box of one LED: its shape filled with `fill` and outlined in `line`. */
export function ledShapeStyle(
  width: number,
  height: number,
  square: boolean,
  fill: string,
  line: string | undefined
): CSSProperties {
  return {
    position: 'relative',
    width,
    height,
    boxSizing: 'border-box',
    borderRadius: square ? 0 : '50%',
    backgroundColor: fill,
    border: `${LED_LINE_WIDTH}px solid ${line ?? LED_LINE_COLOR}`,
  };
}

/** The box of one LED with no state: its shape, unfilled. */
export function ledNoStateStyle(width: number, height: number, square: boolean): CSSProperties {
  return {
    position: 'relative',
    width,
    height,
    boxSizing: 'border-box',
    borderRadius: square ? 0 : '50%',
    backgroundColor: 'transparent',
    border: LED_NO_STATE_BORDER,
  };
}

/**
 * The text over an LED: centred, wrapped at words and cut where it does not fit,
 * on a box 2 px larger than the LED each way (Phoebus's `.led_label` padding).
 */
export function LedLabel({
  text,
  color,
  fontSize,
}: {
  text: string;
  color: string;
  fontSize: number | undefined;
}) {
  const inset = -(LED_LINE_WIDTH + 2);
  return (
    <span
      className="carbon-led-label"
      style={{
        position: 'absolute',
        inset,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        overflow: 'hidden',
        whiteSpace: 'normal',
        color,
        fontSize,
        lineHeight: 1.15,
        pointerEvents: 'none',
      }}
    >
      {text}
    </span>
  );
}

/**
 * The off and on labels of an LED or a state button: the channel's two enum
 * labels with `labelsFromPV` (Phoebus takes them only when there are exactly
 * two), else `offLabel` and `onLabel`.
 */
export function stateLabels(
  props: Readonly<Record<string, unknown>>,
  choices: readonly string[] | undefined
): [off: string | undefined, on: string | undefined] {
  if (props.labelsFromPV === true && choices?.length === 2) return [choices[0], choices[1]];
  return [
    typeof props.offLabel === 'string' ? props.offLabel : undefined,
    typeof props.onLabel === 'string' ? props.onLabel : undefined,
  ];
}

/** The gap between a round byte-monitor LED and its label. */
const BYTE_LABEL_GAP = 4;

/**
 * A byte monitor's LEDs as Phoebus lays them out: `count` cells sharing the
 * box's width in a row (`horizontal`), else its height in a column, edge to
 * edge. A square LED fills its cell; a round one is a circle as wide as a
 * cell of the row (as tall as one of the column) at the cell's start. A label
 * sits inside a square LED (turned to read upwards in a row) and beside a round
 * one (below it, read upwards, in a row; right of it in a column).
 */
export function PhoebusByteLeds({
  width,
  height,
  count,
  colors,
  square,
  horizontal,
  labels,
  foreground,
  fontSize,
}: {
  width: number;
  height: number;
  count: number;
  /** The fill of each LED in drawing order; undefined: no state, unfilled LEDs. */
  colors: readonly string[] | undefined;
  square: boolean;
  horizontal: boolean;
  /** The label of each LED in drawing order ('' for none). */
  labels: readonly string[];
  foreground: string;
  fontSize: number | undefined;
}) {
  const cellW = horizontal ? width / count : width;
  const cellH = horizontal ? height : height / count;
  const diameter = horizontal ? cellW : cellH;
  return (
    <>
      {Array.from({ length: count }, (_, i) => {
        const x = horizontal ? i * cellW : 0;
        const y = horizontal ? 0 : i * cellH;
        const fill = colors?.[i];
        const w = square ? cellW : diameter;
        const h = square ? cellH : diameter;
        const shape =
          fill === undefined
            ? ledNoStateStyle(w, h, square)
            : ledShapeStyle(w, h, square, fill, undefined);
        const label = labels[i] ?? '';
        return (
          <Fragment key={i}>
            <div
              data-led-shape={square ? 'square' : 'round'}
              style={{ ...shape, position: 'absolute', left: x, top: y }}
            />
            {label !== '' && (
              <ByteLabel
                text={label}
                color={square && fill !== undefined ? ledTextColor(foreground, fill) : foreground}
                fontSize={fontSize}
                box={byteLabelBox(x, y, cellW, cellH, diameter, square, horizontal)}
              />
            )}
          </Fragment>
        );
      })}
    </>
  );
}

interface LabelBox {
  left: number;
  top: number;
  width: number;
  height: number;
  /** Turned a quarter left about its top left corner, then moved by `shift` along its own x. */
  turned: boolean;
  shift: number;
  justify: 'center' | 'flex-start' | 'flex-end';
}

/** Where ByteMonitorRepresentation puts the label of the LED in the cell at (x, y). */
function byteLabelBox(
  x: number,
  y: number,
  cellW: number,
  cellH: number,
  diameter: number,
  square: boolean,
  horizontal: boolean
): LabelBox {
  if (square) {
    return horizontal
      ? {
          left: x,
          top: y,
          width: cellH,
          height: cellW,
          turned: true,
          shift: -cellH,
          justify: 'center',
        }
      : {
          left: x,
          top: y,
          width: cellW,
          height: cellH,
          turned: false,
          shift: 0,
          justify: 'center',
        };
  }
  const room = (horizontal ? cellH : cellW) - diameter - BYTE_LABEL_GAP;
  return horizontal
    ? {
        left: x,
        top: y + cellH,
        width: room,
        height: cellW,
        turned: true,
        shift: 0,
        justify: 'flex-end',
      }
    : {
        left: x + diameter + BYTE_LABEL_GAP,
        top: y,
        width: room,
        height: cellH,
        turned: false,
        shift: 0,
        justify: 'flex-start',
      };
}

function ByteLabel({
  text,
  color,
  fontSize,
  box,
}: {
  text: string;
  color: string;
  fontSize: number | undefined;
  box: LabelBox;
}) {
  if (box.width <= 0 || box.height <= 0) return null;
  return (
    <span
      className="carbon-led-label"
      style={{
        position: 'absolute',
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        transformOrigin: '0 0',
        transform: box.turned ? `rotate(-90deg) translateX(${box.shift}px)` : undefined,
        display: 'flex',
        alignItems: 'center',
        justifyContent: box.justify,
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        color,
        fontSize,
        pointerEvents: 'none',
      }}
    >
      {text}
    </span>
  );
}
