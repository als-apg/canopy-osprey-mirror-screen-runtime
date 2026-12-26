// caCamera's decoders, element-count table, frame-length check and known-frame
// pixels for each corpus colour mode, packing and map.
import { describe, expect, it } from 'vitest';
import { colorMapTable, tableColor } from './colorMaps.js';
import {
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
  type DrawnFrame,
  type Encoding,
  type FrameInput,
  type Packing,
} from './decode.js';
import { scanIndices } from './levels.js';

const FULL = { mode: 'fixed', min: 0, max: 255 } as const;

function draw(
  input: Partial<FrameInput> & Pick<FrameInput, 'data' | 'width' | 'height' | 'encoding'>
): DrawnFrame {
  const out = renderFrame({ packing: 'none', colorMap: 'as-is', levels: FULL, ...input });
  if (out.kind !== 'image') throw new Error(`no image: ${out.kind}`);
  return out;
}

/** Pixel `p` of a drawn frame as [r, g, b]. */
const px = (f: DrawnFrame, p: number) => [f.rgba[4 * p], f.rgba[4 * p + 1], f.rgba[4 * p + 2]];
const pixels = (f: DrawnFrame) => Array.from({ length: f.width * f.height }, (_, p) => px(f, p));

describe('element-count table (cacamera.cpp:2041-2194), 4 × 2 frame', () => {
  // [encoding, packing, samples for 8 pixels, source line]
  const rows: [Encoding, Packing, number, string][] = [
    ['mono', 'none', 8, '2042: data as it is'],
    ['mono', 'msb12', 8, '2042: Mono ignores packing'],
    ['mono8', 'none', 8, '2084'],
    ['mono12p', 'none', 8, '2053: copied as 16-bit samples'],
    ['mono12p', 'msb12', 12, '2052: 3 bytes per 2 pixels'],
    ['mono12p', 'lsb12', 12, '2051: 3 bytes per 2 pixels'],
    ['mono12p', 'reversed', 8, '2051-2053: reversed unpacks nothing'],
    ['mono10p', 'none', 10, '2064: 5 bytes per 4 pixels'],
    ['mono10packed', 'none', 12, '2074: 3 bytes per 2 pixels'],
    ['rgb1', 'none', 24, '2093: r g b per pixel'],
    ['rgb2', 'none', 24, '2093, 1201-1206: a row each'],
    ['rgb3', 'none', 24, '2093, 1197-1200: a plane each'],
    ['bayer-rg8', 'none', 8, '2122'],
    ['bayer-gb8', 'none', 8, '2122'],
    ['bayer-gr8', 'none', 8, '2122'],
    ['bayer-bg8', 'none', 8, '2122'],
    ['bayer-rg12', 'none', 8, '2124: unpacked 16-bit'],
    ['bayer-gb12', 'msb12', 12, '2128-2130: packed'],
    ['bayer-gr12', 'lsb12', 12, '2128-2130: packed'],
    ['bayer-bg12', 'reversed', 12, '2129: any packing but lsb12 unpacks as msb12'],
    ['rgb8', 'none', 24, '2146: 3 bytes per pixel'],
    ['bgr8', 'none', 24, '2147'],
    ['rgba8', 'none', 32, '2148: 4 bytes per pixel'],
    ['bgra8', 'none', 32, '2149'],
    ['yuv444', 'none', 24, '2182-2184: 3 bytes per pixel'],
    ['yuv422', 'none', 16, '2176: 4 bytes per 2 pixels'],
    ['yuv422', 'reversed', 16, '2174: 8 bytes per 4 pixels'],
    ['yuv411', 'none', 12, '2166-2168: 6 bytes per 4 pixels'],
  ];

  it.each(rows)('%s / %s needs %i samples (%s)', (encoding, packing, count) => {
    expect(frameLength(encoding, packing, 4, 2)).toBe(count);
    expect(decodeFrame(new Array(count).fill(1), 4, 2, encoding, packing).kind).toMatch(
      /^(mono|color)$/
    );
    expect(decodeFrame(new Array(count - 1).fill(1), 4, 2, encoding, packing)).toEqual({
      kind: 'invalid',
      required: count,
      actual: count - 1,
    });
  });

  it('rounds packed streams up to whole bytes', () => {
    expect(frameLength('mono12p', 'msb12', 3, 1)).toBe(5);
    expect(frameLength('mono10p', 'none', 3, 1)).toBe(4);
  });
});

