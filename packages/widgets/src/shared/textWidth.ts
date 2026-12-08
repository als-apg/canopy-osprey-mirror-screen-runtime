// The width of a line of text as the page draws it, measured on a canvas.

let context: CanvasRenderingContext2D | null | undefined;

/**
 * The width in px of `text` drawn in the CSS `font` (`14px Liberation Sans`),
 * or undefined where the page cannot measure text (no canvas).
 */
export function textWidth(text: string, font: string): number | undefined {
  if (context === undefined) {
    try {
      context =
        typeof document === 'undefined'
          ? null
          : (document.createElement('canvas').getContext('2d') ?? null);
    } catch {
      context = null;
    }
  }
  if (context === null) return undefined;
  context.font = font;
  return context.measureText(text).width;
}
