// What a screen's source tool means where its converter states nothing.
//
// The IR states what it knows; a converter leaves out a prop whose value is
// its tool's default. Where the widget set's own default differs from what
// the source tool draws, the screen's `metadata.source.type` decides: the
// defaults below fill only props the node does not state, so an IR that
// states the prop always wins, and native screens are never touched.

/** Source types whose screens are converted from a legacy display tool. */
export const CONVERTED_SOURCES: ReadonlySet<string> = new Set([
  'bob-converter',
  'edl-converter',
  'caqtdm-converter',
  'ui-converter',
]);

/** What an unstated prop means: a value, or an {@link Unlabeled} one. */
type Defaults = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** A default that holds only on a node that states no label. */
class Unlabeled {
  readonly value: unknown;
  constructor(value: unknown) {
    this.value = value;
  }
}

function hasLabel(props: Record<string, unknown>): boolean {
  return typeof props.label === 'string' && props.label !== '';
}

/**
 * Per IR type, what an unstated prop means on every converted screen. A
 * converted line always comes with its points (Phoebus, EDM) or has none to
 * draw (an empty caPolyLine); the corner-to-corner line is the builder's
 * placement default, never a legacy tool's.
 */
const CONVERTED_DEFAULTS: Defaults = {
  line: { points: [] },
};

/**
 * Per source type, what an unstated prop means on that tool's screens,
 * beyond {@link CONVERTED_DEFAULTS}.
 */
const QT_DEFAULTS: Defaults = {
  // Qt draws the selected tab in the style's light face, not in the page's
  // background (Phoebus merges the selected tab with its body).
  tabs: { selectedColor: '#ffffff' },
  // PyDM's and caQtDM's unlabeled related-display and shell-command buttons
  // draw an icon (Phoebus and EDM buttons with no text are blank). Before a
  // label caQtDM draws it only in Menu stacking, which the converter states.
  'related-display-button': { showIcon: new Unlabeled(true) },
  'shell-command-button': { showIcon: new Unlabeled(true) },
};

const SOURCE_DEFAULTS: Readonly<Record<string, Defaults>> = {
  'caqtdm-converter': {
    ...QT_DEFAULTS,
    // caImage, the one caQtDM image, scales its picture to the widget
    // whatever the picture's aspect.
    'image-view': { stretchMode: 'stretch' },
    // caByte draws its bits as a gap-less row of rectangles filling its box.
    'pv-byte-led': { square: true },
    // caLineEdit and caLineDraw scale their font down until the value fits
    // the box (fontScaleMode WidthAndHeight, their default); the converter
    // states the font for the box's height and cannot know the value's width.
    // A converter that carries fontScaleMode None states `fitText: false`.
    // caQtDM writes an exponent as printf's %e does (5.66e+01), where
    // Phoebus writes 5.66E1.
    'pv-label': { fitText: true, exponentForm: 'printf' },
    'pv-text-input': { exponentForm: 'printf' },
    // caCircularGauge draws its value inside the dial, under the needle's
    // pivot, not at the box's foot.
    'pv-meter': { valuePlacement: 'dial' },
  },
  'ui-converter': QT_DEFAULTS,
};

/**
 * `irProps` with the source's defaults filled in for `type`: the same object
 * when there is nothing to fill.
 */
export function withSourceDefaults(
  type: string,
  irProps: Record<string, unknown>,
  source: string | undefined
): Record<string, unknown> {
  if (source === undefined) return irProps;
  const own = SOURCE_DEFAULTS[source]?.[type];
  const converted = CONVERTED_SOURCES.has(source) ? CONVERTED_DEFAULTS[type] : undefined;
  if (own === undefined && converted === undefined) return irProps;
  let filled: Record<string, unknown> | undefined;
  for (const defaults of [own, converted]) {
    if (defaults === undefined) continue;
    for (const [key, stated] of Object.entries(defaults)) {
      if (irProps[key] !== undefined || (filled !== undefined && key in filled)) continue;
      const value =
        stated instanceof Unlabeled ? (hasLabel(irProps) ? undefined : stated.value) : stated;
      if (value === undefined) continue;
      filled ??= { ...irProps };
      filled[key] = value;
    }
  }
  return filled ?? irProps;
}
