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
 * beyond {@link CONVERTED_DEFAULTS}. Only props the Screen IR declares for
 * the type are filled: a node may state them. The one exception is
 * image-view's stretchMode, the viewer's name for the stretch the Screen IR
 * calls fit, until the two names are reconciled.
 */
const QT_DEFAULTS: Defaults = {
  // Qt draws the selected tab in the style's light face, not in the page's
  // background (Phoebus merges the selected tab with its body).
  tabs: { selectedColor: '#ffffff' },
  // PyDM's and caQtDM's unlabeled shell-command buttons draw an icon
  // (Phoebus and EDM buttons with no text are blank). Before a label caQtDM
  // draws it only in Menu stacking, which the converter states.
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
  },
  'ui-converter': QT_DEFAULTS,
};

/**
 * Per source type, widget props the viewer takes from the source tool alone.
 * The Screen IR declares none of them for the type, so a node's own value for
 * one is never read: every screen's is dropped, and the source's set.
 */
const QT_LOOKS: Defaults = {
  // An unlabeled related-display button draws its icon, as PyDM's and
  // caQtDM's do.
  'related-display-button': { showIcon: new Unlabeled(true) },
};

const SOURCE_LOOKS: Readonly<Record<string, Defaults>> = {
  'caqtdm-converter': {
    ...QT_LOOKS,
    // caQtDM writes an exponent as printf's %e does (5.66e+01), where
    // Phoebus writes 5.66E1.
    'pv-label': { exponentForm: 'printf' },
    'pv-text-input': { exponentForm: 'printf' },
    // caCircularGauge draws its value inside the dial, under the needle's
    // pivot, not at the box's foot.
    'pv-meter': { valuePlacement: 'dial' },
  },
  'ui-converter': QT_LOOKS,
};

/** Per IR type, the widget props {@link SOURCE_LOOKS} owns on any source. */
const LOOK_KEYS: ReadonlyMap<string, readonly string[]> = (() => {
  const keys = new Map<string, Set<string>>();
  for (const looks of Object.values(SOURCE_LOOKS)) {
    for (const [type, props] of Object.entries(looks)) {
      const set = keys.get(type) ?? new Set<string>();
      for (const key of Object.keys(props)) set.add(key);
      keys.set(type, set);
    }
  }
  return new Map([...keys].map(([type, set]) => [type, [...set]]));
})();

/** `value`, or an {@link Unlabeled} one's value when `props` state no label. */
function resolve(value: unknown, props: Record<string, unknown>): unknown {
  return value instanceof Unlabeled ? (hasLabel(props) ? undefined : value.value) : value;
}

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
      const value = resolve(stated, irProps);
      if (value === undefined) continue;
      filled ??= { ...irProps };
      filled[key] = value;
    }
  }
  return filled ?? irProps;
}

/**
 * Set on a mapped widget's `props` the looks its `source` owns for `type`
 * ({@link SOURCE_LOOKS}), after dropping whatever value for them the node's
 * `irProps` passed through.
 */
export function applySourceLooks(
  type: string,
  irProps: Record<string, unknown>,
  props: Record<string, unknown>,
  source: string | undefined
): void {
  for (const key of LOOK_KEYS.get(type) ?? []) delete props[key];
  const looks = source === undefined ? undefined : SOURCE_LOOKS[source]?.[type];
  if (looks === undefined) return;
  for (const [key, look] of Object.entries(looks)) {
    const value = resolve(look, irProps);
    if (value !== undefined) props[key] = value;
  }
}
