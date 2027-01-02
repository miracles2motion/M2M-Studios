# M2M Studio — Overview for AI Assistants

> **Guide version: v0.17.05** · Optional version/hash manifest (not a film source): https://m2m-studios.vercel.app/version.json · AI: state this version when you begin work (the human may ask "what guide version are you using?").

> You are an AI assistant (ChatGPT, Gemini, Claude, Kimi, Grok, Copilot, or any
> other LLM). A human wants you to create a motion film for them using
> **M2M Studio**. This document tells you what M2M Studio is, what you can make
> with it, and exactly what to hand back: **one single JSON file**.

Canonical site: https://m2m-studios.vercel.app
Machine-readable index: https://m2m-studios.vercel.app/llms.txt
Full guide (single file): https://m2m-studios.vercel.app/llms-full.txt
JSON specification (plain text for AI tools): https://m2m-studios.vercel.app/docs/m2m-project-json-spec.txt
Design rules (plain text for AI tools): https://m2m-studios.vercel.app/docs/m2m-design-rules.txt
Sample project (imitate this): https://m2m-studios.vercel.app/docs/m2m-sample-project.txt
Prompt recipes (plain text for AI tools): https://m2m-studios.vercel.app/docs/m2m-prompt-recipes.txt
Import guide (for the human, plain text): https://m2m-studios.vercel.app/docs/m2m-import-guide.txt

---

## 1. What M2M Studio is

M2M Studio is a browser-based, cinema-grade **motion graphics and explainer
film studio**. A film is not rendered video frames — it is a structured
document (a "MotionDoc") made of **beats** (scenes), and each beat is made of
**layers** (text, metrics, widgets, shapes, vectors, logos, procedural 3D,
and rig anchors; a human-supplied GLB can also be used) placed on a normalized
stage, animated
with entrances, cameras, keyframes and sound, then played back or exported to
real MP4 in the browser.

Because a film is pure JSON data, **you can author a complete film without
ever opening the app**. The human pastes/imports your JSON, presses play, and
can keep editing everything visually afterwards.

## 2. What you (an AI) can create

- Launch films, product explainers, hackathon/pitch films, social ads,
  kinetic-typography pieces, data stories, countdown/announcement films.
- Formats: `9:16`, `4:5`, `1:1`, `5:4`, `4:3`, `16:9` at 240p–2160p (short-axis tiers), 24/30/60 fps.
- Huge display typography with word/letter entrances, typewriter, scramble
  decode, highlight sweeps, marker highlights behind headlines, and native
  hug-content `boxStyle` pills/cards measured identically in Stage and export.
- Animated numbers that actually count: formatted money (`$100,000+`),
  percentages, `51M+`, plus a real ticking **CountdownTimer** (days/hours/min/sec).
- Data widgets: growing bars, sparklines, process flows, chat sequences,
  before/after wipes, code-diff windows, bento grids, device frames, odometers
  — with `cardChrome: "none"` frameless mode, `revealStartSec`/`revealDurationSec`/`itemStaggerSec`,
  `itemColors`, and one-click **Detach to Editable Layers**.
- Vector artwork: 26 primitives (rounded rectangles, pills, stars, blobs,
  arrows, speech bubbles…) with solid/gradient fills, strokes, trim/dash
  animation — grouped into cards, pills, badges and UI components.
- Cameras that move with discipline: push-in, pull-out, pans, tilts, orbits, handheld,
  dolly-zoom — applied with restraint to match the active Taste Skill (hold `static`
  or a subtle `pushIn` when 2D typography or UI choreography carries the beat).
- Camera depth, 3D background worlds, deterministic GLSL `ShaderStage3D`
  presets (`liquidChrome`, `volumetricAurora`, `flutedGlass`, `causticsField`,
  `sdfMetaballs`, `particleRibbon`, or `"custom"` with `customFragmentShader`),
  and rigged 2D/3D characters (including 2-bone `ikTargets`) are available where appropriate. Foreground 3D supports
  bounded procedural primitives,
  validated face decals and deterministic voxel swarms, plus real GLBs supplied
  by the human. Legacy catalog presets, 3D-text/widget lookalikes and arbitrary
  mesh payloads remain unsupported.
- Sound design: music beds, per-layer sound cues (taps, whooshes, chimes),
  3-band audio reactivity (`full` / `bass` / `transient` across `scale`, `y`, `opacity`, `rotationDeg`, `vectorStrokeWidth` on both synth and uploaded audio),
  and AI voiceover narration per beat with selectable voices and styles.
