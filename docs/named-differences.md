---
icon: lucide/git-compare
---

# Differences from caQtDM

A screen converted from caQtDM runs in the viewer as close to caQtDM as the
browser and the Screen IR allow. Where it cannot, or where following caQtDM
would be unsafe, the difference is named here, once, with an id such as
**ND-28**. The converter's warnings, the hover of a widget the converter
made read-only, the converter's README and the other pages of these docs cite
the same ids, so an id you meet anywhere leads to its entry on this page.

Each entry says what caQtDM does and what CANOPY does. Most differences write
less: CANOPY writes nothing where caQtDM writes something, and the widget's
hover says why. Five write where caQtDM does not: an `O`-prefixed octal text
on a floating-point channel ([ND-1](#nd-1)), a digit wheel on a
single-element character channel ([ND-3](#nd-3)), the keyboard on byte
cells and on message buttons without a release message ([ND-7](#nd-7)), a byte
cell on an enum channel ([ND-6](#nd-6)), and the release message of a button
whose channel was lost while it was held ([ND-105](#nd-105)).

Not every gap has an id. A widget that writes nothing **because caQtDM writes
nothing there either** is not a difference; those are listed at the end, under
[Writes nothing, as in caQtDM](#writes-nothing-as-in-caqtdm).

## Typed values and number formats

### ND-1 · Octal and hex entry on a floating-point channel {#nd-1}

- **caQtDM:** on a floating-point or soft channel, reads the whole text the
  floating-point way. An `O`-prefixed octal text is refused and a value from
  2^31 to 2^32−1 is written unsigned. The limits are checked on a
  floating-point channel, not on a soft one.
- **CANOPY:** an entry in octal or hex format reads its text by the integer
  rules on every numeric channel: the `O` prefix is read, and a value from
  2^31 to 2^32−1 is written as the negative 32-bit word. An entry in any other
  format sends the number as typed, as caQtDM does on such a channel.

### ND-2 · Hex and octal display on a double channel {#nd-2}

- **caQtDM:** shows and writes back a double channel's value as a 64-bit
  word, which can write back about 1.8e19.
- **CANOPY:** uses a 32-bit word.

### ND-3 · Digit wheel on integer and character channels {#nd-3}

- **caQtDM:** rounds a wheel step on a long channel to the nearest integer,
  keeps the low 16 bits on a short one, and disables the wheel on a
  single-element character channel.
- **CANOPY:** sends the number; over Channel Access CANOPY's EPICS backend cuts
  off its fraction for an integer channel. A wheel on a single-element
  character channel writes.

### ND-4 · A toggle's integer value on a short channel {#nd-4}

- **caQtDM:** truncates the toggle's on or off value to 16 bits.
- **CANOPY:** sends the number as stated.

### ND-5 · Message text on a scalar channel {#nd-5}

- **caQtDM:** reads a message button's text by the channel's type: an integer
  prefix, or 0 without one, on an integer channel, and a floating-point number
  on a double channel, where any other text writes nothing. On a character
  channel, text that reads as a number is written as that number, and hex
  digits without `0x` (`ADD`) write nothing. Any other text is written there one
  character per element on an array, and as the code of its first character on
  a single element (caqtdm_lib.cpp:7979-8016, 9986-10059).
- **CANOPY:** writes number text as a number and nothing else on a numeric
  channel. On a connected channel whose kind of value is not known it writes
  nothing. A local channel (`loc://`) that nothing has written yet is the one
  exception: there number text is written as a number, a blank or number-like
  text (`12abc`) writes nothing, and other text is written as it is. A button
  whose press so writes nothing is inert and carries the read-only frame
  ([ND-105](#nd-105)).

### ND-120 · A press or release message that is no state {#nd-120}

- **caQtDM:** sends a message button's press message and its release message
  each on its own (caqtdm_lib.cpp:7990-8016, 9928-9981). On an enum channel a
  press message that names a state is therefore written also when the release
  message names none. This is read from caQtDM's source, not observed in a
  running caQtDM.
- **CANOPY:** writes neither message when one of them is no state of the enum
  channel. The button is read-only, with the hover **The value to write is not a
  state of the channel**. A button that writes one bit follows the same rule and
  has its own hover (see
  [Confirmed and staged writes](confirmed-and-staged-writes.md#when-the-screen-refuses-a-write)).

### ND-6 · The byte controller's word {#nd-6}

- **caQtDM:** changes the bit in the channel's value as a 64-bit integer (on
  Linux and macOS) and writes it as a double or a 32-bit integer by the
  channel's type (caqtdm_lib.cpp:8022-8040). To an enum channel it sends an
  empty text over Channel Access, not the word (epicsSubs.c:1041-1048). A
  `bo` with both labels, or an `mbbo` with all 16, refuses it. Any other goes to
  its first state without a label, whichever bit was clicked: state 3 where 0 to
  2 have labels. This was measured on a soft IOC (EPICS base 7.0.10) with the
  same put, not observed in a running caQtDM.
- **CANOPY:** writes the word in the readback's own sign, and the cell of
  bit 31 writes the signed 32-bit word, both as caQtDM does. A value that does
  not fit in 32 bits, which only a floating-point channel can hold, is not
  changed: the cell writes nothing. On an enum channel a cell writes the number
  with its bit changed only when that is the number of a state; else it is
  read-only, and its hover says why.

### ND-7 · Keyboard writes on byte cells and message buttons {#nd-7}

- **caQtDM:** a byte controller's cells and a press-message button write
  nothing from the keyboard.
- **CANOPY:** **Enter** and **Space** on a byte cell (bit 31 included) or a
  press-message button write, as on any other viewer button. A button that has
  a release message too writes from the pointer only, as in caQtDM.

### ND-17 · An integer beyond a short or character field {#nd-17}

- **caQtDM:** casts a value typed for a short channel to 16 bits before it
  writes, and one typed in a table cell of a character array to 8 bits
  (caqtdm_lib.cpp:10149-10153). A text entry on a character channel sends
  the number as it is.
- **CANOPY:** sends the value. Over Channel Access CANOPY's EPICS backend
  refuses one beyond the channel's type (a character takes 0 to 255), and
  nothing is written.

### ND-28 · Limits on integer channels {#nd-28}

- **caQtDM:** checks a text entry's limits only on floating-point channels, and
  on character channels unless its format is `string`; an out-of-range value
  on an integer channel is written.
- **CANOPY:** checks every numeric channel, integer ones too, and refuses the
  value (see
  [Confirmed and staged writes](confirmed-and-staged-writes.md#when-the-screen-refuses-a-write)).

### ND-44 · Signed or partly valid octal and hex text {#nd-44}

- **caQtDM:** on a floating-point or soft channel, wraps a negative octal or hex
  text to an unsigned word and refuses a text only partly valid in its base.
  On an integer channel it writes the negative number, and the valid start of
  a partly valid text. An entry in decimal format does the same there (`12abc`
  writes 12, a text with no number 0), reads `O17` as octal and writes 15, and
  writes `0xFFFFFFFF` as −1 (caqtdm_lib.cpp:9807-9828, 9955, 9977-9981).
- **CANOPY:** refuses a sign in octal or hex text, and a text only partly valid
  in any base. An entry in octal or hex format writes a typed value from 2^31
  to 2^32−1 as the negative 32-bit word, as caQtDM does on an integer channel.
  An entry in decimal format refuses `O17` and sends a number as typed:
  `0xFFFFFFFF` is sent as 4294967295, which the server refuses on a 32-bit
  integer channel.

### ND-45 · A dropped text {#nd-45}

- **caQtDM:** writes a text dropped on a text entry.
- **CANOPY:** writes nothing for a dropped text.

### ND-46 · A wheel step that ends outside the range {#nd-46}

- **caQtDM:** checks only the bound in the step's direction, so a step that
  ends outside the range is taken.
- **CANOPY:** refuses the step.

### ND-47 · Slider steps and writes {#nd-47}

- **caQtDM:** clamps trough and wheel steps to the channel's control limits,
  writes on every arrow-key press and every drag move, and under Qt 6 reads
  the wheel's delta unsigned.
- **CANOPY:** clamps trough and wheel steps to the control limits too, and
  writes nothing on such a step where the channel states none. An arrow key
  writes once, at key-up, and a drag once, on release. The wheel's delta is
  read signed.

### ND-48 · A Down or Left slider {#nd-48}

- **caQtDM:** steps an inverted slider the other way on the wheel.
- **CANOPY:** steps it the usual way; the converter warns.

### ND-49 · Toggle values that are not plain integers {#nd-49}

- **caQtDM:** on an integer channel, writes 0 for an on or off value that is
  not a 32-bit integer in decimal digits: a blank one, a text, `2.5`, `1.0`,
  `0x1` or `3000000000`. On a floating-point channel it writes the decimal
  number the value reads as (`1.0` is 1), and 0 for any other value. To a
  string or enum channel it sends the value's text (caqtdm_lib.cpp:7179-7213,
  epicsSubs.c:1041-1069). This is read from caQtDM's source, not observed in a
  running caQtDM.
- **CANOPY:** makes a toggle read-only on every channel when one of its values
  is blank or is a number not written as such an integer. A toggle with a text
  that is no number, such as a state label, writes neither of its values on a
  numeric channel: it is inert there, and its hover says why. On an enum channel
  a toggle with values of its own writes neither when one of them is no state,
  and its hover says why.

### ND-57 · A refused out-of-range value shows why {#nd-57}

- **caQtDM:** refuses a value outside a text entry's limits silently.
- **CANOPY:** refuses it too and shows the reason beside the field (see
  [Confirmed and staged writes](confirmed-and-staged-writes.md#when-the-screen-refuses-a-write)).

### ND-58 · Numeric inputs on text channels {#nd-58}

- **caQtDM:** disables a digit wheel (caNumeric, caApplyNumeric, caSpinbox) on
  a string or character channel (caqtdm_lib.cpp:6232-6236, 6262-6266,
  6290-6294). On an enum channel a digit wheel or a slider sends an empty text
  over Channel Access, not the number (epicsSubs.c:1041-1048). A text entry's
  format is decimal even on text and enum channels. On an enum channel it
  sends the typed text whether or not it names a state
  (caqtdm_lib.cpp:9938-9984), and the server reads it.
- **CANOPY:** a digit wheel and a slider are read-only on every channel that
  does not hold a number, and the hover says why. A text entry writes the text
  as typed on a text channel. On an enum channel it writes only the label or
  the number of a state; any other text is refused beside the field. An entry in
  octal or hex format writes no state at all and says so beside the field.

### ND-88 · A slider value in the truncated format {#nd-88}

- **caQtDM:** a slider showing its value in the `truncated` format cuts the
  fraction off (`"%d"` of the value as a whole number, caslider.cpp:926-927,
  946-947), so 4.7 reads 4.
- **CANOPY:** shows the value with no decimals, rounded, so 4.7 reads 5. The
  Screen IR's number formats have no truncating one.

## Read-only where caQtDM writes

### ND-15 · A byte cell on a channel the server makes read-only {#nd-15}

- **caQtDM:** never checks write access for a byte controller, so its cells
  look and act writable. On a Channel Access channel without write access the
  click still writes nothing: the plugin refuses it with a "no write access"
  message (epicsSubs.c:1033-1036).
- **CANOPY:** blocks a byte cell whose channel is served read-only.

### ND-26 · An apply wheel whose button is hidden {#nd-26}

- **caQtDM:** an apply-numeric control with a hidden apply button writes when
  another widget's signal calls its apply slot (`tests.ui`, the
  ApplyBySignal example).
- **CANOPY:** the signal connection is not carried, so the control is
  read-only and its hover says why.

### ND-69 · Writers behind a hide condition or connection that is not carried {#nd-69}

- **caQtDM:** shows and enables these writers while the condition allows it.
- **CANOPY:** makes the writers read-only and hides an include behind such a
  condition, as the converter cannot keep the hiding (for example
  `catextentry_19` in `tests.ui`, under a graphic caQtDM keeps on top until
  its hide signal). This includes a writer or an include that lies wholly under
  a widget or an include with such a condition: caQtDM lets no click through
  while that shows. A hide condition the converter carries as a visibility
  rule is not part of this: the writers it hides (the regex-hidden frames of
  `CameraExpert.ui`) show and write while the rule allows it, as in caQtDM.

### ND-73 · Channels of caQtDM plugins CANOPY has no counterpart for {#nd-73}

- **caQtDM:** reads the channels of its plugins, among them `modbus://`,
  `demo://`, `bsread://`, `opcua://`, `gps://` and five archives
  (`archiveCA://`, `archiveSF://`, `archivePRO://`, `archiveHTTP://`,
  `archiveHIPA://`). It writes to `modbus://`, `demo://`, `opcua://` and
  `gps://` channels. A `bsread://` write sets only an internal text or enum
  channel of the plugin, and a write to an archive does nothing
  (archiveCA_plugin.cpp:178-181, the same in the other four). A name with any
  other prefix, `http://` for example, finds no plugin.
- **CANOPY:** keeps the address as written and nothing serves it, so a reader
  shows no value and a writer is read-only. An `environment://` writer is not
  part of this: caQtDM writes nothing to it either. A caCalc over such a
  channel is a formula over the address as written; the Formula Engine
  refuses a binding that is not a PV name, so the calc's node shows no value.

### ND-84 · A message button whose disabling soft channel is not carried {#nd-84}

- **caQtDM:** writes unless the soft channel named by the button's
  `disableChannel` disables it.
- **CANOPY:** where the converter does not carry that soft channel (a calc under
  [ND-36](#nd-36) or [ND-37](#nd-37), for example), the button is read-only and
  its hover says why. A soft channel it carries disables the button as in
  caQtDM.

### ND-118 · A message button whose disable channel has no answer {#nd-118}

- **caQtDM:** a caMessageButton starts enabled and writable
  (camessagebutton.cpp:36), and only a value of its connected disable channel
  enables or disables it. When that channel is lost or never connects, the
  button turns white and keeps its last enabled state. Its write access is
  that of whichever of its two channels updated last, so the next update of
  its own channel lets it write again (caqtdm_lib.cpp:6797-6820, 7982-7988).
  This is read from caQtDM's source, not observed in a running caQtDM.
- **CANOPY:** the converter carries the disable channel as a rule on
  `enabled`. While the rule has no answer, before the first one or after the
  channel is lost, the button stays inert: it writes nothing and switches no
  page, whatever its own channel does. It shows the disconnected cue, and its
  hover says why (see
  [Confirmed and staged writes](confirmed-and-staged-writes.md#when-the-screen-refuses-a-write)).

### ND-85 · A digit wheel that shifts its digit with the value {#nd-85}

- **caQtDM:** with `autoDigitShift` set, moves the stepped digit as the value
  grows or shrinks, and writes.
- **CANOPY:** the digit wheel cannot move its stepped digit, so the control is
  read-only and its hover says why.

### ND-86 · A slider with no positive step {#nd-86}

- **caQtDM:** a slider whose `incrementValue` is 0 or less still writes.
- **CANOPY:** a step of 0 or less cannot be stated, so the slider is read-only
  and its hover says why.

### ND-89 · A press on the slider trough past the end ticks {#nd-89}

- **caQtDM:** a press on a scaled slider's trough outside the handle steps
  the value by the slider's increment (caslider.cpp:482-541, 585-604), also on
  the part of the trough that runs past the end ticks.
- **CANOPY:** a press on that part writes nothing, because the slider's press
  area is as long as its scale. Presses on the scale write as in caQtDM.

## Waveform tables

### ND-8 · A CSV paste {#nd-8}

- **caQtDM:** rebuilds every pasted cell's write from the same cached value,
  and writes 0 for an empty cell of an integer array.
- **CANOPY:** writes the whole paste as one array, each cell built from the
  value shown at send. A paste whose reading differs between the field types
  the shown array allows writes nothing.

### ND-9 · Cell text the table does not admit {#nd-9}

- **caQtDM:** on an integer or character array reads a text as its numeric
  start, or 0, where a floating-point array refuses it.
- **CANOPY:** writes nothing for such text, nor for a leading blank or `+`, an
  `O` octal prefix, a sign in a hex or octal table, or an integer of 2^31 or
  more. An array the server cut or that holds NaN or infinity is refused, and
  fraction or exponent text on an all-integer array writes nothing.

### ND-10 · Integer or double, decided from the data {#nd-10}

- **caQtDM:** reads a cell as integer or double, and rounds it, by the
  array's field type.
- **CANOPY:** knows a character array, but no other field type. It reads a cell
  as an integer where every value the array holds is whole, whatever the
  channel's precision. It draws the values as integers where they are all
  whole and the precision is 0 or not stated, and else as doubles. A vector
  caCalc's array (a table carrying its element channels) is drawn as doubles,
  as caQtDM stores it (mutexKnobData.cpp:323-332).

### ND-11 · Filtered or text-format tables {#nd-11}

- **caQtDM:** writes a table on a channel with an EPICS JSON filter, and a
  table in `string` format, where it writes the first character's code on a
  character array and reads the text as decimal on other arrays.
- **CANOPY:** makes both read-only; the array shown is not the array a write
  would replace. The table carries the read-only frame; a lost one carries
  the lost cue alone. A suffix that is empty or holds only caQtDM's own
  `caqtdm_monitor` key is no filter: the table stays writable.

### ND-18 · A one-element array {#nd-18}

- **caQtDM:** writes the cell of a one-element array.
- **CANOPY:** receives a one-element array as a single value, so its table
  writes nothing.

### ND-19 · Character arrays shown 0 to 255 {#nd-19}

- **caQtDM:** shows a signed character element's negative value.
- **CANOPY:** shows 0 to 255, as it cannot tell signed from unsigned
  characters. A write stores the same byte.

### ND-20 · Tables that do not open on a double-click {#nd-20}

- **caQtDM:** opens a cell only on a double-click, still writes a paste, and a
  double-click arms the cell for **F2** or typing.
- **CANOPY:** a table whose edit triggers lack the double-click
  (`NoEditTriggers` included) is read-only: no edit and no paste.

### ND-21 · `pva://` tables {#nd-21}

- **caQtDM:** writes byte, short, int, float and double arrays of a PV Access
  channel, and shows a byte array in `string` format as characters.
- **CANOPY:** makes a `pva://` table read-only, and shows such a byte array as
  numbers.

### ND-22 · The CSV separator {#nd-22}

- **caQtDM:** reads the separator from `CAQTDM_CSV_SEPARATOR`.
- **CANOPY:** always uses `,`, so at a site that uses `;` a paste writes
  nothing.

### ND-23 · A user-defined cell format {#nd-23}

- **caQtDM:** formats the cells with the table's `user_defined_format`.
- **CANOPY:** shows them in decimal; the converter warns.

### ND-24 · One header on a table that adapts its size {#nd-24}

- **caQtDM:** uses the single header string it is given.
- **CANOPY:** numbers the rows or columns instead; the converter warns.

### ND-25 · Row and column offsets {#nd-25}

- **caQtDM:** numbers rows and columns from the table's horizontal and
  vertical offset.
- **CANOPY:** numbers them from 1; the converter warns.

## Images, cameras and waterfalls

### ND-12 · Region-of-interest lists and scan drags {#nd-12}

- **caQtDM:** cuts a camera's list to its first four channels when none of them
  is blank. It writes the region to the raw names of any other list that has as
  many entries as the write type needs, four, or two for a point, and to those
  of a scan image. These reach a channel only when another widget happens to
  read it. With any other number of entries it writes nothing and posts a
  message (caqtdm_lib.cpp:1962, 11186-11198).
- **CANOPY:** such a camera and every scan-image drag write nothing, and the
  hover says why. A point camera with a two-entry list writes nothing either.
  A camera that does not write draws no selection box or write marker.

### ND-13 · Region values and a press without a drag {#nd-13}

- **caQtDM:** truncates the region's values toward an integer channel, and a
  press without a drag writes the press point with the previous drag's
  corner.
- **CANOPY:** sends the values as numbers with fractions; a press without a
  drag writes nothing.

### ND-119 · A region with no width or no height {#nd-119}

- **caQtDM:** where the write type is `xyUpleft_xyLowright`, writes 0 to all
  four channels for a drag with no width or no height
  (caqtdm_lib.cpp:11144-11165).
- **CANOPY:** writes nothing for such a drag, neither while it moves nor on
  release. A drag that had a size and ends without one leaves the last region
  it wrote on the channels, and the marker shows that one. The other write
  types write their values for such a drag, as caQtDM does.

### ND-14 · A region written as one {#nd-14}

- **caQtDM:** writes each region channel on its own and checks no access first.
  On Channel Access the plugin refuses each channel without write access
  (epicsSubs.c:1033-1036), so the others are still written.
- **CANOPY:** writes the region in one go, with one confirmation, and blocks
  it when any of its channels is disconnected or served read-only.

### ND-16 · How images and waterfalls are drawn {#nd-16}

- **caQtDM:** draws a short frame partly; clears a disconnected camera to
  white; draws a demo curve in a waterfall until data arrives; reloads a scan
  image from its MDA file and serves its save-data channels; offers a
  camera's colour-map and zoom boxes (with the compressed encodings), its
  colour-mode and packing override channels and its average channels.
- **CANOPY:** shows a short frame with the invalid cue; clears a disconnected
  camera or scan image to white, with the disconnected cue
  ([ND-62](#nd-62)); a lost level or region channel
  affects only its part; a waterfall draws nothing until its first array. The
  rest is not carried, and the converter warns for each.

### ND-55 · A region drag on a confirm-every-write deployment {#nd-55}

- **caQtDM:** writes the region as the drag moves.
- **CANOPY:** writes as the drag moves too, unless the deployment confirms
  every write: then the drag writes once, on release, after one confirmation.

### ND-62 · A disconnected image {#nd-62}

- **caQtDM:** clears an image or a camera to a white box when its channel
  disconnects (caqtdm_lib.cpp:6531-6533, 6746-6748). A scan image and a
  waterfall keep what they last drew (caqtdm_lib.cpp:6474-6477, 6792-6794).
- **CANOPY:** clears an image, a camera and a scan image to white; a waterfall
  keeps its rows. Each draws the disconnected cue, as every other channel
  widget does.

## Calcs and soft channels

### ND-35 · A lost calc input {#nd-35}

- **caQtDM:** computes on with 0 for a disconnected input.
- **CANOPY:** a calc with a lost input has no current result, before its first
  answer as after it: its initial value is not shown in its place. Its readers
  show the disconnected cue, a visibility calc draws the widget as an outline only
  ([ND-106](#nd-106)), an image calc clears its picture to white (caQtDM clears
  a caImage whose channel is lost the same way), and a writer under such a
  calc stays inert until it answers again.

### ND-36 · Calcs that hold a macro {#nd-36}

- **caQtDM:** fills in the macro when the screen opens and computes the calc.
  Opened without that macro, the calc fails on its first evaluation and the
  caCalc keeps its initial value, 0 unless set (caqtdm_lib.cpp:1622-1626,
  5267-5274).
- **CANOPY:** a calc whose formula holds a macro the converter cannot fill in
  is not carried, as nothing is expanded into a formula while the screen
  runs; the converter warns. The caCalc is drawn as its empty light-grey
  label box with no number (cacalc.cpp:32-50), the reason in its hover.

### ND-37 · Calc forms that are not carried {#nd-37}

- **caQtDM:** evaluates `%/regex/` string matches beyond plain words
  ([ND-103](#nd-103)), the bitwise `&` and `|` on any numbers, `ATAN2`,
  the functions of its calc library and calcs with empty operands.
- **CANOPY:** carries the operators and the functions the formula service and
  the viewer share. A bitwise `&` or `|` is carried only where each operand is
  a comparison or a logical result. A calc outside them is not carried, each
  with its warning.
  A tab container switched by a calc that is not converted opens where
  caQtDM opens it (on the calc's initial value for first and any change, on
  its `.ui` page for rise and fall) and does not follow the calc afterwards;
  a stack's other pages stay read-only.

### ND-38 · A calc reading another calc {#nd-38}

- **caQtDM:** starts from the other calc's initial value.
- **CANOPY:** composes the other calc's formula into its own, so it has no
  answer, and the writers it guards stay inert, until the inputs deliver. A
  counter (a calc that reads its own value) is not composed: the reader takes
  its channel.

### ND-39 · A Python calc that catches its error {#nd-39}

- **caQtDM:** `tests.ui`'s `2 * a / b` returns NaN when `b` is 0.
- **CANOPY:** the converted formula gives no answer.

### ND-59 · Soft channels do not cross files {#nd-59}

- **caQtDM:** shares a calc's soft channel with the whole window, embedded
  screens included.
- **CANOPY:** a reader in an embedding or embedded screen that names it bare
  reads an ordinary channel of that name. One file cannot tell, so the
  converter does not warn.

### ND-60 · A computed calc is read-only {#nd-60}

- **caQtDM:** lets widgets write the variable of any caCalc: one computed from
  channels, one that follows another widget's channel, and one that counts
  itself.
- **CANOPY:** every such calc is a computed channel (`formula://`), so the
  widgets that would write it are read-only. A page button that writes it still
  switches its page: it stays live, and its hover says it only switches the
  page and writes nothing.

### ND-61 · The hover of a calc that holds a macro {#nd-61}

- **caQtDM:** names the channel after the calc's variable.
- **CANOPY:** shows the formula's generated name where the variable holds a
  macro.

### ND-66 · `internal://` channels {#nd-66}

- **caQtDM:** a soft-value generator serves `internal://` channels and can
  change their value.
- **CANOPY:** the channel is a local channel holding the generator's initial
  value. A changing value, an array, a field of it and a name no generator on
  the screen defines are not carried, each warned.

### ND-76 · A vector calc read by anything but a soft table or a plot curve {#nd-76}

- **caQtDM:** shows the array of a vector calc in any reader.
- **CANOPY:** a soft waveform table and a cartesian plot curve, on its X or
  its Y channel, show it. Any other reader (a text readout or entry, a bar,
  a gauge, a slider, a strip, waterfall or other plot) shows no value, and
  the converter warns.

### ND-77 · A scalar calc reading a vector calc {#nd-77}

- **caQtDM:** reads the vector calc's variable as an operand.
- **CANOPY:** the operand reads no value, and the converter does not warn.

### ND-90 · A counter on a tab page that is not shown {#nd-90}

- **caQtDM:** does not update a soft channel whose widget is hidden, unless a
  strip or waterfall plot reads it or its caCalc's `eventSignal` is not
  `Never` (mutexKnobData.cpp:723-732). A counter on a tab page that is not
  shown pauses.
- **CANOPY:** a counter on a tab page of the screen keeps counting while the
  page is not shown, and shows the later value when the page opens, because a
  screen's calcs run whether or not a widget reading them is drawn. A counter
  in an embedded screen that is not shown pauses, as in caQtDM.

### ND-91 · The period of a counter {#nd-91}

- **caQtDM:** updates a soft channel on its update timer once 400 ms have
  passed (mutexKnobData.cpp:682-715), so a counter steps every 400 to 500 ms.
  A `maxdisplayrate` of N in the suffix of the calc's variable makes that
  2000/N ms.
- **CANOPY:** steps a counter every 400 ms from the moment the screen opens, or
  every 2000/N ms, 100 ms at the least, so it runs slightly faster. The period
  does not depend on an update timer's tick.

### ND-103 · A visibility calc that matches text {#nd-103}

- **caQtDM:** shows a widget whose visibility calc `%/WORD|WORD/` matches
  channel A's text (caqtdm_lib.cpp:4995-5061). Built with Qt 5 the whole text
  must match; built with Qt 6 the pattern is searched, so a text that only
  contains a word matches. Both match case by case. For an enum index outside
  the channel's states, it matches against all the state strings at once.
- **CANOPY:** carries a pattern of plain words as an exact comparison of
  channel A's text with each word, case-sensitive and untrimmed: the same as
  caQtDM built with Qt 5. Where caQtDM built with Qt 6 shows the widget for a
  text that only contains a word, and for an enum index outside the states,
  CANOPY hides it. A pattern beyond plain words is not carried, and a writer
  under it stays read-only; the converter warns.

### ND-106 · A visibility calc without an answer {#nd-106}

- **caQtDM:** keeps the widget drawn. A caLabel whose visibility channel is
  not connected stays where it was, its colours set to white
  (caqtdm_lib.cpp:5520-5543, 209-211; calabel.cpp:114-117), so two exclusive
  labels can stand over each other. A caFrame applies its visibility on every
  update, connected or not (caqtdm_lib.cpp:5662-5666).
- **CANOPY:** draws the widget as an outline only, a dashed black line on a
  white band that stands out on any backdrop and is not the cue of a lost
  channel, with the reason on hover. Widgets of one parent on nearly the same
  box, such as alternatives each shown by its own rule, draw one outline
  around all of their boxes, its hover naming each widget and its reason.
  The outline marks the widgets without an answer, not their backdrop.
  Nothing inside an outline is drawn or takes input. The outline is drawn
  while an input is lost or has never connected, while the formula reports a
  missing input, when the evaluator refuses or fails on the rule, and once the
  first answer is more than the start wait (3 s) late; within that wait
  nothing is drawn. When the answer comes, the widget is shown or hidden as
  the rule says. The outline looks the same on a screen from any source, not
  only a converted caQtDM screen.

## Macros

### ND-30 · Built-in macros with no browser meaning {#nd-30}

- **caQtDM:** fills in its built-in macros: process id, executable path, Qt
  and caQtDM version, DPI, screen count, desktop size, refresh rate, address
  lists, archiver URL, host name.
- **CANOPY:** leaves these as written, each warned. A regex macro whose pattern
  a browser may read differently is left as written too. A writer whose channel
  holds either is read-only, where caQtDM fills the macro in and writes.

### ND-40 · Replaced macro values on a refresh {#nd-40}

- **caQtDM:** keeps a value chosen in a macro chooser while the window lives.
- **CANOPY:** keeps it for the open screen. A browser refresh drops it, and a
  related display opened with a replaced value the viewer's URL refuses shows
  that refusal.

### ND-41 · `UIPATH` and `UIFULLFILE` {#nd-41}

- **caQtDM:** gives the screen file's place on disk.
- **CANOPY:** gives its place in the screen store.

### ND-67 · The macro chooser {#nd-67}

- **caQtDM:** lets the operator pick the key in the `Value` form, takes a typed
  value on **Enter** and when the pointer or the focus leaves the chooser
  (replacemacro.cpp:300-333; only **Enter** reloads), and on its first `setMacrovalue` only adds
  the entry. Where the window has no macro of the chooser's key and the
  chooser does not add it, a choice reloads the window unchanged
  (replacemacro.h:150-155, caqtdm_lib.cpp:1312-1351).
- **CANOPY:** edits the fixed key, commits a typed value on **Enter**, and
  selects a value set through `setMacrovalue` at once. A plain line edit not
  wired to the chooser stays static text. A chooser with nothing to replace
  is framed read-only; its hover says "Nothing to replace here: the screen
  has no macro" and the key. A channel that names the chooser's key still
  acts on it.

### ND-68 · Embedded screens see the parent's macros {#nd-68}

- **caQtDM:** an included file sees only the macros of its instance; an
  instance that states none takes the parent's (caqtdm_lib.cpp:2850-2856).
- **CANOPY:** an embedded screen always sees the parent screen's macros too, so
  a macro missing from an instance's own list may resolve where caQtDM leaves
  `$(NAME)` as written.

### ND-83 · A passed macro value that holds `=` {#nd-83}

- **caQtDM:** ends a `$(K=c)` constant at the first `=` after the macros in
  it are filled in, so `$(A=$(B))` opened with `B=x=y` shows `x`.
- **CANOPY:** shows `x` too where the reference ends the constant. Where text
  follows the reference (`$(A=$(B)post)`) or the reference has a constant of
  its own, it shows the whole value. Not warned: it depends on the value
  passed when the screen opens.

### ND-114 · A chooser that adds its key on a screen with no macros {#nd-114}

- **caQtDM:** adds a chooser's key (`defineInexistentMacro`) only to a
  window opened with macros; a window opened with none reloads unchanged
  (caqtdm_lib.cpp:1320-1342).
- **CANOPY:** adds the key on any screen, one opened with no macros too.

## Windows, connections and tooltips

### ND-27 · An embedded screen does not run while hidden {#nd-27}

- **caQtDM:** keeps an included screen running.
- **CANOPY:** a screen embedded in another does not run while it is hidden. A
  change of the channel its tab container follows is acted on when the screen
  is shown again, if it still holds; one that came and went in between is
  missed (see [Pages and tabs](pages.md#tabs-inside-a-screen)).

### ND-29 · Window chrome {#nd-29}

- **caQtDM:** draws the window's menu bar, menus and status bar.
- **CANOPY:** draws none of them; a command reached only from a menu (such as
  `tests.ui`'s Exit and Print) is lost with it.

### ND-31 · Window commands {#nd-31}

- **caQtDM:** minimizes and restores the window, and sets its geometry, or
  the position of the include holding a `wmSignalPropagator`
  (`propagateToParent`), from `%QRect` calcs and from `wmFactorX` and
  `wmFactorY`.
- **CANOPY:** keeps these out, each warned; the viewer's window commands are
  close, reload, print, maximize and full screen. An include moved by a calc stays where the `.ui`
  places it, and the `%QRect` calc shows the text `QRect=ok`, as caQtDM shows
  it.

### ND-32 · Tooltip delay and the Get Info box {#nd-32}

- **caQtDM:** shows tooltips after Qt's delay and offers a **Get Info**
  right-click box.
- **CANOPY:** carries neither. A right click opens
  [the PV menu](pv-menu.md), which shows the channel's name, value and
  limits.

### ND-33 · Qt connections that are not carried {#nd-33}

- **caQtDM:** runs every signal-slot connection the screen's designer made.
- **CANOPY:** carries only the ones it has a counterpart for. `hideObject`,
  `resizeMainWindow`, a `setValue` the viewer does not follow and any other
  connection are dropped, each warned. A push button with no channel and no
  page to switch drives only such connections, so it is inert with the hover
  "Drives nothing here: no channel" and carries the read-only frame
  ([ND-105](#nd-105)).

### ND-72 · Sub-screens found by path or URL {#nd-72}

- **caQtDM:** searches the current folder and each folder on
  `CAQTDM_DISPLAY_PATH`, and can download a screen by URL.
- **CANOPY:** keeps the screen's name only and finds it when the converted
  sub-screen is uploaded beside the screen that opens it.

### ND-92 · A screen that includes itself {#nd-92}

- **caQtDM:** nests the screen inside itself up to its include limit
  (caqtdm_lib.cpp:2886, `CAQTDM_MAX_INCLUDE_LEVEL` 50 in caqtdm_lib.h:112),
  49 levels, each offset by the include's position and clipped.
- **CANOPY:** shows an "Embedded screen cycle" notice naming the file at the
  first level. The nested copies carry nothing a reader can use.

## Looks

### ND-42 · Plain Qt text colour {#nd-42}

- **caQtDM:** a plain label or group-box title with no colour draws in the
  palette's black.
- **CANOPY:** draws it in the viewer's text colour of the light palette, which
  the site's colour scheme sets.

### ND-43 · Button frames {#nd-43}

- **caQtDM:** Qt's style draws the frame of a push button with no border of
  caQtDM's own (a plain button, a message button in `Default` mode, a script
  button without colours) raised and per state.
- **CANOPY:** such a button draws a flat 1 px edge in a darker shade of its
  colour. caQtDM's own buttons keep their raised 2 or 3 px border, and a
  choice with its own colours its border colour on each button.

### ND-51 · Mime display entries {#nd-51}

- **caQtDM:** hands every entry to the desktop, and stacks entries as its
  `stackingMode` says.
- **CANOPY:** opens only `http` and `https` entries and names the refusal for
  the rest; every stacking mode is drawn as the menu.

### ND-52 · Table double-click {#nd-52}

- **caQtDM:** runs the table's script on a double-click and copies to the
  clipboard.
- **CANOPY:** runs nothing and copies nothing.

### ND-53 · A disconnected clock {#nd-53}

- **caQtDM:** draws the clock face white when its channel is not connected
  (caclock.cpp:151-152).
- **CANOPY:** draws the viewer's disconnected cue over the whole widget, on
  caQtDM's white face.

### ND-54 · Widgets that stay placeholders {#nd-54}

- **caQtDM:** draws caAlarmTree, caAlarmLog, caHMIConfig, wmSignalRescale and
  genSoftPV.
- **CANOPY:** draws a labelled placeholder box for each.

### ND-56 · A lost row in an alarm table {#nd-56}

- **caQtDM:** paints a lost channel's `NC` white, which cannot be read on the
  white row.
- **CANOPY:** draws it in the table's normal text colour.

### ND-87 · Alarm text shades in an alarm table {#nd-87}

- **caQtDM:** draws MINOR text yellow, MAJOR text pure red (#ff0000, 4.0:1 on
  white) and INVALID text white, which cannot be read on the white or
  alternate row.
- **CANOPY:** keeps the alarm on the text, in shades that keep 4.5:1 contrast
  on both rows: NO_ALARM the viewer's green one step darker, MINOR dark amber,
  MAJOR Carbon's red 60 (#da1e28), INVALID the viewer's INVALID purple one
  step darker. The alternate rows stay a neutral light grey, because caQtDM's
  warm grey (catable.cpp:81) would drop the alarm text below 4.5:1.

### ND-63 · The readout face {#nd-63}

- **caQtDM:** draws readouts and text entries in Lucida Sans Typewriter.
- **CANOPY:** uses that face where it is installed and the browser's
  `monospace` elsewhere, so the digits line up but the glyphs and their width
  may differ.

### ND-64 · Scale labels {#nd-64}

- **caQtDM:** draws every label of a meter, circular gauge, linear gauge or
  thermometer at its own size, overlapping or clipped. A circular gauge's
  inner labels can run onto its colour ring, and a gauge's value text past
  its box. A linear gauge's REF is 3 pt in Qt::red over the ticks, its
  baseline a unit above its marker (cagauge.cpp:306-323). A negative value
  in engineering notation gets a second minus, "--1.2e-03"
  (eng_notation.cpp:96-97).
- **CANOPY:** never draws a label below 8 px, and where the labels would
  overlap at that size it labels every second (third, ...) tick, keeping both
  ends where it can. A gauge or meter keeps a quarter em between neighbouring
  labels. Where 8 px labels are wider (a vertical linear gauge) or taller (a
  horizontal one) than their band, the bar and the marks give up the room
  across. A circular gauge's inner labels are pulled in towards the pivot
  until they lie whole inside the ring; an end label with no whole place
  there stands under the end of the ring, and the labels shrink, never below
  8 px, only while one would be left out. A circular gauge's value text is
  fitted in the face the page draws in; where it is still wider at 8 px, its
  box widens. A meter's value is drawn in caQtDM's rect; where it is wider at
  8 px, the rect widens. A minus in a gauge's or meter's scale or value text
  at 12 px or less is stroked 1 px in the text colour, so it reads as dark as
  the digits; two in a row stand 2 px apart. A linear gauge's REF at 12 px
  or less is drawn in pixel capitals six rows high, on the pixel grid in
  solid red; larger, in bold. It stands with its capitals a pixel below the
  labels' glyphs and a pixel above the bar's edge; where that leaves no clear
  pixel above its marker, it stands beside the marker. The ticks are cut a
  clear pixel round its glyphs; a piece of a tick the cut leaves apart from
  the bar and shorter than 3 px is dropped.

### ND-70 · The `Default` colour mode {#nd-70}

- **caQtDM:** takes these colours from the application stylesheet.
- **CANOPY:** paints the palette of the widget or an ancestor, else Qt's
  default palette.

### ND-71 · Font size {#nd-71}

- **caQtDM:** refits the font whenever the widget is drawn.
- **CANOPY:** draws one size, estimated when the screen is converted, so text
  can come out somewhat smaller or larger. A readout, text entry or choice
  that fits its text shrinks a longer text until it fits. A text entry starts
  from the converted size. A one-line readout starts from the size whose line
  fills the box, and a choice from the height of its button, where that is
  larger than the converted size. A readout's value shrinks to 6 px at the least (caQtDM goes to 4 pt,
  fontscalingwidget.cpp:36), a text with no channel to 8 px; what still does
  not fit is cut with an ellipsis, the whole text in the hover. These sizes
  are in the screen's own pixels: the viewer's zoom scales the whole screen,
  labels with it.

CANOPY draws the labels of a choice by these rules:

- **Fit.** Each button is fitted on its own, as caQtDM (cachoice.cpp:136-146).
  Its label takes the largest size that fits, centred in its button. It keeps
  caQtDM's room at the sides (4 px from the button's edge in `Static` and
  `Alarm`, the 3 px border and 3 px padding in `Default`,
  cachoice.cpp:153-166, 231-232) but uses the button's height inside its
  border (all of it for an unselected `Static` or `Alarm` button), where
  caQtDM also leaves that room above and below.
- **Smallest size.** A label is never drawn below 11 px, where caQtDM goes on
  shrinking. This is kept on purpose: caQtDM's fit leaves the labels of a
  small choice too small to read. A label still too wide at 11 px is cut with
  an ellipsis and never drawn over a neighbouring button. The hover shows a
  cut label whole, followed by the reason the control does not write when
  there is one.
- **Clipping.** A label is clipped at the top and bottom by its own button's
  outer edge and at the sides by the inside of its border, where caQtDM clips
  it to the space inside border and padding
  (qcommonstyle.cpp:1290-1291, qstylesheetstyle.cpp:6100-6103,
  qpainter.cpp:7295-7299). In a row that is mostly bevel (`TST-CAQTDM-MAIN`
  w-583, 13 px rows inside 3 px bevels) the 11 px label is drawn whole over
  the bevels wherever the row is as tall as its glyphs.
- **Fixed font.** A label in the source's fixed font (`fontScaleMode` None) is
  centred and cut at its own button's edges, as caQtDM.
- **Rows lower than the glyphs.** No label reads there: `tests.ui` w-629 and
  w-631 (rows of 3.5 and 5.5 px for 7.8 px glyphs at 11 px) and w-284 and
  w-627 (rows of 6.6 and 8.6 px for 9.9 px glyphs in the source's fixed 14 px
  font). CANOPY cuts each label to its row. caQtDM fits a scaled font down to
  4 pt (fontscalingwidget.cpp:36) and shows almost nothing there either.
- **No states.** A choice on a channel with no states shows one empty button,
  as caQtDM, except on an enum channel, where caQtDM's button shows a number
  ([ND-116](#nd-116)).

### ND-75 · Rich-text styles a label cannot carry {#nd-75}

- **caQtDM:** draws a rich-text label with all its styles.
- **CANOPY:** carries bold, italic, underline, colour and font size on a
  caLabel; any other style, paragraph spacing among them, is drawn without it.
  A plain QLabel's rich text is drawn as plain text. The converter warns of
  both.

### ND-78 · Aligned plot axes {#nd-78}

- **caQtDM:** measures an align group's axis width when the screen starts and
  on a resize.
- **CANOPY:** measures it again after every draw, so on an autoscaled axis
  the width follows the widest labels.

### ND-79 · A point count given as one macro {#nd-79}

- **caQtDM:** caps the points of a cartesian plot by a count written as one
  macro reference.
- **CANOPY:** does not carry it, and every curve plots all its points; the
  converter warns.

### ND-80 · A negative axis sync group on a cartesian plot {#nd-80}

- **caQtDM:** matches the Y axis width to its group's.
- **CANOPY:** does not carry a negative group, so the width is not matched;
  the converter warns.

### ND-81 · A strip chart's axis sync group {#nd-81}

- **caQtDM:** matches the Y axis width to its group's.
- **CANOPY:** has no field for it, so the width is not matched; the converter
  warns.

### ND-82 · Sticks on a logarithmic axis {#nd-82}

- **caQtDM:** draws sticks and horizontal sticks on a logarithmic axis in a
  way Qwt leaves undefined.
- **CANOPY:** starts them at the axis floor, as it does the fill.

### ND-107 · Crowded cartesian plot Y labels {#nd-107}

- **caQtDM:** labels every major tick of a cartesian plot's Y scale with no
  test for overlap (qwt_abstract_scale_draw.cpp:181-191), so on a plot too
  short for them, such as 0 to 1000 in steps of 200 on an axis 60 px long,
  the labels are drawn over each other.
- **CANOPY:** labels every second, third or later major tick, the smallest
  stride whose labels do not touch and that keeps both end labels, so the
  labels stay evenly spaced. Every major tick keeps its tick and its grid
  line. Where no such stride exists, as with 5 steps, only the end labels are
  drawn, and where even those two would touch, only the lower one. Where
  caQtDM's labels do not overlap, the labels are the same.

### ND-93 · Choice button faces {#nd-93}

- **caQtDM:** fills each button of a caChoice in Static mode with a vertical
  gradient from its shadow to its base colour and back (cachoice.cpp:258-300).
- **CANOPY:** fills the buttons flat in the base colour. The gradient is an
  ornament of Qt's style sheets; the cue on the selected button is kept.

### ND-94 · The selected column of a double tab widget {#nd-94}

- **caQtDM:** draws every column tab in the same magenta
  (cadoubletabwidget.cpp:422), so only Qt's tab shape tells which column is
  shown.
- **CANOPY:** draws the same magenta, with a 3 px black line under the
  selected column, so the column shown can be told at a glance.

### ND-95 · A Qt tool box {#nd-95}

- **caQtDM:** draws a QToolBox, loaded from the `.ui` as Qt defines it: a
  stack of page buttons with the current page between them and no frame round
  the pages.
- **CANOPY:** draws a tab bar over the page, with the tab container's 1 px
  edge; the converter warns. The Screen IR's tab container has no stacked
  style.

### ND-96 · The output box of a script button {#nd-96}

- **caQtDM:** draws a 15 x 15 "display output" check box beside a
  caScriptButton (cascriptbutton.cpp:32-47).
- **CANOPY:** draws the button alone, filling the box. The viewer runs no
  script, so there is no output for the box to show.

### ND-97 · The Y axis owner in a strip chart legend {#nd-97}

- **caQtDM:** underlines the legend text of the curve that owns the Y axis
  (castripplot.cpp:342, 688, 749).
- **CANOPY:** draws that text without the underline, as the chart's legend
  text cannot be underlined. The Y axis still takes the owning curve's
  colour, which marks the owner.

### ND-113 · Crowded strip chart time labels {#nd-113}

- **caQtDM:** labels every major tick of a caStripPlot's time scale with no
  test for overlap (qwt_abstract_scale_draw.cpp:184-191, 207-219), so where a
  label is wider than the tick step the labels are drawn over each other.
- **CANOPY:** keeps every tick mark and grid line and labels every k-th major
  tick, k the least step at which the labels stand apart in the product font,
  counted from the epoch so the labelled ticks stay the same as time moves on.
  Where caQtDM's labels fit, every tick is labelled, as in caQtDM. A 60 s
  strip with a tick every 10 s, 39 px apart, labels every second one.

### ND-98 · Small meter dials {#nd-98}

- **caQtDM:** reserves room for the widest scale label outside the ring
  (qwt_dial.cpp:257, Qwt 6.2.0) and sizes the labels at a 25th of the
  widget's width (cameter.cpp:335).
- **CANOPY:** draws the labels at 8 px at least ([ND-64](#nd-64)). On a small
  dial with long labels, caQtDM's rule would then leave a ring of about 1 px
  and a needle as short, so CANOPY keeps the ring at a third of the dial's
  radius at least, and the outer labels may be cut at the edge of the box.

### ND-111 · Where the disconnected cue lies on a scale widget {#nd-111}

- **caQtDM:** draws no dashed cue round a widget whose channel is lost.
- **CANOPY:** draws the disconnected cue on the outermost pixel of a widget's
  box, cut to what the screen shows. A circular or linear gauge, a meter, a
  slider and a thermometer with a scale draw it one clear pixel round what
  they draw instead: bar, trough, pipe or dial, marks, labels, reference,
  value and caption. So the cue never crosses their own text or a
  neighbour's caption, and it may reach up to 2 px past the box. With a
  background or an alarm frame the cue lies on the box, and past it only
  where something drawn comes within a pixel of the edge. Where widgets
  overlap, each keeps its cue on its own drawn content; a later sibling's
  cue may then lie against an earlier one's labels. Lost widgets that adjoin
  share one cue line at the seam, and a widget's own frame may lie beside
  that line (a lost byte cell keeps its pale frame, as caQtDM frames each
  cell, cabytecontroller.cpp:177).

### ND-112 · Labels over a circular gauge's needle {#nd-112}

- **caQtDM:** draws the scale labels inside a caCircularGauge's ring straight
  over the needle (cagauge.cpp:492-509, 639-662). With the value at the low
  end the needle runs through the start label, and the black label on the
  dark needle does not read.
- **CANOPY:** draws each label inside the ring with a 2 px halo in the face
  colour, under the glyphs, so it reads over the needle. Where a label
  crosses the ring or a tick, the halo hides 1 px of it round the glyphs.

### ND-110 · A lost circular gauge draws no needle and no value box {#nd-110}

- **caQtDM:** on a lost channel paints a caCircularGauge's scale white
  (caqtdm_lib.cpp:5868-5870, egauge.cpp:260-263, 343-357) and leaves the needle
  and the value box at the last value (cagauge.cpp:492-498).
- **CANOPY:** draws the white scale with no needle and no value box, with the
  disconnected cue. The last value of a lost channel must not read as a
  current one.

### ND-99 · The handle of a caQtDM slider {#nd-99}

- **caQtDM:** draws the handle a tenth of the slider's length
  (caslider.cpp:726, 734, 756, 781), and maps the range between the
  handle's end positions.
- **CANOPY:** draws it 14 px long, centred on the value. On a slider with no
  scale the range runs across the whole box; on a slider with a scale it runs
  along the scale, as in caQtDM, and the trough reaches as far past the end
  ticks as caQtDM's handle would. The 14 px handle is the slider's drag area;
  a handle of caQtDM's length would change which presses drag and which step.

### ND-100 · A read-only caQtDM slider {#nd-100}

- **caQtDM:** draws the handle on a slider it cannot write; the slider only
  refuses the gesture (caslider.cpp:647-649).
- **CANOPY:** draws the handle at the value too, and the slider is inert: a
  drag, a press on the trough or a key writes nothing. The read-only frame
  marks it.

### ND-101 · A slider value wider than its space {#nd-101}

- **caQtDM:** draws a slider's value into its value rectangle and cuts what
  does not fit (caslider.cpp:824-890), so "4.2E0" can read "4.2E".
- **CANOPY:** keeps the rectangle and its place, shrinks the font until the
  value fits, down to 8 px, and lets a value that still does not fit run past
  the rectangle whole. A number is never cut.

### ND-102 · Crowded slider scale labels {#nd-102}

- **caQtDM:** labels every major tick of a slider's scale with no test for
  overlap (caslider.cpp:98-101 drops only the inner labels beside a value),
  so on a crowded range labels are drawn over each other.
- **CANOPY:** leaves out an inner label that would overlap the label before it
  or the end label, keeping its tick and both end labels. Where caQtDM's
  labels do not overlap, the labels are the same.

### ND-109 · A lost slider draws no handle {#nd-109}

- **caQtDM:** paints a slider whose channel is lost in its not-connected
  colours (caqtdm_lib.cpp:5831-5832) and leaves the handle where the last
  value put it.
- **CANOPY:** draws the trough and scale with no handle and no value while the
  channel is lost, with the disconnected cue. A stale position must not read
  as a value.

### ND-104 · A thermometer scale with too little room {#nd-104}

- **caQtDM:** sets a thermometer's scale labels 13 px off the bar (Qwt's 1 px
  backbone, 8 px mark and 4 px spacing). On a thin tank, such as a horizontal
  tank 30 px high with one scale (an 8 px pipe and 18 px for the scale), that
  gap and an 8 px line end outside the widget's box, and the labels are
  clipped. At that size a minus sign is a thin hyphen.
- **CANOPY:** where the labels, at their 8 px floor ([ND-64](#nd-64)), still
  leave the scale too little room for that gap, first moves them in towards
  the marks, never closer than 9 px to the bar, the end of the marks; then
  narrows the pipe, down to 4 px; a label that still has no room is left out
  and its mark kept. No label is clipped. On a vertical tank the same holds
  for the widest label; on a horizontal tank the labels also shrink, never
  below 8 px, to fit their share of the length. A minus sign is drawn as a
  solid 1 px rule. Where the scale has the room, the gap is Qwt's 13 px.

### ND-105 · The text of a message button that writes nothing {#nd-105}

- **caQtDM:** draws a disabled message button's face as set and its text in
  Qt's grey, (160, 160, 164) (camessagebutton.cpp:89-91), about 2.1:1 on its
  grey faces. On a channel that is not connected neither a press nor a release is
  written, so the press message of a button whose channel is lost while it is
  held stays. A lost Channel Access button has no write access
  (camessagebutton.cpp:179-184). Without that check the plugin would open the
  channel anew and wait up to 2 s for it, but still write nothing
  (epics3_plugin.cpp:119-132, epicsSubs.c:1025-1029, 1194-1206).
- **CANOPY:** keeps the text colour and marks the button with the read-only
  frame, as on any control that writes nothing. The frame lies over the
  button's own raised border, which caQtDM leaves out of the label's box
  (epushbutton.cpp:89-98), so the label keeps its size. This holds for a
  button the screen disables, one the converter leaves read-only, and one
  whose press writes nothing on its channel ([ND-5](#nd-5), or no message)
  or that has no channel and nothing else to drive ([ND-33](#nd-33)).
  A lost button carries the lost cue alone, without the frame. It is inert: a
  press writes nothing, then or once the channel is back, as the viewer
  refuses every new write to a channel that is not connected. One write is
  still sent that caQtDM does not make, so that the press message does not
  stay: the release message of a button that was pressed before its channel
  was lost. [Confirmed and staged
  writes](confirmed-and-staged-writes.md#when-the-screen-refuses-a-write) names
  the cases where even that is not sent.

### ND-115 · A control whose channel denies writes {#nd-115}

- **caQtDM:** draws the control as it draws a writable one and, while the
  pointer is over it, shows the forbidden cursor (catextentry.cpp:111-114;
  the same in camenu.cpp:291, cachoice.cpp:489, caslider.cpp:648,
  catogglebutton.cpp:188, cawavetable.cpp:608). A menu also disables the
  items of its open list (camenu.cpp:286-290), and a toggle is disabled while
  the pointer is over it (catogglebutton.cpp:189).
- **CANOPY:** keeps the not-allowed cursor and marks the control as one that
  writes nothing: the read-only frame on a caQtDM control (entry, menu,
  choice buttons, slider, wheel, toggle, table, button), the source's
  disabled look on an EDM or Phoebus one (a faded button). Its hover says
  **The channel does not accept writes**. The look follows the access as
  it changes. A lost control carries the lost cue alone. A page sender (a
  menu, choice buttons or a button that switches a page) is outside the
  frame: a press still switches its page, so it stays plain, writes nothing,
  and its hover says it only switches the page ([ND-117](#nd-117)). A camera image
  is a readout and takes no frame: a drag on it draws no region, and the
  image shows the not-allowed cursor and the same hover. The frame lies over
  the control's edge and is drawn in one colour, chosen against what lies
  under its band on every side, the control's own fill and borders included:
  the value's colour where that reaches 3:1 against all of it, else the
  text colour, else black or white. Where none reaches it against all of it,
  the first of them that reaches it under most of the frame is taken.

### ND-116 · A choice whose channel has no states {#nd-116}

- **caQtDM:** fills a caChoice's buttons only from an enum channel, so on any
  other channel it draws one blank button (cachoice.cpp:56-64, 88). On an enum
  channel that names no states the one button shows the number the channel
  held when it connected (epicsSubs.c:553-566, caqtdm_lib.cpp:5714-5722). A
  click writes 0 to an integer or floating-point channel, an empty text to a
  string or character channel, and the number on the button to an enum channel
  (caqtdm_lib.cpp:7226-7249, epicsSubs.c:1041-1077). On a channel that is not
  connected nothing is written, as here ([ND-105](#nd-105)).
- **CANOPY:** draws one blank button on every such channel, framed read-only,
  and keeps it inert with the hover **The channel has no states to choose**. A
  click writes nothing. A lost one carries the lost cue alone; a page sender
  still switches its page. No other control writes to an enum channel that
  names no states either, a toggle button or a check box included
  ([why](confirmed-and-staged-writes.md#when-the-screen-refuses-a-write)). The
  one exception is the release of a momentary button that writes a whole value,
  when its press was sent before the channel lost its states.

### ND-117 · A page sender whose channel denies writes {#nd-117}

- **caQtDM:** a caMenu or caMessageButton that switches a page does not
  switch it while its channel denies writes: the menu disables the items of
  its list (camenu.cpp:281-292), and the button acts only with write access
  (camessagebutton.cpp:179-184). A caChoice switches regardless.
- **CANOPY:** every page sender switches its page while its channel denies
  writes: the menu, the button and the choice alike. It writes nothing and
  carries no read-only frame. Its hover says **The channel does not accept
  writes**, then that the control only switches the page. A menu or a choice
  keeps showing the channel's value. A disabled sender, or one whose channel
  is not connected, does not switch.

### ND-108 · Button icons {#nd-108}

- **caQtDM:** draws its own pixmaps on buttons: fileopen.png on a related
  display (carelateddisplay.cpp:30), exclamation.png on a shell command
  (cashellcommand.cpp:30).
- **CANOPY:** draws its own icons of the same size in their place: an open
  folder on a related display, an exclamation mark on an orange badge on a
  shell command.

## Channel names

### ND-65 · PV Access names {#nd-65}

- **caQtDM:** takes `pva://` and `epics4://` names through its epics4 plugin.
- **CANOPY:** writes both as `pva://NAME`, as the Phoebus converter does; the
  gateway serves them by name.

## Writes nothing, as in caQtDM

These widgets write nothing in the viewer, and caQtDM writes nothing there
either. They have no id; the hover says why, like a named difference. A table
among them carries the read-only frame; a lost one carries the lost cue
alone.

- **An editable soft waveform table.** A waveform table on a soft channel
  (`loc://`) writes nothing when a cell is edited, as caQtDM.
- **A waveform table on a modbus or bsread channel.** That plugin writes no
  arrays in caQtDM, so the table writes nothing here either.
- **An `environment://` writer.** caQtDM writes nothing to it.
- **A check box or toggle button with no channel.** A click steps its mark,
  as in caQtDM, and writes nothing. The hover says "Writes nothing: no
  channel".
- **A combo box or an entry with no channel.** A plain QComboBox has no
  channel in caQtDM, and a caTextEntry with none is given no write
  (caqtdm_lib.cpp:2133-2139). A choice shows its item and typing shows its
  text, as in caQtDM, and nothing is written. Neither is framed. The hover
  says "Writes nothing: no channel".
