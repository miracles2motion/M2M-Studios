# M2M Studio — Next-Gen Upgrade Implementation Plan

**Status:** Active roadmap. The Phase 1.1 layer-lifetime foundation and 240p/480p export tiers are implemented; full release checks passed on this worktree.
**Repository baseline:** the current worktree targets M2M Studio `0.8.32`; the supplied blueprint was written against guide pack `v0.08.30`.
**Source:** user-supplied *M2M Studio Next-Gen Architecture & Upgrade Blueprint.md*.

> This is the implementation plan, not a promise that every example in the source blueprint is already supported. It reconciles the proposal with the current MotionDoc schema, renderer, export path, tests, and product constraints. The MotionDoc schema remains the single source of truth.

## 1. Goals and non-goals

Deliver a more expressive, compact, deterministic motion-graphics system while preserving:

- Existing project imports and round-trip data; new fields must be optional or have a safe migration.
- Stage/export parity, deterministic seeking, accessible contrast, safe-zone/layout checks, and truthful media handling.
- Offline/local rendering for authored visuals; no invented asset bytes or silent substitutions.
- Human-uploaded `CustomGlb`, the separate `threeWorld` backgrounds, and the existing rig system.

**3D scope gate:** the current product work retires the built-in foreground assembly catalogue, preset 3D-text hero, and 3D-widget lookalikes. `model3d` is limited to a human-uploaded `CustomGlb`. Therefore the source blueprint's `Primitive3D`, `VoxelSwarm3D`, face-decal and spherical 3D-duplicator proposals are **deferred**; do not reintroduce procedural foreground prop authoring without an explicit product decision. This does not remove supported rig anchors or `threeWorld` backgrounds.

## 2. Current capability baseline

| Area | Current state | Upgrade implication |
|---|---|---|
| Document and timeline | `MotionDoc` contains ordered beats and freeform layers; playback, seeking, audio timing, export and import are established. | Extend the existing model; do not create a parallel timeline. |
| Layer timing | Optional beat-local `inSec`/`outSec` define a half-open visible window; `delaySec` remains the start alias. Shared timing gates preview, Canvas/3D export and audio; import, OpenUI, Inspector and rig propagation are wired. | Phase 1.1 is implemented; boundary, import, audio, OpenUI, Canvas export and rig-restamp tests pass. |
| Layer geometry | `widthPct` is currently constrained to 8–96; safe-zone and healing code also assume the 8% floor. | Lowering the floor requires updating schema, clamping, authoring guidance, layout guards and tests together. |
| Reuse and layout | Stable layer IDs, `groupId`, reusable component definitions, vectors and path repeat properties exist; there is no general auto-layout container or global overlay track. | Prefer extending current groups/components before introducing recursive layer trees. |
| Widgets and typography | The widget catalogue, metrics, rich text basics, typewriter and entrance animation exist. New finance/UI widgets, inline background tokens and a native caret remain to be designed. | Reuse existing widget/rendering conventions; add DOM and Canvas/export parity tests. |
| Visual effects | Entrance/transition blur and camera depth-of-field exist; persistent per-layer shadow/blur/blend and document post-FX are not general layer capabilities. | Add effects only with deterministic Canvas/WebGL/export support and performance bounds. |
| 3D and assets | Built-in foreground assemblies/3D text/3D-widget presets are retired; human GLB uploads, supported rigs and 3D background worlds remain. | Enforce the scope gate above. |
| Audio and authoring | BPM, four-track audio, OpenUI authoring, quality checks and stage previews exist; beat-unit timing, FFT-driven motion and closed-loop visual critique are not complete. | Build on existing audio/evaluation and snapshot infrastructure; measure before adding services. |

## 3. Delivery order

### Phase 0 — Stabilize the current baseline

