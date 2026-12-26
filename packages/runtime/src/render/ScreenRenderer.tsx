// The Canopy screen renderer: ScreenJSON in, live screen out.
//
// Geometry model (prior art: the builder's LivePreview renderWidget walk):
// IR geometry is absolute canvas coordinates; children render nested inside
// their parent's wrapper, so the parent's absolute origin is subtracted to
// cancel the nesting offset. Z-order is the IR contract itself — array order
// of `children`, later siblings on top — which nested absolutely-positioned
// DOM siblings already honor, so no sorting or z-index is applied.
//
// Containment: every widget renders inside its own error boundary (a broken
// widget becomes a labeled red box, never a blank screen); unknown widget
// types render a labeled placeholder; embedded screens are resolved via the
// caller's `resolveScreen` with a depth cap and a ref-chain cycle guard.
//
// The renderer is service-agnostic: widgets consume live PVs through
// @slaclab/canopy-react context, rules consume the Formula Engine through the
// FormulaSubscriberContext — the composition root provides both. Each
// rendered screen (root and every embedded screen) wraps the PV context in a
// ScreenPVScope so `formula://<name>` widget channels evaluate that screen's own
// formulas with its own macros.
//
// Page selection: the top-level renderer owns one page-selection store, which
// keeps the page of every tab container, per screen instance, whether or not
// the container is mounted. Each
// instance provides its page scope and mounts its page channels inside its own
// ScreenPVScope (`PageInstance`).
//
// Presentation: `renderMode` (edm | carbon) is provided to every widget —
// embedded screens included — through the widget set's RenderModeContext;
// without the prop an enclosing provider (or the 'edm' default) applies. A
// converted Phoebus, EDM, caQtDM or Qt Designer screen draws its text in the
// profile's screen font.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  canopyDefaultFlat,
  isSupportedSchemaVersion,
  SUPPORTED_SCHEMA_VERSIONS,
} from '@slaclab/canopy-screen-ir';
import type { ColorRole, FlatScheme } from '@slaclab/canopy-screen-ir';
import type {
  Geometry,
  MacroValues,
  PropertyValue,
  ScreenJSON,
  WidgetNode,
} from '@slaclab/canopy-screen-ir';
import type { FormulaDeclaration } from '@slaclab/canopy-screen-ir';
import {
  AssetResolverContext,
  CONFIRM_WRITES_PROP,
  COPY_CSV_LABEL,
  DISABLED_REASON,
  ENABLED_PROP,
  FRAMED_INSET_PROP,
  FieldMessageContext,
  LiveNodeContext,
  LiveRegistryContext,
  asksToConfirm,
  dialogText,
  isDisabled,
  liveChannels,
  PVServiceContext,
  RenderModeContext,
  PageSelectionContext,
  PageSelectionStore,
  widgetKey,
  PASTE_CSV_LABEL,
  SelfDisabledContext,
  Staging,
  WRITES_INERT_PROP,
  createTableMenuHandle,
  passwordUnavailable,
  useLiveNode,
  useWriteGate,
  widgetRegistry,
  writePasswordOf,
  writesBlockedReason,
} from '@slaclab/canopy-screen-widgets';
import type {
  LiveNodeFacts,
  LiveRegistry,
  RenderMode,
  ResolveAsset,
  TableMenuHandle,
} from '@slaclab/canopy-screen-widgets';
import { isStagingAction, readNodeActions } from '../actions/staged.js';
import { readPVValue } from '../actions/readValue.js';
import type { RuntimeAction } from '../actions/staged.js';
import {
  childMacros,
  hostInfoOf,
  newDisplayId,
  resolveScreenMacros,
  substituteProps,
  topScreenMacros,
} from '../macros.js';
import type { ScreenHostInfo } from '../macros.js';
import { applyRuleOutputs } from '../rules/applyRules.js';
import { useWidgetRulesState } from '../rules/useWidgetRules.js';
import { ActionHostContext } from '../actions/ActionHostContext.js';
import { dispatchActions, unavailableReason } from '../actions/dispatch.js';
import { usePVLink, usePVLinkState } from '../pv/usePVLinkState.js';
import type { PVLinkState } from '../pv/usePVLinkState.js';
import {
  combineLinkStates,
  drawsCue,
  memberLinkChannels,
  memberLinkState,
  nodeLinkChannels,
  ruleLinkState,
} from './linkState.js';
import {
  DIMMED_OPACITY,
  HOVER_LABEL_LAYER_STYLE,
  drawFieldMessage,
  HoverLabelLayerContext,
  HoverLayer,
  RestingOutline,
  ShapeHoverLayer,
  hoverChannelNames,
  hoverChip,
  hoverChipContent,
  hoverLabel,
  nodeHitShape,
  hoverOutlineWidth,
  restingOutline,
  restingOutlineWidth,
} from './hover.js';
import type { HoverLevel } from './hover.js';
import { hoverLabelPlacement } from './labelPlacement.js';
import { HoverGroupStore, HoverGroupStoreContext, useHoverGroup } from './hoverGroups.js';
import {
  HOVER_OWN_LABEL_ATTR,
  PositionHoverStore,
  PositionHoverStoreContext,
  usePositionHover,
} from './positionHover.js';
import { reportOf, useFormulaChannelReport, vectorInputsText } from './vectorInputs.js';
import { mapIRWidget } from './irMap.js';
import { isQtSource, sourceLook } from './sources.js';
import { ScreenPVScope } from './ScreenPVScope.js';
import { FormulaAnswerContext, FormulaAnswerStore } from '../screenPVSeeds.js';
import { resolveRole, resolveRoles } from '../theme/resolveRoles.js';
import { TEXT_ROLE, withDefaultRoles } from '../theme/defaultRoles.js';
import { SchemeContext } from '../theme/schemeContext.js';
import { getMode, subscribe as subscribeMode } from '../theme/modeStore.js';
import { READ_ONLY_BAND, ReadOnlyFrame } from './readOnlyFrame.js';
import { withQtMacroSpelling } from './qtMacroSpelling.js';
import { ScreenModeContext, screenCanvasOf, screenModeOf, useDrawnMode } from './screenMode.js';
import { useSchemeStyleSheet } from '../theme/schemeStyleSheet.js';
import { rebaseThroughEmbed, resolveAgainstChain } from './resolveRef.js';
import { embedFit, embedResize } from './embedFit.js';
import { selectGroup } from './embedGroup.js';
import type { EmbedResize } from './embedFit.js';
import {
  DeviceMenu,
  DeviceStore,
  DeviceStoreContext,
  InheritedDeviceContext,
  deviceOf,
  linkedOutline,
  useDeviceFocused,
  useDeviceHover,
  useRegisterDeviceChannels,
} from './device.js';
import { MenuIndicator, actionName, actionsOnMenu, offersMenu } from './actionMenu.js';
import { PopupMenu } from './popupMenu.js';
import type { MenuAnchor, MenuItem } from './popupMenu.js';
import {
  HoverDetailsContext,
  ScreenMenu,
  ScreenMenuStore,
  isEditable,
  useHoverDetailsEntry,
} from './hoverDetails.js';
import { besideModifier } from './besideClick.js';
import { PvMenu, copyText, pvMenuChannels } from './pvMenu.js';
import {
  HoverDisplay,
  hoverDisplayFile,
  hoverDisplayMacros,
  readHoverDisplay,
} from './hoverDisplay.js';
import type { HoverDisplaySpec } from './hoverDisplay.js';
import { MacroChooser } from './macroChooser.js';
import { LinkCue } from './linkCue.js';
import { ReplacedMacroStore, ReplacedMacrosContext } from './replacedMacros.js';
import { ComputedMenu, InputsPanel, computedValueOf } from './computedMenu.js';
import { composedService, compositionsOf } from './elementChannels.js';
import type { ComputedValue } from './computedMenu.js';
import type { PvMenuChannel } from './pvMenu.js';
import {
  embedFile,
  embedInstanceKey,
  embedNodeMacros,
  embedOrder,
  isBaseHidden,
  nodeChannelSources,
  pvRoleOf,
  ruleChannels,
} from './collectPVs.js';
import { VisibilityUnknownOutline } from './visibilityOutline.js';
import {
  PlaceholderBox,
  fileNameOf,
  loadFailure,
  ErrorBox,
  WidgetErrorBoundary,
} from './nodeBoxes.js';
import {
  hasMachineWrite,
  hasWrite,
  MACRO_CHOOSER,
  WAVEFORM_TABLE,
  isWriter,
  FADED_WHEN_DISABLED,
  READ_ONLY_CONTROLS,
} from './nodeWrites.js';
import { useHeldActionChannels } from './heldActionChannels.js';
import {
  useStagingChanges,
  stagingScopes,
  useStagingInstance,
  docToken,
  PageInstance,
  useWritesInertReason,
} from './screenInstance.js';
import {
  screenFontOf,
  screenFontStyle,
  fixedFontStyle,
  LightZone,
  canvasStyle,
  windowRootStyle,
  ModeZone,
} from './screenRoot.js';

/**
 * Resolves an embedded screen reference. The runtime passes the node's `file`
 * prop already resolved against its declaring document (see `screenPath`).
 */
export type ResolveScreen = (ref: string) => Promise<ScreenJSON>;

export interface ScreenRendererProps {
  screen: ScreenJSON;
  /** Caller macro values; merged over the screen's declared defaults. */
  macros?: Record<string, string>;
  /**
   * The value of the built-in `$(DID)` macro; give `collectScreenPVs` the
   * same. Default: a new display ID for each mount (`newDisplayId`).
   */
  displayId?: string;
  /** Required for `embedded-display` nodes; without it they show an error box. */
  resolveScreen?: ResolveScreen;
  /**
   * Maps asset references (image filenames) to fetchable URLs. Without it
   * filenames are used as-is, so only already-URL references render.
   */
  resolveAsset?: ResolveAsset;
  /** Embedding depth cap (default 8). */
  maxDepth?: number;
  /**
   * Presentation mode for every widget of the screen (alarm presentation,
   * text metrics; see the widget set's RENDER_PROFILES). Default: an
   * enclosing RenderModeContext, else 'edm'.
   */
  renderMode?: RenderMode;
  /**
   * Root-relative path of this document. Embedded refs are resolved against
   * the document that declares them and handed to `resolveScreen` in
   * root-relative form. Omitted, paths come out relative to this document's
   * directory, which is what a top-document-relative resolver expects.
   */
  screenPath?: string;
  /**
   * Flat color scheme that color roles in props resolve against (default:
   * `canopyDefaultFlat`). Read by this top root only; embedded screens
   * inherit it.
   */
  colorScheme?: FlatScheme;
  /**
   * Nodes the host does not want drawn: a node for which it returns true
   * renders nothing, as a base-hidden node (`visible: false`) does. Its
   * place stays empty and nothing else moves; it subscribes nothing, its
   * rules do not run, and nothing under it is drawn. It is asked of every
   * node of this screen and of every screen embedded in it. Absent, every
   * node is drawn (or, under an enclosing ScreenRenderer, that one's applies).
   * A new function re-renders every node; keep its identity stable.
   */
  hideNode?: (node: WidgetNode) => boolean;
  /**
   * The page's live registry: every mounted node of this screen, and of the
   * screens embedded in it, reports into it under its widget key
   * (`<instance key>#<node id>`). Absent, an enclosing ScreenRenderer's (or
   * an enclosing `LiveRegistryContext`'s) applies; with none, nothing reports.
   */
  liveRegistry?: LiveRegistry;
  /**
   * The pages a host asks the tab containers to show, by widget key, embedded
   * screens' included: each once, over the page the container opens on. A new
   * map is a new request, also on a screen that is drawn already.
   */
  openPages?: ReadonlyMap<string, number>;
}

