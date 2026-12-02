import { describe, expect, it } from 'vitest';
import { createPhase4WorkbenchFixture } from '../vector/phase4Fixture';
import { applyVectorCommand } from '../vector/vectorCommands';
import { applyStudioEdits } from '../ai/studioEdits';

const byId = (doc: any, id: string) => doc.beats.flatMap((b: any) => b.layers).find((l: any) => l.id === id);

describe('Phase 4 final acceptance (simulated Co-Director run)', () => {
  it('executes all 6 acceptance steps preserving unrelated content', () => {
    let doc: any = createPhase4WorkbenchFixture();
    const before = structuredClone(doc);
    // 1. union square+circle on p4-construction
    doc = applyVectorCommand(doc, { operation: 'union', layerIds: ['p4-square', 'p4-circle'], options: {} });
    expect(byId(doc, 'p4-square').vectorPrimitive).toBe('path');
    // 2. insert anchor into first curve segment of p4-curve
    const nodesBefore = byId(doc, 'p4-curve').vectorPathData;
    doc = applyVectorCommand(doc, { operation: 'insertNode', layerIds: ['p4-curve'], options: { node: 0 } });
    expect(byId(doc, 'p4-curve').vectorPathData).not.toBe(nodesBefore);
    expect(byId(doc, 'p4-open-path')).toBeTruthy();
    // 3. convert ring to editable path preserving hole
    doc = applyVectorCommand(doc, { operation: 'convert', layerIds: ['p4-ring'], options: {} });
    expect(byId(doc, 'p4-ring').vectorPrimitive).toBe('path');
    expect(byId(doc, 'p4-star').vectorPoints).toBe(7);
    // 4. mask opacity 0.4 on p4-mask-alpha only
    doc = applyStudioEdits(doc, [{ operation: 'patchLayer', targetIds: ['p4-mask-alpha'], options: { patch: { vectorMaskOpacity: 0.4 } } }]);
    expect(byId(doc, 'p4-mask-alpha').vectorMaskOpacity).toBe(0.4);
    expect(byId(doc, 'p4-mask-clip').vectorMaskOpacity).toBe(1);
    expect(['clip','alpha','luminance','inverted'].map(m => byId(doc, `p4-mask-${m}`).vectorMaskMode)).toEqual(['clip','alpha','luminance','inverted']);
    // 5. middle gradient stop -> 0.6, keep 3 stops + alphas
    const fill = byId(doc, 'p4-gradient-fill').vectorFill;
    const stops = fill.stops.map((s: any, i: number) => i === 1 ? { ...s, offset: 0.6 } : s);
    doc = applyVectorCommand(doc, { operation: 'set', layerIds: ['p4-gradient-fill'], options: { patch: { vectorFill: { stops } } } });
    const afterStops = byId(doc, 'p4-gradient-fill').vectorFill.stops;
    expect(afterStops).toHaveLength(3); expect(afterStops[1].offset).toBe(0.6); expect(afterStops[0].opacity).toBe(0.1);
    expect(byId(doc, 'p4-gradient-stroke').vectorStroke.kind).toBe('radialGradient');
    // 6. master -> 8 points, detach instance-b -> 5 points, instance-a stays 8
    doc = applyVectorCommand(doc, { operation: 'set', layerIds: ['p4-master'], options: { patch: { vectorPoints: 8 } } });
    doc = applyVectorCommand(doc, { operation: 'detachSymbol', layerIds: ['p4-instance-b'], options: {} });
    doc = applyVectorCommand(doc, { operation: 'set', layerIds: ['p4-instance-b'], options: { patch: { vectorPoints: 5 } } });
    expect(byId(doc, 'p4-instance-b').vectorPoints).toBe(5);
    expect(byId(doc, 'p4-instance-a').vectorPoints).toBe(8);
    expect(byId(doc, 'p4-instance-a').x).toBe(before.beats[5].layers[1].x);
    // unrelated preservation: beat order/durations/audio
    expect(doc.beats.map((b: any) => b.id)).toEqual(before.beats.map((b: any) => b.id));
    expect(doc.beats.map((b: any) => b.durationSec)).toEqual(before.beats.map((b: any) => b.durationSec));
    expect(doc.audio).toEqual(before.audio);
  });
});
