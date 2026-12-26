# Rendered check

Draws every converted caQtDM fixture (`e2e/fixtures/drafts/caqtdm-pages/`) in the built viewer and records what it
drew. You get screenshots to judge by eye, measurements of every widget, and the result of driving every writer. The
check is not part of the browser suite. It builds its own copy of the viewer and serves it on its own port, so you can
run it while a suite run is going on the same checkout.

## Run it

From `apps/viewer`:

```bash
node rendered-check/run.mjs --docs pages.md,confirmed-and-staged-writes.md
```

Output goes to `build/rendered-check/out`, which git ignores. Pass `--out <dir>` to
send it elsewhere. A directory inside the repo is refused unless git ignores it. Each run deletes the previous
`shots/` and `results/` in that directory first.

Run the full set with the default 3 workers, and only one check run on the host at a time: that is the most that passed
with the raster flags below (the tests screen alone takes about 20 minutes on one worker). A page that is lost
(the renderer crashes, the page or the browser closes) fails its test at once with the record, the view and the
reason, for example `tests: the page was lost at tests-disconnected-dark w-216p17: crash: the renderer process
died (out of memory or a fault)`. `RC_CRASH_AFTER_LOADS=<n>` crashes the page at its n-th load, to see that
failure.

On a remote host, run the check in a session of its own, so that it does not end with the ssh connection. Log to a
file, write the exit code to a file, and poll both with short ssh calls. macOS has no `setsid` command, so Python's
`os.setsid` starts the session:

```bash
ssh host 'cd <checkout>/apps/viewer && nohup python3 -c "import os, sys; os.setsid(); os.execvp(\"zsh\", [\"zsh\", \"-c\", sys.argv[1]])" \
  "node rendered-check/run.mjs --out <out> > <out>.log 2>&1; echo \$? > <out>.exit" < /dev/null > /dev/null 2>&1 &'
ssh host 'tail -3 <out>.log; cat <out>.exit 2>/dev/null'   # poll; <out>.exit appears when the run ends
```

For a quick look at a few screens:

```bash
node rendered-check/run.mjs --skip-build --screens tests,waterfall --passes views
```

| Option              | What it does                                                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `--out <dir>`       | Where shots and results go.                                                                                                |
| `--dist <dir>`      | Where the viewer is built. Default: `build/rendered-check/dist`; the shared `apps/viewer/dist` is not touched.             |
| `--skip-build`      | Reuses the build already in `--dist`.                                                                                      |
| `--docs <a.md,...>` | Docs pages to build and shoot, as paths under `docs/`. Without it, no docs are shot.                                       |
| `--screens <ids>`   | Only these fixtures, by id (`tests`, `Display/TST-CAQTDM-MAIN`).                                                           |
| `--passes <list>`   | Any of `views,writers,waterfalls,docs`. Default: all.                                                                      |
| `--rules <mode>`    | The views pass's rules: `evaluated` (default) or `held`.                                                                   |
| `--workers <n>`     | Playwright workers. Default 3.                                                                                             |
| `--port <n>`        | The server port. Default: derived from the checkout, in 30000–39999 (the suite uses 20000–29999).                          |
| `--drafts <dir>`    | The drafts folder served, holding `caqtdm-pages/`. Default: `e2e/fixtures/drafts`; name another for a trial conversion.    |
| `--exceptions <md>` | The writers pass's exception list (see below). Default: `$RC_EXCEPTIONS`, else `exceptions.md` here.                       |
| `--caqtdm <dir>`    | The caQtDM source tree, for the `.ui` files. Default: `$CAQTDM_REPO`; the check needs one.                                 |
| `--converter <dir>` | The converter checkout, for its writer lists. Default: `$CONVERTER_REPO`, else `pydm-converter-tool` beside this checkout. |

The exit code is Playwright's when that is not 0; `results.json` lists the tests that failed. When every test passed
it is 1 if the join of views and writers or the node coverage fails (both below), else 0.

