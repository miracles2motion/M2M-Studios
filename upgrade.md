# M2M Studio — Full Codebase Audit, Anti-Slop Architecture & "Alien Powerhouse" Upgrade Master Plan

> **Baseline Audited:** `M2M-Studios v0.09.89` (`origin/main` · commit `aaca9b7`)  
> **Document Role:** Complete, unabridged engineering audit, research synthesis, locked architecture decisions, and 3-Milestone (`A → B → C`), 7-phase master implementation roadmap.  
> **Scope Constraint:** Planning & architecture specification — **zero application source code has been modified in creating this document.**

---

## Executive Summary

M2M Studio already possesses an extraordinary deterministic rendering core — 20 choreographed motion widgets, editable SVG bezier/boolean/gradient paths, V6 3D (`Sheet3D`, `Extrude3D`, `Lathe3D`, `Tube3D`, `Pivot3D`, `surfaceMap` SVG-to-PBR UV textures, `SplinePath3D`, `PointCloud3D`, GLSL shaders, procedural SDF worlds, shadow-catching radial floors), WebCodecs MP4/audio export, and live WebGL2/2D parity.

Yet three systemic problems cause both AI outputs and parts of the studio UX to feel like **"AI slop"** or **"child-level"**:
1. **Prompt & Example Poisoning + Self-Sabotaging Post-Commit Dealers:** M2M's current AI docs explicitly command models to imitate the 10.6 KB `Pocket Launch` sample and vary entrances on every layer, while backend commit hooks (`applyMotionFloor`, `enforceBriefTokens`) forcibly overwrite restrained typography/palette choices back into 5-color posterized "motion salad."
2. **Unwired Engines, Hidden Capabilities & UI Stubs:** Four tested AI/QA modules (`designJudge.ts`, `autonomyLoop.ts`, `launchTraits.ts`, `propTraits.ts`) have **zero production imports**; 12 duplicate unreachable widget `switch` cases sit inside `MotionWidgets.tsx`; `Pro Mode` / `Create Mode` barely does anything beyond collapsing the timeline; fake *"Free tier · Pro plan unlock ready"* copy sits in Style; and major 3D systems (`Sheet3D`, `Extrude3D`, `Lathe3D`, `Tube3D`, `PointCloud3D`, `Asset3D`, `Scene3D`, `thingDefinitions`) are completely hidden from the `+ Layers` UI.
3. **"Child-Level" Authoring Tools vs. Cinema Motion Tools:** Read-only timeline track strips (`Tracks (N)`), a static 4-pill `BrowserFrame` widget with zero cursor choreography, missing masked baseline kinetic type risers, disconnected SVG raster trace paths, missing optical color-grading/halation film looks, and siloed per-beat voiceover boxes hold M2M back from being a true **"Alien Powerhouse."**

This plan resolves all three at the root, integrates your `Full Proposal.txt` Anti-Slop & Taste Skill Marketplace architecture, promotes **Marketplace** to **Tab 3 (`Your Projects` → `Templates` → `Marketplace`)**, incorporates clean-room capabilities from `repos.txt`, and locks in all architecture checkpoints.

---

## 1. Critical Audit of `Full Proposal.txt` (Anti-Slop Refactor & Taste Skill Marketplace)

### 1.1 What Is Spot-On & Adopted in Full

1. **Root Cause Diagnosis — Prompt & Sample Poisoning:**
   - `src/shell/LlmGuideModal.tsx` (line 51) instructs external AIs to *"imitate the sample project"* (`public/docs/m2m-sample-project.txt`, 10.6 KB "Pocket Launch").
   - `public/docs/m2m-design-rules.md` (lines 54–60) explicitly tells AIs to *"vary entrances; never stamp the same entrance on every layer"* and *"varies cameras: never the same move 3 beats in a row."*
   - Together, these files directly train ChatGPT, Claude, Gemini, and Kimi to emit centered `x: 50` pitch-deck totem poles with 4 different bouncy entrances per beat ("motion salad") and dizzy arbitrary camera jitter.
2. **3-Layer Decoupling + Dimension Profiles (`2d` | `2d+3d` | `3d`):**
   - **Layer 1 (Pure Engine Manual — Zero Design Opinions):** Neutral `MotionDoc` schema and capability specification, split into a scoped **`public/llms-full-2d.txt`** (stripping ~40% of 3D token bloat for crisp 2D/UI/typography films) alongside **`public/llms-full.txt`** for `2d+3d` / `3d` hybrid cinema.
   - **Layer 2 (`public/docs/m2m-art-director.md` / `.txt`):** The universal **6 Anti-Slop Laws** + **2-Phase Taste Lock** (visual thesis, 60-30-10 color hierarchy, single Motion Signature curve, anti-slop bans, layout rhythm diversity, and cross-beat continuity `morphId`s).
   - **Layer 3 (`public/docs/skills/*.md` + Tab 3 Marketplace):** Composable, swappable **Taste Skills** tagged by Dimension Profile (`2d` | `2d+3d` | `3d`) that enforce strict visual grammar, spatial composition rules, color tokens, typography pairing, and motion physics without hardcoding slide layouts.

### 1.2 Five Hidden Engine Collisions Discovered in `v0.09.89` (Must Be Fixed Together)

Auditing the live TypeScript commit pipeline revealed **5 places where `v0.09.89` would actively sabotage films authored with your new Taste Skills** if we only updated the Markdown docs without refactoring the engine:

| # | Engine Collision in `v0.09.89` | Exact File & Lines | How It Sabotages `Full Proposal.txt` | Required Fix in This Plan |
|---|---|---|---|---|
| **1** | **`applyMotionFloor` Is a Hardcoded Motion-Salad Mutator** | `src/ai/motionFloor.ts` (lines 91–130) | Anti-Slop Law #2 commands *"Pick ONE Motion Signature per film."* When an AI obeys Law #2 (`entrances.size === 1` + uniform clean cuts), `applyMotionFloor` treats `entrances.size === 1` and `transitions.size === 1` as lazy defaults and **forcibly overwrites** layers with random `popSpring`, `elasticPop`, `dropBounce`, `wordStagger`, `slideUp`, and a 5-transition `TRANSITION_ROTATION` roulette—turning disciplined cinema back into motion salad at commit time! | Make `applyMotionFloor` **Taste-Skill & `motionSignature`-aware**: when a film declares a `tasteSkillId` or `motionSignature` (or deliberate `inSec` staggers), preserve the single signature curve and never inject random `popSpring`/`dropBounce` or transition roulette. |
| **2** | **`enforceBriefTokens` Clobbers Multi-Shade Vector Artwork Palettes** | `src/ai/creativeBrief.ts` (lines 158–176) & `src/rail/AgentRailPanel.tsx` (line 428) | On every AI commit, `enforceBriefTokens` snaps **every solid `vectorFill` and `vectorStroke` hex** on the canvas to the nearest 5-color swatch in `CREATIVE_SKILLS` (`explainer-diagram`, `clinic-calm`, `ceramics-handmade`, etc.)—crushing subtle 60-30-10 tonal hierarchy, shading steps, and custom Taste Skill palettes into flat 5-color posterization. | Disable destructive hex-snapping whenever a Taste Skill or custom palette is active; replace with a non-destructive local-surface contrast & harmony lint check. |
| **3** | **`camera-monotony` Fights Continuous *OneTake* Arcs & Intentional Editorial Stillness** | `src/ops/lintMotionDoc.ts` (lines 77–84) & `src/ai/motionFloor.ts` (lines 137–212) | Both the linter and `motionFloor` penalize/overwrite 3 consecutive beats with the same camera move OR all-static editorial films—forcing arbitrary `orbitLeft` / `tiltUp` jitter onto Swiss editorial grids or continuous push-in narratives. | Exempt films using `camera3dPath`, `worldCameraContinuous`, or Taste Skills declaring an `editorial-still` / `continuous-arc` camera grammar. |
| **4** | **Double-Approval Friction Inside In-App Co-Director** | `src/ai/implementationPlan.ts` & `src/rail/AgentRailPanel.tsx` | In-app Co-Director already pauses for an `ImplementationPlan` card approval. Adding a separate text-only Phase-1 "Film Bible" turn before `ImplementationPlan` would force in-app users to approve **twice** before Beat 1 builds. | **External LLMs:** Keep the 2-Phase Text Film Bible → JSON flow. **In-App Co-Director:** Embed the Film Bible (Visual Thesis, 60-30-10 Swatches, Motion Signature, Anti-Slop Bans, Continuity `morphId` Threads, Dimension Profile) directly inside the `ImplementationPlan` approval card—one unified Taste + Plan Lock. |
| **5** | **Marketplace Navigation Placement** | `src/shell/ProjectsHub.tsx` (lines 401–542) | Proposal §4.3 placed the Taste Marketplace primarily inside `LlmGuideModal` ("Teach any AI"), hiding M2M's core differentiator behind a logo click. | Per your directive, promote **Marketplace** to the **3rd top-level Hub tab (`Your Projects` → `Templates` → `Marketplace`)** with full 3-pane touch swipe + desktop tab bar, while keeping a synced quick-picker inside Studio and `LlmGuideModal`. |

```mermaid
flowchart LR
  subgraph Hub["Projects Hub (3-Tab Swipe & Tab Bar)"]
    T1["1. Your Projects"]
    T2["2. Templates"]
    T3["3. Marketplace (Taste Skills & Packs)"]
  end

  subgraph Layers["3-Layer Anti-Slop AI Architecture"]
    L1["Layer 1: Pure Engine Manual (llms-full-2d.txt or llms-full.txt)"]
    L2["Layer 2: m2m-art-director.md (6 Anti-Slop Laws + Taste Lock)"]
    L3["Layer 3: Composable Taste Skill (.md + JSON Tokens)"]
  end

  subgraph Engine["Upgraded M2M Deterministic Engine"]
    QA["Real Aesthetic & Spatial Linter (Per-Surface Contrast, Balance, Rhythm)"]
    Render["2D Vector/Kinetic + V6 3D Hybrid Cinema + Film Looks"]
    Verify["1-Click AI Verification Contact Sheet (.png + Telemetry)"]
  end

  T3 -->|"Use in New Film / Copy AI Pack / Download .md"| L3
  L1 --> Engine
  L2 --> Engine
  L3 --> Engine
  Engine --> QA
  Render --> Verify
```

---

## 2. Brutal Full-Codebase Audit of M2M Studio (`v0.09.89`)

### 2.1 Category A — Bugs, Suboptimal Mechanics, Bloat & Silent Sabotage

1. **12× Duplicate Unreachable Switch Cases (`src/stage/widgets/MotionWidgets.tsx`, lines 1204–1635):**
   - `case 'PromptSearchBar'`, `case 'CodeCollabWindow'`, and `case 'BrowserFrame'` are copy-pasted **four times** inside the same `switch` statement (starting at lines 1204, 1385, 1482, and 1578). That injects ~220 lines of dead, unreachable JSX and triggers 12 esbuild duplicate-case warnings on every Vite build.
2. **Undo-Stack Flooding During Keyframe & Bezier Handle Dragging (`src/inspector/MotionSystemsSection.tsx`, lines 98–111 & 206–223):**
   - Dragging a keyframe diamond (`onLanePointerDown`) or cubic-bezier handle (`dragHandle`) calls `patchKey` → `updateSelectedLayer` on **every `pointermove` pixel**. Unlike stage dragging (`beginLayerDrag` → `updateLayersLive` → `commitLayerDrag`), dragging one keyframe across a beat pushes **30–80 separate Undo snapshots** onto `undoStack`, corrupting `Ctrl+Z`.
   - Additionally, `laneRef` (line 171) is attached only to `animatedChannels[0]`, so multi-channel dragging relies on a sibling row's bounding box.
3. **215-Field Flat `StageLayer` Cross-Kind Leakage in AI Context (`src/types/motionDoc.ts` & `src/ai/coDirectorBrain.ts`):**
   - `StageLayer` is a single flat 215+ property schema rather than a strict kind-discriminated projection. Although `coDirectorBrain.ts` strips schema defaults via `compactProperties`, stale cross-kind props and unused 3D properties (even on pure 2D films) leak into LLM scene context snapshots.
   - **Fix:** Add `serializeDocForAi(doc, dimensionProfile)` filtering strictly by `layer.kind` and active `dimensionProfile`, slashing token waste and stopping cross-kind hallucinations.
4. **Rubber-Stamp QA Score (`Polish 100` on Visual Slop in `src/ops/lintMotionDoc.ts`, lines 32–107):**
   - The current linter checks only 7 basic mechanical conditions (even canvas dimensions, thin highlight bars, global background theme contrast, 3-in-a-row camera monotony, reading floor, safe zone, and text-text overlap).
   - It **never** checks actual rendered foreground-vs-local-card WCAG contrast (white `#FFFFFF` customColor text over a bright glass card scores `100`!), never checks `x: 50` totem-pole centering monotony, never checks simultaneous competing entrances in one beat ("motion salad"), never checks visual-mass quadrant balance, and never flags orphaned `morphId`s or out-of-bounds 3D transforms.
5. **Broken Multi-Layer `Save as Component` (`src/inspector/ComponentPalette.tsx`, lines 59–74):**
   - `handleSaveSelectedAsComponent` saves only `selectedSingleLayer`, completely ignoring multi-selected layers or `groupId`-paired component stacks (e.g., pill background + pill label!), and bakes absolute stage coordinates (`x, y`) instead of normalizing offsets around `(0, 0)` for clean stamping anywhere.

### 2.2 Category B — Unwired "Test-Only Facades" (0 Production Imports), Placebo Controls & Hidden Capabilities

Our production import scan across `src/` (excluding `src/__tests__/`) uncovered **4 entire AI/QA modules with ZERO production imports** alongside several misleading or disconnected UI surfaces:

