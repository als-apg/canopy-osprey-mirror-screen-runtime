// Clickable-area affordances and the resting outline, both drawn on a node's
// positioned wrapper.
//
// - A node whose click runs actions shows a pointer cursor; while hovered it
//   draws a layer over its box: a translucent accent fill, an accent outline
//   and, when the node carries `props.hoverLabel`, that label inside its box,
//   bottom-left unless `props.hoverLabelPlacement` names another corner or
//   `center`. The placement may also put the label outside the box (`above`,
//   `below`, `left-of`, `right-of`), so that a control keeps its caption or
//   its value in view. The layer and the label are inert to the pointer, so
//   clicks still reach the wrapper.
// - Every label is painted in one layer above the screen, above all its
//   nodes whatever their order, groups or nesting, and outside every box
//   that clips them, the screen's own included: the node holds the point the
//   label is anchored to, and the label is drawn there, upright. A label
//   wraps to a bounded width, and is moved only as far as it takes to show
//   whole: inside its screen (or embedded screen) where it fits there, else
//   inside the visible area around the screen; never outside what shows of
//   the outermost screen, so not over a host's bar above a scrolled screen
//   (labelPlacement.ts).
// - A polygon carrying `props.hitArea: 'shape'` is met by the pointer on its
//   drawn shape and not on its box (the Polygon widget draws the target):
//   over the inside of a closed polygon, along an open one widened to
//   `props.hitWidth`. Its hover layer is the shape itself, outlined and
//   tinted, with one label. The label is centred on `props.hoverLabelAt`
//   (`[x, y]` in the node's own coordinates) or, without it, on a point
//   inside the shape.
// - Nodes that share a hover group (hoverGroups.ts) are highlighted together:
//   the same layer on every member, at half strength on the related ones, and
//   the label on the hovered node alone.
// - The label may show live values: `props.hoverLabelLines`, a list of short
//   lines under the optional `hoverLabel`, each fixed text (`{ text }`) or
//   the value of a channel (`{ label, pv, precision }`), formatted as a text
//   readout formats it. A channel is subscribed only while its label shows.
// - Any node may carry `props.outlineColor` (a color, after role resolution a
//   CSS string) and `props.outlineWidth` (authored px, default 2): an outline
//   drawn just inside its box. Being plain props, both are rule targets, so a
//   rule can tint the outline from live data. With `props.outlineStyle:
//   outset` it is caLineEdit's frame (calineedit.cpp:174): the top and left
//   edges in the colour darkened, the bottom and right lightened, drawn per
//   edge as inset shadows; a colour it cannot read as rgb draws solid. On a
//   push button it is Qt's one-colour style sheet outset instead (raised:
//   the top and left edges lightened, the bottom and right in the colour).
// - Authored hover text, `props.hoverText` (a Qt toolTip), shows on hover
//   whatever the hover details setting says; a node carrying only that is
//   a tooltip, with nothing to click. With `props.hoverShowsChannels` the
//   chip lists, while hover details show, the names of the channels the node
//   reads, one per line: its channel props (a `formula://` prop as its
//   formula's name) and the channels its `visible` rules read, a `formula://`
//   pv expanded to its bound channels; a `loc://` name without its query. The
//   text follows the last name as `name: tip`. A `hoverLabel` (a converter's
//   reason) keeps its own text above them, as its setting decides.
//
// - A text entry's refused-Enter reason (FieldMessageContext, widgets) is
//   drawn as a hover label is: the same chip, in the same layer, wrapped the
//   same way. It is placed in free space near the field: where it shows
//   whole and covers the fewest controls, then the least of the other nodes,
//   as near the field as that allows, below it first.
//
// Colors come from scheme roles, so both themes work: the accent is
// `ActiveText`, the label chip uses `Background` and `Text`.

