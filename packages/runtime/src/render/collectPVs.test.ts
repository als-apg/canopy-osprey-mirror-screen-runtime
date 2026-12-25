// collectScreenPVs: the PVs a rendered screen shows, read from the IR with
// the renderer's macro and embedding rules.

import { describe, expect, it, vi } from 'vitest';
import type {
  FormulaDeclaration,
  MacroDeclaration,
  PropertyValue,
  Rule,
  ScreenJSON,
  WidgetNode,
} from '@slaclab/canopy-screen-ir';
import {
  collectScreenPVs,
  embedFile,
  embedOrder,
  expandScreen,
  isPlainScreenPath,
  mappedTypes,
  nodeChannels,
  ruleChannels,
  walkMounted,
} from './collectPVs.js';
import type { ScreenPVGroup } from './collectPVs.js';
import { substituteMacros, substituteProps, VALUE_END, VALUE_START } from '../macros.js';

let ids = 0;

function w(
  type: string,
  props: Record<string, PropertyValue> = {},
  extra: { children?: WidgetNode[]; rules?: Rule[] } = {}
): WidgetNode {
  ids += 1;
  return {
    id: `w${ids}`,
    type,
    props,
    geometry: { x: 0, y: 0, width: 10, height: 10 },
    ...extra,
  };
}

function doc(
  id: string,
  children: WidgetNode[],
  extra: { macros?: MacroDeclaration[]; formulas?: FormulaDeclaration[]; title?: string } = {}
): ScreenJSON {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id,
    metadata: {
      title: extra.title ?? id,
      source: { type: 'hand-authored' },
      size: { width: 100, height: 100 },
    },
    macros: extra.macros ?? [],
    ...(extra.formulas ? { formulas: extra.formulas } : {}),
    root: { ...w('absolute-canvas'), children },
  } as ScreenJSON;
}

const names = (groups: ScreenPVGroup[]) => groups.map((g) => g.pvs.map((p) => p.name));

function resolver(screens: Record<string, ScreenJSON>) {
  return vi.fn(async (ref: string) => {
    const screen = screens[ref];
    if (!screen) throw new Error(`404 ${ref}`);
    return screen;
  });
}

