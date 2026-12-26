// caLinearGauge: a tank with `scaleDivisions`.

import { useId } from 'react';
import { usePV } from '@slaclab/canopy-react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { useRenderProfile } from '../renderMode.js';
import { textFace } from '../shared/textFace.js';
import { gaugeNumberText } from './pvText.js';
import { resolveZones, zoneMode } from './zones.js';
import { styleProp } from '../shared/styleProp.js';
import { noState, noStateAttr, askedAlarmFrame } from './widgetCommon.js';
import {
  levelRange,
  levelFraction,
  divisionTicks,
  minorTicks,
  stepCount,
  labelBox,
  cueInk,
  CueBox,
  svgSigned,
  labelStride,
  LABEL_FLOOR_PX,
  meterRound,
  QT_POINT_PX,
  GAUGE_REFERENCE_FILL,
} from './gaugeParts.js';
import { tankFillMode, tankFillStart } from './tankFill.js';

/**
 * "REF" in pixel capitals, six rows high. At 12 px or less a face's 1 px
 * strokes fall between pixels and antialias to pink (246,127,127 on
 * #efefef, 2.3:1); whole pixels on the grid draw it in solid red (ND-64).
 */
const REF_PIXELS = [
  '###..####.####',
  '#..#.#....#...',
  '###..###..###.',
  '#.#..#....#...',
  '#..#.#....#...',
  '#..#.####.#...',
];

/** REF_PIXELS' lit pixels from (x, y), each grown by `grow` on every side, as a path. */
function refPixelPath(x: number, y: number, grow = 0): string {
  const s = 1 + 2 * grow;
  let d = '';
  REF_PIXELS.forEach((row, r) => {
    for (let c = 0; c < row.length; c += 1)
      if (row[c] === '#') d += `M${x + c - grow} ${y + r - grow}h${s}v${s}h-${s}z`;
  });
  return d;
}

/**
 * The pieces of ticks the cut round pixel REF (`cell`, its top-left pixel)
 * leaves apart from the bar and shorter than 3 px, as rects for the mask's
 * holes: such a piece floats beside a glyph and reads as part of it. A tick
 * line covers the pixels it touches across (two when it lies on a pixel
 * edge); a pixel along it stays while one of those is outside every hole.
 */
export function refCutStubs(
  lines: readonly { x1: number; y1: number; x2: number; y2: number }[],
  cell: readonly [number, number],
  horizontal: boolean
): { x: number; y: number; width: number; height: number }[] {
  const holes = new Set<string>();
  REF_PIXELS.forEach((row, r) => {
    for (let c = 0; c < row.length; c += 1)
      if (row[c] === '#')
        for (let i = -1; i <= 1; i += 1)
          for (let j = -1; j <= 1; j += 1) holes.add(`${cell[0] + c + i},${cell[1] + r + j}`);
  });
  const stubs: { x: number; y: number; width: number; height: number }[] = [];
  for (const l of lines) {
    // A horizontal gauge's ticks run down the y axis, a vertical one's along x.
    const [a, s1, s2] = horizontal ? [l.x1, l.y1, l.y2] : [l.y1, l.x1, l.x2];
    const a0 = Math.floor(a - 0.5);
    const a1 = Math.ceil(a + 0.5) - 1;
    const lo = Math.floor(Math.min(s1, s2));
    const hi = Math.ceil(Math.max(s1, s2)) - 1;
    // (x1, y1) is the end on the bar's edge (tick()).
    const edge = s1 > s2 ? hi : lo;
    const kept = (m: number) => {
      for (let k = a0; k <= a1; k += 1)
        if (!holes.has(horizontal ? `${k},${m}` : `${m},${k}`)) return true;
      return false;
    };
    let start = lo;
    for (let m = lo; m <= hi + 1; m += 1) {
      if (m <= hi && kept(m)) continue;
      const len = m - start;
      if (len > 0 && len < 3 && !(start <= edge && edge < m))
        stubs.push(
          horizontal
            ? { x: a0, y: start, width: a1 - a0 + 1, height: len }
            : { x: start, y: a0, width: len, height: a1 - a0 + 1 }
        );
      start = m + 1;
    }
  }
  return stubs;
}

