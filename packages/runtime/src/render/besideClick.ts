// The modifier of a click that opens a link beside the open screen: the
// browser's "open in a new tab" modifier, ⌘ on macOS and Ctrl elsewhere,
// held alone. Ctrl on macOS is not it (a Ctrl-click there is the
// context-menu click), nor is ⌘ elsewhere. The platform is read on each
// click.

/** True when the browser runs on macOS or iOS. */
function applePlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform);
}

/** Whether `e` holds the modifier that opens a link beside the open screen. */
export function besideModifier(e: { ctrlKey: boolean; metaKey: boolean }): boolean {
  return applePlatform() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}
