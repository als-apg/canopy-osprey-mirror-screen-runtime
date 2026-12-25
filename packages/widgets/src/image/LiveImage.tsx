// `live-image`, camera mode: caQtDM's caCamera (`cacamera.cpp`,
// `imagewidget.cpp`, `caqtdm_lib.cpp:1924-2005, 6697-6740`).
//
// The frame comes from `pv` with its width and height channels; nothing is
// drawn until both are above 0. Frames are decoded and drawn by the image
// core on the next animation frame, latest wins: a fast channel
// drops frames, never queues them. Hooks on the root, always present, are the
// contract the load gates read: `data-updates-applied` (frames
// received), `data-frames-drawn` and `data-drawn-seq` (the raw element 0 of
// the frame last painted, set inside the animation-frame callback after
// painting; empty until the first paint).
//
// Outside simple view a lost level channel draws auto levels; a lost ROI read
// channel hides the read marker; only the data, width and height channels
// drive the whole widget's cue. Simple view ignores the level channels,
// as caQtDM does (`thisSimpleView`, `cacamera.cpp:593`: `updateMin`/`updateMax`
// write fields that simple view never builds, and `getMin`/`getMax` read the
// authored levels): it draws the authored `minLevel`/`maxLevel` when `levels`
// is `fixed`, else auto levels from the frame (max counted from 0 upward).
//
// The ROI drag writes the four `roiWriteChannels` as one act through
// `useGatedWrites` (the rules are in `roiWrite.ts`). The widget is
// a writer while `roiWriteType` is set and not `none` outside simple view,
// or while it carries `writesBlockedReason`; a writer whose inert chain
// (`disabledReason ?? own ?? hostInertReason`, read at each gesture) gives a
// reason renders the image area inert with that reason, and with the
// not-allowed cursor for a channel served `writable: false`: its drag
// writes nothing.
//
// Scan mode (`rowChannel` set) is caQtDM's caScan2D (`ctl/cascan2d.cpp`): the
// data, width, height, row and new-scan channels are applied synchronously in
// raw `service.subscribe` callbacks (the rules are in `scanModel.ts`), the
// held image is normalised to its own min..max before levels and colour map
// (`scanIndices`), the colour map defaults to wavelength
// (`cascan2d.cpp:68`), the row channel joins the cue drivers, and a drag
// writes nothing. Its hooks add `data-rows-filled` (rows held) and
// `data-row-seqs` (`index:seq` pairs of the held rows, by index).

import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { PVServiceContext, usePV } from '@slaclab/canopy-react';
import type { PVData, SubscribeOptions } from '@slaclab/canopy-client';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { disabledReason, hostInertReason, useInert } from '../writeGate/inert.js';
import { writesBlockedReason } from '../writeGate/useGatedWrite.js';
import { writerOptions } from '../pv-wrappers/widgetCommon.js';
import { useGatedWrites } from '../writeGate/useGatedWrites.js';
import {
  RoiDrag,
  WRITE_MARKER_COLOR,
  drawnRoiRule,
  type RoiPoint,
  type RoiValues,
  type RoiWriteType,
} from './roiWrite.js';
import { ScanModel } from './scanModel.js';
import {
  COLOR_MAP_NAMES,
  ENCODINGS,
  PACKINGS,
  colorMapTable,
  frameLength,
  indicesToRgba,
  latestFrame,
  renderFrame,
  scanIndices,
  type ColorMapName,
  type Encoding,
  type LatestFrame,
  type LevelsSetting,
  type Packing,
  type UnsupportedFrame,
} from './core/index.js';
import {
  CHROME_GAP,
  MarkerOverlay,
  VALUES_BAR_HEIGHT,
  ValuesBar,
  ZOOM_COLUMN_WIDTH,
  ZOOM_DEFAULT,
  ZoomColumn,
  markerShapes,
  qRound,
  qtToInt,
  readMarkerValues,
  readoutText,
  roiMarker,
  roiType,
  zoomScale,
  zoomSliderFor,
} from './liveImageChrome.js';

