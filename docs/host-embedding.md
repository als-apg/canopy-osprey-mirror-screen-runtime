---
icon: lucide/app-window
---

# Embedding the viewer in a host shell

The workspace (`/embed/`) can run as a tile of a host page, a _host shell_
that frames it in an iframe and draws the tile's header bar itself. This page
describes what the viewer expects from such a host and every message the two
exchange. Message names carry a `canopy-host-` prefix. The viewer still
accepts the host-to-viewer messages under their old `osprey-` names
(`osprey-header-action`, `osprey-navigate`, `osprey-navigate-probe`) in 0.1.x;
those names are deprecated and removed in 0.2.0.

## Being embedded

The viewer is **host-embedded** when both hold:

- it runs in a frame (`window.parent !== window`), and
- its URL carries `?embedded=true`.

The answer is latched for the life of the page. Since the viewer's own URL
writer drops `embedded`, a positive answer is also kept in sessionStorage
(scoped to the mount), so a reload inside the frame stays embedded. A
standalone tab never sees it.

When embedded, the viewer puts the class `embedded` on `<body>`, which a host
stylesheet may key on.

## What the host takes over

Embedding turns on four capabilities (`HostCapabilities` in
`apps/viewer/src/workspace/host/hostCapabilities.ts`). A standalone page has
none of them; a deployment can set its own through `HostCapabilitiesContext`.

| Capability          | Effect                                                                                                                                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `headerOwnedByHost` | The viewer draws no header row and no target badge; it contributes its header items to the host (below). Tool frames get `&hostbar=1` in their URL, so they report their actions instead of drawing them. |
| `compactSidebar`    | The folder tree folds single-child folder chains into one row.                                                                                                                                            |
| `homeOnFirstOpen`   | A first visit opens the configured home screen, else the first screen of the tree, instead of the data browser.                                                                                           |

## Sections in the screen browser

A host can add sections of its own to the screen browser, such as a list of
screens waiting for a review. The host names each section and a URL; the
viewer fetches the URL and draws the list. The viewer does not know what a
section holds.

The sections come in the viewer's `config.json`:

```json
{
  "hostSections": [
    { "id": "proposals", "label": "Proposals", "url": "/panel/proposals/sections/proposals" }
  ]
}
```

| Key     | Rule                                                                                                                                                                       |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`    | `[a-z0-9][a-z0-9-]{0,31}`, unique.                                                                                                                                         |
| `label` | The section's heading, 1 to 40 characters.                                                                                                                                 |
| `url`   | An absolute path on the page's own origin: one leading `/`, no scheme, no `//`, no backslash, no whitespace. The host serves it; it need not lie below the viewer's mount. |

An entry that breaks a rule or repeats an id is dropped, and at most 8 are
kept. `canopy_mcp` writes the key from the file its `CANOPY_HOST_SECTIONS_FILE`
names and refuses to start on a file the viewer would drop entries from.
Without the key the screen browser is as it was and no request is made.

For each section the viewer sends `GET <url>` (with the page's credentials,
`Accept: application/json` and `cache: no-store`) when the screen browser
mounts and when the user refreshes the section. The host answers

```json
{
  "items": [
    {
      "label": "Vacuum overview",
      "detail": "proposed 2 days ago",
      "href": "https://example.org/reviews/12",
      "screen": "library/vacuum/overview"
    }
  ],
  "note": "1 waiting for review"
}
```

| Field    | Rule                                                                                                                                                         |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `items`  | Required array. The first 200 valid items are drawn.                                                                                                         |
| `label`  | Required, 1 to 200 characters. An item without one is dropped.                                                                                               |
| `detail` | Optional secondary text, 1 to 200 characters: muted, after the label, and the second line of the row's tooltip.                                              |
| `href`   | Optional absolute `http(s)` URL, opened in a new browser tab that cannot reach the viewer (`noopener`, `noreferrer`). A URL of any other scheme is left out. |
| `screen` | Optional screen id (`<category>/<id>`, such as `library/vacuum/overview`), opened as a tab like a row of the tree. With both, the row opens the screen.      |
| `note`   | Optional line of 1 to 200 characters, shown as the first row under the heading.                                                                              |

