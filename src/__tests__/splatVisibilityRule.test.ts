import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Pins the rule shared by Stage and export: the background pass runs for a 3D world OR a splat background
// OR the physical-sky dome (v0.14.4 G7), and the splat group is visible only in the normal silhouette state.
// Source-level, because the render loop needs WebGL.
const stage = readFileSync('src/stage/three/ThreeVolumetricStage.tsx', 'utf8');
const exporter = readFileSync('src/export/videoExportEngine.ts', 'utf8');

describe('splat background visibility (Stage and export share one rule)', () => {
  it('Stage shows the splat group only when a splat is set and the silhouette is normal', () => {
    expect(stage).toMatch(/const splatOn = Boolean\(doc\.background\.splatBackground\) && silState === 'normal';/);
    expect(stage).toMatch(/splatBgGroup\.visible = splatOn;/);
  });

  it('Stage runs the background pass when the world, splat or physical sky is on, only behind 2D', () => {
    expect(stage).toMatch(/if \(!above && \(worldOn \|\| splatOn \|\| skyOn\)\) \{\s*renderer\.render\(bgScene, bgCamera\);\s*renderer\.clearDepth\(\);/);
  });

  it('export uses the same gate and renders the background pass for a splat or the sky, only behind 2D', () => {
    expect(exporter).toMatch(/const splatOn = plane !== 'above2d' && Boolean\(doc\.background\.splatBackground\) && silState === 'normal';/);
    expect(exporter).toMatch(/this\.splatBgGroup\.visible = splatOn|if \(this\.splatBgGroup\) this\.splatBgGroup\.visible = splatOn;/);
    expect(exporter).toMatch(/const skyOn = plane !== 'above2d' && physicalSkyNeeded && silState === 'normal';/);
    expect(exporter).toMatch(/if \(this\.worldBgGroup\.visible \|\| \(this\.splatBgGroup\?\.visible \?\? false\) \|\| skyOn\) \{\s*this\.renderer\.render\(this\.bgScene, this\.bgCamera\);\s*this\.renderer\.clearDepth\(\);/);
  });
});