/** `v` when `list` holds it, else `fallback`. */
const pick = <T,>(list: readonly T[], v: unknown, fallback: T): T =>
  list.includes(v as T) ? (v as T) : fallback;

/** caQtDM's ROI read marker colour (`Qt::red`, `imagewidget.cpp:226`). */
const READ_MARKER_COLOR = '#ff0000';

/** The panel before a first image (`imagewidget.cpp:106-112`). */
const WAITING_BG = 'rgb(100, 100, 100)';
const WAITING_TEXT = 'Rendering initial image, please wait...';
/** The disconnected panel (`imagewidget.cpp:113-119`). */
const DISCONNECTED_BG = 'rgb(255, 255, 255)';
/** caQtDM's frame round the image when not in simple view (`Qt::blue`, `imagewidget.cpp:141-144`). */
const IMAGE_FRAME = '#0000ff';

/** The samples of a frame: an array or typed array as it is, a number as one sample, else none. */
export function frameData(value: unknown): ArrayLike<number> | null {
  if (Array.isArray(value)) return value as number[];
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    return value as unknown as ArrayLike<number>;
  }
  if (typeof value === 'number') return [value];
  return null;
}

/** A frame dimension from its channel: caQtDM's `(int) rvalue`. */
function dimension(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

/** What the image area shows for the frame in hand. */
type FrameState = 'disconnected' | 'waiting' | 'invalid' | 'unsupported' | 'image';

/**
 * Classifies a frame without decoding it: no image while width or height is
 * not above 0, the unsupported panel for `yuv421`, the invalid cue for a frame
 * shorter than width × height needs, else an image.
 */
export function frameState(
  data: ArrayLike<number> | null,
  width: number,
  height: number,
  encoding: Encoding,
  packing: Packing
): Exclude<FrameState, 'disconnected'> {
  if (!data || !(width > 0) || !(height > 0)) return 'waiting';
  const required = frameLength(encoding, packing, width, height);
  if (required === null) return 'unsupported';
  return data.length < required ? 'invalid' : 'image';
}

/** The level fields' and channels' state a frame is drawn with. */
interface LevelInputs {
  /** Auto levels asked for: the Auto box (or, in simple view, `levels` not `fixed`). */
  readonly auto: boolean;
  /** Outside simple view, a level channel is set and lost: auto levels. */
  readonly channelLost: boolean;
  readonly min: number;
  readonly max: number;
}

/** The levels setting for the image core. */
export function levelsSetting(l: LevelInputs): LevelsSetting {
  return l.auto || l.channelLost ? { mode: 'auto' } : { mode: 'fixed', min: l.min, max: l.max };
}

interface HeldFrame {
  readonly data: ArrayLike<number>;
  readonly width: number;
  readonly height: number;
  /** Scan mode: the raw element 0 of the last array received, read when drawn. */
  readonly scanSeq?: () => number | null;
}

/**
 * The image's data `pv` is read in the numbers form, so a Channel Access
 * CHAR array arrives as its bytes rather than as text. Module-level, so the
 * subscription keeps one key across renders; every other channel (size,
 * levels, ROI, row, new-scan) is subscribed without it.
 */
const NUMBERS: SubscribeOptions = { charArrays: 'numbers' };

/** The channels a scan subscribes to. */
interface ScanChannels {
  readonly data?: string;
  readonly width?: string;
  readonly height?: string;
  readonly row?: string;
  readonly newScan?: string;
}

/**
 * Feeds a scan's model from raw subscriptions (every update applied as it
 * arrives, never coalesced). Rendered only in scan mode; draws nothing.
 */
function ScanFeed({
  model,
  channels,
  onChange,
}: {
  model: ScanModel;
  channels: ScanChannels;
  onChange: (model: ScanModel) => void;
}) {
  const service = useContext(PVServiceContext);
  const { data, width, height, row, newScan } = channels;
  useEffect(() => {
    if (!service) return;
    const stops: (() => void)[] = [];
    const on = (
      channel: string | undefined,
      apply: (value: unknown) => void,
      options?: SubscribeOptions
    ) => {
      if (channel === undefined) return;
      stops.push(
        service.subscribe(
          channel,
          (d: PVData) => {
            if (d.connected) apply(d.value);
          },
          options
        )
      );
    };
    on(width, (v) => {
      if (model.setWidth(v)) onChange(model);
    });
    on(height, (v) => {
      if (model.setHeight(v)) onChange(model);
    });
    on(row, (v) => model.setRow(v));
    on(newScan, (v) => {
      if (model.setNewScan(v)) onChange(model);
    });
    on(
      data,
      (v) => {
        const before = model.applied;
        model.applyRow(frameData(v));
        if (model.applied !== before) onChange(model);
      },
      NUMBERS
    );
    return () => stops.forEach((stop) => stop());
  }, [service, model, data, width, height, row, newScan, onChange]);
  return null;
}

interface DrawSettings {
  readonly encoding: Encoding;
  readonly packing: Packing;
  readonly colorMap: ColorMapName;
  readonly custom: { colors: readonly string[]; discrete: boolean };
  readonly levels: () => LevelsSetting;
  /** Called with the drawn levels while auto levels are shown in the fields. */
  readonly showLevels: (min: number, max: number) => void;
}

const optionalChannel = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v : undefined;

/**
 * The pointer in image pixels, fractional and unclamped: its offset into
 * the canvas over the canvas's rendered size per image pixel. The rendered size
 * is the bounding rect, which carries any CSS transform around the widget (the
 * viewer's zoom), so the point is the pixel under the pointer at any zoom. A
 * canvas with no rendered size (no layout) falls back to the drawn `scale`.
 */
function pointerOnImage(
  e: { clientX: number; clientY: number },
  canvas: HTMLCanvasElement,
  scale: number
): RoiPoint {
  const rect = canvas.getBoundingClientRect();
  const sx = rect.width > 0 && canvas.width > 0 ? rect.width / canvas.width : scale;
  const sy = rect.height > 0 && canvas.height > 0 ? rect.height / canvas.height : scale;
  return { x: (e.clientX - rect.left) / sx, y: (e.clientY - rect.top) / sy };
}

/** A channel's number, or null while it is lost or holds none. */
function channelNumber(pv: { connected: boolean; value: unknown }): number | null {
  if (!pv.connected) return null;
  const n = typeof pv.value === 'number' ? pv.value : Number(pv.value);
  return typeof pv.value !== 'boolean' && Number.isFinite(n) ? n : null;
}

function UnsupportedPanel({ frame }: { frame: UnsupportedFrame }) {
  const [r, g, b] = frame.background;
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background: `rgb(${r}, ${g}, ${b})`,
        color: '#000000',
        fontSize: 11,
        padding: 4,
        whiteSpace: 'pre',
        overflow: 'hidden',
      }}
    >
      {frame.lines.join('\n')}
    </div>
  );
}

