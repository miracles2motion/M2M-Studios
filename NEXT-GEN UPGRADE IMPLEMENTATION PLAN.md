# M2M Studio — Next-Gen Upgrade Implementation Plan

**Status:** The approved implementation slice—Phase 1.1 timing, fine geometry, 240p/480p export tiers, and bounded foreground 3D—shipped as v0.08.33 and merged in PR #47. This document remains an active roadmap for the explicitly open work below; it does not claim the entire source blueprint is implemented. The current authoritative open-work inventory is [`REMAINING-WORK.md`](REMAINING-WORK.md).
**Repository baseline:** app `0.8.34`, public guide pack `v0.08.34` after this documentation/status cleanup. The supplied blueprint was written against guide pack `v0.08.30`.
**Source:** user-supplied *M2M Studio Next-Gen Architecture & Upgrade Blueprint.md*; the current product scope is narrower than that source proposal.

> This is the implementation plan, not a promise that every example in the source blueprint is already supported. It reconciles the proposal with the current MotionDoc schema, renderer, export path, tests, and product constraints. The MotionDoc schema remains the single source of truth.
>
> **Scope decision update:** this work explicitly approves the blueprint's bounded `Primitive3D`, validated face decals, and `VoxelSwarm3D` subset. This supersedes the earlier procedural-foreground deferral below; legacy preset assemblies, 3D text/widget lookalikes, arbitrary AI mesh payloads, and the generic spherical/orbital duplicator remain out of scope.

## 1. Goals and non-goals

Deliver a more expressive, compact, deterministic motion-graphics system while preserving:

- Existing project imports and round-trip data; new fields must be optional or have a safe migration.
- Stage/export parity, deterministic seeking, accessible contrast, safe-zone/layout checks, and truthful media handling.
- Offline/local rendering for authored visuals; no invented asset bytes or silent substitutions.
- Human-uploaded `CustomGlb`, schema-bounded `Primitive3D`/`VoxelSwarm3D`, validated face decals, the separate `threeWorld` backgrounds, and the existing rig system.

**3D boundary:** the legacy built-in foreground assembly catalogue, preset 3D-text hero, and 3D-widget lookalikes remain retired. Approved procedural models are only the typed `Primitive3D` shapes and `VoxelSwarm3D` instancing defined in the schema; decals are bounded to registered icon slugs, short text, or validated SVG paths and six cube faces. `CustomGlb` still requires a real human upload. Do not accept arbitrary mesh bytes or enable the blueprint's generic sphere/orbit duplicator without a separate product decision.

## 2. Current capability baseline

| Area | Current state | Upgrade implication |
|---|---|---|
| Document and timeline | `MotionDoc` contains ordered beats and freeform layers; playback, seeking, audio timing, export and import are established. | Extend the existing model; do not create a parallel timeline. |
| Layer timing | Optional beat-local `inSec`/`outSec` define a half-open visible window; `delaySec` remains the start alias. Shared timing gates preview, Canvas/3D export and audio; import, OpenUI, Inspector and rig propagation are wired. | Phase 1.1 is implemented; boundary, import, audio, OpenUI, Canvas export and rig-restamp tests pass. |
| Layer geometry | `widthPct` is constrained to 0.5–96 and `heightScale` to 0.1–3; rig stamping preserves square-pixel proportions across supported aspect ratios. | Fine-geometry floors and aspect-aware rig/path/parent transforms are implemented; keep schema, UI, layout, import, AI guidance and docs in lockstep. |
| Reuse and layout | Stable layer IDs, `groupId`, reusable component definitions, vectors and path repeat properties exist; there is no general auto-layout container or global overlay track. | Prefer extending current groups/components before introducing recursive layer trees. |
| Widgets and typography | The widget catalogue, metrics, rich text basics, typewriter and entrance animation exist. New finance/UI widgets, inline background tokens and a native caret remain to be designed. | Reuse existing widget/rendering conventions; add DOM and Canvas/export parity tests. |
| Visual effects | Entrance/transition blur and camera depth-of-field exist; persistent per-layer shadow/blur/blend and document post-FX are not general layer capabilities. | Add effects only with deterministic Canvas/WebGL/export support and performance bounds. |
| 3D and assets | Legacy built-in assemblies/3D text/3D-widget presets remain retired. Bounded `Primitive3D`, six-face decals and instanced `VoxelSwarm3D` now coexist with human GLB uploads, supported rigs and 3D background worlds. | Keep schemas, deterministic stage/export rendering, Inspector controls, authoring policy and docs aligned; no arbitrary AI mesh payloads. |
| Audio and authoring | BPM, four-track audio, OpenUI authoring, quality checks and stage previews exist; beat-unit timing, FFT-driven motion and closed-loop visual critique are not complete. | Build on existing audio/evaluation and snapshot infrastructure; measure before adding services. |

