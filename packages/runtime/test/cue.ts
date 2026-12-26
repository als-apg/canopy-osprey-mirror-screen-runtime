// Test helpers: the no-state cue (ND-53, ND-62) a node draws, read from the
// layer it draws after its widget.

/** The node's no-state cue layer; null when it draws none. */
export function cueLayer(node: Element | null | undefined): HTMLElement | null {
  return node?.querySelector<HTMLElement>(':scope > [data-canopy-link-cue]') ?? null;
}

/**
 * The outline the node's no-state cue draws; '' when it draws none. The
 * no-answer outline (ND-106) paints its dashes on four edges, read as
 * `dashed` and their paint.
 */
export function cueOutline(node: Element | null | undefined): string {
  const cue = cueLayer(node);
  if (!cue) return '';
  const edges = [...cue.querySelectorAll<HTMLElement>(':scope > [data-canopy-outline-dash]')];
  if (edges.length === 0) return cue.style.outline;
  return `dashed ${edges.map((e) => e.style.backgroundImage).join('; ')}`;
}

/** The offset of the node's no-state cue; '' when it draws none. */
export function cueOffset(node: Element | null | undefined): string {
  return cueLayer(node)?.style.outlineOffset ?? '';
}