Every value is rendered as text, never as HTML. An item with neither `href`
nor `screen` is a row of plain text. An item whose `screen` the library does
not list opens its `href` instead, or is disabled when it has none.

By default the sections sit after Drafts and the collections and before
Browse, in the order given, and are headings of the same tree: they fold and
are remembered like the others, the operator can drag them to another place
like the others, the arrow keys walk through them, and the search filters their items
by label and detail. A heading carries a refresh button; Refresh is also on
its menu (right-click, Shift+F10), which is how the keyboard reaches it. A
section reads "Loading" until its answer arrives, shows its `note` or "Nothing
here" for an empty list, and "Could not load" after a failed request or a body
of another shape, which leaves the rest of the screen browser as it is.

Host items are not collection members: they cannot be pinned or dragged to
the dock, and the open screen is not marked among them.

## Notes on the drafts

The screen browser's first branch is Drafts: one row per screen of the draft
store, by title, each with a grey "Draft" chip. A draft is listed there and
nowhere else in the tree. The branch is drawn from the listing, so a draft
appears as soon as the listing names it, without a reload; "Refresh Drafts" on
the heading reads the listing and the host's notes again.

A host that tracks what happens to a draft, such as a review request, can say
so on the draft's row. It marks one entry of `hostSections`:

```json
{
  "hostSections": [
    {
      "id": "proposals",
      "label": "Proposals",
      "url": "/panel/proposals/sections/drafts",
      "annotates": "drafts"
    }
  ]
}
```

`annotates` takes the one value `drafts`; an entry with another value is
dropped. Such an entry draws no section. The first one is used and a later
one is ignored. The viewer sends the same `GET <url>` as for a section: when
the screen browser mounts, when the set of drafts changes, when the window is
looked at again, every 30 seconds while it is visible, and on "Refresh
Drafts". The host answers

```json
{
  "items": [
    {
      "screen": "drafts/beam-status",
      "state": "In review",
      "detail": "Panels › diagnostics",
      "href": "https://example.org/reviews/41",
      "hrefLabel": "Open request !41",
      "summary": "Proposed by alice for Panels › diagnostics. It joins the library when a maintainer merges the request."
    }
  ],
  "draftSummary": "Ask the agent to propose it when it is ready for the library."
}
```

