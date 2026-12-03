// World engine perf record (Phase A). Bundles the real engine code with esbuild and measures triangles, draw
// calls and build time per tier. Build time is measured in Node, not on a device: it is a relative baseline only.
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = join(root, 'node_modules', '.cache', 'engine3d-perf');
mkdirSync(tmp, { recursive: true });
const outfile = join(tmp, 'engine3d.mjs');
await build({
  entryPoints: [join(root, 'src/engine3d/buildAsset.ts')],
  bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'error',
});
const { buildAsset } = await import(pathToFileURL(outfile).href);

const measure = (obj) => {
  let tris = 0; let drawCalls = 0;
  obj.traverse((o) => {
    if (!o.isMesh) return;
    drawCalls += 1;
    const g = o.geometry;
    tris += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
  });
  return { tris, drawCalls };
};

const ASSETS = ['fruit.apple', 'fruit.pear', 'fruit.orange'];
const TIERS = ['low', 'mid', 'high'];
const RUNS = 30;
const results = { phase: 'A', generatedBy: 'scripts/engine3d-perf.mjs', timingEnvironment: `node ${process.version} (not a device)`, rows: [] };
for (const asset of ASSETS) {
  for (const tier of TIERS) {
    const times = [];
    let last;
    for (let i = 0; i < RUNS + 5; i++) {
      const t0 = performance.now();
      last = buildAsset({ asset, tier, seed: 7 });
      const t1 = performance.now();
      if (i >= 5) times.push(t1 - t0); // discard warm-up
    }
    times.sort((a, b) => a - b);
    const real = measure(last.object);
    results.rows.push({
      asset, tier,
      tris: real.tris, drawCalls: real.drawCalls,
      budgetTris: last.budget.tris, budgetDrawCalls: last.budget.drawCalls,
      buildMsMedian: Number(times[Math.floor(times.length / 2)].toFixed(3)),
      buildMsP95: Number(times[Math.floor(times.length * 0.95)].toFixed(3)),
      textures: 0,
    });
  }
}
writeFileSync(join(root, 'perf', 'results.json'), `${JSON.stringify(results, null, 2)}\n`);
console.log(JSON.stringify(results.rows, null, 0));
