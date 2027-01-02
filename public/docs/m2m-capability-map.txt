# M2M Studio — Capability Map: every tab, and what an external AI can reach

> **Guide version: v0.17.05** · Optional version/hash manifest (not a film source): https://m2m-studios.vercel.app/version.json · AI: state this version when you begin work (the human may ask "what guide version are you using?").

You author films as JSON. This map walks **every tab and panel in the app**
and marks each capability:

- **JSON** — you can do this in your JSON file today.
- **HUMAN** — only the human can do it in the app (assets, accounts, clicks).
  Your job: author everything around it and leave a clearly named slot.
- **N/A** — not film content (navigation, marketing, workspace housekeeping).

Spec for all JSON fields: m2m-project-json-spec.txt · Core guide:
m2m-core-guide.txt · Sample: m2m-sample-project.txt

---

## Landing page
Showcase player, template gallery previews. **N/A** — but the gallery
templates prove the quality bar; imitate their structure in your own JSON.

## Projects Hub
| Capability | Access |
|---|---|
| Create / duplicate / trash / restore projects | HUMAN (workspace ops) |
| Import project JSON | HUMAN clicks; **your JSON is the input** |
| Export project.json (+ flight recorder diagnostics) | HUMAN; you may receive one back for restyling — beats/layers inside `doc` are yours to edit |
| Auto-layout containers (`autoLayout` with `sizing: "fixed" \| "hug"`) & native text `boxStyle` pills | **JSON** (`row`, `column`, `stack`, `grid`, `hug`) |
| GLSL `ShaderStage3D` (`liquidChrome`, `liquidGlass`, `volumetricAurora`, `flutedGlass`, `causticsField`, `sdfMetaballs`, `particleRibbon`, or `custom` GLSL) | **JSON** (`model3d` with `assembly3d: "ShaderStage3D"` + `customFragmentShader`) + Studio Palette |
| Multi-stop 2D/2.5D camera (`camera.camera2dPath`) & deterministic 2D particles (`shapeKind: "particleBurst"`) | **JSON** + Studio Palette (`Particle Burst`) |
| Dynamic widgets (`cardChrome: "none"`, `revealStartSec`/`revealDurationSec`/`itemColors`) & Detach to Layers | **JSON** + Inspector (`Detach Widget to Editable Layers`) |
| Shareable watch links (`/watch/:id`) & URL-to-brand extraction | HUMAN in Studio (`Share` / `From URL`) |
| Starter templates | HUMAN claims them; you author originals instead |
| Next-gen showcases `m2-next-gen-showcase-16x9` (2D) and `alien-3d-next-gen-swarm-16x9` (3D), and the four `alien-3d-*` fixtures | HUMAN claims them from the templates list. Fixtures are for testing and export, not finished films |

## Studio — top bar
Rename, undo/redo, command palette (⌘K), theme, version. **N/A**, except
title = `doc.title` (**JSON**).

## Studio — left tabs (mobile: + Add · Props · Beats · AI · Rig · Style · Cam · Audio)

### + Add (Component Palette)
| Capability | Access |
|---|---|
| Text presets (hero/title/subtitle/caption/monoLabel) | **JSON** `text` layers |
| Widget kinds (full enum in spec section 3.2) | **JSON** `widget` layers |
| Shapes, vector presets | **JSON** `shape` / `vector` layers |
| Saved components library | **JSON** via `componentDefinitions` + grouped layers (spec §6) |
| Upload brand image / logo file | HUMAN — leave a `logo` slot layer named "LOGO SLOT — replace me" |
| Project asset library (R7): uploaded GLB, image and font files with versions, archive, trash and restore | HUMAN uploads and manages them in the Studio assets panel. The library is stored on the project record. Browser QA of the panel is still open |
| Editable Vector Studio (draw/boolean/SVG import) | Output is **JSON** (`vectorPathData`, paints, node types); the drawing gestures are HUMAN |

