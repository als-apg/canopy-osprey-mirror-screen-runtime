// The read-only frame as a browser test reads it: its contrast against the
// fill behind it, measured on the shot, and the colour it is drawn in.

import type { Page } from '@playwright/test';

/**
 * The contrast, measured on the shot, of a read-only control's frame against
 * the node's fill behind it: in the inner pixel of the frame's band, its dots and
 * the gaps between them (where the fill shows), taken as the luminance of
 * the 90th and the 10th percentile, along the middle three fifths of the left
 * side and from a fifth to three fifths of the top and the bottom (clear of a
 * stepper on the right); the least of the three (WCAG 2 contrast ratio). With
 * `right`, the right side too (a control with no stepper).
 */
export async function frameContrast(
  page: Page,
  id: string,
  { right = false }: { right?: boolean } = {}
): Promise<number> {
  const node = page.locator(`[data-node-id="${id}"]`);
  // The screen is scaled to the window: its pixels in shot pixels.
  const k = await node.evaluate(
    (el) => el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth
  );
  const shot = await node.screenshot();
  return page.evaluate(
    async ([b64, scale, all]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const { width: w, height: h } = img;
      const d = ctx.getImageData(0, 0, w, h).data;
      const lum = (x: number, y: number) => {
        const i = (y * w + x) * 4;
        const [r, g, b] = [d[i]!, d[i + 1]!, d[i + 2]!].map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      // The inner pixel of the 2 px band, the one between the frame and the
      // value (the outer one lies on the widget's own edge, if it has one).
      const depth = Math.floor(1.5 * (scale as number));
      const ratio = (pts: [number, number][]) => {
        const ls = pts.map(([x, y]) => lum(x, y)).sort((a, b) => a - b);
        const lo = ls[Math.floor(ls.length * 0.1)]!;
        const hi = ls[Math.floor(ls.length * 0.9)]!;
        return (hi + 0.05) / (lo + 0.05);
      };
      const side = (len: number, from: number, to: number, at: (t: number) => [number, number]) => {
        const pts: [number, number][] = [];
        for (let t = Math.floor(len * from); t < Math.ceil(len * to); t += 1) pts.push(at(t));
        return ratio(pts);
      };
      return Math.min(
        side(w, 0.2, 0.6, (x) => [x, depth]),
        side(w, 0.2, 0.6, (x) => [x, h - 1 - depth]),
        side(h, 0.2, 0.8, (y) => [depth, y]),
        ...(all ? [side(h, 0.2, 0.8, (y) => [w - 1 - depth, y])] : [])
      );
    },
    [shot.toString('base64'), k, right] as const
  );
}

/** The colour a read-only control's frame is drawn in. */
export async function frameColor(page: Page, id: string): Promise<string> {
  return page
    .locator(`[data-node-id="${id}"] [data-canopy-read-only]`)
    .evaluate((el) => getComputedStyle(el).borderTopColor);
}
