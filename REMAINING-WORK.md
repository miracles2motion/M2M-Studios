# Unified Roadmap — Remaining Work by Phase

> **Current baseline:** app `0.8.39`, guide pack `v0.08.39` (showcase layout fit and component override fixes in v0.08.39; LLM doc completeness in v0.08.38; auto-layout sizing and showcase crash fix in v0.08.37; Blueprint increment shipped in v0.08.35, PR #49; release tags pending, see the Blueprint section); bounded 3D/timing implementation shipped in v0.08.33 (PR #47), roadmap cleanup in PR #48. This documentation-only roadmap update assigns the remaining proposal inventory to phases R0–R7; it does not bump the product or guide-pack version.
>
> **Owner direction:** every proposal that remains open, conditional, or deferred is assigned to R1–R7. Work already delivered is marked as shipped and removed from future implementation scope; historical phase labels are not new active phases. Phase assignments record ownership and priority only—not implementation approval or an instruction to ship everything in one release.

## Status key

- **OWNER GATE:** implementation and automated checks are recorded; a human or live-product acceptance step remains.
- **OPEN:** engineering or operational work remains in the named phase.
- **PLANNED:** proposal has a phase owner and priority. Assignment alone is not implementation approval or a runtime change; work starts only when the owner starts that phase and its gates are met.

## Blueprint upgrade increment — code landed, automated checks pending, owner acceptance open

The owner asked for the "M2M Studio Next-Gen Architecture & Upgrade Blueprint" to be applied now. The items below are implemented in code on branch `arena/786c9e4f-m2m-studios`. They are **not** owner-accepted and **not** deployed. Each one is recorded against the R-phase that owns it. Automated tests are not owner acceptance.

| Blueprint item | Phase | Status in code | Still open |
| --- | --- | --- | --- |
| Persistent global overlays (`globalLayers`, `beatRange`, `placement`, `{{beat.*}}` tokens) | R1 | Shipped in Stage and export (`src/stage/globalLayers.ts`); overlays are non-interactive in Stage | No dedicated overlay editor UI; authored through JSON/AI |
| Sub-beat layer states (`states`: timed scale, opacity, rotation, text, colour) | R1 | Shipped in the shared evaluator (`evaluateLayerStateValues`) | Icon/content-variant swaps beyond text and colour |
| Musical timing (`durationBeats` on beats, `delayBeats` on layers, `audio.bpm`) | R4 | Shipped in `resolveMusicalTiming`; seconds stay canonical | Audio-reactive beat-grid analysis |
| Cubic-bezier entrance easing (`easingBezier`) | R6 | Shipped in Stage, export, and the 3D stage entrance | Keyframe-level bezier curves |
| Shadow, layer blur, backdrop blur, blend modes (`src/stage/layerEffects.ts`) | R6 | Shipped in Stage (CSS filter/backdrop/blend) and export (Canvas shadow/filter/composite; backdrop via clipped scratch canvas) | Visual parity sign-off on real frames |
| Widgets `DonutRingChart`, `CandlestickChart`, `TabIndicator`, `NotificationToast` | R3 | Shipped in Stage and export from one data model (`src/stage/widgets/chartModel.ts`); impossible OHLC candles are dropped and counted | Live-data binding and axis labels |
| Icon layer (`iconSlug`: built-in `lucide:` glyphs, `ticker:`/`brand:` badges) | R3 | Shipped in Stage and export (`src/stage/primitives.ts`) | Full icon library and brand logo bundle |
| Duplicator layer (grid, radial, bounded `sphere3D` projection) | R3 (grid/radial); R5 (sphere3D) | Shipped as a deterministic 2D projection, max 60 items; no WebGL, no per-item depth of field | R5 owner gate for spherical/orbital duplication; parity and performance acceptance |
| Cursor layer (glide to a beat-scoped target, click ripple) and connector layer (pixel-correct line between two layers) | R3 | Shipped; references are validated at parse time within the beat | Path-following cursor and routed (elbow) connectors |
| Rich-text `==highlight==` pills, animated letterWave/scrambleDecode markup parity | R2 (typography) | Stage and export share `styledCharLines`, `scrambleDecodeLines`, and `encodeStyledCharLines`; animated text keeps accent, underline, and highlight | Stage underline offset/thickness (CSS `text-underline-offset`) is not yet measured against export's canvas rule; Stage letterWave is per-character while export letterWave is per-word |

| Parametric geometry `Extrude3D` (SVG path extrusion), `Lathe3D` (revolved profile), `Tube3D` (Catmull-Rom spline tube) | R5 | Shipped in Stage and export through one builder (`src/stage/three/proceduralGeometry3d.ts`) and one dispatch helper; bounded by vertex and segment budgets; invalid input is rejected at parse time and reported, never silently simplified | Owner acceptance of the new assemblies; no inspector UI yet (authored through JSON/AI); visual parity on real frames |
| Allow-listed `materialGraph` (emissive pulse and roughness swing locked to `audio.bpm`) | R5 (Phase 1 subset) | Shipped in Stage and export from one deterministic evaluator (`src/stage/three/materialGraph3d.ts`); schema is `.strict()` with two named nodes | Renderer migration to `three/webgpu` + TSL is **not** done (see the 3D roadmap mapping below) |

Post-mortem v0.08.30 triage (`M2M Studio Render Post-Mortem & Engine Fixes.md`) is recorded in the table after the mapping below.

Not started in this increment, and still to be planned against R-phases: auto-layout and responsive containers (R1), nested component compositions and override slots (R1), 3D primitive swarm extensions beyond `VoxelSwarm3D` (R5), audio-reactive motion and beat-grid analysis (R4), AI authoring pipeline changes for the new kinds (R4), export polish and render-profiling items (R6), and the project asset library (R7).

## Shipped baseline — not remaining work

- Shared layer `inSec` / `outSec` timing, compatibility, healing, evaluation and preview/export/audio gates.
- Fine geometry (`widthPct` 0.5–96; `heightScale` 0.1–3), aspect-aware rig sizing, literal authored text colors, voice/audio timing safeguards, and 240p/480p export tiers.
- Bounded `Primitive3D`, validated six-face decals, deterministic instanced `VoxelSwarm3D`, and schema/import/UI/stage/export integration.
- Public guides, TXT/HTML mirrors, LLM guide pack and manifest synchronized through v0.08.39.
- Release gate: 58 Vitest files / 486 tests, typecheck, token checks, motion QA and production build passed. PR #48 checks passed. Production-site smoke verification is still in Phase R0.

### Historical implementation phases — delivered baseline, not future phases

| Historical label | Verified implementation in the current codebase | Still pending |
|---|---|---|
| Phase 4 — Vector Workbench | Editable vector paths/primitives, drawing and node tools, booleans, masks, gradients, symbols, validated SVG import/export and agent operations. | R0.1 is manual owner acceptance, not unfinished implementation. |
| Phase 5 — Motion Systems | Deterministic keyframes/easing, seek/edit controls, parent/constraint and path motion, path morphing, trim/repeater channels and seeded modifiers. | R0.2 is the Motion Systems Lab/lamp owner run. |
| Phase 5.5 — Context and Continuity | Project intent/progress ledger, continuation protocol, failure memory, context digest and owner-directed provider handover. | R0.3 is the six-scenario in-product owner run. |
| Phase 6 — Creative Intelligence | Persisted Creative Brief, seeded dealers, token enforcement, copy/design scoring, illustration recipes and mocked blind-judge harness. | R0.4 live weak-model acceptance; dedicated brief/re-deal UI and reference grounding remain R4. |
| Phase 7 — Launch Film / Wisp | Word-timing, mascot/device compounds, seeded particles and Wisp trait fixture are implemented. | R0.5 is end-to-end Wisp owner acceptance. |
| Phases 8–10 — Rigs, Prop Cinema and Reliable Builds | 2D/3D custom and built-in rigs, five hero prop rigs, 3D transform channels, Camera 2.1 rack focus, component save/stamp/replace, media/rig preflight and autonomy-loop core. | R0.6 is in-product rig/prop/autonomy acceptance; only the specifically scoped residuals in R1/R3–R7 remain future work. |

Logo DNA is a separate, newer code-present workflow—not an unbuilt Phase 4 or R2 feature. `src/vector/logoDnaEngine.ts` and the Inspector already provide color/monochrome tracing, corner-background isolation, editable color-grouped SVG paths, fidelity/similarity/complexity feedback, a difference heatmap, and approve/keep/reject behavior. No dedicated Logo DNA suite under `src/__tests__` or separate owner-acceptance record was found; that is a coverage/quality-acceptance caveat, not evidence that the workflow is missing. A focused live trace check can be added alongside R0.1 if the owner wants it.

---

## Phase R0 — Close shipped work and verify the release

**Priority:** immediate. **Purpose:** finish owner acceptance and operational verification for work already delivered; do not confuse merge/automated tests with acceptance.

### R0.1 — Phase 4 Vector Workbench owner acceptance — **OWNER GATE**

Follow [`PHASE 4 - VECTOR WORKBENCH ACCEPTANCE.md`](PHASE%204%20-%20VECTOR%20WORKBENCH%20ACCEPTANCE.md):

1. Pen path corners/curves, closing/finishing, cancel-without-layer, and Continue Path on an open path.
2. Editable Pencil geometry plus stroke undo/redo.
3. Node/handle movement, lasso, Shift constraints, Alt handle breaks, and Escape rollback with no undo entry.
4. Insert-on-curve without silhouette change; node type, split/join, reverse, simplify, round, align and distribute operations.
5. Boolean union/subtract/intersect/XOR, editable Divide, front-art Trim, and Merge with different fills.
6. Arc/rounded-primitive conversion without visual change; outline, cap and dash checks.
7. Clip/alpha/luminance/invert masks; edit mask data/opacity/stops; release to editable path.
8. Fill/stroke gradient handles, color/position/alpha stops, preview/export parity.
9. Linked-symbol propagation, detach behavior and preserved placements.
10. Editable SVG export/import round-trip; unsafe/unsupported SVG fails without document mutation.
11. Reload persistence and narrow-mobile workflow without horizontal overflow.
12. Run the documented final Co-Director prompt; inspect the actual diff/rejections, undo/redo, export/import, and confirm an unrelated audio-only edit preserves vector styling/masks/gradients/viewBoxes.

### R0.2 — Phase 5 Motion Systems owner acceptance — **OWNER GATE**

Try the Motion Systems Lab and lamp scenarios from [`PHASE 5 - MOTION SYSTEMS.md`](PHASE%205%20-%20MOTION%20SYSTEMS.md) and [`TITANIUM LAMP - Project Review.md`](TITANIUM%20LAMP%20-%20Project%20Review.md). Verify keyframe seek/edit, easing, path motion, parent-child constraints, morph correspondence, repeaters/trims/modifiers, agent parity, undo/cancellation and deterministic Stage/export behavior.

### R0.3 — Phase 5.5 Context and Continuity owner acceptance — **OWNER GATE**

Run all six scenarios from [`PHASE 5.5 - CONTEXT AND CONTINUITY.md`](PHASE%205.5%20-%20CONTEXT%20AND%20CONTINUITY.md):

1. End after beat 3/6; a fresh session resumes beat 4 without changing completed beats.
2. Interrupt a provider response mid-transaction; the document remains atomic and the next turn resumes the in-progress beat.
3. Rate-limit provider A; confirm the turn stops without switching. The owner explicitly selects provider B and supplies the handover packet; verify the resumed beat and receipt.
4. After a rejected edit, confirm failure memory prevents the same invalid construction.
5. In a >20-turn project, confirm an early owner decision is honored at turn 25.
6. Confirm receipts match actual diffs and approved beats are never rebuilt without owner confirmation.

### R0.4 — Phase 6 current-core owner acceptance — **OWNER GATE**

Run the six-brief quality set in [`PHASE 6 - CREATIVE INTELLIGENCE.md`](PHASE%206%20-%20CREATIVE%20INTELLIGENCE.md) against at least two configured providers, including one deliberately weak/low-cost model. Check zero reading collisions, grouped illustration, token fidelity, distinct compositions, blind-judge average ≥8/10 **and** human recognition of the intended subject, and truthful receipts. Phase R4 contains the remaining Phase 6 engineering work (reference grounding and dedicated UI) before the phase is finally closed.

### R0.5 — Wisp launch-film owner acceptance — **OWNER GATE**

Run the Wisp replication prompt in [`PHASE 7 PROPOSAL - LAUNCH FILM (Reference Gap Analysis).md`](PHASE%207%20PROPOSAL%20-%20LAUNCH%20FILM%20%28Reference%20Gap%20Analysis%29.md). The Wisp import fixture/regression is not the same as an end-to-end product acceptance.

### R0.6 — Rig, Prop Cinema and Autonomy owner acceptance — **OWNER GATE**

Complete the in-product scenarios in [`PHASE 8, 9, 10 PROPOSAL - RIGGED CHARACTERS, PROP CINEMA, RELIABLE BUILDS.md`](PHASE%208%2C%209%2C%2010%20PROPOSAL%20-%20RIGGED%20CHARACTERS%2C%20PROP%20CINEMA%2C%20RELIABLE%20BUILDS.md): rig/pose behavior, shipped prop-rig and Camera 2.1 rack-focus Stage/export behavior, media preflight, user/agent capability parity, and the autonomy fixture including a truncating provider completing a 12-beat film. Rack focus is implemented; verify the actual Stage/export result and preserve the documented plane-approximation limit—do not claim per-object depth of field. Also replay [`IMPLEMENTATION PLAN - Plan-First Beat-by-Beat Building.md`](IMPLEMENTATION%20PLAN%20-%20Plan-First%20Beat-by-Beat%20Building.md) §11: no mutation before plan approval, exactly one beat per turn, Manual/Auto sequencing, cancellation, and no silent provider switch.

### R0.7 — Production deployment smoke check — **OPEN**

Verify the live production deployment's app version, `/version.json`, guide pages, and that published capability text matches the bounded 3D behavior. Also smoke-test SPA routing, `/api/ai/tts` routing where configured, HTTPS/security headers, MIME/download headers, and a representative project import/export. CI and Vercel preview checks passed; this live production check has not been done. Do not make paid provider calls or submit private user media without a separate owner decision.

---

## Phase R1 — Timeline, persistent layers and responsive composition foundations

**Priority:** highest engineering foundation after R0. Enables later editors and complex scenes.

- Add document-level persistent/global overlays anchored to stable beat IDs, with explicit z-order and below/above-beat compositing.
- Define overlay token, in/out timing, locking and empty-range behavior; integrate editing, import/export, aspect reflow, audio signatures, rendering and AI operations.
- Define auto-layout/group containers using the existing group/component model first: row, column, stack, grid, padding, gap, alignment and hug-content sizing. Preserve stable IDs and non-destructive import healing; recursive containers must work across every editor and renderer before shipping.
- Add typed, seekable sub-beat state transitions for fill, text and icon/content variants, compatible with layer lifespans. Existing Phase 5 keyframes already cover scale and opacity/visibility; those channels are not new R1 scope.
- Extend the shipped component definition/stamp/replace model (`componentDefinitions`, `defineComponent`, `stampComponent`, `replaceComponentEverywhere`, stable instance IDs and anchor transforms) with genuinely nested compositions, optional per-instance override slots, responsive constraints and accurate computed group bounds. Basic reusable-component creation, stamping and replacement are delivered—not R1 implementation work.
- Do not add a second reference system for existing components or uploaded media: current component IDs/source IDs and `assetRef` already bind those records, and Phase 10 preflight reports missing references. Project-level asset collection/version history is the separate R7 residual.

**Sources:** `NEXT-GEN UPGRADE IMPLEMENTATION PLAN.md` §3 Phase 1.2 and Phase 2; `PHASE 8, 9, 10 PROPOSAL - RIGGED CHARACTERS, PROP CINEMA, RELIABLE BUILDS.md` §3 nested composition/component scope; `M2 VECTOR - Vector Intelligence Research and Roadmap.md` §§2–3, 15; archived A–Z proposal §§10, 12, 15.

## Phase R2 — Vector Studio, Logo DNA, typography and identity

**Priority:** high, after the delivered vector core has passed R0.1 owner acceptance. This phase extends shipped authoring into richer identity and typography; it does not reopen the Phase 4 tool checklist.

- Inline `==word==` background-highlight pills with contrast-safe text now render in Stage and Canvas export, including word-stagger/typewriter entrances. The existing `*accent*` / `~underline~` marks, `highlightSweep` entrance and blinking typewriter caret are also shipped; do not list these as future work.
- Build an offline-safe, licensed icon/brand registry with user-replaceable marks. The current small registered icon set is for bounded 3D decals, not a general content/brand asset library.
- **Logo DNA residuals:** improve semantic part segmentation/naming beyond color-grouped paths; replace the current coarse `circle`/`rectangle`/`mark` hint with robust primitive recognition; add actual typography recognition; and evaluate VTracer/WASM against the shipped ImageTracer fallback before changing the engine. A dedicated trace-correction flow or Logo DNA regression suite, and a separate owner-acceptance record, were not found in this audit. Treat these as narrow quality/acceptance gaps, not an unbuilt Logo DNA feature; a focused manual check can be added alongside R0.1 if desired.
- Build the Typography Laboratory beyond shipped rich-text marks, typewriter/blinking caret, `wordStagger`/`letterWave` entrances and narration-timed word reveals: text-on-path; live-text vs outline workflows; precise per-character/word/line authoring controls; variable-font axes; font matching/kerning; outline morphing; and text masks/fills.
- Extend linked vector symbols into identity systems: semantically named logo parts, lockups/variants, brand constraints, treatments and non-destructive side-by-side comparison. Phase 4 linked-symbol propagation/detachment is already delivered; this is not a request to rebuild reusable symbols.
- If the archived logo-matte proposal is still desired, improve beyond the current corner-color isolation for gradients/complex backgrounds, with reversible controls and an explicit preview.

**Sources:** `M2 VECTOR - Vector Intelligence Research and Roadmap.md` §§1–6, 10, 14(B/D/F), 15 Phases 1/2/4; `NEXT-GEN UPGRADE IMPLEMENTATION PLAN.md` §3 Phase 1.3; archived A–Z proposal §§4, 9, 14.

## Phase R3 — 2D graphics, procedural illustration, widgets and vector motion

**Priority:** high, after R1's scene/timeline foundations and alongside R2 as capacity allows. Existing widgets, vector primitives, repeaters, motion channels and rigs are the baseline; this phase adds only the capabilities below that are not already present.

- Add the genuinely missing data/UI families: a dedicated TabIndicator; standalone Notification/Alert and wallet/app-frame variants beyond the current device-scene compound; and native Donut/Candlestick charts with truthful input/unit validation. `ProcessFlow` already adapts to horizontal/vertical stepper layouts; `DeviceFrameCard` and `setDeviceScene` already provide phone UI, including a notification card; `LockSecurity`, `BarGrowth` and `SparklineTrend` already cover related concepts. The `DonutMetric` alias is an odometer, not a donut chart.
- Extend the shipped bounded vector repeater (copies, rotation, scale, opacity and keyframeable copy count) into deterministic grid/radial/path distribution layouts, with stable bounds, per-instance controls, seeded variation and instance limits. The current transformed-copy repeater is not a general layout duplicator.
- Add stable-ID connectors and a cursor actor: target references, route validation, overlap/occlusion management and deterministic path animation. Existing line/arrow primitives do not provide linked connector endpoints or cursor actors.
- Expand procedural graphics/illustration beyond the existing editable primitive/path catalog, illustration dealers and repeater: contours, halftones, guilloché, procedural waveforms, noise fields, patterns and editable data-bound shape builders.
- Add only the missing vector-motion channels: animated dash offset, mask-reveal progress, per-node keyframes, gradient/stop animation and logo-animation recipes. Draw-on/trim, path motion, path morphing and animated repeater count already ship with Phase 5 and remain in the R0.2 acceptance gate; do not reopen them as R3 implementation work.
- Phase 8 already delivered the 2D/3D rig system, built-in characters/objects, custom `defineRig`, poses/clips and the legacy 2D `setMascot` compound. Further character-construction kits or saved motion-scene libraries are optional R3 extensions only if owner acceptance exposes a specific gap; they are not missing general rig/mascot support.
- Extend the existing `BentoRevealGrid`, per-beat camera moves and transition vocabulary into composed multi-beat camera-driven reveals only where a concrete choreography need is approved; preserve deterministic seek and reduced-motion behavior. The Bento widget and camera primitives themselves are already shipped.

**Sources:** `NEXT-GEN UPGRADE IMPLEMENTATION PLAN.md` §3 Phase 2; `M2 VECTOR - Vector Intelligence Research and Roadmap.md` §§7–10, 14(C/E), 15 Phases 3/5, expanded research §§1, 5–8, 10–12, 15–16, and showcase plan; archived A–Z proposal §§8–9, 14.

## Phase R4 — Agent reliability, audio, creative intelligence, visual QA and reference workflows

**Priority:** high, after the R1/R3 timing and rendering contracts are stable. Any regression in transaction safety or truthful completion is a blocker to expanded autonomy, not work to defer behind new features.

- Maintain the agent-reliability baseline: project/revision-bound atomic commits, isolated previews, cancellation/rollback, stable-ID and non-target-property preservation, scoped destructive-edit confirmation, truthful receipts, and truthful claims about visual evidence. These controls were implemented in `CREATIVITY FIXES - Implementation and Verification.md`; only a verified gap or regression is open work here.
- Plan-first approval and one-beat-at-a-time building shipped in v0.08.10; continuity, cancellation, honest receipts and owner-directed provider choice are also implemented. This is not new R4 build scope. Replay the plan/autonomy fixtures in R0.6, and address only a verified regression or a measured gap in elapsed-time/remaining-budget feedback before extending the loop.
- Add optional `durationBeats`/`delayBeats` derived from BPM, retaining seconds as canonical time and defining tempo-edit behavior so explicit timings do not drift.
- Prototype deterministic audio-reactive motion from decoded audio with cached analysis; handle silence/unavailable audio honestly; no microphone dependency.
- Finish Creative Intelligence: dedicated visual Creative Brief editor, owner-facing re-deal control, and reference grounding that extracts principles from an owner-selected film/look without copying it.
- Run live weak-model acceptance for the six Creative Intelligence briefs per R0; retain scored QA and human subject recognition as separate criteria.
- Recheck older foundation findings before reopening them. Project-seeded brief variation, deterministic palette/background/motion dealers, `copyLint`, continuity, and fixed first-progress/idle/total provider caps already exist. Possible residuals are cross-project near-duplicate warnings (distinct from the shipped seed variation), re-drafting a brief when the project pivots, further dealer/copy improvements only when weak-model evidence supports them, explicit readiness-triggered voiceover (current auto-synthesis runs when voiceover is enabled and the document changes), owner-visible elapsed/remaining-time progress, and adaptive—not merely fixed—wait budgets. Keep each conditional until a current baseline test demonstrates the gap.
- Build deterministic local keyframe contact sheets and visual-critique workflows on the existing snapshot path; add a service/API only if a concrete need is established.
- Extend OpenUI operations/prompts only after schema, evaluator, renderer/export parity, tests and truthful receipts exist. Split the agent rail's turn runner into independently testable units where this measurably improves reliability; add reusable authoring macros only where prompt-size/reliability evidence justifies them.
- The tab-by-tab user/agent capability audit was recorded in v0.07.96: schema-derived operations cover the authoring controls, while binary uploads, project management and export-time choices are explicitly owner-only. This is shipped audit work, not an open R4 backlog item; review new controls for parity as a regression/acceptance check in R0.6.
- Extend audio only beyond the shipped four-track editor/mix, waveform-peak previews, voiceover generation, automatic music ducking/CTA fade, per-layer sound cues and deterministic 48 kHz export mix. Candidate residuals are direct waveform editing, beat/transient analysis and richer multilingual casting/pronunciation controls; do not backlog the existing mix, ducking or cue systems.
- Extend beyond shipped per-beat camera moves, Camera 2.0/2.1 focus controls and the `worldCameraContinuous` transition only where a distinct gap remains: persistent World-Canvas navigation, cursor-follow/velocity-banked zoom, visual-energy/retention telemetry, seamless-loop analysis and reference-video cinematography reconstruction. Do not treat current camera motion or rack focus as unimplemented.
- Define the assisted creative workflow for turning a reference video/sketch into a measured, editable plan; preserve attribution and avoid copying protected assets.

**Sources:** `NEXT-GEN UPGRADE IMPLEMENTATION PLAN.md` §3 Phase 3; `IMPLEMENTATION PLAN - Plan-First Beat-by-Beat Building.md`; `CONTEXT RESEARCH - Agent Continuity and Provider Handover.md`; `PHASE 6 - CREATIVE INTELLIGENCE.md`; `CREATIVITY RESEARCH - Model-Independent Design Intelligence.md`; `CREATIVITY AUDIT - Findings and Upgrade Proposal.md` F01–F17/F20; `FOUNDATION AUDIT - v0.08.08 Codebase, Speed and Originality.md` B2–B9/B12; `AGENT OUTAGE FIX - v0.07.84 Dialect Regression.md`; `EXPORT FAILURE DIAGNOSIS - v0.07.97 Wisp Build Attempts.md` and diagnoses 2–4; `PHASE 7 PROPOSAL - LAUNCH FILM (Reference Gap Analysis).md`; `PHASE 8, 9, 10 PROPOSAL - RIGGED CHARACTERS, PROP CINEMA, RELIABLE BUILDS.md`; `M2 VECTOR - Vector Intelligence Research and Roadmap.md` §§8–9, 14(A/B/E), 18–19, expanded research §§13, 16–18; archived A–Z proposal §§2–3, 5, 7, 10, 14.

## Phase R5 — 3D systems, rigs, assets and safe procedural geometry

**Priority:** strategic; after the current bounded 3D implementation remains stable, R1 document foundations are available, and any R6 safety/performance prerequisite for the specific proposal is defined. R5/R6 work may be staged together where needed.

The current 3D policy is already settled: legacy foreground assembly presets remain retired; authoring is limited to human-uploaded `CustomGlb`, supported rigs/`threeWorld`, bounded `Primitive3D`, validated decals and deterministic `VoxelSwarm3D`. R5 does not reopen that policy or restore the catalog. The proposals below are future evaluation only—not implementation approval or a change to v0.08.34 runtime support—and start only when owner-approved with the applicable safety, schema, parity, accessibility and performance gates.

> **Shipped Prop Cinema baseline, not an R5 task:** five built-in hero-prop rigs, 3D transform/keyframe channels, named rig choreography and Camera 2.1 rack focus are already present. The current `jelly-stack` has authored settle/wobble clips; there is no general physics solver. R0.6 owns acceptance, and the plane-approximation limit on depth of field must remain explicit.

- Specify and, if safe and useful, implement 3D text and 3D widget/hero workflows with clear semantics, layout bounds, accessibility, seekability and Stage/export parity.
- Evaluate declarative procedural 3D scene/prop kits (terrain, architecture, environment and hero-prop grammars); agent-authored structures must be typed, schema-validated and compiled by deterministic builders, never arbitrary model-authored JavaScript.
- Only if R0.6 acceptance identifies a specific unmet need, consider extending beyond the shipped five prop rigs with typed parametric props or generated physics-lite stack/topple settles. This is a conditional proposal, not an active implementation task; any new Stage/export work must pass R6 parity/performance gates and must not imply per-object depth of field.
- Design safe AI-authored mesh/geometry authoring: typed representation, schema validation, hard complexity/size budgets, sanitization, deterministic rendering and import/export. Evaluate arbitrary mesh payload support; do not accept unvalidated raw mesh bytes.
- Design bounded 3D duplicators (including spherical/orbital distributions) with deterministic seeds, instance limits, stable seeking, authoring controls and export budgets.
- Evaluate TRELLIS/structured 3D generation and related model-generated assets for license, privacy, safety, payload provenance and deterministic/portable export before any integration.
- Extend vector-to-3D only with controlled extrusion/bevel/material rules and explicit user control; retain editable source vectors and test 2D/3D conversion parity.
- Build the proposed human-uploaded GLB intelligence path: asset inspection, pivot/scale normalization, safe scene-graph manifest, turnaround preview, named part animation (`PartHinge`, `PartTranslate`, `ExplodeParts`) and deterministic embedded-clip scrubbing.

#### 3D engine upgrade (alien-3D roadmap) — phase mapping and status

The owner asked for the `m2m_studio_the_alien_3d_roadmap_webgpu_tsl_beyond` upgrade to be built now, in its priority order, with tests. That is owner direction for this increment; it does **not** close the owner gate on any R5 item, and no item below is owner-accepted or deployed. The sphere3D duplicator decision (below) is still open.

| Roadmap phase (priority) | Status in code | Still open |
| --- | --- | --- |
| 1 — WebGPU/TSL materials | **Partial.** Allow-listed `materialGraph` (emissive and roughness pulses) with a deterministic evaluator, bound to film time on the musical grid (`bpm`), not a wall clock. Five existing material presets are unchanged. | **Renderer migration not done.** `three@0.187` ships `three/webgpu` and `three/tsl`, but Stage and MP4 export both run on `WebGLRenderer` with `preserveDrawingBuffer`. A swap needs visual parity and export-determinism checks on real frames, which this environment cannot run. Decision needed. |
| 2 — Post-processing and custom lights | **Partial.** Lighting rigs `neonEdge` and `flatCatalog` in one shared module (`src/stage/three/sceneRig3d.ts`); the original two rigs keep their exact numbers. **2D-compatible post shipped:** `background.postFx` vignette and seeded grain (`src/stage/postFx2d.ts`), applied in Stage and export from the same values. | **Bloom and SSAO are not built.** They need a WebGL render pass and a parity gate. Custom per-light authoring is not built. |
| 3 — Procedural geometry (`Extrude3D`, `Lathe3D`, `Tube3D`, `CSG3D`, `SplinePath3D`) | **Shipped in code.** Parametric geometry is bounded (60,000 vertices). `CSG3D` is a fixed-shape boolean (union, subtract, intersect; empty results are rejected, never replaced). `SplinePath3D` is the object spline (`splinePath3dPoints`, procedural 3D only), and the camera half is `camera.splinePoints` plus `camera3dPath`. | Owner acceptance. Visual verification of the geometry in a rendered frame. |
| 4 — Compute swarms at 100k+ | Not started. Current `VoxelSwarm3D` cap is 300 (`particleCount` max 300, verified in `motionDoc.ts`). | GPU compute depends on Phase 1 (WebGPU). The roadmap's 300-voxel cap is the real limit until then. |
| 5 — Continuous world and spline cameras | **Partial.** Per-beat spline camera (`camera.splinePoints`, 2–8 points) and a film-wide `camera3dPath` (2–8 points, overrides beat splines and the orbit), both through the shared camera pose in Stage and export. | Spline editing UI is not built. The "continuous world" background across beats is not built. |
| 6 — Gaussian splat background | **Not built. Roadmap correction:** `THREE.GaussianSplat` does **not** exist in the three.js core at `0.187`. Splat loaders exist only in `three/examples` (`SPLATLoader`, `GaussianSplatPLYLoader`, `SPZLoader`, `KSPLATLoader`, `GLTFGaussianSplatLoaderExtension`). | **Dependency decision:** the roadmap's Spark 2.0 renderer is not installed and needs owner approval. Splat content is user-supplied media, so it also needs the R0.7/R7 policy for private media. |
| 7 — Rapier physics pre-bake | **Shipped in code.** `@dimforge/rapier3d-compat@0.12.0` is pinned as a direct dependency (npm latest is 0.21.0; not adopted). `swarmFormation: physicsSettle` runs a seeded Rapier bake (2–300 particles, 2.4 s, 240 Hz, floor guard). The bake is cached, and playback reads it without stepping physics. | Owner acceptance. The bake is a bounded approximation, not a converged simulation, and its visual result has not been checked on a frame. |
| Feedback loop — headless snapshot API and bounding-box telemetry | **Shipped as geometry telemetry.** `frameSnapshotTelemetry(doc, beatIndex)` (`src/ops/frameSnapshot.ts`) returns per-layer boxes, off-stage flags and safe-zone findings. Foreground mesh, vertex and bounds telemetry is in `src/stage/three/foregroundTelemetry3d.ts`. | **Pixel snapshots are not built.** They need a headless browser, which this environment cannot run. |

**Owner approval recorded (this session, "I approve everything"):** the owner approved the open items below. An approval authorizes the work; it does not mean the work is built. The built part of this round is the four Alien-3D test templates (`alien-3d-turned-form-16x9`, `alien-3d-cut-stack-9x16`, `alien-3d-settle-1x1`, `alien-3d-path-of-light-16x9`, in `src/data/alien3dTemplates.ts`), which the owner will test and export.

- WebGPU renderer migration (`three/webgpu`, TSL): approved; **not started.** Stage and export stay on WebGL until a real browser run shows visual parity and export determinism.
- Bloom and SSAO: approved; **not started.** Needs the WebGL pass and a parity check in a real browser.
- Compute swarms at 100k+: approved; **not started.** Depends on the WebGPU migration above.
- Gaussian splat background (Spark): approved. **Installed as `@sparkjsdev/spark@2.1.0`, not 2.0.0.** Spark 2.0.0 declares a peer `three@^0.180` and this repo runs three 0.187, so npm refuses it. 2.1.0 is the first 2.x release that accepts 0.187. The splat layer itself is **not built**; it needs a user-supplied splat file under the private-media policy and a browser check.
- R7 project asset library: code landed (pure model, persistence, save-time ingest, preflight, Project assets panel in the Studio). Automated tests only. Owner acceptance and any cloud sync remain open; R7 cloud sync is out of scope.
- Sphere3D duplicator: approved to keep. The code is unchanged; it stays a 2D projection, as before.
- Auto-layout containers (Pillar 2 / R1): **built in code.** `autoLayout` and `layoutParentId`, with row, column, stack, grid, padding, gap, justify and align, and nesting. Resolved in normalization (`resolveAutoLayoutDoc`), so Stage, export and the editor share one result. Containers are fixed-size; **hug-content sizing is not built.** No AI operation for layout yet (Pillar 10).
- Nested components and override slots (R1): **partly built.** Nested layout containers are built. Override slots, responsive constraints and computed group bounds for components are **not started.**
- Audio analysis (Pillar 9): **analyzer built, not wired.** `src/audio/audioEnvelope.ts` gives a deterministic loudness envelope and a bounded scale map. It is not yet applied to layer motion in Stage or export, and it needs the shared master-mix buffer (`renderMasterMixBuffer`) plus a browser check for timing.
- AI authoring beyond spec and descriptions (Pillar 10): **not started.** The schema accepts the new fields, but the AI has no layout or audio operations yet.
- Swarm extensions (Pillar 3): **not started.**
- Export polish and profiling (Pillars 11–12): **not started.** Needs a browser for timings.
- Pixel snapshots and post-mortem checks against the reference MP4s: still need a browser run; not done.

The owner's recommended defaults from the last decision round are applied: sphere3D kept as a 2D projection, Spark 2.0 and the direct Rapier dependency held, and the WebGPU renderer migration deferred.

Other items from the roadmap are bounded by policy: World Labs or other paid model-generation calls are out of scope without a separate owner decision, and no model-authored JavaScript is accepted.

#### 2D v0.08.30 render post-mortem — triage

| Post-mortem item | Status | Evidence |
| --- | --- | --- |
| Fix 1 — contrast guard overriding explicit `customColor` | **Already fixed.** `resolveTextLayerColor` returns explicit custom hex literally. Contrast correction applies only to `==highlight==` pills. | `src/stage/stageContrast.ts`; `post2dRegressionGuards.test.ts` |
| Fix 2a — rig part `widthPct` clamp at 8% | **Already fixed.** Rig parts clamp at a 0.5 floor, and the schema minimum is 0.5. | `src/ai/rigLibrary.ts` (`Math.max(0.5, …)`); regression test |
| Fix 2b — 16:9 rig stretch | **Already fixed.** Rig y-offsets scale by stage aspect so rig units stay square. | `src/ai/rigLibrary.ts` `toStage`; regression test |
| Fix 3a — document `heightScale` and `vectorCornerRadius` | **Already documented, with different wording.** The spec states `heightScale` is not a universal formula and `vectorCornerRadius` is in viewBox space, not a percentage. The post-mortem's proposed formula was **not** adopted because it does not match the implementation. | `public/docs/m2m-project-json-spec.md` §3.2 |
| Fix 3b — `heightScale` floor 0.4 → 0.1 | **Already fixed.** The schema floor is 0.1. | `motionDoc.ts`; regression test |
| Fix 4 — `voiceAutoSyncEnabled: false` must clamp to authored beat time | **Already fixed.** Playback and mix are clipped to authored time; export duration uses the nominal sum. | Existing test `voiceoverCadenceAudioControlAndExport.test.tsx` |
| Authoring 1–5 (`/` in a URL, space-padding columns, `heightScale` guesses, hardcoded accessory positions, late `particleBurst`) | Documented as authoring guidance in the spec and design rules (see the spec §5b notes). | `m2m-project-json-spec.md`, `m2m-design-rules.md` |

The post-mortem was written against v0.08.30; the code shipped in v0.08.35 already behaves as its recommended fixes describe. Visual confirmation on a fresh render is still needed, and is an owner-side check.

**Sources:** `NEXT-GEN UPGRADE IMPLEMENTATION PLAN.md` §§1.4 and deferred notes; `CREATIVITY AUDIT - Findings and Upgrade Proposal.md` §Recommendation on 3D; `CREATIVITY RESEARCH - Model-Independent Design Intelligence.md` B4/TRELLIS; `PHASE 6 - CREATIVE INTELLIGENCE.md` 3D boundary; `PHASE 7 PROPOSAL - LAUNCH FILM (Reference Gap Analysis).md` Gamdom stretch; `PHASE 8, 9, 10 PROPOSAL - RIGGED CHARACTERS, PROP CINEMA, RELIABLE BUILDS.md` §§1–2; `M2 VECTOR - Vector Intelligence Research and Roadmap.md` §§14(G), 15 Phase 6, expanded research §§6, 14; archived A–Z proposal §§4–10, 14 and milestone 8.

## Phase R6 — Rendering, export, interoperability and campaign delivery

**Priority:** high as each capability lands; performance/security gates apply before expanding formats.

> **Shipped, not future R6 implementation:** Camera 2.1 rack focus is present in the shared Stage/export evaluator; its plane-approximation limit and owner acceptance are recorded in R0.6. The `Signal Becomes Story` M2 Vector showcase template and regression tests also exist. Preserve the depth-of-field limit and treat the showcase as a cumulative regression/acceptance artifact—not a new deliverable. Only measured render/performance gaps and updates tied to separately approved features belong below.

- Profile motion blur and compositing effects at representative 1080p/4K sizes; set performance/memory budgets and preview/export parity.
- Implement bounded layer shadows, blur, backdrop blur and blend modes across supported DOM/Canvas2D/WebGL paths; add bloom/vignette/grain/chromatic aberration only after profiling and deterministic parity.
- Specify broader safe SVG import-to-layer mapping, license/security limits, sanitizer budgets and non-destructive error behavior beyond the current supported editable SVG workflow.
- Treat Lottie/Rive import/migration as a dedicated parser project; assess Lottie export, image sequences, transparent exports and deterministic SVG rasterization as separate deliverables.
- Audit bundled/custom font behavior; decide remote font policy without making films network-dependent.
- Finish color-management, Stage/Canvas/WebCodecs parity, memory/performance hardening, browser/device certification and cross-format export fixtures.
- Run an export-stress matrix across aspect ratios, templates, audio combinations, duration, uploaded media, low-memory/mobile conditions and MP4/WebM/WAV/ZIP; verify duration, codecs, frame rate, sync and playability with media tooling.
- Implement multi-aspect campaign packages, hook variants, covers/subtitles/source bundles where not already present and verified.
- Design real-footage match-cut/melt compositing as a deterministic, consent-aware outro workflow; include safe screenshot/identity handling and clear spec-ad disclaimers.

**Sources:** `NEXT-GEN UPGRADE IMPLEMENTATION PLAN.md` §3 Phase 1.5 and Phase 4; `PHASE 8, 9, 10 PROPOSAL - RIGGED CHARACTERS, PROP CINEMA, RELIABLE BUILDS.md` §2 camera/Stage/export acceptance; `PHASE 7 PROPOSAL - LAUNCH FILM (Reference Gap Analysis).md` owner-accepted Wisp benchmark; `M2 VECTOR - Vector Intelligence Research and Roadmap.md` §§11–13, 19, showcase plan; archived A–Z proposal §§6, 11–12, 14.

## Phase R7 — Production platform, shared assets and creator operations

**Priority:** platform work follows the authoring/render core. Security, privacy, data-recovery and deployment checks remain release gates for any broader public/paid/high-scale launch; roadmap placement does not certify launch readiness.

> **Shipped release control, not new R7 work:** `check-version.mjs` and CI checks keep `package.json`/`package-lock.json` versions aligned and require a matching release tag; guide-pack generation writes the guide manifest. Preserve these regression gates; R0.7 still performs the live deployment smoke check.

- **Decisions taken (owner: \"do the recommended\"), recorded so they can be reversed:**
  - **Spark:** `@sparkjsdev/spark` stays at **2.1.0**. The approved 2.0.0 pins `three` `^0.180.0`, which cannot install with `three` 0.187.0 (ERESOLVE). 2.1.0 is the newer release of the same 2.x line and declares `three >=0.180.0`, which 0.187.0 satisfies. `npm ls` shows no invalid or missing dependencies. Downgrading `three` to reach 2.0.0 would change the renderer for every film, so it was not done.
  - **Bloom export:** never skipped. Without canvas `filter` (Safari before 18), export uses a downscale-and-upscale blur. This closes the Stage/export drift that the earlier skip created.
  - **Asset library and the secret redactor:** the library (`ProjectRecord.assetLibrary`) is saved outside `redactSecrets`, because the redactor can rewrite substrings of base64 binary. The rest of the record is still redacted.
  - **Version:** bumped to **0.8.35** (the repo bumps the patch for each release, and the spec header already said v0.08.35). `check-version --base` against current `main` (0.8.34) passes.
- **Release tag gap (open, owner step):** `Verify Delivery` on push to `main` runs `check-version --require-tag`, so the merge commit needs a `vX.YY.ZZ` tag. Tags exist through `v0.08.31` only. `v0.08.32` to `v0.08.36` were merged without tags, and `main` verify has been red since PR #47. Creating and pushing the tag for each delivered version on its merge commit clears the check (for the current `main` head, that is `v0.08.39`; earlier merges need their own tags too), then re-run the failed job. This needs a tag push, which is outside the branch-only push rule for this session, so it is an owner decision and has not been done.
- **Decision (bloom ordering, settled):** foreground 3D with SSAO, then bloom, then vignette and grain, in both Stage and export. Bloom sits under the vignette and grain so the frame edge and film grain stay on top. Export skips bloom when its 2D context has no `filter` support; Stage always applies it. That one difference is documented in the spec (§5d). Visual confirmation of glow strength is still open.
- Audio opacity: not wired. The approved scope was audio-reactive scale only (`1 + amount × loudness`). Opacity is not reactive, and the spec says so. Adding it would be a new feature, not a finish.
- Blueprint R1 auto-layout shrink warning: `autoLayoutShrinkReport` and lint `auto-layout-shrink` are tested on the authored document. **Open gap:** the Studio store lints the normalised document after each edit, and normalisation clears the shrink flag, so the warning does not reliably reach the editor. Fixing it needs the store to carry the authored shrink state through its edit path. Not done in this increment.
- **Fixed in 0.8.39 (browser-checked in headless Chromium, desktop-sized phone viewport):** opening the showcase ran the safe-zone fitter on the raw authored doc, where auto-layout children sit at (0, 0). The fitter then scaled the card to 0.54 and moved its children out of it. `fitDocToSafeZone` now resolves the layout first and re-derives children after fitting. Also fixed: a slot `customColor` override never rendered, because the stage reads `customColor` only when `colorTone` is `custom`. The override now sets the tone. The component pill is now a highlight box with a readable label, and the duplicator items are larger and labelled with short words. Tests: `autoLayoutSafeZoneAgreement.test.ts`, `componentInstances.test.ts`.
- **Fixed in 0.8.37 (verified by tests):** auto-layout sized non-text children as squares, so a 1.4-high card measured as 139% tall and its children were placed outside it. Layout now sizes every non-vector kind with the safe-zone box model (`src/types/layerBoxModel.ts`). The shrink also scales only the main axis, and a child width never goes below 0.5. This was the root cause of the showcase `fitSafeZone` ZodError on `widthPct`. Test: `autoLayoutSafeZoneAgreement.test.ts`.
- **Code landed in the Blueprint increment.** Project-scoped asset library (`src/assets/projectAssetLibrary.ts`): metadata, version history, active/archived/trashed lifecycle, recovery (nothing is deleted). Stored as `ProjectRecord.assetLibrary`, outside the secret redactor because it holds base64 binary. Every save records document assets the library does not know yet (`ingestDocAssets`). Preflight adds `asset-unknown`, `asset-trashed-in-use` and `asset-unused` to the existing report. The panel lists assets and their status. Not verified in a browser; cloud sync and sharing are not built.
- Original scope: build a project-scoped asset library with metadata/version history, lifecycle and recovery for uploaded GLBs, images and fonts. Phase 10 media/rig preflight is already shipped (custom rigs, GLB/logo slots, missing component definitions and focus anchors produce repair guidance before export), as is non-destructive component definition replacement across instances; do not reopen those features as R7 implementation work. Extend preflight to any new asset types only when the library scope is approved.
- Collaboration, comments, history/branching and shared project workflows.
- Cloud asset storage/sync, reusable template/library distribution and marketplace governance.
- Expanded accessibility, onboarding and user education.
- Privacy-reviewed telemetry/diagnostics with consent, retention and redaction policies: client/API errors and latency, TTS fallback/failure, export duration/failure, request IDs and release labels; never log credentials or private media.
- Production security/abuse review for AI/TTS/media/import paths: rate and payload limits, timeouts/resource caps, SSRF-safe URL handling, malformed-import tests, dependency review and appropriate CSP/HSTS/content/referrer/frame policies.
- Add an installable PWA/offline application shell if required. IndexedDB project persistence, export/import backups, trash/restore and local recovery already exist; do not list those basics as missing. Before any cloud sync, clearly state local-only vs synced behavior and design backup, conflict resolution and account-recovery guarantees.
- Legal/product readiness: privacy/terms, AI-output and external-voice disclosures, required media attribution, retention/deletion, copyright/reporting and keyboard/accessibility statements.
- Release QA matrix across desktop/mobile, Chromium/Firefox/WebKit as supported, GPU/WebGL/WebCodecs support and real export players.

**Sources:** `M2 VECTOR - Vector Intelligence Research and Roadmap.md` current Phase 11 and §§3, 16–19; `CREATIVITY AUDIT - Findings and Upgrade Proposal.md` F18–F19; `FOUNDATION AUDIT - v0.08.08 Codebase, Speed and Originality.md` B9–B10; `production ready.md` production/deployment hardening checklist; archived A–Z proposal §§13, 15.

---

## Source-to-phase coverage — audited work inventory

This matrix maps the still-open, conditional, owner-gated and deferred proposals found in the detailed plan/research sources. Entries already shipped are called out as acceptance or regression-maintenance work, not reopened as unfinished features. Historical status language does not create a separate current backlog.

| Source/work category | Assigned destination |
|---|---|
| Next-Gen §3 Phase 1.2 global tracks; Phase 2 containers, responsive layout and sub-beat states | R1 |
| Next-Gen §3 Phase 1.3 inline highlight tokens/icon registry; M2 Vector Logo DNA/typography/identity | R2; typewriter caret and Phase 4 vector object model are shipped, and Logo DNA tracing is implemented; only the explicitly named identity/trace residuals remain |
| Next-Gen §3 Phase 2 widget/duplicator/connector proposals; Vector graphics, procedural illustration and motion | R3, excluding shipped ProcessFlow stepper layouts, device/notification compounds, BentoRevealGrid, existing vector primitives/repeater, and Phase 5 trim/path/morph motion |
| Next-Gen §3 Phase 3 beat timing, audio analysis, OpenUI, contact sheets and macros | R4 |
| Next-Gen §3 Phase 1.5/4 effects, rendering, profiling, SVG/Lottie/Rive, fonts and export | R6 |
| `M2 VECTOR` §§1–6 (vector scene graph/tools, Logo DNA, shared agent operations) | Vector core is delivered and owner acceptance is R0.1; Logo DNA base trace workflow is delivered; only semantic/recognition and correction gaps map to R2, agent residuals to R4 |
| `M2 VECTOR` §§7–10 (widgets, vector motion, timeline, logo animation) | Existing widgets, BentoRevealGrid, trim/path motion/morph and repeater keyframes are shipped; only missing widget families and vector motion channels map to R3, deep typography/identity to R2 |
| `M2 VECTOR` §§11–13 (effects, formats, sanitization, complexity/performance) | R6 |
| `M2 VECTOR` §§14 and expanded research (identity, scene/visual intelligence, cinematography, audio and references) | R2–R6 by capability family; detailed items appear in their phase scopes above |
| `M2 VECTOR` showcase plan | `Signal Becomes Story` is already present as a 13+ beat preview/showcase family with tests; retain it as a cumulative regression/acceptance artifact, not a future template-build item |
| `CREATIVITY AUDIT` F01–F05 (transaction ownership, identity preservation, stop/timeout atomicity, truthful results and authorization) | Fix baseline is recorded in `CREATIVITY FIXES`; only verified gaps/regressions map to R4 and block expanded autonomy |
| `CREATIVITY AUDIT` F06–F08 (provider transport, truthful visual access and geometric bounds) | Existing fixes remain the baseline; any verified residual transport/observation/geometry work maps to R4/R2/R6 respectively |
| `CREATIVITY AUDIT` F09–F17 (originality, fallback, grammar, vector representation, fulfillment, brand/audio, duration and latency) | R2/R3 for editable construction; R4 for creative/agent/audio/fulfillment gaps, after checking shipped fixes |
| `CREATIVITY AUDIT` F18–F19 (diagnostic provenance/privacy and release-version enforcement) | R7 maintenance; current release deployment verification remains R0.7 |
| `CREATIVITY AUDIT` F20 (creative quality vs. mechanical QA) and its six-brief acceptance set | R0.4 owner gate plus R4 continuing QA; preserve human subject recognition as a separate pass criterion |
| `CREATIVITY FIXES` v0.07.82 implementation and acceptance limits | Shipped baseline; R0.4/R0.6 acceptance and R4 regression/quality follow-up only—do not reopen delivered fixes without evidence |
| `FOUNDATION AUDIT` B1 greeting/API/Wisp acceptance and B11 rig-quality proof | R0.5/R0.6 owner gates |
| `FOUNDATION AUDIT` B2/B6–B8 (diversity, brief pivots, dealer variation, copy specificity) | R4, only where the current baseline still has a measured gap |
| `FOUNDATION AUDIT` B3/B4/B12 (voiceover timing, progress honesty, bounded wait budgets) | R4, with truthful provider and audio behavior retained |
| `FOUNDATION AUDIT` B5 plan-first build flow | Implemented in v0.08.10; replay its acceptance scenarios in R0.6; any remaining autonomy/fidelity work maps to R4 |
| `FOUNDATION AUDIT` B9/B10 (turn-engine modularity and browser end-to-end gates) | R4/R7; current release smoke remains R0.7 |
| `IMPLEMENTATION PLAN - Plan-First Beat-by-Beat Building.md` | Plan-first behavior is shipped; owner replay/acceptance is R0.6 and residual execution hardening is R4 |
| `AGENT OUTAGE FIX` and `EXPORT FAILURE DIAGNOSIS` 1–4 | Historical fix records; Wisp/autonomy replays R0.5/R0.6; verified reliability regressions R4; no automatic failover |
| `CONTEXT RESEARCH - Agent Continuity and Provider Handover.md` | Historical findings; Phase 5.5 shipped, owner replay is R0.3, any verified residual context gap is R4 |
| `TITANIUM LAMP - Project Review.md` | Lamp/motion implementation is shipped and acceptance is R0.2; only the separately listed missing vector-specific channels map to R3, while verified audio/receipt regressions map to R4 |
| Phase 6 remaining reference grounding and brief/re-deal UI; live weak-model acceptance | R4 implementation; R0.4 owner acceptance |
| Phase 7 Wisp implementation/owner acceptance; future reference-trait QA | R0.5 acceptance; R4 QA/reference workflow |
| Phase 7 Gamdom/PROP CINEMA stretch and Phase 8–9 rig/prop proposals | Rigged characters/objects, five prop rigs, 3D transform channels and Camera 2.1 rack focus are shipped; R0.6 is their owner gate. Only future 3D text/widgets, scene kits, safe geometry and separately approved prop/settle extensions map R5; measured render/export gaps map R6 |
| Phase 8–10 nested composition/component proposal | Basic component definitions, stamp/replace propagation and stable IDs are shipped; only true nesting, override slots, responsive constraints and accurate bounds map to R1 |
| Phase 8–10 2D character/mascot authoring | Shipped by Phase 8 (`setMascot`, 2D/3D rigs, built-in/custom pose/clip systems); only separately scoped kits beyond current support could map R3/R5 |
| Phase 8–10 plan/execute/observe/revise, truthful autonomy and capability parity | R4; owner scenarios in R0.6 |
| Phase 8–10 asset library/versioning and operational platform | R7 for the not-yet-built project asset library/version history; Phase 10 media/rig preflight and component replacement are already shipped and their owner check is R0.6 |
| `CREATIVITY RESEARCH` Phase 6 follow-up | R4 |
| `CREATIVITY RESEARCH` TRELLIS, generated assets and declarative 3D scene kits | R5 evaluation; no current integration |
| Retired foreground assemblies, 3D text/widgets, AI mesh payloads, generic 3D sphere/orbit duplication, and vector-to-3D | The authoring boundary is already decided and current runtime remains bounded; only any future owner-approved capability extension maps to R5. No retired assembly policy decision remains open. |
| Archived A–Z §§2–3 (OpenUI/provider gateway/offline engine) | R4 agent/provider authoring; R7 shared platform/operations |
| Archived A–Z §4 typography and §9 icon/logo systems | R2 |
| Archived A–Z §§5–6 audio, grounds, shader and world concepts | R3/R4 for 2D/audio; R5 for 3D worlds; R6 for render parity |
| Archived A–Z §§7–8 camera, choreography, physics and transitions | R3/R5 authoring; R6 render/export parity; R4 visual-energy/reference evaluation |
| Archived A–Z §10 schema/agent/diagnostic architecture | R1 for document composition; R4 for agent behavior; R7 for diagnostics/operations |
| Archived A–Z §§11–12 export and aspect/reflow | R6, with R1 responsive document structure |
| Archived A–Z §13 platform shell and §15 infrastructure/quality gates | R7; release owner checks remain R0 |
| Archived A–Z §14: World-Canvas, cursor zoom, Bento reveal, retention telemetry, seamless loops, audio reactivity, campaign packs, logo matte, reference-video analysis, GLB product rigs, into-footage match cuts | R2–R6 by feature family as listed above; all are phase-owned, not a separate optional backlog |
| Phase 11 platform capabilities | R7 |
| `production ready.md` browser, deployment, TTS, observability, security, recovery, export and legal checklist | R0.7 live smoke; R4 TTS/audio; R6 export; R7 operational/security/storage/legal readiness |
| Existing Phase 4–10 owner acceptance and production deployment smoke check | R0 |

All still-open items in the audited planning sources now have a phase or an explicit owner-acceptance gate. If later audit finds an item already delivered, retain it as historical evidence and do not reopen it; if a new proposal appears, assign it to the relevant phase before treating it as future work. Phase assignment records ownership and priority only—it is not implementation approval and does not change current runtime support. This file controls grouping, priority and phase assignment; source documents retain detailed specs and evidence.

## Documentation map

| Document | Role in the unified roadmap |
|---|---|
| [`plan.md`](plan.md) | Short current-plan entry point and supported-runtime boundary |
| [`NEXT-GEN UPGRADE IMPLEMENTATION PLAN.md`](NEXT-GEN%20UPGRADE%20IMPLEMENTATION%20PLAN.md) | Timing, geometry, bounded 3D and export foundations; source items mapped above |
| [`PHASE 3 - CO-DIRECTOR ACCEPTANCE TEST.md`](PHASE%203%20-%20CO-DIRECTOR%20ACCEPTANCE%20TEST.md) | Completed scene-intelligence acceptance record |
| [`PHASE 4 - VECTOR WORKBENCH ACCEPTANCE.md`](PHASE%204%20-%20VECTOR%20WORKBENCH%20ACCEPTANCE.md) | R0.1 manual acceptance |
| [`PHASE 5 - MOTION SYSTEMS.md`](PHASE%205%20-%20MOTION%20SYSTEMS.md) and [`TITANIUM LAMP - Project Review.md`](TITANIUM%20LAMP%20-%20Project%20Review.md) | R0.2 owner gate and shipped motion implementation; lamp regressions are grouped into R3/R4 as above |
| [`PHASE 5.5 - CONTEXT AND CONTINUITY.md`](PHASE%205.5%20-%20CONTEXT%20AND%20CONTINUITY.md) | R0.3 continuity acceptance and no-silent-switch behavior |
| [`CONTEXT RESEARCH - Agent Continuity and Provider Handover.md`](CONTEXT%20RESEARCH%20-%20Agent%20Continuity%20and%20Provider%20Handover.md) | Historical research; shipped Phase 5.5, R0.3 owner replay and conditional R4 residual context work |
| [`PHASE 6 - CREATIVE INTELLIGENCE.md`](PHASE%206%20-%20CREATIVE%20INTELLIGENCE.md) | R0.4 current-core acceptance; R4 remaining implementation |
| [`PHASE 7 PROPOSAL - LAUNCH FILM (Reference Gap Analysis).md`](PHASE%207%20PROPOSAL%20-%20LAUNCH%20FILM%20%28Reference%20Gap%20Analysis%29.md) | R0.5 Wisp acceptance |
| [`PHASE 8, 9, 10 PROPOSAL - RIGGED CHARACTERS, PROP CINEMA, RELIABLE BUILDS.md`](PHASE%208%2C%209%2C%2010%20PROPOSAL%20-%20RIGGED%20CHARACTERS%2C%20PROP%20CINEMA%2C%20RELIABLE%20BUILDS.md) | R0.6 owner gates; residual composition, agent, 3D, render and platform scope maps to R1/R3–R7 |
| [`M2 VECTOR - Vector Intelligence Research and Roadmap.md`](M2%20VECTOR%20-%20Vector%20Intelligence%20Research%20and%20Roadmap.md) | Detailed technical/design requirements assigned to R2–R6 |
| [`CREATIVITY RESEARCH - Model-Independent Design Intelligence.md`](CREATIVITY%20RESEARCH%20-%20Model-Independent%20Design%20Intelligence.md) | R4 rationale and acceptance specification; TRELLIS/declarative 3D research maps to R5 |
| [`CREATIVITY AUDIT - Findings and Upgrade Proposal.md`](CREATIVITY%20AUDIT%20-%20Findings%20and%20Upgrade%20Proposal.md) | Historical evidence; delivered fixes remain baseline and residual acceptance/regression work maps to R0/R4/R7 |
| [`CREATIVITY FIXES - Implementation and Verification.md`](CREATIVITY%20FIXES%20-%20Implementation%20and%20Verification.md) | Delivered v0.07.82 baseline; any verified regression maps to R4 and is not silently reopened |
| [`FOUNDATION AUDIT - v0.08.08 Codebase, Speed and Originality.md`](FOUNDATION%20AUDIT%20-%20v0.08.08%20Codebase,%20Speed%20and%20Originality.md) | Historical backlog B1–B12 mapped to R0/R4/R7 above; shipped items stay closed |
| [`IMPLEMENTATION PLAN - Plan-First Beat-by-Beat Building.md`](IMPLEMENTATION%20PLAN%20-%20Plan-First%20Beat-by-Beat%20Building.md) | Shipped v0.08.10 behavior; owner replay gate R0.6 and residual hardening R4 |
| [`production ready.md`](production%20ready.md) | Historical hardening checklist; current live smoke R0.7, remaining operations/security/storage work R4/R6/R7 |
| [`docs/archive/master-implementation-plan-legacy.md`](docs/archive/master-implementation-plan-legacy.md) | Historical proposal; open concepts mapped above, not a capability claim |