| Module / UI Control | Location | Audit Reality | Planned Action |
|---|---|---|---|
| **Blind Design Judge (`runBlindJudge`)** | `src/ai/designJudge.ts` (line 68) | **0 production imports.** Built for "Phase 6 Design Verification 2.0", tested in `phase6Creative.test.ts`, completely unwired from `AgentRailPanel` and Studio QA. | Wire into a live **"Critique Film (Blind Art-Director Audit)"** action in Director and the Export Verification Contact Sheet flow using real beat renders + telemetry. |
| **Autonomy Loop (`autonomyExecuteStep`)** | `src/ai/autonomyLoop.ts` (line 41) | **0 production imports.** `AgentRailPanel.tsx` runs its own inline loop rather than calling the transactional `autonomyLoop.ts` module tested in `phase10ComponentsAutonomy.test.ts`, creating drift. | Unify `AgentRailPanel` multi-step execution onto `autonomyExecuteStep` (transactional rollback + preflight + finished-beat guard). |
| **Launch & Prop Trait Scorers** | `src/ai/launchTraits.ts` (line 23) & `src/ai/propTraits.ts` (line 25) | **0 production imports.** Dead gimmick scorers hardcoded to mascots and `jelly-stack` that never feed UI or QA. | Retire dead gimmick scorers and replace with **Taste-Skill Conformance Scoring** inside `lintMotionDoc.ts` so `Polish 0–100` reflects real composition, contrast, and choreography laws. |
| **Fake SaaS Tier Copy on Watermark Toggle** | `src/inspector/InspectorPanel.tsx` (lines 2879–2884) | Displays *"M2 Corner Watermark — Included on Free tier · Pro plan unlock ready"* even though M2M has no billing tiers and already exposes the working toggle right beside it. | Replace fake pricing copy with honest Studio branding copy (*"Studio Corner Badge — Toggle or swap with your Brand Kit logo"*). |
| **`Pro Mode` vs. `Create Mode` Button Is Nearly a Placebo** | `src/shell/StudioEditor.tsx` (lines 159 & 299–312) | `proMode` state is read nowhere else in the entire editor. Clicking `Pro Mode` → `Create Mode` literally just runs `setTimelineCollapsed(true)` and switches to `'add'`, 100% duplicating `Hide Timeline` 10px beside it while leaving all 9 tabs and 50+ technical sliders visible! | Make **Create Mode vs. Pro Mode** genuinely progressive (see Checkpoint 3 below): **Create Mode** focuses on curated presets, content slots, Taste Skill switcher, and clean Style/Transform cards; **Pro Mode** exposes the interactive Multi-Track Dope Sheet, Bezier Speed Graph, 3D Part Tree & Deformers/PBR/Shaders, and raw Flight-Recorder JSON telemetry. |
| **Hidden 3D Engine Capabilities Missing from `+ Layers` UI & `Props` Inspector** | `src/inspector/ComponentPalette.tsx` (lines 315–386) & `src/engine3d/buildAsset.ts` (lines 18–25) | The engine already renders `Sheet3D`, `Extrude3D`, `Lathe3D`, `Tube3D`, `PointCloud3D`, 8 procedural `Asset3D` generators (`fruit`, `pine`, `tree`, `character`, `car`, `building`, `vessels`, `organ`), `Scene3D` worlds (`city`, `forest`), and V6 `thingDefinitions`, **yet `+ Layers` has ZERO buttons to add any of them!** Moreover, clicking a multi-part 3D assembly or rig on stage gives users no expandable **Part Hierarchy & Motion Inspector** in `Props`. | Add a categorized **3D Studio & Procedural Recipes** browser in `+ Layers` (`Primitives`, `Curved & Extruded 3D`, `Multi-Part 3D Things`, `Procedural Worlds & Assets`, `Shaders`, `Upload GLB`) + build a **Multi-Part 3D Thing / Rig Tree & Animation Inspector** in `Props` so every sub-part, PBR material, and `oscillate` wave is inspectable and editable. |

### 2.3 Category C — "Child-Level" Subsystems Ready for "Alien Powerhouse" Upgrades

1. **Timeline Dock (`src/timeline/TimelineDock.tsx`, lines 661–746):**
   - *Current state:* Storyboard cards with a beat-duration trim handle, plus a read-only 12px `Tracks (N)` preview where users cannot drag layer `inSec`/`outSec` bars, cannot slip layers in time, cannot drag keyframe diamonds in the dock, cannot pointer-drag scrub the playhead cleanly, cannot zoom (`1×`–`8×`), and cannot inspect `globalLayers` spanning beats.
   - *Alien Powerhouse target:* **Interactive Multi-Track Dope Sheet** — pointer-drag scrubbing across the ruler/waveform, `1×`–`8×` horizontal zoom, draggable layer `inSec`/`outSec` edge handles & slip dragging, draggable keyframe diamonds directly inside the timeline dock, `globalLayers` multi-beat lanes, and BPM/voice-word snap indicators.
2. **Product Demo & Screen Choreography (`src/stage/widgets/MotionWidgets.tsx`, lines 1244–1267):**
   - *Current state:* `BrowserFrame` is a static 4-pill mockup card that cannot display an uploaded screen recording or screenshot, and `macroCursorZoom` is a generic beat-center scale without cursor pathing, click feedback, or focus tracking.
   - *Alien Powerhouse target (OpenScreen-class):* **Screen & Product Demo Studio** — `BrowserFrame` & `DeviceFrameCard` accept real uploaded video/image assets (`assetId` / media slots), paired with native **`cursorChoreography`** (smooth spring cursor waypoints `[t, x, y, click]`, click-ripple + auto-foley trigger, keystroke/shortcut HUD pill, and automatic camera follow-zoom tracking the cursor!).
3. **Typography & Kinetic Text Engine (`src/text/styledTextMarkup.ts`):**
   - *Current state:* Word-stagger, blur-rise, and `==highlight==` pill markup. No masked baseline SplitText riser (cropped cleanly inside line boxes), no keyframeable letter-spacing tracking pulls, no seeded per-character stagger origins, and no Text-on-Path.
   - *Alien Powerhouse target:* **Cinema Kinetic Type Engine v2** — true overflow-masked **Baseline Line & Word Split Risers**, keyframeable `letterSpacingEm` tracking pulls, per-grapheme stagger origins (`leading`, `center`, `edges`, `randomSeeded`), inline ticker/counter spans, and **Text-on-Path** bound to any `vector` curve.
4. **Vector Studio & Photo/Logo-to-Layers (`src/vector/VectorWorkbench.tsx` & `src/vector/logoDnaEngine.ts`):**
   - *Current state:* `booleanGeometry.ts` exists but has no Boolean toolbar buttons in `VectorToolbar`; `traceLogoDataUrl` merges all disconnected islands of the same hex color into a single compound `<path>` (preventing independent part animation); no sketch boil / sequential multi-path write-on; no 1-click path-to-3D relief.
   - *Alien Powerhouse target:* **Vector & Photo-to-Layers Studio v2** — connected-component multi-region tracing (emitting 2–16 cleanly grouped, semantically named vector layers with automatic tiny-speck merging), live **Boolean Ops Toolbar** (`Unite`, `Subtract`, `Intersect`, `Exclude`), ***anidoodle*-style `vectorBoil`** (deterministic 8/12 fps frame-stepped organic sketch boil + sequential multi-path write-on), and 1-click **"Lift Regions to `Sheet3D` 3D Relief"**.
5. **Post-FX, Color Grading & Deterministic VFX (`src/stage/postFx2d.ts`):**
   - *Current state:* Only `vignette`, `grain`, and `bloom` (+ 3D `ssao`). Zero color grading, halation, chromatic aberration, or deterministic film looks.
   - *Alien Powerhouse target (Lemo-Opuscar / EffectCraft-class):* **Cinema Color Grade & Optical Post-FX Pipeline** shared across Live Stage and WebCodecs MP4 export — **Film Look Presets** (`neutral`, `kodak2383Warm`, `fujiEternaSoft`, `bleachBypass`, `cyberHalation`), **Highlight Halation**, **Radial Chromatic Aberration**, **Lift/Gamma/Gain** temperature & tint sliders, and **Deterministic Overlay VFX** (`caustics`, `warmLightLeak`, `subtleScanlines`).
6. **Procedural 3D Quality (`src/engine3d/gen/character.ts`):**
   - *Current state:* Low-resolution Surface-Nets voxel blobs (`CHARACTER_RES: 32..48`) look lumpy compared to crisp V6 `Sheet3D` + `Lathe3D` + `Tube3D` + `Extrude3D` + `surfaceMap` + `Pivot3D` assemblies.
   - *Alien Powerhouse target:* Elevate curated V6 **`STARTER_THING_CATALOG` (`thingDefinitions`)** (`Glass Device`, `Articulated Butterfly`, `Bioluminescent Jellyfish`, `Architectural Monolith`, `Kinetic Ribbon Sculpture`, `Precision Chrono Dial`, `Botanical Stem`) as the primary hero 3D authoring workflow, backed by the new **3D Part Hierarchy & Motion Inspector** in `Props`.
7. **Script / Transcript-Driven Editing (`src/inspector/AudioStudioSection.tsx`):**
   - *Current state:* Users must click beat cards one by one to edit `voiceoverLine` strings in isolation.
   - *Alien Powerhouse target (video-use-class):* **Script-First Storyboard Editor** — view and edit the entire film's narration script as one continuous document; splitting a paragraph splits a beat, deleting/merging lines adjusts beats, and word-level timing pills stay synchronized with kinetic text highlights.

---

## 3. Clean-Room Research Synthesis from `repos.txt` & Strict License Firewall

> [!CAUTION]
> **Strict License Firewall:** As flagged in `c:\Users\dd\Desktop\repos.txt`, **`Cap` (AGPL-3.0)**, **`Upscayl` (AGPL-3.0)**, **`Penpot` (MPL-2.0)**, and **`tldraw` (commercial watermark license)** must **never** have code copied or imported into M2M Studio. Every capability below is engineered as a **100% clean-room, deterministic TypeScript/WebGL/Canvas implementation** native to `MotionDoc`.

| Inspiration Source (`repos.txt`) | License Status | Clean-Room Native M2M Capability |
|---|---|---|
| **OpenScreen** (`siddharthvaddem/openscreen`) | MIT | **`CursorChoreography` + Live Media `BrowserFrame` / `DeviceFrameCard`:** Waypoint cursor rig, damped spring cursor smoothing, click-ripple + foley sync, keystroke shortcut HUD widget, and automatic camera follow-zoom tracking the cursor for high-converting product/SaaS demos. |
| **OneTake** (`v1xingyue/onetake`) | MIT | **Continuous Multi-Beat Camera Splines (`worldCameraContinuous` v2):** Seamless C1-continuous Catmull-Rom 2D & 3D camera trajectories across beat cuts without velocity resets, paired with automatic linter exemption from `camera-monotony`. |
| **Lemo-Opuscar** & **EffectCraft** | Reference / MIT concepts | **Cinema Film Looks & Optical Post-FX:** Deterministic `filmLook` grading LUT curves, red-orange highlight halation, radial chromatic aberration, and subtle light-leak/caustic shader overlays identical across Live Stage and WebCodecs MP4 export. |
| **anidoodle** (`dkedar7/anidoodle`) | MIT concepts | **Write-On & Frame-Stepped Sketch Boil (`vectorBoil`):** Seeded vertex/stroke displacement stepped at `8` or `12 fps` + sequential multi-subpath `vectorTrimEnd` draw-on for hand-crafted editorial explainers. |
| **video-use** (`video-use/video-use`) | MIT concepts | **Script-First Transcript Editor:** Continuous whole-film script view where editing, splitting, or merging sentences automatically updates beats, durations, and `wordTimingsSec` kinetic alignment. |
| **Remotion Skills**, **Taste** (`Leonxlnx/taste`), **Impeccable** (`pbakaus/impeccable`), **Hallmark**, **Anthropic `skills`** | MIT / Apache-2.0 | **3-Layer Anti-Slop Docs + Composable Taste Skill Marketplace + `m2m-taste-extractor.md`:** Numeric taste dials (`motionIntensity`, `visualDensity`, `spatialVariance`), explicit anti-persona bans, and reverse-engineering reference videos/projects into reusable `.md` Taste Skills. |

---

## 4. Resolution of the 3 Open V6 Architecture Decisions

1. **V6 Decision 1 — Shared Starter `thingDefinitions` Catalog vs. Self-Contained `MotionDoc`:**
   - **Resolved Architecture: Hybrid Copy-on-Insert.** `MotionDoc` remains **100% self-contained** (every `.project.json` and share URL embeds the `thingDefinitions` it uses so older/shared projects never break when starter recipes evolve), **AND** M2M ships a curated **`STARTER_THING_CATALOG`** (`src/data/starterThingsCatalog.ts`) surfaced in `+ Layers → 3D Things` and `llms-full.txt` so humans and AIs can stamp and customize multi-part V6 3D assemblies in one click.
2. **V6 Decision 2 — Photo/Logo-to-Layers Multi-Region Trace Scope:**
   - **Resolved Architecture: Connected-Component Multi-Layer Trace + 1-Click `Sheet3D` Relief.** Upgrade `traceLogoDataUrl` (`src/vector/logoDnaEngine.ts`) to emit 2–16 cleanly grouped, semantically named `vector` layers separated by connected region & quantized color (merging sub-threshold specks automatically), plus a 1-click **"Lift Regions to `Sheet3D` Relief"** action that converts those SVG regions into depth-offset curved 3D geometry.
3. **V6 Decision 3 — External AI Visual Self-Correction Loop:**
   - **Resolved Architecture: 1-Click "Export AI Verification Contact Sheet (`.png` + Telemetry Diff Prompt)".** Add a button in Studio / Export / QA that renders key beat frames (`t = 50%`, or `25%/75%` for action beats) into a single crisp **labeled storyboard contact-sheet `.png`** plus a copyable **Telemetry & Lint Diff Card** (local contrast ratios, bounding-box overlaps, empty quadrants, and Taste Skill conformance notes). Users paste that single PNG into ChatGPT, Claude, or Gemini so the external model can *visually* spot and fix defects.

---

## 5. Locked-In Recommended Decisions for All 3 Quick Checkpoints

All three checkpoints have been locked to their **Recommended** configuration:

