---
icon: lucide/panel-top
---

# Pages and tabs

Some things have more than one screen: a magnet has a screen with its
controls, a list of its channels and a screen with its calibration. A set of
such screens is a **page**. The viewer shows a page as one screen with a row
of tabs above it, one tab for each screen of the page.

## The head of a screen

Each screen has a head at the top of its pane, above the screen and outside
its zoom. The head has one or two rows.

The first row has these parts, from left to right:

- **Back** and **Forward** of the tab. A button is disabled when there is
  no screen to go to.
- The path: the pages above the screen, for example **Facility overview ›
  Accumulator ring › Sector 1**. Each step is a link.
- The title of the screen, in bold, as the last step of the path.
- The identifier of the thing, for example `SR01C:QF1`, in a small
  monospace box. You can select and copy its text. When the screen states
  the model that it was made from, the tooltip of the box shows it.
- At the right end:
  - The **Notes** button, when the screen has notes on the data (see
    below): an information icon and the number of notes.
  - The zoom chip. It shows the scale, for example **65%**. Its tooltip
    tells the zoom in use, for example **Zoom: fit to width**. A click on
    the chip opens a small menu:
    - **−**, the scale and **+**. These step the zoom. The menu stays open,
      so that you can click again.
    - **Fit width**: the screen is as wide as the pane. Scroll for the rest.
    - **Fit page**: all of the screen is in the pane.
    - **100%**: the screen at the size that it was drawn.

    The mode in use has a check mark. After a manual zoom, no mode has a
    check mark. The arrow keys move in the menu, **Enter** or **Space**
    selects, and **Escape** closes the menu.

  - **Pin** puts the screen in **Pinned** in the sidebar. A second click
    removes it.
  - **More**: **Plot in Data Browser** (only when the viewer has a data
    browser), **Copy link**, **Reload screen**, **Download screen**,
    **Export PNG** and **Print**. The tooltip of **More** lists them.

To zoom with the pointer, hold **Ctrl** (**Cmd** on a Mac) and turn the
mouse wheel on the screen, or pinch on a trackpad. The point below the
pointer stays below the pointer. This sets a manual zoom of the screen, the
same as **−** and **+**, from 10% to 400%. The wheel without **Ctrl** or
**Cmd** scrolls the screen. The browser keys **Ctrl +**, **Ctrl −** and
**Ctrl 0** still zoom the full browser page.

The second row is there only when the page has tabs or a line about the
thing:

- One tab for each screen of the page. The tab of the open screen is
  underlined.
- At the right end, one line about the thing, for example **powered by
  RACK01:PS4**. When the line is too long for the pane, it is cut short, and
  its tooltip shows all of it.

A screen that states no page has a head with its title and its controls,
and no second row.

### What the links do

- A click on a tab or on a step of the path opens that screen in place of
  the open one. **Back** returns to the screen before.
- A click with **Cmd** held on macOS, **Ctrl** elsewhere, or a middle
  click, opens the screen beside the open screen: in a new workspace tab,
  or in a window where there is no workspace.
- A click on the tab of the open screen does nothing.

### When the pane is narrow

The head keeps all its controls. When the first row is too short:

1. The path shows only its last step. The steps above it are in a small
   menu, **…**, before that step.
2. The zoom moves into **More**: **Zoom out**, **Zoom in**, **Fit width**,
   **Fit page** and **100%**.
3. **Pin** moves into **More**.
4. The title is cut short.

The tabs scroll sideways, and the tab of the open screen stays in view.
After a click on a tab, the keyboard focus is on the tab of the screen
that opened, so Tab and Shift+Tab go on from the row of tabs.

### Other places

- The head stays in place while the next screen loads. It shows the tabs,
  the path and the identifier that a screen of the same page stated.
- The head is not printed.
- In a workspace that an application (the host) shows in a frame, the host
  draws the bar above the workspace. The head is below that bar, in the
  pane of each screen.
- The page of one screen (`/s/...`) has the same head, with **All screens**
  before it and the control target at its right end. It has no **Back**,
  **Forward**, zoom or **Pin**.
