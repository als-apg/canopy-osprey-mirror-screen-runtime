// The data the rendered check serves: a table for the data widgets,
// the Hare mock's defaults for every other channel (value 1, connected, no
// alarm). Kept in one place so that every run draws the same pictures.

import type { MockChannel } from '../e2e/hostFixture.js';

/** `n` samples rising 0..255 and wrapping, shifted by `seed`. */
export function ramp(n: number, seed = 0): number[] {
  return Array.from({ length: n }, (_, k) => (k + seed) % 256);
}

/** `n` samples of a three-period sine between 0 and `max`, `phase` in whole periods. */
export function sine(n: number, max: number, phase = 0): number[] {
  return Array.from(
    { length: n },
    (_, k) =>
      Math.round((max / 2) * (1 + Math.sin(2 * Math.PI * (3 * (k / n) + phase))) * 1000) / 1000
  );
}

const range = (from: number, to: number, step = 1): number[] =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, k) => from + k * step);

// tests.ui's camera (97 x 85, 3 samples a pixel serve mono, rgb1 and yuv422 alike),
// CameraExpert's (?NAME=CAM: 200 x 150 8-bit mono on a CHAR channel),
// softImage's (64 x 48), and tests.ui's caScan2Ds (8 points a row, 6 rows).
const TESTS_W = 97;
const TESTS_H = 85;
const EXPERT_W = 200;
const EXPERT_H = 150;
const SOFT_W = 64;
const SOFT_H = 48;
const SCAN_W = 8;
const SCAN_H = 6;

/**
 * A quad of caQtDM's test IOC (mySimulation.db: ao SOL:1 PREC 0 Units +-65535; calc SOLRB:1
 * Units/0, IST:2 A/3, IST:3 kG/3, each CALC "A" on SOL:1), at set-point `value`. The IOC
 * sets no VAL; each quad gets its own so the pictures tell the instances apart.
 */
function quadChannels(lbl: string, value: number): Record<string, MockChannel> {
  const limits = { displayLow: -65535, displayHigh: 65535, controlLow: -65535, controlHigh: 65535 };
  return {
    [`${lbl}:SOL:1`]: { value, precision: 0, units: 'Units', ...limits },
    [`${lbl}:SOLRB:1`]: { value, precision: 0, units: 'Units' },
    [`${lbl}:SOLRB:1.EGU`]: { value: 'Units', valueKind: 'string' },
    [`${lbl}:IST:2`]: { value, precision: 3, units: 'A' },
    [`${lbl}:IST:2.EGU`]: { value: 'A', valueKind: 'string' },
    [`${lbl}:IST:3`]: { value, precision: 3, units: 'kG' },
    [`${lbl}:IST:3.EGU`]: { value: 'kG', valueKind: 'string' },
  };
}

/**
 * The data widgets' values, by channel, macros expanded (MAIN DEVICE=GM84, CameraExpert NAME=CAM,
 * status-fidelity P=SF, the plots-*, tables-alarm and looks-* screens P=FX).
 */