### Checkpoint 1 — Rollout Cadence (**LOCKED: Three-Milestone Sequential Rollout — Release A → Release B → Release C**)
- **Milestone Release A (Phases 0.5 → 3):** *OpenCode* Provider/Cache/Streaming Core + unified `studioCommandRegistry.ts`, 3-Layer Anti-Slop Docs + 11 `SKILL.md` Taste Skills (with curated `@fontsource` pairings), Engine Dealer Disarmament (`motionFloor`/`enforceBriefTokens`/`lintMotionDoc`/`coDirectorBrain`/unified `ImplementationPlan`), `safeZoneEngine.ts` cross-fade fix, **Tab 3 `Marketplace` (`Projects` → `Templates` → `Marketplace`)**, `Clone .mp4` Vision Decomposer, Smart Replaceable Slots, 1-click **AI Verification Contact Sheet**, full **Bug & Dead-UI Purge**, hidden **3D Studio Palette + Multi-Part 3D Hierarchy Inspector**, Motion DNA (inside Taste Skills) + 4 Orthogonal Variations, Decoupled 3D IBL (`background.reflectionEnv`), and real **`Pro Mode` / `Create Mode`**.
- **Milestone Release B (Phases 4 → 5):** Interactive Multi-Track Timeline Dope Sheet + Script-First Transcript Sync + AE shortcuts/roving keys/zero-`eval` `motionExpressions.ts` (including *Manim* `ValueTracker` scalar binding), *OpenScreen* Cursor Choreography + Live-Asset `BrowserFrame`/`DeviceFrameCard`, *OneTake* C1-continuous Camera Splines (`worldCameraContinuous` + `camera3dPath`), Unified `textRangeAnimator` (Kinetic Type v2), OpenAI-ad commercial primitives (extending existing `orbitRing` duplicator, `[[selection]]`, `ComposerPromptCard`, `frameDecoration`, `thermalDiffusion`, `convergeField`), Connected-Component Photo-to-Layers + `Sheet3D` lift, Core `vectorModifiers[]` (`liveBoolean` with dirty-hash frame cache, `mirror`, `roundCorners`, `offsetPath`, `sketchBoil`), OKLab gradients + on-canvas stop diamonds, Magnetic Smart Guides + `Alt`-distance HUD, *FigCraft* `autoLayout` `hug`/`fill`/`fixed` sizing, and *Video-Shotcraft* 1-click Shot Recipe Presets in `Create Mode`.
- **Milestone Release C (Phases 6 → 7):** Advanced Vector Artistry (*VectorCraft* `liveBlend` ribbons, tapered variable-width strokes, conic gradients, `outerGlow`/`innerShadow`, `envelopeWarp`, *Graphite* `copyToPoints`, *FigCraft* squircles & multi-fill/stroke stacks), *EffectCraft* `trackMatte` & `kind: 'adjustment'` compositing layers (with pooled offscreen canvases), *Lemo-Opuscar* Cinema Film Looks + Halation + Chromatic Aberration + Overlay VFX, Multi-Format Deliverables (**Animated GIF via `gifenc`**, **Transparent Alpha WebM**, **2D Lottie Export subset** — deferring full bidirectional Lottie import to post-C), **Offline-First Installable PWA (`vite-plugin-pwa`)**, and **3 Flagship Anti-Slop Reference Showcases**.

### Checkpoint 2 — Launch Taste Skills Lineup in Tab 3 `Marketplace` (**LOCKED: Full 11-Skill Day-1 Catalog — 7 `2D` + 4 `2D + 3D Hybrid`**)
Includes all 8 core Taste Skills **plus** the 3 signature high-demand archetype styles so every major motion category is represented cleanly on Day 1:
- **`2D` Pure Lightweight Profile (7 Skills):**
  1. `swiss-brutalist-grid` — *Swiss Brutalist Grid* (Stark Swiss typography, strict modular gridlines, zero gradients, sharp ease-out cuts)
  2. `kinetic-typography-manifesto` — *Kinetic Typography Manifesto* (Baseline-masked word/line risers, extreme scale contrast, optical kerning pulls, rhythmic beat pacing)
  3. `tactile-saas-cursor-demo` — *Tactile SaaS & Cursor Choreography* (Crisp UI frames, spring cursor waypoints, click ripples, auto-zoom focus, keystroke HUD)
  4. `editorial-data-storytelling` — *Editorial Data Storytelling* (NYT/FT-grade typographic hierarchy, counting metrics, `BarGrowth`/`SparklineTrend`, restrained single accent ink)
  5. `hand-crafted-sketch-boil` — *Hand-Crafted Sketch & Write-On* (Warm tactile paper grain, *anidoodle*-style `vectorBoil`, sequential write-on reveals, ink accents)
  6. `vox-documentary-explainer` — *Vox / Documentary Explainer* (Paper/newsprint cut-out panels, archival highlight bars, clean callout arrows, map/timeline storytelling)
  7. `anime-cel-motion-poster` — *Anime / Cel Motion Poster* (Bold graphic framing, halftone/scanline texture, snappy stepped overshoot curves, dramatic typography cuts)
- **`2D + 3D Hybrid` Cinema Profile (4 Skills):**
  8. `editorial-daylight-glass` — *Editorial Daylight Glass* (Bright studio background, `flutedGlass`/`liquidGlass`, V6 `Sheet3D`, warm daylight caustics, `softboxCyclorama` lighting)
  9. `obsidian-macro-hardware` — *Obsidian Macro Hardware* (Deep velvet `#0B0D12` ground, `neonEdge` rim lighting, brushed metal/glass `Extrude3D`/`Lathe3D`, crisp mono telemetry)
  10. `organic-bioluminescence-sheet3d` — *Organic Bioluminescence & Sheet3D* (`Sheet3D` + procedural `surfaceMap` veins/cells + `Pivot3D` harmonic `oscillate`, subtle bloom glow)
  11. `keynote-bento-hardware` — *Keynote Bento & Hardware Showcase* (Modular rounded bento cards, hero 3D `phone`/hardware centerpiece, baseline-masked headlines, precision spring snaps)

### Checkpoint 3 — `Create Mode` vs. `Pro Mode` Default (**LOCKED: `Pro Mode` Default on Desktop, Persisted in `localStorage`, with True Progressive `Create Mode`**)
- Desktop Studio opens in **`Pro Mode`** by default (`localStorage` key `m2m:studio-pro-mode`, defaulting to `true`) so users immediately have full access to the Dope-Sheet Timeline, Keyframe & Bezier Speed Graph, 3D Hierarchy & Material Inspector, and Diagnostics.
- Switching to **`Create Mode`** genuinely declutters the Studio UI: collapses the multi-track Dope Sheet, simplifies left tabs and `Props`/`Style` into clean curated Preset Cards, Content/Media Slots, Taste Skill Picker, and 1-click Brand Color/Aspect Ratio controls without 50+ technical physics/shader sliders getting in the way.

---

## 6. Tab 3 UX Specification: `Your Projects` → `Templates` → `Marketplace`

1. **Hub Navigation & Swipe Pager (`src/shell/ProjectsHub.tsx`):**
   - Extend `HubTabId = 'projects' | 'templates' | 'marketplace'`.
   - Upgrade tab header bar from `1fr 1fr` to a **3-column grid (`1fr 1fr 1fr`)** with the active ribbon indicator (`width: 33.333%`, `translateX(${indicatorProgress * 100}%)` smoothly interpolated `0 → 1 → 2` on touch drag and `ArrowLeft`/`ArrowRight` keyboard arrows).
   - Upgrade the horizontal swipe track (`data-testid="hub-swipe-track"`) from `width: '200%'` (`50%` per pane) to **`width: '300%'`** (**`33.333%` per pane**), preserving independent `overflowY: 'auto'` vertical scrolling per pane on both mobile and desktop.
2. **Marketplace Pane (`src/marketplace/MarketplaceHubPane.tsx`):**
   - Strictly compliant with `m2m-ui-tokens.json` (`scripts/check-tokens.mjs` — zero raw hex strings in shell CSS/TSX).
   - **2-Segment Sub-Tab Bar Inside Marketplace (Keeps Top Hub Clean at 3 Tabs):**
     - **`Discover`**: All built-in Taste Skills & OS Design Systems, filterable by `All (11+)` | `2D Editorial & UI` | `2D + 3D Hybrid` | `OS & Design Systems`.
     - **`My Library (N)`**: Every Skill the user **Starred / Saved**, **Imported** (`.md` or `openui-1.0` JSON), **Extracted** from a video/project, or **Extended with AI** — zero scrolling through the full catalog to find saved skills.
   - **Live Taste Skill Cards:** Animated `MiniStageThumbnail` hero preview showing the Skill's typography, 60-30-10 color palette, and signature motion curve, plus Dimension Badge (`2D` vs `2D+3D`), `N Components` count badge, and Star/Save toggle (`★` / `+ Library`). **Clicking a card opens the Skill Detail Modal/Sheet** (never immediately spawning a blank project by accident).
   - **Skill Detail Modal / Sheet (`src/marketplace/SkillDetailSheet.tsx`):**
     1. **Live Motion Preview Stage** with a **Light / Dark mode toggle** (when `variableModes` is defined).
     2. **Interactive Visual Component Gallery (`N Components`):** Renders live mini-previews of **every component in that Skill's `components.json`** (e.g., *Mica Card*, *Acrylic Flyout*, *Callout*, *Button*, *Composer*, or 3D *Thing* thumbnails) so users can inspect every building block the AI and `+ Layers` will produce.
     3. **Tokens, Motion DNA & `SKILL.md` Preview:** Color swatches, font pairing, official easing curve, anti-slop bans, and expandable prompt text.
     4. **Sticky Action Bar:**
        - **`+ Add to Library` / `★ In Library`**: Saves an editable personal copy into IndexedDB (`customSkills` store; built-in defaults stay immutable with 1-click `Reset to Default`).
        - **`+ Add Component with AI`**: Opens an AI Skill Builder chat right on that Skill so users can ask Co-Director / BYOK AI to design & preview new matching components into their Library Skill before downloading or using it.
        - **`Use in New Film`**: Creates a blank project pre-seeded with the Skill's `tasteSkillId`, `dimensionProfile`, `motionSignature`, `brandKit`, `background`, `filmLook`, and active Component Kit.
        - **`Copy AI Pack` / `Download`**: Exports the updated `SKILL.md` (with the refreshed compact component cheat-sheet) + `components.json` or single-file `.txt` bundle for external LLMs.
   - **`+ Import / Extract Skill` Actions:** Import a custom `.md` Taste Skill, **1-click compile an `openui-1.0` + `foundations` Design System JSON** (e.g., Windows 11 Fluent, iOS, Meta, Material) into a lean M2M Taste Skill + 6–10 Component Kit, OR extract a Skill from an existing M2M project / reference `.mp4`.
3. **Two-Layer Living Skill Pack & In-Editor Skill Access (Zero Context-Switching):**
   - **Thin Prompt + Engine-Resolved Component Kit (`SKILL.md` + `components.json`):** Each Skill ships **6–10 curated motion components** (`card`, `elevatedFlyout`, `dialog`, `callout`, `button`, `chip`, `input`, `metricRow`, or 3–5 V6 3D `thingDefinitions` for 3D skills). The LLM prompt (`SKILL.md`, ~700–900 tokens) carries only a compact **1-line component cheat-sheet** (IDs + slots) instead of raw 27 KB design-system JSON; M2M's engine resolves `componentRef` deterministically from `components.json` at render/import time and embeds the resolved layers on save/share (Hybrid Copy-on-Insert).
   - **External LLM & Provider Extensibility Rule:** Every `SKILL.md` explicitly informs Co-Director, ChatGPT, Claude, Gemini, OpenCode, and Cursor that they **may invent and emit new components** strictly following the Skill's tokens, radii, borders, and motion rules — plus an optional `newSkillComponent` JSON block so users can save AI-invented components back into their Library Skill.
   - **In-Editor Skill Picker & `+ Layers → Skill Kit`:** Inside Studio (`Director` header & `Style` tab), clicking the active Skill pill (`✦ Windows 11 Fluent ▾`) opens a fast **In-Editor Skill Picker Drawer** defaulting to **`My Library`** at the top with a **`Browse Marketplace`** tab beside it — no leaving the Editor. Simultaneously, **`+ Layers → Skill Kit`** renders live visual previews of the active Skill's components for 1-click stamping, plus a **`+ Ask AI for New Component`** button that saves straight back into the user's Library Skill.

---

## 7. Detailed 3-Milestone, 7-Phase Implementation Plan

### 7.0 Architectural Guardrails, 5 Primitive Consolidations & Existing Dependencies

- **Existing Installed Engine Stack (`package.json`):** M2M already ships `paper` (`^0.17.0`), `paperjs-offset` (`^2.2.2`), `svgpath` (`^2.6.0`), `opentype.js` (`^2.0.0`), `imagetracerjs` (`^1.2.6`), `three-bvh-csg`, and `@dimforge/rapier3d-compat`. All Milestone A–C vector, text, and 3D upgrades require **zero heavy new engine dependencies** (only lightweight MIT `gifenc` and `vite-plugin-pwa` added in Milestone C).
- **5 Primitive Consolidations (Zero Competing Concepts for Humans or AIs):**
  1. **Unified Kinetic Text Engine (`textRangeAnimator`):** `textRangeAnimator` is the single underlying text animation engine; Kinetic Type v2 behaviors (`baselineMaskRise`, `trackingPull`, `wordStagger`, `charWave`) are clean presets compiled onto `textRangeAnimator`.
  2. **Unified `vectorModifiers[]` Stack:** *anidoodle* sketch displacement (`sketchBoil`) is a deterministic modifier inside `vectorModifiers[]` alongside `mirror`, `roundCorners`, `offsetPath`, and `liveBoolean` (Milestone B), plus `copyToPoints`, `liveBlend`, and `envelopeWarp` (Milestone C) — never a separate competing top-level property.
  3. **Unified `MotionDna` Inside Taste Skills:** `MotionDna` (`easingFamily`, `staggerCadenceMs`, `overshootRatio`, `velocityPeak`, `spatialAxes`) lives as the mathematical motion-physics block *inside* each `SKILL.md` Taste Skill (`m2m-taste-extractor.md`), powering both beat-to-beat style transfer and Marketplace skill extraction.
  4. **Unified `studioCommandRegistry.ts` First (Phase 0.5 / Stage 1):** Define `studioCommandRegistry.ts` in Stage 1 / Phase 0.5 and register UI mutations, `⌘K`, and Co-Director's `studioEdits` + `layoutMacros` inside one typed contract from day one.
  5. **Extend Existing `orbitRing` & `worldCameraContinuous`:** Upgrade the already-shipped `duplicatorDistribution: 'orbitRing'` (`src/types/motionDoc.ts#L1254`, `src/motion/primitives.ts#L156`) with `orbitAngularSpeedDegPerSec`, perspective Z-scale, and media-slot children; upgrade existing `worldCameraContinuous` with C1-continuous Catmull-Rom velocity matching instead of adding duplicate schemas.
- **Progressive AI Schema Tiers & 60fps Export Performance Budget:**
  - Keep `public/llms-full-2d.txt` focused and token-lean (core 2D layout, UI frames, slots, cursor choreography, `orbitRing`, and `textRangeAnimator` presets). Keep heavy Pro compositing (`vectorModifiers`, `trackMatte`, `motionExpressions`, and V6 3D) modular and hot-loaded via `autoinvoke` or `public/llms-full.txt` (`2d+3d`) so LLM accuracy rises rather than degrades.
  - Enforce **dirty-hash caching** on `paper.js` modifiers (`liveBoolean`, `offsetPath`, `liveBlend`) keyed by operand-geometry + transform hash at frame `t` so static frames skip per-frame CSG, and **pool offscreen canvases** for `trackMatte` / `adjustment` compositing across both Live Stage and WebCodecs MP4 export.

