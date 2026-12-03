# World Engine - Phase A Plan (Foundation)

Status: **Phase A implemented in the working tree of `arena/786c9e4f-m2m-studios`. Not committed, not merged, not deployed.** Verified: `check:all` exit 0 (89 files, 750 tests), `perf/results.json` written. Not verified: browser Stage vs Export frame hash.
Source: `01-PHASE-A-FOUNDATION.md` and `00-START-HERE-AGENT-KICKOFF.md` (uploaded pack). Historical version: this file.

## Scope

Phase A ships the registry, seeded RNG and hashing, clamp-and-lint params, the `Asset3D` layer, and `fruit.apple`, `fruit.pear`, `fruit.orange`. It does not ship trees, toon, characters, vehicles, or the weak-model guide.

## Files to touch

New (engine core, `src/engine3d/`):

| File | Purpose |
|---|---|
| `rng.ts` | mulberry32 seeded RNG; FNV-1a canonical hash; quantised float-buffer hash |
| `types.ts` | `Tier`, `Budget`, `Lint`, `BuildCtx`, `Generator<P>` |
| `clamp.ts` | `num`, `oneOf`, `hex` clamp schemas; `parseWithLint` (unknown keys info, adjusted values warn) |
| `budget.ts` | `LIMITS` per tier (plan section 3.4); `withinLimits`, `sumBudgets` |
| `registry.ts` | generator registry (synchronous in Phase A; see deviations) |
| `catalogue.ts` | `ASSETS` table; `resolveAssetName` (exact, alias, same words, Levenshtein <= 2); `levenshtein` |
| `buildAsset.ts` | single entry point: parse, resolve, LOD, budget check, build, lint. Never throws |
| `gen/fruit.ts` | lathe fruit with seeded wobble, stem, leaf. Budget from real geometry, leaf counted once at load |

New (tests):

| File | Purpose |
|---|---|
| `src/__tests__/engine3dPhaseA.test.ts` | the six tests in `01` section 11 plus budget-vs-real, name resolution, RNG reproducibility, 1,000-case fuzz, generator source scan |

Modified (integration):

| File | Change |
|---|---|
| `src/types/motionDoc.ts` | add `'Asset3D'` to `assembly3d` enum; add `asset`, `assetParams`, `assetSeed` with `.catch(undefined)` so import never fails on bad values |
| `src/stage/three/proceduralForeground3d.ts` | `isProceduralForegroundAssembly` accepts `Asset3D`; `proceduralForegroundSignature` includes the three new fields; `buildProceduralForegroundGroup` branches to `buildAsset` for `Asset3D`, sets `userData.assetLints` and `userData.assetBudget` |
| `src/ops/creationPolicy.ts` | add `'Asset3D'` to the allowed `assembly3d` list (otherwise `isRetiredAsset` flags it) |
| `src/ops/lintMotionDoc.ts` | per-layer `asset` lints (not found, did-you-mean, reduced detail, over budget) surface as QA checks |

Unchanged on purpose: `ThreeVolumetricStage.tsx` and `videoExportEngine.ts`. Both already branch on `isProceduralForegroundAssembly` and call `buildProceduralForegroundGroup`, so Stage and Export share one code path.

Docs (last, per kickoff rule 8): `src/shell/LlmGuideModal.tsx` (a short `Asset3D` section, only once it ships), then `node scripts/build-llm-pack.mjs`.

Perf: `perf/results.json` records triangles, draw calls and build ms per tier for `fruit.apple`.

## Deviations from the pack (need owner approval)

1. **Approval gate.** The kickoff says "do not write code until I approve the plan". The latest message says "get to work immediately". Phase A code was written in the working tree before this plan was committed. Nothing is committed or pushed until the owner confirms.
2. **Registry is synchronous.** The pack asks for async lazy `import()` with preload. The render path is synchronous and the preload plumbing does not exist yet. Phase A generators are small and bundled. Lazy code-splitting comes with the first large generator (Phase B).
3. **Field names.** The pack's `params` becomes `assetParams`, and `seed` becomes `assetSeed`, to avoid confusion with other layer fields.
4. **Placeholder has no text label.** The pack asks for a labelled grey coin. A text label needs a canvas texture, and kickoff rule 4 keeps textures out of the core path. The placeholder is a plain grey coin. The label is the QA lint.
5. **No ESLint rule for `Math.random`.** The repo has no ESLint config (and `npx eslint` must not be run). A vitest test scans generator source instead.
6. **No geometry cache yet.** `disposeProceduralForegroundGroup` frees each group's geometry. Sharing cached geometry needs reference counting, so the cache waits for that. Stage already caches groups by signature.
7. **Fixed `mid` tier.** The repo has no device-tier system. Stage and Export both use `DEFAULT_ASSET_TIER = 'mid'`, so their output matches. Export forcing `high` is deferred.
8. **Test-first was not followed strictly.** The core modules were written before the test file. The tests now run against them, and they pass. The fruit budget was corrected by the tests: the leaf is 92 triangles, not 64.
9. **Frame-hash parity needs a browser.** The pack's "done when" is a Stage and Export frame hash. Vitest verifies that both paths call one builder and produce identical geometry hashes. The browser frame-hash check is a separate step and is reported only after it runs.

## Acceptance (Phase A)

- `{ "asset": "fruit.apple" }` renders.
- Import never fails on bad params or bad asset names.
- Stage and Export hashes match (geometry hash via the shared builder; browser frame hash to be reported separately).
- Fuzzed params never throw or exceed budget (1,000 cases).
- Six tests in `01` section 11 pass.
- `perf/results.json` records triangles, draw calls and build ms per tier.
- `check:all` passes before any commit: verified (exit 0).

## Next phases (not started)

- Phase B: nature (`forest.dawn`) per `02`. The roadmap order conflicts (plan puts Nature before Toon; kickoff puts Toon right after 01). Owner to decide.
- Phase C: toon and SDF per `03`.
- Phase G: weak-model guide and evals per `04`. Not started.
- `m2m-world-engine-showcase.json` is referenced by the kickoff and plan section 12, but it was not uploaded.
