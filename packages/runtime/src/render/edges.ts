// Where two nodes' boxes meet, for the frames and cues they share a side of.

/** A box's edges, in client px. */
export interface Edges {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * Whether a neighbour's `edge` meets a box's `side`: up to half a pixel short
 * of it, or a pixel past it (Qt geometry from a .ui file often overlaps by
 * one: modbus.ui).
 */
export function meets(edge: number, side: number): boolean {
  return edge > side - 0.5 && edge < side + 1.5;
}