---

### Milestone Release A — Anti-Slop Core, Tab-3 Marketplace & Studio Integrity *(SHIPPED · `v0.09.90`–`v0.09.95`)*

#### Phase 0.5 — OpenCode-Class Provider, Prompt-Cache, Command Registry & Agent Intelligence Core (MIT Clean-Room)
- **4-Breakpoint Cross-Provider Prompt Caching (`api/ai/[...path].js`, `src/ai/cachePolicy.ts`, `src/ai/streamClient.ts`):**
  - Structure prompt assembly into immutable ordered prefix blocks (`[1] Engine DSL & Tool Spec` → `[2] Active Taste Skill` → `[3] Stable Session Prefix` → `[4] Volatile Turn Delta`).
  - Lower cache hints per provider: inject `cache_control: { type: "ephemeral" }` breakpoints for Anthropic and OpenRouter (`anthropic/*`, `qwen/*`); preserve byte-identical prefixes for automatic OpenAI / DeepSeek / xAI prefix caching; and suppress per-step tail cache writes on Gemini where rewriting tail breakpoints costs more than none.
- **Model Capability Registry, Reasoning-Effort Separation & Unified Multimodal BYOK (`src/ai/modelCapabilityCatalog.ts`, `src/ai/discoverModels.ts`, `api/ai/[...path].js`, `src/shell/ProviderSettingsModal.tsx`):**
  - Ship a lightweight capability catalog (`modalities.input: text | image | audio | video`, `reasoning`, `contextLimit`, `maxOutputTokens`, `structuredOutput`, `imageGeneration`, `speech`) enriched onto discovered `/models` entries.
  - Route modern reasoning models cleanly across OpenAI `/v1/responses` + `/v1/chat/completions`, Anthropic `thinking` blocks, and Gemini `thinkingConfig` — **separating `effort: 'low' | 'medium' | 'high'` from visible output token limits** so reasoning models never burn all `max_tokens` on hidden `<think>` tokens and return empty replies.
  - Reuse one BYOK provider credential across **Chat + Vision + Smart Replaceable Slot AI Image Previews + Speech/Transcription** whenever the provider supports those modalities.
- **Standardized `SKILL.md` Frontmatter & On-Demand `autoinvoke` Routing (`public/docs/skills/<id>/SKILL.md`, `src/marketplace/tasteSkillsRegistry.ts`, `src/ai/coDirectorBrain.ts`):**
  - Author all 11 Taste Skills as industry-standard `SKILL.md` files with YAML frontmatter (`name`, `description`, `autoinvoke: true`, `dimensionProfile`, `motionSignature`, `tokens`) and generate `public/docs/skills/index.json`.
  - Keep only a compact ~300-token skill index in Co-Director's base system prompt and **auto-invoke / hot-load** the matching `SKILL.md` when no explicit skill is locked, keeping M2M Taste Skills 100% drop-in compatible with external agents (OpenCode, Claude Code, Cursor, Gemini CLI, Antigravity).
- **Delta-Tracked Scene Instructions (`src/ai/sceneInstructionDelta.ts`, `src/ai/coDirectorBrain.ts`):**
  - Replace full-document prompt re-dumping on every turn with keyed `initial` vs `changed` instruction blocks (`m2m/format`, `m2m/taste-skill`, `m2m/assets`, `m2m/beats`), keeping unchanged beats frozen in the cached prefix and appending compact structural diffs (`+layers`, measured contrast, QA delta) at the conversation tail.
- **Unified `studioCommandRegistry.ts` & CodeMode Layout Macros (`src/ops/studioCommandRegistry.ts`, `src/ai/studioEdits.ts`, `src/ai/layoutMacros.ts`):**
  - Establish **`studioCommandRegistry.ts`** at Stage 1 as the single typed mutation registry shared across Studio UI controls, `⌘K`, Co-Director `studioEdits`, and future MCP bridges (100% UI ↔ AI parity).
  - Register host-computed CodeMode geometry & query macros (`layoutRing`, `layoutFan`, `layoutBentoGrid`, and `measureBeatTelemetry`) inside `studioCommandRegistry.ts` / `studioEdits.ts` so LLMs never guess manual trigonometry and receive exact safe bounding boxes + local WCAG contrast before commit.
- **25-Provider Error & Context-Overflow Classifier + Auto-Compaction + Vision Image Normalizer (`src/ai/providerErrors.ts`, `src/ai/visionNormalize.ts`, `api/ai/[...path].js`):**
  - Replace the 6-line HTTP status check in `api/ai/[...path].js` with 30+ provider-specific Context-Overflow patterns (distinguishing retryable `429` rate limits with `Retry-After` jitter backoff vs. hard billing/quota caps vs. prompt-too-long overflows).
  - Auto-compact older rail turns and switch to scoped `2d` context on context overflow instead of aborting builds.
  - Normalize and downscale base64 images/contact sheets client-side (`<= 1568px` long edge, WebP/JPEG compression) before Vision requests to prevent HTTP `413 Payload Too Large` failures and cut Vision token usage by ~70%.
- **Dedicated `Director (Plan)` / `Animator (Build)` / `Critic (Decision)` Personas + Live `partial-json` Canvas Streaming (`src/ai/agentPersonas.ts`, `src/ai/partialJsonStream.ts`, `src/ai/designJudge.ts`, `src/rail/AgentRailPanel.tsx`):**
  - Separate Co-Director into 3 clean personas (with optional dual-model routing: frontier reasoning model for `Director (Plan)` & calibrated `Critic (Decision)` rubric evaluation; fast cache-warmed model for `Animator (Build)`), plus MIT-adapted `partial-json` progressive streaming so Stage layers preview live while tokens stream, backed by per-step structural snapshot diffs for single-turn revert.

#### Phase 1 — Anti-Slop Core, Engine Dealer Disarmament & Real Aesthetic Linter
- **Schema & AI Serialization:**
  - `src/types/motionDoc.ts`: Add optional `tasteSkillId?: string`, `dimensionProfile?: '2d' | '2d+3d' | '3d'`, and `motionSignature?: { entrance: string; easing: string; transitionOut: string; staggerSec: number }` on `MotionDoc`; sync docs via `scripts/build-llm-pack.mjs` and add a real `docs:check` script to `package.json` + `npm run check:all`.
  - `src/ai/coDirectorBrain.ts`: Add strict `serializeDocForAi(doc, dimensionProfile)` stripping all properties inapplicable to `layer.kind` and omitting 3D fields entirely when `dimensionProfile === '2d'`.
- **Engine Dealer Disarmament & Unified Film Bible:**
  - `src/ai/motionFloor.ts`: Respect `doc.tasteSkillId` / `doc.motionSignature` and intentional `inSec` staggers—never overwrite single-signature films with `popSpring`/`dropBounce` motion salad or transition roulette, and exempt `worldCameraContinuous` / `camera3dPath` / `editorial-still` skills from camera-jitter rewrites.
  - `src/ai/creativeBrief.ts` & `src/rail/AgentRailPanel.tsx`: Stop `enforceBriefTokens` from snapping multi-shade `vectorFill`/`vectorStroke` artwork to a flat 5-color table when a Taste Skill or custom artwork palette is active.
  - `src/ai/implementationPlan.ts` & `src/rail/AgentRailPanel.tsx`: Embed the Phase-1 **Film Bible** (Visual Thesis, 60-30-10 Swatches, Motion Signature Curve, Anti-Slop Bans, Continuity `morphId` Threads, Dimension Profile) directly inside the in-app Co-Director `ImplementationPlan` approval card (single unified approval).
- **Real Aesthetic & Spatial Linter + Engine Fixes:**
  - `src/ops/lintMotionDoc.ts`: Upgrade `lintMotionDoc` from a 7-rule rubber-stamp check to real aesthetic gating:
    1. **Local-Surface WCAG Contrast:** Estimate background behind every text/metric layer (sampling overlapping cards, pills, `frameBox`, `highlightBlock`, and background mood/override) instead of only checking global `doc.background`.
    2. **Totem-Pole Centering Detector:** Flag when ≥75% of reading layers across a multi-beat film share `x ∈ [45, 55]` with identical vertical stacking.
    3. **Motion-Salad Detector:** Flag beats mixing >2 conflicting entrance families without explicit contrast roles.
    4. **Visual-Mass & Quadrant Balance:** Detect extreme imbalance (>80% of foreground layer area packed into one quadrant with dead negative space elsewhere) and intentional off-stage/orphaned `morphId` leaks.
    5. **Dimension-Aware Camera Gate:** Exempt continuous `OneTake` camera arcs and declared `editorial-still` Taste Skills from `camera-monotony`.
    6. **Duplicate Same-Beat `morphId` & Minimum Hero Scale Checks:** Flag when 2+ layers inside the *same* beat share one `morphId` (e.g., `b4-gradient` + `b4-result`) or pair a `morphId` with a non-morph transition (e.g., `focusRackDissolve` instead of `magicMoveMorph`); enforce aspect-aware hero `widthPct` floors so featured artworks aren't postage-stamped at `12%` width; and keep `swissHairlineGrid` off clean studio cyclorama stages unless explicitly requested by a grid Taste Skill.
  - **Time- & Opacity-Aware Safe-Zone De-Collision Fix (`src/ops/safeZoneEngine.ts`, lines 495–565 & `src/ops/layoutGuard.ts`):** Never de-collide or shove sideways (the `x: 50 → 37.6` Beat-7 split bug!) two layers whose active `[inSec, outSec)` windows or `opacity > 0.05` keyframe envelopes do not overlap in time, or intentionally cross-dissolving/stacked reveal pairs at identical `(x, y)`.
  - **Non-Uniform SVG `roundedRectangle` Aspect Distortion Fix (`src/vector/vectorRendering.ts` / `StageViewport.tsx`):** Add aspect-compensated corner radii and non-scaling strokes (`vector-effect="non-scaling-stroke"` / true pixel-space border box) or a dedicated `DeviceBezel` container so `heightScale !== 1` never stretches top/bottom strokes 2.4× thicker than left/right strokes.
  - **Sensory & Narrative Safety Gates + Theme Variable Modes (*FigCraft* + *OpenMotion* patterns — `src/ops/lintMotionDoc.ts`, `src/ops/autoRepair.ts`):**
  - Add an *OpenMotion*-class **Sensory & Narrative Pacing Gate + 1-Click Auto-Fix**: flag/remediate `>3 Hz` flash hazards, excessive spin/displacement spikes, uncapped infinite loops on busy beats, un-staggered simultaneous entrances, and Freytag pacing flat-lines.
  - Add **`brandKit.variableModes`** (*FigCraft* pattern): allow one semantic color token set (`surface`, `card`, `ink`, `accent`) to carry synced Light & Dark modes so any film can switch Light ↔ Dark cleanly in 1 click without broken contrast.
- **3-Layer Anti-Slop Docs Pipeline, Curated Font Pairings (*Craft-Fonts*) & Skill Component Kits:**
  - Create `public/docs/m2m-art-director.md` (`.txt`), `public/docs/m2m-taste-extractor.md` (`.txt`), and for all 11 Taste Skills create `public/docs/skills/<id>/SKILL.md` + `components.json` (each bundling **6–10 curated engine-resolved motion components** or 3–5 V6 3D `thingDefinitions`, locked self-hosted `@fontsource` pairings, `MotionDna` physics, a compact ~150-token component cheat-sheet, and the **AI Component Extensibility Rule** telling in-app and external LLMs they can author additional matching components and emit optional `newSkillComponent` blocks).
  - Add deterministic `componentRef` hydration in `src/ops/hydrateSkillComponents.ts` / `migrateMotionDoc` so external LLM `.project.json` files referencing Skill components expand cleanly and embed on save/share.
  - Refactor `public/docs/m2m-design-rules.md` (retiring forced motion-salad rules in favor of `m2m-art-director.md`), replace `public/docs/m2m-sample-project.txt` ("Pocket Launch") with a minimal neutral 2-beat structural skeleton (`m2m-schema-skeleton.txt`), and update `scripts/build-llm-pack.mjs` to auto-generate **`public/llms-full-2d.txt`**, **`public/llms-full.txt`**, **`public/llms.txt`**, and **`public/docs/skills/index.json`** (plus a `docs:check` verification mode in `package.json`).

#### Phase 2 — Marketplace (3rd Hub Tab), Skill Component Previews, `My Library`, `openui-1.0` Compiler & Verification Contact Sheet
- **Marketplace Registry, `My Library`, Skill Detail Sheet & `openui-1.0` Design System Compiler:**
  - Create `src/marketplace/tasteSkillsRegistry.ts` (11 built-in Taste Skills with preview `MotionDoc` generators, `components.json` kits, tokens, markdown prompts, dimension tags, plus IndexedDB persistence for user-starred/customized/imported `My Library` skills with immutable built-in defaults & `Reset to Default`).
  - Create `src/marketplace/openUiCompiler.ts` (`importOpenUiDesignSystem`): 1-click deterministic compiler turning `openui-1.0` + `foundations` Design System JSON files (e.g., Windows 11 Fluent, iOS, Meta, Material) into a complete M2M Taste Skill (`brandKit.variableModes` Light/Dark tokens, `MotionDna`, 6–10 distilled M2M `componentDefinitions`, and lean ~800-token `SKILL.md`).
  - Create `src/marketplace/MarketplaceHubPane.tsx` (with **`Discover` | `My Library (N)`** sub-tabs, 100% tokenized per `m2m-ui-tokens.json`) and `src/marketplace/SkillDetailSheet.tsx` (Live Motion Preview + Light/Dark flip, **Visual Component Preview Gallery**, `+ Add Component with AI` builder chat that updates `components.json` + `SKILL.md` before download, `★ Save to Library`, `Use in New Film`, `Copy AI Pack`, `Download`).
  - Upgrade `src/shell/ProjectsHub.tsx` to 3 tabs (`Your Projects` | `Templates` | `Marketplace`) and 300%-width swipe track; update `src/__tests__/projectsHubTrashSettingsSwipe.test.tsx`.
