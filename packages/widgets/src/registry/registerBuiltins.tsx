import type { CSSProperties, ReactNode } from 'react';
import { widgetRegistry } from './WidgetRegistry.js';
import type { WidgetRendererProps, PropSchema } from './WidgetRegistry.js';
import {
  CarbonPVTextDisplay,
  CarbonPVTextInput,
  CarbonPVButton,
  CarbonPVSlider,
  CarbonPVToggle,
  CarbonPVProgressBar,
  CarbonPVLed,
  CarbonPVMultiStateLed,
  CarbonPVTank,
  CarbonPVThermometer,
  CarbonPVDropdown,
  CarbonPVRadioGroup,
  CarbonPVCheckbox,
  CarbonPVByteIndicator,
  CarbonPVMeter,
  CarbonPVSpinbox,
  CarbonPVScrollbar,
} from '../pv-wrappers/CarbonWidgets.js';
import { LineWidget } from '../drawing/LineWidget.js';
import { PolygonWidget } from '../drawing/PolygonWidget.js';
import { ScreenImageWidget } from '../drawing/ScreenImageWidget.js';
import { WaveformPlot } from '../charts/WaveformPlot.js';
import { XYPlot } from '../charts/XYPlot.js';
import { PVArrayPlot } from '../charts/PVArrayPlot.js';
import { StripChart } from '../charts/StripChart.js';
import { useFitText } from '../shared/useFitText.js';
import { styleProp } from '../shared/styleProp.js';
import { FLEX_VERTICAL, textFace, textTurn, turnedTextBox } from '../shared/textFace.js';
import type { WidgetProps } from '../types.js';
import { TabPages } from '../shared/TabPages.js';
import { tabTitles } from '../shared/pageSelection.js';
import { QtFrame, SCROLL_AREA_FRAME_WIDTH, ScrollAreaFrame } from '../shared/QtFrame.js';
import { QtScrollViewport } from '../shared/QtScrollViewport.js';
import { ArcWidget } from '../drawing/ArcWidget.js';
import { AnalogClock } from '../drawing/AnalogClock.js';
import { PVTable } from '../tables/PVTable.js';
import { WaveformTable } from '../tables/WaveformTable.js';
import { LiveImage } from '../image/LiveImage.js';
import { WaterfallPlot } from '../image/WaterfallPlot.js';
import { COLOR_MAP_NAMES, ENCODINGS, PACKINGS } from '../image/core/index.js';
import { ROI_MARKERS, ROI_TYPES } from '../image/liveImageChrome.js';
import { ROI_WRITE_TYPES } from '../image/roiWrite.js';
import { INTENSITY_FROM_PV } from '../image/waterfallModel.js';
import { TABLE_FORMATS } from '../tables/waveformTableText.js';
import { readContentRotation, turnedShapeTransform } from '../drawing/contentRotation.js';
import { useRenderProfile } from '../renderMode.js';

// ── Shared prop schemas ─────────────────────────────────────────────────────

const pvSchema: PropSchema = {
  key: 'pvName',
  label: 'PV Name',
  type: 'pv',
  section: 'pv',
};

/** Select options whose labels are their values (IR enum words). */
const options = (values: readonly string[]) => values.map((value) => ({ label: value, value }));

/** The colour maps a live image and a waterfall plot share. */
const colorMapSchema: PropSchema = {
  key: 'colorMap',
  label: 'Color Map',
  type: 'select',
  section: 'appearance',
  options: options(COLOR_MAP_NAMES),
};

/** The markers a live image draws an ROI with. */
const roiMarkerOptions = options(ROI_MARKERS);

const alarmSchemas: PropSchema[] = [
  { key: 'alarmSensitiveBorder', label: 'Alarm Border', type: 'boolean', section: 'alarm' },
  { key: 'alarmSensitiveContent', label: 'Alarm Content', type: 'boolean', section: 'alarm' },
];

const appearanceSchemas: PropSchema[] = [
  { key: 'foregroundColor', label: 'Foreground', type: 'color', section: 'appearance' },
  { key: 'backgroundColor', label: 'Background', type: 'color', section: 'appearance' },
  { key: 'fontSize', label: 'Font Size', type: 'number', section: 'appearance', min: 8, max: 72 },
  {
    key: 'opacity',
    label: 'Transparency (%)',
    type: 'number',
    section: 'appearance',
    min: 0,
    max: 100,
    step: 1,
  },
];

const fitTextSchema: PropSchema = {
  key: 'fitText',
  label: 'Shrink to Fit',
  type: 'boolean',
  section: 'appearance',
};

const fontStyleSchemas: PropSchema[] = [
  {
    key: 'fontWeight',
    label: 'Font Weight',
    type: 'select',
    section: 'appearance',
    options: [
      { label: 'Normal', value: 'normal' },
      { label: 'Bold', value: 'bold' },
    ],
  },
  {
    key: 'fontStyle',
    label: 'Font Style',
    type: 'select',
    section: 'appearance',
    options: [
      { label: 'Normal', value: 'normal' },
      { label: 'Italic', value: 'italic' },
    ],
  },
];

// NOTE: containers render `children` (nested widget overlays from the canvas's
// recursive renderer). Children are absolutely positioned against this box, so
// do NOT add `overflow: hidden` here or to `.widget-overlay` — the imported Qt
// `centralwidget` arrives as a 0×0 Rectangle wrapper, and clipping would make
// every nested widget invisible again (the bug this whole change fixes).
function RectangleWidget({ layout, props, isSelected, children }: WidgetRendererProps) {
  const turn = readContentRotation(props);
  if (turn !== 0) {
    return (
      <TurnedShape shape="rect" turn={turn} layout={layout} props={props} isSelected={isSelected}>
        {children}
      </TurnedShape>
    );
  }
  return (
    <div
      style={{
        width: layout.width,
        height: layout.height,
        backgroundColor: props.fill ? (props.fillColor ?? '#393939') : 'transparent',
        border: `${props.lineWidth ?? 1}px ${props.lineStyle ?? 'solid'} ${props.lineColor ?? '#6f6f6f'}`,
        borderRadius: props.cornerRadius ?? 0,
        outline: isSelected ? '2px solid #0f62fe' : 'none',
      }}
    >
      {children}
    </div>
  );
}

function EllipseWidget({ layout, props, isSelected, children }: WidgetRendererProps) {
  const turn = readContentRotation(props);
  if (turn !== 0) {
    return (
      <TurnedShape
        shape="ellipse"
        turn={turn}
        layout={layout}
        props={props}
        isSelected={isSelected}
      >
        {children}
      </TurnedShape>
    );
  }
  return (
    <div
      style={{
        width: layout.width,
        height: layout.height,
        backgroundColor: props.fill ? (props.fillColor ?? '#393939') : 'transparent',
        border: `${props.lineWidth ?? 1}px ${props.lineStyle ?? 'solid'} ${props.lineColor ?? '#6f6f6f'}`,
        borderRadius: '50%',
        outline: isSelected ? '2px solid #0f62fe' : 'none',
      }}
    >
      {children}
    </div>
  );
}

