// How an embedded screen fits the box of its `embedded-display` node: the
// node's `resize` prop, the modes of a Phoebus embedded display.
//
//  - `scroll`: the screen at its own size; scroll bars when it is larger.
//  - `fit`: scaled to fit the box, its aspect kept.
//  - `size-to-content`: the box takes the size of the screen.
//  - `stretch`: scaled to fill the box, each axis on its own.
//  - `crop`: the screen at its own size, cut at the box.
//
// A node without `resize` (or with a value not listed) is drawn as `crop`, as
// every embed was drawn before the prop existed.

import type { CSSProperties } from 'react';

export type EmbedResize = 'scroll' | 'fit' | 'size-to-content' | 'stretch' | 'crop';

const MODES: Record<EmbedResize, true> = {
  scroll: true,
  fit: true,
  'size-to-content': true,
  stretch: true,
  crop: true,
};

/** The `resize` prop as a mode; undefined when it is absent or names none. */
export function embedResize(value: unknown): EmbedResize | undefined {
  return typeof value === 'string' && Object.hasOwn(MODES, value)
    ? (value as EmbedResize)
    : undefined;
}

interface Size {
  width: number;
  height: number;
}

/** The styles of an embed's box (`outer`) and, unless it is drawn as `crop`, of the screen in it (`inner`). */
export interface EmbedFit {
  outer: CSSProperties;
  inner: CSSProperties | null;
}

const CROP: EmbedFit = {
  outer: { position: 'relative', width: '100%', height: '100%', overflow: 'hidden' },
  inner: null,
};

/** `box` over `content`, 1 when the content has no size on that axis. */
function ratio(box: number, content: number): number {
  return content > 0 ? box / content : 1;
}

/** The styles that draw a screen of size `content` in a box of size `box` in mode `resize`. */
export function embedFit(resize: EmbedResize | undefined, box: Size, content: Size): EmbedFit {
  const own: CSSProperties = { position: 'relative', width: content.width, height: content.height };
  switch (resize) {
    case 'scroll':
      return {
        outer: { position: 'relative', width: '100%', height: '100%', overflow: 'auto' },
        inner: own,
      };
    case 'fit': {
      const scale = Math.min(ratio(box.width, content.width), ratio(box.height, content.height));
      return {
        outer: CROP.outer,
        inner: { ...own, transform: `scale(${scale})`, transformOrigin: '0 0' },
      };
    }
    case 'stretch': {
      const sx = ratio(box.width, content.width);
      const sy = ratio(box.height, content.height);
      return {
        outer: CROP.outer,
        inner: { ...own, transform: `scale(${sx}, ${sy})`, transformOrigin: '0 0' },
      };
    }
    case 'size-to-content':
      return {
        outer: {
          position: 'relative',
          width: content.width,
          height: content.height,
          overflow: 'hidden',
        },
        inner: null,
      };
    default:
      return CROP;
  }
}