import { createContext, useContext, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { CSSProperties, ReactNode } from 'react';
import { usePV } from '@slaclab/canopy-react';
import type {
  ColorRole,
  FlatScheme,
  FormulaDeclaration,
  MacroValues,
  PropertyValue,
  Rule,
} from '@slaclab/canopy-screen-ir';
import {
  displayText,
  qtShade,
  readHitShape,
  rgbCss,
  shapeLabelPoint,
} from '@slaclab/canopy-screen-widgets';
import type { HitShape } from '@slaclab/canopy-screen-widgets';
import { resolveRole } from '../theme/resolveRoles.js';
import { SchemeContext } from '../theme/schemeContext.js';
import { useScreenMode } from './screenMode.js';
import { SCHEME_SCOPE_ATTR } from '../theme/schemeStyleSheet.js';
import { isLocalChannel } from '../channels.js';
import { formulaName, isFormulaRef } from '../formulaRef.js';
import { nodeChannelSources, visibleRuleChannels } from './collectPVs.js';
import { hoverLabelShows } from './hoverDetails.js';
import type { HoverDetails } from './hoverDetails.js';
import {
  LABEL_MAX_WIDTH,
  OUTSIDE_PLACEMENTS,
  PLACEMENTS,
  isOutside,
  settleFieldMessage,
  settleLabel,
} from './labelPlacement.js';
import type { HoverLabelPlacement, LabelAnchor, OutsidePlacement } from './labelPlacement.js';
import { parseRgb } from './readOnlyFrame.js';

const ACCENT: ColorRole = { $role: 'ActiveText', fallback: '#0f62fe', fallbackDark: '#78a9ff' };
const LABEL_BACKGROUND: ColorRole = {
  $role: 'Background',
  fallback: '#ffffff',
  fallbackDark: '#161616',
};
const LABEL_TEXT: ColorRole = { $role: 'Text', fallback: '#161616', fallbackDark: '#f4f4f4' };

/** Opacity of the accent fill over a hovered node. */
const FILL_OPACITY = 0.14;
const HOVER_OUTLINE_WIDTH = 2;
/** Opacity of the whole highlight on a node that is only related to the hovered one. */
const RELATED_OPACITY = 0.45;
/** Opacity factor of a node that steps back behind a hovered group. */
export const DIMMED_OPACITY = 0.35;

/** How strongly a node is highlighted: as the hovered node, or as one related to it. */
export type HoverLevel = 'strong' | 'related';

const levelOpacity = (level: HoverLevel) => (level === 'related' ? RELATED_OPACITY : undefined);
const DEFAULT_OUTLINE_WIDTH = 2;

type Rgba = readonly [number, number, number, number];

/** A `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa` colour; null for any other form. */
function parseHex(css: string): Rgba | null {
  const m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(css.trim());
  if (!m) return null;
  let hex = m[1]!;
  if (hex.length <= 4) hex = [...hex].map((c) => c + c).join('');
  const at = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return [at(0), at(2), at(4), hex.length === 8 ? at(6) / 255 : 1];
}

/**
 * The push-button node types. Their `outset` outline is a Qt style sheet
 * border in one colour (caMessageButton's `border-style: outset`,
 * camessagebutton.cpp:82-87), not caLineEdit's four-colour frame.
 */
const BUTTON_TYPES: ReadonlySet<string> = new Set([
  'pv-button',
  'regular-button',
  'related-display-button',
  'shell-command-button',
]);

/** How a resting outline is drawn: an outline, or an outset one's inset shadows. */
type RestingOutlineStyle = Pick<CSSProperties, 'outline' | 'outlineOffset' | 'boxShadow'>;

/**
 * The resting outline `props` asks for, as a layer's style, or null for none.
 * `nodeType` decides how an `outset` outline is shaded: on a push button it
 * is raised as Qt draws a one-colour style sheet outset (qcssutil.cpp
 * qDrawEdge: the top and left edges in the colour lighter(150), the bottom
 * and right in the colour itself); on any other node it is caLineEdit's frame.
 */
export function restingOutline(
  props: Readonly<Record<string, unknown>>,
  nodeType?: string
): RestingOutlineStyle | null {
  const color = props.outlineColor;
  if (typeof color !== 'string' || color === '') return null;
  const width = outlineWidthOf(props);
  if (width <= 0) return null;
  const rgba = props.outlineStyle === 'outset' ? (parseHex(color) ?? parseRgb(color)) : null;
  if (rgba !== null) {
    const [r, g, b, alpha] = rgba;
    const button = nodeType !== undefined && BUTTON_TYPES.has(nodeType);
    // A button: lighter(150) above and left, the colour below and right. Any
    // other node: Qt's defaults, darker(200) and lighter(150), on the frame colour.
    const topLeft = button
      ? rgbCss(qtShade([r, g, b], true, 150), alpha)
      : rgbCss(qtShade([r, g, b], false, 200), alpha);
    const bottomRight = button
      ? rgbCss([r, g, b], alpha)
      : rgbCss(qtShade([r, g, b], true, 150), alpha);
    return {
      boxShadow: `inset ${width}px ${width}px 0 0 ${topLeft}, inset -${width}px -${width}px 0 0 ${bottomRight}`,
    };
  }
  return { outline: `${width}px solid ${color}`, outlineOffset: -width };
}

/** The layer of a node's resting outline, `inset` px inside the node's box. */
export function RestingOutline({
  outline,
  inset = 0,
}: {
  outline: RestingOutlineStyle;
  inset?: number;
}) {
  const side = inset === 0 ? '100%' : `calc(100% - ${2 * inset}px)`;
  return (
    <span
      aria-hidden
      data-outline-resting=""
      data-outline-outset={outline.boxShadow !== undefined ? '' : undefined}
      style={{
        position: 'absolute',
        top: inset,
        left: inset,
        width: side,
        height: side,
        pointerEvents: 'none',
        ...outline,
      }}
    />
  );
}

/** The width, in px, of the resting outline `props` state (its default when unstated). */
function outlineWidthOf(props: Readonly<Record<string, unknown>>): number {
  const raw = props.outlineWidth;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : DEFAULT_OUTLINE_WIDTH;
}

/** The width, in px, of the resting outline of `props`, or 0 when it draws none. */
export function restingOutlineWidth(
  props: Readonly<Record<string, unknown>>,
  nodeType?: string
): number {
  return restingOutline(props, nodeType) === null ? 0 : outlineWidthOf(props);
}

/**
 * The width, in px, of the hover outline of a node with `props`: the accent
 * outline, or the node's own resting outline where that is wider, so a
 * button's own frame (a caQtDM sheet border of 2 or 3 px) is covered whole
 * while hovered and its label, fitted inside that frame, is never drawn over.
 */
export function hoverOutlineWidth(
  props: Readonly<Record<string, unknown>>,
  nodeType?: string
): number {
  return Math.max(HOVER_OUTLINE_WIDTH, restingOutlineWidth(props, nodeType));
}

/** The `hoverLabel` of `props`, or null when it has none. */
export function hoverLabel(props: Readonly<Record<string, unknown>>): string | null {
  const label = props.hoverLabel;
  return typeof label === 'string' && label !== '' ? label : null;
}

/** One line of a hover label: fixed text, or the live value of a channel. */
export type HoverLabelLine =
  | { readonly text: string }
  | {
      /** What the value is, shown before it (`label: value`); absent: the value alone. */
      readonly label?: string;
      /** The channel whose value the line shows. */
      readonly pv: string;
      /** Decimals of a numeric value; absent: the channel's own precision. */
      readonly precision?: number;
      /** `false` leaves the unit out of a value formatted with `precision`. */
      readonly showUnits?: boolean;
    };

/**
 * The `hoverLabelLines` of `props`: every entry that names a channel (`pv`)
 * or carries a `text`, in order. Anything else is left out.
 */
export function hoverLabelLines(props: Readonly<Record<string, unknown>>): HoverLabelLine[] {
  const raw = props.hoverLabelLines;
  if (!Array.isArray(raw)) return [];
  const lines: HoverLabelLine[] = [];
  for (const entry of raw as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { text, label, pv, precision, showUnits } = entry as Record<string, unknown>;
    if (typeof pv === 'string' && pv.trim() !== '') {
      lines.push({
        pv: pv.trim(),
        ...(typeof label === 'string' && label !== '' ? { label } : {}),
        ...(typeof precision === 'number' ? { precision } : {}),
        ...(showUnits === false ? { showUnits } : {}),
      });
    } else if (typeof text === 'string' && text !== '') {
      lines.push({ text });
    }
  }
  return lines;
}

/** What a line shows for a channel with no value to show, as a text readout does. */
const NO_VALUE = '---';

/**
 * The live value of one label line. Mounted only while the label shows, so
 * the channel is subscribed for that long; it starts from the value the
 * screen's PV service already holds, if any.
 */
function LineValue({ line }: { line: Extract<HoverLabelLine, { pv: string }> }) {
  const pv = usePV(line.pv);
  // A text readout's rule: the authored precision wins over the channel's.
  const text = pv.connected
    ? displayText(pv, {
        precisionFromPV: line.precision === undefined,
        precision: line.precision,
        showUnits: line.showUnits,
      })
    : NO_VALUE;
  return (
    <span
      data-pv={line.pv}
      {...(pv.connected ? {} : { 'data-pv-nostate': 'true' })}
      style={{ fontVariantNumeric: 'tabular-nums', opacity: pv.connected ? undefined : 0.6 }}
    >
      {text}
    </span>
  );
}

const LINE_STYLE: CSSProperties = { display: 'block', font: '400 13px/1.4 system-ui, sans-serif' };

/**
 * What a hover label shows: the `hoverLabel` and, under it, the
 * `hoverLabelLines`; null for a node with neither.
 */
function hoverLabelContent(props: Readonly<Record<string, unknown>>): ReactNode | null {
  const title = hoverLabel(props);
  const lines = hoverLabelLines(props);
  if (lines.length === 0) return title;
  return (
    <>
      {title !== null && <span style={{ display: 'block' }}>{title}</span>}
      {lines.map((line, i) => (
        <span key={i} data-canopy-hover-line="" style={LINE_STYLE}>
          {'pv' in line ? (
            <>
              {line.label !== undefined && `${line.label}: `}
              <LineValue line={line} />
            </>
          ) : (
            line.text
          )}
        </span>
      ))}
    </>
  );
}

/** The authored `hoverText` of `props` (macros already expanded), or null when it has none. */
export function hoverText(props: Readonly<Record<string, unknown>>): string | null {
  const text = props.hoverText;
  return typeof text === 'string' && text !== '' ? text : null;
}

/** A channel name as a hover shows it: a `loc://` channel without its `?…` query. */
function shownName(name: string): string {
  if (!isLocalChannel(name)) return name;
  const query = name.indexOf('?');
  return query === -1 ? name : name.slice(0, query);
}

/**
 * The channel names a node with `props.hoverShowsChannels` shows on hover, in
 * order, each once: its channel props (a `formula://` prop as its formula's
 * name), then the channels its `visible` rules read (`visibleRuleChannels`,
 * a `formula://` pv expanded to its bound channels). `props` are already
 * macro-substituted; rule names are substituted with `macros`. A `loc://`
 * channel is shown without its query. Empty without `hoverShowsChannels`.
 */
export function hoverChannelNames(
  nodeType: string,
  props: Readonly<Record<string, unknown>>,
  rules: readonly Rule[] | undefined,
  formulas: readonly FormulaDeclaration[] | undefined,
  macros: MacroValues
): string[] {
  if (props.hoverShowsChannels !== true) return [];
  const names = [
    ...nodeChannelSources(nodeType, props as Readonly<Record<string, PropertyValue>>).map(
      ({ name }) => (isFormulaRef(name) ? formulaName(name) : name)
    ),
    ...visibleRuleChannels(rules, formulas, macros),
  ].map(shownName);
  return [...new Set(names)];
}

/** What a hovered node's chip holds; see `hoverChip`. */
interface HoverChip {
  /** Whether the chip shows the node's `hoverLabel` and `hoverLabelLines`. */
  readonly label: boolean;
  /** The channel names it lists. */
  readonly names: readonly string[];
  /** The authored `hoverText`, after the names. */
  readonly text: string | null;
}

/**
 * The chip a hovered node shows under the host's hover `details`, or null
 * when it shows none: its label (`hoverLabel`, `hoverLabelLines`) as
 * `hoverLabelShows` decides, its `channelNames` (`hoverChannelNames`) while
 * hover details are shown, and its `hoverText` whatever the setting says.
 */
export function hoverChip(
  props: Readonly<Record<string, unknown>>,
  details: HoverDetails,
  channelNames: readonly string[]
): HoverChip | null {
  const label =
    (hoverLabel(props) !== null || hoverLabelLines(props).length > 0) &&
    hoverLabelShows(details, props);
  const names = details.shown ? channelNames : [];
  const text = hoverText(props);
  return label || names.length > 0 || text !== null ? { label, names, text } : null;
}

const TIP_LINE_STYLE: CSSProperties = { display: 'block' };

/**
 * What a hover chip shows: the label (`hoverLabelContent`), then each channel
 * name on a line of its own, the `hoverText` after them as `name: tip` (on a
 * line of its own when there are no names).
 */
export function hoverChipContent(
  props: Readonly<Record<string, unknown>>,
  chip: HoverChip
): ReactNode {
  const { names, text } = chip;
  // A label alone is drawn without lines of its own around it.
  if (names.length === 0 && text === null) return hoverLabelContent(props);
  const lines =
    text === null
      ? names
      : names.length === 0
        ? [text]
        : [...names.slice(0, -1), `${names[names.length - 1]}: ${text}`];
  return (
    <>
      {chip.label && <span style={TIP_LINE_STYLE}>{hoverLabelContent(props)}</span>}
      {lines.map((line, i) => (
        <span key={i} data-canopy-hover-line="" style={TIP_LINE_STYLE}>
          {line}
        </span>
      ))}
    </>
  );
}

/**
 * The element a screen's hover labels are drawn in: one layer above all the
 * screen's nodes, embedded screens included, outside the screen's box. Null
 * outside a screen, where no label is drawn.
 */
export const HoverLabelLayerContext = createContext<HTMLElement | null>(null);

/** Keeps the label layer above the page around the screen, as a host's popups are. */
const LABEL_LAYER_Z = 9000;

/**
 * The style of a screen's hover label layer: over the whole display, inert.
 * The layer is placed in the host's root (or the page body), so that no box
 * around the screen, nor the screen itself, clips a label.
 */
export const HOVER_LABEL_LAYER_STYLE: CSSProperties = {
  position: 'fixed',
  inset: 0,
  pointerEvents: 'none',
  zIndex: LABEL_LAYER_Z,
};

/**
 * The label of a hovered node: a mark in the node, on the point the label is
 * anchored to, and the label itself in the screen's label layer.
 */
function HoverLabel({
  anchor,
  placement = null,
  flat,
  fieldMessage = false,
  children,
}: {
  anchor: LabelAnchor;
  /** The outside placement the anchor is of, which may take the opposite side. */
  placement?: OutsidePlacement | null;
  flat: FlatScheme;
  /**
   * A field's message (see {@link FieldMessage}): placed in free space near
   * the field, settled again as the page scrolls or resizes, and hidden from
   * assistive technology, which reads it as the field's description.
   */
  fieldMessage?: boolean;
  children: ReactNode;
}) {
  const layer = useContext(HoverLabelLayerContext);
  const markRef = useRef<HTMLSpanElement>(null);
  const chipRef = useRef<HTMLSpanElement>(null);
  // The node may be turned, nested or near an edge of the screen: the label
  // is settled on the rendered layout, before paint.
  const settle = () => {
    if (layer === null || markRef.current === null || chipRef.current === null) return;
    if (fieldMessage) settleFieldMessage(layer, markRef.current, chipRef.current);
    else settleLabel(layer, markRef.current, chipRef.current, anchor, placement);
  };
  const latest = useRef(settle);
  useLayoutEffect(() => {
    latest.current = settle;
    settle();
  });
  // A hover label goes with the pointer; a field message stays while the page moves.
  useEffect(() => {
    if (!fieldMessage) return undefined;
    const again = () => latest.current();
    window.addEventListener('scroll', again, true);
    window.addEventListener('resize', again);
    return () => {
      window.removeEventListener('scroll', again, true);
      window.removeEventListener('resize', again);
    };
  }, [fieldMessage]);
  const accent = resolveRole(ACCENT, flat);
  // The layer is outside the screen, so the chip carries the screen's scheme
  // scope and mode itself: its colour roles take the scheme's values in the
  // mode of the screen it labels (a light screen's under the dark theme too).
  const mode = useScreenMode();
  return (
    <>
      <span
        ref={markRef}
        data-canopy-hover-label-at=""
        style={{ position: 'absolute', ...anchor.at, width: 0, height: 0, pointerEvents: 'none' }}
      />
      {layer !== null &&
        createPortal(
          <span
            ref={chipRef}
            {...{ [SCHEME_SCOPE_ATTR]: '' }}
            data-scheme={flat.meta.flatHash}
            data-theme={mode}
            {...(fieldMessage
              ? { 'data-canopy-field-message': '', 'aria-hidden': true }
              : { 'data-canopy-hover-label': '' })}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              transform: anchor.align,
              transformOrigin: '0 0',
              pointerEvents: 'none',
              padding: '4px 10px',
              borderRadius: 4,
              border: `1px solid ${accent}`,
              background: resolveRole(LABEL_BACKGROUND, flat),
              color: resolveRole(LABEL_TEXT, flat),
              font: '600 16px/1.2 system-ui, sans-serif',
              // As wide as its text up to LABEL_MAX_WIDTH (settleLabel), then
              // wrapped; a line break in the label starts a new line.
              width: 'max-content',
              maxWidth: LABEL_MAX_WIDTH,
              whiteSpace: 'pre-line',
              overflowWrap: 'anywhere',
              boxShadow: '0 1px 4px rgba(0, 0, 0, 0.3)',
            }}
          >
            {children}
          </span>,
          layer
        )}
    </>
  );
}