## How each screen is shown

- **Route.** Each screen opens at `/x/y/embed/drafts/caqtdm-pages/<id>?theme=light|dark`, with the macros it is
  opened with (`inventory.mjs` `SCREEN_QUERY`): `TST-CAQTDM-MAIN` and `TST-CAQTDM-VI-INCL` `DEVICE=GM84`,
  `CameraExpert` `NAME=CAM`, `plots-axes`, `plots-trigger-erase`, `plots-trigger-erase-sub`, `tables-alarm` and
  `looks-slider-led-choice` `P=FX`, `status-fidelity` `P=SF` (as its browser spec opens it), `tests` `PV1=ACM:BPM1` to
  `PV5=ACM:BPM5` (its own label's command line). The screens another one opens or includes get the macros it gives
  them: `macrotest` `TEST=12345,TEST1=abcd`, `object_quad` and `test.prc` `A=QUAD1`, `bpmsingle` `PV=ACM:BPM1`,
  `bpminclude_child1` `PV1=ACM:BPM1`, `popup` `DEVICE=ACM:COUNT:1`. Every other screen opens without macros.
- **Browser.** Chromium, timezone UTC. The viewport starts at 1400 x 1150 and grows until no pane around the
  screen scrolls.
- **Growing the window.** The dock takes the window's size when it is created. After that it follows the window
  only through a ResizeObserver that waits for an animation frame, and the paused page clock runs no frames. So
  when a view needs a larger window, the check opens the screen again in the grown window (the clock again from
  11:59:50, the view's tab page again), as a fresh screen opens. Each record starts at 1400 x 1150. A picture is
  taken only when the page reports the window size asked for and no pane around the screen scrolls. Otherwise
  the view gets no picture and the test fails with `not fitted (<what is left>)`. The waterfall pass cannot
  repeat its feed, so it only resizes, and a waterfall screen that needs a larger window fails the same way. Each
  view records its fit rounds (`fit`: the size asked for, the size the page reports, the dock's size and every
  pane that scrolls, with its client and scroll size) and the same at the shot (`atShot`).
- **Raster.** Chromium rasters in software on one thread, with no low-quality first pass for images and no
  partial tile updates (`playwright.config.ts`; env `RC_RASTER_ARGS` replaces the flags): with GPU raster two runs
  differ by a few grey levels in gradients and scaled images. Each view records the page's size after a garbage
  collection (`size`: JS heap in use, DOM nodes, event listeners, documents).
- **Clock.** One procedure for every picture. The page clock is installed and paused; each time a screen opens it
  stands at 2026-12-18 11:59:50 UTC, the view's tab page is opened (only the page shown is mounted), every image
  has decoded (an animated image starts on the page clock), and the clock then runs 4 s, 4 s and 2 s to 12:00:00,
  firing every timer due on the way. Real waits in between let data and paint arrive without moving the clock. So
  the screen's formula ticks start at a known instant and a self-reading formula (a counter) of period P shows
  10000 / P ticks in every picture: 25 at 400 ms, 5 at 2000 ms, however long the real run takes. The run is short
  because the clock fires each due timer as its own task. Each record holds `clock` (the open instant and the
  steps) and each view `clockRunMs` and the real time of each phase (`loadMs`, `shotMs`). A waterfall picture
  opens the same way and records its own `clockRunMs` (2 s, its updates, 400 ms per tab). Every picture is taken
  with CSS animations and transitions finished. The writers pass takes no pictures and keeps `Date.now()` fixed
  at 12:00:00 with timers in real time.
- **Strip charts.** With the clock held at one instant, a trace's one sample is a line of no length. Each served
  strip channel is served again after the first two clock steps, so every trace holds three samples and draws its
  line over the last 10 s of its window. A soft-channel trace holds its one sample to 12:00:00.
- **Data.** Channels come from the Hare websocket mock. The data widgets get their own values (`channels.ts`).
  An enum record, a channel behind a widget that draws only from enum strings and a channel a choice writer writes
  are served as an enum in state 0, with their strings (`ENUM_SERVED` in `check.rc.ts`).
  Every other channel gets the mock's default: the number 1, connected, no alarm (`e2e/hareFrames.ts`). A rule
  reads a channel exactly as a widget is served it (`ruleAnswer.ts`), so a rule on such a channel is answered from
  that default. Where the default hides widgets (a camera's frames, a visibility test's steps), states serve the
  values that show them.
- **Names the server refuses.** A name that is not a PV name (a caQtDM plugin's channel: `bsread://`, `modbus://`,
  `demo://`, ...; ND-73) is refused as the deployed server refuses it, in data and disconnected alike (`pvNames.ts`,
  tested in `pvNames.test.ts`): Hare drops it from the subscribe with an `invalid_pv_name` error frame and serves it
  no value, a put on it gets 400 `invalid_pv_name`, and the Formula Engine answers a rule or formula that binds it
  with its id-less, final `invalid_pv_name` error. The record lists them (`refusedChannels`, `refusedFormulas`; a
  writer's refused puts in `putsRefused`).
- **States.** A screen whose status texts exclude each other (CameraExpert's "Camera Running" / "Camera Idle" /
  "Camera Removed" on one spot) is served one consistent state (`channels.ts` `SCREEN_STATES`): the first state for
  its pictures, and each further state gets its own pictures, in every view or in the views it names. States need
  evaluated rules. A state sets values over how the pass serves a channel, and changes how it is served only for
  the channels it names in `reserves` (`stateless-combo` serves ACM:TEST:MBBO without state strings);
  `screenStates.test.ts` checks both directions.
- **Scroll areas.** A scroll area whose content reaches past its box gets one more view, `<area>end`: its tab pages
  opened, then presses on the far end of the area's own scroll bars until it reaches its end, as an operator
  scrolls it (`scrollToEnd` in `check.rc.ts`). Nothing is pressed over a control in the area. A view that cannot
  scroll fails.
- **Disconnected.** Every served channel any fixture names is served `connected: false` with severity `INVALID`
  before the screen opens, and every other channel the page subscribes (an include's macro-built names) as it
  subscribes. The mocked Formula Engine reports every served input of a rule or formula missing. Soft channels
  (`loc://`) have no server, so they keep their values.
- **Colour scheme.** The check removes the e2e fixture's `colorScheme` from `config.json`. That scheme is synthetic:
  its colours are random, and its OK colour is crimson.
- **Rules.** In the views pass, the mocked Formula Engine answers every rule and `formula://` channel from the served
  channels with the runtime's own evaluator (`packages/runtime/src/rules/pyExpr.ts`): values, severities, connection
  and enum strings. An input that is lost gets the engine's `formula_input_missing`, never a value. An expression
  outside the evaluator's subset is left unanswered and listed in the record's `engineFaults`. `--rules held` leaves
  every rule unanswered.
- **Outlines (ND-106).** A widget whose `visible` rule has no answer is drawn as an outline only: its box with
  `data-canopy-visible-unanswered` and the dashed `[data-canopy-link-cue]`, without its children or widget. For the
  first 3 s after a page mounts (the runtime's start wait, on the page clock) it draws nothing. Every picture is
  taken after the clock has run past that wait since the last page opened (`RUN_MS` after the open; a tab clicked
  later runs the clock 3.4 s more), so pictures show the outline, never the wait. With `--rules held` every such
  widget is an outline.
- **Pages chosen by a channel.** A tab page is opened with its tab. A page its tabs cannot open (a stack with no tab
  bar, switched by a page channel) is reached by seeding the channel with the page's index: a soft channel's initial
  value, a formula's answer, a served channel's value. The record lists what was seeded.

## What each pass records

**views.** Each screen is shown in light and dark, with data and disconnected; `pages-write-denied` also `denied`
(with data, every channel served `writable: false`: its controls carry the read-only cue, ND-115). For each
combination you get a full-page shot of the screen as it opens, plus one shot for each tab page that holds a node.
Beside each shot, the results record every visible node: its box, its text, whether it shows a placeholder, whether it
carries the not-writable cue, and for a canvas the painted pixels and the number of colours. A node a scroll area cuts
records `clipped`: `'full'` when no pixel of it shows (it is not drawn), `'part'` when some does, with `visibleBox`,
the part drawn. With evaluated rules, each of the screen's own nodes also records `ruleEnabled`, the answer of the
`enabled` rules on it and its ancestors (`true`, `false`, `'none'` without such a rule, `'unanswered'`), as
information; a node of an embedded instance records none. The join below needs no rule answer: the press in the same
state decides. An outline is a node with `outline: true`; its descendants are absent, not missing. Each view also
lists its `outlines`: node id, instance, the hover's reason, `drawnBy` (the sibling that draws one outline for nearly
coincident siblings, null when it draws its own), and what in the check explains it (`explained`: a refusal by the
server, an input the mock does not serve, held rules, an expression the mock evaluator could not answer; null when
nothing does). A view whose page lies inside an outline is not drawn: it gets `underOutline` and no picture, and is
not "not reached". The screen canvas is also shot alone in both themes (`canvas-*`), to judge the screen's own
background. `results.json` lists every outline of every record in `outlines`, and `outlineCounts` gives the widgets
drawn as outlines (`members`) and the outlines drawn (`drawn`).

Before each shot (views, canvas, waterfalls, docs) the check waits, up to 15 s, until every image on the page has
loaded or failed, no image widget carries `data-image-decoding` (an animated image being decoded into frames), and
the set of images has stopped changing. After it, the check makes sure the picture holds the whole screen. A screen's
test fails, after all its pictures are taken, when:

- a view is not reached (the page shown is not the view's page; no picture is saved for it);
- a picture is cut (a pane around the screen still scrolls, or the picture ends before the screen does);
- an image is still loading or decoding at the shot (the failure names its node);
- an include file is not in the fixture folder;
- a channel the page subscribed was served connected in the disconnected pass;
- in the data pass, an outline of a visibility rule that nothing in the check explains (each one once per screen).

**writers.** The writers are every node that the runtime's own `isWriter` accepts (exported from
`packages/runtime/src/render/nodeWrites.ts`). To these the check adds every node that holds the write channel
of a caQtDM widget of a writing class but that `isWriter` does not accept: a caQtDM writer drawn read-only. The
writing classes are the converter's `WRITING_CLASSES`, read from its source. Each writer gets its own gesture once
with its channels served `writable: true` and once with them served `writable: false`:

- a text entry: type `7`, or on an enum channel the label of a state it is not in, and press Enter;
- a digit wheel: press its last Increase button, then its apply button if it has one; a wheel
  that does not change (at its upper limit) is then pressed on its last Decrease button;
- a slider: ArrowUp and ArrowRight on the handle;
- a drop-down: open it and pick another option;
- a radio group: pick an unselected item;
- a table: edit cell 0 to `7`;
- a camera: drag across the image;
- anything else: press it.

In this pass every `enabled` and `visible` rule answers true, and every confirm dialog is accepted, so neither can
hide a write. A choice writer whose channel has no value of its own in `channels.ts` is served as an enum, so that it
has something to pick.

What counts as a write depends on the writer:

| Writer                       | A write is                                                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| on a served channel          | a PUT on one of its own write channels, counted per channel                                                        |
| on a soft channel (`loc://`) | a change of the channel's value. There is no served `writable`, so no `false` pass: each one is an exception line. |
| a macro chooser              | the screen reloading with the new macro                                                                            |
| a page sender                | the page change                                                                                                    |
| with no channel              | a PUT or a reload of the screen. No `false` pass.                                                                  |

With no channel, a record's `wrote` is also true for a changed look; the check that passes or fails the writer does
not count that (`frameJoin.ts`).

A caQtDM writer drawn read-only is judged on its `.ui` write channels as the screen names them (`mywave` is
`loc://mywave`), kept as `writeChannels`, never on the channels it reads. A record's `puts` counts PUTs on those
channels; `putsAny` counts every PUT the gesture caused. Each `.ui` widget gives one node (`uiWriterNodes.mjs`): of
the nodes holding its channel, one of its own type, preferring the node whose warnings name the widget. A caCamera
that names a write channel always counts. caQtDM writes its region only outside simple view, with a write type, and
with a channel list that holds two entries for `xy_only` and four for the others, after it cuts a list of four or
more to four (`caqtdm_lib.cpp` 1957-2005 and 11186-11190); blank entries are not written. A camera it does not write
from needs its line in the exception list.

A soft channel's value is read from a label the check adds to the screen for it, off the drawn area, before and
after the gesture. A record's `local` holds both values per channel; `localSame` holds a gesture that wrote the value
the channel already had (the press reached it, and its stated value equals the prior one).

Each writer's record also holds the cue it showed before the gesture: `aria-disabled`, the hover text, the
`data-canopy-not-writable` mark, the read-only frame (`readOnlyFrame`, its `[data-canopy-read-only]` layer), the lost
cue (`lostCue`), the checked state of its boxes and radios (`marks`), and the cursor; `after` holds the same after the
gesture. A view's node record holds `readOnlyFrame` too.

The writers pass joins an exception list to the frame: [exceptions.md](exceptions.md), unless `--exceptions` or
`$RC_EXCEPTIONS` names another. The list is a Markdown file with one line per writer that is expected to write
nothing, `- **exception (<reason>): <screen> [<instance>] <node>**`; a list that is missing or has no such line fails
the pass. A writer on the list that is drawn and whose gesture changes nothing (no PUT, value, mark, screen, page or
reload) must carry the read-only frame: the screen's record lists it under `unframedInert`, and the test fails
(`frameJoin.ts`). Kept unframed only on a recorded fact, never on a node id or an exception's reason, each listed
under `keptUnframed` with why: a lost one (the lost cue alone), a page sender, a camera image carried without its
write channels (a readout), a control that steps its own mark (a box or a radio), a control with no channel whose
hover says it writes nothing, and a covered one (the topmost element
where its gesture presses, the centre of its combobox or else of its box, belongs to another node, recorded as `hit:
false` and `over`; under the writers pass's all-true rules, alternatives caQtDM never shows together can overlap). A
covered writer is pressed once more with the `visible` rule of what covers it answering false (the nearest node from
`over` up that has one and does not hold the writer), every other rule true; the press is recorded as `coveredRetry`.
Where it reached the writer, that press decides; a writer covered in that state too, or with no such rule, stays kept.
A local writer counts as acting only on a recorded change of its channel's value.

The pass then presses the writers as they are pictured. For each data state of a screen (the first state, or the
screen's data when it has none), it opens each view the state is pictured in as the views pass opens it, with the
state's channels and with the rules evaluated as the views evaluate them, and presses once each writer the view draws
(`measure()`, not cut wholly by its scroll area). Its records are `writers-<screen>-pictured[-<state>]`, with
`pass: 'as-pictured'`, and each row carries `state`, `view` and its exception line. The two passes answer two
questions: with every rule true, can a writer write at all; as pictured, does it look like what it does in that
state.

`run.mjs` then pairs each data view with the press of the same state, screen, instance and node (`viewsJoin.mjs`).
A framed writer must have written nothing; an unframed one must have written, or have its exception line. An empty
text must be empty in both. A writer is pressed once per state, in the first view that draws it, and every view of the
state that pictures it is compared with that one press; views of one state that disagree on the frame fail on their
own. A writer pictured in a state and not pressed in it fails, and so does one pressed and drawn
in a state but pictured in none of its views. A writer no data view draws (a node cut wholly by its scroll area draws
nothing) fails too, unless `undrawnNodes.mjs` lists it, as a writer for the data part, with its reason; a listed
writer that is drawn fails. Each fails the run (`viewsWriters.fails` in `results.json`); `undrawn` lists the undrawn
writers with the reason.

Last, every node of every screen the run was given (`--screens`, else all) is seen live and lost (`nodeCoverage.mjs`).
The nodes are the inventory's (`nodes` in `inventory.json`): each node as the runtime mounts the screen, an embedded
instance's nodes by their instance key. A node the IR marks visible false is never mounted and is outside the census;
the run prints how many (`unmounted`). Live, a node is drawn as itself in at least one data picture of some state: a
view that took its picture measured it with a box of some size, not as an outline, and not cut wholly by its scroll
area. Lost, it is shown in at least one disconnected picture: drawn as itself, or it or any ancestor drawn as the
no-answer outline, which is the lost look of a node whose visible rule lost its channel (an embedded instance's
ancestors run through the host node that embeds it). An ancestor merely drawn does not stand for a child that is not.
Denied pictures count for neither part. A node not seen in a part fails there unless `undrawnNodes.mjs` lists it for
that part with its reason; a listed node seen in a part it is listed for, or that the inventory does not hold, fails,
and a listed node's `writer` flag must match the inventory. A screen with no views record of a part fails there with
its own line, and its nodes count as not drawn: the counts run over the whole census, and the run prints the census
and how many nodes each part judged. A node is judged in a part when a record of that part measured it in some view,
showed it, or the list holds it there; a part whose judged nodes differ from the census fails on its own line
(`short`), whatever the path that lost them. The block is `nodeCoverage` in `results.json`; a fail makes `run.mjs`
exit 1.

The step after Playwright (records to `results.json`, the join, coverage, the exit code) is `summary.mjs`;
`node rendered-check/summary.mjs --out <dir> [--screens <ids>]` runs it alone over a run's folder (its `results/`,
`inventory.json` and Playwright report), rewriting that folder's `results.json`.

**waterfalls.** Each waterfall with a channel is fed one and a half times its row count of updates, so its picture
fills and then scrolls. A period-mode plot gets one period of the page clock per update. A scalar channel (tests.ui
`w-512`) sweeps from 0 to the top of the intensity scale, so its column shows in colour. `w-514` has no channel and
draws its empty axes. Each screen gets a full-page shot and one element shot per waterfall (`zoom-*`).

**docs.** Each page given with `--docs` is built with Zensical into a scratch site and shot in the light and dark
colour schemes. The pages make no network request: the Google Fonts CSS and faces are answered from `docs-pins/`
(Google serves more than one build of the same faces, which redraws every glyph), the repository facts and the lightbox
get fixed replies, and a request for anything else fails the test. A theme upgrade that asks for a new font file or
host shows up as that failure; pin the new file in `docs-pins/` and `DOCS_REPLIES` in `check.rc.ts`.

## Output

| Path                                                           | What it holds                                                                                                                                  |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `shots/<screen>-<view>-<mode>-<theme>.png`                     | One view of a screen. `<view>` is `all` for the screen as it opens, `<tabs node>p<page>`, or `<scroll area>end`.                               |
| `shots/<screen>-<view>-state-<name>-data-<theme>.png`          | A further state of the screen (`SCREEN_STATES`), with data.                                                                                    |
| `shots/canvas-<screen>-<mode>-<theme>.png`                     | The screen canvas alone.                                                                                                                       |
| `shots/<screen>-waterfall-<nodes>-<theme>.png`, `shots/zoom-*` | The waterfall pass.                                                                                                                            |
| `shots/docs-<page>-<theme>.png`                                | A docs page.                                                                                                                                   |
| `results/*.json`                                               | One record per test: views, writers (`writers-<screen>-writable-<bool>`, `writers-<screen>-pictured[-<state>]`) and waterfalls.                |
| `inventory.json`                                               | Every screen with its label, tab pages (page channels), waterfalls, strip charts, served channels and missing include files, and every writer. |
| `results.json`                                                 | The run's method and commit, the screen labels, the converter cross-check, any failed tests, and every record.                                 |

A screen in `/` becomes `__` in file names (`Display__TST-CAQTDM-MAIN`). A record's name carries no meaning: each
record says what it is in its `kind` (`views`, `writers-reach`, `writers-pictured`, `waterfall`; `recordKinds.mjs`),
and every reader tells records apart by that field alone, since a screen id can read like any record name.

Each screen is labelled in `inventory.json` and `results.json`:

- `caqtdm`: converted from a `.ui` file in the caQtDM source tree;
- `construct`: built for these tests, with no caQtDM `.ui` behind it;
- `pydm-control`: `pydm-tooltip`, converted from PyDM and kept as the control screen.

`labelSource` says how a `caqtdm` label was found: `path` (the fixture's own path under `caQtDM_Tests`) or
`basename` (the only `.ui` of that name in the tree). A basename shared by two `.ui` files labels no screen.

The run stops when the caQtDM tree (`--caqtdm`) or the converter's writer sets (`--converter`) cannot be read,
because without them every screen would be labelled a construct and no read-only writer would be listed.

## Files

| File                   | What it does                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `run.mjs`              | Builds the viewer, writes the inventory, builds the docs, runs the check and then `summary.mjs`.                          |
| `inventory.mjs`        | Finds the screens, their labels and their writers. Runs alone with `node rendered-check/inventory.mjs --converter <dir>`. |
| `check.rc.ts`          | The Playwright spec. Its name keeps it out of the suite (`*.e2e.ts`) and out of Vitest (`*.test.*`, `*.spec.*`).          |
| `channels.ts`          | The data the check serves.                                                                                                |
| `outlines.ts`          | Reads the outline of a visibility rule with no answer and says what explains it. `outlines.test.ts` tests it.             |
| `ruleAnswer.ts`        | What a rule reads and answers, from what the mock serves; the `ruleEnabled` of a node. `ruleAnswer.test.ts` tests it.     |
| `clip.ts`              | Which nodes a scroll area cuts, and which areas get a scrolled view. `clip.test.ts` tests it.                             |
| `uiWriterNodes.mjs`    | The one node each writing widget of a `.ui` file became. `uiWriterNodes.test.ts` tests it.                                |
| `hostOnly.ts`          | Keeps embedded nodes apart from the screen's own. `hostOnly.test.ts` tests it.                                            |
| `pagePick.mjs`         | The item the press of a page sender picks. `pagePick.test.ts` tests it.                                                   |
| `frameJoin.ts`         | The exception list against the read-only frame. `frameJoin.test.ts` tests it.                                             |
| `viewsJoin.mjs`        | Each view against the press of the same state. `viewsJoin.test.ts` tests it.                                              |
| `nodeCoverage.mjs`     | Every node drawn in a data and a disconnected picture, or listed. `nodeCoverage.test.ts` tests it.                        |
| `undrawnNodes.mjs`     | The nodes drawn in no picture of a part, each with its parts, reason and writer flag.                                     |
| `recordKinds.mjs`      | The kinds of record. `recordKinds.test.ts` tests it.                                                                      |
| `summary.mjs`          | Gathers `results.json` and sets the exit code. `summary.test.ts` tests it.                                                |
| `pvNames.ts`           | The names the deployed server refuses, and its refusal frames. `pvNames.test.ts` tests it; Vitest runs it with the suite. |
| `check-nd-ids.mjs`     | Checks the ND ids cited in the code and the docs against `docs/named-differences.md`. Runs alone.                         |
| `playwright.config.ts` | The check's own Playwright config.                                                                                        |
| `docs-pins/`           | The pinned Google Fonts CSS and the Inter and JetBrains Mono faces the docs pages load, with their licences (OFL).        |