describe('frame check', () => {
  it('yuv421 draws caQtDM\'s "specified format not supported" panel (cacamera.cpp:2195-2210)', () => {
    expect(frameLength('yuv421', 'none', 4, 2)).toBeNull();
    const out = decodeFrame([1, 2, 3], 4, 2, 'yuv421', 'none');
    expect(out).toMatchObject({ kind: 'unsupported', background: [200, 200, 200] });
    expect(out.kind === 'unsupported' && out.lines[0]).toBe(
      'specified format not supported:YUV421'
    );
  });

  it('a short frame is invalid, not drawn partially', () => {
    expect(
      renderFrame({
        data: [1, 2, 3],
        width: 2,
        height: 2,
        encoding: 'mono',
        packing: 'none',
        colorMap: 'as-is',
        levels: FULL,
      })
    ).toEqual({
      kind: 'invalid',
      required: 4,
      actual: 3,
    });
  });

  it('a longer frame draws from its first samples', () => {
    expect(pixels(draw({ data: [10, 20, 30], width: 2, height: 1, encoding: 'mono' }))).toEqual([
      [10, 10, 10],
      [20, 20, 20],
    ]);
  });

  it('no image until width and height are above 0', () => {
    expect(decodeFrame([1], 0, 1, 'mono', 'none')).toEqual({ kind: 'empty' });
    expect(decodeFrame([1], 1, -1, 'yuv421', 'none')).toEqual({ kind: 'empty' });
  });
});

describe('unpacking (cacamera.cpp:1813-1884)', () => {
  it('msb12 and lsb12 take 2 pixels from 3 bytes', () => {
    expect([...unpackMsb12([0xab, 0xcd, 0xef], 2)]).toEqual([0xabd, 0xefc]);
    expect([...unpackLsb12([0xab, 0xcd, 0xef], 2)]).toEqual([0xdab, 0xefc]);
  });

  it('10-bit packed takes 2 pixels from 3 bytes', () => {
    expect([...unpack10Packed([0xab, 0xcd, 0xef], 2)]).toEqual([684, 957]);
  });

  it('10p takes 4 pixels from 5 bytes, bit layout as caQtDM has it', () => {
    expect([...unpack10p([1, 2, 3, 4, 5], 4)]).toEqual([3, 192, 64, 20]);
  });

  it('reads elements as bytes (a signed CHAR -1 is 255)', () => {
    expect([...unpackMsb12([-1, 0, 0], 1)]).toEqual([0xff0]);
  });
});

