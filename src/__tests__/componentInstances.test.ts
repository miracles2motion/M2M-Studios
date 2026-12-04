import { describe, expect, it } from 'vitest';
import { expandComponentInstances, MAX_COMPONENT_LAYERS } from '../types/componentInstances';
import { componentDefinitionSchema, motionDocSchema, normalizeMotionDoc, validateComponentInstances, type MotionDoc } from '../types/motionDoc';

// Definitions go through the schema, as real documents do, so fixture kinds are typed correctly.
const expand = (instances: Parameters<typeof expandComponentInstances>[0], comps: unknown[]) =>
  expandComponentInstances(instances, comps.map((c) => componentDefinitionSchema.parse(c)));

const label = (id: string, x: number, y: number, widthPct = 10, text = 'Label') => ({ id, kind: 'text', name: id, text, x, y, widthPct });

const docWith = (componentDefinitions: unknown[], instances: unknown[]): MotionDoc => motionDocSchema.parse({
  id: 'c', title: 'C', renderMode: '2dMinimal', format: { aspectRatio: '16:9', fps: 30, posterizeFps: 0 },
  typography: { archetype: 'precisionGrotesk' }, brandKit: {}, audio: {}, background: {},
  componentDefinitions,
  beats: [{ id: 'b1', displayName: 'b1', role: 'premise', durationSec: 3, layers: [label('title', 50, 10)], componentInstances: instances }],
});

const badge = {
  id: 'badge',
  name: 'Badge',
  layers: [label('chip', 0, 0, 20, 'NEW'), label('tag', 0, 6, 12, 'Tag')],
  slots: [{ id: 'chipText', layerId: 'chip', field: 'text' }, { id: 'chipColor', layerId: 'chip', field: 'customColor' }],
};

