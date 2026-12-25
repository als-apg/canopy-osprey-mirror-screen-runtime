// @slaclab/canopy-screen-widgets — Carbon PV widgets, drawing primitives, and
// the widget registry.

// DisplayFormat is a merged value+type export (const object + type alias of
// the same name); re-exporting it via plain `export {}` already carries both
// facets, so it must not also appear in the `export type {}` list below
// (TypeScript rejects that as a duplicate identifier).
export { WIDGET_CATALOG, ALL_WIDGET_TYPES, DisplayFormat } from './types.js';
export type {
  RuleExpression,
  RulePV,
  Rule,
  Action,
  LayoutMode,
  Position,
  Size,
  AbsoluteLayout,
  WidgetType,
  WidgetProps,
} from './types.js';

export {
  alarmColor,
  alarmBorderColor,
  alarmBorderStyle,
  alarmContentColor,
  CARBON_ALARM_PALETTE,
  EDM_ALARM_PALETTE,
} from './alarm.js';
export type { AlarmPalette } from './alarm.js';

// Render mode (edm | carbon): the presentation switch widgets read via context.
export {
  RENDER_MODES,
  DEFAULT_RENDER_MODE,
  RENDER_PROFILES,
  RenderModeContext,
  parseRenderMode,
  useRenderMode,
  useRenderProfile,
} from './renderMode.js';
export type { RenderMode, RenderProfile } from './renderMode.js';

// The PV context (and PV shapes) the widget set reads through usePV. The
// screen runtime installs screen-scoped PVServices (formula:// formula channels)
// into THIS context instance; re-exporting it here binds the runtime to the
// exact copy its widgets consume without a second direct SDK dependency.
export { PVServiceContext } from '@slaclab/canopy-react';
export { AlarmSeverity, DISCONNECTED_PV } from '@slaclab/canopy-client';
export type { PVData, PVListener, PVService } from '@slaclab/canopy-client';

export { AssetResolverContext, useResolveAsset } from './assets.js';
export type { ResolveAsset } from './assets.js';

export { WriteGate, useWriteGate } from './writeGate/WriteGate.js';
export {
  CONFIRM_KIND_PROP,
  CONFIRM_MESSAGE_PROP,
  CONFIRM_TEXT_PROP,
  CONFIRM_TITLE_PROP,
  CONFIRM_VERB_PROP,
  CONFIRM_WRITES_PROP,
  ELEMENT_NEEDS_GATE,
  ELEMENT_NOT_LOCAL,
  NOT_CONNECTED_REASON,
  NOT_WRITABLE_REASON,
  asksToConfirm,
  dialogText,
  directRefusal,
  gatedWriteOptions,
  useGatedWrite,
  writesBlockedReason,
} from './writeGate/useGatedWrite.js';
export {
  CHANNEL_NOT_CONNECTED_REASON,
  CHANNEL_NOT_NAMED_REASON,
  useGatedWrites,
} from './writeGate/useGatedWrites.js';
export type {
  GatedWrites,
  GatedWritesOptions,
  GatedWritesValues,
  GatedWritesWriteOptions,
} from './writeGate/useGatedWrites.js';

// The data widgets, and the bridge between a waveform table and the PV menu
// that offers its "Copy/Paste Data as CSV" (one handle per rendered table).
export { PVTable } from './tables/PVTable.js';
export { WaveformTable } from './tables/WaveformTable.js';
export {
  COPY_CSV_LABEL,
  PASTE_CSV_LABEL,
  createTableMenuHandle,
  isTableMenuHandle,
} from './tables/tableMenuBridge.js';
export type { TableMenuHandle } from './tables/tableMenuBridge.js';
export { LiveImage } from './image/LiveImage.js';
export { roiWriteRule } from './image/roiWrite.js';
export { WaterfallPlot } from './image/WaterfallPlot.js';
export { AnalogClock } from './drawing/AnalogClock.js';
export { allConfirmed, valueToSend } from './writeGate/types.js';
export { KIND_CHANGED, madeForOf, writeOutdated } from './writeGate/madeFor.js';
export type { MadeFor } from './writeGate/madeFor.js';
export { BIT_NOT_A_STATE, BIT_VALUE_UNKNOWN, bitRefusal } from './pv-wrappers/bits.js';
export { stateRefusal } from './pv-wrappers/numericEntry.js';
export {
  WRITE_PASSWORD_PROP,
  checkPassword,
  passwordGranted,
  passwordUnavailable,
  writePasswordOf,
} from './writeGate/writePassword.js';
export {
  PASSWORD_NO_PROMPT,
  PASSWORD_UNREADABLE,
  opensFile,
  runsCommand,
  runsScript,
} from './unavailable.js';
export type { WritePassword, WritePasswordHash } from './writeGate/writePassword.js';
export {
  STAGE_PROP,
  Staging,
  createStagingStore,
  exactNumberText,
  hasStage,
  stageScope,
  stagedText,
} from './staging/staging.js';
export type { StagedValue, StagingStore } from './staging/staging.js';
export {
  DISABLED_REASON,
  ENABLED_PROP,
  SelfDisabledContext,
  WRITES_INERT_PROP,
  disabledReason,
  isDisabled,
  useSelfDisabled,
} from './writeGate/inert.js';
export { FRAMED_INSET_PROP } from './shared/framedLabel.js';
export type {
  BitTarget,
  WriteContent,
  WriteValue,
  SentValue,
  WriteOutcomeKind,
  WriteOutcome,
  WriteRequest,
  WriteDialogText,
  WriteRunOptions,
  PlanRequest,
  PlanResult,
  WriteRunResult,
  WriteGateService,
  PasswordRequest,
} from './writeGate/types.js';
export type {
  WriteWhat,
  WritableHandle,
  GatedWrite,
  GatedWriteOptions,
  GatedWriteResult,
} from './writeGate/useGatedWrite.js';