interface EmbedContextValue {
  resolveScreen?: ResolveScreen;
  depth: number;
  /** Path of the top document the embed chain is folded from. */
  topScreenPath?: string;
  /** Authored refs of every embedded screen on the path, outermost first. */
  chain: readonly string[];
  /** Resolved paths of every screen on the embedding path (cycle guard). */
  ancestors: readonly string[];
  /**
   * The documents on the embedding path, the top one first (cycle guard): a
   * host that resolves refs itself gives no top path, so a screen embedding
   * itself is known by its document.
   */
  documents?: readonly ScreenJSON[];
  maxDepth: number;
  /**
   * This screen instance's key (`''` for the top screen): the
   * `expandScreen` / `collectScreenPVs` instance key of the same screen.
   */
  instanceKey: string;
  /**
   * This instance's indexed embeds (`embedOrder`, from base props, so a rule
   * never shifts a key): node -> its index in the child instance key.
   */
  embedIndex: ReadonlyMap<WidgetNode, number>;
  /** The face this screen instance draws in (`screenFontOf`); null = the house fonts. */
  screenFont: string | null;
  /** This screen instance's `metadata.source.type`; undefined outside a screen. */
  sourceType?: string;
  /**
   * The top screen's file and open time, which fill every embedded screen's
   * `hostValue` macros (caQtDM's are per window); undefined outside a screen.
   */
  host?: ScreenHostInfo;
}

const NO_EMBEDS: ReadonlyMap<WidgetNode, number> = new Map();

const EmbedContext = createContext<EmbedContextValue>({
  depth: 0,
  chain: [],
  ancestors: [],
  maxDepth: 8,
  instanceKey: '',
  embedIndex: NO_EMBEDS,
  screenFont: null,
});

/** The host's `hideNode`, for every node of the screen and its embeds. */
const HideNodeContext = createContext<((node: WidgetNode) => boolean) | undefined>(undefined);

/** The indexed embeds of one screen instance, keyed by node. */
function embedIndexOf(screen: ScreenJSON, macros: MacroValues): ReadonlyMap<WidgetNode, number> {
  const slots = embedOrder(screen, macros);
  if (slots.length === 0) return NO_EMBEDS;
  return new Map(slots.map((slot) => [slot.node, slot.index]));
}

/** Each document's JSON text, kept while the document lives. */
const documentText = new WeakMap<ScreenJSON, string>();

/** Whether `a` and `b` are one document: the same object, or equal JSON. */
function sameDocument(a: ScreenJSON, b: ScreenJSON): boolean {
  if (a === b) return true;
  if (a.id !== b.id) return false;
  const text = (doc: ScreenJSON) => {
    let t = documentText.get(doc);
    if (t === undefined) {
      t = JSON.stringify(doc);
      documentText.set(doc, t);
    }
    return t;
  };
  return text(a) === text(b);
}

// ── Widget node rendering ───────────────────────────────────────────────────

interface NodeViewProps {
  node: WidgetNode;
  macros: MacroValues;
  formulas: readonly FormulaDeclaration[] | undefined;
  /** Parent's absolute origin, subtracted to cancel the nesting offset. */
  parentOrigin?: { x: number; y: number };
  /** Widget-id chain from the root (defensive cycle guard for aliased nodes). */
  idChain: readonly string[];
}

// EDM/PyDM mouse semantics: graphics and static text NEVER intercept clicks,
// and container rectangles are hit-transparent outside their children —
// converted screens routinely draw frame/underline graphics OVER buttons
// (document order = z-order), and without this the topmost drawing swallows
// every real click (e.g. tab-selector rows under their decorative underline).
// Interactive wrappers set pointerEvents 'auto' explicitly so they stay
// clickable inside a pointer-transparent container.
const POINTER_TRANSPARENT_TYPES = new Set([
  // drawings + static content (no children, never interactive)
  'rectangle',
  'ellipse',
  'arc',
  'line',
  'polygon',
  'text-label',
  'image-view',
  // containers: the wrapper is transparent, the children re-enable themselves
  'group',
  'frame',
  'group-box',
  'qwidget-container',
  'scroll-area',
  'tabs',
]);

/**
 * The colour of the cue a `partial` / `disconnected` node draws (an inset
 * dashed outline): the scheme's DISCONNECTED role.
 */
const CUE_COLOR: ColorRole = { $role: 'DISCONNECTED', fallback: '#da1e28' };

/**
 * The wrapper attributes of every node: `data-node-id`, `data-instance` (the
 * screen instance's key, `''` for the top screen), on a node with prop
 * channels `data-pv` (the channels as subscribed, space-separated) and, on a
 * machine-bound node only, `data-pv-state`.
 */
function wrapperAttributes(
  nodeId: string,
  instance: string,
  channels: readonly string[],
  pvState: PVLinkState | null
): Record<string, string> {
  const attrs: Record<string, string> = { 'data-node-id': nodeId, 'data-instance': instance };
  if (channels.length > 0) attrs['data-pv'] = channels.join(' ');
  if (pvState !== null) attrs['data-pv-state'] = pvState;
  return attrs;
}

/** What a paste says when the browser gives the page no clipboard text. */
const CLIPBOARD_UNREADABLE = 'The clipboard cannot be read here';

/**
 * The rows a waveform table adds to its channel menu: "Copy Data as
 * CSV" always, "Paste Data as CSV" while the table can write now (its
 * widget has filled `handle.paste`). Each row reads the handle when it is
 * picked, so a table that stopped writing since the menu opened pastes
 * nothing.
 */
function tableMenuRows(handle: TableMenuHandle, showError: (text: string) => void): MenuItem[] {
  const copy: MenuItem = { label: COPY_CSV_LABEL, run: () => copyText(handle.copyCsv()) };
  if (handle.paste === null) return [copy];
  const paste = () => {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (clipboard?.readText === undefined) {
      showError(CLIPBOARD_UNREADABLE);
      return;
    }
    clipboard.readText().then(
      (text) => handle.paste?.(text),
      () => showError(CLIPBOARD_UNREADABLE)
    );
  };
  return [copy, { label: PASTE_CSV_LABEL, run: paste }];
}

/** The hover of a node whose staging actions have nothing to act on. */
const NOTHING_STAGED = 'nothing staged';
/** The hover of a node whose staging scope a run is writing now. */
const STAGED_BEING_WRITTEN = 'the staged values are being written';

/** How opaque a disabled button (`enabled: false`) is drawn: JavaFX's disabled look. */
const DISABLED_OPACITY = 0.4;

/** What a node's widget reports of itself: whether it disables itself, and why. */
interface SelfReport {
  off: boolean;
  /** Why a press on it does nothing, when it says: the node is inert with it. */
  reason: string | null;
}
const SELF_ON: SelfReport = { off: false, reason: null };

/**
 * A press on a disabled node (`enabled: false`, or under one): the node takes
 * no focus, so a read-only field shows no text cursor and no control a focus
 * ring, and the keyboard leaves whatever had it, as a press beside every
 * widget does. A field left so puts its channel's value back and writes
 * nothing; typing and Enter after the press reach no field. Keeping only the
 * first half (no focus here) would leave the keyboard in the field used
 * before, and Enter would write that field's channel.
 */
const PRESS_TAKES_NO_FOCUS = {
  onMouseDown: (e: MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  },
  // The click reaches no widget under the node either: a library control
  // (Carbon's drop-down) focuses itself on its own click. A disabled node runs
  // nothing on a click.
  onClickCapture: (e: MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
  },
};

/** The count badge of a node with staging actions: its top right corner. */
const STAGED_COUNT_STYLE: CSSProperties = {
  position: 'absolute',
  top: 2,
  right: 2,
  minWidth: 16,
  height: 16,
  padding: '0 4px',
  boxSizing: 'border-box',
  borderRadius: 8,
  font: '600 11px/16px var(--canopy-font-mono, monospace)',
  textAlign: 'center',
  color: 'var(--cds-text-inverse)',
  background: 'var(--cds-background-inverse)',
  pointerEvents: 'none',
};

/** The facts of a node no registry listens to: never reported. */
const NO_LIVE_FACTS: LiveNodeFacts = {
  nodeId: '',
  type: '',
  parent: null,
  rules: [],
  channels: [],
  visible: false,
  password: false,
};

function positionStyle(
  geometry: Geometry,
  parentOrigin: { x: number; y: number } | undefined,
  nodeType: string
): CSSProperties {
  return {
    position: 'absolute',
    left: geometry.x - (parentOrigin?.x ?? 0),
    top: geometry.y - (parentOrigin?.y ?? 0),
    width: geometry.width,
    height: geometry.height,
    pointerEvents: POINTER_TRANSPARENT_TYPES.has(nodeType) ? 'none' : 'auto',
  };
}

/**
 * True under a node the screen disables (`enabled` that disables, static or
 * by a rule): every node below, in its children and in the screen an embed
 * shows, is disabled too, whatever its own `enabled` says.
 */
const AncestorDisabledContext = createContext(false);

/**
 * Why a `visible` rule above has no current result, else null. It reaches
 * every node below, in its children and in the screen an embed shows: a
 * writer there is inert, with the cue and this as its hover, until the rule
 * answers. Other nodes ignore it. A node under such a rule is not drawn (its
 * ancestor is an outline only), so this is a second guard.
 */
const AncestorVisibleUnansweredContext = createContext<string | null>(null);

function renderChildren(
  node: WidgetNode,
  macros: MacroValues,
  formulas: readonly FormulaDeclaration[] | undefined,
  idChain: readonly string[]
): ReactNode[] | undefined {
  if (!node.children || node.children.length === 0) return undefined;
  const origin = { x: node.geometry.x, y: node.geometry.y };
  // IR z-order = array order; DOM order preserves it.
  return node.children.map((child) => (
    <WidgetNodeView
      key={child.id}
      node={child}
      macros={macros}
      formulas={formulas}
      parentOrigin={origin}
      idChain={idChain}
    />
  ));
}

/** Test seam: called with the node on every render of a mounted (not base-hidden) node. */
let widgetRenderProbe: ((node: WidgetNode) => void) | null = null;

/**
 * Installs (or, with `null`, removes) a function every mounted node's view
 * calls on each render. A no-op when unset; render-count tests use it.
 */
export function __setWidgetRenderProbe(fn: ((node: WidgetNode) => void) | null): void {
  widgetRenderProbe = fn;
}

/**
 * A node of the screen. A base-hidden node (`isBaseHidden`, the test
 * `walkMounted` uses), or one the host hides (`hideNode`), renders nothing
 * and runs none of the mounted view's hooks: no PV subscription, no rule
 * compiled or subscribed, no children.
 */
