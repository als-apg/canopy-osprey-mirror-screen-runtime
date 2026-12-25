// Every channel name the census still holds with an unexpanded macro (${X} or
// $(X)) after each screen is opened with its SCREEN_QUERY macros. Only the
// includes whose host leaves the macro unset in the original .ui may hold one:
// a new screen or a changed query that brings another in fails the inventory.

import { expandScreen, nodeChannels } from '@slaclab/canopy-screen-runtime';
import { describe, expect, it } from 'vitest';
import {
  CLASS_I_MACRO_NAMES,
  SCREEN_QUERY,
  checkMacroCensus,
  unexpandedMacroNames,
} from './inventory.mjs';

type Node = { id: string; type: string; props?: Record<string, unknown>; children?: Node[] };

const doc = (id: string, children: Node[], macros?: { name: string; default: string }[]) => ({
  schemaVersion: '1.0',
  kind: 'screen',
  id,
  metadata: { title: id, source: { type: 'caqtdm-converter' }, size: { width: 200, height: 100 } },
  macros: macros ?? [],
  root: { id: 'root', type: 'absolute-canvas', props: {}, children },
});

const quad = doc(
  'quad',
  [
    { id: 'w-2', type: 'pv-spinbox', props: { pv: '${A}:SOL' } },
    { id: 'w-3', type: 'pv-label', props: { pv: 'PLAIN:RB' } },
  ],
  [{ name: 'A', default: '${A}' }]
);

const host = doc('host', [
  {
    id: 'w-10',
    type: 'embedded-display',
    props: { file: 'quad.screen.json', macros: { A: 'Q1' } },
  },
  {
    id: 'w-11',
    type: 'embedded-display',
    props: { file: 'quad.screen.json', macros: { A: '${Q}' } },
  },
  {
    id: 'w-12',
    type: 'embedded-display',
    props: { file: 'quad.screen.json', macros: { A: '$(Q)' } },
  },
]);

const namesOf = async (screen: ReturnType<typeof doc>, macros: Record<string, string> = {}) => {
  const { nodes } = await expandScreen(screen, {
    macros,
    displayId: 'census',
    screenPath: `${screen.id}.screen.json`,
    resolveScreen: async () => quad,
  });
  return unexpandedMacroNames(screen.id, nodes, nodeChannels);
};

describe('macro census', () => {
  it('lists each instance name that still holds a macro, in both forms, and no plain name', async () => {
    expect(await namesOf(host)).toEqual(['host /1:w-11 ${Q}:SOL', 'host /2:w-12 $(Q):SOL']);
  });

  it('lists nothing once the screen is opened with the macro', async () => {
    expect(await namesOf(quad)).toEqual(["quad '' ${A}:SOL"]);
    expect(await namesOf(quad, { A: 'Q1' })).toEqual([]);
  });

  it('passes on exactly the allowed names and names every extra or missing one', () => {
    const allowed = ['s /1:w-1 ${X}:A'];
    expect(() => checkMacroCensus(['s /1:w-1 ${X}:A'], allowed)).not.toThrow();
    expect(() => checkMacroCensus(['s /1:w-1 ${X}:A', "t '' ${Y}"], allowed)).toThrow(
      /t '' \$\{Y\}/
    );
    expect(() => checkMacroCensus([], allowed)).toThrow(/s \/1:w-1 \$\{X\}:A/);
  });

  it('allows only the two includes whose host leaves the macro unset (tests /2:w-102, /17:w-141)', () => {
    expect(CLASS_I_MACRO_NAMES).toHaveLength(10);
    expect(
      CLASS_I_MACRO_NAMES.filter((n: string) => n.startsWith('tests /2:w-102 ${QUAD}:'))
    ).toHaveLength(9);
    expect(CLASS_I_MACRO_NAMES).toContain('tests /17:w-141 ${PV6}');
  });

  it('opens tests as its label instructs and each child screen with its parent macros', () => {
    expect(SCREEN_QUERY).toMatchObject({
      tests: '?PV1=ACM:BPM1&PV2=ACM:BPM2&PV3=ACM:BPM3&PV4=ACM:BPM4&PV5=ACM:BPM5',
      object_quad: '?A=QUAD1',
      'test.prc': '?A=QUAD1',
      bpmsingle: '?PV=ACM:BPM1',
      bpminclude_child1: '?PV1=ACM:BPM1',
      popup: '?DEVICE=ACM:COUNT:1',
      'Display/TST-CAQTDM-VI-INCL': '?DEVICE=GM84',
    });
  });
});
