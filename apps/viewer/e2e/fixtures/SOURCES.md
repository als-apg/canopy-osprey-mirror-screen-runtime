# Fixture sources

Three fixture sets here are byte copies of canopy's contract fixtures. canopy
owns them; the copies are never edited here (`.prettierignore` keeps them
unformatted, and some are deliberately malformed).

| Copy           | Source in canopy                        | canopy commit |
| -------------- | --------------------------------------- | ------------- |
| `workspace/`   | `tests/canopy_mcp/fixtures/workspace`   | `16c325ed`    |
| `collections/` | `tests/canopy_mcp/fixtures/collections` | `16c325ed`    |
| `contracts/`   | `src/canopy/contracts` (heartbeat only) | `5cbfbe49`    |

The commit is the last one that changed the source directory when the copy
was taken.
`workspace/routes/record.json` (the window's record answer) was copied from
canopy's screen-record branch before that branch's commit; refresh the set and
its commit once it lands.

## Check and refresh

```bash
# Compare every copied file with a canopy checkout (exit 1 on a difference):
CANOPY_SRC=../canopy pnpm --filter viewer run check:fixtures

# Refresh one set: replace the directory with canopy's, then update the commit above.
rm -r apps/viewer/e2e/fixtures/workspace
cp -R ../canopy/tests/canopy_mcp/fixtures/workspace apps/viewer/e2e/fixtures/workspace
```

Without `$CANOPY_SRC` the check compares nothing and exits 0.

## caQtDM pages (`drafts/caqtdm-pages/`)

Screens converted from caQtDM `.ui` files by pydm-converter-tool, for
`caqtdm-pages.e2e.ts` and the other caQtDM browser specs, plus one PyDM screen with tooltips.
They are converter output and are never edited here; reconvert to refresh them.
17 pictures and 27 of the screens come from caQtDM and are under the GNU GPL version 3:
`drafts/caqtdm-pages/NOTICE.md` lists each with its source file, and `COPYING` beside it is the licence.
They are test data and part of no built package. A file added from caQtDM gets a row there too.
`apps/viewer/src/caqtdmFixtures.test.ts` checks every one against the SDK's Screen IR schema.

Converter: pydm-converter-tool at `bb87912` (caCartesianPlot is an xy-plot with its axes, styles and acquisition,
caLabel rich text is carried as runs, the gauges carry their format, scale, value and peak fields, a
caMimeDisplay draws the converter's own icon, a widget's `.ui` box frame is its outline as Qt
draws it, a passed macro value ending a constant is cut at its first `=`, and a caCalc that
switches a tab container on first or any change opens it on the calc's initial value; a caLabel
carries its vertical alignment, a caLed's border is black unless stated, and a Menu related display
of several entries draws the converter's related-display icon; a plain QCheckBox's warning no longer
says its toggling is lost; every readout and text entry states whether its units show). Its output
equals these copies as JSON; the copies are formatted by the repository's prettier.

| Copy (under `drafts/caqtdm-pages/`)                                 | Source `.ui`                                                                                                               |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `tests.screen.json`                                                 | caQtDM `caQtDM_Tests/tests.ui` (caQtDM checkout `bf3df34d`)                                                                |
| `Display/TST-CAQTDM-MAIN.screen.json`                               | caQtDM `caQtDM_Tests/Display/TST-CAQTDM-MAIN.ui` (`bf3df34d`)                                                              |
| every other `*.screen.json` not named in this table, and the images | the caInclude closure of those two, same checkout (`test.prc.screen.json` is written by the CLI for `test.prc`)            |
| `pages-calc-stack.screen.json`                                      | converter `tests/caqtdm/fixtures/pages-calc-stack.ui`                                                                      |
| `pages-double-row-column.screen.json`                               | converter `tests/caqtdm/fixtures/pages-double-row-column.ui`                                                               |
| `pages-guarded-sender.screen.json`                                  | converter `tests/caqtdm/fixtures/pages-guarded-sender.ui`                                                                  |
| `pages-write-denied.screen.json`                                    | converter `tests/caqtdm/fixtures/pages-write-denied.ui`                                                                    |
| `writers-entry-channel.screen.json`                                 | converter `tests/caqtdm/fixtures/writers-entry-channel.ui`                                                                 |
| `writers-menu-mask.screen.json`                                     | converter `tests/caqtdm/fixtures/writers-menu-mask.ui`                                                                     |
| `writers-slider-mixed.screen.json`                                  | converter `tests/caqtdm/fixtures/writers-slider-mixed.ui`                                                                  |
| `status-fidelity.screen.json`                                       | converter `tests/caqtdm/fixtures/status-fidelity.ui`                                                                       |
| `wmsignal_toolbox_resize.screen.json`                               | caQtDM `caQtDM_Tests/wmsignal_toolbox_resize.ui` (`bf3df34d`)                                                              |
| `macrotest.screen.json`                                             | caQtDM `caQtDM_Tests/macrotest.ui` (`bf3df34d`)                                                                            |
| `popup.screen.json`                                                 | caQtDM `caQtDM_Tests/popup.ui` (`bf3df34d`), the hover display `tests.ui` names                                            |
| `replaceMacro.screen.json`                                          | caQtDM `caQtDM_Tests/replaceMacro.ui` (`bf3df34d`), opened by `tests.ui` `carelateddisplay_3`                              |
| `object_quad.screen.json`                                           | caQtDM `caQtDM_Tests/object_quad.ui` (`bf3df34d`), the file `tests.ui` `caInclude_9` names through its `FILE` macro        |
| `replace-forms.screen.json`                                         | converter `tests/caqtdm/fixtures/replace-forms.ui` (List, Channel and Value forms)                                         |
| `window-commands.screen.json`                                       | converter `tests/caqtdm/fixtures/window-commands.ui`                                                                       |
| `softpv-initial-value.screen.json`                                  | converter `tests/caqtdm/fixtures/softpv-initial-value.ui`                                                                  |
| `writers-write-modes.screen.json`                                   | converter `tests/caqtdm/fixtures/writers-write-modes.ui`                                                                   |
| `tables-clock-bitnames.screen.json`                                 | converter `tests/caqtdm/fixtures/tables-clock-bitnames.ui`                                                                 |
| `gauges-value-peak.screen.json`                                     | converter `tests/caqtdm/fixtures/gauges-value-peak.ui`                                                                     |
| `gauges-formats.screen.json`                                        | converter `tests/caqtdm/fixtures/gauges-formats.ui`                                                                        |
| `plots-trigger-erase.screen.json`                                   | converter `tests/caqtdm/fixtures/plots-trigger-erase.ui`                                                                   |
| `plots-trigger-erase-sub.screen.json`                               | converter `tests/caqtdm/fixtures/plots-trigger-erase-sub.ui`                                                               |
| `plots-axes.screen.json`                                            | converter `tests/caqtdm/fixtures/plots-axes.ui`                                                                            |
| `plots-styles.screen.json`                                          | converter `tests/caqtdm/fixtures/plots-styles.ui`                                                                          |
| `tables-alarm.screen.json`                                          | converter `tests/caqtdm/fixtures/tables-alarm.ui`                                                                          |
| `looks-slider-led-choice.screen.json`                               | converter `tests/caqtdm/fixtures/looks-slider-led-choice.ui`                                                               |
| `mime-icon.png`                                                     | converter `pydmconverter/caqtdm/data/mime-icon.png`, written by the CLI beside a caMimeDisplay                             |
| `related-display-icon.svg`                                          | converter `pydmconverter/caqtdm/data/related-display-icon.svg`, written by the CLI beside a Menu caRelatedDisplay          |
| `CameraExpert.screen.json`                                          | caQtDM `caQtDM_Tests/CameraExpert.ui` (`bf3df34d`), for its hex entries                                                    |
| `camera.screen.json`                                                | caQtDM `caQtDM_Tests/camera.ui` (`bf3df34d`)                                                                               |
| `softImage.screen.json`                                             | caQtDM `caQtDM_Tests/softImage.ui` (`bf3df34d`)                                                                            |
| `waterfall.screen.json`                                             | caQtDM `caQtDM_Tests/waterfall.ui` (`bf3df34d`)                                                                            |
| `multisoftpv.screen.json`                                           | caQtDM `caQtDM_Tests/multisoftpv.ui` (`bf3df34d`)                                                                          |
| `json.screen.json`                                                  | caQtDM `caQtDM_Tests/json.ui` (`bf3df34d`)                                                                                 |
| `modbus.screen.json`                                                | caQtDM `caQtDM_Tests/modbus.ui` (`bf3df34d`)                                                                               |
| `bsreadtest.screen.json`                                            | caQtDM `caQtDM_Plugins/bsread/bsreadtest.ui` (`bf3df34d`), outside `caQtDM_Tests/`                                         |
| `pydm-tooltip.screen.json`                                          | PyDM `apps/viewer/e2e/fixtures/pydm-sources/pydm-tooltip.ui` (kept here: the converter has no PyDM `.ui` with a `toolTip`) |

The `pages-*`, `writers-*`, `replace-forms`, `window-commands`, `softpv-initial-value`, `tables-*`, `gauges-*`,
`plots-*`, `looks-*`
and `status-fidelity` copies equal the converter's goldens of the same name as JSON.
`status-fidelity` is the golden itself: converted by the CLI it would also carry a warning, with an absolute path, for each of its images, which are not beside the
fixture. The screens are not in `drafts/manifest.json`: the spec adds them to the manifest it
serves.

Refresh (writes a new directory; never this folder). The caQtDM checkout is
`CAQTDM_REPO`; the CLI resolves includes and images relative to the working directory, so run
it from the source's directory:

```bash
CONV=<pydm-converter-tool checkout>
CAQTDM_REPO=<caQtDM checkout at bf3df34d>
OUT=<new dir>
cd drafts/caqtdm-pages
for f in $(find . -name '*.screen.json' ! -name 'status-fidelity*' ! -name test.prc.screen.json); do
  b=${f%.screen.json}
  case $b in
    ./pages-* | ./writers-* | ./replace-forms | ./window-commands | ./softpv-* | ./tables-* | ./gauges-* | ./plots-* | ./looks-*)
      src=$CONV/tests/caqtdm/fixtures/${b#./}.ui ;;
    ./pydm-*) src=$PWD/../../pydm-sources/${b#./}.ui ;;
    ./bsreadtest) src=$CAQTDM_REPO/caQtDM_Plugins/bsread/bsreadtest.ui ;;
    *) src=$CAQTDM_REPO/caQtDM_Tests/${b#./}.ui ;;
  esac
  mkdir -p "$OUT/$(dirname "$f")"
  (cd "$(dirname "$src")" && QT_QPA_PLATFORM=offscreen $CONV/.venv/bin/pydmconverter \
    "$src" "$OUT/$f" --target react -o)
done
cp $CONV/tests/caqtdm/fixtures/status-fidelity.screen.json "$OUT/"
```

To add a screen, convert it once by hand the same way (from its source's directory) and add a
row above; the loop then refreshes it with the rest.

Converting `tests.ui` also writes `test.prc.screen.json` and copies the images beside it.
Copy `$OUT`'s `*.screen.json`, `mime-icon.png` and `related-display-icon.svg` into `drafts/caqtdm-pages/`, then run
`npx prettier --write apps/viewer/e2e/fixtures/drafts/caqtdm-pages`. Node ids can move; re-point
the id literals (`w-` and three digits) in every spec that names one and in the rendered check's
`exceptions.md`, `channels.ts` and `undrawnNodes.mjs`. To list the files, run in `apps/viewer`:
`git grep -lE "w-[0-9]{3}" -- e2e/*.e2e.ts rendered-check`. `visible-rule-answer.e2e.ts` finds its
nodes by shape.
