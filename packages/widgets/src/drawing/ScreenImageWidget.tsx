import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { DISCONNECTED_PV } from '@slaclab/canopy-client';
import { usePV } from '@slaclab/canopy-react';
import { useResolveAsset } from '../assets.js';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { decodeImageFrames, type ImageFrames } from './imageFrames.js';
import { readContentRotation, turnedImageTransform } from './contentRotation.js';

// Map the IR `stretchMode` to a CSS object-fit value.
const OBJECT_FIT: Record<string, CSSProperties['objectFit']> = {
  none: 'none',
  fit: 'contain',
  fill: 'cover',
  stretch: 'fill',
};

/**
 * ScreenImage — renders an image from `props.filename`.
 *
 * Imported screens reference image *filenames*, not URLs; the filename is
 * mapped to a fetchable URL by the host's AssetResolverContext (identity by
 * default). A missing/broken src draws an empty box on a running screen (as
 * caImage draws nothing without its file); in the editor it falls back to a
 * labeled placeholder box (filename + a note) rather than a bare broken-image
 * glyph.
 *
 * With `frameChannel` or `framePeriodMs` the image's frames are decoded and
 * one is drawn (see FramedImage). With neither, the file plays as it is.
 */
export function ScreenImageWidget(rendererProps: WidgetRendererProps) {
  const { props } = rendererProps;
  if (typeof props.frameChannel === 'string' || typeof props.framePeriodMs === 'number') {
    return <FramedImage {...rendererProps} />;
  }
  return <PlainImage {...rendererProps} />;
}

function PlainImage({ layout, props, isSelected, isEditing }: WidgetRendererProps) {
  const filename = props.filename as string | undefined;
  const resolveAsset = useResolveAsset();
  const src = filename ? resolveAsset(filename) : undefined;

  // Track which src failed to load so a new src retries. Adjusting state during
  // render (the React-recommended pattern) avoids an effect that would trip
  // react-hooks/set-state-in-effect.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = src !== undefined && failedSrc === src;

  const outline = isSelected ? '2px solid #0f62fe' : 'none';

  if (!src || failed) {
    if (!isEditing) {
      // A running screen draws nothing for a file that is missing or will not
      // load, as caImage paints nothing without its movie (caimage.cpp:83-93):
      // no broken-image glyph, no wrapped file name. The file is named in a
      // data attribute for a check to find.
      return (
        <div
          data-image-missing={filename ?? ''}
          style={{ width: layout.width, height: layout.height, outline }}
        />
      );
    }
    return (
      <div
        style={{
          width: layout.width,
          height: layout.height,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
          border: '1px dashed #6f6f6f',
          borderRadius: 2,
          color: '#8d8d8d',
          fontSize: 11,
          textAlign: 'center',
          overflow: 'hidden',
          padding: 4,
          boxSizing: 'border-box',
          outline,
          userSelect: 'none',
        }}
      >
        <span>🖼</span>
        <span style={{ wordBreak: 'break-all' }}>{filename ?? 'No image'}</span>
      </div>
    );
  }

  return (
    <ImageFace
      src={src}
      alt={filename}
      onError={() => setFailedSrc(src)}
      props={props}
      layout={layout}
      outline={outline}
    />
  );
}

/**
 * The image drawn in the box as `stretchMode` fits it, turned by
 * `contentRotation` when that asks for a turn.
 */