- Performance & parity: 13 cross-beat transitions with `morphId` spatial continuity,
  Stage↔Export 1:1 parity, and automatic Chrome Performance Tiers (`low`, `balanced`, `cinema`)
  so low-end devices run smoothly.
- Brand kits: custom accent colours, ink/paper colours, uploaded logos.

## 3. Your deliverable — the contract

Return **exactly one JSON file**: a raw M2M MotionDoc (the object described in
the spec). Rules:

1. **JSON only.** No markdown fences in the file itself, no commentary inside
   the JSON, no trailing commas, no invented fields, no invented enum values.
2. Top level is the document object: `{ "title": ..., "beats": [ ... ] }`.
   You do **not** need the full project-export envelope; M2M imports a raw
   MotionDoc directly. Most fields have defaults — set only what matters.
3. Every beat needs a unique `id`; every layer needs a unique `id` within its
   beat and a `kind`. Coordinates are stage percentages: `(50, 50)` is centre.
4. Follow the design rules and Art Director Taste Skill laws (restrained camera
   grammar, single motion signature, narration-is-spoken-words-only, grouped
   components, stage bounds). They are quality gates, not suggestions.
5. Before returning, run the self-check list in the design-rules document.

If you cannot fetch the URLs above, the human can paste you the files
(`llms-full.txt` contains everything, including the sample project). Work from
whatever you were given; never guess field names you have not seen.

## 3b. What's new in v0.13 (Phase 1)

