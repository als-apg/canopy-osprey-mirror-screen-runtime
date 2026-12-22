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

A record of a screen with one setpoint and one channel that is disconnected:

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
    }
  ],
  "truncated": null
}
```

## Fields

| Field                    | Meaning                                                                                                                                                  |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`, `version`      | `"canopy-screen-record"` and `1`. A record without them is not a record.                                                                                 |
| `origin`                 | `"window"` for an operator's page, `"headless"` for a page opened without one.                                                                           |
| `status`                 | `"drawn"` or `"unfinished"`: the page's screen status at capture.                                                                                        |
| `valueSource`            | `"live"`, `"mock"` or `"fixture"`.                                                                                                                       |
| `target`                 | The backend badge, `{label, binding}`. While the link is down it keeps the last binding the page knew. `null` without a live backend.                    |
| `screen`                 | `{category, id, rev, title, macros, source}`. `macros` are the ones the screen was opened with; `source` is the screen document's own `metadata.source`. |
| `openedAt`, `capturedAt` | ISO 8601 in UTC.                                                                                                                                         |
| `view`                   | `{tabs: {<widget key>: <page index>}}`: the page showing in every mounted tab container.                                                                 |
| `widgets`                | The mounted nodes in document order: `{key, nodeId, type, parent, screenRef?, rules?, channels}`.                                                        |
| `writes`                 | `{at, channel, old, new, outcome, via?}` for every write the screen's write gate sent.                                                                   |
| `truncated`              | `null`, or what was cut to make the record fit (see [Cut order](#cut-order)).                                                                            |

No other top-level field is allowed.

### Widgets

A widget `key` is `<screen instance>#<nodeId>`. The screen instance is empty
for the top-level screen and `/<index>:<nodeId>` for each level of embedded
screen, so `#freq` is a node of the screen itself and `/0:cav#volts` the node
`volts` inside the first embedded screen `cav`. The same screen gives the same
keys on every load. `parent` is the key of the enclosing widget, or `null`.

A node on a tab page that is not showing, or one its rules hide, is not
mounted and is not in the record.

`rules` lists the node's rules in their order as `{prop, arm}`; `arm` is the
index of the arm that applies, or `null` when none does.

### Channels

Each channel is `{prop, name, local, write, bit?, connected, kind, raw,
display, opened, units?, severity?, limits?, shape?}`:

- `prop` is the node prop that names the channel; `local` is true for a
  `loc://` or `formula://` channel.
- `write` is `"setpoint"` (written with a value the operator chooses),
  `"command"` (written with a value the screen fixes) or `null`. `bit` is the
  bit index when the widget writes one bit of the channel.
- `connected` is `false` for a disconnected channel and `null` for one that
  has not answered yet. Neither has `raw`, `display` or `opened`.
- `kind` is `scalar`, `enum`, `string`, `waveform` or `image`, or `null` while
  the kind is unknown. A `waveform` or `image` channel has `shape` and never
  `raw`, `display` or `opened`.
- `raw` is the value, `display` the widget's formatting of it (never text
  typed into an input), `opened` the first value the channel delivered while
  connected. An `enum` value is the state index.
- A number that is not finite is the string `"NaN"`, `"Infinity"` or
  `"-Infinity"`.

### Writes

`new` is the value sent, the whole word for a bit write. `old` is the value
the channel held before, or `null` when it was not known. `outcome` is the
write gate's outcome: `confirmed`, `mismatch`, `unconfirmed`, `unknown`,
`refused`, `target_changed` or `switch_in_progress`. `via` names who asked for
the write; a restored write has `restore:<source id>`.

A write the operator declined, or one refused before it was sent, is not
listed. Writes to local channels are not listed, and a page without a write
gate (a mock or fixture page) lists none.

### One lifetime

`openedAt`, every `opened` value and `writes` start when the screen is
opened. Reloading the screen keeps them; opening another screen starts new
ones. In a headless record `opened` equals `raw` and `writes` is empty.

### What a record never holds

Staged values, unsent input, write passwords or their hashes, and
credentials of any kind.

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
