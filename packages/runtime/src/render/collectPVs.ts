// The PVs a rendered screen shows, read from its IR: every widget's PV
// channels, the PVs its rules watch, and the inputs of the formulas it uses,
// with macros expanded exactly as ScreenRenderer expands them, through every
// embedded screen. A host uses it to offer "plot this screen's PVs".
//
// `expandScreen` is the one executable definition of what the renderer
// mounts: every node of every screen instance (the top screen, then each
// embedded screen in document order) with its macro-substituted base props.
// It does not descend into the children of an `embedded-display` (its embed
// expands through `file`, narrowed to one group by its `group`, see
// embedGroup.ts), of an `unknown-widget` or of a type the renderer has no
// mapping for: the renderer mounts none of them. A base-hidden node
// (base props `visible: false`) is not listed and nothing under it is; a
// base-hidden embed is not expanded, but it keeps its index in the instance
// keys of its siblings. `collectScreenPVs` is its PV view.
// `__fixtures__/expand-vectors.json` pins it for the other implementations of
// the walk.
//
// One group per screen instance, each PV listed once, in the first group that
// shows it. Names that are not PVs are left out: `loc://` locals, `formula://`
// formula references (their input PVs are listed instead) and names with an
// unresolved macro. Widget actions are not read: what a button writes is not
// what the screen shows. An embedded screen that fails to load, is too deep
// or embeds itself is skipped, as the renderer would show an error box; it
// keeps its index in the instance keys of its siblings.

import { isSupportedSchemaVersion } from '@slaclab/canopy-screen-ir';
import type {
  FormulaDeclaration,
  MacroValues,
  PropertyValue,
  Rule,
  ScreenJSON,
  WidgetNode,
} from '@slaclab/canopy-screen-ir';
import {
  childMacros,
  hasMacro,
  hostInfoOf,
  newDisplayId,
  resolveScreenMacros,
  substituteMacros,
  substituteMarked,
  substituteOnce,
  substitutePlaceholder,
  substitutedValues,
  withoutMarks,
  withoutReferences,
  VALUE_END,
  VALUE_START,
  substituteProps,
  topScreenMacros,
} from '../macros.js';
import { isLocalChannel } from '../channels.js';
import { formulaName, isFormulaRef } from '../formulaRef.js';
import { baseVisible } from '../rules/applyRules.js';
import { selectGroup } from './embedGroup.js';
import { irMapManifest } from './irMap.js';
import { resolveAgainstChain } from './resolveRef.js';
import type { ResolveScreen } from './ScreenRenderer.js';

/** How a PV appears on the screen; a host may rank by it. */
export type ScreenPVRole =
  /** Shown as a value: a label, meter, gauge, bar, tank, thermometer. */
  | 'readback'
  /** Plotted by a waveform or XY plot. */
  | 'plot'
  /** Written by an input: text entry, slider, spinbox, button, checkbox, menu. */
  | 'control'
  /** Shown as a state: an LED or a byte indicator. */
  | 'status'
  /** Watched by a rule (colour, visibility, ...). */
  | 'rule'
  /** An input of a formula the screen uses. */
  | 'formula'
  /** A channel of any other widget. */
  | 'other';

export interface ScreenPV {
  name: string;
  role: ScreenPVRole;
}

export interface ScreenPVGroup {
  /** The embed chain to this instance (`''` for the top screen), unique per group. */
  key: string;
  /** The screen's title. */
  title: string;
  /** The embedding node's macros (`NAME=value, ...`), '' for the top screen. */
  detail: string;
  /** 0 for the top screen, 1 for a screen it embeds, ... */
  depth: number;
  pvs: ScreenPV[];
}