/** caLinearGauge's value marker: QColor(Qt::darkBlue) at alpha 100 (cagauge.cpp:343-351). */
const LINEAR_VALUE_FILL = 'rgba(0, 0, 128, 0.392)';

/** Qt's default palette Window: what caLinearGauge paints outside its fill (cagauge.cpp:212-249). */
const QT_WINDOW = '#efefef';

/** caLinearGauge's default font: Arial 10 pt (cagauge.cpp:51-59). */
const LINEAR_FONT_PX = 10 * QT_POINT_PX;

/**
 * caLinearGauge (a tank with `scaleDivisions`), drawn as cagauge.cpp:62-420
 * draws it: a window 100 units along the bar, plus a label's size shared out
 * at the ends, stretched over the box.
 *
 * - Horizontal: 28 units across, the labels in 0..8 (bottom-aligned), the
 *   tick marks pointing up from the bar's top edge at 16 (major 8 units, minor
 *   4), the bar in 16..26. Without a scale the bar takes 0..26.
 * - Vertical: 32 units across from −2, the bar in 0..10 on the left, the tick
 *   marks pointing right from 10 to 18, the labels right-aligned in 18..30,
 *   the maximum at the top. Without a scale the bar takes 0..30.
 *
 * The bar is square, coloured whole by `zones` (`bands`, `blend`, or the
 * value's zone; `fillColor` without zones) and outlined in
 * `barOutlineColor`; outside the filled run (`fillMode` minimum, zero or
 * reference) it is `emptyColor`, else Qt's window grey, outlined too. With
 * `fillMode` whole the value is a translucent dark-blue triangle on the bar.
 * `showReferenceMarker` draws a translucent red triangle at `reference` in
 * the tick marks, labelled REF. Every major tick is labelled: the font
 * (`fontSize`, else 10 pt) shrinks until the longest label fits its share of
 * the bar and its band, never below the 8 px floor (ND-64), where labels that
 * still collide are drawn at every k-th tick (labelStride).
 *
 * A lost channel is the gauge's not-connected look: the bar white, no fill
 * run and no marker, under the viewer's disconnected cue.
 */
