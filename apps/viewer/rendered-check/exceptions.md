# Writers that write nothing

The writers pass of the rendered check works every writer of the caQtDM screens and expects each to write.
This list names the ones that are expected to write nothing, and why. A listed writer that writes fails the
pass, and so does an unlisted one that does not. A writer whose channels all keep an unexpanded macro needs no
line: no server has such a channel, so it must write nothing and show the disconnected cue.

`run.mjs` reads this file unless `--exceptions` or `$RC_EXCEPTIONS` names another. One line per writer, as in
[README.md](README.md): `- **exception (<reason>): <screen> <node>** (<widget>, gesture: <what the pass did>).`
and the explanation. The node ids are those of the screens in `e2e/fixtures/drafts/caqtdm-pages/`; look the list
over after those screens are converted again. File and line numbers are caQtDM's.

## A named difference from caQtDM

caQtDM writes these, or can. The reason is the difference's number in `docs/named-differences.md`.

- **exception (ND-5): CameraExpert w-030** (pv-button, gesture: pressed its button). message text CLEAR / SET on a numeric channel: text that is not a number is not written to a numeric channel here; caQtDM writes its integer reading.
- **exception (ND-5): CameraExpert w-170** (pv-button, gesture: pressed its button). message text CLEAR / SET on a numeric channel: text that is not a number is not written to a numeric channel here; caQtDM writes its integer reading.
- **exception (ND-11): json w-016** (waveform-table, gesture: double-clicked cell 0 (no editor)). table on a channel with an EPICS JSON filter: read-only.
- **exception (ND-11): tests w-409** (waveform-table, gesture: double-clicked cell 0 (no editor)). string-format caWaveTable: read-only, caQtDM writes a character code / decimal.
- **exception (ND-11): tests w-416** (waveform-table, gesture: double-clicked cell 0 (no editor)). string-format caWaveTable: read-only, caQtDM writes a character code / decimal.
- **exception (ND-11): tests w-418** (waveform-table, gesture: double-clicked cell 0 (no editor)). string-format caWaveTable: read-only, caQtDM writes a character code / decimal.
- **exception (ND-26): tests w-552** (pv-spinbox, gesture: pressed Increase digit 8). apply button hidden (tests.ui ApplyBySignal): writes in caQtDM, not here.
- **exception (ND-26): writers-write-modes w-009** (pv-spinbox, gesture: pressed Increase digit 8). apply button hidden; caQtDM writes only through an applyValue connection, not carried.
- **exception (ND-36/ND-37): Display/TST-CAQTDM-MAIN w-509** (pv-text-input, gesture: pressed, typed 7 + Enter (no editable input)). soft channel that caQtDM computes in a caCalc the converter does not carry (hover names the calc); inert until another widget writes it.
- **exception (ND-36/ND-37): Display/TST-CAQTDM-MAIN w-511** (pv-text-input, gesture: pressed, typed 7 + Enter (no editable input)). soft channel that caQtDM computes in a caCalc the converter does not carry (hover names the calc); inert until another widget writes it.
- **exception (ND-36/ND-37): Display/TST-CAQTDM-MAIN w-550** (pv-text-input, gesture: pressed, typed 7 + Enter (no editable input)). soft channel that caQtDM computes in a caCalc the converter does not carry (hover names the calc); inert until another widget writes it.
- **exception (ND-36/ND-37): Display/TST-CAQTDM-MAIN w-556** (pv-text-input, gesture: pressed, typed 7 + Enter (no editable input)). soft channel that caQtDM computes in a caCalc the converter does not carry (hover names the calc); inert until another widget writes it.
- **exception (ND-36/ND-37): tests w-041** (pv-text-input, gesture: pressed, typed 7 + Enter (no editable input)). soft channel caQtDM computes in a caCalc that is not carried (hover names the calc); inert until another widget writes it.
- **exception (ND-36/ND-37): tests w-046** (pv-text-input, gesture: pressed, typed 7 + Enter (no editable input)). soft channel caQtDM computes in a caCalc that is not carried (hover names the calc); inert until another widget writes it.
- **exception (ND-60): pages-guarded-sender w-004** (pv-button, gesture: pressed its button). page sender that writes `sum`, a computed soft channel; it still switches its page.
- **exception (ND-60): tests w-799** (pv-text-input, gesture: pressed, typed 7 + Enter (no editable input)). formula:// soft channel that follows a channel in caQtDM (a caCalc not carried as a write target): a computed channel here, so the entry is read-only (hover names the calc).
- **exception (ND-60): tests w-806** (pv-button, gesture: pressed its button). writes formula://testtest, a calc that counts itself (tests.ui:17619-17635); caQtDM writes soft channels (caqtdm_lib.cpp:9775-9783); here a calc that follows a channel, its own included, is computed and read-only.
- **exception (ND-69): tests w-907** (pv-text-input, gesture: pressed, typed 7 + Enter (no editable input)). under cagraphics_25, which caQtDM keeps on top until its hideObject signal (not carried).
- **exception (ND-73): modbus w-007** (pv-text-input, gesture: pressed, typed 7 + Enter (no editable input)). a modbus:// channel is read-only here; caQtDM writes it (modbus_decode.cpp:900).
- **exception (ND-73): modbus w-008** (pv-slider, gesture: focused the handle, ArrowUp, ArrowRight). a modbus:// channel is read-only here; caQtDM writes it (modbus_decode.cpp:900).
- **exception (ND-73): modbus w-009** (pv-spinbox, gesture: pressed Increase digit 8). a modbus:// channel is read-only here; caQtDM writes it (modbus_decode.cpp:900).
- **exception (ND-73): modbus w-011** (pv-slider, gesture: focused the handle, ArrowUp, ArrowRight). a modbus:// channel is read-only here; caQtDM writes it (modbus_decode.cpp:900).
- **exception (ND-73): modbus w-012** (pv-slider, gesture: focused the handle, ArrowUp, ArrowRight). a modbus:// channel is read-only here; caQtDM writes it (modbus_decode.cpp:900).
- **exception (ND-73): modbus w-013** (pv-slider, gesture: focused the handle, ArrowUp, ArrowRight). a modbus:// channel is read-only here; caQtDM writes it (modbus_decode.cpp:900).
- **exception (ND-73): modbus w-017** (pv-checkbox, gesture: pressed its button). a modbus:// channel is read-only here; caQtDM writes it (modbus_decode.cpp:900).
- **exception (ND-73): modbus w-018** (pv-slider, gesture: focused the handle, ArrowUp, ArrowRight). a modbus:// channel is read-only here; caQtDM writes it (modbus_decode.cpp:900).
- **exception (ND-73): modbus w-019** (pv-slider, gesture: focused the handle, ArrowUp, ArrowRight). a modbus:// channel is read-only here; caQtDM writes it (modbus_decode.cpp:900).
- **exception (ND-73): modbus w-020** (pv-slider, gesture: focused the handle, ArrowUp, ArrowRight). a modbus:// channel is read-only here; caQtDM writes it (modbus_decode.cpp:900).
- **exception (ND-73): modbus w-023** (pv-spinbox, gesture: pressed Increase digit 8). a modbus:// channel is read-only here; caQtDM writes it (modbus_decode.cpp:900).
- **exception (ND-73): modbus w-027** (pv-text-input, gesture: pressed, typed 7 + Enter (no editable input)). a modbus:// channel is read-only here; caQtDM writes it (modbus_decode.cpp:900).
- **exception (ND-73): modbus w-028** (pv-text-input, gesture: pressed, typed 7 + Enter (no editable input)). a modbus:// channel is read-only here; caQtDM writes it (modbus_decode.cpp:900).
- **exception (ND-73): tests w-766** (pv-text-input, gesture: pressed, typed 7 + Enter (no editable input)). a demo:// channel is read-only here; caQtDM writes it (demo_plugin.cpp:190-200).
- **exception (ND-73): tests w-767** (pv-text-input, gesture: pressed, typed 7 + Enter (no editable input)). a demo:// channel is read-only here; caQtDM writes it (demo_plugin.cpp:190-200).
- **exception (ND-73): tests w-768** (pv-text-input, gesture: pressed, typed 7 + Enter (no editable input)). a demo:// channel is read-only here; caQtDM writes it (demo_plugin.cpp:190-200).
- **exception (ND-116): camera w-007** (pv-radio-group, gesture: picked item 1 of 1). caChoice on MTEST-CAQTDM-CAMERA:CAMERA, which has no record and no states: one blank button (cachoice.cpp:56-64, 88). caQtDM writes the blank label to a connected channel (caqtdm_lib.cpp:7226-7249) and nothing to one that never connects (epics3_plugin.cpp:119); here it is read-only with the hover "The channel has no states to choose".
- **exception (ND-116): tests w-448** (pv-radio-group, gesture: picked item 1 of 1). the same caChoice on MTEST-CAQTDM-CAMERA:CAMERA (no record, no states): read-only with the hover "The channel has no states to choose".