function ImageFace({
  src,
  alt,
  onError,
  props,
  layout,
  outline,
}: {
  src: string;
  alt: string | undefined;
  onError?: () => void;
  props: WidgetRendererProps['props'];
  layout: WidgetRendererProps['layout'];
  outline: string;
}) {
  const fit = OBJECT_FIT[(props.stretchMode as string) ?? 'fit'] ?? 'contain';
  const turn = readContentRotation(props);
  if (turn !== 0) {
    return (
      <TurnedImage
        src={src}
        alt={alt}
        onError={onError}
        turn={turn}
        fit={fit}
        width={layout.width}
        height={layout.height}
        outline={outline}
      />
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      onError={onError}
      style={{
        width: layout.width,
        height: layout.height,
        objectFit: fit,
        outline,
        display: 'block',
      }}
    />
  );
}

/**
 * An image with `contentRotation`: drawn as `fit` draws it, turned clockwise
 * about caQtDM's pivot (half the source height from the top-left on both
 * axes, in source pixels) and clipped to the unchanged box. The pivot needs
 * the image's natural size, so the image stays hidden until it has loaded.
 */
function TurnedImage({
  src,
  alt,
  onError,
  turn,
  fit,
  width,
  height,
  outline,
}: {
  src: string;
  alt: string | undefined;
  onError?: () => void;
  turn: number;
  fit: CSSProperties['objectFit'];
  width: number;
  height: number;
  outline: string;
}) {
  // Every frame of one image shares its size, so the size loaded last holds
  // while the next frame loads.
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const known = natural !== null && natural.width > 0 && natural.height > 0;
  return (
    <div style={{ width, height, overflow: 'hidden', position: 'relative', outline }}>
      <img
        src={src}
        alt={alt}
        onError={onError}
        onLoad={(event) => {
          const { naturalWidth, naturalHeight } = event.currentTarget;
          if (naturalWidth !== natural?.width || naturalHeight !== natural?.height) {
            setNatural({ width: naturalWidth, height: naturalHeight });
          }
        }}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          display: 'block',
          maxWidth: 'none',
          ...(known
            ? {
                width: natural.width,
                height: natural.height,
                transformOrigin: '0 0',
                transform: turnedImageTransform(turn, fit ?? 'contain', { width, height }, natural),
              }
            : { width, height, visibility: 'hidden' as const }),
        }}
      />
    </div>
  );
}

// formula.ts's NO_ANSWER: a formula service that has not answered is a link
// problem (the common cue), not a calc that failed.
const NO_ANSWER = 'no answer from the formula service';
// The engine's error for a calc with a lost input (FormulaError's message is
// `<code>: <message>`): no current result, a link problem as a lost channel
// is, not a calc that failed (ND-35: the picture is cleared to white).
const INPUT_MISSING = 'formula_input_missing:';

/** What a frame channel asks for: a frame index, black, white (lost), or the frame before. */
type ChannelFrame =
  | { kind: 'frame'; index: number }
  | { kind: 'invalid' }
  | { kind: 'lost' }
  | { kind: 'hold' };

/**
 * caQtDM's caImage calc: a value below 0, a non-numeric value or a calc
 * that fails is invalid; otherwise the frame is the value rounded to the
 * nearest integer. A channel reported lost (an input of its calc too) is
 * cleared: caQtDM's calc channels are the caImage's own monitors, and one
 * not connected clears the picture to white (caqtdm_lib.cpp:6531-6533,
 * caimage.cpp:141-149). A channel that has reported nothing yet (usePV's
 * placeholder, DISCONNECTED_PV itself) keeps the frame shown before.
 */
function channelFrame(pv: {
  connected: boolean;
  value?: unknown;
  formulaError?: string;
}): ChannelFrame {
  if (
    typeof pv.formulaError === 'string' &&
    pv.formulaError !== NO_ANSWER &&
    !pv.formulaError.startsWith(INPUT_MISSING)
  )
    return { kind: 'invalid' };
  if (!pv.connected && pv !== DISCONNECTED_PV) return { kind: 'lost' };
  if (!pv.connected || pv.value === undefined || pv.value === null) return { kind: 'hold' };
  const value = typeof pv.value === 'boolean' ? Number(pv.value) : pv.value;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return { kind: 'invalid' };
  return { kind: 'frame', index: Math.floor(value + 0.5) };
}

/** The decoded frames of `src` (null while decoding or when undecodable). */
function useImageFrames(src: string | undefined): {
  frames: ImageFrames | null;
  done: boolean;
} {
  const [state, setState] = useState<{ src: string | undefined; frames: ImageFrames | null }>({
    src: undefined,
    frames: null,
  });
  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    let decoded: ImageFrames | null = null;
    void decodeImageFrames(src).then((frames) => {
      if (cancelled) {
        frames?.release();
        return;
      }
      decoded = frames;
      setState({ src, frames });
    });
    return () => {
      cancelled = true;
      decoded?.release();
    };
  }, [src]);
  const current = state.src === src;
  return { frames: current ? state.frames : null, done: current };
}

/**
 * The frame a `framePeriodMs` > 0 cycle shows: frame N from N periods after
 * the frames arrive, wrapping after the last. Each step is timed from the
 * start, so the cycle does not drift. No timer runs when `count` < 2 or
 * `periodMs` is not > 0.
 */