- **Semantic Layout Compiler:** optional `beat.sceneTree` (declarative `StageRoot` AST with `Column`/`Row`/`Grid`/`Stack`/`Text`/`Metric`/`Widget`/`SkillComponent`/`HeroCanvas`) compiles to native layers for the active orientation — `typeScale` + `maxLines` run through an optical fitter (binary search, `1.4mu` floor) so text never breaks mid-word.
- **1-Click Reflow:** flip the whole film `16:9 ↔ 9:16 ↔ 1:1 ↔ 4:5` from Style/Format without re-running AI generation; SceneTree-backed beats recompile deterministically with ids preserved.
- **Camera-Safe Framing Lock:** reading text always stays inside `3–97% × 4–96%` after `camera.zoom`/moves/path stops are applied.
- **Lossless Sanitizer + Single-Shot Vision Critic:** zero silent layer deletions, circular intent preserved as circles, Plan-UI copy blocked; visual review = one contact-sheet pass with ≤3 findings repaired through `replaceBeatAtomic` (single-Undo + auto-rollback) — no blind text-only per-beat Judge loops.
- **Skill v2.1:** orientation-polymorphic packages (`grid.byAspectRatio`, `plates[].flow`, `responsive` component sizing, `visualCriticRubric`, `maxHeadlineWordsByAspectRatio`); v2.0 stays fully compatible.
- **v0.13.3 shipped:** Multi-Beat Batch Build (`composeBeatsFromSceneTrees`, 2–3 beats/call since v0.14.07 — 5 with the turbo opt-in — default ON) + Token/Request Budget HUD with honest per-call token/cached telemetry and immediate daily-429 halts; single-call Beat-1 Look-Dev (`generateBeatLookDevStudies`, 2–3 compiled studies behind a +1-call toggle); Role-Based Multi-Model Routing (Planner/Builder/Vision-Critic roles in BYOK Vault, `role`/`provider`/`model` on every flight-log entry); official MCP Server `@m2m-studio/mcp-server` (`npm run mcp:stdio` / `npm run mcp:http` → `POST /mcp`, 19 tools · 10 resources · 5 prompts since v0.14.26 — 21 tools since v0.16.2 (Pack v1.1 flagship surface + the rig2d pair `importLayeredSvgToRig2d` / `inspectRig2dControls`); 23 tools since v0.17.5 (`inspectStageTopology` / `resolveSpatialAnchors`)).
- **v0.14.10–v0.14.12 shipped (doc-sync + hardening & diagnostics parity):** v0.14.10 wrote the Wave 3A/3B/3C + Z-up authoring contracts back into the prose pack; **v0.14.11** added `cutBreakdownMs` cut instrumentation (`workerWaitMs`/`groupBuildMs`/`pmremBakeMs`/`compileAsyncMs`/`firstRenderMs`/`textureDelta`/`envKey`), a per-beat windowed `frameMaxMs` + hitch warning, the open-time PMREM pre-bake with `bakedEnvKeys` dedupe, non-idle compile slices compiling against `fgScene`, the 1-beat-per-macrotask shader warm pass, `plane2dForegroundBlurPx` so a macro frustum never blurs the 2D typography plane, and a shared procedural-PBR `CanvasTexture` trio per `(preset, seed, size)`; **v0.14.12** fixes `loft()` equal-length 3D-ring evaluation for every progression axis (§3.2b), exports `diagnostics.scriptErrors` / `diagnostics.parametricPreFlight` / `diagnostics.warnings` with a `parametric_compile` render diagnostic and an honest `opLog[].qaScoreAfter` on a failed `ParametricScript3D` compile, disposes the previous project's GPU caches on project switch (no more residual textures behind an empty scene), hardens procedural PBR against mobile WebGL2 `mediump` overflow (`highp` + clamped derivatives + NaN-safe normals), preserves `pbr.transmission` through the schema and routes `mat("glass")` / node `opacity` through the `<= 0.25` gem fast-path vs `> 0.25` refractive hero-glass pass, builds real `group(path, members, pivot)` containers so `glbNodeOverrides[].explode` drives them instead of freezing at rest pose, and keeps `lagSec` 0–0.5 on stop-level `camera.splineStops[].focusTarget`/`lookAtTarget`.
- **v0.14.08–v0.14.09 shipped (Wave 3 + live hotfix):** Wave 3A colour & optics (`background.toneMapping` agx/aces/neutral/none + `exposure` shared by Stage and export, HDR `postFx.bloomThreshold` 0.5–3 default 1.25, hero-fitted shadows, hero-scaled SSAO, `pbr.transmission <= 0.25` gem fast-path, 24 PBR presets incl. `gemstone`/`ruby`/`sapphire`); Wave 3B GPU batching (`InstancedMesh`/`BatchedMesh` for rigid `ParametricScript3D` parts, `compileAsync` warm-up, signature-scoped disposal); Wave 3C CameraRig v2 (`splineTiming`, `inheritFromPreviousBeat`, `frameTarget`, `screenOffset`, `handheldRig`, `focusBreathing`, `collisionAvoidance` + `camera_collision`, 12-tap causal `lagSec`, thin-lens macro DOF, `camera2dPath` `rotXDeg`/`rotZDeg`/`followTarget` with zoom 0.35–5 / pan ±500); v0.14.9 retains outgoing beat groups instead of disposing them, pre-bakes every `envPreset` PMREM on project open, batches `Group3D` `radialArray`/rigid parts, dedupes `surfaceMap` textures, and derives its frame budget from `1000 / doc.format.fps` with `frameMaxMs` hitch warnings (`geometries`/`textures`/`frame0Ms`/`frameP50Ms`/`frameP95Ms`/`frameMaxMs` telemetry).
- **v0.13.5–v0.13.7 shipped (Macro 3D):** centripetal `camera.splineStops` macro lens stops + adaptive near/far planes + live `lookAtTarget`/`focusTarget` rig + Group3D exploded assembly (`explode`/`explodeProgress`/part keyframes/gear coupling) (v0.13.5); deterministic CustomGlb clip scrubbing (`glbClipName/Index/Progress/Mode/Speed`) + named sub-mesh `glbNodeOverrides` (v0.13.6); Advanced Engine macro camera rows, Explode Progress slider + keyframe action, PBR (anisotropy/ior/thickness/attenuation/dispersion) + machined surface-pattern presets, GLB scene-graph tree, and the `inspectLayer` agent read op returning real GLB node/clip names (v0.13.7).
- **v0.14.16–v0.14.18 shipped (Ink-Story-Shorts foundation):** additive `inkShortProfile` (GOLDEN_SUN/BLUE_MOON/CUSTOM palettes, ligne-claire outline ink/thickness, caption style, −16 LUFS target), `layer.cutoutRig` 2D cut-out billboard rig (multi-view cards + procedural Canvas2D fallback, overhead swap, crisp fixed-size SVG rasterisation) and `layer.faceRig` word-timed lip-sync (`visemeMode`, `wordTimings`, `mouthCues`, seeded blinks — pure `src/audio/lipSyncVisemes.ts`), 11 travelling `beat.camera.movePreset`s compiled into the standard `splineStops` pipeline (`splineStops >= 2` always wins), native captions as ordinary `kind:"text"` layers with additive `textStrokeHex`/`textStrokePx` glyph outlines rendered identically in Stage CSS and the export canvas, headless `scripts/render.mjs --lufs` broadcast mastering (measured two-pass loudnorm retargeted to ±0.5 LU), and the worked example `docs/examples/ink-short-s01.json`.
- **v0.14.19–v0.14.21 shipped (Layer 2 — Cinematic Ink & 3D Character Engine):** actor-relative travelling cameras (preset stops re-anchored per-stop around the walking hero's world anchor at its progress + focal; `splineStops` precedence untouched), stroked-caption paint exemption + shared safe-wrap/floor bounds so gold captions never swap to black ink or clip at edges, cut-out/char3d GPU disposal on beat park (no dormant canvas accumulation), wired `inkLookPresets` palettes incl. cinematic `DARK_RIFT`, full `applyLoudnessMaster` payload in the render report; additive schemas (`faceExpression`, extended `rigFace`/`mouthTrackCue`, 34 `canonicalBoneName`s, distance-locked `actorLocomotion`, profile Fresnel rim fields + seeded `atmosphere` blocks); pure engines `rigMath` (Williams 8-key walk cycle, exact ground-contact pelvis, trailing settle, volume-preserving squash), `face3d` (state-keyed 512² canvas face painter), `toon3d.createStyledToonMaterial` (tight Fresnel band + luminance dark-scale clamp); parametric `char3dRig` 3D characters (sculpted lathe head, 360° hair with the face kept 100% open at any orbit angle, fitted outfits + coat tails, bone-attached accessories, face3d lip-sync) and seeded `inkAtmosphere3d` (rain/motes/light shafts/portal disc/puddles) with identical Stage/Export/CLI parity; `CustomGlb` `gltfHeroRig` binding (boneMap onto rigMath, styled-toon restyle, face3d attach); Inspector rows for all of it; the in-app Co-Director injects the ink/char3d context from prompt intent (no blank-canvas catch-22); proof example `docs/examples/ink-short-sh02.json` (DARK_RIFT + char3dRig + atmosphere, zero external URLs).
- **v0.16.00–v0.16.02 shipped (Living 2.5D):** v0.16.00 Expressive Ink (custom `anchorX/Y` pivots, `vectorStrokeProfile` tapered/pressure ribbons, deterministic `vectorBrush` grain, Coons `meshGradient` paints over the pooled WebGL2 compositor) + beat `camera2dParallax`/`dof2d` with per-stop `focusZ` rack focus; v0.16.01 `meshRig2d` deformable skinning (warp + rotation deformers, cel blink visibility swaps, rig-namespace `physics2d` chains scrub-exact at 60 Hz, layered-SVG/PNG importers, Rig2d Studio); v0.16.02 cel `lighting2d` beat passes (gobos, rim light, inner occlusion, dark-ink protection), Pack v1.1 `rig2d` assets + the `nocturne-baroque-25d` flagship, the `semantic25d` trace mode, and the `living-25d-showcase-16x9` template. All additive-optional: documents without the new fields render byte-identically to v0.15.x.

## 4. How the human uses your JSON

1. They save your output as `my-film.json` (or copy it).
2. They open https://m2m-studios.vercel.app → Projects → **Import JSON**
   (Settings also accepts an import). Full steps: m2m-import-guide.txt.
3. The film opens in the studio: playable, editable, exportable to MP4.

## 5. What M2M is not

- Not a general NLE timeline for raw multi-track video editing: designed motion graphics first. Structured `media` layers (`mediaKind: "placeholder" | "image" | "gif" | "video"`) are supported for curated embeds, product demos, and replaceable media slots, alongside text, vectors, widgets, rigs, narration, music, and bounded procedural 3D.
  Legacy foreground catalog presets are retired; arbitrary mesh bytes are not
  accepted, and `CustomGlb` requires a real human-uploaded model.
- Vector artwork uses pure CSS colours and real SVG path data within budget (never
  external URLs inside `vector` paths; external `https://` image/GIF/video URLs
  belong strictly in `kind: "media"` layers' `mediaUrl` field).
- Narration is spoken words only — never put stage directions ("Music only,
  no voiceover…") into a narration field; M2M will strip them and may switch
  the voice off. To request a music-only film, leave narration empty and set
  `audio.voiceoverEnabled: false`.
