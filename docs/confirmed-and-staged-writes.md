---
icon: lucide/pencil-line
---

# Confirmed and staged writes

A screen can ask the operator to confirm a write, and it can collect several
typed values and write them together. Four things in a screen document do
this: the node props `confirmWrites` and `stage`, and the actions
`apply_staged` and `clear_staged`. Four more actions shape a press:
`wait` states a pause between two writes, `save_values` and
`restore_values` keep a set of values and write it back, and `queue_plan`
asks the plan queue to take a plan. Four more node props word the dialog:
`confirmTitle`, `confirmText`, `confirmVerb` and `confirmKind`.

None of them changes how a value reaches the control system. Every write is
still one write to one channel through the viewer's write gate, judged there
and by the backend as any other write is.

The channel names below are examples.

## Asking to confirm: `confirmWrites`

Set `confirmWrites` on the node that triggers the write: the writing widget
itself, or the node whose click carries the actions.

```json
{
  "id": "mode-a",
  "type": "regular-button",
  "geometry": { "x": 20, "y": 20, "width": 120, "height": 32 },
  "props": {
    "label": "Set mode A",
    "confirmWrites": true,
    "actions": [
      { "type": "write_pv", "pvName": "DEMO:PS1:SETPOINT", "value": 12.5 },
      { "type": "write_pv", "pvName": "DEMO:PS2:SETPOINT", "value": -3.0 }
    ]
  }
}
```

Before anything is written, one dialog lists every channel of the press with
its current value and the value about to be written. **Cancel** writes
nothing. The confirm button sends the writes in order.

- The prop only adds a dialog. A deployment that confirms every write, or a
  control session that asks for confirmation, opens the dialog with or
  without it. A screen cannot turn the dialog off.
- It asks for every value except an absent one, `false` and the string
  `"false"`. So `true`, `"true"`, `1` and a macro that resolves to anything
  but `false` all ask. When in doubt, the dialog opens.
- On a momentary button (press and release values) the press and the release
  are confirmed together and sent as one pulse.
- Without the prop, and where the deployment does not ask, a press writes
  directly, also when it writes several channels.

## What the dialog says

The dialog reads from top to bottom:

1. **What is written to.** The name of the control target, always the first
   line, with a marker. Where the viewer is told the kind of target, the
   marker takes its colour and the line says "the machine" or "not the
   machine"; where it is told only a name, the marker stays grey. A target
   served from the fallback says so.
2. **A title that is a question** saying what happens.
3. **One sentence** from the screen, when it gives one.
4. **The writes.**
   - One write is drawn as labelled rows: `channel`, `now`, `writes`. The
     value about to be written is in bold, with the channel's unit. For a
     value the operator chose (an entry, a slider, a staged value) the row
     also shows the step from the current value (`+0.0150`), and a `limits`
     row shows the channel's control limits. A row whose content is not known
     is left out.
   - Several writes are a table with a `now` and a `writes` column, both
     right-aligned.
   - `now` is read live while the dialog is open. A channel with no live value
     reads `not connected`.
   - A momentary button's press and release are one write on the `writes`
     row: `1 · then 0 (release)`.
   - A control on one bit of a word (`bit`) writes that bit: `bit 3 → 1 ·
word 13`. The bit's new state is the one asked for at the click. The
     word is the channel's live value with that bit changed: it follows the
     channel while the dialog is open, and the confirm sends the word the
     channel holds at that moment. A bit someone else changed meanwhile is not
     flipped back. While the channel holds no word (not connected, no value)
     the row says `word not known: not sent`, and the confirm sends nothing. The
     same holds on a channel of named states when the new number is that of no
     state the channel has at that moment: `no state of the channel: not sent`.
5. **Cancel** and the **confirm button**, which says the action.

A reload closes the dialog: when the screen reloads itself, the operator
reloads it, or a draft is drawn anew while the dialog is open, its write is
dropped and nothing is sent. Writes already being sent go on. A write that
follows `reload_display` in the same action list is asked for on the screen
drawn anew. Its dialog stays open when a draft is drawn anew under it; the next
reload, by the operator or by the screen, closes it. A reload stops no action
list: a write that follows a `wait` is still made, or asked for, when the
screen reloads during the wait.

