# `@slaclab/canopy-screen-runtime`

Renders canonical Screen IR documents (`@slaclab/canopy-screen-ir`) as live
React screens.

```tsx
import { ScreenRenderer } from '@slaclab/canopy-screen-runtime';

<ScreenRenderer
  screen={screenJson}
  macros={{ PREFIX: 'DEMO:VAC1' }}
  resolveScreen={(ref) => fetch(base + ref).then((r) => r.json())}
/>;
```

What the renderer does:

- **Geometry** — absolute IR coordinates; children nest inside their parent
  with the parent origin subtracted; z-order is `children` array order.
- **Macros** — screen-declared defaults ⊕ caller values, substituted across
  ALL string props (`${NAME}` canonical, `$(NAME)` legacy); embedded screens
  get parent macros ⊕ the node's `macros` overrides (child defaults weakest).
  Unresolved macros stay visible verbatim.

  Two kinds of declared macro take their value from the viewer, not from the
  caller, as caQtDM's built-in and regex macros do. A value passed for such a
  name is ignored, except by a file kind with neither a source file nor a
  `default`, which keeps it.

  | Declaration   | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
  | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `hostValue`   | Filled from the top screen: `file` (its `metadata.source.sourceFile`), `file-path` (that file's directory, with its trailing `/`), `file-name` (the name after it), `start-time` (`HH:mm:ss`) and `start-date` (`dd.MM.yyyy`), local time, when the screen was opened; a reload opens it again. An embedded screen gets its top screen's values; a hover display fills them from its own file, when it opens. With no source file, the file kinds take the `default`. |
  | `derivedFrom` | `{ "macro": "DEV", "pattern": "…", "replacement": "…" }`: the value the caller passed for `DEV`, with every match of the regular expression `pattern` replaced. In `replacement`, `\1` is the first group's text, and `$` is a plain character, as in Qt. Without a passed value, or with a `pattern` that does not compile, the macro takes its `default` (a converted screen's is the text as written, as caQtDM leaves it).                                        |

  ```json
  "macros": [
    { "name": "UIFILENAME", "hostValue": "file-name", "default": "$(UIFILENAME)" },
    {
      "name": "SECTOR",
      "default": "$(SECTOR)",
      "derivedFrom": { "macro": "DEV", "pattern": "^([A-Z]+)-.*", "replacement": "\\1" }
    }
  ]
  ```

  These macros belong to the screen that computes them. A related display
  (`open_display`) gets a macro the host lists in `computedMacros` on its
  `ActionHostContext` value only when its action's `macros` list names it;
  a host that lists none hands every macro on. The viewer lists the top
  screen's `hostValue` and `derivedFrom` names, so such a macro declared only
  by an embedded screen is handed on from an `open_display` inside it.

  A **macro chooser** (`macro-chooser`, caQtDM's caReplaceMacro) lets the
  operator change one of the screen's macros while it is open:

  | Prop                                          | Value                                                                                                                                                                                                                                                                                                                        |
  | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `macroName`                                   | The macro it changes.                                                                                                                                                                                                                                                                                                        |
  | `entry`                                       | `"list"` (default): pick one of `choices`. `"channel"`: pick one of the states of the enum channel `pv`. `"typed"`: type the value.                                                                                                                                                                                          |
  | `reloadOnChange`                              | `true`: a choice other than the first entry reloads the screen at once; a first entry that is not blank (an enum's first state, for example) is stored without a reload, and a blank one changes nothing. Otherwise the value waits for the next reload (a `reload_display`, see **Window commands**).                       |
  | `addsMissingMacro`                            | `true`: a choice also sets a macro the screen does not have. Otherwise only a macro the caller passed, or one already replaced, is changed; a declared default does not count.                                                                                                                                               |
  | `nameChannel`, `valueChannel`, `indexChannel` | Channels (usually `loc://`) another widget sets: the macro's name (never reloads), the value to choose (`entry: "list"` only; added to the list when it is not in it) or the index of the entry to choose. Each acts on a change after its first value, as if the operator had chosen it. A `formula://` channel is refused. |

  The chooser starts on the macro's value when the caller passed it or it
  was replaced (added to the list when it is not in it), else on a blank
  entry; that start never reloads, and the
  blank entry changes nothing. A chooser that is inert (disabled, or held by a
  rule with no current result) ignores its channels as well as the operator.

  ```json
  {
    "id": "chooser",
    "type": "macro-chooser",
    "geometry": { "x": 10, "y": 10, "width": 180, "height": 25 },
    "props": {
      "macroName": "NAME",
      "entry": "list",
      "choices": ["", "hello", "hello again", "ok"],
      "reloadOnChange": true
    }
  }
  ```

  A replaced value holds for the open screen only, embedded screens
  included: it is kept in memory, never written to the URL or the tab, which
  keep the macros the caller passed. Opening another screen or tab, or a
  browser refresh, starts again from the passed macros. A related display
  opened afterwards sees the replaced value wherever its action's `macros`
  list refers to that macro. In the viewer a related display opens through
  its URL, so a replaced value the viewer's URL macro intake refuses (one with
  whitespace or a character outside printable ASCII, or longer than 64
  characters, or more than 16 macros) opens the display with that refusal
  shown ([ND-40](../../docs/named-differences.md#nd-40)); where the chooser differs from caQtDM's
  caReplaceMacro is [ND-67](../../docs/named-differences.md#nd-67). A converted caQtDM calc (caCalc, a
  visibility calc, an imageCalc) whose expression holds a macro the converter
  could not resolve is a known gap: nothing is expanded into an expression
  while the screen runs ([ND-36](../../docs/named-differences.md#nd-36)).

- **Widgets** — instantiated through the `@slaclab/canopy-screen-widgets`
  registry via an IR→registry mapping; unknown/unregistered types become
  labeled placeholder boxes; every widget sits in its own error boundary.
- **Fixed-width face** — a node with `fontFace: "fixed-width"` draws in the
  screen's fixed face (`--canopy-font-fixed`, set on every screen and embed):
  on a screen converted from caQtDM, caQtDM's own readout face, Lucida Sans
  Typewriter, and the browser's `monospace` where that face is not installed;
  `monospace` on every other screen. So a caQtDM readout matches caQtDM's
  glyphs only on a machine that has Lucida Sans Typewriter; elsewhere the
  digits still line up, in another face ([ND-63](../../docs/named-differences.md#nd-63)). Ligatures are off in this face, so
  `0xff` keeps two `f` cells.
- **Colour mode** — a screen whose metadata states `"colorMode": "light"`
  (every screen converted from caQtDM, since Qt draws its windows light) is
  drawn in the light mode of its colours under either viewer theme. A screen
  converted from caQtDM is drawn on caQtDM's light grey window canvas
  (`#efefef`); a light screen from another source paints no canvas of its
  own. A `background` the screen states is drawn over the canvas. A screen without `colorMode` follows the
  viewer's theme. An embedded screen draws in its own `colorMode` when it
  states one, else in that of the screen around it, and paints its own canvas
  only where its mode differs from its host's, so a caQtDM include stays
  transparent as in caQtDM. A hover display draws in its own mode.
- **Clickable areas** — a node carrying `actions` runs them on a click. It
  shows a pointer cursor and, while hovered, an accent tint and outline with
  its optional `hoverLabel`. `hoverLabelPlacement` says where the label of a
  node met on its box is drawn: inside the box (`bottom-left`, the default,
  `bottom-right`, `top-left`, `top-right`, `center`) or outside it, a small
  gap from one edge and centred along it (`above`, `below`, `left-of`,
  `right-of`). Outside is for a control whose caption or value the label
  must not cover (a button, an input): give the control `hoverGroups` (a
  group of one will do) and the label says what a press writes. A label
  outside that its side would cut off at the edge of the screen, or of an
  embedded screen, takes the opposite side. Every label is painted above all
  the nodes of the screen, whatever their order, groups or nesting, upright
  and inside the screen; it takes no pointer events. The pointer meets the
  node on its box (the box turned by `rotation`, if any). A `polygon` can be met on its drawn shape
  instead, so that a band along an arc or a bent line is one area, not a row
  of boxes:

  | Polygon prop   | Value                                                                                                                                                                                                                        |
  | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `hitArea`      | `"shape"`: a closed polygon is met over its inside and its outline, an open one (`closed: false`) along its path. The node's box takes no pointer events, so what lies under its corners stays reachable. Absent: the box.   |
  | `hitWidth`     | Open polygons: the width of the path the pointer meets, in authored px, round at ends and bends. Default: `lineWidth`, at least 12. Never less than `lineWidth`.                                                             |
  | `hoverLabelAt` | `[x, y]` in the node's own coordinates (as `points`): where the hover label is centred. Default: half way along an open path; the centroid of a convex polygon; else a point well inside the shape, at the middle of a band. |

  Hovering such a node highlights the shape itself and shows one label. Where shapes
  overlap, the later node in `children` is met. A polygon with `hitArea` but
  no `actions` (and no `device`) takes no pointer events at all.

- **Hover groups** — one thing drawn as many nodes (a coil as two polygons,
  an ellipse and a row in a list) hovers as one. Three props, on any node
  type:

  | Prop              | Value                                                                                                                                                                                                                                                                                                                          |
  | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | `hoverGroups`     | `string[]`, group names from narrow to wide: `["coil-4", "circuit-main"]`. While the pointer is on such a node, every node whose `hoverGroups` holds its **first** name is highlighted as a hovered clickable area is, and every other node that holds one of its **further** names gets the same highlight at lower strength. |
  | `hoverDimGroup`   | `string`, the name of the drawing the node is a part of. While the hovered node carries `hoverGroups` and the same `hoverDimGroup`, the nodes of that drawing with neither highlight are drawn at reduced opacity. Absent: nothing is dimmed.                                                                                  |
  | `hoverLabelLines` | A list of short lines for the hover label, under the `hoverLabel` if there is one. A line is `{ "text": "…" }` or `{ "label": "Current", "pv": "DEV:1:Current", "precision": 2 }`: the channel's live value, as `label: value`. `label`, `precision` and `showUnits` are optional.                                             |

  A node with `hoverGroups` and `actions` (or a `device`) takes the pointer:
  on its box, or a polygon with `hitArea: "shape"` on its shape. One with
  neither takes no pointer on its box, so a control drawn under it keeps its
  clicks; the screen finds it by where the pointer is, in front of what the
  pointer meets. Only a node with `actions` shows the pointer cursor, and a
  click runs the actions of the node it lands on, as before. The highlight follows the node: the
  shape of a polygon met on its shape, the ellipse of an `ellipse`, else the
  box, which on a `text-label` tints the row. One label shows, that of the
  node the pointer is on. Names are matched over the whole rendered screen,
  embedded screens included, after macro substitution: a macro in a name
  (`"${DEV}-coil"`) keeps the instances of an embedded screen apart. Put
  `hoverDimGroup` on the parts, not on a container around them: a dimmed
  container dims everything in it.

  A value line is formatted as a text readout formats it: with `precision`,
  that many decimals and the channel's unit (`"showUnits": false` leaves the
  unit out); without, the channel's own text (its precision, unit or enum
  label). A channel that is not connected shows `---`. The channels of a
  label are subscribed only while the label shows, starting from the value
  the screen already holds; they are no part of the node's own channels (no
  `data-pv`, no disconnected cue, not in `collectScreenPVs`). The lines show
  on a node that hovers: one with `actions` or with `hoverGroups` (a group
  of one will do). Such a label is drawn over the nodes that follow its own
  and is kept inside the screen. On a polygon met on its shape a tall label
  covers the part unless `hoverLabelAt` moves it; the point may lie outside
  the shape.

  ```json
  [
    {
      "id": "coil-4-upper",
      "type": "polygon",
      "geometry": { "x": 80, "y": 60, "width": 100, "height": 40 },
      "props": {
        "points": [
          { "x": 0, "y": 0 },
          { "x": 100, "y": 0 },
          { "x": 100, "y": 40 },
          { "x": 0, "y": 40 }
        ],
        "hitArea": "shape",
        "hoverGroups": ["coil-4", "circuit-main"],
        "hoverDimGroup": "magnet",
        "hoverLabel": "Coil 4",
        "hoverLabelAt": [50, -50],
        "hoverLabelLines": [
          { "text": "Main circuit" },
          { "label": "Current", "pv": "DEV:1:Current", "precision": 2 },
          { "label": "State", "pv": "DEV:1:State" }
        ]
      }
    },
    {
      "id": "coil-4-lower",
      "type": "polygon",
      "geometry": { "x": 80, "y": 180, "width": 100, "height": 40 },
      "props": {
        "points": [
          { "x": 0, "y": 0 },
          { "x": 100, "y": 0 },
          { "x": 100, "y": 40 },
          { "x": 0, "y": 40 }
        ],
        "hitArea": "shape",
        "hoverGroups": ["coil-4", "circuit-main"],
        "hoverDimGroup": "magnet"
      }
    },
    {
      "id": "coil-4-row",
      "type": "text-label",
      "geometry": { "x": 400, "y": 60, "width": 200, "height": 24 },
      "props": { "text": "Coil 4", "hoverGroups": ["coil-4", "circuit-main"] }
    }
  ]
  ```

- **Hover details** — the label of a hovered node (`hoverLabel`,
  `hoverLabelLines`) is a setting of the host. On a dense screen the labels
  cover what lies under them, so a host may let its user switch them off:

  ```tsx
  <HoverDetailsContext.Provider value={{ shown, setShown }}>
    <ScreenRenderer screen={screen} />
  </HoverDetailsContext.Provider>
  ```

  | `HoverDetails` | Value                                                                                                                                                                                                                                                                                                       |
  | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `shown`        | `false`: a hovered node shows no label. Its highlight, the highlight and dimming of its hover groups and its outline are the same either way, and a label that does not show subscribes none of its channels.                                                                                               |
  | `setShown`     | Optional. With it, every right-click menu of the screen (a channel's, a computed value's, a device's) ends with a checked **Show hover details** entry, and a right click on any other part of the screen opens a menu with that entry alone. With Shift, or in a text field, the browser's own menu opens. |

  Without a provider labels show and no menu offers the switch. The runtime
  stores nothing: where the setting is kept is the host's.

  One prop, on any node type, takes a label out of the setting:

  | Prop               | Value                                                                                                                                             |
  | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `hoverLabelAlways` | `true`: the node's label shows on hover whatever the setting says. For a label that is the only place its text or value appears. Default `false`. |

  A node with a label and nothing to click (no `actions`, no `hoverGroups`,
  no children) shows its label alone while the pointer is over it, a
  tooltip, as long as labels show. It takes no pointer: a control drawn
  under it keeps its clicks, and its tooltip shows where it is drawn in
  front of what the pointer meets, unless that node shows a label of its own.

  Three more props, on any node type, show more on hover:

  | Prop                 | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
  | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `hoverText`          | Text written for the node (a Qt `toolTip`). It shows on hover whatever the setting says; a node with only this is a tooltip. A `hoverLabel` keeps its own text above it.                                                                                                                                                                                                                                                                                                                        |
  | `hoverShowsChannels` | `true`: while labels show, the hover lists the names of the channels the node reads, macros expanded, one per line: its own channels (a `formula://` channel by its formula's name) and those of the rules that decide whether it is `visible`. A `loc://` channel shows without its `?` options. `hoverText` follows the last name as `name: tip`, as caQtDM shows it.                                                                                                                         |
  | `hoverDisplay`       | `{ "file": "detail.json", "macros": { "DEV": "${DEV}" }, "delayMs": 500 }`: while the pointer is on the node, the screen `file` (resolved as an embedded screen's, with this screen's macros and `macros`) is drawn next to the pointer, `delayMs` after the pointer arrives (absent: at once). It follows the pointer and goes when the pointer leaves. It takes no input, and nothing in it opens, closes or writes. A file that does not load shows nothing and says so once on the console. |

- **Embedded screens** — resolved through the caller's `resolveScreen`, with
  a depth cap and a ref-chain cycle guard; schema-version-gated.
- **Rules** — compiled client-side to Formula Engine `FormulaSpec`s at
  subscription time (`compileRule`): a condition/value ladder becomes ONE
  nested Python conditional expression
  (`v0 if (c0) else (v1 if (c1) else (default))`), `formula://` references are
  inlined (the Formula Engine rejects formula-of-formula bindings), macros in
  PV bindings resolve before subscribing. Outputs patch the target property
  reactively with precedence `base props < rule output`; `visible` composes by
  AND. The renderer stays service-agnostic: provide a `FormulaSubscriber` via
  `FormulaSubscriberContext` — the SDK's Formula Engine service fits through
  `createFormulaEngineSubscriber`.
- **Formulas over many channels** — a scalar formula may hold a vector token:
  `{*}` is every binding of the formula, `{g.*}` the bindings whose key starts
  with `g.` (`max(severity({*}))`, `nanmax(abs({set.*} - {read.*}))`). Its
  bindings all stay in the spec; inlined into a rule the token is namespaced
  like the keys (`{worst.*}`). A rule condition may apply `severity({N})` or
  `connected({N})` to a plain channel, not to a `formula://` reference, and
  takes no vector token itself: a rule reaches a roll-up through
  `formula://<name>`. `label({N})` is the enum string of a channel's value,
  under the same rule. It is not trimmed: leading and trailing spaces are part of
  the string. The in-page evaluator (`loc://` formulas, fixture and mock modes)
  answers such a formula as the server does (the cases in
  `src/rules/__fixtures__/formula-vector-cases.json` hold both to one
  behaviour), without the server's pacing: it evaluates on every change. A
  result carries a summary of the members (`vectorInputs`: how many, which
  have no value); the node the formula feeds shows it on hover when it takes
  the pointer. An error names the inputs it failed on: `PVs not available` for
  inputs with no sample or a lost connection, `PVs without a number` for
  connected inputs whose sample is no number (NaN, text, an array, empty). `nanmax`, `nanmin`, `nanmean` and `nansum` leave out members without a
  number, but with no member left they do not answer: the formula fails with
  `input_missing`, also inside a comparison or a conditional (`count` still
  answers, with the number of members). A roll-up light is still best written with `severity()` and
  `connected()`, which count a missing member as INVALID. A node never shows a better
  state than its formula stands behind: before the first result it draws its authored props; after any
  error, or with no answer within `formulaStartTimeoutMs()` (3 s), a rule
  gives no output, the node draws the disconnected cue, and the hover says
  what failed. A colour such a rule drives (a property named `...Color`,
  `color` or `background`) is then drawn in the viewer's own no-state colour,
  the token of the disconnected look (`--pydm-alarm-disconnected`, the
  scheme's `DISCONNECTED` role), whatever the screen authored: the authored
  colour shows only while the node waits for its first result. A colour
  drawn on top of another (the property `color`, or one with `foreground`,
  `text` or `font` in its name) takes the theme's `Text` role instead, so that
  text on a no-state background stays readable. On a no-state fill the cue is
  drawn in the `Text` role too, so that it stands out. A result
  whose value is null gives no output either, and a colour its rule drives is
  the no-state colour too. A rule on `enabled` fails closed: while it has no
  current result (before the first one, after an error, with no answer in
  time, a result with no value, no `FormulaSubscriber`, or a rule that does
  not compile) its output is `false`, the node is inert whatever its base or
  a later rule says, it draws the cue from the start, and its hover says why
  (`enabledUnanswered`). A node whose rule on `visible` has no current
  result (the same cases) is drawn as an outline only, a dashed black
  line on a white band, which is not the cue of a lost channel. Its hover says `shown or hidden by a rule with no answer` and
  why (`visibleUnanswered`), and nothing of its content is drawn: no text,
  no control, no child, no embedded screen, so nothing in it is drawn over
  another node or can be reached by the keyboard or the pointer. The box
  takes no pointer, only its edge does, for the hover. Before the first
  answer, within the no-answer time (`formulaStartTimeoutMs()`), nothing is
  drawn at all (`visibleAwaiting`), so that a screen does not flash outlines
  while it opens. The rule's output is not forced, so an answer of `true`
  draws the node, `false` hides it, and a lost answer brings the outline
  back; a node hidden by its own `visible: false` or by another answered rule
  stays hidden. A writer under such a rule is also marked inert, a second
  guard that applies only if it were drawn.
- **Formula channels** — a widget channel prop bound to `formula://<name>` (a
  converted EDM `CALC\` / PyDM `calc://` channel) reads the rendering
  screen's `formulas[]` entry, its bindings macro-resolved with that screen's
  effective macros (embedded screens use their own formulas and macros). Each
  screen wraps the PV context in a `ScreenPVService` that evaluates the
  formula through the same `FormulaSubscriber` as rules and feeds widgets
  value, severity and connected state; other addresses pass through to the
  enclosing PV service. Formula channels are read-only (writes are rejected);
  unknown names, non-scalar kinds and Formula Engine errors show as disconnected
  with a console warning. Without the Formula Engine (the viewer's fixture
  and mock modes) every formula evaluates in the page, over the snapshot or
  the mock values.

  A formula with an `initialValue` (a caCalc's initial value) shows that
  value from the first frame until its first computed answer, and does not
  count against the no-answer time. The initial value is not an answer: a
  rule reading the formula has no current result until the formula computes
  one, so a writer held by such an `enabled` rule stays inert, with the cue,
  and a node held by such a `visible` rule is an outline only, until then. Once the formula has answered, the initial value
  never comes back. A formula, or a rule, with an input that is lost has no
  current result, in mock and live mode alike: a widget that reads it draws
  the disconnected cue, a writer it holds is inert, and a node whose
  visibility it decides is an outline only. caQtDM computes on
  with 0 for a lost input; this renderer does not ([ND-35](../../docs/named-differences.md#nd-35)).

  ```json
  "formulas": [
    {
      "name": "gap",
      "kind": "scalar",
      "expression": "{a} - {b}",
      "bindings": { "a": "DEV:1:Pos", "b": "DEV:2:Pos" },
      "initialValue": 50
    }
  ]
  ```

- **Local channels** — `loc://` channels live in the page, not on the
  machine. A screen lists the ones it needs, with their type and initial
  value, in `localChannels`; they are made before any widget of the screen
  subscribes, so a channel holds its initial value whether or not a widget
  naming it is drawn (on a page not shown, say), and the screen's initial
  value wins over a widget's own `?init=` for the same name. A reload of the
  screen by itself (`reload_display`) starts its local channels again from
  these values.

  ```json
  "localChannels": ["loc://step?type=float&init=0.5", "loc://note?type=str&init=hello%20again"]
  ```

- **Window commands** — three actions act on the screen's own window, as
  caQtDM's buttons for them do: `reload_display` reads the screen again and
  starts it fresh (page selections, staged values and local channels back to
  their initial state) with the macros it was given and those a macro
  chooser replaced; `print_display` prints it; `maximize_display` makes it
  fill the window, `"fullScreen": true` the whole display. The host supplies
  them (`reload`, `print` and `maximize` on the `ActionHostContext` value,
  beside `computedMacros`, see **Macros**); a
  host without one shows `Reloading this screen is not available here` (or
  printing, maximizing). A reload restarts the screen, so it counts as a
  write: where a node's writes are blocked, a reload is too. In the viewer,
  print prints the screen alone, fitted to the page; maximize enlarges the
  screen's workspace tile to the whole workspace, and on a screen of
  its own, or with `fullScreen`, asks the browser for full screen.

Live PV data is consumed by the widgets through `@slaclab/canopy-react`
context; the composition root chooses the concrete services.