export interface ExpandScreenOptions {
  /** Caller macro values, as given to ScreenRenderer. */
  macros?: Record<string, string>;
  /** The `$(DID)` value, as given to ScreenRenderer (default: a new display ID). */
  displayId?: string;
  /** Resolves embedded screens; without it they are skipped. */
  resolveScreen?: ResolveScreen;
  /** Embedding depth cap, as ScreenRenderer's (default 8). */
  maxDepth?: number;
  /** Root-relative path of the top document, as ScreenRenderer's. */
  screenPath?: string;
  /**
   * The nodes the host hides, as ScreenRenderer's `hideNode`: such a node is
   * left out with everything under it (an embed under it is not expanded) and
   * listed in `hidden`. The instance keys of the other embeds do not change.
   */
  hideNode?: (node: WidgetNode) => boolean;
}

/** Options of `collectScreenPVs`: the same as `expandScreen`'s. */
export type CollectScreenPVsOptions = ExpandScreenOptions;

/** One node the renderer mounts, in one screen instance. */
export interface ExpandedNode {
  /** The instance's key (`''` for the top screen), as `ScreenPVGroup.key`. */
  instance: string;
  nodeId: string;
  type: string;
  /** Base props, macro-substituted; no rule applied. */
  props: Record<string, PropertyValue>;
  /**
   * The declaring document's resolved ref: `screenPath` (`''` without it) for
   * the top screen, the ref handed to `resolveScreen` for an embedded one.
   */
  screenRef: string;
  /** `ruleChannels` of the node's rules under its instance's macros. */
  ruleChannels: string[];
}

export interface ExpandedScreen {
  nodes: ExpandedNode[];
  groups: ScreenPVGroup[];
  /** The outermost nodes `hideNode` hid, each as it would be mounted if shown. */
  hidden: ExpandedNode[];
}

/** One `embedded-display` of a screen instance that takes an instance index. */
export interface EmbedSlot {
  node: WidgetNode;
  /** Position among the instance's embeds: the instance key's `<index>`. */
  index: number;
  /** The authored file, as `embedFile` substitutes it. */
  file: string;
  /** The node's `macros` prop as written (`childMacros` resolves its values). */
  nodeMacros: Record<string, string> | undefined;
  /** The node's `group` prop, macro-substituted: the one group of the screen it shows. */
  group: string | undefined;
}

const ROLE_BY_TYPE: Record<string, ScreenPVRole> = {
  'pv-label': 'readback',
  'pv-progress-bar': 'readback',
  'pv-meter': 'readback',
  'pv-gauge': 'readback',
  'pv-tank': 'readback',
  'pv-thermometer': 'readback',
  'pv-table': 'readback',
  'analog-clock': 'readback',
  'waveform-table': 'readback',
  'live-image': 'readback',
  'waterfall-plot': 'readback',
  'waveform-plot': 'plot',
  'xy-plot': 'plot',
  'pv-array-plot': 'plot',
  'strip-chart': 'plot',
  'pv-text-input': 'control',
  'pv-slider': 'control',
  'pv-spinbox': 'control',
  'pv-scrollbar': 'control',
  'pv-button': 'control',
  'pv-checkbox': 'control',
  'pv-enum-combobox': 'control',
  'pv-toggle': 'control',
  'pv-radio-group': 'control',
  'pv-tabs': 'control',
  'pv-led': 'status',
  'pv-multi-state-led': 'status',
  'pv-byte-led': 'status',
  'regular-button': 'status',
};

/** The role a widget of IR type `type` gives its channels. */
export function pvRoleOf(type: string): ScreenPVRole {
  return ROLE_BY_TYPE[type] ?? 'other';
}

// Prop keys that name a PV channel, at any depth (plot curves nest them):
// `pv`, `pvName`, `channel`, `x_channel`/`y_channel`, `y_channels` and
// `channels` and any `*Channels` array (one channel per item: a live image's
// `roiReadChannels`, `roiWriteChannels`), `readbackPV`, `controlPV`,
// `labelsChannel`, ...
const CHANNEL_KEY =
  /^(pv|pvName|channels?|[A-Za-z0-9]+_channels?|[a-z][A-Za-z0-9]*(Channels?|PV))$/;