### Wording it from the screen

Set these on the same node as `confirmWrites`. All four are optional, and
macros are substituted in them.

| Prop           | What it sets                                                                                    |
| -------------- | ----------------------------------------------------------------------------------------------- |
| `confirmTitle` | The title: a question, for example "Reboot controller RACK1?".                                  |
| `confirmText`  | One sentence under the title: what happens, or what is not known.                               |
| `confirmVerb`  | The word on the confirm button, for example "Reboot".                                           |
| `confirmKind`  | `"consequence"`: the sentence is drawn as a warning and the confirm button in the danger style. |

```json
{
  "id": "reboot",
  "type": "pv-button",
  "geometry": { "x": 20, "y": 20, "width": 120, "height": 32 },
  "props": {
    "pv": "RACK1:CTRL1:Reboot",
    "label": "Reboot",
    "pressValue": 0,
    "confirmWrites": true,
    "confirmTitle": "Reboot controller RACK1:CTRL1?",
    "confirmText": "It commands 2 power supplies. Their outputs are off until it is back.",
    "confirmVerb": "Reboot",
    "confirmKind": "consequence"
  }
}
```

- These props only word a dialog that opens. None of them opens one: that is
  `confirmWrites`, the deployment's setting, or the control session.
- They are read on a writing widget (a button, a text entry, a slider, a
  toggle, a dropdown, a checkbox, a radio group) and on a node whose click
  carries `write_pv` or `apply_staged` actions.
- `confirmMessage`, an older prop of the text entry, is read as `confirmText`
  where `confirmText` is not set. The older `confirmOnWrite` is not read; use
  `confirmWrites`.

### Without wording from the screen

The dialog builds the title and the button word from the widget's label and
the write.

| The run                                  | Title                                       | Button    |
| ---------------------------------------- | ------------------------------------------- | --------- |
| A press of a labelled button or node     | `<label>?`                                  | `<label>` |
| One value set (entry, slider, toggle...) | `Set <label or channel> to <value> <unit>?` | `Set`     |
| One staged value applied                 | `Set <channel> to <value> <unit>?`          | `Set`     |
| Several values, no labelled press        | `Apply N changes?`                          | `Apply N` |
| One write with no label                  | `Write <value> to <channel>?`               | `Write`   |

A label names the press as the screen shows it. Where a label is not an
action (a button that carries a device name), give the node a `confirmTitle`
and a `confirmVerb`. A label longer than 24 characters is not used as the
button word. An Apply node's own `confirmTitle` and `confirmVerb` are used as
they are written; they cannot carry the count.

### Keys

- Focus starts on **Cancel**. Enter never confirms unless the operator has
  moved the focus to the confirm button.
- The Enter that opened the dialog (in a text entry, or on a focused button)
  does not answer it, held down or not.
- **Escape** and the close mark cancel.

## A password before a write: `writePasswordHash`

A node with `writePasswordHash` asks for a password before each of its writes
and each click of its actions, as Phoebus asks for a widget's password. The
screen carries a salted SHA-256 hash of the password, never the password:

```json
"writePasswordHash": {
  "algorithm": "sha-256",
  "salt": "012bc6799943663ba590f80a501991b8",
  "digest": "83dec332b79b0643a902f6720757b62eea0482a9ea87a5453bb4b5389c52e0f3"
}
```

- The prompt's title is the node's `confirmTitle`, else "Password for
  `<label>`"; its `confirmText` is shown under it.
- The typed text is hashed in the page and compared. It is never sent or
  kept. The hash is computed without `crypto.subtle`, so a viewer served over
  plain http checks it too.
- A wrong password keeps the prompt open and writes nothing. Cancel writes
  nothing.
- A right password lets the write go on as any other: the confirmation dialog
  when the node or the deployment asks for one, then the write gate. It holds
  for that one write or click; the next one asks again.
- An entry that stages its value (`stage`, below) asks before the value is
  staged; the Apply button asks for its own password, if it has one.
- A bit control's word is computed when the write is sent, after the password
  and the dialog, as without a password.