### Props (Inspector — properties)
Beat name/role/duration (**JSON** beat fields) · element timing, child
entrance/exit, stagger (**JSON**) · transition + morph link (**JSON**
`transitionOut`, `morphId`) · per-beat background (**JSON**
`backgroundOverride`) · narration script + per-beat voice (**JSON**
`voiceoverLine`, `beatVoice`) · text copy with inline markup (**JSON** —
`*accent*`, `~underline~`, `==highlight pill==`, `/` line break) · size/weight/align,
variable font axes (`fontAxisWeight` 100–900, `fontAxisWidth` 50–200,
`fontAxisSlant` −15–15; keyframeable through `states` like scale/opacity), stat
value/caption (**JSON**) · widget content & data (**JSON**) · shape/vector
editing incl. gradient stops, dash, trim, node editor (**JSON** vector
fields; node edits land in `vectorPathData` + `vectorNodeTypes`) · size &
position, colour & opacity (**JSON**) · element sound FX (**JSON**
`soundCue/volume/pitch`) · bounded `Primitive3D`, validated face decals and
`VoxelSwarm3D` (**JSON + Inspector; live stage + export**) · parametric `Extrude3D` / `Lathe3D` / `Tube3D` (**JSON; live stage + export; bounded**) · `ParametricScript3D` pipe-DSL kernel — 10 diverse assemblies compile <15 ms each in the Worker, watertight, GLB nodes wired to `glbNodeOverrides`; geometry pre-flight `near_miss`/`missed_cut`/`open_at` <2 ms; zero-UV procedural PBR — 12 GLSL patterns, `wear`/`roughVar`/`dirt`/`brush`, **24 presets** (Gulbrandsen conductors, Beer's-Law glass/water, plus the Wave 3A faceted-gem `gemstone`/`ruby`/`sapphire`: IOR 1.77, clearcoat 1, transmission 0.9, attenuation depth 0.02) + physical sky/studio rig, zero textures, Stage == PNG == MP4; MCP `generateVariants` one-call batching, `shrinkPreviewImage` ≤800 px/≤700 KB alpha-safe, 5 s `notifications/progress` + clean cancel (**JSON; live stage + export; new in v0.14.3 · extended v0.14.08–v0.14.09**) · `materialGraph` bpm-locked emissive/roughness pulse (**JSON; live stage + export**) · lighting rigs `neonEdge` / `flatCatalog` and `camera.splinePoints` spline camera (**JSON; shared Stage + export code path; not visually verified in CI**) · `CSG3D` boolean (`union` / `subtract` / `intersect` of fixed shapes; **JSON; bounded; empty results rejected**) · `swarmFormation: physicsSettle` Rapier pre-bake (**JSON; bake cached, playback reads only; 300 particle cap**) · auto-layout containers `autoLayout` / `layoutParentId` (**JSON; row, column, stack, grid; nested; `sizing: "fixed" | "hug"`**) · `splinePath3dPoints` object spline (**JSON; procedural 3D only; progress from layer time**) · film-wide `camera3dPath` (**JSON; overrides beat splines and orbit**) · macro camera `splineStops` + adaptive near/far + `focusTarget`/`lookAtTarget` rig and Group3D exploded assembly (`explode` + `explodeProgress` + part keyframes/gear coupling) (**JSON; shared Stage + export code path; new in v0.13.5**) · macro lens Studio UI (Advanced Engine camera space/targets/spline-stops rows, explode slider + keyframe action, PBR & machined-pattern panels, GLB scene-graph tree with Override/LookAt/Focus) + `inspectLayer` agent read op returning real GLB node + clip names (**JSON + Inspector + agent ops; new in v0.13.7**) · tiered procedural geometry budgets (60k/120k/200k by `preview3dTier`, export at 200k) · deterministic CustomGlb clip scrubbing (`glbClipName/Index/Progress/Mode/Speed`) + named sub-mesh `glbNodeOverrides` (explode/keyframes/coupling/PBR, rest-cached) (**JSON; shared Stage + export code path; new in v0.13.6**) · `background.postFx` vignette + grain (**JSON; same numbers in Stage and export**) · frame snapshot telemetry for agents (**code API only: counters, no pixels**) — `webgl3d_telemetry` diagnostics carry `geometries`, `textures`, `frame0Ms`, `frameP50Ms`, `frameP95Ms`, `frameMaxMs`; budget warnings derive from `1000 / doc.format.fps` (33.33 ms @30, 16.67 ms @60) and a `3D beat-cut hitch exceeded budget` fires when `frameMaxMs > 2 × budget` (**JSON diagnostics + code API; new in v0.14.8–v0.14.9**) · legacy catalog
assemblies/3D text/3D-widget presets — **RETIRED** (import rejects them) ·
`CustomGlb` remains HUMAN-uploaded only · Vector Trace Engine v2 `traceImageToVectors` (photo→vector) —
the source raster is HUMAN-uploaded, but tracing itself is automated Worker-side
(grouped cubic-Bezier layers auto-budgeted to ≤23,000 chars / ≤1,900 nodes).

### Beats (list + Timeline dock)
Add/duplicate/reorder/delete beats, beat durations, lock — **JSON**:
array order, `durationSec`, `locked`. Drag gestures are HUMAN equivalents.

### AI (Agent Rail)
The in-app co-director chat, cards, BYOK providers. **N/A for you** — you
*are* the external alternative to this tab. Never ask for API keys.

### Rig (Characters)
| Capability | Access |
|---|---|
| Built-in rig families (9) with poses & clips | **JSON** — ONE `rig_anchor` layer per rig per beat; **M2M stamps the full character at import** (spec §6) |
| Custom rig skeletons | **JSON** `rigDefinitions` + one anchor |
| Joint-angle sliders, re-posing | **JSON** equivalent: `poseId`, `clipId`, `jointAngles` on the anchor |

### Style (Inspector — look)
Stage mood & procedural ground, ground family/presets (**JSON**
`background`) · bloom, SSAO, splat background (**JSON** `background.postFx`, `background.splatBackground`, spec §1.2) · lighting rig, silhouette flash, text-zone clear mask,
counter-light, floor reflection (**JSON** background extras, spec §1.2) ·
typography families (**JSON** `typography`; the legacy beveled-3D-text toggle
is retired and rejected) · brand palette & watermark (**JSON** `brandKit`, `watermark`) · WCAG/QA linter —
app-side report; obey the contrast rules in m2m-design-rules.txt.

### Cam (Inspector — camera)
Preset, move, lens (focal length, aperture, depth of field, focus +
rack-focus between two layers), zoom/pitch/yaw/roll — **JSON** `camera`
(spec §2.2, including `focusAnchorA/B` + `focusRackSec`).

### Audio (Inspector — format + Audio Studio)
| Capability | Access |
|---|---|
| Music bed presets, volume, fades, transition style | **JSON** `audio` (spec §1.4) |
| SFX packs + per-layer cues | **JSON** |
| Voiceover lines, voice, style, rate/pitch, breath, auto-sync | **JSON** `audio` + beat lines; synthesis itself is HUMAN pressing generate (or app auto-flow) |
| Real CC0 music via Openverse search | HUMAN picks; you may set `openverseMusicUrl` **only** if the human hands you the exact URL |
| Upload custom music / transition SFX files | HUMAN — set `musicSearchQuery` to describe the wanted track instead |
| Metronome, mix levels at export | **JSON** flags exist (`metronomeEnabled`); final mix is app-side |

## Export (Export Flight Modal)
MP4 render, PNG-frames ZIP + WAV, resolution override, 180° shutter blur,
flight-recorder export, per-frame render profile — HUMAN. Stage and export draw the same 3D foreground through one builder (`buildProceduralForegroundGroup`). Your responsibility ends at a document
that plays correctly; mention export in your summary, never fake a render.

## Settings
Theme (**N/A**) · My Brand global defaults (per-film equivalent =
`brandKit`, **JSON**) · BYOK AI Vault — HUMAN credentials; never request,
never emit keys · Backup/restore = the same project JSON (**JSON**) ·
Trash (HUMAN).

---

## v0.13 Phase 1 capabilities (AI-reachable)

- **Semantic Layout Compiler** — `beat.sceneTree` → native layers (`composeBeatFromSceneTree`, `composeBeatsFromSceneTrees` for Multi-Beat Batch Build / Quota-Saver (2–3 beats per request, 5 with the turbo opt-in, partial results), `measureSceneLayout` dry-run with exact bounds/line counts/collision flags).
- **HeroCanvas sandbox** — `0..1000` aspect-locked art/3D slots, groupId `hero:<beat>:<canvas>`, zone-isolated from text.
- **Optical Typography Fitter** — `typeScale`/`maxLines` → measured `fontSizeMu` (1.4mu floor, zero mid-word breaks, zero height distortion).
- **1-Click Orientation Reflow** — `reflowFilmOrientation` recompiles SceneTree beats across `16:9/9:16/1:1/4:5` in one Undo.
- **Camera-Safe Framing Lock** — post-zoom projection keeps reading text in `3–97% × 4–96%`.
- **Lossless Sanitizer** — circle preservation, clamp-never-delete, Plan-UI copy filter, fuzzy `componentRef` resolution, group-aware advisory audit + ≤4% micro-nudge.
- **Single-Shot Vision Storyboard Critic** — `renderStoryboardContactSheet` (≤1400px) + `runVisionStoryboardCritic` (1 pass, ≤3 findings) + `replaceBeatAtomic` (single-Undo, auto-rollback).
- **Skill v2.1** — orientation-polymorphic packages + `upgradeSkillToV21` legacy adapter.
- **Vector Trace Engine v2** — `traceImageToVectors` cel-art/logo/silhouette/semantic25d tracing (Worker-side; `semantic25d` adds depth bands + OKLab mesh fits, v0.16.2).
- **Multi-Beat Batch Build + Token/Request Budget HUD** — `composeBeatsFromSceneTrees` compiles 2–3 SceneTree beats per request (`BUILD_BATCH_SIZE` 3, 5 with the turbo opt-in; default ON) with honest per-call request/token/cached telemetry and an immediate daily-429 queue halt.
- **Beat-1 Look-Dev Studies** — SHIPPED (v0.13.3): `generateBeatLookDevStudies` returns 2–3 distinct compiled Beat-1 studies in ONE call behind the "Look-Dev Beat 1 First (+1 call)" toggle.
- **Role-Based Model Routing + M2M Studio MCP Server** — SHIPPED (v0.13.3): optional Planner/Builder/Vision-Critic roles in BYOK Vault (`role`/`provider`/`model` on every `aiFlightLog` entry) and the `@m2m-studio/mcp-server` package over `stdio` + Streamable HTTP `POST /mcp` (19 tools · 10 resources · 5 prompts since v0.14.26 — Pack v1 adds the 4 pack tools + flagship `m2m://packs/...` resources; 21 tools since v0.16.2 with the rig2d pair `importLayeredSvgToRig2d` / `inspectRig2dControls`; 23 tools since v0.17.5 with the stage pair `inspectStageTopology` / `resolveSpatialAnchors`. v0.17 rendering adds persistent stages, the shading cascade (cel/matteClay/technicalFlat + creaseAndHull edges), cutaway/X-ray, pinTo3d/worldPlane3d vector fusion, action choreography with multi-gait locomotion, and worldLightClock atmosphere (project-JSON spec §15).
- **Macro 3D (exploded assembly + macro lens camera)** — SHIPPED (v0.13.5–v0.13.7): per-beat `camera.splineStops` (2–16 timed stops) + adaptive near/far + live `lookAtTarget`/`focusTarget` (Group3D part or CustomGlb node) with `explodeProgress`-driven Group3D assemblies (part keyframes, gear coupling), shared-contract CustomGlb clip scrubbing + named `glbNodeOverrides` (v0.13.6), and the Studio UI + `inspectLayer` agent parity (Advanced Engine macro rows, explode slider, PBR/pattern panels, GLB scene-graph tree) shipped in v0.13.7 — JSON + Inspector + agent ops, shared Stage + export code path.

## v0.14 Wave 2–3 capabilities (AI-reachable)

- **Wave 3A · Color & optics (v0.14.8):** `background.toneMapping` (`agx` default · `aces` · `neutral` · `none`) + `background.exposure` 0.2–3 (default 1) shared by Stage and MP4 export; HDR `postFx.bloomThreshold` 0.5–3 (default 1.25, glow plan 0.15–0.35); hero-fitted directional shadow frustums (layer bounds ×1.15) and hero-scaled SSAO (`rangeWorld` ∈ [0.03r, 0.08r], 12 samples/16 max, radius fallback 24); `pbr.transmission <= 0.25` gem fast-path (no full-scene transmission re-render); **24** procedural-PBR presets including `gemstone`/`ruby`/`sapphire`.
- **Wave 3B · GPU batching (v0.14.8):** rigid `ParametricScript3D` parts collapse into `THREE.InstancedMesh` / `THREE.BatchedMesh` (≥3 same-signature members, `parametric-script3d-batch`), `renderer.compileAsync` warms groups off the main thread in idle slices, and geometry/material disposal is signature-scoped (mutation or delete only).
- **Wave 3C · CameraRig v2 (v0.14.8):** `splineTiming: "arcLength" | "perSegment"`, `inheritFromPreviousBeat`, `frameTarget` (`layerId`/`partId?`/`fillPct` 0.3–0.95/`azimuthDeg`/`elevationDeg`/`rollDeg?`), `screenOffset` ±40, `focusBreathing`, `handheldRig` (`intensity`/`frequency`/`seed`), `collisionAvoidance: "off" | "pushOut"` with `camera_collision` diagnostics, a 12-tap strictly-causal `lagSec` lookback, thin-lens macro DOF over `nearPlane`/`farPlane`, and `camera2dPath` `rotXDeg`/`rotZDeg`/`followTarget` with zoom 0.35–5 and pan ±500.
- **v0.14.9 · live-verification hotfix:** outgoing beat groups are **retained** (parked outside the scene, `visible` toggled) instead of `.dispose()`d on every cut, every `envPreset` PMREM pre-bakes on project open, new groups compile in idle `compileAsync` slices and any frame >250 ms re-derives from the live playhead; `Group3D` `radialArray` → `InstancedMesh` and rigid same-material siblings → `BatchedMesh`; `surfaceMap`/decal textures dedupe by content across reopens (evicted textures are `dispose()`d); frame budget derives from `1000 / doc.format.fps` with `frameMaxMs` beat-cut hitch warnings.

## Ink-Story-Shorts capabilities (AI-reachable, v0.14.16–21)

- **Cut-out actor:** a `kind: "rig_anchor"` layer with `cutoutRig` renders as a camera-facing flat 2D multi-view (front / three-quarter / profile + overhead card) ligne-claire billboard inside the lit 3D cel world (Stage and export share the one renderer; the procedural rig is untouched and `cutoutRig` wins per layer). `faceRig.visemeMode: "wordTimed"` + `wordTimings` drive mouth shapes and seeded blinks deterministically.
- **Native captions:** `buildInkCaptionLayers(wordTimings, { profile })` (`src/text/inkCaptionPreset.ts`) emits ordinary editable `text` layers — chunks of ≤ `captionStyle.maxWordsPerChunk` words at `yPct`, profile fill (`#DCA906` default) with an ink glyph outline via the additive `textStrokeHex`/`textStrokePx` layer fields (1080-master authored, `mu`-scaled identically in Stage CSS and export canvas). Windows ride `inSec`/`outSec`.
- **Looks & cameras:** `inkShortProfile.palette` (`GOLDEN_SUN` / `BLUE_MOON` / `DARK_RIFT` / `CUSTOM`) + `preserveFlatColor` + Fresnel rim fields (`rimColorHex`/`rimStrength`/`rimPower`/`edgeLow`/`edgeHigh`/`darkScale`/`toonSteps`) driving `toon3d.createStyledToonMaterial`; `beat.camera.movePreset` compiles into the standard `splineStops` pipeline and re-anchors per-stop around the walking hero's world anchor (authored stops always win). Inspector Advanced sections expose the cutout/char3d/face/profile fields only when authored.
- **Stylized 3D characters (Layer 2, v0.14.20–21):** `layer.char3dRig` builds a self-contained parametric 3D hero from pure JSON — sculpted lathe head (`faceRig.style` animeSharp/ligneClaire + `defaultExpression`), 360° hair whose back shell never covers the +X face, fitted `trenchCoat`/`apronShirt`/`jacket`/`tunic` outfits with coat-tail secondary motion, up to 12 bone-attached accessories, and closed-form distance-locked `locomotion` (pure `rigMath`: 8-key walk cycle, exact ground-contact pelvis, trailing settle). The face is a state-keyed `face3d` canvas shell lip-synced through the shared viseme evaluator; identical builds/poses in Stage, MP4 export and headless renders. `CustomGlb` layers may carry `gltfHeroRig` (`boneMap` canonical→node, styled-toon material override, optional face3d attach, `facingOffsetRad`) to drive an uploaded armature with the same math. Example: `docs/examples/ink-short-sh02.json` (DARK_RIFT + char3dRig + atmosphere, zero external URLs).
- **Seeded ink atmosphere (v0.14.20):** `inkShortProfile.atmosphere` blocks (`rain`/`motes`/`lightShafts`/`portalDisc`/`puddles`, each `{enabled, count?, seed}`) build deterministic seeded geometry (`mulberry32`) evaluated closed-form in t — identical frames in Stage/export/CLI, freed on beat park/dispose.
- **Broadcast loudness (CLI):** `npm run render -- project.json --lufs -16` — two-pass ffmpeg `loudnorm` to the target with an output loudness verify-and-retarget loop (±0.5 LU) and bounded x264 (`-crf 20 -maxrate 18M -bufsize 36M`); MP4 only, needs `ffmpeg` on PATH. Worked example: `docs/examples/ink-short-s01.json` (9.6s, 1080×1920, 24fps, 22 timed words / 7 caption chunks / 5 beats).

## v0.16 Living 2.5D capabilities (AI-reachable, v0.16.00–02)

- **Rig:** `kind: "rig2d"` + `meshRig2d` deformable skinning — params with keyframes/modifiers, warp + rotation deformers, cel `visibilityRanges` blink swaps (feather 0 = razor snap at 0.82), clip masks; rig-namespace `physics2d` pendulum chains (60 Hz warm-start, scrub-exact); word-timed `faceRig` viseme/blink binding. Authored in the **Rig2d Studio** (XY head-turn pad, param sliders, Blink Test, Lip-Sync Preview, FFD cage/pivot overlays, pose-preset save) and the Inspector Rig2d section; imported from layered SVG/PNG stacks (studio importer + MCP `importLayeredSvgToRig2d`).
- **Style:** beat `lighting2d` cel passes (ambient shadow, `windowBeam`/`directionalHalfPlane`/`spotCone`/`pathGobo` key lights with keyframed channels, rim light, inner occlusion, dark-ink protection) edited in the **Lighting2dDrawer** (Advanced Engine, look/camera/properties tabs); Coons `meshGradient` paints, `vectorStrokeProfile` tapered/pressure ribbons and deterministic `vectorBrush` grain edited in the vector inspector.
- **Cam:** beat `camera2dParallax` + `dof2d` (thin-lens CoC, per-stop `focusZ` rack focus) with per-layer `parallaxWeight`/`dofExempt`, edited in the Advanced Engine camera drawer; ONE shared evaluator drives Stage, the showcase player and MP4 export (inactive = byte-identical legacy framing).
- **Props:** `semantic25d` trace mode (backdrop/subject/ink-barrier bands, medial-axis stroke-width estimate, 3×3/4×4 OKLab mesh-gradient fits) joins `celArt | logo | silhouette` in `traceImageToVectors`; Pack v1.1 `rig2d` assets (`nocturne-baroque-25d` flagship) hydrate via `assetRef` with per-beat `assetOverrides.rig2dParamValues`; the `living-25d-showcase-16x9` template demos the whole stack; export diagnostics carry `renderDiagnostics[].compositor25d` telemetry (`rig2dParts`/`gpuTextureMemMB`/`lighting2dPasses`/`frame25dMs`).

## The honest "cannot" list (do not fake these)

1. **Binary assets**: uploaded logos, custom fonts, background photos, GLB
   models, music files. Use a named placeholder layer ("LOGO SLOT",
   `logoCaption: "Replace in + Add"`) and tell the human where to drop the
   real asset. Never invent data URLs.
2. **Generated media**: synthesized voice clips, AI background photos.
   Write the narration lines; the app generates audio after import.
3. **Accounts & keys**: no provider settings, no sign-in, no purchase.
4. **Live catalogues**: Openverse results, template claiming, rig stamping
   UI. You get the documented equivalents above (anchor → stamped at
   import; component definitions; search *queries* as intent).
5. **Anything not in the spec**: if a field is not in the MotionDoc JSON
   specification (`m2m-project-json-spec.txt`), it does not exist. Inventing fields fails validation.

---

## Headless render and fidelity scoring (CLI)

Two commands drive the shipped export engine in headless Chromium. Neither is a
second renderer: both run the same code the browser runs, so a CLI result
predicts an in-app result.

| Command | What it does |
|---|---|
| `npm run render -- project.json --out film.mp4 --report hashes.json` | Validates through `motionDocSchema`, encodes through `exportStudioDeliverable`, and hashes every rendered frame. Exits non-zero on an invalid project. |
| `npm run render -- project.json --out film.mp4 --lufs -16` | Broadcast mastering pass after encode: two-pass ffmpeg `loudnorm` to the target LUFS with an output loudness verify-and-retarget loop (±0.5 LU), video re-encoded `libx264 -crf 20 -maxrate 18M -bufsize 36M`. MP4 only; requires `ffmpeg` on PATH. The pass is recorded under `mastering` in the hash report. |
| `npm run fidelity -- --reference ref.mp4 --candidate film.mp4` | Per-frame SSIM against a reference at matching timestamps, whole-film mean, worst frames. Exits non-zero when the contract fails (mean ≥ 0.90 and ≥ 90% of frames passing). |

The fidelity score is content-weighted: windows are weighted by local variance so
a mostly-empty background cannot make two different films look identical. SSIM
only — CLIP and LPIPS need downloaded weights and a network call, which the
offline-safe policy forbids.