| Field          | Rule                                                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items`        | Required array. The first 200 valid items are read.                                                                                                     |
| `screen`       | Required: the draft's screen id, `drafts/<id>`. An item for a screen that is not a listed draft is ignored; of two for one draft the first is used.     |
| `state`        | Required chip text, 1 to 24 characters, in place of "Draft". An item without one is dropped.                                                            |
| `detail`       | Optional second line of the row, 1 to 200 characters, shown after an arrow and cut with an ellipsis.                                                    |
| `href`         | Optional absolute `http(s)` URL: a link button at the end of the row and a link in the strip, opened in a new browser tab that cannot reach the viewer. |
| `hrefLabel`    | Optional name of the link, 1 to 60 characters; "Open the review request" without one. The row's button is named "`<hrefLabel>` for `<title>`".          |
| `summary`      | Optional sentence for the strip above the open draft, 1 to 300 characters.                                                                              |
| `draftSummary` | Optional sentence for the strip of a draft that has no item, 1 to 300 characters; "Only in the draft store." without one.                               |

Every value is rendered as text. A failed request, or a body of another
shape, leaves every row a plain "Draft" and shows no error; the branch then
carries `data-drafts-annotations="failed"`.

An open draft has a strip between the screen's head and the screen: the chip, the
summary, and the link when the item has one. The strip belongs to the
workspace, not to the screen: an image of the screen (Export PNG, a capture of
`[data-testid="screen-root"]`, a page opened with `_canopyChrome=0`) does not
hold it, and it is left out of a print.

For tests and host style sheets: the branch is `[data-drafts-section]`, a row
`[data-draft-row="<screen id>"]` with `data-draft-state="draft"` or
`"annotated"`, the chip `.draft-chip`, the link `[data-draft-link]` and the
strip `[data-draft-strip]`.

## Messages

Every message goes to `window.parent` with `targetOrigin` set to the viewer's
own origin, and the viewer accepts a message only when its `source` is
`window.parent` and its `origin` equals its own. **A cross-origin host
receives nothing and cannot drive the viewer**: the host and the viewer must
be served from one origin.

### Header bar (host-embedded only)

**`canopy-host-header-contribution`** (viewer → host)

```json
{ "type": "canopy-host-header-contribution", "version": 1, "items": [ ... ] }
```

The whole list of items the host should render in the tile's bar, sent again
on every change; never a diff. An empty list is sent on `pagehide`, so a
reloading frame leaves no stale buttons. Each item has an `id`, a `kind` and
an optional numeric `priority` (higher survives a narrow tile):

| `kind`   | Fields                                                          |
| -------- | --------------------------------------------------------------- |
| `text`   | `text`                                                          |
| `button` | `label`, `title?`, `tone?` (`default` or `accent`), `disabled?` |
| `menu`   | `label?`, `items`: `{id, label, checked?, disabled?}`           |
| `nav`    | `items`: `{id, label, active?}`                                 |
| `search` | `placeholder?`, `value?`                                        |

The viewer sends at most 12 items, 12 entries per menu or nav and 120
characters per string, after dropping malformed items and repeated
`kind:id` pairs.

**`canopy-host-header-action`** (host → viewer)

```json
{ "type": "canopy-host-header-action", "id": "more", "value": "menu:reset-layout" }
```

A click in the bar: `id` is the item's id; a menu or nav pick carries the
chosen entry's id as `value`.

### Page ready (host-embedded only)

**`canopy-host-page-ready`** `{state: "ready" | "failed"}` (viewer → host)

```json
{ "type": "canopy-host-page-ready", "state": "ready" }
```

The first outcome of a page load, sent exactly once, so a host can end a
loading indicator it draws over the tile:

| `state`  | Sent when                                                                                                              |
| -------- | ---------------------------------------------------------------------------------------------------------------------- |
| `ready`  | The workspace has adopted its first screen listing: the tree can be drawn. A library without screens is `ready` too.   |
| `failed` | The first load of the listing failed, or the page could not start (a start-up step such as its fixture load rejected). |

Only the first outcome is reported. After `failed` the viewer keeps trying
to load the listing and draws the tree when it arrives, but sends nothing
more; after `ready`, later refreshes of the listing are silent. A reload of
the frame is a new page load and reports again. A missing or unreadable
`config.json` is not a failure: the viewer then starts on its built-in
defaults.

Which routes report:

| Route                        | Reports                                    |
| ---------------------------- | ------------------------------------------ |
| `/embed/…` (the workspace)   | `ready` or `failed`, as above              |
| `/s/…` (one screen, no tree) | Nothing, except `failed` on a failed start |
| Any route, not host-embedded | Nothing                                    |

A host should treat the frame's `load` event as the end of loading for a page
that never reports, and should not wait for this message without a time limit
of its own.

Until then the viewer shows its own loading states inside the frame: a 2 px
sweep bar on the frame's top edge from the first paint, on the tree's top
edge with "Loading screens" until the listing arrives, and on a screen's pane
from the click until that screen and its embedded screens have loaded.

#### Before the app has started

The page's first paint already has the theme it was asked for, so a frame
never flashes white on a dark host between its `load` event and the app's
first frame. A few lines of inline script in `index.html` decide it:

1. `?theme=<id>` names the theme: `light` and every `*-light` id are light,
   every other id is dark. An id the page has never heard of is therefore
   dark, not white.
2. Without an id the route's default holds: dark for the workspace, light
   for `/s/…`.

This is the rule the app applies once it renders, except for `themes` in
`config.json`, which has not arrived yet: an id that `themes` maps against its
own name changes mode when the app takes over.

The script sets `data-theme` on `<html>` to `light` or `dark`, the attribute
the app keeps up to date afterwards, and the document's background follows
it. It also makes the first-paint markup an anchor for the host's stylesheet
(`data-canopy-host-root`, with `data-theme` set to the id when it is
well-formed, else to the mode), so the backdrop and the bar read
`--canopy-host-bg-base`, `--canopy-host-border` and `--canopy-host-accent`
from a sheet that is linked in `<head>` and has loaded by then. Without such a
sheet each has a neutral value.

A content security policy that forbids inline script or inline style does
not break the page. Without the script the document's background follows
`prefers-color-scheme` until the app renders and the bar is neutral grey;
without the style there is no backdrop and no bar before the app renders.
To keep both under such a policy, allow them by hash or nonce.

### Navigation (any framed viewer)

| Message                        | Direction     | Meaning                                                                                                                                              |
| ------------------------------ | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canopy-host-navigate-ready`   | viewer → host | The viewer's handler is installed. Sent once at mount and again in reply to every probe.                                                             |
| `canopy-host-navigate-probe`   | host → viewer | Asks for `canopy-host-navigate-ready`.                                                                                                               |
| `canopy-host-navigate` `{url}` | host → viewer | Navigate in place. `url` must be same-origin and under the viewer's mount; `?_canopyOpen=<ref>` opens that collection, any other path opens its tab. |

