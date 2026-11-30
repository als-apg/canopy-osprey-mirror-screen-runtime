---
icon: lucide/panel-top
---

# Pages and tabs

Some things have more than one screen: a magnet has a screen with its
controls, a list of its channels and a screen with its calibration. A set of
such screens is a **page**. The viewer shows a page as one screen with a row
of tabs above it, one tab for each screen of the page.

## What it does

- A click on a tab opens that screen in place of the open one. **Back**
  returns to the tab before.
- A click with **Ctrl** or **Cmd** held, or a middle click, opens the tab
  beside the open screen: in a new workspace tab, or in a window where there
  is no workspace.
- The tab of the open screen is marked. A click on it does nothing.
- The row stays in place while a tab loads. It is above the screen and
  outside its zoom, and it is not printed.
- In a narrow pane the row scrolls sideways.

A screen that belongs to no page has no row.

## Links in a screen

A widget whose action opens a display (`open_display`) is a link. A click
on it obeys the `target` of the action.

- A click with **Ctrl** or **Cmd** held, or a middle click, opens the
  display beside the open screen, whatever the `target` is: in a new
  workspace tab, or in a window where there is no workspace.
- This click opens the displays of the action list and does nothing else.
  It does not write to a channel and it does not close the open screen.
- **Enter** or **Space** on a focused widget is a usual click, also with
  **Ctrl** held.
- A widget that opens no display takes a click with **Ctrl** or **Cmd**
  held as a usual click. A middle click on it does nothing.
- On a widget that shows its actions as a menu, a click with **Ctrl** or
  **Cmd** held opens the menu, as a usual click does.

## For screen authors

A screen states its page in the `page` prop of its root node:

```json
"root": {
  "type": "absolute-canvas",
  "props": {
    "page": {
      "tab": "Channels",
      "tabs": [
        { "label": "Operate", "file": "../card/qf1.screen.json" },
        { "label": "Channels", "file": "../channels/qf1.screen.json" },
        { "label": "Calibration", "file": "../calibration/qf1.screen.json" }
      ]
    }
  }
}
```

- `tabs` lists every screen of the page in the order of the row, this screen
  included. A page has 2 to 12 tabs.
- `label` is the text of the tab: 1 to 40 characters, stated one time in the
  list.
- `file` is a display file, written as an `open_display` action writes one:
  relative to the screen that states it.
- `tab` is the `label` of this screen's own entry.

Each screen of a page states the same labels in the same order. The viewer
does not check this; a page whose screens disagree shows a row that changes
from tab to tab.

A `page` of any other shape is ignored: the screen is shown without a row,
and the browser console says what is wrong with the value.