describe('collectScreenPVs on one screen', () => {
  it("lists a pv-array-plot's y_channels in order, once each, as plot PVs", async () => {
    const screen = doc('top', [
      w('pv-array-plot', {
        mode: 'bar',
        scale: 1e6,
        curves: [
          { name: 'X', y_channels: ['${S}:BPM:1:X', '${S}:BPM:2:X', 'loc://skip', ''] },
          { name: 'Y', y_channels: ['${S}:BPM:1:Y', '${S}:BPM:1:X'] },
        ],
      }),
      w('pv-label', { pv: 'SR:BPM:2:X' }),
    ]);
    const groups = await collectScreenPVs(screen, { macros: { S: 'SR' } });
    expect(groups[0]!.pvs).toEqual([
      { name: 'SR:BPM:1:X', role: 'plot' },
      { name: 'SR:BPM:2:X', role: 'plot' },
      { name: 'SR:BPM:1:Y', role: 'plot' },
    ]);
  });

  it("lists a pv-table's channels in order, once each, as readbacks", async () => {
    const screen = doc('top', [
      w('pv-table', { channels: ['${S}:A', '${S}:B', 'loc://skip', '', '${S}:A'] }),
    ]);
    const groups = await collectScreenPVs(screen, { macros: { S: 'SR' } });
    expect(groups[0]!.pvs).toEqual([
      { name: 'SR:A', role: 'readback' },
      { name: 'SR:B', role: 'readback' },
    ]);
  });

  it('lists an analog clock pv and a byte LED labelsChannel', async () => {
    const screen = doc('top', [
      w('analog-clock', { pv: 'T:CLOCK' }),
      w('pv-byte-led', { pv: 'B:WORD', labelsChannel: 'B:NAMES' }),
    ]);
    const groups = await collectScreenPVs(screen, {});
    expect(groups[0]!.pvs.map((pv) => pv.name)).toEqual(['T:CLOCK', 'B:WORD', 'B:NAMES']);
  });

  it("lists a live image's ROI channel lists macro-expanded, every data widget's PVs as readbacks", async () => {
    const screen = doc('top', [
      w('live-image', {
        pv: '${CAM}:DATA',
        widthChannel: '${CAM}:W',
        heightChannel: '${CAM}:H',
        roiReadChannels: ['${CAM}:RX', '${CAM}:RY', '', 'loc://roi'],
        roiWriteChannels: ['${CAM}:WX', '${CAM}:WY', '${CAM}:WW', '${CAM}:WH'],
        roiWriteType: 'center-size',
      }),
      w('waveform-table', { pv: '${CAM}:WAVE' }),
      w('waterfall-plot', { pv: '${CAM}:WAVE2', countChannel: '${CAM}:N' }),
    ]);
    const groups = await collectScreenPVs(screen, { macros: { CAM: 'CAM1' } });
    expect(groups[0]!.pvs).toEqual(
      [
        'CAM1:DATA',
        'CAM1:W',
        'CAM1:H',
        'CAM1:RX',
        'CAM1:RY',
        'CAM1:WX',
        'CAM1:WY',
        'CAM1:WW',
        'CAM1:WH',
        'CAM1:WAVE',
        'CAM1:WAVE2',
        'CAM1:N',
      ].map((name) => ({ name, role: 'readback' }))
    );
  });

  it('reads any *Channels array prop as channels, and a boolean one as none', () => {
    expect(
      nodeChannels('live-image', {
        roiReadChannels: [' A ', 'B'],
        roiWriteChannels: ['C'],
        hoverShowsChannels: true,
      })
    ).toEqual(['A', 'B', 'C']);
  });

  it('lists every widget channel once, in document order, with its role', async () => {
    const screen = doc('top', [
      w('pv-label', { pv: '${P}:CURRENT' }),
      w(
        'group',
        {},
        {
          children: [
            w('pv-button', { pv: '${P}:RESET', readbackPV: '${P}:STATE' }),
            w('pv-led', { pv: '${P}:OK' }),
          ],
        }
      ),
      w('waveform-plot', { curves: [{ y_channel: 'WF:A', color: '#f00' }] }),
      w('xy-plot', { curves: [{ x_channel: 'BPM:X', y_channel: 'BPM:Y' }] }),
      w('pv-slider', { pv: '${P}:CURRENT', limitsFromPV: true }),
      w('pv-meter', { pvName: 'METER:1' }),
    ]);
    const groups = await collectScreenPVs(screen, { macros: { P: 'GTL:QF1' } });
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ key: '', title: 'top', detail: '', depth: 0 });
    expect(groups[0]!.pvs).toEqual([
      { name: 'GTL:QF1:CURRENT', role: 'readback' },
      { name: 'GTL:QF1:RESET', role: 'control' },
      { name: 'GTL:QF1:STATE', role: 'control' },
      { name: 'GTL:QF1:OK', role: 'status' },
      { name: 'WF:A', role: 'plot' },
      { name: 'BPM:X', role: 'plot' },
      { name: 'BPM:Y', role: 'plot' },
      { name: 'METER:1', role: 'readback' },
    ]);
  });

  it("lists a regular-button's readback as status, never its actions' channels", async () => {
    const screen = doc('top', [
      w('regular-button', {
        label: 'Reset',
        readbackPV: 'GTL:STATE',
        actions: [{ type: 'write_pv', pvName: 'GTL:RESET', value: '1' }],
      }),
    ]);
    expect((await collectScreenPVs(screen))[0]!.pvs).toEqual([
      { name: 'GTL:STATE', role: 'status' },
    ]);
  });

  it('skips loc://, unresolved macros, blanks, actions and unknown widgets', async () => {
    const screen = doc('top', [
      w('pv-label', { pv: 'loc://tab<VDouble>(0)' }),
      w('pv-label', { pv: '${MISSING}:X' }),
      w('pv-label', { pv: '  ' }),
      w('regular-button', {
        text: 'Go',
        actions: [{ type: 'write_pv', pvName: 'WRITE:ONLY', value: '1' }],
      }),
      w('unknown-widget', { originalClass: 'Foo', originalProps: { channel: 'HIDDEN:PV' } }),
      w('text-label', { text: 'A:B looks like a PV' }),
      w('pv-label', { pv: ' KEPT:PV ' }),
    ]);
    expect(names(await collectScreenPVs(screen))).toEqual([['KEPT:PV']]);
  });

  it('uses the screen defaults under the caller macros', async () => {
    const screen = doc('top', [w('pv-label', { pv: '${P}${R}VAL' })], {
      macros: [
        { name: 'P', default: 'ALS:' },
        { name: 'R', default: 'KNOB:' },
      ],
    });
    expect(names(await collectScreenPVs(screen))).toEqual([['ALS:KNOB:VAL']]);
    expect(names(await collectScreenPVs(screen, { macros: { R: 'X:' } }))).toEqual([['ALS:X:VAL']]);
  });

  it('lists the PVs rules watch, and formula inputs in place of formula:// names', async () => {
    const formulas: FormulaDeclaration[] = [
      { name: 'paddles', expression: '{0} <= 0', bindings: { '0': '${P}:Paddles' } },
      { name: 'sum', expression: '{a}+{b}', bindings: { a: 'IN:A', b: 'formula://paddles' } },
      { name: 'unused', expression: '{0}', bindings: { '0': 'NEVER:SHOWN' } },
    ];
    const conditional: Rule = {
      id: 'r1',
      name: 'colour',
      targetProperty: 'foregroundColor',
      default: null,
      pvs: [
        { name: '${P}:Alarm', trigger: true },
        { name: 'loc://x', trigger: true },
      ],
      conditions: [{ expression: '{0} > 0', value: '#f00' }],
    };
    const formulaRule: Rule = {
      id: 'r2',
      name: 'vis',
      targetProperty: 'visible',
      default: true,
      formula: 'paddles',
    };
    const screen = doc(
      'top',
      [
        w('text-label', { text: 'x' }, { rules: [conditional, formulaRule] }),
        w('pv-label', { pv: 'formula://sum' }),
      ],
      { formulas, macros: [{ name: 'P', default: 'CCD' }] }
    );
    expect((await collectScreenPVs(screen))[0]!.pvs).toEqual([
      { name: 'CCD:Alarm', role: 'rule' },
      { name: 'CCD:Paddles', role: 'formula' },
      { name: 'IN:A', role: 'formula' },
    ]);
    // A rule may also name its formula with the formula:// prefix.
    const prefixed = { ...formulaRule, formula: 'formula://paddles' };
    const { groups, nodes } = await expandScreen(
      doc('top', [w('text-label', { text: 'x' }, { rules: [prefixed] })], {
        formulas,
        macros: [{ name: 'P', default: 'CCD' }],
      })
    );
    expect(groups[0]!.pvs).toEqual([{ name: 'CCD:Paddles', role: 'formula' }]);
    expect(nodes.flatMap((n) => n.ruleChannels)).toEqual(['CCD:Paddles']);
  });
});