describe('component instances', () => {
  it('places children at the instance point, scaled by the instance scale', () => {
    const out = expand([{ id: 'i1', componentId: 'badge', x: 50, y: 40, scale: 2 }], [badge]);
    expect(out.errors).toEqual([]);
    const chip = out.layers.find((l) => l.id === 'i1.chip')!;
    expect(chip.x).toBe(50);
    expect(chip.y).toBe(40);
    expect(chip.widthPct).toBe(40);
    expect(chip.layerRole).toBe('component');
    expect(chip.groupId).toBe('i1');
    expect(out.layers.find((l) => l.id === 'i1.tag')!.y).toBe(52);
  });

  it('applies text and customColor overrides through slots', () => {
    const out = expand([{ id: 'i1', componentId: 'badge', x: 10, y: 10, scale: 1, overrides: { chipText: { text: 'SALE' }, chipColor: { customColor: '#FF0066' } } }], [badge]);
    const chip = out.layers.find((l) => l.id === 'i1.chip')!;
    expect(chip.text).toBe('SALE');
    expect(chip.customColor).toBe('#FF0066');
    expect(out.layers.find((l) => l.id === 'i1.tag')!.text).toBe('Tag');
  });

  it('a customColor override also sets colorTone to custom, because the stage reads customColor only then', () => {
    const out = expand([{ id: 'i1', componentId: 'badge', x: 10, y: 10, scale: 1, overrides: { chipColor: { customColor: '#7CFFB2' } } }], [badge]);
    const chip = out.layers.find((l) => l.id === 'i1.chip')!;
    expect(chip.customColor).toBe('#7CFFB2');
    expect(chip.colorTone).toBe('custom');
    expect(out.layers.find((l) => l.id === 'i1.tag')!.colorTone).not.toBe('custom');
  });

  it('nests components and composes positions and scale through the parents', () => {
    const inner = { id: 'pill', name: 'Pill', layers: [label('dot', 0, 0, 4, 'dot')] };
    const outer = { id: 'card', name: 'Card', layers: [label('bg', 0, 0, 30, 'card')], instances: [{ id: 'p', componentId: 'pill', x: 5, y: 3, scale: 0.5 }], slots: [] };
    const out = expand([{ id: 'c1', componentId: 'card', x: 40, y: 40, scale: 2, overrides: {} }], [inner, outer]);
    expect(out.errors).toEqual([]);
    const dot = out.layers.find((l) => l.id === 'c1.p.dot')!;
    // Card origin (40,40) scale 2 → pill origin (40+5*2, 40+3*2) = (50,46), total scale 1 → dot at (50,46).
    expect(dot.x).toBe(50);
    expect(dot.y).toBe(46);
    expect(dot.widthPct).toBeCloseTo(4, 6);
  });

  it('routes a nested override through "<nestedId>/<slotId>"', () => {
    const inner = { id: 'pill', name: 'Pill', layers: [label('dot', 0, 0, 4, 'dot')], slots: [{ id: 'dotText', layerId: 'dot', field: 'text' as const }] };
    const outer = { id: 'card', name: 'Card', layers: [label('bg', 0, 0, 30)], instances: [{ id: 'p', componentId: 'pill', x: 0, y: 0, scale: 1 }] };
    const out = expand([{ id: 'c1', componentId: 'card', x: 0, y: 0, scale: 1, overrides: { 'p/dotText': { text: 'NEW' } } }], [inner, outer]);
    expect(out.layers.find((l) => l.id === 'c1.p.dot')!.text).toBe('NEW');
    expect(out.errors).toEqual([]);
  });

  it('reports cycles, unknown components, unknown slots and oversize trees without throwing', () => {
    const a = { id: 'a', name: 'A', layers: [label('x', 0, 0)], instances: [{ id: 'ib', componentId: 'b', x: 0, y: 0, scale: 1 }] };
    const b = { id: 'b', name: 'B', layers: [label('y', 0, 0)], instances: [{ id: 'ia', componentId: 'a', x: 0, y: 0, scale: 1 }] };
    const cyc = expand([{ id: 'top', componentId: 'a', x: 0, y: 0, scale: 1 }], [a, b]);
    expect(cyc.layers).toEqual([]);
    expect(cyc.errors.join(' ')).toMatch(/cycle/);

    const missing = expand([{ id: 'm', componentId: 'nope', x: 0, y: 0, scale: 1 }], [badge]);
    expect(missing.errors.join(' ')).toMatch(/unknown component/);

    const badSlot = expand([{ id: 's', componentId: 'badge', x: 0, y: 0, scale: 1, overrides: { typo: { text: 'x' } } }], [badge]);
    expect(badSlot.errors.join(' ')).toMatch(/unknown slot "typo"/);

    // Each 24-layer instance is legal alone; four nested inside one tree (24 + 96 = 120) exceed the 96-layer limit.
    const big = { id: 'big', name: 'Big', layers: Array.from({ length: 24 }, (_, i) => label(`l${i}`, i, 0)) };
    const wide = { id: 'wide', name: 'Wide', layers: Array.from({ length: 24 }, (_, i) => label(`w${i}`, i, 0)), instances: [0, 1, 2, 3].map((i) => ({ id: `g${i}`, componentId: 'big', x: 0, y: 0, scale: 1 })) };
    expect(expand([{ id: 'solo', componentId: 'big', x: 0, y: 0, scale: 1 }], [big]).errors).toEqual([]);
    const over = expand([{ id: 'w', componentId: 'wide', x: 0, y: 0, scale: 1 }], [big, wide]);
    expect(over.layers).toEqual([]);
    expect(over.errors.join(' ')).toMatch(/limit is 96/);
    expect(MAX_COMPONENT_LAYERS).toBe(96);
  });

  it('normalisation is idempotent, and removing an instance removes its children', () => {
    const doc = docWith([badge], [{ id: 'i1', componentId: 'badge', x: 30, y: 30, scale: 1 }]);
    const once = normalizeMotionDoc(doc);
    const twice = normalizeMotionDoc(once);
    expect(once.beats[0].layers.map((l) => l.id)).toEqual(twice.beats[0].layers.map((l) => l.id));
    expect(once.beats[0].layers.filter((l) => l.layerRole === 'component')).toHaveLength(2);

    const removed = normalizeMotionDoc({ ...once, beats: [{ ...once.beats[0], componentInstances: [] }] });
    expect(removed.beats[0].layers.map((l) => l.id)).toEqual(['title']);
  });

  it('validateComponentInstances is empty for a valid doc and reports bad instances', () => {
    expect(validateComponentInstances(docWith([badge], [{ id: 'i1', componentId: 'badge', x: 1, y: 1, scale: 1 }]))).toEqual([]);
    expect(validateComponentInstances(docWith([badge], [{ id: 'i2', componentId: 'ghost', x: 1, y: 1, scale: 1 }])).join(' ')).toMatch(/unknown component/);
  });

  it('schema bounds scale and rejects a non-hex override colour', () => {
    const parse = (overrides: unknown, scale = 1) => motionDocSchema.safeParse({
      id: 'c', title: 'C', renderMode: '2dMinimal', format: { aspectRatio: '16:9', fps: 30, posterizeFps: 0 },
      typography: { archetype: 'precisionGrotesk' }, brandKit: {}, audio: {}, background: {},
      componentDefinitions: [badge],
      beats: [{ id: 'b1', displayName: 'b1', role: 'premise', durationSec: 3, layers: [], componentInstances: [{ id: 'i', componentId: 'badge', x: 1, y: 1, scale, overrides }] }],
    });
    expect(parse({ chipColor: { customColor: '#FF0066' } }).success).toBe(true);
    expect(parse({ chipColor: { customColor: 'red' } }).success).toBe(false);
    expect(parse(undefined, 5).success).toBe(false);
  });
});