/**
 * A Rectangle or Ellipse with `contentRotation`: the outline drawn in an SVG,
 * turned clockwise, scaled down to fit the box and centred (caQtDM's
 * caGraphics), clipped to the box, the line width kept. The box does not
 * turn, and neither do its children.
 */
function TurnedShape({
  shape,
  turn,
  layout,
  props,
  isSelected,
  children,
}: {
  shape: 'rect' | 'ellipse';
  turn: number;
  layout: WidgetRendererProps['layout'];
  props: WidgetProps;
  isSelected: boolean;
  children?: ReactNode;
}) {
  const { width, height } = layout;
  const lineWidth = typeof props.lineWidth === 'number' ? props.lineWidth : 1;
  const lineStyle = (props.lineStyle as string | undefined) ?? 'solid';
  const dash =
    lineStyle === 'dashed'
      ? `${lineWidth * 4} ${lineWidth * 3}`
      : lineStyle === 'dotted'
        ? `${lineWidth} ${lineWidth * 2}`
        : undefined;
  const paint = {
    fill: props.fill ? ((props.fillColor as string | undefined) ?? '#393939') : 'none',
    stroke: lineWidth > 0 ? ((props.lineColor as string | undefined) ?? '#6f6f6f') : 'none',
    strokeWidth: lineWidth,
    strokeDasharray: dash,
    vectorEffect: 'non-scaling-stroke' as const,
    transform: turnedShapeTransform(shape, turn, width, height, lineWidth),
  };
  const inner = { w: Math.max(width - lineWidth, 0), h: Math.max(height - lineWidth, 0) };
  return (
    <div style={{ width, height, outline: isSelected ? '2px solid #0f62fe' : 'none' }}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{ display: 'block', overflow: 'hidden', pointerEvents: 'none' }}
      >
        {shape === 'rect' ? (
          <rect
            x={lineWidth / 2}
            y={lineWidth / 2}
            width={inner.w}
            height={inner.h}
            rx={(props.cornerRadius as number | undefined) ?? 0}
            {...paint}
          />
        ) : (
          <ellipse cx={width / 2} cy={height / 2} rx={inner.w / 2} ry={inner.h / 2} {...paint} />
        )}
      </svg>
      {children}
    </div>
  );
}

const FLEX_ALIGN = { left: 'flex-start', center: 'center', right: 'flex-end' } as const;

/** One run of a text-label's rich text (IR `runs[]`), as the label draws it. */
interface TextRun {
  text: string;
  style: CSSProperties;
  /** The run's own font size in px, before any shrink to fit. */
  fontSize?: number;
}

/** A run's `fontSize`: a number, or a numeric string; an unexpanded macro is none. */
function runFontSize(value: unknown): number | undefined {
  const size = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof size === 'number' && Number.isFinite(size) && size > 0 ? size : undefined;
}

/**
 * IR `runs`, the caLabel rich text the converter carries as data in place of
 * HTML: each run's text with its bold, italic, underline, colour and size.
 * Items without string `text` are skipped. Null when the node has no runs to
 * draw (absent, not an array, or none usable), so the plain `text` draws.
 */
function textRuns(value: unknown): TextRun[] | null {
  if (!Array.isArray(value)) return null;
  const runs: TextRun[] = [];
  for (const item of value as unknown[]) {
    if (typeof item !== 'object' || item === null) continue;
    const run = item as Record<string, unknown>;
    if (typeof run.text !== 'string') continue;
    const style: CSSProperties = {};
    if (run.bold === true) style.fontWeight = 'bold';
    if (run.italic === true) style.fontStyle = 'italic';
    if (run.underline === true) style.textDecoration = 'underline';
    const color = styleProp(run.color);
    if (color !== undefined) style.color = color;
    runs.push({ text: run.text, style, fontSize: runFontSize(run.fontSize) });
  }
  return runs.length > 0 ? runs : null;
}

/**
 * IR `padding` in authored px: a number of at least 0, or a macro that
 * expanded to one. Undefined for anything else (absent, an unexpanded macro).
 */
function labelPadding(value: unknown): number | undefined {
  const inset = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof inset === 'number' && Number.isFinite(inset) && inset >= 0 ? inset : undefined;
}

function StaticLabelWidget({ layout, props, isSelected }: WidgetRendererProps) {
  // No text prints nothing (a converted empty label or text box); the
  // builder places new labels with a stated text.
  const text = typeof props.text === 'string' ? props.text : '';
  const { textInset } = useRenderProfile();
  // IR `align` (EDM/Qt label alignment; absent = left) positions the text
  // block and aligns its lines; `fontFamily` when the IR carries one.
  const align = props.align === 'center' || props.align === 'right' ? props.align : 'left';
  // IR `verticalAlign` (absent = middle) places the block in the box's
  // height; `wordWrap` breaks its lines at the box's width (Phoebus labels).
  const vertical =
    props.verticalAlign === 'top' || props.verticalAlign === 'bottom'
      ? props.verticalAlign
      : 'middle';
  const wrap = props.wordWrap === true;
  const fontFamily =
    typeof props.fontFamily === 'string' && props.fontFamily !== '' ? props.fontFamily : undefined;
  const maxFontSize = (props.fontSize as number) ?? 14;
  const fit = (props.fitText as boolean) ?? false;
  // IR `runs` (caLabel rich text) draw in place of `text`, which holds their
  // plain text. They are React text children, never parsed as HTML.
  const runs = textRuns(props.runs);
  const { ref, fontSize } = useFitText<HTMLSpanElement>(
    maxFontSize,
    [text, props.runs, layout.width, layout.height],
    undefined,
    fit
  );

  // IR `textDirection` (absent = horizontal) turns the text inside the box,
  // as caLabelVertical does: the text block is placed in the box on its side,
  // `align` along the text and `verticalAlign` across it.
  const turn = textTurn(props);
  const inset = labelPadding(props.padding);
  const placement: CSSProperties = {
    display: 'flex',
    alignItems: FLEX_VERTICAL[vertical],
    justifyContent: FLEX_ALIGN[align],
    // IR `padding` (a Qt text edit's document margin) insets the text from
    // every edge, `align` and `verticalAlign` inside it; absent, the render
    // mode's text metrics (edm: flush like EDM's static text).
    padding: inset ?? `0 ${textInset ?? 4}px`,
  };
  const span = (
    <span
      ref={ref}
      style={{
        fontSize,
        fontFamily,
        ...textFace(props),
        textAlign: align,
        // Authored line breaks are content (EDM draws one line per '\n');
        // lines wrap at the box only with wordWrap.
        whiteSpace: wrap ? 'pre-wrap' : 'pre',
        // `lineSpacing: 'qt'` (a source look): Qt sets a text's lines at the
        // font's line spacing, ascent + descent + leading
        // (QFontMetrics::lineSpacing), CSS `normal`, not at 1 em.
        ...(props.lineSpacing === 'qt' && (wrap || text.includes('\n'))
          ? { lineHeight: 'normal' }
          : {}),
        // Clipped across only. The inherited line box is as high as the
        // font size, lower than the font's ascent plus descent, so a clip
        // at the line box cuts the foot of g, p and y. The widget's box
        // above still clips at the layout height.
        overflowX: 'clip',
        overflowY: 'visible',
        // A label too long for its box is cut at the box, as EDM cuts it:
        // an ellipsis would take the place of characters that fit.
        textOverflow: 'clip',
        maxWidth: '100%',
      }}
    >
      {runs === null
        ? text
        : runs.map((run, i) => (
            <span
              key={i}
              style={{
                ...run.style,
                // A run's own size shrinks with the label when it fits text.
                ...(run.fontSize !== undefined && {
                  fontSize: (run.fontSize * fontSize) / maxFontSize,
                }),
              }}
            >
              {run.text}
            </span>
          ))}
    </span>
  );

  return (
    <div
      style={{
        width: layout.width,
        height: layout.height,
        color: props.foregroundColor,
        backgroundColor: (props.backgroundColor as string) ?? 'transparent',
        ...(turn === null ? placement : { position: 'relative' }),
        outline: isSelected ? '1px solid #0f62fe' : 'none',
        userSelect: 'none',
        overflow: 'hidden',
        boxSizing: 'border-box',
      }}
    >
      {turn === null ? (
        span
      ) : (
        <div
          data-text-direction={turn.direction}
          style={{ ...turnedTextBox(turn.degrees, layout.width, layout.height), ...placement }}
        >
          {span}
        </div>
      )}
    </div>
  );
}

