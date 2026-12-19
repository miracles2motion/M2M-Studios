import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { motionDocSchema } from '../types/motionDoc';
import type { SkillComponentRecipe } from '../marketplace/tasteSkillTypes';
import { hydrateDocSkillComponents, hydrateSkillComponentRef } from '../ops/hydrateSkillComponents';

const PUBLIC = path.resolve(__dirname, '../../public');
const DOCS = path.join(PUBLIC, 'docs');
const SKILLS_DIR = path.join(DOCS, 'skills');

const EXPECTED_2D_SKILLS = [
  'swiss-brutalist-grid',
  'kinetic-typography-manifesto',
  'tactile-saas-cursor-demo',
  'editorial-data-storytelling',
  'hand-crafted-sketch-boil',
  'vox-documentary-explainer',
  'anime-cel-motion-poster',
];

const EXPECTED_2D3D_SKILLS = [
  'editorial-daylight-glass',
  'obsidian-macro-hardware',
  'organic-bioluminescence-sheet3d',
];

const ALL_EXPECTED_SKILLS = [...EXPECTED_2D_SKILLS, ...EXPECTED_2D3D_SKILLS];

describe('Phase 1 — 3-Layer Anti-Slop Docs, 11 Taste Skills & Component Hydration', () => {
  it('ships m2m-art-director.md with 6 Anti-Slop Laws, 2-Phase Taste Lock, and AI Extensibility Rule', () => {
    const md = fs.readFileSync(path.join(DOCS, 'm2m-art-director.md'), 'utf8');
    expect(md).toContain('2-Phase Taste Lock');
    expect(md).toContain('6 Anti-Slop Laws');
    expect(md).toContain('AI Skill Component Extensibility Rule');
    expect(md).toContain('componentRef');
    expect(md).toContain('newSkillComponent');
    expect(md).toContain('60-30-10');
    expect(md).toContain('morphId');
  });

  it('ships m2m-taste-extractor.md and a valid neutral m2m-schema-skeleton.txt', () => {
    const extractor = fs.readFileSync(path.join(DOCS, 'm2m-taste-extractor.md'), 'utf8');
    expect(extractor).toContain('MotionDna');
    expect(extractor).toContain('easingFamily');
    expect(extractor).toContain('components.json');

    const skeletonRaw = fs.readFileSync(path.join(DOCS, 'm2m-schema-skeleton.txt'), 'utf8');
    const parsed = motionDocSchema.parse(JSON.parse(skeletonRaw));
    expect(parsed.tasteSkillId).toBeTruthy();
    expect(parsed.dimensionProfile).toBe('2d');
    expect(parsed.motionSignature?.entrance).toBeTruthy();
    expect(parsed.beats.length).toBe(2);
  });

  it('ships all 10 standardized Taste Skills with valid SKILL.md frontmatter and 6-8 components.json recipes', () => {
    for (const id of ALL_EXPECTED_SKILLS) {
      const skillMdPath = path.join(SKILLS_DIR, id, 'SKILL.md');
      const compPath = path.join(SKILLS_DIR, id, 'components.json');
      expect(fs.existsSync(skillMdPath), `${id}/SKILL.md`).toBe(true);
      expect(fs.existsSync(compPath), `${id}/components.json`).toBe(true);

      const md = fs.readFileSync(skillMdPath, 'utf8');
      expect(md.startsWith('---\n'), `${id} YAML frontmatter`).toBe(true);
      expect(md).toContain(`id: ${id}`);
      expect(md).toContain('autoinvoke: true');
      expect(md).toContain('motionSignature:');
      expect(md).toContain('fontPairing:');
      expect(md).toContain('motionDna:');
      expect(md).toContain('tokens:');
      expect(md).toContain('AI Component Extensibility Rule');
      expect(md).toContain('newSkillComponent');

      const expectedDim = EXPECTED_2D_SKILLS.includes(id) ? '2d' : '2d+3d';
      expect(md).toContain(`dimensionProfile: ${expectedDim}`);

      const recipes = JSON.parse(fs.readFileSync(compPath, 'utf8')) as SkillComponentRecipe[];
      expect(Array.isArray(recipes), `${id} recipes array`).toBe(true);
      expect(recipes.length, `${id} component count`).toBeGreaterThanOrEqual(6);
      expect(recipes.length, `${id} component count`).toBeLessThanOrEqual(8);

      // Every component recipe must hydrate cleanly into valid StageLayer[]
      for (const recipe of recipes) {
        expect(recipe.id).toBeTruthy();
        expect(recipe.layers.length).toBeGreaterThan(0);
        expect(md).toContain(recipe.id);
        const hydrated = hydrateSkillComponentRef(
          { id: `test-${recipe.id}`, kind: 'shape', componentRef: recipe.id, x: 50, y: 50 },
          recipes
        );
        expect(hydrated.length).toBe(recipe.layers.length);
        for (const layer of hydrated) {
          expect(layer.groupId).toContain(recipe.id);
          expect(layer.componentRef).toBeUndefined();
        }
      }
    }
  });

  it('publishes public/docs/skills/index.json cataloging all 10 skills', () => {
    const indexPath = path.join(SKILLS_DIR, 'index.json');
    expect(fs.existsSync(indexPath)).toBe(true);
    const index = JSON.parse(fs.readFileSync(indexPath, 'utf8')) as {
      guideVersion: string;
      count: number;
      skills: Array<{ id: string; dimensionProfile: string; componentCount: number }>;
    };
    expect(index.count).toBe(10);
    expect(index.skills.length).toBe(10);
    const ids = new Set(index.skills.map((s) => s.id));
    for (const expectedId of ALL_EXPECTED_SKILLS) {
      expect(ids.has(expectedId), `index.json includes ${expectedId}`).toBe(true);
    }
    expect(index.skills.filter((s) => s.dimensionProfile === '2d').length).toBe(7);
    expect(index.skills.filter((s) => s.dimensionProfile === '2d+3d').length).toBe(3);
    for (const s of index.skills) {
      expect(s.componentCount).toBeGreaterThanOrEqual(6);
    }
  });

  it('generates public/llms-full-2d.txt meaningfully smaller than public/llms-full.txt', () => {
    const full = fs.readFileSync(path.join(PUBLIC, 'llms-full.txt'), 'utf8');
    const twoD = fs.readFileSync(path.join(PUBLIC, 'llms-full-2d.txt'), 'utf8');
    expect(twoD.length).toBeGreaterThan(20000);
    // At least 30% smaller than llms-full.txt
    expect(twoD.length).toBeLessThan(full.length * 0.7);
    expect(twoD).toContain('Art Director & Anti-Slop Taste Guide');
    expect(twoD).toContain('Skill v2 Compiled Package Contract');
    expect(full).toContain('Art Director & Anti-Slop Taste Guide');
    expect(full).toContain('Skill v2 Compiled Package Contract');
    expect(twoD).toContain('swiss-brutalist-grid');
    expect(twoD).not.toContain('## 11. V6 Global 3D');
  });

  it('ships swiss-brutalist-grid/skill.json v2 reference package matching components.json', () => {
    const skillJsonPath = path.join(SKILLS_DIR, 'swiss-brutalist-grid', 'skill.json');
    expect(fs.existsSync(skillJsonPath)).toBe(true);
    const pkg = JSON.parse(fs.readFileSync(skillJsonPath, 'utf8')) as {
      skillVersion: string;
      docPatch: { renderMode: string; background: { stageMood: string; lightingRig: string }; typography: { archetype: string }; audio: { soundPack: string } };
      beatDefaults: { childEntrance: string; transitionOut: string; staggerMode: string; staggerStepSec: number; camera: { preset: string; move: string } };
      chrome: { globalLayers: Array<{ text?: string }> };
      grid: { columns: number; columnStartsPct: number[] };
      plates: Array<{ id: string }>;
      rules: { glassmorphic: string; maxRadiusPx: number; fontSizeMuScale: number[] };
      copyRules: { requireBriefNumbersOnly: boolean };
      goldenExemplar: { slopSummary: string; skillBeatJson: Record<string, unknown> };
      components: SkillComponentRecipe[];
    };
    expect(pkg.skillVersion).toBe('2.1'); // Phase 1 (Part 9): bundled reference package upgraded to Skill v2.1
    expect(pkg.docPatch.renderMode).toBe('2dMinimal');
    expect(pkg.docPatch.background.stageMood).toBe('warmPaper');
    expect(pkg.docPatch.background.lightingRig).toBe('flatCatalog');
    expect(pkg.docPatch.typography.archetype).toBe('swissKinetic');
    expect(pkg.docPatch.audio.soundPack).toBe('editorialAnalog');
    expect(pkg.beatDefaults.staggerStepSec).toBe(0.06);
    expect(pkg.beatDefaults.transitionOut).toBe('splitColumnShutter');
    expect(pkg.beatDefaults.camera.move).toBe('static');
    expect(pkg.chrome.globalLayers.some((l) => l.text?.includes('{{beat.index}}'))).toBe(true);
    expect(pkg.grid.columns).toBe(6);
    expect(pkg.grid.columnStartsPct).toEqual([8, 22.3, 36.7, 51, 65.3, 79.7]);
    expect(pkg.plates.map((p) => p.id)).toEqual(['cover', 'index', 'specSheet', 'dataPlate', 'statement', 'colophon']);
    expect(pkg.rules.glassmorphic).toBe('forbidden');
    expect(pkg.rules.maxRadiusPx).toBe(4);
    expect(pkg.rules.fontSizeMuScale).toEqual([2.8, 4.2, 6.6, 10.5]);
    expect(pkg.copyRules.requireBriefNumbersOnly).toBe(true);
    expect(pkg.goldenExemplar.slopSummary).toBeTruthy();

    const componentsJson = JSON.parse(
      fs.readFileSync(path.join(SKILLS_DIR, 'swiss-brutalist-grid', 'components.json'), 'utf8')
    ) as SkillComponentRecipe[];
    expect(pkg.components).toEqual(componentsJson);
  });

  it('hydrateDocSkillComponents expands componentRef layers into editable grouped StageLayer[] with overrides', () => {
    const recipes = JSON.parse(
      fs.readFileSync(path.join(SKILLS_DIR, 'swiss-brutalist-grid', 'components.json'), 'utf8')
    ) as SkillComponentRecipe[];

    const rawDoc = motionDocSchema.parse({
      title: 'Hydration Test',
      tasteSkillId: 'swiss-brutalist-grid',
      dimensionProfile: '2d',
      beats: [
        {
          id: 'beat-1',
          role: 'hook',
          durationSec: 3.5,
          layers: [
            {
              id: 'keep-me',
              kind: 'text',
              text: 'Unchanged title',
              x: 50,
              y: 20,
              widthPct: 70,
            },
            {
              id: 'card-stamp',
              kind: 'shape',
              componentRef: 'swiss-index-card',
              x: 32,
              y: 60,
              text: 'Custom Swiss Headline',
            },
          ],
        },
      ],
    });

    const { doc: hydratedDoc, hydratedCount } = hydrateDocSkillComponents(rawDoc, recipes);
    expect(hydratedCount).toBe(1);

    const layers = hydratedDoc.beats[0].layers;
    // 1 preserved layer + 4 expanded layers from swiss-index-card
    expect(layers.length).toBe(5);
    expect(layers[0].id).toBe('keep-me');

    const expanded = layers.slice(1);
    const groupIds = new Set(expanded.map((l) => l.groupId));
    expect(groupIds.size).toBe(1);
    expect([...groupIds][0]).toBe('skill:swiss-index-card:card-stamp');

    // Unique IDs and positioned around (32, 60)
    expect(new Set(layers.map((l) => l.id)).size).toBe(layers.length);
    expect(expanded[0].x).toBe(32);
    expect(expanded[0].y).toBe(60);

    // Text override applied to the primary title layer
    const titleLayer = expanded.find((l) => l.kind === 'text' && l.textRole === 'title');
    expect(titleLayer?.text).toBe('Custom Swiss Headline');

    // Idempotent on second run
    const secondPass = hydrateDocSkillComponents(hydratedDoc, recipes);
    expect(secondPass.hydratedCount).toBe(0);
    expect(secondPass.doc.beats[0].layers.length).toBe(5);
  });
});
