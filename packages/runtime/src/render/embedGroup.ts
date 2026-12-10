// One group of an embedded screen: an `embedded-display` whose `group` prop
// names a top-level `group` or `group-box` of the screen it loads (by that
// node's `name` prop) shows only that group's children (a Phoebus embedded
// display with a group name). The children are shifted so their bounding box
// starts at the top-left corner, the screen takes the size of that box, and
// it is drawn on the group's background colour. With no such group, or an
// empty name, the whole screen shows.
//
// The renderer selects with the macro-expanded, rule-patched `group`;
// `expandScreen` with the base one, as it does for `file`.

import type { ScreenJSON, WidgetNode } from '@slaclab/canopy-screen-ir';

const GROUP_TYPES = new Set(['group', 'group-box']);

/** `node` and its subtree moved by (`dx`, `dy`): IR children keep screen coordinates. */
function shifted(node: WidgetNode, dx: number, dy: number): WidgetNode {
  const { geometry } = node;
  return {
    ...node,
    geometry: { ...geometry, x: geometry.x - dx, y: geometry.y - dy },
    ...(node.children ? { children: node.children.map((c) => shifted(c, dx, dy)) } : {}),
  };
}

/** `screen` showing only its top-level group named `name`; `screen` itself when there is none. */
export function selectGroup(screen: ScreenJSON, name: unknown): ScreenJSON {
  if (typeof name !== 'string' || name === '') return screen;
  const group = (screen.root.children ?? []).find(
    (node) => GROUP_TYPES.has(node.type) && node.props.name === name
  );
  if (group === undefined) return screen;
  const children = group.children ?? [];
  const boxes = children.map((child) => child.geometry);
  const left = boxes.length > 0 ? Math.min(...boxes.map((g) => g.x)) : group.geometry.x;
  const top = boxes.length > 0 ? Math.min(...boxes.map((g) => g.y)) : group.geometry.y;
  const right = boxes.length > 0 ? Math.max(...boxes.map((g) => g.x + g.width)) : left;
  const bottom = boxes.length > 0 ? Math.max(...boxes.map((g) => g.y + g.height)) : top;
  const size = { width: right - left, height: bottom - top };
  const background = group.props.backgroundColor;
  return {
    ...screen,
    metadata: { ...screen.metadata, size },
    root: {
      ...screen.root,
      props:
        background === undefined
          ? screen.root.props
          : { ...screen.root.props, backgroundColor: background },
      geometry: { ...screen.root.geometry, ...size },
      children: children.map((child) => shifted(child, left, top)),
    },
  };
}