- **In-Editor Skill Picker, `+ Layers → Skill Kit` & Scoped AI Packs:**
  - Upgrade `src/shell/LlmGuideModal.tsx` with the **`2D Only (Lightweight)` vs. `2D + 3D Hybrid`** toggle, active Taste Skill selector (including `My Library` custom skills), and 1-click Scoped Bundle Copy/Download (using `llms-full-2d.txt` vs `llms-full.txt`).
  - Build an **In-Editor Skill Picker Drawer** (`src/marketplace/InEditorSkillPicker.tsx`, triggered from the active Skill pill in `Director` header & `Style` tab) showing **`My Library`** first and **`Browse Marketplace`** beside it so users never leave the Editor, and wire **`+ Layers → Skill Kit`** in `ComponentPalette.tsx` with visual previews + `+ Ask AI for New Component`.
- **Visual Verification Loop, `Clone .mp4` Vision Decomposer & Smart Replaceable Slots:**
  - Create `src/ops/verificationContactSheet.ts` + button in Studio top bar / Export modal / QA badge to render key beat frames into a single labeled **Verification Contact Sheet `.png`** alongside a copyable **Telemetry & Lint Diff Prompt** for external AI self-correction.
  - Wire `src/ai/designJudge.ts` (`runBlindJudge`) into a live **"Critique Film (Blind Art-Director Check)"** button inside `AgentRailPanel` (passing actual frame descriptions/PNGs and telemetry).
  - **Overhaul `Clone .mp4` (`src/ai/referenceVideoCloner.ts` & `src/rail/AgentRailPanel.tsx`, lines 1393–1416):**
    - Retire hardcoded nonsense fallback strings in `buildStoryboardFromReferenceAnalysis` (`"Hook locked at *3.1s* cadence"`, `"Shot 2 builds *momentum*"`).
    - Lower minimum shot-cut floor from `1.8s` down to **`0.45s`** using adaptive luma + color-histogram + edge-flux deltas so fast `0.9s–1.4s` hooks and rapid cuts are captured accurately rather than chopped into blind `3.2s` buckets.
    - Upgrade contact-sheet resolution from blurry `160×90` thumbnails to **high-DPI multi-frame shot strips (`480px` wide per frame, sampling start + mid + end of fast action beats)** so Vision AI can read small UI copy, micro-tokens, and background cuts cleanly.
    - Upgrade the `Clone .mp4` Co-Director prompt into a **Full Visual, Copy, UI & Motion Decomposer** extracting per-shot background color/mood switches, exact on-screen copy, proportional Media Slots (`widthPct`), camera/rack-blur transitions, and matching Taste Skill.
  - **Smart Replaceable Media Slots (`isReplaceableSlot` Contract across `motionDoc.ts`, `PlaceholdersPanel.tsx`, `StageViewport.tsx`, `videoExportEngine.ts`):**
    - Preserve the user's explicit workflow: **placeholders are intentional Slots so the user can drop in their own photos/videos anytime**, even when pre-populated!
    - Add explicit **`isReplaceableSlot: boolean` (default `true` whenever `placeholderLabel` is set)** on `media` layers so a slot **stays listed and 1-click replaceable in the `Slots` tab even when carrying an art-directed preview cover or AI-generated placeholder image.**
    - Replace bare grey dashed wireframe boxes with **Art-Directed Styled Slot Cards** (editorial tinted duotone/gradient silhouettes keyed to `placeholderLabel` + `brandKit` + subtle editor-only Slot badge), plus optional 1-click **"Generate AI Placeholder Previews"** (via BYOK image API or deterministic procedural art) while keeping the layer flagged as a user-replaceable `Slot`.

#### Phase 3 — Bug Purge, Dead-UI Cleanup, 3D Studio Palette & Real Create/Pro Modes
- **Bug & Bloat Purge:**
  - Clean all 12 duplicate unreachable `case` blocks (`PromptSearchBar`, `CodeCollabWindow`, `BrowserFrame`) from `src/stage/widgets/MotionWidgets.tsx` (lines 1385–1635).
  - Fix Undo-stack flooding + multi-lane refs in `src/inspector/MotionSystemsSection.tsx` using `beginLayerDrag` → live preview updates → `commitLayerDrag` on `pointerup`.
  - Fix `handleSaveSelectedAsComponent` in `src/inspector/ComponentPalette.tsx` to save multi-selected or `groupId`-linked layer groups with normalized `(0, 0)` relative offsets.
- **Dead-UI & Unwired Module Cleanup:**
  - Remove fake *"Included on Free tier · Pro plan unlock ready"* copy in `src/inspector/InspectorPanel.tsx` (line 2881).
  - Unify `AgentRailPanel.tsx` step execution onto `src/ai/autonomyLoop.ts` (`autonomyExecuteStep`) and retire dead `launchTraits.ts` / `propTraits.ts` (replacing any active test expectations with Taste-Skill conformance).
- **Hidden 3D Capabilities & Part Hierarchy Inspector:**
  - Create `src/data/starterThingsCatalog.ts` (`STARTER_THING_CATALOG` — Hybrid Copy-on-Insert `thingDefinitions` recipes: *Glass Device*, *Articulated Butterfly*, *Bioluminescent Jellyfish*, *Architectural Monolith*, *Kinetic Ribbon Sculpture*, *Precision Chrono Dial*, *Botanical Stem*).
  - Expose `Sheet3D`, `Extrude3D`, `Lathe3D`, `Tube3D`, `PointCloud3D`, 8 procedural `Asset3D` generators (`tree`, `pine`, `fruit`, `car`, `building`, `vessels`, `organ`, `character`), `Scene3D` worlds (`city`, `forest`), and `STARTER_THING_CATALOG` in `src/inspector/ComponentPalette.tsx` (`+ Layers`).
  - Build a **Multi-Part 3D Thing & Rig Part-Tree Inspector** inside `src/inspector/InspectorPanel.tsx` (`Props` tab) so selecting any multi-part `Thing` or `rig_anchor` displays its child parts, per-part colors/PBR overrides, `Pivot3D` joints, and `oscillate` waveforms!
- **Real `Pro Mode` vs. `Create Mode`:**
  - Persist `proMode` (`localStorage['m2m:studio-pro-mode'] ?? 'true'`) in `src/shell/StudioEditor.tsx` & `studioStore.ts`, and gate Pro-only surfaces (interactive Dope Sheet tracks, Bezier Speed Graph, 3D Deformers/PBR/Shader uniformity sliders, JSON Flight Recorder) cleanly behind `Pro Mode` while giving `Create Mode` a clean Preset/Slot/Taste-first workflow.
- **Motion DNA Inside Taste Skills, Orthogonal 4-Variation Engine, Global `⌘K` Search & Decoupled 3D IBL (*OpenMotion* + *MyMotionStudio*):**
  - **Unified Motion DNA & Style Transfer (`src/ai/motionDna.ts`):** Extract a compact mathematical **Motion DNA** fingerprint (`easingFamily`, `staggerCadenceMs`, `overshootRatio`, `velocityPeak`, `spatialAxes`) inside any Taste Skill or cloned video and transfer that motion feel onto another beat/project without touching its copy or layout.
  - **Generate 4 Orthogonal Variations (`AgentRailPanel` + `TimelineDock`):** Spin up 4 non-destructive beat variations (*Snappy Tactile*, *Editorial Glide*, *Dramatic Reveal*, *Minimal Still*) with instant `O(1)` checkpoint preview/swap.
  - **Global Entity Search (`CommandPaletteModal.tsx`):** Fast client-side search across all local projects, beat copy, layer names, saved components, uploaded assets, and Marketplace Taste Skills via `studioCommandRegistry.ts`.
  - **Decoupled 3D IBL Reflection Environment (*MyMotionStudio* pattern — `background.reflectionEnv`):** Let metallic/glass 3D objects (`Primitive3D`, `Extrude3D`, `Lathe3D`, `Sheet3D`) pick an independent reflection environment (`'studio' | 'city' | 'sunset' | 'neon' | 'none'`) decoupled from the 2D stage background.

**Milestone Release A Verification Gate:** `npm run check:all` (`check:version`, `test:release`, `typecheck`, `check:tokens`, `check:motion-qa`, `vitest run`, `vite build`) + `npm run docs:check` (0 TypeScript errors, 0 duplicate-case warnings), plus live Playwright/browser verification of Tab-3 Marketplace swipe, 3D Part Inspector, and Verification Contact Sheet `.png` output.

---

### Milestone Release B — Core Pro Dope Sheet, Demo Choreography, Kinetic Type & Core Procedural Vectors *(SHIPPED · `v0.10.03`–`v0.10.07`)*
> **Status (2026-12-10): Milestone B complete.** Phase 4 (Slice B1) shipped in `v0.09.100`; Phase 5 shipped as B2 Demo Choreography `v0.10.03`, B3 OneTake Camera Splines + textRangeAnimator `v0.10.04`, B4 Connected-Component Trace + Sheet3D Lift `v0.10.05`, B5 Commercial Primitives + vectorModifiers + OKLab + Smart Guides `v0.10.06`; finalized in `v0.10.07` (agent prompt compacted 33,858 -> 30,683 chars, under the 32,000 budget). Full suite at finalize: 1,252 passed / 13 failed, of which 12 fail identically on the `v0.10.02` baseline (pre-existing) and 1 (prompt budget) fixed here.


#### Phase 4 — Interactive Multi-Track Timeline Dope Sheet & Script-First Transcript Sync
- **Interactive Dope Sheet (`src/timeline/TimelineDock.tsx`):**
  - Pointer-drag scrubbing across ruler + waveform (`pointerdown`/`pointermove`/`pointerup`), `1×`–`8×` horizontal zoom, horizontal track scroll sync.
  - Interactive layer timing bars inside `Tracks (N)`: drag left/right bar edges to edit `inSec` / `outSec` live, drag bar body to slip layer timing, and drag keyframe diamonds directly in the dock (backed by transactional `beginLayerDrag` / `commitLayerDrag`).
  - Render `globalLayers` (`beatRange` span bars) + audio/voiceover word-boundary ticks and BPM beat grid lines.
- **Script-First Storyboard Editor (`src/inspector/ScriptTranscriptEditor.tsx`):**
  - Integrated into `AudioStudioSection.tsx` & Timeline: edit the full film's narration script continuously; pressing Enter/Split splits a beat at the cursor, merging removes empty beat transitions, and word durations auto-update `wordTimingsSec` for kinetic text.
- **Pro Motion-Designer Timeline Shortcuts, Roving Keyframes & Deterministic Expressions + `ValueTracker` (*EffectCraft* + *Manim* patterns — `TimelineDock.tsx`, `StudioEditor.tsx`, `src/stage/motionExpressions.ts`):**
  - Keyboard shortcuts when not typing in an input: `P` (Position), `S` (Scale), `R` (Rotation), `T` (Opacity), `U` (All Animated Keys), `F9` (Easy-Ease selected keyframes), `[` / `]` (trim layer `inSec`/`outSec` to playhead).
  - **Roving Keyframes** (constant-velocity spatial path smoothing) and per-layer **Time Remap / Freeze Frame / Posterize Time**.
  - **Zero-`eval` Safe Math Expressions + *Manim* `ValueTracker` (`motionExpressions.ts`):** Deterministic `wiggle(freqHz, amp)`, `loopOut('cycle' | 'pingpong')`, `inertiaOvershoot()`, `follow('layerId', 'channel', lagSec)` pick-whip linking, and shared beat-level **`ValueTracker`** scalar signals driving charts, tickers, and 3D dials together across Live Stage and MP4 Export.

#### Phase 5 — *OpenScreen* Cursor Choreography, *OneTake* Camera, Unified Kinetic Type & Core Procedural Vector Studio
- **Product Demo Choreography & Shot Recipe Presets (*OpenScreen* + *Video-Shotcraft*):**
  - Upgrade `BrowserFrame` and `DeviceFrameCard` in `src/stage/widgets/MotionWidgets.tsx` + `src/export/videoExportEngine.ts` to embed real uploaded video/image assets (`assetId` / media slot fit modes inside the browser/phone viewport).
  - Add `cursorChoreography` schema on `StageLayer` / `BeatNode` (bezier cursor waypoints `[timeSec, xPct, yPct, click?: boolean, label?: string]`, cursor style, click ripple animation + automatic `tactileTap`/`mechanicalClick` foley cue, keystroke shortcut HUD overlay, and camera auto-zoom-to-cursor target tracking inside `src/stage/cameraEvaluator.ts`).
  - Surface 1-click **Shot Recipe Presets** (*Hook Reveal*, *2.5D UI Zoom Tour*, *Bento Proof*, *Logo Resolve*) inside `Create Mode` (`+ Shots` / `InspectorPanel`).
- **Continuous Multi-Beat Camera Arcs (*OneTake* + *maath* Clean-Room Extension):**
  - Extend existing `worldCameraContinuous` and `camera3dPath` in `src/stage/cameraEvaluator.ts` & `ThreeVolumetricStage.tsx` with C1-continuous Catmull-Rom velocity matching and frame-rate-independent exponential damping (`damp`/`damp3`) across beat boundaries and cursor follow-zoom targets.
- **Unified Kinetic Typography Engine (`textRangeAnimator` — *EffectCraft* + *GSAP SplitText* consolidated):**
  - Single unified **`textRangeAnimator`** engine (`startPct`, `endPct`, `offsetPct`, `unit: 'character' | 'word' | 'line'`, `origin: 'leading' | 'center' | 'edges' | 'randomSeeded'`, `shape: 'rampUp' | 'triangle' | 'smooth'`) driving `y`, `opacity`, `blurPx`, `scale`, `rotationDeg`, and keyframeable `letterSpacingEm`, with high-level presets (`baselineMaskRise` overflow-cropped risers, `trackingPull`, `wordStagger`, `charWave`) plus **Text-on-Path** bound to any sibling `vectorPathData`.
- **Verified Google Fonts & Offline Fallback Infrastructure (`src/fonts/fontRegistry.ts`, `src/types/motionDoc.ts`, `src/export/videoExportEngine.ts`, `public/llms-full-2d.txt`):**
  - **Offline Core:** Keep all 8 bundled `@fontsource` Google Fonts (plus optional 4 bundled editorial display faces: `Syne`, `Fraunces`, `Archivo Black`, `Playfair Display`) so core Skills always render 100% offline.
  - **Verified On-Demand Google Fonts Allowlist (`~60–80` curated motion/editorial faces):** Add optional `typography.displayFont?: string` and `typography.bodyFont?: string` (100% backward-compatible with `typography.archetype`), mapping every curated Google Font to its closest offline `@fontsource` fallback archetype.
  - **Import, Stage & WebCodecs Export Sync (`ensureGoogleFontLoaded`):** On `.project.json` import (from external LLMs or Marketplace) or `Style` tab selection, inject the Google Fonts CSS2 stylesheet (`display=swap`), explicitly await `document.fonts.load(...)` inside `videoExportEngine.ts` before Frame 0, gracefully fall back to the mapped offline `@fontsource` archetype when offline or if an LLM outputs an unknown font name, and list the verified catalog in `llms-full-2d.txt` / `llms-full.txt` so LLMs and the editor stay 100% in sync.