/**
 * A field's message (a text entry's refused-Enter reason), drawn as a hover
 * label; the screen renderer draws the widgets' FieldMessageContext with it
 * ({@link drawFieldMessage}).
 */
function FieldMessage({ text }: { text: string }) {
  const flat = useContext(SchemeContext);
  return (
    <HoverLabel anchor={OUTSIDE_PLACEMENTS.below} flat={flat} fieldMessage>
      {text}
    </HoverLabel>
  );
}

/** Draws a field's message (the widgets' `DrawFieldMessage`) as a {@link FieldMessage}. */
export const drawFieldMessage = (text: string): ReactNode => <FieldMessage text={text} />;

/** The layer a hovered clickable node draws over its box. */
export function HoverLayer({
  label,
  placement = 'bottom-left',
  level = 'strong',
  round = false,
  bare = false,
  outlineWidth = HOVER_OUTLINE_WIDTH,
  flat,
}: {
  label: ReactNode | null;
  placement?: HoverLabelPlacement;
  level?: HoverLevel;
  /** Draw the layer as the ellipse inscribed in the box. */
  round?: boolean;
  /** The label alone: no outline and no fill (a node with nothing to click). */
  bare?: boolean;
  /** The outline's width in px (see {@link hoverOutlineWidth}). */
  outlineWidth?: number;
  flat: FlatScheme;
}) {
  const accent = resolveRole(ACCENT, flat);
  const radius = round ? '50%' : undefined;
  return (
    <div
      data-canopy-hover=""
      data-canopy-hover-level={level}
      data-placement={placement}
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        ...(bare ? {} : { outline: `${outlineWidth}px solid ${accent}` }),
        outlineOffset: -outlineWidth,
        borderRadius: radius,
        opacity: levelOpacity(level),
      }}
    >
      {!bare && (
        <div
          data-canopy-hover-fill=""
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: radius,
            background: accent,
            opacity: FILL_OPACITY,
          }}
        />
      )}
      {label !== null && (
        <HoverLabel
          anchor={isOutside(placement) ? OUTSIDE_PLACEMENTS[placement] : PLACEMENTS[placement]}
          placement={isOutside(placement) ? placement : null}
          flat={flat}
        >
          {label}
        </HoverLabel>
      )}
    </div>
  );
}