export const DATA_CHANNELS: Readonly<Record<string, MockChannel>> = {
  // writers-menu-mask: every state offered, so its menu has another state to pick (a mask of 0 offers none).
  'TEST:WRITERS:MASK': { value: 15 },
  // caWaveTable (tests.ui, json.ui)
  'ACM:TEST:DOUBLE_WAVE': { value: range(1.5, 10.5), precision: 2 },
  'ACM:TEST:LONG_WAVE': { value: [...range(1, 9), 255], precision: 0 },
  'ACM:TEST:SHORT_WAVE': { value: range(0, 512, 64), precision: 0 },
  'ACM:TEST:CHAR_WAVE': { value: [72, 105, 0, 0, 0, 0, 0, 0, 0, 0], charArray: true },
  'ACM:TEST:UCHAR_WAVE': { value: range(0, 255, 32), precision: 0 },
  'ACM:TEST:STRING_WAVE': { value: ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta'] },
  // No modbus:// or bsread:// array: the server refuses those names (pvNames.ts, ND-73).
  // TST-CAQTDM-MAIN (DEVICE=GM84)
  'GM84:DATASTORE1': { value: range(1, 5), precision: 0 },
  'GM84:DATASTORE2': { value: range(10, 50, 10), precision: 0 },
  'GM84:SPECTRUM': { value: sine(256, 1000) },
  // caCamera
  'MTEST-CAQTDM-CAMERA:FPICTURE': { value: ramp(3 * TESTS_W * TESTS_H) },
  'MTEST-CAQTDM-CAMERA:WIDTH': { value: TESTS_W },
  'MTEST-CAQTDM-CAMERA:HEIGHT': { value: TESTS_H },
  'MTEST-CAQTDM-CAMERA:CAMERA': { value: 0 },
  'CAM:FPICTURE': { value: ramp(EXPERT_W * EXPERT_H), charArray: true },
  'CAM:WIDTH': { value: EXPERT_W },
  'CAM:HEIGHT': { value: EXPERT_H },
  'CAM:REGIONX_START': { value: 40 },
  'CAM:REGIONX_END': { value: 120 },
  'CAM:REGIONY_START': { value: 30 },
  'CAM:REGIONY_END': { value: 90 },
  'ACM:PICTURE': { value: ramp(3 * SOFT_W * SOFT_H) },
  'ACM:PICTURE:WIDTH': { value: SOFT_W },
  'ACM:PICTURE:HEIGHT': { value: SOFT_H },
  // caScan2D: one row (CPT 0) of a fresh scan (DATA 1)
  'TEST:scan1.D01DA': { value: ramp(SCAN_W, 1) },
  'TEST:scan1.D03DA': { value: ramp(SCAN_W, 3) },
  'TEST:scan1.NPTS': { value: SCAN_W },
  'TEST:scan2.NPTS': { value: SCAN_H },
  'TEST:scan2.CPT': { value: 0 },
  'TEST:scan2.DATA': { value: 1 },
  // caWaterfallPlot (the waterfall pass drives these further)
  'ACM:TEST:AO_WAVE': { value: sine(256, 1000) },
  'ACM:TEST:AO': { value: 0.5, precision: 2 },
  'ACORF-FILL:UnsortComp': { value: sine(256, 1) },
  'MMAC3:STR:2': { value: sine(256, 20) },
  // The converter-made plot, table and look screens (?P=FX), as caqtdm-looks.e2e.ts serves them.
  // plots-axes: X display limits that differ from the plot's range, two Y
  // limit channels, X limit channels, an epoch-millisecond time X.
  'FX:X': { value: [0, 10, 20, 30], displayLow: 0, displayHigh: 200 },
  'FX:Y': { value: [1, 2, 3, 4] },
  'FX:YLO': { value: -5 },
  'FX:YHI': { value: 15 },
  'FX:X2': { value: 100 },
  'FX:Y2': { value: 0.5 },
  'FX:XLO': { value: 50 },
  'FX:XHI': { value: 150 },
  // A minute of epoch-millisecond X, 10 s apart, against a matching Y.
  'FX:T': { value: range(0, 5).map((k) => Date.UTC(2026, 11, 18, 12, 0, 0) + k * 10_000) },
  'FX:V': { value: [3, 5, 4, 7, 6, 8] },
  // The strips scale Y by the channel's limits.
  'FX:CURRENT': { value: 40, displayLow: 0, displayHigh: 100 },
  // plots-trigger-erase and its include: a 50-point wave, negative and
  // positive wide values, scalar X/Y, erase, trigger and count channels.
  'FX:WAVE': { value: range(0, 49) },
  'FX:WIDE': { value: [-90000, 90000] },
  'FX:SX': { value: 1 },
  'FX:SY': { value: 0 },
  'FX:ERASE': { value: 1 },
  'FX:TRIG': { value: 0 },
  'FX:COUNT': { value: 10 },
  // Alarm caTables with a MINOR and an INVALID row, one on a white and one on
  // an alternate row: tests.ui w-404 (rows 2 and 3) and tables-clock-bitnames w-003 (rows
  // 1 and 2). These channels are read by the tables only.
  'QUAD:SOL:1': { value: 2.5, precision: 2, severity: 'MINOR' },
  'QUAD:IST:2': { value: 3.5, precision: 2, severity: 'INVALID' },
  // object_quad and test.prc (?A=QUAD1), tests /0:w-100 and /1:w-101, /6:w-113
  // (mySimulation.db:533-592, 594-653).
  ...quadChannels('QUAD1', 11),
  ...quadChannels('QUAD2', 22),
  // The BPM tanks: tests /12../16 (?PV1..PV5, tests.ui:2725), bpmsingle and
  // bpminclude_child1 (ACM:BPM1). mySimulation.db:1213-1222 (ao, no fields): one level each.
  'ACM:BPM1': { value: 1 },
  'ACM:BPM2': { value: 2 },
  'ACM:BPM3': { value: 3 },
  'ACM:BPM4': { value: 4 },
  'ACM:BPM5': { value: 5 },
  'FX:TABLE:VALUE': { value: 2.5, precision: 2, severity: 'MINOR' },
  'FX:TABLE:STATE': { value: 3.5, precision: 2, severity: 'INVALID' },
  // tables-alarm (?P=FX) w-002: an Alarm caTable on Channel limits, the one
  // that draws ND-87's text shades (the two tables above are on User limits, so
  // caQtDM colours them by those limits, catable.cpp:263-268). Each state once
  // on the base row colour (rows 0-4) and once on the alternate (rows 5-9).
  'FX:TBL:NO_ALARM:1': { value: 1.5, precision: 2 },
  'FX:TBL:MINOR:1': { value: 2.5, precision: 2, severity: 'MINOR' },
  'FX:TBL:MAJOR:1': { value: 3.5, precision: 2, severity: 'MAJOR' },
  'FX:TBL:INVALID:1': { value: 4.5, precision: 2, severity: 'INVALID' },
  'FX:TBL:LOST:1': { value: 5.5, precision: 2, connected: false },
  'FX:TBL:NO_ALARM:2': { value: 1.5, precision: 2 },
  'FX:TBL:MINOR:2': { value: 2.5, precision: 2, severity: 'MINOR' },
  'FX:TBL:MAJOR:2': { value: 3.5, precision: 2, severity: 'MAJOR' },
  'FX:TBL:INVALID:2': { value: 4.5, precision: 2, severity: 'INVALID' },
  'FX:TBL:LOST:2': { value: 5.5, precision: 2, connected: false },
  // looks-slider-led-choice (?P=FX): four sliders on user limits 0..10, four LEDs on one
  // channel, a three-state enum for caMenu/caChoice, a dial with equal display
  // limits (the gauges fall back to 0..1000) and a three-string array.
  'FX:SPEC:SLIDER': { value: 4.2, precision: 2 },
  'FX:SPEC:LED': { value: 1 },
  'FX:SPEC:MODE': { value: 1, enumChoices: ['Off', 'Standby', 'On'] },
  'FX:SPEC:DIAL': { value: 420, displayLow: 0, displayHigh: 0 },
  'FX:SPEC:NAMES': { value: ['alpha', 'beta', 'gamma'] },
  // status-fidelity (?P=SF): the table the browser spec caqtdm-status.e2e.ts serves.
  'SF:NAME': { value: 'SF-01' },
  'SF:LEVEL0': {
    value: 1,
    displayLow: -10,
    displayHigh: 10,
    alarmLow: -8,
    warningLow: -4,
    warningHigh: 4,
    alarmHigh: 8,
  },
  'SF:LEVEL1': { value: 1, displayLow: -10, displayHigh: 10 },
  'SF:LEVEL2': { value: -5, displayLow: -10, displayHigh: 10 },
  'SF:LEVEL3': { value: 9, displayLow: -10, displayHigh: 10 },
  'SF:PRESS': { value: 2, displayLow: -10, displayHigh: 10 },
  'SF:TEMP0': { value: 3, displayLow: 0, displayHigh: 10, severity: 'MAJOR' },
  'SF:TEMP1': { value: 3, displayLow: 0, displayHigh: 10, severity: 'MAJOR' },
  'SF:TEMP2': { value: 3, displayLow: 0, displayHigh: 10 },
  'SF:TEMP3': { value: 4, displayLow: 0, displayHigh: 10 },
  'SF:FLOW0': { value: 0.5, displayLow: 0, displayHigh: 1, severity: 'MAJOR' },
  'SF:FLOW1': { value: 500, displayLow: 0, displayHigh: 1000, severity: 'MINOR' },
  'SF:FLOW2': { value: 0.5, displayLow: 0, displayHigh: 1 },
  'SF:FLOW3': { value: 50, displayLow: 0, displayHigh: 100 },
  'SF:CURRENT': { value: 5 },
  'SF:VALUE0': { value: 3.14159 },
  'SF:VALUE1': { value: 12345.678 },
  'SF:VALUE2': { value: 12345.678 },
  'SF:VALUE3': { value: 12345.678 },
  'SF:VALUE4': { value: 42.5 },
  'SF:VALUE5': { value: 42.7 },
  'SF:VALUE6': { value: -7 },
  'SF:VALUE7': { value: 42 },
  'SF:VALUE8': { value: 255 },
  'SF:VALUE9': { value: 8 },
  'SF:VALUE10': { value: 2.25 },
  'SF:VALUE11': { value: -0.4 },
  'SF:VALUE12': { value: 1e20 },
  'SF:POS': { value: 1.23456 },
  'SF:LOG': { value: 'ready' },
};

// --- screen states: one consistent state per picture -------------------------------

/**
 * A state a screen is shown in: the channels that put it there (over
 * DATA_CHANNELS). Where every channel reads 1, mutually exclusive status texts
 * (CameraExpert "Camera Running" / "Camera Idle" / "Camera Removed", drawn on
 * one spot) would all show; a state serves one consistent set.
 */
export interface ScreenState {
  name: string;
  /** What the state is, for the record. */
  note: string;
  channels: Record<string, MockChannel>;
  /** The views a further state is pictured in (default: every view). */
  views?: readonly string[];
  /**
   * The channels this state serves otherwise than the pass does (not only another
   * value): an enum channel it serves without state strings. Every other channel
   * keeps how the pass serves it (screenStates.test.ts).
   */
  reserves?: readonly string[];
}

const CAM_RUNNING: Record<string, MockChannel> = {
  'CAM:STATUSCODE': { value: 6 },
  'CAM:INIT': { value: 1 },
  'CAM:BUSY': { value: 1 },
  'CAM:CAMREMOVAL': { value: 0 },
  'CAM:READBACKTRIGGER': { value: 0 },
  'CAM:FILESAVEBUSY': { value: 0 },
  'CAM:BUSY_INIT': { value: 0 },
  'CAM:BUSY_CAMERA': { value: 0 },
  'CAM:BUSY_SET_PARAM': { value: 0 },
  'CAM:PIC_BUFFER': { value: 10 },
  'CAM:PIC_MAX': { value: 100 },
};

/**
 * Per screen, its states: the first is the one its views-pass pictures show;
 * each further one gets its own pictures (`<screen>-<view>-state-<name>-data-<theme>.png`).
 * A state is drawn only with rules evaluated (a held rule shows no state).
 */
export const SCREEN_STATES: Readonly<Record<string, readonly ScreenState[]>> = {
  // caQtDM disables a caMessageButton while its disableChannel is not 0
  // (caqtdm_lib.cpp:6807-6813): the guard free, then busy.
  'pages-guarded-sender': [
    {
      name: 'free',
      note: 'guard free: TEST:GUARD:BUSY 0, the guarded button enabled',
      channels: { 'TEST:GUARD:BUSY': { value: 0 } },
    },
    {
      name: 'busy',
      note: 'guard busy: TEST:GUARD:BUSY 1, the guarded button disabled',
      channels: { 'TEST:GUARD:BUSY': { value: 1 } },
    },
  ],
  // The data pictures show ACM:TEST:AO 0.5: the buttons whose disableChannel
  // is ACM:TEST:AO are disabled; at 0 they are enabled and write.
  tests: [
    { name: 'data', note: 'DATA_CHANNELS, ACM:TEST:AO 0.5', channels: {} },
    {
      name: 'ao-zero',
      note: 'ACM:TEST:AO 0: the buttons it disables are enabled',
      channels: { 'ACM:TEST:AO': { value: 0 } },
      views: ['w-516p1', 'w-002p7'],
    },
    // The menus on ACM:TEST:MBBO (w-516p2, w-603 at the end of scroll area w-598)
    // served as a number with no state strings: nothing to pick.
    {
      name: 'stateless-combo',
      note: 'ACM:TEST:MBBO served without state strings',
      channels: { 'ACM:TEST:MBBO': { enumChoices: undefined, valueKind: 'scalar' } },
      reserves: ['ACM:TEST:MBBO'],
      views: ['w-516p2', 'w-598end'],
    },
    // ACM:COUNT:1 at 0 shows w-014 and w-016 (w-004p0); above 1, w-031 (w-004p1),
    // w-060 (w-004p2) and w-160 (w-154p1). The data pictures hold the mock's 1.
    {
      name: 'count-zero',
      note: 'ACM:COUNT:1 0: the texts shown at 0',
      channels: { 'ACM:COUNT:1': { value: 0 } },
      views: ['w-004p0'],
    },
    {
      name: 'count-two',
      note: 'ACM:COUNT:1 2: the widgets shown above 1',
      channels: { 'ACM:COUNT:1': { value: 2 } },
      views: ['w-004p1', 'w-004p2', 'w-154p1'],
    },
  ],
  CameraExpert: [
    {
      name: 'running',
      note: 'initialised, status code 6 (running), busy, trigger off, no transfer, buffer 10 %',
      channels: CAM_RUNNING,
    },
    {
      name: 'idle',
      note: 'initialised, status code 2 (idle), not busy',
      channels: { ...CAM_RUNNING, 'CAM:STATUSCODE': { value: 2 }, 'CAM:BUSY': { value: 0 } },
    },
    {
      name: 'removed',
      note: 'camera removed, not initialised, status code 0, not busy',
      channels: {
        ...CAM_RUNNING,
        'CAM:CAMREMOVAL': { value: 1 },
        'CAM:INIT': { value: 0 },
        'CAM:STATUSCODE': { value: 0 },
        'CAM:BUSY': { value: 0 },
      },
    },
    {
      name: 'transfer',
      note: 'running with trigger on, data transfer running, buffer 95 % (full), setting parameters',
      channels: {
        ...CAM_RUNNING,
        'CAM:READBACKTRIGGER': { value: 1 },
        'CAM:FILESAVEBUSY': { value: 1 },
        'CAM:PIC_BUFFER': { value: 95 },
        'CAM:BUSY_SET_PARAM': { value: 1 },
      },
    },
    // CAM:QUERY names the camera; caQtDM shows each camera's frames by a regular
    // expression on that text (visibilityCalc %/PCOHS/, CameraExpert.ui:369;
    // %/PYLON/, :511; %/ANDOR/, :3972). Unserved, it reads as the mock's 1 and
    // every camera's frames stay hidden: one state per camera pictures them.
    ...(['PCOHS', 'PYLON', 'ANDOR'] as const).map((camera) => ({
      name: camera.toLowerCase(),
      note: `running, CAM:QUERY ${camera}: the ${camera} frames shown`,
      channels: { ...CAM_RUNNING, 'CAM:QUERY': { value: camera, valueKind: 'string' as const } },
    })),
    // Initialising: the busy texts (w-059 BUSY_INIT, w-060 BUSY_CAMERA) and the
    // not-initialised text (w-114, INIT 0 and CAMREMOVAL 0) show only here.
    {
      name: 'initialising',
      note: 'not initialised, not removed, status code 0, busy initialising the camera',
      channels: {
        ...CAM_RUNNING,
        'CAM:INIT': { value: 0 },
        'CAM:STATUSCODE': { value: 0 },
        'CAM:BUSY_INIT': { value: 1 },
        'CAM:BUSY_CAMERA': { value: 1 },
      },
      views: ['all'],
    },
  ],
  // GM84:#VISIBILITY steps MAIN's visibility test (w-002p2), 0..5: each value
  // shows its own widgets (== k), and 5 every one shown above a value (> k). The
  // data pictures hold the mock's default 1; one state per other value.
  // GM84:TEST-AO above 1 shows the polygons w-046 (w-002p0) and w-657 (w-002p8).
  'Display/TST-CAQTDM-MAIN': [
    { name: 'data', note: 'DATA_CHANNELS, GM84:#VISIBILITY at the mock default 1', channels: {} },
    ...([0, 2, 3, 4, 5] as const).map((value) => ({
      name: `visibility-${value}`,
      note: `GM84:#VISIBILITY ${value}: the widgets shown at ${value}`,
      channels: { 'GM84:#VISIBILITY': { value } },
      views: ['w-002p2'],
    })),
    {
      name: 'ao-two',
      note: 'GM84:TEST-AO 2: the polygons shown above 1',
      channels: { 'GM84:TEST-AO': { value: 2 } },
      views: ['w-002p0', 'w-002p8'],
    },
  ],
};

/**
 * The channels served in a state: each state channel's fields over how the pass
 * serves it, so a state sets a value and never drops what makes a channel an
 * enum (its strings) or anything else the pass serves.
 */
export function inState(
  served: Readonly<Record<string, MockChannel>>,
  state: Readonly<Record<string, MockChannel>>
): Record<string, MockChannel> {
  const out: Record<string, MockChannel> = { ...served };
  for (const [pv, ch] of Object.entries(state)) out[pv] = { ...served[pv], ...ch };
  return out;
}

// --- enum channels: one table for the views and the writers pass ---------------------------------

/**
 * The strings a channel behind a widget that draws only from enum strings (caChoice,
 * caMenu) is served with when no record of caQtDM's test IOC states them. Served as the
 * mock's number 1 with no strings, such a widget draws one blank button: caQtDM fills
 * its cells only from an ENUM channel's strings (caqtdm_lib.cpp:5715-5718).
 */
const GENERIC_ENUM: readonly string[] = ['Zero', 'One', 'Two', 'Three'];

/**
 * The enum records of caQtDM's test IOC (bi/bo ZNAM, ONAM; mbbi/mbbo ZRST..FFST) under the
 * names the corpus serves them by. A name with a macro prefix (`${DEVICE}` = GM84, `${A}` =
 * QUAD1) takes the template record `$(LBL):<rest>`.
 */
export const ENUM_RECORDS: Readonly<Record<string, readonly string[]>> = {
  // caQtDM_Tests/mySimulation.db:161 (bo)
  'ACM:TEST:BO': ['false', 'true'],
  // caQtDM_Tests/mySimulation.db:1036 (bo)
  'ACM:TEST:BO1': ['DONE', 'HOME'],
  // caQtDM_Tests/mySimulation.db:369 (mbbo)
  'ACM:TEST:MBBO': [
    '100.00 Hz',
    '50.00 Hz',
    '33.33 Hz',
    '25.00 Hz',
    '16.66 Hz',
    '10.00 Hz',
    '8.33 Hz',
    '5.00 Hz',
    '2.50 Hz',
    '1.00 Hz',
  ],
  // caQtDM_Tests/IOC/caQtDM_testPV.template:398 (bo $(LBL):OP:demoBI; mySimulation.db:900 has the same strings)
  'GM84:OP:demoBI': ['Off', 'On'],
  // caQtDM_Tests/IOC/caQtDM_testPV.template:330 (mbbi $(LBL):TEST-LT-MODE)
  'GM84:TEST-LT-MODE': ['RESET', 'HIGH MINOR', 'GRID_SCAN', 'HELICAL_SCAN', 'LOCKED'],
  // caQtDM_Tests/IOC/caQtDM_otherPV.template:9 (mbbo $(LBL):TEST:MBBO; its ONST is empty)
  'QTDN:TEST:MBBO': ['OFF', '', 'RESET'],
  // caQtDM_Tests/mySimulation.db:544, 554, 605, 615 (mbbi STA:2, mbbo COM:2; ZRST..TWST)
  'QUAD1:STA:2': ['OFF', 'ON', 'RESET'],
  'QUAD1:COM:2': ['OFF', 'ON', 'RESET'],
  'QUAD2:STA:2': ['OFF', 'ON', 'RESET'],
  'QUAD2:COM:2': ['OFF', 'ON', 'RESET'],
};

/**
 * What the writers pass types into a text entry on `channel`: on an enum channel the label of
 * a state it is not in, as the entry writes no other text there, else `7`.
 */
export function typedText(channel: MockChannel | undefined): string {
  const labels = channel?.enumChoices ?? [];
  return labels.find((label, state) => label.trim() !== '' && state !== channel?.value) ?? '7';
}

/** A channel served as an enum: state 0 of its record's strings, else of {@link GENERIC_ENUM}. */
export function enumChannel(pv: string): MockChannel {
  return { value: 0, enumChoices: ENUM_RECORDS[pv] ?? GENERIC_ENUM };
}