describe('component instance lint', () => {
  it('lintMotionDoc reports a dropped instance as an error with its reason', async () => {
    const { lintMotionDoc } = await import('../ops/lintMotionDoc');
    const bad = docWith([badge], [{ id: 'x1', componentId: 'ghost', x: 1, y: 1, scale: 1 }]);
    const report = lintMotionDoc(bad);
    const check = report.checks.find((c) => c.id === 'component-instance');
    expect(check?.severity).toBe('error');
    expect(check?.message).toMatch(/ghost/);
    const good = lintMotionDoc(docWith([badge], [{ id: 'x1', componentId: 'badge', x: 30, y: 30, scale: 1 }]));
    expect(good.checks.some((c) => c.id === 'component-instance')).toBe(false);
  });

  it('supports rich 2D/3D component slot overrides and up to 24 instances per beat', () => {
    const propDef = componentDefinitionSchema.parse({
      id: 'tentacle-comp',
      name: 'Tentacle Component',
      layers: [
        {
          id: 'tube',
          kind: 'model3d',
          assembly3d: 'Tube3D',
          tubePoints: [{ x: 0, y: 0.4, z: 0 }, { x: 0.1, y: -0.4, z: 0 }],
          primitiveColor: '#00F5D4',
          emissiveColor: '#00F5D4',
          emissiveIntensity: 0.5,
          material3d: 'pixarSoftClay',
          opacity: 1,
          rotationDeg: 0,
        },
      ],
      slots: [
        { id: 'color', layerId: 'tube', field: 'primitiveColor' },
        { id: 'glow', layerId: 'tube', field: 'emissiveColor' },
        { id: 'glowPower', layerId: 'tube', field: 'emissiveIntensity' },
        { id: 'mat', layerId: 'tube', field: 'material3d' },
        { id: 'rot', layerId: 'tube', field: 'rotationDeg' },
        { id: 'delay', layerId: 'tube', field: 'entranceDelaySec' },
        { id: 'deform', layerId: 'tube', field: 'deform3d' },
      ],
    });
    const instances = Array.from({ length: 10 }, (_, i) => ({
      id: `inst-${i}`,
      componentId: 'tentacle-comp',
      x: 10 + i * 8,
      y: 50,
      scale: 0.8,
      overrides: {
        color: { primitiveColor: i % 2 === 0 ? '#FF4D8D' : '#7B61FF' },
        glow: { emissiveColor: '#FF4D8D' },
        glowPower: { emissiveIntensity: 1.4 },
        mat: { material3d: 'glossyVinylToy' },
        rot: { rotationDeg: i * 15 },
        delay: { entranceDelaySec: i * 0.1 },
        deform: { deform3d: { windStrength: 0.8, windSpeed: 1.2, anchor: 'top' } },
      },
    }));
    const doc = normalizeMotionDoc(docWith([propDef], instances));
    const expanded = doc.beats[0].layers.filter((l) => l.layerRole === 'component');
    expect(expanded).toHaveLength(10);
    expect(expanded[0].primitiveColor).toBe('#FF4D8D');
    expect(expanded[1].primitiveColor).toBe('#7B61FF');
    expect(expanded[3].rotationDeg).toBe(45);
    expect(expanded[2].material3d).toBe('glossyVinylToy');
    expect(expanded[2].deform3d?.windStrength).toBe(0.8);
  });
});