describe('collectScreenPVs through embedded screens', () => {
  const bpm = doc('bpm', [w('pv-label', { pv: '${BPM_X}' }), w('pv-label', { pv: '${BPM_Y}' })], {
    title: 'BPM',
  });
  const tv = doc('tv', [w('pv-led', { pv: '${paddle_in}' }), w('pv-label', { pv: 'SHARED:PV' })], {
    title: 'TV',
  });

  function gtl(): ScreenJSON {
    return doc(
      'gtl',
      [
        w('pv-label', { pv: 'SHARED:PV' }),
        w('embedded-display', {
          file: 'embedded/_bpm.screen.json',
          macros: { BPM_X: '${L}:BPM1:X', BPM_Y: '${L}:BPM1:Y' },
        }),
        w('embedded-display', {
          file: 'embedded/_tv.screen.json',
          macros: { TV: 'TV1', paddle_in: 'irm:007:B23Out' },
        }),
        w('embedded-display', {
          file: 'embedded/_bpm.screen.json',
          macros: { BPM_X: '${L}:BPM2:X', BPM_Y: '${L}:BPM2:Y' },
        }),
      ],
      { title: 'GTL', macros: [{ name: 'L', default: 'GTL' }] }
    );
  }

  it('gives each instance its group, with its macros expanded, in document order', async () => {
    const resolveScreen = resolver({
      'embedded/_bpm.screen.json': bpm,
      'embedded/_tv.screen.json': tv,
    });
    const groups = await collectScreenPVs(gtl(), { resolveScreen });
    expect(groups.map((g) => [g.title, g.depth, g.detail])).toEqual([
      ['GTL', 0, ''],
      ['BPM', 1, 'BPM_X=GTL:BPM1:X, BPM_Y=GTL:BPM1:Y'],
      ['TV', 1, 'TV=TV1, paddle_in=irm:007:B23Out'],
      ['BPM', 1, 'BPM_X=GTL:BPM2:X, BPM_Y=GTL:BPM2:Y'],
    ]);
    // SHARED:PV is listed once, in the first group that shows it.
    expect(names(groups)).toEqual([
      ['SHARED:PV'],
      ['GTL:BPM1:X', 'GTL:BPM1:Y'],
      ['irm:007:B23Out'],
      ['GTL:BPM2:X', 'GTL:BPM2:Y'],
    ]);
    expect(new Set(groups.map((g) => g.key)).size).toBe(groups.length);
  });

  it('resolves an embed macro that names a later macro of the same list', async () => {
    const leafDoc = doc('leaf', [w('pv-label', { pv: '${GC}' })], { title: 'leaf' });
    const top = doc(
      'top',
      [
        w('embedded-display', {
          file: 'leaf.screen.json',
          macros: { GC: '${SECTOR}:GC1', SECTOR: 'AB01' },
        }),
      ],
      { macros: [{ name: 'SECTOR', default: '' }] }
    );
    const groups = await collectScreenPVs(top, {
      resolveScreen: resolver({ 'leaf.screen.json': leafDoc }),
    });
    expect(groups[1]?.detail).toBe('GC=AB01:GC1, SECTOR=AB01');
    expect(names(groups)).toEqual([[], ['AB01:GC1']]);
  });

  it('resolves nested refs against the declaring document and passes macros down', async () => {
    const inner = doc('inner', [w('pv-label', { pv: '${DEV}:${SIG}' })], { title: 'inner' });
    const middle = doc(
      'middle',
      [w('embedded-display', { file: '../parts/inner.screen.json', macros: { SIG: 'RB' } })],
      { title: 'middle' }
    );
    const top = doc('top', [
      w('embedded-display', { file: 'sub/middle.screen.json', macros: { DEV: 'Q${N}' } }),
    ]);
    const resolveScreen = resolver({
      'sub/middle.screen.json': middle,
      'parts/inner.screen.json': inner,
    });
    const groups = await collectScreenPVs(top, { resolveScreen, macros: { N: '7' } });
    expect(groups.map((g) => [g.title, g.depth])).toEqual([
      ['top', 0],
      ['middle', 1],
      ['inner', 2],
    ]);
    expect(names(groups)[2]).toEqual(['Q7:RB']);
  });

  it('substitutes macros in an embed file reference', async () => {
    const top = doc('top', [w('embedded-display', { file: '${KIND}.screen.json' })], {
      macros: [{ name: 'KIND', default: 'bpm' }],
    });
    const resolveScreen = resolver({ 'bpm.screen.json': bpm });
    await collectScreenPVs(top, { resolveScreen });
    expect(resolveScreen).toHaveBeenCalledWith('bpm.screen.json');
  });

  it('skips embeds that fail, embed themselves, are too deep or speak another schema', async () => {
    const loop = doc('loop', [
      w('pv-label', { pv: 'LOOP:PV' }),
      w('embedded-display', { file: 'loop.screen.json' }),
    ]);
    const other = { ...doc('other', [w('pv-label', { pv: 'OTHER:PV' })]), schemaVersion: '9.0' };
    const top = doc('top', [
      w('embedded-display', { file: 'missing.screen.json' }),
      w('embedded-display', { file: 'loop.screen.json' }),
      w('embedded-display', { file: 'other.screen.json' }),
      w('embedded-display', {}),
    ]);
    const resolveScreen = resolver({
      'loop.screen.json': loop,
      'other.screen.json': other as ScreenJSON,
    });
    const groups = await collectScreenPVs(top, { resolveScreen });
    // The loop is listed once: its self-embed is the cycle the renderer refuses.
    expect(groups.map((g) => g.title)).toEqual(['top', 'loop']);
    expect(names(groups)).toEqual([[], ['LOOP:PV']]);

    const shallow = await collectScreenPVs(top, { resolveScreen, maxDepth: 0 });
    expect(shallow.map((g) => g.title)).toEqual(['top']);
  });

  it('collects across 1.0 and 1.1 documents embedded in both directions', async () => {
    const v11 = (d: ScreenJSON) => ({ ...d, schemaVersion: '1.1' }) as ScreenJSON;
    const leaf10 = doc('leaf10', [w('pv-label', { pv: 'LEAF10:PV' })]);
    const mid11 = v11(
      doc('mid11', [
        w('pv-label', { pv: 'MID11:PV' }),
        w('embedded-display', { file: 'leaf10.screen.json' }),
      ])
    );
    const top10 = doc('top10', [w('embedded-display', { file: 'mid11.screen.json' })]);
    const resolveScreen = resolver({
      'mid11.screen.json': mid11,
      'leaf10.screen.json': leaf10,
    });
    const groups = await collectScreenPVs(top10, { resolveScreen });
    expect(groups.map((g) => g.title)).toEqual(['top10', 'mid11', 'leaf10']);
    expect(names(groups)).toEqual([[], ['MID11:PV'], ['LEAF10:PV']]);

    const top11 = v11(doc('top11', [w('embedded-display', { file: 'leaf10.screen.json' })]));
    const fromNew = await collectScreenPVs(top11, { resolveScreen });
    expect(names(fromNew)).toEqual([[], ['LEAF10:PV']]);
  });

  it('skips an embed that declares an unsupported 1.2', async () => {
    const future = { ...doc('future', [w('pv-label', { pv: 'FUTURE:PV' })]), schemaVersion: '1.2' };
    const top = doc('top', [w('embedded-display', { file: 'future.screen.json' })]);
    const resolveScreen = resolver({ 'future.screen.json': future as ScreenJSON });
    const groups = await collectScreenPVs(top, { resolveScreen });
    expect(groups.map((g) => g.title)).toEqual(['top']);
  });

  it('lists only the top screen without a resolver', async () => {
    expect((await collectScreenPVs(gtl())).map((g) => g.title)).toEqual(['GTL']);
  });

  it('asks the resolver once per embedded instance', async () => {
    const resolveScreen = resolver({
      'embedded/_bpm.screen.json': bpm,
      'embedded/_tv.screen.json': tv,
    });
    await collectScreenPVs(gtl(), { resolveScreen });
    expect(resolveScreen).toHaveBeenCalledTimes(3);
  });
});

