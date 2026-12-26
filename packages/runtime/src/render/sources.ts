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

/** The sources whose screens are Qt's: their widgets draw and clip as QWidgets do. */
const QT_SOURCES: ReadonlySet<string> = new Set(['caqtdm-converter', 'ui-converter']);

/** Whether a screen of `source` was converted from a Qt display. */
export function isQtSource(source: string | undefined): boolean {
  return source !== undefined && QT_SOURCES.has(source);
}

/** What an unstated prop means: a value, or one that holds {@link Unless} the node says otherwise. */
type Defaults = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** A default that does not hold on a node whose props meet `condition`. */
class Unless {
  readonly condition: (props: Record<string, unknown>) => boolean;
  readonly value: unknown;
  constructor(condition: (props: Record<string, unknown>) => boolean, value: unknown) {
    this.condition = condition;
    this.value = value;
  }
}

function hasLabel(props: Record<string, unknown>): boolean {
  return typeof props.label === 'string' && props.label !== '';
}

/**
 * Whether a tabs node draws a row bar beside its column bar, not one merged
 * bar: a grid with `rowBar` is caQtDM's caDoubleTabWidget, whose style sheet
 * colours its own tabs.
 */
function hasRowBar(props: Record<string, unknown>): boolean {
  const grid = props.pageGrid;
  return (
    typeof grid === 'object' && grid !== null && (grid as { rowBar?: unknown }).rowBar === true
  );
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
  // background (Phoebus merges the selected tab with its body). A
  // caDoubleTabWidget's style sheet makes every column tab magenta.
  tabs: { selectedColor: new Unless(hasRowBar, '#ffffff') },
  // PyDM's and caQtDM's unlabeled shell-command buttons draw an icon
  // (Phoebus and EDM buttons with no text are blank). Before a label caQtDM
  // draws it only in Menu stacking, which the converter states.
  'shell-command-button': { showIcon: new Unless(hasLabel, true) },
  // So do their unlabeled related-display buttons. Before a label caQtDM
  // draws it only in Menu stacking, which the converter states.
  'related-display-button': { showIcon: new Unless(hasLabel, true) },
};

const SOURCE_DEFAULTS: Readonly<Record<string, Defaults>> = {
  'caqtdm-converter': {
    ...QT_DEFAULTS,
    // caImage, the one caQtDM image, scales its picture to the widget
    // whatever the picture's aspect.
    'image-view': { stretchMode: 'stretch' },
    // caByte draws its bits as a gap-less row of rectangles filling its box.
    'pv-byte-led': { square: true },
    // caQtDM writes an exponent as printf's %e does (5.66e+01), where
    // Phoebus writes 5.66E1.
    'pv-label': { exponentForm: 'printf' },
    // caMeter steps its scale at a tenth of the range (cameter.cpp:115) and
    // caCircularGauge has 11 major ticks (egauge.h:42): ten equal steps
    // either way, unless the node states its own.
    'pv-meter': { exponentForm: 'printf', scaleDivisions: 10 },
    'pv-tank': { exponentForm: 'printf' },
  },
  'ui-converter': QT_DEFAULTS,
};

/**
 * Per source type, widget props the viewer takes from the source tool alone.
 * The Screen IR declares none of them for the type, so a node's own value for
 * one is never read: every screen's is dropped, and the source's set.
 */
