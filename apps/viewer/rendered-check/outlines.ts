// A widget whose rule on `visible` has no answer is drawn as an outline only
// (ND-106; runtime visibilityOutline.tsx VisibilityUnknownOutline): its node's
// box carries `data-canopy-visible-unanswered` and the dashed
// `[data-canopy-link-cue]` layer, its hover is the runtime's VISIBILITY_UNKNOWN
// and the reasons, and its children and widget are not drawn. This module reads an
// outline's reasons and says what in the check explains it, so that the data
// pass can fail on an outline nothing explains.
//
// The reasons are the runtime's (useWidgetRules.ts, formula.ts), joined with
// "; ": an engine error as "<code>: <message>", or one of the fixed texts below.

/** formula.ts NO_ANSWER: nothing came back within the start wait. */
export const NO_ANSWER = 'no answer from the formula service';
/** formula.ts AWAITING_ANSWER: still in the start wait (an outline never says it once drawn). */
export const AWAITING_ANSWER = 'waiting for an answer from the formula service';

/** An outline as the page draws it. */
export interface Outline {
  /** The node's id (`data-node-id`). */
  id: string;
  /** The screen instance (`data-instance`): '' for the screen itself, else an embedded screen's key. */
  instance: string;
  /** The reasons, as the hover gives them after its first line. */
  reason: string;
  /**
   * The sibling that draws this outline's spot, when nearly coincident
   * siblings draw one outline around all of their boxes; null when it draws
   * its own. The drawn outlines are those with null.
   */
  drawnBy: string | null;
}

/** What the check knows when it explains an outline. */
export interface OutlineContext {
  /** Rules are held (`--rules held`): the engine never answers. */
  held: boolean;
  /** The served channel is not served with a value now: refused, or served lost. */
  notServed: (pv: string) => boolean;
  /** What the mock evaluator could not answer in this record (EvalEngine.faults). */
  engineFaults: readonly string[];
}

/** The single reasons of a joined text: a part that starts as no reason does joins the one before. */
export function splitReasons(reason: string): string[] {
  const starts =
    /^([a-z_]+: |no answer from|waiting for an answer|the formula service|the rule that)/;
  const parts: string[] = [];
  for (const part of reason.split('; ')) {
    if (parts.length > 0 && !starts.test(part)) parts[parts.length - 1] += `; ${part}`;
    else parts.push(part);
  }
  return parts.filter((p) => p !== '');
}

/** What explains one reason, or null when nothing in the check does. */
function explainOne(reason: string, ctx: OutlineContext): string | null {
  const code = /^([a-z_]+): /.exec(reason)?.[1];
  if (code === 'invalid_pv_name' || code === 'formula_circular_reference')
    return `the server refuses a binding (${code})`;
  if (code === 'formula_input_missing') {
    const names = [...reason.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
    return names.length > 0 && names.every(ctx.notServed)
      ? `input not served: ${names.join(', ')}`
      : null;
  }
  if (reason === NO_ANSWER) {
    if (ctx.held) return 'rules held';
    if (ctx.engineFaults.length > 0) return 'the mock evaluator could not answer (engineFaults)';
  }
  return null;
}

/**
 * What explains an outline: every one of its reasons is a refusal of the
 * server, an input the mock does not serve, held rules, or an expression the
 * mock evaluator could not answer. Null when one reason is none of these (an
 * outline in the data pass that the check cannot account for).
 */
export function explainOutline(reason: string, ctx: OutlineContext): string | null {
  const parts = splitReasons(reason);
  if (parts.length === 0) return null;
  const explained = parts.map((part) => explainOne(part, ctx));
  if (explained.some((e) => e === null)) return null;
  return [...new Set(explained)].join('; ');
}

/** A node of a screen document, as far as the check walks it. */
export interface TreeNode {
  id: string;
  children?: TreeNode[];
}

/** Every node's ancestors, nearest first, in a screen document's tree. */
export function ancestorsOf(root: TreeNode): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const walk = (node: TreeNode, above: string[]): void => {
    out.set(node.id, above);
    for (const child of node.children ?? []) walk(child, [node.id, ...above]);
  };
  walk(root, []);
  return out;
}

/**
 * The outline that holds node `id`: the node itself or its nearest outlined
 * ancestor (its children are not drawn), or null.
 */
export function outlineHolding(
  id: string,
  ancestors: ReadonlyMap<string, readonly string[]>,
  outlined: ReadonlySet<string>
): string | null {
  for (const at of [id, ...(ancestors.get(id) ?? [])]) if (outlined.has(at)) return at;
  return null;
}
