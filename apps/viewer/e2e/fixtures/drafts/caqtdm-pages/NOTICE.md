# caQtDM files in this folder

This folder holds test data taken from caQtDM: 17 pictures and 27 screens. They are used by the
tests of this repository only and are part of no built package.

- Source: <https://github.com/caqtdm/caqtdm>, commit `bf3df34d02be08ba5c61a938ba1448c1d49803c3`
  (2026-12-08).
- Copyright: the caQtDM authors, Paul Scherrer Institut, Villigen, Switzerland.
- Licence: GNU General Public License, version 3. The text is in `COPYING`, copied from the same
  commit. The licence of this repository (`LICENSE.md` at its root) does not apply to these files.

## Pictures

Unchanged copies, byte for byte.

| File                | Path in the caQtDM repository    |
| ------------------- | -------------------------------- |
| `Display/earth.gif` | `caQtDM_Tests/Display/earth.gif` |
| `animated.gif`      | `caQtDM_Tests/animated.gif`      |
| `earth.gif`         | `caQtDM_Tests/earth.gif`         |
| `eightcolors.gif`   | `caQtDM_Tests/eightcolors.gif`   |
| `hbypass.gif`       | `caQtDM_Tests/hbypass.gif`       |
| `hvalve.gif`        | `caQtDM_Tests/hvalve.gif`        |
| `hvm.gif`           | `caQtDM_Tests/hvm.gif`           |
| `kryo.gif`          | `caQtDM_Tests/kryo.gif`          |
| `pu.gif`            | `caQtDM_Tests/pu.gif`            |
| `pump.gif`          | `caQtDM_Tests/pump.gif`          |
| `pvss2.jpg`         | `caQtDM_Tests/pvss2.jpg`         |
| `spinner.gif`       | `caQtDM_Tests/spinner.gif`       |
| `splash.png`        | `caQtDM_Tests/splash.png`        |
| `turbo.gif`         | `caQtDM_Tests/turbo.gif`         |
| `vbypass.gif`       | `caQtDM_Tests/vbypass.gif`       |
| `vvalve.gif`        | `caQtDM_Tests/vvalve.gif`        |
| `yesno.gif`         | `caQtDM_Tests/yesno.gif`         |

## Screens

Modified files: each was converted from the caQtDM file beside it into a Screen IR document with
pydm-converter-tool in December 2026. `../../SOURCES.md` names the converter commit and the steps.

| Screen                                     | Path in the caQtDM repository                  |
| ------------------------------------------ | ---------------------------------------------- |
| `CameraExpert.screen.json`                 | `caQtDM_Tests/CameraExpert.ui`                 |
| `Display/TST-CAQTDM-MAIN.screen.json`      | `caQtDM_Tests/Display/TST-CAQTDM-MAIN.ui`      |
| `Display/TST-CAQTDM-VI-INCL.screen.json`   | `caQtDM_Tests/Display/TST-CAQTDM-VI-INCL.ui`   |
| `Level0/Level1/Level2/Level3A.screen.json` | `caQtDM_Tests/Level0/Level1/Level2/Level3A.ui` |
| `Level0/Level1/Level2A.screen.json`        | `caQtDM_Tests/Level0/Level1/Level2A.ui`        |
| `Level0/Level1A.screen.json`               | `caQtDM_Tests/Level0/Level1A.ui`               |
| `Level0/Level1B.screen.json`               | `caQtDM_Tests/Level0/Level1B.ui`               |
| `bpminclude_child1.screen.json`            | `caQtDM_Tests/bpminclude_child1.ui`            |
| `bpmsingle.screen.json`                    | `caQtDM_Tests/bpmsingle.ui`                    |
| `bsreadtest.screen.json`                   | `caQtDM_Plugins/bsread/bsreadtest.ui`          |
| `cainclude_level.screen.json`              | `caQtDM_Tests/cainclude_level.ui`              |
| `camera.screen.json`                       | `caQtDM_Tests/camera.ui`                       |
| `includeTest/testA.screen.json`            | `caQtDM_Tests/includeTest/testA.ui`            |
| `includeTest/testB.screen.json`            | `caQtDM_Tests/includeTest/testB.ui`            |
| `json.screen.json`                         | `caQtDM_Tests/json.ui`                         |
| `macrotest.screen.json`                    | `caQtDM_Tests/macrotest.ui`                    |
| `modbus.screen.json`                       | `caQtDM_Tests/modbus.ui`                       |
| `multisoftpv.screen.json`                  | `caQtDM_Tests/multisoftpv.ui`                  |
| `object_quad.screen.json`                  | `caQtDM_Tests/object_quad.ui`                  |
| `popup.screen.json`                        | `caQtDM_Tests/popup.ui`                        |
| `recursive_bad.screen.json`                | `caQtDM_Tests/recursive_bad.ui`                |
| `replaceMacro.screen.json`                 | `caQtDM_Tests/replaceMacro.ui`                 |
| `softImage.screen.json`                    | `caQtDM_Tests/softImage.ui`                    |
| `test.prc.screen.json`                     | `caQtDM_Tests/test.prc`                        |
| `tests.screen.json`                        | `caQtDM_Tests/tests.ui`                        |
| `waterfall.screen.json`                    | `caQtDM_Tests/waterfall.ui`                    |
| `wmsignal_toolbox_resize.screen.json`      | `caQtDM_Tests/wmsignal_toolbox_resize.ui`      |

## Everything else

The other screens in this folder and the icons `mime-icon.png` and `related-display-icon.svg` do not
come from caQtDM. `../../SOURCES.md` names their sources.