// Props never read for channels: actions write, rules are read separately,
// an embed's macros are values for the child, not PVs of this screen, and the
// channels of a hover label are subscribed only while the label shows.
const SKIPPED_PROPS = new Set(['actions', 'macros', 'rules', 'hoverLabelLines']);

const EMBED_TYPE = 'embedded-display';
const UNKNOWN_TYPE = 'unknown-widget';
const RENDERER_NATIVE_TYPES: ReadonlySet<string> = new Set(['absolute-canvas', EMBED_TYPE]);

/**
 * The IR types the renderer maps onto a widget (its `TYPE_MAP`), sorted.
 * `absolute-canvas` and `embedded-display` are drawn by the renderer itself
 * and not listed; any other type is unmapped and renders as a placeholder.
 */
export function mappedTypes(): string[] {
  return Object.keys(irMapManifest()).filter((type) => !RENDERER_NATIVE_TYPES.has(type));
}

let mappedSet: ReadonlySet<string> | undefined;

/**
 * A node the renderer draws as a placeholder: `unknown-widget`, or a type that
 * is neither mapped nor renderer-native. Never decided by the widget registry.
 */
function isUnmapped(type: string): boolean {
  mappedSet ??= new Set(mappedTypes());
  return type === UNKNOWN_TYPE || (!mappedSet.has(type) && !RENDERER_NATIVE_TYPES.has(type));
}

/** Whether the renderer mounts a node's children (see the module comment). */
function mountsChildren(type: string): boolean {
  return type !== EMBED_TYPE && !isUnmapped(type);
}

/** A channel a node's props name: the prop key it sits under and the object holding it. */
export interface ChannelSource {
  readonly name: string;
  readonly key: string;
  /** The object the key belongs to (a plot curve, say); null for a top-level prop. */
  readonly owner: Readonly<Record<string, PropertyValue>> | null;
}

function channelsOf(
  value: PropertyValue,
  key: string | undefined,
  out: ChannelSource[],
  owner: ChannelSource['owner'] = null
): void {
  if (typeof value === 'string') {
    if (key !== undefined && CHANNEL_KEY.test(key)) out.push({ name: value, key, owner });
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) channelsOf(item as PropertyValue, key, out, owner);
    return;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Readonly<Record<string, PropertyValue>>;
    for (const [k, v] of Object.entries(record)) {
      if (!SKIPPED_PROPS.has(k)) channelsOf(v, k, out, record);
    }
  }
}

/**
 * `nodeChannels` with where each name was found, in the same order: trimmed,
 * blanks dropped, nothing else filtered.
 */
export function nodeChannelSources(
  nodeType: string,
  substitutedProps: Readonly<Record<string, PropertyValue>>
): ChannelSource[] {
  if (nodeType === EMBED_TYPE || isUnmapped(nodeType)) return [];
  const found: ChannelSource[] = [];
  for (const [key, value] of Object.entries(substitutedProps)) {
    if (!SKIPPED_PROPS.has(key)) channelsOf(value, key, found);
  }
  return found
    .map((source) => ({ ...source, name: source.name.trim() }))
    .filter((source) => source.name !== '');
}

/**
 * The PV channels a node's props name, in prop order: trimmed, blanks
 * dropped, `loc://` / `formula://` names and unresolved macros kept. `props` are
 * already macro-substituted. An `embedded-display`, an `unknown-widget` and an
 * unmapped type have none (the renderer mounts no widget for them).
 */
export function nodeChannels(
  nodeType: string,
  substitutedProps: Readonly<Record<string, PropertyValue>>
): string[] {
  return nodeChannelSources(nodeType, substitutedProps).map((source) => source.name);
}

/**
 * The channels a node's rules watch, in rule order: each conditional rule's
 * `pvs[].name` and each formula rule's bindings, macro-substituted with the
 * node's instance macros, trimmed, blanks dropped. Not deduplicated; a
 * `formula://` name is kept as written (not expanded into its formula's inputs).
 */