function WidgetNodeView(props: NodeViewProps) {
  const { node, macros } = props;
  const hideNode = useContext(HideNodeContext);
  // Memoized so a node whose props and macros are unchanged keeps one props
  // identity.
  // On a caQtDM screen an unfilled macro is shown in the source's spelling
  // `$(NAME)`, as caQtDM shows it; channels and resolution keep `${NAME}`.
  const { sourceType } = useContext(EmbedContext);
  const baseProps = useMemo(() => {
    const substituted = substituteProps(node.props, macros);
    return sourceType === 'caqtdm-converter' ? withQtMacroSpelling(substituted) : substituted;
  }, [node.props, macros, sourceType]);
  // A node with `elementChannels` reads its `pv`, and a plot curve with
  // `yElementChannels` or `xElementChannels` its channel, as the array its
  // members compose (elementChannels.ts), through a node-scoped service, so
  // the node's own hooks (hover, PV menu) see the composed channel too.
  const parentService = useContext(PVServiceContext);
  const composed = useMemo(
    () => (parentService ? composedService(parentService, baseProps) : null),
    [parentService, baseProps]
  );
  if (isBaseHidden(baseProps) || hideNode?.(node) === true) return null;
  const view = <MountedNodeView {...props} baseProps={baseProps} />;
  if (!composed) return view;
  return <PVServiceContext.Provider value={composed}>{view}</PVServiceContext.Provider>;
}

interface MountedNodeViewProps extends NodeViewProps {
  /** The node's macro-substituted base props. */
  baseProps: Record<string, PropertyValue>;
}