describe('Bayer (FilterBayer, cacamera.cpp:1402-1484)', () => {
  // R G R / G B G / R G R
  const tile = [10, 20, 30, 40, 50, 60, 70, 80, 90];

  it('takes each pixel from the 2 × 2 tile to its lower right; last row and column black', () => {
    expect([...filterBayer(tile, 3, 3, 'rg')]).toEqual([
      10, 20, 50, 30, 60, 50, 0, 0, 0, 70, 80, 50, 90, 60, 50, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
  });

  it('bg swaps red and blue', () => {
    const rgb = filterBayer(tile, 3, 3, 'bg');
    expect([...rgb.slice(0, 3)]).toEqual([50, 20, 10]);
  });

  it('gr and gb start on green', () => {
    expect([...filterBayer(tile, 3, 3, 'gr').slice(0, 3)]).toEqual([20, 50, 40]);
    expect([...filterBayer(tile, 3, 3, 'gb').slice(0, 3)]).toEqual([40, 50, 20]);
  });

  it('bayer-rg8 draws the filtered colours', () => {
    expect(
      pixels(draw({ data: tile, width: 3, height: 3, encoding: 'bayer-rg8' })).slice(0, 2)
    ).toEqual([
      [10, 20, 50],
      [30, 60, 50],
    ]);
  });

  it('packed bayer 12-bit unpacks first; reversed unpacks as msb12', () => {
    const packed = [0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc];
    const msb = decodeFrame(packed, 2, 2, 'bayer-rg12', 'msb12');
    expect(msb).toEqual({
      kind: 'color',
      width: 2,
      height: 2,
      samples: filterBayer(unpackMsb12(packed, 4), 2, 2, 'rg'),
    });
    expect(decodeFrame(packed, 2, 2, 'bayer-rg12', 'reversed')).toEqual(msb);
    expect(decodeFrame(packed, 2, 2, 'bayer-rg12', 'lsb12')).toEqual({
      kind: 'color',
      width: 2,
      height: 2,
      samples: filterBayer(unpackLsb12(packed, 4), 2, 2, 'rg'),
    });
  });
});

describe('YUV (cacamera.cpp:1488-1747)', () => {
  it('converts Y U V = 128 to (131, 130, 152)', () => {
    expect([...decodeYuv([128, 128, 128], 1, 'yuv444', false)]).toEqual([131, 130, 152]);
  });

  it('clamps negative channels to 0', () => {
    expect([...decodeYuv([0, 0, 0], 1, 'yuv444', false)]).toEqual([0, 135, 0]);
  });

  it('yuv444 reversed reads U Y V', () => {
    expect([...decodeYuv([16, 200, 240], 1, 'yuv444', true)]).toEqual([
      ...decodeYuv([200, 16, 240], 1, 'yuv444', false),
    ]);
  });

  it('yuv411 shares U and V across 4 pixels; reversed reads U Y Y V Y Y', () => {
    const plain = decodeYuv([100, 110, 128, 120, 130, 128], 4, 'yuv411', false);
    expect([...decodeYuv([128, 100, 110, 128, 120, 130], 4, 'yuv411', true)]).toEqual([...plain]);
    expect([...plain.slice(0, 3)]).toEqual([...decodeYuv([100, 128, 128], 1, 'yuv444', false)]);
  });
});

describe('known frames: corpus colour modes, packing and maps', () => {
  it('mono, as-is, fixed levels 800..4500 (camera.ui): value × 255 / 3700', () => {
    const f = draw({
      data: [0, 1000, 2000, 4000],
      width: 2,
      height: 2,
      encoding: 'mono',
      levels: { mode: 'fixed', min: 800, max: 4500 },
    });
    expect(pixels(f)).toEqual([
      [0, 0, 0],
      [68, 68, 68],
      [137, 137, 137],
      [255, 255, 255],
    ]);
    expect(f.levels).toEqual({ min: 800, max: 4500 });
  });

  it('mono with msb12 packing (corpus cameras) draws as plain mono', () => {
    const data = [0, 1000, 2000, 4000];
    const levels = { mode: 'fixed', min: 800, max: 4500 } as const;
    expect(
      draw({ data, width: 2, height: 2, encoding: 'mono', packing: 'msb12', levels }).rgba
    ).toEqual(draw({ data, width: 2, height: 2, encoding: 'mono', levels }).rgba);
  });

  it('mono, wavelength (tests.ui): (value − 800) × 255 / 3700 into the table', () => {
    const f = draw({
      data: [0, 1000, 2000, 4000],
      width: 4,
      height: 1,
      encoding: 'mono',
      colorMap: 'wavelength',
      levels: { mode: 'fixed', min: 800, max: 4500 },
    });
    const t = colorMapTable('wavelength');
    expect(pixels(f)).toEqual([
      tableColor(t, 0),
      tableColor(t, 13),
      tableColor(t, 82),
      tableColor(t, 220),
    ]);
    expect(px(f, 0)).toEqual([80, 80, 0]);
  });

  it('mono, auto levels: the frame spans the map', () => {
    const f = draw({
      data: [10, 60, 110],
      width: 3,
      height: 1,
      encoding: 'mono',
      colorMap: 'jet',
      levels: { mode: 'auto' },
    });
    expect(f.levels).toEqual({ min: 10, max: 110 });
    const t = colorMapTable('jet');
    expect(pixels(f)).toEqual([tableColor(t, 0), tableColor(t, 127), tableColor(t, 255)]);
  });

  it('mono, custom discrete map (CameraExpert.ui)', () => {
    const custom = { colors: '2;15;9;17;11;16;10;14;8;13;7;18;12;3'.split(';'), discrete: true };
    const f = draw({
      data: [0, 128, 255],
      width: 3,
      height: 1,
      encoding: 'mono',
      colorMap: 'custom',
      custom,
    });
    expect(pixels(f)).toEqual([
      [0, 0, 0],
      [0, 128, 0],
      [255, 255, 255],
    ]);
  });

  it('mono8 reads bytes', () => {
    expect(pixels(draw({ data: [-1, 7], width: 2, height: 1, encoding: 'mono8' }))).toEqual([
      [255, 255, 255],
      [7, 7, 7],
    ]);
  });

  it('mono12p msb12 unpacks, then draws', () => {
    const f = draw({
      data: [0x10, 0x08, 0x20],
      width: 2,
      height: 1,
      encoding: 'mono12p',
      packing: 'msb12',
      levels: { mode: 'fixed', min: 0, max: 1020 },
    });
    // 0x108 = 264 → 264 × 0.25 = 66; 0x200 = 512 → 128
    expect(pixels(f)).toEqual([
      [66, 66, 66],
      [128, 128, 128],
    ]);
  });

  it('rgb1 (tests.ui, camera.ui): r g b per pixel, auto levels by the brightest channel', () => {
    const f = draw({
      data: [255, 0, 0, 0, 128, 0, 0, 0, 51],
      width: 3,
      height: 1,
      encoding: 'rgb1',
      levels: { mode: 'auto' },
    });
    expect(pixels(f)).toEqual([
      [255, 0, 0],
      [0, 128, 0],
      [0, 0, 51],
    ]);
  });

  it('rgb1 under a colour map other than grey still draws colours', () => {
    const data = [255, 0, 0, 0, 128, 0];
    expect(draw({ data, width: 2, height: 1, encoding: 'rgb1', colorMap: 'jet' }).rgba).toEqual(
      draw({ data, width: 2, height: 1, encoding: 'rgb1' }).rgba
    );
  });

  it('rgb1 under grey draws the luminance', () => {
    expect(
      pixels(draw({ data: [100, 50, 20], width: 1, height: 1, encoding: 'rgb1', colorMap: 'grey' }))
    ).toEqual([[123, 123, 123]]);
  });

  it('rgb colour frames scale by 255 / max only', () => {
    expect(
      pixels(
        draw({
          data: [100, 200, 50],
          width: 1,
          height: 1,
          encoding: 'rgb1',
          levels: { mode: 'fixed', min: 150, max: 400 },
        })
      )
    ).toEqual([[63, 127, 31]]);
  });

  it('rgb2 and rgb3 lay out rows and planes', () => {
    // 2 × 2 frame, pixel p = (10p + 1, 10p + 2, 10p + 3)
    const want = [
      [1, 2, 3],
      [11, 12, 13],
      [21, 22, 23],
      [31, 32, 33],
    ];
    const rgb2 = [1, 11, 2, 12, 3, 13, 21, 31, 22, 32, 23, 33];
    const rgb3 = [1, 11, 21, 31, 2, 12, 22, 32, 3, 13, 23, 33];
    expect(pixels(draw({ data: rgb2, width: 2, height: 2, encoding: 'rgb2' }))).toEqual(want);
    expect(pixels(draw({ data: rgb3, width: 2, height: 2, encoding: 'rgb3' }))).toEqual(want);
  });

  it('rgb8, bgr8, rgba8, bgra8', () => {
    expect(pixels(draw({ data: [1, 2, 3], width: 1, height: 1, encoding: 'rgb8' }))).toEqual([
      [1, 2, 3],
    ]);
    expect(pixels(draw({ data: [1, 2, 3], width: 1, height: 1, encoding: 'bgr8' }))).toEqual([
      [3, 2, 1],
    ]);
    expect(pixels(draw({ data: [1, 2, 3, 9], width: 1, height: 1, encoding: 'rgba8' }))).toEqual([
      [1, 2, 3],
    ]);
    expect(pixels(draw({ data: [1, 2, 3, 9], width: 1, height: 1, encoding: 'bgra8' }))).toEqual([
      [3, 2, 1],
    ]);
  });

  it('yuv422 (camera.ui, softImage.ui): Y U Y V, auto levels', () => {
    const f = draw({
      data: [128, 128, 128, 128],
      width: 2,
      height: 1,
      encoding: 'yuv422',
      levels: { mode: 'auto' },
    });
    // (131, 130, 152) scaled by 255 / 153 after the ±1 widening of equal levels
    expect(pixels(f)).toEqual([
      [218, 216, 253],
      [218, 216, 253],
    ]);
  });

  it('yuv422 reversed reads U Y V Y in groups of 4 pixels', () => {
    const f = draw({
      data: [128, 100, 128, 200, 128, 100, 128, 200],
      width: 4,
      height: 1,
      encoding: 'yuv422',
      packing: 'reversed',
    });
    const y100 = [...decodeYuv([100, 128, 128], 1, 'yuv444', false)];
    const y200 = [...decodeYuv([200, 128, 128], 1, 'yuv444', false)];
    expect(pixels(f)).toEqual([y100, y200, y100, y200].map((c) => c.map((v) => Math.min(255, v))));
  });

  it('every pixel is opaque', () => {
    const f = draw({ data: [1, 2], width: 2, height: 1, encoding: 'mono' });
    expect([f.rgba[3], f.rgba[7]]).toEqual([255, 255]);
  });

  it('drawFrame draws a decoded frame', () => {
    const decoded = decodeFrame([0, 255], 2, 1, 'mono', 'none');
    if (decoded.kind !== 'mono') throw new Error(decoded.kind);
    expect([...drawFrame(decoded, { colorMap: 'as-is', levels: FULL }).rgba]).toEqual([
      0, 0, 0, 255, 255, 255, 255, 255,
    ]);
  });

  it('scan, default wavelength, corpus fixed 0..65535 (tests.ui caScan2D)', () => {
    const t = colorMapTable('wavelength');
    const rgba = indicesToRgba(scanIndices([0, 65535], { mode: 'fixed', min: 0, max: 65535 }), t);
    expect([...rgba]).toEqual([...tableColor(t, 0), 255, ...tableColor(t, 255), 255]);
  });

  it('waterfall maps (grey, heat, wavelength) go through the same tables', () => {
    for (const name of ['grey', 'heat', 'wavelength'] as const) {
      const t = colorMapTable(name);
      expect([...indicesToRgba([128], t)]).toEqual([...tableColor(t, 128), 255]);
    }
  });
});