export function ruleChannels(
  rules: readonly Rule[] | undefined,
  formulas: readonly FormulaDeclaration[] | undefined,
  macros: MacroValues
): string[] {
  const out: string[] = [];
  for (const rule of rules ?? []) {
    if ('formula' in rule) {
      const name = formulaName(rule.formula);
      const formula = formulas?.find((f) => f.name === name);
      for (const binding of Object.values(formula?.bindings ?? {})) {
        out.push(substituteMacros(binding, macros));
      }
    } else {
      for (const pv of rule.pvs) out.push(substituteMacros(pv.name, macros));
    }
  }
  return out.map((name) => name.trim()).filter((name) => name !== '');
}

/**
 * The channels a node's `visible` rules read, in rule order: a conditional
 * rule's `pvs[].name`, a formula rule's bindings, macro-substituted with the
 * node's instance macros, trimmed, blanks dropped. Unlike `ruleChannels`, a
 * `formula://` name among them is expanded to the channels its declaration
 * binds, recursively (a formula met again on the way is not re-expanded); a
 * `formula://` pv the screen does not declare is kept as written, and a
 * formula rule naming an undeclared formula reads nothing.
 */
export function visibleRuleChannels(
  rules: readonly Rule[] | undefined,
  formulas: readonly FormulaDeclaration[] | undefined,
  macros: MacroValues
): string[] {
  const out: string[] = [];
  const expanding = new Set<string>();
  const expandFormula = (name: string): boolean => {
    const formula = formulas?.find((f) => f.name === name);
    if (formula === undefined) return false;
    if (expanding.has(name)) return true;
    expanding.add(name);
    for (const binding of Object.values(formula.bindings ?? {})) {
      add(substituteMacros(binding, macros));
    }
    expanding.delete(name);
    return true;
  };
  const add = (raw: string): void => {
    const name = raw.trim();
    if (name === '') return;
    if (isFormulaRef(name) && expandFormula(formulaName(name))) return;
    out.push(name);
  };
  for (const rule of rules ?? []) {
    if (rule.targetProperty !== 'visible') continue;
    if ('formula' in rule) {
      expandFormula(formulaName(rule.formula));
    } else {
      for (const pv of rule.pvs) add(substituteMacros(pv.name, macros));
    }
  }
  return out;
}

/**
 * An embed's file as the renderer resolves it: the node's `file` with the
 * macros the node hands its screen (`childMacros` of the declaring
 * instance's macros and the node's `macros` list), as Phoebus expands an
 * embedded display's file with the widget's own macros; a `file` a rule
 * gives is substituted the same way. `undefined` when the prop is missing,
 * empty or not a string. Every file must come out a plain path
 * (`isPlainScreenPath`): no URL, other host or backslash. A file the screen
 * writes (the node's `file`, a `file` rule's default or arm value) keeps its
 * own dot segments; its macro values must be plain (`plainMacroValues`), so
 * none climbs out of the screens: the screens' base is the host's and is not
 * known here. Any other file a rule gives (a formula's output, from live
 * data) is read as such a value: plain, with no dot segment and nothing to
 * expand. No file holds a value mark (`VALUE_START`, `VALUE_END`). Else it
 * is `undefined` too. The one substitution ScreenRenderer and
 * `expandScreen` share.
 */