- A reload closes the prompt as it closes the dialog: the write it was asked for
  is dropped, and the screen drawn anew asks for the password again.
- Where no prompt can be shown (no write gate, as in mock mode), or for a hash
  this viewer cannot check, the node is inert and its hover says why.

It is a speed bump, not access control: anyone who can read the source screen
knows the password.

## Staging a value: `stage`

A text entry with a `stage` prop does not write. The prop names a **scope**.

```json
{
  "id": "sp-1",
  "type": "pv-text-input",
  "geometry": { "x": 20, "y": 20, "width": 120, "height": 32 },
  "props": { "pv": "DEMO:PS1:SETPOINT", "stage": "set" }
}
```

- **Enter** stages the value; leaving the field (a click elsewhere, Tab)
  stages nothing and drops the typed text, as a text entry writes on Enter
  alone (`writeOnEnter`). The field then shows the value that will be sent,
  in italics with a bar on its left edge, in place of the live value. What it
  shows is always exactly that value, never a rounded one. A number keeps the
  decimals as typed (`2.50`) and is written out in plain decimals (`1e-7`
  shows as `0.0000001`); only a number that would need more than 24
  characters that way is shown with an exponent (`1e-101`).
- **Arrow up / down** step a staged number by one unit of its last shown
  digit, as in any numeric entry. A number shown with an exponent steps by
  the precision of the widget or the channel.
- **Escape** drops the text being typed; pressed again, it drops the staged
  value of this entry and the field shows the live value.