const SOURCE_LOOKS: Readonly<Record<string, Defaults>> = {
  'caqtdm-converter': {
    // caQtDM's entry writes an exponent as its readout does (see
    // SOURCE_DEFAULTS); the Screen IR declares no exponentForm for an entry.
    // caTextEntry is a caLineEdit, a framed QLineEdit (catextentry.h:38), not
    // Carbon's underlined field. Lost, it is white on white with no text
    // (calineedit.cpp:674-676, caqtdm_lib.cpp:6082-6085).
    'pv-text-input': { exponentForm: 'printf', fieldFrame: 'box', disconnectedLook: 'white' },
    // caQtDM's group box is a plain QGroupBox: Qt 6.10's
    // QCommonStyle::subControlRect(CC_GroupBox) moves only the top of
    // SC_GroupBoxFrame down, by half the title height (qcommonstyle.cpp:4376,
    // 4382), so left, right and bottom stay at the box edge; the title sits
    // 8 px in (qcommonstyle.cpp:4401).
    'group-box': { groupFrame: 'qt' },
    // A disconnected caNumeric, caSpinbox or caApplyNumeric keeps its digits
    // and goes white on white (setConnectedColors(false): canumeric.cpp:108-118,
    // caspinbox.cpp:110-120, caapplynumeric.cpp:139-149). Whether its buttons
    // whiten too keeps to the declared writeOn (caapplynumeric.cpp:123).
    'pv-spinbox': { disconnectedLook: 'white' },
    // caCircularGauge draws its value inside the dial, under the needle's
    // pivot, not at the box's foot. A lost caMeter is white in every colour
    // mode, Static too (cameter.cpp:385-387, caqtdm_lib.cpp:5885-5887); the
    // gauge keeps its own lost look.
    'pv-meter': { valuePlacement: 'dial', disconnectedLook: 'white' },
    // caMenu: lost, white on white in every colour mode, its label item too
    // (camenu.cpp:157-161, caqtdm_lib.cpp:5701-5703).
    // Its arrow is drawn in the button text colour, also while it cannot write.
    'pv-enum-combobox': { disconnectedLook: 'white', arrowLook: 'qt' },
    // caLineEdit is a QLineEdit, which shows its text's spaces: the leading
    // space of caQtDM's engineering form (" 56.6e+00") stays. Lost, it is
    // white on white with no text (calineedit.cpp:674-676).
    // caCalc (an ESimpleLabel) and caLineEdit fill a plain rectangle, square
    // at the corners (cacalc.cpp:36, 50; calinedraw.cpp:631).
    // A fitted value shrinks past the 8 px floor, as caQtDM's font scaling
    // does (to 4 pt, fontscalingwidget.cpp:36, 222), down to 6 px. Its start
    // size is caQtDM's height step (fontscalingwidget.cpp:124-210, estimated
    // when converted), so it is refitted to the width only: a frame's inset
    // or a line box taller than the glyphs never shrinks it further.
    'pv-label': {
      preserveSpaces: true,
      disconnectedLook: 'white',
      cornerLook: 'square',
      fitFloor: 6,
      fitAxis: 'width',
    },
    // A caLabel or a text browser sets its lines at the font's line spacing,
    // ascent + descent + leading (QFontMetrics::lineSpacing).
    'text-label': { lineSpacing: 'qt' },
    // caThermo is a QwtThermo: a square pipe in a sunken frame, and a Qwt
    // scale with its backbone and tick marks (qwt_thermo_marker_61.cpp,
    // qwt_scale_draw.cpp, cathermo.cpp).
    // Lost, it is white in every colour mode, Static too (cathermo.cpp:315-325,
    // caqtdm_lib.cpp:5774).
    'pv-tank': { tankLook: 'qwt', disconnectedLook: 'white' },
    // caSlider is a QwtSlider: a sunken groove and a raised rectangular
    // handle (qwt_slider.cpp drawSlider and drawHandle, caslider.cpp:131).
    'pv-slider': { sliderLook: 'qwt' },
    // caShellCommand's icon is its exclamation.png (cashellcommand.cpp:30);
    // here an original badge in that box (ND-108), drawn 1 px in from the
    // left, 0.9 of the height (imagepushbutton.cpp:79-88).
    'shell-command-button': { iconGlyph: 'exclamation' },
    // caRelatedDisplay's icon is its fileopen.png (carelateddisplay.cpp:30);
    // here an original folder in that box (ND-108), drawn as the shell
    // command's is.
    'related-display-button': { iconGlyph: 'fileopen' },
    // caMessageButton: lost, white on white (camessagebutton.cpp:144-147);
    // disabled, its face kept (camessagebutton.cpp:89-91) and its text colour
    // too, where Qt greys it, inside the read-only frame.
    'pv-button': { disabledLook: 'qt', disconnectedLook: 'white' },
    // caChoice's buttons: a lost group white on white, the selected button
    // in its stated colours (cachoice.cpp:374-378).
    'pv-radio-group': { choiceLook: 'qt' },
    // caDoubleTabWidget's row buttons: title at the left, padding-left
    // itemsVerticalPadding, 0 unless set (cadoubletabwidget.cpp:393, 415).
    tabs: { rowButtonLook: 'qt' },
    // A caCalc the converter does not carry: caCalc's own label box, black on
    // Qt::lightGray with no text (cacalc.cpp:32-50); the reason is the hover.
    'unknown-widget': { notConvertedLook: 'qt' },
  },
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

/** `value`, or an {@link Unless} one's value; undefined when `props` meet its condition. */
function resolve(value: unknown, props: Record<string, unknown>): unknown {
  if (!(value instanceof Unless)) return value;
  return value.condition(props) ? undefined : value.value;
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

/** The look `key` that `source` owns for `type` ({@link SOURCE_LOOKS}); undefined when none. */
export function sourceLook(
  type: string,
  irProps: Record<string, unknown>,
  source: string | undefined,
  key: string
): unknown {
  const look = source === undefined ? undefined : SOURCE_LOOKS[source]?.[type]?.[key];
  return look === undefined ? undefined : resolve(look, irProps);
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

/**
 * Per source type, the colour of the canvas under a screen whose colours are
 * fixed to the light mode (`metadata.colorMode`): Qt's light window colour
 * for caQtDM, whose screens keep it in either viewer theme. Not an IR field:
 * a stated canvas background paints above it.
 */
const SOURCE_CANVAS: Readonly<Record<string, string>> = {
  'caqtdm-converter': '#efefef',
};

/** The canvas colour of a light-mode screen of `source`; undefined for none. */
export function sourceCanvasDefault(source: string | undefined): string | undefined {
  return source === undefined ? undefined : SOURCE_CANVAS[source];
}