function useCycledFrame(frames: ImageFrames | null, periodMs: number | undefined): number {
  const [cycle, setCycle] = useState<{ frames: ImageFrames | null; index: number }>({
    frames: null,
    index: 0,
  });
  const count = frames?.urls.length ?? 0;
  const cycling = count > 1 && periodMs !== undefined && periodMs > 0;
  useEffect(() => {
    if (!cycling) return;
    const start = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const elapsed = Date.now() - start;
      timer = setTimeout(
        () => {
          const steps = Math.floor((Date.now() - start) / periodMs);
          setCycle({ frames, index: steps % count });
          schedule();
        },
        periodMs - (elapsed % periodMs)
      );
    };
    schedule();
    return () => clearTimeout(timer);
  }, [cycling, frames, count, periodMs]);
  return cycling && cycle.frames === frames ? cycle.index : 0;
}

/**
 * ScreenImage with `frameChannel` or `framePeriodMs` (caQtDM's caImage).
 *
 * `frameChannel` picks the frame: the channel value rounded to the nearest
 * integer. An index past the last frame keeps the frame shown before; an
 * invalid index (negative, non-numeric, or a calc that fails) draws the box
 * solid black with no image. A lost channel, or a lost input of its calc,
 * clears the box to white with no image, as caQtDM does; the renderer draws
 * the common disconnected cue around it. `framePeriodMs` is ignored when a
 * channel is given.
 *
 * `framePeriodMs` > 0 cycles the frames, one per period, wrapping after the
 * last; 0 shows the first frame. A channel-driven or non-cycling image sets
 * no timer. An image with one frame, or one the browser cannot decode, draws
 * as the plain image does.
 */
function FramedImage(rendererProps: WidgetRendererProps) {
  const { layout, props, isSelected } = rendererProps;
  const filename = props.filename as string | undefined;
  const frameChannel = typeof props.frameChannel === 'string' ? props.frameChannel : undefined;
  const periodMs =
    frameChannel === undefined && typeof props.framePeriodMs === 'number'
      ? props.framePeriodMs
      : undefined;
  const resolveAsset = useResolveAsset();
  const src = filename ? resolveAsset(filename) : undefined;

  const { frames, done } = useImageFrames(src);
  const count = frames?.urls.length ?? 0;
  const cycled = useCycledFrame(frames, periodMs);

  const pv = usePV(frameChannel) as { connected: boolean; value?: unknown; formulaError?: string };
  const asked: ChannelFrame = frameChannel !== undefined ? channelFrame(pv) : { kind: 'hold' };
  const fits = asked.kind === 'frame' && asked.index < count;
  // The frame shown before, kept for `hold` and past-the-end. Adjusted during
  // render (the React-recommended pattern) rather than in an effect.
  const [held, setHeld] = useState<{ frames: ImageFrames | null; index: number }>({
    frames: null,
    index: 0,
  });
  if (fits && (held.frames !== frames || held.index !== asked.index)) {
    setHeld({ frames, index: asked.index });
  }
  const heldIndex = held.frames === frames ? held.index : 0;

  const outline = isSelected ? '2px solid #0f62fe' : 'none';

  if (asked.kind === 'invalid') {
    return (
      <div
        data-image-invalid=""
        style={{ width: layout.width, height: layout.height, background: '#000', outline }}
      />
    );
  }
  if (asked.kind === 'lost') {
    // caimage.cpp:141-149 setInvalid(Qt::white): a white box, the picture cleared.
    return (
      <div
        data-image-lost=""
        style={{ width: layout.width, height: layout.height, background: '#ffffff', outline }}
      />
    );
  }
  if (!src || (done && count < 2)) return <PlainImage {...rendererProps} />;
  if (!frames) {
    // Decoding: an empty box, so an animated file does not play meanwhile.
    // Marked, so a check that takes a picture can wait for the frames.
    return (
      <div data-image-decoding="" style={{ width: layout.width, height: layout.height, outline }} />
    );
  }

  const index =
    frameChannel === undefined ? cycled : asked.kind === 'frame' && fits ? asked.index : heldIndex;
  return (
    <ImageFace
      src={frames.urls[index]}
      alt={filename}
      props={props}
      layout={layout}
      outline={outline}
    />
  );
}