describe('expandScreen: the nodes the renderer mounts', () => {
  it('lists no base-hidden node, nothing under one, and expands no base-hidden embed', async () => {
    const rule = {
      id: 'r1',
      name: 'r1',
      targetProperty: 'color',
      default: '#000',
      pvs: [{ name: 'HID:RULE', trigger: true }],
      conditions: [{ expression: '{0} == 1', value: '#f00' }],
    } as unknown as Rule;
    const e1 = w('embedded-display', { file: 'e1.screen.json', visible: false });
    const e2 = w('embedded-display', { file: 'e2.screen.json' });
    const e3 = w('embedded-display', { file: 'e3.screen.json' });
    const top = doc('top', [
      e1,
      w('group', { visible: false }, { children: [e2, w('pv-label', { pv: 'HID:UNDER' })] }),
      w('pv-label', { pv: 'HID:OWN', visible: false }, { rules: [rule] }),
      e3,
    ]);
    const resolveScreen = resolver({
      'e1.screen.json': doc('e1', [w('pv-label', { pv: 'E1:PV' })]),
      'e2.screen.json': doc('e2', [w('pv-label', { pv: 'E2:PV' })]),
      'e3.screen.json': doc('e3', [w('pv-label', { pv: 'E3:PV' })]),
    });
    const { nodes, groups } = await expandScreen(top, { resolveScreen });

    expect(resolveScreen.mock.calls.map(([ref]) => ref)).toEqual(['e3.screen.json']);
    expect(nodes.map((n) => [n.instance, n.type])).toEqual([
      ['', 'absolute-canvas'],
      ['', 'embedded-display'],
      [`/1:${e3.id}`, 'absolute-canvas'],
      [`/1:${e3.id}`, 'pv-label'],
    ]);
    expect(nodes[1]!.nodeId).toBe(e3.id);
    expect(groups.map((g) => g.key)).toEqual(['', `/1:${e3.id}`]);
    expect(names(groups)).toEqual([[], ['E3:PV']]);
  });

  it('leaves out what the host hides, its subtree and its embeds, and keeps the keys', async () => {
    const e1 = w('embedded-display', { file: 'e1.screen.json' });
    const e2 = w('embedded-display', { file: 'e2.screen.json' });
    const inner = w('pv-label', { pv: 'NOTE:INNER' });
    const note = w('group', {}, { children: [w('pv-label', { pv: 'NOTE:OWN' }), e1, inner] });
    const shown = w('pv-label', { pv: 'SHOWN' });
    const top = doc('top', [note, shown, e2]);
    const screens = {
      'e1.screen.json': doc('e1', [w('pv-label', { pv: 'E1:PV' })]),
      'e2.screen.json': doc('e2', [w('pv-label', { pv: 'E2:PV' })]),
    };
    const all = await expandScreen(top, { resolveScreen: resolver(screens) });
    const resolveScreen = resolver(screens);
    const hiding = await expandScreen(top, {
      resolveScreen,
      hideNode: (node) => node === note || node === inner,
    });

    expect(resolveScreen.mock.calls.map(([ref]) => ref)).toEqual(['e2.screen.json']);
    expect(names(hiding.groups)).toEqual([['SHOWN'], ['E2:PV']]);
    // A later embed keeps the key it has with nothing hidden, as the renderer's.
    expect(all.groups.map((g) => g.key)).toEqual(['', `/0:${e1.id}`, `/1:${e2.id}`]);
    expect(hiding.groups.map((g) => g.key)).toEqual(['', `/1:${e2.id}`]);
    // The outermost hidden nodes only.
    expect(hiding.hidden.map((n) => n.nodeId)).toEqual([note.id]);
    expect(all.hidden).toEqual([]);
  });

  it('does not descend into embeds, unknown widgets or unmapped types, and drops their PVs', async () => {
    const top = doc('top', [
      w('embedded-display', { file: '' }, { children: [w('pv-label', { pv: 'UNDER:EMBED' })] }),
      w(
        'unknown-widget',
        { originalClass: 'Foo' },
        { children: [w('pv-label', { pv: 'UNDER:UNKNOWN' })] }
      ),
      w(
        'no-such-type',
        { pv: 'UNMAPPED:OWN' },
        { children: [w('pv-label', { pv: 'UNDER:UNMAPPED' })] }
      ),
      w('group', {}, { children: [w('pv-label', { pv: 'UNDER:GROUP' })] }),
    ]);
    const { nodes, groups } = await expandScreen(top);
    expect(nodes.map((n) => n.type)).toEqual([
      'absolute-canvas',
      'embedded-display',
      'unknown-widget',
      'no-such-type',
      'group',
      'pv-label',
    ]);
    expect(names(groups)).toEqual([['UNDER:GROUP']]);
  });

  it('gives each node its instance, base props and declaring document', async () => {
    const child = doc('child', [w('pv-label', { pv: '${D}:RB' })]);
    const embed = w('embedded-display', { file: 'sub/child.screen.json', macros: { D: 'Q1' } });
    const top = doc('top', [w('embedded-display', { file: 'gone.screen.json' }), embed]);
    const resolveScreen = resolver({ 'screens/sub/child.screen.json': child });
    const { nodes } = await expandScreen(top, {
      resolveScreen,
      screenPath: 'screens/top.screen.json',
    });
    const leaf = nodes[nodes.length - 1]!;
    // The failed first embed keeps index 0, so this instance is index 1.
    expect(leaf).toEqual({
      instance: `/1:${embed.id}`,
      nodeId: child.root.children![0]!.id,
      type: 'pv-label',
      props: { pv: 'Q1:RB' },
      screenRef: 'screens/sub/child.screen.json',
      ruleChannels: [],
    });
    expect(nodes[0]!.screenRef).toBe('screens/top.screen.json');
    const viewer = await expandScreen(top, {
      resolveScreen: resolver({ 'sub/child.screen.json': child }),
    });
    expect(viewer.nodes[0]!.screenRef).toBe('');
    expect(viewer.nodes[viewer.nodes.length - 1]!.screenRef).toBe('sub/child.screen.json');
  });

  it('substitutes an embed file twice, as the renderer does', async () => {
    const child = doc('child', [w('pv-label', { pv: 'C:PV' })]);
    const top = doc('top', [w('embedded-display', { file: '${F}' })], {
      macros: [{ name: 'F', default: 'x' }],
    });
    const resolveScreen = resolver({ 'leaf.screen.json': child });
    await expandScreen(top, { resolveScreen, macros: { F: '${L}.screen.json', L: 'leaf' } });
    expect(resolveScreen).toHaveBeenCalledWith('leaf.screen.json');
  });
});

