import { COVER_MODES } from './nodeCoverage.mjs';

const BOTH = COVER_MODES;

/**
 * The nodes of the census drawn in no picture of a part (nodeCoverage.mjs), each
 * with the parts it is listed for (`modes`: data, disconnected) and its reason.
 * `writer` says whether the inventory counts the node as a writer; the writers
 * listed for the data part are UNDRAWN_WRITERS (viewsJoin.mjs). Anything added
 * here is a fact about the screen, never a way to pass the check.
 */
export const UNDRAWN_NODES = [
  {
    screen: 'tables-clock-bitnames',
    instance: '',
    node: 'w-002',
    writer: false,
    modes: BOTH,
    why: 'a pv-label of size 0 x 0 at 0, 0 on loc://fxsoft (tables-clock-bitnames.screen.json): nothing to draw',
  },
  {
    screen: 'gauges-value-peak',
    instance: '',
    node: 'w-002',
    writer: false,
    modes: BOTH,
    why: 'a pv-label of size 0 x 0 at 0, 0 on loc://fxlevel (gauges-value-peak.screen.json): nothing to draw',
  },
  {
    screen: 'gauges-formats',
    instance: '',
    node: 'w-002',
    writer: false,
    modes: BOTH,
    why: 'a pv-label of size 0 x 0 at 0, 0 on loc://fxpos (gauges-formats.screen.json): nothing to draw',
  },
  {
    screen: 'gauges-formats',
    instance: '',
    node: 'w-003',
    writer: false,
    modes: BOTH,
    why: 'a pv-label of size 0 x 0 at 0, 0 on loc://fxneg (gauges-formats.screen.json): nothing to draw',
  },
  {
    screen: 'plots-styles',
    instance: '',
    node: 'w-002',
    writer: false,
    modes: BOTH,
    why: 'a pv-label of size 0 x 0 at 0, 0 on loc://fxy1 (plots-styles.screen.json): nothing to draw',
  },
  {
    screen: 'plots-styles',
    instance: '',
    node: 'w-003',
    writer: false,
    modes: BOTH,
    why: 'a pv-label of size 0 x 0 at 0, 0 on loc://fxy2 (plots-styles.screen.json): nothing to draw',
  },
  {
    screen: 'plots-styles',
    instance: '',
    node: 'w-004',
    writer: false,
    modes: BOTH,
    why: 'a pv-label of size 0 x 0 at 0, 0 on loc://fxy3 (plots-styles.screen.json): nothing to draw',
  },
  {
    screen: 'plots-styles',
    instance: '',
    node: 'w-005',
    writer: false,
    modes: BOTH,
    why: 'a pv-label of size 0 x 0 at 0, 0 on loc://fxy4 (plots-styles.screen.json): nothing to draw',
  },
  {
    screen: 'plots-styles',
    instance: '',
    node: 'w-006',
    writer: false,
    modes: BOTH,
    why: 'a pv-label of size 0 x 0 at 0, 0 on loc://fxy5 (plots-styles.screen.json): nothing to draw',
  },
  {
    screen: 'plots-styles',
    instance: '',
    node: 'w-007',
    writer: false,
    modes: BOTH,
    why: 'a pv-label of size 0 x 0 at 0, 0 on loc://fxy6 (plots-styles.screen.json): nothing to draw',
  },
  {
    screen: 'pages-calc-stack',
    instance: '',
    node: 'w-002',
    writer: false,
    modes: BOTH,
    why: 'a pv-label of size 0 x 0 at 0, 0 on formula://page (pages-calc-stack.screen.json): nothing to draw',
  },
  {
    screen: 'pages-guarded-sender',
    instance: '',
    node: 'w-003',
    writer: false,
    modes: BOTH,
    why: 'a pv-label of size 0 x 0 at 0, 0 on formula://sum (pages-guarded-sender.screen.json): nothing to draw',
  },
  {
    screen: 'CameraExpert',
    instance: '',
    node: 'w-044',
    writer: true,
    modes: BOTH,
    why: 'zero width in the .ui too (caTextEntry_0, geometry 0, 0, 0 x 15, CameraExpert.ui:183-189): caQtDM draws nothing either',
  },
];

/** The writers of UNDRAWN_NODES listed for the data part: the writers no data view draws. */
export const UNDRAWN_WRITERS = UNDRAWN_NODES.filter((n) => n.writer && n.modes.includes('data'));
