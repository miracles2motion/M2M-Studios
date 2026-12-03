# World Engine Phase H: living bounded geometry (flags, cloth-like panels, backlit foliage)

Status (end of 2026-12-01 session): A, B, C, D, F, G, H done. E (foliageSSS backlight) deferred to the next session.
Builds on Phases A–G (`7d75347`, `94c6cfc`).
Source: the leaf analysis in the session (curvature, anchored deform, backlight, veins).

## Scope and budget (session of 2026-12-01)

The aim is the smallest set that proves all three building blocks in one render. Budgets are set to be enough for a
real scene and small enough to stay inside the engine caps (tris 60k / 150k / 400k; draw calls 40 / 80 / 150).

| Item | Budget | Why this size |
|---|---|---|
| Deform plane tessellation | 24 × 16 quads = 768 triangles | Enough vertices for a smooth bend or wave; well under 1,000. |
| Deform layers per beat | 4 | A flag, a banner, two grass tufts. More is a scene-level decision. |
| Extra draw calls per deform layer | 1 | The deform rides the existing mesh. |
| Deform time | film time only, through `userData.update` | Export matches Stage. |
| Textures | 0 | Engine texture budget stays at zero. Veins and gradients are vertex colour in later phases. |
| Build cost | < 2 ms per plane (Node, cold) | Measured in the test, not estimated. |

Today: items A–D, F, G, and a flag render check. E (backlight preset) if the time allows. Not today: jellyfish, cloth
collision, leaf generator (SDF), vein geometry, and any PR.

## Phases

- **A. Plan and budget.** This file.
- **B. Schema.** `deform3d` on stage layers, all fields optional, default off so existing docs do not change.
  `bend`, `cup`, `twist`, `windStrength` in 0–1. `windSpeed` 0.2–3. `anchor` in bottom, top, left, right.
- **C. Deform shader** (`src/stage/three/deform3d.ts`). An `onBeforeCompile` patch on the surface material. Offsets
  are measured from the anchored edge, so the pinned edge stays still. The patch runs after `begin_vertex`.
  A pure TypeScript replica (`deformOffset`) is the reference for tests.
- **D. Flag and panel.** The Primitive3D `plane` gets 24 × 16 segments. A layer with `deform3d` gets a time
  uniform, set in `userData.update`. Signature includes `deform3d`, so the cache rebuilds on change.
- **E. foliageSSS preset (deferred).** A new `material3d` value. A physical material with a thin-surface backlight term,
  driven by a fixed view-space light direction. This is an approximation, not subsurface scattering. Judge by render.
- **F. Budget.** `DEFORM_PLANE_TRIS` measured from geometry at module load; a test fails if it exceeds 1,000.
- **G. Tests.** `deform3dPhaseH.test.ts`: schema defaults; zero deform is identity; pinned edge stays fixed;
  motion is a function of film time only; plane triangle count; signature changes with deform; no deform means no
  behaviour change.
- **H. Render check and docs.** 1080p flag render at t = 0 and t = 1.5 s. Compact guide line for `deform3d`
  (core guide must stay under 1,500 tokens; it is about 1,330 now). Round-up commit.

## Known limits (state them, do not hide them)

- Normals are not recomputed by the deform. Shading on a strong bend is approximate. Keep bend and cup moderate.
- Deform is stylised motion (sine and quadratic falloff), not a cloth solver. Cloth that rests on a surface or
  collides with a body is out of scope.
- Export parity is by construction (film time and the same patch). It is checked by render, not pixel-diffed here.

## Results (2026-12-01)

- Schema `deform3d` (optional, default off). Core guide 5,544 bytes; guide test checks the field names and ranges.
- Plane panel: 24 × 16, 768 triangles (budget 1,000). Cold build 1.5 ms in Node (bound 50 ms in the test).
- Render (1920 × 1080, `mattePaperCraft`, `bend 0.5, cup 0.3, twist 0.2, windStrength 0.45, anchor left`):
  pinned left edge stays fixed; the free edge curls; the frame at film time 1.5 s differs from time 0.
  A flat plane (deform off) is an unbent rectangle. Render check is visual, not pixel-diffed.
- Tests: `deform3dPhaseH.test.ts` 18, `coreGuideCompact` 18, full `check:all` exit 0 (97 files, 930 tests).
- Known limits as stated above. Not verified: a backlit look (E), a jellyfish (next), cloth collision (out of scope).
