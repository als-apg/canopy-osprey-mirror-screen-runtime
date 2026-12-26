// The image drawing core shared by `live-image` and `waterfall-plot`:
// colour-map tables, level scaling, frame decoding and the latest-wins frame
// scheduler. Pure TypeScript, no DOM: callers put the RGBA into `ImageData`.

export {
  COLOR_MAP_NAMES,
  COLOR_MAP_SIZE,
  QT_GLOBAL_COLORS,
  colorMapTable,
  customEntryColor,
  tableColor,
  type ColorMapName,
  type CustomColorMap,
  type Rgb,
} from './colorMaps.js';
export {
  autoLevels,
  cameraLevels,
  colorChannel,
  colorCorrection,
  colorGrey,
  fixedLevels,
  monoGrey,
  monoIndex,
  scanIndices,
  toByte,
  type Levels,
  type LevelsSetting,
} from './levels.js';
export {
  ENCODINGS,
  PACKINGS,
  decodeFrame,
  decodeYuv,
  drawFrame,
  filterBayer,
  frameLength,
  indicesToRgba,
  renderFrame,
  unpack10Packed,
  unpack10p,
  unpackLsb12,
  unpackMsb12,
  type DecodeResult,
  type DecodedFrame,
  type DrawOptions,
  type DrawnFrame,
  type EmptyFrame,
  type Encoding,
  type FrameInput,
  type InvalidFrame,
  type Packing,
  type UnsupportedFrame,
} from './decode.js';
export {
  latestFrame,
  type CancelFrame,
  type LatestFrame,
  type RequestFrame,
} from './latestFrame.js';
