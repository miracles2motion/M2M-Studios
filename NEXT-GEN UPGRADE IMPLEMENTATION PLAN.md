# M2M Studio — Next-Gen Upgrade Implementation Plan

**Status:** The approved implementation slice—Phase 1.1 timing, fine geometry, 240p/480p export tiers, and bounded foreground 3D—shipped as v0.08.33 and merged in PR #47. The current documentation-only roadmap maps the remaining proposals to unified phases R0–R7 in [`REMAINING-WORK.md`](REMAINING-WORK.md). It does not claim future work is implemented or enabled in the current runtime and does not bump a product/guide release version.
**Repository baseline:** app `0.8.39`, public guide pack `v0.08.39` (showcase layout fit and component override fixes in v0.08.39; LLM doc completeness in v0.08.38; auto-layout sizing and showcase crash fix in v0.08.37; Blueprint increment shipped in v0.08.35, PR #49; version follow-up PR #50; docs version correction v0.08.36). The supplied blueprint was written against guide pack `v0.08.30`.
**Source:** user-supplied *M2M Studio Next-Gen Architecture & Upgrade Blueprint.md*; the current product scope is narrower than that source proposal.

> This is the implementation plan, not a promise that every example in the source blueprint is already supported. It reconciles the proposal with the current MotionDoc schema, renderer, export path, tests, and product constraints. The MotionDoc schema remains the single source of truth.
>
> **Scope decision update:** the current runtime supports only the bounded `Primitive3D`, validated face decals, and `VoxelSwarm3D` subset plus existing human-uploaded assets/rigs. The formerly excluded legacy assemblies, 3D text/widget workflows, AI-authored geometry and generic spherical/orbital duplicators are assigned to Phase R5 for safety, schema, parity and performance evaluation. This is not implementation approval or a runtime change; any R5 build must be owner-started and pass its gates.
>
> **Status reconciliation:** the numbered sections below preserve the original proposal. Core implementations for historical product Phases 4–10 have shipped; Phase 6 retains the explicit R4 residuals, and owner-acceptance gates remain R0.1–R0.6. Those old labels are history/acceptance references, not active implementation phases. Shipped subfeatures have been removed from future scope; see `REMAINING-WORK.md` for the feature-by-feature residual audit.

## 1. Goals and non-goals

Deliver a more expressive, compact, deterministic motion-graphics system while preserving:

- Existing project imports and round-trip data; new fields must be optional or have a safe migration.
- Stage/export parity, deterministic seeking, accessible contrast, safe-zone/layout checks, and truthful media handling.
- Offline/local rendering for authored visuals; no invented asset bytes or silent substitutions.
- Human-uploaded `CustomGlb`, schema-bounded `Primitive3D`/`VoxelSwarm3D`, validated face decals, the separate `threeWorld` backgrounds, and the existing rig system.

**Current 3D boundary:** the legacy built-in foreground assembly catalogue, 3D-text hero and 3D-widget lookalikes remain retired in the current runtime. Supported procedural models are the typed `Primitive3D` shapes and `VoxelSwarm3D` instancing; decals are bounded to registered icon slugs, short text, or validated SVG paths on six cube faces. `CustomGlb` still requires a human upload. R5 now contains the future evaluation/implementation plan for the retired catalog, 3D text/widgets, safe AI-authored geometry and sphere/orbit distribution; none are enabled by this assignment. Any future work must be owner-started and pass that phase's gates.

## 2. Current capability baseline

| Area | Current state | Upgrade implication |
|---|---|---|
| Document and timeline | `MotionDoc` contains ordered beats and freeform layers; playback, seeking, audio timing, export and import are established. | Extend the existing model; do not create a parallel timeline. |
| Layer timing | Optional beat-local `inSec`/`outSec` define a half-open visible window; `delaySec` remains the start alias. Shared timing gates preview, Canvas/3D export and audio; import, OpenUI, Inspector and rig propagation are wired. | Phase 1.1 is implemented; boundary, import, audio, OpenUI, Canvas export and rig-restamp tests pass. |
| Layer geometry | `widthPct` is constrained to 0.5–96 and `heightScale` to 0.1–3; rig stamping preserves square-pixel proportions across supported aspect ratios. | Fine-geometry floors and aspect-aware rig/path/parent transforms are implemented; keep schema, UI, layout, import, AI guidance and docs in lockstep. |
| Reuse and layout | Stable layer IDs/groups, reusable component definitions, `defineComponent`/`stampComponent`/`replaceComponentEverywhere`, vectors and path-repeat properties exist; there is no general auto-layout container, nested override slots or global overlay track. | R1 extends the shipped component model; do not list basic component creation/stamping/replacement as missing. |
| Widgets and typography | The catalogue includes `ProcessFlow` with adaptive stepper layouts, `DeviceFrameCard`, `BentoRevealGrid`, `LockSecurity`, `OdometerStat`, `CountdownTimer`, `SparklineTrend` and `BarGrowth`; `setDeviceScene` supplies phone UI/notification compounds. Rich text, typewriter and its blinking caret are implemented. | Remaining families include a distinct TabIndicator, standalone alert/wallet frames and native Donut/Candlestick charts; inline word-background tokens remain R2. Reuse existing widget/rendering conventions and add Stage/export parity tests. |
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
- [x] Review and push the scoped changes on the active Arena branch; PR #47 is merged. The v0.08.34 docs-only cleanup merged in PR #48; the current roadmap refinement is also documentation-only and adds no release-version claim.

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
- [x] Add `==word==` inline background-highlight pills with contrast-safe text and parity in Stage/Canvas export, including word-stagger/typewriter entrances; preserve shipped `*accent*`, `~underline~`, `/` line breaks and blinking typewriter caret.
- Build an offline-safe icon/brand registry in a separate, licensed asset layer; keep arbitrary logos and brand marks truthful and user-replaceable. Existing registered 3D decal slugs are not a general icon/brand library.

**1.4 Bounded foreground 3D**

- [x] Add typed `Primitive3D` shapes/material controls and schema-validated six-face decals (short text, registered icon slugs, or valid SVG paths); keep decal count and dimensions bounded.
- [x] Add deterministic instanced `VoxelSwarm3D` formations (1–300 particles), target shapes and keyframeable `formationProgress`.
- [x] Use one shared local group builder for live stage and export; expose creation and edit controls while preserving `CustomGlb`, rig and `threeWorld` paths.
- [x] Keep retired legacy assemblies, text/widget presets, arbitrary mesh bytes, and generic sphere/orbit duplicators rejected in the current runtime; map their future evaluation to Phase R5.

**1.5 Layer effects**

- Add bounded layer-level shadow, blur, backdrop blur and blend-mode properties; establish supported subsets for DOM, Canvas2D and WebGL before exposing authoring controls.
- Only add beat/document post-processing (bloom, vignette, grain, chromatic aberration) after deterministic export and performance profiling.

### Phase 2 — Procedural 2D composition and UI states

- **Auto-layout:** design a compositional group/container representation using current component definitions and grouped layers first. Support row/column/stack/grid, padding/gap, alignment and hug-content sizing without breaking stable layer IDs or making import healing destructive. Add recursive containers only if every renderer and editor can support them safely.
- **Sub-beat states:** define a small, typed, seekable state-transition model for fills, text and icon/content variants, compatible with layer lifespans. Existing Phase 5 keyframes already provide scale and opacity/visibility channels; this proposal adds stateful content changes, not duplicate transform channels.
- **Data/UI primitives:** add only the missing dedicated families: TabIndicator, standalone Notification/Alert and wallet/app frames, native Donut and Candlestick charts. `ProcessFlow` already renders stepper layouts; `DeviceFrameCard`/`setDeviceScene` provide phone UI with a notification card; `LockSecurity`, `SparklineTrend` and `BarGrowth` cover related current widgets. The `DonutMetric` alias maps to an odometer, not a donut chart. Validate real chart data and display units honestly.
- **Duplicators:** extend the existing bounded vector repeater (transformed copies with keyframeable count) into 2D grid/radial/path distribution with seeded variation, item bounds and bounded counts in R3. Generic 3D spherical/orbital distribution is assigned to R5 and remains unavailable in the current runtime until its safety/parity gates pass.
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
- [x] Ship the currently supported editable SVG import/export subset with active-content/external-resource rejection and non-destructive errors; Phase 4 owner acceptance still verifies it. Broader SVG-to-layer mappings and additional sanitizer/licensing review remain R6. Treat Lottie/Rive import as a separate parser/migration project, not a quick toggle.
- Audit the current bundled-font/custom-font path before expanding remote font support; do not make generated films rely on a network font fetch.

### Future roadmap mapping — all items assigned

The bounded primitive, face-decal and voxel-swarm subset is implemented under Phase 1.4 in §3. Every remaining item from this plan is assigned in [`REMAINING-WORK.md`](REMAINING-WORK.md): persistent tracks and layout to R1; text/identity and icon registry to R2; widgets, 2D duplicators and connectors to R3; beat/audio intelligence and critique to R4; retired 3D/mesh/3D duplicator concepts to R5; effects, export and interoperability to R6; platform work to R7. Current runtime safeguards remain in force; a future phase must be owner-started before implementation and must pass its tests and acceptance gates. Continue regression coverage for supported uploaded-GLB, rig and `threeWorld` paths.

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
- [x] Clean up the implementation-plan status and assign all previously deferred/parked proposals to phases R0–R7 in [`REMAINING-WORK.md`](REMAINING-WORK.md).
- [ ] Complete Phase R0 owner acceptance and production deployment checks.
- [ ] Future work: implement only the scope the owner starts in Phases R1–R7, in the documented dependency/priority order and with phase-specific parity, safety, performance and owner-acceptance gates. Roadmap assignment alone is not approval.