## 3. Delivery order

### Phase 0 — Stabilize the current baseline

- [x] Retire legacy foreground catalog assemblies, 3D hero text and 3D widget presets from new authoring/import.
- [x] Preserve `CustomGlb`, `threeWorld` and supported rig workflows.
- [x] Approve bounded `Primitive3D`, validated face decals and `VoxelSwarm3D`; integrate schema, authoring policy, Inspector, stage and export.
- [x] Remove retired legacy renderers and update fixtures and public capability guidance.
- [x] Regenerate the public docs, HTML/TXT mirrors, LLM pack and version/hash manifest after source-guide changes.
- [x] Run `npm run check:all` (58 Vitest files / 486 tests; typecheck, token checks, motion QA and production build pass).
- [x] Review and push the scoped changes on the active Arena branch; PR #47 is merged. The v0.08.34 docs-only cleanup is tracked separately.

**Exit criteria:** no active authoring surface advertises retired legacy presets or unsupported mesh authoring; legacy imports fail with a repairable explanation; approved primitives/swarms/decal validation, GLB/background/rig paths pass tests; full `npm run check:all` succeeds.

### Phase 1 — MotionDoc timing and compositing foundations

**1.1 Explicit layer lifespans — first implementation slice**

- Add optional `inSec` and `outSec` to `StageLayer`. `inSec` is the canonical visible/entrance start; existing `delaySec` remains a compatible alias during migration. If both are present, define and document deterministic precedence (canonical `inSec` wins).
- Define a shared, pure timing evaluator for active window, entrance start, and optional exit window. Clamp/validate against beat duration and reject inverted or empty intervals with useful import errors.
- Use the same result in the interactive stage, 3D GLB/rig pass, thumbnail/showcase, Canvas export, audio cue scheduling, import healing and authoring prompts. Scrubbing and export must agree at exact boundaries.
- Add schema, import round-trip, beat-boundary, seeking, renderer-parity and audio-scheduling tests. Preserve legacy behavior when the new fields are absent.

**Acceptance:** old projects render identically; a layer with an explicit `outSec` disappears or runs its chosen exit before that time in preview and export; seeking is deterministic; invalid ranges produce a friendly error; all checks pass.

**Implementation status (v0.08.32):** `inSec`/`outSec`, the shared timing evaluator, Inspector controls, OpenUI/JSON round-trips, rig propagation, preview/export/audio gates, and boundary tests are in place. `npm run check:all` passes; continue monitoring manual Stage/export parity as other timing features land.

**1.2 Persistent global tracks**

- Add a document-level `globalLayers`/overlay model with stable beat-ID anchors (not fragile numeric indices), explicit z-order, and a defined below/above-beat compositing order.
- Reuse `StageLayer` where possible; define clear behavior for per-beat tokens, in/out windows, locked overlays and empty ranges.
- Integrate editing, import/export, aspect reflow, audio signatures, visual rendering and AI operations before exposing it to generation.

**1.3 Fine geometry and vector/text authoring**

- [x] Lower `widthPct` from 8 to 0.5 and `heightScale` from 0.4 to 0.1 across schema, clamps, rig sizing, safe-zone repair, Inspector and AI guidance; cover import/healing and authored thin geometry with regression tests.
- [x] Document native kind-specific height math and rounded-rectangle radius units; explicitly preserve custom text hex values instead of contrasting them against the unrelated global stage surface.
- Add word-level background highlight tokens and a real blinking typewriter caret without regressing `*accent*`, `~underline~` or `/` line breaks.
- Build an offline-safe icon/brand registry in a separate, licensed asset layer; keep arbitrary logos and brand marks truthful and user-replaceable.

**1.4 Bounded foreground 3D**

- [x] Add typed `Primitive3D` shapes/material controls and schema-validated six-face decals (short text, registered icon slugs, or valid SVG paths); keep decal count and dimensions bounded.
- [x] Add deterministic instanced `VoxelSwarm3D` formations (1–300 particles), target shapes and keyframeable `formationProgress`.
- [x] Use one shared local group builder for live stage and export; expose creation and edit controls while preserving `CustomGlb`, rig and `threeWorld` paths.
- [x] Keep retired legacy assemblies, text/widget presets, arbitrary mesh bytes, and generic sphere/orbit duplicators rejected or deferred.

**1.5 Layer effects**

- Add bounded layer-level shadow, blur, backdrop blur and blend-mode properties; establish supported subsets for DOM, Canvas2D and WebGL before exposing authoring controls.
- Only add beat/document post-processing (bloom, vignette, grain, chromatic aberration) after deterministic export and performance profiling.

