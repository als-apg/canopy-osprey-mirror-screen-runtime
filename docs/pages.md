---
icon: lucide/panel-top
---

# Pages and tabs

Some things have more than one screen: a magnet has a screen with its
controls, a list of its channels and a screen with its calibration. A set of
such screens is a **page**. The viewer shows a page as one screen with a row
of tabs above it, one tab for each screen of the page.

The same row can also show the way up to the screen that the thing is part
of, and the identifier of the thing. A screen with no tabs can show these
too.

## What it does

- A click on a tab opens that screen in place of the open one. **Back**
  returns to the tab before.
- A click with **Ctrl** or **Cmd** held, or a middle click, opens the tab
  beside the open screen: in a new workspace tab, or in a window where there
  is no workspace.
- The tab of the open screen is marked. A click on it does nothing.
- The way up, for example **‹ Sector 1**, is at the left end of the row. A
  click on it opens that screen in place of the open one. A click with
  **Ctrl** or **Cmd** held, or a middle click, opens it beside the open
  screen.
- The identifier of the thing, for example `SR01C:QF1`, is at the right end
  of the row, in a small monospace box. You can select and copy its text.
- The **Notes** button is before the identifier when the screen has notes
  on the data (see below).
- The row stays in place while a tab loads. It is above the screen and
  outside its zoom, and it is not printed.
- In a narrow pane the tabs scroll sideways.

The row is in the pane, not in the header with the title of the screen. A
workspace with one tile, or with a header that its host draws, shows no
header of the viewer, and the header of a narrow tile does not show the
title.

A screen that states no tabs, no way up and no identifier, and that has no
notes on the data, has no row.

## Notes on the data

A note on the data is a part of a screen that tells about the data, not
about the machine: a value whose meaning is not stated, a fact that was
inferred, how a fact was obtained, or a legend for such marks.

- The viewer does not show notes at first. Each note keeps its place on the
  screen, so nothing else moves.
- The **Notes** button in the row shows how many notes the open screen has,
  for example **Notes 7**. Notes in the screens that it embeds are included.
  A click on the button shows all the notes. A second click hides them
  again.
- The choice is for all screens. It stays when you open a different screen
  or tab. When you reload the viewer, the notes are hidden again.
- A print shows the notes only when they are shown on the screen.
- A screen with no notes has no **Notes** button.

A screen generator marks a node as a note with the text `item: note` in the
`meta.comment` of the node:

```json
{ "id": "w-0042", "type": "text-label", "meta": { "comment": "layer: over; item: note" } }
```

The comment can also hold other text. Only `item: note` marks a note:
`item: legend`, `item: notes` and `subitem: note` do not. Everything inside
a note is part of that note.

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
      "id": "SR01C:QF1",
      "up": { "label": "Sector 1", "file": "../sector/sr01.screen.json" },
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

All keys are optional.

- `tabs` lists every screen of the page in the order of the row, this screen
  included. A page has 2 to 12 tabs.
- `label` is the text of the tab: 1 to 40 characters, stated one time in the
  list.
- `file` is a display file, written as an `open_display` action writes one:
  relative to the screen that states it.
- `tab` is the `label` of this screen's own entry. Use it together with
  `tabs`.
- `id` is the identifier of the thing: 1 to 80 characters.
- `up` is the screen that the thing is part of. Its `label` is 1 to 40
  characters, and its `file` is written as the `file` of a tab.

Each screen of a page states the same labels in the same order, and the
same `id` and `up`. The viewer does not check this; a page whose screens
disagree shows a row that changes from tab to tab.

The viewer reads each part alone: `tab` and `tabs` together, `id`, and
`up`. A part of a different shape is ignored, and the browser console says
what is wrong with it. The other parts still show. The viewer ignores keys
that it does not know. A `page` that is not an object is ignored.