A tool URL `/embed/@<tool>?<query>` opens that query in a tab only when the host
hands it over: by this message, or as the first load of a frame whose parent is
same-origin (a host falls back to loading `src` until the viewer is ready). The
tab already showing the query, in any encoding, takes focus, else a new instance
opens with it; no instance's stored query changes. On a top-level load the query is ignored, because
a page URL can come from anyone and must not choose what a tool shows or overwrite
a stored instance.

`embedded`, `theme`, `mode`, `hostbar`, `fromrecord` and `_canopy*` are the viewer's own and are
never part of a tool's query, in any spelling. Only `@trace` takes a query, naming
only `pv`, `range`, `from` and `to`. A query outside that, or one an agent could
not send (at most 12 PVs and a range the Data Browser can read), or a tool at its
10 instances, or a workspace at its 50 tabs, opens nothing and shows the workspace's notice. The active tab's URL,
never a query, is what the viewer then shows, so a reload opens nothing again.

#### Opening a tool from a record

A host that holds the record of a tool's view can open the view again, with two
query parameters on `/embed/@<tool>`:

| Parameter       | Meaning                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------- |
| `_canopyRecord` | A source id, the host's own name for the record.                                                                    |
| `_canopyShow`   | `recorded`: every curve comes from the record. `live`: the record's settings, with their curves live on the target. |

Both are needed, and they count only where a tool's query does: in the host's
message, or in the first load of a frame whose parent is same-origin. Any other
query in that URL is ignored. The tab that already shows the record the same way
takes focus, else a new instance opens, within the limits above.

The viewer reads the record from the host's `recordRestore` route, as
`GET <path>/<source id>`:

```json
{
  "source": "1-entry-7",
  "targets": [{ "label": "Production", "binding": "prod@3" }],
  "sameTarget": false,
  "record": { "kind": "tool" }
}
```

- `record` is the whole tool record, as it was logged.
- `targets` are the control targets the recorded data came from. `sameTarget` is
  true when all of them are the present target.
- A host that does not hand the record over answers
  `{ "source": "<id>", "refused": "<reason>" }`, with the reason `not_found`,
  `tool_missing` (the viewer lacks the tool, or the tool keeps no records) or
  `settings_version` (the tool cannot read that version of its settings).

A bar above the tool names the time and the targets of recorded data. After
`live` it names the recorded targets when one is not the present target. When the
record cannot be opened, the bar gives the reason.

The tab keeps the record beside its query, so reloading the frame shows the same
view. It drops the record once the tool says that the query alone shows that view. When the
control target changes, the view is built again for the new one, unless it has
no live curve.

### Focus exit (any framed viewer)

**`canopy-host-focus-exit`** `{direction: "backward" | "forward"}` (viewer → host)

Two invisible tab stops bracket the workspace. Tabbing past the last control
(or Shift+Tab before the first) lands on one, which posts this message and
keeps focus; the host then moves focus to its own previous or next control.
