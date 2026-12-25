---
icon: lucide/file-json
---

# Screen record

A screen record is what one open screen showed at one moment, as a JSON
document: the widgets that were mounted, the channel each widget reads or
writes with its value, the tab pages that were showing, and the writes the
screen sent since it was opened. A person or an agent reads it to know what
the screen said without looking at a picture of it.

The format is defined by one JSON Schema,
`packages/runtime/src/record/screen-record.schema.json`. The TypeScript type
`ScreenRecord` in `packages/runtime/src/record/types.ts` follows it field for
field. This page is version 1.

## An example

A record of a screen with one setpoint and one channel that is disconnected,
and of one write to each of a scalar and an array channel:

```json
{
  "format": "canopy-screen-record",
  "version": 1,
  "origin": "window",
  "status": "drawn",
  "valueSource": "live",
  "target": { "label": "Production", "binding": "prod" },
  "screen": {
    "category": "library",
    "id": "sr/rf-overview",
    "rev": "3f2a9c1",
    "title": "RF overview",
    "macros": { "SECTOR": "01" },
    "source": { "type": "bob-converter" }
  },
  "openedAt": "2026-12-21T16:00:00.000Z",
  "capturedAt": "2026-12-21T16:05:12.345Z",
  "view": { "tabs": {} },
  "widgets": [
    {
      "key": "#freq",
      "nodeId": "freq",
      "type": "pv-text-input",
      "parent": null,
      "channels": [
        {
          "prop": "pv",
          "name": "SR01:RF:FREQ:SP",
          "local": false,
          "write": "setpoint",
          "connected": true,
          "kind": "scalar",
          "raw": 499.642,
          "display": "499.642 MHz",
          "opened": 499.64,
          "units": "MHz"
        }
      ]
    },
    {
      "key": "#stat",
      "nodeId": "stat",
      "type": "pv-label",
      "parent": null,
      "channels": [
        {
          "prop": "pv",
          "name": "SR01:RF:STAT",
          "local": false,
          "write": null,
          "connected": false,
          "kind": "scalar"
        }
      ]
    }
  ],
  "writes": [
    {
      "at": "2026-12-21T16:02:00.000Z",
      "channel": "SR01:RF:FREQ:SP",
      "old": 499.64,
      "new": 499.642,
      "outcome": "confirmed"
    },
    {
      "at": "2026-12-21T16:03:00.000Z",
      "channel": "SR01:RF:TABLE:SP",
      "array": {
        "length": 500,
        "changed": [{ "index": 3, "old": 1.5, "new": 2.5 }],
        "more": 0
      },
      "outcome": "confirmed"
    }
  ],
  "truncated": null
}
```

## Fields