// Write kind: whether a widget's channel is written as a setpoint, a command, or not at all.
export { writeKind, actionWriteTargets, writeDialogAction } from './record/writeKind.js';
export type { WriteKind, ActionWriteTarget } from './record/writeKind.js';

// Live registry: what the mounted nodes of a page's screen show now, by widget key.
export {
  LiveNodeContext,
  LiveRegistry,
  LiveRegistryContext,
  widgetKey,
  liveChannels,
  useLiveDisplay,
  useLiveDisplays,
  useLiveHidden,
  useLiveNode,
  useLiveTab,
} from './record/liveRegistry.js';
export type {
  LiveChannel,
  LiveNodeEntry,
  LiveNodeFacts,
  LiveNodeHandle,
  LiveRuleArm,
} from './record/liveRegistry.js';

export { widgetRegistry } from './registry/WidgetRegistry.js';
export type {
  WidgetDefinition,
  PropSchema,
  WidgetRendererProps,
} from './registry/WidgetRegistry.js';

export { registerBuiltinWidgets } from './registry/registerBuiltins.js';

export {
  CarbonPVTextDisplay,
  CarbonPVTextInput,
  CarbonPVButton,
  CarbonPVSlider,
  CarbonPVToggle,
  CarbonPVProgressBar,
  CarbonPVLed,
  CarbonPVDropdown,
  CarbonPVCheckbox,
  CarbonPVByteIndicator,
} from './pv-wrappers/CarbonWidgets.js';

// How a text readout formats a channel's value (precision, units, enum labels).
export {
  displayText,
  formatTemplate,
  parseFormatTemplate,
  widgetPrecision,
} from './pv-wrappers/pvText.js';
export type { FormatTemplate } from './pv-wrappers/pvText.js';

// The alarm zones a meter or tank draws, resolved against its range and limits.
export { resolveZones, zoneMode } from './pv-wrappers/zones.js';
export type {
  ResolvedZones,
  ZoneColors,
  ZoneGradientStop,
  ZoneKind,
  ZoneLimits,
  ZoneLimitsFrom,
  ZoneMode,
  ZoneRange,
  ZoneSegment,
} from './pv-wrappers/zones.js';

// Qt's colour arithmetic (QColor::lighter / darker), as caQtDM shades a colour.
export { qtShade, rgbCss } from './shared/qtColor.js';
export type { Rgb } from './shared/qtColor.js';

export { ArcWidget } from './drawing/ArcWidget.js';
export { LineWidget } from './drawing/LineWidget.js';
export { MIN_HIT_WIDTH, readHitShape, shapeContains, shapeLabelPoint } from './drawing/shapeHit.js';
export type { HitShape, ShapePoint } from './drawing/shapeHit.js';
export { ScreenImageWidget } from './drawing/ScreenImageWidget.js';
export { decodeImageFrames } from './drawing/imageFrames.js';
export type { ImageFrames } from './drawing/imageFrames.js';
export {
  readContentRotation,
  turnPoints,
  turnedImageTransform,
  turnedShapeTransform,
} from './drawing/contentRotation.js';
export { WaveformPlot } from './charts/WaveformPlot.js';
export { XYPlot } from './charts/XYPlot.js';

export { RestoreOffersContext } from './record/restoreOffer.js';
export { useFitText, computeFitFontSize, MIN_FONT_SIZE } from './shared/useFitText.js';
export {
  PageChannels,
  PageSelectionContext,
  PageSelectionStore,
  pageChannelOf,
  pageSendOf,
  pageSpecOf,
  useSelectPage,
} from './shared/pageSelection.js';
export type {
  InstancePageChannel,
  PageAxis,
  PageChannelSpec,
  PageScope,
  PageSelection,
  PageSend,
  PageSpec,
  PageTrigger,
} from './shared/pageSelection.js';
export { FieldMessageContext } from './shared/fieldMessage.js';
export type { DrawFieldMessage } from './shared/fieldMessage.js';
export type { UseFitTextResult } from './shared/useFitText.js';
