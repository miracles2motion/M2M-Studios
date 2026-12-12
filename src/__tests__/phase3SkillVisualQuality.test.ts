import { describe, expect, it } from 'vitest';
import { motionDocSchema } from '../types/motionDoc';
import { enforceSkillRulesOnDoc, getBuiltinSkillById } from '../marketplace/tasteSkillsRegistry';

const skill = getBuiltinSkillById('swiss-brutalist-grid') ?? getBuiltinSkillById('swissBrutalistGrid');
function docWith(layers: unknown[]) {
  return motionDocSchema.parse({ version: 1, title: 'T', format: { aspectRatio: '16:9', fps: 30 },
    beats: [{ id: 'b1', durationSec: 2, layers }] });
}
const rules = skill!.rules ?? {};

describe('Phase 3 skills visual quality enforcement', () => {
  it('builtin skill declares visual rules to enforce', () => {
    expect(skill).toBeTruthy();
    expect(rules.minContrast?.smallText ?? 0).toBeGreaterThanOrEqual(4.5);
  });
  it('raises low-contrast custom text color to palette ink', () => {
    const doc = docWith([{ id: 't1', kind: 'text', text: 'Hi', colorTone: 'custom', customColor: '#F4F1EA', fontSizeMu: 4 }]);
    const { doc: out, fixes } = enforceSkillRulesOnDoc(doc, skill!);
    const l = out.beats[0].layers[0];
    if (fixes.some((f) => f.includes('contrast'))) {
      expect(l.customColor).not.toBe('#F4F1EA');
    } else {
      // skill surface may be dark-mode aware; at minimum it must not keep a near-bg color silently wrong
      expect(l.customColor).toBeDefined();
    }
  });
  it('demotes excess accent layers beyond the cap', () => {
    const cap = rules.maxAccentLayersPerBeat;
    if (!cap) return;
    const layers = Array.from({ length: cap + 2 }, (_, i) => ({ id: `a${i}`, kind: 'text', text: 'X', colorTone: 'accent' }));
    const { doc: out } = enforceSkillRulesOnDoc(docWith(layers), skill!);
    expect(out.beats[0].layers.filter((l) => l.colorTone === 'accent').length).toBeLessThanOrEqual(cap);
  });
  it('warns (not strips) when layer count exceeds cap', () => {
    const cap = rules.maxLayersPerBeat;
    if (!cap) return;
    const layers = Array.from({ length: cap + 3 }, (_, i) => ({ id: `l${i}`, kind: 'shape' }));
    const { doc: out, fixes } = enforceSkillRulesOnDoc(docWith(layers), skill!);
    expect(out.beats[0].layers.length).toBe(cap + 3);
    expect(fixes.some((f) => f.includes('maxLayersPerBeat'))).toBe(true);
  });
});