- **Connected-Component Photo/Logo Trace, SVG Precision Cleanup (*SVGO*) & `Sheet3D` Relief (`src/vector/logoDnaEngine.ts` + `src/vector/VectorWorkbench.tsx`):**
  - Upgrade `traceLogoDataUrl` to emit 2–16 cleanly grouped connected-component vector layers + run a browser-safe **SVG cleanup & decimal-precision optimizer** (`svgpath`/SVGO-style stripping `<metadata>`, redundant transforms, and excessive float precision on SVG upload & trace, cutting `.project.json` vector bloat and AI token cost by ~40–60%) + add 1-click **"Lift Regions to `Sheet3D` 3D Relief"** (`Sheet3D` layers generated from traced/selected SVGs with depth stepping).
  - Expose live Boolean geometry buttons (`Unite`, `Subtract`, `Intersect`, `Exclude`) in `VectorWorkbench.tsx` using `booleanGeometry.ts` + sequential multi-subpath write-on across Live Stage and Canvas MP4 export.
- **OpenAI / Apple Commercial-Grade Motion & UI Primitives (`motionDoc.ts`, `StageViewport.tsx`, `styledTextMarkup.ts`, `MotionWidgets.tsx`, `videoExportEngine.ts`):**
  - **Extended `orbitRing` Duplicator Mode (`primitives.ts`, `StageViewport.tsx`, `videoExportEngine.ts`):** Extend the existing `duplicatorDistribution: 'orbitRing'` with `orbitAngularSpeedDegPerSec`, elliptical `radiusXPct`/`radiusYPct`, perspective Z-sort/scale, and replaceable media-slot children orbiting smoothly around a hero title.
  - **Inline OS Text-Selection Highlight & Expanding `ComposerPromptCard` (`[[selected word]]` markup):** Add `[[word]]` inline text markup rendering a crisp native blue OS selection highlight box (`rgba(37, 99, 235, 0.22)` fill + `#2563EB` selection handles & blinking caret `|`), distinct from `==accent pill==`, paired with an expanding **`ComposerPromptCard`** (attachment thumbnail slot, `+`, mic icon, and `↑` action row that grows vertically as lines type using `autoLayout` `hug` sizing).
  - **Design Selection Bounding-Box & Corner Registration Marks (`frameDecoration` on `StageLayer`):** Support `frameDecoration: 'none' | 'selectionHandles' | 'cornerRegistrationDots' | 'crosshairTicks'` rendering crisp 1px Figma-style blue bounding box + 4 corner anchor squares (`□`) OR 4 minimalist black corner registration dots (`.   .`) in Stage and MP4 export.
  - **Thermal / Latent-Diffusion Stipple Reveal & Converging Token Field (`revealEffect: 'thermalDiffusion'`):** Deterministic false-color cyan/magenta/gold thermal gradient-map + white stipple dot-matrix reveal shader on media/card entrances, plus `convergeField` particle/token mode for floating monospace glyphs (`12>`, `*65`, `</`, `%%`) orbiting or imploding into a target layer's bounds.
- **Core Non-Destructive `vectorModifiers[]`, OKLab Gradients, `autoLayout` `Hug/Fill` & Magnetic Smart Guides (*Graphite* + *FigCraft* + *anidoodle*):**
  - **Core `vectorModifiers[]` Stack (`src/vector/vectorModifiers.ts`, dirty-hash cached):** Ordered, non-destructive modifiers evaluated at frame `t`: **`liveBoolean`** (cached by operand-transform hash so static frames never re-run CSG), **`mirror`** (`x | y | radial`), **`roundCorners`**, **`offsetPath`**, and **`sketchBoil`** (*anidoodle*-style stepped 8/12 fps deterministic displacement).
  - **Twist-Free Multi-Path Morphing:** Automatic winding normalization + start-vertex seam alignment + arc-length cubic Bezier resampling (feeding both 2D `morphTargetPathData` and 3D `Extrude3D`/`Sheet3D`).
  - **OKLab Gradients, Responsive `Hug/Fill` & Smart Guides:** `colorSpace: 'srgb' | 'oklab'` perceptual interpolation with **on-canvas draggable color-stop diamonds**; *FigCraft*-style **`hug` / `fill` / `fixed` axis sizing** on `autoLayout` cards (protecting `16:9` ↔ `9:16` reflow); and shared Stage + Vector magnetic smart guides with hold-`Alt` spacing rulers.

**Milestone Release B Verification Gate:** `npm run check:all` + `npm run docs:check`, WebCodecs MP4 export parity spot-check (verifying `orbitRing`, `cursorChoreography`, `textRangeAnimator`, `[[selection]]`, `thermalDiffusion`, and `vectorModifiers` match Live Stage frames), and live Playwright browser verification.

---

### Milestone Release C — Advanced Vector Artistry, Track Mattes, Cinema Film Looks, Multi-Format Export & Offline PWA *(SHIPPED · `v0.10.08`-`v0.10.17`)*
> **Status (2026-12-10): Milestone C complete.** Phase 6 shipped as C1a liveBlend/copyToPoints `v0.10.08`, C1b envelopeWarp/tapers/conic/appearance `v0.10.09`, C2a track mattes + adjustment layers `v0.10.10`, C2b procedural PBR materials `v0.10.11`; Phase 7 as C3 film looks `v0.10.12`, C4a GIF + alpha WebM `v0.10.13`, C4b Lottie export `v0.10.14`, C5a offline PWA `v0.10.15`, C5b flagship showcases `v0.10.16`; finalized `v0.10.17`. Verification gate: full suite 1,358 passed / 13 failed (12 identical on pre-C baseline, 1 creativitySafety phrase regression fixed in finalize), production vite build + PWA service worker verified, motion-QA 100/100 on all 3 showcases. Playwright browser + WebM/GIF manual parity spot-checks remain owner-side confirmation.
istry (*VectorCraft* + *Graphite* + *FigCraft*) & Compositing Layers (*EffectCraft*)
- **Advanced Vector Modifiers & Stylized Vector Artistry (`src/vector/vectorModifiers.ts`, `vectorRendering.ts`, `videoExportEngine.ts`):**
  - **`liveBlend` & `copyToPoints` inside `vectorModifiers[]`:** Smooth spline-ribbon blending (`steps: 4..80`) interpolating geometry + OKLab color between key paths, plus scattering ticks/arrows/shapes with tangent alignment along any curve or grid (dirty-hash cached).
  - **`envelopeWarp` (`arc`, `flag`, `wave`, `perspectiveQuad`), Variable-Width Tapered Strokes (`taperBoth`, `taperEnd`, `calligraphy`), Conic Gradients & Squircles (`cornerSmoothing: 0..1`):** Full Stage SVG + Canvas2D export parity, plus multi-fill/multi-stroke appearance stacks with live `outerGlow` / `innerShadow`.
- **Track Mattes, Adjustment Layers (*EffectCraft*) & Procedural 3D PBR Material Presets (*TSL Textures* WebGL2 Concept):**
  - **`trackMatte` (`trackMatteLayerId` + `'alpha' | 'alphaInverted' | 'luma' | 'lumaInverted'`):** Let video/shaders/particles play cleanly inside moving kinetic typography or morphing vector masks using pooled offscreen compositing canvases.
  - **`kind: 'adjustment'` layers:** Apply blur, optical glow, or grade shifts strictly to layers below `z` inside both Stage and MP4 Export.
  - **Procedural 3D PBR Material Presets (`src/engine3d/proceduralMaterials.ts`):** 6–8 deterministic, zero-download procedural PBR textures (`brushedMetal`, `marble`, `woodGrain`, `concrete`, `wovenFabric`, `frostedCeramic`, `anodizedNoise`) generating cached albedo/roughness/bump maps in WebGL2 for `Primitive3D`, `Extrude3D`, `Lathe3D`, and `Sheet3D` (full Stage ↔ MP4 parity without WebGPU lock-in).

#### Phase 7 — Cinema Film Looks (*Lemo-Opuscar*), Multi-Format Export, Offline PWA & 3 Flagship Showcases
- **Optical Color Grading & Post-FX Parity (`src/stage/postFx2d.ts`, `PostFxOverlay.tsx`, `ssao3d.ts`, `videoExportEngine.ts`):**
  - Extend `background.postFx` with deterministic **`filmLook`** presets (`neutral`, `kodak2383Warm`, `fujiEternaSoft`, `bleachBypass`, `cyberHalation`), **Highlight Halation** (`halation: 0..1`), **Radial Chromatic Aberration** (`chromaticAberration: 0..1`), **Temperature / Tint / Contrast**, and **Deterministic Overlay VFX** (`caustics`, `warmLightLeak`, `subtleScanlines`) rendered identically in Live Stage and WebCodecs MP4 Export.
- **Multi-Format Deliverables, 2D Lottie Export & Offline-First PWA (*EffectCraft* + *MyMotionStudio*):**
  - **Animated GIF (`gifenc`, MIT)** with perceptual palette quantization and **Transparent-Alpha WebM (VP9)** export for dropping M2M overlays into Premiere, DaVinci Resolve, Final Cut, or CapCut.
  - **2D Lottie JSON Export Subset (`src/export/lottieExport.ts`):** Export compatible 2D shape/text/transform beats to Lottie JSON with explicit preflight diagnostics for 3D/shader/modifier layers (full bidirectional AE/Lottie JSON *import* cleanly deferred post-Milestone C to keep velocity high).
  - **Offline-First Installable PWA (`vite-plugin-pwa`):** Service-worker precaching so M2M Studio installs like a native desktop/mobile app and edits/exports offline.
- **3 Flagship Anti-Slop Reference Showcases (`src/data/starterProjects.ts`):**
  - Replace any remaining weak fixtures with 3 Showcase Films built strictly with our Taste Skills, `@fontsource` pairings, and engine capabilities:
    1. **Pure 2D Editorial Film** (*Swiss Brutalist / Kinetic Typography Manifesto* with `textRangeAnimator` masked baseline risers and *OneTake* glide).
    2. **Pure 2D Product Launch Demo** (*Tactile SaaS & Cursor Choreography* showcasing *OpenScreen* live-asset `BrowserFrame`, cursor waypoints, click ripples, and zoom-follow).
    3. **2D + 3D Hybrid Cinema Film** (*Editorial Daylight Glass & Organic `Sheet3D`* showcasing V6 `Sheet3D`, `surfaceMap`, `Pivot3D` harmonic `oscillate`, `Kodak 2383 Warm` film look, and halation).

**Milestone Release C Verification Gate:** Full `npm run check:all` + `npm run docs:check`, WebCodecs MP4 / Alpha WebM / GIF export parity verification, PWA manifest/service-worker build check, and live Playwright WebGL2 verification across desktop and mobile viewports.

---

## 8. Pre-Milestone Forensic Post-Mortem (`One Prompt — Endless Possibilities` Video vs. External LLM JSON & In-App `Clone .mp4`)

> **Why Documented Here:** Before starting Milestone Release A, we ran a frame-by-frame audit comparing the 19-second OpenAI *"One → Endless possibilities"* commercial (`PBR15COG6Yr-bg_remux_(1).mp4`), an external LLM's best attempt to replicate it (`one-prompt-endless-possibilities.project.json`, `v0.09.89`), and M2M's in-app `Clone .mp4` feature (`src/ai/referenceVideoCloner.ts`). Every root failure found is captured below so Phases 1–6 eliminate these issues permanently.

### 8.1 Smart Replaceable Media Slots Requirement (Clarified Owner Workflow)
- The user intentionally wants **replaceable Media Slots (`Slots`)** so they can drop in their own personal/brand photos or videos—whether a slot is initially empty, populated with an art-directed procedural preview, or pre-filled by BYOK AI image generation.
- **Architectural Rule Locked In:** An AI-generated placeholder cover or art-directed gradient card must **never strip `Slot` replaceability**. Any layer created as a slot (`isReplaceableSlot: true`, defaulted whenever `placeholderLabel` is present) stays listed in `Slots` (`PlaceholdersPanel.tsx`) with 1-click user media swap, never forcing users to hunt through canvas layers to replace AI stand-ins.

### 8.2 Global & Beat-by-Beat Gaps Found in the External LLM JSON (`one-prompt-endless-possibilities.project.json`)