/**
 * The shape a polygon node is met on (`props.hitArea: 'shape'`), or null for
 * a node met on its box: every other node type, and a polygon without it.
 */
export function nodeHitShape(
  nodeType: string,
  props: Readonly<Record<string, unknown>>
): HitShape | null {
  return nodeType === 'polygon' ? readHitShape(props) : null;
}

/** The layer a hovered clickable shape draws: the shape itself, outlined and tinted, and its label. */
export function ShapeHoverLayer({
  shape,
  label,
  labelAt,
  level = 'strong',
  flat,
}: {
  shape: HitShape;
  label: ReactNode | null;
  /** `props.hoverLabelAt`, as authored. */
  labelAt?: unknown;
  level?: HoverLevel;
  flat: FlatScheme;
}) {
  const accent = resolveRole(ACCENT, flat);
  const points = shape.points.map((p) => `${p.x},${p.y}`).join(' ');
  const at = shapeLabelPoint(shape, labelAt);
  return (
    <div
      data-canopy-hover="shape"
      data-canopy-hover-level={level}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
    >
      <svg
        width="100%"
        height="100%"
        style={{
          position: 'absolute',
          inset: 0,
          overflow: 'visible',
          pointerEvents: 'none',
          opacity: levelOpacity(level),
        }}
      >
        {shape.closed ? (
          <polygon
            data-canopy-hover-fill=""
            points={points}
            fill={accent}
            fillOpacity={FILL_OPACITY}
            stroke={accent}
            strokeWidth={HOVER_OUTLINE_WIDTH}
            strokeLinejoin="round"
          />
        ) : (
          <>
            <polyline
              data-canopy-hover-fill=""
              points={points}
              fill="none"
              stroke={accent}
              strokeOpacity={FILL_OPACITY}
              strokeWidth={shape.strokeWidth}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <polyline
              points={points}
              fill="none"
              stroke={accent}
              strokeWidth={HOVER_OUTLINE_WIDTH}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </>
        )}
      </svg>
      {label !== null && (
        <HoverLabel
          anchor={{ at: { left: at.x, top: at.y }, align: 'translate(-50%, -50%)' }}
          flat={flat}
        >
          {label}
        </HoverLabel>
      )}
    </div>
  );
}