export function embedFile(
  node: WidgetNode,
  substitutedProps: Readonly<Record<string, unknown>>,
  macros: MacroValues
): string | undefined {
  const file = substitutedProps.file;
  if (typeof file !== 'string') return undefined;
  const authored = node.props.file;
  // The base `file` was substituted with `macros` alone; start again from the
  // authored text unless a rule replaced it.
  const written = typeof authored === 'string' && substituteMacros(authored, macros) === file;
  const template = written ? authored : file;
  // The marks tell values from the template's text below; a file holds none.
  if (template.includes(VALUE_START) || template.includes(VALUE_END)) return undefined;
  if (!written && !ruleWrites(node, file)) {
    // Not text the screen writes: data. Nothing expanded, and plain as a
    // value is: no dot segment at all.
    if (hasMacro(file) || !isPlainScreenPath(file)) return undefined;
    return plainValue(file) && dotSegments(file) === '' ? file : undefined;
  }
  const handed = childMacros(macros, embedNodeMacros(substitutedProps));
  // Twice, so a file macro whose value names another macro resolves too.
  const once = substituteOnce(template, handed);
  const ref = substituteOnce(once, handed);
  if (ref === '' || !isPlainScreenPath(ref)) return undefined;
  if (hasMacro(template)) {
    // A value may name other macros, whole (`${B}`, `$(B)`), and holds no
    // other `$`, bracket or brace; the values those names give hold none at
    // all. So the second pass expands only what a value names, never a
    // reference assembled from pieces or a default inside a value.
    const named = /[$(){}]/;
    if (substitutedValues(template, handed).some((v) => named.test(withoutReferences(v))))
      return undefined;
    if (substitutedValues(once, handed).some((v) => named.test(v))) return undefined;
    // The file as expanded holds exactly the template's own dot segments: a
    // default the template writes is checked here too.
    if (dotSegments(ref) !== dotSegments(substitutePlaceholder(template, 'm'))) return undefined;
    if (Object.values(handed).some((v) => v.includes(VALUE_START) || v.includes(VALUE_END)))
      return undefined;
    // Both passes again with every value marked: they must give the same
    // file (a value that changes how the second pass reads it, by a `$` or a
    // backslash at its edge, does not), and every value in it must be plain,
    // a value read under a name built of another (`$(P$(I))`) included.
    const marked = substituteMarked(substituteMarked(template, handed), handed);
    if (withoutMarks(marked) !== ref || !plainMacroValues(marked)) return undefined;
  }
  return ref;
}

/** Whether a rule of `node` that sets `file` writes `file` as its default or an arm's value. */
function ruleWrites(node: WidgetNode, file: string): boolean {
  return (node.rules ?? []).some(
    (rule) =>
      rule.targetProperty === 'file' &&
      (String(rule.default) === file ||
        ('conditions' in rule && rule.conditions.some((arm) => String(arm.value) === file)))
  );
}

/**
 * Whether the macro values in `marked` (a file `substituteMarked` expanded)
 * are plain: no control character, space, DEL, backslash or encoded
 * separator (`%2f`, `%5c`); no `.` or `..` segment (`%2e` decoded once, in
 * either case) that a value makes or helps make; and no empty value right
 * before a `/`. The template's own dot segments stay allowed.
 */
function plainMacroValues(marked: string): boolean {
  let depth = 0;
  let segment = '';
  // Whether a value wrote any part of `segment`.
  let fromValue = false;
  const segmentOk = () => !fromValue || dotSegment(segment) === undefined;
  let valueStart = -1;
  for (let i = 0; i < marked.length; i++) {
    const c = marked[i]!;
    if (c === VALUE_START) {
      if (depth === 0) valueStart = i;
      depth += 1;
      fromValue = true;
    } else if (c === VALUE_END) {
      depth -= 1;
      // A value that supplies a default's `=` splits its marks; refused on
      // purpose, even when the default it opens is harmless.
      if (depth < 0) return false;
      if (depth === 0) {
        const value = marked.slice(valueStart + 1, i).replace(/[\uE000\uE001]/g, '');
        if (!plainValue(value)) return false;
        if (value === '' && marked[i + 1] === '/') return false;
      }
    } else if (c === '/') {
      if (!segmentOk()) return false;
      segment = '';
      fromValue = depth > 0;
    } else {
      segment += c;
      if (depth > 0) fromValue = true;
    }
  }
  return depth === 0 && segmentOk();
}