| Field                    | Meaning                                                                                                                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `format`, `version`      | `"canopy-screen-record"` and `1`. A record without them is not a record.                                                                                                                   |
| `origin`                 | `"window"` for an operator's page, `"headless"` for a page opened without one.                                                                                                             |
| `status`                 | `"drawn"` or `"unfinished"`: the page's screen status at capture.                                                                                                                          |
| `valueSource`            | `"live"`, `"mock"` or `"fixture"`.                                                                                                                                                         |
| `target`                 | The backend badge, `{label, binding}`. While the link is down it keeps the last binding the page knew. `null` without a live backend.                                                      |
| `screen`                 | `{category, id, rev, title, macros, source}`. `macros` are the ones the screen is drawn with (see [One lifetime](#one-lifetime)); `source` is the screen document's own `metadata.source`. |
| `openedAt`, `capturedAt` | ISO 8601 in UTC.                                                                                                                                                                           |
| `view`                   | `{tabs: {<widget key>: <page index>}}`: the page showing in every mounted tab container.                                                                                                   |
| `widgets`                | The mounted nodes in document order: `{key, nodeId, type, parent, screenRef?, rules?, channels}`.                                                                                          |
| `writes`                 | `{at, channel, old, new, outcome, via?}` for every write the screen's write gate sent; a write of an array has `array` in place of `old` and `new`.                                        |
| `truncated`              | `null`, or what was cut to make the record fit (see [Cut order](#cut-order)).                                                                                                              |

No other top-level field is allowed.

### Widgets

A widget `key` is `<screen instance>#<nodeId>`. The screen instance is empty
for the top-level screen and has one `/<slot>:<nodeId>` for each level of a
screen drawn inside another, where `nodeId` is the node that draws it. So
`#freq` is a node of the screen itself and `/0:cav#volts` the node `volts`
inside the first embedded screen `cav`. The slot has three forms:

| Slot     | The screen drawn                                                                  |
| -------- | --------------------------------------------------------------------------------- |
| a number | an embedded screen, by its place among those of its document, from 0              |
| `-`      | an embedded screen whose file only a rule names, which has no place in that count |
| `hover`  | the hover display of the node, in the record while it is open                     |

The same screen gives the same keys on every load. `parent` is the key of the
enclosing widget, or `null`.

A node on a tab page that is not showing, or one its rules hide, is not
mounted and is not in the record. Neither is a node drawn as an outline only,
because its `visible` rule has no answer: it shows none of its values.

`rules` lists the node's rules in their order as `{prop, arm}`; `arm` is the
index of the arm that applies, or `null` when none does.

### Channels

Each channel is `{prop, name, local, write, bit?, connected, kind, raw,
display, opened, units?, severity?, limits?, shape?}`:

- `prop` is the node prop that names the channel; `local` is true for a
  `loc://` or `formula://` channel.
- `write` is `"setpoint"` (written with a value the operator chooses),
  `"command"` (written with a value the screen fixes) or `null`. `bit` is the
  bit index when the widget writes one bit of the channel. A table whose
  cells can be edited writes its array channel, and a camera on which a drag
  sets a region writes the region's four channels, each as a setpoint. A
  channel that a node's actions write is listed with `prop` `actions`, unless
  the node names it elsewhere.
- `connected` is `false` for a disconnected channel and `null` for one that
  has not answered yet. Neither has `raw`, `display` or `opened`.
- `kind` is `scalar`, `enum`, `string`, `waveform` or `image`, or `null` while
  the kind is unknown. A `waveform` or `image` channel has `shape` and never
  `raw`, `display` or `opened`. A character array is a `waveform` where only
  widgets that show its numbers (a table, a camera, a plot) read it, else the
  `string` it spells.
- A table or a curve composed of other channels lists those channels, not the
  name they are composed under.
- `raw` is the value, `display` the widget's formatting of it (never text
  typed into an input or a value still being dragged), `opened` the first
  value the channel delivered while connected. An `enum` value is the state
  index.
- `display` is empty (`""`) when the widget shows nothing for the value: a
  choice none of whose items stands for the state, one whose field always
  shows its label, a macro chooser whose box shows another entry than the
  channel's, or a state captioned with nothing. A state lamp's label and
  a button's caption that differs between on and off are the text of their
  value. A widget that shows the value without text (a bar, a lamp with no
  label) has the channel's own text of the value.
- A number that is not finite is the string `"NaN"`, `"Infinity"` or
  `"-Infinity"`.

### Writes

A write of a single value has `old` and `new`. `new` is the value sent: the
whole word for a write on one bit. `old` is the value the channel held before,
or `null` when it was not known or the channel held an array.

A write of an array has `array` in their place, as the second write of the
[example](#an-example):

- `length` is the number of elements of the array sent.
- `changed` lists the first 16 changed elements in index order, and `more`
  counts the ones it leaves out. `index` is an element's place in the array
  sent, from 0; the arrays a screen writes have one dimension. `old` is `null`
  when the element's value was not known.
- For a write on elements (an edited or a pasted table cell) the changed
  elements are the ones the write named, also when a value stayed the same. The
  rest of the array was sent back as the channel held it.
- For a write of a whole array the changed elements are the ones that differ
  from the array the channel held, and every one when that array was not known.
  A longer array lists its added elements with `old` `null`. A shorter one
  shows only in `length`: the elements it dropped are neither listed nor
  counted.

`outcome` is the write gate's outcome: `confirmed`, `mismatch`, `unconfirmed`,
`unknown`, `refused`, `target_changed` or `switch_in_progress`. `via` names who
asked for the write; a restored write has `restore:<source id>`.

A write the operator declined, or one refused before it was sent, is not
listed, and neither is a value that a newer one replaced before its turn (the
values in between while a slider or a camera region is dragged). Writes to
local channels are not listed, and a page without a write gate (a mock or
fixture page) lists none.

### One lifetime

`openedAt`, every `opened` value and `writes` start when the screen is opened.
Opening another screen starts new ones. A reload does one of two things:

- **The operator reloads the screen**: they are kept, and so are the macros.
- **The screen reloads itself** (a `reload_display` action, or a macro
  chooser): this counts as opening it anew. `openedAt` is the time of the
  reload, `opened` the first value since then, and `writes` lists only what
  was sent after the reload. `screen.macros` holds the values the screen
  replaced together with the ones it was given, so they name the channels the
  record lists. The page's address keeps the macros it was given.

`writes` is decided by the order of events, not by their times. A write sent
just after such a reload can have an `at` a millisecond or so before
`openedAt`, and a clock that was set back changes the times, not the list. A
reader takes `writes` as it is and does not filter it by `openedAt`.

The replaced values are held only while the screen's tab is showing. Once the
tab is hidden, `screen.macros` goes back to the macros the screen was given,
while `openedAt` and `writes` still count from the screen's own reload.

In a headless record `opened` equals `raw` and `writes` is empty.

### What a record never holds

Staged values, unsent input, write passwords or their hashes, and
credentials of any kind.

An array, whether read or written: a channel gives its shape, a write its
length and what it changed.

## Logging a screen

An operator can put a screen in the host's log: **Log this screen** starts a
new draft with a picture and the record of the screen, **Add to open draft**
adds both to the draft that is open. They are in the screen's **More** menu
and, with one tile open, in a header the host draws. Both exist only where the
viewer's `config.json` names the route:

```json
{ "screenLog": { "path": "screen-log" } }
```

`path` is relative to the viewer. The route takes two requests:

- `GET <path>` answers `{ "draft": "<id>" }`, the caller's open draft, or
  `{ "draft": null }`. The viewer asks when **More** opens and after each of
  the two actions, and offers **Add to open draft** only while a draft is
  named.
- `POST <path>` is a `multipart/form-data` request:

| Part     | Meaning                                                                      |
| -------- | ---------------------------------------------------------------------------- |
| `record` | The screen record, `application/json`, at most 1048576 bytes.                |
| `image`  | The screen as displayed, `image/png`.                                        |
| `draft`  | The id of the draft to add to. Absent with **Log this screen**: a new draft. |

- **Any 2xx**: picture and record are in the draft. The body is
  `{ "post": <object> }`; the viewer posts that object unchanged to its parent
  window, at its own origin, so that the host can open the draft.
- **Any other status**: nothing was kept. The body says why, as
  `{ "detail": "<one sentence>" }` or `{ "detail": { "code", "detail" } }`;
  the viewer shows the sentence.

## Restoring setpoints

A host that reopens a recorded screen can offer to write the recorded
setpoints again. It opens the screen's URL with the recorded macros and two
more query parameters:

| Parameter        | Meaning                                                                 |
| ---------------- | ----------------------------------------------------------------------- |
| `_canopyView`    | The record's `view` as percent-encoded JSON: the tab pages to start on. |
| `_canopyRestore` | A source id, the host's own name for the record.                        |

The tab pages apply once, to the opening. A page the screen does not have is
ignored, a tab container that follows a channel still moves with it afterwards,
and a screen that is reloaded, by the operator or by itself, starts on the
pages it states.

With a source id, and a route in the viewer's `config.json`, the screen shows
a bar that names the source and has the button **Restore setpoints**:

```json
{ "recordRestore": { "path": "record-restore" } }
```

`path` is relative to the viewer. The viewer asks `GET <path>/<source id>`
once each time the host opens the screen. The route answers with the values:

```json
{
  "source": "1-entry-7",
  "target": { "label": "Production", "binding": "prod@3" },
  "screen": { "category": "library", "id": "sr/rf-overview" },
  "macros": { "SECTOR": "01" },
  "values": {
    "SR01:RF:FREQ:SP": {
      "kind": "scalar",
      "raw": 499.642,
      "display": "499.642 MHz",
      "bits": null
    }
  },
  "truncated": false
}
```

- `values` holds the channels recorded with `write: "setpoint"`. `bits` is
  `null` for a value recorded whole, else the recorded bits. `display` is left
  out when the recorded widgets showed different texts.
- An array setpoint is named without a value, as `{ "kind": "waveform" }` or
  `{ "kind": "image" }`.
- `truncated` is true for a record that was cut; the dialog then says that
  setpoints may be missing.
- A record that cannot be restored is answered with `{ "source", "target",
"refused" }` instead. `refused` is `other_target`, `not_live`,
  `draft_screen` or `not_found`, and `target` may be left out.
- Any status other than 2xx says why in `detail`, as the log route does.

The button is enabled once the screen is drawn. Pressing it writes nothing
yet. The viewer checks that the reply is for this screen, the macros it is
drawn with and the target the page is on now (the generation after `@` may
differ), then asks the controls on the screen what they can write. A screen
that has reloaded itself with other macros refuses the reply for the earlier
ones.

- A channel is written only through a control that is on the screen now and
  could send that value by hand. A channel recorded by bits is written bit by
  bit, and its other bits keep their present state.
- On an enum channel every number is another state, so its bits are restored
  with one write of the recorded state. They are one row of the dialog, with one
  checkbox, which names the bits and keeps what their controls say. The row is
  listed only when a control offers each recorded bit, and these bits turn the
  present state into the recorded one; this is checked again just before the
  write. The channel ends on the recorded state or stays where it was. The
  password of each control is asked for, and one not given leaves out the row.
- A channel is listed as **not restorable**, with the reason, when no control
  offers the value: the control is disabled, hidden or on another tab page,
  the channel is not connected or has a staged value, the value is outside the
  control's range, or a state has another name now.
- A table, a camera region and a control inside a hover display offer no value.
- A slider with an increment offers any value in its range, because a drag
  writes the value under the pointer. A drag moves by whole pixels, so an
  operator may not reach each of these values by hand.
- A digit wheel is written only a number its digits show exactly. One with an
  apply button is written when the dialog is confirmed, without that button.
- An array is never restored; one the reply names is listed as such.
- A control that also switches a tab page writes its channel and leaves the
  page as it is.
- A control with a write password asks for it first. Without the password its
  channel is not written.

The confirmation dialog then lists every write with a checkbox. The confirmed
writes are sent one after another, and the run stops at the first one that is
not confirmed, or as soon as the page's target, what a control offers or the
kind of value a channel holds has changed since the click. Two bits of one number
channel are sent a second apart, and the second is sent only while the channel
shows the first. A reload of the screen, by the
operator or by itself, closes the password prompt and the dialog of a restore:
nothing more is written.

## Size

The size of a record is the byte length of its compact UTF-8 JSON: no
whitespace between tokens, non-ASCII characters written as they are, not
escaped. Whoever holds a record stores and passes on those bytes unchanged
rather than parsing and writing it again.

## Cut order

A record larger than a limit is cut by `cutRecord`, one stage after another,
stopping at the first stage after which it fits:

1. Drop widgets without channels.
2. Drop `units`, `severity` and `limits` from every channel.
3. Drop the oldest writes until 100 remain.
4. Drop widgets with no `setpoint` channel, from the end of the list.
5. Drop the remaining writes, oldest first.
6. Drop the remaining widgets, from the end of the list.
7. Empty `view` (`{"tabs": {}}`), then `screen.macros` (`{}`) and
   `screen.source` (`null`).

A cut record says so in `truncated`:

```json
{ "maxBytes": 16384, "stages": [1, 2, 3], "droppedWidgets": 12, "droppedWrites": 340 }
```

The marker counts toward the size. A record that was not cut has
`"truncated": null`.

Setpoints and the values they hold are the last thing to go: a cut record
loses readbacks before it loses what an operator can change.
