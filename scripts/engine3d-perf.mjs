// World engine perf record. Bundles the real engine code with esbuild and measures triangles, draw calls, instances
// and build time per tier for every shipped asset and scene. Build time is measured in Node, not on a device: it is a
// relative baseline only, so the device claims in the plan are NOT verified by this file.
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = join(root, 'node_modules', '.cache', 'engine3d-perf');
mkdirSync(tmp, { recursive: true });
const outfile = join(tmp, 'engine3d.mjs');
await build({
  entryPoints: [join(root, 'src/engine3d/perfEntry.ts')],
  bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'error',
});
const { buildAsset, buildScene, LIMITS, surfaceNets, netsToGeometry, clearNetsCache } = await import(pathToFileURL(outfile).href);
import * as THREE from 'three';

const measure = (obj) => {
  let tris = 0; let drawCalls = 0; let instances = 0;
  obj.traverse((o) => {
    if (!o.isMesh) return;
    drawCalls += 1;
    const g = o.geometry;
    const per = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
    if (o.isInstancedMesh) { tris += per * o.count; instances += o.count; } else tris += per;
  });
  return { tris: Math.round(tris), drawCalls, instances };
};

const TIERS = ['low', 'mid', 'high'];
const RUNS = 15;
const cases = [
  ...['fruit.apple', 'fruit.pear', 'fruit.orange', 'tree.oak', 'bush', 'tree.pine'].map((asset) => ({ phase: asset.startsWith('fruit') ? 'A' : 'B', kind: 'asset', name: asset, run: (tier) => buildAsset({ asset, tier, params: { seed: 7 } }) })),
  // Characters: the mesh cache is cleared before every timed run, so build time is the real cold meshing cost.
  ...['character.chibi', 'character.hero'].map((asset) => ({ phase: 'D', kind: 'asset', name: asset, run: (tier) => { clearNetsCache(); return buildAsset({ asset, tier, params: { seed: 7 } }); } })),
  { phase: 'B', kind: 'scene', name: 'forest.dawn', run: (tier) => buildScene({ scene: 'forest.dawn', tier, params: { seed: 42, pines: 999, bushes: 999 } }) },
  // Mesher only, no cache. Res 64 is the spec target (under 60 ms in a worker). Same res for all tiers, so read it as one row.
  { phase: 'D', kind: 'mesher', name: 'sdf.sphere.res64', run: () => {
    clearNetsCache();
    const net = surfaceNets((x, y, z) => Math.sqrt(x * x + y * y + z * z) - 1, 64, 1.6);
    return { object: new THREE.Mesh(netsToGeometry(net)), budget: { tris: net.indices.length / 3, drawCalls: 1, instances: 0 } };
  } },
];
const rows = [];
for (const c of cases) {
  for (const tier of TIERS) {
    const times = [];
    let last;
    for (let i = 0; i < RUNS + 3; i++) {
      const t0 = performance.now();
      last = c.run(tier);
      const t1 = performance.now();
      if (i >= 3) times.push(t1 - t0);
    }
    times.sort((a, b) => a - b);
    const real = measure(last.object);
    rows.push({
      phase: c.phase, kind: c.kind, name: c.name, tier,
      tris: real.tris, drawCalls: real.drawCalls, instances: real.instances,
      budgetTris: last.budget.tris, budgetDrawCalls: last.budget.drawCalls,
      tierLimitTris: LIMITS[tier].tris, tierLimitDrawCalls: LIMITS[tier].drawCalls,
      buildMsMedian: Number(times[Math.floor(times.length / 2)].toFixed(3)),
      buildMsP95: Number(times[Math.floor(times.length * 0.95)].toFixed(3)),
      textures: 0,
    });
  }
}
const results = {
  generatedBy: 'scripts/engine3d-perf.mjs',
  timingEnvironment: `node ${process.version} (NOT a device; relative baseline only)`,
  note: 'Triangles and draw calls are exact counts from the built objects. Frame rate on a mid phone is not measured here.',
  rows,
};
mkdirSync(join(root, 'perf'), { recursive: true });
writeFileSync(join(root, 'perf', 'results.json'), `${JSON.stringify(results, null, 2)}\n`);
for (const r of rows) console.log(`${r.phase} ${r.name.padEnd(12)} ${r.tier.padEnd(4)} tris=${r.tris} dc=${r.drawCalls} inst=${r.instances} build=${r.buildMsMedian}ms`);