function GroupWidget({ id, layout, props, isSelected, isEditing, children }: WidgetRendererProps) {
  // A group that names its pages (`tabs`, a converted tab widget) is a tabbed
  // container: one page at a time under its headers.
  const titles = tabTitles(props);
  if (titles !== undefined) {
    return (
      <TabPages
        titles={titles}
        width={layout.width}
        height={layout.height}
        props={props}
        nodeId={id}
      >
        {children}
      </TabPages>
    );
  }
  // The dashed outline is an EDITOR affordance. At runtime groups are
  // invisible containers (EDM semantics) — converted screens are full of
  // them, and the outlines read as authored dashed rectangles.
  const border = isEditing ? `1px dashed ${isSelected ? '#0f62fe' : '#525252'}` : 'none';
  const title = typeof props.label === 'string' && props.label !== '' ? props.label : undefined;
  const background = styleProp(props.backgroundColor);
  // A converted scroll area: its children in a scrolling viewport, inside
  // QScrollArea's own edge.
  const scrolls = props.scrollX !== undefined || props.scrollY !== undefined;
  return (
    <div
      style={{
        position: 'relative',
        width: layout.width,
        height: layout.height,
        border,
        borderRadius: isEditing ? 2 : 0,
        backgroundColor: background ?? 'transparent',
        // A converted Qt container cuts its children at its box, as a QWidget
        // does; `clip`, not `hidden`, so the box never scrolls to a focus.
        overflow: props.clipChildren === true || scrolls ? 'clip' : undefined,
      }}
    >
      {scrolls ? <ScrollAreaFrame /> : <QtFrame props={props} />}
      <GroupChrome props={props} title={title} />
      {scrolls ? (
        // A scroll area's viewport, inside its frame: its children are cut
        // at it and scroll under it, with the bars `scrollX` / `scrollY`
        // ask for drawn beside it.
        <QtScrollViewport
          inset={SCROLL_AREA_FRAME_WIDTH}
          width={layout.width}
          height={layout.height}
          scrollX={scrollOverflow(props.scrollX)}
          scrollY={scrollOverflow(props.scrollY)}
        >
          {children}
        </QtScrollViewport>
      ) : (
        children
      )}
    </div>
  );
}

/**
 * A group's authored chrome, drawn as Phoebus's GroupRepresentation draws it.
 * The title is in `foregroundColor` with the group's font, the frame in
 * `lineColor` (else the foreground). A titled group is a group box: the frame
 * sits half the title height inside the box and the title breaks it at the
 * title height from the left; `titleStyle: 'bar'` puts the title in a bar
 * filled with the line colour across the top of a frame at the box's edge.
 * An untitled group with a `lineColor` is a plain frame at the box's edge.
 * An unset foreground is the theme's text colour (a role the runtime fills in).
 */
function GroupChrome({ props, title }: { props: WidgetProps; title: string | undefined }) {
  const fg = styleProp(props.foregroundColor);
  const line = styleProp(props.lineColor) ?? fg;
  if (title === undefined) {
    if (line === undefined) return null;
    return (
      <div
        aria-hidden
        style={{
          position: 'absolute',
          inset: 0,
          border: `1px solid ${line}`,
          boxSizing: 'border-box',
          pointerEvents: 'none',
        }}
      />
    );
  }
  const fontSize = typeof props.fontSize === 'number' && props.fontSize > 0 ? props.fontSize : 12;
  const titleHeight = 2 + Math.floor(1.2 * fontSize);
  const text = {
    fontSize,
    lineHeight: 1,
    whiteSpace: 'pre' as const,
    ...textFace(props),
    ...(fg !== undefined ? { color: fg } : {}),
  };
  if (props.titleStyle === 'bar') {
    return (
      <div
        aria-hidden
        style={{
          position: 'absolute',
          inset: 0,
          border: `1px solid ${line ?? 'currentColor'}`,
          boxSizing: 'border-box',
          pointerEvents: 'none',
        }}
      >
        <div
          data-group-title=""
          style={{
            ...text,
            height: titleHeight,
            boxSizing: 'border-box',
            padding: '1px 3px',
            display: 'flex',
            alignItems: 'center',
            overflow: 'hidden',
            backgroundColor: line ?? 'currentColor',
          }}
        >
          {title}
        </div>
      </div>
    );
  }
  if (props.groupFrame === 'qt') {
    // A caQtDM screen's QGroupBox (runtime look `groupFrame: 'qt'`): Qt moves
    // only the frame's top, by half the title height (qcommonstyle.cpp:4376,
    // 4382, Qt 6.10). The fieldset stays at the box edge and draws its top
    // border through the middle of a legend one title height tall; the title
    // starts 8 px in (qcommonstyle.cpp:4401).
    return (
      <fieldset
        aria-hidden
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          margin: 0,
          padding: 0,
          minWidth: 0,
          border: '1px solid',
          borderColor: line ?? 'currentColor',
          pointerEvents: 'none',
        }}
      >
        <legend
          data-group-title=""
          style={{
            ...text,
            height: titleHeight,
            boxSizing: 'border-box',
            display: 'flex',
            alignItems: 'center',
            marginLeft: 7,
            padding: '0 1px',
          }}
        >
          {title}
        </legend>
      </fieldset>
    );
  }
  const frameInset = Math.floor(titleHeight / 2);
  return (
    <fieldset
      aria-hidden
      style={{
        position: 'absolute',
        inset: frameInset,
        margin: 0,
        padding: 0,
        minWidth: 0,
        border: '1px solid',
        borderColor: line ?? 'currentColor',
        pointerEvents: 'none',
      }}
    >
      <legend
        data-group-title=""
        style={{ ...text, marginLeft: titleHeight - frameInset - 1, padding: '1px 3px' }}
      >
        {title}
      </legend>
    </fieldset>
  );
}

