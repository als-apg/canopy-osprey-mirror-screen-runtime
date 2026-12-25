// Frame decoding for ScreenImage's `frameChannel` / `framePeriodMs`.
//
// A multi-frame image (an animated GIF, APNG or WebP) is decoded with the
// browser's WebCodecs `ImageDecoder`: every frame is drawn onto a canvas and
// kept as an object URL, so the widget shows one frame as a plain still
// `<img>` that takes the same object-fit as the undecoded image. No
// dependency is added. A browser without `ImageDecoder`, or bytes it cannot
// decode, yields `null`, and the widget draws the file itself.

/** The still frames of one image, in file order. */
export interface ImageFrames {
  /** One object URL per frame; `release` revokes them. */
  readonly urls: readonly string[];
  /** Revoke every frame URL. Call once, when the frames are no longer drawn. */
  release(): void;
}

// The parts of the WebCodecs API used here; TypeScript's DOM lib may not
// declare ImageDecoder yet.
interface DecodedVideoFrame {
  readonly displayWidth: number;
  readonly displayHeight: number;
  close(): void;
}
interface FrameDecoder {
  readonly tracks: {
    readonly ready: Promise<void>;
    readonly selectedTrack: { frameCount: number } | null;
  };
  decode(options: { frameIndex: number }): Promise<{ image: DecodedVideoFrame }>;
  close(): void;
}
type FrameDecoderConstructor = new (init: { data: ArrayBuffer; type: string }) => FrameDecoder;

/** The image MIME type of `bytes`, from its magic number, or the header's. */
function imageType(bytes: Uint8Array, header: string | null): string {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (ascii(0, 3) === 'GIF') return 'image/gif';
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return header?.split(';')[0]?.trim() || 'image/gif';
}

async function frameUrl(image: DecodedVideoFrame): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = image.displayWidth;
  canvas.height = image.displayHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d canvas');
  ctx.drawImage(image as unknown as CanvasImageSource, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('canvas.toBlob failed');
  return URL.createObjectURL(blob);
}

/**
 * Decode every frame of the image at `url`. Resolves `null` when the browser
 * has no `ImageDecoder` or cannot fetch or decode the image.
 */
export async function decodeImageFrames(url: string): Promise<ImageFrames | null> {
  const Decoder = (globalThis as { ImageDecoder?: FrameDecoderConstructor }).ImageDecoder;
  if (!Decoder) return null;
  const urls: string[] = [];
  const release = () => urls.forEach((u) => URL.revokeObjectURL(u));
  let decoder: FrameDecoder | undefined;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const data = await response.arrayBuffer();
    const type = imageType(new Uint8Array(data), response.headers.get('content-type'));
    decoder = new Decoder({ data, type });
    await decoder.tracks.ready;
    const count = decoder.tracks.selectedTrack?.frameCount ?? 0;
    for (let frameIndex = 0; frameIndex < count; frameIndex++) {
      const { image } = await decoder.decode({ frameIndex });
      try {
        urls.push(await frameUrl(image));
      } finally {
        image.close();
      }
    }
    return urls.length > 0 ? { urls, release } : null;
  } catch {
    release();
    return null;
  } finally {
    decoder?.close();
  }
}
