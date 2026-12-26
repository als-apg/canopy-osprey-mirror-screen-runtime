// Qt's colour arithmetic, shared by every widget that shades an authored
// colour the way caQtDM does: QColor::lighter / darker on a parsed colour.

/** A colour's red, green and blue channels, each 0..255. */
export type Rgb = readonly [number, number, number];

/** A `#rgb`, `#rrggbb`, `rgb(…)` or `rgba(…)` colour's channels; null for any other form. */
export function parseRgbColor(css: string): Rgb | null {
  const s = css.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hex) {
    let h = hex[1]!;
    if (h.length === 3) h = [...h].map((c) => c + c).join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const fn = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*[\d.]+\s*)?\)$/i.exec(s);
  if (fn) {
    const c = [Number(fn[1]), Number(fn[2]), Number(fn[3])] as const;
    return c.every((v) => v <= 255) ? c : null;
  }
  return null;
}

/**
 * `rgb` with its HSV value scaled by `factor`/100, as Qt's QColor::lighter
 * (factor above 100) and darker (100² / factor) do: the value is an integer
 * 0..255, and a value lightened past 255 is held there and the excess taken
 * from the saturation. The hue is kept: each channel keeps its place between
 * the colour's minimum and maximum.
 */
export function qtShade([r, g, b]: Rgb, lighter: boolean, factor: number): Rgb {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let s = max === 0 ? 0 : Math.round(((max - min) / max) * 255);
  let v = lighter ? Math.floor((max * factor) / 100) : Math.floor((max * 100) / factor);
  if (v > 255) {
    s = Math.max(0, s - (v - 255));
    v = 255;
  }
  const channel = (c: number) =>
    max === min ? v : Math.round(v * (1 - (s / 255) * ((max - c) / (max - min))));
  return [channel(r), channel(g), channel(b)];
}

/** `rgb` as CSS: `rgb(r, g, b)`, or `rgba(r, g, b, a)` when `alpha` is below 1. */
export function rgbCss([r, g, b]: Rgb, alpha = 1): string {
  return alpha === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * The CSS colour `color` as QColor::lighter (`lighter`) or darker by `factor`
 * makes it ({@link qtShade}); a colour this cannot read (a theme variable) is
 * mixed toward white or black by the same amount.
 */
export function shadeColor(color: string, lighter: boolean, factor: number): string {
  const rgb = parseRgbColor(color);
  if (rgb !== null) return rgbCss(qtShade(rgb, lighter, factor));
  const kept = Number((10000 / factor).toPrecision(6));
  return `color-mix(in srgb, ${color} ${kept}%, ${lighter ? 'white' : 'black'})`;
}
