// JavaFX's CSS colour functions, for drawing a converted Phoebus control the
// way its JavaFX skin (modena.css) shades it from one base colour.

/** Red, green and blue from 0 to 1, and the opacity. */
type Rgba = readonly [r: number, g: number, b: number, a: number];

/** A CSS colour in #rgb, #rrggbb, #rrggbbaa, rgb() or rgba(); undefined for anything else. */
function parseColour(css: string): Rgba | undefined {
  const text = css.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(text)?.[1];
  if (hex !== undefined) {
    const full = hex.length === 3 ? [...hex].map((d) => d + d).join('') : hex;
    const byte = (i: number) => parseInt(full.slice(2 * i, 2 * i + 2), 16) / 255;
    return [byte(0), byte(1), byte(2), full.length === 8 ? byte(3) : 1];
  }
  const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i.exec(
    text
  );
  if (fn === null) return undefined;
  const alpha = fn[4] === undefined ? 1 : fn[4].endsWith('%') ? parseFloat(fn[4]) / 100 : +fn[4];
  return [+fn[1] / 255, +fn[2] / 255, +fn[3] / 255, alpha];
}

function css([r, g, b, a]: Rgba): string {
  const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  return a >= 1
    ? `rgb(${byte(r)}, ${byte(g)}, ${byte(b)})`
    : `rgba(${byte(r)}, ${byte(g)}, ${byte(b)}, ${a})`;
}

/** Utils.calculateBrightness: the perceived brightness from 0 to 1. */
function brightness([r, g, b]: Rgba): number {
  return 0.3 * r + 0.59 * g + 0.11 * b;
}

/**
 * Utils.deriveColor, CSS derive(colour, percent): lighter for a positive
 * percent (towards white, less saturated), darker for a negative one, with
 * JavaFX's contrast adjustment by the colour's brightness.
 */
function derive(colour: Rgba, percent: number): Rgba {
  const base = brightness(colour);
  let amount = percent / 100;
  if (amount > 0) {
    amount *=
      base > 0.85
        ? 1.6
        : base > 0.6
          ? 1
          : base > 0.5
            ? 0.9
            : base > 0.4
              ? 0.8
              : base > 0.3
                ? 0.7
                : 0.6;
  } else if (base < 0.2) {
    amount *= 0.6;
  }
  amount = Math.min(1, Math.max(-1, amount));
  const [r, g, b, a] = colour;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let value = max;
  let saturation = max === 0 ? 0 : (max - min) / max;
  let hue = 0;
  if (saturation > 0) {
    const d = max - min;
    hue = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d;
    hue = (((hue * 60) % 360) + 360) % 360;
  }
  if (amount > 0) {
    saturation *= 1 - amount;
    value += (1 - value) * amount;
  } else {
    value *= amount + 1;
  }
  // Color.hsb with the hue in whole degrees, as deriveColor passes it.
  const h = (Math.trunc(hue) / 60) % 6;
  const f = h - Math.floor(h);
  const p = value * (1 - saturation);
  const q = value * (1 - saturation * f);
  const t = value * (1 - saturation * (1 - f));
  const rgb: [number, number, number][] = [
    [value, t, p],
    [q, value, p],
    [p, value, t],
    [p, q, value],
    [t, p, value],
    [value, p, q],
  ];
  const [r2, g2, b2] = saturation === 0 ? [value, value, value] : rgb[Math.floor(h)];
  return [r2, g2, b2, a];
}

/**
 * The face of a JavaFX button of base colour `base` (modena.css's .button with
 * -fx-base set to it, as JFXUtil.shadedStyle sets it for Phoebus's buttons): an
 * edge 1 px wide of -fx-outer-border, derive(base, -23%), corners rounded 3 px,
 * and the body -fx-body-color, a vertical gradient from derive(base, 8%), or
 * 10% for a base brighter than 80 % (its ladder), down to derive(base, -8%).
 * Undefined for a colour that is not #hex, rgb() or rgba().
 */
export function javafxButtonFace(
  base: string
): { edge: string; body: string; radius: number } | undefined {
  const colour = parseColour(base);
  if (colour === undefined) return undefined;
  const lit = brightness(colour);
  // ladder(-fx-color, derive(8%) 75%, derive(10%) 80%); between the stops the
  // percent is interpolated, where JavaFX interpolates the two colours.
  const top = lit <= 0.75 ? 8 : lit >= 0.8 ? 10 : 8 + ((lit - 0.75) / 0.05) * 2;
  return {
    edge: css(derive(colour, -23)),
    body: `linear-gradient(to bottom, ${css(derive(colour, top))}, ${css(derive(colour, -8))})`,
    radius: 3,
  };
}