### Phase 2 — Procedural 2D composition and UI states

- **Auto-layout:** design a compositional group/container representation using current component definitions and grouped layers first. Support row/column/stack/grid, padding/gap, alignment and hug-content sizing without breaking stable layer IDs or making import healing destructive. Add recursive containers only if every renderer and editor can support them safely.
- **Sub-beat states:** define a small, typed state-transition model for fills, text, icons, scale and visibility; make it seekable and compatible with layer lifespans.
- **Data/UI primitives:** prioritize Stepper/TabIndicator, Notification/Alert card, wallet/app frame, Donut chart and Candlestick chart. Reuse existing widgets where practical; charts must validate real input data and display units honestly.
- **Duplicators:** implement 2D grid/radial/path distribution first, using deterministic seeds, item bounds and bounded instance counts. Generic 3D spherical/orbital distribution is not part of the approved primitive/swarm subset and remains deferred.
- **Connectors and cursor actor:** add stable layer-ID targets, route validation, occlusion/overlap handling and deterministic path animation.

### Phase 3 — Audio timing and AI authoring loop

- Add `durationBeats`/`delayBeats` as optional, derived timing inputs from `audio.bpm`; seconds remain canonical at evaluation/export boundaries. Handle tempo edits without silently shifting explicitly timed content.
- Prototype audio-reactive motion from decoded audio using a deterministic analysis window/cache. Provide explicit fallback for silence/unavailable audio; never make a project depend on live microphone access.
- Extend OpenUI operations and system prompts only after each capability has a tested schema, renderer and receipt.
- Reuse the existing stage snapshot/render path for keyframe contact sheets and visual critique. Start with a local deterministic CLI/test utility; add an API only if there is a concrete deployment need.
- Add compact reusable authoring macros only if measured prompt size or authoring reliability justifies a new schema surface.

### Phase 4 — Export and interoperability polish

- [x] Add 240p and 480p short-axis export tiers across every aspect ratio, with even H.264 dimensions and compact encoder bitrates; expose them in the editor/export selectors.
- Profile per-layer motion blur and optional compositing effects at representative 1080p/4K resolutions; establish cost limits and preview/export parity.
- Specify safe SVG import-to-layer behavior and licensing/security limits before implementing it. Treat Lottie/Rive import as a separate parser/migration project, not a quick toggle.
- Audit the current bundled-font/custom-font path before expanding remote font support; do not make generated films rely on a network font fetch.

### Deferred — broader roadmap items

The approved bounded primitive, face-decal and voxel-swarm subset is implemented under Phase 1.4 in §3. The source blueprint's generic `duplicator` layer (including sphere/orbit distribution), global persistent tracks, recursive auto-layout, new widget families, audio-reactive FFT motion and post-processing stack remain deferred until they each receive a separate scope decision, schema/render/export parity work and tests. Continue testing supported uploaded-GLB, rig and `threeWorld` paths alongside the approved procedural primitives.

## 4. Engineering rules and release gates

1. Schema first; then shared evaluation; then preview/export; then UI and AI authoring. No prompt advertises a capability that cannot render and export.
2. Keep all time- and motion-evaluation pure, deterministic and independent of wall-clock playback except for the player transport.
3. Maintain import compatibility: optional fields, explicit migrations, stable IDs, friendly errors, no silent loss of user-authored content.
4. Test boundary times, aspect ratios, contrast/safe zones, missing assets, malformed documents, seeks, preview/export parity and file size/performance.
5. Regenerate public docs/HTML/TXT/LLM pack and `public/version.json` from their source after guide edits; verify hashes and guide version.
6. Before each delivery run `npm run check:all`, inspect `git diff --check`, review staged files, and commit/push only to the active Arena branch.

## 5. Current work queue

- [x] Ship the approved v0.08.33 implementation slice: Phase 1.1 timing, fine geometry, 240p/480p export tiers, and bounded `Primitive3D`/decals/`VoxelSwarm3D`; PR #47 is merged.
- [x] Add regression coverage for aspect-aware rigs, fine geometry, literal custom text colors, voice timing, bounded 3D validation/rendering, import healing and the supplied Wisp sample.
- [x] Reconcile the public Markdown/TXT/HTML guides and generated LLM pack; release checks passed at 486 tests with a successful production build.
- [x] Clean up the implementation-plan status and create a single open-work register in [`REMAINING-WORK.md`](REMAINING-WORK.md).
- [ ] Complete owner acceptance gates and the deployment smoke check listed in [`REMAINING-WORK.md`](REMAINING-WORK.md).
- [ ] Decide the next engineering phase order using measured parity/performance results before starting global tracks or recursive layout.