- [x] Retire built-in foreground assemblies, 3D hero text and retired 3D widget presets from new authoring/import.
- [x] Preserve `CustomGlb`, `threeWorld` and supported rig workflows.
- [x] Remove retired renderers and update starter/import fixtures and public capability guidance.
- [x] Regenerate the public docs, HTML/TXT mirrors, LLM pack and version/hash manifest after source-guide changes.
- [x] Run `npm run check:all` (all 475 tests pass; typecheck, QA gates and production build pass).
- [ ] Review the final scoped diff and push only the current Arena branch after the requested GitHub file scope is clarified.

**Exit criteria:** no active authoring surface advertises retired presets; legacy imports fail with a repairable explanation; supported GLB/background/rig paths still pass tests; full `npm run check:all` succeeds.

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

- Audit and then lower the minimum `widthPct` from 8 only if rendering and layout guards remain legible across every aspect ratio and export tier. Update every clamp, safe-zone repair, inspector control and AI instruction together.
- Add word-level background highlight tokens and a real blinking typewriter caret without regressing `*accent*`, `~underline~` or `/` line breaks.
- Build an offline-safe icon/brand registry in a separate, licensed asset layer; keep arbitrary logos and brand marks truthful and user-replaceable.

**1.4 Layer effects**

- Add bounded layer-level shadow, blur, backdrop blur and blend-mode properties; establish supported subsets for DOM, Canvas2D and WebGL before exposing authoring controls.
- Only add beat/document post-processing (bloom, vignette, grain, chromatic aberration) after deterministic export and performance profiling.

### Phase 2 — Procedural 2D composition and UI states

- **Auto-layout:** design a compositional group/container representation using current component definitions and grouped layers first. Support row/column/stack/grid, padding/gap, alignment and hug-content sizing without breaking stable layer IDs or making import healing destructive. Add recursive containers only if every renderer and editor can support them safely.
- **Sub-beat states:** define a small, typed state-transition model for fills, text, icons, scale and visibility; make it seekable and compatible with layer lifespans.
- **Data/UI primitives:** prioritize Stepper/TabIndicator, Notification/Alert card, wallet/app frame, Donut chart and Candlestick chart. Reuse existing widgets where practical; charts must validate real input data and display units honestly.
- **Duplicators:** implement 2D grid/radial/path distribution first, using deterministic seeds, item bounds and bounded instance counts. 3D spherical distribution stays behind the 3D scope gate.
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

### Deferred — procedural foreground 3D

The source blueprint's primitive builder, face decals, voxel swarm and sphere/orbit 3D duplicator conflict with the active retirement constraint. Keep them out of implementation and public claims until the owner explicitly changes that decision. Continue testing the supported uploaded-GLB, rig and `threeWorld` paths.

## 4. Engineering rules and release gates

1. Schema first; then shared evaluation; then preview/export; then UI and AI authoring. No prompt advertises a capability that cannot render and export.
2. Keep all time- and motion-evaluation pure, deterministic and independent of wall-clock playback except for the player transport.
3. Maintain import compatibility: optional fields, explicit migrations, stable IDs, friendly errors, no silent loss of user-authored content.
4. Test boundary times, aspect ratios, contrast/safe zones, missing assets, malformed documents, seeks, preview/export parity and file size/performance.
5. Regenerate public docs/HTML/TXT/LLM pack and `public/version.json` from their source after guide edits; verify hashes and guide version.
6. Before each delivery run `npm run check:all`, inspect `git diff --check`, review staged files, and commit/push only to the active Arena branch.

## 5. Immediate work queue

- [x] Complete the foreground-3D retirement and regenerate/verify the public-guide pack.
- [x] Implement Phase 1.1 (`inSec`/`outSec`) with `delaySec` compatibility, focused Stage/export/audio/import/OpenUI/rig tests and `src/stage/layerLifespanFixture.ts`.
- [x] Add 240p and 480p export tiers across all six aspect ratios, with even H.264 dimensions and low-resolution bitrate targets.
- [x] Update this plan's status and acceptance notes after implementation.
- [ ] Reassess Phase 1 order from test/performance findings before starting global tracks or recursive layout.
- [ ] Resolve the requested GitHub push file scope; keep all unrelated dirty worktree files out of any eventual delivery.