export function LinearGauge({ layout, props, isEditing }: WidgetRendererProps) {
  const pv = usePV(props.pvName as string | undefined);
  const profile = useRenderProfile();
  const nostate = noState(props.pvName, pv, isEditing);
  const { min, max } = levelRange(props, pv);
  const horizontal = props.orientation === 'horizontal';
  const log = props.logScale === true;
  const mode = tankFillMode(props);
  const value = pv.connected && typeof pv.value === 'number' ? pv.value : undefined;
  const scaled = props.scaleVisible !== false;
  const W = layout.width;
  const H = layout.height;
  const fg = styleProp(props.foregroundColor) ?? 'var(--cds-text-primary, #161616)';
  const outline = styleProp(props.barOutlineColor);
  const steps = stepCount(props.scaleDivisions) ?? 5;
  const ticks = divisionTicks(min, max, steps);
  const minors = minorTicks(ticks, stepCount(props.scaleMinorDivisions) ?? 1);
  const texts = ticks.map((t) => gaugeNumberText(t, props, pv.precision));
  const uiFont =
    typeof props.fontSize === 'number' && props.fontSize > 0 ? props.fontSize : LINEAR_FONT_PX;
  const widthAt = (text: string, font: number) => labelBox(text, font, 0, 0).w;
  const longest = texts.reduce((a, t) => (widthAt(t, uiFont) > widthAt(a, uiFont) ? t : a), '');

  // The window (paintEvent, cagauge.cpp:96-127): the long axis is 100 units
  // plus the longest label's width (horizontal) or a line (vertical), half at
  // each end; without a scale 10.
  const pad = !scaled
    ? 10
    : horizontal
      ? widthAt(longest, uiFont) + 2
      : Math.ceil(uiFont * 1.2) + 2;
  const ux0 = horizontal ? W / (100 + pad) : W / 32;
  const uy0 = horizontal ? H / 28 : H / (100 + pad);
  // The unit across the bar, and the window's offset down (horizontal): set
  // once the labels' font is known, where the labels need more than their
  // band (below).
  let ux = ux0;
  let uy = uy0;
  let offY = 0;
  const X = (v: number) => meterRound(horizontal ? (v + pad / 2) * ux : (v + 2) * ux);
  const Y = (v: number) => meterRound(horizontal ? offY + v * uy : (v + pad / 2) * uy);
  // The bar's edge the scale stands on, and the bar's depth (configure, cagauge.cpp:62-90).
  const scalePos = horizontal ? (scaled ? 16 : 0) : scaled ? 10 : 30;
  const barDepth = horizontal ? 26 - scalePos : scalePos;
  /** The window point at fraction `f` along the bar, `across` units across it. */
  const at = (f: number, across: number): [number, number] =>
    horizontal ? [X(100 * f), Y(across)] : [X(across), Y(100 * (1 - f))];
  /** The bar's rectangle from fraction `f0` to `f1`, in px. */
  const run = (f0: number, f1: number) => {
    const [ax, ay] = horizontal ? at(f0, scalePos) : at(f1, 0);
    const [bx, by] = horizontal ? at(f1, scalePos + barDepth) : at(f0, barDepth);
    return { x: ax, y: ay, width: meterRound(bx - ax), height: meterRound(by - ay) };
  };
  const frac = (v: number) => levelFraction(v, min, max, log);

  // drawColorBar: the whole bar in the zone colours, then the parts outside
  // the filled run in the window colour; a lost channel's bar is white.
  const zones =
    zoneMode(props) === 'none'
      ? undefined
      : resolveZones(props, { min, max }, pv.alarmLimits, profile.alarmPalette);
  // GRADIENT is one rect under a QLinearGradient through the stops
  // (cagauge.cpp:146-167): an SVG linearGradient along the bar, min to max.
  const gradientId = `gauge-blend-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const refCutId = `gauge-ref-cut-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const blend =
    !nostate && zones?.mode === 'blend'
      ? zones.gradientStops.map((s) => ({ offset: frac(s.at), color: s.color }))
      : undefined;
  const pieces: { f0: number; f1: number; color: string }[] = [];
  if (nostate) {
    pieces.push({ f0: 0, f1: 1, color: '#ffffff' });
  } else if (zones?.mode === 'bands') {
    for (const s of zones.segments)
      pieces.push({ f0: frac(s.from), f1: frac(s.to), color: s.color });
  } else if (blend !== undefined) {
    pieces.push({ f0: 0, f1: 1, color: `url(#${gradientId})` });
  } else {
    const color = zones?.colorFor(value) ?? styleProp(props.fillColor) ?? '#0000ff';
    pieces.push({ f0: 0, f1: 1, color });
  }
  const fraction = frac(value ?? min);
  const empties: [number, number][] = [];
  if (!nostate && mode !== 'whole') {
    const start = tankFillStart(mode, props, min, max, log);
    const lo = Math.min(start, fraction);
    const hi = Math.max(start, fraction);
    if (lo > 0) empties.push([0, lo]);
    if (hi < 1) empties.push([hi, 1]);
  }
  const empty = styleProp(props.emptyColor) ?? QT_WINDOW;

  // A horizontal label stands above the marks; a vertical one is
  // right-aligned at the box's right edge (cagauge.cpp:398-420).
  const labelAt = (t: number): [number, number] =>
    horizontal ? at(frac(t), 8) : [W, at(frac(t), 30)[1]];
  const labels = ticks.map((t, i) => ({ t, text: texts[i]! }));
  /**
   * Every k-th label is drawn where the labels in `font` would collide or
   * stand closer than a quarter em (labelStride): caQtDM shrinks each label
   * into its own share of the bar (cagauge.cpp:403-421), so neighbours never
   * touch.
   */
  const strideAt = (font: number) =>
    labelStride(
      labels.map((l) => {
        const [x, y] = labelAt(l.t);
        return labelBox(
          l.text,
          font,
          horizontal ? x : x - widthAt(l.text, font) / 2,
          horizontal ? y - font / 2 : y
        );
      }),
      0.15
    );
  // drawLabels: the font shrinks a pixel at a time until the longest label
  // fits its share of the bar and its band (cagauge.cpp:354-398), and, where
  // caQtDM would overprint its neighbours, until none collide (never below
  // the floor; only labels that still collide there are left out, ND-64).
  const share = horizontal ? W / ticks.length : H / ticks.length;
  const band = horizontal ? 8 * uy0 : 12 * ux0;
  let font = Math.max(LABEL_FLOOR_PX, uiFont);
  while (
    font - 1 >= LABEL_FLOOR_PX &&
    (horizontal
      ? widthAt(longest, font) > share || font * 1.2 > band
      : font * 1.2 > share || widthAt(longest, font) > band)
  ) {
    font -= 1;
  }
  while (font - 1 >= LABEL_FLOOR_PX && strideAt(font) > 1) font -= 1;
  const stride = strideAt(font);
  // The labels keep a band of their own clear of the marks (configure,
  // cagauge.cpp:62-92). Where the 8 px floor leaves the longest label wider
  // (vertical) or taller (horizontal) than that band, the bar and the marks
  // give up the room across, so no label meets a tick and nothing leaves the
  // box (ND-64).
  if (scaled && !horizontal) {
    const need = widthAt(longest, font);
    if (need > 12 * ux0) ux = Math.max(0, (W - need - 1) / 20);
  }
  // A label's line box (ascent and descent, 1.2 em at most) is what must
  // stand above the marks.
  const line = font * 1.2;
  if (scaled && horizontal && line > 8 * uy0) {
    uy = Math.max(0, (H - line) / 20);
    offY = line - 8 * uy;
  }

  /** A tick mark at fraction `f`, `length` units from the bar's scale edge. */
  const tick = (f: number, length: number) => {
    const [x1, y1] = at(f, scalePos);
    const [x2, y2] = at(f, horizontal ? scalePos - length : scalePos + length);
    return { x1, y1, x2, y2 };
  };
  const reference =
    scaled && props.showReferenceMarker === true && typeof props.reference === 'number'
      ? frac(props.reference)
      : undefined;
  /** A polygon from window points, each an offset along and across the bar from (`f`, `across`). */
  const triangle = (f: number, across: number, offsets: readonly [number, number][]) => {
    const base = horizontal ? 100 * f : 100 * (1 - f);
    return offsets
      .map(([d, c]) =>
        horizontal ? `${X(base + d)},${Y(across + c)}` : `${X(across + c)},${Y(base + d)}`
      )
      .join(' ');
  };
  // drawMarker (cagauge.cpp:299-352): the value's apex on the scale edge,
  // 8 units into the bar (three quarters of it without a scale), 8 wide; the
  // reference's apex there too, 4 units into the ticks, 4 wide.
  const markerDepth = scaled ? 8 : Math.floor((barDepth * 3) / 4);
  const refFont = Math.max(LABEL_FLOOR_PX, 3 * QT_POINT_PX * (horizontal ? uy : ux));
  // REF's baseline: 5 units above the scale edge (cagauge.cpp:299-323), just
  // under the labels' band (0..8 units, AlignBottom, cagauge.cpp:354-397),
  // where caQtDM's 3 pt capitals (about 4 px on a 30 px gauge) stay clear of
  // the labels. Floored at 8 px (ND-64) they would rise into the band: the
  // baseline goes down until their top (0.73 em) is a pixel below it, never
  // past the bar's edge.
  const refBaseline = (f: number) =>
    horizontal
      ? Math.min(
          Y(scalePos),
          Math.max(Y(scalePos - 5), scaled ? Y(8) + 1 + Math.ceil(0.73 * refFont) : -Infinity)
        )
      : Y(100 * (1 - f) + 1.5);
  // REF and its marker never overprint. caQtDM's baseline stands a unit above
  // the marker's top (cagauge.cpp:316-318); where the floor above leaves no
  // clear pixel there, REF stands beside the marker instead: a clear pixel
  // past its stroke, or before it where REF would leave the widget. A
  // vertical gauge's REF stands past the marker's base (cagauge.cpp:337-339),
  // a clear pixel from its stroke (ND-64).
  const refAt = (f: number): [number, number] => {
    const y = refBaseline(f);
    if (!horizontal) return [Math.max(X(scalePos + 5), Math.ceil(X(scalePos + 4) + 1.5)), y];
    if (y <= Y(scalePos - 4) - 1.5) return [X(100 * f - 4), y];
    const w = widthAt('REF', meterRound(refFont));
    const after = Math.ceil(X(100 * f + 2) + 1.5);
    return [after + w <= W ? after : Math.floor(X(100 * f - 2) - 1.5 - w), y];
  };
  // At 12 px or less REF is drawn in pixel capitals (REF_PIXELS): their top
  // where the text's capitals would stand (0.73 em above the baseline), on
  // the pixel grid; on a horizontal gauge never lower than a clear pixel
  // above the bar's edge line (its 1 px stroke at Y(scalePos)).
  const refPixels = meterRound(refFont) <= 12;
  const refCell = (f: number): [number, number] => {
    const [x, y] = refAt(f);
    const top = Math.ceil(y - 0.73 * meterRound(refFont));
    const rows = REF_PIXELS.length;
    return [
      Math.round(x),
      horizontal ? Math.min(top, Math.floor(Y(scalePos) - 0.5) - 1 - rows) : top,
    ];
  };

  // The cue box (CueBox): one clear pixel round the bar, the marks, the
  // labels (a vertical gauge's stand right-aligned on the box's edge,
  // cagauge.cpp:398-420) and the reference. A background or an alarm frame
  // fills the box.
  const ink = cueInk();
  if (
    styleProp(props.backgroundColor) !== undefined ||
    askedAlarmFrame(props, pv.severity, profile).borderWidth !== undefined
  ) {
    // A fill to the box's edge: the cue on the box's outermost pixel.
    ink.shape(2, 2, W - 2, H - 2);
  } else {
    const bar = run(0, 1);
    ink.shape(bar.x - 1, bar.y - 1, bar.x + bar.width + 1, bar.y + bar.height + 1);
    if (scaled) {
      for (const f of [0, 1]) {
        const t = tick(f, 8);
        ink.shape(
          Math.min(t.x1, t.x2),
          Math.min(t.y1, t.y2),
          Math.max(t.x1, t.x2),
          Math.max(t.y1, t.y2)
        );
      }
      labels.forEach((l, i) => {
        if (i % stride !== 0) return;
        const [x, y] = labelAt(l.t);
        const lw = widthAt(l.text, font);
        if (horizontal) ink.text(x - lw / 2, y - line, x + lw / 2, y);
        else ink.text(x - lw, y - 0.6 * font, x, y + 0.6 * font);
      });
    }
    if (reference !== undefined) {
      const [rx, ry] = refAt(reference);
      ink.text(rx, ry - refFont, rx + widthAt('REF', refFont), ry + 0.25 * refFont);
    }
  }

  return (
    <div
      className="carbon-pv-tank carbon-pv-tank--gauge"
      {...noStateAttr(nostate)}
      style={{
        width: W,
        height: H,
        position: 'relative',
        backgroundColor: styleProp(props.backgroundColor) ?? 'transparent',
        ...askedAlarmFrame(props, pv.severity, profile),
      }}
    >
      <svg
        width={W}
        height={H}
        aria-label="gauge"
        style={{ display: 'block', overflow: 'visible' }}
      >
        {blend !== undefined && (
          <defs>
            <linearGradient
              id={gradientId}
              x1={0}
              y1={horizontal ? 0 : 1}
              x2={horizontal ? 1 : 0}
              y2={0}
            >
              {blend.map((s, i) => (
                <stop key={i} offset={s.offset} stopColor={s.color} />
              ))}
            </linearGradient>
          </defs>
        )}
        {pieces.map((p, i) =>
          p.f1 > p.f0 ? (
            <rect key={i} className="carbon-pv-tank__fill" {...run(p.f0, p.f1)} fill={p.color} />
          ) : null
        )}
        {empties.map(([f0, f1]) => (
          <rect
            key={`empty-${f0}`}
            className="carbon-pv-tank__empty"
            {...run(f0, f1)}
            fill={empty}
            stroke={outline ?? 'none'}
            strokeWidth={1}
          />
        ))}
        {outline !== undefined && (
          <rect
            className="carbon-pv-tank__outline"
            {...run(0, 1)}
            fill="none"
            stroke={outline}
            strokeWidth={1}
          />
        )}
        {reference !== undefined && (
          // caQtDM draws REF in Qt::red after the ticks (cagauge.cpp:306-308,
          // 323), so they run through it. The ticks are cut a clear pixel
          // round its glyphs, a mask, so no colour is assumed behind them:
          // round each pixel capital, or round the text's antialiased edge
          // above 12 px (ND-64).
          <defs>
            <mask
              id={refCutId}
              maskUnits="userSpaceOnUse"
              x={-W}
              y={-H}
              width={3 * W}
              height={3 * H}
            >
              <rect x={-W} y={-H} width={3 * W} height={3 * H} fill="#ffffff" />
              {refPixels ? (
                <path
                  d={refPixelPath(...refCell(reference), 1)}
                  fill="#000000"
                  shapeRendering="crispEdges"
                />
              ) : (
                <text
                  x={refAt(reference)[0]}
                  y={refAt(reference)[1]}
                  fontSize={meterRound(refFont)}
                  fontWeight="bold"
                  fill="#000000"
                  stroke="#000000"
                  strokeWidth={4}
                >
                  REF
                </text>
              )}
              {refPixels &&
                refCutStubs(
                  [...ticks.map((t) => tick(frac(t), 8)), ...minors.map((t) => tick(frac(t), 4))],
                  refCell(reference),
                  horizontal
                ).map((r) => (
                  <rect
                    key={`stub-${r.x}-${r.y}`}
                    {...r}
                    fill="#000000"
                    shapeRendering="crispEdges"
                  />
                ))}
            </mask>
          </defs>
        )}
        <g
          className="carbon-pv-tank__ticks"
          mask={reference !== undefined ? `url(#${refCutId})` : undefined}
        >
          {scaled &&
            ticks.map((t) => (
              <line
                key={`tick-${t}`}
                className="carbon-pv-tank__tick"
                {...tick(frac(t), 8)}
                stroke={fg}
                strokeWidth={1}
              />
            ))}
          {scaled &&
            minors.map((t) => (
              <line
                key={`minor-${t}`}
                className="carbon-pv-tank__minor-tick"
                {...tick(frac(t), 4)}
                stroke={fg}
                strokeWidth={1}
              />
            ))}
        </g>
        {reference !== undefined && (
          <g className="carbon-pv-tank__reference">
            <polygon
              points={triangle(
                reference,
                scalePos,
                horizontal
                  ? [
                      [0, 0],
                      [2, -4],
                      [-2, -4],
                    ]
                  : [
                      [0, 0],
                      [-2, 4],
                      [2, 4],
                    ]
              )}
              fill={GAUGE_REFERENCE_FILL}
              stroke="#000000"
              strokeWidth={1}
            />
            {refPixels ? (
              <path
                className="carbon-pv-tank__ref-glyphs"
                d={refPixelPath(...refCell(reference))}
                fill="#ff0000"
                shapeRendering="crispEdges"
                aria-label="REF"
              >
                <title>REF</title>
              </path>
            ) : (
              <text
                x={refAt(reference)[0]}
                y={refAt(reference)[1]}
                fill="#ff0000"
                fontSize={meterRound(refFont)}
                fontWeight="bold"
              >
                REF
              </text>
            )}
          </g>
        )}
        {scaled &&
          labels.map((l, i) =>
            i % stride !== 0 ? null : (
              <text
                key={`label-${l.t}`}
                className="carbon-pv-tank__label"
                x={labelAt(l.t)[0]}
                y={labelAt(l.t)[1]}
                fill={fg}
                fontSize={font}
                textAnchor={horizontal ? 'middle' : 'end'}
                dominantBaseline={horizontal ? 'text-after-edge' : 'middle'}
                style={textFace(props)}
              >
                {svgSigned(l.text, fg, font)}
              </text>
            )
          )}
        {mode === 'whole' && !nostate && value !== undefined && (
          <polygon
            className="carbon-pv-tank__marker"
            points={triangle(
              fraction,
              scalePos,
              horizontal
                ? [
                    [0, 0],
                    [4, markerDepth],
                    [-4, markerDepth],
                  ]
                : [
                    [0, 0],
                    [-4, -markerDepth],
                    [4, -markerDepth],
                  ]
            )}
            fill={LINEAR_VALUE_FILL}
            stroke="#000000"
            strokeWidth={1}
          />
        )}
      </svg>
      <CueBox {...ink.cue()} drawn=".carbon-pv-tank__ref-glyphs" glyphs="text" />
    </div>
  );
}