| Scope / Beat | Reference Video Reality (`00:00`–`00:19`) | External LLM JSON Behavior | Root Engine / Prompt Fix Assigned |
|---|---|---|---|
| **Global Stage & Scale** | Pure flat studio off-white (`#F8F8F8`) and pure pitch-black (`#111111`); bold `~35–58%` hero scale; upbeat ~126 BPM funky breakbeat. | Applied `swissHairlineGrid` graph lines globally & on Beat 6 dark override; shrank hero cards to `12%–17%` postage stamps; chose sleepy 110 BPM `minimalPluck`. | Phase 1 Taste Skills + `swissHairlineGrid` opt-in rule + hero `widthPct` lint floor. |
| **Beat 1 (`00:00`–`00:01` `"One"`)** | Minimalist `"One"` seamlessly morphs/expands into `"Endless possibilities"` as portrait ring whips in. | Set `morphId: "morph-line"` on both beats, **but** set `transitionOut: "focusRackDissolve"`, neutralizing the morph completely. | Phase 1 Linter flags `morphId` paired with non-morph `transitionOut`. |
| **Beat 2 (`00:01`–`00:03` Orbit Ring)** | 10 large portraits whip in with cyan/magenta thermal blur, **continuously orbit clockwise** around center text, feature a blue Figma bounding box + 4 corner handles on one card, plus scattered monospace tokens (`12>`, `*65`, `</`, `%%`). | 12 tiny `10.5%` grey placeholders barely drifting `1.4%`; zero clockwise orbit, zero thermal whip-in, zero selection box, zero code tokens. | Phase 5 `orbitRing` orbital motion modifier + `frameDecoration: 'selectionHandles'` + `revealEffect: 'thermalDiffusion'` + floating token field. |
| **Beat 3 (`00:04`–`00:06` Phone Prompt)** | Huge macro iPhone lower-half (`~58%` width, copper outer rim + black inner screen bezel); expanding `#F3F4F6` composer pill with thumbnail top-left, blinking blue caret & blue text-selection highlight over `"photo"` / `"fashion"`, `+` left, mic & blue `↑` right. | Tiny `widthPct: 24, heightScale: 2.4` `roundedRectangle` (SVG `viewBox="0 0 100 100"` stretched top/bottom borders 2.4× thicker!), zero inner black bezel, zero grey pill container, missing mic icon, `*photo*` italic instead of blue selection box. | Phase 1 non-scaling SVG stroke / `DeviceBezel` aspect fix; Phase 5 `[[selection]]` markup + expanding `ComposerPromptCard` widget. |
| **Beat 4 (`00:07`–`00:08` Diffusion Reveal)** | Large `1:1` square (`~36%`) framed by 4 black corner registration dots; rainbow thermal heatmap + white stipple dots resolve into clean square fashion poster. | Tiny `17%` `4:5` box; flat 4-stop gradient with zero stipples & zero corner dots; **duplicate `morphId: "morph-card"` on BOTH `b4-gradient` & `b4-result` inside the same beat!** | Phase 1 duplicate same-beat `morphId` linter check; Phase 5 `cornerRegistrationDots` + `thermalDiffusion` stipple shader. |
| **Beat 5 (`00:09`–`00:10` `"imagine more"`)** | Wide outer margin placement (`"imagine"` ~11%, `"more"` ~89%); 3 distinct fanned cards (`±12°`) with 4 black corner dots. | Tight center stack (`x: 47/50/54` poking out ~2%), text pulled inward (`x: 24/76`), missing corner dots. | Phase 1 spatial composition/quadrant linter + Phase 5 `cornerRegistrationDots`. |
| **Beat 6 (`00:11`–`00:13` Dark Cut + Pill)** | Pitch-black stage; flanking left/right cards heavily rack-blurred (`blurPx ~14`); blue dot expands into crisp white floating pill with black text, blue highlight on `"background"`, and blue `↑` send circle. | **Worst failure:** zero blur on side cards; forgot white pill container; put **`customColor: "#111111"` black text directly over dark `studioCycloramaDark` background** (completely invisible text!); omitted `↑` button and stranded lone blue dot at `(56, 59.98)`. | Phase 1 Local-Surface WCAG Contrast Linter (catches `#111111` on dark stage immediately!) + Phase 5 `ComposerPromptCard`. |
| **Beat 7 (`00:14`–`00:16` Red Portrait)** | ~25 monospace code tokens implode inward from screen edges into centered red-backdrop portrait after thermal transition. | Zero converging tokens; tiny `12%` card; **`b7-gradient` stayed at `x: 50` while cross-dissolving `b7-result` jumped sideways to `x: 37.6`!** | Phase 1 `safeZoneEngine.ts` time/opacity cross-fade fix (§8.3 below) + Phase 5 `convergeField`. |
| **Beat 8 (`00:17`–`00:19` Brand Sign-Off)** | Crisp black 6-petal mark + `"ChatGPT"` tightly locked at center on pure white. | Unassigned M2 gradient logo slot with wide spacing gap next to `"ChatGPT"`. | Phase 3 Smart Brand/Logo lockup presets & clean slot fallbacks. |

### 8.3 Engine Bug Exposed: Static Cross-Fade De-Collision (`safeZoneEngine.ts`, lines 495–565)
- In Beat 7 of the inspected export, `b7-gradient` (`opacity: 1 → 0` at `t=0.7–1.3s`) and `b7-result` (`opacity: 0 → 1` at `t=0.7–1.3s`) were authored intentionally at the exact same center `(50, 50)` for an in-place cross-dissolve.
- Because `safeZoneEngine.ts` Pass 2 (`fitSafeZone`) builds static axis-aligned bounding boxes for **all** ungrouped layers and resolves any pair overlapping by `> 0.75%`, it ignored their non-overlapping opacity keyframes and shifted `b7-result` horizontally by `-(10.8% + 1.6% gap) = -12.4%` (`50 → 37.6`)!
- This same blind solver nudged `b2-card-1` (`14.34`) and `b6-bubble` (`59.98`). Fixing Pass 2 in both `safeZoneEngine.ts` and `layoutGuard.ts` to test **temporal & opacity-envelope overlap** eliminates corrupted cross-dissolves completely.

### 8.4 Why M2M's In-App `Clone .mp4` Currently Outputs Nonsense (`referenceVideoCloner.ts` + `AgentRailPanel.tsx`)
1. **Canned Placeholder Storyboard Strings (`referenceVideoCloner.ts`, lines 227–261):** When no live streaming LLM is active, `buildStoryboardFromReferenceAnalysis` ignores frame visuals and outputs generic template copy (`"Hook locked at *3.1s* cadence"`, `"Shot 2 builds *momentum*"`, `"Apply this *19s* rhythm today"`).
2. **Coarse Cut Floor & Blurry `160×90` Thumbnails (`referenceVideoCloner.ts`, lines 73–86 & 145–154):** Refuses cuts shorter than `1.8s` (missing `0.9s–1.4s` hooks/reveals), forces uniform `~3.2s` chunks whenever fewer than 4 coarse luma cuts cross `18`, and scales the `4×3` contact sheet down to `160px` wide thumbnails where UI prompt copy and micro-tokens become illegible to Vision AI.
3. **Pacing-Only Prompt (`AgentRailPanel.tsx`, lines 1410–1412):** Instructs `draftPlan` only to clone pacing/durations rather than decomposing background mood cuts, UI layout/copy, proportional slot geometry, rack-blur focus shifts, or motion primitives.

---

## 9. Recommended Parallel Multi-Agent Execution Strategy

Spawning multiple focused subagents **is strongly recommended** once you give the go-ahead—provided we serialize shared TypeScript contracts first so agents never overwrite each other's files. Expected speedup: **~2.5×–3× faster per milestone with zero merge conflicts.**

### Execution Pattern per Milestone (3-Stage Wave)
1. **Stage 1 — Lead Schema & Token Contract Lock (~10% of milestone time, Single Agent):**
   - Update shared types & schemas first (`src/types/motionDoc.ts`, `src/ops/studioCommandRegistry.ts`, CSS tokens if needed, `scripts/build-llm-pack.mjs`) and run `npx tsc --noEmit` so every downstream agent builds against fixed, verified TypeScript interfaces.
2. **Stage 2 — Parallel Disjoint-Module Subagent Wave (~75% of milestone time, 3–5 Concurrent `self` Subagents):**
   - **Milestone A Parallel Wave (5 Subagents):**
     - *Subagent A0 — Provider Core, Prompt Caching & Streaming Infra (`api/` + `src/ai/`):* `api/ai/[...path].js`, `src/ai/cachePolicy.ts`, `src/ai/modelCapabilityCatalog.ts`, `src/ai/providerErrors.ts`, `src/ai/visionNormalize.ts`, `src/ai/partialJsonStream.ts`, `src/ai/streamClient.ts`, `src/ai/discoverModels.ts`, `src/shell/ProviderSettingsModal.tsx`.
     - *Subagent A1 — Docs, 11 `SKILL.md` + `components.json` Kits & Hydration:* Author `public/docs/m2m-art-director.md`, `public/docs/m2m-taste-extractor.md`, all 11 `public/docs/skills/<id>/SKILL.md` + `components.json` (with `@fontsource` pairings, `MotionDna`, 6–10 curated components, and the AI Extensibility Rule), `src/ops/hydrateSkillComponents.ts`, neutral `m2m-schema-skeleton.txt`, cleaned `m2m-design-rules.md`, `public/docs/skills/index.json`, and `llms-full-2d.txt` via `scripts/build-llm-pack.mjs` + `docs:check`.
     - *Subagent A2 — AI Pipeline, Delta Context, Layout Macros, Linter & `Clone .mp4` Decomposer:* `motionFloor.ts`, `creativeBrief.ts`, `coDirectorBrain.ts`, `sceneInstructionDelta.ts`, `agentPersonas.ts`, `layoutMacros.ts`, `studioEdits.ts`, `implementationPlan.ts`, `lintMotionDoc.ts`, `safeZoneEngine.ts`, `layoutGuard.ts`, `referenceVideoCloner.ts`, `verificationContactSheet.ts`, `autonomyLoop.ts`, `designJudge.ts` wiring.
     - *Subagent A3 — Tab-3 Marketplace, Skill Detail Sheet, `My Library`, `openui-1.0` Compiler & In-Editor Picker:* `src/marketplace/tasteSkillsRegistry.ts`, `src/marketplace/openUiCompiler.ts`, `src/marketplace/MarketplaceHubPane.tsx` (`Discover` | `My Library`), `src/marketplace/SkillDetailSheet.tsx` (visual component previews + `+ Add Component with AI`), `src/marketplace/InEditorSkillPicker.tsx`, `src/shell/ProjectsHub.tsx` (3-tab swipe pager), `src/shell/LlmGuideModal.tsx`, plus Vitest swipe, compiler & pack tests.
     - *Subagent A4 — Studio Bug Purge, Smart Slots, `+ Layers → Skill Kit`, 3D Palette & Progressive Modes:* `MotionWidgets.tsx` (12 duplicate cases), `MotionSystemsSection.tsx` (Undo-safe keyframe drag), `ComponentPalette.tsx` (grouped `Save as Component` + `Skill Kit` visual previews + hidden 3D recipes + `starterThingsCatalog.ts`), `InspectorPanel.tsx` (3D Part Hierarchy Tree + fake watermark copy cleanup), `PlaceholdersPanel.tsx` / Smart Slots, `StudioEditor.tsx` (`Pro Mode` / `Create Mode`), `vectorRendering.ts`.
   - **Milestone B Parallel Wave (4 Subagents):**
     - *Subagent B1 — Timeline Dope Sheet, Script Editor & Expressions:* `TimelineDock.tsx`, `ScriptTranscriptEditor.tsx`, `AudioStudioSection.tsx`, `motionExpressions.ts` (including `ValueTracker`).
     - *Subagent B2 — Demo Choreography & Commercial Motion Primitives:* `CursorChoreography`, live-asset `BrowserFrame`/`DeviceFrameCard`, Shot Recipe Presets, extended `orbitRing`, `ComposerPromptCard`, `[[selection]]` markup, `frameDecoration`, *OneTake* C1 camera curves, `thermalDiffusion` / `convergeField`.
     - *Subagent B3 — Unified Kinetic Type, Connected Trace & Core Procedural Vectors:* `textRangeAnimator` + presets + Text-on-Path, connected-component Photo-to-Layers, `Sheet3D` relief lift, Boolean toolbar, core `vectorModifiers[]` (`liveBoolean` dirty-hash cache, `mirror`, `roundCorners`, `offsetPath`, `sketchBoil`), twist-free morphing, OKLab gradients + stop diamonds.
     - *Subagent B4 — Responsive `autoLayout` `Hug/Fill` & Magnetic Smart Guides:* `autoLayout` axis sizing (`hug`/`fill`/`fixed`) + Stage/Vector smart snapping + `Alt`-distance HUD.
   - **Milestone C Parallel Wave (3 Subagents):**
     - *Subagent C1 — Advanced Vector Artistry & Compositing:* `liveBlend`, `copyToPoints`, `envelopeWarp`, tapered variable-width strokes, conic gradients, squircles, multi-fill/stroke + `outerGlow`/`innerShadow`, `trackMatte`, and `kind: 'adjustment'` pooled offscreen layers.
     - *Subagent C2 — Cinema Film Looks, Optical Post-FX & 3 Flagship Showcases:* `postFx2d.ts`, `PostFxOverlay.tsx`, `ssao3d.ts`, `videoExportEngine.ts` parity, and 3 anti-slop Showcase films.
     - *Subagent C3 — Multi-Format Deliverables & Offline PWA:* Animated GIF (`gifenc`), Transparent Alpha WebM, 2D Lottie Export subset (`lottieExport.ts`), and `vite-plugin-pwa`.
3. **Stage 3 — Lead Integration & Full Verification Gate (~15% of milestone time, Main Agent + `browser` Subagent):**
   - Run `npm run check:all`, `npm run docs:check`, WebCodecs export parity checks, and live browser WebGL2 + mobile/desktop Playwright visual checks on rendered frames before any git commit or tag.

---

## 10. `anomalyco/opencode` (MIT) Deep-Dive: 7 God-Level Provider & Agent Infrastructure Upgrades

> **Source Inspected:** `https://github.com/anomalyco/opencode` (**MIT License** — specifically `packages/ai`, `packages/core`, and `packages/codemode`).  
> **Lean Browser-Native Firewall (What NOT to Copy):** Do **NOT** port `Effect-TS`, Drizzle/SQLite server databases, Bun/Node PTY shell daemons, or `iroh` P2P tunnels. M2M Studio's competitive edge is an instant, zero-install **browser WebGL2/WebCodecs Studio (`React + Zustand + IndexedDB`) + stateless BYOK proxy (`api/ai/[...path].js`)**. Every pattern below is adapted cleanly as lightweight pure TypeScript.