## As in caQtDM

caQtDM writes nothing here either.

- **exception (as caQtDM): bsreadtest w-052** (waveform-table, gesture: double-clicked cell 0 (no editor)). caWaveTable on a bsread channel: that plugin writes no arrays in caQtDM.
- **exception (as caQtDM): camera w-003** (live-image, gesture: dragged 30%..60% of the image). xy_only writes a list of 2 entries; set-up leaves 4 (caqtdm_lib.cpp:1962-1983, 2005, 11186-11190), so caQtDM's ROI drag writes nothing; the converter carries no write channels for it, so the screen has a readout.
- **exception (as caQtDM): camera w-020** (pv-enum-combobox, gesture: opened, picked option 21 of 21). a plain QComboBox: it has no channel in caQtDM either, so a choice shows the item and writes nothing; the converter says so in a warning. It stays live and unframed, with the hover "Writes nothing: no channel".
- **exception (as caQtDM): camera w-021** (pv-enum-combobox, gesture: opened, picked option 4 of 4). a plain QComboBox: it has no channel in caQtDM either, so a choice shows the item and writes nothing; the converter says so in a warning. It stays live and unframed, with the hover "Writes nothing: no channel".
- **exception (as caQtDM): camera w-024** (live-image, gesture: dragged 30%..60% of the image). simple view: caQtDM's camera takes no mouse there (cacamera.cpp:454), so its ROI drag writes nothing; the converter carries no write channels for it, so the screen has a readout.
- **exception (as caQtDM): camera w-025** (pv-enum-combobox, gesture: opened, picked option 21 of 21). a plain QComboBox: it has no channel in caQtDM either, so a choice shows the item and writes nothing; the converter says so in a warning. It stays live and unframed, with the hover "Writes nothing: no channel".
- **exception (as caQtDM): camera w-026** (pv-enum-combobox, gesture: opened, picked option 4 of 4). a plain QComboBox: it has no channel in caQtDM either, so a choice shows the item and writes nothing; the converter says so in a warning. It stays live and unframed, with the hover "Writes nothing: no channel".
- **exception (as caQtDM): CameraExpert w-044** (pv-text-input, gesture: none). 0 px wide in the .ui (geometry width 0): nothing to click in caQtDM either.
- **exception (as caQtDM): Display/TST-CAQTDM-MAIN w-524** (pv-text-input, gesture: typed 7 + Enter). caTextEntry catextentry_3 with no channel: caQtDM connects no write for it (caqtdm_lib.cpp:2133-2139), so Enter writes nothing; the converter carries it with no channel and no warning. It stays live and unframed, with the hover "Writes nothing: no channel".
- **exception (as caQtDM): modbus w-010** (waveform-table, gesture: double-clicked cell 0 (no editor)). caWaveTable on a modbus channel: the plugin writes no arrays in caQtDM.
- **exception (as caQtDM): multisoftpv w-014** (waveform-table, gesture: double-clicked cell 0 (no editor)). soft caWaveTable: caQtDM writes nothing when it is edited.
- **exception (as caQtDM): multisoftpv w-020** (waveform-table, gesture: double-clicked cell 0 (no editor)). soft caWaveTable: caQtDM writes nothing when it is edited.
- **exception (as caQtDM): multisoftpv w-022** (waveform-table, gesture: double-clicked cell 0 (no editor)). soft caWaveTable: caQtDM writes nothing when it is edited.
- **exception (as caQtDM): replace-forms w-002** (macro-chooser, gesture: selected another option). framed read-only, hover "Nothing to replace here: the screen has no macro NAME": the screen has no macro NAME and the chooser does not add it; caQtDM reloads the window unchanged (replacemacro.h:150-155, caqtdm_lib.cpp:1312-1351) (see ND-67).
- **exception (as caQtDM): replace-forms w-004** (macro-chooser, gesture: pressed, ArrowDown + Enter (no option list)). framed read-only, hover "Nothing to replace here: the screen has no macro DEV": the screen has no macro DEV and the chooser does not add it; caQtDM reloads the window unchanged (replacemacro.h:150-155, caqtdm_lib.cpp:1312-1351) (see ND-67).
- **exception (as caQtDM): softImage w-003** (live-image, gesture: dragged 30%..60% of the image). xy_only writes a list of 2 entries; set-up leaves 4 (caqtdm_lib.cpp:1962-1983, 2005, 11186-11190), so caQtDM's ROI drag writes nothing; the converter carries no write channels for it, so the screen has a readout.
- **exception (as caQtDM): softImage w-020** (pv-enum-combobox, gesture: opened, picked option 21 of 21). a plain QComboBox: it has no channel in caQtDM either, so a choice shows the item and writes nothing; the converter says so in a warning. It stays live and unframed, with the hover "Writes nothing: no channel".
- **exception (as caQtDM): softImage w-021** (pv-enum-combobox, gesture: opened, picked option 4 of 4). a plain QComboBox: it has no channel in caQtDM either, so a choice shows the item and writes nothing; the converter says so in a warning. It stays live and unframed, with the hover "Writes nothing: no channel".
- **exception (as caQtDM): softImage w-024** (live-image, gesture: dragged 30%..60% of the image). simple view: caQtDM's camera takes no mouse there (cacamera.cpp:454), so its ROI drag writes nothing; the converter carries no write channels for it, so the screen has a readout.
- **exception (as caQtDM): softImage w-025** (pv-enum-combobox, gesture: opened, picked option 21 of 21). a plain QComboBox: it has no channel in caQtDM either, so a choice shows the item and writes nothing; the converter says so in a warning. It stays live and unframed, with the hover "Writes nothing: no channel".
- **exception (as caQtDM): softImage w-026** (pv-enum-combobox, gesture: opened, picked option 4 of 4). a plain QComboBox: it has no channel in caQtDM either, so a choice shows the item and writes nothing; the converter says so in a warning. It stays live and unframed, with the hover "Writes nothing: no channel".
- **exception (as caQtDM): tests w-164** (pv-radio-group, gesture: picked item 1 of 1). single-item radio group with no channel: nothing to pick, no channel to write.
- **exception (as caQtDM): tests w-449** (pv-enum-combobox, gesture: opened, picked option 4 of 4). a plain QComboBox: it has no channel in caQtDM either, so a choice shows the item and writes nothing; the converter says so in a warning. It stays live and unframed, with the hover "Writes nothing: no channel".
- **exception (as caQtDM): tests w-450** (pv-enum-combobox, gesture: opened, picked option 21 of 21). a plain QComboBox: it has no channel in caQtDM either, so a choice shows the item and writes nothing; the converter says so in a warning. It stays live and unframed, with the hover "Writes nothing: no channel".
- **exception (as caQtDM): tests w-487** (pv-radio-group, gesture: picked item 1 of 1). single-item radio group with no channel: nothing to pick, no channel to write.
- **exception (as caQtDM): tests w-503** (waveform-table, gesture: double-clicked cell 0 (no editor)). soft caWaveTable (vector caCalc elements): caQtDM writes nothing when it is edited.
- **exception (as caQtDM): tests w-585** (pv-checkbox, gesture: pressed its box label). caToggleButton with the values RESET / OFF on ACM:TEST:MBBO, whose states (100.00 Hz to 1.00 Hz, mySimulation.db:369) name neither: caQtDM sends the text and the record refuses it, so nothing changes; here the box sends nothing and is framed read-only, hover "Toggle value is not written on this channel".
- **exception (as caQtDM): tests w-641** (macro-chooser, gesture: selected another option). framed read-only, hover "Nothing to replace here: the screen has no macro NAME": the screen has no macro NAME and the chooser does not add it; caQtDM reloads the window unchanged (replacemacro.h:150-155, caqtdm_lib.cpp:1312-1351) (see ND-67).
- **exception (as caQtDM): tests w-819** (pv-radio-group, gesture: picked item 1 of 1). single-item radio group with no channel: nothing to pick, no channel to write.
- **exception (as caQtDM): tests w-820** (pv-radio-group, gesture: picked item 1 of 1). single-item radio group with no channel: nothing to pick, no channel to write.
- **exception (as caQtDM): tests w-821** (pv-checkbox, gesture: pressed its button). check box with no channel: a click steps its own mark and writes nothing, as caQtDM's plain QCheckBox; live and unframed, hover "Writes nothing: no channel".
- **exception (as caQtDM): tests w-822** (pv-checkbox, gesture: pressed its button). check box with no channel: a click steps its own mark and writes nothing, as caQtDM's plain QCheckBox; live and unframed, hover "Writes nothing: no channel".
- **exception (as caQtDM): tests w-823** (pv-checkbox, gesture: pressed its button). check box with no channel: a click steps its own mark and writes nothing, as caQtDM's plain QCheckBox; live and unframed, hover "Writes nothing: no channel".
- **exception (as caQtDM): wmsignal_toolbox_resize w-007** (pv-button, gesture: pressed its button). push buttons with no channel: they drive Designer signals only.
- **exception (as caQtDM): wmsignal_toolbox_resize w-008** (pv-button, gesture: pressed its button). push buttons with no channel: they drive Designer signals only.
- **exception (as caQtDM): wmsignal_toolbox_resize w-009** (pv-button, gesture: pressed its button). push buttons with no channel: they drive Designer signals only.
- **exception (as caQtDM): writers-write-modes w-014** (pv-button, gesture: pressed its button). caMessageButton with no message: writes nothing in caQtDM.