/** A Group's `scrollX` / `scrollY` as CSS overflow; anything else scrolls as needed. */
function scrollOverflow(value: unknown): 'scroll' | 'hidden' | 'auto' {
  return value === 'scroll' || value === 'hidden' ? value : 'auto';
}

// ── Register all built-in widgets ───────────────────────────────────────────

export function registerBuiltinWidgets() {
  // Display
  widgetRegistry.register({
    type: 'PVTextDisplay',
    label: 'Text Display',
    category: 'display',
    icon: 'TextLongParagraph',
    defaultLayout: { x: 0, y: 0, width: 160, height: 32 },
    defaultProps: { label: 'Readback', alarmSensitiveBorder: true },
    component: CarbonPVTextDisplay,
    propsSchema: [
      pvSchema,
      { key: 'label', label: 'Label', type: 'string', section: 'display' },
      {
        key: 'format',
        label: 'Format',
        type: 'select',
        section: 'display',
        options: [
          { label: 'Default', value: 'default' },
          { label: 'Decimal', value: 'decimal' },
          { label: 'Exponential', value: 'exponential' },
          { label: 'Hex', value: 'hex' },
          { label: 'Binary', value: 'binary' },
        ],
      },
      { key: 'precision', label: 'Precision', type: 'number', section: 'display', min: 0, max: 10 },
      { key: 'showUnits', label: 'Show Units', type: 'boolean', section: 'display' },
      ...alarmSchemas,
      ...appearanceSchemas,
      fitTextSchema,
    ],
  });

  // Input
  widgetRegistry.register({
    type: 'PVTextInput',
    label: 'Text Input',
    category: 'input',
    icon: 'TextInput',
    defaultLayout: { x: 0, y: 0, width: 160, height: 40 },
    defaultProps: { label: 'Setpoint' },
    component: CarbonPVTextInput,
    propsSchema: [
      pvSchema,
      { key: 'label', label: 'Label', type: 'string', section: 'display' },
      { key: 'confirmOnWrite', label: 'Confirm on Write', type: 'boolean', section: 'behavior' },
      { key: 'confirmMessage', label: 'Confirm Message', type: 'string', section: 'behavior' },
      { key: 'minValue', label: 'Min Value', type: 'number', section: 'behavior' },
      { key: 'maxValue', label: 'Max Value', type: 'number', section: 'behavior' },
      {
        key: 'entryBase',
        label: 'Entry Base',
        type: 'select',
        section: 'behavior',
        options: [
          { label: 'Decimal', value: 'decimal' },
          { label: 'Octal', value: 'octal' },
          { label: 'Hex', value: 'hex' },
        ],
      },
      ...alarmSchemas,
      ...appearanceSchemas,
    ],
  });

  widgetRegistry.register({
    type: 'PVButton',
    label: 'Button',
    category: 'input',
    icon: 'TouchInteraction',
    defaultLayout: { x: 0, y: 0, width: 100, height: 36 },
    defaultProps: {
      buttonType: 'push',
      labelType: 'literal',
      onLabel: 'On',
      offLabel: 'Off',
      invisible: false,
      fontSize: 13,
      foregroundColor: '#ffffff',
      backgroundColor: '#0f62fe',
    },
    component: CarbonPVButton,
    propsSchema: [
      { key: 'controlPV', label: 'Control PV', type: 'pv', section: 'pv' },
      { key: 'readbackPV', label: 'Readback PV', type: 'pv', section: 'pv' },
      { key: 'colorPV', label: 'Color PV', type: 'pv', section: 'pv' },
      { key: 'visibilityPV', label: 'Visibility PV', type: 'pv', section: 'pv' },
      {
        key: 'buttonType',
        label: 'Button Type',
        type: 'select',
        section: 'behavior',
        options: [
          { label: 'Push', value: 'push' },
          { label: 'Toggle', value: 'toggle' },
        ],
      },
      { key: 'invisible', label: 'Invisible', type: 'boolean', section: 'behavior' },
      { key: 'writesOnPress', label: 'Writes on Press', type: 'boolean', section: 'behavior' },
      { key: 'signedWord', label: 'Signed Word', type: 'boolean', section: 'behavior' },
      { key: 'onLabel', label: 'On Label', type: 'string', section: 'display' },
      { key: 'offLabel', label: 'Off Label', type: 'string', section: 'display' },
      {
        key: 'labelType',
        label: 'Label Type',
        type: 'select',
        section: 'display',
        options: [
          { label: 'Literal', value: 'literal' },
          { label: 'PV State', value: 'pvState' },
        ],
      },
      { key: 'fontFamily', label: 'Label Font', type: 'string', section: 'appearance' },
      {
        key: 'fontSize',
        label: 'Label Size',
        type: 'number',
        section: 'appearance',
        min: 8,
        max: 72,
      },
      { key: 'foregroundColor', label: 'Text Color', type: 'color', section: 'appearance' },
      { key: 'backgroundColor', label: 'Background Color', type: 'color', section: 'appearance' },
    ],
  });

  widgetRegistry.register({
    type: 'PVSlider',
    label: 'Slider',
    category: 'input',
    icon: 'Slider',
    defaultLayout: { x: 0, y: 0, width: 200, height: 48 },
    defaultProps: { orientation: 'horizontal', minValue: 0, maxValue: 100 },
    component: CarbonPVSlider,
    propsSchema: [
      pvSchema,
      {
        key: 'orientation',
        label: 'Orientation',
        type: 'select',
        section: 'display',
        options: [
          { label: 'Horizontal', value: 'horizontal' },
          { label: 'Vertical', value: 'vertical' },
        ],
      },
      { key: 'minValue', label: 'Min', type: 'number', section: 'behavior' },
      { key: 'maxValue', label: 'Max', type: 'number', section: 'behavior' },
      { key: 'increment', label: 'Increment', type: 'number', section: 'behavior' },
      { key: 'showValueLabel', label: 'Show Value', type: 'boolean', section: 'display' },
      ...alarmSchemas,
    ],
  });

  widgetRegistry.register({
    type: 'PVSpinbox',
    label: 'Spinbox',
    category: 'input',
    icon: 'NumberInput',
    defaultLayout: { x: 0, y: 0, width: 120, height: 28 },
    defaultProps: { increment: 1 },
    component: CarbonPVSpinbox,
    propsSchema: [
      pvSchema,
      { key: 'increment', label: 'Increment', type: 'number', section: 'behavior' },
      { key: 'minValue', label: 'Min', type: 'number', section: 'behavior' },
      { key: 'maxValue', label: 'Max', type: 'number', section: 'behavior' },
      { key: 'limitsFromPV', label: 'Limits from PV', type: 'boolean', section: 'behavior' },
      {
        key: 'digitStepping',
        label: 'Digit Stepping',
        type: 'select',
        section: 'behavior',
        options: [
          { label: 'Per Digit', value: 'per-digit' },
          { label: 'Selected Digit', value: 'selected-digit' },
        ],
      },
      { key: 'integerDigits', label: 'Integer Digits', type: 'number', section: 'display', min: 0 },
      { key: 'decimalDigits', label: 'Decimal Digits', type: 'number', section: 'display', min: 0 },
      {
        key: 'maxChannelPrecision',
        label: 'Max Channel Precision',
        type: 'number',
        section: 'display',
        min: 0,
        max: 18,
      },
      {
        key: 'writeOn',
        label: 'Write On',
        type: 'select',
        section: 'behavior',
        options: [
          { label: 'Step', value: 'step' },
          { label: 'Apply', value: 'apply' },
        ],
      },
      ...alarmSchemas,
      ...appearanceSchemas,
      ...fontStyleSchemas,
    ],
  });

  widgetRegistry.register({
    type: 'PVScrollbar',
    label: 'Scrollbar',
    category: 'input',
    icon: 'Slider',
    defaultLayout: { x: 0, y: 0, width: 200, height: 20 },
    defaultProps: { minValue: 0, maxValue: 100, increment: 1, barLength: 10 },
    component: CarbonPVScrollbar,
    propsSchema: [
      pvSchema,
      {
        key: 'orientation',
        label: 'Orientation',
        type: 'select',
        section: 'display',
        options: [
          { value: 'horizontal', label: 'Horizontal' },
          { value: 'vertical', label: 'Vertical' },
        ],
      },
      { key: 'minValue', label: 'Min', type: 'number', section: 'behavior' },
      { key: 'maxValue', label: 'Max', type: 'number', section: 'behavior' },
      { key: 'limitsFromPV', label: 'Limits from PV', type: 'boolean', section: 'behavior' },
      { key: 'increment', label: 'Increment', type: 'number', section: 'behavior' },
      { key: 'barLength', label: 'Bar Length', type: 'number', section: 'behavior' },
      ...alarmSchemas,
    ],
  });

  widgetRegistry.register({
    type: 'PVToggle',
    label: 'Toggle',
    category: 'input',
    icon: 'ToggleFilled',
    defaultLayout: { x: 0, y: 0, width: 80, height: 32 },
    defaultProps: { onLabel: 'On', offLabel: 'Off' },
    component: CarbonPVToggle,
    propsSchema: [
      pvSchema,
      { key: 'onLabel', label: 'On Label', type: 'string', section: 'display' },
      { key: 'offLabel', label: 'Off Label', type: 'string', section: 'display' },
      { key: 'label', label: 'Label', type: 'string', section: 'display' },
      { key: 'onColor', label: 'On Color', type: 'color', section: 'appearance' },
      { key: 'offColor', label: 'Off Color', type: 'color', section: 'appearance' },
      { key: 'bit', label: 'Bit', type: 'number', section: 'behavior', min: 0, max: 31 },
      ...alarmSchemas,
    ],
  });

  widgetRegistry.register({
    type: 'PVDropdown',
    label: 'Dropdown',
    category: 'input',
    icon: 'ListDropdown',
    defaultLayout: { x: 0, y: 0, width: 160, height: 40 },
    defaultProps: {},
    component: CarbonPVDropdown,
    propsSchema: [
      pvSchema,
      { key: 'label', label: 'Label', type: 'string', section: 'display' },
      ...alarmSchemas,
    ],
  });

  widgetRegistry.register({
    type: 'PVRadioGroup',
    label: 'Radio Group',
    category: 'input',
    icon: 'RadioButtonChecked',
    defaultLayout: { x: 0, y: 0, width: 160, height: 40 },
    defaultProps: {},
    component: CarbonPVRadioGroup,
    propsSchema: [pvSchema, ...alarmSchemas],
  });

  widgetRegistry.register({
    type: 'PVCheckbox',
    label: 'Checkbox',
    category: 'input',
    icon: 'Checkbox',
    defaultLayout: { x: 0, y: 0, width: 140, height: 32 },
    defaultProps: { label: 'Enable' },
    component: CarbonPVCheckbox,
    propsSchema: [
      pvSchema,
      { key: 'label', label: 'Label', type: 'string', section: 'display' },
      { key: 'onValue', label: 'On Value', type: 'string', section: 'behavior' },
      { key: 'offValue', label: 'Off Value', type: 'string', section: 'behavior' },
      ...alarmSchemas,
    ],
  });

  // Indicators
  widgetRegistry.register({
    type: 'PVLed',
    label: 'LED',
    category: 'indicator',
    icon: 'CircleFilled',
    defaultLayout: { x: 0, y: 0, width: 24, height: 24 },
    defaultProps: { onColor: '#24a148', offColor: '#525252' },
    component: CarbonPVLed,
    propsSchema: [
      pvSchema,
      { key: 'onColor', label: 'On Color', type: 'color', section: 'appearance' },
      { key: 'offColor', label: 'Off Color', type: 'color', section: 'appearance' },
      { key: 'bit', label: 'Bit', type: 'number', section: 'behavior', min: 0, max: 31 },
      ...alarmSchemas,
    ],
  });

  widgetRegistry.register({
    type: 'PVMultiStateLed',
    label: 'Multi-State LED',
    category: 'indicator',
    icon: 'CircleFilled',
    defaultLayout: { x: 0, y: 0, width: 24, height: 24 },
    defaultProps: {
      states: [
        { value: 0, label: 'State 1', color: '#3c643c' },
        { value: 1, label: 'State 2', color: '#00ff00' },
      ],
    },
    component: CarbonPVMultiStateLed,
    propsSchema: [
      pvSchema,
      { key: 'fallbackLabel', label: 'Fallback Label', type: 'string', section: 'display' },
      { key: 'fallbackColor', label: 'Fallback Color', type: 'color', section: 'appearance' },
      { key: 'square', label: 'Square', type: 'boolean', section: 'appearance' },
      { key: 'lineColor', label: 'Line Color', type: 'color', section: 'appearance' },
      ...appearanceSchemas,
      ...alarmSchemas,
    ],
  });

  widgetRegistry.register({
    type: 'PVTank',
    label: 'Tank',
    category: 'indicator',
    icon: 'ChartColumn',
    defaultLayout: { x: 0, y: 0, width: 150, height: 200 },
    defaultProps: { minValue: 0, maxValue: 100 },
    component: CarbonPVTank,
    propsSchema: [
      pvSchema,
      { key: 'minValue', label: 'Min', type: 'number', section: 'behavior' },
      { key: 'maxValue', label: 'Max', type: 'number', section: 'behavior' },
      { key: 'limitsFromPV', label: 'Limits from PV', type: 'boolean', section: 'behavior' },
      { key: 'fillColor', label: 'Fill Color', type: 'color', section: 'appearance' },
      { key: 'emptyColor', label: 'Empty Color', type: 'color', section: 'appearance' },
      { key: 'scaleVisible', label: 'Show Scale', type: 'boolean', section: 'display' },
      ...appearanceSchemas,
      ...alarmSchemas,
    ],
  });

  widgetRegistry.register({
    type: 'PVThermometer',
    label: 'Thermometer',
    category: 'indicator',
    icon: 'Temperature',
    defaultLayout: { x: 0, y: 0, width: 40, height: 160 },
    defaultProps: { minValue: 0, maxValue: 100 },
    component: CarbonPVThermometer,
    propsSchema: [
      pvSchema,
      { key: 'minValue', label: 'Min', type: 'number', section: 'behavior' },
      { key: 'maxValue', label: 'Max', type: 'number', section: 'behavior' },
      { key: 'limitsFromPV', label: 'Limits from PV', type: 'boolean', section: 'behavior' },
      { key: 'fillColor', label: 'Fill Color', type: 'color', section: 'appearance' },
      ...alarmSchemas,
    ],
  });

  widgetRegistry.register({
    type: 'PVProgressBar',
    label: 'Progress Bar',
    category: 'indicator',
    icon: 'Meter',
    defaultLayout: { x: 0, y: 0, width: 200, height: 20 },
    defaultProps: { minValue: 0, maxValue: 100 },
    component: CarbonPVProgressBar,
    propsSchema: [
      pvSchema,
      { key: 'minValue', label: 'Min', type: 'number', section: 'behavior' },
      { key: 'maxValue', label: 'Max', type: 'number', section: 'behavior' },
      ...alarmSchemas,
      ...appearanceSchemas,
    ],
  });

  widgetRegistry.register({
    type: 'PVByteIndicator',
    label: 'Byte Indicator',
    category: 'indicator',
    icon: 'Bat',
    defaultLayout: { x: 0, y: 0, width: 160, height: 24 },
    defaultProps: {
      numBits: 8,
      startBit: 0,
      bigEndian: false,
      onColor: '#24a148',
      offColor: '#525252',
    },
    component: CarbonPVByteIndicator,
    propsSchema: [
      pvSchema,
      { key: 'numBits', label: 'Num Bits', type: 'number', section: 'behavior', min: 1, max: 32 },
      { key: 'startBit', label: 'Start Bit', type: 'number', section: 'behavior', min: 0, max: 31 },
      { key: 'bigEndian', label: 'Big Endian', type: 'boolean', section: 'behavior' },
      { key: 'labelsChannel', label: 'Labels PV', type: 'pv', section: 'pv' },
      {
        key: 'orientation',
        label: 'Orientation',
        type: 'select',
        section: 'appearance',
        options: [
          { label: 'Horizontal', value: 'horizontal' },
          { label: 'Vertical', value: 'vertical' },
        ],
      },
      { key: 'onColor', label: 'On Color', type: 'color', section: 'appearance' },
      { key: 'offColor', label: 'Off Color', type: 'color', section: 'appearance' },
      ...alarmSchemas,
    ],
  });

  // A table of channels: `channels` and `names` are arrays, which no prop
  // editor edits, so the schema lists the scalar props only.
  widgetRegistry.register({
    type: 'PVTable',
    label: 'PV Table',
    category: 'display',
    icon: 'DataTable',
    defaultLayout: { x: 0, y: 0, width: 240, height: 120 },
    defaultProps: {},
    component: PVTable,
    propsSchema: [
      { key: 'precision', label: 'Precision', type: 'number', section: 'display', min: 0 },
      { key: 'precisionFromPV', label: 'Precision from PV', type: 'boolean', section: 'display' },
      { key: 'minValue', label: 'Min Value', type: 'number', section: 'alarm' },
      { key: 'maxValue', label: 'Max Value', type: 'number', section: 'alarm' },
      ...alarmSchemas,
    ],
  });

  widgetRegistry.register({
    type: 'AnalogClock',
    label: 'Analog Clock',
    category: 'indicator',
    icon: 'Time',
    defaultLayout: { x: 0, y: 0, width: 100, height: 100 },
    defaultProps: {},
    component: AnalogClock,
    propsSchema: [
      pvSchema,
      {
        key: 'timeSource',
        label: 'Time Source',
        type: 'select',
        section: 'behavior',
        options: [
          { label: 'Local', value: 'local' },
          { label: 'Receive', value: 'receive' },
        ],
      },
      { key: 'fastUpdate', label: 'Fast Update', type: 'boolean', section: 'behavior' },
      { key: 'baseColor', label: 'Base Color', type: 'color', section: 'appearance' },
      { key: 'scaleColor', label: 'Scale Color', type: 'color', section: 'appearance' },
      ...alarmSchemas,
    ],
  });

  // A waveform's elements in a grid. The label arrays (`rowLabels`,
  // `columnLabels`) and the renderer's `menuHandle` are not editable scalars,
  // so the schema lists the scalar props only.
  widgetRegistry.register({
    type: 'WaveformTable',
    label: 'Waveform Table',
    category: 'display',
    icon: 'DataTable',
    defaultLayout: { x: 0, y: 0, width: 240, height: 120 },
    defaultProps: {},
    component: WaveformTable,
    propsSchema: [
      { key: 'pv', label: 'PV Name', type: 'pv', section: 'pv' },
      { key: 'rows', label: 'Rows (0 = adapt)', type: 'number', section: 'layout', min: 0 },
      { key: 'columns', label: 'Columns (0 = adapt)', type: 'number', section: 'layout', min: 0 },
      { key: 'columnWidth', label: 'Column Width', type: 'number', section: 'layout', min: 0 },
      {
        key: 'format',
        label: 'Format',
        type: 'select',
        section: 'display',
        options: options(TABLE_FORMATS),
      },
      { key: 'precision', label: 'Precision', type: 'number', section: 'display', min: 0 },
      { key: 'precisionFromPV', label: 'Precision from PV', type: 'boolean', section: 'display' },
      {
        key: 'alignment',
        label: 'Alignment',
        type: 'select',
        section: 'appearance',
        options: options(['left', 'center', 'right']),
      },
      { key: 'alarmSensitive', label: 'Alarm Sensitive', type: 'boolean', section: 'alarm' },
      { key: 'editable', label: 'Editable', type: 'boolean', section: 'behavior' },
    ],
  });

  // A camera image. Channel lists (`roiReadChannels`, `roiWriteChannels`) and
  // `customColors` are arrays, which no prop editor edits.
  widgetRegistry.register({
    type: 'LiveImage',
    label: 'Live Image',
    category: 'chart',
    icon: 'Image',
    defaultLayout: { x: 0, y: 0, width: 320, height: 240 },
    defaultProps: {},
    component: LiveImage,
    propsSchema: [
      { key: 'pv', label: 'Data PV', type: 'pv', section: 'pv' },
      { key: 'widthChannel', label: 'Width PV', type: 'pv', section: 'pv' },
      { key: 'heightChannel', label: 'Height PV', type: 'pv', section: 'pv' },
      { key: 'rowChannel', label: 'Row PV (scan)', type: 'pv', section: 'pv' },
      { key: 'newScanChannel', label: 'New Scan PV (scan)', type: 'pv', section: 'pv' },
      {
        key: 'encoding',
        label: 'Encoding',
        type: 'select',
        section: 'display',
        options: options(ENCODINGS),
      },
      {
        key: 'packing',
        label: 'Packing',
        type: 'select',
        section: 'display',
        options: options(PACKINGS),
      },
      colorMapSchema,
      {
        key: 'discreteCustomColors',
        label: 'Discrete Colors',
        type: 'boolean',
        section: 'appearance',
      },
      {
        key: 'levels',
        label: 'Levels',
        type: 'select',
        section: 'display',
        options: options(['auto', 'fixed']),
      },
      { key: 'minLevel', label: 'Min Level', type: 'number', section: 'display' },
      { key: 'maxLevel', label: 'Max Level', type: 'number', section: 'display' },
      { key: 'minLevelChannel', label: 'Min Level PV', type: 'pv', section: 'pv' },
      { key: 'maxLevelChannel', label: 'Max Level PV', type: 'pv', section: 'pv' },
      { key: 'fit', label: 'Fit to Widget', type: 'boolean', section: 'appearance' },
      { key: 'simpleView', label: 'Simple View', type: 'boolean', section: 'appearance' },
      {
        key: 'roiReadType',
        label: 'ROI Read Type',
        type: 'select',
        section: 'behavior',
        options: options(ROI_TYPES),
      },
      {
        key: 'roiReadMarker',
        label: 'ROI Read Marker',
        type: 'select',
        section: 'appearance',
        options: roiMarkerOptions,
      },
      {
        key: 'roiWriteType',
        label: 'ROI Write Type',
        type: 'select',
        section: 'behavior',
        options: options(['none', ...ROI_WRITE_TYPES]),
      },
      {
        key: 'roiWriteMarker',
        label: 'ROI Write Marker',
        type: 'select',
        section: 'appearance',
        options: roiMarkerOptions,
      },
    ],
  });

  // A waveform's history as an intensity image, oldest row on top.
  widgetRegistry.register({
    type: 'WaterfallPlot',
    label: 'Waterfall Plot',
    category: 'chart',
    icon: 'HeatMap',
    defaultLayout: { x: 0, y: 0, width: 320, height: 240 },
    defaultProps: {},
    component: WaterfallPlot,
    propsSchema: [
      { key: 'pv', label: 'Waveform PV', type: 'pv', section: 'pv' },
      { key: 'countChannel', label: 'Count PV', type: 'pv', section: 'pv' },
      { key: 'count', label: 'Count (0 = all)', type: 'number', section: 'display', min: 0 },
      { key: 'rows', label: 'History Rows', type: 'number', section: 'display', min: 0 },
      {
        key: 'updateMode',
        label: 'Update Mode',
        type: 'select',
        section: 'behavior',
        options: options(['period', 'monitor']),
      },
      { key: 'periodMs', label: 'Period (ms)', type: 'number', section: 'behavior', min: 0 },
      colorMapSchema,
      {
        key: 'discreteCustomColors',
        label: 'Discrete Colors',
        type: 'boolean',
        section: 'appearance',
      },
      {
        key: 'intensityFromPV',
        label: 'Intensity from PV',
        type: 'select',
        section: 'display',
        options: options(INTENSITY_FROM_PV),
      },
      { key: 'intensityMin', label: 'Intensity Min', type: 'number', section: 'display' },
      { key: 'intensityMax', label: 'Intensity Max', type: 'number', section: 'display' },
      { key: 'title', label: 'Title', type: 'string', section: 'appearance' },
      { key: 'xTitle', label: 'X Title', type: 'string', section: 'appearance' },
      { key: 'yTitle', label: 'Y Title', type: 'string', section: 'appearance' },
      { key: 'showGrid', label: 'Show Grid', type: 'boolean', section: 'appearance' },
      { key: 'showXAxis', label: 'Show X Axis', type: 'boolean', section: 'appearance' },
      { key: 'showYAxis', label: 'Show Y Axis', type: 'boolean', section: 'appearance' },
    ],
  });

  // Drawing
  widgetRegistry.register({
    type: 'Rectangle',
    label: 'Rectangle',
    category: 'drawing',
    icon: 'Checkbox',
    defaultLayout: { x: 0, y: 0, width: 100, height: 60 },
    defaultProps: { lineColor: '#6f6f6f', lineWidth: 1, fill: false },
    component: RectangleWidget,
    propsSchema: [
      { key: 'lineColor', label: 'Line Color', type: 'color', section: 'appearance' },
      {
        key: 'lineWidth',
        label: 'Line Width',
        type: 'number',
        section: 'appearance',
        min: 0,
        max: 20,
      },
      {
        key: 'lineStyle',
        label: 'Line Style',
        type: 'select',
        section: 'appearance',
        options: [
          { label: 'Solid', value: 'solid' },
          { label: 'Dashed', value: 'dashed' },
          { label: 'Dotted', value: 'dotted' },
        ],
      },
      { key: 'fill', label: 'Fill', type: 'boolean', section: 'appearance' },
      { key: 'fillColor', label: 'Fill Color', type: 'color', section: 'appearance' },
      {
        key: 'cornerRadius',
        label: 'Corner Radius',
        type: 'number',
        section: 'appearance',
        min: 0,
      },
    ],
  });

  widgetRegistry.register({
    type: 'Ellipse',
    label: 'Ellipse',
    category: 'drawing',
    icon: 'CircleDash',
    defaultLayout: { x: 0, y: 0, width: 60, height: 60 },
    defaultProps: { lineColor: '#6f6f6f', lineWidth: 1, fill: false },
    component: EllipseWidget,
    propsSchema: [
      { key: 'lineColor', label: 'Line Color', type: 'color', section: 'appearance' },
      {
        key: 'lineWidth',
        label: 'Line Width',
        type: 'number',
        section: 'appearance',
        min: 0,
        max: 20,
      },
      { key: 'fill', label: 'Fill', type: 'boolean', section: 'appearance' },
      { key: 'fillColor', label: 'Fill Color', type: 'color', section: 'appearance' },
    ],
  });

  widgetRegistry.register({
    type: 'Arc',
    label: 'Arc',
    category: 'drawing',
    icon: 'CircleDash',
    defaultLayout: { x: 0, y: 0, width: 80, height: 80 },
    defaultProps: {
      lineColor: '#6f6f6f',
      lineWidth: 2,
      startAngle: 0,
      spanAngle: 90,
    },
    component: ArcWidget,
    propsSchema: [
      { key: 'lineColor', label: 'Line Color', type: 'color', section: 'appearance' },
      {
        key: 'lineWidth',
        label: 'Line Width',
        type: 'number',
        section: 'appearance',
        min: 0,
        max: 20,
      },
      {
        key: 'startAngle',
        label: 'Start Angle',
        type: 'number',
        section: 'appearance',
        min: -360,
        max: 360,
      },
      {
        key: 'spanAngle',
        label: 'Span Angle',
        type: 'number',
        section: 'appearance',
        min: -360,
        max: 360,
      },
    ],
  });

  widgetRegistry.register({
    type: 'Line',
    label: 'Line',
    category: 'drawing',
    icon: 'HorizontalLineSolid',
    defaultLayout: { x: 0, y: 0, width: 200, height: 100 },
    defaultProps: {
      lineColor: '#6f6f6f',
      lineWidth: 2,
      lineStyle: 'solid',
      arrowStart: false,
      arrowEnd: false,
      arrowSize: 10,
    },
    component: LineWidget,
    propsSchema: [
      { key: 'lineColor', label: 'Line Color', type: 'color', section: 'appearance' },
      {
        key: 'lineWidth',
        label: 'Line Width',
        type: 'number',
        section: 'appearance',
        min: 1,
        max: 20,
      },
      {
        key: 'lineStyle',
        label: 'Line Style',
        type: 'select',
        section: 'appearance',
        options: [
          { label: 'Solid', value: 'solid' },
          { label: 'Dashed', value: 'dashed' },
          { label: 'Dotted', value: 'dotted' },
        ],
      },
      { key: 'arrowStart', label: 'Arrow at Start', type: 'boolean', section: 'appearance' },
      { key: 'arrowEnd', label: 'Arrow at End', type: 'boolean', section: 'appearance' },
      {
        key: 'arrowSize',
        label: 'Arrow Size',
        type: 'number',
        section: 'appearance',
        min: 4,
        max: 30,
      },
    ],
  });

  widgetRegistry.register({
    type: 'Polygon',
    label: 'Polygon',
    category: 'drawing',
    icon: 'Triangle',
    defaultLayout: { x: 0, y: 0, width: 100, height: 100 },
    defaultProps: {
      lineColor: '#6f6f6f',
      lineWidth: 2,
      lineStyle: 'solid',
      closed: true,
      fill: false,
    },
    component: PolygonWidget,
    propsSchema: [
      { key: 'lineColor', label: 'Line Color', type: 'color', section: 'appearance' },
      {
        key: 'lineWidth',
        label: 'Line Width',
        type: 'number',
        section: 'appearance',
        min: 0,
        max: 20,
      },
      {
        key: 'lineStyle',
        label: 'Line Style',
        type: 'select',
        section: 'appearance',
        options: [
          { label: 'Solid', value: 'solid' },
          { label: 'Dashed', value: 'dashed' },
          { label: 'Dotted', value: 'dotted' },
        ],
      },
      { key: 'closed', label: 'Closed', type: 'boolean', section: 'appearance' },
      { key: 'fill', label: 'Fill', type: 'boolean', section: 'appearance' },
      { key: 'fillColor', label: 'Fill Color', type: 'color', section: 'appearance' },
    ],
  });

  widgetRegistry.register({
    type: 'StaticLabel',
    label: 'Label',
    category: 'drawing',
    icon: 'TextShortParagraph',
    defaultLayout: { x: 0, y: 0, width: 120, height: 24 },
    defaultProps: { text: 'Label', fontSize: 14, opacity: 0 },
    component: StaticLabelWidget,
    propsSchema: [
      { key: 'text', label: 'Text', type: 'string', section: 'display' },
      ...appearanceSchemas,
      fitTextSchema,
    ],
  });

  widgetRegistry.register({
    type: 'ScreenImage',
    label: 'Image',
    category: 'drawing',
    icon: 'Image',
    defaultLayout: { x: 0, y: 0, width: 120, height: 120 },
    defaultProps: { stretchMode: 'fit' },
    component: ScreenImageWidget,
    propsSchema: [
      { key: 'filename', label: 'Filename', type: 'string', section: 'display' },
      {
        key: 'stretchMode',
        label: 'Stretch Mode',
        type: 'select',
        section: 'appearance',
        options: [
          { label: 'None', value: 'none' },
          { label: 'Fit', value: 'fit' },
          { label: 'Fill', value: 'fill' },
          { label: 'Stretch', value: 'stretch' },
        ],
      },
    ],
  });

  // Containers
  widgetRegistry.register({
    type: 'Group',
    label: 'Group',
    category: 'container',
    icon: 'GroupObjects',
    defaultLayout: { x: 0, y: 0, width: 200, height: 150 },
    defaultProps: { layoutMode: 'absolute' },
    component: GroupWidget,
    propsSchema: [
      {
        key: 'layoutMode',
        label: 'Layout',
        type: 'select',
        section: 'display',
        options: [
          { label: 'Absolute', value: 'absolute' },
          { label: 'Flex', value: 'flex' },
          { label: 'Grid', value: 'grid' },
        ],
      },
    ],
  });

  widgetRegistry.register({
    type: 'WaveformPlot',
    label: 'Waveform Plot',
    category: 'chart',
    icon: 'ChartLine',
    defaultLayout: { x: 0, y: 0, width: 400, height: 300 },
    defaultProps: { title: '' },
    component: WaveformPlot,
    propsSchema: [{ key: 'title', label: 'Title', type: 'string', section: 'display' }],
  });

  widgetRegistry.register({
    type: 'XYPlot',
    label: 'XY Plot',
    category: 'chart',
    icon: 'ChartLine',
    defaultLayout: { x: 0, y: 0, width: 400, height: 300 },
    defaultProps: { title: '' },
    component: XYPlot,
    propsSchema: [
      { key: 'title', label: 'Title', type: 'string', section: 'display' },
      { key: 'showLegend', label: 'Show Legend', type: 'boolean', section: 'display' },
    ],
  });

  widgetRegistry.register({
    type: 'StripChart',
    label: 'Strip Chart',
    category: 'chart',
    icon: 'ChartLine',
    defaultLayout: { x: 0, y: 0, width: 400, height: 300 },
    defaultProps: { title: '', timeRange: 60 },
    component: StripChart,
    propsSchema: [
      { key: 'title', label: 'Title', type: 'string', section: 'display' },
      { key: 'timeRange', label: 'Time Range (s)', type: 'number', section: 'display', min: 1 },
      { key: 'showLegend', label: 'Show Legend', type: 'boolean', section: 'display' },
      { key: 'showGrid', label: 'Show Grid', type: 'boolean', section: 'display' },
    ],
  });

  widgetRegistry.register({
    type: 'PVArrayPlot',
    label: 'PV Array Plot',
    category: 'chart',
    icon: 'ChartLine',
    defaultLayout: { x: 0, y: 0, width: 400, height: 300 },
    defaultProps: { title: '', mode: 'bar' },
    component: PVArrayPlot,
    propsSchema: [
      { key: 'title', label: 'Title', type: 'string', section: 'display' },
      {
        key: 'mode',
        label: 'Mode',
        type: 'select',
        section: 'display',
        options: [
          { label: 'Bar', value: 'bar' },
          { label: 'Line', value: 'line' },
        ],
      },
    ],
  });

  widgetRegistry.register({
    type: 'PVMeter',
    label: 'Meter',
    category: 'indicator',
    icon: 'Meter',
    defaultLayout: { x: 0, y: 0, width: 120, height: 90 },
    defaultProps: { showValue: true },
    component: CarbonPVMeter,
    propsSchema: [
      pvSchema,
      { key: 'min', label: 'Min', type: 'number', section: 'behavior' },
      { key: 'max', label: 'Max', type: 'number', section: 'behavior' },
      { key: 'label', label: 'Label', type: 'string', section: 'display' },
      { key: 'showValue', label: 'Show Value', type: 'boolean', section: 'display' },
      ...alarmSchemas,
    ],
  });

  widgetRegistry.register({
    type: 'PVRadioGroup',
    label: 'Radio Group',
    category: 'input',
    icon: 'RadioButton',
    defaultLayout: { x: 0, y: 0, width: 160, height: 80 },
    defaultProps: {},
    component: CarbonPVRadioGroup,
    propsSchema: [
      pvSchema,
      { key: 'orientation', label: 'Orientation', type: 'string', section: 'appearance' },
      ...alarmSchemas,
    ],
  });
}
