import { describe, expect, it } from 'vitest';
import { buildSceneAwarenessSnapshot } from '../ai/coDirectorBrain';
import { STARTER_TEMPLATES } from '../data/starterProjects';
import { compileOpenUILangToDoc, docToOpenUILang } from '../openui/motionStageLibrary';
import { enforceNonDestructivePatch, verifyAgentGeometryFulfillment } from '../rail/AgentRailPanel';
import { motionDocSchema, stageLayerSchema, type MotionDoc } from '../types/motionDoc';

function logoDoc(): MotionDoc {
  const source = structuredClone(STARTER_TEMPLATES.find((t) => t.id === 'longest-war-335-years')!.doc);
  const logo = stageLayerSchema.parse({
    id: 'persistent-logo-asset', kind: 'logo', name: 'square-logo.png', logoDataUrl: 'data:image/png;base64,AAAA',
    logoAspectRatio: 1, x: 50, y: 50, widthPct: 36, scale: 1, rotationDeg: 0, opacity: 1,
  });
  return motionDocSchema.parse({ ...source, beats: [{ ...source.beats[0], layers: [logo] }] });
}

describe('Phase 3 — measured scene intelligence and verified Co-Director patches', () => {
  it('serializes uploaded assets as canonical references with persistent identity and no binary prompt data', () => {
    const program = docToOpenUILang(logoDoc());
    expect(program).toContain('l1_1 = Layer(');
    expect(program).toContain('persistent-logo-asset');
    expect(program).not.toContain('data:image');
    expect(program).not.toContain('l1_1 = ShapeLayer');
  });

  it('binds a temporary model statement ID back to the unique persistent uploaded asset', () => {
    const base = logoDoc();
    const compiled = compileOpenUILangToDoc({
      rawModelOutput: 'l1_1 = LogoLayer("square-logo.png", 50, 50, 50, 1.5, 0, 1)',
      baseDoc: base, isPatch: true, streaming: false,
    });
    expect(compiled.ok).toBe(true);
    const logo = compiled.doc?.beats.flatMap((beat) => beat.layers).find((layer) => layer.kind === 'logo');
    expect(logo?.id).toBe('persistent-logo-asset');
    expect(logo?.logoDataUrl).toBe('data:image/png;base64,AAAA');
    expect(logo?.widthPct).toBe(50);
    expect((logo?.widthPct ?? 0) * (logo?.scale ?? 0)).toBeGreaterThan(36);
  });

  it('supplies intrinsic aspect, persistent ID and honestly labeled measured/estimated bounds', () => {
    const snapshot = buildSceneAwarenessSnapshot(logoDoc(), logoDoc().beats[0].id, 'persistent-logo-asset');
    const facts = JSON.parse(snapshot); const item = facts.beats[0].layers[0];
    expect(item.id).toBe('persistent-logo-asset'); expect(item.logoAspectRatio).toBe(1); expect(item.selected).toBe(true); expect(item.bounds.widthPct).toBeGreaterThan(0); expect(facts.geometryNotice).toContain('not proof of visual quality');
  });

  it('rejects destructive substitutions and false geometry success', () => {
    const base = logoDoc();
    const destructive = motionDocSchema.parse({ ...base, beats: [{ ...base.beats[0], layers: [stageLayerSchema.parse({ id: 'line', kind: 'shape', name: 'line', shapeKind: 'pillLine' })] }] });
    expect(enforceNonDestructivePatch(destructive, base, 'make the logo bigger').rejected).toBe(true);
    expect(verifyAgentGeometryFulfillment(base, base, 'make the logo bigger', ['persistent-logo-asset']).rejected).toBe(true);
    const enlarged = motionDocSchema.parse({ ...base, beats: [{ ...base.beats[0], layers: base.beats[0].layers.map((layer) => ({ ...layer, scale: 1.5 })) }] });
    expect(verifyAgentGeometryFulfillment(enlarged, base, 'make the logo bigger', ['persistent-logo-asset']).rejected).toBe(false);
  });
});