- With `?_canopyChrome=0` the head shows the page, the title, the
  **Notes** button and the zoom, and no other controls.

## Where a screen is, outside its head

Many screens have the same title: there is a **Quadrupole QF1** in each
sector, and all the tabs of one page have the title of the page. The viewer
shows where such a screen is in three more places. "Where" is the last step
of the path of the screen, for example **Sector 1**. A path with only the
top page gives no "where".

- **Quick open.** When the library folder has a channel index with pages
  (see the viewer's README), each screen row shows its path below the top
  page in muted text, for example **Accumulator ring › Sector 1**. You can
  type these labels: **qf1 sector 3** finds the QF1 of sector 3. A page with
  tabs has one row, for its first tab. A channel row shows the same text
  after the title of its screen. Rows that match equally well are in the
  order of these labels, with numbers by value (**Sector 2** before
  **Sector 10**), then by title. Before the index is loaded, and for a
  folder with no pages in its index, Quick open shows no labels.
- **Recent.** Each row shows "where" in muted text after the title, and the
  tooltip shows the full path. The viewer knows "where" for a screen after
  it has shown that screen, or a different tab of its page, in this
  browser. The tabs of one page
  have one row in **Recent**: the row opens the first tab, and **Remove**
  removes all the tabs of the page from **Recent**.
- **The row of open tabs.** When two or more open tabs have the same title,
  each of them shows "where" in muted text after the title. A tab with a
  title that no other tab has shows only the title. The tooltip of a tab
  shows the title and the full path.

When a row or a tab is too narrow, the viewer cuts "where" short first and
keeps the title.

## Notes on the data

A note on the data is a part of a screen that tells about the data, not
about the machine: a value whose meaning is not stated, a fact that was
inferred, how a fact was obtained, or a legend for such marks.

- The viewer does not show notes at first. Each note keeps its place on the
  screen, so nothing else moves.
- The **Notes** button in the head shows how many notes the open screen has,
  for example **7** beside an information icon. Notes in the screens that it embeds are included.
  A click on the button shows all the notes. A second click hides them
  again.
- The choice is for all screens. It stays when you open a different screen
  or tab. When you reload the viewer, the notes are hidden again.
- A print shows the notes only when they are shown on the screen, and
  **Plot in Data Browser** lists the channels of the notes only then.
- A note inside another note, or in a screen that a note embeds, is part of
  that note and is not counted again.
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

- A click with **Cmd** held on macOS, **Ctrl** elsewhere, or a middle
  click, opens the display beside the open screen, whatever the `target`
  is: in a new workspace tab, or in a window where there is no workspace.
- This click opens the displays of the action list and does nothing else.
  It does not write to a channel and it does not close the open screen.
- **Enter** or **Space** on a focused widget is a usual click, also with
  **Cmd** or **Ctrl** held.
- A widget that opens no display takes a click with **Cmd** or **Ctrl**
  held as a usual click. A middle click on it does nothing.
- On a widget that shows its actions as a menu, a click with **Cmd** or
  **Ctrl** held opens the menu, as a usual click does.

## Tabs inside a screen

A screen can hold a tab or stacked container: an area that shows one of
several panels, with a row of tabs or without one. This is not a viewer
page. Its switch happens inside the one screen, and the head of the screen
does not change. Below, "the shown tab" is the shown tab of a tab or stacked
container on a screen.

A radio group, a dropdown or a button on the screen can switch the shown
tab, and so can a channel that the container follows. A screen converted
from caQtDM switches it where caQtDM did: a choice, a menu, a message button
or a calc.

- A click on the sender switches the shown tab first, whatever then becomes
  of its own write: refused, or declined in the confirmation dialog (see
  [Confirmed and staged writes](confirmed-and-staged-writes.md#when-the-screen-refuses-a-write)).
  A sender whose switch hides it, because it sits on a tab it switches away
  from, still writes, as in caQtDM.
- While writes are off, a click on the sender switches the shown tab and
  writes nothing. It does not try to write, so no message appears, as with
  any other control while writes are off. The message that the write state
  changed appears only when the state changes between the click and the
  write. The sender is not announced as disabled: its hover and its
  description say why it does not write and that it only switches the page.
  A sender whose node has a `writesBlockedReason` does the same: it switches
  and shows no message, on any click.
- A disabled sender does not switch, and neither does a sender whose channel
  is not connected. A sender with a rule on `enabled` is disabled while that
  rule has no answer. A sender under a rule on `visible` (its own or a
  container's) is not drawn while that rule has no answer
  ([ND-106](named-differences.md#nd-106)). See
  [Confirmed and staged writes](confirmed-and-staged-writes.md#when-the-screen-refuses-a-write).
- A sender whose channel denies write access still switches and writes
  nothing, whatever its kind: its hover says the channel does not accept
  writes and that it only switches the page, and a dropdown or radio group
  keeps showing the channel's value. This differs from caQtDM for a dropdown
  and a button ([ND-117](named-differences.md#nd-117)).
- A switch to a tab that the container does not have leaves it as it is.
- Each embed of a screen switches its own tabs. The shown tab stays when the
  container is hidden, on another tab for example, and shown again. This holds
  for every container, also one that only its own row of tabs switches. A
  reload, or the screen opened with other macro values, starts each container
  again on the tab it shows at open.
- A screen embedded in another screen does not run while it is hidden. A
  rise, a fall or a change of the channel that the container follows, which
  arrives while it is hidden, is not seen then. When the screen is shown
  again, the first value of the channel is compared with the last one seen,
  and the container switches if that is a rise, a fall or a change it follows.
  One that came and went in between is missed. caQtDM keeps an included screen
  running ([ND-27](named-differences.md#nd-27)).

## For screen authors

A screen states its page in the `page` prop of its root node:

```json
"root": {
  "type": "absolute-canvas",
  "props": {
    "page": {
      "id": "SR01C:QF1",
      "path": [
        { "label": "Facility overview", "file": "../home.screen.json" },
        { "label": "Accumulator ring", "file": "../ring/ar.screen.json" },
        { "label": "Sector 1", "file": "../sector/sr01.screen.json" }
      ],
      "up": { "label": "Sector 1", "file": "../sector/sr01.screen.json" },
      "tab": "Channels",
      "tabs": [
        { "label": "Operate", "file": "../card/qf1.screen.json" },
        { "label": "Channels", "file": "../channels/qf1.screen.json" },
        { "label": "Calibration", "file": "../calibration/qf1.screen.json" }
      ],
      "about": "powered by RACK01:PS4",
      "model": "2e89c696"
    }
  }
}
```

All keys are optional.

- `tabs` lists every screen of the page in the order of the row, this screen
  included. A page has 2 to 12 tabs.
- `label` is the text of the tab: 1 to 40 characters with no line break,
  stated one time in the list.
- `file` is a display file, written as an `open_display` action writes one:
  relative to the screen that states it.
- `tab` is the `label` of this screen's own entry. Use it together with
  `tabs`.
- `id` is the identifier of the thing: 1 to 80 characters, with no line
  break.
- `path` lists the pages above this one, the top page first: 0 to 8
  entries. Each entry has a `label` of 1 to 40 characters with no line
  break and a `file`, written as the `file` of a tab.
- `up` is the page directly above, written as an entry of `path`. When the
  screen states `path` too, `up` is the last entry of `path`. The head shows
  `up` as the path only when the screen states no `path`. A `path` with no
  entries shows no path.
- `about` is one line about the thing: 1 to 120 characters, with no line
  break.
- `model` is a short stamp of the model that the screen was made from: 1 to
  40 characters, with no line break. The tooltip of the identifier shows it
  (the tooltip of the title, when there is no identifier).

Each screen of a page states the same labels in the same order, and the
same `id`, `path`, `up`, `about` and `model`. The viewer does not check
this; a page whose screens disagree shows a head that changes from tab to
tab.

The viewer reads each part alone: `tab` and `tabs` together, `id`, `path`,
`up`, `about` and `model`. A part of a different shape is ignored, and the
browser console says what is wrong with it. The other parts still show. The
viewer ignores keys that it does not know. A `page` that is not an object is
ignored.