function MountedNodeView({
  node,
  macros,
  formulas,
  parentOrigin,
  idChain,
  baseProps,
}: MountedNodeViewProps) {
  widgetRenderProbe?.(node);
  // Rules compile with the owning screen's macros and patch the node's
  // effective props/geometry/visibility (base < rule; `visible` ANDs).
  const rulesLink = useWidgetRulesState(node.rules, formulas, macros);
  const outputs = rulesLink.outputs;
  // Action wiring inputs; read before the early returns (rules of hooks).
  const embed = useContext(EmbedContext);
  const host = useContext(ActionHostContext);
  const pvService = useContext(PVServiceContext);
  // The screen's write gate (the viewer's, per screen), or null: machine
  // writes of a click's actions then go straight through pvService.
  const gate = useWriteGate();
  // The screen's staged values, for `apply_staged` / `clear_staged`.
  const staging = useContext(Staging);
  // The top screen's replaced macros, for `reload_display` and `open_display`.
  const replacedMacros = useContext(ReplacedMacrosContext);
  const ancestorDisabled = useContext(AncestorDisabledContext);
  const ancestorVisibleUnanswered = useContext(AncestorVisibleUnansweredContext);
  const writesInert = useWritesInertReason(gate);
  const [hovered, setHovered] = useState(false);
  // The open menu of a click whose actions are alternatives (actionMenu.tsx).
  const [menuAt, setMenuAt] = useState<MenuAnchor | null>(null);
  const closeMenu = useCallback(() => setMenuAt(null), []);
  // The open right-click menu of the node's channels (pvMenu.tsx).
  const [pvMenu, setPvMenu] = useState<{ at: MenuAnchor; channels: PvMenuChannel[] } | null>(null);
  const closePvMenu = useCallback(() => setPvMenu(null), []);
  // A waveform table's bridge to its channel menu: one per rendered
  // table, never keyed by node id (an embedded screen repeats node ids).
  const tableMenu = useMemo<TableMenuHandle | null>(
    () => (node.type === WAVEFORM_TABLE ? createTableMenuHandle() : null),
    [node.type]
  );
  // The same for a value the screen computes (computedMenu.tsx), and the
  // window that lists its inputs, which stays after the menu has closed.
  const [computedMenu, setComputedMenu] = useState<{ at: MenuAnchor; value: ComputedValue } | null>(
    null
  );
  const closeComputedMenu = useCallback(() => setComputedMenu(null), []);
  const [inputsOf, setInputsOf] = useState<ComputedValue | null>(null);
  const closeInputs = useCallback(() => setInputsOf(null), []);
  // The open right-click menu of a node that offers its actions there and has
  // no channel menu to put them in.
  const [rowsAt, setRowsAt] = useState<MenuAnchor | null>(null);
  const closeRows = useCallback(() => setRowsAt(null), []);
  const hoverDetailsEntry = useHoverDetailsEntry();
  // Device link: an authored `device` makes the node a link target; the
  // node's channels register under it, or under the device of the embedded
  // tile it sits in.
  const inherited = useContext(InheritedDeviceContext);
  const ownDevice = deviceOf(baseProps);
  const linked = useDeviceFocused(ownDevice);
  // Color roles -> CSS strings over the substituted props, with the type's
  // default roles filled in first. Memoized so a node whose props, macros and
  // scheme are unchanged keeps one props identity.
  const flat = useContext(SchemeContext);
  const irProps = useMemo(
    () => resolveRoles(withDefaultRoles(node.type, baseProps), flat),
    [node.type, baseProps, flat]
  );
  // Live-data cue: the link state of the node's machine channels, from base
  // (un-rule-patched) props and the rules' own delivery state.
  const linkChannels = useMemo(
    () => nodeLinkChannels(node, baseProps, formulas, macros),
    [node, baseProps, formulas, macros]
  );
  // Its reason: why the server refused a plain channel, when it says.
  const { state: propLink, reason: channelRefusal } = usePVLink(linkChannels.propChannels);
  // A table composed from member channels: its members drive its cue.
  const memberChannels = useMemo(() => memberLinkChannels(baseProps), [baseProps]);
  const memberLink = memberLinkState(usePVLinkState(memberChannels));
  const pvState = combineLinkStates(
    combineLinkStates(propLink, memberLink),
    linkChannels.ruleBound ? ruleLinkState(rulesLink) : null
  );
  const deviceRuleChannels = useMemo(
    () => ruleChannels(node.rules, formulas, macros),
    [node.rules, formulas, macros]
  );
  useRegisterDeviceChannels(ownDevice ?? inherited, linkChannels.channels, pvRoleOf(node.type));
  useRegisterDeviceChannels(ownDevice ?? inherited, deviceRuleChannels, 'rule');
  // A formula over many channels that feeds the node, through a rule or a
  // channel: its members summary is the node's hover text.
  const formulaReport = reportOf(rulesLink, useFormulaChannelReport(linkChannels.channels));
  const ruled = applyRuleOutputs(irProps, node.geometry, node.rules, outputs);
  // A node whose rule on `enabled` has no current result is inert (it fails
  // closed), whatever a later rule or its base says, and says why.
  // The same holds for a writer while its own or an ancestor's rule on
  // `visible` has no current result: such a node is drawn as an outline only
  // and its content not at all (below), and the inert mark is a second
  // guard. The `enabled` reason is given first.
  const visibleUnanswered = rulesLink.visibleUnanswered ?? ancestorVisibleUnanswered;
  const unanswered =
    rulesLink.enabledUnanswered ??
    (visibleUnanswered !== null && isWriter(node.type, ruled.props) ? visibleUnanswered : null);
  // A node the screen disables, or one under such a node. A writer inert
  // for its `visible` rule alone does not disable the nodes under it: they
  // follow the rule through AncestorVisibleUnansweredContext.
  const enabledOff = rulesLink.enabledUnanswered !== null || isDisabled(ruled.props);
  const ownDisabled = unanswered !== null || enabledOff;
  const effective =
    ancestorDisabled && !ownDisabled
      ? { ...ruled, props: { ...ruled.props, [ENABLED_PROP]: false } }
      : ruled;
  // Drawn with its content: shown, and every rule on `visible` answered.
  const drawn = effective.visible && rulesLink.visibleUnanswered === null;
  const deviceHover = useDeviceHover(ownDevice, drawn);
  // Hover groups: the node's part in what the pointer is on, anywhere on the
  // screen (hoverGroups.ts).
  const hoverGroup = useHoverGroup(effective.props, drawn);
  const hoverDetails = useContext(HoverDetailsContext);
  // A node carrying a staging action (in its rule-patched props, as its
  // click reads them) follows the store: it is inert while its scopes hold
  // nothing or are being written, and shows how many values they hold.
  const followsStaging =
    staging !== null &&
    Array.isArray(effective.props.actions) &&
    readNodeActions(effective.props).some(isStagingAction);
  useStagingChanges(followsStaging ? staging : null);
  // Widget actions (reserved `props.actions`, macro-substituted).
  const actions = readNodeActions(effective.props);
  useHeldActionChannels(pvService, actions, macros);
  // Actions offered in the right-click menu (`actionsOn: 'menu'`): a click runs none.
  const onMenu = actions.length > 0 && actionsOnMenu(effective.props);
  // A node with nothing to click that still hovers takes no pointer, so a
  // control drawn under it keeps its clicks; the screen finds it by position
  // (positionHover.ts). Such a node is a member of a hover group met on its
  // box, or a tooltip: a node with a hover label, no children and nothing to
  // click, while hover labels show (the host's hover details setting, or the
  // node's `hoverLabelAlways`). Containers and shape-hit nodes are neither.
  const hasHitShape = nodeHitShape(node.type, effective.props) !== null;
  const groupedByPosition =
    hoverGroup.pointer !== null && actions.length === 0 && ownDevice === null && !hasHitShape;
  // What its chip shows (hover.tsx): the label as the setting decides, the
  // channel names while hover details show, the authored hoverText always.
  const chip = hoverChip(
    effective.props,
    hoverDetails,
    hoverChannelNames(node.type, effective.props, node.rules, formulas, macros)
  );
  const hasLabel = chip !== null;
  const tooltipOnly =
    actions.length === 0 &&
    hoverGroup.pointer === null &&
    !hasHitShape &&
    !(node.children && node.children.length > 0) &&
    hasLabel;
  const ownPositionKind = groupedByPosition ? 'group' : tooltipOnly ? 'tooltip' : null;
  // A node with a hover display opens it while the pointer is over it
  // (hoverDisplay.tsx): one found by position registers as a tooltip for it
  // too; one that takes the pointer also opens it from its own handlers.
  const hoverDisplay = readHoverDisplay(effective.props);
  const [displayOver, setDisplayOver] = useState(false);
  const positionKind = ownPositionKind ?? (hoverDisplay !== null ? 'tooltip' : null);
  const positionRef = usePositionHover(
    positionKind,
    () => {
      if (ownPositionKind === 'group') hoverGroup.pointer?.enter();
      else if (ownPositionKind === 'tooltip') setHovered(true);
      setDisplayOver(true);
    },
    () => {
      if (ownPositionKind !== null) {
        hoverGroup.pointer?.leave();
        setHovered(false);
      }
      setDisplayOver(false);
    }
  );

  // Whether the widget disables itself (its channel has not connected, it has
  // nothing to offer, a press on it does nothing, its channel is served
  // `writable: false`), and why when it says, as it reports through
  // SelfDisabledContext. Each of its reports counts: it is off while any is,
  // with the first reason one gives.
  const [self, setSelf] = useState<SelfReport>(SELF_ON);
  const selfReports = useRef(new Map<string, SelfReport>());
  const reportSelf = useCallback((key: string, off: boolean, reason: string | null) => {
    const reports = selfReports.current;
    if (off) reports.set(key, { off, reason });
    else reports.delete(key);
    const all = [...reports.values()];
    const now = all.find((r) => r.reason !== null) ?? all[0] ?? SELF_ON;
    setSelf((was) => (was.off === now.off && was.reason === now.reason ? was : now));
  }, []);
  const selfDisabled = self.off;

  const mapped =
    node.type === 'unknown-widget'
      ? undefined
      : mapIRWidget(node.type, effective.props, embed.sourceType);
  // The page's live registry: the node reports its facts under its widget
  // key, also while its rules hide it; its widget and the nodes under it
  // report through the node's handle.
  const liveRegistry = useContext(LiveRegistryContext);
  const liveParent = useContext(LiveNodeContext);
  const liveKey = widgetKey(embed.instanceKey, node.id);
  const liveNode = useMemo(
    () => (liveRegistry === null ? null : { registry: liveRegistry, key: liveKey }),
    [liveRegistry, liveKey]
  );
  const composedNames = useMemo(
    () => new Set(compositionsOf(baseProps).map((c) => c.address.trim())),
    [baseProps]
  );
  useLiveNode(
    liveNode,
    liveNode === null
      ? NO_LIVE_FACTS
      : {
          nodeId: node.id,
          type: node.type,
          parent: liveParent?.key ?? null,
          rules: (node.rules ?? []).map((rule, index) => ({
            prop: rule.targetProperty,
            arm: rulesLink.arms[index] ?? null,
          })),
          channels: liveChannels(
            // Rule outputs are property values: the props stay IR props. The
            // name of an array composed of other channels is no channel; its
            // members are listed.
            nodeChannelSources(
              node.type,
              effective.props as Readonly<Record<string, PropertyValue>>
            )
              .filter((source) => !composedNames.has(source.name))
              .map((source) => ({ prop: source.key, name: source.name })),
            mapped,
            effective.props
          ),
          // An outline that waits for a `visible` rule's answer shows none of
          // the node's content, so it does not count as drawn.
          visible: drawn && !idChain.includes(node.id),
          password: writePasswordOf(effective.props) !== undefined,
        }
  );

  if (idChain.includes(node.id)) {
    console.warn(`widget '${node.id}' appears in its own ancestor chain; skipping (cycle)`);
    return null;
  }
  const chain = [...idChain, node.id];

  if (!drawn) {
    // A menu left open would come back with the node.
    if (menuAt !== null) setMenuAt(null);
    if (pvMenu !== null) setPvMenu(null);
    if (rowsAt !== null) setRowsAt(null);
    // A rule on `visible` without an answer: the outline only, or nothing
    // while every such rule waits for its first answer (the start wait), so
    // that a screen does not flash outlines while it opens. Another rule
    // that answered "hidden", or the base `visible`, still hides it.
    const reason = rulesLink.visibleUnanswered;
    if (!effective.visible || reason === null || rulesLink.visibleAwaiting) return null;
    return (
      <VisibilityUnknownOutline
        attrs={wrapperAttributes(node.id, embed.instanceKey, linkChannels.channels, pvState)}
        style={positionStyle(effective.geometry, parentOrigin, node.type)}
        reason={reason}
        scope={embed}
        group={idChain[idChain.length - 1] ?? ''}
        box={effective.geometry}
      />
    );
  }

  const style = positionStyle(effective.geometry, parentOrigin, node.type);
  // A Qt widget with no width or no height paints nothing: Qt clips a widget's
  // painting to its rect, and an empty one is never painted (QWidget::rect,
  // QWidgetPrivate::drawWidget). A web control keeps a least size of its own,
  // so a caTextEntry 0 wide would show a square at its corner. It stays
  // mounted: its channels are read as in Qt, where the widget exists.
  if (
    isQtSource(embed.sourceType) &&
    (effective.geometry.width <= 0 || effective.geometry.height <= 0)
  ) {
    style.overflow = 'hidden';
  }
  const attrs = wrapperAttributes(node.id, embed.instanceKey, linkChannels.channels, pvState);

  // Widget actions: a click on the positioned wrapper runs them. Clicks from
  // the inner widget bubble up. A list with a machine write is inert while the
  // gate refuses machine writes: no click handler, so nothing in it runs (no
  // navigation, no toast); the reason is its hover and reaches the widget for
  // its button.
  // The values staged in the scopes of the node's staging actions, or null
  // on a node with none. A node whose every action is a staging action can do
  // nothing while that is zero: it is inert, as under a gate that refuses.
  const scopes = stagingScopes(actions, macros);
  const stagedCount =
    scopes.length === 0 ? null : scopes.reduce((n, s) => n + (staging?.count(s) ?? 0), 0);
  if (stagedCount !== null) attrs['data-staged-count'] = String(stagedCount);
  const nothingStaged = stagedCount === 0 && actions.every(isStagingAction);
  // A scope a run is writing takes no second Apply and no Clear.
  const beingWritten = staging !== null && scopes.some((s) => staging.busy(s));
  // A node the screen disables (`enabled: false`, static or by a rule), or
  // one under such a node, runs no action, and its widget writes nothing.
  const disabled = ancestorDisabled || ownDisabled;
  // What of the node's actions cannot run here (a host command, a local
  // file), one line each. A node with nothing else to do is inert.
  const unavailable = actions.flatMap((action) => unavailableReason(action, macros) ?? []);
  const nothingRuns = actions.length > 0 && unavailable.length === actions.length;
  // A node whose password cannot be asked for here runs none of its actions.
  const password = writePasswordOf(effective.props);
  const passwordReason = actions.length > 0 ? passwordUnavailable(gate, password) : null;
  const blockedReason = writesBlockedReason(effective.props);
  // A button whose source draws a disabled button unfaded (`disabledLook:
  // 'qt'`, caQtDM) is marked read-only as the read-only controls are: its
  // text stays readable, and the frame says it writes nothing (ND-105).
  const qtReadOnlyButton =
    FADED_WHEN_DISABLED.has(node.type) &&
    sourceLook(node.type, effective.props, embed.sourceType, 'disabledLook') === 'qt';
  // A control its widget disables (with no action of the node's own to run):
  // one rule for every source, a gesture that does nothing here makes the
  // control inert, drawn as its source draws a control the screen disables.
  // Of the buttons, only a PV button's press is its widget's own: the others
  // (a related display, a shell command, a plain button) run what their host
  // maps from the node, through the same widget.
  // A macro chooser with nothing to replace (its key is not the screen's)
  // says so as its widget. A writer whose channel is served
  // `writable: false` says so, a table's included.
  const selfOff =
    selfDisabled &&
    (READ_ONLY_CONTROLS.has(node.type) ||
      node.type === 'pv-button' ||
      node.type === MACRO_CHOOSER ||
      node.type === WAVEFORM_TABLE) &&
    actions.length === 0;
  // A table or a macro chooser whose writes are blocked (ND-11), or a table
  // whose channel is served `writable: false`, carries the read-only frame:
  // an edit or a choice on it does nothing. The table's widget makes it
  // inert, the chooser its inert reason (below). The frame lays nothing out,
  // so its coming or going on the table's own report never mounts it again
  // (a new mount would drop its numbers-form subscription until the next
  // answer).
  const blocked =
    (node.type === WAVEFORM_TABLE && (blockedReason !== null || selfOff)) ||
    (node.type === MACRO_CHOOSER && blockedReason !== null);
  // A disabled node that carries a hover label (a converter's reason, such as
  // why a caQtDM control is read-only here) gives that label as its one
  // reason: its hover, and the description assistive technology reads. A
  // control whose widget says a press on it does nothing (ND-5: message text
  // on a numeric channel, no message; a push button with no channel) is
  // inert with that reason, as a disabled one is with its own.
  const actionsInert = disabled
    ? (hoverLabel(effective.props) ?? DISABLED_REASON)
    : selfOff && self.reason !== null
      ? self.reason
      : blockedReason !== null && (hasWrite(actions) || node.type === MACRO_CHOOSER)
        ? blockedReason
        : writesInert !== null && hasMachineWrite(actions, macros)
          ? writesInert
          : beingWritten
            ? STAGED_BEING_WRITTEN
            : nothingStaged
              ? NOTHING_STAGED
              : passwordReason !== null
                ? passwordReason
                : nothingRuns
                  ? unavailable.join('\n')
                  : null;
  // Menu actions leave the node and its widget alone unless the node is
  // disabled; each row says on its own why it cannot run. A node waiting
  // for its `enabled` rule says that first.
  const inertReason = onMenu && !disabled ? null : (unanswered ?? actionsInert);
  // The hover says what failed (a formula's problem, else why the server
  // refused a plain channel), else the members summary. It does not make
  // the node take the pointer: a shape that takes none shows no hover.
  const { problem, vectorInputs } = formulaReport;
  if (problem !== undefined) {
    attrs['data-formula-problem'] = problem;
    attrs.title = problem;
  } else if (channelRefusal !== undefined) {
    attrs['data-channel-problem'] = channelRefusal;
    attrs.title = channelRefusal;
  } else if (vectorInputs !== undefined) {
    attrs['data-vector-count'] = String(vectorInputs.count);
    attrs['data-vector-missing'] = String(vectorInputs.missing.length + vectorInputs.more);
    attrs.title = vectorInputsText(vectorInputs);
  }
  if (inertReason !== null) {
    attrs['aria-disabled'] = 'true';
    attrs.title = inertReason;
  } else if (unavailable.length > 0 && attrs.title === undefined) {
    // The rest runs; the hover says what will not.
    attrs.title = unavailable.join('\n');
  }
  let onClick: ((e: MouseEvent<HTMLDivElement>) => void) | undefined;
  // A polygon met on its shape (`hitArea: 'shape'`) leaves its box to what
  // lies under it: the widget's own target takes the pointer, and its events
  // reach this wrapper as a box's do. A shape with nothing to click or link
  // takes no pointer at all. A node with hover groups and something to click
  // or link takes the pointer as a node with actions does; one with nothing
  // is found by position.
  const grouped = hoverGroup.pointer !== null;
  const takesPointer = actions.length > 0 || ownDevice !== null || grouped;
  const hitShape = takesPointer ? nodeHitShape(node.type, effective.props) : null;
  if ((actions.length > 0 || (grouped && !groupedByPosition)) && hitShape === null) {
    style.pointerEvents = 'auto';
  }
  // A clickable node: pointer cursor, and a highlight layer while hovered.
  // The link cue outranks the hover outline, which outranks the resting one.
  const clickable = actions.length > 0 && !onMenu && inertReason === null;
  // A node that offers its actions in its menu takes the pointer for that
  // menu; its hover label shows as a tooltip's does, without the highlight.
  const menuTip = onMenu && !grouped && hasLabel;
  // A node with hover groups is highlighted with its group, wherever the
  // pointer is on it; the node the pointer is on alone shows the label.
  const isHovered = grouped ? hoverGroup.role === 'hovered' : clickable && hovered;
  const hoverLevel: HoverLevel | null =
    isHovered || hoverGroup.role === 'member'
      ? 'strong'
      : hoverGroup.role === 'related'
        ? 'related'
        : null;
  const showHover = hoverLevel !== null;
  if (hoverGroup.role === 'dimmed') attrs['data-canopy-hover-dimmed'] = '';
  // A control that writes nothing carries the read-only frame: one the screen
  // disables, one its widget disables (not while its channel still
  // connects), a caQtDM button whose press writes nothing on its channel
  // (ND-5), a table or chooser whose writes are blocked. One rule for every
  // writer: a control that draws the dashed cue (its channel lost, or its
  // `enabled` rule without an answer) carries the cue alone (ND-105, ND-115). A
  // band beside the cue interleaves with its dashes into one ragged ring,
  // and the control would read as read-only, not lost. It stays inert; when
  // its channel comes back while it still writes nothing, the frame returns.
  // The frame lies over the control's edge and lays nothing out: the widget
  // keeps the node's whole box, so its scale, its fitted text and its label
  // are the same framed or not (inside the band a slider's scale lost its
  // middle tick and a 22 px button's label fell to 9 px).
  const writesNothing =
    ((READ_ONLY_CONTROLS.has(node.type) || node.type === MACRO_CHOOSER) &&
      (disabled || (selfOff && (pvState === null || pvState === 'connected')))) ||
    (qtReadOnlyButton && (disabled || selfOff)) ||
    blocked;
  const framed = writesNothing && !drawsCue(pvState) && unanswered === null;
  const foreground =
    typeof effective.props.foregroundColor === 'string' && effective.props.foregroundColor !== ''
      ? effective.props.foregroundColor
      : undefined;
  const frameLayer: ReactNode = framed && (
    <ReadOnlyFrame
      valueColor={foreground ?? resolveRole(TEXT_ROLE, flat)}
      textColor={resolveRole(TEXT_ROLE, flat)}
    />
  );
  const resting = restingOutline(effective.props, node.type);
  // The widget's own frame (a Qt style sheet border, camessagebutton.cpp:82-87)
  // is part of the widget: on a framed control it lies under the band, never
  // over it.
  let restingLayer: ReactNode = null;
  // The no-state cue, drawn last, over the read-only frame's layer too.
  let cueLayer: ReactNode = null;
  // A node inert for want of an answer carries the cue from the start: it
  // must not look like one the screen disables.
  if (drawsCue(pvState) || unanswered !== null) {
    // On a no-state fill the cue takes the theme's text colour: the
    // DISCONNECTED role is the fill itself there.
    const cue = rulesLink.noStateColor ? TEXT_ROLE : CUE_COLOR;
    // A lost node keeps an outset resting outline, the widget's own Qt frame,
    // one pixel inside the cue: on the cue's pixel it would fill the gaps of
    // the dashes. caQtDM keeps a lost caMessageButton's frame
    // (camessagebutton.cpp:144-153 keeps its border colour, 79-87). On a
    // caQtDM screen a solid outline is the widget's own frame too and stays (a
    // caLineDraw paints its frame connected or not, calinedraw.cpp:752-759);
    // elsewhere a solid outline (a tint, a highlight) gives way to the cue.
    const ownFrame =
      resting !== null &&
      (resting.boxShadow !== undefined || embed.sourceType === 'caqtdm-converter');
    if (resting !== null && ownFrame && !showHover && drawsCue(pvState)) {
      restingLayer = <RestingOutline outline={resting} inset={1} />;
    }
    // A layer drawn after the widget, as the resting outline is: an outline
    // on the node is painted under a positioned child (a drop-down's list
    // box, a digit wheel), whose face would hide it.
    cueLayer = <LinkCue color={resolveRole(cue, flat)} />;
  } else if (linked && !showHover) {
    Object.assign(style, linkedOutline(flat));
  } else if (resting !== null && !showHover) {
    // A resting outline is a layer drawn after the widget. On the node it
    // would be painted under the widget's own face (a readout's background,
    // a digit wheel's buttons fill the box and hide it), where Qt draws a
    // frame around the contents. An outset one is per-edge inset shadows.
    restingLayer = <RestingOutline outline={resting} />;
  }
  let pointerHandlers:
    | {
        onMouseEnter: () => void;
        onMouseLeave: () => void;
        onContextMenu?: (e: MouseEvent<HTMLDivElement>) => void;
        onAuxClick?: (e: MouseEvent<HTMLDivElement>) => void;
      }
    | undefined;
  const groupTakesPointer = grouped && !groupedByPosition;
  if (clickable || onMenu || deviceHover !== null || groupTakesPointer) {
    pointerHandlers = {
      onMouseEnter: () => {
        if ((clickable || menuTip) && !grouped) setHovered(true);
        if (groupTakesPointer) hoverGroup.pointer?.enter();
        deviceHover?.enter();
        if (hoverDisplay !== null) setDisplayOver(true);
      },
      onMouseLeave: () => {
        if ((clickable || menuTip) && !grouped) setHovered(false);
        if (groupTakesPointer) hoverGroup.pointer?.leave();
        deviceHover?.leave();
        if (hoverDisplay !== null) setDisplayOver(false);
      },
    };
  }
  // A node that takes the pointer and shows its own label keeps a tooltip
  // drawn over it from showing a second one.
  if ((clickable || onMenu || groupTakesPointer) && hasLabel) {
    attrs[HOVER_OWN_LABEL_ATTR] = '';
  }
  // A right click on a node with machine channels opens their menu; on any
  // other node of a device, the device's, where the host can plot. With
  // Shift the browser's own menu opens (a text field's copy and paste). A
  // node's menu actions are the first rows of its menu; with no channel to
  // offer, they open a menu of their own.
  const openRows = (e: MouseEvent<HTMLDivElement>) => {
    if (e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    setRowsAt({ x: e.clientX, y: e.clientY });
  };
  if (linkChannels.channels.length > 0) {
    pointerHandlers ??= { onMouseEnter: () => {}, onMouseLeave: () => {} };
    pointerHandlers.onContextMenu = (e) => {
      if (e.shiftKey) return;
      const at = { x: e.clientX, y: e.clientY };
      const channels = pvMenuChannels(node.type, baseProps);
      if (channels.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        setPvMenu({ at, channels });
        return;
      }
      // No machine channel of its own: a value the screen computes from some.
      const value = computedValueOf(node.type, baseProps, formulas, macros);
      if (value === null) {
        if (onMenu) openRows(e);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (value.inputs.length === 1) {
        setPvMenu({
          at,
          channels: [{ name: value.inputs[0]!, label: 'Value', shownAs: value.expression }],
        });
      } else setComputedMenu({ at, value });
    };
  } else if (pointerHandlers !== undefined && onMenu) {
    pointerHandlers.onContextMenu = openRows;
  } else if (pointerHandlers !== undefined && deviceHover !== null && host.plotPVs !== undefined) {
    pointerHandlers.onContextMenu = (e) => {
      if (e.shiftKey) return;
      if (!deviceHover.openMenu(e.clientX, e.clientY)) return;
      e.preventDefault();
      e.stopPropagation();
    };
  }
  if (ownDevice !== null && hitShape === null) style.pointerEvents = 'auto';
  if (clickable) style.cursor = 'pointer';
  // `label`: what was clicked, when it is not the node itself (a menu item).
  // `beside`: the click opens the list's displays beside the screen and runs
  // nothing else (dispatch.ts).
  const run = (chosen: readonly RuntimeAction[], label?: string, beside = false) => {
    const dialog = dialogText(effective.props, {
      label: label ?? effective.props.label ?? effective.props.text,
      action: 'press',
    });
    void dispatchActions(chosen, {
      ...host,
      ...(replacedMacros !== null ? { replacedMacros: () => replacedMacros.get() } : {}),
      macros,
      sourceType: embed.sourceType,
      pvService: pvService ?? {
        put: (pv: string) =>
          console.warn(`[canopy-screen-runtime] no PV service; write to '${pv}' ignored`),
      },
      // What a save_values reads: the instance's channels, local ones included.
      ...(pvService
        ? {
            readValue: (pv: string) => readPVValue(pvService, pv),
            channelNow: (pv: string) => pvService.getSnapshot(pv),
          }
        : {}),
      // Relative display files resolve against the declaring document.
      resolveManifest: (file) =>
        host.resolveManifest(resolveAgainstChain(embed.topScreenPath, embed.chain, file)),
      gate,
      // The node asks for the dialog before its click's machine writes.
      confirm: asksToConfirm(effective.props[CONFIRM_WRITES_PROP]),
      // What the node says in that dialog, and its label for a built title.
      ...(dialog === undefined ? {} : { dialog }),
      // The node's password, asked for before the click's actions.
      ...(password === undefined ? {} : { password }),
      staging,
      ...(beside ? { beside } : {}),
    }).catch((err: unknown) => {
      host.showError(err instanceof Error ? err.message : String(err));
    });
  };
  // The rows of menu actions: each runs alone, through the click's path (the
  // password, the dialog, the gate). A row that cannot run says why: its own
  // action's reason, else the node's.
  const menuRows: MenuItem[] = onMenu
    ? actions.map((action) => {
        const name = actionName(action, macros);
        const unavailableRow = unavailableReason(action, macros) ?? actionsInert;
        return { label: name, run: () => run([action], name), unavailable: unavailableRow };
      })
    : [];
  // Alternatives (props.actionsAsMenu): the click opens a menu, the pick runs.
  const asMenu = clickable && offersMenu(effective.props, actions);
  // A menu stays only while it can run: writes turned off close it.
  if (menuAt !== null && !asMenu) setMenuAt(null);
  // A link to a display opens beside the screen on a click with ⌘ held on
  // macOS, Ctrl elsewhere (besideModifier), or on a middle click, whatever its
  // target; a node that opens no
  // display takes such a click as a plain one (a middle click does nothing).
  // Enter or Space on a focused widget clicks with no pointer (`detail` 0)
  // and stays a plain click.
  const opensDisplay = actions.some((action) => action.type === 'open_display');
  if (clickable) {
    onClick = asMenu
      ? (e) => setMenuAt({ x: e.clientX, y: e.clientY })
      : (e) => run(actions, undefined, opensDisplay && besideModifier(e) && e.detail > 0);
  }
  if (clickable && !asMenu && opensDisplay && pointerHandlers !== undefined) {
    pointerHandlers.onAuxClick = (e) => {
      if (e.button !== 1) return;
      e.preventDefault();
      run(actions, undefined, true);
    };
  }
  // Carrier props the wrapper applies (parity with the builder's preview).
  const rotation = typeof effective.props.rotation === 'number' ? effective.props.rotation : 0;
  // The highlight is the node's in every case; the label is the host's
  // hover details setting, or the node's own `hoverLabelAlways`. A tooltip
  // (tooltipOnly) exists only while its label shows.
  const tipShown = (tooltipOnly || menuTip) && hovered;
  const label =
    chip !== null && (isHovered || tipShown) ? hoverChipContent(effective.props, chip) : null;
  const hoverLayer = (
    <>
      {hoverLevel !== null && hitShape !== null && (
        <ShapeHoverLayer
          shape={hitShape}
          label={label}
          labelAt={effective.props.hoverLabelAt}
          level={hoverLevel}
          flat={flat}
        />
      )}
      {hoverLevel !== null && hitShape === null && (
        <HoverLayer
          label={label}
          placement={hoverLabelPlacement(effective.props)}
          level={hoverLevel}
          round={grouped && node.type === 'ellipse'}
          outlineWidth={hoverOutlineWidth(effective.props, node.type)}
          flat={flat}
        />
      )}
      {tipShown && hoverLevel === null && (
        <HoverLayer
          label={label}
          placement={hoverLabelPlacement(effective.props)}
          bare
          flat={flat}
        />
      )}
      {hoverDisplay !== null && (
        <NodeHoverDisplay
          node={node}
          spec={hoverDisplay}
          macros={macros}
          over={displayOver && effective.visible}
          embed={embed}
        />
      )}
      {stagedCount !== null && stagedCount > 0 && (
        <span data-testid="canopy-staged-count" style={STAGED_COUNT_STYLE}>
          {stagedCount}
        </span>
      )}
      {pvMenu !== null && (
        <PvMenu
          anchor={pvMenu.at}
          channels={pvMenu.channels}
          host={host}
          deviceChannels={deviceHover?.channels}
          lead={
            tableMenu === null
              ? menuRows
              : [...menuRows, ...tableMenuRows(tableMenu, (text) => host.showError(text))]
          }
          close={closePvMenu}
        />
      )}
      {computedMenu !== null && (
        <ComputedMenu
          anchor={computedMenu.at}
          value={computedMenu.value}
          host={host}
          openInputs={() => setInputsOf(computedMenu.value)}
          lead={menuRows}
          close={closeComputedMenu}
        />
      )}
      {inputsOf !== null && <InputsPanel value={inputsOf} host={host} close={closeInputs} />}
      {rowsAt !== null && onMenu && (
        <PopupMenu
          anchor={rowsAt}
          close={closeRows}
          items={[
            ...menuRows,
            ...(deviceHover !== null &&
            host.plotPVs !== undefined &&
            deviceHover.channels().length > 0
              ? [{ label: 'Plot history', run: () => host.plotPVs!(deviceHover.channels()) }]
              : []),
            ...(hoverDetailsEntry !== null ? [hoverDetailsEntry] : []),
          ]}
        />
      )}
      {menuAt !== null && asMenu && (
        <PopupMenu
          anchor={menuAt}
          close={closeMenu}
          items={actions.map((action) => ({
            label: actionName(action, macros),
            run: () => run([action], actionName(action, macros)),
            unavailable: unavailableReason(action, macros),
          }))}
        />
      )}
    </>
  );

  const transparency = Math.min(100, Math.max(0, Number(effective.props.opacity ?? 0) || 0));
  if (rotation) style.transform = `rotate(${rotation}deg)`;
  style.opacity = 1 - transparency / 100;
  // A part of the hovered drawing with no highlight steps back.
  if (hoverGroup.role === 'dimmed') style.opacity *= DIMMED_OPACITY;
  // A disabled button is drawn faded, as a disabled control is; any other
  // disabled node is drawn read-only by its widget, at full opacity. A button
  // whose source draws Qt's disabled look (its face kept: `disabledLook:
  // 'qt'`) is drawn by its widget, not faded, inside the read-only frame.
  if ((disabled || selfOff) && FADED_WHEN_DISABLED.has(node.type) && !qtReadOnlyButton) {
    style.opacity *= DISABLED_OPACITY;
  }
  // The nodes under this one are disabled with it, the writers among them
  // wait with it for its `visible` rule, and they report to the live registry
  // under it.
  // The providers are always there, so neither the node nor its subtree is
  // mounted again when a rule answers or flips (a new mount would drop each
  // widget's subscription until its next value).
  const scoped = (element: ReactNode): ReactNode => (
    <AncestorDisabledContext.Provider value={ancestorDisabled || enabledOff}>
      <AncestorVisibleUnansweredContext.Provider value={visibleUnanswered}>
        <LiveNodeContext.Provider value={liveNode}>{element}</LiveNodeContext.Provider>
      </AncestorVisibleUnansweredContext.Provider>
    </AncestorDisabledContext.Provider>
  );

  // The IR root container: a chrome-less positioned box; children only.
  // The converter carries the EDM screen background on the canvas so the page
  // matches the legacy display's field color instead of the app theme.
  if (node.type === 'absolute-canvas') {
    if (typeof effective.props.backgroundColor === 'string') {
      style.backgroundColor = effective.props.backgroundColor;
    }
    return scoped(
      <div ref={positionRef} {...attrs} {...pointerHandlers} style={style} onClick={onClick}>
        {renderChildren(node, macros, formulas, chain)}
        {hoverLayer}
        {restingLayer}
        {cueLayer}
      </div>
    );
  }

  if (node.type === 'embedded-display') {
    const resize = embedResize(effective.props.resize);
    // A widget sized to its content takes the size of the embedded screen.
    if (resize === 'size-to-content') {
      style.width = undefined;
      style.height = undefined;
    }
    const embedded = (
      <EmbeddedScreenNode
        node={node}
        authored={embedFile(node, effective.props, macros)}
        nodeMacros={embedNodeMacros(effective.props)}
        parentMacros={macros}
        group={effective.props.group}
        resize={resize}
        box={effective.geometry}
      />
    );
    return scoped(
      <div ref={positionRef} {...attrs} {...pointerHandlers} style={style} onClick={onClick}>
        <WidgetErrorBoundary widgetId={node.id} widgetType={node.type}>
          {ownDevice !== null ? (
            <InheritedDeviceContext.Provider value={ownDevice}>
              {embedded}
            </InheritedDeviceContext.Provider>
          ) : (
            embedded
          )}
        </WidgetErrorBoundary>
        {hoverLayer}
        {restingLayer}
        {cueLayer}
      </div>
    );
  }

  if (node.type === MACRO_CHOOSER) {
    // Framed as a read-only control is, the frame over its edge.
    return scoped(
      <div
        ref={positionRef}
        {...attrs}
        {...pointerHandlers}
        style={style}
        onClick={onClick}
        {...(disabled || selfOff ? PRESS_TAKES_NO_FOCUS : {})}
      >
        <WidgetErrorBoundary widgetId={node.id} widgetType={node.type}>
          <SelfDisabledContext.Provider value={reportSelf}>
            <MacroChooser
              id={node.id}
              props={effective.props}
              cue={drawsCue(pvState)}
              inertReason={inertReason}
              reload={() => run([{ type: 'reload_display' }])}
            />
          </SelfDisabledContext.Provider>
        </WidgetErrorBoundary>
        {hoverLayer}
        {restingLayer}
        {frameLayer}
        {cueLayer}
      </div>
    );
  }

  const definition = mapped ? widgetRegistry.get(mapped.type) : undefined;

  if (!mapped || !definition) {
    // An unknown-widget is a class its converter knowingly did not convert;
    // any other type is one this viewer does not know.
    const original =
      typeof effective.props.originalClass === 'string' ? effective.props.originalClass : node.type;
    return (
      <div ref={positionRef} {...attrs} {...pointerHandlers} style={style} onClick={onClick}>
        <PlaceholderBox
          title={node.type === 'unknown-widget' ? 'Not converted' : 'Unknown widget'}
          detail={original}
          height={effective.geometry.height}
          calcBox={
            node.type === 'unknown-widget' &&
            original === 'caCalc' &&
            sourceLook(node.type, effective.props, embed.sourceType, 'notConvertedLook') === 'qt'
              ? typeof effective.props.hoverLabel === 'string'
                ? effective.props.hoverLabel
                : 'Not converted: caCalc'
              : undefined
          }
        />
        {hoverLayer}
        {restingLayer}
        {cueLayer}
      </div>
    );
  }

  const WidgetComponent = definition.component;
  let widgetProps = mapped.props;
  if (inertReason !== null) widgetProps = { ...widgetProps, [WRITES_INERT_PROP]: inertReason };
  // A caQtDM button framed read-only fits its label inside the wider of its
  // own frame and the band over it (epushbutton.cpp:89-98: caQtDM fits a
  // button's text to the area inside its border).
  if (qtReadOnlyButton && framed) {
    widgetProps = {
      ...widgetProps,
      [FRAMED_INSET_PROP]: Math.max(
        restingOutlineWidth(effective.props, node.type),
        READ_ONLY_BAND
      ),
    };
  }
  // A table framed read-only keeps its cell grid inside the frame.
  if (node.type === WAVEFORM_TABLE && framed) {
    widgetProps = { ...widgetProps, [FRAMED_INSET_PROP]: READ_ONLY_BAND };
  }
  if (tableMenu !== null) widgetProps = { ...widgetProps, menuHandle: tableMenu };
  // A polygon with nothing to click or link draws no pointer target.
  if (node.type === 'polygon' && !takesPointer && widgetProps.hitArea !== undefined) {
    widgetProps = { ...widgetProps, hitArea: undefined };
  }
  const rendered = renderChildren(node, macros, formulas, chain);
  const children =
    ownDevice !== null && rendered !== undefined ? (
      <InheritedDeviceContext.Provider value={ownDevice}>
        {rendered}
      </InheritedDeviceContext.Provider>
    ) : (
      rendered
    );

  return scoped(
    <div
      ref={positionRef}
      {...attrs}
      {...pointerHandlers}
      style={style}
      onClick={onClick}
      {...(disabled || selfOff ? PRESS_TAKES_NO_FOCUS : {})}
    >
      <WidgetErrorBoundary widgetId={node.id} widgetType={node.type}>
        <SelfDisabledContext.Provider value={reportSelf}>
          <WidgetComponent
            id={node.id}
            type={mapped.type}
            layout={{
              x: effective.geometry.x,
              y: effective.geometry.y,
              width: effective.geometry.width,
              height: effective.geometry.height,
            }}
            props={widgetProps}
            isSelected={false}
            isEditing={false}
          >
            {children}
          </WidgetComponent>
        </SelfDisabledContext.Provider>
      </WidgetErrorBoundary>
      {asMenu && isQtSource(embed.sourceType) && <MenuIndicator color={foreground ?? '#000000'} />}
      {hoverLayer}
      {restingLayer}
      {/* After the resting outline: on a caQtDM button the band lies over
          the button's own frame. */}
      {frameLayer}
      {cueLayer}
    </div>
  );
}

// ── Embedded screens ────────────────────────────────────────────────────────

type EmbedState = { status: 'error'; message: string } | { status: 'ready'; screen: ScreenJSON };

function EmbeddedScreenNode({
  node,
  authored,
  nodeMacros,
  parentMacros,
  group,
  resize,
  box,
}: {
  node: WidgetNode;
  /** The `file` prop as `embedFile` substitutes it (shared with `expandScreen`). */
  authored: string | undefined;
  nodeMacros: Record<string, string> | undefined;
  parentMacros: MacroValues;
  /** The `group` prop: the one group of the screen to show (embedGroup.ts). */
  group: unknown;
  /** How the embedded screen fits the widget; undefined draws it as `crop`. */
  resize: EmbedResize | undefined;
  /** The widget's box. */
  box: { width: number; height: number };
}) {
  const embed = useContext(EmbedContext);
  const { resolveScreen, depth, ancestors, maxDepth, topScreenPath, chain } = embed;
  // The key comes from the base props' embed order; a rule that retargets
  // `file` renders the retargeted screen under the same key. An embed whose
  // base `file` is empty takes no index (`expandScreen` never expands it).
  const index = embed.embedIndex.get(node);
  const instanceKey =
    index === undefined
      ? `${embed.instanceKey}/-:${node.id}`
      : embedInstanceKey(embed.instanceKey, index, node.id);
  // Resolve against the declaring document, not the top one.
  const ref =
    authored !== undefined ? resolveAgainstChain(topScreenPath, chain, authored) : undefined;
  // Resolution state is tagged with the ref it belongs to; a ref change
  // makes it stale, so "loading" is derived rather than reset in the effect.
  const [resolved, setResolved] = useState<{ ref: string; state: EmbedState } | null>(null);

  const cycle = ref !== undefined && ancestors.includes(ref);
  const blocked = !ref || !resolveScreen || cycle || depth >= maxDepth;

  useEffect(() => {
    if (blocked || !ref || !resolveScreen) return;
    let cancelled = false;
    resolveScreen(ref).then(
      (screen) => {
        if (!cancelled) setResolved({ ref, state: { status: 'ready', screen } });
      },
      (err: unknown) => {
        if (!cancelled)
          setResolved({
            ref,
            state: { status: 'error', message: err instanceof Error ? err.message : String(err) },
          });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [ref, resolveScreen, blocked]);

  if (!ref) return <ErrorBox title="Embedded screen" detail="missing 'file' reference" />;
  if (!resolveScreen)
    return <ErrorBox title="Embedded screen" detail="no resolveScreen provided" />;
  if (cycle) return <ErrorBox title="Embedded screen cycle" detail={fileNameOf(ref)} />;
  if (depth >= maxDepth)
    return (
      <ErrorBox
        title="Embedding too deep"
        detail={`depth limit ${maxDepth} at ${fileNameOf(ref)}`}
      />
    );

  const state = resolved && resolved.ref === ref ? resolved.state : null;
  if (state === null) return <div data-testid="embed-loading" />;
  if (state.status === 'error')
    return (
      <ErrorBox title={`Failed to load ${fileNameOf(ref)}`} detail={loadFailure(state.message)} />
    );

  const child = state.screen;
  if ((embed.documents ?? []).some((doc) => sameDocument(doc, child)))
    return <ErrorBox title="Embedded screen cycle" detail={fileNameOf(ref)} />;
  if (!isSupportedSchemaVersion(child.schemaVersion)) {
    return (
      <ErrorBox
        title="Schema version mismatch"
        detail={`${ref} declares ${String(child.schemaVersion)}, runtime speaks ${SUPPORTED_SCHEMA_VERSIONS.join(', ')}`}
      />
    );
  }

  return (
    <EmbeddedScreenView
      screen={child}
      screenRef={ref}
      instanceKey={instanceKey}
      authoredRef={authored ?? ref}
      nodeMacros={nodeMacros}
      parentMacros={parentMacros}
      embed={embed}
      group={group}
      resize={resize}
      box={box}
    />
  );
}

/**
 * What every nested screen root (an embedded screen, a hover display's)
 * sets up for its nodes: its macros (the parent's ⊕ the node's overrides,
 * values resolved against the parent, the screen's own declared defaults the
 * weakest layer, its `hostValue` macros filled from `host`), the embed
 * context its nodes see, its asset resolver, its staged values, and the
 * top-level renderer's page-selection store.
 *
 * Memoized on the serialized node macros: the props bag is re-built by the
 * parent's render, but rule subscriptions downstream need a stable identity.
 */
function useNestedScreen({
  screen,
  screenRef,
  authoredRef,
  instanceKey,
  nodeMacros,
  parentMacros,
  embed,
  host,
}: {
  screen: ScreenJSON;
  screenRef: string;
  authoredRef: string;
  instanceKey: string;
  nodeMacros: Record<string, string> | undefined;
  parentMacros: MacroValues;
  embed: EmbedContextValue;
  host: ScreenHostInfo | undefined;
}) {
  const nodeMacrosKey = JSON.stringify(nodeMacros ?? null);
  const macros = useMemo(
    () => resolveScreenMacros(screen, childMacros(parentMacros, nodeMacros), host),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nodeMacrosKey stands in for nodeMacros
    [screen, parentMacros, nodeMacrosKey, host]
  );
  const screenFont = screenFontOf(screen, useContext(RenderModeContext));
  const childEmbed = useMemo<EmbedContextValue>(
    () => ({
      resolveScreen: embed.resolveScreen,
      depth: embed.depth + 1,
      topScreenPath: embed.topScreenPath,
      chain: [...embed.chain, authoredRef],
      ancestors: [...embed.ancestors, screenRef],
      documents: [...(embed.documents ?? []), screen],
      maxDepth: embed.maxDepth,
      instanceKey,
      embedIndex: embedIndexOf(screen, macros),
      screenFont,
      sourceType: screen.metadata.source.type,
      host,
    }),
    [embed, screenRef, authoredRef, instanceKey, screen, macros, screenFont, host]
  );
  // Asset refs inside this document are relative to it: fold only this
  // screen's own link and hand the result to the parent's resolver, so nested
  // screens compose link by link up to the top-level resolver.
  const parentResolve = useContext(AssetResolverContext);
  const resolveAsset = useMemo<ResolveAsset>(
    () => (ref) => parentResolve(rebaseThroughEmbed(authoredRef, ref)),
    [parentResolve, authoredRef]
  );
  // This instance's own staged values, answering to the enclosing screen's.
  const stagingStore = useStagingInstance(screen, macros);
  // Its pages, in the top-level renderer's store.
  const pageStore = useContext(PageSelectionContext)?.store ?? null;
  return { macros, screenFont, childEmbed, resolveAsset, stagingStore, pageStore };
}

/** A nested screen's nodes, in its PV scope and page instance. */
function NestedScreenBody({
  screen,
  macros,
  instanceKey,
  pageStore,
  pageToken,
}: {
  screen: ScreenJSON;
  macros: MacroValues;
  instanceKey: string;
  pageStore: PageSelectionStore | null;
  pageToken: string;
}) {
  return (
    <ScreenPVScope
      formulas={screen.formulas}
      macros={macros}
      localChannels={screen.localChannels}
      instanceKey={instanceKey}
      token={pageToken}
    >
      <PageInstance
        store={pageStore}
        instanceKey={instanceKey}
        token={pageToken}
        screen={screen}
        macros={macros}
      >
        <WidgetNodeView
          node={screen.root}
          macros={macros}
          formulas={screen.formulas}
          idChain={[]}
        />
      </PageInstance>
    </ScreenPVScope>
  );
}

function EmbeddedScreenView({
  screen: loaded,
  screenRef,
  instanceKey,
  authoredRef,
  nodeMacros,
  parentMacros,
  embed,
  group,
  resize,
  box,
}: {
  screen: ScreenJSON;
  screenRef: string;
  instanceKey: string;
  authoredRef: string;
  nodeMacros: Record<string, string> | undefined;
  parentMacros: MacroValues;
  embed: EmbedContextValue;
  group: unknown;
  resize: EmbedResize | undefined;
  box: { width: number; height: number };
}) {
  const screen = useMemo(() => selectGroup(loaded, group), [loaded, group]);
  // Its pages are kept in the top-level renderer's store under its resolved
  // ref, group and macros (not the loaded object: a remount on a page switch
  // may load a new copy of the same screen, and must find its pages as it
  // left them).
  const { macros, screenFont, childEmbed, resolveAsset, stagingStore, pageStore } = useNestedScreen(
    {
      screen,
      screenRef,
      authoredRef,
      instanceKey,
      nodeMacros,
      parentMacros,
      embed,
      host: embed.host,
    }
  );
  const pageToken = useMemo(
    () => JSON.stringify([screenRef, group ?? null, macros]),
    [screenRef, group, macros]
  );

  const fit = embedFit(resize, box, screen.metadata.size);
  // Its mode: its own colorMode, else the host's. Where that differs from the
  // host's, the embed root is a scheme root of its own (the scheme's values in
  // its mode, Carbon's light tokens) and paints its light canvas; where it
  // does not, it stays transparent, as a caInclude is in caQtDM.
  const enclosingMode = useContext(ScreenModeContext);
  const screenMode = screenModeOf(screen, enclosingMode);
  const ownRoot = screenMode !== enclosingMode && screenMode !== null;
  const flat = useContext(SchemeContext);
  const content = (
    <NestedScreenBody
      screen={screen}
      macros={macros}
      instanceKey={instanceKey}
      pageStore={pageStore}
      pageToken={pageToken}
    />
  );
  const body = fit.inner === null ? content : <div style={fit.inner}>{content}</div>;
  return (
    <AssetResolverContext.Provider value={resolveAsset}>
      <EmbedContext.Provider value={childEmbed}>
        <ScreenModeContext.Provider value={screenMode}>
          <Staging.Provider value={stagingStore}>
            <div
              data-testid="embedded-screen"
              data-screen-id={screen.id}
              data-resize={resize}
              {...(ownRoot
                ? {
                    className: 'canopy-screen',
                    'data-scheme': flat.meta.flatHash,
                    'data-theme': screenMode,
                  }
                : {})}
              style={{
                ...fit.outer,
                ...screenFontStyle(screenFont, embed.screenFont),
                ...fixedFontStyle(screen),
                ...(ownRoot
                  ? { colorScheme: screenMode, ...canvasStyle(screenCanvasOf(screen)) }
                  : {}),
              }}
            >
              {ownRoot ? <LightZone>{body}</LightZone> : body}
            </div>
          </Staging.Provider>
        </ScreenModeContext.Provider>
      </EmbedContext.Provider>
    </AssetResolverContext.Provider>
  );
}

// ── Hover displays ──────────────────────────────────────────────────────────

/**
 * A node's hover display (hoverDisplay.tsx): its file resolved as an embedded
 * screen's is, against the declaring document, with the embed path's cycle
 * and depth guards; the screen drawn by {@link HoverDisplayScreen}.
 */
function NodeHoverDisplay({
  node,
  spec,
  macros,
  over,
  embed,
}: {
  node: WidgetNode;
  spec: HoverDisplaySpec;
  macros: MacroValues;
  over: boolean;
  embed: EmbedContextValue;
}) {
  const authored = hoverDisplayFile(node, spec, macros);
  const screenRef =
    authored !== undefined
      ? resolveAgainstChain(embed.topScreenPath, embed.chain, authored)
      : undefined;
  const refused =
    screenRef !== undefined && embed.ancestors.includes(screenRef)
      ? 'it would show a screen inside itself'
      : embed.depth >= embed.maxDepth
        ? `depth limit ${embed.maxDepth}`
        : null;
  const nodeMacros = hoverDisplayMacros(node, spec);
  const nodeMacrosKey = JSON.stringify(nodeMacros ?? null);
  const render = useCallback(
    (screen: ScreenJSON, ref: string, openedAt: Date) => (
      <HoverDisplayScreen
        screen={screen}
        screenRef={ref}
        authoredRef={authored ?? ref}
        instanceKey={`${embed.instanceKey}/hover:${node.id}`}
        nodeMacros={nodeMacros}
        parentMacros={macros}
        openedAt={openedAt}
        embed={embed}
      />
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nodeMacrosKey stands in for nodeMacros
    [authored, embed, node.id, nodeMacrosKey, macros]
  );
  return (
    <HoverDisplay
      over={over}
      delayMs={spec.delayMs}
      screenRef={screenRef}
      refused={refused}
      resolveScreen={embed.resolveScreen}
      render={render}
    />
  );
}

/**
 * A hover display's screen, drawn as a screen root of its own: caQtDM's popup
 * is a window. It takes its mode from its own metadata (else the viewer's),
 * paints its canvas default, and fills its `hostValue` macros from its own
 * file and open time. Its nodes start enabled whatever the hosting node is.
 */
function HoverDisplayScreen({
  screen,
  screenRef,
  authoredRef,
  instanceKey,
  nodeMacros,
  parentMacros,
  openedAt,
  embed,
}: {
  screen: ScreenJSON;
  screenRef: string;
  authoredRef: string;
  instanceKey: string;
  nodeMacros: Record<string, string> | undefined;
  parentMacros: MacroValues;
  openedAt: Date;
  embed: EmbedContextValue;
}) {
  const ownHost = useMemo(() => hostInfoOf(screen, openedAt), [screen, openedAt]);
  const { macros, screenFont, childEmbed, resolveAsset, stagingStore, pageStore } = useNestedScreen(
    {
      screen,
      screenRef,
      authoredRef,
      instanceKey,
      nodeMacros,
      parentMacros,
      embed,
      host: ownHost,
    }
  );
  const pageToken = useMemo(
    () => JSON.stringify(['hover', screenRef, macros]),
    [screenRef, macros]
  );
  // A screen root: its stated mode, else the viewer's (never the hosting
  // screen's), on its own data-theme, as the portaled chip reads it.
  const screenMode = screenModeOf(screen, null);
  const theme = useDrawnMode(screenMode);
  const flat = useContext(SchemeContext);
  return (
    <AssetResolverContext.Provider value={resolveAsset}>
      <EmbedContext.Provider value={childEmbed}>
        <ScreenModeContext.Provider value={screenMode}>
          <AncestorDisabledContext.Provider value={false}>
            <AncestorVisibleUnansweredContext.Provider value={null}>
              {/* Nothing in a hover display replaces a macro of the screen. */}
              <ReplacedMacrosContext.Provider value={null}>
                <Staging.Provider value={stagingStore}>
                  <ModeZone mode={screenMode}>
                    <div
                      className="canopy-screen"
                      data-testid="hover-display-screen"
                      // A window of its own: its xy-plots align only with each other.
                      data-canopy-window=""
                      data-screen-id={screen.id}
                      data-scheme={flat.meta.flatHash}
                      data-theme={theme}
                      style={{ ...windowRootStyle(screen, screenFont), colorScheme: theme }}
                    >
                      <NestedScreenBody
                        screen={screen}
                        macros={macros}
                        instanceKey={instanceKey}
                        pageStore={pageStore}
                        pageToken={pageToken}
                      />
                    </div>
                  </ModeZone>
                </Staging.Provider>
              </ReplacedMacrosContext.Provider>
            </AncestorVisibleUnansweredContext.Provider>
          </AncestorDisabledContext.Provider>
        </ScreenModeContext.Provider>
      </EmbedContext.Provider>
    </AssetResolverContext.Provider>
  );
}

// ── Top-level renderer ──────────────────────────────────────────────────────

/**
 * Render a Screen IR document.
 *
 * Macro semantics: the screen's declared defaults, overridden by the caller's
 * `macros`, substituted across ALL string props (`${NAME}` and legacy
 * `$(NAME)`); embedded screens receive the parent's effective macros plus the
 * embedding node's overrides. Unresolved macros stay visible verbatim.
 */
export function ScreenRenderer({
  screen,
  macros,
  resolveScreen,
  resolveAsset,
  maxDepth = 8,
  screenPath,
  colorScheme = canopyDefaultFlat,
  renderMode,
  displayId,
  hideNode,
  liveRegistry,
  openPages,
}: ScreenRendererProps) {
  const inheritedMode = useContext(RenderModeContext);
  const mode = renderMode ?? inheritedMode;
  const screenFont = screenFontOf(screen, mode);
  // Always provided, so a host that starts or stops hiding nodes re-renders
  // the nodes and remounts none of them.
  const inheritedHide = useContext(HideNodeContext);
  const [ownDisplayId] = useState(newDisplayId);
  const did = displayId ?? ownDisplayId;
  // The file and open time of the `hostValue` macros: a new document (a
  // reload) opens the screen again.
  const screenHost = useMemo(() => hostInfoOf(screen), [screen]);
  const effectiveMacros = useMemo(
    () => topScreenMacros(screen, macros ?? {}, did, screenHost),
    [screen, macros, did, screenHost]
  );
  const embed = useMemo<EmbedContextValue>(
    () => ({
      resolveScreen,
      depth: 0,
      topScreenPath: screenPath,
      chain: [],
      // The top document is on the path too, so a screen embedding itself is a cycle.
      ancestors: screenPath ? [resolveAgainstChain(undefined, [], screenPath)] : [],
      documents: [screen],
      maxDepth,
      instanceKey: '',
      embedIndex: embedIndexOf(screen, effectiveMacros),
      screenFont,
      sourceType: screen.metadata.source.type,
      host: screenHost,
    }),
    [resolveScreen, maxDepth, screenPath, screen, effectiveMacros, screenFont, screenHost]
  );

  // The scheme's stylesheet, scoped to this root by data-scheme; the mode is
  // mirrored onto data-theme imperatively, so a mode flip renders nothing.
  useSchemeStyleSheet(colorScheme);
  // One device store, one hover-group store and one screen menu per screen
  // document: a screen opened in place of this one starts with no focus, menu
  // or hover left over.
  const [devices, setDevices] = useState(() => ({
    screen,
    store: new DeviceStore(),
    hoverGroups: new HoverGroupStore(),
    positionHover: new PositionHoverStore(),
    menu: new ScreenMenuStore(),
  }));
  if (devices.screen !== screen) {
    setDevices({
      screen,
      store: new DeviceStore(),
      hoverGroups: new HoverGroupStore(),
      positionHover: new PositionHoverStore(),
      menu: new ScreenMenuStore(),
    });
  }
  // A right click no node's menu took opens the screen's own, where the host
  // offers the hover details switch. A menu drawn over the screen is not the
  // screen, and with Shift, or in a field, the browser's own menu opens.
  const offersSwitch = useContext(HoverDetailsContext).setShown !== undefined;
  const screenMenu = devices.menu;
  const onContextMenu = useMemo(
    () =>
      offersSwitch
        ? (e: MouseEvent<HTMLDivElement>) => {
            if (e.shiftKey || isEditable(e.target)) return;
            if (!e.currentTarget.contains(e.target as Node)) return;
            e.preventDefault();
            screenMenu.open({ x: e.clientX, y: e.clientY });
          }
        : undefined,
    [offersSwitch, screenMenu]
  );
  const deviceStore = devices.store;
  // The pointer's place, for the nodes found by position (positionHover.ts).
  const positionHover = devices.positionHover;
  const onMouseMove = useCallback(
    (e: MouseEvent<HTMLDivElement>) =>
      positionHover.move(e.clientX, e.clientY, e.target instanceof Element ? e.target : null),
    [positionHover]
  );
  const onMouseLeave = useCallback(() => positionHover.clear(), [positionHover]);
  const stagingStore = useStagingInstance(screen, effectiveMacros);
  // The page-selection store of this screen and every screen embedded in it.
  const [pageStore] = useState(() => new PageSelectionStore(openPages));
  useLayoutEffect(() => {
    if (openPages !== undefined) pageStore.open(openPages);
  }, [pageStore, openPages]);
  // The macros a chooser replaced on this screen or a screen embedded in it,
  // over the macros the caller passed: one store per document and passed set.
  const passedKey = JSON.stringify(macros ?? {});
  const [replaced, setReplaced] = useState(() => ({
    screen,
    passedKey,
    store: new ReplacedMacroStore(macros ?? {}),
  }));
  if (replaced.screen !== screen || replaced.passedKey !== passedKey) {
    setReplaced({ screen, passedKey, store: new ReplacedMacroStore(macros ?? {}) });
  }
  // Which formulas have answered, per instance, for every scope of the screen.
  const [answerStore] = useState(() => new FormulaAnswerStore());
  const pageToken = useMemo(
    () => `${docToken(screen)}|${JSON.stringify(effectiveMacros)}`,
    [screen, effectiveMacros]
  );
  const host = useContext(ActionHostContext);
  const rootRef = useRef<HTMLDivElement>(null);
  // The layer every hover label of the screen is drawn in, above its nodes and
  // outside every box that clips them: the top screen's own, in the host's
  // root (or the page body); an embedded screen draws in the top one's.
  const outerLabelLayer = useContext(HoverLabelLayerContext);
  const [ownLabelLayer, setOwnLabelLayer] = useState<HTMLDivElement | null>(null);
  const [labelHost, setLabelHost] = useState<Element | null>(null);
  useLayoutEffect(() => {
    if (outerLabelLayer !== null) return;
    setLabelHost(rootRef.current?.closest('[data-canopy-host-root]') ?? document.body);
  }, [outerLabelLayer]);
  const labelLayer = outerLabelLayer ?? ownLabelLayer;
  // A screen stating its mode draws in it under either viewer theme: set once,
  // flips ignored. Any other follows the viewer's, mirrored imperatively.
  const screenMode = screenModeOf(screen, null);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return undefined;
    const apply = () => {
      const theme = screenMode ?? getMode();
      el.dataset.theme = theme;
      el.style.colorScheme = theme;
    };
    apply();
    return screenMode === null ? subscribeMode(apply) : undefined;
  }, [screenMode]);

  const tree = (
    <RenderModeContext.Provider value={mode}>
      <HideNodeContext.Provider value={hideNode ?? inheritedHide}>
        <SchemeContext.Provider value={colorScheme}>
          <EmbedContext.Provider value={embed}>
            <DeviceStoreContext.Provider value={deviceStore}>
              <HoverGroupStoreContext.Provider value={devices.hoverGroups}>
                <Staging.Provider value={stagingStore}>
                  <ReplacedMacrosContext.Provider value={replaced.store}>
                    <ScreenModeContext.Provider value={screenMode}>
                      <ModeZone mode={screenMode}>
                        <div
                          ref={rootRef}
                          className="canopy-screen"
                          data-testid="screen-root"
                          // The window: its xy-plots and those of every screen it
                          // includes share their align groups (charts/alignGroup.ts).
                          data-canopy-window=""
                          data-screen-id={screen.id}
                          data-scheme={colorScheme.meta.flatHash}
                          data-render-mode={mode}
                          onContextMenu={onContextMenu}
                          onMouseMove={onMouseMove}
                          onMouseLeave={onMouseLeave}
                          style={windowRootStyle(screen, screenFont)}
                        >
                          <FormulaAnswerContext.Provider value={answerStore}>
                            <ScreenPVScope
                              formulas={screen.formulas}
                              macros={effectiveMacros}
                              localChannels={screen.localChannels}
                              instanceKey=""
                              token={pageToken}
                            >
                              <PageInstance
                                store={pageStore}
                                instanceKey=""
                                token={pageToken}
                                screen={screen}
                                macros={effectiveMacros}
                              >
                                <HoverLabelLayerContext.Provider value={labelLayer}>
                                  <FieldMessageContext.Provider value={drawFieldMessage}>
                                    <WidgetNodeView
                                      node={screen.root}
                                      macros={effectiveMacros}
                                      formulas={screen.formulas}
                                      idChain={[]}
                                    />
                                  </FieldMessageContext.Provider>
                                </HoverLabelLayerContext.Provider>
                              </PageInstance>
                              {outerLabelLayer === null &&
                                labelHost !== null &&
                                createPortal(
                                  <div
                                    ref={setOwnLabelLayer}
                                    data-canopy-hover-labels=""
                                    style={HOVER_LABEL_LAYER_STYLE}
                                  />,
                                  labelHost
                                )}
                              {host.plotPVs !== undefined && <DeviceMenu plotPVs={host.plotPVs} />}
                              <ScreenMenu store={screenMenu} />
                            </ScreenPVScope>
                          </FormulaAnswerContext.Provider>
                        </div>
                      </ModeZone>
                    </ScreenModeContext.Provider>
                  </ReplacedMacrosContext.Provider>
                </Staging.Provider>
              </HoverGroupStoreContext.Provider>
            </DeviceStoreContext.Provider>
          </EmbedContext.Provider>
        </SchemeContext.Provider>
      </HideNodeContext.Provider>
    </RenderModeContext.Provider>
  );

  const hovered = (
    <PositionHoverStoreContext.Provider value={positionHover}>
      {tree}
    </PositionHoverStoreContext.Provider>
  );
  const recorded =
    liveRegistry === undefined ? (
      hovered
    ) : (
      <LiveRegistryContext.Provider value={liveRegistry}>{hovered}</LiveRegistryContext.Provider>
    );
  // Without a resolver the context's identity default applies.
  if (!resolveAsset) return recorded;
  return (
    <AssetResolverContext.Provider value={resolveAsset}>{recorded}</AssetResolverContext.Provider>
  );
}