describe('the channel helpers', () => {
  it('nodeChannels reads prop channels only, trimmed, keeping loc:// and formula://', () => {
    expect(
      nodeChannels('pv-label', {
        pv: ' A:B ',
        readbackPV: 'loc://x',
        controlPV: 'formula://f',
        channel: '',
        actions: [{ type: 'write_pv', pvName: 'W' }],
        rules: { pv: 'R' },
        text: 'NOT:A:PV',
      })
    ).toEqual(['A:B', 'loc://x', 'formula://f']);
    expect(nodeChannels('unknown-widget', { pv: 'X' })).toEqual([]);
    expect(nodeChannels('embedded-display', { pv: 'X' })).toEqual([]);
    expect(nodeChannels('no-such-type', { pv: 'X' })).toEqual([]);
  });

  it('ruleChannels lists rule PVs and formula bindings per rule, undeduplicated', () => {
    const rules: Rule[] = [
      {
        id: 'a',
        name: 'a',
        targetProperty: 'visible',
        default: true,
        pvs: [
          { name: '${P}:X', trigger: true },
          { name: 'loc://l', trigger: false },
        ],
        conditions: [],
      },
      { id: 'b', name: 'b', targetProperty: 'visible', default: true, formula: 'f' },
    ];
    const formulas: FormulaDeclaration[] = [
      { name: 'f', expression: '{0}+{1}', bindings: { '0': '${P}:X', '1': 'formula://g' } },
    ];
    expect(ruleChannels(rules, formulas, { P: 'S' })).toEqual([
      'S:X',
      'loc://l',
      'S:X',
      'formula://g',
    ]);
    const prefixed = rules.map((r) => ('formula' in r ? { ...r, formula: 'formula://f' } : r));
    expect(ruleChannels(prefixed, formulas, { P: 'S' })).toEqual(
      ruleChannels(rules, formulas, { P: 'S' })
    );
    expect(ruleChannels(undefined, formulas, {})).toEqual([]);
  });

  it('embedOrder indexes the embeds with a base file, in document order', () => {
    const a = w('embedded-display', { file: 'a.screen.json' });
    const empty = w('embedded-display', { file: '' });
    const b = w('embedded-display', { file: '$(K).screen.json' });
    const nested = w('group', {}, { children: [b] });
    const slots = embedOrder(doc('top', [a, empty, nested]), { K: 'b' });
    expect(slots.map((s) => [s.node, s.index, s.file])).toEqual([
      [a, 0, 'a.screen.json'],
      [b, 1, 'b.screen.json'],
    ]);
    expect(embedFile(a, { file: 7 }, {})).toBeUndefined();
  });

  it('a file written with a macro loads only as a plain path, dot segments folded', () => {
    const e = w('embedded-display', { file: '${ROOT}/panel.screen.json' });
    const file = (root: string) =>
      embedFile(e, { file: `${root}/panel.screen.json` }, { ROOT: root });
    expect(file('./https:')).toBeUndefined();
    expect(file('x/../https:')).toBeUndefined();
    expect(file('../https:')).toBeUndefined();
    // A value may hold no dot segment, not even a harmless one.
    expect(file('./x')).toBeUndefined();
    expect(file('x')).toBe('x/panel.screen.json');
    expect(isPlainScreenPath('a/https:/x')).toBe(true);
    expect(isPlainScreenPath('a\\..\\https:/x')).toBe(false);
  });

  it.each([
    ['tab between backslashes', '\\\t\\evil.example/x.json'],
    ['newline between slashes', '/\n/evil.example/x.json'],
    ['leading C0 control and backslashes', '\u0001\\\\evil.example/x.json'],
    ['leading C0 control and slashes', '\u0001//evil.example/x.json'],
    ['two slashes', '//evil.example/x.json'],
    ['two backslashes', '\\\\evil.example/x.json'],
    ['a backslash anywhere', 'a\\b.screen.json'],
    ['DEL', 'a\u007f/b.screen.json'],
    ['a space', 'a b.screen.json'],
    ['a scheme in mixed case', 'JaVaScRiPt:alert(1)'],
  ])('a file written with a macro is not loaded with %s', (_name, value) => {
    const e = w('embedded-display', { file: '${F}' });
    expect(embedFile(e, { file: value }, { F: value })).toBeUndefined();
    expect(isPlainScreenPath(value)).toBe(false);
  });

  it.each([
    ['a parent segment', '../x'],
    ['a parent segment after a folder', 'x/../../y'],
    ['an encoded parent segment', '%2e%2e/x'],
    ['an encoded parent segment in upper case', '%2E%2E/x'],
    ['a half-encoded parent segment', '.%2E/x'],
  ])('a macro value with %s does not climb out of the screens', (_name, root) => {
    const e = w('embedded-display', { file: '${ROOT}/panel.screen.json' });
    expect(embedFile(e, { file: `${root}/panel.screen.json` }, { ROOT: root })).toBeUndefined();
  });

  it('a parent segment written literally around a macro still loads', () => {
    const e = w('embedded-display', { file: '../${D}/panel.screen.json' });
    expect(embedFile(e, { file: '../lib/panel.screen.json' }, { D: 'lib' })).toBe(
      '../lib/panel.screen.json'
    );
    expect(embedFile(e, { file: '../../panel.screen.json' }, { D: '..' })).toBeUndefined();
    // A literal file is the author's and is not checked.
    const literal = w('embedded-display', { file: '../lib/panel.screen.json' });
    expect(embedFile(literal, { file: '../lib/panel.screen.json' }, {})).toBe(
      '../lib/panel.screen.json'
    );
  });

  describe('macro values in a file under a literal parent segment', () => {
    const template = '../shared/${NAME}.screen.json';
    const e = w('embedded-display', { file: template });
    const file = (name: string) =>
      embedFile(e, { file: `../shared/${name}.screen.json` }, { NAME: name });

    it.each([
      ['a value that climbs past the literal one', 'x/../../y'],
      ['an encoded slash between parent segments', '..%2F..'],
      ['an encoded parent segment in mixed case', '%2E%2e/secret'],
      ['an encoded backslash', 'a%5Cb'],
      ['a current-directory segment', './x'],
    ])('refuses %s', (_name, value) => {
      expect(file(value)).toBeUndefined();
    });

    it('loads a plain value', () => {
      expect(file('magnet')).toBe('../shared/magnet.screen.json');
      expect(file('sub/magnet')).toBe('../shared/sub/magnet.screen.json');
    });
  });

  it('refuses an empty value where the template puts a separator right after it', () => {
    const e = w('embedded-display', { file: '${DIR}/panel.screen.json' });
    expect(embedFile(e, { file: '/panel.screen.json' }, { DIR: '' })).toBeUndefined();
    const tail = w('embedded-display', { file: 'lib/${NAME}' });
    expect(embedFile(tail, { file: 'lib/' }, { NAME: '' })).toBe('lib/');
  });

  it('refuses a parent segment a value completes with the literal text around it', () => {
    const e = w('embedded-display', { file: 'a/%2${X}%2e/panel.screen.json' });
    expect(embedFile(e, { file: 'a/%2e%2e/panel.screen.json' }, { X: 'e' })).toBeUndefined();
    const dot = w('embedded-display', { file: 'a/.${X}/panel.screen.json' });
    expect(embedFile(dot, { file: 'a/../panel.screen.json' }, { X: '.' })).toBeUndefined();
  });

  it('refuses a value that names another macro whose value climbs', () => {
    const e = w('embedded-display', { file: '${A}/panel.screen.json' });
    expect(
      embedFile(e, { file: '${B}/panel.screen.json' }, { A: '${B}', B: '..' })
    ).toBeUndefined();
  });

  describe('a file expanded twice', () => {
    // The file is expanded with the screen's macros, then again; the second
    // pass must not expand a reference the first one assembled or handed in.
    const embed = (template: string, macros: Record<string, string>) =>
      embedFile(
        w('embedded-display', { file: template }),
        { file: substituteMacros(template, macros) },
        macros
      );

    it.each([
      ['a $ before {B}', '${A}{B}/panel.screen.json', { A: '$', B: '..' }],
      ['a ${ before B}', '${A}B}/panel.screen.json', { A: '${', B: '..' }],
      ['a $( before B)', '${A}B)/panel.screen.json', { A: '$(', B: '..' }],
      ['a $ before (B)', '${A}(B)/panel.screen.json', { A: '$', B: '..' }],
      ['an encoded parent from pieces', '${A}{B}/panel.screen.json', { A: '$', B: '%2E%2e' }],
      ['a backslash from pieces', '${A}{B}/panel.screen.json', { A: '$', B: 'a\\b' }],
      ['a host from pieces', '/${A}{B}/panel.screen.json', { A: '$', B: '/evil.example' }],
      ['a scheme from pieces', '${A}{B}/panel.screen.json', { A: '$', B: 'https://evil.example' }],
      ['a default in a value', '${A}/panel.screen.json', { A: '${B=..}' }],
      ['a default in a value, round brackets', '${A}/panel.screen.json', { A: '$(B=../x)' }],
      ['a reference in round brackets', '${A}/panel.screen.json', { A: '$(B)', B: '..' }],
      ['a value with brackets', '${A}.screen.json', { A: 'Sector(3)' }],
      ['a value with braces', '${A}.screen.json', { A: 'x{y}' }],
      // A file has no escapes: the backslash stays and refuses it.
      ['an escaped reference', '\\$(A)/panel.screen.json', { A: 'x' }],
      ['an escaped reference to a parent segment', '\\${A}/panel.screen.json', { A: '..' }],
      ['an escape a value ends with', '${A}$(B)/panel.screen.json', { A: 'x\\', B: '..' }],
    ])('refuses %s', (_name, template, macros) => {
      expect(embed(template, macros)).toBeUndefined();
    });

    it('refuses a name whose value names another macro in turn', () => {
      expect(embed('${A}/panel.screen.json', { A: '${B}', B: '${C}', C: 'x' })).toBeUndefined();
    });

    it('takes a value that names other macros whole, in both spellings', () => {
      expect(embed('${A}', { A: '${L}/$(M).screen.json', L: 'lib', M: 'leaf' })).toBe(
        'lib/leaf.screen.json'
      );
    });

    it('ignores brackets in a macro the file does not use', () => {
      expect(embed('${A}.screen.json', { A: 'magnet', DESC: 'Sector (3) ${X}' })).toBe(
        'magnet.screen.json'
      );
    });

    it('takes a default the template writes, under the same rule', () => {
      expect(embed('${F=shared/x}/panel.screen.json', {})).toBe('shared/x/panel.screen.json');
      expect(embed('../${F=shared}/panel.screen.json', {})).toBe('../shared/panel.screen.json');
      expect(embed('${F=../x}/panel.screen.json', {})).toBeUndefined();
      expect(embed('${F=%2e%2E}/panel.screen.json', {})).toBeUndefined();
      expect(embed('${F=x/./y}/panel.screen.json', {})).toBeUndefined();
    });

    it("keeps the template's own dot segments", () => {
      expect(embed('../../${N}/./panel.screen.json', { N: 'a/b' })).toBe(
        '../../a/b/./panel.screen.json'
      );
    });
  });

  describe('a file a rule gives', () => {
    // A rule's output may come from live data (a formula rule); only the text
    // the screen itself writes (the node's `file`, a rule's default and arm
    // values) keeps its own dot segments. Whatever else a rule gives is read
    // as a macro value is: a plain path, no dot segment, nothing to expand.
    const ladder = (values: string[]): Rule => ({
      id: 'r',
      name: 'r',
      targetProperty: 'file',
      default: 'a.screen.json',
      pvs: [{ name: 'SEL', trigger: true }],
      conditions: values.map((value, i) => ({ expression: `{0} == ${i}`, value })),
    });
    const formula: Rule = {
      id: 'f',
      name: 'f',
      targetProperty: 'file',
      default: 'a.screen.json',
      formula: 'PICK',
    };
    const given = (file: string, rule: Rule = formula, macros: Record<string, string> = {}) =>
      embedFile(
        w('embedded-display', { file: 'a.screen.json' }, { rules: [rule] }),
        { file },
        macros
      );

    it.each([
      ['another host', '//evil.example/x.json'],
      ['a scheme', 'https://evil.example/x.json'],
      ['a scheme with no slashes', 'https:evil.example/x.json'],
      ['a data URL', 'data:application/json,{}'],
      ['a climb above the screens', '../../../etc/x.json'],
      ['a climb inside the path', 'sub/../../x.json'],
      ['an encoded climb', '%2e%2E/x.json'],
      ['a dot segment', './x.json'],
      ['a backslash', 'a\\..\\x.json'],
      ['an encoded slash', 'a%2fb.screen.json'],
      ['an encoded backslash', 'a%5Cb.screen.json'],
      ['a control character', 'a\nb.screen.json'],
      ['a space', 'a b.screen.json'],
      ['a reference to expand', '${A}/x.json'],
    ])('refuses %s from data', (_name, file) => {
      expect(given(file, formula, { A: 'lib' })).toBeUndefined();
    });

    it.each([
      ['a file beside', 'b.screen.json'],
      ['a file below', 'sub/b.screen.json'],
      ['a file from the screens root', '/sub/b.screen.json'],
    ])('takes %s from data', (_name, file) => {
      expect(given(file)).toBe(file);
    });

    it("takes a rule arm's own dot segments, as the node's own file", () => {
      expect(given('../sibling/x.screen.json', ladder(['../sibling/x.screen.json']))).toBe(
        '../sibling/x.screen.json'
      );
      expect(given('${D}/x.screen.json', ladder(['${D}/x.screen.json']), { D: 'lib' })).toBe(
        'lib/x.screen.json'
      );
      expect(
        given('${D}/x.screen.json', ladder(['${D}/x.screen.json']), { D: '..' })
      ).toBeUndefined();
    });

    it.each([
      ['a climb between two marks', `x${VALUE_END}/../../../${VALUE_START}y`],
      ['a climb into a folder between two marks', `x${VALUE_END}/../../a/${VALUE_START}y.json`],
      ['a value end alone', `x${VALUE_END}.json`],
      ['a value start alone', `${VALUE_START}x.json`],
      ['marks around the whole file', `${VALUE_START}x.json${VALUE_END}`],
    ])('refuses %s from data', (_name, file) => {
      expect(given(file)).toBeUndefined();
    });

    it('refuses a mark in a file the screen writes, with macros or without', () => {
      const authored = (file: string, macros: Record<string, string> = {}) =>
        embedFile(
          w('embedded-display', { file }),
          { file: substituteMacros(file, macros) },
          macros
        );
      expect(authored(`x${VALUE_END}/../\${D}/${VALUE_START}y.json`, { D: 'lib' })).toBeUndefined();
      expect(authored(`x${VALUE_END}/../$(D)/${VALUE_START}y.json`, { D: 'lib' })).toBeUndefined();
      expect(authored(`$(${VALUE_END}D)/y.json`, { D: 'lib' })).toBeUndefined();
      expect(authored(`\${D=${VALUE_START}}/y.json`, { D: 'lib' })).toBeUndefined();
      expect(authored(`x${VALUE_END}/../${VALUE_START}y.json`)).toBeUndefined();
      expect(given(`x${VALUE_END}/y.json`, ladder([`x${VALUE_END}/y.json`]))).toBeUndefined();
    });

    it('refuses a host, a scheme or a backslash the screen writes itself', () => {
      const authored = (file: string) => embedFile(w('embedded-display', { file }), { file }, {});
      expect(authored('//evil.example/x.json')).toBeUndefined();
      expect(authored('https://evil.example/x.json')).toBeUndefined();
      expect(authored('a\\x.json')).toBeUndefined();
      expect(authored('../../../above.screen.json')).toBe('../../../above.screen.json');
      expect(authored('/screens/ls/sub/leaf.screen.json')).toBe('/screens/ls/sub/leaf.screen.json');
    });
  });

  describe('a file under re-scan, nested names and escapes', () => {
    // Text is re-scanned after each replacement; a file is not. Whatever the
    // screen's macros give the base `file`, the embed expands the template
    // itself, in two passes of one replacement each, and checks every value.
    const embed = (
      template: string,
      macros: Record<string, string>,
      list?: Record<string, string>
    ) => {
      const node = w(
        'embedded-display',
        list ? { file: template, macros: list } : { file: template }
      );
      return embedFile(node, substituteProps(node.props, macros), macros);
    };

    it.each([
      ['a reference from two values', '${A}${B}/panel.screen.json', { A: '$(', B: 'B)' }],
      ['a reference from two values, braces', '${A}${B}/x.json', { A: '${', B: 'C}', C: '..' }],
      ['a value that becomes a reference', '${A}${B}/x.json', { A: '$', B: '{C}', C: '..' }],
      ['a value naming a value naming a value', '${A}/x.json', { A: '$(B)', B: '$(C)', C: 'y' }],
      ['a reference a re-scan completes', '${A}C)/x.json', { A: '$(', C: '..' }],
      ['a nested name whose value climbs', '$(P$(I))/x.json', { I: '1', P1: '..' }],
      ['a nested name whose value is encoded', '$(P$(I))/x.json', { I: '1', P1: '%2e%2E' }],
      ['a nested name with an encoded slash', '$(P$(I))/x.json', { I: '1', P1: 'a%2fb' }],
      ['a nested name with an encoded backslash', '$(P$(I))/x.json', { I: '1', P1: 'a%5Cb' }],
      ['a nested name with an empty value', '$(P$(I))/x.json', { I: '1', P1: '' }],
      ['a nested name naming a host', '$(P$(I))/x.json', { I: '1', P1: '//evil.example' }],
      ['a nested name naming a scheme', '$(P$(I))/x.json', { I: '1', P1: 'https://evil.example' }],
      ['a nested name with a backslash', '$(P$(I))/x.json', { I: '1', P1: 'a\\b' }],
      ['a nested name naming another', '$(P$(I))/x.json', { I: '1', P1: '$(Q)', Q: '..' }],
      ['an index that closes the name', '$(P$(I))/x.json', { I: ')/..', P: 'p' }],
      ['an escaped reference a value un-escapes', '${A}/x.json', { A: '\\$(B)', B: '..' }],
      ['a backslash a value puts before a reference', '${A}$(B)/x.json', { A: '\\', B: 'b' }],
      // A value that supplies a default's `=`: refused even when the default is harmless.
      ['an index that opens a default', '$(P$(I))/x.json', { I: '=..' }],
      ['an index that opens a default, name set', '$(P$(I))/x.json', { I: '=a', P: '..' }],
      ['an index whose default ends inside the value', '$(P$(I))/x.json', { I: '=a' }],
    ])('refuses %s', (_name, template, macros) => {
      expect(embed(template, macros)).toBeUndefined();
    });

    it.each([
      ['an escape the list un-escapes', { F: '\\$(B)' }, { B: '..' }],
      ['a reference the list assembles', { A: '$', F: '${A}{B}' }, { B: '..' }],
      ['a forward reference in the list', { F: '${D}', D: '..' }, {}],
      ['a nested name in the list', { F: '$(P$(I))', I: '1' }, { P1: '%2e%2e' }],
    ])('refuses a node macro list with %s', (_name, list, macros) => {
      expect(embed('${F}/x.json', macros, list)).toBeUndefined();
    });

    it('takes a nested name with a plain value', () => {
      expect(embed('$(P$(I))/x.json', { I: '1', P1: 'lib' })).toBe('lib/x.json');
      expect(embed('../${P${I}}/x.json', { I: '2', P2: 'a/b' })).toBe('../a/b/x.json');
      expect(embed('$(P$(I))/x.json', { I: '=a', P: 'b' })).toBe('b/x.json');
    });
  });

  it("an embed's group lists only that group's channels, the base group with its macros", async () => {
    const symbol = doc('symbol', [
      w('group', { name: 'Closed' }, { children: [w('pv-label', { pv: 'CLOSED:PV' })] }),
      w('group', { name: 'Open' }, { children: [w('pv-label', { pv: 'OPEN:PV' })] }),
    ]);
    const top = doc('top', [w('embedded-display', { file: 'symbol.screen.json', group: '$(G)' })]);
    const groups = await collectScreenPVs(top, {
      macros: { G: 'Open' },
      resolveScreen: async () => symbol,
    });
    expect(groups.flatMap((g) => g.pvs.map((pv) => pv.name))).toEqual(['OPEN:PV']);

    const none = doc('top', [w('embedded-display', { file: 'symbol.screen.json', group: 'Nope' })]);
    const all = await collectScreenPVs(none, { resolveScreen: async () => symbol });
    expect(all.flatMap((g) => g.pvs.map((pv) => pv.name))).toEqual(['CLOSED:PV', 'OPEN:PV']);
  });

  it('embedOrder reserves the index of a base-hidden embed and takes none under a hidden node', () => {
    const e1 = w('embedded-display', { file: 'e1.screen.json', visible: false });
    const noFile = w('embedded-display', { file: '', visible: false });
    const e2 = w('embedded-display', { file: 'e2.screen.json' });
    const hiddenGroup = w('group', { visible: false }, { children: [e2] });
    const e3 = w('embedded-display', { file: 'e3.screen.json' });
    const slots = embedOrder(doc('top', [e1, noFile, hiddenGroup, e3]), {});
    expect(slots.map((s) => [s.node, s.index, s.file])).toEqual([[e3, 1, 'e3.screen.json']]);
  });

  it('walkMounted skips a base-hidden node and everything under it', () => {
    const under = w('pv-label', { pv: 'UNDER' });
    const hidden = w('group', { visible: false }, { children: [under] });
    const hiddenLeaf = w('pv-label', { pv: 'LEAF', visible: false });
    const stringFalse = w('pv-label', { pv: '$(P):S', visible: 'false' });
    const macroFalse = w('pv-label', { pv: 'M', visible: '$(V)' });
    const shown = w('group', { visible: true }, { children: [w('pv-label', { pv: 'IN' })] });
    const top = doc('top', [hidden, hiddenLeaf, stringFalse, macroFalse, shown]);

    const visited: [WidgetNode, Record<string, PropertyValue>][] = [];
    const skipped: WidgetNode[] = [];
    walkMounted(
      top.root,
      { P: 'X', V: 'false' },
      (node, props) => visited.push([node, props]),
      (node) => skipped.push(node)
    );
    expect(visited.map(([node]) => node)).toEqual([top.root, shown, shown.children![0]]);
    // A visible text substituted to false hides as the boolean does. The hidden
    // callback sees the hidden nodes themselves, not what is under them.
    expect(skipped).toEqual([hidden, hiddenLeaf, stringFalse, macroFalse]);
    // The callback is optional.
    expect(() => walkMounted(top.root, {}, () => {})).not.toThrow();
  });

  it('walkMounted visits nothing for a base-hidden root', () => {
    const visit = vi.fn();
    walkMounted(
      { ...w('absolute-canvas', { visible: false }), children: [w('pv-label')] },
      {},
      visit
    );
    expect(visit).not.toHaveBeenCalled();
  });

  it('mappedTypes is the renderer map without its native types', () => {
    const types = mappedTypes();
    expect(types).toContain('pv-array-plot');
    expect(types).not.toContain('embedded-display');
    expect(types).not.toContain('absolute-canvas');
    expect(types).not.toContain('unknown-widget');
    expect(types).toEqual([...types].sort());
  });
});