/** A value with no control character, space, DEL, backslash or encoded separator (`%2f`, `%5c`). */
function plainValue(value: string): boolean {
  // eslint-disable-next-line no-control-regex
  return !/[\x00-\x20\x7f\\]|%2f|%5c/i.test(value);
}

/** The base `isPlainScreenPath` resolves a ref against; only its origin matters. */
const PLAIN_PATH_BASE = 'https://x.invalid/a/b/';

/** The `.` and `..` segments of `ref`'s path, in order, as one string. */
function dotSegments(ref: string): string {
  return (ref.split(/[?#]/, 1)[0] ?? '')
    .split('/')
    .map(dotSegment)
    .filter((dot) => dot !== undefined)
    .join('/');
}

/** A `.` or `..` segment, `%2e` decoded once in either case. */
function dotSegment(segment: string): '.' | '..' | undefined {
  const decoded = segment.replace(/%2e/gi, '.');
  return decoded === '.' || decoded === '..' ? decoded : undefined;
}

/**
 * Whether `ref` is a relative or root-relative path. It holds no control
 * character, space, DEL or backslash (the URL parser drops tabs and newlines
 * and reads `\` as `/`, so these can hide a host), and resolving it against
 * a URL keeps that URL's origin: no scheme, no host. Dot segments (`%2e`
 * decoded) fold away when the ref is resolved, and a leading `..` climbs out
 * of the declaring screen's folder, so the first segment that is not a dot
 * segment must not hold a `:` either (`./https:/x`, `a/../https:/x`).
 */
export function isPlainScreenPath(ref: string): boolean {
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x20\x7f\\]/.test(ref)) return false;
  let origin: string;
  try {
    origin = new URL(ref, PLAIN_PATH_BASE).origin;
  } catch {
    return false;
  }
  if (origin !== new URL(PLAIN_PATH_BASE).origin) return false;
  const folded: string[] = [];
  for (const segment of (ref.split(/[?#]/, 1)[0] ?? '').split('/')) {
    const dot = dotSegment(segment);
    if (segment === '' || dot === '.') continue;
    if (dot === '..' && folded.length > 0 && folded[folded.length - 1] !== '..') folded.pop();
    else folded.push(dot ?? segment);
  }
  return !(folded.find((segment) => segment !== '..') ?? '').includes(':');
}

/**
 * An embed node's `macros` prop, when it is an object: the list as written
 * (`substituteProps` leaves its values alone), for `childMacros`.
 */
export function embedNodeMacros(
  substitutedProps: Readonly<Record<string, unknown>>
): Record<string, string> | undefined {
  const macros = substitutedProps.macros;
  return macros && typeof macros === 'object' && !Array.isArray(macros)
    ? (macros as Record<string, string>)
    : undefined;
}

/**
 * Whether a node is base-hidden: its macro-substituted base props carry a
 * `visible` that hides it (`false`, or a substituted text `baseVisible` reads
 * as false: `${SHOW=false}` with SHOW unset). The renderer mounts nothing for
 * such a node. A rule that hides a node at run time does not make it
 * base-hidden.
 */
export function isBaseHidden(substitutedProps: Readonly<Record<string, unknown>>): boolean {
  return !baseVisible(substitutedProps.visible);
}

/**
 * Visit the nodes the renderer mounts in one document, in document order,
 * with their substituted base props. A base-hidden node (`isBaseHidden`) is
 * not visited and not descended into; `hidden`, when given, is called with it
 * instead (never with a node under it). A visit that returns `false` leaves
 * the node's children out.
 */
export function walkMounted(
  root: WidgetNode,
  macros: MacroValues,
  visit: (node: WidgetNode, props: Record<string, PropertyValue>) => unknown,
  hidden?: (node: WidgetNode, props: Record<string, PropertyValue>) => void
): void {
  const walk = (node: WidgetNode, chain: readonly string[]): void => {
    if (chain.includes(node.id)) return; // aliased node, as the renderer guards
    const props = substituteProps(node.props, macros);
    if (isBaseHidden(props)) {
      hidden?.(node, props);
      return;
    }
    if (visit(node, props) === false || !mountsChildren(node.type)) return;
    for (const child of node.children ?? []) walk(child, [...chain, node.id]);
  };
  walk(root, []);
}

/**
 * The embeds of one screen instance to expand, in document order: every
 * mounted `embedded-display` whose base (un-rule-patched) `file` is a
 * non-empty string. The index is taken before any load, cycle or depth
 * check, so an embed that fails keeps its siblings' keys. A base-hidden embed
 * with such a `file` reserves its index too but yields no slot (it is not
 * expanded); an embed under a base-hidden node takes no index.
 */
export function embedOrder(doc: ScreenJSON, macros: MacroValues): EmbedSlot[] {
  const slots: EmbedSlot[] = [];
  let next = 0;
  const fileOf = (node: WidgetNode, props: Record<string, PropertyValue>): string | undefined =>
    node.type === EMBED_TYPE ? embedFile(node, props, macros) : undefined;
  walkMounted(
    doc.root,
    macros,
    (node, props) => {
      const file = fileOf(node, props);
      if (file === undefined) return;
      const group = typeof props.group === 'string' ? props.group : undefined;
      slots.push({ node, index: next, file, nodeMacros: embedNodeMacros(props), group });
      next += 1;
    },
    (node, props) => {
      if (fileOf(node, props) !== undefined) next += 1;
    }
  );
  return slots;
}

/** The instance key of the screen an embed loads, under its parent instance's key. */
export function embedInstanceKey(parentKey: string, index: number, nodeId: string): string {
  return `${parentKey}/${index}:${nodeId}`;
}

/** `NAME=value, ...` over the names of an embed's macro list, with their resolved values. */
function macroSummary(
  list: Readonly<Record<string, string>> | undefined,
  resolved: MacroValues
): string {
  return Object.keys(list ?? {})
    .map((name) => `${name}=${resolved[name] ?? ''}`)
    .join(', ');
}

/** One screen instance's PV list, deduplicated against `seen`. */
class GroupBuilder {
  readonly pvs: ScreenPV[] = [];
  private readonly formulasUsed = new Set<string>();
  private readonly seen: Set<string>;
  private readonly formulas: readonly FormulaDeclaration[] | undefined;
  private readonly macros: MacroValues;

  constructor(
    seen: Set<string>,
    formulas: readonly FormulaDeclaration[] | undefined,
    macros: MacroValues
  ) {
    this.seen = seen;
    this.formulas = formulas;
    this.macros = macros;
  }

  add(raw: string, role: ScreenPVRole): void {
    const name = raw.trim();
    if (name === '' || isLocalChannel(name) || hasMacro(name)) return;
    if (isFormulaRef(name)) {
      this.useFormula(formulaName(name));
      return;
    }
    if (this.seen.has(name)) return;
    this.seen.add(name);
    this.pvs.push({ name, role });
  }

  /** The inputs of the named formula (and of formulas it references). */
  useFormula(name: string): void {
    if (this.formulasUsed.has(name)) return;
    this.formulasUsed.add(name);
    const formula = this.formulas?.find((f) => f.name === name);
    for (const binding of Object.values(formula?.bindings ?? {})) {
      this.add(substituteMacros(binding, this.macros), 'formula');
    }
  }

  /** The PVs of `ruleChannels`, with a formula's inputs expanded through `formula://` names. */
  rules(rules: readonly Rule[] | undefined): void {
    for (const rule of rules ?? []) {
      if ('formula' in rule) {
        this.useFormula(formulaName(rule.formula));
      } else {
        for (const pv of rule.pvs) this.add(substituteMacros(pv.name, this.macros), 'rule');
      }
    }
  }
}

interface Instance {
  screen: ScreenJSON;
  macros: MacroValues;
  depth: number;
  key: string;
  detail: string;
  /** Resolved ref of this document (`screenPath`, or `''`, for the top). */
  screenRef: string;
  /** Authored refs of the embedded screens down to this one. */
  chain: readonly string[];
  /** Resolved paths of every screen on the path (cycle guard). */
  ancestors: readonly string[];
}

/**
 * Every node the renderer mounts for `screen` with `options`, per screen
 * instance, and the PV groups `collectScreenPVs` returns (see the module
 * comment).
 */
export async function expandScreen(
  screen: ScreenJSON,
  options: ExpandScreenOptions = {}
): Promise<ExpandedScreen> {
  const { resolveScreen, maxDepth = 8, screenPath, hideNode } = options;
  const seen = new Set<string>();
  const groups: ScreenPVGroup[] = [];
  const nodes: ExpandedNode[] = [];
  const hidden: ExpandedNode[] = [];
  // Every instance's `hostValue` macros come from the top screen.
  const host = hostInfoOf(screen);

  async function visit(instance: Instance): Promise<void> {
    const { screen: doc, macros } = instance;
    const group = new GroupBuilder(seen, doc.formulas, macros);
    // The nodes mounted with `hideNode`: an embed under a hidden node is not.
    const mounted = new Set<WidgetNode>();

    walkMounted(doc.root, macros, (node, props) => {
      const expanded = {
        instance: instance.key,
        nodeId: node.id,
        type: node.type,
        props,
        screenRef: instance.screenRef,
        ruleChannels: ruleChannels(node.rules, doc.formulas, macros),
      };
      if (hideNode?.(node) === true) {
        hidden.push(expanded);
        return false;
      }
      mounted.add(node);
      nodes.push(expanded);
      const role = pvRoleOf(node.type);
      for (const name of nodeChannels(node.type, props)) group.add(name, role);
      group.rules(node.rules);
    });

    groups.push({
      key: instance.key,
      title: doc.metadata.title,
      detail: instance.detail,
      depth: instance.depth,
      pvs: group.pvs,
    });

    // Load this instance's embeds together, then visit them in document
    // order so groups and first occurrences follow the screen.
    if (!resolveScreen || instance.depth + 1 > maxDepth) return;
    const children = await Promise.all(
      embedOrder(doc, macros).map(async (slot): Promise<Instance | null> => {
        // An embed under a hidden node is not mounted: not expanded.
        if (!mounted.has(slot.node)) return null;
        const ref = resolveAgainstChain(screenPath, instance.chain, slot.file);
        if (instance.ancestors.includes(ref)) return null;
        let child: ScreenJSON;
        try {
          child = await resolveScreen(ref);
        } catch {
          return null;
        }
        if (!isSupportedSchemaVersion(child.schemaVersion)) return null;
        const handed = childMacros(macros, slot.nodeMacros);
        return {
          screen: selectGroup(child, slot.group),
          macros: resolveScreenMacros(child, handed, host),
          depth: instance.depth + 1,
          key: embedInstanceKey(instance.key, slot.index, slot.node.id),
          detail: macroSummary(slot.nodeMacros, handed),
          screenRef: ref,
          chain: [...instance.chain, slot.file],
          ancestors: [...instance.ancestors, ref],
        };
      })
    );
    for (const child of children) {
      if (child !== null) await visit(child);
    }
  }

  await visit({
    screen,
    macros: topScreenMacros(
      screen,
      options.macros ?? {},
      options.displayId ?? newDisplayId(),
      host
    ),
    depth: 0,
    key: '',
    detail: '',
    screenRef: screenPath ?? '',
    chain: [],
    ancestors: screenPath ? [resolveAgainstChain(undefined, [], screenPath)] : [],
  });
  return { nodes, groups, hidden };
}

/**
 * The PVs of `screen` as rendered with `options`, grouped per screen
 * instance (see the module comment).
 */
export async function collectScreenPVs(
  screen: ScreenJSON,
  options: CollectScreenPVsOptions = {}
): Promise<ScreenPVGroup[]> {
  return (await expandScreen(screen, options)).groups;
}