- Only a value the entry accepts is staged. A numeric entry stages nothing
  for text that is not a number, or for a number outside its limits (see
  [When the screen refuses a write](#when-the-screen-refuses-a-write)).
- An entry that stages never writes on its own. Where staging is not
  available (a host that renders the widget without a screen), or where
  `stage` names no scope (empty after macro substitution, not a string), the
  entry is inert and says so; it does not fall back to writing.
- An entry on a local channel (`loc://`, `formula://`) ignores `stage`: it
  is not a machine write.

### A staged value lives with its entry

A staged value exists only while its entry is on screen and bound to the same
channel. It is dropped, unwritten, when

- the entry is hidden by a rule or removed,
- a rule or a macro binds the entry to another channel,
- the screen is reloaded or replaced, or opened with other macro values,
- the embedded screen holding the entry is re-targeted or fetched again.

An Apply checks this again before each single write, and when its dialog is
confirmed: a value whose entry has left the screen since the press, or that
is no longer the value that was staged, is not sent, and the run stops there
with `<channel>: not sent; no longer on screen`. While a run writes a scope,
the entries holding its values are locked (no typing, no Escape), so a field
cannot go back to the live value while its write is on the way.

## Writing a scope: `apply_staged`

```json
{
  "id": "apply-set",
  "type": "regular-button",
  "geometry": { "x": 20, "y": 200, "width": 120, "height": 32 },
  "props": {
    "label": "Apply",
    "confirmWrites": true,
    "actions": [{ "type": "apply_staged", "scope": "set" }]
  }
}
```

The action takes a `scope` and an optional `description` (the text a node
shows when it offers its actions as a menu). It names no channel: it writes
the values staged in the scope, in the order they were staged, each as one
single-channel write.

**The run stops at the first write that is not confirmed.** That includes a
write that was sent but read back differently, and one whose readback did not
arrive. Then:

- values written before it stay written;
- the value it stopped at stays staged and marked;
- values after it are not sent and stay staged;
- a message names the channel and says whether its value was sent, for
  example `DEMO:PS2:SETPOINT: not sent; above the limit (1 of 3 written)` or
  `DEMO:PS2:SETPOINT: sent, readback differs; ... (2 of 3 written)`.

**A channel that takes no write stops the whole set at the press.** When a
channel of the set is not connected, or denies writes, as **Apply** is
pressed, nothing of the set is sent, no dialog opens and every value stays
staged. The message is `DEMO:PS2:SETPOINT: The channel is not connected;
nothing written (0 of 3 written)`, or the same with `The channel does not
accept writes`. A channel lost after the run began stops the run as above, with
`DEMO:PS2:SETPOINT: The channel is not connected; not sent (1 of 3 written)`.

If the same channel is staged more than once under one Apply (in two
embedded screens, say), it is written once when the values agree. When they
differ, nothing is written at all: the entries that disagree are marked in
red where they sit, and a message names the channel and the values
(`DEMO:PS1:SETPOINT: staged with different values (2 and 2.5); nothing
written`). In the viewer the message appears where the results of writes do.
Make the entries agree, or drop one with Escape, and apply again.

A value leaves staging only when its write was confirmed. **Cancel** in the
dialog keeps every value staged.

The dialog opens only when asked: set `confirmWrites` on the Apply node to
have every Apply confirmed.

### The Apply node shows its state

A node whose actions are all `apply_staged` or `clear_staged`

- is disabled, with the hover "nothing staged", while its scope holds no
  value;
- shows the number of staged values in its top right corner otherwise;
- is disabled while a run is writing its scope. A second press does nothing.
  Entries with nothing staged can still take a value meanwhile; it is not
  part of the running run.

It is also disabled, like every writing node, while writes are not accepted.

### Order in an action list

A list runs in the order it is written. `write_pv` actions before an
`apply_staged` are sent first, as one run; then the staged values; then the
`write_pv` actions after it, as another run. A staged run that stops, or a
declined dialog, holds back everything after it.

```json
[
  { "type": "write_pv", "pvName": "DEMO:MODE:ARM", "value": 1 },
  { "type": "apply_staged", "scope": "set" },
  { "type": "write_pv", "pvName": "DEMO:MODE:GO", "value": 1 }
]
```

A list with no `apply_staged` is unchanged: all its `write_pv` actions are
one run.

## A pause between writes: `wait`

A press that writes several channels can state a pause between two of them,
as an operator's script does between its steps:

```json
[
  { "type": "write_pv", "pvName": "DEMO:DRIVE:GRANT", "value": 0 },
  { "type": "wait", "seconds": 0.2 },
  { "type": "write_pv", "pvName": "DEMO:DRIVE:SET", "value": 25 }
]
```

- `seconds` is a number above 0 and at most 60. A list with a `wait` that
  says anything else is not read at all: the node runs none of its actions,
  so a press never writes without its pause.
- The writes are still one run: one dialog when one opens, one summary. The
  dialog marks the write that waits ("25 (after 0.2 s)").
- The pause counts from when the write before it resolved. A run that has
  stopped does not wait and sends nothing more.
- Waits between the same two writes add up. A `wait` before the first write
  of a run or after its last, and every `wait` on a screen with no write
  gate, is waited where it stands in the list.
- The screen's other multi-write runs wait their turn until the run is done,
  as behind any run.

## Saving and restoring a set of values: `save_values`, `restore_values`

A press can keep the present values of a set of channels, and another press
can write them back later:

```json
[
  {
    "id": "save-user",
    "type": "regular-button",
    "geometry": { "x": 20, "y": 20, "width": 120, "height": 32 },
    "props": {
      "label": "Save",
      "actions": [
        {
          "type": "save_values",
          "set": "${DEV}-user",
          "pvs": ["${DEV}:GAP:SET", "${DEV}:MODE:SET"]
        }
      ]
    }
  },
  {
    "id": "restore-user",
    "type": "regular-button",
    "geometry": { "x": 160, "y": 20, "width": 120, "height": 32 },
    "props": {
      "label": "Restore",
      "confirmTitle": "Restore the saved values of ${DEV}?",
      "actions": [
        {
          "type": "restore_values",
          "set": "${DEV}-user",
          "pvs": ["${DEV}:GAP:SET", "${DEV}:MODE:SET"]
        }
      ]
    }
  }
]
```

- `set` is the name the values are kept under, `pvs` the channels. Macros
  are substituted in both, so the instances of an embedded screen keep their
  sets apart by a macro in the name.
- **Where the set lives.** With the viewer's host, not with the screen and
  not in the browser: it is still there when the screen is closed, and a set
  saved on one console is what a restore on another writes. A save replaces
  what the name held.
- **Save** reads each channel's present value (it need not be shown on the
  screen) and writes nothing to the machine. If one channel has no value,
  nothing is saved and the summary names the channel.
- **Restore** writes the saved values to the channels of its own `pvs` list,
  in that order, as one run. It always opens the dialog, which shows each
  channel's present value beside the saved one, and it stops at the first
  write that is not confirmed, as an Apply does. If nothing is saved under
  the name, or a listed channel has no saved value, nothing is written. If a
  listed channel is not connected or denies writes at the press, nothing is
  written and no dialog opens.
- The store only holds values. A restore writes the channels the screen
  lists and no other, whatever the stored set names.
- In an action list a `restore_values` is a run of its own, like an
  `apply_staged`: `write_pv` actions before it are sent first, those after it
  afterwards, and a restore that stops or is declined holds them back.
- A node with a `restore_values` is disabled, like every writing node, while
  writes are not accepted.

### What the host provides

The viewer keeps value sets only where its `config.json` names the route:

```json
{ "valueSets": { "path": "value-sets" } }
```

Without it both actions answer "Saved values are not available here". The
route, relative to the viewer:

| Request           | Body               | Answer                                                          |
| ----------------- | ------------------ | --------------------------------------------------------------- |
| `GET <path>/<id>` |                    | `200` `{ "id", "name", "values", "updated"? }`; `404` when none |
| `PUT <path>/<id>` | `{ name, values }` | the stored set: `201` when created, `200` when replaced         |

- `values` maps a channel name to the number or string saved for it.
- `<id>` matches `^[a-z0-9-]{1,64}$`; the viewer derives it from the name.
- The stored `name` is returned unchanged: the viewer refuses a set whose
  name is not the one it asked for.
- A `PUT` replaces the whole set.
- An error answers with a JSON body `{ "detail": "<one sentence>" }`, which
  the viewer shows.
- The host keeps one store per control target: values saved against one
  target are never served for another.

## Queueing a plan: `queue_plan`

A sequence too long for an action list (many ordered writes, waits, reads
that feed writes) is a plan. A press can ask the plan queue to take one:

```json
{
  "id": "user-mode",
  "type": "regular-button",
  "geometry": { "x": 20, "y": 70, "width": 160, "height": 32 },
  "props": {
    "label": "Load user mode",
    "confirmText": "The plan sets every supply of ${DEV} to its user value.",
    "actions": [
      {
        "type": "queue_plan",
        "plan": "load_mode",
        "args": { "device": "${DEV}", "mode": "user", "steps": 12 }
      }
    ]
  }
}
```

- `plan` is the plan's name in the queue's catalogue; `args` its arguments by
  name (any JSON values; absent: none). Macros are substituted in the name
  and in every string argument.
- **It goes the way of a write.** The node is disabled while writes are not
  accepted. The confirmation dialog opens under the rule for writes
  (`confirmWrites` on the node, the deployment's setting, the control
  session) and is worded by the same four props; it shows the plan and each
  argument. A dialog that is open when the control target or the write state
  changes closes and queues nothing.
- **The press only queues.** Whether and when the queue runs the plan is the
  queue's business, as for a plan queued from anywhere else. The summary
  says "queued: <plan>", or the queue's reason for not taking it. When the
  queue does not answer, the summary says that it is not known whether the
  plan was queued.
- In an action list a `queue_plan` keeps its place: `write_pv` actions before
  it are sent first, those after it afterwards, and a plan that was not
  queued holds them back.
- The viewer checks neither the plan's name nor its arguments: the queue
  does, and its refusal is what the operator reads.

### What the host provides

The viewer queues plans only where its `config.json` names the route:

```json
{ "plans": { "path": "plans/queue" } }
```

Without it the action answers "Plans cannot be queued from here". The route,
relative to the viewer, takes one request:

```
POST <path>
{
  "plan": "load_mode",
  "args": { "device": "DEV:4", "mode": "user", "steps": 12 },
  "origin": { "screen": "sr/overview", "rev": "r7" },
  "binding": "<the control target's binding>",
  "confirmed": true
}
```

| Field       | Meaning                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------ |
| `plan`      | The plan's name.                                                                                 |
| `args`      | Its arguments by name.                                                                           |
| `origin`    | The screen the press came from, as sent with every PV write.                                     |
| `binding`   | The control target the operator saw when the press was accepted (the PV connection's heartbeat). |
| `confirmed` | Present and `true` after the operator confirmed the dialog; absent when no dialog was asked for. |

- **Any 2xx**: the plan is in the queue. The body may carry
  `{ "detail": "<what was queued>" }`.
- **Any other status**: nothing was queued. The body says why, as
  `{ "detail": "<one sentence>" }` or `{ "detail": { "code", "detail" } }`;
  the viewer shows the sentence.
- The host enforces, whatever the viewer checked first: it refuses the
  request when `binding` is not its current control target, and when its
  write state does not accept a write from this page, exactly as it refuses
  a PV write (under a state that asks first, a request without
  `confirmed: true` is refused).
- The host validates the plan's name and its arguments, and queues the plan
  as given in the request: it does not read or change a draft that someone
  is editing elsewhere.
- One request queues one plan or nothing. It does not start the queue.

## Dropping a scope: `clear_staged`

```json
{ "type": "clear_staged", "scope": "set" }
```

Drops every value staged in the scope. Nothing is written.

## Where a scope reaches

A scope belongs to one screen instance and the screens embedded below it.

- An Apply (or Clear) on a screen acts on the values staged on that screen
  and in every screen it embeds, at any depth.
- An Apply inside an embedded screen acts on that instance only: not on the
  screen embedding it, and not on another instance beside it, even when they
  use the same scope name.

So one Apply on a view writes all its embedded rows, and an Apply inside one
embedded card writes only that card. The count on the node follows the same
rule. A scope does not reach another tile or window.

Macros are substituted in a scope name, as in any string of a screen.

## When the screen refuses a write

Some writes stop in the viewer, before a dialog opens. Nothing is written and
nothing is staged.

- **A value outside the entry's limits.** A text entry on a numeric channel
  can have limits: the ones the screen states (`minValue` and `maxValue`,
  both needed), or the channel's own display limits (`limitsFromPV: true`).
  **Enter** on a number outside them writes and stages nothing, and the
  field says why, for example **Out of range: 0 to 50**. The field keeps the
  typed text so that you can correct it. The reason is drawn as a hover
  label is: above the screen, wrapped, in the label's colours, beside the
  field where it covers no other control, if the screen has such a place.
  It goes when you change the text or leave the field. On a numeric channel a
  text that is not a number is refused the same way (**Not a number**, or
  **Enter a number** for an empty one), and on a channel of named states a
  text that is neither the label nor the number of a state (**Not a state of
  this channel**, or **Enter a state**). A text channel takes the text as
  typed. Both
  limits are allowed values. Equal limits mean no check, and an entry on a
  channel of named states, a text channel or a local channel (`loc://`,
  `formula://`) is not checked. Integer and floating-point channels are
  checked alike; caQtDM does not check integer ones, so in a converted screen an
  integer value that caQtDM would write is refused here
  ([ND-28](named-differences.md#nd-28)).
- **A widget the screen keeps from writing.** A node with
  `writesBlockedReason` refuses every write with that sentence, on every
  channel, local ones included. The widget is inert and its hover gives the
  sentence; it is checked first, so no password is asked for. A control that
  switches a tab is the exception: it still switches it and writes nothing
  (see below). The widget's actions that write (`write_pv`, `apply_staged`,
  `restore_values`, `queue_plan`) are inert with the same sentence. A screen
  converter sets it on a widget it cannot let write safely.
- **A channel that is not connected.** The viewer refuses every new write to a
  machine channel that is lost or has never connected, from a control and from
  an action alike. Nothing is sent, then or when the channel comes back, and no
  dialog opens. A control on such a channel shows the disconnected cue. A
  control whose own channel is connected, or that has none, and whose actions
  write to a lost one keeps its look; a press shows a message that names the
  channel and says `The channel is not connected; nothing written`. If the node
  has a write password, it is asked for first. A channel lost while the dialog is open is
  refused at the confirm. A local channel (`loc://`) stays writable, but before
  anything has written it only a button, a control on one bit or an action
  writes to it.
  One write still goes to a lost channel: the release of a momentary button
  whose press was sent before the channel was lost, so that the press value
  does not stay. It is not sent when the channel denied writes when it last
  reported, nor by a control on one bit of a word, because the rest of the word
  is not known. A release is not sent either to a connected channel that denies
  writes by then, nor while the viewer itself has no connection to the
  server; the message then says that 1 of 2 values was written. Nor is a
  release on one bit sent, on a connected channel too, when the channel changed
  during the hold so that the release would give no state. In these cases the
  press value stays until someone writes the channel again.
- **A channel whose kind of value the control does not write.** The control is
  inert, drawn as a control the screen disables, and its hover says why. A
  control that writes one value says **Writes nothing: the channel does not
  hold a single value** on an array, a table or an image, and **Writes nothing:
  the kind of value the channel holds is not known** where the source does not
  state the kind. A slider, scrollbar, spin box or digit wheel says **Writes
  nothing: the channel does not hold a number** on a text channel or a channel
  of named states; so does a toggle or check box that states no values of its
  own on a text channel. A push button whose press has no value for its channel
  says **Writes nothing: a press has no value its channel takes**. A control
  that switches a tab still switches it, and writes nothing.
- **A value that is no state of its channel.** To a channel of named states only
  its states are written: the number of a state it lists, or the label of one. A
  control whose next write would be another value is inert, drawn as a control
  the screen disables, with the hover **The value to write is not a state of the
  channel**. So a toggle, a check box or a push button with no press value,
  which writes 1, writes nothing to a channel with one state. A press and its
  release go together: if either is no state, neither is sent. This is checked
  again when the press is sent, which may be after it waited for other writes.
  A radio group or a drop-down whose screen states more items than the channel
  has states stays live for those that are states, and choosing another shows a
  message; it is inert when none is. An action (`write_pv`) that writes such a
  value shows the message. The viewer checks before it asks and again just
  before it sends.
- **A channel of named states that lists none.** No number or text is known to
  be a state of such a channel, so nothing is written to it, by a control or by
  an action (`write_pv`). The control is inert, drawn as a control the screen
  disables, with the hover **The channel has no states to choose**; a slider,
  scrollbar, spin box, digit wheel or control on one bit keeps its own reason.
  An action shows the reason in a message that names the channel. The viewer
  checks again just before it sends, so nothing is sent either when the channel
  loses its states while a dialog is open. The one exception is the release of a
  momentary button that writes a whole value, when its press was sent before the
  channel lost its states: it is sent, so that the press value does not stay. A
  button on one bit gets no release there: the bit stays as the press set it,
  and the message says that 1 of 2 values was written. In EPICS such a channel
  is an `mbbo` or `mbbi` record that has state values (`ZRVL`, `ONVL`, …) and no
  state names. A channel whose states could not be read looks the same. To write
  to the record, give it state names (`ZRST`, `ONST`, …).
- **A control on one bit (`bit`).** On a channel of named states it writes the
  number with its bit changed only when that is the number of one of the states.
  Else it is inert, drawn as a control the screen disables, with the hover
  **With this bit changed the value is no state of the channel, so it is not
  written**. A press is refused too when its release would give no state. A
  boolean button, check box or slide button converted from Phoebus acts on
  bit 0 unless its file names another: on a two-state record (`Off`, `On`) it
  writes 1 at `Off` and 0 at `On`, and with bit 1 it writes nothing. On every
  channel, a control on one bit is also inert when the channel holds text
  (**Writes nothing: the channel holds text, which has no bits**), when it holds
  no 32-bit whole number (**The current value is not known, so one bit of it
  cannot be set**), and when its `bit` is not a valid bit (**The bit this control sets is
  not a whole number from 0 to 31**).
- **A channel that changed after the click.** A dialog, a password prompt, a
  pause or an Apply can lie between the click and the send, and the channel can
  be another one by then: its server started again with another record. The
  viewer reads the kind of the channel and its states again just before it
  sends. When the channel holds another kind of value, nothing is sent: **The
  channel holds another kind of value than when the write was asked for, so it
  is not sent**. On a channel of named states, nothing is sent either when the
  value no longer names the state it named: **The state this write was asked for
  is no longer that state of the channel, so it is not sent**. A write stated by
  the state's label follows the label to its new number. The release of a
  momentary button goes out to a renamed state, so that the press value does
  not stay. When the channel lists no states by then, the release of a button
  that writes a whole value goes out as well, the one value written to such a
  channel; the release of a button on one bit does not. When the channel lists
  states and the release's value is none of them, it is not sent: the press
  value stays, and the message says that 1 of 2 values was written. The entry's
  limits and the text typed are judged once, on Enter.
- **A toggle button whose state is not known.** A toggle button with a separate
  `readbackPV` is inert while that channel is not connected, a `formula://` one
  without an answer included: which value a click would write depends on the
  state it shows. It shows the disconnected cue, and its hover says **The
  current state is not known, so it cannot be switched**. A local readback
  (`loc://`) that nothing has written yet shows off, and the button writes.
  A toggle button that states no `readbackPV` always shows off, so each click
  writes 1; it does not read its state from the channel it writes. On one bit
  it writes the opposite of that bit in the channel it writes.
- **A channel that denies writes.** A control whose channel the server
  serves `writable: false` writes nothing. It shows the not-allowed cursor,
  its hover says **The channel does not accept writes**, and it is drawn as a
  control the screen disables (the read-only frame on a converted caQtDM
  control; [ND-115](named-differences.md#nd-115)). It changes back as soon as
  the channel accepts writes again. A control that switches a tab is the
  exception: it still switches, unframed (see below).
- **A control whose `enabled` rule has no answer.** A control that writes
  or acts, with a rule on `enabled`, is inert until that rule has a current
  answer that says enabled: before the first answer, while the formula
  service is silent, unreachable or failing, when an answer carries no
  value, and again when a rule that had answered loses its service. It
  writes nothing and runs no action; a tab sender does not switch. It shows
  the disconnected cue, and its hover says why (**waiting for an
  answer from the formula service**, **no answer from the formula
  service**, or the error). caQtDM lets a message button whose disable
  channel is lost write ([ND-118](named-differences.md#nd-118)). A rule on
  `visible` is described in the next item. A rule on any other property does
  not make the control inert. Without an answer the property keeps its
  authored value, except a colour: once the answer fails, carries no value or
  is more than 3 s late, the colour is not the authored one, which may be the
  colour of a good state. A fill, line or background then takes the viewer's
  no-state colour, and a text colour the theme's text colour.
- **A control under a `visible` rule that has no answer.** The rule can be
  on the control itself or on any container above it (in a converted caQtDM
  screen it is usually the frame or include around the controls). While the
  rule has no answer, the control is not drawn, so it cannot be used and
  writes nothing. The widget or container with the rule is drawn as a dashed
  outline only, with nothing inside it, and its hover says **shown or hidden
  by a rule with no answer** and why
  ([ND-106](named-differences.md#nd-106)). This is the same for a widget
  that only shows a value and for a container, on a screen from any source.
  While the screen waits for the first answer, for up to 3 s, the outline is
  not drawn either. An answer of true draws the widget and makes its
  controls operable, an answer of false hides it, and when the answer is
  lost the outline comes back. A widget already hidden by its own
  `visible: false` or by another rule that has answered stays hidden, with
  no outline.
- **A tab switch still happens.** A radio group, dropdown or button that
  switches the shown tab of a container on its screen switches it even when
  its own write is refused, declined in the dialog, or off, or its channel
  denies writes ([ND-117](named-differences.md#nd-117)). With writes off,
  with a `writesBlockedReason`, or on a channel that denies writes, it does
  not try to write and shows no message, as a plain control inert for the
  same reason. Such a control is not
  announced as disabled: its hover says why it does not write and that it
  only switches the page. See
  [Tabs inside a screen](pages.md#tabs-inside-a-screen).

## When the write path fails

The write backend can fail outright on a write: a fault, not a refusal. This
applies to every write, with or without a dialog or staging.

- The write's outcome is unknown, and the viewer shows a message for it.
- In a run of several writes, the ones answered before the fault keep their
  outcomes, and the message counts them ("(k of n written)").
- Nothing more of the run is sent, the release of a momentary button
  included.