/** The `live-image` widget: camera mode, or scan mode while `rowChannel` is set. */
export function LiveImage({ layout, props }: WidgetRendererProps) {
  const p = props as Record<string, unknown>;
  const simpleView = p.simpleView === true;
  // caQtDM's defaults (`cacamera.cpp:98-100`): Mono, packNo, as_is.
  const encoding = pick(ENCODINGS, p.encoding, 'mono');
  const packing = pick(PACKINGS, p.packing, 'none');
  const rowChannel = optionalChannel(p.rowChannel);
  const newScanChannel = optionalChannel(p.newScanChannel);
  const scan = rowChannel !== undefined;
  // caScan2D's default map is wavelength (`cascan2d.cpp:68`).
  const colorMap = pick(COLOR_MAP_NAMES, p.colorMap, scan ? 'wavelength' : 'as-is');
  const customColors = useMemo(
    () =>
      Array.isArray(p.customColors)
        ? p.customColors.filter((c): c is string => typeof c === 'string')
        : [],
    [p.customColors]
  );
  const discrete = p.discreteCustomColors === true;
  const fixedLevelsProp = p.levels === 'fixed';

  const dataChannel = optionalChannel(p.pv);
  const widthChannel = optionalChannel(p.widthChannel);
  const heightChannel = optionalChannel(p.heightChannel);
  const minChannel = optionalChannel(p.minLevelChannel);
  const maxChannel = optionalChannel(p.maxLevelChannel);
  const readChannels = Array.isArray(p.roiReadChannels) ? p.roiReadChannels : [];
  const readChannel = (i: number) => optionalChannel(readChannels[i]);

  const pv = usePV(dataChannel, NUMBERS);
  const widthPV = usePV(widthChannel);
  const heightPV = usePV(heightChannel);
  const minPV = usePV(minChannel);
  const maxPV = usePV(maxChannel);
  const read0 = usePV(readChannel(0));
  const read1 = usePV(readChannel(1));
  const read2 = usePV(readChannel(2));
  const read3 = usePV(readChannel(3));
  const rowPV = usePV(rowChannel);

  // --- ROI write (inert, the not-writable cue) ---
  const rule = drawnRoiRule(p);
  const writeChannel = (i: number) => (rule.kind === 'writes' ? rule.channels[i] : undefined);
  const write0 = usePV(writeChannel(0));
  const write1 = usePV(writeChannel(1));
  const write2 = usePV(writeChannel(2));
  const write3 = usePV(writeChannel(3));
  const gated = useGatedWrites(
    rule.kind === 'writes' ? [write0, write1, write2, write3] : [],
    writerOptions('LiveImage', p)
  );
  const ownReason =
    rule.kind === 'refused'
      ? rule.reason
      : rule.kind === 'writes' && gated.disabled
        ? (gated.reason ?? '')
        : writesBlockedReason(p);
  const inertReason = disabledReason(p) ?? ownReason ?? hostInertReason(p);
  const writer = rule.kind !== 'none' || writesBlockedReason(p) !== null;
  const inert = useInert(writer ? inertReason : null);

  const connected = pv.connected;
  const raw = pv.value;
  // A scan's data is its held image, fed by `ScanFeed`, never the latest array.
  const data = useMemo(() => (connected && !scan ? frameData(raw) : null), [connected, raw, scan]);
  const width = widthChannel && widthPV.connected ? dimension(widthPV.value) : 0;
  const height = heightChannel && heightPV.connected ? dimension(heightPV.value) : 0;
  const lost =
    (dataChannel !== undefined && !pv.connected) ||
    (widthChannel !== undefined && !widthPV.connected) ||
    (heightChannel !== undefined && !heightPV.connected) ||
    (rowChannel !== undefined && !rowPV.connected);
  const scanModel = useMemo(
    () => (scan ? new ScanModel() : null),
    // A new channel starts a new scan.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the channels key the model
    [scan, dataChannel, widthChannel, heightChannel, rowChannel, newScanChannel]
  );
  // The scan model whose image is shown; a new model shows nothing until a row comes.
  const [shownModel, setShownModel] = useState<ScanModel | null>(null);
  const state: FrameState = lost
    ? 'disconnected'
    : scan
      ? width > 0 && height > 0 && shownModel !== null && shownModel === scanModel
        ? 'image'
        : 'waiting'
      : frameState(data, width, height, encoding, packing);

  // --- levels: the local Min/Max/Auto fields (not in simple view) ---
  const minField = useRef<HTMLInputElement | null>(null);
  const maxField = useRef<HTMLInputElement | null>(null);
  const [autoBox, setAutoBox] = useState(!fixedLevelsProp);
  const minLevel = channelNumber(minPV);
  const maxLevel = channelNumber(maxPV);
  // Simple view ignores the level channels (`cacamera.cpp:593`).
  const channelLost =
    !simpleView &&
    ((minChannel !== undefined && minLevel === null) ||
      (maxChannel !== undefined && maxLevel === null));

  // The latest settings, read by the animation-frame callback (never during render).
  const showAutoLevels = !simpleView && (autoBox || channelLost);
  const authoredMinLevel = typeof p.minLevel === 'number' ? p.minLevel : 0;
  const authoredMaxLevel = typeof p.maxLevel === 'number' ? p.maxLevel : 0;
  const settingsRef = useRef<DrawSettings | null>(null);
  useLayoutEffect(() => {
    settingsRef.current = {
      encoding,
      packing,
      colorMap,
      custom: { colors: customColors, discrete },
      levels: () => {
        if (simpleView) {
          // The authored levels, never the level channels.
          return levelsSetting({
            auto: !fixedLevelsProp,
            channelLost: false,
            min: authoredMinLevel,
            max: authoredMaxLevel,
          });
        }
        return levelsSetting({
          auto: autoBox,
          channelLost,
          min: qtToInt(minField.current?.value ?? ''),
          max: qtToInt(maxField.current?.value ?? ''),
        });
      },
      showLevels: (min, max) => {
        if (!showAutoLevels) return;
        if (minField.current) minField.current.value = String(Math.trunc(min));
        if (maxField.current) maxField.current.value = String(Math.trunc(max));
      },
    };
  });

  // The fields start with the authored levels (`setMinLevel`, `cacamera.cpp:908-929`);
  // a level channel's update replaces the field's text (`updateMin`, lib:6723-6726).
  const authoredMin =
    !minChannel && typeof p.minLevel === 'number' ? String(Math.trunc(p.minLevel)) : '';
  const authoredMax =
    !maxChannel && typeof p.maxLevel === 'number' ? String(Math.trunc(p.maxLevel)) : '';
  useLayoutEffect(() => {
    if (minField.current) minField.current.value = authoredMin;
  }, [authoredMin, simpleView]);
  useLayoutEffect(() => {
    if (maxField.current) maxField.current.value = authoredMax;
  }, [authoredMax, simpleView]);
  useLayoutEffect(() => {
    if (minLevel !== null && minField.current)
      minField.current.value = String(Math.trunc(minLevel));
  }, [minLevel, simpleView]);
  useLayoutEffect(() => {
    if (maxLevel !== null && maxField.current)
      maxField.current.value = String(Math.trunc(maxLevel));
  }, [maxLevel, simpleView]);

  // --- drawing: latest wins, on the next animation frame ---
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const counts = useRef({ applied: 0, drawn: 0 });
  const held = useRef<HeldFrame | null>(null);

  const drawerRef = useRef<LatestFrame<HeldFrame> | null>(null);
  useEffect(() => {
    const drawer = latestFrame<HeldFrame>((frame) => {
      const canvas = canvasRef.current;
      const settings = settingsRef.current;
      if (!canvas || !settings) return;
      /** Puts `rgba` on the canvas, shows the levels it drew with and counts the frame. */
      const show = (
        width: number,
        height: number,
        rgba: Uint8ClampedArray,
        min: number,
        max: number,
        seq: () => string
      ): void => {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        const image = ctx.createImageData(width, height);
        image.data.set(rgba);
        ctx.putImageData(image, 0, 0);
        settings.showLevels(min, max);
        counts.current.drawn += 1;
        const root = rootRef.current;
        if (root) {
          root.setAttribute('data-frames-drawn', String(counts.current.drawn));
          root.setAttribute('data-drawn-seq', seq());
        }
      };
      const scanSeq = frame.scanSeq;
      if (scanSeq) {
        const indices = scanIndices(frame.data, settings.levels());
        const rgba = indicesToRgba(indices, colorMapTable(settings.colorMap, settings.custom));
        // The normalised range the auto levels draw with (`cascan2d.cpp:826-829`).
        show(frame.width, frame.height, rgba, 0, 65535, () => String(scanSeq() ?? ''));
        return;
      }
      const out = renderFrame({
        data: frame.data,
        width: frame.width,
        height: frame.height,
        encoding: settings.encoding,
        packing: settings.packing,
        colorMap: settings.colorMap,
        custom: settings.custom,
        levels: settings.levels(),
      });
      if (out.kind !== 'image') return;
      show(out.width, out.height, out.rgba, out.levels.min, out.levels.max, () =>
        String(frame.data[0])
      );
    });
    drawerRef.current = drawer;
    if (held.current) drawer.push(held.current);
    return () => {
      drawer.cancel();
      drawerRef.current = null;
    };
  }, []);

  // The hooks are written outside React's render so a re-render never sets them back.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.setAttribute('data-updates-applied', String(counts.current.applied));
    root.setAttribute('data-frames-drawn', String(counts.current.drawn));
    if (!root.hasAttribute('data-drawn-seq')) root.setAttribute('data-drawn-seq', '');
  }, []);

  // Each frame received counts once, whatever is drawn.
  useEffect(() => {
    if (!data) return;
    counts.current.applied += 1;
    rootRef.current?.setAttribute('data-updates-applied', String(counts.current.applied));
  }, [data]);

  // --- scan mode: the model, its hooks, and a draw per array received ---
  const scanChannels = useMemo<ScanChannels>(
    () => ({
      data: dataChannel,
      width: widthChannel,
      height: heightChannel,
      row: rowChannel,
      newScan: newScanChannel,
    }),
    [dataChannel, widthChannel, heightChannel, rowChannel, newScanChannel]
  );
  useLayoutEffect(() => {
    if (!scanModel) return;
    held.current = null;
    const root = rootRef.current;
    root?.setAttribute('data-updates-applied', '0');
    root?.setAttribute('data-rows-filled', '0');
    root?.setAttribute('data-row-seqs', '');
  }, [scanModel]);
  const onScanChange = useCallback(
    (m: ScanModel) => {
      const root = rootRef.current;
      if (root) {
        root.setAttribute('data-updates-applied', String(m.applied));
        root.setAttribute('data-rows-filled', String(m.rowsFilled()));
        root.setAttribute('data-row-seqs', m.rowSeqs());
      }
      if (!m.shown || !(m.width > 0) || !(m.height > 0)) return;
      held.current = { data: m.data, width: m.width, height: m.height, scanSeq: () => m.latestSeq };
      drawerRef.current?.push(held.current);
      setShownModel(m);
    },
    [setShownModel]
  );

  useEffect(() => {
    if (scan) {
      if (state === 'image' && held.current) drawerRef.current?.push(held.current);
      return;
    }
    held.current = data && width > 0 && height > 0 ? { data, width, height } : null;
    if (state === 'image' && held.current) drawerRef.current?.push(held.current);
  }, [
    scan,
    data,
    width,
    height,
    state,
    encoding,
    packing,
    colorMap,
    customColors,
    discrete,
    autoBox,
    channelLost,
    minLevel,
    maxLevel,
    simpleView,
  ]);

  const redraw = useCallback(() => {
    if (held.current) drawerRef.current?.push(held.current);
  }, []);

  // --- geometry: simple view fits the box; else the chrome, then fit or zoom ---
  // A zoom leaves fit (`setFitToSize(No)` in `zoomNow`, `cacamera.cpp:829`).
  const [zoomed, setZoomed] = useState(false);
  const fit = p.fit === true && !zoomed;
  const [slider, setSlider] = useState(ZOOM_DEFAULT);
  const areaWidth = simpleView
    ? layout.width
    : Math.max(0, layout.width - ZOOM_COLUMN_WIDTH - CHROME_GAP);
  const areaHeight = simpleView
    ? layout.height
    : Math.max(0, layout.height - VALUES_BAR_HEIGHT - CHROME_GAP);
  const fitted = width > 0 && height > 0 ? Math.min(areaWidth / width, areaHeight / height) : 1;
  const scale = simpleView || fit ? fitted : zoomScale(slider);
  const shownSlider = !simpleView && fit ? zoomSliderFor(fitted) : slider;
  const drawnWidth = Math.round(width * scale);
  const drawnHeight = Math.round(height * scale);

  // --- the x/y/z readout while the button is held (`cacamera.cpp:450-580`) ---
  const [readout, setReadout] = useState('');
  const pressed = useRef(false);
  const readAt = (e: ReactPointerEvent<HTMLElement>) => {
    const frame = held.current;
    const canvas = canvasRef.current;
    if (!frame || !canvas || !(scale > 0)) return;
    const { x, y } = pointerOnImage(e, canvas, scale);
    setReadout(readoutText(x, y, frame, encoding === 'mono'));
  };

  /** The pointer in image coordinates, fractional and unclamped; null without an image. */
  const imagePoint = (e: ReactPointerEvent<HTMLElement>): RoiPoint | null => {
    const canvas = canvasRef.current;
    if (!held.current || !canvas || !(scale > 0)) return null;
    return pointerOnImage(e, canvas, scale);
  };

  const [written, setWritten] = useState<{ values: RoiValues; type: RoiWriteType } | null>(null);
  const roiNow = useRef({ rule, inertReason, gated });
  useLayoutEffect(() => {
    roiNow.current = { rule, inertReason, gated };
  });
  const dragRef = useRef<RoiDrag | null>(null);
  dragRef.current ??= new RoiDrag({
    writeType: () => {
      const { rule, inertReason } = roiNow.current;
      return rule.kind === 'writes' && inertReason === null ? rule.type : null;
    },
    willAsk: () => roiNow.current.gated.willAsk(),
    write: (values, options) => roiNow.current.gated.write(values, options),
    showMarker: (values, type) =>
      setWritten(values !== null && type !== null ? { values, type } : null),
  });
  useEffect(() => () => dragRef.current?.stop(), []);

  // --- ROI read marker (not in simple view) ---
  const readValues = [read0, read1, read2, read3].map((r, i) =>
    readChannel(i) ? channelNumber(r) : null
  );
  const readMarker = !simpleView && state === 'image' ? readMarkerValues(readValues, scale) : null;
  const readShapes = readMarker
    ? markerShapes({
        type: roiType(p.roiReadType),
        marker: roiMarker(p.roiReadMarker),
        values: readMarker.values,
        present: readMarker.present,
        drawnWidth,
        drawnHeight,
        imageWidth: width,
        imageHeight: height,
      })
    : [];

  const writeMarker =
    written !== null && !simpleView && state === 'image'
      ? markerShapes({
          type: written.type,
          marker: roiMarker(p.roiWriteMarker),
          values: written.values.map((v) => qRound(v * scale)),
          present: [true, true, true, true],
          drawnWidth,
          drawnHeight,
          imageWidth: width,
          imageHeight: height,
        })
      : [];

  const image = (
    <div
      data-live-image-area=""
      tabIndex={writer ? 0 : undefined}
      {...inert.attrs}
      onPointerDown={
        simpleView
          ? undefined
          : (e) => {
              if (e.button !== 0) return;
              pressed.current = true;
              readAt(e);
              const at = imagePoint(e);
              if (at !== null) {
                dragRef.current?.press(at);
                // Moves outside the area still belong to the drag, as caQtDM's grab.
                if (dragRef.current?.active) {
                  try {
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                  } catch {
                    // An inactive pointer (a synthetic event) cannot be captured.
                  }
                }
              }
            }
      }
      onPointerMove={
        simpleView
          ? undefined
          : (e) => {
              if (!pressed.current) return;
              readAt(e);
              const at = imagePoint(e);
              if (at !== null) dragRef.current?.move(at);
            }
      }
      onPointerUp={
        simpleView
          ? undefined
          : () => {
              pressed.current = false;
              dragRef.current?.release();
            }
      }
      onPointerCancel={
        simpleView
          ? undefined
          : () => {
              pressed.current = false;
              dragRef.current?.cancel();
            }
      }
      style={{
        position: 'relative',
        width: areaWidth,
        height: areaHeight,
        overflow: !simpleView && !fit && state === 'image' ? 'auto' : 'hidden',
      }}
    >
      {state === 'image' && (
        <div style={{ position: 'relative', width: drawnWidth, height: drawnHeight }}>
          <canvas
            ref={canvasRef}
            data-live-image-canvas=""
            width={width}
            height={height}
            style={{
              display: 'block',
              width: drawnWidth,
              height: drawnHeight,
              outline: simpleView ? undefined : `1px solid ${IMAGE_FRAME}`,
              outlineOffset: -1,
            }}
          />
          {readShapes.length > 0 && (
            <MarkerOverlay
              name="read"
              shapes={readShapes}
              color={READ_MARKER_COLOR}
              width={drawnWidth}
              height={drawnHeight}
            />
          )}
          {writeMarker.length > 0 && (
            <MarkerOverlay
              name="write"
              shapes={writeMarker}
              color={WRITE_MARKER_COLOR}
              width={drawnWidth}
              height={drawnHeight}
            />
          )}
        </div>
      )}
      {state === 'waiting' && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: WAITING_BG,
            color: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 12,
            textAlign: 'center',
          }}
        >
          {WAITING_TEXT}
        </div>
      )}
      {state === 'disconnected' && (
        // 1 px in from the area's edge: in simple view the area is the whole
        // box, and a panel to its edge would cover the renderer's dashed
        // disconnected cue there, leaving a white box no one can tell from a
        // blank picture.
        <div
          data-live-image-lost=""
          style={{ position: 'absolute', inset: 1, background: DISCONNECTED_BG }}
        />
      )}
      {state === 'unsupported' && (
        <UnsupportedPanel
          frame={
            renderFrame({
              data: [],
              width: 1,
              height: 1,
              encoding,
              packing,
              colorMap,
              levels: { mode: 'auto' },
            }) as UnsupportedFrame
          }
        />
      )}
      {state === 'invalid' && data && (
        <div
          role="img"
          aria-label="invalid frame"
          data-invalid-frame=""
          style={{
            position: 'absolute',
            inset: 0,
            background: DISCONNECTED_BG,
            color: '#000000',
            border: '2px dashed #808080',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 12,
            textAlign: 'center',
          }}
        >
          <span>invalid frame</span>
          <span>
            {data.length} of {frameLength(encoding, packing, width, height)} samples for {width} ×{' '}
            {height}
          </span>
        </div>
      )}
    </div>
  );

  return (
    <div
      ref={rootRef}
      data-widget="live-image"
      data-frame={state}
      data-simple-view={simpleView ? 'true' : 'false'}
      style={{
        position: 'relative',
        width: layout.width,
        height: layout.height,
        overflow: 'hidden',
      }}
    >
      {simpleView ? (
        image
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `${areaWidth + CHROME_GAP}px ${ZOOM_COLUMN_WIDTH}px`,
          }}
        >
          <div style={{ gridColumn: '1 / span 2' }}>
            <ValuesBar
              minRef={minField}
              maxRef={maxField}
              auto={autoBox}
              onAuto={(on) => {
                setAutoBox(on);
              }}
              onLevelEdit={redraw}
              readout={readout}
            />
          </div>
          <div style={{ paddingTop: CHROME_GAP }}>{image}</div>
          <ZoomColumn
            slider={shownSlider}
            scale={scale}
            height={areaHeight}
            onZoom={(v) => {
              setZoomed(true);
              setSlider(v);
            }}
          />
        </div>
      )}
      {scanModel && <ScanFeed model={scanModel} channels={scanChannels} onChange={onScanChange} />}
      {inert.note}
    </div>
  );
}