| # | `opencode` Module Inspected | M2M Studio Gap Today (`v0.09.89`) | God-Level Adaptation in M2M Studio (Phase 0.5) |
|---|---|---|---|
| **1** | `packages/ai/src/cache-policy.ts` | Multi-beat builds send a fresh stateless request per beat with zero cache breakpoints, forcing providers to re-read 15k+ system tokens every beat. | **4-Breakpoint `CachePolicy` Compiler:** Locks prefix `[Engine DSL] → [Taste Skill] → [Session Prefix] → [Turn Delta]`; emits Anthropic/OpenRouter `ephemeral` breakpoints, keeps OpenAI/DeepSeek/xAI prefix bytes identical, and avoids counterproductive tail writes on Gemini (~70–85% faster TTFT, up to 90% lower token cost). |
| **2** | `packages/ai/src/providers/catalog/*`, `effort-updates.ts`, `media-client.ts` | `/models` returns raw IDs without capabilities; routes reasoning models to legacy `/v1/chat/completions` with flat `max_tokens: 16384`; risks reasoning tokens starving visible output. | **Model Capability Registry + Effort Separation + Multimodal BYOK:** Enriches models with `modalities`, `reasoning`, `contextLimit`, `maxOutputTokens`, and `imageGeneration`; routes OpenAI `/v1/responses`, Anthropic `thinking`, and Gemini `thinkingConfig` with separate `effort`; lets one BYOK key power **Chat + Vision + Smart Slot AI Image Previews + TTS**. |
| **3** | `packages/core/src/config/plugin/skill-file.ts` | Marketplace skills would otherwise sit outside external agent standards or bloat every turn's prompt even when unused. | **Standardized `SKILL.md` Frontmatter + `autoinvoke`:** YAML frontmatter (`name`, `description`, `autoinvoke`, `dimensionProfile`), compact ~300-token skill index in system prompt, hot-load on match, 100% compatible with OpenCode / Claude Code / Cursor / Gemini CLI / Antigravity. |
| **4** | `packages/core/src/instructions/` (`initial` vs `changed`) | `coDirectorBrain.ts` re-dumps the full document snapshot every turn, shifting prefix bytes and hurting focus on targeted edits. | **Keyed Delta Context Blocks (`sceneInstructionDelta.ts`):** Freeze unchanged beats in the cached prefix and append compact structural diffs (`+layers`, contrast, QA deltas) at the turn tail. |
| **5** | `packages/codemode/` | LLMs hand-calculate trigonometry in JSON tokens (`x: 14.34, y: 38`), producing warped rings, uneven fans, and blind overlaps. | **Deterministic Layout & Inspection Macros (`layoutMacros.ts`):** Host-computed `layoutRing`, `layoutFan`, `layoutBentoGrid`, and `measureBeatTelemetry` tools inside `studioEdits.ts` returning verified bounding boxes & WCAG contrast before commit. |
| **6** | `packages/ai/src/provider-error.ts`, `image/photon-normalize.ts` | `classifyFault(status)` in `api/ai/[...path].js` is 6 lines of raw HTTP codes; large 4K video contact sheets trigger `413 Payload Too Large`. | **30+ Error/Overflow Classifier + Auto-Compaction + Vision Normalizer:** Distinguishes retryable `429` (`Retry-After` jitter backoff) vs billing caps vs context overflow (auto-compacts old turns & trims 3D schema); downscales base64 Vision images client-side to `<= 1568px` JPEG/WebP (~70% smaller payloads). |
| **7** | `packages/core/src/agent.ts`, `packages/ai/src/decision.ts`, `partial-json.ts` | Single flat persona waits ~20s in a spinner before showing any preview; `designJudge.ts` sits unwired with 0 prod imports. | **`Director (Plan)` / `Animator (Build)` / `Critic (Decision)` Personas + Live `partial-json` Streaming:** Optional dual-model routing (frontier planner/critic + fast builder) paired with progressive MIT `partial-json` live Stage preview while tokens stream. |

---

## 11. Deep-Dive Synthesis: `Graphite`, `FigCraft`, `VectorCraft`, `EffectCraft`, `OpenMotion` & `MyMotionStudio`

> **License Verification:** All 6 repositories inspected here carry commercially permissive licenses (`MIT` or dual `MIT OR Apache-2.0`).  
> **Architecture Firewall (What NOT to Copy):** Do **NOT** port Rust/WASM/egui/tiny-skia desktop binaries (M2M must stay one unified React + TypeScript + SVG + Three.js WebGL2 + WebCodecs engine so Live Stage and MP4 Export stay pixel-identical); do **NOT** build a full-screen wire-and-noodle Node Graph UI (use a streamlined After Effects / Cinema4D-style ordered Modifier Stack); do **NOT** swap M2M's custom stage to Konva or downgrade WebCodecs to `MediaRecorder`.

| Repository & License | Standout Superpower Observed | Clean-Room Native M2M Studio Upgrade | Target Phase |
|---|---|---|---|
| **`GraphiteEditor/Graphite`** (`MIT OR Apache-2.0`) | Procedural non-destructive 2D vector nodes (`Morph`, `Mirror`, `Round Corners`, `Offset Path`, `Sample Polyline`, `Copy to Points`, live `Boolean`), perceptual OKLab gradients, magnetic snapping. | Animatable **`vectorModifiers[]`** pipeline on `paper.js` (dirty-hash cached `liveBoolean`, `mirror`, `roundCorners`, `offsetPath`, `sketchBoil` in Phase 5; `copyToPoints` in Phase 6), twist-free morphing, `oklab` gradient interpolation + on-canvas stop diamonds, and Stage+Vector magnetic smart guides. | **Phases 5 & 6** |
| **`storytold/figcraft`** (`MIT OR Apache-2.0`) | 400+ unified UI/CLI/MCP command registry, Light/Dark theme variable modes, responsive `Hug/Fill/Fixed` auto-layout, continuous squircle corners, multi-fill/stroke stacks, `Alt`-measure distance HUD. | **`studioCommandRegistry.ts`** (100% parity between UI, `⌘K`, and Co-Director), **`brandKit.variableModes`** (1-click synced Light/Dark flip), `autoLayout` `hug`/`fill`/`fixed` sizing + `Alt`-hover spacing rulers, plus squircle `cornerSmoothing` and multi-appearance stacks. | **Phases 0.5, 1, 5 & 6** |
| **`storytold/vectorcraft`** (`MIT OR Apache-2.0`) | Live path blends (`liveBlend` spine ribbons), variable-width tapered strokes, conic/angular gradients, envelope warp, real-time outer glow, live booleans. | **`liveBlend`** ribbon interpolation between key paths, variable-width tapered stroke profiles, conic/angular gradients, **`envelopeWarp`** (`arc`, `flag`, `wave`, `perspectiveQuad`), and live `outerGlow` / `innerShadow`. | **Phase 6** |
| **`storytold/effectcraft`** (`MIT OR Apache-2.0`) | Pro motion-designer muscle-memory (`P/S/R/T/U/F9/[/]`), Speed Graph, roving keyframes, expressions (`wiggle`/`loopOut`), text Range Selectors, track mattes, adjustment layers, Time Remap, Lottie JSON export, Alpha WebM. | Timeline quick-keys + roving keyframes + zero-`eval` **`motionExpressions.ts`** (Phase 4), unified **`textRangeAnimator`** (Phase 5), **`trackMatte`** + **`adjustment` layers** (Phase 6), **Transparent WebM**, and **2D Lottie Export subset** (Phase 7). | **Phases 4, 5, 6 & 7** |
| **`Yuan-ManX/open-motion`** (`MIT`) | Transactional checkpoint-rollback, Motion DNA fingerprinting, 1-click **Style Transfer**, **Variation Engine** (orthogonal takes), **Motion Auto-Fix** (vestibular `>3 Hz` flash safety + stagger), full-text entity search. | **Sensory & Freytag Pacing Auto-Fix** in `lintMotionDoc`, **`motionDna.ts`** (unified inside Taste Skills) + **Generate 4 Orthogonal Variations** with instant `O(1)` preview swap, and global client-side entity search inside `⌘K`. | **Phases 1 & 3** |
| **`rodolphe37/my-motion-studio`** (`MIT`) | Zero-friction offline-first PWA (`vite-plugin-pwa`), decoupled 3D reflection environments (`studio`/`city`/`none`), palette-quantized **Animated GIF** (`gifenc`). | Decoupled **`background.reflectionEnv`** IBL for metallic/glass 3D (Phase 3), **Animated GIF** export (`gifenc`), and **Installable Offline-First PWA** caching (`vite-plugin-pwa`) (Phase 7). | **Phases 3 & 7** |

---

## 12. Complete Repo-by-Repo Verification Scorecard (All Session Repositories)

| Repo(s) Dropped | License | Status in `upgrade.md` | Disposition & Rationale |
|---|---|---|---|
| `google-labs-code/design.md`, `bilalgursen/liquid-glass`, `patch-gg/pixelfx`, `Vincentwei1021/anything2explainer`, `remotion-dev/remotion`, `heygen-com/hyperframes`, `alchaincyf/huashu-motion` | Permissive | **Shipped in `v0.09.89`** | Core M2M foundation (`DESIGN.md` tokens, `liquidGlass`, `particleBurst`, synced captions, deterministic Stage ↔ Export parity). |
| `UXCentury/open-bone`, `DragonBones/DragonBonesJS`, `pixiv/three-vrm`, `upf-gti/IK-threejs`, `jsantell/THREE.IK`, `AGoblinKing/three-skeletor`, `Leg-IK_In_ThreeJS_With_Rapier` | Permissive | **Shipped in `v0.09.89`** | Confirmed live in `src/` (`ikChains`, `springBones`, `faceRig`, `squashStretch`). Surfaced cleanly via Milestone A's 3D Part Hierarchy Inspector. |
| **`anomalyco/opencode`** | **MIT** | **Adopted (Phase 0.5)** | 4-breakpoint prompt cache, capability catalog + effort separation + unified multimodal BYOK, `SKILL.md` frontmatter + `autoinvoke`, delta context, CodeMode layout macros, 30+ error/overflow classifier + Vision normalizer, 3 personas + `partial-json` live streaming. *(Firewall: no `Effect-TS`, SQLite, Bun PTY, `iroh`.)* |
| **`Leonxlnx/taste` (`taste-skill`), `pbakaus/impeccable`, `Nutlope/hallmark`, `anthropics/skills`, `remotion-dev/skills`, `vercel-labs/agent-skills`, `obra/superpowers`** | **MIT / Apache-2.0** | **Adopted (Phases 1–2)** | 3-Layer Anti-Slop Docs, 11 standardized `SKILL.md` Taste Skills, Tab-3 Marketplace, `m2m-taste-extractor.md`, blind judge & Verification Contact Sheet `.png`. |
| **`storytold/craft-fonts`** | Permissive | **Adopted (Phases 1 & 5)** | Curated self-hosted `@fontsource` editorial typography pairings locked into each Taste Skill. |
| **`Yuan-ManX/open-motion`** | **MIT** | **Adopted & Consolidated (Phases 1 & 3)** | Sensory (`>3 Hz` flash) & Freytag pacing Auto-Fix, `MotionDna` *(unified into Taste Skills)*, 4 Orthogonal Variations (`O(1)` preview swap), global `⌘K` entity search. |
| **`storytold/figcraft`** | **MIT / Apache-2.0** | **Adopted (Phases 0.5, 1, 5, 6)** | `studioCommandRegistry.ts` first, `brandKit.variableModes` Light/Dark flip, `autoLayout` `hug`/`fill`/`fixed` sizing + `Alt`-distance HUD, squircles & multi-appearance stacks. |
| **`rodolphe37/my-motion-studio`** | **MIT** | **Adopted (Phases 3 & 7)** | Decoupled `background.reflectionEnv` 3D IBL, `gifenc` Animated GIF export, `vite-plugin-pwa` offline PWA. |
| **`getopenscreen/openscreen`** | **MIT** | **Adopted (Phase 5)** | Live-media `BrowserFrame`/`DeviceFrameCard`, `cursorChoreography`, click-ripple foley, keystroke HUD, cursor follow-zoom. |
| **`feitangyuan/onetake`** | **MIT** | **Adopted (Phase 5)** | Extended `worldCameraContinuous` + `camera3dPath` with C1-continuous Catmull-Rom sweeps across beats. |
| **`Vincentwei1021/video-shotcraft`** | Permissive | **Adopted (Extended in Phase 5)** | `camera2dPath` shipped; adds 1-click **Shot Recipe Presets** directly inside `Create Mode`. |
| **`video-use`** | MIT concepts | **Adopted (Phase 4)** | Continuous Script-First Transcript Editor synced to beats and `wordTimingsSec`. |
| **`anidoodle`** | MIT concepts | **Consolidated (Phase 5)** | `sketchBoil` unified inside `vectorModifiers[]` + sequential multi-subpath write-on. |
| **`ManimCommunity/manim` & `greensock/GSAP`** | MIT / Reference | **Consolidated (Phases 4 & 5)** | `ValueTracker` unified inside `motionExpressions.ts` (Phase 4); twist-free Bezier morphing & SplitText baseline risers unified inside `textRangeAnimator` (Phase 5). |
| **`GraphiteEditor/Graphite`** | **MIT / Apache-2.0** | **Adopted (Phases 5 & 6)** | Dirty-hash cached `vectorModifiers[]` (`liveBoolean`, `mirror`, `roundCorners`, `offsetPath`, `sketchBoil` in Phase 5; `copyToPoints` in Phase 6), OKLab gradients + stop diamonds, Magnetic Smart Guides. *(Firewall: no Rust/WASM/egui or wire-node UI.)* |
| **`storytold/effectcraft`** | **MIT / Apache-2.0** | **Adopted (Phases 4–7)** | Pro shortcuts (`P/S/R/T/U/F9/[/]`), roving keys, zero-`eval` `motionExpressions.ts`, unified `textRangeAnimator`, `trackMatte` & `adjustment` layers, Alpha WebM, 2D Lottie Export subset *(full bidirectional Lottie import deferred post-C)*. |
| **`storytold/vectorcraft`** | **MIT / Apache-2.0** | **Adopted (Phase 6)** | `liveBlend` ribbons, tapered variable-width strokes, conic gradients, `outerGlow`/`innerShadow`, `envelopeWarp`. |
| **`lemomo-ai/lemo-opuscar`** | MIT concepts | **Adopted (Phase 7)** | Deterministic `filmLook` grading LUTs, halation, chromatic aberration, and overlay VFX (Stage ↔ MP4 parity). |
| **`svg/svgo` & `pmndrs/maath`** | **MIT** | **Adopted (Phase 5)** | Browser-safe SVG upload/trace cleanup & float-precision trimming (~40–60% smaller vector JSON/AI tokens), plus frame-rate-independent exponential damping (`damp`/`damp3`) for cursor follow-zoom & camera smoothing. |
| **`boytchev/tsl-textures`** | **MIT** | **Adopted (WebGL2 Concept — Phase 6)** | 6–8 zero-download deterministic procedural PBR material presets (`brushedMetal`, `marble`, `woodGrain`, `concrete`, `wovenFabric`, `frostedCeramic`, `anodizedNoise`) generating cached WebGL2 albedo/roughness/bump maps. |
| **`Cap`, `Upscayl`, `Penpot`, `tldraw`, `gifski`, `SuperCollider`, `FluidSynth`, `SoundTouchJS`** | **AGPL / GPL / LGPL / MPL / Commercial** | **Blocked (License Firewall)** | Zero code copied/imported. Strict clean-room concepts only (use MIT `gifenc` instead of `gifski`, browser WebAudio + `snd-lib` instead of `SuperCollider`/`FluidSynth`). |
| **`konvajs/react-konva`, `ComfyUI`, `ahujasid/mcp-for-blender`, `nexu-io/open-design`, `ammo.js`, `anime`, `tween.js`, `webglstudio.js`, `glslify`, `assimp`, `pbrt-v4`, `OpenImageIO`** | Various | **Blocked / Already Beaten (Stack Firewall)** | Preserves M2M's zero-install browser WebGL2/WebCodecs parity (`@dimforge/rapier3d-compat` already beats `ammo.js`; deterministic `f(t)` beats imperative tweens; no local C++/Python/Blender servers). |
