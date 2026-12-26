import { useLayoutEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import { MIN_FONT_SIZE } from './useFitText.js';

/**
 * The prop the renderer sets on a widget it frames read-only: the width, in
 * px, of the frame drawn over its edge (for a button, the wider of the
 * read-only frame and its own). A button fits its label to the area inside
 * it (see {@link FramedLabel}); a table keeps its cell grid inside it.
 */
export const FRAMED_INSET_PROP = 'framedInset';

/** The {@link FRAMED_INSET_PROP} of `props`, or null when it is unset. */
export function framedInset(props: Readonly<Record<string, unknown>>): number | null {
  const inset = props[FRAMED_INSET_PROP];
  return typeof inset === 'number' && Number.isFinite(inset) && inset >= 0 ? inset : null;
}

/**
 * The label of a button framed read-only: the largest font up to `fontSize`
 * at which the whole label, its line box from ascent to descent, fits
 * `width` x `height`. caQtDM fits a push button's text to the box its style
 * leaves for the label (epushbutton.cpp:89-98: QStyle::SE_PushButtonContents,
 * the area inside the button's border), shrinking the font until the text's
 * height and width fit it (fontscalingwidget.cpp:173-200); inside the
 * read-only frame that box is smaller, so the label is fitted again to it.
 * It only ever shrinks: an unframed button keeps its converted size. At the
 * smallest font it is cut.
 */
export function FramedLabel({
  text,
  fontSize,
  width,
  height,
}: {
  text: string;
  fontSize: number;
  width: number;
  height: number;
}): ReactElement {
  const ref = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = (): void => {
      let size = fontSize;
      el.style.fontSize = `${size}px`;
      while (
        size > MIN_FONT_SIZE &&
        (el.scrollWidth > width + 0.5 || el.offsetHeight > height + 0.5)
      ) {
        size = Math.max(MIN_FONT_SIZE, size - 1);
        el.style.fontSize = `${size}px`;
      }
    };
    fit();
    // A web font that loads after the first paint changes the text's size.
    let live = true;
    void document.fonts?.ready.then(() => {
      if (live) fit();
    });
    return () => {
      live = false;
    };
  }, [text, fontSize, width, height]);
  return (
    <span
      ref={ref}
      data-framed-label=""
      style={{ display: 'inline-block', whiteSpace: 'nowrap', lineHeight: 'normal' }}
    >
      {text}
    </span>
  );
}
